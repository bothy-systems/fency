// Organizer & referee competition metadata and CRDT log exchange routes for fency.local.

use axum::extract::{Multipart, Path, State};
use axum::http::{HeaderMap, StatusCode};
use axum::Json;
use serde::Deserialize;
use serde_json::{Value, json};
use std::collections::HashMap;
use std::sync::Arc;

use crate::diag;
use crate::local_server::auth::{
    Role, Session, entry_id_allowed, is_valid_entry, key_allowed, roster_only, staff_entry,
};
use crate::local_server::http::{
    LocalServerSignal, LocalServerState, MAX_EXCHANGE_ENTRIES, authenticate_headers, new_uuid_v4,
};
use crate::vault::store::{Entry, PendingMetaOp};

const CATEGORIES: &[&str] = &[
    "Senior",
    "Junior",
    "Cadet",
    "Under 15",
    "Under 14",
    "Under 13",
    "Under 12",
    "Under 11",
    "Under 10",
    "Under 9",
    "Veteran",
    "Veteran 40",
    "Veteran 50",
    "Veteran 60",
    "Veteran 70",
    "Novice",
    "Open",
];


pub(super) async fn list_competitions(
    State(state): State<Arc<LocalServerState>>,
    headers: HeaderMap,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    authenticate_headers(&state, &headers, &[Role::Organizer])?;
    let store = state.store.lock();
    Ok(Json(json!({
        "competitions": [store.meta.competition],
        "refereeing": []
    })))
}

pub(super) async fn list_venues(
    State(state): State<Arc<LocalServerState>>,
    headers: HeaderMap,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    authenticate_headers(&state, &headers, &[Role::Organizer])?;
    Ok(Json(json!({ "venues": [] })))
}

pub(super) async fn get_competition(
    State(state): State<Arc<LocalServerState>>,
    Path(id): Path<String>,
    headers: HeaderMap,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    authenticate_headers(&state, &headers, &[Role::Organizer])?;
    if id != state.competition_id {
        return Err((StatusCode::NOT_FOUND, Json(json!({ "gone": true }))));
    }
    let store = state.store.lock();
    Ok(Json(json!({
        "competition": store.meta.competition,
        "events": store.meta.events,
        "organisers": store.meta.organisers,
        "referees": store.meta.referees,
        "categories": CATEGORIES,
    })))
}

// Vault metadata uses competition people. The event route exposes only the
// assignable fields and must use the same names as the cloud event API.
fn event_referees(people: &[Value]) -> Vec<Value> {
    people.iter().filter_map(|person| {
        if person["desk"].as_bool().unwrap_or(false) {
            return None;
        }
        let id = person["id"].as_str().filter(|id| !id.is_empty())?;
        let name = person["name"].as_str().unwrap_or("").trim();
        let label = if name.is_empty() {
            person["email"].as_str().unwrap_or("")
        } else {
            name
        };
        let mut row = json!({
            "id": id, "label": label, "here": !name.is_empty(),
            "club": person["club"].as_str().unwrap_or(""),
            "rosterOnly": roster_only(person),
        });
        for field in ["nation", "licence", "category", "weapons"] {
            if let Some(value) = person[field].as_str() {
                row[field] = json!(value);
            }
        }
        Some(row)
    }).collect()
}

#[test]
fn event_roster_matches_the_cloud_shape() {
    let rows = event_referees(&[
        json!({"id":"a","name":"Rae","club":"ABC","nation":"BEL","email":""}),
        json!({"id":"b","name":"Desk","desk":true}),
        json!({"id":"c","name":"","email":"ref@example.org"}),
    ]);
    assert_eq!(rows, vec![
        json!({"id":"a","label":"Rae","club":"ABC","nation":"BEL","here":true,"rosterOnly":true}),
        json!({"id":"c","label":"ref@example.org","club":"","here":false,"rosterOnly":false}),
    ]);
}

pub(super) async fn get_competition_event(
    State(state): State<Arc<LocalServerState>>,
    Path((id, event_id)): Path<(String, String)>,
    headers: HeaderMap,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    authenticate_headers(&state, &headers, &[Role::Organizer])?;
    if id != state.competition_id {
        return Err((StatusCode::NOT_FOUND, Json(json!({ "gone": true }))));
    }
    let store = state.store.lock();
    let Some(event) = store
        .meta
        .events
        .iter()
        .find(|e| e.get("id").and_then(Value::as_str) == Some(event_id.as_str()))
        .cloned()
    else {
        return Err((StatusCode::NOT_FOUND, Json(json!({}))));
    };
    Ok(Json(json!({
        "competition": store.meta.competition,
        "event": event,
        "events": store.meta.events,
        "bf": false,
        "referees": event_referees(&store.meta.referees),
    })))
}

