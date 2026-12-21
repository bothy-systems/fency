// Access policy for both MQTT transports. The desktop and its federation bridge are
// trusted local publishers. Remote users never get desktop management permissions.
use crate::vault::io::{sha256_hex, write_bytes_atomic_private};
use serde::{Deserialize, Serialize};
use std::borrow::Cow;
use std::path::Path;

#[derive(Clone, Copy, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum Role {
    Machine,
    Scoresheet,
    Display,
    Admin,
    Remote,
    Var,
    Software,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct User {
    pub username: String,
    role: Role,
    // An empty list explicitly selects all pistes.
    pistes: Vec<String>,
    // Absent = original role policy. Empty lists deliberately grant nothing.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    topics: Option<Grants>,
}

// OpenPiste Level 2 §§6, 23, 30.3. A namespace grant also covers extensions,
// whereas choosing individual messages only grants exact four-level topics.
const NAMESPACES: &[(&str, &[&str])] = &[
    (
        "apparatus",
        &[
            "connection",
            "lights",
            "clock",
            "blade_contact",
            "contacts",
            "score",
            "state",
            "fencers",
            "match",
            "uw2f",
            "medical",
            "video_review",
            "control",
            "capabilities",
        ],
    ),
    (
        "software",
        &[
            "connection",
            "clock",
            "score",
            "fencers",
            "match",
            "record",
            "uw2f",
            "control",
        ],
    ),
    ("scoresheet", &["event", "record", "control"]),
    ("remote", &["control", "oprcp"]),
    ("var", &["connection", "video_review", "control"]),
];

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Grants {
    subscribe: Vec<String>,
    publish: Vec<String>,
}

impl Grants {
    fn matches(&self, source: &str, kind: &str, nested: bool, publish: bool) -> bool {
        let grants = if publish {
            &self.publish
        } else {
            &self.subscribe
        };
        grants.iter().any(|rule| {
            rule.split_once('/').is_some_and(|(namespace, message)| {
                namespace == source && (message == "#" || (!nested && message == kind))
            })
        })
    }

    // Root, piste and filter syntax have already been checked. Compare
    // the relative publisher/message filter with each permitted subtree.
    fn intersects(&self, source: &str, filter: &str) -> bool {
        self.subscribe.iter().any(|rule| {
            if let Some(namespace) = rule.strip_suffix("/#") {
                source == "+" || source == namespace
            } else {
                crate::opp2_broker::match_topic_filter(filter, rule)
            }
        })
    }
}

#[derive(Serialize)]
struct Preset {
    role: Role,
    defaults: Grants,
    available: Grants,
}

impl Role {
    fn can_publish(self, source: &str) -> bool {
        match self {
            Role::Admin => true,
            Role::Machine => source == "apparatus",
            Role::Scoresheet => source == "scoresheet",
            Role::Remote => source == "remote",
            Role::Var => source == "var",
            Role::Software => source == "software",
            Role::Display => false,
        }
    }

    fn preset(self) -> Preset {
        let mut defaults = Grants::default();
        let mut available = Grants::default();
        for &(source, kinds) in NAMESPACES {
            let group = format!("{source}/#");
            if self.can_publish(source) {
                defaults.publish.push(group.clone());
            }
            if self == Role::Display {
                for kind in kinds {
                    if self.readable(source, kind) {
                        available.subscribe.push(format!("{source}/{kind}"));
                    }
                }
            } else {
                available.subscribe.push(group.clone());
                if self.readable(source, "#") {
                    defaults.subscribe.push(group);
                }
            }
        }
        if self == Role::Display {
            defaults.subscribe = available.subscribe.clone();
        }
        available.publish = defaults.publish.clone();
        Preset {
            role: self,
            defaults,
            available,
        }
    }

    fn readable(self, source: &str, kind: &str) -> bool {
        match self {
            Role::Admin | Role::Software => true,
            Role::Machine => matches!(source, "software" | "remote" | "+"),
            Role::Scoresheet => matches!(source, "apparatus" | "software" | "+"),
            Role::Remote => matches!(source, "apparatus" | "software" | "remote" | "+"),
            Role::Var => matches!(
                source,
                "apparatus" | "software" | "scoresheet" | "var" | "+"
            ),
            Role::Display => {
                // The board reads start/pause/end events from the apparatus plus §17 slot
                // records and apparatus/software medical timers.
                (source == "apparatus" && kind == "control")
                    || matches!(source, "apparatus" | "software" | "+")
                        && matches!(
                            kind,
                            "fencers"
                                | "match"
                                | "score"
                                | "lights"
                                | "clock"
                                | "state"
                                | "uw2f"
                                | "connection"
                                | "record"
                                | "medical"
                                | "+"
                                | "#"
                        )
            }
        }
    }
}

fn strip_licences(value: &mut serde_json::Value) {
    match value {
        serde_json::Value::Object(map) => {
            map.remove("licence");
            map.values_mut().for_each(strip_licences);
        }
        serde_json::Value::Array(items) => items.iter_mut().for_each(strip_licences),
        _ => {}
    }
}

fn is_level3_topic(parts: &[&str]) -> bool {
    let ["openpiste", tid, rest @ ..] = parts else {
        return false;
    };
    if tid.is_empty()
        || *tid == "_provision"
        || rest.is_empty()
        || parts
            .iter()
            .any(|s| s.is_empty() || s.contains('+') || s.contains('#'))
    {
        return false;
    }
    match rest {
        ["meta" | "pistes" | "officials" | "identity"] => true,
        ["match", match_id] => !match_id.is_empty(),
        ["competition", sub @ ..] => !sub.is_empty(),
        _ => false,
    }
}

