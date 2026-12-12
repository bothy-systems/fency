// Black-box desktop diagnostics: global panic hook, rotating PII-free JSONL log file
// (`<app_data_dir>/logs/desktop.jsonl`), and unclean-shutdown sentinel (`running.lock`).
// Never logs emails, names, tokens, cookies, or join codes.

use parking_lot::Mutex;
use serde::Serialize;
use serde_json::{Value, json};
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::OnceLock;

use crate::time::now_iso;

const MAX_LOG_BYTES: u64 = 2 * 1024 * 1024;
const MAX_LOG_FILES: usize = 5;

static LOGGER: OnceLock<DiagLogger> = OnceLock::new();
static APP_VERSION: OnceLock<String> = OnceLock::new();

fn set_version_in(cell: &OnceLock<String>, version: String) {
    let trimmed = version.trim();
    if !trimmed.is_empty() {
        let _ = cell.set(trimmed.to_string());
    }
}

fn version_from(cell: &OnceLock<String>) -> &str {
    cell.get()
        .map(String::as_str)
        .unwrap_or(env!("CARGO_PKG_VERSION"))
}

/// Records the runtime application version from Tauri's `PackageInfo` (which reflects release
/// `--config '{"version":...}'` overrides, unlike `env!("CARGO_PKG_VERSION")`).
pub fn set_app_version(version: String) {
    set_version_in(&APP_VERSION, version);
}

/// Returns the active desktop app version, falling back to `CARGO_PKG_VERSION` in unit tests.
pub fn app_version() -> &'static str {
    version_from(&APP_VERSION)
}

pub struct DiagLogger {
    dir: PathBuf,
    lock: Mutex<()>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DiagLogSummary {
    pub log_dir: String,
    pub recent_lines: Vec<String>,
}

impl DiagLogger {
    fn new(dir: PathBuf) -> Self {
        let _ = fs::create_dir_all(&dir);
        Self {
            dir,
            lock: Mutex::new(()),
        }
    }

    fn active_path(&self) -> PathBuf {
        self.dir.join("desktop.jsonl")
    }

    fn rotate_if_needed(&self) {
        let path = self.active_path();
        let size = fs::metadata(&path).map(|m| m.len()).unwrap_or(0);
        if size < MAX_LOG_BYTES {
            return;
        }
        for i in (1..MAX_LOG_FILES).rev() {
            let from = self.dir.join(format!("desktop.{i}.jsonl"));
            let to = self.dir.join(format!("desktop.{}.jsonl", i + 1));
            if from.exists() {
                let _ = fs::rename(&from, &to);
            }
        }
        let first = self.dir.join("desktop.1.jsonl");
        let _ = fs::rename(&path, &first);
    }

    pub fn write_event(&self, level: &str, event: &str, fields: Value) {
        let _guard = self.lock.lock();
        let _ = fs::create_dir_all(&self.dir);
        self.rotate_if_needed();
        let record = json!({
            "at": now_iso(),
            "level": level,
            "event": event,
            "fields": fields,
        });
        if let Ok(line) = serde_json::to_string(&record)
            && let Ok(mut file) = OpenOptions::new()
                .create(true)
                .append(true)
                .open(self.active_path())
        {
            let _ = file.write_all(line.as_bytes());
            let _ = file.write_all(b"\n");
        }
    }

    pub fn tail(&self, max_lines: usize) -> Vec<String> {
        let _guard = self.lock.lock();
        let Ok(raw) = fs::read_to_string(self.active_path()) else {
            return Vec::new();
        };
        let lines: Vec<String> = raw.lines().map(str::to_string).collect();
        let start = lines.len().saturating_sub(max_lines);
        lines[start..].to_vec()
    }
}

pub fn init(app_data_dir: &Path) {
    let log_dir = app_data_dir.join("logs");
    let _ = LOGGER.set(DiagLogger::new(log_dir));

    let prev = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        let location = info
            .location()
            .map(|l| format!("{}:{}:{}", l.file(), l.line(), l.column()))
            .unwrap_or_else(|| "unknown".into());
        let payload = if let Some(s) = info.payload().downcast_ref::<&str>() {
            (*s).to_string()
        } else if let Some(s) = info.payload().downcast_ref::<String>() {
            s.clone()
        } else {
            "non-string panic payload".into()
        };
        log_error(
            "panic",
            json!({
                "location": location,
                "message": payload.chars().take(300).collect::<String>(),
            }),
        );
        prev(info);
    }));
}

pub fn log_info(event: &str, fields: Value) {
    if let Some(logger) = LOGGER.get() {
        logger.write_event("info", event, fields);
    }
}

pub fn log_warn(event: &str, fields: Value) {
    if let Some(logger) = LOGGER.get() {
        logger.write_event("warn", event, fields);
    }
}

pub fn log_error(event: &str, fields: Value) {
    if let Some(logger) = LOGGER.get() {
        logger.write_event("error", event, fields);
    }
}

pub fn recent_logs(max_lines: usize) -> DiagLogSummary {
    match LOGGER.get() {
        Some(logger) => DiagLogSummary {
            log_dir: logger.dir.to_string_lossy().into_owned(),
            recent_lines: logger.tail(max_lines),
        },
        None => DiagLogSummary {
            log_dir: String::new(),
            recent_lines: Vec::new(),
        },
    }
}

/// Checks for an existing `running.lock` sentinel (indicating an unclean exit/crash) and writes a
/// fresh sentinel for the current process. Returns `true` when recovering from an unclean shutdown.
pub fn acquire_crash_sentinel(app_data_dir: &Path) -> bool {
    let _ = fs::create_dir_all(app_data_dir);
    let sentinel = app_data_dir.join("running.lock");
    let crashed = sentinel.exists();
    let payload = json!({
        "pid": std::process::id(),
        "startedAt": now_iso(),
        "version": app_version(),
    });
    if let Ok(bytes) = serde_json::to_vec(&payload) {
        let _ = fs::write(&sentinel, bytes);
    }
    if crashed {
        log_warn(
            "crash_recovery_detected",
            json!({ "pid": std::process::id() }),
        );
    } else {
        log_info("app_started", json!({ "version": app_version() }));
    }
    crashed
}

/// Removes `running.lock` on a clean shutdown.
pub fn release_crash_sentinel(app_data_dir: &Path) {
    let sentinel = app_data_dir.join("running.lock");
    let _ = fs::remove_file(&sentinel);
    log_info("app_stopped_cleanly", json!({}));
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn sentinel_detects_unclean_exit_and_clears_on_clean_shutdown() {
        let dir = tempdir().unwrap();
        assert!(!acquire_crash_sentinel(dir.path()));
        // Simulating a crash: sentinel still exists on next startup.
        assert!(acquire_crash_sentinel(dir.path()));
        // Clean shutdown clears sentinel.
        release_crash_sentinel(dir.path());
        assert!(!acquire_crash_sentinel(dir.path()));
    }

    #[test]
    fn set_app_version_overrides_default_cargo_version() {
        let cell = OnceLock::new();
        assert_eq!(version_from(&cell), env!("CARGO_PKG_VERSION"));
        set_version_in(&cell, "  0.1.273  ".to_string());
        assert_eq!(version_from(&cell), "0.1.273");
        // Subsequent calls do not overwrite once initialized.
        set_version_in(&cell, "0.1.999".to_string());
        assert_eq!(version_from(&cell), "0.1.273");
    }
}
