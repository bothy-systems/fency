// Pure-Rust embedded MQTT 3.1.1 broker for OpenPiste (OPP2) in the fency.events desktop app.
// Mirrors the zero-config Cyrano UX: OpenPiste ESP32 scoring boxes, displays, and tablet
// scoresheets connect directly to the DT laptop on port 1883 (or `openpiste.local` via mDNS)
// with no separate Mosquitto install required. Also bridges `openpiste/+/apparatus/#` and
// `openpiste/+/scoresheet/#` in-process to Fency's `Opp2Session`.

use mdns_sd::{IfKind, ServiceDaemon, ServiceInfo};
use parking_lot::Mutex;
use serde::Serialize;
use socket2::{Domain, Protocol, Socket, Type};
use std::collections::{HashMap, HashSet, VecDeque};
use std::net::{Ipv4Addr, SocketAddr, SocketAddrV4};
use std::sync::Arc;
use std::sync::atomic::{AtomicU16, AtomicU64, AtomicUsize, Ordering};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tokio::io::{AsyncRead, AsyncReadExt, AsyncWrite, AsyncWriteExt};
use tokio::net::TcpListener;
use tokio::sync::{broadcast, mpsc, watch};
use tokio::task::JoinHandle;

use crate::diag;
use crate::opp2::{
    MAX_PACKET_BYTES, Opp2Incoming, encode_puback, encode_publish, encode_remaining_length,
    read_packet, try_take_packet,
};
use crate::opp2_access::{Credentials, User};
use crate::opp2_ws::accept_ws_mqtt;

const MAX_RETAINED_TOPICS: usize = 16_384;
const MAX_RETAINED_BYTES: usize = 32 * 1024 * 1024;
const RETAINED_WARN_INTERVAL_MS: u64 = 30_000;
const MAX_CLIENTS: usize = 128;
const MAX_OPEN_SOCKETS: usize = 256;
const CLIENT_OUTBOUND_CAPACITY: usize = 1_024;
const BRIDGE_TAP_CAPACITY: usize = 2_048;
const CONNECT_TIMEOUT_SECS: u64 = 5;
const WRITE_TIMEOUT_SECS: u64 = 5;
const SHUTDOWN_FLUSH_MS: u64 = 200;
/// Hard ceiling on how long a silent connection may hold one of the scarce
/// client slots. Bounds both a declared keep-alive of zero (client sends no
/// pings) and an absurdly large declared keep-alive, so neither can pin a slot
/// for hours. Real clients ping at 30s, far under this.
const MAX_IDLE_SECS: u64 = 300;

/// Optional IPv4-only mDNS advertisement for `_mqtt._tcp.local.` at `openpiste.local:<port>`.
pub struct Opp2MdnsHandle {
    daemon: ServiceDaemon,
    fullname: String,
    pub hostname: String,
}

impl Opp2MdnsHandle {
    pub fn advertise(port: u16, ws_port: Option<u16>) -> Option<Self> {
        let daemon = ServiceDaemon::new().ok()?;
        // Match the IPv4-only TCP listener so IPv6-preferring clients don't hit ECONNREFUSED on AAAA.
        let _ = daemon.disable_interface(IfKind::IPv6);
        let hostname = "openpiste.local.";
        let instance = "openpiste";
        let ws_str = ws_port.map(|p| p.to_string());
        let mut props: Vec<(&str, &str)> = vec![("app", "fency.events"), ("protocol", "OPP2")];
        if let Some(ws) = ws_str.as_deref() {
            props.push(("ws_port", ws));
        }
        let info = match ServiceInfo::new(
            "_mqtt._tcp.local.",
            instance,
            hostname,
            "",
            port,
            props.as_slice(),
        ) {
            Ok(info) => info.enable_addr_auto(),
            Err(_) => {
                let _ = daemon.shutdown();
                return None;
            }
        };
        let fullname = info.get_fullname().to_string();
        if daemon.register(info).is_err() {
            let _ = daemon.shutdown();
            return None;
        }
        Some(Self {
            daemon,
            fullname,
            hostname: "openpiste.local".to_string(),
        })
    }

    pub fn shutdown(self) {
        let _ = self.daemon.unregister(&self.fullname);
        let _ = self.daemon.shutdown();
    }
}

const MAX_CLIENT_META_LEN: usize = 64;
const ACTIVITY_EMIT_INTERVAL_MS: u64 = 10_000;

fn cap_meta_str(raw: &str) -> String {
    raw.chars().take(MAX_CLIENT_META_LEN).collect()
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Opp2ClientInfo {
    pub conn_id: u64,
    pub client_id: String,
    pub username: Option<String>,
    pub ip: String,
    pub piste: Option<String>,
    pub apparatus: bool,
    pub device: Option<String>,
    pub fw_version: Option<String>,
    pub connected_at_ms: u64,
    pub last_seen_ms: u64,
}

fn now_epoch_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

#[derive(Clone, Debug)]
struct WillMessage {
    topic: String,
    payload: Vec<u8>,
    qos: u8,
    retain: bool,
}

struct BrokerClient {
    user: Option<User>,
    client_id: String,
    ip: String,
    piste: Option<String>,
    apparatus: bool,
    device: Option<String>,
    fw_version: Option<String>,
    connected_at_ms: u64,
    last_seen_ms: u64,
    last_emitted_ms: u64,
    subscriptions: HashMap<String, u8>,
    tx: mpsc::Sender<Vec<u8>>,
    kick: watch::Sender<bool>,
    next_pid: AtomicU16,
}

impl BrokerClient {
    fn delivery<'a>(&self, topic: &str, payload: &'a [u8]) -> Option<std::borrow::Cow<'a, [u8]>> {
        match &self.user {
            None => Some(std::borrow::Cow::Borrowed(payload)),
            Some(user) => user.delivery(topic, payload),
        }
    }

    fn next_packet_id(&self) -> u16 {
        loop {
            let current = self.next_pid.load(Ordering::Relaxed);
            let next = if current == u16::MAX { 1 } else { current + 1 };
            if self
                .next_pid
                .compare_exchange_weak(current, next, Ordering::Relaxed, Ordering::Relaxed)
                .is_ok()
            {
                return current.max(1);
            }
        }
    }
}

#[derive(Clone, Debug)]
pub struct BrokerTapEvent {
    pub topic: String,
    pub payload: Vec<u8>,
    pub qos: u8,
    pub retain: bool,
}

#[derive(Default)]
struct RetainedStore {
    map: HashMap<String, Vec<u8>>,
    bytes: usize,
}

impl RetainedStore {
    fn remove(&mut self, topic: &str) {
        if let Some(prev) = self.map.remove(topic) {
            self.bytes = self.bytes.saturating_sub(topic.len() + prev.len());
        }
    }

    /// Inserts or replaces a retained payload within `MAX_RETAINED_TOPICS` and `MAX_RETAINED_BYTES`.
    /// Returns `true` if rejected due to limits so the caller can log outside the mutex.
    fn upsert(&mut self, topic: &str, payload: &[u8]) -> bool {
        if payload.is_empty() {
            self.remove(topic);
            return false;
        }
        let existing_len = self.map.get(topic).map(|v| topic.len() + v.len());
        let new_entry_bytes = topic.len() + payload.len();
        let projected_bytes = self
            .bytes
            .saturating_sub(existing_len.unwrap_or(0))
            .saturating_add(new_entry_bytes);
        let needs_slot = existing_len.is_none() && self.map.len() >= MAX_RETAINED_TOPICS;

        if !needs_slot && projected_bytes <= MAX_RETAINED_BYTES {
            if let Some(old) = self.map.insert(topic.to_string(), payload.to_vec()) {
                self.bytes = self.bytes.saturating_sub(topic.len() + old.len());
            }
            self.bytes = self.bytes.saturating_add(new_entry_bytes);
            return false;
        }

        // Protect `openpiste/` topics from starvation by evicting non-OpenPiste retained topics.
        if topic.starts_with("openpiste/") {
            while (existing_len.is_none() && self.map.len() >= MAX_RETAINED_TOPICS)
                || self
                    .bytes
                    .saturating_sub(existing_len.unwrap_or(0))
                    .saturating_add(new_entry_bytes)
                    > MAX_RETAINED_BYTES
            {
                let Some(evict_key) = self
                    .map
                    .keys()
                    .find(|k| !k.starts_with("openpiste/"))
                    .cloned()
                else {
                    return true;
                };
                self.remove(&evict_key);
            }
            if let Some(old) = self.map.insert(topic.to_string(), payload.to_vec()) {
                self.bytes = self.bytes.saturating_sub(topic.len() + old.len());
            }
            self.bytes = self.bytes.saturating_add(new_entry_bytes);
            return false;
        }
        true
    }
}

type RegisteredClient = (u64, mpsc::Receiver<Vec<u8>>, watch::Receiver<bool>);

pub struct BrokerRouter {
    next_conn_id: AtomicU64,
    last_limit_warn_ms: AtomicU64,
    // Lock ordering invariant: whenever both mutexes are held, ALWAYS lock `clients` before `retained`.
    clients: Mutex<HashMap<u64, BrokerClient>>,
    retained: Mutex<RetainedStore>,
    bridge_tap: broadcast::Sender<BrokerTapEvent>,
    shutdown_rx: watch::Receiver<bool>,
    credentials: Mutex<Option<Credentials>>,
    on_local_message: Arc<dyn Fn(Opp2Incoming) + Send + Sync>,
    on_client_count_changed: Arc<dyn Fn() + Send + Sync>,
}