fn is_level3_filter(levels: &[&str]) -> bool {
    let ["openpiste", tid, rest @ ..] = levels else {
        return false;
    };
    if tid.is_empty()
        || *tid == "_provision"
        || rest.is_empty()
        || rest.iter().any(|s| s.is_empty())
    {
        return false;
    }
    matches!(
        rest,
        ["#"] | ["meta" | "pistes" | "officials" | "identity"] | ["match", _] | ["competition", ..]
    )
}

impl User {
    /// Synthetic read-only `Role::Display` identity assigned to unauthenticated
    /// subscribers when OpenPiste Level 2 §30.2 asymmetric access (`anonymous_read`)
    /// is enabled. Empty username cannot collide with any validated account.
    pub fn anonymous_display() -> Self {
        Self {
            username: String::new(),
            role: Role::Display,
            pistes: Vec::new(),
            topics: None,
        }
    }

    pub fn is_anonymous_reader(&self) -> bool {
        self.username.is_empty() && self.role == Role::Display
    }

    fn validate(&self) -> Result<(), String> {
        if self.username.is_empty()
            || self.username.len() > 64
            || !self
                .username
                .bytes()
                .all(|c| c.is_ascii_alphanumeric() || b"._-".contains(&c))
        {
            return Err(
                "Use 1–64 letters (A–Z), numbers, dots, underscores or hyphens for the username."
                    .into(),
            );
        }
        if self.pistes.iter().any(|p| {
            p.is_empty()
                || p == "_provision"
                || p.len() > 128
                || p.contains(['/', '#', '+', ','])
                || p.chars().any(|c| c.is_control() || c.is_whitespace())
        }) {
            return Err("Enter exact piste IDs without spaces, slashes or wildcards.".into());
        }
        if let Some(grants) = &self.topics {
            let allowed = self.role.preset().available;
            for (rules, options) in [
                (&grants.publish, &allowed.publish),
                (&grants.subscribe, &allowed.subscribe),
            ] {
                for rule in rules {
                    let Some((source, kind)) = rule.split_once('/') else {
                        return Err("Invalid OPP2 topic.".into());
                    };
                    if !NAMESPACES.iter().any(|&(name, kinds)| {
                        source == name && (kind == "#" || kinds.contains(&kind))
                    }) || !options
                        .iter()
                        .any(|option| option == rule || option.strip_suffix("/#") == Some(source))
                    {
                        return Err("Topic outside this OPP2 role.".into());
                    }
                }
            }
        }
        Ok(())
    }

