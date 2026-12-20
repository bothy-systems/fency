// Pure-Rust MQTT 3.1.1 client for the OpenPiste Protocol (OPP2) in the fency.events desktop app.
// Connects to an MQTT broker on the venue network (default: openpiste.local:1883), subscribes to
// `openpiste/+/apparatus/#` and `openpiste/+/scoresheet/#`, forwards incoming JSON messages to the
// webview via the `opp2` Tauri event, and lets the webview publish `software/*` messages with
// QoS 0/1 and retain flags. Zero external MQTT crate dependencies for clean Mac/Windows/Linux builds.

use parking_lot::Mutex;
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::sync::Arc;
use std::time::Duration;
use tauri::{AppHandle, Emitter, State};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpStream;
use tokio::sync::{mpsc, watch};

use crate::net::{Address, local_addresses};
use crate::opp2_access::{Access, Change, Credentials, Settings};
use crate::opp2_bridge::Opp2BridgeManager;
use crate::opp2_broker::{
    BrokerRouter, EmbeddedBrokerHandle, Opp2ClientInfo, Opp2MdnsHandle, start_embedded_broker,
};
use crate::opp2_ws::DEFAULT_WS_PORT;
use crate::vault::VaultManager;
use crate::wakelock::WakeLockManager;

pub const DEFAULT_HOST: &str = "openpiste.local";
pub const DEFAULT_PORT: u16 = 1883;
const KEEP_ALIVE_SECS: u16 = 30;
const PING_INTERVAL_SECS: u64 = 15;
pub(crate) const MAX_PACKET_BYTES: usize = 256 * 1024;
const OUTBOUND_QUEUE_CAPACITY: usize = 2_048;

/// MQTT 3.1.1 §4.7.1: PUBLISH topic names MUST be non-empty, <= 65535 UTF-8 bytes, and contain no `+`, `#`, or NUL.
pub(crate) fn is_valid_publish_topic(topic: &str) -> bool {
    !topic.is_empty()
        && topic.len() <= u16::MAX as usize
        && !topic.bytes().any(|b| matches!(b, b'+' | b'#' | 0))
}

