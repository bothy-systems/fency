// Supervised Cyrano UDP actor (default port 50100):
// - Uses socket2 SO_REUSEADDR and disables Windows SIO_UDP_CONNRESET so a powered-off
//   scoring machine returning ICMP Port Unreachable NEVER kills the receive loop.
// - Handles transient socket errors by logging and continuing rather than exiting.
// - Supports runtime start/stop, custom UDP port, and retry-bind, and exposes live health
//   metrics + wake-lock integration.

use parking_lot::Mutex;
use serde::Serialize;
use serde_json::json;
use socket2::{Domain, Protocol, Socket, Type};
use std::collections::HashMap;
use std::net::{IpAddr, Ipv4Addr, SocketAddr, UdpSocket};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, AtomicU16, AtomicU64, Ordering};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter, State};

use crate::diag;
use crate::net::{Address, local_addresses};
use crate::wakelock::WakeLockManager;

pub const CYRANO_PORT: u16 = 50100;
const ACTIVE_WINDOW_SECS: u64 = 600;

#[derive(Clone, Serialize)]
pub struct Heard {
    pub piste: String,
    pub text: String,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CyranoStatus {
    pub port: u16,
    pub listening: bool,
    pub problem: Option<String>,
    pub send_problem: Option<String>,
    pub addresses: Vec<Address>,
    pub packets_received: u64,
    pub known_pistes: usize,
    pub last_error: Option<String>,
}

struct BoundMachine {
    port: u16,
    socket: UdpSocket,
    pistes: Mutex<HashMap<String, IpAddr>>,
    stop: Arc<AtomicBool>,
}

pub struct CyranoManager {
    bound: Mutex<Option<Arc<BoundMachine>>>,
    port: AtomicU16,
    problem: Mutex<Option<String>>,
    send_problem: Mutex<Option<String>>,
    last_error: Mutex<Option<String>>,
    packets_received: AtomicU64,
    last_heard_epoch_s: AtomicU64,
}

impl CyranoManager {
    pub fn new() -> Arc<Self> {
        Arc::new(Self {
            bound: Mutex::new(None),
            port: AtomicU16::new(CYRANO_PORT),
            problem: Mutex::new(None),
            send_problem: Mutex::new(None),
            last_error: Mutex::new(None),
            packets_received: AtomicU64::new(0),
            last_heard_epoch_s: AtomicU64::new(0),
        })
    }

    pub fn start(
        self: &Arc<Self>,
        app: AppHandle,
        wakelock: Arc<WakeLockManager>,
    ) -> Result<(), String> {
        let port = self.port.load(Ordering::Relaxed);
        self.start_on_port(app, wakelock, port)
    }

    pub fn start_on_port(
        self: &Arc<Self>,
        app: AppHandle,
        wakelock: Arc<WakeLockManager>,
        port: u16,
    ) -> Result<(), String> {
        let target_port = if port == 0 { CYRANO_PORT } else { port };
        {
            let mut guard = self.bound.lock();
            if let Some(existing) = guard.as_ref() {
                if existing.port == target_port {
                    return Ok(());
                }
                existing.stop.store(true, Ordering::Relaxed);
                *guard = None;
            }
        }
        self.port.store(target_port, Ordering::Relaxed);

        match bind_cyrano_socket(target_port) {
            Ok(socket) => {
                let stop = Arc::new(AtomicBool::new(false));
                let machine = Arc::new(BoundMachine {
                    port: target_port,
                    socket,
                    pistes: Mutex::new(HashMap::new()),
                    stop,
                });
                *self.bound.lock() = Some(machine.clone());
                *self.problem.lock() = None;
                diag::log_info("cyrano_bound", json!({ "port": target_port }));

                let mgr = self.clone();
                std::thread::spawn(move || {
                    mgr.receive_loop(machine, app, wakelock);
                });
                Ok(())
            }
            Err(err) => {
                let msg = err.to_string();
                *self.problem.lock() = Some(msg.clone());
                diag::log_warn(
                    "cyrano_bind_failed",
                    json!({ "port": target_port, "error": msg }),
                );
                Err(msg)
            }
        }
    }

