// LAN discovery, pairing join, live piste display feeds, and SSE streams for fency.local.

use axum::extract::{ConnectInfo, Path, Query, State};
use axum::http::{HeaderMap, HeaderValue, StatusCode, header};
use axum::response::sse::{Event, KeepAlive, Sse};
use axum::response::{IntoResponse, Response};
use axum::Json;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::convert::Infallible;
use std::net::{IpAddr, SocketAddr};
use std::sync::Arc;
use std::time::Duration;
use tokio_stream::StreamExt;
use tokio_stream::wrappers::BroadcastStream;

use crate::diag;
use crate::local_server::auth::Role;
use crate::local_server::http::{LocalServerSignal, LocalServerState, bearer_token};

pub(super) async fn lan_info(State(state): State<Arc<LocalServerState>>) -> Json<Value> {
    let store = state.store.lock();
    Json(json!({
        "competitionId": store.meta.competition_id,
        "competitionName": store.meta.competition_name(),
        "metaVersion": store.meta.meta_version,
        "displayPublic": store.sessions.display_public,
        "hostVersion": diag::app_version(),
    }))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct JoinRequest {
    code: String,
    #[serde(default)]
    label: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct JoinResponse {
    token: String,
    peer_id: String,
    role: Role,
    competition_id: String,
    competition_name: String,
    device_prefix: String,
    official: Option<OfficialIdentity>,
}

#[derive(Serialize)]
struct OfficialIdentity {
    id: String,
    label: String,
}

pub(super) async fn lan_join(
    State(state): State<Arc<LocalServerState>>,
    extensions: axum::http::Extensions,
    Json(body): Json<JoinRequest>,
) -> Result<Json<JoinResponse>, (StatusCode, Json<Value>)> {
    let ip: IpAddr = extensions
        .get::<ConnectInfo<SocketAddr>>()
        .map(|ConnectInfo(addr)| addr.ip())
        .unwrap_or(IpAddr::from([127, 0, 0, 1]));

    {
        let mut limiter = state.limiter.lock();
        if limiter.is_limited(ip) {
            return Err((
                StatusCode::TOO_MANY_REQUESTS,
                Json(json!({ "problem": "Too many join attempts; wait a minute" })),
            ));
        }
    }

    let state_bg = state.clone();
    tokio::task::spawn_blocking(move || {
        let mut store = state_bg.store.lock();
        let Some((role, official_id)) = store.sessions.match_code(&body.code) else {
            drop(store);
            state_bg.limiter.lock().record_failure(ip);
            return Err((
                StatusCode::UNAUTHORIZED,
                Json(json!({ "problem": "Invalid or expired join code" })),
            ));
        };

        let official = official_id.as_ref().map(|oid| {
            let label = store
                .meta
                .referees
                .iter()
                .find(|r| r.get("id").and_then(Value::as_str) == Some(oid.as_str()))
                .and_then(|r| {
                    r.get("name")
                        .and_then(Value::as_str)
                        .filter(|s| !s.is_empty())
                        .or_else(|| r.get("email").and_then(Value::as_str))
                })
                .unwrap_or("Referee")
                .to_string();
            OfficialIdentity {
                id: oid.clone(),
                label,
            }
        });

        let label = if body.label.trim().is_empty() {
            official
                .as_ref()
                .map(|o| o.label.clone())
                .unwrap_or_else(|| format!("{role:?}"))
        } else {
            body.label
        };
        let host_account = store.meta.host_account.clone();
        let session = store
            .sessions
            .create_session(&host_account, role, label, official_id);
        if let Err(err) = store.save_sessions() {
            diag::log_warn(
                "local_server_save_sessions_failed",
                json!({ "error": err.to_string() }),
            );
        }
        let competition_id = store.meta.competition_id.clone();
        let competition_name = store.meta.competition_name();
        drop(store);

        (state_bg.notify_host)("session");

        Ok(Json(JoinResponse {
            token: session.token,
            peer_id: session.peer_id,
            role: session.role,
            competition_id,
            competition_name,
            device_prefix: session.device_prefix,
            official,
        }))
    })
    .await
    .map_err(|err| {
        (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "problem": format!("Join task failed: {err}") })),
        )
    })?
}


#[derive(Deserialize)]
pub(super) struct StreamQuery {
    token: Option<String>,
}

