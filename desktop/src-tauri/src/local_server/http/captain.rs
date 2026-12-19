// Team captain portal, team-code unlock, and captain-scoped CRDT log exchange for fency.local.

use axum::extract::{ConnectInfo, Path, Query, State};
use axum::http::{HeaderMap, StatusCode};
use axum::Json;
use serde::Deserialize;
use serde_json::{Value, json};
use std::net::{IpAddr, SocketAddr};
use std::sync::Arc;

use crate::diag;
use crate::local_server::auth::{
    Role, captain_key_allowed, captain_session_matches_teams, entry_id_allowed, is_valid_entry,
    normalize_code, resolve_log_state, staff_entry,
};
use crate::local_server::http::organizer::ExchangeRequest;
use crate::local_server::http::{
    LocalServerSignal, LocalServerState, MAX_EXCHANGE_ENTRIES, authenticate_headers,
};
use crate::vault::store::Entry;

fn is_team_event_value(event: &Value) -> bool {
    if event.get("participants").and_then(Value::as_str) == Some("team") {
        return true;
    }
    matches!(
        event.get("format").and_then(Value::as_str),
        Some("relay" | "best_of_9" | "bucs_3w" | "winton_6w" | "team_relay" | "team_best_of_9" | "team_bucs_3w" | "team_winton_6w")
    )
}


#[derive(Deserialize)]
pub(super) struct CaptainPortalQuery {
    event: Option<String>,
}

pub(super) async fn lan_captain_portal(
    State(state): State<Arc<LocalServerState>>,
    Path(id): Path<String>,
    Query(query): Query<CaptainPortalQuery>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    if id != state.competition_id {
        return Err((StatusCode::NOT_FOUND, Json(json!({ "gone": true }))));
    }
    let mut store = state.store.lock();
    let event = match query.event.as_deref().filter(|s| !s.is_empty()) {
        Some(ev_id) => store
            .meta
            .events
            .iter()
            .find(|e| e.get("id").and_then(Value::as_str) == Some(ev_id))
            .cloned(),
        None => store
            .meta
            .events
            .iter()
            .find(|e| is_team_event_value(e))
            .or_else(|| store.meta.events.first())
            .cloned(),
    };
    let Some(event) = event else {
        return Err((
            StatusCode::NOT_FOUND,
            Json(json!({ "problem": "No team competition found" })),
        ));
    };
    let event_id = event
        .get("id")
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_string();
    let teams: Vec<Value> = store
        .teams_for_event(&event_id)
        .into_iter()
        .map(|t| json!({ "id": t.id, "name": t.name, "club": t.club, "nation": t.nation }))
        .collect();
    Ok(Json(json!({
        "competition": {
            "id": store.meta.competition_id,
            "name": store.meta.competition_name(),
        },
        "event": event,
        "teams": teams,
    })))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct CaptainUnlockRequest {
    event_id: String,
    team_id: String,
    code: String,
}

pub(super) async fn lan_captain_unlock(
    State(state): State<Arc<LocalServerState>>,
    Path(id): Path<String>,
    extensions: axum::http::Extensions,
    Json(body): Json<CaptainUnlockRequest>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    if id != state.competition_id {
        return Err((StatusCode::NOT_FOUND, Json(json!({ "gone": true }))));
    }
    let ip: IpAddr = extensions
        .get::<ConnectInfo<SocketAddr>>()
        .map(|ConnectInfo(sa)| sa.ip())
        .unwrap_or_else(|| IpAddr::from([127, 0, 0, 1]));
    {
        let mut limiter = state.limiter.lock();
        if limiter.is_limited(ip) {
            return Err((
                StatusCode::TOO_MANY_REQUESTS,
                Json(json!({ "problem": "Too many failed attempts; wait a minute" })),
            ));
        }
    }

    let wanted = normalize_code(&body.code);
    let state_bg = state.clone();
    tokio::task::spawn_blocking(move || {
        let mut store = state_bg.store.lock();
        let event_exists = store
            .meta
            .events
            .iter()
            .any(|e| e.get("id").and_then(Value::as_str) == Some(body.event_id.as_str()));
        if !event_exists {
            drop(store);
            state_bg.limiter.lock().record_failure(ip);
            return Err((
                StatusCode::FORBIDDEN,
                Json(json!({ "problem": "Wrong team code" })),
            ));
        }
        let team = store
            .teams_for_event(&body.event_id)
            .into_iter()
            .find(|t| t.id == body.team_id);

        let Some(team) = team.filter(|t| !wanted.is_empty() && t.captain_code == wanted) else {
            drop(store);
            state_bg.limiter.lock().record_failure(ip);
            return Err((
                StatusCode::FORBIDDEN,
                Json(json!({ "problem": "Wrong team code" })),
            ));
        };

        let host_account = store.meta.host_account.clone();
        let session = store.sessions.create_captain_session(
            &host_account,
            body.event_id.clone(),
            team.id.clone(),
            team.name.clone(),
            team.captain_code.clone(),
        );
        if let Err(err) = store.save_sessions() {
            diag::log_warn(
                "local_server_save_sessions_failed",
                json!({ "error": err.to_string() }),
            );
        }
        let competition_id = store.meta.competition_id.clone();
        drop(store);

        (state_bg.notify_host)("session");

        Ok(Json(json!({
            "token": session.token,
            "peerId": session.peer_id,
            "devicePrefix": session.device_prefix,
            "competitionId": competition_id,
            "eventId": body.event_id,
            "teamId": team.id,
            "teamCode": team.captain_code,
        })))
    })
    .await
    .map_err(|err| {
        (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "problem": format!("Captain unlock task failed: {err}") })),
        )
    })?
}