    fn receive_loop(
        &self,
        machine: Arc<BoundMachine>,
        app: AppHandle,
        wakelock: Arc<WakeLockManager>,
    ) {
        let mut buffer = [0u8; 2048];
        let mut consecutive_errors: u32 = 0;

        while !machine.stop.load(Ordering::Relaxed) {
            match machine.socket.recv_from(&mut buffer) {
                Ok((size, from)) => {
                    consecutive_errors = 0;
                    self.packets_received.fetch_add(1, Ordering::Relaxed);
                    self.last_heard_epoch_s
                        .store(now_epoch_secs(), Ordering::Relaxed);
                    wakelock.set_reason("cyrano", true);

                    let text = latin1(&buffer[..size]);
                    // The third field of every Cyrano message is its piste name.
                    let Some(piste) = text
                        .split('|')
                        .nth(3)
                        .map(str::trim)
                        .filter(|p| !p.is_empty())
                    else {
                        continue;
                    };
                    machine.pistes.lock().insert(piste.to_string(), from.ip());
                    let _ = app.emit(
                        "cyrano",
                        Heard {
                            piste: piste.to_string(),
                            text,
                        },
                    );
                }
                Err(err) => {
                    if err.kind() == std::io::ErrorKind::WouldBlock
                        || err.kind() == std::io::ErrorKind::TimedOut
                    {
                        // Check whether Cyrano has been quiet long enough to release wake-lock.
                        if !self.is_recently_active() {
                            wakelock.set_reason("cyrano", false);
                        }
                        continue;
                    }
                    if machine.stop.load(Ordering::Relaxed) {
                        break;
                    }
                    // Transient OS error (including Windows WSAECONNRESET 10054 when a piste
                    // machine powers off and emits ICMP Port Unreachable): NEVER terminate loop.
                    consecutive_errors = consecutive_errors.saturating_add(1);
                    let msg = err.to_string();
                    *self.last_error.lock() = Some(msg.clone());
                    if consecutive_errors == 1 || consecutive_errors.is_multiple_of(50) {
                        diag::log_warn(
                            "cyrano_recv_error",
                            json!({ "error": msg, "consecutive": consecutive_errors }),
                        );
                    }
                    let backoff_ms = u64::from(consecutive_errors.min(20)) * 25;
                    std::thread::sleep(Duration::from_millis(backoff_ms));
                }
            }
        }
        wakelock.set_reason("cyrano", false);
    }

    pub fn send(&self, piste: &str, text: &str) -> Result<(), String> {
        let port = self.port.load(Ordering::Relaxed);
        let machine = self
            .bound
            .lock()
            .clone()
            .ok_or_else(|| format!("Not listening on port {port}"))?;
        // A machine not heard yet is spoken to at every address of this laptop's networks: some
        // wait for HELLO first. Not by broadcast, which macOS refuses the app even when allowed
        // the local network.
        let known = machine.pistes.lock().get(piste).copied();
        let addresses = known.map_or_else(neighbours, |address| vec![address]);
        let bytes: Vec<u8> = text
            .chars()
            .map(|c| u8::try_from(c).unwrap_or(b'?'))
            .collect();
        // Most neighbours aren't there, and a send to one of those can fail: it's a problem only
        // when none is taken.
        let mut errors = addresses
            .iter()
            .filter_map(|address| {
                machine
                    .socket
                    .send_to(&bytes, (*address, machine.port))
                    .err()
            })
            .map(|error| error.to_string())
            .collect::<Vec<_>>();
        let sent = match errors.pop() {
            Some(error) if errors.len() + 1 == addresses.len() => Err(error),
            _ => Ok(()),
        };
        // An operating system that blocks the app from the network (macOS Local Network) fails here.
        let mut problem = self.send_problem.lock();
        if *problem != sent.clone().err() {
            if let Err(error) = &sent {
                diag::log_warn("cyrano_send_failed", json!({ "error": error }));
            }
            *problem = sent.clone().err();
        }
        sent
    }

    pub fn status(&self) -> CyranoStatus {
        let (listening, known_pistes, port) = {
            let bound = self.bound.lock();
            (
                bound.is_some(),
                bound.as_ref().map(|m| m.pistes.lock().len()).unwrap_or(0),
                bound
                    .as_ref()
                    .map(|m| m.port)
                    .unwrap_or_else(|| self.port.load(Ordering::Relaxed)),
            )
        };
        let problem = self.problem.lock().clone();
        let send_problem = self.send_problem.lock().clone();
        let last_error = self.last_error.lock().clone();
        CyranoStatus {
            port,
            listening,
            problem,
            send_problem,
            addresses: local_addresses(),
            packets_received: self.packets_received.load(Ordering::Relaxed),
            known_pistes,
            last_error,
        }
    }

    pub fn is_recently_active(&self) -> bool {
        let last = self.last_heard_epoch_s.load(Ordering::Relaxed);
        last > 0 && now_epoch_secs().saturating_sub(last) < ACTIVE_WINDOW_SECS
    }

