// Local network interface discovery shared between the Cyrano UDP listener and the local server (fency.local).
// Filters out virtual interfaces (VPNs, VMs, loopback) and puts wired Ethernet before Wi-Fi.

#[cfg(target_os = "macos")]
use std::collections::HashMap;

#[derive(Clone, Debug, PartialEq, Eq, serde::Serialize)]
pub struct Address {
    /// "cable" or "wifi": a virtual one (a VPN, a virtual machine's) isn't the venue network.
    pub kind: &'static str,
    pub network: String,
    pub ip: String,
}

/// macOS's names for its network hardware, by device: "en0" is "Wi-Fi", "en5" "USB 10/100/1000 LAN".
#[cfg(target_os = "macos")]
fn ports() -> HashMap<String, String> {
    let listed = std::process::Command::new("networksetup")
        .arg("-listallhardwareports")
        .output()
        .map(|done| String::from_utf8_lossy(&done.stdout).into_owned())
        .unwrap_or_default();
    let mut ports = HashMap::new();
    let mut port = String::new();
    for line in listed.lines() {
        if let Some(name) = line.strip_prefix("Hardware Port: ") {
            port = name.to_string();
        } else if let Some(device) = line.strip_prefix("Device: ") {
            ports.insert(device.to_string(), port.clone());
        }
    }
    ports
}

/// Whether a network is by cable or wifi, from its hardware's name; None for a virtual one.
pub fn kind(name: &str) -> Option<&'static str> {
    let name = name.to_lowercase();
    let virtual_ = [
        "bridge",
        "bluetooth",
        "iphone",
        "vethernet",
        "virtual",
        "vmware",
        "loopback",
        "vpn",
        "tailscale",
        "zerotier",
        "hyper-v",
        "docker",
        "br-",
        "veth",
    ];
    if virtual_.iter().any(|word| name.contains(word)) {
        None
    } else if ["wi-fi", "wifi", "wireless", "wlan", "airport", "wlp"]
        .iter()
        .any(|word| name.contains(word))
    {
        Some("wifi")
    } else if ["ethernet", "lan", "usb", "eth", "enp", "eno"]
        .iter()
        .any(|word| name.contains(word))
    {
        Some("cable")
    } else {
        None
    }
}

/// Cheap sorted snapshot of non-loopback IPv4 `(interface_name, ip)` pairs using only
/// `if_addrs::get_if_addrs()` (never spawns macOS `networksetup`). Used by the 10s hot-plug
/// watcher to skip expensive hardware-port lookups when nothing changed.
pub fn raw_ipv4_snapshot() -> Vec<(String, String)> {
    let mut snap: Vec<(String, String)> = if_addrs::get_if_addrs()
        .unwrap_or_default()
        .into_iter()
        .filter(|interface| !interface.is_loopback() && interface.ip().is_ipv4())
        .map(|interface| {
            let ip = interface.ip().to_string();
            (interface.name, ip)
        })
        .collect();
    snap.sort();
    snap
}

/// Non-loopback IPv4 addresses on physical interfaces, wired Ethernet first.
pub fn local_addresses() -> Vec<Address> {
    #[cfg(target_os = "macos")]
    let ports = ports();
    #[cfg(target_os = "macos")]
    let named = |device: &str| ports.get(device).cloned().unwrap_or_default();
    #[cfg(not(target_os = "macos"))]
    let named = |device: &str| device.to_string();

    let mut addresses: Vec<Address> = if_addrs::get_if_addrs()
        .unwrap_or_default()
        .into_iter()
        .filter(|interface| !interface.is_loopback() && interface.ip().is_ipv4())
        .filter_map(|interface| {
            let network = named(&interface.name);
            kind(&network).map(|kind| Address {
                kind,
                ip: interface.ip().to_string(),
                network,
            })
        })
        .collect();
    addresses.sort_by_key(|address| {
        (
            address.kind != "cable",
            address.network.clone(),
            address.ip.clone(),
        )
    });
    addresses
}

#[cfg(test)]
mod tests {
    use super::kind;

    #[test]
    fn networks_are_told_by_their_hardware() {
        for (name, expected) in [
            ("Wi-Fi", Some("wifi")),
            ("USB 10/100/1000 LAN", Some("cable")),
            ("Thunderbolt Ethernet Slot 1", Some("cable")),
            ("Ethernet 2", Some("cable")),
            ("Thunderbolt Bridge", None),
            ("vEthernet (WSL)", None),
            ("docker0", None),
            ("", None),
        ] {
            assert_eq!(kind(name), expected, "{name}");
        }
    }
}