    // Level 3 discovery and board subscriptions (OpenPiste §§5, 8-18, 20, 31.5).
    // A tournament ID is not a piste. Never grant arbitrary subtrees based on it.
    fn board_path<'a>(&self, levels: &'a [&'a str]) -> Option<&'a [&'a str]> {
        if self.topics.is_some() || self.role != Role::Display {
            return None;
        }
        let (is_cloud, path) = match levels {
            ["openpiste", country, year, month, day, tid, rest @ ..]
                if !country.is_empty()
                    && *country != "_provision"
                    && !tid.is_empty()
                    && *tid != "_provision"
                    && [year, month, day].iter().all(|v| {
                        **v == "+" || (!v.is_empty() && v.bytes().all(|c| c.is_ascii_digit()))
                    }) =>
            {
                if let [piste, "#"] = rest
                    && !piste.is_empty()
                    && *piste != "_provision"
                    && (*piste == "+"
                        || self.pistes.is_empty()
                        || self.pistes.iter().any(|p| p == piste))
                {
                    return Some(rest);
                }
                if let [piste, source, kind, tail @ ..] = rest
                    && !piste.is_empty()
                    && *piste != "_provision"
                    && !source.is_empty()
                    && !kind.is_empty()
                    && !tail.iter().any(|s| s.is_empty())
                    && (*piste == "+"
                        || self.pistes.is_empty()
                        || self.pistes.iter().any(|p| p == piste))
                    && self.role.readable(source, kind)
                {
                    return Some(rest);
                }
                (true, rest)
            }
            ["openpiste", tid, rest @ ..] if !tid.is_empty() && *tid != "_provision" => {
                (false, rest)
            }
            _ => return None,
        };
        if path.is_empty() || path.iter().any(|s| s.is_empty()) {
            return None;
        }
        match path {
            ["#"] if is_cloud => Some(path),
            ["meta" | "pistes" | "officials" | "identity"]
            | ["match", _]
            | ["competition", "#"]
            | ["competition", _, "#"]
            | ["competition", _, "meta" | "athletes"]
            | ["competition", _, "phase", _, "#"]
            | ["competition", _, "phase", _, "meta" | "ranking" | "tableau"]
            | ["competition", _, "phase", _, "pool", _, "#"]
            | [
                "competition",
                _,
                "phase",
                _,
                "pool",
                _,
                "composition" | "results",
            ] => Some(path),
            _ => None,
        }
    }

    // The same projection applies to retained replay and live delivery. A scoped
    // display never gets tournament-wide results, rosters or other pistes' bouts.
    pub fn delivery<'a>(&self, topic: &str, payload: &'a [u8]) -> Option<Cow<'a, [u8]>> {
        if self.role == Role::Display {
            let levels: Vec<_> = topic.split('/').collect();
            if let Some(path) = self.board_path(&levels) {
                match path {
                    ["competition", _, "meta"] | ["competition", _, "phase", _, "meta"] => {
                        return Some(Cow::Borrowed(payload));
                    }
                    ["competition", ..] if !self.pistes.is_empty() => return None,
                    _ if payload.is_empty() => return Some(Cow::Borrowed(payload)),
                    ["pistes"] if !self.pistes.is_empty() => {
                        let mut data: serde_json::Value = serde_json::from_slice(payload).ok()?;
                        data.get_mut("pistes")?
                            .as_array_mut()?
                            .retain(|p| self.pistes.iter().any(|id| p == id));
                        return Some(Cow::Owned(serde_json::to_vec(&data).ok()?));
                    }
                    ["match", _] if !self.pistes.is_empty() => {
                        let data: serde_json::Value = serde_json::from_slice(payload).ok()?;
                        let piste = data.get("piste")?.as_str()?;
                        if !self.pistes.iter().any(|p| p == piste) {
                            return None;
                        }
                    }
                    ["competition", _, "athletes"] => {
                        let mut data: serde_json::Value = serde_json::from_slice(payload).ok()?;
                        strip_licences(&mut data);
                        return Some(Cow::Owned(serde_json::to_vec(&data).ok()?));
                    }
                    _ => {}
                }
                return Some(Cow::Borrowed(payload));
            }
        }
        self.allows(topic, false).then_some(Cow::Borrowed(payload))
    }

    // Wildcards are useful for multi-piste readers. They never grant access:
    // replay and live delivery both check the concrete topic against allows().
    pub fn can_subscribe(&self, filter: &str) -> bool {
        if self.topics.is_none() && self.role == Role::Admin && self.pistes.is_empty() {
            return true;
        }
        let split: Vec<&str> = filter.split('/').collect();
        if self
            .topics
            .as_ref()
            .is_some_and(|grants| grants.subscribe.is_empty())
        {
            return false;
        }
        if self.role == Role::Display && self.board_path(&split).is_some() {
            return true;
        }
        if self.topics.is_none()
            && self.role == Role::Software
            && self.pistes.is_empty()
            && is_level3_filter(&split)
        {
            return true;
        }
        let mut levels = split.into_iter();
        let mut level = || levels.next().unwrap_or("");
        let root = level();
        let piste = level();
        let source = level();
        let kind = level();
        let rest: Vec<&str> = levels.collect();
        let wildcard = |s: &str| matches!(s, "+" | "#");
        if root == "#" {
            return true;
        }
        if root != "openpiste" && root != "+" {
            return false;
        }
        if piste == "#" {
            return true;
        }
        if piste.is_empty()
            || piste == "_provision"
            || (!wildcard(piste)
                && !self.pistes.is_empty()
                && !self.pistes.iter().any(|p| p == piste))
        {
            return false;
        }
        if source == "#" {
            return true;
        }
        if source.is_empty()
            || kind.is_empty()
            || source == "match"
            || source == "competition"
            || rest.iter().any(|s| s.is_empty())
        {
            return false;
        }
        if let Some(grants) = &self.topics {
            return filter
                .splitn(3, '/')
                .nth(2)
                .is_some_and(|relative| grants.intersects(source, relative));
        }
        self.role.readable(source, kind)
    }

    pub fn allows(&self, topic: &str, publish: bool) -> bool {
        if self.topics.is_none() && self.role == Role::Admin && self.pistes.is_empty() {
            return true;
        }
        let parts: Vec<&str> = topic.split('/').collect();
        if self.topics.is_none()
            && self.role == Role::Software
            && self.pistes.is_empty()
            && is_level3_topic(&parts)
        {
            return true;
        }
        if parts.len() < 4
            || parts[0] != "openpiste"
            || parts
                .iter()
                .any(|s| s.is_empty() || s.contains('+') || s.contains('#'))
        {
            return false;
        }
        let piste = parts[1];
        let source = parts[2];
        let kind = parts[3];
        if piste == "_provision"
            || (!self.pistes.is_empty() && !self.pistes.iter().any(|p| p == piste))
        {
            return false;
        }
        // Level 3 namespaces are not piste publishers.
        if matches!(source, "match" | "competition") {
            return false;
        }
        if publish && !self.role.can_publish(source) {
            return false;
        }
        if let Some(grants) = &self.topics {
            return grants.matches(source, kind, parts.len() != 4, publish);
        }
        publish || self.role.readable(source, kind)
    }
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Account {
    user: User,
    digest: String,
}

#[derive(Serialize, Deserialize)]
#[serde(untagged)]
enum RestrictedRepr {
    Legacy(Vec<Account>),
    Config {
        accounts: Vec<Account>,
        #[serde(default)]
        anonymous_read: bool,
    },
}

#[derive(Serialize, Deserialize)]
enum AccessRepr {
    Anonymous,
    Restricted(RestrictedRepr),
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(from = "AccessRepr", into = "AccessRepr")]
pub enum Access {
    Anonymous,
    Restricted {
        accounts: Vec<Account>,
        anonymous_read: bool,
    },
}

