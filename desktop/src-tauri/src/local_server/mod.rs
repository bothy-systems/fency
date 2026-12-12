// local server (fency.local) lifecycle manager and Tauri IPC commands.
// Runs a pure-Rust HTTP + SSE server inside the desktop app directly on top of the
// Single-Authority Vault so secondary DT laptops, check-in desks, referee phones, and
// venue TVs sync over the venue LAN with zero internet.

pub mod auth;
pub mod http;
pub mod mdns;

use parking_lot::Mutex;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use socket2::{Domain, Protocol, Socket, Type};
use std::collections::HashMap;
use std::net::SocketAddr;
use std::sync::Arc;
use tauri::{AppHandle, Emitter, State};
use tokio::net::TcpListener;
use tokio::sync::{broadcast, oneshot};

use crate::diag;
use crate::local_server::auth::{JoinCodes, PublicSession, RateLimiter};
use crate::local_server::http::{
    AssetLoader, LivePistesCache, LocalServerSignal, LocalServerState, router,
};
use crate::local_server::mdns::MdnsHandle;
use crate::net::{Address, local_addresses};
use crate::vault::store::{
    CaptainAllowlist, Entry, LocalServerMeta, PendingMetaOp, RefereeAllowlist,
};
use crate::vault::{ActiveLocalServerConfig, VaultManager};
use crate::wakelock::WakeLockManager;

pub const DEFAULT_LOCAL_SERVER_PORT: u16 = 50180;

struct RunningLocalServer {
    generation: u64,
    port: u16,
    state: Arc<LocalServerState>,
    host_token: String,
    host_device_prefix: String,
    shutdown: Option<oneshot::Sender<()>>,
    mdns: Option<MdnsHandle>,
}

pub struct LocalServerManager {
    next_generation: std::sync::atomic::AtomicU64,
    running: Mutex<Option<RunningLocalServer>>,
}

impl LocalServerManager {
    pub fn new() -> Self {
        Self {
            next_generation: std::sync::atomic::AtomicU64::new(1),
            running: Mutex::new(None),
        }
    }

    pub fn is_running(&self) -> bool {
        self.running.lock().is_some()
    }

    pub fn is_hosting(&self, competition_id: &str) -> bool {
        self.running
            .lock()
            .as_ref()
            .is_some_and(|server| server.state.competition_id == competition_id)
    }

    pub fn active_peer_count(&self) -> usize {
        let guard = self.running.lock();
        let Some(server) = guard.as_ref() else {
            return 0;
        };
        let store = server.state.store.lock();
        store
            .sessions
            .sessions
            .iter()
            .filter(|s| !s.is_host && !s.revoked)
            .count()
    }

    /// Broadcasts an SSE log signal when the Host laptop writes directly to the shared Vault.
    pub fn notify_log_appended(&self, competition_id: &str, position: usize) {
        let state = {
            let guard = self.running.lock();
            guard
                .as_ref()
                .filter(|server| server.state.competition_id == competition_id)
                .map(|server| server.state.clone())
        };
        if let Some(state) = state {
            state.emit(LocalServerSignal::Log { position });
            (state.notify_host)("log");
        }
    }

    /// Notifies the host uplink after metadata/pending ops changed directly in the Vault.
    pub fn notify_meta_changed(&self, competition_id: &str, meta_version: u64) {
        let state = {
            let guard = self.running.lock();
            guard
                .as_ref()
                .filter(|server| server.state.competition_id == competition_id)
                .map(|server| server.state.clone())
        };
        if let Some(state) = state {
            state.emit(LocalServerSignal::Meta { meta_version });
            (state.notify_host)("meta");
        }
    }

