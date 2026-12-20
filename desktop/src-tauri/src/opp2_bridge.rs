// §20 Federation Cloud Bridge for Fency Desktop:
// Relays retained and live OpenPiste Level 3 (and optional Level 2) MQTT messages from the
// embedded local broker (`opp2_broker.rs`) upstream to any federation, FIE, or Fency cloud
// MQTT 3.1.1 broker over plain TCP (`mqtt://`), TLS (`mqtts://`), WebSockets (`ws://`), or
// WebSockets over TLS (`wss://`), rewriting local topics to
// `openpiste/{country}/{YYYY}/{MM}/{DD}/{tournament_id}/...` per Level 3 §20 & Level 2 §31.2.

use parking_lot::Mutex;
use rustls::pki_types::ServerName;
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashSet, VecDeque};
use std::pin::Pin;
use std::sync::Arc;
use std::task::{Context, Poll};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, State};
use tokio::io::{AsyncRead, AsyncReadExt, AsyncWrite, AsyncWriteExt, DuplexStream, ReadBuf};
use tokio::net::TcpStream;
use tokio::sync::{broadcast, mpsc, watch};
use tokio_rustls::TlsConnector;

use crate::opp2::{
    MAX_PACKET_BYTES, Opp2Manager, connack_error, encode_publish, encode_remaining_length,
    is_valid_publish_topic, push_mqtt_str, read_packet, try_take_packet,
};
use crate::opp2_broker::BrokerRouter;
use crate::opp2_ws::{
    base64_encode, compute_accept_key, find_header_end, read_exact_with_leftover,
};
use crate::wakelock::WakeLockManager;

