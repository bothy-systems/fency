// local server (fency.local) authentication, join codes, rate limiting, role ACLs, and DOB redaction.
// Enforces the exact same structural entry hygiene and role constraints as fency.events' server.

use rand::Rng;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{HashMap, VecDeque};
use std::net::IpAddr;
use std::time::{Duration, Instant};

use crate::time::now_iso;
use crate::vault::store::{CaptainAllowlist, Entry, RefereeAllowlist};

/// Unambiguous Base31 alphabet (omits 0, O, 1, I, L) for short human-typeable venue join codes.
const CODE_ALPHABET: &[u8] = b"23456789ABCDEFGHJKMNPQRSTUVWXYZ";
const CODE_LEN: usize = 6;
const MAX_JOIN_FAILURES_PER_MIN: usize = 10;
/// Upper bound on distinct source IPs the limiter tracks at once. A venue LAN has
/// a few dozen real clients, so this is generous while capping memory even if an
/// attacker cycles source addresses (trivial over IPv6) to spam failed attempts.
const MAX_TRACKED_IPS: usize = 4096;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Role {
    Organizer,
    Desk,
    Referee,
    Display,
    Captain,
}

impl Role {
    pub fn prefix_tag(self) -> &'static str {
        match self {
            Role::Organizer => "d",
            Role::Desk => "c",
            Role::Referee => "r",
            Role::Display => "v",
            Role::Captain => "k",
        }
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct JoinCodes {
    pub organizer: String,
    pub desk: String,
    pub display: String,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Session {
    pub token: String,
    pub peer_id: String,
    pub role: Role,
    pub label: String,
    pub official_id: Option<String>,
    pub device_prefix: String,
    pub created_at: String,
    pub last_seen_at: String,
    pub entries_written: u64,
    pub revoked: bool,
    /// True only for the Host desktop webview's own internal loopback session.
    #[serde(default)]
    pub is_host: bool,
    /// Scoped event ID for Role::Captain sessions.
    #[serde(default)]
    pub team_event_id: Option<String>,
    /// Scoped team ID for Role::Captain sessions.
    #[serde(default)]
    pub team_id: Option<String>,
    /// 4-character captain code active when this session was unlocked (checked for revocation).
    #[serde(default)]
    pub captain_code: Option<String>,
}

/// Safe summary exposed to the Host UI (omits bearer secret).
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PublicSession {
    pub peer_id: String,
    pub role: Role,
    pub label: String,
    pub official_id: Option<String>,
    pub team_event_id: Option<String>,
    pub team_id: Option<String>,
    pub device_prefix: String,
    pub created_at: String,
    pub last_seen_at: String,
    pub entries_written: u64,
    pub revoked: bool,
    pub is_host: bool,
}

impl From<&Session> for PublicSession {
    fn from(s: &Session) -> Self {
        Self {
            peer_id: s.peer_id.clone(),
            role: s.role,
            label: s.label.clone(),
            official_id: s.official_id.clone(),
            team_event_id: s.team_event_id.clone(),
            team_id: s.team_id.clone(),
            device_prefix: s.device_prefix.clone(),
            created_at: s.created_at.clone(),
            last_seen_at: s.last_seen_at.clone(),
            entries_written: s.entries_written,
            revoked: s.revoked,
            is_host: s.is_host,
        }
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionStore {
    pub join_codes: JoinCodes,
    #[serde(default)]
    pub referee_codes: HashMap<String, String>,
    #[serde(default = "default_display_public")]
    pub display_public: bool,
    #[serde(default)]
    pub sessions: Vec<Session>,
}

fn default_display_public() -> bool {
    true
}

impl SessionStore {
    pub fn new() -> Self {
        Self {
            join_codes: JoinCodes {
                organizer: random_code(),
                desk: random_code(),
                display: random_code(),
            },
            referee_codes: HashMap::new(),
            display_public: true,
            sessions: Vec::new(),
        }
    }

    /// A name on a sheet is not an invitation. Keep existing codes for eligible
    /// accounts, and revoke a removed referee's sessions as well as their code.
    pub fn ensure_referee_codes(&mut self, referees: &[Value]) {
        let mut codes = HashMap::new();
        for r in referees {
            if r["desk"].as_bool().unwrap_or(false) || roster_only(r) {
                continue;
            }
            if let Some(id) = r["id"].as_str().filter(|id| !id.is_empty()) {
                let code = self.referee_codes.remove(id).unwrap_or_else(random_code);
                codes.insert(id.to_string(), code);
            }
        }
        self.referee_codes = codes;
        for session in &mut self.sessions {
            if session.role == Role::Referee
                && session
                    .official_id
                    .as_ref()
                    .is_none_or(|id| !self.referee_codes.contains_key(id))
            {
                session.revoked = true;
            }
        }
    }

    /// Ensures the Host desktop webview has a dedicated active loopback organizer session.
    pub fn ensure_host_session(&mut self, host_account: &str) -> Session {
        let prefix = format!("{host_account}.h-host");
        if let Some(existing) = self
            .sessions
            .iter_mut()
            .find(|s| s.is_host && !s.revoked)
        {
            existing.device_prefix = prefix;
            existing.last_seen_at = now_iso();
            return existing.clone();
        }
        let now = now_iso();
        let session = Session {
            token: random_hex(32),
            peer_id: "host".to_string(),
            role: Role::Organizer,
            label: "Host laptop".to_string(),
            official_id: None,
            device_prefix: prefix,
            created_at: now.clone(),
            last_seen_at: now,
            entries_written: 0,
            revoked: false,
            is_host: true,
            team_event_id: None,
            team_id: None,
            captain_code: None,
        };
        self.sessions.push(session.clone());
        session
    }

    /// Matches a normalized join code and returns `(Role, Option<official_id>)`.
    pub fn match_code(&self, raw: &str) -> Option<(Role, Option<String>)> {
        let code = normalize_code(raw);
        if code.len() != CODE_LEN {
            return None;
        }
        if code == self.join_codes.organizer {
            return Some((Role::Organizer, None));
        }
        if code == self.join_codes.desk {
            return Some((Role::Desk, None));
        }
        if code == self.join_codes.display {
            return Some((Role::Display, None));
        }
        for (official_id, ref_code) in &self.referee_codes {
            if code == *ref_code {
                return Some((Role::Referee, Some(official_id.clone())));
            }
        }
        None
    }

    /// Mints a new LAN peer session bound to `<hostAccount>.<roleTag>-<peer6>`.
    pub fn create_session(
        &mut self,
        host_account: &str,
        role: Role,
        label: String,
        official_id: Option<String>,
    ) -> Session {
        let peer_id = random_code().to_lowercase();
        let device_prefix = format!("{host_account}.{}-{peer_id}", role.prefix_tag());
        let now = now_iso();
        let clean_label = label.trim().chars().take(60).collect::<String>();
        let session = Session {
            token: random_hex(32),
            peer_id,
            role,
            label: if clean_label.is_empty() {
                format!("{role:?}")
            } else {
                clean_label
            },
            official_id,
            device_prefix,
            created_at: now.clone(),
            last_seen_at: now,
            entries_written: 0,
            revoked: false,
            is_host: false,
            team_event_id: None,
            team_id: None,
            captain_code: None,
        };
        self.sessions.push(session.clone());
        session
    }

    /// Mints a captain session scoped to one event + team + current 4-character team code.
    pub fn create_captain_session(
        &mut self,
        host_account: &str,
        event_id: String,
        team_id: String,
        team_name: String,
        captain_code: String,
    ) -> Session {
        let peer_id = random_code().to_lowercase();
        let device_prefix = format!("{host_account}.k-{peer_id}");
        let now = now_iso();
        let clean_label = team_name.trim().chars().take(60).collect::<String>();
        let session = Session {
            token: random_hex(32),
            peer_id,
            role: Role::Captain,
            label: if clean_label.is_empty() {
                "Captain".to_string()
            } else {
                clean_label
            },
            official_id: None,
            device_prefix,
            created_at: now.clone(),
            last_seen_at: now,
            entries_written: 0,
            revoked: false,
            is_host: false,
            team_event_id: Some(event_id),
            team_id: Some(team_id),
            captain_code: Some(captain_code),
        };
        self.sessions.push(session.clone());
        session
    }

    pub fn authenticate(&mut self, token: &str) -> Option<Session> {
        let found = self
            .sessions
            .iter_mut()
            .find(|s| !s.revoked && constant_time_eq(&s.token, token))?;
        found.last_seen_at = now_iso();
        Some(found.clone())
    }

    pub fn record_writes(&mut self, peer_id: &str, count: u64) {
        if let Some(s) = self.sessions.iter_mut().find(|s| s.peer_id == peer_id) {
            s.entries_written += count;
            s.last_seen_at = now_iso();
        }
    }

    pub fn revoke(&mut self, peer_id: &str) -> bool {
        if let Some(s) = self
            .sessions
            .iter_mut()
            .find(|s| s.peer_id == peer_id && !s.is_host)
        {
            s.revoked = true;
            true
        } else {
            false
        }
    }

    pub fn rotate_codes(&mut self, target: Option<&str>, official_id: Option<&str>) {
        match target {
            Some("organizer") => self.join_codes.organizer = random_code(),
            Some("desk") => self.join_codes.desk = random_code(),
            Some("display") => self.join_codes.display = random_code(),
            Some("referee") => {
                if let Some(id) = official_id {
                    if let Some(code) = self.referee_codes.get_mut(id) {
                        *code = random_code();
                    }
                } else {
                    for code in self.referee_codes.values_mut() {
                        *code = random_code();
                    }
                }
            }
            _ => {
                self.join_codes.organizer = random_code();
                self.join_codes.desk = random_code();
                self.join_codes.display = random_code();
                for code in self.referee_codes.values_mut() {
                    *code = random_code();
                }
            }
        }
    }
}

pub struct RateLimiter {
    attempts: HashMap<IpAddr, VecDeque<Instant>>,
}

impl RateLimiter {
    pub fn new() -> Self {
        Self {
            attempts: HashMap::new(),
        }
    }

    pub fn is_limited(&mut self, ip: IpAddr) -> bool {
        let cutoff = Instant::now() - Duration::from_secs(60);
        // Never insert on a read: an untracked IP (every first attempt, and every
        // successful join) must not leave an entry behind to accumulate.
        let Some(queue) = self.attempts.get_mut(&ip) else {
            return false;
        };
        while queue.front().is_some_and(|t| *t < cutoff) {
            queue.pop_front();
        }
        if queue.is_empty() {
            self.attempts.remove(&ip);
            return false;
        }
        queue.len() >= MAX_JOIN_FAILURES_PER_MIN
    }

    pub fn record_failure(&mut self, ip: IpAddr) {
        let now = Instant::now();
        let cutoff = now - Duration::from_secs(60);
        if !self.attempts.contains_key(&ip) && self.attempts.len() >= MAX_TRACKED_IPS {
            // Table full: first drop every IP whose latest failure has aged out.
            self.attempts
                .retain(|_, queue| queue.back().is_some_and(|t| *t >= cutoff));
            // Still full of live attackers: do not grow. Tracked IPs stay limited;
            // an untracked IP simply is not throttled this minute. Memory stays bounded.
            if self.attempts.len() >= MAX_TRACKED_IPS {
                return;
            }
        }
        let queue = self.attempts.entry(ip).or_default();
        while queue.front().is_some_and(|t| *t < cutoff) {
            queue.pop_front();
        }
        queue.push_back(now);
    }
}

pub(super) fn roster_only(person: &Value) -> bool {
    let email = person["email"].as_str().unwrap_or("").trim();
    person["rosterOnly"].as_bool().unwrap_or(false) || email.is_empty() || email.ends_with(".invalid")
}

pub fn normalize_code(raw: &str) -> String {
    raw.chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .map(|c| c.to_ascii_uppercase())
        .collect()
}

pub fn random_code() -> String {
    let mut rng = rand::rng();
    (0..CODE_LEN)
        .map(|_| {
            let idx = rng.random_range(0..CODE_ALPHABET.len());
            CODE_ALPHABET[idx] as char
        })
        .collect()
}

pub fn random_hex(bytes: usize) -> String {
    let mut rng = rand::rng();
    let mut out = String::with_capacity(bytes * 2);
    for _ in 0..bytes {
        let b: u8 = rng.random();
        out.push_str(&format!("{b:02x}"));
    }
    out
}

fn constant_time_eq(a: &str, b: &str) -> bool {
    if a.len() != b.len() {
        return false;
    }
    a.bytes()
        .zip(b.bytes())
        .fold(0u8, |acc, (x, y)| acc | (x ^ y))
        == 0
}

/// Validates structural entry hygiene matching `apps/fency/events/src/lib/server/log.ts`.
pub fn is_valid_entry(entry: &Entry) -> bool {
    valid_text(&entry.id, 80)
        && valid_text(&entry.key, 200)
        && entry.replaces.iter().all(|r| valid_text(r, 80))
        && storable_value(&entry.value)
}

fn valid_text(s: &str, max: usize) -> bool {
    !s.is_empty() && s.len() <= max && !s.contains('\0')
}

fn storable_value(v: &Value) -> bool {
    match v {
        Value::String(s) => !s.contains('\0'),
        Value::Array(items) => items.iter().all(storable_value),
        Value::Object(map) => map
            .iter()
            .all(|(k, val)| !k.contains('\0') && storable_value(val)),
        _ => true,
    }
}

/// Validates that `entry.id` is owned by `session` (or, for the Host's uplink bridge, any entry
/// under the competition's host account or synced from cloud).
pub fn entry_id_allowed(session: &Session, entry_id: &str) -> bool {
    if session.is_host {
        // Host loopback writes its own entries AND relays cloud-origin entries into the local server.
        return !entry_id.is_empty() && entry_id.len() <= 80;
    }
    let expected = format!("{}-", session.device_prefix);
    entry_id.starts_with(&expected) || entry_id.starts_with(&format!("{}/", session.device_prefix))
}

fn is_uuid_segment(s: &str) -> bool {
    s.len() == 36
        && s.bytes()
            .all(|b| b.is_ascii_hexdigit() || b == b'-')
}

fn is_event_kind(key: &str, kinds: &[&str]) -> bool {
    let mut parts = key.splitn(4, '/');
    let Some("event") = parts.next() else {
        return false;
    };
    let Some(ev) = parts.next() else {
        return false;
    };
    let Some(kind) = parts.next() else {
        return false;
    };
    let Some(rest) = parts.next() else {
        return false;
    };
    is_uuid_segment(ev) && !rest.is_empty() && kinds.contains(&kind)
}

/// Enforces role + per-referee write ACLs matching `apps/fency/events/src/routes/referee/[id=uuid]/log/+server.ts`.
pub fn key_allowed(
    session: &Session,
    permissions: &HashMap<String, RefereeAllowlist>,
    key: &str,
) -> bool {
    match session.role {
        Role::Organizer => true,
        Role::Desk => is_event_kind(key, &["present", "memberPresent"]),
        Role::Referee => {
            if !is_event_kind(
                key,
                &["bout", "de", "card", "leg", "boutLeg", "matchMeta", "lineup"],
            ) {
                return false;
            }
            let Some(official_id) = session.official_id.as_deref() else {
                return false;
            };
            let Some(allow) = permissions.get(official_id) else {
                return false;
            };
            allow.exact.iter().any(|k| k == key)
                || allow.prefixes.iter().any(|p| key.starts_with(p))
        }
        Role::Display | Role::Captain => false,
    }
}

/// Resolves the causal CRDT head value for every key in `entries` (skipping replaced entries).
pub fn resolve_log_state(entries: &[Entry]) -> HashMap<String, Value> {
    let mut replaced: std::collections::HashSet<&str> = std::collections::HashSet::new();
    for entry in entries {
        for prev in &entry.replaces {
            replaced.insert(prev.as_str());
        }
    }
    let mut heads: HashMap<String, Value> = HashMap::new();
    for entry in entries {
        if replaced.contains(entry.id.as_str()) {
            continue;
        }
        heads.insert(entry.key.clone(), entry.value.clone());
    }
    heads
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct LogTeamInfo {
    pub id: String,
    pub name: String,
    pub club: String,
    pub nation: String,
    pub captain_code: String,
}

/// Reads active (non-null) teams for `event_id` from the resolved CRDT log state.
pub fn current_teams_in_log(entries: &[Entry], event_id: &str) -> Vec<LogTeamInfo> {
    let state = resolve_log_state(entries);
    let prefix = format!("event/{event_id}/team/");
    let mut teams: Vec<LogTeamInfo> = state
        .iter()
        .filter_map(|(k, v)| {
            let team_id = k.strip_prefix(&prefix)?;
            if team_id.is_empty() || team_id.contains('/') {
                return None;
            }
            let obj = v.as_object()?;
            let name = obj.get("name").and_then(Value::as_str)?.trim().to_string();
            if name.is_empty() {
                return None;
            }
            let club = obj
                .get("club")
                .and_then(Value::as_str)
                .unwrap_or("")
                .trim()
                .to_string();
            let nation = obj
                .get("nation")
                .and_then(Value::as_str)
                .unwrap_or("")
                .trim()
                .to_string();
            let captain_code = obj
                .get("captainCode")
                .and_then(Value::as_str)
                .map(normalize_code)
                .unwrap_or_default();
            Some(LogTeamInfo {
                id: team_id.to_string(),
                name,
                club,
                nation,
                captain_code,
            })
        })
        .collect();
    teams.sort_by_key(|a| a.name.to_lowercase());
    teams
}

/// Verifies a captain session's stored 4-char code still matches the team's current `captainCode`
/// in a pre-resolved team list (so rotating a team's code immediately revokes existing sessions).
pub fn captain_session_matches_teams(teams: &[LogTeamInfo], session: &Session) -> bool {
    let (Some(team_id), Some(code)) = (
        session.team_id.as_deref(),
        session.captain_code.as_deref(),
    ) else {
        return false;
    };
    if code.is_empty() {
        return false;
    }
    teams
        .iter()
        .find(|t| t.id == team_id)
        .is_some_and(|t| !t.captain_code.is_empty() && constant_time_eq(&t.captain_code, code))
}

fn fixture_side_matches_team(fixture: &Value, team_id: &str, side: &str) -> bool {
    match side {
        "0" => fixture.get("home").and_then(Value::as_str) == Some(team_id),
        "1" => fixture.get("away").and_then(Value::as_str) == Some(team_id),
        _ => false,
    }
}

fn fixture_owns_weapon_match(
    state: &HashMap<String, Value>,
    event_id: &str,
    team_id: &str,
    match_id: &str,
    side: &str,
) -> bool {
    let fixture_prefix = format!("event/{event_id}/fixture/");
    state.iter().any(|(k, v)| {
        if !k.starts_with(&fixture_prefix) || !fixture_side_matches_team(v, team_id, side) {
            return false;
        }
        v.get("weaponMatches")
            .and_then(Value::as_object)
            .is_some_and(|wm| wm.values().any(|id| id.as_str() == Some(match_id)))
    })
}

/// Enforces captain write ACLs offline (mirrors `captainAllowedKeys` in `@fency/rules/permissions`):
/// - `event/<ev>/defaultLineup/<teamId>` (own active team only)
/// - `event/<ev>/memberPresent/<teamId>/<memberId>` (own active team only)
/// - `event/<ev>/lineup/<matchId>/<0|1>` (ONLY own side via fixture ownership or host-synced
///   `captain_permissions`, and only while unlocked and before leg 1 or any boutLeg is recorded)
/// - `event/<ev>/approval/<fixtureId>/<0|1>` (ONLY own side of `fixture/<fixtureId>`)
pub fn captain_key_allowed(
    state: &HashMap<String, Value>,
    captain_permissions: &HashMap<String, CaptainAllowlist>,
    event_id: &str,
    team_id: &str,
    key: &str,
) -> bool {
    let prefix = format!("event/{event_id}/");
    let Some(rest) = key.strip_prefix(&prefix) else {
        return false;
    };
    let team_exists = state
        .get(&format!("event/{event_id}/team/{team_id}"))
        .is_some_and(|v| !v.is_null());
    if !team_exists {
        return false;
    }
    if rest == format!("defaultLineup/{team_id}") {
        return true;
    }
    if let Some(member_id) = rest.strip_prefix(&format!("memberPresent/{team_id}/")) {
        if member_id.is_empty() || member_id.contains('/') {
            return false;
        }
        let member_prefix = format!("event/{event_id}/member/{team_id}/");
        let has_roster = state
            .iter()
            .any(|(k, v)| k.starts_with(&member_prefix) && !v.is_null());
        if has_roster {
            let member_key = format!("{member_prefix}{member_id}");
            return state.get(&member_key).is_some_and(|v| !v.is_null());
        }
        return true;
    }
    if let Some(after_lineup) = rest.strip_prefix("lineup/") {
        let Some((match_id, side)) = after_lineup.rsplit_once('/') else {
            return false;
        };
        if match_id.is_empty() || (side != "0" && side != "1") {
            return false;
        }
        // Always refuse writes once the match has started or the lineup is locked. A relay starts
        // with leg 1. The bouts of a best of 9 are fenced in any order, so any of them will do.
        let leg1_key = format!("event/{event_id}/leg/{match_id}/1");
        if state.get(&leg1_key).is_some_and(|v| !v.is_null()) {
            return false;
        }
        if (1..=9).any(|bout| {
            state
                .get(&format!("event/{event_id}/boutLeg/{match_id}/{bout}"))
                .is_some_and(|v| !v.is_null())
        }) {
            return false;
        }
        if state
            .get(key)
            .and_then(|v| v.get("locked"))
            .and_then(Value::as_bool)
            == Some(true)
        {
            return false;
        }
        if fixture_owns_weapon_match(state, event_id, team_id, match_id, side) {
            return true;
        }
        let perm_key = format!("{event_id}:{team_id}");
        if let Some(allow) = captain_permissions.get(&perm_key) {
            return allow.exact.iter().any(|k| k == key);
        }
        return false;
    }
    if let Some(after_approval) = rest.strip_prefix("approval/") {
        let Some((fixture_id, side)) = after_approval.rsplit_once('/') else {
            return false;
        };
        if fixture_id.is_empty() || (side != "0" && side != "1") {
            return false;
        }
        let fixture_key = format!("event/{event_id}/fixture/{fixture_id}");
        return state
            .get(&fixture_key)
            .is_some_and(|fixture| fixture_side_matches_team(fixture, team_id, side));
    }
    false
}

/// Never send organizer decisions to staff or captain devices.
pub fn staff_entry(entry: Entry) -> Option<Entry> {
    if matches!(entry.key.split('/').nth(2), Some("incident" | "entryReview")) {
        return None;
    }
    Some(redact_dob(entry))
}

/// Redacts sensitive fields (`dob` from `fencer/*` and `member/*`, and `captainCode` from
/// `team/*`, and `person`, who isn't entered, from `card/*`) before returning log entries to non-organizer roles.
fn redact_dob(mut entry: Entry) -> Entry {
    if is_event_kind(&entry.key, &["fencer", "member"])
        && let Value::Object(ref mut map) = entry.value
    {
        map.remove("dob");
    } else if is_event_kind(&entry.key, &["team"])
        && let Value::Object(ref mut map) = entry.value
    {
        map.remove("captainCode");
    } else if is_event_kind(&entry.key, &["card"])
        && let Value::Object(ref mut map) = entry.value
    {
        map.remove("person");
    }
    entry
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn roster_changes_revoke_phone_access_and_never_grant_it_to_names_only() {
        let mut store = SessionStore::new();
        store.ensure_referee_codes(&[
            json!({"id":"active","email":"ref@example.org"}),
            json!({"id":"desk","email":"desk@example.org","desk":true}),
            json!({"id":"local","email":""}),
            json!({"id":"import","email":"sample@fie-xml.invalid"}),
        ]);
        store.rotate_codes(Some("referee"), Some("local"));
        assert_eq!(store.referee_codes.len(), 1);
        let old_code = store.referee_codes["active"].clone();
        let phone = store.create_session("host", Role::Referee, "Ref".into(), Some("active".into()));
        store.ensure_referee_codes(&[]);
        assert!(store.match_code(&old_code).is_none());
        assert!(store.authenticate(&phone.token).is_none());
    }

    #[test]
    fn join_codes_match_and_enforce_role_acls_and_dob_redaction() {
        let mut store = SessionStore::new();
        let ref_id = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
        store.ensure_referee_codes(&[json!({ "id": ref_id, "name": "Jane Ref", "email": "jane@example.org" })]);

        let org_code = store.join_codes.organizer.clone();
        let dashed = format!("{}-{}", &org_code[..3], &org_code[3..]);
        assert_eq!(store.match_code(&dashed), Some((Role::Organizer, None)));

        let ref_code = store.referee_codes.get(ref_id).unwrap().clone();
        assert_eq!(
            store.match_code(&ref_code),
            Some((Role::Referee, Some(ref_id.to_string())))
        );

        let host_acc = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
        let ref_session = store.create_session(
            host_acc,
            Role::Referee,
            "Jane Phone".into(),
            Some(ref_id.to_string()),
        );
        assert!(ref_session.device_prefix.starts_with(&format!("{host_acc}.r-")));
        assert!(entry_id_allowed(
            &ref_session,
            &format!("{}-ab12/000001", ref_session.device_prefix)
        ));
        assert!(!entry_id_allowed(&ref_session, "other.x/000001"));

        let ev = "11111111-1111-4111-8111-111111111111";
        let allowed_bout = format!("event/{ev}/bout/1/a:b");
        let denied_bout = format!("event/{ev}/bout/1/c:d");
        let card_key = format!("event/{ev}/card/c1");
        let bout_leg_key = format!("event/{ev}/boutLeg/m1/1");
        let present_key = format!("event/{ev}/present/a");

        let mut perms = HashMap::new();
        perms.insert(
            ref_id.to_string(),
            RefereeAllowlist {
                exact: vec![allowed_bout.clone()],
                prefixes: vec![format!("event/{ev}/card/"), format!("event/{ev}/boutLeg/m1/")],
            },
        );
        assert!(key_allowed(&ref_session, &perms, &allowed_bout));
        assert!(key_allowed(&ref_session, &perms, &card_key));
        assert!(key_allowed(&ref_session, &perms, &bout_leg_key));
        assert!(!key_allowed(&ref_session, &perms, &denied_bout));
        assert!(!key_allowed(&ref_session, &perms, &present_key));

        let desk_session = store.create_session(host_acc, Role::Desk, "Desk".into(), None);
        assert!(key_allowed(&desk_session, &perms, &present_key));
        assert!(!key_allowed(&desk_session, &perms, &allowed_bout));

        let fencer_entry = Entry {
            id: "x/1".into(),
            key: format!("event/{ev}/fencer/f1"),
            value: json!({ "given": "Alice", "dob": "2001-05-05" }),
            replaces: vec![],
            at: now_iso(),
        };
        let decision = Entry {
            key: format!("event/{ev}/incident/m1"),
            ..fencer_entry.clone()
        };
        assert!(staff_entry(decision).is_none());
        let review = Entry {
            key: format!("event/{ev}/entryReview/a/self"),
            ..fencer_entry.clone()
        };
        assert!(staff_entry(review).is_none());
        let redacted = staff_entry(fencer_entry).unwrap();
        assert!(redacted.value.get("dob").is_none());
        assert_eq!(redacted.value.get("given"), Some(&json!("Alice")));

        let member_entry = Entry {
            id: "x/2".into(),
            key: format!("event/{ev}/member/team-a/m1"),
            value: json!({ "given": "Bob", "dob": "2000-01-02" }),
            replaces: vec![],
            at: now_iso(),
        };
        let redacted_member = redact_dob(member_entry);
        assert!(redacted_member.value.get("dob").is_none());
        assert_eq!(redacted_member.value.get("given"), Some(&json!("Bob")));

        let team_entry = Entry {
            id: "x/3".into(),
            key: format!("event/{ev}/team/team-a"),
            value: json!({ "name": "Cambridge 1", "captainCode": "K7P2" }),
            replaces: vec![],
            at: now_iso(),
        };
        let redacted_team = redact_dob(team_entry);
        assert!(redacted_team.value.get("captainCode").is_none());
        assert_eq!(redacted_team.value.get("name"), Some(&json!("Cambridge 1")));

        let card = redact_dob(Entry {
            id: "x/4".into(),
            key: format!("event/{ev}/card/c1"),
            value: json!({ "fencer": "off-piste", "person": "Pat Coach", "colour": "yellow" }),
            replaces: vec![],
            at: now_iso(),
        });
        assert!(card.value.get("person").is_none());
        assert_eq!(card.value.get("colour"), Some(&json!("yellow")));
    }

    #[test]
    fn captain_acls_enforce_team_ownership_and_bout_leg_locks() {
        let ev = "11111111-1111-4111-8111-111111111111";
        let mut state: HashMap<String, Value> = HashMap::new();
        state.insert(
            format!("event/{ev}/team/team-a"),
            json!({ "name": "Team A", "captainCode": "AAAA" }),
        );
        state.insert(
            format!("event/{ev}/team/team-b"),
            json!({ "name": "Team B", "captainCode": "BBBB" }),
        );
        state.insert(
            format!("event/{ev}/fixture/fx1"),
            json!({
                "home": "team-a",
                "away": "team-b",
                "weaponMatches": { "foil": "mf", "epee": "me" }
            }),
        );

        let mut cap_perms: HashMap<String, CaptainAllowlist> = HashMap::new();
        cap_perms.insert(
            format!("{ev}:team-a"),
            CaptainAllowlist {
                exact: vec![format!("event/{ev}/lineup/de-1/0")],
            },
        );

        // Own fixture weapon match & approval allowed; rival side & unknown match denied.
        assert!(captain_key_allowed(
            &state,
            &cap_perms,
            ev,
            "team-a",
            &format!("event/{ev}/lineup/mf/0")
        ));
        assert!(!captain_key_allowed(
            &state,
            &cap_perms,
            ev,
            "team-a",
            &format!("event/{ev}/lineup/mf/1")
        ));
        assert!(!captain_key_allowed(
            &state,
            &cap_perms,
            ev,
            "team-a",
            &format!("event/{ev}/lineup/other-match/0")
        ));
        assert!(captain_key_allowed(
            &state,
            &cap_perms,
            ev,
            "team-a",
            &format!("event/{ev}/approval/fx1/0")
        ));
        assert!(!captain_key_allowed(
            &state,
            &cap_perms,
            ev,
            "team-a",
            &format!("event/{ev}/approval/fx1/1")
        ));

        // Host-synced DE allowlist works, and any boutLeg immediately locks it even before host refreshes.
        assert!(captain_key_allowed(
            &state,
            &cap_perms,
            ev,
            "team-a",
            &format!("event/{ev}/lineup/de-1/0")
        ));
        for bout in 1..=9 {
            // Any bout can be fenced first. Taking its score back reopens the lineup.
            let bout_key = format!("event/{ev}/boutLeg/de-1/{bout}");
            state.insert(bout_key.clone(), json!({ "hits": [5, 2], "winner": 0 }));
            assert!(!captain_key_allowed(
                &state,
                &cap_perms,
                ev,
                "team-a",
                &format!("event/{ev}/lineup/de-1/0")
            ));
            state.insert(bout_key, Value::Null);
            assert!(captain_key_allowed(
                &state,
                &cap_perms,
                ev,
                "team-a",
                &format!("event/{ev}/lineup/de-1/0")
            ));
        }
    }

    #[test]
    fn rate_limiter_blocks_after_threshold() {
        let mut rl = RateLimiter::new();
        let ip: IpAddr = "192.168.1.42".parse().unwrap();
        for _ in 0..MAX_JOIN_FAILURES_PER_MIN {
            assert!(!rl.is_limited(ip));
            rl.record_failure(ip);
        }
        assert!(rl.is_limited(ip));
    }

    #[test]
    fn rate_limiter_does_not_grow_on_reads_or_beyond_the_cap() {
        let mut rl = RateLimiter::new();
        // Checking (and succeeding, i.e. never failing) from many IPs must leave
        // nothing behind: the table only tracks IPs that actually failed.
        for i in 0..10_000u32 {
            let ip: IpAddr = std::net::Ipv4Addr::from(i).into();
            assert!(!rl.is_limited(ip));
        }
        assert!(rl.attempts.is_empty());

        // An attacker cycling source IPs with failed attempts cannot grow memory
        // past the cap.
        for i in 0..(MAX_TRACKED_IPS as u32 + 500) {
            let ip: IpAddr = std::net::Ipv4Addr::from(i).into();
            rl.record_failure(ip);
        }
        assert!(rl.attempts.len() <= MAX_TRACKED_IPS);
    }
}
