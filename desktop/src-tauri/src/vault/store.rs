// Crash-safe, pure-Rust persistence for every competition in the Vault (shared by normal
// desktop mode and the embedded local server `fency.local`):
// - `log.ndjson`: CRC32-framed append-only CRDT entries (1-based line position == Postgres log position)
// - `meta.json` (+ `.bak`): atomic snapshot of competition, events, referees, screens, permissions, pending ops
// - `sessions.json` (+ `.bak`): atomic snapshot of LAN join codes & connected peer sessions
// - `sync.json` (+ `.bak`): persisted cloud sync cursor, uploaded entry IDs, and dead-letter meta ops

use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{HashMap, HashSet};
use std::fs;
use std::io;
use std::path::PathBuf;

use crate::local_server::auth::{LogTeamInfo, SessionStore, current_teams_in_log};
use crate::time::now_iso;
use crate::vault::backup::{FencyBackupArchive, FencyBackupMeta, SnapshotInfo, build_archive, list_snapshots, write_snapshot};
use crate::vault::io::{
    RepairReport, append_ndjson_crc, load_json_with_fallback, load_ndjson_crc,
    rewrite_ndjson_crc_atomic, write_json_atomic,
};

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Entry {
    pub id: String,
    pub key: String,
    pub value: Value,
    pub replaces: Vec<String>,
    pub at: String,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
pub struct RefereeAllowlist {
    #[serde(default)]
    pub exact: Vec<String>,
    #[serde(default)]
    pub prefixes: Vec<String>,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
pub struct CaptainAllowlist {
    #[serde(default)]
    pub exact: Vec<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PendingMetaOp {
    pub id: String,
    pub kind: String,
    pub payload: Value,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeadLetterMetaOp {
    pub op: PendingMetaOp,
    pub reason: String,
    pub failed_at: String,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncCursorState {
    #[serde(default)]
    pub cloud_read: usize,
    #[serde(default)]
    pub uploaded_ids: Vec<String>,
    #[serde(default)]
    pub dead_letter_meta_ops: Vec<DeadLetterMetaOp>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalServerMeta {
    #[serde(default = "default_version")]
    pub version: u32,
    #[serde(default = "default_meta_version")]
    pub meta_version: u64,
    pub competition_id: String,
    #[serde(default)]
    pub host_account: String,
    #[serde(default)]
    pub competition: Value,
    #[serde(default)]
    pub events: Vec<Value>,
    #[serde(default)]
    pub organisers: Vec<Value>,
    #[serde(default)]
    pub referees: Vec<Value>,
    #[serde(default)]
    pub payments: Value,
    #[serde(default)]
    pub screens: Vec<Value>,
    #[serde(default)]
    pub referee_permissions: HashMap<String, RefereeAllowlist>,
    #[serde(default)]
    pub captain_permissions: HashMap<String, CaptainAllowlist>,
    #[serde(default)]
    pub pending_meta_ops: Vec<PendingMetaOp>,
}

fn default_version() -> u32 {
    1
}

fn default_meta_version() -> u64 {
    1
}

impl LocalServerMeta {
    pub fn empty(competition_id: &str) -> Self {
        Self {
            version: 1,
            meta_version: 1,
            competition_id: competition_id.to_string(),
            host_account: String::new(),
            competition: serde_json::json!({ "id": competition_id }),
            events: Vec::new(),
            organisers: Vec::new(),
            referees: Vec::new(),
            payments: Value::Null,
            screens: Vec::new(),
            referee_permissions: HashMap::new(),
            captain_permissions: HashMap::new(),
            pending_meta_ops: Vec::new(),
        }
    }

    pub fn competition_name(&self) -> String {
        self.competition
            .get("name")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_string()
    }

    pub fn event_ids(&self) -> Vec<String> {
        self.events
            .iter()
            .filter_map(|event| event.get("id").and_then(Value::as_str).map(str::to_string))
            .collect()
    }

    pub fn to_backup_meta(&self) -> FencyBackupMeta {
        FencyBackupMeta {
            competition: self.competition.clone(),
            events: self.events.clone(),
            organisers: self.organisers.clone(),
            referees: self.referees.clone(),
            screens: self.screens.clone(),
        }
    }
}

pub struct LocalServerStore {
    dir: PathBuf,
    entries: Vec<Entry>,
    seen: HashSet<String>,
    cached_teams: HashMap<String, Vec<LogTeamInfo>>,
    pub meta: LocalServerMeta,
    pub sessions: SessionStore,
    pub sync_state: SyncCursorState,
    pub repair_report: RepairReport,
    dirty_since_snapshot: bool,
    last_snapshot_at: Option<String>,
}

impl LocalServerStore {
    /// Opens (or initializes) a competition directory on disk using crash-proof CRC32 journal
    /// loading, `.bak` fallback recovery, and optional initial metadata / entries merge.
    #[cfg(test)]
    pub fn open(
        dir: PathBuf,
        initial_meta: LocalServerMeta,
        initial_entries: Vec<Entry>,
    ) -> io::Result<Self> {
        fs::create_dir_all(&dir)?;
        let quarantine_dir = dir.join("quarantine");

        let log_path = dir.join("log.ndjson");
        let (entries, seen, mut repair_report) = load_ndjson_crc(&log_path, &quarantine_dir)?;

        let meta_path = dir.join("meta.json");
        let (loaded_meta, meta_recovered) =
            load_json_with_fallback::<LocalServerMeta>(&meta_path, &quarantine_dir);
        if meta_recovered {
            repair_report.recovered_from_backup = true;
        }
        let meta = match loaded_meta {
            Some(mut existing) => {
                merge_meta_into(&mut existing, initial_meta);
                existing
            }
            None => initial_meta,
        };

        let sessions_path = dir.join("sessions.json");
        let (loaded_sessions, sessions_recovered) =
            load_json_with_fallback::<SessionStore>(&sessions_path, &quarantine_dir);
        if sessions_recovered {
            repair_report.recovered_from_backup = true;
        }
        let mut sessions = loaded_sessions.unwrap_or_else(SessionStore::new);
        sessions.ensure_referee_codes(&meta.referees);

        let sync_path = dir.join("sync.json");
        let (loaded_sync, sync_recovered) =
            load_json_with_fallback::<SyncCursorState>(&sync_path, &quarantine_dir);
        if sync_recovered {
            repair_report.recovered_from_backup = true;
        }
        let sync_state = loaded_sync.unwrap_or_default();

        let existing_snaps = list_snapshots(&dir.join("snapshots"));
        let last_snapshot_at = existing_snaps.first().map(|s| s.created_at.clone());

        let mut store = Self {
            dir,
            entries,
            seen,
            cached_teams: HashMap::new(),
            meta,
            sessions,
            sync_state,
            repair_report,
            dirty_since_snapshot: false,
            last_snapshot_at,
        };
        if !initial_entries.is_empty() {
            let _ = store.append_entries(initial_entries)?;
        }
        store.save_meta()?;
        store.save_sessions()?;
        Ok(store)
    }

    /// Opens an existing competition vault directory without overwriting stored metadata.
    pub fn open_vault(dir: PathBuf, competition_id: &str) -> io::Result<Self> {
        fs::create_dir_all(&dir)?;
        let quarantine_dir = dir.join("quarantine");
        let log_path = dir.join("log.ndjson");
        let (entries, seen, mut repair_report) = load_ndjson_crc(&log_path, &quarantine_dir)?;

        let (loaded_meta, meta_recovered) =
            load_json_with_fallback::<LocalServerMeta>(&dir.join("meta.json"), &quarantine_dir);
        if meta_recovered {
            repair_report.recovered_from_backup = true;
        }
        let meta = loaded_meta.unwrap_or_else(|| LocalServerMeta::empty(competition_id));

        let (loaded_sessions, sessions_recovered) =
            load_json_with_fallback::<SessionStore>(&dir.join("sessions.json"), &quarantine_dir);
        if sessions_recovered {
            repair_report.recovered_from_backup = true;
        }
        let mut sessions = loaded_sessions.unwrap_or_else(SessionStore::new);
        sessions.ensure_referee_codes(&meta.referees);

        let (loaded_sync, sync_recovered) =
            load_json_with_fallback::<SyncCursorState>(&dir.join("sync.json"), &quarantine_dir);
        if sync_recovered {
            repair_report.recovered_from_backup = true;
        }
        let sync_state = loaded_sync.unwrap_or_default();

        let existing_snaps = list_snapshots(&dir.join("snapshots"));
        let last_snapshot_at = existing_snaps.first().map(|s| s.created_at.clone());

        Ok(Self {
            dir,
            entries,
            seen,
            cached_teams: HashMap::new(),
            meta,
            sessions,
            sync_state,
            repair_report,
            dirty_since_snapshot: false,
            last_snapshot_at,
        })
    }

    pub fn snapshots_dir(&self) -> PathBuf {
        self.dir.join("snapshots")
    }

    pub fn len(&self) -> usize {
        self.entries.len()
    }

    pub fn has_id(&self, id: &str) -> bool {
        self.seen.contains(id)
    }

    pub fn all_entries(&self) -> &[Entry] {
        &self.entries
    }

    /// Returns active teams for `event_id` from a lazy per-event cache invalidated on log writes.
    pub fn teams_for_event(&mut self, event_id: &str) -> Vec<LogTeamInfo> {
        if let Some(cached) = self.cached_teams.get(event_id) {
            return cached.clone();
        }
        let teams = current_teams_in_log(&self.entries, event_id);
        self.cached_teams.insert(event_id.to_string(), teams.clone());
        teams
    }

    pub fn is_dirty_since_snapshot(&self) -> bool {
        self.dirty_since_snapshot
    }

    pub fn last_snapshot_at(&self) -> Option<String> {
        self.last_snapshot_at.clone()
    }

    /// O(1) slice of all entries written strictly after 1-based `after` position.
    pub fn entries_after(&self, after: usize) -> Vec<Entry> {
        let start = after.min(self.entries.len());
        self.entries[start..].to_vec()
    }

    /// Refreshes structural metadata from host/UI while preserving offline pending ops and codes.
    pub fn refresh_meta(&mut self, incoming: LocalServerMeta) -> io::Result<u64> {
        // Refresh is a full roster snapshot, including removing the last
        // person. Unlike opening an existing Vault with placeholder metadata,
        // an empty roster here must also invalidate the last join code.
        if incoming.referees.is_empty() {
            self.meta.referees.clear();
        }
        merge_meta_into(&mut self.meta, incoming);
        self.sessions.ensure_referee_codes(&self.meta.referees);
        self.dirty_since_snapshot = true;
        self.save_meta()?;
        self.save_sessions()?;
        Ok(self.meta.meta_version)
    }

    /// Appends unseen entries to `log.ndjson` with CRC32 framing and `sync_data()`.
    pub fn append_entries(&mut self, incoming: Vec<Entry>) -> io::Result<usize> {
        let mut to_add = Vec::new();
        let mut batch_seen = HashSet::new();
        for entry in incoming {
            if self.seen.contains(&entry.id) || !batch_seen.insert(entry.id.clone()) {
                continue;
            }
            to_add.push(entry);
        }
        if to_add.is_empty() {
            return Ok(0);
        }

        append_ndjson_crc(&self.dir.join("log.ndjson"), &to_add)?;

        let added = to_add.len();
        for entry in to_add {
            self.seen.insert(entry.id.clone());
            self.entries.push(entry);
        }
        self.cached_teams.clear();
        self.dirty_since_snapshot = true;
        Ok(added)
    }

    /// Renames entry ID prefixes (and causal `replaces` references) when claiming a local
    /// pre-sign-in competition under an account.
    pub fn rename_prefix(&mut self, from: &str, to: &str) -> io::Result<usize> {
        let mut changed = 0usize;
        let mut updated = Vec::with_capacity(self.entries.len());
        let mut new_seen = HashSet::with_capacity(self.entries.len());

        for mut entry in self.entries.clone() {
            if let Some(rest) = entry.id.strip_prefix(from) {
                entry.id = format!("{to}{rest}");
                changed += 1;
            }
            for replaced in &mut entry.replaces {
                if let Some(rest) = replaced.strip_prefix(from) {
                    *replaced = format!("{to}{rest}");
                    changed += 1;
                }
            }
            if new_seen.insert(entry.id.clone()) {
                updated.push(entry);
            }
        }
        if changed == 0 {
            return Ok(0);
        }
        rewrite_ndjson_crc_atomic(&self.dir.join("log.ndjson"), &updated)?;
        self.entries = updated;
        self.seen = new_seen;
        self.cached_teams.clear();
        self.dirty_since_snapshot = true;
        Ok(changed)
    }

    pub fn build_backup_archive(&self, reason: &str) -> FencyBackupArchive {
        build_archive(
            &self.meta.competition_id,
            self.meta.to_backup_meta(),
            self.entries.clone(),
            reason,
        )
    }

    pub fn create_snapshot(&mut self, reason: &str) -> io::Result<(SnapshotInfo, Vec<u8>)> {
        let archive = self.build_backup_archive(reason);
        let (info, gz) = write_snapshot(&self.snapshots_dir(), &archive)?;
        self.dirty_since_snapshot = false;
        self.last_snapshot_at = Some(info.created_at.clone());
        Ok((info, gz))
    }

    pub fn list_snapshots(&self) -> Vec<SnapshotInfo> {
        list_snapshots(&self.snapshots_dir())
    }

    pub fn record_dead_letter_meta_op(&mut self, op: PendingMetaOp, reason: String) -> io::Result<()> {
        if !self.sync_state.dead_letter_meta_ops.iter().any(|d| d.op.id == op.id) {
            self.sync_state.dead_letter_meta_ops.push(DeadLetterMetaOp {
                op,
                reason,
                failed_at: now_iso(),
            });
            self.save_sync()?;
        }
        Ok(())
    }

    pub fn dead_letter_meta_ops(&self) -> Vec<DeadLetterMetaOp> {
        self.sync_state.dead_letter_meta_ops.clone()
    }

    /// Re-queues all dead-lettered metadata ops at the front of `meta.pending_meta_ops`
    /// (preserving original causal order and deduplicating by id) so dependent ops run in order.
    pub fn retry_dead_letter_meta_ops(&mut self) -> io::Result<usize> {
        let items = std::mem::take(&mut self.sync_state.dead_letter_meta_ops);
        if items.is_empty() {
            return Ok(0);
        }
        let existing_ids: HashSet<String> = self
            .meta
            .pending_meta_ops
            .iter()
            .map(|op| op.id.clone())
            .collect();
        let mut prefix = Vec::with_capacity(items.len());
        let mut seen_new = HashSet::new();
        for dead in items {
            if !existing_ids.contains(&dead.op.id) && seen_new.insert(dead.op.id.clone()) {
                prefix.push(dead.op);
            }
        }
        let requeued = prefix.len();
        if requeued > 0 {
            prefix.append(&mut self.meta.pending_meta_ops);
            self.meta.pending_meta_ops = prefix;
        }
        self.save_meta()?;
        self.save_sync()?;
        Ok(requeued)
    }

    /// Permanently dismisses all dead-lettered metadata ops for this competition.
    pub fn clear_dead_letter_meta_ops(
        &mut self,
        reviewed: Option<&[(String, String)]>,
    ) -> io::Result<usize> {
        // Manual discard must match the confirmation, even if sync ran while it
        // was open. Direct replay uses the same command without a review.
        if let Some(expected) = reviewed {
            let current = self.sync_state.dead_letter_meta_ops.iter();
            if !current
                .map(|item| (&item.op.id, &item.failed_at))
                .eq(expected.iter().map(|(id, at)| (id, at)))
            {
                return Ok(0);
            }
        }
        let removed = self.sync_state.dead_letter_meta_ops.len();
        if removed == 0 {
            return Ok(0);
        }
        self.sync_state.dead_letter_meta_ops.clear();
        self.save_sync()?;
        Ok(removed)
    }

    pub fn save_meta(&self) -> io::Result<()> {
        write_json_atomic(&self.dir.join("meta.json"), &self.meta)
    }

    pub fn save_sessions(&self) -> io::Result<()> {
        write_json_atomic(&self.dir.join("sessions.json"), &self.sessions)
    }

    pub fn save_sync(&self) -> io::Result<()> {
        write_json_atomic(&self.dir.join("sync.json"), &self.sync_state)
    }
}

fn merge_meta_into(existing: &mut LocalServerMeta, incoming: LocalServerMeta) {
    if incoming.competition.is_object()
        && incoming
            .competition
            .get("name")
            .and_then(Value::as_str)
            .is_some_and(|n| !n.is_empty())
    {
        existing.competition = incoming.competition;
    }
    if !incoming.events.is_empty() {
        let mut merged = incoming.events;
        let have: HashSet<String> = merged
            .iter()
            .filter_map(|e| e.get("id").and_then(Value::as_str).map(str::to_string))
            .collect();
        let pending_added: HashSet<&str> = existing
            .pending_meta_ops
            .iter()
            .filter(|op| op.kind == "add_event")
            .filter_map(|op| op.payload.get("id").and_then(Value::as_str))
            .collect();
        for ev in &existing.events {
            if let Some(id) = ev.get("id").and_then(Value::as_str)
                && pending_added.contains(id)
                && !have.contains(id)
            {
                merged.push(ev.clone());
            }
        }
        existing.events = merged;
    }
    if !incoming.organisers.is_empty() {
        existing.organisers = incoming.organisers;
    }
    if !incoming.referees.is_empty() {
        existing.referees = incoming.referees;
    }
    if !incoming.payments.is_null() {
        existing.payments = incoming.payments;
    }
    if !incoming.screens.is_empty() {
        existing.screens = incoming.screens;
    }
    if !incoming.referee_permissions.is_empty() {
        existing.referee_permissions = incoming.referee_permissions;
    }
    if !incoming.captain_permissions.is_empty() {
        existing.captain_permissions = incoming.captain_permissions;
    }
    if !incoming.host_account.is_empty() {
        existing.host_account = incoming.host_account;
    }
    existing.meta_version += 1;
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use std::fs::OpenOptions;
    use std::io::Write;
    use tempfile::tempdir;

    fn sample_meta() -> LocalServerMeta {
        LocalServerMeta {
            version: 1,
            meta_version: 1,
            competition_id: "11111111-1111-4111-8111-111111111111".into(),
            host_account: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa".into(),
            competition: json!({ "id": "11111111-1111-4111-8111-111111111111", "name": "Test Open" }),
            events: vec![json!({ "id": "22222222-2222-4222-8222-222222222222", "weapon": "foil", "gender": "men", "category": "Senior" })],
            organisers: vec![],
            referees: vec![],
            payments: json!({}),
            screens: vec![],
            referee_permissions: HashMap::new(),
            captain_permissions: HashMap::new(),
            pending_meta_ops: vec![],
        }
    }

    fn sample_entry(id: &str, key: &str, value: Value) -> Entry {
        Entry {
            id: id.into(),
            key: key.into(),
            value,
            replaces: vec![],
            at: "2026-12-04T09:00:00Z".into(),
        }
    }

    #[test]
    fn appends_deduplicates_slices_and_recovers_from_torn_line() {
        let dir = tempdir().unwrap();
        let mut store =
            LocalServerStore::open(dir.path().to_path_buf(), sample_meta(), vec![]).unwrap();

        let added = store
            .append_entries(vec![
                sample_entry("a.1/000001", "k1", json!(1)),
                sample_entry("a.1/000002", "k2", json!(2)),
                sample_entry("a.1/000001", "k1", json!(1)),
            ])
            .unwrap();
        assert_eq!(added, 2);
        assert_eq!(store.len(), 2);
        assert_eq!(store.entries_after(1).len(), 1);
        assert_eq!(store.entries_after(1)[0].id, "a.1/000002");

        // Simulate power loss mid-line.
        let mut f = OpenOptions::new()
            .append(true)
            .open(dir.path().join("log.ndjson"))
            .unwrap();
        f.write_all(b"{\"id\":\"torn").unwrap();
        drop(f);

        let reopened =
            LocalServerStore::open(dir.path().to_path_buf(), sample_meta(), vec![]).unwrap();
        assert_eq!(reopened.len(), 2);
        assert!(reopened.has_id("a.1/000002"));
        assert_eq!(reopened.repair_report.quarantined_lines, 1);
    }

    #[test]
    fn renames_local_prefix_and_creates_verified_snapshots() {
        let dir = tempdir().unwrap();
        let mut store =
            LocalServerStore::open(dir.path().to_path_buf(), sample_meta(), vec![]).unwrap();
        let mut replacement = sample_entry("local.abc/000002", "k1", json!("y"));
        replacement.replaces = vec!["local.abc/000001".into()];
        let _ = store
            .append_entries(vec![
                sample_entry("local.abc/000001", "k1", json!("x")),
                replacement,
            ])
            .unwrap();
        let renamed = store.rename_prefix("local.", "acc-1.").unwrap();
        assert_eq!(renamed, 3); // 2 entry IDs + 1 replaces reference
        assert!(store.has_id("acc-1.abc/000001"));
        assert!(store.has_id("acc-1.abc/000002"));
        assert_eq!(
            store.all_entries()[1].replaces,
            vec!["acc-1.abc/000001".to_string()]
        );

        let (info, _gz) = store.create_snapshot("pre-pool-draw").unwrap();
        assert!(info.milestone);
        assert_eq!(info.entry_count, 2);
        assert_eq!(store.list_snapshots().len(), 1);
    }

    #[test]
    fn caches_teams_until_log_mutates_and_retries_or_clears_dead_letter_ops() {
        let dir = tempdir().unwrap();
        let mut store =
            LocalServerStore::open(dir.path().to_path_buf(), sample_meta(), vec![]).unwrap();
        let ev = "22222222-2222-4222-8222-222222222222";

        assert!(store.teams_for_event(ev).is_empty());
        let _ = store
            .append_entries(vec![sample_entry(
                "a.1/000001",
                &format!("event/{ev}/team/t1"),
                json!({ "name": "Alpha", "captainCode": "ABCD" }),
            )])
            .unwrap();
        let teams = store.teams_for_event(ev);
        assert_eq!(teams.len(), 1);
        assert_eq!(teams[0].captain_code, "ABCD");

        // Dead-letter record -> retry moves back into pending_meta_ops without duplicates.
        let op = PendingMetaOp {
            id: "op-1".into(),
            kind: "add_event".into(),
            payload: json!({ "id": "ev-new" }),
        };
        store
            .record_dead_letter_meta_op(op.clone(), "HTTP 400".into())
            .unwrap();
        assert_eq!(store.dead_letter_meta_ops().len(), 1);
        assert_eq!(store.retry_dead_letter_meta_ops().unwrap(), 1);
        assert!(store.dead_letter_meta_ops().is_empty());
        assert_eq!(store.meta.pending_meta_ops.len(), 1);

        // Clear removes dead-letter entries permanently.
        store
            .record_dead_letter_meta_op(op, "HTTP 400".into())
            .unwrap();
        let stale = [("op-1".to_string(), "earlier attempt".to_string())];
        assert_eq!(store.clear_dead_letter_meta_ops(Some(&stale)).unwrap(), 0);
        let entry = &store.dead_letter_meta_ops()[0];
        let reviewed = [(entry.op.id.clone(), entry.failed_at.clone())];
        assert_eq!(
            store.clear_dead_letter_meta_ops(Some(&reviewed)).unwrap(),
            1
        );
        assert!(store.dead_letter_meta_ops().is_empty());
    }
}
