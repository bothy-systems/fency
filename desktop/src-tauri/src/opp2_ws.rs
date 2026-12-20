// Pure-Rust RFC 6455 MQTT-over-WebSockets (`Sec-WebSocket-Protocol: mqtt`) transport adapter
// for the embedded OpenPiste broker (`opp2_broker.rs`). Zero external WebSocket crates.
// Performs the HTTP/1.1 Upgrade handshake and bridges binary WebSocket frames over a full-duplex
// `tokio::io::DuplexStream` so TCP (:1883) and WebSocket (:9001) clients share the exact same
// MQTT 3.1.1 broker engine (`handle_client`).

use std::time::Duration;
use tokio::io::{AsyncReadExt, AsyncWriteExt, DuplexStream};
use tokio::net::TcpStream;
use tokio::sync::mpsc;

use crate::opp2::MAX_PACKET_BYTES;

pub const DEFAULT_WS_PORT: u16 = 9001;
const WS_GUID: &str = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
const MAX_HANDSHAKE_BYTES: usize = 8192;
const HANDSHAKE_TIMEOUT_SECS: u64 = 5;
const WS_WRITE_TIMEOUT_SECS: u64 = 5;
const MAX_WS_FRAME_BYTES: usize = MAX_PACKET_BYTES + 64;
const DUPLEX_BUF_BYTES: usize = 64 * 1024;

// ---------------------------------------------------------------------------
// Minimal RFC 3174 SHA-1 + RFC 4648 Base64 (used strictly for RFC 6455 accept key)
// ---------------------------------------------------------------------------

pub(crate) fn sha1_digest(data: &[u8]) -> [u8; 20] {
    let mut h0: u32 = 0x6745_2301;
    let mut h1: u32 = 0xEFCD_AB89;
    let mut h2: u32 = 0x98BA_DCFE;
    let mut h3: u32 = 0x1032_5476;
    let mut h4: u32 = 0xC3D2_E1F0;

    let bit_len = (data.len() as u64).wrapping_mul(8);
    let mut msg = Vec::with_capacity(data.len() + 72);
    msg.extend_from_slice(data);
    msg.push(0x80);
    while (msg.len() % 64) != 56 {
        msg.push(0);
    }
    msg.extend_from_slice(&bit_len.to_be_bytes());

    let mut w = [0u32; 80];
    for chunk in msg.as_chunks::<64>().0 {
        for (i, word) in w.iter_mut().take(16).enumerate() {
            let o = i * 4;
            *word = u32::from_be_bytes([chunk[o], chunk[o + 1], chunk[o + 2], chunk[o + 3]]);
        }
        for i in 16..80 {
            w[i] = (w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16]).rotate_left(1);
        }

        let (mut a, mut b, mut c, mut d, mut e) = (h0, h1, h2, h3, h4);
        for (i, &wi) in w.iter().enumerate() {
            let (f, k) = match i {
                0..=19 => ((b & c) | ((!b) & d), 0x5A82_7999u32),
                20..=39 => (b ^ c ^ d, 0x6ED9_EBA1u32),
                40..=59 => ((b & c) | (b & d) | (c & d), 0x8F1B_BCDC_u32),
                _ => (b ^ c ^ d, 0xCA62_C1D6u32),
            };
            let temp = a
                .rotate_left(5)
                .wrapping_add(f)
                .wrapping_add(e)
                .wrapping_add(k)
                .wrapping_add(wi);
            e = d;
            d = c;
            c = b.rotate_left(30);
            b = a;
            a = temp;
        }
        h0 = h0.wrapping_add(a);
        h1 = h1.wrapping_add(b);
        h2 = h2.wrapping_add(c);
        h3 = h3.wrapping_add(d);
        h4 = h4.wrapping_add(e);
    }

    let mut out = [0u8; 20];
    out[0..4].copy_from_slice(&h0.to_be_bytes());
    out[4..8].copy_from_slice(&h1.to_be_bytes());
    out[8..12].copy_from_slice(&h2.to_be_bytes());
    out[12..16].copy_from_slice(&h3.to_be_bytes());
    out[16..20].copy_from_slice(&h4.to_be_bytes());
    out
}

