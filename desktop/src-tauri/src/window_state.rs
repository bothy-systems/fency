// Window bounds and display placement persistence for the main organizer window and the
// external HDMI StripView window (`window-state.json` in app_data_dir).
// Validates saved coordinates against currently connected monitors so unplugging an external
// screen never leaves a window off-screen, auto-places fresh StripView windows on a secondary
// display, avoids early unhide/clobber races during restore, and handles mixed-DPI placement.

use parking_lot::Mutex;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;
use tauri::{PhysicalPosition, PhysicalSize, WebviewWindow};

use crate::vault::io::write_json_atomic;

const STATE_FILE: &str = "window-state.json";
const MIN_VALID_WIDTH: u32 = 480;
const MIN_VALID_HEIGHT: u32 = 360;
const TRAILING_SAVE_DELAY: Duration = Duration::from_millis(600);

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SavedWindowBounds {
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
    pub maximized: bool,
    pub fullscreen: bool,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct MonitorRect {
    x: i32,
    y: i32,
    width: u32,
    height: u32,
    is_primary: bool,
}

struct Inner {
    windows: HashMap<String, SavedWindowBounds>,
    restoring: HashSet<String>,
    deferred_show_state: HashMap<String, (bool, bool)>,
    dirty: bool,
    flush_scheduled: bool,
}

pub struct WindowStateManager {
    path: PathBuf,
    inner: Mutex<Inner>,
}

struct RestoreGuard<'a> {
    inner: &'a Mutex<Inner>,
    label: String,
}

impl Drop for RestoreGuard<'_> {
    fn drop(&mut self) {
        self.inner.lock().restoring.remove(&self.label);
    }
}

impl WindowStateManager {
    pub fn open(data_dir: &Path) -> Arc<Self> {
        let path = data_dir.join(STATE_FILE);
        let windows = std::fs::read_to_string(&path)
            .ok()
            .and_then(|raw| serde_json::from_str::<HashMap<String, SavedWindowBounds>>(&raw).ok())
            .unwrap_or_default();
        Arc::new(Self {
            path,
            inner: Mutex::new(Inner {
                windows,
                restoring: HashSet::new(),
                deferred_show_state: HashMap::new(),
                dirty: false,
                flush_scheduled: false,
            }),
        })
    }

    /// Restores persisted position/size/maximize/fullscreen for `label` if still visible on a
    /// connected monitor. Sets position BEFORE size (and re-applies size) so mixed-DPI moves
    /// land accurately. When `defer_show_state` is true (hidden `main` during `setup()`),
    /// maximize/fullscreen is deferred until `apply_deferred_state` runs after `window.show()`.
    pub fn restore_window(
        &self,
        window: &WebviewWindow,
        label: &str,
        prefer_secondary_if_unset: bool,
        defer_show_state: bool,
    ) {
        let _guard = self.begin_restore(label);
        let monitors = collect_monitors(window);
        let saved = self.inner.lock().windows.get(label).cloned();

        if let Some(bounds) = saved
            && bounds.width >= MIN_VALID_WIDTH
            && bounds.height >= MIN_VALID_HEIGHT
            && bounds_visible_on_any_monitor(&bounds, &monitors)
        {
            // Move onto the target monitor FIRST so OS DPI scaling settles before sizing.
            let _ = window.set_position(PhysicalPosition::new(bounds.x, bounds.y));
            let _ = window.set_size(PhysicalSize::new(bounds.width, bounds.height));
            let _ = window.set_position(PhysicalPosition::new(bounds.x, bounds.y));
            let _ = window.set_size(PhysicalSize::new(bounds.width, bounds.height));
            if defer_show_state {
                if bounds.maximized || bounds.fullscreen {
                    self.inner
                        .lock()
                        .deferred_show_state
                        .insert(label.to_string(), (bounds.maximized, bounds.fullscreen));
                }
            } else if bounds.fullscreen {
                let _ = window.set_fullscreen(true);
            } else if bounds.maximized {
                let _ = window.maximize();
            }
            return;
        }

        if prefer_secondary_if_unset
            && let Some((x, y, width, height)) = pick_secondary_monitor_placement(&monitors)
        {
            let _ = window.set_position(PhysicalPosition::new(x, y));
            let _ = window.set_size(PhysicalSize::new(width, height));
            let _ = window.set_position(PhysicalPosition::new(x, y));
            let _ = window.set_size(PhysicalSize::new(width, height));
            return;
        }

        let _ = window.center();
    }

