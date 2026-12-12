// Zero-C-dependency OS wake-lock inhibitor.
// Keeps macOS (via `caffeinate -di -w <pid>`) and Windows (via `SetThreadExecutionState`)
// awake while Local Server or Cyrano scoring machines are active so OS sleep / App Nap
// never drops referee phones, venue TVs, or pistes between rounds.

use parking_lot::Mutex;
use serde_json::json;

use crate::diag;

#[cfg(target_os = "macos")]
use std::process::{Child, Command, Stdio};
#[cfg(target_os = "windows")]
use std::sync::mpsc;

pub struct WakeLockManager {
    inner: Mutex<WakeLockState>,
}

struct WakeLockState {
    reasons: std::collections::HashSet<String>,
    #[cfg(target_os = "macos")]
    child: Option<Child>,
    #[cfg(target_os = "windows")]
    worker: Option<mpsc::Sender<bool>>,
    #[cfg(target_os = "windows")]
    active: bool,
}

impl WakeLockManager {
    pub fn new() -> Self {
        Self {
            inner: Mutex::new(WakeLockState {
                reasons: std::collections::HashSet::new(),
                #[cfg(target_os = "macos")]
                child: None,
                #[cfg(target_os = "windows")]
                worker: None,
                #[cfg(target_os = "windows")]
                active: false,
            }),
        }
    }

    pub fn set_reason(&self, reason: &str, active: bool) {
        let mut state = self.inner.lock();
        let changed = if active {
            state.reasons.insert(reason.to_string())
        } else {
            state.reasons.remove(reason)
        };
        let should_hold = !state.reasons.is_empty();
        if !changed && !should_hold {
            return;
        }
        apply_os_wakelock(&mut state, should_hold);
        if changed {
            diag::log_info(
                "wakelock_updated",
                json!({ "holding": should_hold, "reasons": state.reasons.len() }),
            );
        }
    }

    pub fn release_all(&self) {
        let mut state = self.inner.lock();
        state.reasons.clear();
        apply_os_wakelock(&mut state, false);
    }
}

impl Drop for WakeLockManager {
    fn drop(&mut self) {
        self.release_all();
    }
}

#[cfg(target_os = "macos")]
fn apply_os_wakelock(state: &mut WakeLockState, hold: bool) {
    if hold {
        if let Some(child) = state.child.as_mut() {
            match child.try_wait() {
                Ok(None) => return, // still alive
                Ok(Some(_)) | Err(_) => {
                    state.child = None;
                }
            }
        }
        let pid = std::process::id().to_string();
        if let Ok(child) = Command::new("/usr/bin/caffeinate")
            .args(["-di", "-w", &pid])
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
        {
            state.child = Some(child);
        }
    } else if let Some(mut child) = state.child.take() {
        let _ = child.kill();
        let _ = child.wait();
    }
}

#[cfg(target_os = "windows")]
fn ensure_windows_worker(state: &mut WakeLockState) -> Option<&mpsc::Sender<bool>> {
    if state.worker.is_none() {
        let (tx, rx) = mpsc::channel::<bool>();
        let spawned = std::thread::Builder::new()
            .name("fency-wakelock".into())
            .spawn(move || {
                use windows_sys::Win32::System::Power::{
                    ES_CONTINUOUS, ES_SYSTEM_REQUIRED, SetThreadExecutionState,
                };
                // Every SetThreadExecutionState call executes on this dedicated OS thread so
                // Windows' per-thread execution state is always set and cleared consistently.
                while let Ok(hold) = rx.recv() {
                    let flags = if hold {
                        ES_CONTINUOUS | ES_SYSTEM_REQUIRED
                    } else {
                        ES_CONTINUOUS
                    };
                    // SAFETY: SetThreadExecutionState is a standard Win32 power API.
                    unsafe {
                        SetThreadExecutionState(flags);
                    }
                }
                // SAFETY: Clear any held assertion when the worker shuts down.
                unsafe {
                    SetThreadExecutionState(ES_CONTINUOUS);
                }
            });
        if spawned.is_ok() {
            state.worker = Some(tx);
        }
    }
    state.worker.as_ref()
}

#[cfg(target_os = "windows")]
fn apply_os_wakelock(state: &mut WakeLockState, hold: bool) {
    if hold == state.active {
        return;
    }
    if let Some(tx) = ensure_windows_worker(state)
        && tx.send(hold).is_ok()
    {
        state.active = hold;
    }
}

#[cfg(not(any(target_os = "macos", target_os = "windows")))]
fn apply_os_wakelock(_state: &mut WakeLockState, _hold: bool) {}
