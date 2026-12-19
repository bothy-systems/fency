// fency.events desktop app:
// - Single-Authority pure-Rust Vault (`vault/`) for always-on disk persistence, CRC32 journals,
//   rolling + milestone `.fency` snapshots, and optional USB / folder mirroring.
// - Supervised Cyrano UDP actor (`cyrano.rs`, `:50100`) and OPP2 MQTT client (`opp2.rs`).
// - Embedded Venue LAN local server (`local_server/`, HTTP + SSE `:50180`) sharing the Vault.
// - Crash-aware, competition-safe updater, OS wake-lock, safe CloseRequested guard, and
//   PII-free rotating crash/diagnostics log (`diag.rs`).
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
#![cfg_attr(not(test), deny(clippy::unwrap_used, clippy::expect_used))]
#![deny(unused_must_use)]

mod chrome;
mod cyrano;
mod diag;
mod local_server;
mod net;
mod opp2;
mod opp2_access;
mod opp2_bridge;
mod opp2_broker;
mod opp2_ws;
mod single_instance;
mod time;
mod vault;
mod wakelock;
mod window_state;

use parking_lot::Mutex;
use serde::Serialize;
use serde_json::{Value, json};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;
use tauri::{
    AppHandle, Emitter, Manager, RunEvent, State, WebviewUrl, WebviewWindow, WebviewWindowBuilder,
    WindowEvent,
};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};
use tauri_plugin_updater::UpdaterExt;
use tokio::sync::oneshot;

use crate::chrome::TrayController;
use crate::cyrano::{
    CyranoManager, cyrano_retry_bind, cyrano_send, cyrano_start, cyrano_status, cyrano_stop,
};
use crate::local_server::{
    LocalServerManager, local_server_ack_meta_ops, local_server_push_pistes,
    local_server_revoke_session, local_server_rotate_codes, local_server_set_permissions,
    local_server_start, local_server_status, local_server_stop, local_server_sync_meta,
    local_server_toggle_display_public,
};
use crate::opp2::{
    Opp2Manager, opp2_connect, opp2_disconnect, opp2_host, opp2_publish, opp2_publish_batch,
    opp2_replay_retained, opp2_status,
};
use crate::opp2_bridge::{
    Opp2BridgeManager, opp2_bridge_start, opp2_bridge_status, opp2_bridge_stop,
};
use crate::single_instance::{AcquireResult, SingleInstanceGuard};
use crate::vault::{
    VaultManager, vault_cache_clear_prefix, vault_cache_read, vault_cache_write,
    vault_clear_dead_letter_meta_ops, vault_clear_mirror_dir, vault_config_get,
    vault_dead_letter_meta_op, vault_delete_competition, vault_delete_tournament,
    vault_export_backup_file,
    vault_export_diagnostics, vault_import_archive, vault_list_dead_letter_meta_ops,
    vault_list_snapshots, vault_log_all, vault_log_append, vault_log_rename,
    vault_pick_import_file, vault_pick_mirror_dir, vault_read_snapshot,
    vault_retry_dead_letter_meta_ops, vault_set_tournament_lock, vault_set_unsynced_count,
    vault_snapshot_now, vault_status, vault_sync_cursor_get, vault_sync_cursor_set,
    vault_sync_meta,
};
use crate::wakelock::WakeLockManager;
use crate::window_state::WindowStateManager;

struct SingleInstanceHolder(Mutex<Option<SingleInstanceGuard>>);

struct PendingUpdateState(Mutex<Option<String>>);

impl PendingUpdateState {
    fn new() -> Self {
        Self(Mutex::new(None))
    }

    fn set(&self, version: Option<String>) {
        *self.0.lock() = version;
    }

    fn get(&self) -> Option<String> {
        self.0.lock().clone()
    }
}

struct UpdateGate {
    skip_tx: Mutex<Option<oneshot::Sender<()>>>,
}

impl UpdateGate {
    fn new() -> (Self, oneshot::Receiver<()>) {
        let (tx, rx) = oneshot::channel();
        (
            Self {
                skip_tx: Mutex::new(Some(tx)),
            },
            rx,
        )
    }

    fn skip(&self) {
        if let Some(tx) = self.skip_tx.lock().take() {
            let _ = tx.send(());
        }
    }
}