pub(crate) fn base64_encode(input: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(input.len().div_ceil(3) * 4);
    for chunk in input.chunks(3) {
        let b0 = u32::from(chunk[0]);
        let b1 = u32::from(*chunk.get(1).unwrap_or(&0));
        let b2 = u32::from(*chunk.get(2).unwrap_or(&0));
        let n = (b0 << 16) | (b1 << 8) | b2;
        out.push(char::from(TABLE[((n >> 18) & 0x3F) as usize]));
        out.push(char::from(TABLE[((n >> 12) & 0x3F) as usize]));
        if chunk.len() > 1 {
            out.push(char::from(TABLE[((n >> 6) & 0x3F) as usize]));
        } else {
            out.push('=');
        }
        if chunk.len() > 2 {
            out.push(char::from(TABLE[(n & 0x3F) as usize]));
        } else {
            out.push('=');
        }
    }
    out
}

pub fn compute_accept_key(client_key: &str) -> String {
    let mut combined = Vec::with_capacity(client_key.len() + WS_GUID.len());
    combined.extend_from_slice(client_key.trim().as_bytes());
    combined.extend_from_slice(WS_GUID.as_bytes());
    base64_encode(&sha1_digest(&combined))
}

// ---------------------------------------------------------------------------
// RFC 6455 HTTP Upgrade Handshake & Frame Codec
// ---------------------------------------------------------------------------

fn encode_server_frame(opcode: u8, payload: &[u8]) -> Vec<u8> {
    let len = payload.len();
    let mut frame = Vec::with_capacity(10 + len);
    frame.push(0x80 | (opcode & 0x0F));
    if len < 126 {
        frame.push(len as u8);
    } else if len <= u16::MAX as usize {
        frame.push(126);
        frame.extend_from_slice(&(len as u16).to_be_bytes());
    } else {
        frame.push(127);
        frame.extend_from_slice(&(len as u64).to_be_bytes());
    }
    frame.extend_from_slice(payload);
    frame
}

enum DecodedWsFrame {
    Binary(Vec<u8>),
    Ping(Vec<u8>),
    Pong,
    Close,
}

