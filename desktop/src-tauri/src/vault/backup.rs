// Portable `.fency` backup archives, tiered snapshot retention, and non-blocking USB / folder mirroring.
// Uses pure-Rust gzip (`flate2` with `rust_backend`) and deterministic SHA-256 matching `@fency/rules/backup`.

use flate2::Compression;
use flate2::read::GzDecoder;
use flate2::write::GzEncoder;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::collections::HashSet;
use std::fs;
use std::io::{self, Read, Write};
use std::path::{Path, PathBuf};

use crate::time::now_iso;
use crate::vault::io::{canonical_json, sha256_hex, write_bytes_atomic, write_bytes_atomic_private};
use crate::vault::store::Entry;

pub const FENCY_BACKUP_FORMAT: &str = "fency-backup";
pub const FENCY_BACKUP_VERSION: u32 = 1;
/// Maximum uncompressed size of an imported `.fency` archive (128 MiB) to block gzip bombs.
pub const MAX_ARCHIVE_UNCOMPRESSED_BYTES: u64 = 128 * 1024 * 1024;
const MAX_AUTO_SNAPSHOTS: usize = 24;
const MAX_HOURLY_SNAPSHOTS: usize = 10;

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FencyBackupMeta {
    pub competition: Value,
    #[serde(default)]
    pub events: Vec<Value>,
    #[serde(default)]
    pub organisers: Vec<Value>,
    #[serde(default)]
    pub referees: Vec<Value>,
    #[serde(default)]
    pub screens: Vec<Value>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FencyBackupArchive {
    pub format: String,
    pub version: u32,
    pub created_at: String,
    pub reason: String,
    pub app_version: String,
    pub competition_id: String,
    pub entry_count: usize,
    pub meta: FencyBackupMeta,
    pub entries: Vec<Entry>,
    pub sha256: String,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SnapshotInfo {
    pub filename: String,
    pub created_at: String,
    pub reason: String,
    pub entry_count: usize,
    pub bytes: u64,
    pub milestone: bool,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MirrorHealth {
    pub configured: bool,
    pub path: Option<String>,
    pub ok: bool,
    pub error: Option<String>,
    pub last_mirrored_at: Option<String>,
}

pub fn is_milestone_reason(reason: &str) -> bool {
    reason != "auto"
}

fn archive_payload_value(archive: &FencyBackupArchive) -> Value {
    json!({
        "format": archive.format,
        "version": archive.version,
        "createdAt": archive.created_at,
        "reason": archive.reason,
        "appVersion": archive.app_version,
        "competitionId": archive.competition_id,
        "entryCount": archive.entry_count,
        "meta": archive.meta,
        "entries": archive.entries,
    })
}

pub fn build_archive(
    competition_id: &str,
    meta: FencyBackupMeta,
    entries: Vec<Entry>,
    reason: &str,
) -> FencyBackupArchive {
    let mut archive = FencyBackupArchive {
        format: FENCY_BACKUP_FORMAT.to_string(),
        version: FENCY_BACKUP_VERSION,
        created_at: now_iso(),
        reason: sanitize_reason(reason),
        app_version: crate::diag::app_version().to_string(),
        competition_id: competition_id.to_string(),
        entry_count: entries.len(),
        meta,
        entries,
        sha256: String::new(),
    };
    let canonical = canonical_json(&archive_payload_value(&archive));
    archive.sha256 = sha256_hex(canonical.as_bytes());
    archive
}

pub fn verify_archive(archive: &FencyBackupArchive) -> Result<(), String> {
    if archive.format != FENCY_BACKUP_FORMAT {
        return Err("Not a fency.events backup file".into());
    }
    if archive.version != FENCY_BACKUP_VERSION {
        return Err(format!("Unsupported backup version: {}", archive.version));
    }
    if archive.competition_id.is_empty() {
        return Err("Backup is missing competition ID".into());
    }
    if archive.entry_count != archive.entries.len() {
        return Err("Backup entry count does not match contents".into());
    }
    let expected = sha256_hex(canonical_json(&archive_payload_value(archive)).as_bytes());
    if expected != archive.sha256 {
        return Err("Backup checksum mismatch (file may be corrupted or modified)".into());
    }
    Ok(())
}

/// Encodes a verified archive as gzipped JSON bytes (`.fency`).
pub fn encode_archive_gz(archive: &FencyBackupArchive) -> io::Result<Vec<u8>> {
    let json_bytes = serde_json::to_vec(archive)
        .map_err(|err| io::Error::new(io::ErrorKind::InvalidData, err))?;
    let mut encoder = GzEncoder::new(Vec::new(), Compression::default());
    encoder.write_all(&json_bytes)?;
    encoder.finish()
}

/// Decodes either gzipped `.fency` bytes OR plain JSON `.fency` bytes, and verifies SHA-256.
pub fn decode_and_verify_archive_bytes(bytes: &[u8]) -> Result<FencyBackupArchive, String> {
    let raw_json = if bytes.len() >= 2 && bytes[0] == 0x1f && bytes[1] == 0x8b {
        let mut decoder = GzDecoder::new(bytes).take(MAX_ARCHIVE_UNCOMPRESSED_BYTES + 1);
        let mut out = Vec::new();
        decoder
            .read_to_end(&mut out)
            .map_err(|err| format!("Could not decompress backup file: {err}"))?;
        if (out.len() as u64) > MAX_ARCHIVE_UNCOMPRESSED_BYTES {
            return Err("Backup file exceeds maximum supported size".into());
        }
        out
    } else {
        if (bytes.len() as u64) > MAX_ARCHIVE_UNCOMPRESSED_BYTES {
            return Err("Backup file exceeds maximum supported size".into());
        }
        bytes.to_vec()
    };
    let archive: FencyBackupArchive = serde_json::from_slice(&raw_json)
        .map_err(|err| format!("Backup file is not valid JSON: {err}"))?;
    verify_archive(&archive)?;
    Ok(archive)
}

pub fn sanitize_reason(reason: &str) -> String {
    let clean: String = reason
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '-' || c == '_' {
                c.to_ascii_lowercase()
            } else {
                '-'
            }
        })
        .take(40)
        .collect();
    if clean.is_empty() {
        "manual".to_string()
    } else {
        clean
    }
}

pub fn sanitize_slug(name: &str, fallback_id: &str) -> String {
    let mut out = String::new();
    let mut prev_dash = false;
    for c in name.chars() {
        if c.is_ascii_alphanumeric() {
            out.push(c.to_ascii_lowercase());
            prev_dash = false;
        } else if !prev_dash && !out.is_empty() {
            out.push('-');
            prev_dash = true;
        }
        if out.len() >= 48 {
            break;
        }
    }
    let trimmed = out.trim_matches('-').to_string();
    if trimmed.is_empty() {
        fallback_id.chars().take(12).collect()
    } else {
        trimmed
    }
}

const SNAPSHOT_INDEX_FILE: &str = "index.json";

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SnapshotIndexEntry {
    info: SnapshotInfo,
    #[serde(default)]
    modified_secs: u64,
}

fn file_modified_secs(meta: &fs::Metadata) -> u64 {
    meta.modified()
        .ok()
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

fn load_snapshot_index(
    snapshots_dir: &Path,
) -> std::collections::HashMap<String, SnapshotIndexEntry> {
    let path = snapshots_dir.join(SNAPSHOT_INDEX_FILE);
    fs::read(&path)
        .ok()
        .and_then(|bytes| serde_json::from_slice(&bytes).ok())
        .unwrap_or_default()
}

fn save_snapshot_index(
    snapshots_dir: &Path,
    index: &std::collections::HashMap<String, SnapshotIndexEntry>,
) {
    if let Ok(bytes) = serde_json::to_vec(index) {
        let _ = write_bytes_atomic_private(&snapshots_dir.join(SNAPSHOT_INDEX_FILE), &bytes, false);
    }
}

fn unique_snapshot_filename(snapshots_dir: &Path, stamp: &str, reason: &str) -> String {
    let clean_reason = sanitize_reason(reason);
    let base = format!("{stamp}-{clean_reason}.fency");
    if !snapshots_dir.join(&base).exists() {
        return base;
    }
    for n in 1u32..1000 {
        let candidate = format!("{stamp}-{clean_reason}-{n}.fency");
        if !snapshots_dir.join(&candidate).exists() {
            return candidate;
        }
    }
    base
}

/// Writes a gzipped `.fency` snapshot to `snapshots_dir`, prunes old auto snapshots with tiered
/// retention (preserving all milestones), updates `index.json`, and returns its `SnapshotInfo`.
pub fn write_snapshot(
    snapshots_dir: &Path,
    archive: &FencyBackupArchive,
) -> io::Result<(SnapshotInfo, Vec<u8>)> {
    fs::create_dir_all(snapshots_dir)?;
    let gz = encode_archive_gz(archive)?;
    let stamp = archive.created_at.replace(':', "-");
    let filename = unique_snapshot_filename(snapshots_dir, &stamp, &archive.reason);
    let dest = snapshots_dir.join(&filename);
    write_bytes_atomic_private(&dest, &gz, false)?;
    let modified_secs = fs::metadata(&dest)
        .map(|m| file_modified_secs(&m))
        .unwrap_or(0);
    let info = SnapshotInfo {
        filename: filename.clone(),
        created_at: archive.created_at.clone(),
        reason: archive.reason.clone(),
        entry_count: archive.entry_count,
        bytes: gz.len() as u64,
        milestone: is_milestone_reason(&archive.reason),
    };
    let mut index = load_snapshot_index(snapshots_dir);
    index.insert(
        filename,
        SnapshotIndexEntry {
            info: info.clone(),
            modified_secs,
        },
    );
    let removed = prune_snapshots(snapshots_dir);
    for name in removed {
        index.remove(&name);
    }
    save_snapshot_index(snapshots_dir, &index);
    Ok((info, gz))
}

/// Lists all `.fency` snapshots in `snapshots_dir`, newest first.
/// Uses `snapshots/index.json` (keyed by filename + byte length + mtime) so listing is O(1) per
/// snapshot without gunzipping or re-hashing every archive on disk; corrupt unindexed files are
/// skipped rather than cached as empty, and full SHA-256 verification runs on restore/import.
pub fn list_snapshots(snapshots_dir: &Path) -> Vec<SnapshotInfo> {
    let Ok(read_dir) = fs::read_dir(snapshots_dir) else {
        return Vec::new();
    };
    let mut index = load_snapshot_index(snapshots_dir);
    let mut index_dirty = false;
    let mut on_disk = HashSet::new();
    let mut items = Vec::new();
    for entry in read_dir.flatten() {
        let path = entry.path();
        if path.extension().and_then(|e| e.to_str()) != Some("fency") {
            continue;
        }
        let Some(filename) = path.file_name().and_then(|n| n.to_str()).map(str::to_string) else {
            continue;
        };
        let meta = entry.metadata().ok();
        let bytes = meta.as_ref().map(|m| m.len()).unwrap_or(0);
        let modified_secs = meta.as_ref().map(file_modified_secs).unwrap_or(0);
        on_disk.insert(filename.clone());
        if let Some(cached) = index.get(&filename)
            && cached.info.bytes == bytes
            && cached.modified_secs == modified_secs
        {
            items.push(cached.info.clone());
            continue;
        }
        // Unindexed legacy snapshot or changed size/mtime: verify once before caching in index.json.
        let Ok(raw) = fs::read(&path) else {
            continue;
        };
        let Ok(decoded) = decode_and_verify_archive_bytes(&raw) else {
            // Skip unreadable/corrupt unindexed archive instead of caching entry_count: 0.
            continue;
        };
        let (fallback_at, fallback_reason) = parse_snapshot_filename(&filename);
        let reason = if decoded.reason.is_empty() {
            fallback_reason
        } else {
            decoded.reason
        };
        let created_at = if decoded.created_at.is_empty() {
            fallback_at
        } else {
            decoded.created_at
        };
        let info = SnapshotInfo {
            milestone: is_milestone_reason(&reason),
            filename: filename.clone(),
            created_at,
            reason,
            entry_count: decoded.entry_count,
            bytes,
        };
        index.insert(
            filename,
            SnapshotIndexEntry {
                info: info.clone(),
                modified_secs,
            },
        );
        index_dirty = true;
        items.push(info);
    }
    let prev_len = index.len();
    index.retain(|name, _| on_disk.contains(name));
    if index.len() != prev_len {
        index_dirty = true;
    }
    if index_dirty {
        save_snapshot_index(snapshots_dir, &index);
    }
    items.sort_by(|a, b| b.filename.cmp(&a.filename));
    items
}

fn parse_snapshot_filename(filename: &str) -> (String, String) {
    let stem = filename.strip_suffix(".fency").unwrap_or(filename);
    if let Some((ts, reason)) = stem.split_once("Z-") {
        // Restore ISO colons inside time part (`YYYY-MM-DDTHH-MM-SS` -> `YYYY-MM-DDTHH:MM:SSZ`).
        let restored = if let Some((date, time)) = ts.split_once('T') {
            format!("{date}T{}Z", time.replace('-', ":"))
        } else {
            format!("{ts}Z")
        };
        return (restored, reason.to_string());
    }
    (stem.to_string(), "manual".to_string())
}

/// Tiered retention: keeps ALL milestone snapshots, the newest 24 `auto` snapshots, and up to
/// 10 distinct hourly `auto` buckets beyond those 24. Returns filenames deleted from disk.
fn prune_snapshots(snapshots_dir: &Path) -> Vec<String> {
    let Ok(read_dir) = fs::read_dir(snapshots_dir) else {
        return Vec::new();
    };
    let mut autos: Vec<(String, PathBuf)> = Vec::new();
    for entry in read_dir.flatten() {
        let path = entry.path();
        if path.extension().and_then(|e| e.to_str()) != Some("fency") {
            continue;
        }
        let Some(name) = path.file_name().and_then(|n| n.to_str()).map(str::to_string) else {
            continue;
        };
        let (_, reason) = parse_snapshot_filename(&name);
        if !is_milestone_reason(&reason) {
            autos.push((name, path));
        }
    }
    // Newest first.
    autos.sort_by(|a, b| b.0.cmp(&a.0));
    let mut hourly_buckets: HashSet<String> = HashSet::new();
    let mut removed = Vec::new();
    for (idx, (name, path)) in autos.into_iter().enumerate() {
        if idx < MAX_AUTO_SNAPSHOTS {
            continue;
        }
        // Hour key: `YYYY-MM-DDTHH` (first 13 chars).
        let hour_key: String = name.chars().take(13).collect();
        if hourly_buckets.len() < MAX_HOURLY_SNAPSHOTS && hourly_buckets.insert(hour_key) {
            continue;
        }
        if fs::remove_file(&path).is_ok() {
            removed.push(name);
        }
    }
    removed
}

/// Mirrors a compressed `.fency` snapshot atomically to `<mirror_dir>/<comp-slug>/latest.fency`
/// and `<mirror_dir>/<comp-slug>/snapshots/<filename>`. Never panics; reports MirrorHealth.
pub fn mirror_snapshot_bytes(
    mirror_dir: &Path,
    competition_name: &str,
    competition_id: &str,
    filename: &str,
    gz_bytes: &[u8],
) -> MirrorHealth {
    let path_str = mirror_dir.to_string_lossy().into_owned();
    if !mirror_dir.exists() {
        return MirrorHealth {
            configured: true,
            path: Some(path_str),
            ok: false,
            error: Some("Backup folder or USB drive is not connected".into()),
            last_mirrored_at: None,
        };
    }

    let slug = sanitize_slug(competition_name, competition_id);
    let comp_dir = mirror_dir.join(&slug);
    let snap_dir = comp_dir.join("snapshots");

    let write_res = (|| -> io::Result<()> {
        fs::create_dir_all(&snap_dir)?;
        write_bytes_atomic(&comp_dir.join("latest.fency"), gz_bytes, false)?;
        write_bytes_atomic(&snap_dir.join(filename), gz_bytes, false)?;
        prune_snapshots(&snap_dir);
        Ok(())
    })();

    match write_res {
        Ok(()) => MirrorHealth {
            configured: true,
            path: Some(path_str),
            ok: true,
            error: None,
            last_mirrored_at: Some(now_iso()),
        },
        Err(err) => MirrorHealth {
            configured: true,
            path: Some(path_str),
            ok: false,
            error: Some(format!("Could not write to backup folder: {err}")),
            last_mirrored_at: None,
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn archive_round_trip_gzip_and_plain_and_tamper_rejection() {
        let meta = FencyBackupMeta {
            competition: json!({ "id": "comp-1", "name": "London Open" }),
            events: vec![json!({ "id": "ev-1", "weapon": "foil" })],
            ..Default::default()
        };
        let entries = vec![Entry {
            id: "acc.d1/000001".into(),
            key: "event/ev-1/fencer/f1".into(),
            value: json!({ "given": "Alice", "family": "Smith" }),
            replaces: vec![],
            at: "2026-12-06T09:00:00Z".into(),
        }];

        let archive = build_archive("comp-1", meta, entries, "pre-pool-draw");
        verify_archive(&archive).unwrap();

        // Gzipped round-trip.
        let gz = encode_archive_gz(&archive).unwrap();
        let decoded_gz = decode_and_verify_archive_bytes(&gz).unwrap();
        assert_eq!(decoded_gz.entry_count, 1);
        assert_eq!(decoded_gz.sha256, archive.sha256);

        // Plain JSON round-trip (web export compatibility).
        let plain = serde_json::to_vec(&archive).unwrap();
        let decoded_plain = decode_and_verify_archive_bytes(&plain).unwrap();
        assert_eq!(decoded_plain.competition_id, "comp-1");

        // Tamper detection.
        let mut bad = archive.clone();
        bad.entries[0].value = json!({ "given": "Mallory" });
        let bad_bytes = serde_json::to_vec(&bad).unwrap();
        assert!(decode_and_verify_archive_bytes(&bad_bytes).is_err());
    }

    #[test]
    fn mirror_reports_degraded_when_disconnected_and_recovers_when_available() {
        let missing = PathBuf::from("/nonexistent-fency-usb-drive-test-12345");
        let bad_health = mirror_snapshot_bytes(&missing, "London Open", "c1", "a.fency", b"data");
        assert!(!bad_health.ok);
        assert!(bad_health.error.is_some());

        let usb = tempdir().unwrap();
        let ok_health = mirror_snapshot_bytes(usb.path(), "London Open", "c1", "a.fency", b"data");
        assert!(ok_health.ok);
        assert!(usb.path().join("london-open/latest.fency").exists());
        assert!(usb.path().join("london-open/snapshots/a.fency").exists());
    }

    #[test]
    fn sha256_matches_typescript_backup_archive_vector_byte_for_byte() {
        let mut archive = FencyBackupArchive {
            format: FENCY_BACKUP_FORMAT.into(),
            version: FENCY_BACKUP_VERSION,
            created_at: "2026-12-06T09:00:00Z".into(),
            reason: "pre-pool-draw".into(),
            app_version: "0.1.0".into(),
            competition_id: "comp-1".into(),
            entry_count: 1,
            meta: FencyBackupMeta {
                competition: json!({ "id": "comp-1", "name": "London Open" }),
                events: vec![json!({ "id": "ev-1", "weapon": "foil" })],
                ..Default::default()
            },
            entries: vec![Entry {
                id: "acc.d1/000001".into(),
                key: "event/ev-1/fencer/f1".into(),
                value: json!({ "given": "Alice", "family": "Smith" }),
                replaces: vec![],
                at: "2026-12-06T09:00:00Z".into(),
            }],
            sha256: String::new(),
        };
        archive.sha256 = sha256_hex(canonical_json(&archive_payload_value(&archive)).as_bytes());
        assert_eq!(
            archive.sha256,
            "d894c28f3c321ed67091427ba4f561c40de1329cf16d4eeda0f1a8692e88e9e8"
        );
        verify_archive(&archive).unwrap();
    }

    #[test]
    fn rejects_gzip_decompression_bomb() {
        let mut encoder = GzEncoder::new(Vec::new(), Compression::fast());
        let chunk = vec![b'0'; 1024 * 1024]; // 1 MiB of zeros compresses to ~1 KiB
        for _ in 0..129 {
            encoder.write_all(&chunk).unwrap();
        }
        let gz = encoder.finish().unwrap();
        assert!(gz.len() < 1024 * 1024);
        let err = decode_and_verify_archive_bytes(&gz).unwrap_err();
        assert!(err.contains("exceeds maximum supported size"), "got: {err}");
    }

    #[test]
    fn list_snapshots_uses_index_cache_and_handles_legacy_unindexed_files() {
        let dir = tempdir().unwrap();
        let snap_dir = dir.path().join("snapshots");

        let a1 = build_archive(
            "comp-1",
            FencyBackupMeta::default(),
            vec![Entry {
                id: "acc.d1/000001".into(),
                key: "event/ev-1/fencer/f1".into(),
                value: json!({ "given": "Alice" }),
                replaces: vec![],
                at: "2026-12-06T09:00:00Z".into(),
            }],
            "pre-pool-draw",
        );
        let (info1, _gz1) = write_snapshot(&snap_dir, &a1).unwrap();
        assert!(snap_dir.join(SNAPSHOT_INDEX_FILE).exists());

        // First list should return cached info.
        let listed = list_snapshots(&snap_dir);
        assert_eq!(listed.len(), 1);
        assert_eq!(listed[0].filename, info1.filename);
        assert_eq!(listed[0].entry_count, 1);
        assert!(listed[0].milestone);

        // Corrupt the .fency payload in-place with the exact same byte length; list_snapshots
        // must serve from index.json without gunzipping/re-hashing.
        let original = fs::metadata(snap_dir.join(&info1.filename)).unwrap();
        fs::write(
            snap_dir.join(&info1.filename),
            vec![b'X'; original.len() as usize],
        )
        .unwrap();
        // The index goes by size and modified second: a write that crosses a second is a new file.
        fs::File::options()
            .write(true)
            .open(snap_dir.join(&info1.filename))
            .unwrap()
            .set_modified(original.modified().unwrap())
            .unwrap();
        let cached_list = list_snapshots(&snap_dir);
        assert_eq!(cached_list.len(), 1);
        assert_eq!(cached_list[0].entry_count, 1);

        // Delete index.json and drop a valid unindexed legacy archive; list_snapshots should
        // decode once and rebuild index.json.
        fs::remove_file(snap_dir.join(SNAPSHOT_INDEX_FILE)).unwrap();
        fs::remove_file(snap_dir.join(&info1.filename)).unwrap();
        let a2 = build_archive(
            "comp-1",
            FencyBackupMeta::default(),
            vec![
                Entry {
                    id: "acc.d1/000001".into(),
                    key: "k1".into(),
                    value: json!(1),
                    replaces: vec![],
                    at: "2026-12-06T10:00:00Z".into(),
                },
                Entry {
                    id: "acc.d1/000002".into(),
                    key: "k2".into(),
                    value: json!(2),
                    replaces: vec![],
                    at: "2026-12-06T10:00:01Z".into(),
                },
            ],
            "auto",
        );
        let gz2 = encode_archive_gz(&a2).unwrap();
        let legacy_name = "2026-12-06T10-00-00Z-auto.fency";
        fs::write(snap_dir.join(legacy_name), &gz2).unwrap();

        let rebuilt = list_snapshots(&snap_dir);
        assert_eq!(rebuilt.len(), 1);
        assert_eq!(rebuilt[0].filename, legacy_name);
        assert_eq!(rebuilt[0].entry_count, 2);
        assert!(!rebuilt[0].milestone);
        assert!(snap_dir.join(SNAPSHOT_INDEX_FILE).exists());
    }
}
