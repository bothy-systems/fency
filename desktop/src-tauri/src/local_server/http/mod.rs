// Embedded Axum HTTP + SSE server for the local server (fency.local).
// Mirrors fency.events' JSON API paths and shapes so @fency/organizer, RefereeView, and
// LivePisteBoard work identically over the venue LAN with zero internet.

mod captain;
mod display;
mod organizer;

use axum::body::Body;
use axum::extract::State;
use axum::http::{HeaderMap, HeaderValue, Method, Request, StatusCode, Uri, header};
use axum::middleware::{self, Next};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use parking_lot::Mutex;
use serde_json::{Value, json};
use std::net::IpAddr;
use std::sync::Arc;
use tokio::sync::broadcast;

use crate::local_server::auth::{RateLimiter, Role, Session};
use crate::local_server::http::captain::{
    captain_log_exchange, lan_captain_portal, lan_captain_unlock,
};
use crate::local_server::http::display::{
    lan_event_stream, lan_info, lan_join, lan_pistes, lan_pistes_stream,
};
use crate::local_server::http::organizer::{
    get_competition, get_competition_event, lan_referee_page, list_competitions, list_venues,
    organizer_log_exchange, post_competition, referee_log_exchange,
};
use crate::vault::store::LocalServerStore;

pub(super) const MAX_EXCHANGE_ENTRIES: usize = 5000;

pub type AssetLoader = Arc<dyn Fn(&str) -> Option<(Vec<u8>, String)> + Send + Sync>;
pub type ChangeNotifier = Arc<dyn Fn(&str) + Send + Sync>;

#[derive(Clone, Debug)]
pub enum LocalServerSignal {
    Log { position: usize },
    Meta { meta_version: u64 },
    Pistes { title: String, pistes: Value },
    Revoked { peer_id: String },
}

pub struct LivePistesCache {
    pub title: String,
    pub pistes: Value,
}

pub struct LocalServerState {
    pub competition_id: String,
    pub store: Arc<Mutex<LocalServerStore>>,
    pub limiter: Mutex<RateLimiter>,
    pub pistes: Mutex<LivePistesCache>,
    pub tx: broadcast::Sender<LocalServerSignal>,
    pub assets: AssetLoader,
    pub notify_host: ChangeNotifier,
}

impl LocalServerState {
    pub fn emit(&self, signal: LocalServerSignal) {
        let _ = self.tx.send(signal);
    }
}

pub fn router(state: Arc<LocalServerState>) -> Router {
    Router::new()
        .route("/api/lan/info", get(lan_info))
        .route("/api/lan/join", post(lan_join))
        .route("/api/lan/referee/{id}", get(lan_referee_page))
        .route("/api/lan/captain/{id}", get(lan_captain_portal))
        .route("/api/lan/captain/{id}/unlock", post(lan_captain_unlock))
        .route("/api/lan/tournaments/{id}/pistes", get(lan_pistes))
        .route(
            "/api/lan/tournaments/{id}/pistes/stream",
            get(lan_pistes_stream),
        )
        .route("/api/lan/tournaments/{id}/stream", get(lan_event_stream))
        .route("/api/tournaments", get(list_competitions))
        .route(
            "/api/tournaments/{id}",
            get(get_competition).post(post_competition),
        )
        .route(
            "/api/tournaments/{id}/competitions/{event}",
            get(get_competition_event),
        )
        .route("/api/tournaments/{id}/log", post(organizer_log_exchange))
        // Legacy aliases for deployed LAN peers until auto-update rolls through.
        .route("/api/lan/competitions/{id}/pistes", get(lan_pistes))
        .route(
            "/api/lan/competitions/{id}/pistes/stream",
            get(lan_pistes_stream),
        )
        .route("/api/lan/competitions/{id}/stream", get(lan_event_stream))
        .route("/api/competitions", get(list_competitions))
        .route(
            "/api/competitions/{id}",
            get(get_competition).post(post_competition),
        )
        .route(
            "/api/competitions/{id}/events/{event}",
            get(get_competition_event),
        )
        .route("/api/competitions/{id}/log", post(organizer_log_exchange))
        .route("/api/venues", get(list_venues))
        .route("/referee/{id}/log", post(referee_log_exchange))
        .route("/captain/{id}/log", post(captain_log_exchange))
        .fallback(serve_spa)
        .layer(middleware::from_fn(cors_layer))
        .with_state(state)
}

fn is_valid_local_mdns_host(host: &str) -> bool {
    let Some(prefix) = host.strip_suffix(".local") else {
        return false;
    };
    if prefix.is_empty() {
        return false;
    }
    prefix.split('.').all(|label| {
        !label.is_empty()
            && !label.starts_with('-')
            && !label.ends_with('-')
            && label
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b == b'-')
    })
}