/// Matches `@fency/rules/events::normalizeCompetitionFormat` so offline-created events have identical
/// `(mode, participants, format)` fields to cloud-created events.
pub(super) fn normalize_event_format(
    raw_mode: Option<&str>,
    raw_participants: Option<&str>,
    raw_format: Option<&str>,
) -> (&'static str, &'static str, &'static str) {
    let mode = if raw_mode == Some("seated") {
        "seated"
    } else {
        "standing"
    };
    let (participants, format) = match raw_format {
        Some("individual") => ("individual", "standard"),
        Some("team_relay") => ("team", "relay"),
        Some("team_best_of_9") => ("team", "best_of_9"),
        Some("team_bucs_3w") => ("team", "bucs_3w"),
        Some("team_winton_6w") => ("team", "winton_6w"),
        _ => {
            let participants = match raw_participants {
                Some("team") => "team",
                Some("individual") => "individual",
                _ if matches!(
                    raw_format,
                    Some("relay" | "best_of_9" | "bucs_3w" | "winton_6w")
                ) =>
                {
                    "team"
                }
                _ => "individual",
            };
            let format = if participants == "team" {
                match raw_format {
                    Some("best_of_9") => "best_of_9",
                    Some("bucs_3w") => "bucs_3w",
                    Some("winton_6w") => "winton_6w",
                    _ => "relay",
                }
            } else {
                match raw_format {
                    Some("sparring") => "sparring",
                    _ => "standard",
                }
            };
            (participants, format)
        }
    };
    (mode, participants, format)
}