struct ShutdownGuard {
    allow_close: AtomicBool,
    prompting: AtomicBool,
    shutdown_done: AtomicBool,
}

impl ShutdownGuard {
    fn new() -> Self {
        Self {
            allow_close: AtomicBool::new(false),
            prompting: AtomicBool::new(false),
            shutdown_done: AtomicBool::new(false),
        }
    }
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct UpdateCheckResult {
    available: bool,
    version: Option<String>,
    problem: Option<String>,
}

#[tauri::command]
fn skip_update(gate: State<'_, UpdateGate>) {
    diag::log_info("updater_skipped_by_user", json!({}));
    gate.skip();
}

#[tauri::command]
fn desktop_pending_update(pending: State<'_, PendingUpdateState>) -> Option<String> {
    pending.get()
}

#[tauri::command]
async fn desktop_check_for_update(app: AppHandle) -> UpdateCheckResult {
    let builder = match app
        .updater_builder()
        .timeout(Duration::from_secs(8))
        .build()
    {
        Ok(b) => b,
        Err(err) => {
            return UpdateCheckResult {
                available: false,
                version: None,
                problem: Some(err.to_string()),
            };
        }
    };
    let pending = app.state::<PendingUpdateState>();
    match builder.check().await {
        Ok(Some(found)) => {
            pending.set(Some(found.version.clone()));
            let _ = app.emit_to("main", "desktop-update-available", &found.version);
            UpdateCheckResult {
                available: true,
                version: Some(found.version),
                problem: None,
            }
        }
        Ok(None) => {
            pending.set(None);
            let _ = app.emit_to("main", "desktop-update-available", Option::<String>::None);
            UpdateCheckResult {
                available: false,
                version: None,
                problem: None,
            }
        }
        Err(err) => UpdateCheckResult {
            available: false,
            version: None,
            problem: Some(err.to_string()),
        },
    }
}

#[tauri::command]
async fn desktop_install_update(
    app: AppHandle,
    vault: State<'_, Arc<VaultManager>>,
) -> Result<(), String> {
    let updater = app
        .updater_builder()
        .timeout(Duration::from_secs(10))
        .build()
        .map_err(|err| err.to_string())?;
    let Some(mut update) = updater.check().await.map_err(|err| err.to_string())? else {
        return Ok(());
    };
    update.timeout = Some(Duration::from_secs(90));
    update
        .download_and_install(|_, _| {}, || {})
        .await
        .map_err(|err| err.to_string())?;
    let v = vault.inner().clone();
    let _ = tokio::task::spawn_blocking(move || {
        v.snapshot_all_open("pre-update", true);
    })
    .await;
    if let Some(ws) = app.try_state::<Arc<WindowStateManager>>() {
        ws.flush();
    }
    diag::release_crash_sentinel(vault.app_data_dir());
    if let Some(holder) = app.try_state::<SingleInstanceHolder>() {
        holder.0.lock().take();
    }
    app.restart();
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct StripViewSnapshot {
    competition_id: String,
    title: String,
    pistes: Value,
}

struct StripViewCache {
    latest: Mutex<Option<StripViewSnapshot>>,
}

impl StripViewCache {
    fn new() -> Self {
        Self {
            latest: Mutex::new(None),
        }
    }
}

/// Opens (or focuses & navigates) a dedicated external-display StripView window so the organizer
/// can project live pistes onto an HDMI screen while continuing to run the tournament on main.
#[tauri::command]
fn desktop_open_strip_window(app: AppHandle, url: String, title: String) -> Result<(), String> {
    let trimmed = url.trim();
    let allowed = trimmed.starts_with("/pistes/")
        || trimmed == "/opp3"
        || trimmed.starts_with("/opp3?");
    if !allowed || trimmed.contains("..") || trimmed.starts_with("//") {
        return Err("Display window URL must be a /pistes/ or /opp3 app path".into());
    }
    let clean_title = if title.trim().is_empty() {
        "Live Pistes · fency.events".to_string()
    } else {
        title.trim().to_string()
    };
    if let Some(existing) = app.get_webview_window("stripview") {
        let _ = existing.set_title(&clean_title);
        let _ = existing.unminimize();
        let _ = existing.show();
        let _ = existing.set_focus();
        let _ = app.emit_to("stripview", "stripview-navigate", trimmed);
        return Ok(());
    }
    let rel = trimmed.trim_start_matches('/');
    let win = WebviewWindowBuilder::new(&app, "stripview", WebviewUrl::App(PathBuf::from(rel)))
        .title(&clean_title)
        .inner_size(1280.0, 720.0)
        .min_inner_size(640.0, 400.0)
        .visible(false)
        .build()
        .map_err(|err| format!("Could not open display window: {err}"))?;
    #[cfg(not(target_os = "macos"))]
    {
        let _ = win.remove_menu();
    }
    if let Some(ws) = app.try_state::<Arc<WindowStateManager>>() {
        ws.restore_window(&win, "stripview", true, false);
    } else {
        let _ = win.center();
    }
    let _ = win.show();
    let _ = win.set_focus();
    Ok(())
}

/// Caches and pushes live piste state directly to an open external StripView window (so
/// multi-window StripView stays live and race-free even when Local Server is not running).
#[tauri::command]
fn desktop_push_strip_pistes(
    app: AppHandle,
    cache: State<'_, StripViewCache>,
    competition_id: String,
    title: String,
    pistes: Value,
) {
    let snapshot = StripViewSnapshot {
        competition_id,
        title,
        pistes,
    };
    *cache.latest.lock() = Some(snapshot.clone());
    if app.get_webview_window("stripview").is_some() {
        let _ = app.emit_to("stripview", "stripview-pistes", snapshot);
    }
}

/// Read-only snapshot fetch for the external StripView window on mount (eliminates mount races).
#[tauri::command]
fn stripview_get_pistes(
    cache: State<'_, StripViewCache>,
    competition_id: String,
) -> Option<StripViewSnapshot> {
    cache
        .latest
        .lock()
        .as_ref()
        .filter(|snap| snap.competition_id == competition_id)
        .cloned()
}

/// Updates the OS window title for the main window dynamically as the organizer switches views.
#[tauri::command]
fn desktop_set_window_title(window: WebviewWindow, title: String) {
    let clean = title.trim();
    if !clean.is_empty() {
        let _ = window.set_title(clean);
    }
}

/// Saves a generated export file (CSV, XML, TXT, SVG, JSON) via the native OS Save dialog,
/// because macOS WKWebView silently ignores `<a href="blob:..." download>` clicks.
#[tauri::command]
async fn desktop_save_file(app: AppHandle, name: String, content: String) -> Result<bool, String> {
    let clean_name = name
        .trim()
        .rsplit(['/', '\\'])
        .next()
        .unwrap_or("export.txt")
        .trim();
    let suggested = if clean_name.is_empty() {
        "export.txt"
    } else {
        clean_name
    };
    let mut builder = app.dialog().file().set_file_name(suggested);
    if let Some(ext) = Path::new(suggested).extension().and_then(|e| e.to_str()) {
        let ext_lower = ext.to_ascii_lowercase();
        let label = match ext_lower.as_str() {
            "csv" => "CSV",
            "xml" => "XML",
            "txt" => "Text",
            "svg" => "SVG",
            "json" => "JSON",
            _ => ext,
        };
        builder = builder.add_filter(label, &[ext_lower.as_str()]);
    }
    let (tx, rx) = oneshot::channel();
    builder.save_file(move |picked| {
        let _ = tx.send(picked);
    });
    let Some(file_path) = rx.await.ok().flatten() else {
        return Ok(false);
    };
    let dest = file_path
        .into_path()
        .map_err(|err| format!("Could not resolve selected file path: {err}"))?;
    let bytes = content.into_bytes();
    tokio::task::spawn_blocking(move || {
        vault::io::write_bytes_atomic(&dest, &bytes, false)
            .map_err(|err| format!("Could not write file: {err}"))
    })
    .await
    .map_err(|err| format!("File save task failed: {err}"))??;
    Ok(true)
}

/// Opens the OS print dialog on the calling webview window (needed on macOS WKWebView where
/// JavaScript `window.print()` is a no-op).
#[tauri::command]
fn desktop_print(window: WebviewWindow) -> Result<(), String> {
    window
        .print()
        .map_err(|err| format!("Could not open print dialog: {err}"))
}

/// Performs a quiet, read-only update check (NEVER downloads or restarts) and notifies the main
/// status bar when a newer desktop release is ready to install after the competition.
async fn check_update_quietly(app: &AppHandle) {
    let Ok(updater) = app
        .updater_builder()
        .timeout(Duration::from_secs(6))
        .build()
    else {
        return;
    };
    match updater.check().await {
        Ok(Some(found)) => {
            if let Some(pending) = app.try_state::<PendingUpdateState>() {
                pending.set(Some(found.version.clone()));
            }
            let _ = app.emit_to("main", "desktop-update-available", &found.version);
        }
        Ok(None) => {
            if let Some(pending) = app.try_state::<PendingUpdateState>() {
                pending.set(None);
            }
            let _ = app.emit_to("main", "desktop-update-available", Option::<String>::None);
        }
        Err(_) => {}
    }
}

/// Checks for and installs an update before the main window opens, bounded by a strict download
/// timeout and immediately cancellable via `skip_update`. Skipped automatically on crash recovery
/// or when Tournament Lock / an active competition today is detected.
async fn startup_update(
    app: &AppHandle,
    vault: &Arc<VaultManager>,
    skip_rx: oneshot::Receiver<()>,
) {
    if vault.recovered_from_crash() {
        diag::log_info("updater_skipped_crash_recovery", json!({}));
        return;
    }
    let v = vault.clone();
    let paused = tokio::task::spawn_blocking(move || v.should_pause_startup_updates())
        .await
        .unwrap_or(false);
    if paused {
        diag::log_info("updater_skipped_tournament_lock", json!({}));
        // Still run a quiet, non-installing check in the background so the status bar can show
        // a subtle "Update ready" pill without ever interrupting live tournament operations.
        let app_bg = app.clone();
        tauri::async_runtime::spawn(async move {
            tokio::time::sleep(Duration::from_secs(5)).await;
            check_update_quietly(&app_bg).await;
        });
        return;
    }

    let work = async {
        let Ok(updater) = app
            .updater_builder()
            .timeout(Duration::from_secs(5))
            .build()
        else {
            return;
        };
        let Ok(Some(mut update)) = updater.check().await else {
            return;
        };
        let _ = app.emit_to("splash", "update-available", &update.version);
        update.timeout = Some(Duration::from_secs(45));
        let mut got = 0usize;
        let downloaded = tokio::time::timeout(
            Duration::from_secs(60),
            update.download_and_install(
                |chunk, total| {
                    got += chunk;
                    if let Some(total) = total.filter(|t| *t > 0) {
                        let _ = app.emit_to("splash", "updating", got as f64 / total as f64);
                    }
                },
                || {},
            ),
        )
        .await;
        if let Ok(Ok(())) = downloaded {
            diag::release_crash_sentinel(vault.app_data_dir());
            if let Some(holder) = app.try_state::<SingleInstanceHolder>() {
                holder.0.lock().take();
            }
            app.restart();
        } else {
            diag::log_warn("updater_download_timed_out_or_failed", json!({}));
        }
    };

    tokio::select! {
        _ = work => {}
        _ = skip_rx => {}
    }
}

async fn start_sequence(app: AppHandle, skip_rx: oneshot::Receiver<()>) {
    let vault = app.state::<Arc<VaultManager>>().inner().clone();
    startup_update(&app, &vault, skip_rx).await;

    // Auto-resume any previously hosted Local Server so peers reconnect on the same port & codes.
    let wakelock = app.state::<Arc<WakeLockManager>>().inner().clone();
    let local_server = app.state::<LocalServerManager>();
    local_server
        .try_auto_resume(app.clone(), vault.clone(), wakelock)
        .await;

    if let Some(main) = app.get_webview_window("main") {
        let _ = main.show();
        if let Some(ws) = app.try_state::<Arc<WindowStateManager>>() {
            ws.apply_deferred_state(&main, "main");
        }
        let _ = main.set_focus();
    }
    if let Some(splash) = app.get_webview_window("splash") {
        let _ = splash.close();
    }
    if let Some(tray) = app.try_state::<Arc<TrayController>>() {
        tray.refresh(&app);
    }
}

/// Shared quit flow used by the system tray "Quit fency.events" action so active tournaments,
/// LAN peers, scoring machines, or unsynced entries ALWAYS show the ShutdownGuard confirmation.
pub(crate) fn request_guarded_quit(app: &AppHandle) {
    let guard = app.state::<ShutdownGuard>();
    if guard.allow_close.load(Ordering::SeqCst) {
        perform_clean_shutdown(app);
        app.exit(0);
        return;
    }
    let reasons = active_shutdown_reasons(app);
    if reasons.is_empty() {
        guard.allow_close.store(true, Ordering::SeqCst);
        perform_clean_shutdown(app);
        app.exit(0);
        return;
    }
    chrome::focus_main_window(app);
    prompt_shutdown_confirmation(app.clone(), reasons, |app| {
        app.exit(0);
    });
}

fn perform_clean_shutdown(app: &AppHandle) {
    let guard = app.state::<ShutdownGuard>();
    if guard.shutdown_done.swap(true, Ordering::SeqCst) {
        return;
    }
    if let Some(ws) = app.try_state::<Arc<WindowStateManager>>() {
        if let Some(main) = app.get_webview_window("main") {
            ws.record_window(&main, "main", true);
        }
        if let Some(strip) = app.get_webview_window("stripview") {
            ws.record_window(&strip, "stripview", true);
        }
        ws.flush();
    }
    let vault = app.state::<Arc<VaultManager>>();
    let wakelock = app.state::<Arc<WakeLockManager>>();
    let cyrano = app.state::<Arc<CyranoManager>>();
    let opp2 = app.state::<Opp2Manager>();
    let opp2_bridge = app.state::<Opp2BridgeManager>();
    let local_server = app.state::<LocalServerManager>();

    vault.snapshot_all_open("shutdown", true);
    local_server.stop_gracefully(&wakelock);
    vault.set_active_local_server(None);
    cyrano.stop();
    opp2_bridge.stop(app, &wakelock);
    opp2.stop(app, &wakelock);
    wakelock.release_all();
    if let Some(strip) = app.get_webview_window("stripview") {
        let _ = strip.close();
    }
    diag::release_crash_sentinel(vault.app_data_dir());
    if let Some(holder) = app.try_state::<SingleInstanceHolder>() {
        holder.0.lock().take();
    }
}

fn active_shutdown_reasons(app: &AppHandle) -> Vec<String> {
    let local_server = app.state::<LocalServerManager>();
    let cyrano = app.state::<Arc<CyranoManager>>();
    let opp2 = app.state::<Opp2Manager>();
    let opp2_bridge = app.state::<Opp2BridgeManager>();
    let vault = app.state::<Arc<VaultManager>>();
    let hosting = local_server.is_running();
    let peers = local_server.active_peer_count();
    let machines_active = cyrano.is_recently_active() || opp2.is_active();
    let bridge_active = opp2_bridge.is_active();
    let unsynced = vault.total_unsynced_entries();

    let mut reasons = Vec::new();
    if hosting {
        if peers > 0 {
            reasons.push(format!(
                "Local server is running with {peers} connected device(s)."
            ));
        } else {
            reasons.push("Local server is running.".to_string());
        }
    }
    if machines_active {
        reasons.push("Scoring machines are actively connected.".to_string());
    }
    if bridge_active {
        reasons.push("OpenPiste federation cloud bridge is actively relaying.".to_string());
    }
    if unsynced > 0 {
        let noun = if unsynced == 1 { "entry" } else { "entries" };
        reasons.push(format!(
            "{unsynced} {noun} have not yet synced to fency.events."
        ));
    }
    reasons
}

fn prompt_shutdown_confirmation<F>(app: AppHandle, reasons: Vec<String>, on_confirm: F)
where
    F: FnOnce(&AppHandle) + Send + 'static,
{
    let guard = app.state::<ShutdownGuard>();
    if guard.prompting.swap(true, Ordering::SeqCst) {
        return;
    }
    let message = format!(
        "{}\n\nYour tournament data is backed up on disk. Close fency.events anyway?",
        reasons.join(" ")
    );
    let app_for_dialog = app.clone();
    app.dialog()
        .message(message)
        .title("Tournament active")
        .kind(MessageDialogKind::Warning)
        .buttons(MessageDialogButtons::OkCancelCustom(
            "Close anyway".to_string(),
            "Keep running".to_string(),
        ))
        .show(move |confirmed| {
            let guard = app_for_dialog.state::<ShutdownGuard>();
            guard.prompting.store(false, Ordering::SeqCst);
            if confirmed {
                guard.allow_close.store(true, Ordering::SeqCst);
                perform_clean_shutdown(&app_for_dialog);
                on_confirm(&app_for_dialog);
            }
        });
}

fn resolve_fallback_data_dir() -> PathBuf {
    std::env::temp_dir().join("fency-events-desktop")
}

fn main() {
    let (update_gate, skip_rx) = UpdateGate::new();
    let cyrano_mgr = CyranoManager::new();
    let wakelock_mgr = Arc::new(WakeLockManager::new());

    let build_result = tauri::Builder::default()
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .manage(update_gate)
        .manage(PendingUpdateState::new())
        .manage(ShutdownGuard::new())
        .manage(StripViewCache::new())
        .manage(cyrano_mgr.clone())
        .manage(wakelock_mgr.clone())
        .manage(LocalServerManager::new())
        .manage(Opp2Manager::new())
        .manage(Opp2BridgeManager::new())
        .invoke_handler(tauri::generate_handler![
            skip_update,
            desktop_check_for_update,
            desktop_install_update,
            desktop_pending_update,
            desktop_open_strip_window,
            desktop_push_strip_pistes,
            desktop_set_window_title,
            desktop_save_file,
            desktop_print,
            stripview_get_pistes,
            cyrano_send,
            cyrano_status,
            cyrano_retry_bind,
            cyrano_start,
            cyrano_stop,
            opp2_status,
            opp2_host,
            opp2::opp2_users,
            opp2_connect,
            opp2_disconnect,
            opp2_publish,
            opp2_publish_batch,
            opp2_replay_retained,
            opp2_bridge_status,
            opp2_bridge_start,
            opp2_bridge_stop,
            local_server_start,
            local_server_stop,
            local_server_status,
            local_server_sync_meta,
            local_server_set_permissions,
            local_server_push_pistes,
            local_server_rotate_codes,
            local_server_revoke_session,
            local_server_toggle_display_public,
            local_server_ack_meta_ops,
            vault_log_all,
            vault_log_append,
            vault_log_rename,
            vault_delete_tournament,
            vault_delete_competition,
            vault_cache_read,
            vault_cache_write,
            vault_cache_clear_prefix,
            vault_sync_meta,
            vault_sync_cursor_get,
            vault_sync_cursor_set,
            vault_set_unsynced_count,
            vault_dead_letter_meta_op,
            vault_list_dead_letter_meta_ops,
            vault_retry_dead_letter_meta_ops,
            vault_clear_dead_letter_meta_ops,
            vault_status,
            vault_snapshot_now,
            vault_list_snapshots,
            vault_read_snapshot,
            vault_export_backup_file,
            vault_pick_import_file,
            vault_import_archive,
            vault_config_get,
            vault_set_tournament_lock,
            vault_pick_mirror_dir,
            vault_clear_mirror_dir,
            vault_export_diagnostics,
        ])
        .on_menu_event(|app, event| {
            chrome::handle_menu_event(app, event.id().as_ref());
        })
        .setup(move |app| {
            diag::set_app_version(app.package_info().version.to_string());
            let data_dir = app
                .path()
                .app_data_dir()
                .unwrap_or_else(|_| resolve_fallback_data_dir());

            // Enforce single running instance before opening the Vault or binding Cyrano/OPP2/LAN ports.
            let wake_app = app.handle().clone();
            let mut lock_warning: Option<String> = None;
            let instance_guard = match single_instance::acquire(&data_dir, move || {
                chrome::focus_main_window(&wake_app);
            }) {
                AcquireResult::Primary(guard) => Some(guard),
                AcquireResult::Secondary => std::process::exit(0),
                AcquireResult::Unavailable(err) => {
                    lock_warning = Some(err);
                    None
                }
            };
            app.manage(SingleInstanceHolder(Mutex::new(instance_guard)));

            if let Some(splash) = app.get_webview_window("splash") {
                let _ = splash.show();
            }
            let _ = app.emit_to("splash", "app-version", diag::app_version());

            chrome::install_menu(app.handle());
            let window_state = WindowStateManager::open(&data_dir);
            if let Some(main) = app.get_webview_window("main") {
                window_state.restore_window(&main, "main", false, true);
            }
            app.manage(window_state);

            diag::init(&data_dir);
            if let Some(err) = lock_warning {
                diag::log_warn("single_instance_lock_unavailable", json!({ "error": err }));
            }
            let recovered = diag::acquire_crash_sentinel(&data_dir);
            let vault_mgr = VaultManager::open(data_dir, recovered);
            app.manage(vault_mgr.clone());

            let tray = Arc::new(TrayController::empty());
            chrome::install_tray(app.handle(), &tray);
            app.manage(tray.clone());

            // Start supervised Cyrano UDP actor (never kills thread on transient OS errors).
            let _ = cyrano_mgr.start(app.handle().clone(), wakelock_mgr.clone());

            // Background 5-minute dirty snapshot + USB mirror task (runs on blocking pool so
            // gzip + fsync + USB I/O never stalls the Tokio runtime or LAN HTTP/SSE requests).
            let bg_vault = vault_mgr.clone();
            tauri::async_runtime::spawn(async move {
                let mut ticker = tokio::time::interval(Duration::from_secs(300));
                ticker.tick().await; // skip immediate tick at t=0
                loop {
                    ticker.tick().await;
                    let v = bg_vault.clone();
                    let _ = tokio::task::spawn_blocking(move || {
                        v.snapshot_all_open("auto", true);
                    })
                    .await;
                }
            });

            // Background network interface hot-plug watcher (10s): compares cheap `if_addrs`
            // IPv4 snapshots first so macOS never forks `networksetup` while interfaces are idle.
            let net_app = app.handle().clone();
            let net_tray = tray.clone();
            tauri::async_runtime::spawn(async move {
                let mut prev_raw = tokio::task::spawn_blocking(net::raw_ipv4_snapshot)
                    .await
                    .unwrap_or_default();
                let mut prev_addrs = tokio::task::spawn_blocking(net::local_addresses)
                    .await
                    .unwrap_or_default();
                let mut ticker = tokio::time::interval(Duration::from_secs(10));
                ticker.tick().await;
                loop {
                    ticker.tick().await;
                    let current_raw = tokio::task::spawn_blocking(net::raw_ipv4_snapshot)
                        .await
                        .unwrap_or_default();
                    if current_raw == prev_raw {
                        continue;
                    }
                    prev_raw = current_raw;
                    let current_addrs = tokio::task::spawn_blocking(net::local_addresses)
                        .await
                        .unwrap_or_default();
                    if current_addrs != prev_addrs {
                        prev_addrs = current_addrs;
                        diag::log_info(
                            "network_interfaces_changed",
                            json!({ "count": prev_addrs.len() }),
                        );
                        let ls = net_app.state::<LocalServerManager>();
                        ls.refresh_network(&net_app).await;
                        let opp2 = net_app.state::<Opp2Manager>();
                        opp2.refresh_network(&net_app).await;
                        net_tray.refresh(&net_app);
                        let _ = net_app.emit("network-changed", &prev_addrs);
                    }
                }
            });

            // Lightweight 15s tray status summary refresh (LAN peers, OPP2 boxes, pending sync).
            let tray_app = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                let mut ticker = tokio::time::interval(Duration::from_secs(15));
                ticker.tick().await;
                loop {
                    ticker.tick().await;
                    tray.refresh(&tray_app);
                }
            });

            // Quiet read-only update check every 6 hours so long-running tournament laptops notice
            // new releases in the status bar without ever interrupting live competition play.
            let upd_app = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                let mut ticker = tokio::time::interval(Duration::from_secs(6 * 3600));
                ticker.tick().await;
                loop {
                    ticker.tick().await;
                    check_update_quietly(&upd_app).await;
                }
            });