impl From<AccessRepr> for Access {
    fn from(repr: AccessRepr) -> Self {
        match repr {
            AccessRepr::Anonymous => Self::Anonymous,
            AccessRepr::Restricted(RestrictedRepr::Legacy(accounts)) => Self::Restricted {
                accounts,
                anonymous_read: false,
            },
            AccessRepr::Restricted(RestrictedRepr::Config {
                accounts,
                anonymous_read,
            }) => Self::Restricted {
                accounts,
                anonymous_read,
            },
        }
    }
}

impl From<Access> for AccessRepr {
    fn from(access: Access) -> Self {
        match access {
            Access::Anonymous => Self::Anonymous,
            Access::Restricted {
                accounts,
                anonymous_read: false,
            } => Self::Restricted(RestrictedRepr::Legacy(accounts)),
            Access::Restricted {
                accounts,
                anonymous_read: true,
            } => Self::Restricted(RestrictedRepr::Config {
                accounts,
                anonymous_read: true,
            }),
        }
    }
}

pub enum Credentials {
    Shared(String, String),
    Accounts {
        accounts: Vec<Account>,
        anonymous_read: bool,
    },
}

impl Credentials {
    pub fn unchanged(&self, next: &Self, user: &User) -> bool {
        let (
            Self::Accounts {
                accounts: old,
                anonymous_read: old_anon,
            },
            Self::Accounts {
                accounts: new,
                anonymous_read: new_anon,
            },
        ) = (self, next)
        else {
            return false;
        };
        if user.is_anonymous_reader() {
            return *old_anon && *new_anon;
        }
        old.iter().any(|a| a.user == *user && new.contains(a))
    }

    pub fn authenticate(
        &self,
        name: Option<&str>,
        password: Option<&str>,
    ) -> Result<Option<User>, ()> {
        match self {
            Self::Shared(user, pass)
                if name == Some(user) && (pass.is_empty() || password == Some(pass)) =>
            {
                Ok(None)
            }
            Self::Shared(..) => Err(()),
            Self::Accounts {
                accounts,
                anonymous_read,
            } => {
                if *anonymous_read
                    && name.is_none_or(str::is_empty)
                    && password.is_none_or(str::is_empty)
                {
                    return Ok(Some(User::anonymous_display()));
                }
                let digest = sha256_hex(password.ok_or(())?.as_bytes());
                accounts
                    .iter()
                    .find(|a| Some(a.user.username.as_str()) == name && a.digest == digest)
                    .map(|a| Some(a.user.clone()))
                    .ok_or(())
            }
        }
    }
}

#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum Change {
    Create {
        user: User,
    },
    Edit {
        user: User,
    },
    Rotate {
        username: String,
    },
    Remove {
        username: String,
    },
    Anonymous,
    #[serde(rename_all = "camelCase")]
    AnonymousRead {
        enabled: bool,
    },
}

#[derive(Serialize)]
pub struct Settings {
    namespaces: &'static [(&'static str, &'static [&'static str])],
    presets: Vec<Preset>,
    anonymous: bool,
    #[serde(rename = "anonymousRead")]
    anonymous_read: bool,
    users: Vec<User>,
    password: Option<String>,
}

impl Access {
    pub fn credentials(self) -> Option<Credentials> {
        match self {
            Self::Anonymous => None,
            Self::Restricted {
                accounts,
                anonymous_read,
            } => Some(Credentials::Accounts {
                accounts,
                anonymous_read,
            }),
        }
    }

    pub fn load(dir: &Path) -> Result<Self, String> {
        match std::fs::read(dir.join("broker-access.json")) {
            Ok(data) => {
                let access: Self =
                    serde_json::from_slice(&data).map_err(|_| "Invalid broker access settings.")?;
                if let Self::Restricted { accounts, .. } = &access {
                    for account in accounts {
                        account.user.validate()?;
                    }
                }
                Ok(access)
            }
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(Self::Anonymous),
            Err(e) => Err(e.to_string()),
        }
    }

