// Cross-platform, zero-dependency single-instance guard for fency.events desktop.
// Prevents a second launch from colliding on Cyrano UDP :50100, OpenPiste MQTT :1883,
// Venue LAN HTTP :50180, or the local Vault directory. Instead, the second launch wakes
// and focuses the already-running main window over loopback TCP with a per-session token.

use rand::Rng;
use serde::{Deserialize, Serialize};
use std::fs::{File, OpenOptions};
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{SocketAddr, TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

const INSTANCE_LOCK_FILE: &str = "instance.lock";
const INSTANCE_INFO_FILE: &str = "instance.json";
const WAKE_CONNECT_TIMEOUT: Duration = Duration::from_millis(400);
const WAKE_IO_TIMEOUT: Duration = Duration::from_millis(500);

#[derive(Debug, Serialize, Deserialize)]
struct InstanceInfo {
    port: u16,
    token: String,
    pid: u32,
}

/// Result of attempting to become the single running desktop instance.
pub enum AcquireResult {
    /// This process owns the single-instance lock for its lifetime.
    Primary(SingleInstanceGuard),
    /// Another live instance already holds the lock (and has been signaled to focus).
    Secondary,
    /// Lock file could not be opened (broken permissions / read-only dir); fail open so we
    /// never silently prevent the organizer from launching the app.
    Unavailable(String),
}

/// Held for the lifetime of the primary desktop process. Dropping releases the OS file lock,
/// stops the loopback wakeup listener, and removes `instance.json`.
pub struct SingleInstanceGuard {
    _lock_file: File,
    info_path: PathBuf,
    port: u16,
    stop: Arc<AtomicBool>,
}

impl Drop for SingleInstanceGuard {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::SeqCst);
        // Unblock the blocking accept() loop cleanly if a wakeup listener was bound.
        if self.port != 0 {
            let addr = SocketAddr::from(([127, 0, 0, 1], self.port));
            let _ = TcpStream::connect_timeout(&addr, Duration::from_millis(100));
        }
        let _ = std::fs::remove_file(&self.info_path);
    }
}

/// Attempts to become the single running instance for `data_dir`.
pub fn acquire<F>(data_dir: &Path, on_wake: F) -> AcquireResult
where
    F: Fn() + Send + Sync + 'static,
{
    if let Err(err) = std::fs::create_dir_all(data_dir) {
        return AcquireResult::Unavailable(err.to_string());
    }
    let lock_path = data_dir.join(INSTANCE_LOCK_FILE);
    let info_path = data_dir.join(INSTANCE_INFO_FILE);

    let lock_file = match OpenOptions::new()
        .read(true)
        .write(true)
        .create(true)
        .truncate(false)
        .open(&lock_path)
    {
        Ok(file) => file,
        Err(err) => {
            return AcquireResult::Unavailable(err.to_string());
        }
    };

    match lock_file.try_lock() {
        Ok(()) => {}
        Err(std::fs::TryLockError::WouldBlock) => {
            // Another instance holds the lock. Retry briefly in case it is still writing instance.json.
            for _ in 0..4 {
                if notify_existing(&info_path) {
                    return AcquireResult::Secondary;
                }
                std::thread::sleep(Duration::from_millis(75));
            }
            return AcquireResult::Secondary;
        }
        Err(std::fs::TryLockError::Error(_)) => {
            // Advisory locking unsupported on this filesystem; fall back to probing instance.json.
            if notify_existing(&info_path) {
                return AcquireResult::Secondary;
            }
        }
    }

    let listener = match TcpListener::bind("127.0.0.1:0") {
        Ok(l) => l,
        Err(_) => {
            return AcquireResult::Primary(SingleInstanceGuard {
                _lock_file: lock_file,
                info_path,
                port: 0,
                stop: Arc::new(AtomicBool::new(true)),
            });
        }
    };
    let port = listener.local_addr().map(|a| a.port()).unwrap_or(0);
    let token = random_hex_token();

    let info = InstanceInfo {
        port,
        token: token.clone(),
        pid: std::process::id(),
    };
    write_private_json(&info_path, &info);

    let stop = Arc::new(AtomicBool::new(false));
    let stop_for_thread = stop.clone();
    let on_wake = Arc::new(on_wake);

    std::thread::spawn(move || {
        for incoming in listener.incoming() {
            if stop_for_thread.load(Ordering::SeqCst) {
                break;
            }
            let Ok(mut stream) = incoming else {
                continue;
            };
            let _ = stream.set_read_timeout(Some(WAKE_IO_TIMEOUT));
            let _ = stream.set_write_timeout(Some(WAKE_IO_TIMEOUT));
            let mut line = String::new();
            let mut reader = BufReader::new(&stream);
            let read_ok = reader.by_ref().take(128).read_line(&mut line).is_ok();
            if read_ok && line.trim() == format!("WAKE {token}") {
                let _ = stream.write_all(b"OK\n");
                let _ = stream.flush();
                on_wake();
            }
        }
    });

    AcquireResult::Primary(SingleInstanceGuard {
        _lock_file: lock_file,
        info_path,
        port,
        stop,
    })
}

