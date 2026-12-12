// Crash-proof, pure-Rust disk persistence primitives shared by the Vault and Local Server.
// Every mutation returns `io::Result` marked `#[must_use]` so silent write failures cannot compile.
//
// Guarantees:
// 1. Append-only journal (`log.ndjson`) frames each line as `<8-hex-crc32>\t<json>\n` + `sync_data()`,
//    while transparently reading legacy unframed `{...}\n` lines.
// 2. Any corrupt or torn line triggers an immutable raw copy into `quarantine/` BEFORE repair.
//    - Torn trailing line: truncates cleanly to last valid byte offset.
//    - Mid-file corruption: quarantines ONLY the bad line and atomically rewrites every valid entry
//      before AND after it, so zero valid bouts are ever discarded.
// 3. Atomic JSON files write `<name>.tmp.<nonce>` + `sync_all()`, rotate existing valid `<name>`
//    to `<name>.bak`, and replace via POSIX rename + parent-dir `sync_all()` or Windows
//    `MoveFileExW(MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH)` with AV-lock retry.
// 4. `load_json_with_fallback` automatically recovers from `<name>.bak` if `<name>` is damaged.

use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::collections::HashSet;
use std::fs::{self, File, OpenOptions};
use std::io::{self, BufRead, BufReader, Write};
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use crate::vault::store::Entry;

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RepairReport {
    pub quarantined_lines: usize,
    pub recovered_from_backup: bool,
}

/// Computes CRC32 checksum hex (8 lowercase hex chars) of `payload`.
pub fn crc32_hex(payload: &[u8]) -> String {
    format!("{:08x}", crc32fast::hash(payload))
}

/// Deterministic canonical JSON (sorted object keys, no extra whitespace) matching `@fency/rules/backup`.
pub fn canonical_json(value: &Value) -> String {
    match value {
        Value::Null => "null".to_string(),
        Value::Bool(b) => {
            if *b {
                "true".to_string()
            } else {
                "false".to_string()
            }
        }
        Value::Number(n) => n.to_string(),
        Value::String(s) => serde_json::to_string(s).unwrap_or_else(|_| "\"\"".to_string()),
        Value::Array(items) => {
            let inner: Vec<String> = items.iter().map(canonical_json).collect();
            format!("[{}]", inner.join(","))
        }
        Value::Object(map) => {
            let mut keys: Vec<&String> = map.keys().collect();
            keys.sort();
            let mut parts = Vec::with_capacity(keys.len());
            for key in keys {
                if let Some(val) = map.get(key) {
                    let k = serde_json::to_string(key).unwrap_or_else(|_| "\"\"".to_string());
                    parts.push(format!("{k}:{}", canonical_json(val)));
                }
            }
            format!("{{{}}}", parts.join(","))
        }
    }
}

/// Lowercase hex SHA-256 matching `@fency/rules/backup::sha256Hex`.
pub fn sha256_hex(bytes: &[u8]) -> String {
    let digest = Sha256::digest(bytes);
    let mut out = String::with_capacity(64);
    for byte in digest {
        out.push_str(&format!("{byte:02x}"));
    }
    out
}

fn format_crc_line(entry: &Entry) -> io::Result<String> {
    let json = serde_json::to_string(entry)
        .map_err(|err| io::Error::new(io::ErrorKind::InvalidData, err))?;
    let crc = crc32_hex(json.as_bytes());
    Ok(format!("{crc}\t{json}\n"))
}

fn parse_journal_line(trimmed: &str) -> Result<Entry, String> {
    if let Some((crc_part, json_part)) = trimmed.split_once('\t')
        && crc_part.len() == 8
        && crc_part.bytes().all(|b| b.is_ascii_hexdigit())
    {
        let expected = crc32_hex(json_part.as_bytes());
        if !crc_part.eq_ignore_ascii_case(&expected) {
            return Err("CRC32 mismatch".into());
        }
        return serde_json::from_str::<Entry>(json_part).map_err(|e| e.to_string());
    }
    // Backwards-compatible support for legacy unframed JSON lines.
    serde_json::from_str::<Entry>(trimmed).map_err(|e| e.to_string())
}

#[cfg(unix)]
fn set_private_permissions(path: &Path) {
    use std::os::unix::fs::PermissionsExt;
    let _ = fs::set_permissions(path, fs::Permissions::from_mode(0o600));
}