    pub fn settings(&mut self, dir: &Path, change: Option<Change>) -> Result<Settings, String> {
        let mut password = None;
        if let Some(change) = change {
            // Only generated, uniformly random 128-bit secrets are accepted. Return
            // the secret once and persist only its digest in the private app profile.
            let mut generate = || {
                let secret = format!("{:032x}", rand::random::<u128>());
                let digest = sha256_hex(secret.as_bytes());
                password = Some(secret);
                digest
            };
            match change {
                Change::Edit { user } => {
                    user.validate()?;
                    let Self::Restricted { accounts, .. } = self else {
                        return Err("No broker users.".into());
                    };
                    let account = accounts
                        .iter_mut()
                        .find(|a| a.user.username == user.username)
                        .ok_or("Unknown broker user.")?;
                    account.user = user;
                }
                Change::Create { user } => {
                    user.validate()?;
                    if matches!(self, Self::Anonymous) {
                        *self = Self::Restricted {
                            accounts: Vec::new(),
                            anonymous_read: false,
                        };
                    }
                    let Self::Restricted { accounts, .. } = self else {
                        unreachable!()
                    };
                    if accounts.iter().any(|a| a.user.username == user.username) {
                        return Err("That broker username is already in use.".into());
                    }
                    accounts.push(Account {
                        user,
                        digest: generate(),
                    });
                }
                Change::Remove { ref username } | Change::Rotate { ref username } => {
                    let Self::Restricted { accounts, .. } = self else {
                        return Err("No broker users.".into());
                    };
                    let index = accounts
                        .iter()
                        .position(|a| &a.user.username == username)
                        .ok_or("Unknown broker user.")?;
                    if matches!(change, Change::Rotate { .. }) {
                        accounts[index].digest = generate();
                    } else {
                        accounts.remove(index);
                    }
                }
                Change::Anonymous => {
                    if matches!(self, Self::Restricted { accounts, .. } if !accounts.is_empty()) {
                        return Err(
                            "Remove all broker users before allowing anonymous access.".into()
                        );
                    }
                    *self = Self::Anonymous;
                }
                Change::AnonymousRead { enabled } => match self {
                    Self::Restricted { anonymous_read, .. } => {
                        *anonymous_read = enabled;
                    }
                    Self::Anonymous if enabled => {
                        *self = Self::Restricted {
                            accounts: Vec::new(),
                            anonymous_read: true,
                        };
                    }
                    Self::Anonymous => {}
                },
            }
            let data = serde_json::to_vec(&self).map_err(|e| e.to_string())?;
            write_bytes_atomic_private(&dir.join("broker-access.json"), &data, false)
                .map_err(|e| e.to_string())?;
        }
        Ok(Settings {
            namespaces: NAMESPACES,
            presets: [
                Role::Machine,
                Role::Software,
                Role::Remote,
                Role::Var,
                Role::Scoresheet,
                Role::Display,
                Role::Admin,
            ]
            .into_iter()
            .map(Role::preset)
            .collect(),
            anonymous: matches!(self, Self::Anonymous),
            anonymous_read: matches!(
                self,
                Self::Restricted {
                    anonymous_read: true,
                    ..
                }
            ),
            users: match self {
                Self::Anonymous => vec![],
                Self::Restricted { accounts, .. } => {
                    accounts.iter().map(|a| a.user.clone()).collect()
                }
            },
            password,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::opp2::{
        decode_publish, encode_connect, encode_publish, encode_subscribe, read_packet,
    };
    use crate::opp2_broker::start_embedded_broker;
    use std::sync::Arc;
    use std::time::Duration;
    use tokio::io::AsyncWriteExt;
    use tokio::net::TcpStream;

    fn make_user(username: &str, role: Role, pistes: &[&str]) -> User {
        User {
            username: username.to_string(),
            role,
            pistes: pistes.iter().map(|p| (*p).to_string()).collect(),
            topics: None,
        }
    }

    #[test]
    fn display_role_allows_level3_wildcards_identity_record_medical_and_cloud_roots() {
        let board = make_user("board", Role::Display, &[]);
        let scoped = make_user("piste-board", Role::Display, &["4"]);

        // §5 competition / phase / pool wildcards + §31.5 identity (local & cloud)
        for filter in [
            "openpiste/paris2026/identity",
            "openpiste/paris2026/competition/smf/#",
            "openpiste/paris2026/competition/smf/phase/1/#",
            "openpiste/paris2026/competition/smf/phase/1/pool/A1/#",
            "openpiste/FRA/2026/01/16/paris2026/#",
            "openpiste/FRA/2026/01/16/paris2026/identity",
            "openpiste/+/+/+/+/+/identity",
            "openpiste/+/2026/07/+/+/identity",
            "openpiste/FRA/2026/01/16/paris2026/competition/smf/#",
            "openpiste/FRA/2026/01/16/paris2026/competition/smf/phase/1/#",
            "openpiste/FRA/2026/01/16/paris2026/competition/smf/phase/1/pool/A1/#",
            "openpiste/4/software/record",
            "openpiste/4/apparatus/medical",
            "openpiste/FRA/2026/01/16/paris2026/4/software/record",
            "openpiste/FRA/2026/01/16/paris2026/4/apparatus/medical",
        ] {
            assert!(board.can_subscribe(filter), "unscoped display: {filter}");
            assert!(scoped.can_subscribe(filter), "scoped display: {filter}");
        }

        // Delivery checks for software/record, apparatus/medical, identity, and licence stripping
        assert!(
            board
                .delivery("openpiste/4/software/record", b"{}")
                .is_some()
        );
        assert!(
            board
                .delivery("openpiste/4/apparatus/medical", b"{}")
                .is_some()
        );
        assert!(
            board
                .delivery("openpiste/FRA/2026/01/16/paris2026/identity", b"{}")
                .is_some()
        );
        assert!(
            scoped
                .delivery(
                    "openpiste/FRA/2026/01/16/paris2026/4/software/record",
                    b"{}"
                )
                .is_some()
        );
        // Scoped display MUST NOT receive another piste's record/score over cloud prefix
        assert!(
            scoped
                .delivery(
                    "openpiste/FRA/2026/01/16/paris2026/5/software/record",
                    b"{}"
                )
                .is_none()
        );
        assert!(
            scoped
                .delivery("openpiste/5/software/record", b"{}")
                .is_none()
        );
        // Display NEVER gets _provision or software/control, and NEVER publishes
        assert!(
            board
                .delivery("openpiste/_provision/response/dev1", b"{}")
                .is_none()
        );
        assert!(
            board
                .delivery("openpiste/4/software/control", b"{}")
                .is_none()
        );
        assert!(!board.allows("openpiste/4/apparatus/score", true));
        assert!(!board.allows("openpiste/paris2026/meta", true));

        // Unscoped display strips athlete licences on both local and cloud topics
        let athletes = br#"{"athletes":[{"id":"1","name":"A","licence":"FRA001"}]}"#;
        for topic in [
            "openpiste/paris2026/competition/smf/athletes",
            "openpiste/FRA/2026/01/16/paris2026/competition/smf/athletes",
        ] {
            let delivered = board.delivery(topic, athletes).expect("athletes delivered");
            let parsed: serde_json::Value = serde_json::from_slice(&delivered).unwrap();
            assert!(parsed["athletes"][0].get("licence").is_none());
            assert_eq!(parsed["athletes"][0]["name"], "A");
        }
    }

    #[test]
    fn customized_accounts_are_closed_outside_explicit_level_two_grants() {
        for role in [
            Role::Machine,
            Role::Scoresheet,
            Role::Software,
            Role::Remote,
            Role::Var,
            Role::Display,
            Role::Admin,
        ] {
            let mut user = make_user("client", role, &[]);
            let preset = role.preset();
            user.topics = Some(preset.defaults);
            user.validate().unwrap();
            for &(source, kinds) in NAMESPACES {
                for kind in kinds {
                    let topic = format!("openpiste/4/{source}/{kind}");
                    assert_eq!(user.allows(&topic, true), role.can_publish(source));
                    assert_eq!(
                        user.delivery(&topic, b"").is_some(),
                        role.readable(source, kind)
                    );
                }
            }
            assert!(!user.allows("openpiste/cup/meta", true));
            assert!(user.delivery("openpiste/cup/meta", b"").is_none());
            user.topics = Some(Grants::default());
            assert!(!user.can_subscribe("#"));
            assert!(!user.allows("openpiste/4/software/control", true));
            assert!(user.delivery("openpiste/4/apparatus/score", b"").is_none());
        }
        let mut user = make_user("tablet", Role::Scoresheet, &["4"]);
        for invalid in [
            "software/#",
            "scoresheet/+",
            "scoresheet/unknown",
            "scoresheet/event/#",
            "../#",
            "_provision/#",
        ] {
            user.topics = Some(Grants {
                subscribe: vec![],
                publish: vec![invalid.into()],
            });
            assert!(user.validate().is_err());
        }
        user.topics = Some(Grants {
            subscribe: vec!["var/video_review".into()],
            publish: vec!["scoresheet/event".into()],
        });
        user.validate().unwrap();
        assert!(user.can_subscribe("openpiste/+/+/video_review"));
        assert!(!user.can_subscribe("openpiste/4/var/control"));
        assert!(
            user.delivery("openpiste/4/var/video_review", b"ok")
                .is_some()
        );
        assert!(!user.allows("openpiste/4/scoresheet/event/sub", true));
        assert!(!user.allows("openpiste/5/scoresheet/event", true));
    }

    #[test]
    fn publisher_roles_enforce_namespaces_and_multilevel_depth() {
        // Serde lowercase serialization round-trip for all roles
        for (role, wire) in [
            (Role::Machine, "\"machine\""),
            (Role::Scoresheet, "\"scoresheet\""),
            (Role::Display, "\"display\""),
            (Role::Admin, "\"admin\""),
            (Role::Remote, "\"remote\""),
            (Role::Var, "\"var\""),
            (Role::Software, "\"software\""),
        ] {
            assert_eq!(serde_json::to_string(&role).unwrap(), wire);
            assert_eq!(serde_json::from_str::<Role>(wire).unwrap(), role);
        }

        let remote = make_user("rem4", Role::Remote, &["4"]);
        assert!(remote.allows("openpiste/4/remote/cmd", true));
        assert!(remote.allows("openpiste/4/remote/x_btn/long/press", true));
        assert!(!remote.allows("openpiste/5/remote/cmd", true));
        assert!(!remote.allows("openpiste/4/apparatus/score", true));
        assert!(!remote.allows("openpiste/4/var/review", true));
        assert!(!remote.allows("openpiste/_provision/remote/cmd", true));
        assert!(!remote.allows("openpiste/cup/meta", true));

        let var = make_user("var4", Role::Var, &["4"]);
        assert!(var.allows("openpiste/4/var/review", true));
        assert!(var.allows("openpiste/4/var/clip/cam1/hd", true));
        assert!(!var.allows("openpiste/5/var/review", true));
        assert!(!var.allows("openpiste/4/scoresheet/event", true));
        assert!(!var.allows("openpiste/4/apparatus/score", true));
        assert!(!var.allows("openpiste/_provision/var/review", true));

        // Multi-level '#' subtopics work for Machine and Scoresheet too
        let machine = make_user("box4", Role::Machine, &["4"]);
        assert!(machine.allows("openpiste/4/apparatus/x_diag/battery/v1", true));
        assert!(!machine.allows("openpiste/4/remote/cmd", true));

        let sheet = make_user("tab4", Role::Scoresheet, &["4"]);
        assert!(sheet.allows("openpiste/4/scoresheet/event/detail", true));
        assert!(!sheet.allows("openpiste/4/var/review", true));

        // Software role publishes openpiste/{piste}/software/# and all Level 3 patterns + identity,
        // and CANNOT spoof apparatus, scoresheet, remote, var, or _provision.
        let cms = make_user("cms", Role::Software, &[]);
        assert!(cms.allows("openpiste/4/software/fencers", true));
        assert!(cms.allows("openpiste/4/software/x_ext/nested/key", true));
        assert!(cms.allows("openpiste/cup/meta", true));
        assert!(cms.allows("openpiste/cup/pistes", true));
        assert!(cms.allows("openpiste/cup/officials", true));
        assert!(cms.allows("openpiste/cup/identity", true));
        assert!(cms.allows("openpiste/cup/competition/smf/meta", true));
        assert!(cms.allows(
            "openpiste/cup/competition/smf/phase/1/pool/A1/results",
            true
        ));
        assert!(cms.allows("openpiste/cup/match/m1", true));
        assert!(cms.can_subscribe("openpiste/cup/competition/#"));
        assert!(cms.can_subscribe("openpiste/cup/match/+"));
        assert!(cms.can_subscribe("openpiste/cup/meta"));

        assert!(!cms.allows("openpiste/cup/match/m1/extra", true));
        assert!(!cms.allows("openpiste/4/apparatus/score", true));
        assert!(!cms.allows("openpiste/4/scoresheet/event", true));
        assert!(!cms.allows("openpiste/4/remote/cmd", true));
        assert!(!cms.allows("openpiste/4/var/review", true));
        assert!(!cms.allows("openpiste/_provision/request", true));
        assert!(!cms.allows("openpiste/_provision/meta", true));
        assert!(!cms.allows("openpiste/_provision/software/record", true));
    }

    #[test]
    fn restricted_access_backwards_compat_and_asymmetric_anonymous_read() {
        // Legacy broker-access.json without anonymous_read deserializes with anonymous_read = false
        let legacy_json = br#"{"Restricted":[{"user":{"username":"cms","role":"software","pistes":[]},"digest":"abc"}]}"#;
        let legacy: Access = serde_json::from_slice(legacy_json).unwrap();
        assert_eq!(
            legacy,
            Access::Restricted {
                accounts: vec![Account {
                    user: make_user("cms", Role::Software, &[]),
                    digest: "abc".to_string(),
                }],
                anonymous_read: false,
            }
        );
        let strict_creds = legacy.credentials().unwrap();
        assert!(strict_creds.authenticate(None, None).is_err());

        // Asymmetric mode (§30.2): unauthenticated connects as read-only Display; wrong creds rejected
        let pass = "secret-cms-token";
        let asym = Access::Restricted {
            accounts: vec![Account {
                user: make_user("cms", Role::Software, &[]),
                digest: sha256_hex(pass.as_bytes()),
            }],
            anonymous_read: true,
        };
        let encoded = serde_json::to_vec(&asym).unwrap();
        let decoded: Access = serde_json::from_slice(&encoded).unwrap();
        assert_eq!(decoded, asym);

        let creds = decoded.credentials().unwrap();
        let anon_user = creds
            .authenticate(None, None)
            .expect("anonymous read allowed")
            .expect("returns synthetic display user");
        assert!(anon_user.is_anonymous_reader());
        assert_eq!(anon_user.role, Role::Display);
        assert!(!anon_user.allows("openpiste/4/apparatus/score", true));
        assert!(anon_user.can_subscribe("openpiste/#"));

        // Empty username/password strings also authenticate as anonymous display when anonymous_read is enabled
        for (u, p) in [(Some(""), None), (Some(""), Some("")), (None, Some(""))] {
            let empty_anon = creds
                .authenticate(u, p)
                .expect("empty credentials treated as anonymous read")
                .expect("returns synthetic display user");
            assert!(empty_anon.is_anonymous_reader());
            assert_eq!(empty_anon.role, Role::Display);
        }
        assert!(strict_creds.authenticate(Some(""), None).is_err());
        assert!(strict_creds.authenticate(Some(""), Some("")).is_err());

        // Supplied wrong credentials MUST NOT downgrade to anonymous read-only
        assert!(creds.authenticate(Some("cms"), Some("wrong")).is_err());
        assert!(creds.authenticate(Some("cms"), Some("")).is_err());
        assert!(creds.authenticate(Some(""), Some(pass)).is_err());
        assert!(creds.authenticate(Some("unknown"), None).is_err());
        // Valid credentials authenticate as the configured Software publisher
        let authed = creds
            .authenticate(Some("cms"), Some(pass))
            .expect("valid cms auth")
            .expect("returns cms user");
        assert_eq!(authed.role, Role::Software);
        assert!(authed.allows("openpiste/cup/meta", true));
    }

    #[test]
    fn scoped_display_blocks_empty_clear_on_out_of_scope_competition_topics() {
        let scoped = make_user("piste4", Role::Display, &["4"]);
        let unscoped = make_user("hall", Role::Display, &[]);

        for topic in [
            "openpiste/paris2026/competition/smf/athletes",
            "openpiste/paris2026/competition/smf/phase/1/ranking",
            "openpiste/paris2026/competition/smf/phase/1/tableau",
            "openpiste/paris2026/competition/smf/phase/1/pool/A1/composition",
            "openpiste/paris2026/competition/smf/phase/1/pool/A1/results",
            "openpiste/FRA/2026/01/16/paris2026/competition/smf/athletes",
            "openpiste/FRA/2026/01/16/paris2026/competition/smf/phase/1/ranking",
        ] {
            assert!(
                scoped.delivery(topic, b"").is_none(),
                "scoped display must not receive empty clear on {topic}"
            );
            assert_eq!(
                unscoped.delivery(topic, b"").as_deref(),
                Some(&b""[..]),
                "unscoped display should receive empty clear on {topic}"
            );
        }

        // In-scope metadata and piste clears remain allowed for scoped displays
        for allowed in [
            "openpiste/paris2026/competition/smf/meta",
            "openpiste/paris2026/competition/smf/phase/1/meta",
            "openpiste/FRA/2026/01/16/paris2026/competition/smf/meta",
            "openpiste/paris2026/pistes",
            "openpiste/paris2026/match/m1",
        ] {
            assert_eq!(
                scoped.delivery(allowed, b"").as_deref(),
                Some(&b""[..]),
                "scoped display should still receive empty clear on {allowed}"
            );
        }
    }

    #[tokio::test]
    async fn broker_enforces_section_30_2_asymmetric_read_and_authenticated_publish() {
        let pass = "cms-pass-123";
        let creds = Credentials::Accounts {
            accounts: vec![Account {
                user: make_user("cms", Role::Software, &[]),
                digest: sha256_hex(pass.as_bytes()),
            }],
            anonymous_read: true,
        };
        let broker = start_embedded_broker(0, None, Some(creds), Arc::new(|_| {}), Arc::new(|| {}))
            .await
            .unwrap();
        let port = broker.port;

        // 1. Authenticated Software client publishes athletes (with licence) and software/record
        let mut cms = TcpStream::connect(("127.0.0.1", port)).await.unwrap();
        cms.write_all(&encode_connect("cms-client", Some("cms"), Some(pass)))
            .await
            .unwrap();
        let (hdr, body) = read_packet(&mut cms).await.unwrap();
        assert_eq!((hdr >> 4, body[1]), (2, 0));

        cms.write_all(&encode_publish(
            "openpiste/cup/competition/smf/athletes",
            br#"{"athletes":[{"id":"a1","name":"DUPONT","licence":"FRA999"}]}"#,
            1,
            true,
            1,
        ))
        .await
        .unwrap();
        let (hdr, _) = read_packet(&mut cms).await.unwrap();
        assert_eq!(hdr >> 4, 4); // PUBACK

        cms.write_all(&encode_publish(
            "openpiste/4/software/record",
            br#"{"slot_id":"s1"}"#,
            1,
            true,
            2,
        ))
        .await
        .unwrap();
        let (hdr, _) = read_packet(&mut cms).await.unwrap();
        assert_eq!(hdr >> 4, 4);

        // 2. Unauthenticated subscriber connects cleanly (without Will!), receives licence-stripped athletes + software/record
        let mut reader = TcpStream::connect(("127.0.0.1", port)).await.unwrap();
        let mut anon_connect = Vec::new();
        crate::opp2::push_mqtt_str(&mut anon_connect, "MQTT");
        anon_connect.push(4);
        anon_connect.push(0x02); // clean session only (no will, no creds)
        anon_connect.extend_from_slice(&30u16.to_be_bytes());
        crate::opp2::push_mqtt_str(&mut anon_connect, "anon-viewer");
        let mut pkt = vec![0x10];
        crate::opp2::encode_remaining_length(anon_connect.len(), &mut pkt);
        pkt.extend_from_slice(&anon_connect);
        reader.write_all(&pkt).await.unwrap();
        let (hdr, body) = read_packet(&mut reader).await.unwrap();
        assert_eq!((hdr >> 4, body[1]), (2, 0));

        // Anonymous reader shows username = None in clients_snapshot
        let snap = broker.router.clients_snapshot();
        let anon_info = snap
            .iter()
            .find(|c| c.client_id == "anon-viewer")
            .expect("anon client visible");
        assert_eq!(anon_info.username, None);

        reader
            .write_all(&encode_subscribe(1, &[("openpiste/#", 1)]))
            .await
            .unwrap();
        let (hdr, body) = read_packet(&mut reader).await.unwrap();
        assert_eq!((hdr >> 4, body[2]), (9, 1)); // SUBACK granted QoS 1

        let mut got_athletes = false;
        let mut got_record = false;
        for _ in 0..2 {
            let (hdr, body) =
                tokio::time::timeout(Duration::from_secs(3), read_packet(&mut reader))
                    .await
                    .unwrap()
                    .unwrap();
            let (msg, _) = decode_publish(hdr, &body).unwrap();
            if msg.topic == "openpiste/cup/competition/smf/athletes" {
                let val: serde_json::Value = serde_json::from_str(&msg.payload).unwrap();
                assert_eq!(val["athletes"][0]["name"], "DUPONT");
                assert!(val["athletes"][0].get("licence").is_none());
                got_athletes = true;
            } else if msg.topic == "openpiste/4/software/record" {
                assert_eq!(msg.payload, r#"{"slot_id":"s1"}"#);
                got_record = true;
            }
        }
        assert!(got_athletes && got_record);

        // 3. If the unauthenticated client tries to publish, broker disconnects immediately
        reader
            .write_all(&encode_publish(
                "openpiste/4/apparatus/score",
                b"{}",
                1,
                false,
                9,
            ))
            .await
            .unwrap();
        let res = tokio::time::timeout(Duration::from_secs(2), read_packet(&mut reader))
            .await
            .unwrap();
        assert!(res.is_err(), "anonymous publish must disconnect");

        broker.shutdown_async().await;
    }
}
