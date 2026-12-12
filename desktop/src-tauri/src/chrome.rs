// Native desktop chrome: tailored macOS menu bar (clean chrome on Windows/Linux) and
// system tray / menu-bar status item showing live LAN, OpenPiste, and sync status with
// quick tournament-day actions (Show, Live Piste Display, Backup Now, Settings, Quit).

use parking_lot::Mutex;
use std::sync::Arc;
#[cfg(target_os = "macos")]
use tauri::menu::{AboutMetadata, Submenu};
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIcon, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, Wry};

use crate::diag;
use crate::local_server::LocalServerManager;
use crate::opp2::Opp2Manager;
use crate::vault::VaultManager;

const TRAY_ID: &str = "fency-tray";

pub struct TrayController {
    tray: Mutex<Option<TrayIcon<Wry>>>,
    status_item: Mutex<Option<MenuItem<Wry>>>,
    last_summary: Mutex<String>,
}

impl TrayController {
    pub fn empty() -> Self {
        Self {
            tray: Mutex::new(None),
            status_item: Mutex::new(None),
            last_summary: Mutex::new(String::new()),
        }
    }

    /// Updates the tray tooltip and status menu line from live LAN / OPP2 / Vault state
    /// without blocking Tokio worker threads or holding mutexes across main-thread calls.
    pub fn refresh(&self, app: &AppHandle) {
        let summary = build_live_summary(app);
        {
            let mut last = self.last_summary.lock();
            if *last == summary {
                return;
            }
            *last = summary.clone();
        }
        let item = self.status_item.lock().clone();
        let tray = self.tray.lock().clone();
        if item.is_none() && tray.is_none() {
            return;
        }
        let tooltip = format!("fency.events · {summary}");
        let _ = app.run_on_main_thread(move || {
            if let Some(item) = item {
                let _ = item.set_text(&summary);
            }
            if let Some(tray) = tray {
                let _ = tray.set_tooltip(Some(&tooltip));
            }
        });
    }
}

/// Brings the active window to front: focuses `splash` if startup is still in progress so we
/// never prematurely unhide `main`, otherwise unminimizes/shows/focuses `main`.
pub fn focus_main_window(app: &AppHandle) {
    if let Some(splash) = app.get_webview_window("splash") {
        let _ = splash.show();
        let _ = splash.set_focus();
        return;
    }
    if let Some(main) = app.get_webview_window("main") {
        let _ = main.unminimize();
        let _ = main.show();
        let _ = main.set_focus();
    }
}

/// Installs a tailored native menu bar on macOS, and removes the redundant OS menu bar on
/// Windows/Linux so the custom desktop chrome renders cleanly without double headers.
pub fn install_menu(app: &AppHandle) {
    #[cfg(target_os = "macos")]
    {
        if let Ok(menu) = build_macos_menu(app) {
            let _ = app.set_menu(menu);
        }
    }
    #[cfg(not(target_os = "macos"))]
    {
        if let Some(main) = app.get_webview_window("main") {
            let _ = main.remove_menu();
        }
    }
}

#[cfg(target_os = "macos")]
fn build_macos_menu(app: &AppHandle) -> tauri::Result<Menu<Wry>> {
    let about_meta = AboutMetadata {
        name: Some("fency.events".into()),
        version: Some(diag::app_version().to_string()),
        ..Default::default()
    };
    let check_updates = MenuItem::with_id(
        app,
        "menu-check-updates",
        "Check for Updates…",
        true,
        None::<&str>,
    )?;
    let settings = MenuItem::with_id(app, "menu-settings", "Settings…", true, Some("CmdOrCtrl+,"))?;
    let app_sub = Submenu::with_items(
        app,
        "fency.events",
        true,
        &[
            &PredefinedMenuItem::about(app, Some("About fency.events"), Some(about_meta))?,
            &check_updates,
            &PredefinedMenuItem::separator(app)?,
            &settings,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::services(app, None)?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::hide(app, None)?,
            &PredefinedMenuItem::hide_others(app, None)?,
            &PredefinedMenuItem::show_all(app, None)?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::quit(app, None)?,
        ],
    )?;

    let backup_now = MenuItem::with_id(
        app,
        "menu-backup-now",
        "Backup Now",
        true,
        Some("CmdOrCtrl+Shift+B"),
    )?;
    let open_strip = MenuItem::with_id(
        app,
        "menu-open-stripview",
        "Open Live Piste Display",
        true,
        Some("CmdOrCtrl+Shift+D"),
    )?;
    let export_diag = MenuItem::with_id(
        app,
        "menu-export-diagnostics",
        "Export Diagnostics…",
        true,
        None::<&str>,
    )?;
    let file_sub = Submenu::with_items(
        app,
        "File",
        true,
        &[
            &backup_now,
            &open_strip,
            &export_diag,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::close_window(app, None)?,
        ],
    )?;

    let edit_sub = Submenu::with_items(
        app,
        "Edit",
        true,
        &[
            &PredefinedMenuItem::undo(app, None)?,
            &PredefinedMenuItem::redo(app, None)?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::cut(app, None)?,
            &PredefinedMenuItem::copy(app, None)?,
            &PredefinedMenuItem::paste(app, None)?,
            &PredefinedMenuItem::select_all(app, None)?,
        ],
    )?;

    let view_sub = Submenu::with_items(
        app,
        "View",
        true,
        &[&PredefinedMenuItem::fullscreen(app, None)?],
    )?;

    let window_sub = Submenu::with_items(
        app,
        "Window",
        true,
        &[
            &PredefinedMenuItem::minimize(app, None)?,
            &PredefinedMenuItem::maximize(app, None)?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::close_window(app, None)?,
        ],
    )?;

    Menu::with_items(app, &[&app_sub, &file_sub, &edit_sub, &view_sub, &window_sub])
}