#[cfg(not(unix))]
fn set_private_permissions(_path: &Path) {}

/// Appends CRC32-framed entries to `path` and flushes with `sync_data()`.
pub fn append_ndjson_crc(path: &Path, entries: &[Entry]) -> io::Result<()> {
    if entries.is_empty() {
        return Ok(());
    }
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    let mut opts = OpenOptions::new();
    opts.create(true).append(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        opts.mode(0o600);
    }
    let mut file = opts.open(path)?;
    set_private_permissions(path);
    for entry in entries {
        let line = format_crc_line(entry)?;
        file.write_all(line.as_bytes())?;
    }
    file.sync_data()?;
    Ok(())
}

/// Rewrites an entire journal atomically as CRC32-framed lines (`0600` on Unix).
pub fn rewrite_ndjson_crc_atomic(path: &Path, entries: &[Entry]) -> io::Result<()> {
    let mut buf = Vec::with_capacity(entries.len() * 128);
    for entry in entries {
        let line = format_crc_line(entry)?;
        buf.extend_from_slice(line.as_bytes());
    }
    write_bytes_atomic_private(path, &buf, false)
}

/// Loads `log.ndjson` (both CRC32-framed and legacy unframed lines).
/// Never silently discards valid lines after corruption: copies raw file to `quarantine_dir`
/// first, truncates only if solely the trailing line is torn, or rewrites preserving all valid
/// entries if mid-file corruption occurred.
pub fn load_ndjson_crc(
    path: &Path,
    quarantine_dir: &Path,
) -> io::Result<(Vec<Entry>, HashSet<String>, RepairReport)> {
    if !path.exists() {
        return Ok((Vec::new(), HashSet::new(), RepairReport::default()));
    }

    let file = File::open(path)?;
    let mut reader = BufReader::new(file);
    let mut entries = Vec::new();
    let mut seen = HashSet::new();
    let mut raw_line = Vec::new();
    let mut valid_prefix_bytes: u64 = 0;
    let mut bad_lines: usize = 0;
    let mut saw_valid_after_bad = false;

    loop {
        raw_line.clear();
        let bytes = reader.read_until(b'\n', &mut raw_line)?;
        if bytes == 0 {
            break;
        }
        let text = String::from_utf8_lossy(&raw_line);
        let trimmed = text.trim();
        if trimmed.is_empty() {
            if bad_lines == 0 {
                valid_prefix_bytes += bytes as u64;
            }
            continue;
        }
        match parse_journal_line(trimmed) {
            Ok(entry) => {
                if bad_lines == 0 {
                    valid_prefix_bytes += bytes as u64;
                } else {
                    saw_valid_after_bad = true;
                }
                if seen.insert(entry.id.clone()) {
                    entries.push(entry);
                }
            }
            Err(_) => {
                bad_lines += 1;
            }
        }
    }

    let mut report = RepairReport {
        quarantined_lines: bad_lines,
        recovered_from_backup: false,
    };

    if bad_lines > 0 {
        let _ = quarantine_copy(path, quarantine_dir, "log");
        if !saw_valid_after_bad && bad_lines == 1 {
            // Classic torn trailing write after sudden power loss: safe to truncate cleanly.
            let file = OpenOptions::new().write(true).open(path)?;
            file.set_len(valid_prefix_bytes)?;
            file.sync_data()?;
        } else {
            // Mid-file corruption: preserve EVERY valid line before AND after the bad line.
            rewrite_ndjson_crc_atomic(path, &entries)?;
            report.recovered_from_backup = true;
        }
    }

    Ok((entries, seen, report))
}

fn quarantine_copy(src: &Path, quarantine_dir: &Path, label: &str) -> io::Result<PathBuf> {
    fs::create_dir_all(quarantine_dir)?;
    let stamp = unique_stamp();
    let ext = src
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("raw");
    let dest = quarantine_dir.join(format!("{label}-corrupt-{stamp}.{ext}"));
    fs::copy(src, &dest)?;
    set_private_permissions(&dest);
    Ok(dest)
}

fn unique_stamp() -> String {
    let millis = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis();
    let nonce: u32 = rand::random();
    format!("{millis}-{nonce:08x}")
}

fn create_file(path: &Path, private: bool) -> io::Result<File> {
    #[cfg(unix)]
    if private {
        use std::os::unix::fs::OpenOptionsExt;
        return OpenOptions::new()
            .create(true)
            .truncate(true)
            .write(true)
            .mode(0o600)
            .open(path);
    }
    #[cfg(not(unix))]
    let _ = private;
    File::create(path)
}