/// Writes `instance.json` atomically without leaving a `.bak` file holding stale tokens.
fn write_private_json(path: &Path, info: &InstanceInfo) {
    let Ok(bytes) = serde_json::to_vec(info) else {
        return;
    };
    let tmp = path.with_extension("json.tmp");
    let file_res = {
        let mut opts = OpenOptions::new();
        opts.write(true).create(true).truncate(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            opts.mode(0o600);
        }
        opts.open(&tmp)
    };
    if let Ok(mut file) = file_res
        && file.write_all(&bytes).is_ok()
        && file.sync_all().is_ok()
    {
        let _ = std::fs::rename(&tmp, path);
    }
}

fn notify_existing(info_path: &Path) -> bool {
    let Ok(raw) = std::fs::read_to_string(info_path) else {
        return false;
    };
    let Ok(info) = serde_json::from_str::<InstanceInfo>(&raw) else {
        return false;
    };
    if info.port == 0 || info.token.is_empty() {
        return false;
    }
    let addr = SocketAddr::from(([127, 0, 0, 1], info.port));
    let Ok(mut stream) = TcpStream::connect_timeout(&addr, WAKE_CONNECT_TIMEOUT) else {
        return false;
    };
    let _ = stream.set_read_timeout(Some(WAKE_IO_TIMEOUT));
    let _ = stream.set_write_timeout(Some(WAKE_IO_TIMEOUT));
    if stream
        .write_all(format!("WAKE {}\n", info.token).as_bytes())
        .is_err()
    {
        return false;
    }
    let _ = stream.flush();
    let mut reply = String::new();
    let mut reader = BufReader::new(stream);
    reader.by_ref().take(64).read_line(&mut reply).is_ok() && reply.trim() == "OK"
}

fn random_hex_token() -> String {
    let mut bytes = [0u8; 16];
    rand::rng().fill(&mut bytes);
    let mut out = String::with_capacity(32);
    for byte in bytes {
        out.push_str(&format!("{byte:02x}"));
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::AtomicUsize;

    #[test]
    fn second_instance_wakes_primary_and_yields_then_drop_releases_lock() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let wakes = Arc::new(AtomicUsize::new(0));
        let wakes_clone = wakes.clone();

        let primary = match acquire(tmp.path(), move || {
            wakes_clone.fetch_add(1, Ordering::SeqCst);
        }) {
            AcquireResult::Primary(guard) => guard,
            _ => panic!("first instance must acquire lock"),
        };
        assert!(
            !tmp.path().join("instance.json.bak").exists(),
            "instance.json must not leave stale .bak token files"
        );

        assert!(
            matches!(acquire(tmp.path(), || {}), AcquireResult::Secondary),
            "second instance must defer to primary"
        );
        assert_eq!(
            wakes.load(Ordering::SeqCst),
            1,
            "primary instance should receive wakeup signal"
        );

        drop(primary);
        assert!(
            matches!(acquire(tmp.path(), || {}), AcquireResult::Primary(_)),
            "new instance should acquire lock after primary exits"
        );
    }

    #[test]
    fn unwritable_lock_location_returns_unavailable_instead_of_secondary() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let blocker_file = tmp.path().join("not-a-directory");
        std::fs::write(&blocker_file, b"occupied").expect("write file");
        assert!(
            matches!(acquire(&blocker_file, || {}), AcquireResult::Unavailable(_)),
            "broken lock path must fail open as Unavailable, never Secondary"
        );
    }
}