pub(super) async fn post_competition(
    State(state): State<Arc<LocalServerState>>,
    Path(id): Path<String>,
    headers: HeaderMap,
    mut multipart: Multipart,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    authenticate_headers(&state, &headers, &[Role::Organizer])?;
    if id != state.competition_id {
        return Err((StatusCode::NOT_FOUND, Json(json!({ "gone": true }))));
    }

    let mut fields: HashMap<String, String> = HashMap::new();
    while let Ok(Some(field)) = multipart.next_field().await {
        if let Some(name) = field.name().map(str::to_string)
            && let Ok(text) = field.text().await
        {
            fields.insert(name, text);
        }
    }

    let state_bg = state.clone();
    tokio::task::spawn_blocking(move || {
        let action = fields.get("action").map(String::as_str).unwrap_or("");
        let mut store = state_bg.store.lock();

        match action {
            "add" => {
                let weapon = fields.get("weapon").cloned().unwrap_or_default();
                let gender = fields.get("gender").cloned().unwrap_or_default();
                let category = fields
                    .get("category")
                    .map(|s| s.trim().to_string())
                    .unwrap_or_default();
                if !["foil", "epee", "sabre"].contains(&weapon.as_str())
                    || !["men", "women", "mixed"].contains(&gender.as_str())
                    || category.is_empty()
                    || category.chars().count() > 40
                {
                    return Err((
                        StatusCode::BAD_REQUEST,
                        Json(json!({ "problem": "Choose weapon, gender and age category" })),
                    ));
                }
                let (mode, participants, format) = normalize_event_format(
                    fields.get("mode").map(String::as_str),
                    fields.get("participants").map(String::as_str),
                    fields.get("format").map(String::as_str),
                );
                // Matches Postgres unique index `events_local_category` which keys on
                // `(competition, weapon, gender, category, participants, format)` (excluding `mode`).
                let duplicate = store.meta.events.iter().any(|e| {
                    let (_e_mode, e_participants, e_format) = normalize_event_format(
                        e.get("mode").and_then(Value::as_str),
                        e.get("participants").and_then(Value::as_str),
                        e.get("format").and_then(Value::as_str),
                    );
                    e.get("weapon").and_then(Value::as_str) == Some(weapon.as_str())
                        && e.get("gender").and_then(Value::as_str) == Some(gender.as_str())
                        && e.get("category").and_then(Value::as_str) == Some(category.as_str())
                        && e_participants == participants
                        && e_format == format
                });
                if duplicate {
                    return Err((
                        StatusCode::BAD_REQUEST,
                        Json(json!({ "problem": "This tournament already has that competition" })),
                    ));
                }
                let new_id = fields
                    .get("id")
                    .filter(|s| s.len() == 36)
                    .cloned()
                    .unwrap_or_else(new_uuid_v4);
                let event = json!({
                    "id": new_id,
                    "weapon": weapon,
                    "gender": gender,
                    "category": category,
                    "mode": mode,
                    "participants": participants,
                    "format": format,
                    "uploaded": false
                });
                store.meta.events.push(event.clone());
                store.meta.pending_meta_ops.push(PendingMetaOp {
                    id: new_uuid_v4(),
                    kind: "add_event".into(),
                    payload: event,
                });
                store.meta.meta_version += 1;
                let meta_version = store.meta.meta_version;
                store.save_meta().map_err(|err| {
                    diag::log_warn(
                        "local_server_save_meta_failed",
                        json!({ "error": err.to_string() }),
                    );
                    (
                        StatusCode::INTERNAL_SERVER_ERROR,
                        Json(json!({ "problem": format!("Could not persist metadata: {err}") })),
                    )
                })?;
                drop(store);
                state_bg.emit(LocalServerSignal::Meta { meta_version });
                (state_bg.notify_host)("meta");
                Ok(Json(json!({ "done": "added", "id": new_id })))
            }
            "rename" => {
                let ev_id = fields.get("id").cloned().unwrap_or_default();
                let category = fields
                    .get("category")
                    .map(|s| s.trim().to_string())
                    .unwrap_or_default();
                if category.is_empty() || category.chars().count() > 40 {
                    return Err((
                        StatusCode::BAD_REQUEST,
                        Json(json!({ "problem": "Give the age category" })),
                    ));
                }
                let Some(target) = store
                    .meta
                    .events
                    .iter()
                    .find(|e| e.get("id").and_then(Value::as_str) == Some(ev_id.as_str()))
                    .cloned()
                else {
                    return Ok(Json(json!({ "done": "changed" })));
                };
                let target_weapon = target.get("weapon").and_then(Value::as_str);
                let target_gender = target.get("gender").and_then(Value::as_str);
                let (_t_mode, target_participants, target_format) = normalize_event_format(
                    target.get("mode").and_then(Value::as_str),
                    target.get("participants").and_then(Value::as_str),
                    target.get("format").and_then(Value::as_str),
                );
                let duplicate = store.meta.events.iter().any(|e| {
                    if e.get("id").and_then(Value::as_str) == Some(ev_id.as_str()) {
                        return false;
                    }
                    let (_e_mode, e_participants, e_format) = normalize_event_format(
                        e.get("mode").and_then(Value::as_str),
                        e.get("participants").and_then(Value::as_str),
                        e.get("format").and_then(Value::as_str),
                    );
                    e.get("weapon").and_then(Value::as_str) == target_weapon
                        && e.get("gender").and_then(Value::as_str) == target_gender
                        && e.get("category").and_then(Value::as_str) == Some(category.as_str())
                        && e_participants == target_participants
                        && e_format == target_format
                });
                if duplicate {
                    return Err((
                        StatusCode::BAD_REQUEST,
                        Json(json!({ "problem": "This tournament already has that competition" })),
                    ));
                }
                if let Some(ev) = store
                    .meta
                    .events
                    .iter_mut()
                    .find(|e| e.get("id").and_then(Value::as_str) == Some(ev_id.as_str()))
                    && let Value::Object(map) = ev
                {
                    map.insert("category".into(), Value::String(category.clone()));
                }
                store.meta.pending_meta_ops.push(PendingMetaOp {
                    id: new_uuid_v4(),
                    kind: "rename_event".into(),
                    payload: json!({ "id": ev_id, "category": category }),
                });
                store.meta.meta_version += 1;
                let meta_version = store.meta.meta_version;
                store.save_meta().map_err(|err| {
                    diag::log_warn(
                        "local_server_save_meta_failed",
                        json!({ "error": err.to_string() }),
                    );
                    (
                        StatusCode::INTERNAL_SERVER_ERROR,
                        Json(json!({ "problem": format!("Could not persist metadata: {err}") })),
                    )
                })?;
                drop(store);
                state_bg.emit(LocalServerSignal::Meta { meta_version });
                (state_bg.notify_host)("meta");
                Ok(Json(json!({ "done": "changed" })))
            }
            _ => Err((
                StatusCode::BAD_REQUEST,
                Json(json!({
                    "problem": "This action requires a connection to fency.events on the host laptop"
                })),
            )),
        }
    })
    .await
    .map_err(|err| {
        (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "problem": format!("Metadata update task failed: {err}") })),
        )
    })?
}