async fn read_ws_frame<R: AsyncReadExt + Unpin>(
    reader: &mut R,
    leftover: &mut Vec<u8>,
    in_fragmented: &mut bool,
) -> Result<DecodedWsFrame, ()> {
    let mut header = [0u8; 2];
    read_exact_with_leftover(reader, leftover, &mut header).await?;
    let fin = (header[0] & 0x80) != 0;
    let rsv = header[0] & 0x70;
    let opcode = header[0] & 0x0F;
    let masked = (header[1] & 0x80) != 0;
    let len_byte = header[1] & 0x7F;

    // RFC 6455 §5.1 & §5.2: client-to-server frames MUST be masked and RSV bits MUST be 0.
    if !masked || rsv != 0 {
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

    // Control frames MUST NOT be fragmented and MUST have payload <= 125 bytes (§5.5).
    if opcode >= 0x08 && (!fin || payload_len > 125) {
        return Err(());
    }
    // RFC 6455 §5.5.1: Close frame payload MUST be either 0 bytes or >= 2 bytes (2-byte status code).
    if opcode == 0x08 && payload_len == 1 {
        return Err(());
    }
    if payload_len > MAX_WS_FRAME_BYTES {
        return Err(());
    }

    let mut mask = [0u8; 4];
    read_exact_with_leftover(reader, leftover, &mut mask).await?;
    let mut payload = vec![0u8; payload_len];
    if payload_len > 0 {
        read_exact_with_leftover(reader, leftover, &mut payload).await?;
        for (i, byte) in payload.iter_mut().enumerate() {
            *byte ^= mask[i & 3];
        }
    }

    match opcode {
        // Binary (0x02) starts a new data message (invalid while a fragmented message is open).
        0x02 => {
            if *in_fragmented {
                return Err(());
            }
            if !fin {
                *in_fragmented = true;
            }
            Ok(DecodedWsFrame::Binary(payload))
        }
        // Continuation (0x00) is only valid while a fragmented data message is open (§5.4).
        0x00 => {
            if !*in_fragmented {
                return Err(());
            }
            if fin {
                *in_fragmented = false;
            }
            Ok(DecodedWsFrame::Binary(payload))
        }
        0x08 => Ok(DecodedWsFrame::Close),
        0x09 => Ok(DecodedWsFrame::Ping(payload)),
        0x0A => Ok(DecodedWsFrame::Pong),
        // Reject text frames (MQTT over WebSockets §6 requires binary frames) and unknown opcodes.
        _ => Err(()),
    }
}

pub(crate) async fn read_exact_with_leftover<R: AsyncReadExt + Unpin>(
    reader: &mut R,
    leftover: &mut Vec<u8>,
    dest: &mut [u8],
) -> Result<(), ()> {
    let mut filled = 0;
    if !leftover.is_empty() {
        let take = leftover.len().min(dest.len());
        dest[..take].copy_from_slice(&leftover[..take]);
        leftover.drain(..take);
        filled = take;
    }
    if filled < dest.len() {
        reader
            .read_exact(&mut dest[filled..])
            .await
            .map_err(|_| ())?;
    }
    Ok(())
}

pub(crate) fn find_header_end(buf: &[u8]) -> Option<usize> {
    buf.windows(4).position(|w| w == b"\r\n\r\n").map(|i| i + 4)
}

fn negotiate_mqtt_subprotocol(header_value: &str) -> Option<&'static str> {
    let mut found_v31 = false;
    for raw in header_value.split(',') {
        let token = raw.trim();
        // RFC 6455 §4.2.2 requires case-sensitive subprotocol token equality.
        if token == "mqtt" {
            return Some("mqtt");
        }
        if token == "mqttv3.1" {
            found_v31 = true;
        }
    }
    if found_v31 { Some("mqttv3.1") } else { None }
}

async fn write_http_reject(stream: &mut TcpStream, bytes: &[u8]) {
    let _ = tokio::time::timeout(
        Duration::from_secs(HANDSHAKE_TIMEOUT_SECS),
        stream.write_all(bytes),
    )
    .await;
}