fn is_allowed_lan_origin(origin: &str) -> bool {
    let lower = origin.to_ascii_lowercase();
    if lower == "tauri://localhost"
        || lower == "https://tauri.localhost"
        || lower == "http://tauri.localhost"
    {
        return true;
    }
    let Some(rest) = lower
        .strip_prefix("http://")
        .or_else(|| lower.strip_prefix("https://"))
    else {
        return false;
    };
    if rest.is_empty()
        || rest
            .bytes()
            .any(|b| matches!(b, b'/' | b'?' | b'#' | b'@' | b'\\' | b' ' | b'\t'))
    {
        return false;
    }
    let (host, port_opt) = if let Some(after_open) = rest.strip_prefix('[') {
        let Some((ipv6, trailing)) = after_open.split_once(']') else {
            return false;
        };
        if trailing.is_empty() {
            (ipv6, None)
        } else if let Some(port_str) = trailing.strip_prefix(':') {
            (ipv6, Some(port_str))
        } else {
            return false;
        }
    } else if let Some((h, port_str)) = rest.rsplit_once(':') {
        (h, Some(port_str))
    } else {
        (rest, None)
    };
    if let Some(port_str) = port_opt
        && (port_str.is_empty() || port_str.parse::<u16>().is_err())
    {
        return false;
    }
    if host == "localhost" || host == "127.0.0.1" || host == "::1" || is_valid_local_mdns_host(host)
    {
        return true;
    }
    if let Ok(IpAddr::V4(ip)) = host.parse::<IpAddr>() {
        let [a, b, _, _] = ip.octets();
        return a == 10 || (a == 192 && b == 168) || (a == 172 && (16..=31).contains(&b));
    }
    false
}

async fn cors_layer(req: Request<Body>, next: Next) -> Response {
    let allowed_origin = req
        .headers()
        .get(header::ORIGIN)
        .and_then(|v| v.to_str().ok())
        .filter(|o| is_allowed_lan_origin(o))
        .and_then(|o| HeaderValue::from_str(o).ok());

    if req.method() == Method::OPTIONS {
        return add_cors_headers(StatusCode::NO_CONTENT.into_response(), allowed_origin);
    }
    let response = next.run(req).await;
    add_cors_headers(response, allowed_origin)
}

fn add_cors_headers(mut response: Response, allowed_origin: Option<HeaderValue>) -> Response {
    let headers = response.headers_mut();
    if let Some(origin) = allowed_origin {
        headers.insert(header::ACCESS_CONTROL_ALLOW_ORIGIN, origin);
        headers.insert(header::VARY, HeaderValue::from_static("Origin"));
        headers.insert(
            header::ACCESS_CONTROL_ALLOW_HEADERS,
            HeaderValue::from_static("authorization, content-type"),
        );
        headers.insert(
            header::ACCESS_CONTROL_ALLOW_METHODS,
            HeaderValue::from_static("GET, POST, OPTIONS"),
        );
    }
    response
}

pub(super) fn bearer_token(headers: &HeaderMap) -> Option<&str> {
    let raw = headers.get(header::AUTHORIZATION)?.to_str().ok()?;
    raw.strip_prefix("Bearer ").or_else(|| raw.strip_prefix("bearer "))
}

pub(super) fn authenticate_headers(
    state: &LocalServerState,
    headers: &HeaderMap,
    allowed_roles: &[Role],
) -> Result<Session, (StatusCode, Json<Value>)> {
    let token = bearer_token(headers).ok_or_else(|| {
        (
            StatusCode::UNAUTHORIZED,
            Json(json!({ "problem": "Sign in to the local server first" })),
        )
    })?;
    let mut store = state.store.lock();
    let session = store.sessions.authenticate(token).ok_or_else(|| {
        (
            StatusCode::UNAUTHORIZED,
            Json(json!({ "problem": "Session expired or revoked" })),
        )
    })?;
    if !allowed_roles.contains(&session.role) {
        return Err((
            StatusCode::FORBIDDEN,
            Json(json!({ "problem": "Not permitted for this role" })),
        ));
    }
    Ok(session)
}