    /// Applies any maximize/fullscreen state that was deferred while the window was hidden.
    pub fn apply_deferred_state(&self, window: &WebviewWindow, label: &str) {
        let Some((maximized, fullscreen)) = self.inner.lock().deferred_show_state.remove(label)
        else {
            return;
        };
        let _guard = self.begin_restore(label);
        if fullscreen {
            let _ = window.set_fullscreen(true);
        } else if maximized {
            let _ = window.maximize();
        }
    }

    fn begin_restore(&self, label: &str) -> RestoreGuard<'_> {
        self.inner.lock().restoring.insert(label.to_string());
        RestoreGuard {
            inner: &self.inner,
            label: label.to_string(),
        }
    }

    /// Records live window geometry (ignoring hidden, minimized, and restoring windows) and
    /// schedules a trailing-edge disk flush (or flushes immediately when `force_flush` is true).
    pub fn record_window(self: &Arc<Self>, window: &WebviewWindow, label: &str, force_flush: bool) {
        if !window.is_visible().unwrap_or(false) || window.is_minimized().unwrap_or(false) {
            return;
        }
        let maximized = window.is_maximized().unwrap_or(false);
        let fullscreen = window.is_fullscreen().unwrap_or(false);
        let pos = window.outer_position().ok();
        let size = window.inner_size().ok();

        let action = {
            let mut guard = self.inner.lock();
            if guard.restoring.contains(label) {
                return;
            }
            let next = compute_next_bounds(
                guard.windows.get(label),
                pos.map(|p| (p.x, p.y)),
                size.map(|s| (s.width, s.height)),
                maximized,
                fullscreen,
            );
            let Some(next) = next else {
                return;
            };
            if guard.windows.get(label) != Some(&next) {
                guard.windows.insert(label.to_string(), next);
                guard.dirty = true;
            }
            if !guard.dirty {
                None
            } else if force_flush {
                guard.dirty = false;
                guard.flush_scheduled = false;
                Some(FlushAction::Immediate(guard.windows.clone()))
            } else if !guard.flush_scheduled {
                guard.flush_scheduled = true;
                Some(FlushAction::ScheduleTrailing)
            } else {
                None
            }
        };

        match action {
            Some(FlushAction::Immediate(snapshot)) => {
                let _ = write_json_atomic(&self.path, &snapshot);
            }
            Some(FlushAction::ScheduleTrailing) => {
                let mgr = self.clone();
                tauri::async_runtime::spawn(async move {
                    tokio::time::sleep(TRAILING_SAVE_DELAY).await;
                    let _ = tokio::task::spawn_blocking(move || mgr.flush()).await;
                });
            }
            None => {}
        }
    }

    /// Flushes any pending unsaved geometry to disk (used by trailing debounce & clean shutdown).
    pub fn flush(&self) {
        let snapshot = {
            let mut guard = self.inner.lock();
            guard.flush_scheduled = false;
            if !guard.dirty {
                return;
            }
            guard.dirty = false;
            guard.windows.clone()
        };
        let _ = write_json_atomic(&self.path, &snapshot);
    }
}

enum FlushAction {
    Immediate(HashMap<String, SavedWindowBounds>),
    ScheduleTrailing,
}

fn compute_next_bounds(
    prev: Option<&SavedWindowBounds>,
    pos: Option<(i32, i32)>,
    size: Option<(u32, u32)>,
    maximized: bool,
    fullscreen: bool,
) -> Option<SavedWindowBounds> {
    let (x, y, width, height) = if (maximized || fullscreen)
        && let Some(prev) = prev
    {
        (prev.x, prev.y, prev.width, prev.height)
    } else {
        let (x, y) = pos?;
        let (width, height) = size?;
        if width < MIN_VALID_WIDTH || height < MIN_VALID_HEIGHT {
            return None;
        }
        (x, y, width, height)
    };
    Some(SavedWindowBounds {
        x,
        y,
        width,
        height,
        maximized,
        fullscreen,
    })
}

fn collect_monitors(window: &WebviewWindow) -> Vec<MonitorRect> {
    let primary = window.primary_monitor().ok().flatten().map(|m| {
        let p = m.position();
        let s = m.size();
        (p.x, p.y, s.width, s.height)
    });
    window
        .available_monitors()
        .unwrap_or_default()
        .into_iter()
        .map(|m| {
            let p = m.position();
            let s = m.size();
            let is_primary = primary == Some((p.x, p.y, s.width, s.height));
            MonitorRect {
                x: p.x,
                y: p.y,
                width: s.width,
                height: s.height,
                is_primary,
            }
        })
        .collect()
}