            // Launch startup update check / auto-resume / window reveal.
            tauri::async_runtime::spawn(start_sequence(app.handle().clone(), skip_rx));
            Ok(())
        })
        .on_window_event(|window, event| {
            let label = window.label().to_string();
            if label != "main" && label != "stripview" {
                return;
            }
            let app = window.app_handle().clone();
            match event {
                WindowEvent::Moved(_) | WindowEvent::Resized(_) => {
                    if let Some(ws) = app.try_state::<Arc<WindowStateManager>>()
                        && let Some(wv) = app.get_webview_window(&label)
                    {
                        ws.record_window(&wv, &label, false);
                    }
                }
                WindowEvent::CloseRequested { api, .. } => {
                    if let Some(ws) = app.try_state::<Arc<WindowStateManager>>()
                        && let Some(wv) = app.get_webview_window(&label)
                    {
                        ws.record_window(&wv, &label, true);
                    }
                    if label != "main" {
                        return;
                    }
                    let guard = app.state::<ShutdownGuard>();
                    if guard.allow_close.load(Ordering::SeqCst) {
                        return;
                    }

                    let reasons = active_shutdown_reasons(&app);
                    if reasons.is_empty() {
                        perform_clean_shutdown(&app);
                        return;
                    }

                    api.prevent_close();
                    let win_for_dialog = window.clone();
                    prompt_shutdown_confirmation(app, reasons, move |_| {
                        let _ = win_for_dialog.close();
                    });
                }
                _ => {}
            }
        })
        .build(tauri::generate_context!());

    let app = match build_result {
        Ok(app) => app,
        Err(err) => {
            diag::log_error("tauri_build_failed", json!({ "error": err.to_string() }));
            std::process::exit(1);
        }
    };

    app.run(|app_handle, event| {
        if let RunEvent::ExitRequested { api, code, .. } = event {
            let guard = app_handle.state::<ShutdownGuard>();
            if code.is_some() || guard.allow_close.load(Ordering::SeqCst) {
                perform_clean_shutdown(app_handle);
                return;
            }
            let reasons = active_shutdown_reasons(app_handle);
            if reasons.is_empty() {
                perform_clean_shutdown(app_handle);
                return;
            }
            api.prevent_exit();
            prompt_shutdown_confirmation(app_handle.clone(), reasons, |app| {
                app.exit(0);
            });
        }
    });
}

