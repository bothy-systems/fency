// §20 Federation Cloud Bridge for Fency Desktop:
// Relays retained and live OpenPiste Level 3 (and optional Level 2) MQTT messages from the
// embedded local broker (`opp2_broker.rs`) upstream to any federation, FIE, or Fency cloud
// MQTT 3.1.1 broker over plain TCP (`mqtt://`) or TLS (`mqtts://`), rewriting local topics to
// `openpiste/{country}/{YYYY}/{MM}/{DD}/{tournament_id}/...` per Level 3 §20 & Level 2 §31.2.

use parking_lot::Mutex;
use rustls::pki_types::ServerName;
use serde::{Deserialize, Serialize};
use std::collections::{HashSet, VecDeque};
use std::sync::Arc;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, State};
use tokio::io::{AsyncRead, AsyncReadExt, AsyncWrite, AsyncWriteExt};
use tokio::net::TcpStream;
use tokio::sync::{broadcast, watch};
use tokio_rustls::TlsConnector;

use crate::opp2::{
    MAX_PACKET_BYTES, Opp2Manager, connack_error, encode_publish, encode_remaining_length,
    is_valid_publish_topic, push_mqtt_str, read_packet, try_take_packet,
};
use crate::opp2_broker::BrokerRouter;
use crate::wakelock::WakeLockManager;

const BRIDGE_KEEP_ALIVE_SECS: u16 = 30;
const BRIDGE_PING_INTERVAL_SECS: u64 = 15;
const BRIDGE_WRITE_TIMEOUT_SECS: u64 = 8;
const MAX_INFLIGHT_QOS1: usize = 20;
const STATUS_EMIT_THROTTLE_MS: u64 = 250;

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Opp2BridgeConfig {
    /// Broker URL (`mqtt://host[:1883]` or `mqtts://host[:8883]`).
    pub url: String,
    /// 3-letter uppercase IOC/country code (e.g. "FRA", "GBR", "BEL").
    pub country: String,
    /// Tournament start date as "YYYY-MM-DD".
    pub start_date: String,
    /// Local tournament identifier matching `openpiste/{tournament_id}/...`.
    pub tournament_id: String,
    /// Also relay local Level 2 piste topics (`openpiste/{piste}/{publisher}/{type}`) under the prefix.
    #[serde(default = "default_forward_level2")]
    pub forward_level2: bool,
    pub username: Option<String>,
    pub password: Option<String>,
}