fn bounds_visible_on_any_monitor(bounds: &SavedWindowBounds, monitors: &[MonitorRect]) -> bool {
    if monitors.is_empty() {
        return false;
    }
    let win_left = i64::from(bounds.x);
    let win_top = i64::from(bounds.y);
    let win_right = win_left + i64::from(bounds.width);
    // Require at least the title/top band (80x40 px) to be reachable on a live monitor.
    let win_title_bottom = win_top + i64::from(bounds.height.min(80));

    monitors.iter().any(|m| {
        let mon_left = i64::from(m.x);
        let mon_top = i64::from(m.y);
        let mon_right = mon_left + i64::from(m.width);
        let mon_bottom = mon_top + i64::from(m.height);
        let overlap_w = (win_right.min(mon_right) - win_left.max(mon_left)).max(0);
        let overlap_h = (win_title_bottom.min(mon_bottom) - win_top.max(mon_top)).max(0);
        overlap_w >= 80 && overlap_h >= 40
    })
}

fn pick_secondary_monitor_placement(monitors: &[MonitorRect]) -> Option<(i32, i32, u32, u32)> {
    let secondary = monitors.iter().find(|m| !m.is_primary)?;
    let width = ((u64::from(secondary.width) * 9) / 10)
        .max(u64::from(MIN_VALID_WIDTH))
        .min(u64::from(secondary.width)) as u32;
    let height = ((u64::from(secondary.height) * 9) / 10)
        .max(u64::from(MIN_VALID_HEIGHT))
        .min(u64::from(secondary.height)) as u32;
    let x = secondary.x + ((secondary.width.saturating_sub(width)) / 2) as i32;
    let y = secondary.y + ((secondary.height.saturating_sub(height)) / 2) as i32;
    Some((x, y, width, height))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_saved_bounds_against_live_monitors_and_rejects_unplugged_display() {
        let primary = MonitorRect {
            x: 0,
            y: 0,
            width: 1920,
            height: 1080,
            is_primary: true,
        };
        let on_primary = SavedWindowBounds {
            x: 100,
            y: 80,
            width: 1280,
            height: 800,
            maximized: false,
            fullscreen: false,
        };
        let on_unplugged_hdmi = SavedWindowBounds {
            x: 2000,
            y: 50,
            width: 1280,
            height: 720,
            maximized: false,
            fullscreen: true,
        };

        assert!(bounds_visible_on_any_monitor(&on_primary, &[primary]));
        assert!(!bounds_visible_on_any_monitor(&on_unplugged_hdmi, &[primary]));
    }

    #[test]
    fn picks_secondary_monitor_for_fresh_stripview_when_hdmi_is_attached() {
        let monitors = [
            MonitorRect {
                x: 0,
                y: 0,
                width: 1440,
                height: 900,
                is_primary: true,
            },
            MonitorRect {
                x: 1440,
                y: 0,
                width: 1920,
                height: 1080,
                is_primary: false,
            },
        ];
        let placed = pick_secondary_monitor_placement(&monitors).expect("secondary placement");
        assert_eq!(placed, (1536, 54, 1728, 972));
        assert!(pick_secondary_monitor_placement(&monitors[..1]).is_none());
    }

    #[test]
    fn preserves_normal_bounds_when_maximized_or_fullscreen_and_rejects_tiny_sizes() {
        let normal = SavedWindowBounds {
            x: 120,
            y: 90,
            width: 1280,
            height: 800,
            maximized: false,
            fullscreen: false,
        };
        let max = compute_next_bounds(Some(&normal), Some((0, 0)), Some((1920, 1080)), true, false)
            .expect("maximized bounds");
        assert_eq!((max.x, max.y, max.width, max.height), (120, 90, 1280, 800));
        assert!(max.maximized && !max.fullscreen);

        let full =
            compute_next_bounds(Some(&max), Some((0, 0)), Some((1920, 1080)), false, true)
                .expect("fullscreen bounds");
        assert_eq!((full.x, full.y, full.width, full.height), (120, 90, 1280, 800));
        assert!(full.fullscreen);

        assert!(
            compute_next_bounds(None, Some((0, 0)), Some((200, 100)), false, false).is_none(),
            "tiny transient window sizes must be ignored"
        );
    }
}