pub(super) async fn lan_referee_page(
    State(state): State<Arc<LocalServerState>>,
    Path(id): Path<String>,
    headers: HeaderMap,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    let session = authenticate_headers(
        &state,
        &headers,
        &[Role::Organizer, Role::Desk, Role::Referee],
    )?;
    if id != state.competition_id {
        return Err((StatusCode::NOT_FOUND, Json(json!({ "gone": true }))));
    }
    let store = state.store.lock();
    let desk = session.role == Role::Desk;
    let me_id = session
        .official_id
        .clone()
        .unwrap_or_else(|| session.peer_id.clone());
    let me_label = session.label.clone();
    Ok(Json(json!({
        "competition": {
            "id": store.meta.competition_id,
            "name": store.meta.competition_name(),
        },
        "events": store.meta.events,
        "payments": if desk || session.role == Role::Organizer {
            store.meta.payments.clone()
        } else {
            json!({})
        },
        "desk": desk,
        "me": { "id": me_id, "label": me_label },
        "devicePrefix": session.device_prefix,
    })))
}

#[derive(Deserialize)]
pub(super) struct ExchangeRequest {
    pub(super) after: usize,
    pub(super) entries: Vec<Entry>,
}

pub(super) async fn organizer_log_exchange(
    State(state): State<Arc<LocalServerState>>,
    Path(id): Path<String>,
    headers: HeaderMap,
    Json(body): Json<ExchangeRequest>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    let session = authenticate_headers(&state, &headers, &[Role::Organizer])?;
    if id != state.competition_id {
        return Err((StatusCode::NOT_FOUND, Json(json!({ "gone": true }))));
    }
    let state_bg = state.clone();
    tokio::task::spawn_blocking(move || handle_exchange(&state_bg, &session, body, false))
        .await
        .map_err(|err| {
            (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(json!({ "problem": format!("Log exchange task failed: {err}") })),
            )
        })?
}

pub(super) async fn referee_log_exchange(
    State(state): State<Arc<LocalServerState>>,
    Path(id): Path<String>,
    headers: HeaderMap,
    Json(body): Json<ExchangeRequest>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    let session = authenticate_headers(
        &state,
        &headers,
        &[Role::Organizer, Role::Desk, Role::Referee],
    )?;
    if id != state.competition_id {
        return Err((StatusCode::NOT_FOUND, Json(json!({ "gone": true }))));
    }
    let redact = session.role != Role::Organizer;
    let state_bg = state.clone();
    tokio::task::spawn_blocking(move || handle_exchange(&state_bg, &session, body, redact))
        .await
        .map_err(|err| {
            (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(json!({ "problem": format!("Log exchange task failed: {err}") })),
            )
        })?
}

fn handle_exchange(
    state: &LocalServerState,
    session: &Session,
    body: ExchangeRequest,
    redact: bool,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    if body.entries.len() > MAX_EXCHANGE_ENTRIES {
        return Err((
            StatusCode::BAD_REQUEST,
            Json(json!({ "problem": "Too many entries in one exchange" })),
        ));
    }

    let mut store = state.store.lock();
    let mut accepted = Vec::new();
    let mut barred = Vec::new();

    for entry in body.entries {
        if is_valid_entry(&entry)
            && entry_id_allowed(session, &entry.id)
            && key_allowed(session, &store.meta.referee_permissions, &entry.key)
        {
            accepted.push(entry);
        } else {
            barred.push(entry.id);
        }
    }

    let added = store.append_entries(accepted).map_err(|err| {
        (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "problem": format!("Could not persist log: {err}") })),
        )
    })?;

    if added > 0 {
        store.sessions.record_writes(&session.peer_id, added as u64);
        if let Err(err) = store.save_sessions() {
        diag::log_warn("local_server_save_sessions_failed", json!({ "error": err.to_string() }));
    }
    }

    let refused: Vec<String> = barred
        .into_iter()
        .filter(|id| !store.has_id(id))
        .collect();

    let next = store.len();
    let mut entries = store.entries_after(body.after);
    if redact {
        entries = entries.into_iter().filter_map(staff_entry).collect();
    }
    let events = store.meta.event_ids();
    drop(store);

    if added > 0 {
        state.emit(LocalServerSignal::Log { position: next });
        (state.notify_host)("log");
    }

    Ok(Json(json!({
        "events": events,
        "entries": entries,
        "next": next,
        "refused": refused,
    })))
}