impl BrokerRouter {
    pub fn new(
        credentials: Option<Credentials>,
        shutdown_rx: watch::Receiver<bool>,
        on_local_message: Arc<dyn Fn(Opp2Incoming) + Send + Sync>,
        on_client_count_changed: Arc<dyn Fn() + Send + Sync>,
    ) -> Arc<Self> {
        let (bridge_tap, _) = broadcast::channel(BRIDGE_TAP_CAPACITY);
        Arc::new(Self {
            next_conn_id: AtomicU64::new(1),
            last_limit_warn_ms: AtomicU64::new(0),
            clients: Mutex::new(HashMap::new()),
            retained: Mutex::new(RetainedStore::default()),
            bridge_tap,
            shutdown_rx,
            credentials: Mutex::new(credentials),
            on_local_message,
            on_client_count_changed,
        })
    }

    pub fn shutdown_receiver(&self) -> watch::Receiver<bool> {
        self.shutdown_rx.clone()
    }

    pub fn retained_count(&self) -> usize {
        self.retained.lock().map.len()
    }

    /// Atomically subscribes to live bridge tap events and snapshots all currently retained topics
    /// under the same `retained` mutex so snapshot replay and live tap never race or reorder.
    pub fn subscribe_tap_with_snapshot(
        &self,
    ) -> (broadcast::Receiver<BrokerTapEvent>, Vec<(String, Vec<u8>)>) {
        let retained = self.retained.lock();
        let tap_rx = self.bridge_tap.subscribe();
        let snapshot = retained
            .map
            .iter()
            .map(|(k, v)| (k.clone(), v.clone()))
            .collect();
        (tap_rx, snapshot)
    }

    /// Snapshot of currently connected MQTT clients sorted by piste then connection time.
    pub fn clients_snapshot(&self) -> Vec<Opp2ClientInfo> {
        let mut out: Vec<Opp2ClientInfo> = self
            .clients
            .lock()
            .iter()
            .map(|(&conn_id, c)| Opp2ClientInfo {
                conn_id,
                client_id: c.client_id.clone(),
                username: c
                    .user
                    .as_ref()
                    .map(|u| u.username.clone())
                    .filter(|u| !u.is_empty()),
                ip: c.ip.clone(),
                piste: c.piste.clone(),
                apparatus: c.apparatus,
                device: c.device.clone(),
                fw_version: c.fw_version.clone(),
                connected_at_ms: c.connected_at_ms,
                last_seen_ms: c.last_seen_ms,
            })
            .collect();
        out.sort_by(|a, b| {
            a.piste
                .is_none()
                .cmp(&b.piste.is_none())
                .then_with(|| a.piste.cmp(&b.piste))
                .then_with(|| a.connected_at_ms.cmp(&b.connected_at_ms))
                .then_with(|| a.conn_id.cmp(&b.conn_id))
        });
        out
    }

    /// Records client activity timestamp and extracts bounded piste/device/firmware metadata
    /// from OPP2 messages. Emits immediately on metadata changes and at most every 10s on
    /// ongoing traffic so the inspector's `lastSeenMs` stays live without spamming IPC.
    fn note_client_activity(&self, conn_id: u64, topic: Option<&str>, payload: Option<&[u8]>) {
        let now = now_epoch_ms();
        let should_emit = {
            let mut clients = self.clients.lock();
            let Some(client) = clients.get_mut(&conn_id) else {
                return;
            };
            client.last_seen_ms = now;
            let mut changed =
                now.saturating_sub(client.last_emitted_ms) >= ACTIVITY_EMIT_INTERVAL_MS;
            if let Some(topic) = topic {
                let mut parts = topic.split('/');
                if parts.next() == Some("openpiste")
                    && let Some(piste) = parts.next()
                    && !piste.is_empty()
                    && !piste.starts_with('_')
                {
                    let role = parts.next();
                    let kind = parts.next();
                    if matches!(role, Some("apparatus" | "scoresheet")) {
                        let capped_piste = cap_meta_str(piste);
                        if client.piste.as_deref() != Some(capped_piste.as_str()) {
                            client.piste = Some(capped_piste);
                            client.apparatus = false;
                            changed = true;
                        }
                        // A scoresheet may share a piste with its scoring machine.
                        if role == Some("apparatus") && !client.apparatus {
                            client.apparatus = true;
                            changed = true;
                        }
                        if kind == Some("connection")
                            && let Some(raw) = payload
                            && let Ok(val) = serde_json::from_slice::<serde_json::Value>(raw)
                        {
                            if let Some(dev) = val
                                .get("device")
                                .and_then(|v| v.as_str())
                                .filter(|s| !s.is_empty())
                            {
                                let capped_dev = cap_meta_str(dev);
                                if client.device.as_deref() != Some(capped_dev.as_str()) {
                                    client.device = Some(capped_dev);
                                    changed = true;
                                }
                            }
                            if let Some(fw) = val
                                .get("fw_version")
                                .and_then(|v| v.as_str())
                                .filter(|s| !s.is_empty())
                            {
                                let capped_fw = cap_meta_str(fw);
                                if client.fw_version.as_deref() != Some(capped_fw.as_str()) {
                                    client.fw_version = Some(capped_fw);
                                    changed = true;
                                }
                            }
                        }
                    }
                }
            }
            if changed {
                client.last_emitted_ms = now;
            }
            changed
        };
        if should_emit {
            (self.on_client_count_changed)();
        }
    }

    /// Returns retained `apparatus/#` and `scoresheet/#` messages for local Fency replay on attach/reload.
    pub fn retained_for_local(&self) -> Vec<Opp2Incoming> {
        let retained = self.retained.lock();
        retained
            .map
            .iter()
            .filter(|(topic, _)| is_local_bridge_topic(topic))
            .map(|(topic, payload)| Opp2Incoming {
                topic: topic.clone(),
                payload: String::from_utf8_lossy(payload).into_owned(),
                retained: true,
            })
            .collect()
    }

    // Authentication through insertion and policy changes use the same lock
    // order (credentials, clients). No socket awaits while holding either.
    pub fn replace_credentials(&self, next: Option<Credentials>) {
        {
            let mut current = self.credentials.lock();
            let mut clients = self.clients.lock();
            clients.retain(|_, client| {
                let keep = match (&*current, &next, &client.user) {
                    (Some(old), Some(new), Some(user)) => old.unchanged(new, user),
                    (None, None, None) => true,
                    _ => false,
                };
                if !keep {
                    let _ = client.kick.send(true);
                }
                keep
            });
            *current = next;
        }
        (self.on_client_count_changed)();
    }

    fn admit(
        &self,
        connect: &DecodedConnect,
        ip: String,
    ) -> Result<(Option<User>, RegisteredClient), u8> {
        let credentials = self.credentials.lock();
        let user = match &*credentials {
            None => None,
            Some(policy) => policy
                .authenticate(connect.username.as_deref(), connect.password.as_deref())
                .map_err(|_| 4u8)?,
        };
        if let (Some(user), Some(will)) = (&user, &connect.will)
            && !user.allows(&will.topic, true)
        {
            return Err(5);
        }
        let session = self
            .register_client(user.clone(), connect.client_id.clone(), ip)
            .map_err(|_| 3u8)?;
        Ok((user, session))
    }

    fn register_client(
        &self,
        user: Option<User>,
        client_id: String,
        ip: String,
    ) -> Result<RegisteredClient, ()> {
        let conn_id = self.next_conn_id.fetch_add(1, Ordering::Relaxed);
        let (tx, rx) = mpsc::channel(CLIENT_OUTBOUND_CAPACITY);
        let (kick_tx, kick_rx) = watch::channel(false);
        let now = now_epoch_ms();

        let kicked_prev = {
            let mut clients = self.clients.lock();
            let mut prev_kick = None;
            let is_anon = user.as_ref().is_some_and(User::is_anonymous_reader);
            if !client_id.is_empty()
                && !is_anon
                && let Some((&old_id, old)) = clients.iter().find(|(_, c)| {
                    c.client_id == client_id
                        && !c.user.as_ref().is_some_and(User::is_anonymous_reader)
                })
            {
                if old.user.as_ref().map(|u| &u.username) != user.as_ref().map(|u| &u.username) {
                    return Err(());
                }
                prev_kick = clients.remove(&old_id).map(|old| old.kick);
            }
            if prev_kick.is_none() && clients.len() >= MAX_CLIENTS {
                return Err(());
            }
            clients.insert(
                conn_id,
                BrokerClient {
                    user,
                    client_id,
                    ip,
                    piste: None,
                    apparatus: false,
                    device: None,
                    fw_version: None,
                    connected_at_ms: now,
                    last_seen_ms: now,
                    last_emitted_ms: now,
                    subscriptions: HashMap::new(),
                    tx,
                    kick: kick_tx,
                    next_pid: AtomicU16::new(1),
                },
            );
            prev_kick
        };

        if let Some(prev) = kicked_prev {
            let _ = prev.send(true);
        }
        (self.on_client_count_changed)();
        Ok((conn_id, rx, kick_rx))
    }

    fn remove_client(&self, conn_id: u64) {
        {
            let mut clients = self.clients.lock();
            if clients.remove(&conn_id).is_none() {
                return;
            }
        }
        (self.on_client_count_changed)();
    }