/// Installs the system tray / macOS menu-bar status icon and stores handles in `TrayController`.
/// Menu clicks are dispatched exclusively through `Builder::on_menu_event` in `main.rs` so events
/// never fire twice (Tauri 2 registers `TrayIconBuilder::on_menu_event` globally).
pub fn install_tray(app: &AppHandle, controller: &TrayController) {
    let Ok(status_item) = MenuItem::with_id(
        app,
        "tray-status",
        format!("fency.events {}", diag::app_version()),
        false,
        None::<&str>,
    ) else {
        return;
    };
    let Ok(show_item) = MenuItem::with_id(app, "tray-show", "Show fency.events", true, None::<&str>)
    else {
        return;
    };
    let Ok(strip_item) = MenuItem::with_id(
        app,
        "menu-open-stripview",
        "Open Live Piste Display",
        true,
        None::<&str>,
    ) else {
        return;
    };
    let Ok(backup_item) = MenuItem::with_id(app, "menu-backup-now", "Backup Now", true, None::<&str>)
    else {
        return;
    };
    let Ok(settings_item) =
        MenuItem::with_id(app, "menu-settings", "Settings…", true, None::<&str>)
    else {
        return;
    };
    let Ok(quit_item) = MenuItem::with_id(app, "tray-quit", "Quit fency.events", true, None::<&str>)
    else {
        return;
    };
    let Ok(sep1) = PredefinedMenuItem::separator(app) else {
        return;
    };
    let Ok(sep2) = PredefinedMenuItem::separator(app) else {
        return;
    };
    let Ok(tray_menu) = Menu::with_items(
        app,
        &[
            &status_item,
            &sep1,
            &show_item,
            &strip_item,
            &backup_item,
            &settings_item,
            &sep2,
            &quit_item,
        ],
    ) else {
        return;
    };

    let mut builder = TrayIconBuilder::with_id(TRAY_ID)
        .menu(&tray_menu)
        .tooltip("fency.events")
        .show_menu_on_left_click(cfg!(target_os = "macos"))
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
                && !cfg!(target_os = "macos")
            {
                focus_main_window(tray.app_handle());
            }
        });

    if let Some(icon) = app.default_window_icon().cloned() {
        builder = builder.icon(icon);
    }

    if let Ok(tray) = builder.build(app) {
        *controller.status_item.lock() = Some(status_item);
        *controller.tray.lock() = Some(tray);
        controller.refresh(app);
    }
}

/// Dispatches native menu and system tray actions cleanly.
pub fn handle_menu_event(app: &AppHandle, id: &str) {
    match id {
        "tray-show" => focus_main_window(app),
        "tray-quit" => {
            crate::request_guarded_quit(app);
        }
        "menu-settings" => {
            focus_main_window(app);
            let _ = app.emit_to("main", "desktop-menu-action", "settings");
        }
        "menu-check-updates" => {
            focus_main_window(app);
            let _ = app.emit_to("main", "desktop-menu-action", "check-updates");
        }
        "menu-open-stripview" => {
            focus_main_window(app);
            let _ = app.emit_to("main", "desktop-menu-action", "open-stripview");
        }
        "menu-export-diagnostics" => {
            focus_main_window(app);
            let _ = app.emit_to("main", "desktop-menu-action", "export-diagnostics");
        }
        "menu-backup-now" => {
            let app_clone = app.clone();
            let vault = app.state::<Arc<VaultManager>>().inner().clone();
            tauri::async_runtime::spawn(async move {
                let _ = tokio::task::spawn_blocking(move || {
                    vault.snapshot_all_open("manual", false);
                })
                .await;
                let _ = app_clone.emit_to("main", "desktop-menu-action", "backup-done");
            });
        }
        _ => {}
    }
}

fn build_live_summary(app: &AppHandle) -> String {
    let mut parts: Vec<String> = Vec::new();
    let local = app.state::<LocalServerManager>();
    if local.is_running() {
        let peers = local.active_peer_count();
        parts.push(if peers == 1 {
            "LAN: 1 device".to_string()
        } else {
            format!("LAN: {peers} devices")
        });
    }
    let opp2 = app.state::<Opp2Manager>();
    if let Some(label) = opp2.tray_summary() {
        parts.push(label);
    }
    let vault = app.state::<Arc<VaultManager>>();
    let unsynced = vault.total_unsynced_entries();
    if unsynced > 0 {
        parts.push(format!("{unsynced} pending sync"));
    }
    if parts.is_empty() {
        format!("Ready ({})", diag::app_version())
    } else {
        parts.join(" · ")
    }
}