    pub fn stop(&self) {
        if let Some(existing) = self.bound.lock().take() {
            existing.stop.store(true, Ordering::Relaxed);
        }
        *self.problem.lock() = None;
    }
}

fn bind_cyrano_socket(port: u16) -> std::io::Result<UdpSocket> {
    let socket = Socket::new(Domain::IPV4, Type::DGRAM, Some(Protocol::UDP))?;
    socket.set_reuse_address(true)?;
    socket.set_read_timeout(Some(Duration::from_secs(2)))?;
    let addr: SocketAddr = ([0, 0, 0, 0], port).into();
    socket.bind(&addr.into())?;
    let udp: UdpSocket = socket.into();
    disable_windows_udp_connreset(&udp);
    Ok(udp)
}

#[cfg(target_os = "windows")]
fn disable_windows_udp_connreset(udp: &UdpSocket) {
    use std::os::windows::io::AsRawSocket;
    use windows_sys::Win32::Networking::WinSock::{SIO_UDP_CONNRESET, WSAIoctl};
    let enable: u32 = 0;
    let mut returned: u32 = 0;
    // SAFETY: Standard WinSock ioctl disabling ICMP port-unreachable errors on UDP recv_from.
    unsafe {
        WSAIoctl(
            udp.as_raw_socket() as usize,
            SIO_UDP_CONNRESET,
            (&raw const enable).cast(),
            std::mem::size_of::<u32>() as u32,
            std::ptr::null_mut(),
            0,
            &raw mut returned,
            std::ptr::null_mut(),
            None,
        );
    }
}

#[cfg(not(target_os = "windows"))]
fn disable_windows_udp_connreset(_udp: &UdpSocket) {}

/// The other addresses of each network this laptop is on, taken as 254 wide.
fn neighbours() -> Vec<IpAddr> {
    local_addresses()
        .iter()
        .filter_map(|address| address.ip.parse::<Ipv4Addr>().ok())
        .flat_map(|own| {
            let [a, b, c, d] = own.octets();
            (1..=254u8)
                .filter(move |&host| host != d)
                .map(move |host| IpAddr::V4(Ipv4Addr::new(a, b, c, host)))
        })
        .collect()
}

/// Cyrano's text is Latin-1: one byte, one character.
fn latin1(bytes: &[u8]) -> String {
    bytes.iter().map(|&byte| char::from(byte)).collect()
}

fn now_epoch_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs()
}

#[tauri::command]
pub async fn cyrano_status(cyrano: State<'_, Arc<CyranoManager>>) -> Result<CyranoStatus, String> {
    let mgr = cyrano.inner().clone();
    tokio::task::spawn_blocking(move || mgr.status())
        .await
        .map_err(|err| format!("Cyrano status task failed: {err}"))
}

#[tauri::command]
pub fn cyrano_send(
    cyrano: State<'_, Arc<CyranoManager>>,
    piste: String,
    text: String,
) -> Result<(), String> {
    cyrano.send(&piste, &text)
}

#[tauri::command]
pub async fn cyrano_retry_bind(
    app: AppHandle,
    cyrano: State<'_, Arc<CyranoManager>>,
    wakelock: State<'_, Arc<WakeLockManager>>,
) -> Result<CyranoStatus, String> {
    let mgr = cyrano.inner().clone();
    let wl = wakelock.inner().clone();
    tokio::task::spawn_blocking(move || {
        let _ = mgr.start(app, wl);
        mgr.status()
    })
    .await
    .map_err(|err| format!("Cyrano retry task failed: {err}"))
}

#[tauri::command]
pub async fn cyrano_start(
    app: AppHandle,
    cyrano: State<'_, Arc<CyranoManager>>,
    wakelock: State<'_, Arc<WakeLockManager>>,
    port: Option<u16>,
) -> Result<CyranoStatus, String> {
    let mgr = cyrano.inner().clone();
    let wl = wakelock.inner().clone();
    let target = port.filter(|&p| p > 0).unwrap_or(CYRANO_PORT);
    tokio::task::spawn_blocking(move || {
        let _ = mgr.start_on_port(app, wl, target);
        mgr.status()
    })
    .await
    .map_err(|err| format!("Cyrano start task failed: {err}"))
}

#[tauri::command]
pub async fn cyrano_stop(cyrano: State<'_, Arc<CyranoManager>>) -> Result<CyranoStatus, String> {
    let mgr = cyrano.inner().clone();
    tokio::task::spawn_blocking(move || {
        mgr.stop();
        mgr.status()
    })
    .await
    .map_err(|err| format!("Cyrano stop task failed: {err}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn binds_udp_socket_with_reuse_addr_and_timeout() {
        let sock = bind_cyrano_socket(0).unwrap();
        assert!(sock.local_addr().unwrap().port() > 0);
        assert_eq!(sock.read_timeout().unwrap(), Some(Duration::from_secs(2)));
    }

    #[test]
    fn stop_clears_bound_state_and_problem() {
        let mgr = CyranoManager::new();
        *mgr.problem.lock() = Some("in use".to_string());
        mgr.stop();
        let st = mgr.status();
        assert!(!st.listening);
        assert!(st.problem.is_none());
        assert_eq!(st.port, CYRANO_PORT);
    }
}