    /// Atomically updates subscriptions and returns `SUBACK` plus any matching retained messages
    /// for the caller's connection task to stream asynchronously without overflowing the bounded
    /// live-publish channel or holding broker locks during socket I/O.
    fn subscribe(
        &self,
        conn_id: u64,
        sub_pid: u16,
        filters: &[(String, u8)],
    ) -> Result<(Vec<u8>, Vec<Vec<u8>>), ()> {
        let mut clients = self.clients.lock();
        let Some(client) = clients.get_mut(&conn_id) else {
            return Err(());
        };
        let mut granted = Vec::with_capacity(filters.len());
        let mut accepted_filters: Vec<(String, u8)> = Vec::new();
        for (filter, req_qos) in filters {
            if !is_valid_topic_filter(filter)
                || client
                    .user
                    .as_ref()
                    .is_some_and(|user| !user.can_subscribe(filter))
            {
                granted.push(0x80);
                continue;
            }
            let q = (*req_qos).min(1);
            client.subscriptions.insert(filter.clone(), q);
            granted.push(q);
            accepted_filters.push((filter.clone(), q));
        }

        let suback = encode_suback(sub_pid, &granted);
        let mut retained_packets = Vec::new();

        if !accepted_filters.is_empty() {
            let retained = self.retained.lock();
            for (topic, payload) in &retained.map {
                let mut best_qos: Option<u8> = None;
                for (filter, q) in &accepted_filters {
                    if match_topic_filter(filter, topic) {
                        best_qos = Some(best_qos.map_or(*q, |prev| prev.max(*q)));
                    }
                }
                if let Some(q) = best_qos
                    && let Some(payload) = client.delivery(topic, payload)
                {
                    let pid = if q > 0 { client.next_packet_id() } else { 0 };
                    retained_packets.push(encode_publish(topic, &payload, q, true, pid));
                }
            }
        }
        Ok((suback, retained_packets))
    }

    fn unsubscribe(&self, conn_id: u64, unsub_pid: u16, filters: &[String]) -> Result<Vec<u8>, ()> {
        let mut clients = self.clients.lock();
        let Some(client) = clients.get_mut(&conn_id) else {
            return Err(());
        };
        for filter in filters {
            client.subscriptions.remove(filter);
        }
        Ok(encode_unsuback(unsub_pid).to_vec())
    }

    fn fan_out(
        &self,
        sender: Option<u64>,
        topic: &str,
        payload: &[u8],
        pub_qos: u8,
        retain: bool,
    ) -> bool {
        let mut retained_limit_hit = false;
        // Hold `clients` before `retained` (matching `subscribe` lock order) so live publishes,
        // retained replays, and Cloud Bridge tap events never reorder across a lock gap.
        {
            let clients = self.clients.lock();
            // A revoked session may still have packets buffered, including its will.
            if sender.is_some_and(|id| !clients.contains_key(&id)) {
                return false;
            }
            if retain || self.bridge_tap.receiver_count() > 0 {
                let mut retained = self.retained.lock();
                if retain {
                    retained_limit_hit = retained.upsert(topic, payload);
                }
                if self.bridge_tap.receiver_count() > 0 {
                    let _ = self.bridge_tap.send(BrokerTapEvent {
                        topic: topic.to_string(),
                        payload: payload.to_vec(),
                        qos: pub_qos.min(1),
                        retain,
                    });
                }
            }
            for client in clients.values() {
                let mut matched_qos: Option<u8> = None;
                for (filter, &sub_qos) in &client.subscriptions {
                    if match_topic_filter(filter, topic) {
                        matched_qos = Some(matched_qos.map_or(sub_qos, |prev| prev.max(sub_qos)));
                    }
                }
                let Some(sub_qos) = matched_qos else {
                    continue;
                };
                let Some(payload) = client.delivery(topic, payload) else {
                    continue;
                };
                let eff_qos = pub_qos.min(sub_qos).min(1);
                let pid = if eff_qos > 0 {
                    client.next_packet_id()
                } else {
                    0
                };
                // Live forwarded messages always have retain=false per MQTT 3.1.1 §3.3.1.3.
                let pkt = encode_publish(topic, &payload, eff_qos, false, pid);
                if let Err(mpsc::error::TrySendError::Full(_)) = client.tx.try_send(pkt) {
                    // Slow or wedged peer: drop packet so healthy pistes are never stalled.
                }
            }
        }
        if retained_limit_hit {
            let now = now_epoch_ms();
            let last = self.last_limit_warn_ms.load(Ordering::Relaxed);
            if now.saturating_sub(last) >= RETAINED_WARN_INTERVAL_MS
                && self
                    .last_limit_warn_ms
                    .compare_exchange(last, now, Ordering::Relaxed, Ordering::Relaxed)
                    .is_ok()
            {
                diag::log_warn(
                    "opp2_broker_retained_limit_reached",
                    serde_json::json!({
                        "topicLimit": MAX_RETAINED_TOPICS,
                        "byteLimit": MAX_RETAINED_BYTES,
                    }),
                );
            }
        }
        true
    }

    /// Publishes a message originating from Fency Desktop itself (`openpiste/*/software/*`).
    pub fn publish_local(&self, topic: &str, payload: &[u8], qos: u8, retain: bool) {
        self.fan_out(None, topic, payload, qos, retain);
    }

    /// Publishes a message received from a connected TCP client (or its LWT on abrupt drop).
    fn publish_from_client(
        &self,
        conn_id: u64,
        topic: &str,
        payload: &[u8],
        qos: u8,
        retain: bool,
    ) {
        if self.fan_out(Some(conn_id), topic, payload, qos, retain) && is_local_bridge_topic(topic)
        {
            (self.on_local_message)(Opp2Incoming {
                topic: topic.to_string(),
                payload: String::from_utf8_lossy(payload).into_owned(),
                retained: false,
            });
        }
    }
}

fn is_local_bridge_topic(topic: &str) -> bool {
    match_topic_filter("openpiste/+/apparatus/#", topic)
        || match_topic_filter("openpiste/+/scoresheet/#", topic)
}

pub struct EmbeddedBrokerHandle {
    pub router: Arc<BrokerRouter>,
    shutdown: watch::Sender<bool>,
    accept_handle: JoinHandle<()>,
    ws_accept_handle: Option<JoinHandle<()>>,
    mdns: Option<Opp2MdnsHandle>,
    pub port: u16,
    pub ws_port: Option<u16>,
    pub ws_problem: Option<String>,
    pub mdns_host: Option<String>,
}

impl EmbeddedBrokerHandle {
    /// Clean async teardown used by Tauri commands (`opp2_host`, `opp2_connect`, `opp2_disconnect`):
    /// signals clients to flush queued offline publishes, awaits accept-loop exit so `TcpListener`
    /// is released before any rebind, and awaits mDNS unregistration on a blocking thread.
    pub async fn shutdown_async(self) {
        let _ = self.shutdown.send(true);
        let _ = tokio::time::timeout(Duration::from_secs(2), self.accept_handle).await;
        if let Some(ws_handle) = self.ws_accept_handle {
            let _ = tokio::time::timeout(Duration::from_secs(2), ws_handle).await;
        }
        if let Some(mdns) = self.mdns {
            let _ = tokio::task::spawn_blocking(move || mdns.shutdown()).await;
        }
    }

    /// Best-effort synchronous teardown used during process exit (`perform_clean_shutdown`).
    pub fn shutdown_sync(self) {
        let _ = self.shutdown.send(true);
        self.accept_handle.abort();
        if let Some(ws_handle) = self.ws_accept_handle {
            ws_handle.abort();
        }
        if let Some(mdns) = self.mdns {
            let _ = std::thread::Builder::new()
                .name("opp2-mdns-stop".to_string())
                .spawn(move || mdns.shutdown());
        }
    }

    pub fn take_mdns(&mut self) -> Option<Opp2MdnsHandle> {
        self.mdns.take()
    }

    pub fn set_mdns(&mut self, mdns: Option<Opp2MdnsHandle>) {
        self.mdns_host = mdns.as_ref().map(|m| m.hostname.clone());
        self.mdns = mdns;
    }
}

fn bind_reusable_tcp(port: u16) -> Result<TcpListener, String> {
    let socket = Socket::new(Domain::IPV4, Type::STREAM, Some(Protocol::TCP))
        .map_err(|err| format!("Could not create MQTT socket: {err}"))?;
    // On Windows, SO_REUSEADDR allows two live listeners on the same port (hijacking); Unix only needs it for TIME_WAIT.
    #[cfg(not(windows))]
    let _ = socket.set_reuse_address(true);
    let addr = SocketAddr::V4(SocketAddrV4::new(Ipv4Addr::UNSPECIFIED, port));
    socket.bind(&addr.into()).map_err(|err| {
        if err.kind() == std::io::ErrorKind::AddrInUse {
            format!(
                "Port {port} is already in use (another MQTT broker may already be running on this computer)"
            )
        } else {
            format!("Could not bind MQTT broker on port {port}: {err}")
        }
    })?;
    socket
        .listen(64)
        .map_err(|err| format!("Could not listen on MQTT port {port}: {err}"))?;
    socket
        .set_nonblocking(true)
        .map_err(|err| format!("Could not configure MQTT listener: {err}"))?;
    let std_listener: std::net::TcpListener = socket.into();
    TcpListener::from_std(std_listener)
        .map_err(|err| format!("Could not start async MQTT listener: {err}"))
}

struct OpenSocketGuard(Arc<AtomicUsize>);

impl Drop for OpenSocketGuard {
    fn drop(&mut self) {
        self.0.fetch_sub(1, Ordering::Relaxed);
    }
}