    /// Notifies the host uplink and connected clients after an in-place prefix rename
    /// (e.g. claiming a pre-sign-in `local.` competition under a signed-in account).
    pub fn notify_log_renamed(&self, competition_id: &str, new_host_account: Option<&str>) {
        let state = {
            let guard = self.running.lock();
            guard
                .as_ref()
                .filter(|server| server.state.competition_id == competition_id)
                .map(|server| server.state.clone())
        };
        if let Some(state) = state {
            let position = {
                let mut store = state.store.lock();
                if let Some(account) = new_host_account
                    && !account.is_empty()
                {
                    store.meta.host_account = account.to_string();
                    let _ = store.save_meta();
                }
                store.len()
            };
            state.emit(LocalServerSignal::Log { position });
            (state.notify_host)("renamed");
        }
    }

    pub fn stop_gracefully(&self, wakelock: &WakeLockManager) {
        let mut guard = self.running.lock();
        stop_locked(&mut guard);
        wakelock.set_reason("local-server", false);
    }

    /// Re-advertises `fency.local` mDNS and notifies the frontend when LAN interfaces change
    /// (e.g., Ethernet cable plugged in or venue Wi-Fi switched).
    pub async fn refresh_network(&self, app: &AppHandle) {
        let maybe_old = {
            let mut guard = self.running.lock();
            let Some(server) = guard.as_mut() else {
                return;
            };
            let comp_name = server.state.store.lock().meta.competition_name();
            let generation = server.generation;
            let port = server.port;
            let old_mdns = server.mdns.take();
            Some((generation, port, comp_name, old_mdns))
        };
        let Some((generation, port, comp_name, old_mdns)) = maybe_old else {
            return;
        };
        let new_mdns = tokio::task::spawn_blocking(move || {
            if let Some(old) = old_mdns {
                old.shutdown();
            }
            MdnsHandle::advertise(port, &comp_name)
        })
        .await
        .ok()
        .flatten();
        let displaced = {
            let mut guard = self.running.lock();
            if let Some(server) = guard.as_mut()
                && server.generation == generation
            {
                std::mem::replace(&mut server.mdns, new_mdns)
            } else {
                new_mdns
            }
        };
        if let Some(extra) = displaced {
            drop(tokio::task::spawn_blocking(move || extra.shutdown()));
        }
        let _ = app.emit("local-server-changed", "network");
    }