async fn serve_spa(State(state): State<Arc<LocalServerState>>, uri: Uri) -> Response {
    let raw = uri.path().trim_start_matches('/');
    if raw.starts_with("api/") {
        return (StatusCode::NOT_FOUND, Json(json!({ "problem": "Not found" }))).into_response();
    }
    let candidates: Vec<&str> = if raw.is_empty() {
        vec!["index.html"]
    } else if raw.contains('.') {
        vec![raw]
    } else {
        vec![raw, "index.html"]
    };

    for path in candidates {
        if let Some((bytes, mime)) = (state.assets)(path) {
            let cache = if path.starts_with("_app/immutable/") {
                "public, max-age=31536000, immutable"
            } else {
                "no-cache"
            };
            let mut res = (StatusCode::OK, bytes).into_response();
            if let Ok(ct) = HeaderValue::from_str(&mime) {
                res.headers_mut().insert(header::CONTENT_TYPE, ct);
            }
            res.headers_mut()
                .insert(header::CACHE_CONTROL, HeaderValue::from_static(cache));
            return res;
        }
    }

    (
        StatusCode::NOT_FOUND,
        "Local server UI bundle not found (build @fency/desktop first)",
    )
        .into_response()
}

pub(super) fn new_uuid_v4() -> String {
    use rand::Rng;
    let mut bytes = [0u8; 16];
    rand::rng().fill(&mut bytes);
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    format!(
        "{:02x}{:02x}{:02x}{:02x}-{:02x}{:02x}-{:02x}{:02x}-{:02x}{:02x}-{:02x}{:02x}{:02x}{:02x}{:02x}{:02x}",
        bytes[0],
        bytes[1],
        bytes[2],
        bytes[3],
        bytes[4],
        bytes[5],
        bytes[6],
        bytes[7],
        bytes[8],
        bytes[9],
        bytes[10],
        bytes[11],
        bytes[12],
        bytes[13],
        bytes[14],
        bytes[15]
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::local_server::http::organizer::normalize_event_format;
    use crate::vault::store::{Entry, LocalServerMeta, RefereeAllowlist};
    use std::collections::HashMap;
    use http_body_util::BodyExt;
    use tempfile::tempdir;
    use tower::ServiceExt;

    const COMP: &str = "11111111-1111-4111-8111-111111111111";
    const EV: &str = "22222222-2222-4222-8222-222222222222";
    const HOST_ACC: &str = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    const REF_ID: &str = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

    fn test_state(dir: &std::path::Path) -> Arc<LocalServerState> {
        let mut perms = HashMap::new();
        perms.insert(
            REF_ID.to_string(),
            RefereeAllowlist {
                exact: vec![format!("event/{EV}/bout/1/f1:f2")],
                prefixes: vec![format!("event/{EV}/card/")],
            },
        );
        let meta = LocalServerMeta {
            version: 1,
            meta_version: 1,
            competition_id: COMP.into(),
            host_account: HOST_ACC.into(),
            competition: json!({ "id": COMP, "name": "London Open" }),
            events: vec![json!({ "id": EV, "weapon": "foil", "gender": "men", "category": "Senior", "uploaded": false })],
            organisers: vec![],
            referees: vec![json!({ "id": REF_ID, "name": "Alex Ref", "email": "ref@example.com" })],
            payments: json!({ "f1": "paid" }),
            screens: vec![],
            referee_permissions: perms,
            captain_permissions: HashMap::new(),
            pending_meta_ops: vec![],
        };
        let store = LocalServerStore::open(dir.to_path_buf(), meta, vec![]).unwrap();
        let (tx, _) = broadcast::channel(64);
        Arc::new(LocalServerState {
            competition_id: COMP.into(),
            store: Arc::new(Mutex::new(store)),
            limiter: Mutex::new(RateLimiter::new()),
            pistes: Mutex::new(LivePistesCache {
                title: "London Open".into(),
                pistes: json!([]),
            }),
            tx,
            assets: Arc::new(|path| {
                if path == "index.html" {
                    Some((b"<html>venue</html>".to_vec(), "text/html".into()))
                } else {
                    None
                }
            }),
            notify_host: Arc::new(|_| {}),
        })
    }

    async fn json_body(res: Response) -> Value {
        let bytes = res.into_body().collect().await.unwrap().to_bytes();
        serde_json::from_slice(&bytes).unwrap()
    }

    #[tokio::test]
    async fn full_lan_join_exchange_acl_dob_redaction_and_spa_fallback() {
        let dir = tempdir().unwrap();
        let state = test_state(dir.path());
        let app = router(state.clone());

        // 1. Info endpoint & SPA fallback
        let info_res = app
            .clone()
            .oneshot(Request::get("/api/lan/info").body(Body::empty()).unwrap())
            .await
            .unwrap();
        assert_eq!(info_res.status(), StatusCode::OK);
        assert_eq!(json_body(info_res).await["competitionName"], "London Open");

        let spa_res = app
            .clone()
            .oneshot(Request::get("/join").body(Body::empty()).unwrap())
            .await
            .unwrap();
        assert_eq!(spa_res.status(), StatusCode::OK);

        // 2. Organizer joins via join code and writes a fencer entry with DOB
        let org_code = state.store.lock().sessions.join_codes.organizer.clone();
        let join_org = app
            .clone()
            .oneshot(
                Request::post("/api/lan/join")
                    .header(header::CONTENT_TYPE, "application/json")
                    .body(Body::from(
                        json!({ "code": org_code, "label": "DT Laptop 2" }).to_string(),
                    ))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(join_org.status(), StatusCode::OK);
        let org_session = json_body(join_org).await;
        let org_token = org_session["token"].as_str().unwrap().to_string();
        let org_prefix = org_session["devicePrefix"].as_str().unwrap().to_string();
        assert!(org_prefix.starts_with(&format!("{HOST_ACC}.d-")));

        let fencer_entry = json!({
            "id": format!("{org_prefix}-aa11/000001"),
            "key": format!("event/{EV}/fencer/f1"),
            "value": { "given": "Alice", "family": "Smith", "dob": "2002-04-10" },
            "replaces": [],
            "at": "2026-12-04T09:00:00Z"
        });
        let org_sync = app
            .clone()
            .oneshot(
                Request::post(format!("/api/competitions/{COMP}/log"))
                    .header(header::AUTHORIZATION, format!("Bearer {org_token}"))
                    .header(header::CONTENT_TYPE, "application/json")
                    .body(Body::from(json!({ "after": 0, "entries": [fencer_entry] }).to_string()))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(org_sync.status(), StatusCode::OK);
        let org_body = json_body(org_sync).await;
        assert_eq!(org_body["next"], 1);
        assert_eq!(org_body["entries"][0]["value"]["dob"], "2002-04-10");

        // 3. Referee joins, receives DOB-redacted fencer, writes allowed bout, and is refused disallowed key
        let ref_code = state
            .store
            .lock()
            .sessions
            .referee_codes
            .get(REF_ID)
            .unwrap()
            .clone();
        let join_ref = app
            .clone()
            .oneshot(
                Request::post("/api/lan/join")
                    .header(header::CONTENT_TYPE, "application/json")
                    .body(Body::from(json!({ "code": ref_code }).to_string()))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(join_ref.status(), StatusCode::OK);
        let ref_session = json_body(join_ref).await;
        let ref_token = ref_session["token"].as_str().unwrap().to_string();
        let ref_prefix = ref_session["devicePrefix"].as_str().unwrap().to_string();

        let ref_sync = app
            .clone()
            .oneshot(
                Request::post(format!("/referee/{COMP}/log"))
                    .header(header::AUTHORIZATION, format!("Bearer {ref_token}"))
                    .header(header::CONTENT_TYPE, "application/json")
                    .body(Body::from(
                        json!({
                            "after": 0,
                            "entries": [
                                {
                                    "id": format!("{ref_prefix}-bb22/000001"),
                                    "key": format!("event/{EV}/bout/1/f1:f2"),
                                    "value": { "hits": [5, 3], "winner": "right" },
                                    "replaces": [],
                                    "at": "2026-12-04T09:05:00Z"
                                },
                                {
                                    "id": format!("{ref_prefix}-bb22/000002"),
                                    "key": format!("event/{EV}/present/f1"),
                                    "value": true,
                                    "replaces": [],
                                    "at": "2026-12-04T09:05:01Z"
                                }
                            ]
                        })
                        .to_string(),
                    ))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(ref_sync.status(), StatusCode::OK);
        let ref_body = json_body(ref_sync).await;
        assert_eq!(ref_body["next"], 2);
        assert_eq!(ref_body["refused"], json!([format!("{ref_prefix}-bb22/000002")]));
        // Fencer entry has DOB stripped for referee
        assert!(ref_body["entries"][0]["value"].get("dob").is_none());
        assert_eq!(ref_body["entries"][0]["value"]["given"], "Alice");
    }

    #[tokio::test]
    async fn desk_acl_session_revocation_offline_event_add_and_display_gate() {
        let dir = tempdir().unwrap();
        let state = test_state(dir.path());
        let app = router(state.clone());

        // 1. Desk joins: may write present/*, refused bout/*
        let desk_code = state.store.lock().sessions.join_codes.desk.clone();
        let join_desk = app
            .clone()
            .oneshot(
                Request::post("/api/lan/join")
                    .header(header::CONTENT_TYPE, "application/json")
                    .body(Body::from(
                        json!({ "code": desk_code, "label": "Check-in iPad" }).to_string(),
                    ))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(join_desk.status(), StatusCode::OK);
        let desk = json_body(join_desk).await;
        let desk_token = desk["token"].as_str().unwrap().to_string();
        let desk_peer = desk["peerId"].as_str().unwrap().to_string();
        let desk_prefix = desk["devicePrefix"].as_str().unwrap().to_string();

        let desk_sync = app
            .clone()
            .oneshot(
                Request::post(format!("/referee/{COMP}/log"))
                    .header(header::AUTHORIZATION, format!("Bearer {desk_token}"))
                    .header(header::CONTENT_TYPE, "application/json")
                    .body(Body::from(
                        json!({
                            "after": 0,
                            "entries": [
                                {
                                    "id": format!("{desk_prefix}-t1/000001"),
                                    "key": format!("event/{EV}/present/f1"),
                                    "value": true,
                                    "replaces": [],
                                    "at": "2026-12-04T09:10:00Z"
                                },
                                {
                                    "id": format!("{desk_prefix}-t1/000002"),
                                    "key": format!("event/{EV}/bout/1/f1:f2"),
                                    "value": { "hits": [5, 2], "winner": "right" },
                                    "replaces": [],
                                    "at": "2026-12-04T09:10:01Z"
                                }
                            ]
                        })
                        .to_string(),
                    ))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(desk_sync.status(), StatusCode::OK);
        let desk_body = json_body(desk_sync).await;
        assert_eq!(desk_body["next"], 1);
        assert_eq!(desk_body["refused"], json!([format!("{desk_prefix}-t1/000002")]));

        // 2. Revoking desk session immediately blocks further requests
        assert!(state.store.lock().sessions.revoke(&desk_peer));
        let after_revoke = app
            .clone()
            .oneshot(
                Request::post(format!("/referee/{COMP}/log"))
                    .header(header::AUTHORIZATION, format!("Bearer {desk_token}"))
                    .header(header::CONTENT_TYPE, "application/json")
                    .body(Body::from(json!({ "after": 0, "entries": [] }).to_string()))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(after_revoke.status(), StatusCode::UNAUTHORIZED);

        // 3. Display public toggle gates /api/lan/competitions/:id/pistes
        let open_pistes = app
            .clone()
            .oneshot(
                Request::get(format!("/api/lan/competitions/{COMP}/pistes"))
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(open_pistes.status(), StatusCode::OK);

        state.store.lock().sessions.display_public = false;
        let locked_pistes = app
            .clone()
            .oneshot(
                Request::get(format!("/api/lan/competitions/{COMP}/pistes"))
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(locked_pistes.status(), StatusCode::UNAUTHORIZED);
    }

    #[tokio::test]
    async fn offline_captain_portal_unlock_acls_and_code_rotation() {
        let dir = tempdir().unwrap();
        let state = test_state(dir.path());
        let app = router(state.clone());

        // Seed two teams in the hosted competition log with 4-char captain codes.
        state
            .store
            .lock()
            .append_entries(vec![
                Entry {
                    id: "host-1".into(),
                    key: format!("event/{EV}/team/team-a"),
                    value: json!({ "name": "Cambridge 1", "club": "CUFC", "nation": "GBR", "rank": 1, "captainCode": "K7P2" }),
                    replaces: vec![],
                    at: "2026-12-05T10:00:00Z".into(),
                },
                Entry {
                    id: "host-2".into(),
                    key: format!("event/{EV}/team/team-b"),
                    value: json!({ "name": "Oxford 1", "club": "OUFC", "nation": "GBR", "rank": 2, "captainCode": "M4Q9" }),
                    replaces: vec![],
                    at: "2026-12-05T10:00:01Z".into(),
                },
            ])
            .unwrap();

        // 1. Portal lists teams without exposing captainCode.
        let portal = app
            .clone()
            .oneshot(
                Request::get(format!("/api/lan/captain/{COMP}?event={EV}"))
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(portal.status(), StatusCode::OK);
        let portal_body = json_body(portal).await;
        assert_eq!(portal_body["teams"].as_array().unwrap().len(), 2);
        assert!(portal_body["teams"][0].get("captainCode").is_none());

        // 2. Wrong code is rejected with 403; valid 4-char code unlocks Team A.
        let bad = app
            .clone()
            .oneshot(
                Request::post(format!("/api/lan/captain/{COMP}/unlock"))
                    .header(header::CONTENT_TYPE, "application/json")
                    .body(Body::from(
                        json!({ "eventId": EV, "teamId": "team-a", "code": "XXXX" }).to_string(),
                    ))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(bad.status(), StatusCode::FORBIDDEN);

        let ok = app
            .clone()
            .oneshot(
                Request::post(format!("/api/lan/captain/{COMP}/unlock"))
                    .header(header::CONTENT_TYPE, "application/json")
                    .body(Body::from(
                        json!({ "eventId": EV, "teamId": "team-a", "code": "k7-p2" }).to_string(),
                    ))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(ok.status(), StatusCode::OK);
        let unlocked = json_body(ok).await;
        let token = unlocked["token"].as_str().unwrap().to_string();
        let prefix = unlocked["devicePrefix"].as_str().unwrap().to_string();

        // 3. Captain can write own defaultLineup & memberPresent, but NOT another team's or bout scores.
        let sync_res = app
            .clone()
            .oneshot(
                Request::post(format!("/captain/{COMP}/log"))
                    .header(header::AUTHORIZATION, format!("Bearer {token}"))
                    .header(header::CONTENT_TYPE, "application/json")
                    .body(Body::from(
                        json!({
                            "after": 0,
                            "entries": [
                                {
                                    "id": format!("{prefix}-1"),
                                    "key": format!("event/{EV}/defaultLineup/team-a"),
                                    "value": { "starters": ["m1", "m2", "m3"], "reserve": "m4", "locked": false },
                                    "replaces": [],
                                    "at": "2026-12-05T10:05:00Z"
                                },
                                {
                                    "id": format!("{prefix}-2"),
                                    "key": format!("event/{EV}/memberPresent/team-a/m1"),
                                    "value": true,
                                    "replaces": [],
                                    "at": "2026-12-05T10:05:01Z"
                                },
                                {
                                    "id": format!("{prefix}-3"),
                                    "key": format!("event/{EV}/defaultLineup/team-b"),
                                    "value": { "starters": ["x1", "x2", "x3"], "reserve": null, "locked": false },
                                    "replaces": [],
                                    "at": "2026-12-05T10:05:02Z"
                                },
                                {
                                    "id": format!("{prefix}-4"),
                                    "key": format!("event/{EV}/leg/m1/1"),
                                    "value": { "cumulative": [5, 0], "endedBy": "target" },
                                    "replaces": [],
                                    "at": "2026-12-05T10:05:03Z"
                                }
                            ]
                        })
                        .to_string(),
                    ))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(sync_res.status(), StatusCode::OK);
        let sync_body = json_body(sync_res).await;
        assert_eq!(sync_body["next"], 4);
        assert_eq!(
            sync_body["refused"],
            json!([format!("{prefix}-3"), format!("{prefix}-4")])
        );
        // Returned log entries MUST strip captainCode from every team entry.
        for returned in sync_body["entries"].as_array().unwrap() {
            if returned["key"].as_str().unwrap().contains("/team/") {
                assert!(returned["value"].get("captainCode").is_none());
            }
        }

        // 3b. Captain cannot overwrite rival lineup or forge rival approval.
        state
            .store
            .lock()
            .append_entries(vec![Entry {
                id: "host-fx".into(),
                key: format!("event/{EV}/fixture/fx1"),
                value: json!({
                    "home": "team-a",
                    "away": "team-b",
                    "weaponMatches": { "foil": "mf" }
                }),
                replaces: vec![],
                at: "2026-12-05T10:06:00Z".into(),
            }])
            .unwrap();
        let cross_res = app
            .clone()
            .oneshot(
                Request::post(format!("/captain/{COMP}/log"))
                    .header(header::AUTHORIZATION, format!("Bearer {token}"))
                    .header(header::CONTENT_TYPE, "application/json")
                    .body(Body::from(
                        json!({
                            "after": 5,
                            "entries": [
                                {
                                    "id": format!("{prefix}-own-lineup"),
                                    "key": format!("event/{EV}/lineup/mf/0"),
                                    "value": { "starters": ["m1", "m2", "m3"], "reserve": null, "locked": false },
                                    "replaces": [],
                                    "at": "2026-12-05T10:06:01Z"
                                },
                                {
                                    "id": format!("{prefix}-rival-lineup"),
                                    "key": format!("event/{EV}/lineup/mf/1"),
                                    "value": { "starters": ["x1", "x2", "x3"], "reserve": null, "locked": true },
                                    "replaces": [],
                                    "at": "2026-12-05T10:06:02Z"
                                },
                                {
                                    "id": format!("{prefix}-rival-approval"),
                                    "key": format!("event/{EV}/approval/fx1/1"),
                                    "value": { "approved": true },
                                    "replaces": [],
                                    "at": "2026-12-05T10:06:03Z"
                                }
                            ]
                        })
                        .to_string(),
                    ))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(cross_res.status(), StatusCode::OK);
        let cross_body = json_body(cross_res).await;
        assert_eq!(
            cross_body["refused"],
            json!([
                format!("{prefix}-rival-lineup"),
                format!("{prefix}-rival-approval")
            ])
        );

        // 4. Rotating Team A's captainCode in the log immediately invalidates the old captain token!
        state
            .store
            .lock()
            .append_entries(vec![Entry {
                id: "host-3".into(),
                key: format!("event/{EV}/team/team-a"),
                value: json!({ "name": "Cambridge 1", "club": "CUFC", "nation": "GBR", "rank": 1, "captainCode": "Z9W3" }),
                replaces: vec!["host-1".into()],
                at: "2026-12-05T10:10:00Z".into(),
            }])
            .unwrap();

        let after_rotate = app
            .clone()
            .oneshot(
                Request::post(format!("/captain/{COMP}/log"))
                    .header(header::AUTHORIZATION, format!("Bearer {token}"))
                    .header(header::CONTENT_TYPE, "application/json")
                    .body(Body::from(json!({ "after": 0, "entries": [] }).to_string()))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(after_rotate.status(), StatusCode::UNAUTHORIZED);
    }

    #[tokio::test]
    async fn cors_allows_lan_and_tauri_origins_but_blocks_public_web_origins() {
        let dir = tempdir().unwrap();
        let state = test_state(dir.path());
        let app = router(state);

        let lan_res = app
            .clone()
            .oneshot(
                Request::get("/api/lan/info")
                    .header(header::ORIGIN, "http://192.168.1.42:50180")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(
            lan_res.headers().get(header::ACCESS_CONTROL_ALLOW_ORIGIN),
            Some(&HeaderValue::from_static("http://192.168.1.42:50180"))
        );

        let evil_res = app
            .oneshot(
                Request::get("/api/lan/info")
                    .header(header::ORIGIN, "https://evil.example.com")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert!(
            evil_res
                .headers()
                .get(header::ACCESS_CONTROL_ALLOW_ORIGIN)
                .is_none()
        );

        assert!(is_allowed_lan_origin("http://[::1]:50180"));
        assert!(is_allowed_lan_origin("http://fency.local:50180"));
        assert!(!is_allowed_lan_origin("http://evil.com?.local"));
        assert!(!is_allowed_lan_origin("http://localhost:80@evil.com"));
        assert!(!is_allowed_lan_origin("http://.local"));
        assert!(!is_allowed_lan_origin("http://192.168.1.1:notaport"));
    }

    #[tokio::test]
    async fn offline_event_add_normalizes_mode_participants_and_format() {
        let dir = tempdir().unwrap();
        let state = test_state(dir.path());
        let app = router(state.clone());

        let org_code = state.store.lock().sessions.join_codes.organizer.clone();
        let join = app
            .clone()
            .oneshot(
                Request::post("/api/lan/join")
                    .header(header::CONTENT_TYPE, "application/json")
                    .body(Body::from(json!({ "code": org_code }).to_string()))
                    .unwrap(),
            )
            .await
            .unwrap();
        let org_token = json_body(join).await["token"].as_str().unwrap().to_string();

        let boundary = "----fency-test-boundary";
        let body = format!(
            "--{boundary}\r\nContent-Disposition: form-data; name=\"action\"\r\n\r\nadd\r\n\
             --{boundary}\r\nContent-Disposition: form-data; name=\"weapon\"\r\n\r\nepee\r\n\
             --{boundary}\r\nContent-Disposition: form-data; name=\"gender\"\r\n\r\nmixed\r\n\
             --{boundary}\r\nContent-Disposition: form-data; name=\"category\"\r\n\r\nSenior\r\n\
             --{boundary}\r\nContent-Disposition: form-data; name=\"participants\"\r\n\r\nteam\r\n\
             --{boundary}\r\nContent-Disposition: form-data; name=\"format\"\r\n\r\nbucs_3w\r\n\
             --{boundary}--\r\n"
        );

        let res = app
            .clone()
            .oneshot(
                Request::post(format!("/api/competitions/{COMP}"))
                    .header(header::AUTHORIZATION, format!("Bearer {org_token}"))
                    .header(
                        header::CONTENT_TYPE,
                        format!("multipart/form-data; boundary={boundary}"),
                    )
                    .body(Body::from(body))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(res.status(), StatusCode::OK);
        let added = json_body(res).await;
        let new_id = added["id"].as_str().unwrap().to_string();

        {
            let store = state.store.lock();
            let ev = store
                .meta
                .events
                .iter()
                .find(|e| e["id"].as_str() == Some(new_id.as_str()))
                .unwrap();
            assert_eq!(ev["mode"], "standing");
            assert_eq!(ev["participants"], "team");
            assert_eq!(ev["format"], "bucs_3w");
        }
        assert_eq!(
            normalize_event_format(Some("seated"), Some("individual"), Some("sparring")),
            ("seated", "individual", "sparring")
        );
        assert_eq!(
            normalize_event_format(None, None, Some("team_best_of_9")),
            ("standing", "team", "best_of_9")
        );
        assert_eq!(
            normalize_event_format(None, None, Some("bucs_3w")),
            ("standing", "team", "bucs_3w")
        );
        assert_eq!(
            normalize_event_format(None, None, None),
            ("standing", "individual", "standard")
        );

        // Duplicate differing only by mode must be rejected (matches Postgres events_local_category).
        let dup_body = format!(
            "--{boundary}\r\nContent-Disposition: form-data; name=\"action\"\r\n\r\nadd\r\n\
             --{boundary}\r\nContent-Disposition: form-data; name=\"weapon\"\r\n\r\nfoil\r\n\
             --{boundary}\r\nContent-Disposition: form-data; name=\"gender\"\r\n\r\nmen\r\n\
             --{boundary}\r\nContent-Disposition: form-data; name=\"category\"\r\n\r\nSenior\r\n\
             --{boundary}\r\nContent-Disposition: form-data; name=\"mode\"\r\n\r\nseated\r\n\
             --{boundary}--\r\n"
        );
        let dup_res = app
            .clone()
            .oneshot(
                Request::post(format!("/api/competitions/{COMP}"))
                    .header(header::AUTHORIZATION, format!("Bearer {org_token}"))
                    .header(
                        header::CONTENT_TYPE,
                        format!("multipart/form-data; boundary={boundary}"),
                    )
                    .body(Body::from(dup_body))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(dup_res.status(), StatusCode::BAD_REQUEST);

        // Multi-byte UTF-8 category (25 Cyrillic chars = 50 bytes) succeeds because chars().count() <= 40.
        let cyrillic_cat = "Ветераны категории А один";
        assert!(cyrillic_cat.len() > 40);
        assert!(cyrillic_cat.chars().count() <= 40);
        let utf8_body = format!(
            "--{boundary}\r\nContent-Disposition: form-data; name=\"action\"\r\n\r\nadd\r\n\
             --{boundary}\r\nContent-Disposition: form-data; name=\"weapon\"\r\n\r\nfoil\r\n\
             --{boundary}\r\nContent-Disposition: form-data; name=\"gender\"\r\n\r\nmen\r\n\
             --{boundary}\r\nContent-Disposition: form-data; name=\"category\"\r\n\r\n{cyrillic_cat}\r\n\
             --{boundary}--\r\n"
        );
        let utf8_res = app
            .clone()
            .oneshot(
                Request::post(format!("/api/competitions/{COMP}"))
                    .header(header::AUTHORIZATION, format!("Bearer {org_token}"))
                    .header(
                        header::CONTENT_TYPE,
                        format!("multipart/form-data; boundary={boundary}"),
                    )
                    .body(Body::from(utf8_body))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(utf8_res.status(), StatusCode::OK);
        let utf8_id = json_body(utf8_res).await["id"].as_str().unwrap().to_string();

        // Renaming the Cyrillic event onto the existing "Senior" sibling must be rejected.
        let rename_dup_body = format!(
            "--{boundary}\r\nContent-Disposition: form-data; name=\"action\"\r\n\r\nrename\r\n\
             --{boundary}\r\nContent-Disposition: form-data; name=\"id\"\r\n\r\n{utf8_id}\r\n\
             --{boundary}\r\nContent-Disposition: form-data; name=\"category\"\r\n\r\nSenior\r\n\
             --{boundary}--\r\n"
        );
        let rename_dup_res = app
            .clone()
            .oneshot(
                Request::post(format!("/api/competitions/{COMP}"))
                    .header(header::AUTHORIZATION, format!("Bearer {org_token}"))
                    .header(
                        header::CONTENT_TYPE,
                        format!("multipart/form-data; boundary={boundary}"),
                    )
                    .body(Body::from(rename_dup_body))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(rename_dup_res.status(), StatusCode::BAD_REQUEST);

        // Unknown event_id on captain unlock is rejected without scanning/caching arbitrary IDs.
        let bad_event = app
            .clone()
            .oneshot(
                Request::post(format!("/api/lan/captain/{COMP}/unlock"))
                    .header(header::CONTENT_TYPE, "application/json")
                    .body(Body::from(
                        json!({ "eventId": "not-a-real-event", "teamId": "team-a", "code": "K7P2" })
                            .to_string(),
                    ))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(bad_event.status(), StatusCode::FORBIDDEN);

        // Canonical /api/tournaments/* routes serve the exact same LAN responses as legacy /api/competitions/*.
        let tourney_res = app
            .clone()
            .oneshot(
                Request::get(format!("/api/tournaments/{COMP}"))
                    .header(header::AUTHORIZATION, format!("Bearer {org_token}"))
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(tourney_res.status(), StatusCode::OK);
        let comp_res = app
            .clone()
            .oneshot(
                Request::get(format!("/api/tournaments/{COMP}/competitions/{utf8_id}"))
                    .header(header::AUTHORIZATION, format!("Bearer {org_token}"))
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(comp_res.status(), StatusCode::OK);
    }
}