pub async fn start_embedded_broker(
    port: u16,
    ws_port: Option<u16>,
    credentials: Option<Credentials>,
    on_local_message: Arc<dyn Fn(Opp2Incoming) + Send + Sync>,
    on_client_count_changed: Arc<dyn Fn() + Send + Sync>,
) -> Result<EmbeddedBrokerHandle, String> {
    let listener = bind_reusable_tcp(port)?;
    let actual_port = listener.local_addr().map(|a| a.port()).unwrap_or(port);

    let (ws_listener, actual_ws_port, ws_problem) = match ws_port {
        Some(wp) if wp == actual_port => (
            None,
            None,
            Some(format!(
                "WebSocket port {wp} conflicts with MQTT TCP port {actual_port}"
            )),
        ),
        Some(wp) => match bind_reusable_tcp(wp) {
            Ok(l) => {
                let bound = l.local_addr().map(|a| a.port()).unwrap_or(wp);
                (Some(l), Some(bound), None)
            }
            Err(err) => {
                diag::log_warn(
                    "opp2_broker_ws_bind_failed",
                    serde_json::json!({ "port": wp, "error": err }),
                );
                (None, None, Some(err))
            }
        },
        None => (None, None, None),
    };

    let mdns =
        tokio::task::spawn_blocking(move || Opp2MdnsHandle::advertise(actual_port, actual_ws_port))
            .await
            .ok()
            .flatten();
    let mdns_host = mdns.as_ref().map(|m| m.hostname.clone());
    let (shutdown_tx, mut shutdown_rx) = watch::channel(false);
    let router = BrokerRouter::new(
        credentials,
        shutdown_rx.clone(),
        on_local_message,
        on_client_count_changed,
    );
    let open_sockets = Arc::new(AtomicUsize::new(0));

    let ws_accept_handle = ws_listener.map(|ws_l| {
        let ws_router = router.clone();
        let mut ws_shutdown = shutdown_rx.clone();
        let ws_sockets = open_sockets.clone();
        tokio::spawn(async move {
            loop {
                tokio::select! {
                    _ = ws_shutdown.changed() => {
                        if *ws_shutdown.borrow() {
                            break;
                        }
                    }
                    accepted = ws_l.accept() => {
                        match accepted {
                            Ok((stream, peer)) => {
                                let prev = ws_sockets.fetch_add(1, Ordering::Relaxed);
                                if prev >= MAX_OPEN_SOCKETS {
                                    ws_sockets.fetch_sub(1, Ordering::Relaxed);
                                    drop(stream);
                                    continue;
                                }
                                let _ = stream.set_nodelay(true);
                                let client_router = ws_router.clone();
                                let client_shutdown = ws_shutdown.clone();
                                let peer_ip = peer.ip().to_string();
                                let guard = OpenSocketGuard(ws_sockets.clone());
                                tokio::spawn(async move {
                                    let _guard = guard;
                                    if let Ok(duplex) = accept_ws_mqtt(stream).await {
                                        handle_client(duplex, peer_ip, client_router, client_shutdown).await;
                                    }
                                });
                            }
                            Err(err) => {
                                diag::log_warn(
                                    "opp2_broker_ws_accept_failed",
                                    serde_json::json!({ "error": err.to_string() }),
                                );
                                tokio::time::sleep(Duration::from_millis(50)).await;
                            }
                        }
                    }
                }
            }
            drop(ws_l);
        })
    });

    let accept_router = router.clone();
    let accept_handle = tokio::spawn(async move {
        loop {
            tokio::select! {
                _ = shutdown_rx.changed() => {
                    if *shutdown_rx.borrow() {
                        break;
                    }
                }
                accepted = listener.accept() => {
                    match accepted {
                        Ok((stream, peer)) => {
                            let prev = open_sockets.fetch_add(1, Ordering::Relaxed);
                            if prev >= MAX_OPEN_SOCKETS {
                                open_sockets.fetch_sub(1, Ordering::Relaxed);
                                drop(stream);
                                continue;
                            }
                            let _ = stream.set_nodelay(true);
                            let client_router = accept_router.clone();
                            let client_shutdown = shutdown_rx.clone();
                            let peer_ip = peer.ip().to_string();
                            let guard = OpenSocketGuard(open_sockets.clone());
                            tokio::spawn(async move {
                                let _guard = guard;
                                handle_client(stream, peer_ip, client_router, client_shutdown).await;
                            });
                        }
                        Err(err) => {
                            diag::log_warn(
                                "opp2_broker_accept_failed",
                                serde_json::json!({ "error": err.to_string() }),
                            );
                            tokio::time::sleep(Duration::from_millis(50)).await;
                        }
                    }
                }
            }
        }
        // Explicitly drop `listener` on exit so `shutdown_async()` guarantees port release.
        drop(listener);
    });

    Ok(EmbeddedBrokerHandle {
        router,
        shutdown: shutdown_tx,
        accept_handle,
        ws_accept_handle,
        mdns,
        port: actual_port,
        ws_port: actual_ws_port,
        ws_problem,
        mdns_host,
    })
}

// ---------------------------------------------------------------------------
// MQTT 3.1.1 Server Packet Decoding, Validation & Client Loop
// ---------------------------------------------------------------------------

struct DecodedConnect {
    client_id: String,
    keep_alive: u16,
    will: Option<WillMessage>,
    username: Option<String>,
    password: Option<String>,
}

enum ConnectError {
    /// Protocol violation or truncated packet: close without sending CONNACK (§3.1.4).
    Protocol,
    /// Valid CONNECT refused with a specific CONNACK return code.
    Connack(u8),
}

fn read_mqtt_bytes<'a>(body: &'a [u8], pos: &mut usize) -> Result<&'a [u8], String> {
    if body.len() < *pos + 2 {
        return Err("Truncated MQTT length prefix".to_string());
    }
    let len = usize::from(u16::from_be_bytes([body[*pos], body[*pos + 1]]));
    *pos += 2;
    if body.len() < *pos + len {
        return Err("Truncated MQTT string/binary field".to_string());
    }
    let slice = &body[*pos..*pos + len];
    *pos += len;
    Ok(slice)
}

fn read_mqtt_str(body: &[u8], pos: &mut usize) -> Result<String, String> {
    let bytes = read_mqtt_bytes(body, pos)?;
    let s = std::str::from_utf8(bytes).map_err(|_| "Invalid UTF-8 in MQTT string".to_string())?;
    // MQTT 3.1.1 §1.5.3: UTF-8 encoded strings MUST NOT include U+0000.
    if s.contains('\0') {
        return Err("NUL byte in MQTT string".to_string());
    }
    Ok(s.to_string())
}

fn is_valid_publish_topic(topic: &str) -> bool {
    !topic.is_empty() && !topic.contains('+') && !topic.contains('#')
}

fn decode_connect(body: &[u8]) -> Result<DecodedConnect, ConnectError> {
    let mut pos = 0;
    let proto_name = read_mqtt_str(body, &mut pos).map_err(|_| ConnectError::Protocol)?;
    if body.len() < pos + 4 {
        return Err(ConnectError::Protocol);
    }
    let proto_level = body[pos];
    pos += 1;
    let valid_proto =
        (proto_name == "MQTT" && proto_level == 4) || (proto_name == "MQIsdp" && proto_level == 3);
    if !valid_proto {
        return Err(ConnectError::Connack(1)); // Unacceptable protocol version
    }

    let flags = body[pos];
    pos += 1;
    if (flags & 0x01) != 0 {
        return Err(ConnectError::Protocol); // Reserved flag MUST be 0 (§3.1.2.3)
    }
    let keep_alive = u16::from_be_bytes([body[pos], body[pos + 1]]);
    pos += 2;

    let clean_session = (flags & 0x02) != 0;
    let has_will = (flags & 0x04) != 0;
    let will_qos = (flags >> 3) & 0x03;
    let will_retain = (flags & 0x20) != 0;
    let has_password = (flags & 0x40) != 0;
    let has_username = (flags & 0x80) != 0;

    if will_qos == 3 {
        return Err(ConnectError::Protocol);
    }
    if !has_will && (will_qos != 0 || will_retain) {
        return Err(ConnectError::Protocol);
    }
    if has_password && !has_username {
        return Err(ConnectError::Protocol);
    }

    let client_id = read_mqtt_str(body, &mut pos).map_err(|_| ConnectError::Protocol)?;
    if client_id.is_empty() && !clean_session {
        return Err(ConnectError::Connack(2)); // Identifier rejected (§3.1.3.1)
    }

    let will = if has_will {
        let topic = read_mqtt_str(body, &mut pos).map_err(|_| ConnectError::Protocol)?;
        if !is_valid_publish_topic(&topic) {
            return Err(ConnectError::Protocol);
        }
        let payload = read_mqtt_bytes(body, &mut pos)
            .map_err(|_| ConnectError::Protocol)?
            .to_vec();
        Some(WillMessage {
            topic,
            payload,
            qos: will_qos.min(1),
            retain: will_retain,
        })
    } else {
        None
    };

    let username = if has_username {
        Some(read_mqtt_str(body, &mut pos).map_err(|_| ConnectError::Protocol)?)
    } else {
        None
    };
    let password = if has_password {
        Some(read_mqtt_str(body, &mut pos).map_err(|_| ConnectError::Protocol)?)
    } else {
        None
    };

    if pos != body.len() {
        return Err(ConnectError::Protocol);
    }

    Ok(DecodedConnect {
        client_id,
        keep_alive,
        will,
        username,
        password,
    })
}

struct DecodedPublish {
    topic: String,
    payload: Vec<u8>,
    qos: u8,
    retain: bool,
    packet_id: Option<u16>,
}

