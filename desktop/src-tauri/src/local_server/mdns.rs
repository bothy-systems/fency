// Optional mDNS / Bonjour advertisement (`fency.local`) so LAN devices on supporting OSes
// can also reach the local server by friendly hostname. Always paired with raw IPv4 in QR codes.

use mdns_sd::{IfKind, ServiceDaemon, ServiceInfo};

pub struct MdnsHandle {
    daemon: ServiceDaemon,
    fullname: String,
    pub hostname: String,
}

/// Truncates a string to at most `max_bytes` UTF-8 bytes on a valid char boundary so individual
/// RFC 6763 §6.1 TXT `key=value` entries stay strictly below the 255-byte limit even for CJK names.
fn truncate_utf8(s: &str, max_bytes: usize) -> &str {
    if s.len() <= max_bytes {
        return s;
    }
    let mut end = max_bytes;
    while end > 0 && !s.is_char_boundary(end) {
        end -= 1;
    }
    &s[..end]
}

impl MdnsHandle {
    /// Best-effort registration of `_http._tcp.local.` at `fency.local:<port>`.
    pub fn advertise(port: u16, tournament_name: &str) -> Option<Self> {
        let daemon = ServiceDaemon::new().ok()?;
        let _ = daemon.disable_interface(IfKind::IPv6);
        let hostname = "fency.local.";
        let instance = "fency";
        let safe_name = truncate_utf8(tournament_name, 200);
        let props = [
            ("app", "fency.events"),
            ("tournament", safe_name),
            ("competition", safe_name),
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

#[cfg(test)]
mod tests {
    use super::truncate_utf8;

    #[test]
    fn truncates_multibyte_txt_values_on_utf8_boundaries() {
        let cjk = "全日本フェンシング選手権大会".repeat(10); // 130 chars, 390 bytes
        let out = truncate_utf8(&cjk, 200);
        assert!(out.len() <= 200);
        assert!(out.len() >= 198);
        assert_eq!(truncate_utf8("London Open", 200), "London Open");
    }
}