fn default_forward_level2() -> bool {
    true
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Opp2BridgeStatus {
    /// "disconnected" | "connecting" | "connected"
    pub state: String,
    pub url: String,
    pub prefix: String,
    pub forward_level2: bool,
    pub relayed_count: u64,
    pub problem: Option<String>,
}

impl Default for Opp2BridgeStatus {
    fn default() -> Self {
        Self {
            state: "disconnected".to_string(),
            url: String::new(),
            prefix: String::new(),
            forward_level2: true,
            relayed_count: 0,
            problem: None,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct ParsedBrokerUrl {
    pub tls: bool,
    pub host: String,
    pub port: u16,
}

pub(crate) fn parse_broker_url(raw: &str) -> Result<ParsedBrokerUrl, String> {
    let trimmed = raw.trim();
    let (tls, rest, default_port) = if let Some(r) = trimmed.strip_prefix("mqtts://") {
        (true, r, 8883u16)
    } else if let Some(r) = trimmed.strip_prefix("mqtt://") {
        (false, r, 1883u16)
    } else {
        return Err("Broker URL must start with mqtt:// or mqtts://".to_string());
    };
    let authority = rest.split('/').next().unwrap_or("").trim();
    if authority.is_empty() {
        return Err("Broker URL is missing a hostname".to_string());
    }
    if authority.contains('@') {
        return Err(
            "Put credentials in the username/password fields instead of the URL".to_string(),
        );
    }
    let (host, port) = if let Some(bracketed) = authority.strip_prefix('[') {
        let Some((h, after)) = bracketed.split_once(']') else {
            return Err("Invalid IPv6 host in broker URL".to_string());
        };
        let port = if let Some(p_str) = after.strip_prefix(':') {
            p_str
                .parse::<u16>()
                .ok()
                .filter(|&p| p > 0)
                .ok_or_else(|| "Invalid port in broker URL".to_string())?
        } else if after.is_empty() {
            default_port
        } else {
            return Err("Invalid authority in broker URL".to_string());
        };
        (h.to_string(), port)
    } else if let Some((h, p_str)) = authority.rsplit_once(':') {
        if h.contains(':') {
            return Err("IPv6 addresses in broker URL must be wrapped in brackets".to_string());
        }
        let port = p_str
            .parse::<u16>()
            .ok()
            .filter(|&p| p > 0)
            .ok_or_else(|| "Invalid port in broker URL".to_string())?;
        (h.to_string(), port)
    } else {
        (authority.to_string(), default_port)
    };
    if host.is_empty() || host.chars().any(char::is_whitespace) {
        return Err("Invalid broker hostname".to_string());
    }
    Ok(ParsedBrokerUrl { tls, host, port })
}

fn is_valid_segment(s: &str) -> bool {
    !s.is_empty()
        && !s
            .chars()
            .any(|c| matches!(c, '/' | '+' | '#' | '\0') || c.is_whitespace())
}

fn parse_valid_date(raw: &str) -> Result<(String, String, String), String> {
    let trimmed = raw.trim();
    let parts: Vec<&str> = trimmed.split('-').collect();
    if parts.len() != 3
        || parts[0].len() != 4
        || parts[1].len() != 2
        || parts[2].len() != 2
        || !parts
            .iter()
            .all(|part| part.bytes().all(|b| b.is_ascii_digit()))
    {
        return Err("Start date must be YYYY-MM-DD".to_string());
    }
    let year: u32 = parts[0]
        .parse()
        .map_err(|_| "Invalid year in start date".to_string())?;
    let month: u32 = parts[1]
        .parse()
        .map_err(|_| "Invalid month in start date".to_string())?;
    let day: u32 = parts[2]
        .parse()
        .map_err(|_| "Invalid day in start date".to_string())?;
    if !(1900..=9999).contains(&year) || !(1..=12).contains(&month) {
        return Err("Start date out of range".to_string());
    }
    let leap = (year.is_multiple_of(4) && !year.is_multiple_of(100)) || year.is_multiple_of(400);
    let max_day = match month {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        2 if leap => 29,
        2 => 28,
        _ => return Err("Invalid month in start date".to_string()),
    };
    if day < 1 || day > max_day {
        return Err("Invalid calendar day in start date".to_string());
    }
    Ok((
        format!("{year:04}"),
        format!("{month:02}"),
        format!("{day:02}"),
    ))
}

#[derive(Clone, Debug)]
pub(crate) struct CloudPrefix {
    pub tournament_id: String,
    pub base: String,
    pub forward_level2: bool,
}

impl CloudPrefix {
    pub fn build(
        country: &str,
        start_date: &str,
        tournament_id: &str,
        forward_level2: bool,
    ) -> Result<Self, String> {
        let raw_cc = country.trim();
        if raw_cc.len() != 3 || !raw_cc.bytes().all(|b| b.is_ascii_alphabetic()) {
            return Err("Country must be a 3-letter IOC code (e.g. FRA, GBR, BEL)".to_string());
        }
        let cc = raw_cc.to_ascii_uppercase();
        let (year, month, day) = parse_valid_date(start_date)?;
        let tid = tournament_id.trim();
        if !is_valid_segment(tid) || tid == "_provision" {
            return Err("Invalid tournament_id for cloud bridge".to_string());
        }
        Ok(Self {
            tournament_id: tid.to_string(),
            base: format!("openpiste/{cc}/{year}/{month}/{day}/{tid}"),
            forward_level2,
        })
    }

    /// Rewrites a local OpenPiste topic to its §20 federation cloud topic, or returns `None`
    /// if the topic does not belong to this tournament (or Level 2 forwarding is disabled).
    pub fn rewrite_topic(&self, local_topic: &str) -> Option<String> {
        if !is_valid_publish_topic(local_topic) {
            return None;
        }
        // Check Level 2 piste topics BEFORE Level 3 so a numeric `tournament_id` matching a piste
        // (e.g. "1") cannot misroute Level 2 topics or bypass `forward_level2 = false`.
        if is_level2_piste_topic(local_topic) {
            if !self.forward_level2 {
                return None;
            }
            let suffix = local_topic.strip_prefix("openpiste/")?;
            let rewritten = format!("{}/{suffix}", self.base);
            return is_valid_publish_topic(&rewritten).then_some(rewritten);
        }
        let l3_head = format!("openpiste/{}/", self.tournament_id);
        if let Some(rest) = local_topic.strip_prefix(&l3_head) {
            if rest.is_empty() {
                return None;
            }
            let rewritten = format!("{}/{rest}", self.base);
            return is_valid_publish_topic(&rewritten).then_some(rewritten);
        }
        None
    }
}

fn is_level2_piste_topic(topic: &str) -> bool {
    let parts: Vec<&str> = topic.split('/').collect();
    if parts.len() != 4 || parts[0] != "openpiste" {
        return false;
    }
    let piste = parts[1];
    let publisher = parts[2];
    let kind = parts[3];
    !piste.is_empty()
        && piste != "_provision"
        && matches!(publisher, "apparatus" | "software" | "scoresheet")
        && !kind.is_empty()
}

fn encode_bridge_connect(
    client_id: &str,
    username: Option<&str>,
    password: Option<&str>,
) -> Vec<u8> {
    let mut body = Vec::with_capacity(64);
    push_mqtt_str(&mut body, "MQTT");
    body.push(4);
    let mut flags: u8 = 0x02; // Clean Session
    if username.is_some() {
        flags |= 0x80;
        if password.is_some() {
            flags |= 0x40;
        }
    }
    body.push(flags);
    body.extend_from_slice(&BRIDGE_KEEP_ALIVE_SECS.to_be_bytes());
    push_mqtt_str(&mut body, client_id);
    if let Some(user) = username {
        push_mqtt_str(&mut body, user);
        if let Some(pass) = password {
            push_mqtt_str(&mut body, pass);
        }
    }
    let mut packet = Vec::with_capacity(2 + body.len());
    packet.push(0x10);
    encode_remaining_length(body.len(), &mut packet);
    packet.extend_from_slice(&body);
    packet
}

fn build_tls_connector() -> Result<TlsConnector, String> {
    let mut roots = rustls::RootCertStore::empty();
    let cert_res = rustls_native_certs::load_native_certs();
    for cert in cert_res.certs {
        let _ = roots.add(cert);
    }
    if roots.is_empty() {
        return Err("No trusted system root certificates found for TLS".to_string());
    }
    let provider = Arc::new(rustls::crypto::ring::default_provider());
    let config = rustls::ClientConfig::builder_with_provider(provider)
        .with_safe_default_protocol_versions()
        .map_err(|e| format!("Failed to configure TLS: {e}"))?
        .with_root_certificates(roots)
        .with_no_client_auth();
    Ok(TlsConnector::from(Arc::new(config)))
}

enum BridgeStream {
    Plain(TcpStream),
    Tls(Box<tokio_rustls::client::TlsStream<TcpStream>>),
}

async fn connect_upstream(
    target: &ParsedBrokerUrl,
    tls_connector: Option<&TlsConnector>,
) -> Result<BridgeStream, String> {
    let tcp = tokio::time::timeout(
        Duration::from_secs(8),
        TcpStream::connect((target.host.as_str(), target.port)),
    )
    .await
    .map_err(|_| "Timed out connecting to cloud broker".to_string())?
    .map_err(|e| format!("Could not connect to cloud broker: {e}"))?;
    let _ = tcp.set_nodelay(true);

    if !target.tls {
        return Ok(BridgeStream::Plain(tcp));
    }

    let connector =
        tls_connector.ok_or_else(|| "TLS connector unavailable for mqtts:// bridge".to_string())?;
    let server_name = ServerName::try_from(target.host.clone())
        .map_err(|_| format!("Invalid TLS server name: {}", target.host))?;
    let tls_stream =
        tokio::time::timeout(Duration::from_secs(8), connector.connect(server_name, tcp))
            .await
            .map_err(|_| "TLS handshake timed out".to_string())?
            .map_err(|e| format!("TLS handshake failed: {e}"))?;
    Ok(BridgeStream::Tls(Box::new(tls_stream)))
}

struct BridgeInner {
    generation: u64,
    status: Opp2BridgeStatus,
    shutdown: Option<watch::Sender<bool>>,
    last_emit: Instant,
}

pub struct Opp2BridgeManager {
    inner: Arc<Mutex<BridgeInner>>,
}

impl Opp2BridgeManager {
    pub fn new() -> Self {
        Self {
            inner: Arc::new(Mutex::new(BridgeInner {
                generation: 0,
                status: Opp2BridgeStatus::default(),
                shutdown: None,
                last_emit: Instant::now() - Duration::from_secs(10),
            })),
        }
    }

    pub fn status(&self) -> Opp2BridgeStatus {
        self.inner.lock().status.clone()
    }

    pub fn is_active(&self) -> bool {
        self.inner.lock().status.state != "disconnected"
    }

    pub fn stop(&self, app: &AppHandle, wakelock: &WakeLockManager) {
        let next = {
            let mut guard = self.inner.lock();
            guard.generation = guard.generation.wrapping_add(1);
            if let Some(tx) = guard.shutdown.take() {
                let _ = tx.send(true);
            }
            guard.status.state = "disconnected".to_string();
            guard.status.problem = None;
            guard.last_emit = Instant::now();
            guard.status.clone()
        };
        wakelock.set_reason("opp2-bridge", false);
        let _ = app.emit("opp2-bridge-status", next);
    }
}

fn update_bridge_status(
    app: &AppHandle,
    inner: &Arc<Mutex<BridgeInner>>,
    generation: u64,
    state: &str,
    relayed_delta: u64,
    problem: Option<String>,
    force_emit: bool,
) {
    let maybe_emit = {
        let mut guard = inner.lock();
        if guard.generation != generation {
            return;
        }
        let state_changed = guard.status.state != state || guard.status.problem != problem;
        guard.status.state = state.to_string();
        guard.status.relayed_count = guard.status.relayed_count.saturating_add(relayed_delta);
        guard.status.problem = problem;
        let now = Instant::now();
        let should_emit = force_emit
            || state_changed
            || now.duration_since(guard.last_emit)
                >= Duration::from_millis(STATUS_EMIT_THROTTLE_MS);
        if should_emit {
            guard.last_emit = now;
            Some(guard.status.clone())
        } else {
            None
        }
    };
    if let Some(next) = maybe_emit {
        let _ = app.emit("opp2-bridge-status", next);
    }
}

#[derive(Debug, PartialEq, Eq)]
enum SessionExit {
    Shutdown,
    BrokerStopped,
}

fn allocate_pid(next_pid: &mut u16, inflight: &HashSet<u16>) -> Option<u16> {
    for _ in 0..u16::MAX {
        let id = (*next_pid).max(1);
        *next_pid = if id == u16::MAX { 1 } else { id + 1 };
        if !inflight.contains(&id) {
            return Some(id);
        }
    }
    None
}

#[allow(clippy::too_many_arguments)]
async fn run_bridge_session<S: AsyncRead + AsyncWrite + Unpin>(
    mut stream: S,
    client_id: &str,
    username: Option<&str>,
    password: Option<&str>,
    router: &Arc<BrokerRouter>,
    prefix: &CloudPrefix,
    shutdown: &mut watch::Receiver<bool>,
    router_shutdown: &mut watch::Receiver<bool>,
    mut on_connected: impl FnMut(),
    mut on_replay_complete: impl FnMut(),
    mut on_relayed: impl FnMut(u64),
) -> Result<SessionExit, String> {
    let connect_pkt = encode_bridge_connect(client_id, username, password);
    tokio::time::timeout(
        Duration::from_secs(BRIDGE_WRITE_TIMEOUT_SECS),
        stream.write_all(&connect_pkt),
    )
    .await
    .map_err(|_| "Timed out writing CONNECT to cloud broker".to_string())?
    .map_err(|e| e.to_string())?;

    let (hdr, body) = tokio::time::timeout(Duration::from_secs(6), read_packet(&mut stream))
        .await
        .map_err(|_| "Timed out waiting for cloud CONNACK".to_string())??;
    if (hdr >> 4) != 2 || body.len() < 2 {
        return Err("Unexpected response instead of CONNACK from cloud broker".to_string());
    }
    if body[1] != 0 {
        return Err(connack_error(body[1]));
    }

    // Atomically subscribe to live broker tap + snapshot retained topics under one lock.
    let (mut tap_rx, initial_retained) = router.subscribe_tap_with_snapshot();

    on_connected();

    let (mut reader, mut writer) = tokio::io::split(stream);
    let mut next_pid: u16 = 1;
    let mut inflight: HashSet<u16> = HashSet::with_capacity(MAX_INFLIGHT_QOS1);
    let mut pending_queue: VecDeque<(String, Vec<u8>, u8, bool)> = initial_retained
        .into_iter()
        .filter_map(|(local_topic, payload)| {
            let cloud_topic = prefix.rewrite_topic(&local_topic)?;
            Some((cloud_topic, payload, 1u8, true))
        })
        .collect();
    let mut replay_remaining = pending_queue.len();
    let mut replay_done_notified = false;
    if replay_remaining == 0 {
        replay_done_notified = true;
        on_replay_complete();
    }

    let mut ping = tokio::time::interval(Duration::from_secs(BRIDGE_PING_INTERVAL_SECS));
    ping.tick().await;
    let mut awaiting_pingresp = false;
    let mut read_buf = Vec::with_capacity(1024);
    let mut chunk = [0u8; 1024];

    loop {
        // Fill the bounded QoS 1 in-flight window from `pending_queue` without blocking reader.
        while let Some((_, _, qos, _)) = pending_queue.front() {
            if *qos > 0 && inflight.len() >= MAX_INFLIGHT_QOS1 {
                break;
            }
            let Some((cloud_topic, payload, qos, retain)) = pending_queue.pop_front() else {
                break;
            };
            let pid = if qos > 0 {
                let Some(id) = allocate_pid(&mut next_pid, &inflight) else {
                    return Err("Exhausted QoS 1 packet identifiers".to_string());
                };
                inflight.insert(id);
                id
            } else {
                0
            };
            let pkt = encode_publish(&cloud_topic, &payload, qos, retain, pid);
            tokio::time::timeout(
                Duration::from_secs(BRIDGE_WRITE_TIMEOUT_SECS),
                writer.write_all(&pkt),
            )
            .await
            .map_err(|_| "Timed out relaying message to cloud broker".to_string())?
            .map_err(|e| e.to_string())?;
            if qos == 0 {
                on_relayed(1);
            }
            replay_remaining = replay_remaining.saturating_sub(1);
        }

        if !replay_done_notified && replay_remaining == 0 && inflight.is_empty() {
            replay_done_notified = true;
            on_replay_complete();
        }

        tokio::select! {
            _ = shutdown.changed() => {
                if *shutdown.borrow() {
                    let _ = tokio::time::timeout(Duration::from_secs(1), writer.write_all(&[0xE0, 0x00])).await;
                    let _ = writer.shutdown().await;
                    return Ok(SessionExit::Shutdown);
                }
            }
            _ = router_shutdown.changed() => {
                if *router_shutdown.borrow() {
                    let _ = tokio::time::timeout(Duration::from_secs(1), writer.write_all(&[0xE0, 0x00])).await;
                    let _ = writer.shutdown().await;
                    return Ok(SessionExit::BrokerStopped);
                }
            }
            _ = ping.tick() => {
                if awaiting_pingresp {
                    return Err("Cloud broker keep-alive timeout".to_string());
                }
                awaiting_pingresp = true;
                tokio::time::timeout(
                    Duration::from_secs(BRIDGE_WRITE_TIMEOUT_SECS),
                    writer.write_all(&[0xC0, 0x00]),
                )
                .await
                .map_err(|_| "Timed out writing PINGREQ to cloud broker".to_string())?
                .map_err(|e| e.to_string())?;
            }
            tap = tap_rx.recv(), if pending_queue.len() < 4_096 => {
                match tap {
                    Ok(ev) => {
                        if let Some(cloud_topic) = prefix.rewrite_topic(&ev.topic) {
                            pending_queue.push_back((cloud_topic, ev.payload, ev.qos.min(1), ev.retain));
                        }
                    }
                    Err(broadcast::error::RecvError::Lagged(_)) => {
                        // Force clean reconnect + full retained re-sync when lagged.
                        return Err("Bridge lagged behind local burst; re-syncing".to_string());
                    }
                    Err(broadcast::error::RecvError::Closed) => {
                        return Ok(SessionExit::BrokerStopped);
                    }
                }
            }
            read_res = reader.read(&mut chunk) => {
                let n = read_res.map_err(|e| e.to_string())?;
                if n == 0 {
                    return Err("Cloud broker closed connection".to_string());
                }
                read_buf.extend_from_slice(&chunk[..n]);
                let mut acked = 0u64;
                while let Some((pkt_hdr, pkt_body)) = try_take_packet(&mut read_buf)? {
                    awaiting_pingresp = false;
                    // PUBACK (4): release in-flight slot and count confirmed delivery.
                    if (pkt_hdr >> 4) == 4 && pkt_body.len() == 2 {
                        let pid = u16::from_be_bytes([pkt_body[0], pkt_body[1]]);
                        if inflight.remove(&pid) {
                            acked += 1;
                        }
                    }
                }
                if read_buf.len() > MAX_PACKET_BYTES + 5 {
                    return Err("Cloud broker packet exceeded limit".to_string());
                }
                if acked > 0 {
                    on_relayed(acked);
                }
            }
        }
    }
}

#[tauri::command]
pub fn opp2_bridge_status(bridge: State<'_, Opp2BridgeManager>) -> Opp2BridgeStatus {
    bridge.status()
}

#[tauri::command]
pub fn opp2_bridge_stop(
    app: AppHandle,
    bridge: State<'_, Opp2BridgeManager>,
    wakelock: State<'_, Arc<WakeLockManager>>,
) -> Opp2BridgeStatus {
    bridge.stop(&app, &wakelock);
    bridge.status()
}

#[tauri::command]
pub fn opp2_bridge_start(
    app: AppHandle,
    opp2: State<'_, Opp2Manager>,
    bridge: State<'_, Opp2BridgeManager>,
    wakelock: State<'_, Arc<WakeLockManager>>,
    config: Opp2BridgeConfig,
) -> Result<Opp2BridgeStatus, String> {
    let target = parse_broker_url(&config.url)?;
    let prefix = CloudPrefix::build(
        &config.country,
        &config.start_date,
        &config.tournament_id,
        config.forward_level2,
    )?;
    let router = opp2.broker_router().ok_or_else(|| {
        "Start the built-in OpenPiste broker before enabling the Federation Cloud Bridge"
            .to_string()
    })?;
    let mut router_shutdown = router.shutdown_receiver();
    if *router_shutdown.borrow() {
        return Err(
            "Start the built-in OpenPiste broker before enabling the Federation Cloud Bridge"
                .to_string(),
        );
    }
    let username = config
        .username
        .map(|u| u.trim().to_string())
        .filter(|u| !u.is_empty());
    let password = config.password.filter(|p| !p.is_empty());
    if password.is_some() && username.is_none() {
        return Err("Username is required when a password is set".to_string());
    }

    let (shutdown_tx, mut shutdown_rx) = watch::channel(false);
    let (generation, next_status) = {
        let mut guard = bridge.inner.lock();
        guard.generation = guard.generation.wrapping_add(1);
        if let Some(old) = guard.shutdown.take() {
            let _ = old.send(true);
        }
        guard.shutdown = Some(shutdown_tx);
        guard.last_emit = Instant::now();
        guard.status = Opp2BridgeStatus {
            state: "connecting".to_string(),
            url: config.url.trim().to_string(),
            prefix: prefix.base.clone(),
            forward_level2: prefix.forward_level2,
            relayed_count: 0,
            problem: None,
        };
        (guard.generation, guard.status.clone())
    };
    wakelock.set_reason("opp2-bridge", true);
    let _ = app.emit("opp2-bridge-status", next_status.clone());

    let inner = bridge.inner.clone();
    let app_clone = app.clone();
    let wakelock_clone = wakelock.inner().clone();
    tauri::async_runtime::spawn(async move {
        let mut backoff_secs = 1u64;
        let client_id = format!("fency-bridge-{:08x}", rand::random::<u32>());

        // Load OS root certificates once off the Tokio async runtime thread if TLS is required.
        let tls_connector = if target.tls {
            match tokio::task::spawn_blocking(build_tls_connector).await {
                Ok(Ok(conn)) => Some(conn),
                Ok(Err(err)) => {
                    update_bridge_status(
                        &app_clone,
                        &inner,
                        generation,
                        "disconnected",
                        0,
                        Some(err),
                        true,
                    );
                    wakelock_clone.set_reason("opp2-bridge", false);
                    return;
                }
                Err(_) => {
                    update_bridge_status(
                        &app_clone,
                        &inner,
                        generation,
                        "disconnected",
                        0,
                        Some("Failed to load TLS root certificates".to_string()),
                        true,
                    );
                    wakelock_clone.set_reason("opp2-bridge", false);
                    return;
                }
            }
        } else {
            None
        };

        loop {
            if *shutdown_rx.borrow() {
                break;
            }
            if *router_shutdown.borrow() {
                update_bridge_status(
                    &app_clone,
                    &inner,
                    generation,
                    "disconnected",
                    0,
                    None,
                    true,
                );
                wakelock_clone.set_reason("opp2-bridge", false);
                break;
            }
            update_bridge_status(&app_clone, &inner, generation, "connecting", 0, None, false);

            let stream_res = tokio::select! {
                _ = shutdown_rx.changed() => break,
                _ = router_shutdown.changed() => {
                    update_bridge_status(&app_clone, &inner, generation, "disconnected", 0, None, true);
                    wakelock_clone.set_reason("opp2-bridge", false);
                    break;
                }
                res = connect_upstream(&target, tls_connector.as_ref()) => res,
            };

            let stream = match stream_res {
                Ok(s) => s,
                Err(err) => {
                    update_bridge_status(
                        &app_clone,
                        &inner,
                        generation,
                        "connecting",
                        0,
                        Some(err),
                        true,
                    );
                    let delay = Duration::from_secs(backoff_secs);
                    backoff_secs = (backoff_secs * 2).min(30);
                    tokio::select! {
                        _ = shutdown_rx.changed() => break,
                        _ = router_shutdown.changed() => {
                            update_bridge_status(&app_clone, &inner, generation, "disconnected", 0, None, true);
                            wakelock_clone.set_reason("opp2-bridge", false);
                            break;
                        }
                        _ = tokio::time::sleep(delay) => continue,
                    }
                }
            };

            let session_res = match stream {
                BridgeStream::Plain(tcp) => {
                    run_bridge_session(
                        tcp,
                        &client_id,
                        username.as_deref(),
                        password.as_deref(),
                        &router,
                        &prefix,
                        &mut shutdown_rx,
                        &mut router_shutdown,
                        || {
                            update_bridge_status(
                                &app_clone,
                                &inner,
                                generation,
                                "connected",
                                0,
                                None,
                                true,
                            );
                        },
                        || {
                            backoff_secs = 1;
                            update_bridge_status(
                                &app_clone,
                                &inner,
                                generation,
                                "connected",
                                0,
                                None,
                                true,
                            );
                        },
                        |delta| {
                            update_bridge_status(
                                &app_clone,
                                &inner,
                                generation,
                                "connected",
                                delta,
                                None,
                                false,
                            );
                        },
                    )
                    .await
                }
                BridgeStream::Tls(tls) => {
                    run_bridge_session(
                        *tls,
                        &client_id,
                        username.as_deref(),
                        password.as_deref(),
                        &router,
                        &prefix,
                        &mut shutdown_rx,
                        &mut router_shutdown,
                        || {
                            update_bridge_status(
                                &app_clone,
                                &inner,
                                generation,
                                "connected",
                                0,
                                None,
                                true,
                            );
                        },
                        || {
                            backoff_secs = 1;
                            update_bridge_status(
                                &app_clone,
                                &inner,
                                generation,
                                "connected",
                                0,
                                None,
                                true,
                            );
                        },
                        |delta| {
                            update_bridge_status(
                                &app_clone,
                                &inner,
                                generation,
                                "connected",
                                delta,
                                None,
                                false,
                            );
                        },
                    )
                    .await
                }
            };

            if *shutdown_rx.borrow() || matches!(session_res, Ok(SessionExit::Shutdown)) {
                break;
            }
            if *router_shutdown.borrow() || matches!(session_res, Ok(SessionExit::BrokerStopped)) {
                update_bridge_status(
                    &app_clone,
                    &inner,
                    generation,
                    "disconnected",
                    0,
                    None,
                    true,
                );
                wakelock_clone.set_reason("opp2-bridge", false);
                break;
            }
            let problem = session_res
                .err()
                .unwrap_or_else(|| "Cloud bridge disconnected".to_string());
            update_bridge_status(
                &app_clone,
                &inner,
                generation,
                "connecting",
                0,
                Some(problem),
                true,
            );
            let delay = Duration::from_secs(backoff_secs);
            backoff_secs = (backoff_secs * 2).min(30);
            tokio::select! {
                _ = shutdown_rx.changed() => break,
                _ = router_shutdown.changed() => {
                    update_bridge_status(&app_clone, &inner, generation, "disconnected", 0, None, true);
                    wakelock_clone.set_reason("opp2-bridge", false);
                    break;
                }
                _ = tokio::time::sleep(delay) => {}
            }
        }
    });

    Ok(next_status)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::opp2::{decode_publish, encode_connect, encode_subscribe};
    use crate::opp2_broker::start_embedded_broker;
    use std::collections::HashSet;

    #[test]
    fn parses_mqtt_and_mqtts_urls_and_validates_cloud_prefix() {
        assert_eq!(
            parse_broker_url("mqtt://broker.fed.org").unwrap(),
            ParsedBrokerUrl {
                tls: false,
                host: "broker.fed.org".to_string(),
                port: 1883
            }
        );
        assert_eq!(
            parse_broker_url("mqtts://cloud.openpiste.org:8883").unwrap(),
            ParsedBrokerUrl {
                tls: true,
                host: "cloud.openpiste.org".to_string(),
                port: 8883
            }
        );
        assert!(parse_broker_url("http://example.com").is_err());
        assert!(parse_broker_url("mqtt://").is_err());
        assert!(parse_broker_url("mqtt://user:pass@broker.fed.org").is_err());
        assert!(parse_broker_url("mqtt://::1").is_err());
        assert_eq!(
            parse_broker_url("mqtt://[::1]:1884").unwrap(),
            ParsedBrokerUrl {
                tls: false,
                host: "::1".to_string(),
                port: 1884
            }
        );

        let prefix = CloudPrefix::build("fra", "2026-01-16", "paris2026", true).unwrap();
        assert_eq!(prefix.base, "openpiste/FRA/2026/01/16/paris2026");
        assert_eq!(
            prefix.rewrite_topic("openpiste/paris2026/meta").as_deref(),
            Some("openpiste/FRA/2026/01/16/paris2026/meta")
        );
        assert_eq!(
            prefix
                .rewrite_topic("openpiste/4/apparatus/score")
                .as_deref(),
            Some("openpiste/FRA/2026/01/16/paris2026/4/apparatus/score")
        );
        // Unrelated tournament topic is NOT relayed
        assert_eq!(prefix.rewrite_topic("openpiste/other/meta"), None);

        // Invalid dates (including '+' wildcard injection) & non-3-letter country codes rejected
        assert!(CloudPrefix::build("FR", "2026-01-16", "paris2026", true).is_err());
        assert!(CloudPrefix::build("FRANCE", "2026-01-16", "paris2026", true).is_err());
        assert!(CloudPrefix::build("U1S2A3", "2026-01-16", "paris2026", true).is_err());
        assert!(CloudPrefix::build("FRA", "2026-02-31", "paris2026", true).is_err());
        assert!(CloudPrefix::build("FRA", "2026-+1-+5", "paris2026", true).is_err());
        assert!(CloudPrefix::build("FRA", "2026-01-16", "bad/id", true).is_err());

        // When forward_level2 is false, Level 2 topics are skipped even if tournament_id matches a piste
        let l3_only = CloudPrefix::build("GBR", "2026-06-01", "1", false).unwrap();
        assert_eq!(l3_only.rewrite_topic("openpiste/1/apparatus/score"), None);
        assert_eq!(
            l3_only.rewrite_topic("openpiste/1/pistes").as_deref(),
            Some("openpiste/GBR/2026/06/01/1/pistes")
        );
    }

    #[tokio::test]
    async fn bridge_relays_retained_and_live_level3_and_level2_topics_between_brokers() {
        let local = start_embedded_broker(0, None, None, Arc::new(|_| {}), Arc::new(|| {}))
            .await
            .unwrap();
        let cloud = start_embedded_broker(0, None, None, Arc::new(|_| {}), Arc::new(|| {}))
            .await
            .unwrap();

        // Populate 45 retained Level 3 topics (> MAX_INFLIGHT_QOS1 = 20) BEFORE bridge starts
        // to exercise bounded QoS 1 windowing and PUBACK draining.
        local.router.publish_local(
            "openpiste/paris2026/meta",
            br#"{"protocol":"OPP2","version":"1.0","seq":1,"tournament_id":"paris2026","name":"Paris","year":2026}"#,
            1,
            true,
        );
        for idx in 1..=44 {
            local.router.publish_local(
                &format!("openpiste/paris2026/match/m{idx}"),
                br#"{"protocol":"OPP2","version":"1.0","seq":1}"#,
                1,
                true,
            );
        }

        let prefix = CloudPrefix::build("FRA", "2026-01-16", "paris2026", true).unwrap();
        let (_shutdown_tx, mut shutdown_rx) = watch::channel(false);
        let local_router = local.router.clone();
        let mut router_shutdown = local.router.shutdown_receiver();
        let cloud_port = cloud.port;

        // Subscribe a cloud consumer before bridging starts
        let mut cloud_sub = TcpStream::connect(("127.0.0.1", cloud_port)).await.unwrap();
        cloud_sub
            .write_all(&encode_connect("cloud-viewer", None, None))
            .await
            .unwrap();
        let _ = read_packet(&mut cloud_sub).await.unwrap(); // CONNACK
        cloud_sub
            .write_all(&encode_subscribe(
                1,
                &[("openpiste/FRA/2026/01/16/paris2026/#", 1)],
            ))
            .await
            .unwrap();
        let _ = read_packet(&mut cloud_sub).await.unwrap(); // SUBACK

        let (ready_tx, ready_rx) = tokio::sync::oneshot::channel();
        let mut ready_tx = Some(ready_tx);
        let (replay_tx, replay_rx) = tokio::sync::oneshot::channel();
        let mut replay_tx = Some(replay_tx);
        let bridge_task = tokio::spawn(async move {
            let tcp = TcpStream::connect(("127.0.0.1", cloud_port)).await.unwrap();
            run_bridge_session(
                tcp,
                "test-bridge",
                None,
                None,
                &local_router,
                &prefix,
                &mut shutdown_rx,
                &mut router_shutdown,
                || {
                    if let Some(tx) = ready_tx.take() {
                        let _ = tx.send(());
                    }
                },
                || {
                    if let Some(tx) = replay_tx.take() {
                        let _ = tx.send(());
                    }
                },
                |_| {},
            )
            .await
            .unwrap()
        });

        ready_rx.await.unwrap();
        tokio::time::timeout(Duration::from_secs(5), replay_rx)
            .await
            .unwrap()
            .unwrap();

        // Publish a live Level 2 piste score on local -> should arrive on cloud under §20 prefix!
        local.router.publish_local(
            "openpiste/4/apparatus/score",
            br#"{"right":{"score":5},"left":{"score":2}}"#,
            1,
            true,
        );

        let mut received = HashSet::new();
        for _ in 0..46 {
            let (hdr, body) =
                tokio::time::timeout(Duration::from_secs(5), read_packet(&mut cloud_sub))
                    .await
                    .unwrap()
                    .unwrap();
            let (msg, _) = decode_publish(hdr, &body).unwrap();
            received.insert(msg.topic);
        }
        assert!(received.contains("openpiste/FRA/2026/01/16/paris2026/meta"));
        assert!(received.contains("openpiste/FRA/2026/01/16/paris2026/match/m44"));
        assert!(received.contains("openpiste/FRA/2026/01/16/paris2026/4/apparatus/score"));

        // Shutting down local broker MUST cause run_bridge_session to exit with BrokerStopped
        local.shutdown_async().await;
        let exit = tokio::time::timeout(Duration::from_secs(3), bridge_task)
            .await
            .unwrap()
            .unwrap();
        assert_eq!(exit, SessionExit::BrokerStopped);
        cloud.shutdown_async().await;
    }
}