fn decode_raw_publish(header: u8, body: &[u8]) -> Result<DecodedPublish, String> {
    let qos = (header >> 1) & 0x03;
    if qos == 3 {
        return Err("Invalid PUBLISH QoS 3".to_string());
    }
    let retain = (header & 0x01) != 0;
    let mut pos = 0;
    let topic = read_mqtt_str(body, &mut pos)?;
    if !is_valid_publish_topic(&topic) {
        return Err("Invalid PUBLISH topic name".to_string());
    }
    let packet_id = if qos > 0 {
        if body.len() < pos + 2 {
            return Err("Truncated PUBLISH packet id".to_string());
        }
        let pid = u16::from_be_bytes([body[pos], body[pos + 1]]);
        if pid == 0 {
            return Err("PUBLISH packet id must be non-zero".to_string());
        }
        pos += 2;
        Some(pid)
    } else {
        None
    };
    let payload = body[pos..].to_vec();
    Ok(DecodedPublish {
        topic,
        payload,
        qos,
        retain,
        packet_id,
    })
}

fn decode_subscribe(body: &[u8]) -> Result<(u16, Vec<(String, u8)>), String> {
    if body.len() < 2 {
        return Err("Truncated SUBSCRIBE packet".to_string());
    }
    let pid = u16::from_be_bytes([body[0], body[1]]);
    if pid == 0 {
        return Err("SUBSCRIBE packet id must be non-zero".to_string());
    }
    let mut pos = 2;
    let mut filters = Vec::new();
    while pos < body.len() {
        let filter = read_mqtt_str(body, &mut pos)?;
        if pos >= body.len() {
            return Err("Truncated SUBSCRIBE QoS byte".to_string());
        }
        let raw_qos = body[pos];
        if (raw_qos & !0x03) != 0 || raw_qos == 3 {
            return Err("Invalid SUBSCRIBE requested QoS".to_string());
        }
        pos += 1;
        filters.push((filter, raw_qos));
    }
    if filters.is_empty() {
        return Err("SUBSCRIBE must include at least one topic filter".to_string());
    }
    Ok((pid, filters))
}

fn decode_unsubscribe(body: &[u8]) -> Result<(u16, Vec<String>), String> {
    if body.len() < 2 {
        return Err("Truncated UNSUBSCRIBE packet".to_string());
    }
    let pid = u16::from_be_bytes([body[0], body[1]]);
    if pid == 0 {
        return Err("UNSUBSCRIBE packet id must be non-zero".to_string());
    }
    let mut pos = 2;
    let mut filters = Vec::new();
    while pos < body.len() {
        filters.push(read_mqtt_str(body, &mut pos)?);
    }
    if filters.is_empty() {
        return Err("UNSUBSCRIBE must include at least one topic filter".to_string());
    }
    Ok((pid, filters))
}

fn encode_suback(packet_id: u16, return_codes: &[u8]) -> Vec<u8> {
    let mut body = Vec::with_capacity(2 + return_codes.len());
    body.extend_from_slice(&packet_id.to_be_bytes());
    body.extend_from_slice(return_codes);
    let mut pkt = Vec::with_capacity(2 + body.len());
    pkt.push(0x90);
    encode_remaining_length(body.len(), &mut pkt);
    pkt.extend_from_slice(&body);
    pkt
}

fn encode_unsuback(packet_id: u16) -> [u8; 4] {
    let [hi, lo] = packet_id.to_be_bytes();
    [0xB0, 0x02, hi, lo]
}

fn encode_pubrec(packet_id: u16) -> [u8; 4] {
    let [hi, lo] = packet_id.to_be_bytes();
    [0x50, 0x02, hi, lo]
}

fn encode_pubcomp(packet_id: u16) -> [u8; 4] {
    let [hi, lo] = packet_id.to_be_bytes();
    [0x70, 0x02, hi, lo]
}

fn is_valid_topic_filter(filter: &str) -> bool {
    if filter.is_empty() {
        return false;
    }
    let levels: Vec<&str> = filter.split('/').collect();
    for (i, &level) in levels.iter().enumerate() {
        if level.contains('#') && (level != "#" || i + 1 != levels.len()) {
            return false;
        }
        if level.contains('+') && level != "+" {
            return false;
        }
    }
    true
}

/// MQTT 3.1.1 §4.7 topic filter matching (`+` single-level, `#` multi-level, `$` isolation).
pub fn match_topic_filter(filter: &str, topic: &str) -> bool {
    if filter.is_empty() || topic.is_empty() {
        return false;
    }
    // §4.7.2: Wildcards at the root must not match `$`-prefixed system topics.
    if topic.starts_with('$') && (filter.starts_with('#') || filter.starts_with('+')) {
        return false;
    }
    let filter_levels: Vec<&str> = filter.split('/').collect();
    let topic_levels: Vec<&str> = topic.split('/').collect();

    let mut ti = 0usize;
    for (fi, &f) in filter_levels.iter().enumerate() {
        if f == "#" {
            return true;
        }
        if ti >= topic_levels.len() {
            return false;
        }
        if f != "+" && f != topic_levels[ti] {
            return false;
        }
        ti += 1;
        // Parent match: `a/b/#` matches `a/b` (§4.7.1.2).
        if ti == topic_levels.len() && fi + 2 == filter_levels.len() && filter_levels[fi + 1] == "#"
        {
            return true;
        }
    }
    ti == topic_levels.len()
}

/// Effective idle timeout for a connection given its declared keep-alive. A
/// positive keep-alive maps to the usual 1.5x grace plus a few seconds; a zero
/// keep-alive (no client-side pings) and any oversized value are bounded by
/// `MAX_IDLE_SECS` so a silent socket cannot hold a client slot indefinitely.
fn effective_idle_timeout(keep_alive: u16) -> Duration {
    let secs = if keep_alive > 0 {
        ((u64::from(keep_alive) * 3) / 2).saturating_add(5)
    } else {
        MAX_IDLE_SECS
    };
    Duration::from_secs(secs.min(MAX_IDLE_SECS))
}

async fn write_bounded<W: AsyncWriteExt + Unpin>(writer: &mut W, bytes: &[u8]) -> Result<(), ()> {
    tokio::time::timeout(
        Duration::from_secs(WRITE_TIMEOUT_SECS),
        writer.write_all(bytes),
    )
    .await
    .map_err(|_| ())?
    .map_err(|_| ())
}