/// Performs an RFC 6455 HTTP/1.1 Upgrade on `stream` and spawns the WebSocket binary frame pump,
/// returning a full-duplex `DuplexStream` that speaks raw MQTT 3.1.1 bytes.
pub async fn accept_ws_mqtt(mut stream: TcpStream) -> Result<DuplexStream, String> {
    let mut buf = Vec::with_capacity(1024);
    let mut tmp = [0u8; 1024];
    let header_end = tokio::time::timeout(Duration::from_secs(HANDSHAKE_TIMEOUT_SECS), async {
        loop {
            let n = stream.read(&mut tmp).await.map_err(|e| e.to_string())?;
            if n == 0 {
                return Err("Client closed before completing WebSocket handshake".to_string());
            }
            buf.extend_from_slice(&tmp[..n]);
            if let Some(end) = find_header_end(&buf) {
                return Ok(end);
            }
            if buf.len() > MAX_HANDSHAKE_BYTES {
                return Err("WebSocket handshake headers exceeded limit".to_string());
            }
        }
    })
    .await
    .map_err(|_| "Timed out waiting for WebSocket handshake".to_string())??;

    let head_str = std::str::from_utf8(&buf[..header_end])
        .map_err(|_| "Invalid UTF-8 in WebSocket handshake".to_string())?;
    let mut lines = head_str.split("\r\n");
    let request_line = lines
        .next()
        .ok_or_else(|| "Empty WebSocket HTTP request".to_string())?;
    if !request_line.starts_with("GET ") {
        write_http_reject(
            &mut stream,
            b"HTTP/1.1 405 Method Not Allowed\r\nConnection: close\r\n\r\n",
        )
        .await;
        return Err("WebSocket upgrade requires GET".to_string());
    }

    let mut upgrade_ok = false;
    let mut connection_ok = false;
    let mut version_ok = false;
    let mut ws_key: Option<String> = None;
    let mut requested_protos: Vec<String> = Vec::new();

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
        } else if name.eq_ignore_ascii_case("sec-websocket-version") && value == "13" {
            version_ok = true;
        } else if name.eq_ignore_ascii_case("sec-websocket-key") && !value.is_empty() {
            ws_key = Some(value.to_string());
        } else if name.eq_ignore_ascii_case("sec-websocket-protocol") && !value.is_empty() {
            // RFC 6455 §4.1 allows multiple Sec-WebSocket-Protocol header lines.
            requested_protos.push(value.to_string());
        }
    }

    let Some(key) = ws_key.filter(|_| upgrade_ok && connection_ok && version_ok) else {
        write_http_reject(
            &mut stream,
            b"HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n",
        )
        .await;
        return Err("Invalid WebSocket upgrade headers".to_string());
    };

    let selected_proto = if requested_protos.is_empty() {
        None
    } else {
        let joined = requested_protos.join(", ");
        match negotiate_mqtt_subprotocol(&joined) {
            Some(chosen) => Some(chosen),
            None => {
                write_http_reject(
                    &mut stream,
                    b"HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n",
                )
                .await;
                return Err(format!(
                    "Unsupported Sec-WebSocket-Protocol for MQTT: {joined}"
                ));
            }
        }
    };

    let accept = compute_accept_key(&key);
    let mut response = format!(
        "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: {accept}\r\n"
    );
    if let Some(proto) = selected_proto {
        response.push_str(&format!("Sec-WebSocket-Protocol: {proto}\r\n"));
    }
    response.push_str("\r\n");

    tokio::time::timeout(
        Duration::from_secs(WS_WRITE_TIMEOUT_SECS),
        stream.write_all(response.as_bytes()),
    )
    .await
    .map_err(|_| "Timed out writing WebSocket 101 response".to_string())?
    .map_err(|e| e.to_string())?;

    let mut leftover = buf.split_off(header_end);
    let (mqtt_side, ws_side) = tokio::io::duplex(DUPLEX_BUF_BYTES);

    tokio::spawn(async move {
        let (mut tcp_reader, mut tcp_writer) = stream.into_split();
        let (mut mqtt_reader, mut mqtt_writer) = tokio::io::split(ws_side);
        let (ctrl_tx, mut ctrl_rx) = mpsc::channel::<(bool, Vec<u8>)>(16);

        let reader_task = tokio::spawn(async move {
            let mut in_fragmented = false;
            loop {
                match read_ws_frame(&mut tcp_reader, &mut leftover, &mut in_fragmented).await {
                    Ok(DecodedWsFrame::Binary(bytes)) => {
                        if !bytes.is_empty() && mqtt_writer.write_all(&bytes).await.is_err() {
                            break;
                        }
                    }
                    Ok(DecodedWsFrame::Ping(payload)) => {
                        let _ = ctrl_tx.try_send((false, encode_server_frame(0x0A, &payload)));
                    }
                    Ok(DecodedWsFrame::Pong) => {}
                    Ok(DecodedWsFrame::Close) => {
                        let _ = ctrl_tx.try_send((true, encode_server_frame(0x08, &[])));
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
                        Duration::from_secs(WS_WRITE_TIMEOUT_SECS),
                        tcp_writer.write_all(&frame),
                    ).await;
                    if !matches!(res, Ok(Ok(()))) || is_close {
                        break;
                    }
                }
                read_res = mqtt_reader.read(&mut out_buf) => {
                    match read_res {
                        Ok(0) | Err(_) => {
                            let close_frame = encode_server_frame(0x08, &[]);
                            let _ = tokio::time::timeout(
                                Duration::from_secs(1),
                                tcp_writer.write_all(&close_frame),
                            ).await;
                            break;
                        }
                        Ok(n) => {
                            let frame = encode_server_frame(0x02, &out_buf[..n]);
                            let res = tokio::time::timeout(
                                Duration::from_secs(WS_WRITE_TIMEOUT_SECS),
                                tcp_writer.write_all(&frame),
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
        let _ = tcp_writer.shutdown().await;
    });

    Ok(mqtt_side)
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::net::TcpListener;

    #[test]
    fn rfc6455_accept_key_matches_spec_vector() {
        // RFC 6455 §1.3 official test vector
        assert_eq!(
            compute_accept_key("dGhlIHNhbXBsZSBub25jZQ=="),
            "s3pPLMBiTxaQ9kYGzzhZRbK+xOo="
        );
    }

    #[test]
    fn subprotocol_negotiation_selects_mqtt() {
        assert_eq!(negotiate_mqtt_subprotocol("mqtt"), Some("mqtt"));
        assert_eq!(negotiate_mqtt_subprotocol("mqttv3.1, mqtt"), Some("mqtt"));
        assert_eq!(negotiate_mqtt_subprotocol("mqttv3.1"), Some("mqttv3.1"));
        assert_eq!(negotiate_mqtt_subprotocol("graphql-ws"), None);
    }

    fn encode_client_masked_frame(opcode: u8, payload: &[u8], mask: [u8; 4]) -> Vec<u8> {
        let mut frame = Vec::new();
        frame.push(0x80 | (opcode & 0x0F));
        let len = payload.len();
        if len < 126 {
            frame.push(0x80 | (len as u8));
        } else {
            frame.push(0x80 | 126);
            frame.extend_from_slice(&(len as u16).to_be_bytes());
        }
        frame.extend_from_slice(&mask);
        for (i, &b) in payload.iter().enumerate() {
            frame.push(b ^ mask[i & 3]);
        }
        frame
    }

    #[tokio::test]
    async fn ws_upgrade_binary_roundtrip_and_ping_pong() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();

        let server = tokio::spawn(async move {
            let (sock, _) = listener.accept().await.unwrap();
            let mut duplex = accept_ws_mqtt(sock).await.unwrap();
            let mut buf = [0u8; 5];
            duplex.read_exact(&mut buf).await.unwrap();
            assert_eq!(&buf, b"hello");
            duplex.write_all(b"world").await.unwrap();
            duplex
        });

        let mut client = TcpStream::connect(addr).await.unwrap();
        let ws_key = base64_encode(b"the sample nonce");
        let upgrade_req = format!(
            "GET / HTTP/1.1\r\nHost: localhost\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: {ws_key}\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Protocol: mqtt\r\n\r\n"
        );
        client.write_all(upgrade_req.as_bytes()).await.unwrap();

        let mut resp = vec![0u8; 512];
        let n = client.read(&mut resp).await.unwrap();
        let resp_str = std::str::from_utf8(&resp[..n]).unwrap();
        assert!(resp_str.contains("101 Switching Protocols"));
        assert!(resp_str.contains("Sec-WebSocket-Accept: s3pPLMBiTxaQ9kYGzzhZRbK+xOo="));
        assert!(resp_str.contains("Sec-WebSocket-Protocol: mqtt"));

        // Send Ping + masked binary "hello"
        client
            .write_all(&encode_client_masked_frame(0x09, b"ping", [1, 2, 3, 4]))
            .await
            .unwrap();
        client
            .write_all(&encode_client_masked_frame(
                0x02,
                b"hello",
                [0xAA, 0xBB, 0xCC, 0xDD],
            ))
            .await
            .unwrap();

        // Read both Pong ("ping") and server binary ("world") frames
        let mut got_pong = false;
        let mut got_world = false;
        while !(got_pong && got_world) {
            let mut hdr = [0u8; 2];
            client.read_exact(&mut hdr).await.unwrap();
            let opcode = hdr[0] & 0x0F;
            let len = usize::from(hdr[1] & 0x7F);
            let mut payload = vec![0u8; len];
            client.read_exact(&mut payload).await.unwrap();
            if opcode == 0x0A {
                assert_eq!(payload, b"ping");
                got_pong = true;
            } else if opcode == 0x02 {
                assert_eq!(payload, b"world");
                got_world = true;
            }
        }
        let _duplex = server.await.unwrap();
    }
}