const BRIDGE_KEEP_ALIVE_SECS: u16 = 30;
const BRIDGE_PING_INTERVAL_SECS: u64 = 15;
const BRIDGE_WRITE_TIMEOUT_SECS: u64 = 8;
const MAX_INFLIGHT_QOS1: usize = 20;
const STATUS_EMIT_THROTTLE_MS: u64 = 250;
const MAX_WS_HANDSHAKE_BYTES: usize = 8192;
const MAX_WS_FRAME_BYTES: usize = MAX_PACKET_BYTES + 64;
const WS_DUPLEX_BUF_BYTES: usize = 64 * 1024;

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Opp2BridgeConfig {
    /// Broker URL (`mqtt://host[:1883]`, `mqtts://host[:8883]`, `ws://host[:80][/path]`, or `wss://host[:443][/path]`).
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

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum BrokerTransport {
    Mqtt,
    WebSocket,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct ParsedBrokerUrl {
    pub transport: BrokerTransport,
    pub tls: bool,
    pub host: String,
    pub port: u16,
    pub path: String,
}

impl ParsedBrokerUrl {
    fn ws_host_header(&self) -> String {
        let host_part = if self.host.contains(':') {
            format!("[{}]", self.host)
        } else {
            self.host.clone()
        };
        let default_port = if self.tls { 443 } else { 80 };
        if self.port == default_port {
            host_part
        } else {
            format!("{host_part}:{}", self.port)
        }
    }
}

pub(crate) fn parse_broker_url(raw: &str) -> Result<ParsedBrokerUrl, String> {
    let trimmed = raw.trim();
    let (transport, tls, rest, default_port) = if let Some(r) = trimmed.strip_prefix("mqtts://") {
        (BrokerTransport::Mqtt, true, r, 8883u16)
    } else if let Some(r) = trimmed.strip_prefix("mqtt://") {
        (BrokerTransport::Mqtt, false, r, 1883u16)
    } else if let Some(r) = trimmed.strip_prefix("wss://") {
        (BrokerTransport::WebSocket, true, r, 443u16)
    } else if let Some(r) = trimmed.strip_prefix("ws://") {
        (BrokerTransport::WebSocket, false, r, 80u16)
    } else {
        return Err("Broker URL must start with mqtt://, mqtts://, ws://, or wss://".to_string());
    };
    let (raw_authority, path) = match rest.find(['/', '?']) {
        Some(idx) => {
            let tail = &rest[idx..];
            let p = if tail.starts_with('?') {
                format!("/{tail}")
            } else {
                tail.to_string()
            };
            (&rest[..idx], p)
        }
        None => (rest, "/".to_string()),
    };
    let authority = raw_authority.trim();
    if authority.is_empty() {
        return Err("Broker URL is missing a hostname".to_string());
    }
    if authority.contains('@') {
        return Err(
            "Put credentials in the username/password fields instead of the URL".to_string(),
        );
    }
    if path.chars().any(|c| c.is_control() || c.is_whitespace()) {
        return Err("Invalid path in broker URL".to_string());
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
    if host.is_empty() || host.chars().any(|c| c.is_control() || c.is_whitespace()) {
        return Err("Invalid broker hostname".to_string());
    }
    let normalized_path = match transport {
        BrokerTransport::Mqtt => "/".to_string(),
        BrokerTransport::WebSocket => path,
    };
    Ok(ParsedBrokerUrl {
        transport,
        tls,
        host,
        port,
        path: normalized_path,
    })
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
    pub country: String,
    pub start_date: String,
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
            country: cc.clone(),
            start_date: format!("{year}-{month}-{day}"),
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
            if !is_level3_suffix(rest) {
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
    if parts.len() < 4 || parts[0] != "openpiste" || parts.iter().any(|s| s.is_empty()) {
        return false;
    }
    let piste = parts[1];
    let publisher = parts[2];
    piste != "_provision"
        && (matches!(
            publisher,
            "apparatus" | "software" | "remote" | "var" | "scoresheet"
        ) || (publisher.starts_with("x_") && publisher.len() > 2))
}

fn is_level3_suffix(rest: &str) -> bool {
    if rest.is_empty() || rest.split('/').any(str::is_empty) {
        return false;
    }
    matches!(rest, "meta" | "pistes" | "officials" | "identity")
        || rest.starts_with("competition/")
        || rest.starts_with("match/")
}

// ---------------------------------------------------------------------------
// Level 2 §31.5 Tournament Identity Synthesis
// ---------------------------------------------------------------------------

#[derive(Serialize)]
struct IdentityTournament {
    id: String,
    name: String,
    city: String,
    country: String,
    start_date: String,
    end_date: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    organiser: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    ext_id: Option<String>,
}

#[derive(Serialize)]
struct IdentityCompetition {
    id: String,
    name: String,
    weapon: String,
    #[serde(rename = "type")]
    comp_type: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    category: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    gender: Option<String>,
}

#[derive(Serialize)]
struct IdentityPayload {
    protocol: &'static str,
    version: &'static str,
    tournament: IdentityTournament,
    competitions: Vec<IdentityCompetition>,
}

fn non_empty_str<'a>(obj: &'a serde_json::Value, key: &str) -> Option<&'a str> {
    obj.get(key)
        .and_then(serde_json::Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
}

struct IdentitySynthesizer {
    meta_topic: String,
    identity_topic: String,
    comp_prefix: String,
    cloud_identity_topic: String,
    tournament_id: String,
    country: String,
    default_start_date: String,
    tournament_meta: Option<serde_json::Value>,
    competitions: BTreeMap<String, serde_json::Value>,
    cms_identity_active: bool,
    last_published: Option<Vec<u8>>,
}

impl IdentitySynthesizer {
    fn new(prefix: &CloudPrefix) -> Self {
        Self {
            meta_topic: format!("openpiste/{}/meta", prefix.tournament_id),
            identity_topic: format!("openpiste/{}/identity", prefix.tournament_id),
            comp_prefix: format!("openpiste/{}/competition/", prefix.tournament_id),
            cloud_identity_topic: format!("{}/identity", prefix.base),
            tournament_id: prefix.tournament_id.clone(),
            country: prefix.country.clone(),
            default_start_date: prefix.start_date.clone(),
            tournament_meta: None,
            competitions: BTreeMap::new(),
            cms_identity_active: false,
            last_published: None,
        }
    }

    /// Updates internal state from a local retained or live message. Returns `true` when
    /// tournament or competition metadata changed and a new synthesized identity (or tombstone)
    /// may be emitted.
    fn observe(&mut self, local_topic: &str, payload: &[u8]) -> bool {
        if local_topic == self.identity_topic {
            self.cms_identity_active = !payload.is_empty();
            self.last_published = None;
            return false;
        }
        if local_topic == self.meta_topic {
            if payload.is_empty() {
                self.tournament_meta = None;
                self.competitions.clear();
                if self.cms_identity_active {
                    self.last_published = None;
                    return false;
                }
                return self.last_published.is_some();
            }
            if let Ok(val) = serde_json::from_slice::<serde_json::Value>(payload)
                && val.is_object()
            {
                self.tournament_meta = Some(val);
                return true;
            }
            return false;
        }
        if let Some(rest) = local_topic.strip_prefix(&self.comp_prefix)
            && let Some(cid) = rest.strip_suffix("/meta")
            && !cid.is_empty()
            && !cid.contains('/')
        {
            if payload.is_empty() {
                return self.competitions.remove(cid).is_some();
            }
            if let Ok(val) = serde_json::from_slice::<serde_json::Value>(payload)
                && val.is_object()
            {
                self.competitions.insert(cid.to_string(), val);
                return true;
            }
        }
        false
    }

    fn synthesize(&mut self) -> Option<(String, Vec<u8>)> {
        if self.cms_identity_active {
            return None;
        }
        let Some(meta) = self.tournament_meta.as_ref() else {
            if self.last_published.take().is_some() {
                return Some((self.cloud_identity_topic.clone(), Vec::new()));
            }
            return None;
        };
        let start_date = non_empty_str(meta, "start_date")
            .unwrap_or(&self.default_start_date)
            .to_string();
        let end_date = non_empty_str(meta, "end_date")
            .or_else(|| non_empty_str(meta, "start_date"))
            .unwrap_or(&self.default_start_date)
            .to_string();
        let tournament = IdentityTournament {
            id: self.tournament_id.clone(),
            name: non_empty_str(meta, "name")
                .unwrap_or(&self.tournament_id)
                .to_string(),
            city: non_empty_str(meta, "city")
                .or_else(|| non_empty_str(meta, "venue"))
                .unwrap_or("")
                .to_string(),
            country: self.country.clone(),
            start_date,
            end_date,
            organiser: non_empty_str(meta, "organiser").map(str::to_string),
            ext_id: non_empty_str(meta, "ext_id").map(str::to_string),
        };
        let competitions = self
            .competitions
            .iter()
            .map(|(cid, comp)| IdentityCompetition {
                id: cid.clone(),
                name: non_empty_str(comp, "title")
                    .or_else(|| non_empty_str(comp, "name"))
                    .unwrap_or("")
                    .to_string(),
                weapon: non_empty_str(comp, "weapon").unwrap_or("").to_string(),
                comp_type: non_empty_str(comp, "type").unwrap_or("").to_string(),
                category: non_empty_str(comp, "category").map(str::to_string),
                gender: non_empty_str(comp, "sex")
                    .or_else(|| non_empty_str(comp, "gender"))
                    .map(str::to_string),
            })
            .collect();
        let doc = IdentityPayload {
            protocol: "OPP2",
            version: "1.0",
            tournament,
            competitions,
        };
        let bytes = serde_json::to_vec(&doc).ok()?;
        if self.last_published.as_deref() == Some(bytes.as_slice()) {
            return None;
        }
        self.last_published = Some(bytes.clone());
        Some((self.cloud_identity_topic.clone(), bytes))
    }

    fn observe_and_synthesize(
        &mut self,
        local_topic: &str,
        payload: &[u8],
    ) -> Option<(String, Vec<u8>)> {
        if self.observe(local_topic, payload) {
            self.synthesize()
        } else {
            None
        }
    }
}

// ---------------------------------------------------------------------------
// RFC 6455 Outbound Client WebSocket Adapter (ws:// and wss://)
// ---------------------------------------------------------------------------

fn encode_client_ws_frame(opcode: u8, payload: &[u8]) -> Vec<u8> {
    let len = payload.len();
    let mask: [u8; 4] = rand::random();
    let mut frame = Vec::with_capacity(14 + len);
    frame.push(0x80 | (opcode & 0x0F));
    if len < 126 {
        frame.push(0x80 | (len as u8));
    } else if len <= u16::MAX as usize {
        frame.push(0x80 | 126);
        frame.extend_from_slice(&(len as u16).to_be_bytes());
    } else {
        frame.push(0x80 | 127);
        frame.extend_from_slice(&(len as u64).to_be_bytes());
    }
    frame.extend_from_slice(&mask);
    for (i, &byte) in payload.iter().enumerate() {
        frame.push(byte ^ mask[i & 3]);
    }
    frame
}

enum DecodedServerWsFrame {
    Binary(Vec<u8>),
    Ping(Vec<u8>),
    Pong,
    Close,
}

async fn read_server_ws_frame<R: AsyncReadExt + Unpin>(
    reader: &mut R,
    leftover: &mut Vec<u8>,
    in_fragmented: &mut bool,
) -> Result<DecodedServerWsFrame, ()> {
    let mut header = [0u8; 2];
    read_exact_with_leftover(reader, leftover, &mut header).await?;
    let fin = (header[0] & 0x80) != 0;
    let rsv = header[0] & 0x70;
    let opcode = header[0] & 0x0F;
    let masked = (header[1] & 0x80) != 0;
    let len_byte = header[1] & 0x7F;

    // RFC 6455 §5.1 & §5.2: server-to-client frames MUST NOT be masked and RSV bits MUST be 0.
    if masked || rsv != 0 {
        return Err(());
    }

    let payload_len: usize = match len_byte {
        0..=125 => usize::from(len_byte),
        126 => {
            let mut ext = [0u8; 2];
            read_exact_with_leftover(reader, leftover, &mut ext).await?;
            usize::from(u16::from_be_bytes(ext))
        }
        _ => {
            let mut ext = [0u8; 8];
            read_exact_with_leftover(reader, leftover, &mut ext).await?;
            let raw = u64::from_be_bytes(ext);
            usize::try_from(raw).map_err(|_| ())?
        }
    };

    if opcode >= 0x08 && (!fin || payload_len > 125) {
        return Err(());
    }
    if opcode == 0x08 && payload_len == 1 {
        return Err(());
    }
    if payload_len > MAX_WS_FRAME_BYTES {
        return Err(());
    }

    let mut payload = vec![0u8; payload_len];
    if payload_len > 0 {
        read_exact_with_leftover(reader, leftover, &mut payload).await?;
    }

    match opcode {
        0x02 => {
            if *in_fragmented {
                return Err(());
            }
            if !fin {
                *in_fragmented = true;
            }
            Ok(DecodedServerWsFrame::Binary(payload))
        }
        0x00 => {
            if !*in_fragmented {
                return Err(());
            }
            if fin {
                *in_fragmented = false;
            }
            Ok(DecodedServerWsFrame::Binary(payload))
        }
        0x08 => Ok(DecodedServerWsFrame::Close),
        0x09 => Ok(DecodedServerWsFrame::Ping(payload)),
        0x0A => Ok(DecodedServerWsFrame::Pong),
        _ => Err(()),
    }
}

async fn write_and_flush<W: AsyncWrite + Unpin>(
    writer: &mut W,
    bytes: &[u8],
) -> std::io::Result<()> {
    writer.write_all(bytes).await?;
    writer.flush().await
}

async fn connect_ws_client<S: AsyncRead + AsyncWrite + Unpin + Send + 'static>(
    mut stream: S,
    host_header: &str,
    path: &str,
) -> Result<DuplexStream, String> {
    let nonce: [u8; 16] = rand::random();
    let ws_key = base64_encode(&nonce);
    let expected_accept = compute_accept_key(&ws_key);

    let request = format!(
        "GET {path} HTTP/1.1\r\n\
         Host: {host_header}\r\n\
         Upgrade: websocket\r\n\
         Connection: Upgrade\r\n\
         Sec-WebSocket-Key: {ws_key}\r\n\
         Sec-WebSocket-Version: 13\r\n\
         Sec-WebSocket-Protocol: mqtt\r\n\r\n"
    );

    tokio::time::timeout(
        Duration::from_secs(BRIDGE_WRITE_TIMEOUT_SECS),
        write_and_flush(&mut stream, request.as_bytes()),
    )
    .await
    .map_err(|_| "Timed out sending WebSocket upgrade request".to_string())?
    .map_err(|e| format!("Failed sending WebSocket upgrade request: {e}"))?;

    let mut buf = Vec::with_capacity(1024);
    let mut tmp = [0u8; 1024];
    let header_end = tokio::time::timeout(Duration::from_secs(BRIDGE_WRITE_TIMEOUT_SECS), async {
        loop {
            let n = stream.read(&mut tmp).await.map_err(|e| e.to_string())?;
            if n == 0 {
                return Err(
                    "Cloud broker closed connection before completing WebSocket handshake"
                        .to_string(),
                );
            }
            buf.extend_from_slice(&tmp[..n]);
            if let Some(end) = find_header_end(&buf) {
                return Ok(end);
            }
            if buf.len() > MAX_WS_HANDSHAKE_BYTES {
                return Err("WebSocket handshake response headers exceeded limit".to_string());
            }
        }
    })
    .await
    .map_err(|_| "Timed out waiting for WebSocket upgrade response".to_string())??;

    let head_str = std::str::from_utf8(&buf[..header_end])
        .map_err(|_| "Invalid UTF-8 in WebSocket upgrade response".to_string())?;
    let mut lines = head_str.split("\r\n");
    let status_line = lines
        .next()
        .ok_or_else(|| "Empty WebSocket HTTP response".to_string())?;
    if !(status_line.starts_with("HTTP/1.1 101 ") || status_line == "HTTP/1.1 101") {
        let brief: String = status_line.chars().take(64).collect();
        return Err(format!("Cloud broker rejected WebSocket upgrade ({brief})"));
    }

    let mut upgrade_ok = false;
    let mut connection_ok = false;
    let mut accept_ok = false;
    for line in lines {
        if line.is_empty() {
            break;
        }
        let Some((name, value)) = line.split_once(':') else {
            continue;
        };
        let name = name.trim();
        let value = value.trim();
        if name.eq_ignore_ascii_case("upgrade")
            && value
                .split(',')
                .any(|tok| tok.trim().eq_ignore_ascii_case("websocket"))
        {
            upgrade_ok = true;
        } else if name.eq_ignore_ascii_case("connection")
            && value
                .split(',')
                .any(|tok| tok.trim().eq_ignore_ascii_case("upgrade"))
        {
            connection_ok = true;
        } else if name.eq_ignore_ascii_case("sec-websocket-accept") && value == expected_accept {
            accept_ok = true;
        } else if name.eq_ignore_ascii_case("sec-websocket-protocol") && value != "mqtt" {
            return Err(format!(
                "Cloud broker selected unexpected WebSocket subprotocol: {value}"
            ));
        }
    }

    if !(upgrade_ok && connection_ok && accept_ok) {
        return Err("Invalid WebSocket upgrade response headers from cloud broker".to_string());
    }

    let mut leftover = buf.split_off(header_end);
    let (mqtt_side, ws_side) = tokio::io::duplex(WS_DUPLEX_BUF_BYTES);

    tokio::spawn(async move {
        let (mut ws_reader, mut ws_writer) = tokio::io::split(stream);
        let (mut mqtt_reader, mut mqtt_writer) = tokio::io::split(ws_side);
        let (ctrl_tx, mut ctrl_rx) = mpsc::channel::<(bool, Vec<u8>)>(16);

        let reader_task = tokio::spawn(async move {
            let mut in_fragmented = false;
            loop {
                match read_server_ws_frame(&mut ws_reader, &mut leftover, &mut in_fragmented).await
                {
                    Ok(DecodedServerWsFrame::Binary(bytes)) => {
                        if !bytes.is_empty() && mqtt_writer.write_all(&bytes).await.is_err() {
                            break;
                        }
                    }
                    Ok(DecodedServerWsFrame::Ping(payload)) => {
                        let _ = ctrl_tx.try_send((false, encode_client_ws_frame(0x0A, &payload)));
                    }
                    Ok(DecodedServerWsFrame::Pong) => {}
                    Ok(DecodedServerWsFrame::Close) => {
                        let _ = ctrl_tx.try_send((true, encode_client_ws_frame(0x08, &[])));
                        break;
                    }
                    Err(()) => break,
                }
            }
            let _ = mqtt_writer.shutdown().await;
        });

        let mut out_buf = vec![0u8; 16 * 1024];
        loop {
            tokio::select! {
                ctrl = ctrl_rx.recv() => {
                    let Some((is_close, frame)) = ctrl else { break; };
                    let res = tokio::time::timeout(
                        Duration::from_secs(BRIDGE_WRITE_TIMEOUT_SECS),
                        write_and_flush(&mut ws_writer, &frame),
                    ).await;
                    if !matches!(res, Ok(Ok(()))) || is_close {
                        break;
                    }
                }
                read_res = mqtt_reader.read(&mut out_buf) => {
                    match read_res {
                        Ok(0) | Err(_) => {
                            let close_frame = encode_client_ws_frame(0x08, &[]);
                            let _ = tokio::time::timeout(
                                Duration::from_secs(1),
                                write_and_flush(&mut ws_writer, &close_frame),
                            ).await;
                            break;
                        }
                        Ok(n) => {
                            let frame = encode_client_ws_frame(0x02, &out_buf[..n]);
                            let res = tokio::time::timeout(
                                Duration::from_secs(BRIDGE_WRITE_TIMEOUT_SECS),
                                write_and_flush(&mut ws_writer, &frame),
                            ).await;
                            if !matches!(res, Ok(Ok(()))) {
                                break;
                            }
                        }
                    }
                }
            }
        }
        reader_task.abort();
        let _ = ws_writer.shutdown().await;
    });

    Ok(mqtt_side)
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
    WebSocket(DuplexStream),
}

impl AsyncRead for BridgeStream {
    fn poll_read(
        self: Pin<&mut Self>,
        cx: &mut Context<'_>,
        buf: &mut ReadBuf<'_>,
    ) -> Poll<std::io::Result<()>> {
        match self.get_mut() {
            Self::Plain(s) => Pin::new(s).poll_read(cx, buf),
            Self::Tls(s) => Pin::new(s.as_mut()).poll_read(cx, buf),
            Self::WebSocket(s) => Pin::new(s).poll_read(cx, buf),
        }
    }
}

impl AsyncWrite for BridgeStream {
    fn poll_write(
        self: Pin<&mut Self>,
        cx: &mut Context<'_>,
        buf: &[u8],
    ) -> Poll<std::io::Result<usize>> {
        match self.get_mut() {
            Self::Plain(s) => Pin::new(s).poll_write(cx, buf),
            Self::Tls(s) => Pin::new(s.as_mut()).poll_write(cx, buf),
            Self::WebSocket(s) => Pin::new(s).poll_write(cx, buf),
        }
    }

    fn poll_flush(self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<std::io::Result<()>> {
        match self.get_mut() {
            Self::Plain(s) => Pin::new(s).poll_flush(cx),
            Self::Tls(s) => Pin::new(s.as_mut()).poll_flush(cx),
            Self::WebSocket(s) => Pin::new(s).poll_flush(cx),
        }
    }

    fn poll_shutdown(self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<std::io::Result<()>> {
        match self.get_mut() {
            Self::Plain(s) => Pin::new(s).poll_shutdown(cx),
            Self::Tls(s) => Pin::new(s.as_mut()).poll_shutdown(cx),
            Self::WebSocket(s) => Pin::new(s).poll_shutdown(cx),
        }
    }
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

    let host_header = target.ws_host_header();

    if !target.tls {
        return match target.transport {
            BrokerTransport::Mqtt => Ok(BridgeStream::Plain(tcp)),
            BrokerTransport::WebSocket => {
                let ws = connect_ws_client(tcp, &host_header, &target.path).await?;
                Ok(BridgeStream::WebSocket(ws))
            }
        };
    }

    let connector = tls_connector
        .ok_or_else(|| "TLS connector unavailable for secure cloud bridge".to_string())?;
    let server_name = ServerName::try_from(target.host.clone())
        .map_err(|_| format!("Invalid TLS server name: {}", target.host))?;
    let tls_stream =
        tokio::time::timeout(Duration::from_secs(8), connector.connect(server_name, tcp))
            .await
            .map_err(|_| "TLS handshake timed out".to_string())?
            .map_err(|e| format!("TLS handshake failed: {e}"))?;

    match target.transport {
        BrokerTransport::Mqtt => Ok(BridgeStream::Tls(Box::new(tls_stream))),
        BrokerTransport::WebSocket => {
            let ws = connect_ws_client(tls_stream, &host_header, &target.path).await?;
            Ok(BridgeStream::WebSocket(ws))
        }
    }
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
) -> bool {
    let maybe_emit = {
        let mut guard = inner.lock();
        if guard.generation != generation {
            return false;
        }
        let state_changed = guard.status.state != state || guard.status.problem != problem;
        guard.status.state = state.to_string();
        if state == "disconnected" {
            guard.shutdown = None;
        }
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
    true
}

#[derive(Debug, PartialEq, Eq)]
enum SessionOutcome {
    Shutdown,
    BrokerStopped,
    Transient(String),
    Fatal(String),
}

enum SessionEvent {
    Connected,
    ReplayComplete,
    Relayed(u64),
}

fn is_fatal_connack(code: u8) -> bool {
    matches!(code, 1 | 2 | 4 | 5)
}

fn publish_remaining_len(topic: &str, payload: &[u8], qos: u8) -> usize {
    2usize
        .saturating_add(topic.len())
        .saturating_add(if qos > 0 { 2 } else { 0 })
        .saturating_add(payload.len())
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
    mut on_event: impl FnMut(SessionEvent),
) -> SessionOutcome {
    let connect_pkt = encode_bridge_connect(client_id, username, password);
    match tokio::time::timeout(
        Duration::from_secs(BRIDGE_WRITE_TIMEOUT_SECS),
        write_and_flush(&mut stream, &connect_pkt),
    )
    .await
    {
        Ok(Ok(())) => {}
        Ok(Err(e)) => return SessionOutcome::Transient(e.to_string()),
        Err(_) => {
            return SessionOutcome::Transient(
                "Timed out writing CONNECT to cloud broker".to_string(),
            );
        }
    }

    let (hdr, body) = match tokio::time::timeout(Duration::from_secs(6), read_packet(&mut stream))
        .await
    {
        Ok(Ok(pkt)) => pkt,
        Ok(Err(e)) => return SessionOutcome::Transient(e),
        Err(_) => {
            return SessionOutcome::Transient("Timed out waiting for cloud CONNACK".to_string());
        }
    };
    if (hdr >> 4) != 2 || body.len() < 2 {
        return SessionOutcome::Transient(
            "Unexpected response instead of CONNACK from cloud broker".to_string(),
        );
    }
    if body[1] != 0 {
        let msg = connack_error(body[1]);
        return if is_fatal_connack(body[1]) {
            SessionOutcome::Fatal(msg)
        } else {
            SessionOutcome::Transient(msg)
        };
    }

    // Atomically subscribe to live broker tap + snapshot retained topics under one lock.
    let (mut tap_rx, initial_retained) = router.subscribe_tap_with_snapshot();

    on_event(SessionEvent::Connected);

    let (mut reader, mut writer) = tokio::io::split(stream);
    let mut next_pid: u16 = 1;
    let mut inflight: HashSet<u16> = HashSet::with_capacity(MAX_INFLIGHT_QOS1);
    let mut identity_synth = IdentitySynthesizer::new(prefix);
    let mut pending_queue: VecDeque<(String, Vec<u8>, u8, bool)> = VecDeque::new();
    for (local_topic, payload) in initial_retained {
        identity_synth.observe(&local_topic, &payload);
        if let Some(cloud_topic) = prefix.rewrite_topic(&local_topic) {
            pending_queue.push_back((cloud_topic, payload, 1u8, true));
        }
    }
    if let Some((identity_topic, identity_bytes)) = identity_synth.synthesize() {
        pending_queue.push_back((identity_topic, identity_bytes, 1u8, true));
    }
    let mut replay_remaining = pending_queue.len();
    let mut replay_done_notified = false;
    if replay_remaining == 0 {
        replay_done_notified = true;
        on_event(SessionEvent::ReplayComplete);
    }

    let mut ping = tokio::time::interval(Duration::from_secs(BRIDGE_PING_INTERVAL_SECS));
    ping.tick().await;
    let mut awaiting_pingresp = false;
    let mut read_buf = Vec::with_capacity(1024);
    let mut chunk = [0u8; 1024];
    let mut oversized_skipped: u64 = 0;
    let mut last_oversized_warn: Option<Instant> = None;

    loop {
        // Fill the bounded QoS 1 in-flight window from `pending_queue` without blocking reader.
        while let Some((_, _, qos, _)) = pending_queue.front() {
            if *qos > 0 && inflight.len() >= MAX_INFLIGHT_QOS1 {
                break;
            }
            let Some((cloud_topic, payload, qos, retain)) = pending_queue.pop_front() else {
                break;
            };
            let remaining_len = publish_remaining_len(&cloud_topic, &payload, qos);
            if remaining_len > MAX_PACKET_BYTES {
                oversized_skipped = oversized_skipped.saturating_add(1);
                let now = Instant::now();
                let should_log = last_oversized_warn
                    .is_none_or(|prev| now.duration_since(prev) >= Duration::from_secs(30));
                if should_log {
                    last_oversized_warn = Some(now);
                    crate::diag::log_warn(
                        "opp2_bridge_oversized_packet_skipped",
                        serde_json::json!({
                            "topicLen": cloud_topic.len(),
                            "payloadLen": payload.len(),
                            "remainingLen": remaining_len,
                            "limit": MAX_PACKET_BYTES,
                            "skippedTotal": oversized_skipped,
                        }),
                    );
                }
                replay_remaining = replay_remaining.saturating_sub(1);
                continue;
            }
            let pid = if qos > 0 {
                let Some(id) = allocate_pid(&mut next_pid, &inflight) else {
                    return SessionOutcome::Transient(
                        "Exhausted QoS 1 packet identifiers".to_string(),
                    );
                };
                inflight.insert(id);
                id
            } else {
                0
            };
            let pkt = encode_publish(&cloud_topic, &payload, qos, retain, pid);
            match tokio::time::timeout(
                Duration::from_secs(BRIDGE_WRITE_TIMEOUT_SECS),
                write_and_flush(&mut writer, &pkt),
            )
            .await
            {
                Ok(Ok(())) => {}
                Ok(Err(e)) => return SessionOutcome::Transient(e.to_string()),
                Err(_) => {
                    return SessionOutcome::Transient(
                        "Timed out relaying message to cloud broker".to_string(),
                    );
                }
            }
            if qos == 0 {
                on_event(SessionEvent::Relayed(1));
            }
            replay_remaining = replay_remaining.saturating_sub(1);
        }

        if !replay_done_notified && replay_remaining == 0 && inflight.is_empty() {
            replay_done_notified = true;
            on_event(SessionEvent::ReplayComplete);
        }

        tokio::select! {
            _ = shutdown.changed() => {
                if *shutdown.borrow() {
                    let _ = tokio::time::timeout(
                        Duration::from_secs(1),
                        write_and_flush(&mut writer, &[0xE0, 0x00]),
                    )
                    .await;
                    let _ = writer.shutdown().await;
                    return SessionOutcome::Shutdown;
                }
            }
            _ = router_shutdown.changed() => {
                if *router_shutdown.borrow() {
                    let _ = tokio::time::timeout(
                        Duration::from_secs(1),
                        write_and_flush(&mut writer, &[0xE0, 0x00]),
                    )
                    .await;
                    let _ = writer.shutdown().await;
                    return SessionOutcome::BrokerStopped;
                }
            }
            _ = ping.tick() => {
                if awaiting_pingresp {
                    return SessionOutcome::Transient("Cloud broker keep-alive timeout".to_string());
                }
                awaiting_pingresp = true;
                match tokio::time::timeout(
                    Duration::from_secs(BRIDGE_WRITE_TIMEOUT_SECS),
                    write_and_flush(&mut writer, &[0xC0, 0x00]),
                )
                .await
                {
                    Ok(Ok(())) => {}
                    Ok(Err(e)) => return SessionOutcome::Transient(e.to_string()),
                    Err(_) => {
                        return SessionOutcome::Transient(
                            "Timed out writing PINGREQ to cloud broker".to_string(),
                        );
                    }
                }
            }
            tap = tap_rx.recv(), if pending_queue.len() < 4_096 => {
                match tap {
                    Ok(ev) => {
                        let synthesized =
                            identity_synth.observe_and_synthesize(&ev.topic, &ev.payload);
                        if let Some(cloud_topic) = prefix.rewrite_topic(&ev.topic) {
                            pending_queue.push_back((cloud_topic, ev.payload, ev.qos.min(1), ev.retain));
                        }
                        if let Some((identity_topic, identity_bytes)) = synthesized {
                            pending_queue.push_back((identity_topic, identity_bytes, 1u8, true));
                        }
                    }
                    Err(broadcast::error::RecvError::Lagged(_)) => {
                        // Force clean reconnect + full retained re-sync when lagged.
                        return SessionOutcome::Transient(
                            "Bridge lagged behind local burst; re-syncing".to_string(),
                        );
                    }
                    Err(broadcast::error::RecvError::Closed) => {
                        return SessionOutcome::BrokerStopped;
                    }
                }
            }
            read_res = reader.read(&mut chunk) => {
                let n = match read_res {
                    Ok(n) => n,
                    Err(e) => return SessionOutcome::Transient(e.to_string()),
                };
                if n == 0 {
                    return SessionOutcome::Transient("Cloud broker closed connection".to_string());
                }
                read_buf.extend_from_slice(&chunk[..n]);
                let mut acked = 0u64;
                loop {
                    match try_take_packet(&mut read_buf) {
                        Ok(Some((pkt_hdr, pkt_body))) => {
                            awaiting_pingresp = false;
                            // PUBACK (4): release in-flight slot and count confirmed delivery.
                            if (pkt_hdr >> 4) == 4 && pkt_body.len() == 2 {
                                let pid = u16::from_be_bytes([pkt_body[0], pkt_body[1]]);
                                if inflight.remove(&pid) {
                                    acked += 1;
                                }
                            }
                        }
                        Ok(None) => break,
                        Err(e) => return SessionOutcome::Transient(e),
                    }
                }
                if read_buf.len() > MAX_PACKET_BYTES + 5 {
                    return SessionOutcome::Transient(
                        "Cloud broker packet exceeded limit".to_string(),
                    );
                }
                if acked > 0 {
                    on_event(SessionEvent::Relayed(acked));
                }
            }
        }
    }
}

#[allow(clippy::too_many_arguments)]
async fn run_bridge_loop(
    target: ParsedBrokerUrl,
    tls_connector: Option<TlsConnector>,
    client_id: String,
    username: Option<String>,
    password: Option<String>,
    router: Arc<BrokerRouter>,
    prefix: CloudPrefix,
    mut shutdown_rx: watch::Receiver<bool>,
    mut router_shutdown: watch::Receiver<bool>,
    mut on_status: impl FnMut(&str, u64, Option<String>, bool),
    mut on_release_wakelock: impl FnMut(),
) {
    let mut backoff_secs = 1u64;
    loop {
        if *shutdown_rx.borrow() {
            break;
        }
        if *router_shutdown.borrow() {
            on_status("disconnected", 0, None, true);
            on_release_wakelock();
            break;
        }
        on_status("connecting", 0, None, false);

        let stream_res = tokio::select! {
            _ = shutdown_rx.changed() => break,
            _ = router_shutdown.changed() => {
                on_status("disconnected", 0, None, true);
                on_release_wakelock();
                break;
            }
            res = connect_upstream(&target, tls_connector.as_ref()) => res,
        };

        let stream = match stream_res {
            Ok(s) => s,
            Err(err) => {
                on_status("connecting", 0, Some(err), true);
                let delay = Duration::from_secs(backoff_secs);
                backoff_secs = (backoff_secs * 2).min(30);
                tokio::select! {
                    _ = shutdown_rx.changed() => break,
                    _ = router_shutdown.changed() => {
                        on_status("disconnected", 0, None, true);
                        on_release_wakelock();
                        break;
                    }
                    _ = tokio::time::sleep(delay) => continue,
                }
            }
        };

        let session_outcome = run_bridge_session(
            stream,
            &client_id,
            username.as_deref(),
            password.as_deref(),
            &router,
            &prefix,
            &mut shutdown_rx,
            &mut router_shutdown,
            |ev| match ev {
                SessionEvent::Connected => {
                    on_status("connected", 0, None, true);
                }
                SessionEvent::ReplayComplete => {
                    backoff_secs = 1;
                    on_status("connected", 0, None, true);
                }
                SessionEvent::Relayed(delta) => {
                    on_status("connected", delta, None, false);
                }
            },
        )
        .await;

        if *shutdown_rx.borrow() || matches!(session_outcome, SessionOutcome::Shutdown) {
            break;
        }
        if *router_shutdown.borrow() || matches!(session_outcome, SessionOutcome::BrokerStopped) {
            on_status("disconnected", 0, None, true);
            on_release_wakelock();
            break;
        }
        if let SessionOutcome::Fatal(problem) = session_outcome {
            on_status("disconnected", 0, Some(problem), true);
            on_release_wakelock();
            break;
        }
        let problem = match session_outcome {
            SessionOutcome::Transient(err) => err,
            SessionOutcome::Shutdown | SessionOutcome::BrokerStopped | SessionOutcome::Fatal(_) => {
                unreachable!()
            }
        };
        on_status("connecting", 0, Some(problem), true);
        let delay = Duration::from_secs(backoff_secs);
        backoff_secs = (backoff_secs * 2).min(30);
        tokio::select! {
            _ = shutdown_rx.changed() => break,
            _ = router_shutdown.changed() => {
                on_status("disconnected", 0, None, true);
                on_release_wakelock();
                break;
            }
            _ = tokio::time::sleep(delay) => {}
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
    let router_shutdown = router.shutdown_receiver();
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

    let (shutdown_tx, shutdown_rx) = watch::channel(false);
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
        let client_id = format!("fency-bridge-{:08x}", rand::random::<u32>());

        // Load OS root certificates once off the Tokio async runtime thread if TLS is required.
        let tls_connector = if target.tls {
            match tokio::task::spawn_blocking(build_tls_connector).await {
                Ok(Ok(conn)) => Some(conn),
                Ok(Err(err)) => {
                    if update_bridge_status(
                        &app_clone,
                        &inner,
                        generation,
                        "disconnected",
                        0,
                        Some(err),
                        true,
                    ) {
                        wakelock_clone.set_reason("opp2-bridge", false);
                    }
                    return;
                }
                Err(_) => {
                    if update_bridge_status(
                        &app_clone,
                        &inner,
                        generation,
                        "disconnected",
                        0,
                        Some("Failed to load TLS root certificates".to_string()),
                        true,
                    ) {
                        wakelock_clone.set_reason("opp2-bridge", false);
                    }
                    return;
                }
            }
        } else {
            None
        };

        run_bridge_loop(
            target,
            tls_connector,
            client_id,
            username,
            password,
            router,
            prefix,
            shutdown_rx,
            router_shutdown,
            |state, delta, problem, force| {
                update_bridge_status(&app_clone, &inner, generation, state, delta, problem, force);
            },
            || {
                if inner.lock().generation == generation {
                    wakelock_clone.set_reason("opp2-bridge", false);
                }
            },
        )
        .await;
    });

    Ok(next_status)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::opp2::{decode_publish, encode_connect, encode_subscribe};
    use crate::opp2_broker::start_embedded_broker;
    use std::collections::{HashMap, HashSet};

    #[test]
    fn parses_mqtt_mqtts_ws_wss_urls_and_validates_cloud_prefix() {
        assert_eq!(
            parse_broker_url("mqtt://broker.fed.org").unwrap(),
            ParsedBrokerUrl {
                transport: BrokerTransport::Mqtt,
                tls: false,
                host: "broker.fed.org".to_string(),
                port: 1883,
                path: "/".to_string(),
            }
        );
        assert_eq!(
            parse_broker_url("mqtts://cloud.openpiste.org:8883").unwrap(),
            ParsedBrokerUrl {
                transport: BrokerTransport::Mqtt,
                tls: true,
                host: "cloud.openpiste.org".to_string(),
                port: 8883,
                path: "/".to_string(),
            }
        );
        let ws_default = parse_broker_url("ws://127.0.0.1").unwrap();
        assert_eq!(
            ws_default,
            ParsedBrokerUrl {
                transport: BrokerTransport::WebSocket,
                tls: false,
                host: "127.0.0.1".to_string(),
                port: 80,
                path: "/".to_string(),
            }
        );
        assert_eq!(ws_default.ws_host_header(), "127.0.0.1");

        let wss_custom = parse_broker_url("wss://broker.fency.events/mqtt").unwrap();
        assert_eq!(
            wss_custom,
            ParsedBrokerUrl {
                transport: BrokerTransport::WebSocket,
                tls: true,
                host: "broker.fency.events".to_string(),
                port: 443,
                path: "/mqtt".to_string(),
            }
        );
        assert_eq!(wss_custom.ws_host_header(), "broker.fency.events");

        let ws_port_path = parse_broker_url("ws://[::1]:9001/ws/mqtt").unwrap();
        assert_eq!(
            ws_port_path,
            ParsedBrokerUrl {
                transport: BrokerTransport::WebSocket,
                tls: false,
                host: "::1".to_string(),
                port: 9001,
                path: "/ws/mqtt".to_string(),
            }
        );
        assert_eq!(ws_port_path.ws_host_header(), "[::1]:9001");

        assert!(parse_broker_url("http://example.com").is_err());
        assert!(parse_broker_url("mqtt://").is_err());
        assert!(parse_broker_url("wss://").is_err());
        assert!(parse_broker_url("mqtt://user:pass@broker.fed.org").is_err());
        assert!(parse_broker_url("wss://user:pass@broker.fency.events/mqtt").is_err());
        assert!(parse_broker_url("mqtt://::1").is_err());
        assert!(parse_broker_url("ws://broker.fency.events/mqtt\r\nX-Inject: 1").is_err());
        assert_eq!(
            parse_broker_url("mqtt://[::1]:1884").unwrap(),
            ParsedBrokerUrl {
                transport: BrokerTransport::Mqtt,
                tls: false,
                host: "::1".to_string(),
                port: 1884,
                path: "/".to_string(),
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
    }

    #[test]
    fn level2_piste_topic_matching_and_tid_collision_guard() {
        // All standard publishers + vendor x_* extensions + multi-segment topics
        assert!(is_level2_piste_topic("openpiste/4/apparatus/score"));
        assert!(is_level2_piste_topic("openpiste/4/software/record"));
        assert!(is_level2_piste_topic("openpiste/4/remote/cmd"));
        assert!(is_level2_piste_topic("openpiste/4/var/review"));
        assert!(is_level2_piste_topic("openpiste/4/var/review/clip/1"));
        assert!(is_level2_piste_topic("openpiste/4/scoresheet/event"));
        assert!(is_level2_piste_topic("openpiste/podium/x_vendor/telemetry"));
        assert!(is_level2_piste_topic(
            "openpiste/podium/x_vendor/diag/battery/v1"
        ));

        // Reject _provision, bare "x_", empty segments, short paths, and unknown publishers
        assert!(!is_level2_piste_topic("openpiste/_provision/request"));
        assert!(!is_level2_piste_topic(
            "openpiste/_provision/apparatus/score"
        ));
        assert!(!is_level2_piste_topic("openpiste/_provision/response/dev1"));
        assert!(!is_level2_piste_topic("openpiste/4/x_/foo"));
        assert!(!is_level2_piste_topic("openpiste/4/apparatus/"));
        assert!(!is_level2_piste_topic("openpiste//apparatus/score"));
        assert!(!is_level2_piste_topic("openpiste/4/apparatus//score"));
        assert!(!is_level2_piste_topic("openpiste/4/apparatus"));
        assert!(!is_level2_piste_topic("openpiste/4/match/m1"));
        assert!(!is_level2_piste_topic("openpiste/4/competition/smf/meta"));

        // When tournament_id == piste ("1") and forward_level2 == false, Level 2 publishers
        // MUST be dropped and NEVER misrouted through the Level 3 branch.
        let l3_only = CloudPrefix::build("GBR", "2026-06-01", "1", false).unwrap();
        assert_eq!(l3_only.rewrite_topic("openpiste/1/apparatus/score"), None);
        assert_eq!(l3_only.rewrite_topic("openpiste/1/remote/cmd"), None);
        assert_eq!(l3_only.rewrite_topic("openpiste/1/var/review"), None);
        assert_eq!(l3_only.rewrite_topic("openpiste/1/var/review/clip1"), None);
        assert_eq!(l3_only.rewrite_topic("openpiste/1/x_custom/state"), None);
        assert_eq!(l3_only.rewrite_topic("openpiste/1/unknown/foo"), None);
        assert_eq!(
            l3_only.rewrite_topic("openpiste/_provision/response/dev1"),
            None
        );

        // Valid Level 3 paths under tournament_id "1" ARE still forwarded.
        assert_eq!(
            l3_only.rewrite_topic("openpiste/1/meta").as_deref(),
            Some("openpiste/GBR/2026/06/01/1/meta")
        );
        assert_eq!(
            l3_only.rewrite_topic("openpiste/1/pistes").as_deref(),
            Some("openpiste/GBR/2026/06/01/1/pistes")
        );
        assert_eq!(
            l3_only.rewrite_topic("openpiste/1/officials").as_deref(),
            Some("openpiste/GBR/2026/06/01/1/officials")
        );
        assert_eq!(
            l3_only.rewrite_topic("openpiste/1/identity").as_deref(),
            Some("openpiste/GBR/2026/06/01/1/identity")
        );
        assert_eq!(
            l3_only
                .rewrite_topic("openpiste/1/competition/smf/meta")
                .as_deref(),
            Some("openpiste/GBR/2026/06/01/1/competition/smf/meta")
        );
        assert_eq!(
            l3_only.rewrite_topic("openpiste/1/match/m1").as_deref(),
            Some("openpiste/GBR/2026/06/01/1/match/m1")
        );

        // With forward_level2 == true, Level 2 topics under piste "1" get double-prefixed as piste 1
        let with_l2 = CloudPrefix::build("GBR", "2026-06-01", "1", true).unwrap();
        assert_eq!(
            with_l2.rewrite_topic("openpiste/1/remote/cmd").as_deref(),
            Some("openpiste/GBR/2026/06/01/1/1/remote/cmd")
        );
        assert_eq!(
            with_l2
                .rewrite_topic("openpiste/1/var/review/clip1")
                .as_deref(),
            Some("openpiste/GBR/2026/06/01/1/1/var/review/clip1")
        );
        assert_eq!(
            with_l2
                .rewrite_topic("openpiste/1/x_custom/diag/temp")
                .as_deref(),
            Some("openpiste/GBR/2026/06/01/1/1/x_custom/diag/temp")
        );
        assert_eq!(
            with_l2.rewrite_topic("openpiste/_provision/apparatus/score"),
            None
        );
    }

    #[test]
    fn synthesizes_level2_identity_from_meta_and_competition_updates() {
        let prefix = CloudPrefix::build("ita", "2026-06-15", "eur-champ-2026", true).unwrap();
        let mut synth = IdentitySynthesizer::new(&prefix);

        // Competition meta before tournament meta does not emit until tournament meta exists
        assert!(
            synth
                .observe_and_synthesize(
                    "openpiste/eur-champ-2026/competition/esf-foil/meta",
                    br#"{"title":"Senior Women's Foil Individual","weapon":"F","type":"I","category":"Senior","sex":"F"}"#,
                )
                .is_none()
        );

        let (topic, bytes) = synth
            .observe_and_synthesize(
                "openpiste/eur-champ-2026/meta",
                br#"{"protocol":"OPP2","version":"1.0","seq":1,"tournament_id":"eur-champ-2026","name":"European Championships","city":"Genova","start_date":"2026-06-15","end_date":"2026-06-22","organiser":"EFC","ext_id":"EFC-2026-007"}"#,
            )
            .expect("synthesizes initial identity");
        assert_eq!(topic, "openpiste/ITA/2026/06/15/eur-champ-2026/identity");
        let parsed: serde_json::Value = serde_json::from_slice(&bytes).unwrap();
        assert_eq!(parsed["protocol"], "OPP2");
        assert_eq!(parsed["version"], "1.0");
        assert_eq!(parsed["tournament"]["id"], "eur-champ-2026");
        assert_eq!(parsed["tournament"]["name"], "European Championships");
        assert_eq!(parsed["tournament"]["city"], "Genova");
        assert_eq!(parsed["tournament"]["country"], "ITA");
        assert_eq!(parsed["tournament"]["start_date"], "2026-06-15");
        assert_eq!(parsed["tournament"]["end_date"], "2026-06-22");
        assert_eq!(parsed["tournament"]["organiser"], "EFC");
        assert_eq!(parsed["tournament"]["ext_id"], "EFC-2026-007");
        assert_eq!(parsed["competitions"].as_array().unwrap().len(), 1);
        assert_eq!(parsed["competitions"][0]["id"], "esf-foil");
        assert_eq!(
            parsed["competitions"][0]["name"],
            "Senior Women's Foil Individual"
        );
        assert_eq!(parsed["competitions"][0]["weapon"], "F");
        assert_eq!(parsed["competitions"][0]["type"], "I");
        assert_eq!(parsed["competitions"][0]["category"], "Senior");
        assert_eq!(parsed["competitions"][0]["gender"], "F");

        // Identical metadata (only seq changed) is deduplicated
        assert!(
            synth
                .observe_and_synthesize(
                    "openpiste/eur-champ-2026/meta",
                    br#"{"protocol":"OPP2","version":"1.0","seq":2,"tournament_id":"eur-champ-2026","name":"European Championships","city":"Genova","start_date":"2026-06-15","end_date":"2026-06-22","organiser":"EFC","ext_id":"EFC-2026-007"}"#,
                )
                .is_none()
        );

        // Adding a second competition sorts deterministically by id and omits empty optional fields
        let (_, bytes2) = synth
            .observe_and_synthesize(
                "openpiste/eur-champ-2026/competition/efj-eq/meta",
                br#"{"name":"Junior Men's Epee","weapon":"E","type":"I","category":"","sex":""}"#,
            )
            .expect("re-synthesizes with second competition");
        let parsed2: serde_json::Value = serde_json::from_slice(&bytes2).unwrap();
        let comps2 = parsed2["competitions"].as_array().unwrap();
        assert_eq!(comps2.len(), 2);
        assert_eq!(comps2[0]["id"], "efj-eq");
        assert_eq!(comps2[0]["name"], "Junior Men's Epee");
        assert!(comps2[0].get("category").is_none());
        assert!(comps2[0].get("gender").is_none());
        assert_eq!(comps2[1]["id"], "esf-foil");

        // Clearing a competition with empty payload removes it and republishes
        let (_, bytes3) = synth
            .observe_and_synthesize("openpiste/eur-champ-2026/competition/esf-foil/meta", b"")
            .expect("re-synthesizes after competition removal");
        let parsed3: serde_json::Value = serde_json::from_slice(&bytes3).unwrap();
        let comps3 = parsed3["competitions"].as_array().unwrap();
        assert_eq!(comps3.len(), 1);
        assert_eq!(comps3[0]["id"], "efj-eq");

        // If CMS publishes openpiste/{tid}/identity directly, synthesis yields precedence
        assert!(
            synth
                .observe_and_synthesize(
                    "openpiste/eur-champ-2026/identity",
                    br#"{"protocol":"OPP2","version":"1.0","tournament":{"id":"eur-champ-2026"},"competitions":[]}"#,
                )
                .is_none()
        );
        assert!(
            synth
                .observe_and_synthesize(
                    "openpiste/eur-champ-2026/competition/ms-sabre/meta",
                    br#"{"title":"Men's Sabre","weapon":"S","type":"I"}"#,
                )
                .is_none()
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
                |ev| match ev {
                    SessionEvent::Connected => {
                        if let Some(tx) = ready_tx.take() {
                            let _ = tx.send(());
                        }
                    }
                    SessionEvent::ReplayComplete => {
                        if let Some(tx) = replay_tx.take() {
                            let _ = tx.send(());
                        }
                    }
                    SessionEvent::Relayed(_) => {}
                },
            )
            .await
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
        // 1 meta + 44 matches + 1 synthesized identity + 1 live apparatus/score = 47
        for _ in 0..47 {
            let (hdr, body) =
                tokio::time::timeout(Duration::from_secs(5), read_packet(&mut cloud_sub))
                    .await
                    .unwrap()
                    .unwrap();
            let (msg, _) = decode_publish(hdr, &body).unwrap();
            received.insert(msg.topic);
        }
        assert!(received.contains("openpiste/FRA/2026/01/16/paris2026/meta"));
        assert!(received.contains("openpiste/FRA/2026/01/16/paris2026/identity"));
        assert!(received.contains("openpiste/FRA/2026/01/16/paris2026/match/m44"));
        assert!(received.contains("openpiste/FRA/2026/01/16/paris2026/4/apparatus/score"));

        // Shutting down local broker MUST cause run_bridge_session to exit with BrokerStopped
        local.shutdown_async().await;
        let exit = tokio::time::timeout(Duration::from_secs(3), bridge_task)
            .await
            .unwrap()
            .unwrap();
        assert_eq!(exit, SessionOutcome::BrokerStopped);
        cloud.shutdown_async().await;
    }

    #[tokio::test]
    async fn bridge_relays_retained_identity_and_live_messages_over_ws_transport() {
        let local = start_embedded_broker(0, None, None, Arc::new(|_| {}), Arc::new(|| {}))
            .await
            .unwrap();
        // Start cloud broker with WebSocket listener enabled on an ephemeral port
        let cloud = start_embedded_broker(0, Some(0), None, Arc::new(|_| {}), Arc::new(|| {}))
            .await
            .unwrap();
        let cloud_ws_port = cloud.ws_port.expect("cloud ws port");

        local.router.publish_local(
            "openpiste/london2026/meta",
            br#"{"protocol":"OPP2","version":"1.0","seq":1,"tournament_id":"london2026","name":"London Cup","venue":"ExCeL","year":2026}"#,
            1,
            true,
        );
        local.router.publish_local(
            "openpiste/london2026/competition/smf/meta",
            br#"{"protocol":"OPP2","version":"1.0","seq":2,"competition_id":"smf","title":"Senior Men's Foil","weapon":"F","type":"I","sex":"M"}"#,
            1,
            true,
        );

        let target = parse_broker_url(&format!("ws://127.0.0.1:{cloud_ws_port}/mqtt")).unwrap();
        let prefix = CloudPrefix::build("GBR", "2026-07-03", "london2026", true).unwrap();
        let (shutdown_tx, mut shutdown_rx) = watch::channel(false);
        let local_router = local.router.clone();
        let mut router_shutdown = local.router.shutdown_receiver();

        let mut cloud_sub = TcpStream::connect(("127.0.0.1", cloud.port)).await.unwrap();
        cloud_sub
            .write_all(&encode_connect("cloud-ws-viewer", None, None))
            .await
            .unwrap();
        let _ = read_packet(&mut cloud_sub).await.unwrap();
        cloud_sub
            .write_all(&encode_subscribe(
                1,
                &[("openpiste/GBR/2026/07/03/london2026/#", 1)],
            ))
            .await
            .unwrap();
        let _ = read_packet(&mut cloud_sub).await.unwrap();

        let (replay_tx, replay_rx) = tokio::sync::oneshot::channel();
        let mut replay_tx = Some(replay_tx);
        let bridge_task = tokio::spawn(async move {
            let stream = connect_upstream(&target, None).await.unwrap();
            run_bridge_session(
                stream,
                "ws-bridge-test",
                None,
                None,
                &local_router,
                &prefix,
                &mut shutdown_rx,
                &mut router_shutdown,
                |ev| {
                    if matches!(ev, SessionEvent::ReplayComplete)
                        && let Some(tx) = replay_tx.take()
                    {
                        let _ = tx.send(());
                    }
                },
            )
            .await
        });

        tokio::time::timeout(Duration::from_secs(5), replay_rx)
            .await
            .unwrap()
            .unwrap();

        // Publish a live Level 2 message + a new competition meta over the live WebSocket bridge
        local.router.publish_local(
            "openpiste/2/var/review",
            br#"{"protocol":"OPP2","version":"1.0","seq":1,"status":"requested"}"#,
            1,
            false,
        );
        local.router.publish_local(
            "openpiste/london2026/competition/swf/meta",
            br#"{"protocol":"OPP2","version":"1.0","seq":3,"competition_id":"swf","title":"Senior Women's Foil","weapon":"F","type":"I","sex":"F"}"#,
            1,
            true,
        );

        let mut messages: HashMap<String, Vec<String>> = HashMap::new();
        // 3 retained (meta, smf/meta, synthesized identity) + 3 live (var/review, swf/meta, updated identity) = 6
        for _ in 0..6 {
            let (hdr, body) =
                tokio::time::timeout(Duration::from_secs(5), read_packet(&mut cloud_sub))
                    .await
                    .unwrap()
                    .unwrap();
            let (msg, _) = decode_publish(hdr, &body).unwrap();
            messages.entry(msg.topic).or_default().push(msg.payload);
        }

        assert!(messages.contains_key("openpiste/GBR/2026/07/03/london2026/meta"));
        assert!(messages.contains_key("openpiste/GBR/2026/07/03/london2026/2/var/review"));
        let id_updates = messages
            .get("openpiste/GBR/2026/07/03/london2026/identity")
            .expect("synthesized identity updates over ws");
        assert_eq!(id_updates.len(), 2);
        let latest_id: serde_json::Value =
            serde_json::from_str(id_updates.last().unwrap()).unwrap();
        assert_eq!(latest_id["tournament"]["city"], "ExCeL");
        assert_eq!(latest_id["tournament"]["country"], "GBR");
        let comps = latest_id["competitions"].as_array().unwrap();
        assert_eq!(comps.len(), 2);
        assert_eq!(comps[0]["id"], "smf");
        assert_eq!(comps[1]["id"], "swf");

        // Clearing local tournament meta must publish an empty retained tombstone clearing cloud identity
        local
            .router
            .publish_local("openpiste/london2026/meta", b"", 1, true);
        let mut cleared_topics = HashSet::new();
        for _ in 0..2 {
            let (hdr, body) =
                tokio::time::timeout(Duration::from_secs(3), read_packet(&mut cloud_sub))
                    .await
                    .unwrap()
                    .unwrap();
            let (msg, _) = decode_publish(hdr, &body).unwrap();
            assert!(
                msg.payload.is_empty(),
                "expected empty tombstone for {}",
                msg.topic
            );
            cleared_topics.insert(msg.topic);
        }
        assert!(cleared_topics.contains("openpiste/GBR/2026/07/03/london2026/meta"));
        assert!(cleared_topics.contains("openpiste/GBR/2026/07/03/london2026/identity"));

        let _ = shutdown_tx.send(true);
        let exit = tokio::time::timeout(Duration::from_secs(3), bridge_task)
            .await
            .unwrap()
            .unwrap();
        assert_eq!(exit, SessionOutcome::Shutdown);
        local.shutdown_async().await;
        cloud.shutdown_async().await;
    }

    #[test]
    fn identity_synthesizer_emits_tombstone_on_empty_meta_and_defaults_empty_name() {
        let prefix = CloudPrefix::build("GBR", "2026-07-03", "london2026", true).unwrap();
        let mut synth = IdentitySynthesizer::new(&prefix);

        // Missing or whitespace-only meta.name defaults to tournament_id
        let (topic, bytes) = synth
            .observe_and_synthesize(
                "openpiste/london2026/meta",
                br#"{"protocol":"OPP2","version":"1.0","seq":1,"name":"   "}"#,
            )
            .expect("synthesizes identity with fallback name");
        assert_eq!(topic, "openpiste/GBR/2026/07/03/london2026/identity");
        let parsed: serde_json::Value = serde_json::from_slice(&bytes).unwrap();
        assert_eq!(parsed["tournament"]["name"], "london2026");

        // Add a competition, then clear tournament meta -> emits empty tombstone and clears comps
        assert!(
            synth
                .observe_and_synthesize(
                    "openpiste/london2026/competition/smf/meta",
                    br#"{"title":"Men's Foil","weapon":"F","type":"I"}"#,
                )
                .is_some()
        );
        let tombstone = synth
            .observe_and_synthesize("openpiste/london2026/meta", b"")
            .expect("empty meta must emit identity tombstone");
        assert_eq!(
            tombstone,
            (
                "openpiste/GBR/2026/07/03/london2026/identity".to_string(),
                Vec::new()
            )
        );
        // Second empty meta does not re-emit tombstone
        assert!(
            synth
                .observe_and_synthesize("openpiste/london2026/meta", b"")
                .is_none()
        );

        // Re-publishing meta starts fresh with no stale competitions and fallback name when omitted
        let (_, fresh_bytes) = synth
            .observe_and_synthesize(
                "openpiste/london2026/meta",
                br#"{"protocol":"OPP2","version":"1.0","seq":2}"#,
            )
            .expect("re-synthesizes after tombstone");
        let fresh: serde_json::Value = serde_json::from_slice(&fresh_bytes).unwrap();
        assert_eq!(fresh["tournament"]["name"], "london2026");
        assert!(fresh["competitions"].as_array().unwrap().is_empty());

        // When CMS owns identity directly, clearing meta MUST NOT tombstone CMS's identity
        assert!(
            synth
                .observe_and_synthesize(
                    "openpiste/london2026/identity",
                    br#"{"protocol":"OPP2","version":"1.0","tournament":{"id":"london2026","name":"CMS"},"competitions":[]}"#,
                )
                .is_none()
        );
        assert!(
            synth
                .observe_and_synthesize("openpiste/london2026/meta", b"")
                .is_none()
        );
    }

    #[tokio::test]
    async fn fatal_connack_exits_bridge_loop_without_retrying_and_releases_wakelock() {
        use std::sync::atomic::{AtomicUsize, Ordering};
        use tokio::net::TcpListener;

        let local = start_embedded_broker(0, None, None, Arc::new(|_| {}), Arc::new(|| {}))
            .await
            .unwrap();
        let prefix = CloudPrefix::build("FRA", "2026-01-16", "paris2026", true).unwrap();

        for code in [1u8, 2, 4, 5] {
            let listener = TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
            let port = listener.local_addr().unwrap().port();
            let attempts = Arc::new(AtomicUsize::new(0));
            let attempts_srv = attempts.clone();

            let srv = tokio::spawn(async move {
                while let Ok((mut sock, _)) = listener.accept().await {
                    attempts_srv.fetch_add(1, Ordering::SeqCst);
                    if read_packet(&mut sock).await.is_ok() {
                        let _ = sock.write_all(&[0x20, 0x02, 0x00, code]).await;
                    }
                }
            });

            let target = parse_broker_url(&format!("mqtt://127.0.0.1:{port}")).unwrap();
            let (_shutdown_tx, shutdown_rx) = watch::channel(false);
            let router_shutdown = local.router.shutdown_receiver();
            let statuses = Arc::new(Mutex::new(Vec::new()));
            let statuses_cb = statuses.clone();
            let wakelock_released = Arc::new(AtomicUsize::new(0));
            let wl_cb = wakelock_released.clone();

            tokio::time::timeout(
                Duration::from_secs(3),
                run_bridge_loop(
                    target,
                    None,
                    "fatal-test".to_string(),
                    Some("bridge".to_string()),
                    Some("fcy_opp3_expired".to_string()),
                    local.router.clone(),
                    prefix.clone(),
                    shutdown_rx,
                    router_shutdown,
                    move |state, _, problem, _| {
                        statuses_cb.lock().push((state.to_string(), problem));
                    },
                    move || {
                        wl_cb.fetch_add(1, Ordering::SeqCst);
                    },
                ),
            )
            .await
            .expect("fatal CONNACK must exit bridge loop immediately");

            srv.abort();
            assert_eq!(
                attempts.load(Ordering::SeqCst),
                1,
                "fatal CONNACK code {code} must not retry"
            );
            assert_eq!(wakelock_released.load(Ordering::SeqCst), 1);
            let final_status = statuses.lock().last().cloned().unwrap();
            assert_eq!(final_status.0, "disconnected");
            assert_eq!(
                final_status.1.as_deref(),
                Some(connack_error(code).as_str())
            );
        }

        // Verify CONNACK code 3 (broker unavailable) is classified as transient, not fatal.
        let listener = TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
        let port = listener.local_addr().unwrap().port();
        let srv = tokio::spawn(async move {
            if let Ok((mut sock, _)) = listener.accept().await
                && read_packet(&mut sock).await.is_ok()
            {
                let _ = sock.write_all(&[0x20, 0x02, 0x00, 3]).await;
            }
        });
        let stream = TcpStream::connect(("127.0.0.1", port)).await.unwrap();
        let (_stx, mut srx) = watch::channel(false);
        let mut rrx = local.router.shutdown_receiver();
        let outcome = run_bridge_session(
            stream,
            "transient-test",
            None,
            None,
            &local.router,
            &prefix,
            &mut srx,
            &mut rrx,
            |_| {},
        )
        .await;
        assert_eq!(outcome, SessionOutcome::Transient(connack_error(3)));
        srv.abort();

        local.shutdown_async().await;
    }

    #[tokio::test]
    async fn bridge_skips_oversized_rewritten_cloud_packet_without_disconnecting() {
        let local = start_embedded_broker(0, None, None, Arc::new(|_| {}), Arc::new(|| {}))
            .await
            .unwrap();
        let cloud = start_embedded_broker(0, None, None, Arc::new(|_| {}), Arc::new(|| {}))
            .await
            .unwrap();

        let prefix = CloudPrefix::build("FRA", "2026-01-16", "paris2026", true).unwrap();
        let local_big_topic = "openpiste/paris2026/competition/smf/athletes";
        let cloud_big_topic = prefix.rewrite_topic(local_big_topic).unwrap();

        // Pick a payload that fits under MAX_PACKET_BYTES locally, but exceeds MAX_PACKET_BYTES
        // once prefixed with `openpiste/FRA/2026/01/16/paris2026/...` (QoS 1 adds 2-byte pid).
        let payload_len = MAX_PACKET_BYTES - 2 - local_big_topic.len() - 2;
        assert!(
            publish_remaining_len(local_big_topic, &vec![b'a'; payload_len], 1) <= MAX_PACKET_BYTES
        );
        assert!(
            publish_remaining_len(&cloud_big_topic, &vec![b'a'; payload_len], 1) > MAX_PACKET_BYTES
        );

        local
            .router
            .publish_local(local_big_topic, &vec![b'a'; payload_len], 1, true);
        local.router.publish_local(
            "openpiste/paris2026/meta",
            br#"{"protocol":"OPP2","version":"1.0","seq":1,"name":"Paris Open"}"#,
            1,
            true,
        );

        let mut cloud_sub = TcpStream::connect(("127.0.0.1", cloud.port)).await.unwrap();
        cloud_sub
            .write_all(&encode_connect("cloud-oversize-viewer", None, None))
            .await
            .unwrap();
        let _ = read_packet(&mut cloud_sub).await.unwrap();
        cloud_sub
            .write_all(&encode_subscribe(
                1,
                &[("openpiste/FRA/2026/01/16/paris2026/#", 1)],
            ))
            .await
            .unwrap();
        let _ = read_packet(&mut cloud_sub).await.unwrap();

        let (shutdown_tx, mut shutdown_rx) = watch::channel(false);
        let local_router = local.router.clone();
        let mut router_shutdown = local.router.shutdown_receiver();
        let cloud_port = cloud.port;
        let (replay_tx, replay_rx) = tokio::sync::oneshot::channel();
        let mut replay_tx = Some(replay_tx);

        let bridge_task = tokio::spawn(async move {
            let tcp = TcpStream::connect(("127.0.0.1", cloud_port)).await.unwrap();
            run_bridge_session(
                tcp,
                "oversize-bridge",
                None,
                None,
                &local_router,
                &prefix,
                &mut shutdown_rx,
                &mut router_shutdown,
                |ev| {
                    if matches!(ev, SessionEvent::ReplayComplete)
                        && let Some(tx) = replay_tx.take()
                    {
                        let _ = tx.send(());
                    }
                },
            )
            .await
        });

        // Replay must complete cleanly even with the oversized retained message skipped
        tokio::time::timeout(Duration::from_secs(5), replay_rx)
            .await
            .unwrap()
            .unwrap();

        // Also publish a live normal message after the skipped oversized retained message
        local.router.publish_local(
            "openpiste/paris2026/match/m1",
            br#"{"protocol":"OPP2","version":"1.0","seq":1}"#,
            1,
            true,
        );

        let mut received = HashSet::new();
        // Expect meta + synthesized identity + live match/m1 (oversized athletes skipped)
        for _ in 0..3 {
            let (hdr, body) =
                tokio::time::timeout(Duration::from_secs(3), read_packet(&mut cloud_sub))
                    .await
                    .unwrap()
                    .unwrap();
            let (msg, _) = decode_publish(hdr, &body).unwrap();
            received.insert(msg.topic);
        }
        assert!(!received.contains(&cloud_big_topic));
        assert!(received.contains("openpiste/FRA/2026/01/16/paris2026/meta"));
        assert!(received.contains("openpiste/FRA/2026/01/16/paris2026/identity"));
        assert!(received.contains("openpiste/FRA/2026/01/16/paris2026/match/m1"));

        let _ = shutdown_tx.send(true);
        let outcome = tokio::time::timeout(Duration::from_secs(3), bridge_task)
            .await
            .unwrap()
            .unwrap();
        assert_eq!(outcome, SessionOutcome::Shutdown);
        local.shutdown_async().await;
        cloud.shutdown_async().await;
    }

    #[tokio::test]
    async fn bridge_flushes_stream_after_connect_publish_and_disconnect() {
        use std::sync::atomic::{AtomicUsize, Ordering};

        struct FlushCountingStream<S> {
            inner: S,
            flushes: Arc<AtomicUsize>,
        }

        impl<S: AsyncRead + Unpin> AsyncRead for FlushCountingStream<S> {
            fn poll_read(
                self: Pin<&mut Self>,
                cx: &mut Context<'_>,
                buf: &mut ReadBuf<'_>,
            ) -> Poll<std::io::Result<()>> {
                Pin::new(&mut self.get_mut().inner).poll_read(cx, buf)
            }
        }

        impl<S: AsyncWrite + Unpin> AsyncWrite for FlushCountingStream<S> {
            fn poll_write(
                self: Pin<&mut Self>,
                cx: &mut Context<'_>,
                buf: &[u8],
            ) -> Poll<std::io::Result<usize>> {
                Pin::new(&mut self.get_mut().inner).poll_write(cx, buf)
            }

            fn poll_flush(self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<std::io::Result<()>> {
                let this = self.get_mut();
                let res = Pin::new(&mut this.inner).poll_flush(cx);
                if matches!(res, Poll::Ready(Ok(()))) {
                    this.flushes.fetch_add(1, Ordering::SeqCst);
                }
                res
            }

            fn poll_shutdown(
                self: Pin<&mut Self>,
                cx: &mut Context<'_>,
            ) -> Poll<std::io::Result<()>> {
                Pin::new(&mut self.get_mut().inner).poll_shutdown(cx)
            }
        }

        let local = start_embedded_broker(0, None, None, Arc::new(|_| {}), Arc::new(|| {}))
            .await
            .unwrap();
        let cloud = start_embedded_broker(0, None, None, Arc::new(|_| {}), Arc::new(|| {}))
            .await
            .unwrap();

        local.router.publish_local(
            "openpiste/paris2026/meta",
            br#"{"protocol":"OPP2","version":"1.0","seq":1,"name":"Paris"}"#,
            1,
            true,
        );

        let prefix = CloudPrefix::build("FRA", "2026-01-16", "paris2026", true).unwrap();
        let (shutdown_tx, mut shutdown_rx) = watch::channel(false);
        let local_router = local.router.clone();
        let mut router_shutdown = local.router.shutdown_receiver();
        let flushes = Arc::new(AtomicUsize::new(0));
        let flushes_stream = flushes.clone();
        let cloud_port = cloud.port;
        let (replay_tx, replay_rx) = tokio::sync::oneshot::channel();
        let mut replay_tx = Some(replay_tx);

        let bridge_task = tokio::spawn(async move {
            let tcp = TcpStream::connect(("127.0.0.1", cloud_port)).await.unwrap();
            let wrapped = FlushCountingStream {
                inner: tcp,
                flushes: flushes_stream,
            };
            run_bridge_session(
                wrapped,
                "flush-test",
                None,
                None,
                &local_router,
                &prefix,
                &mut shutdown_rx,
                &mut router_shutdown,
                |ev| {
                    if matches!(ev, SessionEvent::ReplayComplete)
                        && let Some(tx) = replay_tx.take()
                    {
                        let _ = tx.send(());
                    }
                },
            )
            .await
        });

        tokio::time::timeout(Duration::from_secs(3), replay_rx)
            .await
            .unwrap()
            .unwrap();
        // CONNECT (1) + meta PUBLISH (1) + identity PUBLISH (1) = at least 3 flushes
        assert!(flushes.load(Ordering::SeqCst) >= 3);

        let before_shutdown = flushes.load(Ordering::SeqCst);
        let _ = shutdown_tx.send(true);
        let outcome = tokio::time::timeout(Duration::from_secs(3), bridge_task)
            .await
            .unwrap()
            .unwrap();
        assert_eq!(outcome, SessionOutcome::Shutdown);
        // DISCONNECT flushes as well
        assert!(flushes.load(Ordering::SeqCst) > before_shutdown);

        local.shutdown_async().await;
        cloud.shutdown_async().await;
    }
}