pub(super) async fn captain_log_exchange(
    State(state): State<Arc<LocalServerState>>,
    Path(id): Path<String>,
    headers: HeaderMap,
    Json(body): Json<ExchangeRequest>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    let session = authenticate_headers(&state, &headers, &[Role::Captain])?;
    if id != state.competition_id {
        return Err((StatusCode::NOT_FOUND, Json(json!({ "gone": true }))));
    }
    if body.entries.len() > MAX_EXCHANGE_ENTRIES {
        return Err((
            StatusCode::BAD_REQUEST,
            Json(json!({ "problem": "Too many entries in one exchange" })),
        ));
    }

    let state_bg = state.clone();
    tokio::task::spawn_blocking(move || {
        let mut store = state_bg.store.lock();
        let event_id = session.team_event_id.as_deref().unwrap_or("");
        let teams = store.teams_for_event(event_id);
        if !captain_session_matches_teams(&teams, &session) {
            return Err((
                StatusCode::UNAUTHORIZED,
                Json(json!({ "problem": "Team code rotated or expired" })),
            ));
        }
        let team_id = session.team_id.as_deref().unwrap_or("");

        let mut accepted = Vec::new();
        let mut barred = Vec::new();
        if !body.entries.is_empty() {
            let resolved = resolve_log_state(store.all_entries());
            for entry in body.entries {
                if is_valid_entry(&entry)
                    && entry_id_allowed(&session, &entry.id)
                    && captain_key_allowed(
                        &resolved,
                        &store.meta.captain_permissions,
                        event_id,
                        team_id,
                        &entry.key,
                    )
                {
                    accepted.push(entry);
                } else {
                    barred.push(entry.id);
                }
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
                diag::log_warn(
                    "local_server_save_sessions_failed",
                    json!({ "error": err.to_string() }),
                );
            }
        }

        let refused: Vec<String> = barred
            .into_iter()
            .filter(|entry_id| !store.has_id(entry_id))
            .collect();

        let next = store.len();
        let entries: Vec<Entry> = store
            .entries_after(body.after)
            .into_iter()
            .filter_map(staff_entry)
            .collect();
        let events = store.meta.event_ids();
        drop(store);

        if added > 0 {
            state_bg.emit(LocalServerSignal::Log { position: next });
            (state_bg.notify_host)("log");
        }

        Ok(Json(json!({
            "events": events,
            "entries": entries,
            "next": next,
            "refused": refused,
        })))
    })
    .await
    .map_err(|err| {
        (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "problem": format!("Captain exchange task failed: {err}") })),
        )
    })?
}