async fn handle_client<S: AsyncRead + AsyncWrite + Unpin>(
    mut stream: S,
    peer_ip: String,
    router: Arc<BrokerRouter>,
    mut broker_shutdown: watch::Receiver<bool>,
) {
    let connect_pkt = match tokio::time::timeout(
        Duration::from_secs(CONNECT_TIMEOUT_SECS),
        read_packet(&mut stream),
    )
    .await
    {
        Ok(Ok((0x10, body))) => body,
        _ => return,
    };

    let connect = match decode_connect(&connect_pkt) {
        Ok(c) => c,
        Err(ConnectError::Protocol) => return,
        Err(ConnectError::Connack(code)) => {
            let _ = write_bounded(&mut stream, &[0x20, 0x02, 0x00, code]).await;
            return;
        }
    };

    let (user, (conn_id, mut outbound_rx, mut kick_rx)) = match router.admit(&connect, peer_ip) {
        Ok(session) => session,
        Err(code) => {
            let _ = write_bounded(&mut stream, &[0x20, 0x02, 0x00, code]).await;
            return;
        }
    };

    if write_bounded(&mut stream, &[0x20, 0x02, 0x00, 0x00])
        .await
        .is_err()
    {
        router.remove_client(conn_id);
        return;
    }

    let keep_alive_timeout = effective_idle_timeout(connect.keep_alive);

    let (mut reader, mut writer) = tokio::io::split(stream);
    let mut read_buf: Vec<u8> = Vec::with_capacity(4096);
    let mut chunk = [0u8; 4096];
    let mut pending_outbound: VecDeque<Vec<u8>> = VecDeque::new();
    let mut qos2_inflight: HashSet<u16> = HashSet::new();
    let mut graceful = false;
    let mut flush_on_exit = false;

    let idle_deadline = tokio::time::sleep(keep_alive_timeout);
    tokio::pin!(idle_deadline);

    loop {
        if *kick_rx.borrow() {
            break;
        }
        tokio::select! {
            _ = broker_shutdown.changed() => {
                if *broker_shutdown.borrow() {
                    graceful = true;
                    flush_on_exit = true;
                    break;
                }
            }
            _ = kick_rx.changed() => {
                if *kick_rx.borrow() {
                    // Replaced by a fresh session with the same client_id: do not fire stale LWT.
                    graceful = true;
                    break;
                }
            }
            _ = &mut idle_deadline => {
                break;
            }
            write_res = async {
                if let Some(pkt) = pending_outbound.front() {
                    write_bounded(&mut writer, pkt).await
                } else {
                    Ok(())
                }
            }, if !pending_outbound.is_empty() => {
                if write_res.is_err() {
                    break;
                }
                pending_outbound.pop_front();
                // Live traffic (in either direction) keeps a connection off the idle reaper.
                idle_deadline.as_mut().reset(tokio::time::Instant::now() + keep_alive_timeout);
            }
            maybe_pkt = outbound_rx.recv(), if pending_outbound.is_empty() => {
                let Some(pkt) = maybe_pkt else { break; };
                if write_bounded(&mut writer, &pkt).await.is_err() {
                    break;
                }
                idle_deadline.as_mut().reset(tokio::time::Instant::now() + keep_alive_timeout);
            }
            read_res = reader.read(&mut chunk) => {
                let Ok(n) = read_res else { break; };
                if n == 0 {
                    break;
                }
                idle_deadline.as_mut().reset(tokio::time::Instant::now() + keep_alive_timeout);
                read_buf.extend_from_slice(&chunk[..n]);
                let mut fatal = false;
                loop {
                    let (hdr, body) = match try_take_packet(&mut read_buf) {
                        Ok(Some(pkt)) => pkt,
                        Ok(None) => break,
                        Err(_) => {
                            fatal = true;
                            break;
                        }
                    };
                    match hdr >> 4 {
                        3 => {
                            let Ok(msg) = decode_raw_publish(hdr, &body) else {
                                fatal = true;
                                break;
                            };
                            // MQTT 3.1.1 has no negative PUBACK. Disconnect before any side effects.
                            if user.as_ref().is_some_and(|user| !user.allows(&msg.topic, true)) {
                                fatal = true;
                                break;
                            }
                            router.note_client_activity(
                                conn_id,
                                Some(&msg.topic),
                                Some(&msg.payload),
                            );
                            if msg.qos == 1 {
                                // MQTT 3.1.1 §4.3.2: store and route PUBLISH before acknowledging with PUBACK.
                                router.publish_from_client(conn_id, &msg.topic, &msg.payload, msg.qos, msg.retain);
                                if let Some(pid) = msg.packet_id {
                                    pending_outbound.push_back(encode_puback(pid).to_vec());
                                }
                            } else if msg.qos == 2 {
                                let Some(pid) = msg.packet_id else {
                                    fatal = true;
                                    break;
                                };
                                // Deduplicate QoS 2 retries until PUBREL releases `pid`, routing before PUBREC.
                                if qos2_inflight.insert(pid) {
                                    router.publish_from_client(conn_id, &msg.topic, &msg.payload, msg.qos, msg.retain);
                                }
                                pending_outbound.push_back(encode_pubrec(pid).to_vec());
                            } else {
                                router.publish_from_client(conn_id, &msg.topic, &msg.payload, msg.qos, msg.retain);
                            }
                        }
                        6 => {
                            // PUBREL (fixed header MUST be 0x62) -> PUBCOMP
                            if hdr != 0x62 || body.len() != 2 {
                                fatal = true;
                                break;
                            }
                            let pid = u16::from_be_bytes([body[0], body[1]]);
                            qos2_inflight.remove(&pid);
                            pending_outbound.push_back(encode_pubcomp(pid).to_vec());
                        }
                        8 => {
                            // SUBSCRIBE (fixed header MUST be 0x82)
                            if hdr != 0x82 {
                                fatal = true;
                                break;
                            }
                            let Ok((pid, filters)) = decode_subscribe(&body) else {
                                fatal = true;
                                break;
                            };
                            // Preserve FIFO ordering of any earlier live packets before SUBACK + retained replay.
                            while let Ok(pkt) = outbound_rx.try_recv() {
                                pending_outbound.push_back(pkt);
                            }
                            let Ok((suback, retained_pkts)) =
                                router.subscribe(conn_id, pid, &filters)
                            else {
                                fatal = true;
                                break;
                            };
                            pending_outbound.push_back(suback);
                            pending_outbound.extend(retained_pkts);
                        }
                        10 => {
                            // UNSUBSCRIBE (fixed header MUST be 0xA2)
                            if hdr != 0xA2 {
                                fatal = true;
                                break;
                            }
                            let Ok((pid, filters)) = decode_unsubscribe(&body) else {
                                fatal = true;
                                break;
                            };
                            let Ok(unsuback) = router.unsubscribe(conn_id, pid, &filters) else {
                                fatal = true;
                                break;
                            };
                            pending_outbound.push_back(unsuback);
                        }
                        12 => {
                            // PINGREQ (fixed header MUST be 0xC0, remaining length 0) -> PINGRESP
                            if hdr != 0xC0 || !body.is_empty() {
                                fatal = true;
                                break;
                            }
                            router.note_client_activity(conn_id, None, None);
                            pending_outbound.push_back(vec![0xD0, 0x00]);
                        }
                        14 => {
                            // Graceful DISCONNECT (fixed header MUST be 0xE0, remaining length 0)
                            if hdr == 0xE0 && body.is_empty() {
                                graceful = true;
                            }
                            fatal = true;
                            break;
                        }
                        // PUBACK (4), PUBCOMP (7)
                        4 | 7 => {
                            if body.len() != 2 {
                                fatal = true;
                                break;
                            }
                        }
                        // Any other packet type (including a second CONNECT) is a protocol violation.
                        _ => {
                            fatal = true;
                            break;
                        }
                    }
                }
                if fatal || read_buf.len() > MAX_PACKET_BYTES + 5 {
                    break;
                }
            }
        }
    }

    if flush_on_exit {
        // Flush queued graceful offline announcements (e.g. `{"online":false}`) before closing.
        let _ = tokio::time::timeout(Duration::from_millis(SHUTDOWN_FLUSH_MS), async {
            while let Some(pkt) = pending_outbound.pop_front() {
                if writer.write_all(&pkt).await.is_err() {
                    break;
                }
            }
            while let Ok(pkt) = outbound_rx.try_recv() {
                if writer.write_all(&pkt).await.is_err() {
                    break;
                }
            }
            let _ = writer.flush().await;
        })
        .await;
    }

    if !graceful
        && !*kick_rx.borrow()
        && !*broker_shutdown.borrow()
        && let Some(will) = connect.will
    {
        router.publish_from_client(conn_id, &will.topic, &will.payload, will.qos, will.retain);
    }
    router.remove_client(conn_id);
    let _ = writer.shutdown().await;
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::opp2::{decode_publish, encode_connect, encode_subscribe};
    use tokio::net::TcpStream;

    #[test]
    fn idle_timeout_is_bounded_even_without_a_client_keepalive() {
        // A declared keep-alive keeps the usual 1.5x grace plus a few seconds.
        assert_eq!(effective_idle_timeout(30), Duration::from_secs(50));
        assert_eq!(effective_idle_timeout(120), Duration::from_secs(185));
        // Zero keep-alive (client promises no pings) must still be reaped, not
        // held forever, or a handful of silent sockets exhaust every client slot.
        assert_eq!(effective_idle_timeout(0), Duration::from_secs(MAX_IDLE_SECS));
        // An oversized declared keep-alive cannot pin a slot for hours either.
        assert_eq!(
            effective_idle_timeout(u16::MAX),
            Duration::from_secs(MAX_IDLE_SECS)
        );
    }

    #[test]
    fn topic_filter_matching_follows_mqtt_311_rules() {
        assert!(match_topic_filter(
            "openpiste/+/apparatus/#",
            "openpiste/4/apparatus/score"
        ));
        assert!(match_topic_filter(
            "openpiste/+/apparatus/#",
            "openpiste/4/apparatus"
        ));
        assert!(match_topic_filter(
            "openpiste/4/software/#",
            "openpiste/4/software/bout"
        ));
        assert!(!match_topic_filter(
            "openpiste/4/software/#",
            "openpiste/5/software/bout"
        ));
        assert!(match_topic_filter("a/+/c", "a/b/c"));
        assert!(!match_topic_filter("a/+/c", "a/b/d"));
        assert!(!match_topic_filter("a/+/c", "a/b/x/c"));
        assert!(match_topic_filter("#", "anything/at/all"));
        assert!(!match_topic_filter("#", "$SYS/broker/clients"));
        assert!(!match_topic_filter("+/broker", "$SYS/broker"));
        assert!(match_topic_filter("$SYS/#", "$SYS/broker/clients"));
    }

    #[test]
    fn validates_mqtt_311_connect_and_publish_constraints() {
        // Empty client_id with clean_session=0 must return CONNACK 0x02
        let mut body = Vec::new();
        crate::opp2::push_mqtt_str(&mut body, "MQTT");
        body.push(4);
        body.push(0x00); // clean_session = 0
        body.extend_from_slice(&30u16.to_be_bytes());
        crate::opp2::push_mqtt_str(&mut body, "");
        assert!(matches!(
            decode_connect(&body),
            Err(ConnectError::Connack(2))
        ));

        // QoS 3 PUBLISH rejected
        assert!(decode_raw_publish(0x36, b"\x00\x01a\x00\x01hi").is_err());
        // Wildcard in PUBLISH topic rejected
        assert!(decode_raw_publish(0x30, b"\x00\x03a/+hi").is_err());
        // Packet ID 0 for QoS 1 rejected
        assert!(decode_raw_publish(0x32, b"\x00\x01a\x00\x00hi").is_err());
        // Empty SUBSCRIBE rejected
        assert!(decode_subscribe(&[0x00, 0x01]).is_err());
    }

    #[tokio::test]
    async fn broker_routes_pub_sub_retained_lwt_local_replay_and_shutdown_flush() {
        let local_received = Arc::new(Mutex::new(Vec::<Opp2Incoming>::new()));
        let local_rx = local_received.clone();

        let broker = start_embedded_broker(
            0,
            None,
            None,
            Arc::new(move |msg| local_rx.lock().push(msg)),
            Arc::new(|| {}),
        )
        .await
        .unwrap();
        let port = broker.port;

        // 1. Fency publishes retained software/connection and software/bout BEFORE ESP32 connects.
        broker.router.publish_local(
            "openpiste/4/software/connection",
            br#"{"online":true}"#,
            1,
            true,
        );
        broker.router.publish_local(
            "openpiste/4/software/bout",
            br#"{"protocol":"OPP2","version":"1.0","boutId":"b1"}"#,
            1,
            true,
        );

        // 2. Connect a simulated venue display subscribing to all openpiste/4/# topics.
        let mut display = TcpStream::connect(("127.0.0.1", port)).await.unwrap();
        display
            .write_all(&encode_connect("display-1", None, None))
            .await
            .unwrap();
        let (hdr, body) = read_packet(&mut display).await.unwrap();
        assert_eq!((hdr >> 4, body[1]), (2, 0));
        display
            .write_all(&encode_subscribe(1, &[("openpiste/4/#", 1)]))
            .await
            .unwrap();
        let (hdr, body) = read_packet(&mut display).await.unwrap();
        assert_eq!(hdr >> 4, 9); // SUBACK
        assert_eq!(body[2], 1);
        // Drain the 2 retained software/* messages sent to display.
        for _ in 0..2 {
            let (hdr, _) = read_packet(&mut display).await.unwrap();
            assert_eq!(hdr >> 4, 3);
        }

        // 3. Connect a simulated ESP32 box with a custom LWT on apparatus/connection.
        let mut esp32 = TcpStream::connect(("127.0.0.1", port)).await.unwrap();
        let mut connect_body = Vec::new();
        crate::opp2::push_mqtt_str(&mut connect_body, "MQTT");
        connect_body.push(4);
        connect_body.push(0x02 | 0x04 | 0x08 | 0x20); // clean + will QoS 1 + retain
        connect_body.extend_from_slice(&30u16.to_be_bytes());
        crate::opp2::push_mqtt_str(&mut connect_body, "esp32-piste-4");
        crate::opp2::push_mqtt_str(&mut connect_body, "openpiste/4/apparatus/connection");
        crate::opp2::push_mqtt_str(&mut connect_body, r#"{"online":false}"#);
        let mut esp_connect = vec![0x10];
        encode_remaining_length(connect_body.len(), &mut esp_connect);
        esp_connect.extend_from_slice(&connect_body);
        esp32.write_all(&esp_connect).await.unwrap();
        let (hdr, body) = read_packet(&mut esp32).await.unwrap();
        assert_eq!((hdr >> 4, body[1]), (2, 0));

        // ESP32 subscribes to software/# and immediately gets both retained messages.
        esp32
            .write_all(&encode_subscribe(1, &[("openpiste/4/software/#", 1)]))
            .await
            .unwrap();
        let (hdr, _) = read_packet(&mut esp32).await.unwrap();
        assert_eq!(hdr >> 4, 9); // SUBACK

        let mut retained_topics = HashSet::new();
        for _ in 0..2 {
            let (hdr, body) = read_packet(&mut esp32).await.unwrap();
            assert_eq!(hdr >> 4, 3);
            let (msg, pid) = decode_publish(hdr, &body).unwrap();
            assert!(msg.retained);
            assert!(pid.is_some());
            retained_topics.insert(msg.topic);
        }
        assert!(retained_topics.contains("openpiste/4/software/connection"));
        assert!(retained_topics.contains("openpiste/4/software/bout"));

        // 4. ESP32 publishes live retained apparatus/score -> reaches PUBACK, display, Fency, and retained_for_local!
        let score_pkt = encode_publish(
            "openpiste/4/apparatus/score",
            br#"{"right":{"score":5},"left":{"score":3}}"#,
            1,
            true,
            10,
        );
        esp32.write_all(&score_pkt).await.unwrap();
        let (hdr, body) = read_packet(&mut esp32).await.unwrap();
        assert_eq!(hdr >> 4, 4); // PUBACK
        assert_eq!(u16::from_be_bytes([body[0], body[1]]), 10);

        let (hdr, body) = read_packet(&mut display).await.unwrap();
        let (msg, _) = decode_publish(hdr, &body).unwrap();
        assert_eq!(msg.topic, "openpiste/4/apparatus/score");

        // ESP32 announces apparatus/connection -> clients_snapshot reflects piste, device, fw_version.
        let conn_pkt = encode_publish(
            "openpiste/4/apparatus/connection",
            br#"{"protocol":"OPP2","online":true,"device":"OpenPiste ESP32","fw_version":"2.1.0"}"#,
            1,
            true,
            11,
        );
        esp32.write_all(&conn_pkt).await.unwrap();
        let (hdr, body) = read_packet(&mut esp32).await.unwrap();
        assert_eq!(hdr >> 4, 4);
        assert_eq!(u16::from_be_bytes([body[0], body[1]]), 11);
        let (_hdr, _body) = read_packet(&mut display).await.unwrap();
        let snapshot = broker.router.clients_snapshot();
        let esp_info = snapshot
            .iter()
            .find(|c| c.client_id == "esp32-piste-4")
            .expect("esp32 client in snapshot");
        assert!(esp_info.apparatus);
        assert_eq!(esp_info.ip, "127.0.0.1");
        assert_eq!(esp_info.piste.as_deref(), Some("4"));
        assert_eq!(esp_info.device.as_deref(), Some("OpenPiste ESP32"));
        assert_eq!(esp_info.fw_version.as_deref(), Some("2.1.0"));
        assert!(!msg.retained);

        let replayed = broker.router.retained_for_local();
        assert!(
            replayed
                .iter()
                .any(|m| m.topic == "openpiste/4/apparatus/score" && m.retained)
        );

        // 5. Abruptly drop ESP32 socket without DISCONNECT -> LWT fires to display & Fency!
        drop(esp32);
        let (hdr, body) = tokio::time::timeout(Duration::from_secs(2), read_packet(&mut display))
            .await
            .unwrap()
            .unwrap();
        let (lwt_msg, _) = decode_publish(hdr, &body).unwrap();
        assert_eq!(lwt_msg.topic, "openpiste/4/apparatus/connection");
        assert_eq!(lwt_msg.payload, r#"{"online":false}"#);

        tokio::time::sleep(Duration::from_millis(20)).await;
        {
            let got = local_received.lock();
            assert!(got.iter().any(|m| m.topic == "openpiste/4/apparatus/score"));
            assert!(got.iter().any(|m| {
                m.topic == "openpiste/4/apparatus/connection" && m.payload == r#"{"online":false}"#
            }));
        }

        // 6. Publishing offline announcement right before shutdown_async must flush to display!
        broker.router.publish_local(
            "openpiste/4/software/connection",
            br#"{"online":false}"#,
            1,
            true,
        );
        broker.shutdown_async().await;
        let (hdr, body) = tokio::time::timeout(Duration::from_secs(2), read_packet(&mut display))
            .await
            .unwrap()
            .unwrap();
        let (off_msg, _) = decode_publish(hdr, &body).unwrap();
        assert_eq!(off_msg.topic, "openpiste/4/software/connection");
        assert_eq!(off_msg.payload, r#"{"online":false}"#);
    }

    #[tokio::test]
    async fn broker_enforces_credentials_and_kicks_duplicate_client_id_without_firing_stale_lwt() {
        let local_received = Arc::new(Mutex::new(Vec::<Opp2Incoming>::new()));
        let local_rx = local_received.clone();
        let broker = start_embedded_broker(
            0,
            None,
            Some(Credentials::Shared(
                "fency".to_string(),
                "secret".to_string(),
            )),
            Arc::new(move |msg| local_rx.lock().push(msg)),
            Arc::new(|| {}),
        )
        .await
        .unwrap();
        let port = broker.port;

        // Bad credentials -> CONNACK code 4
        let mut bad = TcpStream::connect(("127.0.0.1", port)).await.unwrap();
        bad.write_all(&encode_connect("box-1", Some("fency"), Some("wrong")))
            .await
            .unwrap();
        let (hdr, body) = read_packet(&mut bad).await.unwrap();
        assert_eq!((hdr >> 4, body[1]), (2, 4));

        // First client with LWT on openpiste/1/apparatus/connection
        let mut first = TcpStream::connect(("127.0.0.1", port)).await.unwrap();
        let mut cbody = Vec::new();
        crate::opp2::push_mqtt_str(&mut cbody, "MQTT");
        cbody.push(4);
        cbody.push(0xEE); // user + pass + retain + will qos 1 + will + clean
        cbody.extend_from_slice(&30u16.to_be_bytes());
        crate::opp2::push_mqtt_str(&mut cbody, "box-1");
        crate::opp2::push_mqtt_str(&mut cbody, "openpiste/1/apparatus/connection");
        crate::opp2::push_mqtt_str(&mut cbody, r#"{"online":false}"#);
        crate::opp2::push_mqtt_str(&mut cbody, "fency");
        crate::opp2::push_mqtt_str(&mut cbody, "secret");
        let mut pkt = vec![0x10];
        encode_remaining_length(cbody.len(), &mut pkt);
        pkt.extend_from_slice(&cbody);
        first.write_all(&pkt).await.unwrap();
        let (hdr, body) = read_packet(&mut first).await.unwrap();
        assert_eq!((hdr >> 4, body[1]), (2, 0));

        // Second client with same client_id -> accepted and kicks first WITHOUT firing stale LWT
        let mut second = TcpStream::connect(("127.0.0.1", port)).await.unwrap();
        second
            .write_all(&encode_connect("box-1", Some("fency"), Some("secret")))
            .await
            .unwrap();
        let (hdr, body) = read_packet(&mut second).await.unwrap();
        assert_eq!((hdr >> 4, body[1]), (2, 0));

        let mut buf = [0u8; 8];
        let n = tokio::time::timeout(Duration::from_secs(2), first.read(&mut buf))
            .await
            .unwrap()
            .unwrap();
        assert_eq!(n, 0);

        tokio::time::sleep(Duration::from_millis(30)).await;
        assert!(local_received.lock().is_empty());

        broker.shutdown_async().await;
    }

    #[tokio::test]
    async fn broker_streams_500_plus_level3_retained_topics_without_kicking_subscriber() {
        let broker = start_embedded_broker(0, None, None, Arc::new(|_| {}), Arc::new(|| {}))
            .await
            .unwrap();

        // Populate 520 retained Level 3 match topics (well above legacy 256 channel capacity).
        for i in 0..520 {
            let topic = format!("openpiste/paris2026/match/m-{i}");
            let payload = format!(
                r#"{{"protocol":"OPP2","version":"1.0","seq":{},"match_id":"m-{i}"}}"#,
                i + 1
            );
            broker
                .router
                .publish_local(&topic, payload.as_bytes(), 1, true);
        }
        assert_eq!(broker.router.retained_count(), 520);

        let mut display = TcpStream::connect(("127.0.0.1", broker.port))
            .await
            .unwrap();
        display
            .write_all(&encode_connect("l3-display", None, None))
            .await
            .unwrap();
        let (hdr, body) = read_packet(&mut display).await.unwrap();
        assert_eq!((hdr >> 4, body[1]), (2, 0));

        display
            .write_all(&encode_subscribe(1, &[("openpiste/paris2026/#", 1)]))
            .await
            .unwrap();
        let (hdr, _) = read_packet(&mut display).await.unwrap();
        assert_eq!(hdr >> 4, 9); // SUBACK

        let mut seen = HashSet::new();
        for _ in 0..520 {
            let (hdr, body) =
                tokio::time::timeout(Duration::from_secs(5), read_packet(&mut display))
                    .await
                    .unwrap()
                    .unwrap();
            assert_eq!(hdr >> 4, 3);
            let (msg, _) = decode_publish(hdr, &body).unwrap();
            assert!(msg.retained);
            seen.insert(msg.topic);
        }
        assert_eq!(seen.len(), 520);
        broker.shutdown_async().await;
    }

    #[tokio::test]
    async fn broker_serves_mqtt_over_websockets_and_delivers_retained_level3_topics() {
        let broker = start_embedded_broker(0, Some(0), None, Arc::new(|_| {}), Arc::new(|| {}))
            .await
            .unwrap();
        let ws_port = broker.ws_port.expect("ws port bound");

        broker.router.publish_local(
            "openpiste/paris2026/meta",
            br#"{"protocol":"OPP2","version":"1.0","seq":1,"tournament_id":"paris2026","name":"Paris","year":2026}"#,
            1,
            true,
        );

        let mut ws = TcpStream::connect(("127.0.0.1", ws_port)).await.unwrap();
        ws.write_all(
            b"GET / HTTP/1.1\r\nHost: localhost\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: AAAAAAAAAAAAAAAAAAAAAA==\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Protocol: mqtt\r\n\r\n",
        )
        .await
        .unwrap();
        let mut resp = vec![0u8; 512];
        let n = ws.read(&mut resp).await.unwrap();
        assert!(
            std::str::from_utf8(&resp[..n])
                .unwrap()
                .contains("101 Switching Protocols")
        );

        fn mask_ws_binary(payload: &[u8]) -> Vec<u8> {
            let mask = [0x12, 0x34, 0x56, 0x78];
            let mut out = vec![0x82];
            if payload.len() < 126 {
                out.push(0x80 | (payload.len() as u8));
            } else {
                out.push(0x80 | 126);
                out.extend_from_slice(&(payload.len() as u16).to_be_bytes());
            }
            out.extend_from_slice(&mask);
            for (i, &b) in payload.iter().enumerate() {
                out.push(b ^ mask[i & 3]);
            }
            out
        }

        async fn read_ws_binary(stream: &mut TcpStream) -> Vec<u8> {
            let mut hdr = [0u8; 2];
            stream.read_exact(&mut hdr).await.unwrap();
            assert_eq!(hdr[0] & 0x0F, 0x02);
            let len_b = hdr[1] & 0x7F;
            let len = if len_b < 126 {
                usize::from(len_b)
            } else {
                let mut ext = [0u8; 2];
                stream.read_exact(&mut ext).await.unwrap();
                usize::from(u16::from_be_bytes(ext))
            };
            let mut payload = vec![0u8; len];
            stream.read_exact(&mut payload).await.unwrap();
            payload
        }

        // Send MQTT CONNECT over WS
        ws.write_all(&mask_ws_binary(&encode_connect("ws-board", None, None)))
            .await
            .unwrap();
        let connack = read_ws_binary(&mut ws).await;
        assert_eq!(connack, vec![0x20, 0x02, 0x00, 0x00]);

        // Send MQTT SUBSCRIBE over WS
        ws.write_all(&mask_ws_binary(&encode_subscribe(
            1,
            &[("openpiste/paris2026/#", 1)],
        )))
        .await
        .unwrap();

        // Receive SUBACK + retained meta packet across one or more WS binary frames
        let mut mqtt_buf = Vec::new();
        let mut got_suback = false;
        let mut got_meta = false;
        while !(got_suback && got_meta) {
            let chunk = tokio::time::timeout(Duration::from_secs(2), read_ws_binary(&mut ws))
                .await
                .unwrap();
            mqtt_buf.extend_from_slice(&chunk);
            while let Ok(Some((hdr, body))) = try_take_packet(&mut mqtt_buf) {
                if (hdr >> 4) == 9 {
                    got_suback = true;
                } else if (hdr >> 4) == 3 {
                    let (msg, _) = decode_publish(hdr, &body).unwrap();
                    assert_eq!(msg.topic, "openpiste/paris2026/meta");
                    assert!(msg.retained);
                    got_meta = true;
                }
            }
        }
        broker.shutdown_async().await;
    }

    #[tokio::test]
    async fn anonymous_displays_with_same_client_id_coexist_without_kicking() {
        let pass = "cms-secret";
        let digest = crate::vault::io::sha256_hex(pass.as_bytes());
        let access: crate::opp2_access::Access = serde_json::from_value(serde_json::json!({
            "Restricted": {
                "accounts": [{
                    "user": { "username": "cms", "role": "software", "pistes": [] },
                    "digest": digest,
                }],
                "anonymous_read": true,
            }
        }))
        .unwrap();
        let broker = start_embedded_broker(
            0,
            None,
            access.credentials(),
            Arc::new(|_| {}),
            Arc::new(|| {}),
        )
        .await
        .unwrap();
        let port = broker.port;

        fn connect_pkt(client_id: &str, user: Option<&str>, pass: Option<&str>) -> Vec<u8> {
            let mut body = Vec::new();
            crate::opp2::push_mqtt_str(&mut body, "MQTT");
            body.push(4);
            let mut flags = 0x02u8;
            if user.is_some() {
                flags |= 0x80;
                if pass.is_some() {
                    flags |= 0x40;
                }
            }
            body.push(flags);
            body.extend_from_slice(&30u16.to_be_bytes());
            crate::opp2::push_mqtt_str(&mut body, client_id);
            if let Some(u) = user {
                crate::opp2::push_mqtt_str(&mut body, u);
                if let Some(p) = pass {
                    crate::opp2::push_mqtt_str(&mut body, p);
                }
            }
            let mut pkt = vec![0x10];
            encode_remaining_length(body.len(), &mut pkt);
            pkt.extend_from_slice(&body);
            pkt
        }

        // Two anonymous displays share the exact same client_id ("fency-display"):
        // one with no credentials, one with empty string username/password.
        let mut disp1 = TcpStream::connect(("127.0.0.1", port)).await.unwrap();
        disp1
            .write_all(&connect_pkt("fency-display", None, None))
            .await
            .unwrap();
        let (hdr, body) = read_packet(&mut disp1).await.unwrap();
        assert_eq!((hdr >> 4, body[1]), (2, 0));

        let mut disp2 = TcpStream::connect(("127.0.0.1", port)).await.unwrap();
        disp2
            .write_all(&connect_pkt("fency-display", Some(""), Some("")))
            .await
            .unwrap();
        let (hdr, body) = read_packet(&mut disp2).await.unwrap();
        assert_eq!((hdr >> 4, body[1]), (2, 0));

        // Both displays subscribe and must both stay connected and receive live traffic.
        for disp in [&mut disp1, &mut disp2] {
            disp.write_all(&encode_subscribe(1, &[("openpiste/4/software/score", 1)]))
                .await
                .unwrap();
            let (hdr, body) = read_packet(disp).await.unwrap();
            assert_eq!((hdr >> 4, body[2]), (9, 1));
        }

        // An authenticated client reusing the same client_id as an anonymous display MUST connect
        // cleanly without being blocked by or kicking the anonymous displays.
        let mut cms = TcpStream::connect(("127.0.0.1", port)).await.unwrap();
        cms.write_all(&connect_pkt("fency-display", Some("cms"), Some(pass)))
            .await
            .unwrap();
        let (hdr, body) = read_packet(&mut cms).await.unwrap();
        assert_eq!((hdr >> 4, body[1]), (2, 0));

        let snap = broker.router.clients_snapshot();
        assert_eq!(snap.len(), 3);
        assert_eq!(
            snap.iter()
                .filter(|c| c.client_id == "fency-display")
                .count(),
            3
        );

        // Live publish from authenticated CMS reaches BOTH anonymous displays.
        cms.write_all(&encode_publish(
            "openpiste/4/software/score",
            br#"{"left":7,"right":6}"#,
            1,
            false,
            1,
        ))
        .await
        .unwrap();
        let (hdr, _) = read_packet(&mut cms).await.unwrap();
        assert_eq!(hdr >> 4, 4);

        for disp in [&mut disp1, &mut disp2] {
            let (hdr, body) = tokio::time::timeout(Duration::from_secs(2), read_packet(disp))
                .await
                .unwrap()
                .unwrap();
            let (msg, _) = decode_publish(hdr, &body).unwrap();
            assert_eq!(msg.topic, "openpiste/4/software/score");
            assert_eq!(msg.payload, r#"{"left":7,"right":6}"#);
        }

        broker.shutdown_async().await;
    }
}
