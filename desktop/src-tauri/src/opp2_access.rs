// Access policy for both MQTT transports. The desktop and its federation bridge are
// trusted local publishers. Remote users never get desktop management permissions.
use crate::vault::io::{sha256_hex, write_bytes_atomic_private};
use serde::{Deserialize, Serialize};
use std::path::Path;

#[derive(Clone, Copy, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub enum Role {
    Machine,
    Scoresheet,
    Display,
    Admin,
}

#[derive(Clone, Serialize, Deserialize)]
pub struct User {
    pub username: String,
    role: Role,
    // An empty list explicitly selects all pistes.
    pistes: Vec<String>,
}

impl User {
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
        Ok(())
    }

    // Wildcards are useful for multi-piste readers. They never grant access:
    // replay and live delivery both check the concrete topic against allows().
    pub fn can_subscribe(&self, filter: &str) -> bool {
        if self.role == Role::Admin && self.pistes.is_empty() {
            return true;
        }
        let mut levels = filter.split('/');
        let mut level = || levels.next().unwrap_or("");
        let root = level();
        let piste = level();
        let source = level();
        let kind = level();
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
        if source.is_empty() || kind.is_empty() || levels.next().is_some_and(|v| v != "#") {
            return false;
        }
        self.readable(source, kind)
    }

    fn readable(&self, source: &str, kind: &str) -> bool {
        match self.role {
            Role::Admin => true,
            Role::Machine => matches!(source, "software" | "remote" | "+"),
            Role::Scoresheet => matches!(source, "apparatus" | "software" | "+"),
            Role::Display => {
                matches!(source, "apparatus" | "software" | "+")
                    && matches!(
                        kind,
                        "score" | "lights" | "clock" | "state" | "uw2f" | "connection" | "+" | "#"
                    )
            }
        }
    }

    pub fn allows(&self, topic: &str, publish: bool) -> bool {
        if self.role == Role::Admin && self.pistes.is_empty() {
            return true;
        }
        let mut parts = topic.split('/');
        let (Some("openpiste"), Some(piste), Some(source), Some(kind)) =
            (parts.next(), parts.next(), parts.next(), parts.next())
        else {
            return false;
        };
        if piste.is_empty()
            || piste == "_provision"
            || kind.is_empty()
            || parts.next().is_some()
            || (!self.pistes.is_empty() && !self.pistes.iter().any(|p| p == piste))
        {
            return false;
        }
        if !publish {
            return self.readable(source, kind);
        }
        match self.role {
            Role::Admin => true,
            Role::Machine => source == "apparatus",
            Role::Scoresheet => source == "scoresheet",
            Role::Display => false,
        }
    }
}

#[derive(Serialize, Deserialize)]
pub struct Account {
    user: User,
    digest: String,
}

#[derive(Serialize, Deserialize)]
pub enum Access {
    Anonymous,
    Restricted(Vec<Account>),
}

pub enum Credentials {
    Shared(String, String),
    Accounts(Vec<Account>),
}

impl Credentials {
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
            Self::Accounts(accounts) => {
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
    Create { user: User },
    Edit { user: User },
    Rotate { username: String },
    Remove { username: String },
    Anonymous,
}

#[derive(Serialize)]
pub struct Settings {
    anonymous: bool,
    users: Vec<User>,
    password: Option<String>,
}

impl Access {
    pub fn load(dir: &Path) -> Result<Self, String> {
        match std::fs::read(dir.join("broker-access.json")) {
            Ok(data) => {
                serde_json::from_slice(&data).map_err(|_| "Invalid broker access settings.".into())
            }
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(Self::Anonymous),
            Err(e) => Err(e.to_string()),
        }
    }

    pub fn settings(mut self, dir: &Path, change: Option<Change>) -> Result<Settings, String> {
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
                    let Self::Restricted(accounts) = &mut self else {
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
                        self = Self::Restricted(Vec::new());
                    }
                    let Self::Restricted(accounts) = &mut self else {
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
                    let Self::Restricted(accounts) = &mut self else {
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
                    if matches!(&self, Self::Restricted(accounts) if !accounts.is_empty()) {
                        return Err(
                            "Remove all broker users before allowing anonymous access.".into()
                        );
                    }
                    self = Self::Anonymous;
                }
            }
            let data = serde_json::to_vec(&self).map_err(|e| e.to_string())?;
            write_bytes_atomic_private(&dir.join("broker-access.json"), &data, false)
                .map_err(|e| e.to_string())?;
        }
        Ok(Settings {
            anonymous: matches!(self, Self::Anonymous),
            users: match self {
                Self::Anonymous => vec![],
                Self::Restricted(accounts) => accounts.into_iter().map(|a| a.user).collect(),
            },
            password,
        })
    }
}