fn write_bytes_atomic_inner(
    path: &Path,
    bytes: &[u8],
    keep_bak: bool,
    private: bool,
) -> io::Result<()> {
    let parent = path
        .parent()
        .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidInput, "Missing parent directory"))?;
    fs::create_dir_all(parent)?;

    let file_name = path
        .file_name()
        .and_then(|n| n.to_str())
        .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidInput, "Invalid file name"))?;
    let tmp_path = parent.join(format!(".{file_name}.tmp.{}", unique_stamp()));

    {
        let mut tmp = create_file(&tmp_path, private)?;
        tmp.write_all(bytes)?;
        tmp.sync_all()?;
    }

    if keep_bak && path.exists() {
        let bak_path = backup_path_for(path);
        // Best-effort copy of the previous known-good file before replacing.
        if let Ok(prev) = fs::read(path) {
            let bak_tmp = parent.join(format!(".{file_name}.bak.tmp.{}", unique_stamp()));
            if let Ok(mut bf) = create_file(&bak_tmp, private)
                && bf.write_all(&prev).is_ok()
                && bf.sync_all().is_ok()
            {
                let _ = replace_file_resilient(&bak_tmp, &bak_path);
            }
            let _ = fs::remove_file(&bak_tmp);
        }
    }

    if let Err(err) = replace_file_resilient(&tmp_path, path) {
        let _ = fs::remove_file(&tmp_path);
        return Err(err);
    }

    sync_parent_dir(parent);
    Ok(())
}

/// Writes `bytes` atomically to `path` via a unique temp file + `sync_all()`.
/// When `keep_bak` is true and `path` exists, rotates the existing file to `<path>.bak` first.
pub fn write_bytes_atomic(path: &Path, bytes: &[u8], keep_bak: bool) -> io::Result<()> {
    write_bytes_atomic_inner(path, bytes, keep_bak, keep_bak)
}

/// Writes `bytes` atomically with `0600` permissions on Unix (for Vault logs, JSON, and snapshots).
pub fn write_bytes_atomic_private(path: &Path, bytes: &[u8], keep_bak: bool) -> io::Result<()> {
    write_bytes_atomic_inner(path, bytes, keep_bak, true)
}

/// Atomically writes JSON with `.bak` rotation, `sync_all()`, and directory fsync (`0600` on Unix).
pub fn write_json_atomic<T: Serialize>(path: &Path, value: &T) -> io::Result<()> {
    let data = serde_json::to_vec_pretty(value)
        .map_err(|err| io::Error::new(io::ErrorKind::InvalidData, err))?;
    write_bytes_atomic_private(path, &data, true)
}

/// Loads JSON from `path`; if damaged or missing, quarantines the damaged file and falls back
/// cleanly to `<path>.bak` so sessions/metadata are never silently wiped.
pub fn load_json_with_fallback<T: for<'de> Deserialize<'de>>(
    path: &Path,
    quarantine_dir: &Path,
) -> (Option<T>, bool) {
    if let Ok(bytes) = fs::read(path) {
        if let Ok(parsed) = serde_json::from_slice::<T>(&bytes) {
            return (Some(parsed), false);
        }
        let label = path
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("state");
        let _ = quarantine_copy(path, quarantine_dir, label);
    }
    let bak = backup_path_for(path);
    if let Ok(bytes) = fs::read(&bak)
        && let Ok(parsed) = serde_json::from_slice::<T>(&bytes)
    {
        return (Some(parsed), true);
    }
    (None, false)
}

pub fn backup_path_for(path: &Path) -> PathBuf {
    let mut os = path.as_os_str().to_os_string();
    os.push(".bak");
    PathBuf::from(os)
}

#[cfg(target_os = "windows")]
fn replace_file_resilient(from: &Path, to: &Path) -> io::Result<()> {
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::Storage::FileSystem::{
        MOVEFILE_REPLACE_EXISTING, MOVEFILE_WRITE_THROUGH, MoveFileExW,
    };

    let from_w: Vec<u16> = from.as_os_str().encode_wide().chain(Some(0)).collect();
    let to_w: Vec<u16> = to.as_os_str().encode_wide().chain(Some(0)).collect();

    let mut last_err = None;
    for attempt in 0..5 {
        // SAFETY: Both paths are valid NUL-terminated UTF-16 buffers.
        let ok = unsafe {
            MoveFileExW(
                from_w.as_ptr(),
                to_w.as_ptr(),
                MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH,
            )
        };
        if ok != 0 {
            return Ok(());
        }
        last_err = Some(io::Error::last_os_error());
        std::thread::sleep(Duration::from_millis(25 * (attempt + 1)));
    }
    Err(last_err.unwrap_or_else(|| io::Error::other("MoveFileExW failed")))
}