#[cfg(test)]
mod tests {
    use std::collections::BTreeSet;
    use std::path::Path;

    #[test]
    fn tauri_commands_match_build_manifest_and_capabilities() {
        let root = Path::new(env!("CARGO_MANIFEST_DIR"));
        let main_rs = std::fs::read_to_string(root.join("src/main.rs")).unwrap();
        let build_rs = std::fs::read_to_string(root.join("build.rs")).unwrap();

        let handler_block = main_rs
            .split("tauri::generate_handler![")
            .nth(1)
            .and_then(|rest| rest.split("])").next())
            .expect("generate_handler! block in src/main.rs");
        let handler_cmds: BTreeSet<String> = handler_block
            .lines()
            .map(|line| line.split("//").next().unwrap_or("").trim().trim_end_matches(','))
            .filter(|s| !s.is_empty())
            .map(|s| s.rsplit("::").next().unwrap_or(s).to_string())
            .collect();

        let manifest_block = build_rs
            .split(".commands(&[")
            .nth(1)
            .and_then(|rest| rest.split("])").next())
            .expect(".commands(&[...]) block in build.rs");
        let manifest_cmds: BTreeSet<String> = manifest_block
            .lines()
            .filter_map(|line| {
                let s = line.trim().trim_end_matches(',');
                s.strip_prefix('"').and_then(|v| v.strip_suffix('"'))
            })
            .map(ToString::to_string)
            .collect();

        assert_eq!(
            handler_cmds, manifest_cmds,
            "src/main.rs generate_handler! and build.rs AppManifest::commands must match 1:1"
        );

        let mut granted: BTreeSet<String> = BTreeSet::new();
        for entry in std::fs::read_dir(root.join("capabilities")).unwrap() {
            let path = entry.unwrap().path();
            if path.extension().and_then(|e| e.to_str()) != Some("json") {
                continue;
            }
            let json: serde_json::Value =
                serde_json::from_str(&std::fs::read_to_string(&path).unwrap()).unwrap();
            if let Some(perms) = json.get("permissions").and_then(|v| v.as_array()) {
                for perm in perms.iter().filter_map(|v| v.as_str()) {
                    granted.insert(perm.to_string());
                }
            }
        }

        for cmd in &handler_cmds {
            let perm = format!("allow-{}", cmd.replace('_', "-"));
            assert!(
                granted.contains(&perm),
                "Tauri command `{cmd}` is missing capability permission `{perm}` in capabilities/*.json"
            );
        }
    }
}