fn verify_display_access(
    state: &LocalServerState,
    headers: &HeaderMap,
    query_token: Option<&str>,
) -> Result<(), (StatusCode, Json<Value>)> {
    let mut store = state.store.lock();
    if store.sessions.display_public {
        return Ok(());
    }
    let token = bearer_token(headers).or(query_token).ok_or_else(|| {
        (
            StatusCode::UNAUTHORIZED,
            Json(json!({ "problem": "Display code required" })),
        )
    })?;
    store.sessions.authenticate(token).ok_or_else(|| {
        (
            StatusCode::UNAUTHORIZED,
            Json(json!({ "problem": "Invalid display session" })),
        )
    })?;
    Ok(())
}

pub(super) async fn lan_pistes(
    State(state): State<Arc<LocalServerState>>,
    Path(id): Path<String>,
    Query(query): Query<StreamQuery>,
    headers: HeaderMap,
) -> Result<Response, (StatusCode, Json<Value>)> {
    if id != state.competition_id {
        return Err((StatusCode::NOT_FOUND, Json(json!({ "gone": true }))));
    }
    verify_display_access(&state, &headers, query.token.as_deref())?;
    let cache = state.pistes.lock();
    let mut res = Json(json!({
        "title": cache.title,
        "pistes": cache.pistes,
    }))
    .into_response();
    res.headers_mut()
        .insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    Ok(res)
}

pub(super) async fn lan_pistes_stream(
    State(state): State<Arc<LocalServerState>>,
    Path(id): Path<String>,
    Query(query): Query<StreamQuery>,
    headers: HeaderMap,
) -> Result<
    Sse<impl tokio_stream::Stream<Item = Result<Event, Infallible>>>,
    (StatusCode, Json<Value>),
> {
    if id != state.competition_id {
        return Err((StatusCode::NOT_FOUND, Json(json!({ "gone": true }))));
    }
    verify_display_access(&state, &headers, query.token.as_deref())?;

    let initial = {
        let cache = state.pistes.lock();
        json!({ "title": cache.title, "pistes": cache.pistes }).to_string()
    };
    let rx = state.tx.subscribe();

    let first = tokio_stream::once(Ok(Event::default().event("pistes").data(initial)));
    let updates = BroadcastStream::new(rx).filter_map(|msg| match msg {
        Ok(LocalServerSignal::Pistes { title, pistes }) => Some(Ok(Event::default()
            .event("pistes")
            .data(json!({ "title": title, "pistes": pistes }).to_string()))),
        _ => None,
    });

    Ok(Sse::new(first.chain(updates)).keep_alive(
        KeepAlive::new()
            .interval(Duration::from_secs(15))
            .text("ping"),
    ))
}

pub(super) async fn lan_event_stream(
    State(state): State<Arc<LocalServerState>>,
    Path(id): Path<String>,
    Query(query): Query<StreamQuery>,
    headers: HeaderMap,
) -> Result<
    Sse<impl tokio_stream::Stream<Item = Result<Event, Infallible>>>,
    (StatusCode, Json<Value>),
> {
    if id != state.competition_id {
        return Err((StatusCode::NOT_FOUND, Json(json!({ "gone": true }))));
    }
    let token = bearer_token(&headers)
        .or(query.token.as_deref())
        .ok_or_else(|| {
            (
                StatusCode::UNAUTHORIZED,
                Json(json!({ "problem": "Missing session token" })),
            )
        })?;

    let (peer_id, position, meta_version) = {
        let mut store = state.store.lock();
        let session = store.sessions.authenticate(token).ok_or_else(|| {
            (
                StatusCode::UNAUTHORIZED,
                Json(json!({ "problem": "Session expired or revoked" })),
            )
        })?;
        (session.peer_id, store.len(), store.meta.meta_version)
    };

    let rx = state.tx.subscribe();
    let hello = tokio_stream::once(Ok(Event::default()
        .event("log")
        .data(json!({ "position": position, "metaVersion": meta_version }).to_string())));

    let updates = BroadcastStream::new(rx).filter_map(move |msg| match msg {
        Ok(LocalServerSignal::Log { position }) => Some(Ok(Event::default()
            .event("log")
            .data(json!({ "position": position }).to_string()))),
        Ok(LocalServerSignal::Meta { meta_version }) => Some(Ok(Event::default()
            .event("meta")
            .data(json!({ "metaVersion": meta_version }).to_string()))),
        Ok(LocalServerSignal::Revoked { peer_id: revoked }) if revoked == peer_id => {
            Some(Ok(Event::default().event("revoked").data("{}")))
        }
        _ => None,
    });

    Ok(Sse::new(hello.chain(updates)).keep_alive(
        KeepAlive::new()
            .interval(Duration::from_secs(15))
            .text("ping"),
    ))
}