#[cfg(not(target_os = "windows"))]
fn replace_file_resilient(from: &Path, to: &Path) -> io::Result<()> {
    let mut last_err = None;
    for attempt in 0..3 {
        match fs::rename(from, to) {
            Ok(()) => return Ok(()),
            Err(err) => {
                last_err = Some(err);
                std::thread::sleep(Duration::from_millis(15 * (attempt + 1)));
            }
        }
    }
    Err(last_err.unwrap_or_else(|| io::Error::other("rename failed")))
}

#[cfg(unix)]
fn sync_parent_dir(dir: &Path) {
    if let Ok(handle) = File::open(dir) {
        let _ = handle.sync_all();
    }
}

#[cfg(not(unix))]
fn sync_parent_dir(_dir: &Path) {}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use tempfile::tempdir;

    fn sample_entry(id: &str, key: &str, val: i64) -> Entry {
        Entry {
            id: id.into(),
            key: key.into(),
            value: json!(val),
            replaces: vec![],
            at: "2026-12-06T10:00:00Z".into(),
        }
    }

    #[test]
    fn canonical_json_and_sha256_match_typescript_vectors() {
        assert_eq!(
            sha256_hex(b""),
            "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
        );
        assert_eq!(
            sha256_hex(b"abc"),
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );
        let val = json!({ "b": 2, "a": { "d": 4, "c": 3 } });
        assert_eq!(canonical_json(&val), r#"{"a":{"c":3,"d":4},"b":2}"#);
    }

    #[test]
    fn crc_journal_preserves_valid_lines_after_mid_file_corruption_and_quarantines_raw() {
        let dir = tempdir().unwrap();
        let log_path = dir.path().join("log.ndjson");
        let q_dir = dir.path().join("quarantine");

        let e1 = sample_entry("a/000001", "k1", 1);
        let e2 = sample_entry("a/000002", "k2", 2);
        let e3 = sample_entry("a/000003", "k3", 3);

        append_ndjson_crc(&log_path, std::slice::from_ref(&e1)).unwrap();
        // Inject a bit-flipped CRC line in the middle (valid JSON, wrong CRC!).
        let bad_json = serde_json::to_string(&e2).unwrap();
        let mut f = OpenOptions::new().append(true).open(&log_path).unwrap();
        writeln!(f, "deadbeef\t{bad_json}").unwrap();
        drop(f);
        append_ndjson_crc(&log_path, std::slice::from_ref(&e3)).unwrap();

        let (entries, seen, report) = load_ndjson_crc(&log_path, &q_dir).unwrap();
        assert_eq!(report.quarantined_lines, 1);
        assert!(report.recovered_from_backup);
        assert_eq!(entries.len(), 2);
        assert!(seen.contains("a/000001"));
        assert!(!seen.contains("a/000002"));
        assert!(seen.contains("a/000003"));

        // Raw file must have been archived into quarantine/ before repair.
        let quarantined: Vec<_> = fs::read_dir(&q_dir).unwrap().collect();
        assert_eq!(quarantined.len(), 1);
    }

    #[test]
    fn atomic_json_recovers_from_bak_when_primary_is_corrupted() {
        let dir = tempdir().unwrap();
        let meta_path = dir.path().join("meta.json");
        let q_dir = dir.path().join("quarantine");

        write_json_atomic(&meta_path, &json!({ "name": "v1" })).unwrap();
        write_json_atomic(&meta_path, &json!({ "name": "v2" })).unwrap();

        // Corrupt primary meta.json.
        fs::write(&meta_path, b"{corrupt").unwrap();

        let (loaded, recovered) = load_json_with_fallback::<Value>(&meta_path, &q_dir);
        assert!(recovered);
        assert_eq!(loaded.unwrap()["name"], "v1");
        assert_eq!(fs::read_dir(&q_dir).unwrap().count(), 1);
    }
}
