// Single-Authority Desktop Vault Manager:
// Always-on pure-Rust disk storage for every competition opened in the desktop app, whether
// Local Server is started or not. Shares the exact same `Arc<Mutex<LocalServerStore>>` handles
// with the embedded HTTP/SSE local server, manages automatic rolling + milestone `.fency`
// snapshots, mirrors backups to an optional USB/external folder, persists config & API caches,
// and powers 1-click `.fency` export/restore and diagnostics export.

pub mod backup;
pub mod io;
pub mod store;

use parking_lot::Mutex;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use tauri::{AppHandle, State};
use tauri_plugin_dialog::DialogExt;

use crate::cyrano::CyranoManager;
use crate::diag;
use crate::local_server::LocalServerManager;
use crate::net::local_addresses;
use crate::opp2::Opp2Manager;
use crate::time::now_iso;
use crate::vault::backup::{
    FencyBackupArchive, FencyBackupMeta, MirrorHealth, SnapshotInfo,
    decode_and_verify_archive_bytes, encode_archive_gz, mirror_snapshot_bytes, sanitize_slug,
    verify_archive,
};
use crate::vault::io::{load_json_with_fallback, write_bytes_atomic, write_json_atomic};
use crate::vault::store::{
    DeadLetterMetaOp, Entry, LocalServerMeta, LocalServerStore, PendingMetaOp, SyncCursorState,
};

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ActiveLocalServerConfig {
    pub competition_id: String,
    pub host_account: String,
    pub port: u16,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VaultConfigFile {
    #[serde(default)]
    pub mirror_dir: Option<String>,
    #[serde(default)]
    pub tournament_lock: bool,
    #[serde(default)]
    pub active_local_server: Option<ActiveLocalServerConfig>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopConfig {
    pub mirror_dir: Option<String>,
    pub mirror: MirrorHealth,
    pub tournament_lock: bool,
    pub recovered_from_crash: bool,
    pub app_version: String,
    pub vault_dir: String,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VaultStatus {
    pub competition_id: String,
    pub entry_count: usize,
    pub snapshot_count: usize,
    pub last_snapshot_at: Option<String>,
    pub quarantined_count: usize,
    pub dead_letter_meta_count: usize,
    pub mirror: MirrorHealth,
    pub recovered_from_crash: bool,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportFileResult {
    pub saved: bool,
    pub path: Option<String>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportArchiveResult {
    pub competition_id: String,
    pub added_entries: usize,
}

pub struct VaultManager {
    app_data_dir: PathBuf,
    vault_dir: PathBuf,
    recovered_from_crash: bool,
    config: Mutex<VaultConfigFile>,
    mirror_health: Mutex<MirrorHealth>,
    cache: Mutex<HashMap<String, String>>,
    stores: Mutex<HashMap<String, Arc<Mutex<LocalServerStore>>>>,
    unsynced_by_comp: Mutex<HashMap<String, usize>>,
}

impl VaultManager {
    pub fn open(app_data_dir: PathBuf, recovered_from_crash: bool) -> Arc<Self> {
        let vault_dir = app_data_dir.join("vault");
        let quarantine_dir = vault_dir.join("_quarantine");
        let _ = fs::create_dir_all(&vault_dir);

        let (loaded_cfg, _) =
            load_json_with_fallback::<VaultConfigFile>(&app_data_dir.join("config.json"), &quarantine_dir);
        let config = loaded_cfg.unwrap_or_default();

        let (loaded_cache, _) = load_json_with_fallback::<HashMap<String, String>>(
            &vault_dir.join("cache.json"),
            &quarantine_dir,
        );
        let cache = loaded_cache.unwrap_or_default();

        let initial_mirror = match config.mirror_dir.as_deref() {
            Some(p) if !p.is_empty() => {
                let exists = Path::new(p).exists();
                MirrorHealth {
                    configured: true,
                    path: Some(p.to_string()),
                    ok: exists,
                    error: if exists {
                        None
                    } else {
                        Some("Backup folder or USB drive is not connected".into())
                    },
                    last_mirrored_at: None,
                }
            }
            _ => MirrorHealth::default(),
        };

        Arc::new(Self {
            app_data_dir,
            vault_dir,
            recovered_from_crash,
            config: Mutex::new(config),
            mirror_health: Mutex::new(initial_mirror),
            cache: Mutex::new(cache),
            stores: Mutex::new(HashMap::new()),
            unsynced_by_comp: Mutex::new(HashMap::new()),
        })
    }

    pub fn set_unsynced_count(&self, competition_id: &str, count: usize) {
        if !is_safe_id(competition_id) {
            return;
        }
        let mut map = self.unsynced_by_comp.lock();
        if count == 0 {
            map.remove(competition_id);
        } else {
            map.insert(competition_id.to_string(), count);
        }
    }

    pub fn total_unsynced_entries(&self) -> usize {
        self.unsynced_by_comp.lock().values().copied().sum()
    }

    pub fn app_data_dir(&self) -> &Path {
        &self.app_data_dir
    }

    pub fn recovered_from_crash(&self) -> bool {
        self.recovered_from_crash
    }

    pub fn config_snapshot(&self) -> VaultConfigFile {
        self.config.lock().clone()
    }

    pub fn desktop_config(&self) -> DesktopConfig {
        let cfg = self.config.lock().clone();
        let mirror = {
            let mut m = self.mirror_health.lock();
            if let Some(ref dir) = cfg.mirror_dir {
                let exists = Path::new(dir).exists();
                if !exists {
                    m.ok = false;
                    if m.error.is_none() {
                        m.error = Some("Backup folder or USB drive is not connected".into());
                    }
                } else if !m.ok && m.error.as_deref() == Some("Backup folder or USB drive is not connected") {
                    m.ok = true;
                    m.error = None;
                }
            }
            m.clone()
        };
        DesktopConfig {
            mirror_dir: cfg.mirror_dir,
            mirror,
            tournament_lock: cfg.tournament_lock,
            recovered_from_crash: self.recovered_from_crash,
            app_version: diag::app_version().to_string(),
            vault_dir: self.vault_dir.to_string_lossy().into_owned(),
        }
    }

    pub fn save_config(&self, cfg: &VaultConfigFile) -> Result<(), String> {
        write_json_atomic(&self.app_data_dir.join("config.json"), cfg)
            .map_err(|err| format!("Could not save desktop config: {err}"))
    }

    pub fn set_active_local_server(&self, active: Option<ActiveLocalServerConfig>) {
        let snapshot = {
            let mut cfg = self.config.lock();
            cfg.active_local_server = active;
            cfg.clone()
        };
        if let Err(err) = self.save_config(&snapshot) {
            diag::log_warn("config_save_failed", json!({ "error": err }));
        }
    }

    pub fn set_tournament_lock(&self, locked: bool) -> Result<DesktopConfig, String> {
        let snapshot = {
            let mut cfg = self.config.lock();
            cfg.tournament_lock = locked;
            cfg.clone()
        };
        self.save_config(&snapshot)?;
        diag::log_info("tournament_lock_changed", json!({ "locked": locked }));
        Ok(self.desktop_config())
    }

    pub fn set_mirror_dir(&self, dir: Option<String>) -> Result<DesktopConfig, String> {
        if let Some(ref p) = dir {
            let path = Path::new(p);
            fs::create_dir_all(path)
                .map_err(|err| format!("Cannot access chosen backup folder: {err}"))?;
            // Probe writability before saving.
            let probe = path.join(".fency-write-test");
            write_bytes_atomic(&probe, b"ok", false)
                .map_err(|err| format!("Backup folder is not writable: {err}"))?;
            let _ = fs::remove_file(&probe);
        }
        let snapshot = {
            let mut cfg = self.config.lock();
            cfg.mirror_dir = dir.clone();
            cfg.clone()
        };
        self.save_config(&snapshot)?;
        {
            let mut health = self.mirror_health.lock();
            *health = match dir {
                Some(p) => MirrorHealth {
                    configured: true,
                    path: Some(p),
                    ok: true,
                    error: None,
                    last_mirrored_at: None,
                },
                None => MirrorHealth::default(),
            };
        }
        diag::log_info(
            "mirror_dir_updated",
            json!({ "configured": snapshot.mirror_dir.is_some() }),
        );
        // Immediately mirror all currently open competitions into the new folder.
        if snapshot.mirror_dir.is_some() {
            self.snapshot_all_open("mirror-sync", false);
        }
        Ok(self.desktop_config())
    }

    /// True if Tournament Lock is enabled OR any competition stored in the Vault spans today's UTC date.
    pub fn should_pause_startup_updates(&self) -> bool {
        let cfg = self.config.lock();
        if cfg.tournament_lock || cfg.active_local_server.is_some() {
            return true;
        }
        drop(cfg);

        let today = now_iso().chars().take(10).collect::<String>();
        let Ok(entries) = fs::read_dir(&self.vault_dir) else {
            return false;
        };
        for item in entries.flatten() {
            let path = item.path();
            if !path.is_dir() {
                continue;
            }
            let meta_path = path.join("meta.json");
            let q = path.join("quarantine");
            let (Some(meta), _) = load_json_with_fallback::<LocalServerMeta>(&meta_path, &q) else {
                continue;
            };
            let starts = meta
                .competition
                .get("starts")
                .and_then(Value::as_str)
                .unwrap_or("");
            let ends = meta
                .competition
                .get("ends")
                .and_then(Value::as_str)
                .unwrap_or(starts);
            if starts.len() == 10 && ends.len() == 10 && today.as_str() >= starts && today.as_str() <= ends {
                return true;
            }
        }
        false
    }

    fn competition_dir(&self, competition_id: &str) -> Result<PathBuf, String> {
        if !is_safe_id(competition_id) {
            return Err("Invalid tournament ID".into());
        }
        let target = self.vault_dir.join(competition_id);
        // Seamless one-time migration from legacy `<app_data_dir>/local-server/<id>`.
        if !target.exists() {
            let legacy = self.app_data_dir.join("local-server").join(competition_id);
            if legacy.is_dir() {
                let _ = fs::create_dir_all(&target);
                if let Ok(read) = fs::read_dir(&legacy) {
                    for entry in read.flatten() {
                        let from = entry.path();
                        if from.is_file()
                            && let Some(name) = from.file_name()
                        {
                            let _ = fs::copy(&from, target.join(name));
                        }
                    }
                }
                diag::log_info("vault_migrated_legacy", json!({ "competitionId": competition_id }));
            }
        }
        Ok(target)
    }

    /// Returns the shared `Arc<Mutex<LocalServerStore>>` for `competition_id`, opening from disk on first access.
    pub fn get_or_open(&self, competition_id: &str) -> Result<Arc<Mutex<LocalServerStore>>, String> {
        {
            let guard = self.stores.lock();
            if let Some(existing) = guard.get(competition_id) {
                return Ok(existing.clone());
            }
        }
        let dir = self.competition_dir(competition_id)?;
        let store = LocalServerStore::open_vault(dir, competition_id)
            .map_err(|err| format!("Could not open tournament vault: {err}"))?;
        if store.repair_report.quarantined_lines > 0 || store.repair_report.recovered_from_backup {
            diag::log_warn(
                "vault_recovered_data",
                json!({
                    "competitionId": competition_id,
                    "quarantinedLines": store.repair_report.quarantined_lines,
                    "recoveredFromBackup": store.repair_report.recovered_from_backup,
                }),
            );
        }
        let arc = Arc::new(Mutex::new(store));
        let mut guard = self.stores.lock();
        Ok(guard.entry(competition_id.to_string()).or_insert(arc).clone())
    }

    /// Opens (or refreshes) a competition store with full metadata & initial entries (used by Local Server start).
    pub fn open_with_meta(
        &self,
        competition_id: &str,
        initial_meta: LocalServerMeta,
        initial_entries: Vec<Entry>,
    ) -> Result<Arc<Mutex<LocalServerStore>>, String> {
        let arc = self.get_or_open(competition_id)?;
        {
            let mut store = arc.lock();
            let _ = store
                .refresh_meta(initial_meta)
                .map_err(|err| format!("Could not save tournament metadata: {err}"))?;
            if !initial_entries.is_empty() {
                let _ = store
                    .append_entries(initial_entries)
                    .map_err(|err| format!("Could not persist log entries: {err}"))?;
            }
        }
        Ok(arc)
    }

    pub fn snapshot_competition(&self, competition_id: &str, reason: &str) -> Result<SnapshotInfo, String> {
        let arc = self.get_or_open(competition_id)?;
        let (info, gz, comp_name) = {
            let mut store = arc.lock();
            let name = store.meta.competition_name();
            let (info, gz) = store
                .create_snapshot(reason)
                .map_err(|err| format!("Could not write snapshot: {err}"))?;
            (info, gz, name)
        };
        self.mirror_if_configured(&comp_name, competition_id, &info.filename, &gz);
        diag::log_info(
            "vault_snapshot_created",
            json!({
                "competitionId": competition_id,
                "reason": info.reason,
                "entries": info.entry_count,
                "bytes": info.bytes,
            }),
        );
        Ok(info)
    }

    pub fn snapshot_all_open(&self, reason: &str, only_dirty: bool) {
        let ids: Vec<String> = self.stores.lock().keys().cloned().collect();
        for id in ids {
            let should_snap = if only_dirty {
                self.stores
                    .lock()
                    .get(&id)
                    .is_some_and(|s| s.lock().is_dirty_since_snapshot())
            } else {
                true
            };
            if should_snap && let Err(err) = self.snapshot_competition(&id, reason) {
                diag::log_warn(
                    "vault_snapshot_failed",
                    json!({ "competitionId": id, "reason": reason, "error": err }),
                );
            }
        }
    }

    fn mirror_if_configured(
        &self,
        comp_name: &str,
        comp_id: &str,
        filename: &str,
        gz_bytes: &[u8],
    ) {
        let mirror_dir = self.config.lock().mirror_dir.clone();
        let Some(dir_str) = mirror_dir.filter(|s| !s.is_empty()) else {
            return;
        };
        let health = mirror_snapshot_bytes(Path::new(&dir_str), comp_name, comp_id, filename, gz_bytes);
        if !health.ok {
            diag::log_warn(
                "vault_mirror_failed",
                json!({ "competitionId": comp_id, "error": health.error }),
            );
        }
        *self.mirror_health.lock() = health;
    }

    pub fn status_for(&self, competition_id: &str) -> Result<VaultStatus, String> {
        let arc = self.get_or_open(competition_id)?;
        let store = arc.lock();
        let snaps = store.list_snapshots();
        Ok(VaultStatus {
            competition_id: competition_id.to_string(),
            entry_count: store.len(),
            snapshot_count: snaps.len(),
            last_snapshot_at: store.last_snapshot_at(),
            quarantined_count: store.repair_report.quarantined_lines,
            dead_letter_meta_count: store.sync_state.dead_letter_meta_ops.len(),
            mirror: self.mirror_health.lock().clone(),
            recovered_from_crash: self.recovered_from_crash,
        })
    }

    pub fn cache_read(&self, key: &str) -> Option<String> {
        self.cache.lock().get(key).cloned()
    }

    pub fn cache_write(&self, key: String, value: String) -> Result<(), String> {
        let snapshot = {
            let mut map = self.cache.lock();
            if map.get(&key).is_some_and(|existing| existing == &value) {
                return Ok(());
            }
            map.insert(key, value);
            map.clone()
        };
        write_json_atomic(&self.vault_dir.join("cache.json"), &snapshot)
            .map_err(|err| format!("Could not persist offline cache: {err}"))
    }

    pub fn cache_clear_prefix(&self, prefix: &str) -> Result<usize, String> {
        if prefix.is_empty() {
            return Ok(0);
        }
        let (removed, snapshot) = {
            let mut map = self.cache.lock();
            let before = map.len();
            map.retain(|k, _| !k.starts_with(prefix));
            let removed = before - map.len();
            if removed == 0 {
                return Ok(0);
            }
            (removed, map.clone())
        };
        write_json_atomic(&self.vault_dir.join("cache.json"), &snapshot)
            .map_err(|err| format!("Could not persist offline cache: {err}"))?;
        Ok(removed)
    }

    pub fn import_archive(&self, archive: FencyBackupArchive) -> Result<ImportArchiveResult, String> {
        verify_archive(&archive)?;
        let comp_id = archive.competition_id.clone();
        let arc = self.get_or_open(&comp_id)?;
        // Always take a pre-restore safety snapshot if the competition already has entries.
        let had_entries = arc.lock().len() > 0;
        if had_entries {
            let _ = self.snapshot_competition(&comp_id, "pre-restore");
        }
        let added = {
            let mut store = arc.lock();
            let incoming_meta = LocalServerMeta {
                version: 1,
                meta_version: store.meta.meta_version + 1,
                competition_id: comp_id.clone(),
                host_account: store.meta.host_account.clone(),
                competition: archive.meta.competition,
                events: archive.meta.events,
                organisers: archive.meta.organisers,
                referees: archive.meta.referees,
                payments: store.meta.payments.clone(),
                screens: archive.meta.screens,
                referee_permissions: store.meta.referee_permissions.clone(),
                captain_permissions: store.meta.captain_permissions.clone(),
                pending_meta_ops: store.meta.pending_meta_ops.clone(),
            };
            let _ = store
                .refresh_meta(incoming_meta)
                .map_err(|err| format!("Could not save imported metadata: {err}"))?;
            store
                .append_entries(archive.entries)
                .map_err(|err| format!("Could not save imported entries: {err}"))?
        };
        let _ = self.snapshot_competition(&comp_id, "post-import");
        Ok(ImportArchiveResult {
            competition_id: comp_id,
            added_entries: added,
        })
    }

    pub fn delete_competition(&self, competition_id: &str) -> Result<(), String> {
        let dir = self.competition_dir(competition_id)?;
        self.stores.lock().remove(competition_id);
        self.unsynced_by_comp.lock().remove(competition_id);

        // Clear active_local_server if it still referenced this competition (e.g. after failed resume).
        let updated_cfg = {
            let mut cfg = self.config.lock();
            if cfg
                .active_local_server
                .as_ref()
                .is_some_and(|a| a.competition_id == competition_id)
            {
                cfg.active_local_server = None;
                Some(cfg.clone())
            } else {
                None
            }
        };
        if let Some(cfg) = updated_cfg {
            let _ = self.save_config(&cfg);
        }

        // Prune cached API responses referencing this competition.
        let updated_cache = {
            let mut cache = self.cache.lock();
            let prev = cache.len();
            cache.retain(|k, _| !k.contains(competition_id));
            if cache.len() != prev {
                Some(cache.clone())
            } else {
                None
            }
        };
        if let Some(cache) = updated_cache {
            let _ = write_json_atomic(&self.vault_dir.join("cache.json"), &cache);
        }

        if dir.exists() {
            fs::remove_dir_all(&dir)
                .map_err(|err| format!("Could not remove tournament vault: {err}"))?;
        }
        // Also clean up any legacy local-server/<id> directory so competition_dir never re-migrates it.
        let legacy = self.app_data_dir.join("local-server").join(competition_id);
        if legacy.exists() {
            let _ = fs::remove_dir_all(&legacy);
        }
        diag::log_info(
            "vault_competition_deleted",
            json!({ "competitionId": competition_id }),
        );
        Ok(())
    }

    pub fn build_diagnostics_report(
        &self,
        cyrano_status: Value,
        opp2_status: Value,
        local_server_running: bool,
    ) -> Value {
        let open_stores: Vec<(String, Arc<Mutex<LocalServerStore>>)> = self
            .stores
            .lock()
            .iter()
            .map(|(id, arc)| (id.clone(), arc.clone()))
            .collect();
        let mut comp_summaries = Vec::with_capacity(open_stores.len());
        for (id, arc) in open_stores {
            let s = arc.lock();
            comp_summaries.push(json!({
                "competitionId": id,
                "entries": s.len(),
                "snapshots": s.list_snapshots().len(),
                "lastSnapshotAt": s.last_snapshot_at(),
                "quarantinedLines": s.repair_report.quarantined_lines,
                "recoveredFromBackup": s.repair_report.recovered_from_backup,
                "deadLetterMetaOps": s.sync_state.dead_letter_meta_ops.len(),
                "pendingMetaOps": s.meta.pending_meta_ops.len(),
            }));
        }
        json!({
            "generatedAt": now_iso(),
            "appVersion": diag::app_version(),
            "os": std::env::consts::OS,
            "arch": std::env::consts::ARCH,
            "recoveredFromCrash": self.recovered_from_crash,
            "tournamentLock": self.config.lock().tournament_lock,
            "mirror": self.mirror_health.lock().clone(),
            "localServerRunning": local_server_running,
            "cyrano": cyrano_status,
            "opp2": opp2_status,
            "addresses": local_addresses(),
            "competitions": comp_summaries,
            "logs": diag::recent_logs(250),
        })
    }
}

fn is_safe_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 80
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

// ---------- Tauri IPC Commands ----------

#[tauri::command]
pub fn vault_log_all(
    vault: State<'_, Arc<VaultManager>>,
    competition_id: String,
) -> Result<Vec<Entry>, String> {
    let arc = vault.get_or_open(&competition_id)?;
    let store = arc.lock();
    Ok(store.all_entries().to_vec())
}

#[tauri::command]
pub fn vault_log_append(
    vault: State<'_, Arc<VaultManager>>,
    local_server: State<'_, LocalServerManager>,
    competition_id: String,
    entries: Vec<Entry>,
) -> Result<usize, String> {
    let arc = vault.get_or_open(&competition_id)?;
    let (added, next_len) = {
        let mut store = arc.lock();
        let added = store
            .append_entries(entries)
            .map_err(|err| format!("Could not persist entries to disk: {err}"))?;
        (added, store.len())
    };
    if added > 0 {
        local_server.notify_log_appended(&competition_id, next_len);
    }
    Ok(added)
}

#[tauri::command]
pub fn vault_log_rename(
    vault: State<'_, Arc<VaultManager>>,
    local_server: State<'_, LocalServerManager>,
    competition_id: String,
    from_prefix: String,
    to_prefix: String,
) -> Result<usize, String> {
    let arc = vault.get_or_open(&competition_id)?;
    let changed = {
        let mut store = arc.lock();
        store
            .rename_prefix(&from_prefix, &to_prefix)
            .map_err(|err| format!("Could not rename entry prefix on disk: {err}"))?
    };
    if changed > 0 {
        let new_account = to_prefix.trim_end_matches('.');
        let updated_host = if from_prefix == "local." && !new_account.is_empty() {
            Some(new_account)
        } else {
            None
        };
        local_server.notify_log_renamed(&competition_id, updated_host);
    }
    Ok(changed)
}

#[tauri::command]
pub fn vault_delete_tournament(
    vault: State<'_, Arc<VaultManager>>,
    local_server: State<'_, LocalServerManager>,
    tournament_id: String,
) -> Result<(), String> {
    if local_server.is_hosting(&tournament_id) {
        return Err("Stop the local server before deleting this tournament".into());
    }
    vault.delete_competition(&tournament_id)
}

#[tauri::command]
pub fn vault_delete_competition(
    vault: State<'_, Arc<VaultManager>>,
    local_server: State<'_, LocalServerManager>,
    competition_id: String,
) -> Result<(), String> {
    vault_delete_tournament(vault, local_server, competition_id)
}

#[tauri::command]
pub fn vault_cache_read(vault: State<'_, Arc<VaultManager>>, key: String) -> Option<String> {
    vault.cache_read(&key)
}

#[tauri::command]
pub fn vault_cache_write(
    vault: State<'_, Arc<VaultManager>>,
    key: String,
    value: String,
) -> Result<(), String> {
    vault.cache_write(key, value)
}

#[tauri::command]
pub async fn vault_cache_clear_prefix(
    vault: State<'_, Arc<VaultManager>>,
    prefix: String,
) -> Result<usize, String> {
    let v = vault.inner().clone();
    tokio::task::spawn_blocking(move || v.cache_clear_prefix(&prefix))
        .await
        .map_err(|err| format!("Cache clear task failed: {err}"))?
}

#[tauri::command]
pub fn vault_sync_meta(
    vault: State<'_, Arc<VaultManager>>,
    competition_id: String,
    meta: FencyBackupMeta,
) -> Result<(), String> {
    let arc = vault.get_or_open(&competition_id)?;
    let mut store = arc.lock();
    let incoming = LocalServerMeta {
        version: 1,
        meta_version: store.meta.meta_version + 1,
        competition_id: competition_id.clone(),
        host_account: store.meta.host_account.clone(),
        competition: meta.competition,
        events: meta.events,
        organisers: meta.organisers,
        referees: meta.referees,
        payments: store.meta.payments.clone(),
        screens: meta.screens,
        referee_permissions: store.meta.referee_permissions.clone(),
        captain_permissions: store.meta.captain_permissions.clone(),
        pending_meta_ops: store.meta.pending_meta_ops.clone(),
    };
    let _ = store
        .refresh_meta(incoming)
        .map_err(|err| format!("Could not persist metadata: {err}"))?;
    Ok(())
}

#[tauri::command]
pub fn vault_sync_cursor_get(
    vault: State<'_, Arc<VaultManager>>,
    competition_id: String,
) -> Result<SyncCursorState, String> {
    let arc = vault.get_or_open(&competition_id)?;
    let store = arc.lock();
    Ok(store.sync_state.clone())
}

#[tauri::command]
pub fn vault_sync_cursor_set(
    vault: State<'_, Arc<VaultManager>>,
    competition_id: String,
    cloud_read: usize,
    uploaded_ids: Vec<String>,
) -> Result<(), String> {
    let arc = vault.get_or_open(&competition_id)?;
    let mut store = arc.lock();
    store.sync_state.cloud_read = cloud_read;
    store.sync_state.uploaded_ids = uploaded_ids;
    store
        .save_sync()
        .map_err(|err| format!("Could not persist sync cursor: {err}"))
}

#[tauri::command]
pub fn vault_set_unsynced_count(
    vault: State<'_, Arc<VaultManager>>,
    competition_id: String,
    count: usize,
) {
    vault.set_unsynced_count(&competition_id, count);
}

#[tauri::command]
pub fn vault_dead_letter_meta_op(
    vault: State<'_, Arc<VaultManager>>,
    competition_id: String,
    op: PendingMetaOp,
    reason: String,
) -> Result<(), String> {
    let arc = vault.get_or_open(&competition_id)?;
    let mut store = arc.lock();
    store
        .record_dead_letter_meta_op(op, reason)
        .map_err(|err| format!("Could not record dead-letter op: {err}"))
}

#[tauri::command]
pub fn vault_list_dead_letter_meta_ops(
    vault: State<'_, Arc<VaultManager>>,
    competition_id: String,
) -> Result<Vec<DeadLetterMetaOp>, String> {
    let arc = vault.get_or_open(&competition_id)?;
    let store = arc.lock();
    Ok(store.dead_letter_meta_ops())
}

#[tauri::command]
pub fn vault_retry_dead_letter_meta_ops(
    vault: State<'_, Arc<VaultManager>>,
    local_server: State<'_, LocalServerManager>,
    competition_id: String,
) -> Result<usize, String> {
    let arc = vault.get_or_open(&competition_id)?;
    let (requeued, meta_version) = {
        let mut store = arc.lock();
        let requeued = store
            .retry_dead_letter_meta_ops()
            .map_err(|err| format!("Could not retry dead-letter ops: {err}"))?;
        (requeued, store.meta.meta_version)
    };
    if requeued > 0 {
        local_server.notify_meta_changed(&competition_id, meta_version);
    }
    Ok(requeued)
}

#[tauri::command]
pub fn vault_clear_dead_letter_meta_ops(
    vault: State<'_, Arc<VaultManager>>,
    competition_id: String,
    reviewed: Option<Vec<(String, String)>>,
) -> Result<usize, String> {
    let arc = vault.get_or_open(&competition_id)?;
    let mut store = arc.lock();
    store
        .clear_dead_letter_meta_ops(reviewed.as_deref())
        .map_err(|err| format!("Could not dismiss dead-letter ops: {err}"))
}

#[tauri::command]
pub fn vault_status(
    vault: State<'_, Arc<VaultManager>>,
    competition_id: String,
) -> Result<VaultStatus, String> {
    vault.status_for(&competition_id)
}

#[tauri::command]
pub async fn vault_snapshot_now(
    vault: State<'_, Arc<VaultManager>>,
    competition_id: String,
    reason: String,
) -> Result<SnapshotInfo, String> {
    let vault_arc = vault.inner().clone();
    tokio::task::spawn_blocking(move || vault_arc.snapshot_competition(&competition_id, &reason))
        .await
        .map_err(|err| format!("Snapshot task failed: {err}"))?
}

#[tauri::command]
pub fn vault_list_snapshots(
    vault: State<'_, Arc<VaultManager>>,
    competition_id: String,
) -> Result<Vec<SnapshotInfo>, String> {
    let arc = vault.get_or_open(&competition_id)?;
    let store = arc.lock();
    Ok(store.list_snapshots())
}

#[tauri::command]
pub async fn vault_read_snapshot(
    vault: State<'_, Arc<VaultManager>>,
    competition_id: String,
    filename: String,
) -> Result<FencyBackupArchive, String> {
    if filename.contains('/') || filename.contains('\\') || filename.contains("..") {
        return Err("Invalid snapshot filename".into());
    }
    let vault_arc = vault.inner().clone();
    tokio::task::spawn_blocking(move || {
        let arc = vault_arc.get_or_open(&competition_id)?;
        let path = arc.lock().snapshots_dir().join(&filename);
        let bytes = fs::read(&path).map_err(|err| format!("Could not read snapshot: {err}"))?;
        decode_and_verify_archive_bytes(&bytes)
    })
    .await
    .map_err(|err| format!("Read snapshot task failed: {err}"))?
}

#[tauri::command]
pub async fn vault_export_backup_file(
    app: AppHandle,
    vault: State<'_, Arc<VaultManager>>,
    competition_id: String,
    suggested_name: String,
) -> Result<ExportFileResult, String> {
    let vault_arc = vault.inner().clone();
    let comp_id = competition_id.clone();
    let (gz, fallback_name) = tokio::task::spawn_blocking(move || -> Result<(Vec<u8>, String), String> {
        let arc = vault_arc.get_or_open(&comp_id)?;
        let (archive, fallback_name) = {
            let store = arc.lock();
            let slug = sanitize_slug(&store.meta.competition_name(), &comp_id);
            (store.build_backup_archive("manual-export"), format!("{slug}.fency"))
        };
        let gz = encode_archive_gz(&archive)
            .map_err(|err| format!("Could not compress backup: {err}"))?;
        Ok((gz, fallback_name))
    })
    .await
    .map_err(|err| format!("Backup export task failed: {err}"))??;

    let name = if suggested_name.trim().is_empty() {
        fallback_name
    } else if suggested_name.ends_with(".fency") {
        suggested_name
    } else {
        format!("{suggested_name}.fency")
    };

    let (tx, rx) = tokio::sync::oneshot::channel();
    app.dialog()
        .file()
        .add_filter("fency.events backup", &["fency"])
        .set_file_name(&name)
        .save_file(move |picked| {
            let _ = tx.send(picked);
        });
    let Some(file_path) = rx.await.ok().flatten() else {
        return Ok(ExportFileResult {
            saved: false,
            path: None,
        });
    };
    let dest = file_path
        .into_path()
        .map_err(|err| format!("Could not resolve selected file path: {err}"))?;
    let path_str = dest.to_string_lossy().into_owned();
    tokio::task::spawn_blocking(move || {
        write_bytes_atomic(&dest, &gz, false)
            .map_err(|err| format!("Could not write backup file: {err}"))
    })
    .await
    .map_err(|err| format!("Backup save task failed: {err}"))??;
    Ok(ExportFileResult {
        saved: true,
        path: Some(path_str),
    })
}

#[tauri::command]
pub async fn vault_pick_import_file(app: AppHandle) -> Result<Option<FencyBackupArchive>, String> {
    let (tx, rx) = tokio::sync::oneshot::channel();
    app.dialog()
        .file()
        .add_filter("fency.events backup", &["fency", "json"])
        .pick_file(move |picked| {
            let _ = tx.send(picked);
        });
    let Some(file_path) = rx.await.ok().flatten() else {
        return Ok(None);
    };
    let path = file_path
        .into_path()
        .map_err(|err| format!("Could not resolve selected file: {err}"))?;
    let archive = tokio::task::spawn_blocking(move || -> Result<FencyBackupArchive, String> {
        let meta = fs::metadata(&path)
            .map_err(|err| format!("Could not inspect backup file: {err}"))?;
        if meta.len() > crate::vault::backup::MAX_ARCHIVE_UNCOMPRESSED_BYTES {
            return Err("Backup file exceeds maximum supported size".into());
        }
        let bytes = fs::read(&path).map_err(|err| format!("Could not read backup file: {err}"))?;
        decode_and_verify_archive_bytes(&bytes)
    })
    .await
    .map_err(|err| format!("Backup import task failed: {err}"))??;
    Ok(Some(archive))
}

#[tauri::command]
pub async fn vault_import_archive(
    vault: State<'_, Arc<VaultManager>>,
    archive: FencyBackupArchive,
) -> Result<ImportArchiveResult, String> {
    let vault_arc = vault.inner().clone();
    tokio::task::spawn_blocking(move || vault_arc.import_archive(archive))
        .await
        .map_err(|err| format!("Archive import task failed: {err}"))?
}

#[tauri::command]
pub fn vault_config_get(vault: State<'_, Arc<VaultManager>>) -> DesktopConfig {
    vault.desktop_config()
}

#[tauri::command]
pub fn vault_set_tournament_lock(
    vault: State<'_, Arc<VaultManager>>,
    locked: bool,
) -> Result<DesktopConfig, String> {
    vault.set_tournament_lock(locked)
}

#[tauri::command]
pub async fn vault_pick_mirror_dir(
    app: AppHandle,
    vault: State<'_, Arc<VaultManager>>,
) -> Result<Option<DesktopConfig>, String> {
    let (tx, rx) = tokio::sync::oneshot::channel();
    app.dialog().file().pick_folder(move |picked| {
        let _ = tx.send(picked);
    });
    let Some(folder) = rx.await.ok().flatten() else {
        return Ok(None);
    };
    let path = folder
        .into_path()
        .map_err(|err| format!("Could not resolve backup folder: {err}"))?;
    let vault_arc = vault.inner().clone();
    let dir_str = path.to_string_lossy().into_owned();
    let cfg = tokio::task::spawn_blocking(move || vault_arc.set_mirror_dir(Some(dir_str)))
        .await
        .map_err(|err| format!("Mirror setup task failed: {err}"))??;
    Ok(Some(cfg))
}

#[tauri::command]
pub fn vault_clear_mirror_dir(
    vault: State<'_, Arc<VaultManager>>,
) -> Result<DesktopConfig, String> {
    vault.set_mirror_dir(None)
}

#[tauri::command]
pub async fn vault_export_diagnostics(
    app: AppHandle,
    vault: State<'_, Arc<VaultManager>>,
    cyrano: State<'_, Arc<CyranoManager>>,
    opp2: State<'_, Opp2Manager>,
    local_server: State<'_, LocalServerManager>,
) -> Result<ExportFileResult, String> {
    let vault_arc = vault.inner().clone();
    let cyrano_arc = cyrano.inner().clone();
    let opp2_status = serde_json::to_value(opp2.status()).unwrap_or(Value::Null);
    let local_server_running = local_server.is_running();
    let data = tokio::task::spawn_blocking(move || -> Result<Vec<u8>, String> {
        let cyrano_status = serde_json::to_value(cyrano_arc.status()).unwrap_or(Value::Null);
        let report =
            vault_arc.build_diagnostics_report(cyrano_status, opp2_status, local_server_running);
        serde_json::to_vec_pretty(&report)
            .map_err(|err| format!("Could not serialize diagnostics: {err}"))
    })
    .await
    .map_err(|err| format!("Diagnostics build task failed: {err}"))??;
    let stamp = now_iso().replace(':', "-");
    let suggested = format!("fency-diagnostics-{stamp}.json");

    let (tx, rx) = tokio::sync::oneshot::channel();
    app.dialog()
        .file()
        .add_filter("Diagnostics JSON", &["json"])
        .set_file_name(&suggested)
        .save_file(move |picked| {
            let _ = tx.send(picked);
        });
    let Some(file_path) = rx.await.ok().flatten() else {
        return Ok(ExportFileResult {
            saved: false,
            path: None,
        });
    };
    let dest = file_path
        .into_path()
        .map_err(|err| format!("Could not resolve diagnostics path: {err}"))?;
    let path_str = dest.to_string_lossy().into_owned();
    tokio::task::spawn_blocking(move || {
        write_bytes_atomic(&dest, &data, false)
            .map_err(|err| format!("Could not write diagnostics file: {err}"))
    })
    .await
    .map_err(|err| format!("Diagnostics save task failed: {err}"))??;
    Ok(ExportFileResult {
        saved: true,
        path: Some(path_str),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn vault_persists_migrates_mirrors_and_imports_20000_entries() {
        let app_dir = tempdir().unwrap();
        let usb_dir = tempdir().unwrap();
        let comp = "11111111-1111-4111-8111-111111111111";

        let vault = VaultManager::open(app_dir.path().to_path_buf(), false);
        vault
            .set_mirror_dir(Some(usb_dir.path().to_string_lossy().into_owned()))
            .unwrap();

        let entries: Vec<Entry> = (0..20_000)
            .map(|i| Entry {
                id: format!("acc.d1/{i:06}"),
                key: format!("event/ev1/bout/1/f{i}:g{i}"),
                value: json!({ "hits": [5, i % 5], "winner": "right" }),
                replaces: vec![],
                at: "2026-12-06T10:00:00Z".into(),
            })
            .collect();

        let arc = vault.get_or_open(comp).unwrap();
        let added = arc.lock().append_entries(entries).unwrap();
        assert_eq!(added, 20_000);

        let snap = vault.snapshot_competition(comp, "pre-de-draw").unwrap();
        assert_eq!(snap.entry_count, 20_000);
        assert!(snap.milestone);

        // Verify USB mirror received latest.fency and round-trips cleanly onto a blank spare laptop!
        let mirror_latest = usb_dir
            .path()
            .join(format!("{}/latest.fency", sanitize_slug("", comp)));
        assert!(mirror_latest.exists());
        let raw = fs::read(&mirror_latest).unwrap();
        let decoded = decode_and_verify_archive_bytes(&raw).unwrap();
        assert_eq!(decoded.entry_count, 20_000);

        let spare_dir = tempdir().unwrap();
        let spare_vault = VaultManager::open(spare_dir.path().to_path_buf(), false);
        let imported = spare_vault.import_archive(decoded).unwrap();
        assert_eq!(imported.competition_id, comp);
        assert_eq!(imported.added_entries, 20_000);
        assert_eq!(spare_vault.get_or_open(comp).unwrap().lock().len(), 20_000);
    }

    #[test]
    fn tournament_lock_and_today_competition_auto_pause_updates() {
        let app_dir = tempdir().unwrap();
        let vault = VaultManager::open(app_dir.path().to_path_buf(), false);
        assert!(!vault.should_pause_startup_updates());

        // Manual tournament lock pauses updates.
        vault.set_tournament_lock(true).unwrap();
        assert!(vault.should_pause_startup_updates());
        vault.set_tournament_lock(false).unwrap();
        assert!(!vault.should_pause_startup_updates());

        // A competition spanning today auto-pauses startup updates.
        let today: String = now_iso().chars().take(10).collect();
        let comp = "22222222-2222-4222-8222-222222222222";
        let arc = vault.get_or_open(comp).unwrap();
        let mut meta = LocalServerMeta::empty(comp);
        meta.competition = json!({ "id": comp, "name": "Today Open", "starts": today, "ends": today });
        let _ = arc.lock().refresh_meta(meta).unwrap();
        assert!(vault.should_pause_startup_updates());
    }

    #[test]
    fn unsynced_count_aggregates_across_competitions_and_clears_at_zero() {
        let app_dir = tempdir().unwrap();
        let vault = VaultManager::open(app_dir.path().to_path_buf(), false);
        assert_eq!(vault.total_unsynced_entries(), 0);

        vault.set_unsynced_count("comp-a", 12);
        vault.set_unsynced_count("comp-b", 5);
        assert_eq!(vault.total_unsynced_entries(), 17);

        vault.set_unsynced_count("comp-a", 0);
        assert_eq!(vault.total_unsynced_entries(), 5);

        vault.set_unsynced_count("../invalid", 99);
        assert_eq!(vault.total_unsynced_entries(), 5);
    }

    #[test]
    fn delete_competition_removes_directory_and_clears_unsynced_count() {
        let app_dir = tempdir().unwrap();
        let vault = VaultManager::open(app_dir.path().to_path_buf(), false);
        let comp = "33333333-3333-4333-8333-333333333333";

        let arc = vault.get_or_open(comp).unwrap();
        let _ = arc
            .lock()
            .append_entries(vec![Entry {
                id: "local.d1/000001".into(),
                key: "k1".into(),
                value: json!(1),
                replaces: vec![],
                at: "2026-12-07T09:00:00Z".into(),
            }])
            .unwrap();
        drop(arc);
        vault.set_unsynced_count(comp, 4);
        assert_eq!(vault.total_unsynced_entries(), 4);

        vault.delete_competition(comp).unwrap();
        assert_eq!(vault.total_unsynced_entries(), 0);
        assert!(!app_dir.path().join("vault").join(comp).exists());
    }
}