fn validate_outbound_publish(msg: &OutboundPublish) -> Result<(), String> {
    if !is_valid_publish_topic(&msg.topic) {
        return Err(format!("Invalid MQTT publish topic: {}", msg.topic));
    }
    let qos_bytes = if msg.qos > 0 { 2 } else { 0 };
    let remaining_len = 2usize
        .saturating_add(msg.topic.len())
        .saturating_add(qos_bytes)
        .saturating_add(msg.payload.len());
    if remaining_len > MAX_PACKET_BYTES {
        return Err(format!(
            "MQTT publish packet exceeds {MAX_PACKET_BYTES} byte limit"
        ));
    }
    Ok(())
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Opp2Status {
    /// "broker" (embedded local MQTT broker) or "client" (connected to an external broker)
    pub mode: String,
    /// "disconnected" | "listening" | "connecting" | "connected"
    pub state: String,
    pub host: String,
    pub port: u16,
    pub ws_port: Option<u16>,
    pub ws_problem: Option<String>,
    pub retained_count: usize,
    pub addresses: Vec<Address>,
    pub mdns_host: Option<String>,
    pub client_count: usize,
    pub clients: Vec<Opp2ClientInfo>,
    pub problem: Option<String>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Opp2Incoming {
    pub topic: String,
    pub payload: String,
    pub retained: bool,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OutboundPublish {
    pub topic: String,
    pub payload: String,
    #[serde(default = "default_pub_qos")]
    pub qos: u8,
    #[serde(default)]
    pub retain: bool,
}

fn default_pub_qos() -> u8 {
    1
}

struct ActiveClient {
    tx: mpsc::Sender<OutboundPublish>,
    shutdown: watch::Sender<bool>,
}

enum ActiveMode {
    None,
    Client(ActiveClient),
    Broker(EmbeddedBrokerHandle),
}

pub struct Opp2Manager {
    access: tokio::sync::Mutex<()>,
    inner: Arc<Mutex<Opp2Inner>>,
}

struct Opp2Inner {
    generation: u64,
    status: Opp2Status,
    active: ActiveMode,
    announced_topics: HashSet<String>,
}

impl Opp2Manager {
    pub fn new() -> Self {
        Self {
            access: tokio::sync::Mutex::new(()),
            inner: Arc::new(Mutex::new(Opp2Inner {
                generation: 0,
                status: Opp2Status {
                    mode: "broker".to_string(),
                    state: "disconnected".to_string(),
                    host: DEFAULT_HOST.to_string(),
                    port: DEFAULT_PORT,
                    ws_port: None,
                    ws_problem: None,
                    retained_count: 0,
                    addresses: Vec::new(),
                    mdns_host: None,
                    client_count: 0,
                    clients: Vec::new(),
                    problem: None,
                },
                active: ActiveMode::None,
                announced_topics: HashSet::new(),
            })),
        }
    }

    pub fn broker_router(&self) -> Option<Arc<BrokerRouter>> {
        let guard = self.inner.lock();
        match &guard.active {
            ActiveMode::Broker(b) => Some(b.router.clone()),
            ActiveMode::Client(_) | ActiveMode::None => None,
        }
    }

    pub fn status(&self) -> Opp2Status {
        let mut status = {
            let guard = self.inner.lock();
            let mut s = guard.status.clone();
            if let ActiveMode::Broker(b) = &guard.active {
                s.clients = b.router.clients_snapshot();
                s.client_count = s.clients.len();
                s.retained_count = b.router.retained_count();
            }
            s
        };
        if status.mode == "broker" {
            status.addresses = local_addresses();
        }
        status
    }

    pub fn is_active(&self) -> bool {
        let guard = self.inner.lock();
        match &guard.active {
            ActiveMode::None => false,
            ActiveMode::Client(_) => {
                matches!(guard.status.state.as_str(), "connected" | "connecting")
            }
            // An auto-started built-in broker with zero connected devices should not block
            // app quit or hold OS wake-lock; activate once any box/display connects.
            ActiveMode::Broker(_) => guard.status.client_count > 0,
        }
    }

    pub fn tray_summary(&self) -> Option<String> {
        let guard = self.inner.lock();
        match (&guard.active, guard.status.state.as_str()) {
            (ActiveMode::Broker(_), "listening") => {
                let n = guard.status.client_count;
                Some(if n == 0 {
                    format!("OPP2: :{}", guard.status.port)
                } else if n == 1 {
                    "OPP2: 1 device".to_string()
                } else {
                    format!("OPP2: {n} devices")
                })
            }
            (ActiveMode::Client(_), "connected") => Some("OPP2: connected".to_string()),
            _ => None,
        }
    }

    /// Re-advertises `openpiste.local` mDNS and emits refreshed IPv4 addresses when venue
    /// network interfaces change (e.g. Ethernet plugged in or Wi-Fi changed).
    pub async fn refresh_network(&self, app: &AppHandle) {
        let maybe_broker = {
            let mut guard = self.inner.lock();
            let generation = guard.generation;
            match &mut guard.active {
                ActiveMode::Broker(b) => Some((generation, b.port, b.ws_port, b.take_mdns())),
                _ => None,
            }
        };

        let addresses = tokio::task::spawn_blocking(local_addresses)
            .await
            .unwrap_or_default();

        if let Some((generation, port, ws_port, old_mdns)) = maybe_broker {
            let new_mdns = tokio::task::spawn_blocking(move || {
                if let Some(old) = old_mdns {
                    old.shutdown();
                }
                Opp2MdnsHandle::advertise(port, ws_port)
            })
            .await
            .ok()
            .flatten();

            let next_status = {
                let mut guard = self.inner.lock();
                if guard.generation == generation
                    && let ActiveMode::Broker(broker) = &mut guard.active
                {
                    broker.set_mdns(new_mdns);
                    let mdns_host = broker.mdns_host.clone();
                    let clients = broker.router.clients_snapshot();
                    let client_count = clients.len();
                    let retained_count = broker.router.retained_count();
                    guard.status.addresses = addresses;
                    guard.status.mdns_host = mdns_host.clone();
                    if let Some(h) = mdns_host {
                        guard.status.host = h;
                    }
                    guard.status.clients = clients;
                    guard.status.client_count = client_count;
                    guard.status.retained_count = retained_count;
                    Some(guard.status.clone())
                } else {
                    if let Some(extra) = new_mdns {
                        drop(tokio::task::spawn_blocking(move || extra.shutdown()));
                    }
                    None
                }
            };
            if let Some(status) = next_status {
                let _ = app.emit("opp2-status", status);
            }
        } else {
            let next_status = {
                let mut guard = self.inner.lock();
                if guard.status.mode == "broker" {
                    guard.status.addresses = addresses;
                    Some(guard.status.clone())
                } else {
                    None
                }
            };
            if let Some(status) = next_status {
                let _ = app.emit("opp2-status", status);
            }
        }
    }

    fn take_active_for_shutdown(guard: &mut Opp2Inner) -> Option<EmbeddedBrokerHandle> {
        guard.generation = guard.generation.wrapping_add(1);
        let topics: Vec<String> = guard.announced_topics.drain().collect();
        let prev = std::mem::replace(&mut guard.active, ActiveMode::None);
        match prev {
            ActiveMode::None => None,
            ActiveMode::Client(active) => {
                for topic in topics {
                    let _ = active.tx.try_send(OutboundPublish {
                        topic,
                        payload: "{\"online\":false}".to_string(),
                        qos: 1,
                        retain: true,
                    });
                }
                let _ = active.shutdown.send(true);
                None
            }
            ActiveMode::Broker(broker) => {
                for topic in topics {
                    broker
                        .router
                        .publish_local(&topic, br#"{"online":false}"#, 1, true);
                }
                broker.router.publish_local(
                    SOFTWARE_LWT_TOPIC,
                    SOFTWARE_LWT_PAYLOAD.as_bytes(),
                    1,
                    true,
                );
                Some(broker)
            }
        }
    }

    /// Synchronous best-effort teardown for process exit (`perform_clean_shutdown`).
    pub fn stop(&self, app: &AppHandle, wakelock: &WakeLockManager) {
        let (next, broker_to_drop) = {
            let mut guard = self.inner.lock();
            let broker_handle = Self::take_active_for_shutdown(&mut guard);
            let next = Opp2Status {
                mode: guard.status.mode.clone(),
                state: "disconnected".to_string(),
                host: guard.status.host.clone(),
                port: guard.status.port,
                ws_port: None,
                ws_problem: None,
                retained_count: 0,
                addresses: Vec::new(),
                mdns_host: None,
                client_count: 0,
                clients: Vec::new(),
                problem: None,
            };
            guard.status = next.clone();
            (next, broker_handle)
        };
        wakelock.set_reason("opp2", false);
        if let Some(broker) = broker_to_drop {
            broker.shutdown_sync();
        }
        let _ = app.emit("opp2-status", next);
    }
}

fn set_wakelock_async(wakelock: Arc<WakeLockManager>, active: bool) {
    tokio::task::spawn_blocking(move || {
        wakelock.set_reason("opp2", active);
    });
}

#[tauri::command]
pub async fn opp2_status(manager: State<'_, Opp2Manager>) -> Result<Opp2Status, String> {
    let mut status = {
        let guard = manager.inner.lock();
        let mut s = guard.status.clone();
        if let ActiveMode::Broker(b) = &guard.active {
            s.clients = b.router.clients_snapshot();
            s.client_count = s.clients.len();
            s.retained_count = b.router.retained_count();
        }
        s
    };
    if status.mode == "broker" {
        status.addresses = tokio::task::spawn_blocking(local_addresses)
            .await
            .unwrap_or_default();
    }
    Ok(status)
}

/// Replays retained `apparatus/#` and `scoresheet/#` messages stored in the embedded broker
/// so a reloaded webview or late-attaching `Opp2Session` immediately sees connected devices.
#[tauri::command]
pub fn opp2_replay_retained(manager: State<Opp2Manager>) -> Vec<Opp2Incoming> {
    let guard = manager.inner.lock();
    match &guard.active {
        ActiveMode::Broker(broker) => broker.router.retained_for_local(),
        ActiveMode::Client(_) | ActiveMode::None => Vec::new(),
    }
}

// Serialize settings edits with the entire bind, including the gap before
// the new broker becomes active. Never hold the manager lock during callbacks.
#[tauri::command]
pub async fn opp2_users(
    manager: State<'_, Opp2Manager>,
    vault: State<'_, Arc<VaultManager>>,
    change: Option<Change>,
) -> Result<Settings, String> {
    let _access = manager.access.lock().await;
    let dir = vault.app_data_dir();
    let mut access = Access::load(dir)?;
    let changed = change.is_some();
    let settings = access.settings(dir, change)?;
    if changed && let Some(router) = manager.broker_router() {
        router.replace_credentials(access.credentials());
    }
    Ok(settings)
}

/// Starts the built-in OpenPiste MQTT 3.1.1 broker on this laptop so scoring boxes, displays,
/// and tablet scoresheets connect directly with zero external Mosquitto setup.
#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn opp2_host(
    vault: State<'_, Arc<VaultManager>>,
    app: AppHandle,
    manager: State<'_, Opp2Manager>,
    bridge: State<'_, Opp2BridgeManager>,
    wakelock: State<'_, Arc<WakeLockManager>>,
    port: Option<u16>,
    ws_port: Option<u16>,
    username: Option<String>,
    password: Option<String>,
) -> Result<Opp2Status, String> {
    let port = port.filter(|&p| p > 0).unwrap_or(DEFAULT_PORT);
    // Default to 9001 for MQTT-over-WebSockets; pass wsPort: 0 to disable WebSockets explicitly.
    let resolved_ws_port = match ws_port {
        Some(0) => None,
        Some(p) => Some(p),
        None => Some(DEFAULT_WS_PORT),
    };
    let _access = manager.access.lock().await;
    let credentials = match Access::load(vault.app_data_dir())? {
        Access::Restricted {
            accounts,
            anonymous_read,
        } => Some(Credentials::Accounts {
            accounts,
            anonymous_read,
        }),
        Access::Anonymous => username
            .map(|u| u.trim().to_string())
            .filter(|u| !u.is_empty())
            .map(|u| Credentials::Shared(u, password.unwrap_or_default())),
    };

    // Stop any running Cloud Bridge attached to the previous broker router before rebinding.
    bridge.stop(&app, &wakelock);

    // Tear down any previous broker or client first and await port + mDNS release before rebinding.
    let (generation, prev_broker) = {
        let mut guard = manager.inner.lock();
        let broker = Opp2Manager::take_active_for_shutdown(&mut guard);
        (guard.generation, broker)
    };
    set_wakelock_async(wakelock.inner().clone(), false);
    if let Some(broker) = prev_broker {
        broker.shutdown_async().await;
    }

    let app_for_msg = app.clone();
    let app_for_count = app.clone();
    let inner_for_count = manager.inner.clone();
    let wakelock_for_count = wakelock.inner().clone();

    let started = start_embedded_broker(
        port,
        resolved_ws_port,
        credentials,
        Arc::new(move |incoming| {
            let _ = app_for_msg.emit("opp2", incoming);
        }),
        Arc::new(move || {
            let (maybe_status, active_clients) = {
                let mut guard = inner_for_count.lock();
                if guard.generation != generation {
                    return;
                }
                let (clients, retained_count) = match &guard.active {
                    ActiveMode::Broker(b) => {
                        (b.router.clients_snapshot(), b.router.retained_count())
                    }
                    _ => return,
                };
                let count = clients.len();
                if guard.status.client_count == count
                    && guard.status.clients == clients
                    && guard.status.retained_count == retained_count
                {
                    return;
                }
                guard.status.client_count = count;
                guard.status.clients = clients;
                guard.status.retained_count = retained_count;
                (guard.status.clone(), count > 0)
            };
            set_wakelock_async(wakelock_for_count.clone(), active_clients);
            let _ = app_for_count.emit("opp2-status", maybe_status);
        }),
    )
    .await;

    let addresses = tokio::task::spawn_blocking(local_addresses)
        .await
        .unwrap_or_default();

    let (next_status, should_emit, active_clients, superseded_broker) = match started {
        Ok(broker) => {
            let actual_port = broker.port;
            let actual_ws_port = broker.ws_port;
            let ws_problem = broker.ws_problem.clone();
            let mdns_host = broker.mdns_host.clone();
            let mut guard = manager.inner.lock();
            if guard.generation != generation {
                (guard.status.clone(), false, false, Some(broker))
            } else {
                let clients = broker.router.clients_snapshot();
                let count = clients.len();
                let retained_count = broker.router.retained_count();
                let next = Opp2Status {
                    mode: "broker".to_string(),
                    state: "listening".to_string(),
                    host: mdns_host
                        .clone()
                        .unwrap_or_else(|| DEFAULT_HOST.to_string()),
                    port: actual_port,
                    ws_port: actual_ws_port,
                    ws_problem,
                    retained_count,
                    addresses,
                    mdns_host,
                    client_count: count,
                    clients,
                    problem: None,
                };
                guard.active = ActiveMode::Broker(broker);
                guard.status = next.clone();
                (next, true, count > 0, None)
            }
        }
        Err(problem) => {
            let mut guard = manager.inner.lock();
            if guard.generation != generation {
                (guard.status.clone(), false, false, None)
            } else {
                let next = Opp2Status {
                    mode: "broker".to_string(),
                    state: "disconnected".to_string(),
                    host: DEFAULT_HOST.to_string(),
                    port,
                    ws_port: None,
                    ws_problem: None,
                    retained_count: 0,
                    addresses,
                    mdns_host: None,
                    client_count: 0,
                    clients: Vec::new(),
                    problem: Some(problem),
                };
                guard.status = next.clone();
                (next, true, false, None)
            }
        }
    };

    if let Some(broker) = superseded_broker {
        broker.shutdown_async().await;
        return Ok(manager.inner.lock().status.clone());
    }
    if active_clients {
        set_wakelock_async(wakelock.inner().clone(), true);
    }
    if should_emit {
        let _ = app.emit("opp2-status", next_status.clone());
    }
    Ok(next_status)
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn opp2_connect(
    app: AppHandle,
    manager: State<'_, Opp2Manager>,
    bridge: State<'_, Opp2BridgeManager>,
    wakelock: State<'_, Arc<WakeLockManager>>,
    host: Option<String>,
    port: Option<u16>,
    username: Option<String>,
    password: Option<String>,
) -> Result<Opp2Status, String> {
    let _access = manager.access.lock().await;
    let host = host
        .map(|h| h.trim().to_string())
        .filter(|h| !h.is_empty())
        .unwrap_or_else(|| DEFAULT_HOST.to_string());
    let port = port.filter(|&p| p > 0).unwrap_or(DEFAULT_PORT);
    let username = username
        .map(|u| u.trim().to_string())
        .filter(|u| !u.is_empty());
    let password = password.filter(|p| !p.is_empty());

    // Switching away from the built-in broker stops any Cloud Bridge tapping it.
    bridge.stop(&app, &wakelock);

    let (tx, rx) = mpsc::channel::<OutboundPublish>(OUTBOUND_QUEUE_CAPACITY);
    let (shutdown_tx, shutdown_rx) = watch::channel(false);

    // Tear down any previous connection or broker (publishing offline notices first), bump
    // generation, and install the new client atomically under the mutex.
    let (generation, next_status, prev_broker) = {
        let mut guard = manager.inner.lock();
        let broker = Opp2Manager::take_active_for_shutdown(&mut guard);
        guard.active = ActiveMode::Client(ActiveClient {
            tx,
            shutdown: shutdown_tx,
        });
        let next = Opp2Status {
            mode: "client".to_string(),
            state: "connecting".to_string(),
            host: host.clone(),
            port,
            ws_port: None,
            ws_problem: None,
            retained_count: 0,
            addresses: Vec::new(),
            mdns_host: None,
            client_count: 0,
            clients: Vec::new(),
            problem: None,
        };
        guard.status = next.clone();
        (guard.generation, next, broker)
    };
    set_wakelock_async(wakelock.inner().clone(), true);
    if let Some(broker) = prev_broker {
        broker.shutdown_async().await;
    }

    let _ = app.emit("opp2-status", next_status.clone());

    let inner = manager.inner.clone();
    let app_clone = app.clone();
    let host_clone = host.clone();
    tauri::async_runtime::spawn(async move {
        run_client_loop(
            app_clone,
            inner,
            generation,
            host_clone,
            port,
            username,
            password,
            rx,
            shutdown_rx,
        )
        .await;
    });

    Ok(next_status)
}

#[tauri::command]
pub async fn opp2_disconnect(
    app: AppHandle,
    manager: State<'_, Opp2Manager>,
    bridge: State<'_, Opp2BridgeManager>,
    wakelock: State<'_, Arc<WakeLockManager>>,
) -> Result<Opp2Status, String> {
    let _access = manager.access.lock().await;
    bridge.stop(&app, &wakelock);
    let (is_broker_mode, broker_to_drop) = {
        let mut guard = manager.inner.lock();
        let broker = Opp2Manager::take_active_for_shutdown(&mut guard);
        let is_broker = guard.status.mode == "broker";
        let next = Opp2Status {
            mode: guard.status.mode.clone(),
            state: "disconnected".to_string(),
            host: guard.status.host.clone(),
            port: guard.status.port,
            ws_port: None,
            ws_problem: None,
            retained_count: 0,
            addresses: Vec::new(),
            mdns_host: None,
            client_count: 0,
            clients: Vec::new(),
            problem: None,
        };
        guard.status = next;
        (is_broker, broker)
    };
    set_wakelock_async(wakelock.inner().clone(), false);
    if let Some(broker) = broker_to_drop {
        broker.shutdown_async().await;
    }
    let mut final_status = manager.inner.lock().status.clone();
    if is_broker_mode && final_status.mode == "broker" {
        final_status.addresses = tokio::task::spawn_blocking(local_addresses)
            .await
            .unwrap_or_default();
    }
    let _ = app.emit("opp2-status", final_status.clone());
    Ok(final_status)
}

fn note_announced_topic(announced: &mut HashSet<String>, topic: &str, payload: &str) {
    if topic.ends_with("/software/connection") {
        let is_online = payload.contains("\"online\":true") || payload.contains("\"online\": true");
        if is_online {
            announced.insert(topic.to_string());
        } else {
            announced.remove(topic);
        }
    }
}

fn dispatch_publish(guard: &mut Opp2Inner, msg: OutboundPublish) -> Result<(), String> {
    validate_outbound_publish(&msg)?;
    let qos = msg.qos.min(1);
    let retain = msg.retain;
    let topic_for_note = msg.topic.clone();
    let payload_for_note = msg.payload.clone();

    let dispatched = match &guard.active {
        ActiveMode::None => Err("OpenPiste broker is not running or connected".to_string()),
        ActiveMode::Broker(broker) => {
            broker
                .router
                .publish_local(&msg.topic, msg.payload.as_bytes(), qos, retain);
            Ok(())
        }
        ActiveMode::Client(active) => active
            .tx
            .try_send(OutboundPublish {
                topic: msg.topic,
                payload: msg.payload,
                qos,
                retain,
            })
            .map_err(|err| match err {
                mpsc::error::TrySendError::Full(_) => {
                    "OpenPiste broker outbound queue is full".to_string()
                }
                mpsc::error::TrySendError::Closed(_) => {
                    "OpenPiste broker channel closed".to_string()
                }
            }),
    };

    if dispatched.is_ok() {
        note_announced_topic(
            &mut guard.announced_topics,
            &topic_for_note,
            &payload_for_note,
        );
    }
    dispatched
}

#[tauri::command]
pub fn opp2_publish(
    manager: State<Opp2Manager>,
    topic: String,
    payload: String,
    qos: Option<u8>,
    retain: Option<bool>,
) -> Result<(), String> {
    let mut guard = manager.inner.lock();
    dispatch_publish(
        &mut guard,
        OutboundPublish {
            topic,
            payload,
            qos: qos.unwrap_or(1),
            retain: retain.unwrap_or(false),
        },
    )
}

enum BatchTarget {
    Broker(Arc<BrokerRouter>),
    Client(mpsc::Sender<OutboundPublish>),
}

/// Publishes a batch of OpenPiste Level 2/3 messages in a single async Tauri IPC call,
/// validating all topics/sizes up front and releasing the manager mutex before dispatch.
#[tauri::command]
pub async fn opp2_publish_batch(
    manager: State<'_, Opp2Manager>,
    messages: Vec<OutboundPublish>,
) -> Result<usize, String> {
    for msg in &messages {
        validate_outbound_publish(msg)?;
    }
    let target = {
        let guard = manager.inner.lock();
        match &guard.active {
            ActiveMode::None => {
                return Err("OpenPiste broker is not running or connected".to_string());
            }
            ActiveMode::Broker(broker) => BatchTarget::Broker(broker.router.clone()),
            ActiveMode::Client(active) => BatchTarget::Client(active.tx.clone()),
        }
    };

    let mut announced_updates: Vec<(String, String)> = Vec::new();
    let mut sent = 0usize;
    match target {
        BatchTarget::Broker(router) => {
            for msg in messages {
                let qos = msg.qos.min(1);
                if msg.topic.ends_with("/software/connection") {
                    announced_updates.push((msg.topic.clone(), msg.payload.clone()));
                }
                router.publish_local(&msg.topic, msg.payload.as_bytes(), qos, msg.retain);
                sent += 1;
            }
        }
        BatchTarget::Client(tx) => {
            for msg in messages {
                let qos = msg.qos.min(1);
                let is_conn = msg.topic.ends_with("/software/connection");
                let conn_note = if is_conn {
                    Some((msg.topic.clone(), msg.payload.clone()))
                } else {
                    None
                };
                tx.send_timeout(
                    OutboundPublish {
                        topic: msg.topic,
                        payload: msg.payload,
                        qos,
                        retain: msg.retain,
                    },
                    Duration::from_secs(2),
                )
                .await
                .map_err(|_| "OpenPiste broker outbound queue timed out or closed".to_string())?;
                if let Some(note) = conn_note {
                    announced_updates.push(note);
                }
                sent += 1;
            }
        }
    }

    if !announced_updates.is_empty() {
        let mut guard = manager.inner.lock();
        for (topic, payload) in announced_updates {
            note_announced_topic(&mut guard.announced_topics, &topic, &payload);
        }
    }
    Ok(sent)
}

fn update_status(
    app: &AppHandle,
    inner: &Arc<Mutex<Opp2Inner>>,
    generation: u64,
    state: &str,
    host: &str,
    port: u16,
    problem: Option<String>,
) {
    let next = Opp2Status {
        mode: "client".to_string(),
        state: state.to_string(),
        host: host.to_string(),
        port,
        ws_port: None,
        ws_problem: None,
        retained_count: 0,
        addresses: Vec::new(),
        mdns_host: None,
        client_count: 0,
        clients: Vec::new(),
        problem,
    };
    {
        let mut guard = inner.lock();
        if guard.generation != generation {
            return;
        }
        guard.status = next.clone();
    }
    let _ = app.emit("opp2-status", next);
}

#[allow(clippy::too_many_arguments)]
async fn run_client_loop(
    app: AppHandle,
    inner: Arc<Mutex<Opp2Inner>>,
    generation: u64,
    host: String,
    port: u16,
    username: Option<String>,
    password: Option<String>,
    mut outbound: mpsc::Receiver<OutboundPublish>,
    mut shutdown: watch::Receiver<bool>,
) {
    let mut backoff_secs = 1u64;
    let client_id = format!("fency-events-{:08x}", rand::random::<u32>());

    loop {
        if *shutdown.borrow() {
            break;
        }
        update_status(&app, &inner, generation, "connecting", &host, port, None);

        let connect_res = tokio::select! {
            _ = shutdown.changed() => break,
            res = tokio::time::timeout(
                Duration::from_secs(6),
                TcpStream::connect((host.as_str(), port)),
            ) => res,
        };

        let mut stream = match connect_res {
            Ok(Ok(stream)) => stream,
            Ok(Err(err)) => {
                update_status(
                    &app,
                    &inner,
                    generation,
                    "connecting",
                    &host,
                    port,
                    Some(err.to_string()),
                );
                if wait_backoff(&mut shutdown, &mut backoff_secs).await {
                    break;
                }
                continue;
            }
            Err(_) => {
                update_status(
                    &app,
                    &inner,
                    generation,
                    "connecting",
                    &host,
                    port,
                    Some("Connection timed out".to_string()),
                );
                if wait_backoff(&mut shutdown, &mut backoff_secs).await {
                    break;
                }
                continue;
            }
        };

        let _ = stream.set_nodelay(true);

        let session_result = run_mqtt_session(
            &mut stream,
            &client_id,
            username.as_deref(),
            password.as_deref(),
            &mut outbound,
            &mut shutdown,
            || {
                backoff_secs = 1;
                update_status(&app, &inner, generation, "connected", &host, port, None);
            },
            |incoming| {
                let _ = app.emit("opp2", incoming);
            },
        )
        .await;

        if *shutdown.borrow() {
            break;
        }

        let reason = session_result
            .err()
            .unwrap_or_else(|| "Disconnected".to_string());
        update_status(
            &app,
            &inner,
            generation,
            "connecting",
            &host,
            port,
            Some(reason),
        );
        if wait_backoff(&mut shutdown, &mut backoff_secs).await {
            break;
        }
    }
}

async fn wait_backoff(shutdown: &mut watch::Receiver<bool>, backoff_secs: &mut u64) -> bool {
    let delay = Duration::from_secs(*backoff_secs);
    *backoff_secs = (*backoff_secs * 2).min(10);
    tokio::select! {
        _ = shutdown.changed() => true,
        _ = tokio::time::sleep(delay) => *shutdown.borrow(),
    }
}

// ---------------------------------------------------------------------------
// Minimal MQTT 3.1.1 protocol codec + session driver
// ---------------------------------------------------------------------------

pub(crate) fn encode_remaining_length(mut len: usize, out: &mut Vec<u8>) {
    loop {
        let mut byte = (len % 128) as u8;
        len /= 128;
        if len > 0 {
            byte |= 0x80;
        }
        out.push(byte);
        if len == 0 {
            break;
        }
    }
}

pub(crate) fn push_mqtt_str(out: &mut Vec<u8>, s: &str) {
    let bytes = s.as_bytes();
    let len = bytes.len().min(u16::MAX as usize) as u16;
    out.extend_from_slice(&len.to_be_bytes());
    out.extend_from_slice(&bytes[..len as usize]);
}

const SOFTWARE_LWT_TOPIC: &str = "openpiste/fency/software/connection";
const SOFTWARE_LWT_PAYLOAD: &str = r#"{"online":false}"#;

pub(crate) fn encode_connect(
    client_id: &str,
    username: Option<&str>,
    password: Option<&str>,
) -> Vec<u8> {
    let mut body = Vec::with_capacity(128);
    push_mqtt_str(&mut body, "MQTT");
    body.push(4); // MQTT 3.1.1
    // Clean Session (0x02) + Will Flag (0x04) + Will QoS 1 (0x08) + Will Retain (0x20) per OPP2 §4.6.
    let mut flags: u8 = 0x02 | 0x04 | 0x08 | 0x20;
    if username.is_some() {
        flags |= 0x80;
    }
    if password.is_some() {
        flags |= 0x40;
    }
    body.push(flags);
    body.extend_from_slice(&KEEP_ALIVE_SECS.to_be_bytes());
    push_mqtt_str(&mut body, client_id);
    push_mqtt_str(&mut body, SOFTWARE_LWT_TOPIC);
    push_mqtt_str(&mut body, SOFTWARE_LWT_PAYLOAD);
    if let Some(user) = username {
        push_mqtt_str(&mut body, user);
    }
    if let Some(pass) = password {
        push_mqtt_str(&mut body, pass);
    }

    let mut packet = Vec::with_capacity(2 + body.len());
    packet.push(0x10); // CONNECT
    encode_remaining_length(body.len(), &mut packet);
    packet.extend_from_slice(&body);
    packet
}

pub(crate) fn encode_subscribe(packet_id: u16, filters: &[(&str, u8)]) -> Vec<u8> {
    let mut body = Vec::with_capacity(64);
    body.extend_from_slice(&packet_id.to_be_bytes());
    for &(filter, qos) in filters {
        push_mqtt_str(&mut body, filter);
        body.push(qos & 0x03);
    }
    let mut packet = Vec::with_capacity(2 + body.len());
    packet.push(0x82); // SUBSCRIBE (flags MUST be 0010)
    encode_remaining_length(body.len(), &mut packet);
    packet.extend_from_slice(&body);
    packet
}

pub(crate) fn encode_publish(
    topic: &str,
    payload: &[u8],
    qos: u8,
    retain: bool,
    packet_id: u16,
) -> Vec<u8> {
    let mut body = Vec::with_capacity(topic.len() + payload.len() + 4);
    push_mqtt_str(&mut body, topic);
    if qos > 0 {
        body.extend_from_slice(&packet_id.to_be_bytes());
    }
    body.extend_from_slice(payload);

    let mut header: u8 = 0x30;
    if qos == 1 {
        header |= 0x02;
    }
    if retain {
        header |= 0x01;
    }

    let mut packet = Vec::with_capacity(5 + body.len());
    packet.push(header);
    encode_remaining_length(body.len(), &mut packet);
    packet.extend_from_slice(&body);
    packet
}

pub(crate) fn encode_puback(packet_id: u16) -> [u8; 4] {
    let [hi, lo] = packet_id.to_be_bytes();
    [0x40, 0x02, hi, lo]
}

pub(crate) async fn read_packet<R: AsyncReadExt + Unpin>(
    reader: &mut R,
) -> Result<(u8, Vec<u8>), String> {
    let mut header = [0u8; 1];
    reader
        .read_exact(&mut header)
        .await
        .map_err(|e| e.to_string())?;

    let mut multiplier: usize = 1;
    let mut remaining: usize = 0;
    let mut found_end = false;
    for _ in 0..4 {
        let mut b = [0u8; 1];
        reader.read_exact(&mut b).await.map_err(|e| e.to_string())?;
        remaining += usize::from(b[0] & 0x7F) * multiplier;
        if (b[0] & 0x80) == 0 {
            found_end = true;
            break;
        }
        multiplier *= 128;
    }
    if !found_end {
        return Err("Malformed MQTT remaining length".to_string());
    }
    if remaining > MAX_PACKET_BYTES {
        return Err("MQTT packet exceeds maximum allowed size".to_string());
    }

    let mut payload = vec![0u8; remaining];
    if remaining > 0 {
        reader
            .read_exact(&mut payload)
            .await
            .map_err(|e| e.to_string())?;
    }
    Ok((header[0], payload))
}

pub(crate) fn decode_publish(
    header: u8,
    body: &[u8],
) -> Result<(Opp2Incoming, Option<u16>), String> {
    if body.len() < 2 {
        return Err("Truncated PUBLISH packet".to_string());
    }
    let qos = (header >> 1) & 0x03;
    let retained = (header & 0x01) != 0;
    let topic_len = usize::from(u16::from_be_bytes([body[0], body[1]]));
    let mut offset = 2 + topic_len;
    if body.len() < offset {
        return Err("Truncated PUBLISH topic".to_string());
    }
    let topic = std::str::from_utf8(&body[2..offset])
        .map_err(|_| "Invalid UTF-8 in PUBLISH topic".to_string())?
        .to_string();
    let packet_id = if qos > 0 {
        if body.len() < offset + 2 {
            return Err("Truncated PUBLISH packet id".to_string());
        }
        let id = u16::from_be_bytes([body[offset], body[offset + 1]]);
        offset += 2;
        Some(id)
    } else {
        None
    };
    let payload = String::from_utf8_lossy(&body[offset..]).into_owned();
    Ok((
        Opp2Incoming {
            topic,
            payload,
            retained,
        },
        packet_id,
    ))
}

pub(crate) fn connack_error(code: u8) -> String {
    match code {
        1 => "Broker refused protocol version".to_string(),
        2 => "Broker rejected client identifier".to_string(),
        3 => "Broker unavailable".to_string(),
        4 => "Bad broker username or password".to_string(),
        5 => "Broker rejected client (not authorized)".to_string(),
        other => format!("Broker refused connection (code {other})"),
    }
}

pub(crate) fn try_take_packet(buf: &mut Vec<u8>) -> Result<Option<(u8, Vec<u8>)>, String> {
    if buf.len() < 2 {
        return Ok(None);
    }
    let mut multiplier: usize = 1;
    let mut remaining: usize = 0;
    let mut header_len: usize = 1;
    let mut found_end = false;
    for (i, &byte) in buf.iter().enumerate().take(buf.len().min(5)).skip(1) {
        remaining += usize::from(byte & 0x7F) * multiplier;
        header_len = i + 1;
        if (byte & 0x80) == 0 {
            found_end = true;
            break;
        }
        multiplier *= 128;
    }
    if !found_end {
        if buf.len() >= 5 {
            return Err("Malformed MQTT remaining length".to_string());
        }
        return Ok(None);
    }
    if remaining > MAX_PACKET_BYTES {
        return Err("MQTT packet exceeds maximum allowed size".to_string());
    }
    let total = header_len + remaining;
    if buf.len() < total {
        return Ok(None);
    }
    let hdr = buf[0];
    let payload = buf[header_len..total].to_vec();
    buf.drain(..total);
    Ok(Some((hdr, payload)))
}

#[allow(clippy::too_many_arguments)]
async fn run_mqtt_session<FReady, FMsg>(
    stream: &mut TcpStream,
    client_id: &str,
    username: Option<&str>,
    password: Option<&str>,
    outbound: &mut mpsc::Receiver<OutboundPublish>,
    shutdown: &mut watch::Receiver<bool>,
    mut on_ready: FReady,
    mut on_message: FMsg,
) -> Result<(), String>
where
    FReady: FnMut(),
    FMsg: FnMut(Opp2Incoming),
{
    let connect = encode_connect(client_id, username, password);
    stream
        .write_all(&connect)
        .await
        .map_err(|e| e.to_string())?;

    let (hdr, body) = tokio::time::timeout(Duration::from_secs(5), read_packet(stream))
        .await
        .map_err(|_| "Timed out waiting for CONNACK".to_string())??;
    if (hdr >> 4) != 2 || body.len() < 2 {
        return Err("Unexpected response instead of CONNACK".to_string());
    }
    if body[1] != 0 {
        return Err(connack_error(body[1]));
    }

    let mut next_pid: u16 = 1;
    let sub_pid = next_pid;
    next_pid = next_pid.wrapping_add(1).max(1);
    let subscribe = encode_subscribe(
        sub_pid,
        &[
            ("openpiste/+/apparatus/#", 1),
            ("openpiste/+/scoresheet/#", 1),
        ],
    );
    stream
        .write_all(&subscribe)
        .await
        .map_err(|e| e.to_string())?;

    on_ready();

    let (mut reader, mut writer) = stream.split();
    let mut ping = tokio::time::interval(Duration::from_secs(PING_INTERVAL_SECS));
    ping.tick().await; // consume immediate first tick
    let mut awaiting_pingresp = false;
    let mut read_buf: Vec<u8> = Vec::with_capacity(4096);
    let mut chunk = [0u8; 4096];

    loop {
        tokio::select! {
            _ = shutdown.changed() => {
                // Drain any queued final offline publishes before DISCONNECT.
                while let Ok(msg) = outbound.try_recv() {
                    let pid = next_pid;
                    next_pid = next_pid.wrapping_add(1).max(1);
                    let pkt = encode_publish(&msg.topic, msg.payload.as_bytes(), msg.qos, msg.retain, pid);
                    let _ = writer.write_all(&pkt).await;
                }
                let _ = writer.write_all(&[0xE0, 0x00]).await;
                let _ = writer.shutdown().await;
                return Ok(());
            }
            _ = ping.tick() => {
                if awaiting_pingresp {
                    return Err("Broker ping timed out".to_string());
                }
                writer.write_all(&[0xC0, 0x00]).await.map_err(|e| e.to_string())?;
                awaiting_pingresp = true;
            }
            maybe_out = outbound.recv() => {
                let Some(msg) = maybe_out else {
                    let _ = writer.write_all(&[0xE0, 0x00]).await;
                    return Ok(());
                };
                let pid = next_pid;
                next_pid = next_pid.wrapping_add(1).max(1);
                let pkt = encode_publish(&msg.topic, msg.payload.as_bytes(), msg.qos, msg.retain, pid);
                writer.write_all(&pkt).await.map_err(|e| e.to_string())?;
            }
            read_res = reader.read(&mut chunk) => {
                let n = read_res.map_err(|e| e.to_string())?;
                if n == 0 {
                    return Err("Broker closed connection".to_string());
                }
                read_buf.extend_from_slice(&chunk[..n]);
                while let Some((hdr, body)) = try_take_packet(&mut read_buf)? {
                    awaiting_pingresp = false;
                    match hdr >> 4 {
                        3 => {
                            let (incoming, pid) = decode_publish(hdr, &body)?;
                            if let Some(pid) = pid {
                                writer.write_all(&encode_puback(pid)).await.map_err(|e| e.to_string())?;
                            }
                            on_message(incoming);
                        }
                        // PUBACK (4), SUBACK (9), PINGRESP (13)
                        4 | 9 | 13 => {}
                        _ => {}
                    }
                }
                if read_buf.len() > MAX_PACKET_BYTES + 5 {
                    return Err("MQTT read buffer exceeded maximum allowed size".to_string());
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::net::TcpListener;

    #[test]
    fn encodes_and_decodes_publish_qos1_retained() {
        let pkt = encode_publish(
            "openpiste/7/software/connection",
            b"{\"online\":true}",
            1,
            true,
            42,
        );
        assert_eq!(pkt[0], 0x33); // PUBLISH | QoS 1 | retain
        let (msg, pid) = decode_publish(pkt[0], &pkt[2..]).unwrap();
        assert_eq!(msg.topic, "openpiste/7/software/connection");
        assert_eq!(msg.payload, "{\"online\":true}");
        assert!(msg.retained);
        assert_eq!(pid, Some(42));
    }

    #[test]
    fn encodes_connect_with_lwt_and_optional_credentials() {
        let pkt = encode_connect("fency-test", Some("user"), Some("pass"));
        assert_eq!(pkt[0], 0x10); // CONNECT
        // Decode variable header + payload after remaining length byte.
        let mut idx = 2;
        if (pkt[1] & 0x80) != 0 {
            idx = 3;
        }
        assert_eq!(&pkt[idx..idx + 6], b"\x00\x04MQTT");
        idx += 6;
        assert_eq!(pkt[idx], 4); // MQTT 3.1.1
        idx += 1;
        // User (0x80) | Pass (0x40) | Will Retain (0x20) | Will QoS 1 (0x08) | Will Flag (0x04) | Clean (0x02)
        assert_eq!(pkt[idx], 0xEE);
        idx += 3; // skip flags + keepalive

        let read_str = |buf: &[u8], pos: &mut usize| -> String {
            let len = usize::from(u16::from_be_bytes([buf[*pos], buf[*pos + 1]]));
            *pos += 2;
            let s = std::str::from_utf8(&buf[*pos..*pos + len])
                .unwrap()
                .to_string();
            *pos += len;
            s
        };
        assert_eq!(read_str(&pkt, &mut idx), "fency-test");
        assert_eq!(read_str(&pkt, &mut idx), SOFTWARE_LWT_TOPIC);
        assert_eq!(read_str(&pkt, &mut idx), SOFTWARE_LWT_PAYLOAD);
        assert_eq!(read_str(&pkt, &mut idx), "user");
        assert_eq!(read_str(&pkt, &mut idx), "pass");
        assert_eq!(idx, pkt.len());
    }

    #[tokio::test]
    async fn round_trips_connect_subscribe_and_qos1_publish_with_local_broker() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();

        let broker = tokio::spawn(async move {
            let (mut socket, _) = listener.accept().await.unwrap();
            let (hdr, _connect_body) = read_packet(&mut socket).await.unwrap();
            assert_eq!(hdr >> 4, 1); // CONNECT
            socket.write_all(&[0x20, 0x02, 0x00, 0x00]).await.unwrap(); // CONNACK OK

            let (hdr, sub_body) = read_packet(&mut socket).await.unwrap();
            assert_eq!(hdr >> 4, 8); // SUBSCRIBE
            let pid = u16::from_be_bytes([sub_body[0], sub_body[1]]);
            socket
                .write_all(&[0x90, 0x04, (pid >> 8) as u8, pid as u8, 0x01, 0x01])
                .await
                .unwrap();

            // Send an apparatus/score PUBLISH (QoS 1, retained) to client
            let incoming = encode_publish(
                "openpiste/4/apparatus/score",
                br#"{"protocol":"OPP2","version":"1.0","seq":1,"right":{"score":5},"left":{"score":2},"priority":"N"}"#,
                1,
                true,
                7,
            );
            socket.write_all(&incoming).await.unwrap();

            // Receive client PUBACK (for packet id 7) and outbound PUBLISH in either order
            // (MQTT 3.1.1 is full-duplex and outbound was queued concurrently).
            let mut got_puback = false;
            let mut got_publish = false;
            for _ in 0..2 {
                let (hdr, body) = read_packet(&mut socket).await.unwrap();
                match hdr >> 4 {
                    4 => {
                        assert_eq!(u16::from_be_bytes([body[0], body[1]]), 7);
                        got_puback = true;
                    }
                    3 => {
                        let (pub_msg, pub_pid) = decode_publish(hdr, &body).unwrap();
                        assert_eq!(pub_msg.topic, "openpiste/4/software/control");
                        assert!(pub_msg.payload.contains("\"ACK\""));
                        if let Some(p) = pub_pid {
                            socket.write_all(&encode_puback(p)).await.unwrap();
                        }
                        got_publish = true;
                    }
                    other => panic!("unexpected packet type {other}"),
                }
            }
            assert!(got_puback && got_publish);
        });

        let mut stream = TcpStream::connect(addr).await.unwrap();
        let (tx, mut rx) = mpsc::channel(16);
        let (shutdown_tx, mut shutdown_rx) = watch::channel(false);
        let received = Arc::new(Mutex::new(Vec::<Opp2Incoming>::new()));
        let received_clone = received.clone();

        tx.try_send(OutboundPublish {
            topic: "openpiste/4/software/control".to_string(),
            payload: r#"{"protocol":"OPP2","version":"1.0","seq":1,"command":"ACK"}"#.to_string(),
            qos: 1,
            retain: false,
        })
        .unwrap();

        let tx_shutdown = shutdown_tx.clone();
        let session = tokio::spawn(async move {
            let _ = run_mqtt_session(
                &mut stream,
                "fency-test",
                None,
                None,
                &mut rx,
                &mut shutdown_rx,
                || {},
                move |msg| {
                    received_clone.lock().push(msg);
                    let _ = tx_shutdown.send(true);
                },
            )
            .await;
        });

        broker.await.unwrap();
        session.await.unwrap();

        let got = received.lock();
        assert_eq!(got.len(), 1);
        assert_eq!(got[0].topic, "openpiste/4/apparatus/score");
        assert!(got[0].retained);
    }
}