    /// Auto-resumes a previously active local server after an unclean exit or reboot,
    /// restoring the exact same port, join codes, and peer sessions from the Vault.
    pub async fn try_auto_resume(
        &self,
        app: AppHandle,
        vault: Arc<VaultManager>,
        wakelock: Arc<WakeLockManager>,
    ) {
        let Some(active) = vault.config_snapshot().active_local_server else {
            return;
        };
        let vault_open = vault.clone();
        let comp_id = active.competition_id.clone();
        let store_arc =
            match tokio::task::spawn_blocking(move || vault_open.get_or_open(&comp_id)).await {
                Ok(Ok(arc)) => arc,
                Ok(Err(err)) => {
                    diag::log_warn(
                        "local_server_autoresume_failed",
                        json!({ "competitionId": active.competition_id, "error": err }),
                    );
                    return;
                }
                Err(err) => {
                    diag::log_warn(
                        "local_server_autoresume_failed",
                        json!({ "competitionId": active.competition_id, "error": err.to_string() }),
                    );
                    return;
                }
            };
        match start_with_store(
            app.clone(),
            self,
            store_arc,
            &active.competition_id,
            &active.host_account,
            active.port,
            &wakelock,
        )
        .await
        {
            Ok(status) => {
                let _ = app.emit("local-server-changed", "auto-resumed");
                diag::log_info(
                    "local_server_autoresumed",
                    json!({ "competitionId": active.competition_id, "port": status.port }),
                );
            }
            Err(err) => {
                diag::log_warn(
                    "local_server_autoresume_failed",
                    json!({ "competitionId": active.competition_id, "error": err }),
                );
            }
        }
    }
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalServerStatus {
    pub running: bool,
    pub competition_id: Option<String>,
    pub competition_name: Option<String>,
    pub port: u16,
    pub addresses: Vec<Address>,
    pub mdns_host: Option<String>,
    pub host_token: Option<String>,
    pub host_device_prefix: Option<String>,
    pub join_codes: Option<JoinCodes>,
    pub referee_codes: HashMap<String, String>,
    pub display_public: bool,
    pub sessions: Vec<PublicSession>,
    pub log_count: usize,
    pub meta_version: u64,
    pub pending_meta_ops: Vec<PendingMetaOp>,
}

fn build_status(guard: &Option<RunningLocalServer>, addresses: Vec<Address>) -> LocalServerStatus {
    let Some(server) = guard else {
        return LocalServerStatus {
            running: false,
            competition_id: None,
            competition_name: None,
            port: DEFAULT_LOCAL_SERVER_PORT,
            addresses,
            mdns_host: None,
            host_token: None,
            host_device_prefix: None,
            join_codes: None,
            referee_codes: HashMap::new(),
            display_public: true,
            sessions: Vec::new(),
            log_count: 0,
            meta_version: 0,
            pending_meta_ops: Vec::new(),
        };
    };

    let store = server.state.store.lock();
    LocalServerStatus {
        running: true,
        competition_id: Some(store.meta.competition_id.clone()),
        competition_name: Some(store.meta.competition_name()),
        port: server.port,
        addresses,
        mdns_host: server.mdns.as_ref().map(|m| m.hostname.clone()),
        host_token: Some(server.host_token.clone()),
        host_device_prefix: Some(server.host_device_prefix.clone()),
        join_codes: Some(store.sessions.join_codes.clone()),
        referee_codes: store.sessions.referee_codes.clone(),
        display_public: store.sessions.display_public,
        sessions: store
            .sessions
            .sessions
            .iter()
            .filter(|s| !s.is_host && !s.revoked)
            .map(PublicSession::from)
            .collect(),
        log_count: store.len(),
        meta_version: store.meta.meta_version,
        pending_meta_ops: store.meta.pending_meta_ops.clone(),
    }
}

fn stop_locked(slot: &mut Option<RunningLocalServer>) {
    if let Some(mut old) = slot.take() {
        if let Some(tx) = old.shutdown.take() {
            let _ = tx.send(());
        }
        if let Some(m) = old.mdns.take() {
            m.shutdown();
        }
    }
}

fn make_asset_loader(app: AppHandle) -> AssetLoader {
    Arc::new(move |path: &str| {
        let resolver = app.asset_resolver();
        let asset = resolver.get(path.to_string())?;
        Some((asset.bytes.to_vec(), asset.mime_type))
    })
}

/// Binds a TCP listener on `0.0.0.0:<port>` with `SO_REUSEADDR`.
/// Never silently drifts to an ephemeral `:0` port, which would break all QR codes & TV URLs.
pub fn bind_reusable_tcp(port: u16) -> Result<TcpListener, String> {
    let socket = Socket::new(Domain::IPV4, Type::STREAM, Some(Protocol::TCP))
        .map_err(|err| format!("Could not create local server socket: {err}"))?;
    socket
        .set_reuse_address(true)
        .map_err(|err| format!("Could not configure local server socket: {err}"))?;
    socket
        .set_nonblocking(true)
        .map_err(|err| format!("Could not configure non-blocking socket: {err}"))?;
    let addr: SocketAddr = ([0, 0, 0, 0], port).into();
    socket.bind(&addr.into()).map_err(|err| {
        format!(
            "Port {port} is already in use ({err}). Close the other program using port {port} and try again."
        )
    })?;
    socket
        .listen(128)
        .map_err(|err| format!("Could not listen on port {port}: {err}"))?;
    let std_listener: std::net::TcpListener = socket.into();
    TcpListener::from_std(std_listener)
        .map_err(|err| format!("Could not register local server listener: {err}"))
}

async fn start_with_store(
    app: AppHandle,
    manager: &LocalServerManager,
    store_arc: Arc<Mutex<crate::vault::store::LocalServerStore>>,
    competition_id: &str,
    host_account: &str,
    wanted_port: u16,
    wakelock: &WakeLockManager,
) -> Result<LocalServerStatus, String> {
    let store_for_session = store_arc.clone();
    let host_account_owned = host_account.to_string();
    let (host_session, comp_name) = tokio::task::spawn_blocking(move || {
        let mut store = store_for_session.lock();
        let session = store.sessions.ensure_host_session(&host_account_owned);
        store
            .save_sessions()
            .map_err(|err| format!("Could not save local server sessions: {err}"))?;
        Ok::<_, String>((session, store.meta.competition_name()))
    })
    .await
    .map_err(|err| format!("Local server session task failed: {err}"))??;

    // Stop any previous local server (offloading mDNS teardown off Tokio worker) before rebinding.
    let old_server = manager.running.lock().take();
    if let Some(mut old) = old_server {
        if let Some(tx) = old.shutdown.take() {
            let _ = tx.send(());
        }
        if let Some(m) = old.mdns.take() {
            let _ = tokio::task::spawn_blocking(move || m.shutdown()).await;
        }
    }

    let listener = bind_reusable_tcp(wanted_port)?;
    let actual_port = listener.local_addr().map_err(|err| err.to_string())?.port();

    let (tx, _) = broadcast::channel::<LocalServerSignal>(128);
    let app_for_notify = app.clone();
    let state = Arc::new(LocalServerState {
        competition_id: competition_id.to_string(),
        store: store_arc,
        limiter: Mutex::new(RateLimiter::new()),
        pistes: Mutex::new(LivePistesCache {
            title: comp_name.clone(),
            pistes: json!([]),
        }),
        tx,
        assets: make_asset_loader(app),
        notify_host: Arc::new(move |kind: &str| {
            let _ = app_for_notify.emit("local-server-changed", kind);
        }),
    });

    let router = router(state.clone());
    let (shutdown_tx, shutdown_rx) = oneshot::channel::<()>();
    tauri::async_runtime::spawn(async move {
        let server = axum::serve(
            listener,
            router.into_make_service_with_connect_info::<SocketAddr>(),
        )
        .with_graceful_shutdown(async {
            let _ = shutdown_rx.await;
        });
        let _ = server.await;
    });

    let (mdns, addresses) = tokio::task::spawn_blocking(move || {
        let mdns = MdnsHandle::advertise(actual_port, &comp_name);
        let addresses = local_addresses();
        (mdns, addresses)
    })
    .await
    .map_err(|err| format!("Local server network setup failed: {err}"))?;
    wakelock.set_reason("local-server", true);

    let generation = manager
        .next_generation
        .fetch_add(1, std::sync::atomic::Ordering::SeqCst);
    let mut guard = manager.running.lock();
    *guard = Some(RunningLocalServer {
        generation,
        port: actual_port,
        state,
        host_token: host_session.token,
        host_device_prefix: host_session.device_prefix,
        shutdown: Some(shutdown_tx),
        mdns,
    });
    Ok(build_status(&guard, addresses))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StartArgs {
    pub competition_id: String,
    pub host_account: String,
    pub port: Option<u16>,
    pub meta: LocalServerMeta,
    #[serde(default)]
    pub initial_entries: Vec<Entry>,
}

#[tauri::command]
pub async fn local_server_start(
    app: AppHandle,
    manager: State<'_, LocalServerManager>,
    vault: State<'_, Arc<VaultManager>>,
    wakelock: State<'_, Arc<WakeLockManager>>,
    args: StartArgs,
) -> Result<LocalServerStatus, String> {
    let mut meta = args.meta;
    meta.competition_id = args.competition_id.clone();
    meta.host_account = args.host_account.clone();
    let comp_id = args.competition_id.clone();
    let initial_entries = args.initial_entries;
    let vault_open = vault.inner().clone();

    let store_arc = tokio::task::spawn_blocking(move || {
        vault_open.open_with_meta(&comp_id, meta, initial_entries)
    })
    .await
    .map_err(|err| format!("Could not open competition vault: {err}"))??;

    let wanted = args.port.unwrap_or(DEFAULT_LOCAL_SERVER_PORT);
    let status = start_with_store(
        app.clone(),
        &manager,
        store_arc,
        &args.competition_id,
        &args.host_account,
        wanted,
        &wakelock,
    )
    .await?;

    let vault_cfg = vault.inner().clone();
    let active_cfg = ActiveLocalServerConfig {
        competition_id: args.competition_id.clone(),
        host_account: args.host_account,
        port: status.port,
    };
    let _ = tokio::task::spawn_blocking(move || {
        vault_cfg.set_active_local_server(Some(active_cfg));
    })
    .await;
    let _ = app.emit("local-server-changed", "started");
    diag::log_info(
        "local_server_started",
        json!({ "competitionId": args.competition_id, "port": status.port }),
    );
    Ok(status)
}

#[tauri::command]
pub async fn local_server_stop(
    app: AppHandle,
    manager: State<'_, LocalServerManager>,
    vault: State<'_, Arc<VaultManager>>,
    wakelock: State<'_, Arc<WakeLockManager>>,
) -> Result<LocalServerStatus, String> {
    let old = manager.running.lock().take();
    let vault_cfg = vault.inner().clone();
    let addresses = tokio::task::spawn_blocking(move || {
        if let Some(mut running) = old {
            if let Some(tx) = running.shutdown.take() {
                let _ = tx.send(());
            }
            if let Some(m) = running.mdns.take() {
                m.shutdown();
            }
        }
        vault_cfg.set_active_local_server(None);
        local_addresses()
    })
    .await
    .unwrap_or_default();
    wakelock.set_reason("local-server", false);
    let _ = app.emit("local-server-changed", "stopped");
    diag::log_info("local_server_stopped", json!({}));
    let guard = manager.running.lock();
    Ok(build_status(&guard, addresses))
}

#[tauri::command]
pub async fn local_server_status(
    manager: State<'_, LocalServerManager>,
) -> Result<LocalServerStatus, String> {
    let addresses = tokio::task::spawn_blocking(local_addresses)
        .await
        .unwrap_or_default();
    let guard = manager.running.lock();
    Ok(build_status(&guard, addresses))
}

#[tauri::command]
pub fn local_server_sync_meta(
    manager: State<'_, LocalServerManager>,
    competition_id: String,
    meta: LocalServerMeta,
) -> Result<u64, String> {
    let guard = manager.running.lock();
    let server = guard.as_ref().ok_or("Local server is not running")?;
    if server.state.competition_id != competition_id {
        return Err("Different competition is hosted".into());
    }
    let meta_version = {
        let mut store = server.state.store.lock();
        store
            .refresh_meta(meta)
            .map_err(|err| format!("Could not persist metadata: {err}"))?
    };
    server.state.emit(LocalServerSignal::Meta { meta_version });
    Ok(meta_version)
}

#[tauri::command]
pub fn local_server_set_permissions(
    manager: State<'_, LocalServerManager>,
    competition_id: String,
    permissions: HashMap<String, RefereeAllowlist>,
    captain_permissions: Option<HashMap<String, CaptainAllowlist>>,
) -> Result<(), String> {
    let guard = manager.running.lock();
    let server = guard.as_ref().ok_or("Local server is not running")?;
    if server.state.competition_id != competition_id {
        return Ok(());
    }
    let mut store = server.state.store.lock();
    store.meta.referee_permissions = permissions;
    if let Some(captain_perms) = captain_permissions {
        store.meta.captain_permissions = captain_perms;
    }
    store
        .save_meta()
        .map_err(|err| format!("Could not save permissions: {err}"))
}

#[tauri::command]
pub fn local_server_push_pistes(
    manager: State<'_, LocalServerManager>,
    competition_id: String,
    title: String,
    pistes: Value,
) -> Result<(), String> {
    let guard = manager.running.lock();
    let Some(server) = guard.as_ref() else {
        return Ok(());
    };
    if server.state.competition_id != competition_id {
        return Ok(());
    }
    {
        let mut cache = server.state.pistes.lock();
        cache.title = title.clone();
        cache.pistes = pistes.clone();
    }
    server
        .state
        .emit(LocalServerSignal::Pistes { title, pistes });
    Ok(())
}

#[tauri::command]
pub async fn local_server_rotate_codes(
    manager: State<'_, LocalServerManager>,
    role: Option<String>,
    official_id: Option<String>,
) -> Result<LocalServerStatus, String> {
    let state = {
        let guard = manager.running.lock();
        let server = guard.as_ref().ok_or("Local server is not running")?;
        server.state.clone()
    };
    let addresses = tokio::task::spawn_blocking(move || -> Result<Vec<Address>, String> {
        let mut store = state.store.lock();
        store
            .sessions
            .rotate_codes(role.as_deref(), official_id.as_deref());
        store
            .save_sessions()
            .map_err(|err| format!("Could not save rotated join codes: {err}"))?;
        drop(store);
        Ok(local_addresses())
    })
    .await
    .map_err(|err| format!("Rotate codes task failed: {err}"))??;
    let guard = manager.running.lock();
    Ok(build_status(&guard, addresses))
}

#[tauri::command]
pub async fn local_server_revoke_session(
    manager: State<'_, LocalServerManager>,
    peer_id: String,
) -> Result<LocalServerStatus, String> {
    let state = {
        let guard = manager.running.lock();
        let server = guard.as_ref().ok_or("Local server is not running")?;
        server.state.clone()
    };
    let addresses = tokio::task::spawn_blocking(move || -> Result<Vec<Address>, String> {
        let revoked = {
            let mut store = state.store.lock();
            let ok = store.sessions.revoke(&peer_id);
            if ok {
                store
                    .save_sessions()
                    .map_err(|err| format!("Could not persist revoked session: {err}"))?;
            }
            ok
        };
        if revoked {
            state.emit(LocalServerSignal::Revoked { peer_id });
        }
        Ok(local_addresses())
    })
    .await
    .map_err(|err| format!("Revoke session task failed: {err}"))??;
    let guard = manager.running.lock();
    Ok(build_status(&guard, addresses))
}

#[tauri::command]
pub async fn local_server_toggle_display_public(
    manager: State<'_, LocalServerManager>,
    public: bool,
) -> Result<LocalServerStatus, String> {
    let state = {
        let guard = manager.running.lock();
        let server = guard.as_ref().ok_or("Local server is not running")?;
        server.state.clone()
    };
    let addresses = tokio::task::spawn_blocking(move || -> Result<Vec<Address>, String> {
        let mut store = state.store.lock();
        store.sessions.display_public = public;
        store
            .save_sessions()
            .map_err(|err| format!("Could not save display setting: {err}"))?;
        drop(store);
        Ok(local_addresses())
    })
    .await
    .map_err(|err| format!("Display setting task failed: {err}"))??;
    let guard = manager.running.lock();
    Ok(build_status(&guard, addresses))
}

#[tauri::command]
pub fn local_server_ack_meta_ops(
    manager: State<'_, LocalServerManager>,
    competition_id: String,
    ids: Vec<String>,
) -> Result<(), String> {
    let guard = manager.running.lock();
    let Some(server) = guard.as_ref() else {
        return Ok(());
    };
    if server.state.competition_id != competition_id {
        return Ok(());
    }
    let mut store = server.state.store.lock();
    store
        .meta
        .pending_meta_ops
        .retain(|op| !ids.contains(&op.id));
    store
        .save_meta()
        .map_err(|err| format!("Could not save acknowledged metadata ops: {err}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn bind_reusable_tcp_fails_explicitly_when_port_is_busy_instead_of_drifting() {
        let first = bind_reusable_tcp(0).unwrap();
        let port = first.local_addr().unwrap().port();
        // Second bind on the exact same occupied port must return a clear error (no silent :0 drift).
        let second = bind_reusable_tcp(port);
        assert!(second.is_err());
        let msg = second.unwrap_err();
        assert!(msg.contains(&port.to_string()));
    }
}
