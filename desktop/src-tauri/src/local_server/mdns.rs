// Optional mDNS / Bonjour advertisement (`fency.local`) so LAN devices on supporting OSes
// can also reach the local server by friendly hostname. Always paired with raw IPv4 in QR codes.

use mdns_sd::{IfKind, ServiceDaemon, ServiceInfo};

pub struct MdnsHandle {
    daemon: ServiceDaemon,
    fullname: String,
    pub hostname: String,
}

impl MdnsHandle {
    /// Best-effort registration of `_http._tcp.local.` at `fency.local:<port>`.
    pub fn advertise(port: u16, tournament_name: &str) -> Option<Self> {
        let daemon = ServiceDaemon::new().ok()?;
        let _ = daemon.disable_interface(IfKind::IPv6);
        let hostname = "fency.local.";
        let instance = "fency";
        let props = [
            ("app", "fency.events"),
            ("tournament", tournament_name),
            ("competition", tournament_name),
        ];
        let info = ServiceInfo::new(
            "_http._tcp.local.",
            instance,
            hostname,
            "",
            port,
            &props[..],
        )
        .ok()?
        .enable_addr_auto();
        let fullname = info.get_fullname().to_string();
        daemon.register(info).ok()?;
        Some(Self {
            daemon,
            fullname,
            hostname: "fency.local".to_string(),
        })
    }

    pub fn shutdown(self) {
        let _ = self.daemon.unregister(&self.fullname);
        let _ = self.daemon.shutdown();
    }
}
