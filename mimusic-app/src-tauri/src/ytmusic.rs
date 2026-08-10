// YouTube Music auth + playlist sync via Google OAuth 2.0 + YouTube Data API v3.
//
// Plan C: the user registers their own OAuth client once
// (https://console.cloud.google.com/apis/credentials → "Desktop app" client),
// pastes the Client ID and Client Secret into MIMUSIC, and then logs in with a
// single click — browser opens, they authorize, come back, done. Access tokens
// are auto-refreshed when they expire. The same approach every desktop app
// uses when it needs official YouTube access.
//
// Scope: `youtube.readonly` — read user-created playlists. Note that
// auto-generated playlists (Liked Music, mixes) are NOT exposed by the official
// API, only by the InnerTube API, which would require cookie auth.

use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine as _};
use rand::Rng;
use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc;
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter};

/// Global guard so background autosync and `ytmusic_force_sync` never run at once.
static AUTOSYNC_IN_FLIGHT: AtomicBool = AtomicBool::new(false);

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StoredCredentials {
    pub access_token: String,
    pub refresh_token: String,
    pub scope: String,
    pub token_type: String,
    pub expires_at: i64, // unix seconds
    pub account_email: Option<String>,
    pub account_name: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CachedPlaylist {
    pub id: String,
    pub title: String,
    pub description: String,
    /// Item count reported by YouTube Data API (may be 0 if contentDetails missing).
    pub item_count: i64,
    pub thumbnail: String,
    pub privacy: String,
    /// Always "user" for the OAuth path; kept for schema compatibility.
    pub kind: String,
    pub synced_at: i64,
    /// Actual rows in SQLite for this playlist (authoritative for UI when > 0).
    #[serde(default)]
    pub cached_item_count: i64,
    /// Up to 4 non-empty item thumbnail URLs for card mosaic fallback.
    #[serde(default)]
    pub fallback_thumbs: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CachedPlaylistItem {
    pub playlist_id: String,
    pub video_id: String,
    pub position: i64,
    pub title: String,
    pub artist: String,
    pub duration_secs: i64,
    pub thumbnail: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct AccountInfo {
    pub email: Option<String>,
    pub name: Option<String>,
    pub picture: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct YtmusicStatus {
    pub configured: bool,
    pub signed_in: bool,
    pub account: Option<AccountInfo>,
    pub expires_at: Option<i64>,
}

// Google OAuth accepts scopes as a single space-separated string. The previous
// version used line-continuation (`\` + newline) which in Rust *consumes* all
// following whitespace, concatenating the URLs without any separator — producing
// `youtube.readonlyhttps://...userinfo.emailhttps://...` and breaking auth.
// `concat!` joins literal strings at compile-time, no whitespace surprises.
const SCOPE: &str = concat!(
    "https://www.googleapis.com/auth/youtube.readonly",
    " ",
    "https://www.googleapis.com/auth/userinfo.email",
    " ",
    "https://www.googleapis.com/auth/userinfo.profile",
);
const AUTH_URL: &str = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL: &str = "https://accounts.google.com/o/oauth2/token";
const USERINFO_URL: &str = "https://www.googleapis.com/oauth2/v2/userinfo";
const YT_PLAYLISTS_URL: &str = "https://www.googleapis.com/youtube/v3/playlists";
const YT_PLAYLIST_ITEMS_URL: &str = "https://www.googleapis.com/youtube/v3/playlistItems";
const YT_VIDEOS_URL: &str = "https://www.googleapis.com/youtube/v3/videos";

fn now_secs() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

fn rand_state() -> String {
    let bytes: [u8; 24] = rand::thread_rng().gen();
    URL_SAFE_NO_PAD.encode(bytes)
}

fn http_client() -> reqwest::Client {
    reqwest::Client::builder()
        .user_agent("MIMUSIC (github.com/mimusic/desktop)")
        .timeout(std::time::Duration::from_secs(20))
        .build()
        .expect("reqwest client")
}

// ── Public status ──

pub fn status(library: &crate::library::Library) -> YtmusicStatus {
    let configured = library
        .config_get("ytmusic_client_id")
        .ok()
        .flatten()
        .map(|s| !s.trim().is_empty())
        .unwrap_or(false)
        && library
            .config_get("ytmusic_client_secret")
            .ok()
            .flatten()
            .map(|s| !s.trim().is_empty())
            .unwrap_or(false);

    let creds = library.ytmusic_get_credentials().ok().flatten();
    let signed_in = creds
        .as_ref()
        .map(|c| !c.refresh_token.is_empty())
        .unwrap_or(false);

    let account = creds.as_ref().map(|c| AccountInfo {
        email: c.account_email.clone(),
        name: c.account_name.clone(),
        picture: None,
    });

    YtmusicStatus {
        configured,
        signed_in,
        account,
        expires_at: creds.map(|c| c.expires_at),
    }
}

// ── OAuth config (Client ID + Secret, persisted in app_config) ──

pub fn set_oauth_config(
    library: &crate::library::Library,
    client_id: &str,
    client_secret: &str,
) -> anyhow::Result<()> {
    if client_id.trim().is_empty() || client_secret.trim().is_empty() {
        anyhow::bail!("client_id and client_secret must not be empty");
    }
    library.config_set("ytmusic_client_id", client_id.trim())?;
    library.config_set("ytmusic_client_secret", client_secret.trim())?;
    Ok(())
}

pub fn get_oauth_config(
    library: &crate::library::Library,
) -> (Option<String>, Option<String>) {
    (
        library.config_get("ytmusic_client_id").ok().flatten(),
        library.config_get("ytmusic_client_secret").ok().flatten(),
    )
}

pub fn clear_oauth_config(library: &crate::library::Library) -> anyhow::Result<()> {
    library.config_delete("ytmusic_client_id")?;
    library.config_delete("ytmusic_client_secret")?;
    Ok(())
}

// ── Logout ──

pub fn logout(library: &crate::library::Library) -> anyhow::Result<()> {
    library.ytmusic_clear()
}

// ── Login flow ──
//
// 1. Bind a local TCP server (loopback) to capture the OAuth redirect.
// 2. Tell the frontend the auth URL so it can ALSO open the default browser.
// 3. When Google redirects back with `?code=...&state=...` we parse it,
//    exchange for tokens, fetch userinfo, and persist.

pub struct LoginHandle {
    pub auth_url: String,
    pub redirect_uri: String,
    pub receiver: mpsc::Receiver<Result<String, String>>,
}

pub fn login_begin(library: &crate::library::Library) -> anyhow::Result<LoginHandle> {
    let (client_id, client_secret) = get_oauth_config(library);
    let client_id = client_id.ok_or_else(|| anyhow::anyhow!("OAuth client_id not set"))?;
    let _ = client_secret; // validated in set_oauth_config, not used here

    let listener = std::net::TcpListener::bind("127.0.0.1:0")
        .map_err(|e| anyhow::anyhow!("bind local port: {e}"))?;
    let port = listener
        .local_addr()
        .map_err(|e| anyhow::anyhow!("local_addr: {e}"))?
        .port();
    let redirect_uri = format!("http://127.0.0.1:{port}/callback");

    let state = rand_state();
    let (tx, rx) = mpsc::channel::<Result<String, String>>();
    let state_for_thread = state.clone();
    std::thread::spawn(move || {
        serve_callback(listener, tx, state_for_thread);
    });

    let mut url = reqwest::Url::parse(AUTH_URL).expect("hardcoded");
    {
        let mut q = url.query_pairs_mut();
        q.append_pair("client_id", &client_id);
        q.append_pair("redirect_uri", &redirect_uri);
        q.append_pair("response_type", "code");
        q.append_pair("scope", SCOPE);
        q.append_pair("access_type", "offline");
        q.append_pair("include_granted_scopes", "true");
        q.append_pair("prompt", "consent");
        q.append_pair("state", &state);
    }

    Ok(LoginHandle {
        auth_url: url.to_string(),
        redirect_uri,
        receiver: rx,
    })
}

fn serve_callback(
    listener: std::net::TcpListener,
    tx: mpsc::Sender<Result<String, String>>,
    expected_state: String,
) {
    use std::io::{Read, Write};

    let _ = listener.set_nonblocking(false);
    let deadline = std::time::Instant::now() + std::time::Duration::from_secs(180);

    let (mut stream, _addr) = match listener.accept() {
        Ok(v) => v,
        Err(e) => {
            let _ = tx.send(Err(format!("accept: {e}")));
            return;
        }
    };
    let _ = stream.set_read_timeout(Some(std::time::Duration::from_secs(5)));

    let mut buf = [0u8; 4096];
    let mut total = Vec::new();
    loop {
        if std::time::Instant::now() > deadline {
            let _ = tx.send(Err("timeout waiting for callback".into()));
            return;
        }
        match stream.read(&mut buf) {
            Ok(0) => break,
            Ok(n) => {
                total.extend_from_slice(&buf[..n]);
                if total.windows(4).any(|w| w == b"\r\n\r\n") {
                    break;
                }
            }
            Err(_) => break,
        }
    }
    let req = String::from_utf8_lossy(&total);
    let first_line = req.lines().next().unwrap_or("");
    let path_qs = first_line
        .split_whitespace()
        .nth(1)
        .unwrap_or("/")
        .to_string();

    let (_, qs) = match path_qs.split_once('?') {
        Some(v) => v,
        None => ("/", ""),
    };
    let mut code: Option<String> = None;
    let mut state: Option<String> = None;
    let mut error: Option<String> = None;
    for pair in qs.split('&') {
        if let Some((k, v)) = pair.split_once('=') {
            let v = urldecode(v);
            match k {
                "code" => code = Some(v),
                "state" => state = Some(v),
                "error" => error = Some(v),
                _ => {}
            }
        }
    }

    let body_ok = b"<html><body style=\"background:#0c0c10;color:#fff;font-family:sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0\"><div style=\"text-align:center\"><h1 style=\"margin:0 0 12px\">Login complete</h1><p>You can close this tab and return to MIMUSIC.</p></div></body></html>";
    let body_err = b"<html><body style=\"background:#0c0c10;color:#fff;font-family:sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0\"><div style=\"text-align:center\"><h1 style=\"margin:0 0 12px\">Login failed</h1><p>Please return to MIMUSIC and try again.</p></div></body></html>";

    if let Some(err) = error {
        let _ = stream.write_all(b"HTTP/1.1 400 Bad Request\r\nContent-Type: text/html\r\nContent-Length: ");
        let _ = stream.write_all(body_err.len().to_string().as_bytes());
        let _ = stream.write_all(b"\r\nConnection: close\r\n\r\n");
        let _ = stream.write_all(body_err);
        let _ = stream.flush();
        let _ = tx.send(Err(format!("oauth error: {err}")));
        return;
    }

    if state.as_deref() != Some(expected_state.as_str()) {
        let _ = stream.write_all(b"HTTP/1.1 400 Bad Request\r\nContent-Type: text/html\r\nContent-Length: ");
        let _ = stream.write_all(body_err.len().to_string().as_bytes());
        let _ = stream.write_all(b"\r\nConnection: close\r\n\r\n");
        let _ = stream.write_all(body_err);
        let _ = stream.flush();
        let _ = tx.send(Err("state mismatch".into()));
        return;
    }

    match code {
        Some(c) => {
            let _ = stream.write_all(b"HTTP/1.1 200 OK\r\nContent-Type: text/html\r\nContent-Length: ");
            let _ = stream.write_all(body_ok.len().to_string().as_bytes());
            let _ = stream.write_all(b"\r\nConnection: close\r\n\r\n");
            let _ = stream.write_all(body_ok);
            let _ = stream.flush();
            let _ = tx.send(Ok(c));
        }
        None => {
            let _ = stream.write_all(b"HTTP/1.1 400 Bad Request\r\nContent-Type: text/html\r\nContent-Length: ");
            let _ = stream.write_all(body_err.len().to_string().as_bytes());
            let _ = stream.write_all(b"\r\nConnection: close\r\n\r\n");
            let _ = stream.write_all(body_err);
            let _ = stream.flush();
            let _ = tx.send(Err("missing code".into()));
        }
    }
}

fn urldecode(s: &str) -> String {
    let mut out = Vec::with_capacity(s.len());
    let bytes = s.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        match bytes[i] {
            b'+' => {
                out.push(b' ');
                i += 1;
            }
            b'%' if i + 2 < bytes.len() => {
                let hex = std::str::from_utf8(&bytes[i + 1..i + 3]).unwrap_or("");
                if let Ok(b) = u8::from_str_radix(hex, 16) {
                    out.push(b);
                } else {
                    out.push(bytes[i]);
                }
                i += 3;
            }
            b => {
                out.push(b);
                i += 1;
            }
        }
    }
    String::from_utf8_lossy(&out).to_string()
}

#[derive(Debug, Deserialize)]
struct TokenResponse {
    access_token: String,
    refresh_token: Option<String>,
    scope: Option<String>,
    token_type: Option<String>,
    expires_in: Option<i64>,
    #[allow(dead_code)]
    id_token: Option<String>,
}

#[derive(Debug, Deserialize, Serialize)]
struct UserInfo {
    email: Option<String>,
    name: Option<String>,
    picture: Option<String>,
}

/// Exchange the auth code for tokens, fetch userinfo, store credentials.
pub async fn login_complete(
    app: &AppHandle,
    library: &crate::library::Library,
    code: String,
    redirect_uri: String,
) -> anyhow::Result<AccountInfo> {
    let (client_id, client_secret) = get_oauth_config(library);
    let client_id = client_id.ok_or_else(|| anyhow::anyhow!("client_id missing"))?;
    let client_secret = client_secret.ok_or_else(|| anyhow::anyhow!("client_secret missing"))?;

    let client = http_client();
    let resp = client
        .post(TOKEN_URL)
        .form(&[
            ("code", code.as_str()),
            ("client_id", client_id.as_str()),
            ("client_secret", client_secret.as_str()),
            ("redirect_uri", redirect_uri.as_str()),
            ("grant_type", "authorization_code"),
        ])
        .send()
        .await
        .map_err(|e| anyhow::anyhow!("token exchange: {e}"))?;
    if !resp.status().is_success() {
        let body = resp.text().await.unwrap_or_default();
        anyhow::bail!("token exchange failed: {body}");
    }
    let tok: TokenResponse = resp
        .json()
        .await
        .map_err(|e| anyhow::anyhow!("token parse: {e}"))?;

    let info: UserInfo = client
        .get(USERINFO_URL)
        .bearer_auth(&tok.access_token)
        .send()
        .await
        .map_err(|e| anyhow::anyhow!("userinfo: {e}"))?
        .error_for_status()?
        .json()
        .await
        .map_err(|e| anyhow::anyhow!("userinfo parse: {e}"))?;

    let refresh_token = tok
        .refresh_token
        .ok_or_else(|| anyhow::anyhow!("no refresh_token in response (revoke access and retry)"))?;

    let creds = StoredCredentials {
        access_token: tok.access_token.clone(),
        refresh_token,
        scope: tok.scope.unwrap_or_default(),
        token_type: tok.token_type.unwrap_or_else(|| "Bearer".into()),
        expires_at: now_secs() + tok.expires_in.unwrap_or(3600) - 30,
        account_email: info.email.clone(),
        account_name: info.name.clone(),
    };
    library.ytmusic_save_credentials(&creds)?;

    let _ = app.emit("ytmusic-login", &info);

    Ok(AccountInfo {
        email: info.email,
        name: info.name,
        picture: info.picture,
    })
}

// ── Token refresh ──

async fn ensure_fresh_token(library: &crate::library::Library) -> anyhow::Result<String> {
    let mut creds = library
        .ytmusic_get_credentials()?
        .ok_or_else(|| anyhow::anyhow!("not signed in"))?;
    if creds.expires_at > now_secs() + 60 {
        return Ok(creds.access_token);
    }
    let (client_id, client_secret) = get_oauth_config(library);
    let client_id = client_id.ok_or_else(|| anyhow::anyhow!("client_id missing"))?;
    let client_secret = client_secret.ok_or_else(|| anyhow::anyhow!("client_secret missing"))?;

    let client = http_client();
    let resp = client
        .post(TOKEN_URL)
        .form(&[
            ("client_id", client_id.as_str()),
            ("client_secret", client_secret.as_str()),
            ("refresh_token", creds.refresh_token.as_str()),
            ("grant_type", "refresh_token"),
        ])
        .send()
        .await
        .map_err(|e| anyhow::anyhow!("refresh: {e}"))?;
    if !resp.status().is_success() {
        let body = resp.text().await.unwrap_or_default();
        let _ = library.ytmusic_clear();
        anyhow::bail!("refresh failed: {body}");
    }
    let tok: TokenResponse = resp
        .json()
        .await
        .map_err(|e| anyhow::anyhow!("refresh parse: {e}"))?;

    creds.access_token = tok.access_token.clone();
    creds.expires_at = now_secs() + tok.expires_in.unwrap_or(3600) - 30;
    if let Some(s) = tok.scope {
        creds.scope = s;
    }
    if let Some(t) = tok.token_type {
        creds.token_type = t;
    }
    library.ytmusic_update_tokens(
        &creds.access_token,
        creds.expires_at,
        &creds.scope,
        &creds.token_type,
    )?;
    Ok(creds.access_token)
}

// ── YouTube Data API helpers ──

#[derive(Debug, Deserialize)]
struct YtListResponse<T> {
    items: Option<Vec<T>>,
    #[serde(rename = "nextPageToken")]
    next_page_token: Option<String>,
}

#[derive(Debug, Deserialize)]
struct YtPlaylist {
    id: String,
    snippet: YtPlaylistSnippet,
    content_details: Option<YtContentDetails>,
    status: Option<YtStatus>,
}

#[derive(Debug, Deserialize)]
struct YtPlaylistSnippet {
    title: String,
    description: Option<String>,
    #[serde(default)]
    thumbnails: YtThumbnails,
}

#[derive(Debug, Deserialize, Default)]
struct YtThumbnails {
    #[serde(rename = "default")]
    default: Option<YtThumb>,
    #[serde(rename = "medium")]
    medium: Option<YtThumb>,
    #[serde(rename = "high")]
    high: Option<YtThumb>,
    #[serde(rename = "standard")]
    standard: Option<YtThumb>,
    #[serde(rename = "maxres")]
    maxres: Option<YtThumb>,
}

#[derive(Debug, Deserialize)]
struct YtThumb {
    url: String,
}

#[derive(Debug, Deserialize)]
struct YtContentDetails {
    #[serde(rename = "itemCount")]
    item_count: Option<i64>,
}

#[derive(Debug, Deserialize)]
struct YtStatus {
    #[serde(rename = "privacyStatus")]
    privacy_status: Option<String>,
}

#[derive(Debug, Deserialize)]
struct YtPlaylistItem {
    #[allow(dead_code)]
    id: String,
    snippet: YtPlaylistItemSnippet,
    content_details: Option<YtPlaylistItemContent>,
}

#[derive(Debug, Deserialize)]
struct YtPlaylistItemSnippet {
    title: String,
    #[serde(rename = "channelTitle")]
    channel_title: Option<String>,
    #[serde(rename = "videoOwnerChannelTitle")]
    video_owner_channel_title: Option<String>,
    #[serde(rename = "resourceId")]
    resource_id: Option<YtResourceId>,
    #[serde(default)]
    thumbnails: YtThumbnails,
}

#[derive(Debug, Deserialize)]
struct YtResourceId {
    #[serde(rename = "videoId")]
    video_id: Option<String>,
}

#[derive(Debug, Deserialize)]
struct YtPlaylistItemContent {
    #[serde(rename = "videoId")]
    video_id: Option<String>,
}

#[derive(Debug, Deserialize)]
struct YtVideo {
    id: String,
    content_details: Option<YtVideoContent>,
    snippet: YtVideoSnippet,
}

#[derive(Debug, Deserialize)]
struct YtVideoContent {
    duration: Option<String>, // ISO 8601
}

#[derive(Debug, Deserialize)]
struct YtVideoSnippet {
    title: String,
    #[serde(rename = "channelTitle")]
    channel_title: Option<String>,
    #[serde(default)]
    thumbnails: YtThumbnails,
}

fn best_thumb(t: &YtThumbnails) -> String {
    // `maxresdefault.jpg` is advertised by YouTube for many music videos even
    // when the actual image 404s. Prefer the stable generated sizes first so
    // playlist covers and item fallback mosaics render reliably in WebView.
    t.high
        .as_ref()
        .or(t.medium.as_ref())
        .or(t.default.as_ref())
        .or(t.standard.as_ref())
        .or(t.maxres.as_ref())
        .map(|x| x.url.clone())
        .unwrap_or_default()
}

fn parse_iso8601_to_secs(s: &str) -> i64 {
    let s = s.trim_start_matches("PT");
    let mut h = 0i64;
    let mut m = 0i64;
    let mut sec = 0i64;
    let mut buf = String::new();
    for c in s.chars() {
        match c {
            '0'..='9' => buf.push(c),
            'H' => {
                h = buf.parse().unwrap_or(0);
                buf.clear();
            }
            'M' => {
                m = buf.parse().unwrap_or(0);
                buf.clear();
            }
            'S' => {
                sec = buf.parse().unwrap_or(0);
                buf.clear();
            }
            _ => {}
        }
    }
    h * 3600 + m * 60 + sec
}

/// Fetch all user-created playlists (`mine=true` excludes auto-generated ones
/// like "Liked Music", "My Mix", etc., which the youtube.readonly scope does
/// not grant access to anyway).
pub async fn list_playlists(
    library: &crate::library::Library,
) -> anyhow::Result<Vec<CachedPlaylist>> {
    let token = ensure_fresh_token(library).await?;
    let client = http_client();
    let mut page_token: Option<String> = None;
    let mut out: Vec<CachedPlaylist> = Vec::new();
    loop {
        let mut req = client
            .get(YT_PLAYLISTS_URL)
            .bearer_auth(&token)
            .query(&[
                ("part", "snippet,contentDetails,status"),
                ("mine", "true"),
                ("maxResults", "50"),
            ]);
        if let Some(t) = &page_token {
            req = req.query(&[("pageToken", t)]);
        }
        let resp = req
            .send()
            .await
            .map_err(|e| anyhow::anyhow!("list_playlists: {e}"))?
            .error_for_status()?;
        let body: YtListResponse<YtPlaylist> = resp
            .json()
            .await
            .map_err(|e| anyhow::anyhow!("list_playlists parse: {e}"))?;
        for p in body.items.unwrap_or_default() {
            // Skip auto-generated / system playlists that occasionally leak through.
            if p.id.starts_with("RD") || p.id.starts_with("OL") {
                continue;
            }
            let cp = CachedPlaylist {
                id: p.id.clone(),
                title: p.snippet.title,
                description: p.snippet.description.unwrap_or_default(),
                item_count: p
                    .content_details
                    .as_ref()
                    .and_then(|c| c.item_count)
                    .unwrap_or(0),
                thumbnail: best_thumb(&p.snippet.thumbnails),
                privacy: p
                    .status
                    .and_then(|s| s.privacy_status)
                    .unwrap_or_else(|| "private".into()),
                kind: "user".into(),
                synced_at: now_secs(),
                cached_item_count: 0,
                fallback_thumbs: Vec::new(),
            };
            library.ytmusic_upsert_playlist(&cp)?;
            out.push(cp);
        }
        match body.next_page_token {
            Some(t) if !t.is_empty() => page_token = Some(t),
            _ => break,
        }
    }
    // Re-read from SQLite so the response includes cached_item_count +
    // fallback_thumbs (remote list alone cannot provide those).
    match library.ytmusic_list_playlists() {
        Ok(enriched) if !enriched.is_empty() => Ok(enriched),
        _ => Ok(out),
    }
}

/// Sync one playlist's items (caches them in SQLite).
pub async fn sync_playlist(
    library: &crate::library::Library,
    playlist_id: &str,
) -> anyhow::Result<Vec<CachedPlaylistItem>> {
    let token = ensure_fresh_token(library).await?;
    let client = http_client();
    let mut page_token: Option<String> = None;
    let mut pos: i64 = 0;
    let mut acc: Vec<(i64, String, String, String, String)> = Vec::new();
    loop {
        let mut req = client
            .get(YT_PLAYLIST_ITEMS_URL)
            .bearer_auth(&token)
            .query(&[
                ("part", "snippet,contentDetails"),
                ("playlistId", playlist_id),
                ("maxResults", "50"),
            ]);
        if let Some(t) = &page_token {
            req = req.query(&[("pageToken", t)]);
        }
        let resp = req
            .send()
            .await
            .map_err(|e| anyhow::anyhow!("playlistItems: {e}"))?
            .error_for_status()?;
        let body: YtListResponse<YtPlaylistItem> = resp
            .json()
            .await
            .map_err(|e| anyhow::anyhow!("playlistItems parse: {e}"))?;
        for it in body.items.unwrap_or_default() {
            let video_id = it
                .content_details
                .as_ref()
                .and_then(|c| c.video_id.clone())
                .or_else(|| it.snippet.resource_id.as_ref().and_then(|r| r.video_id.clone()));
            let video_id = match video_id {
                Some(v) if !v.is_empty() => v,
                _ => continue,
            };
            let title = it.snippet.title;
            let artist = it
                .snippet
                .video_owner_channel_title
                .clone()
                .or(it.snippet.channel_title.clone())
                .unwrap_or_default();
            let thumb = best_thumb(&it.snippet.thumbnails);
            acc.push((pos, video_id, title, artist, thumb));
            pos += 1;
        }
        match body.next_page_token {
            Some(t) if !t.is_empty() => page_token = Some(t),
            _ => break,
        }
    }

    // Resolve durations in batches of 50 via videos?part=contentDetails.
    let mut items: Vec<CachedPlaylistItem> = Vec::with_capacity(acc.len());
    for chunk in acc.chunks(50) {
        let ids: Vec<&str> = chunk.iter().map(|t| t.1.as_str()).collect();
        let resp = client
            .get(YT_VIDEOS_URL)
            .bearer_auth(&token)
            .query(&[("part", "contentDetails,snippet"), ("id", &ids.join(","))])
            .send()
            .await
            .map_err(|e| anyhow::anyhow!("videos: {e}"))?
            .error_for_status()?;
        let body: YtListResponse<YtVideo> = resp
            .json()
            .await
            .map_err(|e| anyhow::anyhow!("videos parse: {e}"))?;
        let by_id: std::collections::HashMap<String, (i64, String, String)> = body
            .items
            .unwrap_or_default()
            .into_iter()
            .map(|v| {
                let dur = v
                    .content_details
                    .as_ref()
                    .and_then(|c| c.duration.clone())
                    .map(|d| parse_iso8601_to_secs(&d))
                    .unwrap_or(0);
                let title = v.snippet.title.clone();
                let artist = v.snippet.channel_title.clone().unwrap_or_default();
                (v.id, (dur, title, artist))
            })
            .collect();

        for (position, video_id, title, artist, thumb) in chunk {
            let (dur, t2, a2) = by_id
                .get(video_id)
                .cloned()
                .unwrap_or((0, title.clone(), artist.clone()));
            items.push(CachedPlaylistItem {
                playlist_id: playlist_id.to_string(),
                video_id: video_id.clone(),
                position: *position,
                title: t2,
                artist: a2,
                duration_secs: dur,
                thumbnail: thumb.clone(),
            });
        }
    }

    for it in &items {
        let song = crate::youtube::SongMeta {
            id: it.video_id.clone(),
            title: it.title.clone(),
            artist: it.artist.clone(),
            duration_secs: it.duration_secs,
            thumbnail: it.thumbnail.clone(),
        };
        if let Err(e) = library.upsert_song_meta(&song) {
            eprintln!("ytmusic: upsert song {} failed: {e}", song.id);
        }
    }

    library.ytmusic_replace_playlist_items(playlist_id, &items)?;
    Ok(items)
}

/// Read cached items without hitting the network.
pub fn cached_items(
    library: &crate::library::Library,
    playlist_id: &str,
) -> anyhow::Result<Vec<CachedPlaylistItem>> {
    library.ytmusic_get_playlist_items(playlist_id)
}

pub fn cached_playlists(library: &crate::library::Library) -> anyhow::Result<Vec<CachedPlaylist>> {
    library.ytmusic_list_playlists()
}

// ── Background auto-sync ──
//
// Runs every `AUTOSYNC_INTERVAL` minutes in a tokio task. Each pass:
//   1. Refreshes the playlist list (1 API call to playlists?mine=true).
//   2. Detects new, deleted, or count-changed playlists and syncs items only
//      for those — keeps YouTube Data API quota usage low (most passes will
//      be 1 unit; only when something changed will it cost more).
//   3. Emits `ytmusic-autosync-done` with a report so the frontend store
//      can refresh its UI without the user pressing anything.
//
// If the user is not signed in or the token is revoked, the loop silently
// no-ops (refreshYtmusic on the frontend will surface the signed-out state
// via the regular `ytmusic_status_cmd` polling).

/// How often the background sync runs. 15 minutes balances freshness against
/// YouTube Data API quota (default 10k units/day; each pass costs ~1-3 units).
const AUTOSYNC_INTERVAL_SECS: u64 = 15 * 60;
/// Initial delay before the first auto-sync pass. Lets the app boot and the
/// init()-triggered sync complete first (avoids two concurrent syncs at startup).
const AUTOSYNC_INITIAL_DELAY_SECS: u64 = 60;

#[derive(Debug, Clone, Serialize)]
pub struct AutosyncReport {
    /// Unix timestamp (seconds) when this pass started.
    pub ran_at: i64,
    /// Total playlists reported by the API this pass.
    pub playlists_total: usize,
    /// Playlists whose items were re-synced (new or item_count changed).
    pub playlists_synced: usize,
    /// Playlists removed from the cache because they no longer exist remotely.
    pub playlists_removed: usize,
    /// Per-playlist errors encountered (id -> message). Empty on full success.
    pub errors: Vec<(String, String)>,
    /// "ok" if no errors and token was valid; "noop" if not signed in;
    /// "error" if a fatal error happened (e.g. token revoked).
    pub status: String,
    /// True when another sync was already running and this call was a no-op.
    #[serde(default)]
    pub skipped: bool,
}

/// Try to run a single auto-sync pass. Returns a report with `skipped: true`
/// if another pass is already in flight (avoids concurrent quota use).
pub async fn try_autosync_once(library: &crate::library::Library) -> AutosyncReport {
    if AUTOSYNC_IN_FLIGHT
        .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
        .is_err()
    {
        return AutosyncReport {
            ran_at: now_secs(),
            playlists_total: 0,
            playlists_synced: 0,
            playlists_removed: 0,
            errors: vec![],
            status: "noop".into(),
            skipped: true,
        };
    }
    let report = autosync_once(library).await;
    AUTOSYNC_IN_FLIGHT.store(false, Ordering::SeqCst);
    report
}

/// Run a single auto-sync pass. Prefer [`try_autosync_once`] from call sites
/// that may race with the background loop.
pub async fn autosync_once(library: &crate::library::Library) -> AutosyncReport {
    let ran_at = now_secs();

    // Not signed in → no-op (the regular status polling will surface this).
    let creds = match library.ytmusic_get_credentials() {
        Ok(Some(c)) if !c.refresh_token.is_empty() => c,
        _ => {
            return AutosyncReport {
                ran_at,
                playlists_total: 0,
                playlists_synced: 0,
                playlists_removed: 0,
                errors: vec![],
                status: "noop".into(),
                skipped: false,
            };
        }
    };
    let _ = creds; // not used below; ensure_fresh_token re-reads

    // Snapshot cache BEFORE refreshing the list. `list_playlists` upserts
    // remote metadata into SQLite, so reading cache after it would compare the
    // fresh rows against themselves and skip item sync for new/changed lists.
    let cached = library.ytmusic_list_playlists().unwrap_or_default();
    let cached_by_id: std::collections::HashMap<String, CachedPlaylist> =
        cached.into_iter().map(|p| (p.id.clone(), p)).collect();

    // 1. Refresh playlist list.
    let remote = match list_playlists(library).await {
        Ok(v) => v,
        Err(e) => {
            return AutosyncReport {
                ran_at,
                playlists_total: 0,
                playlists_synced: 0,
                playlists_removed: 0,
                errors: vec![("list".into(), e.to_string())],
                status: "error".into(),
                skipped: false,
            };
        }
    };

    let remote_ids: std::collections::HashSet<String> =
        remote.iter().map(|p| p.id.clone()).collect();
    let remote_count = remote.len();

    // 2. Diff against the pre-refresh cache to find which playlists need item
    //    re-sync. YouTube Data API can report item_count=0 for YouTube Music
    //    playlists while playlistItems still returns rows, so an empty local
    //    cache is never considered trustworthy.
    let mut to_sync: Vec<String> = Vec::new();
    for p in &remote {
        let needs = match cached_by_id.get(&p.id) {
            None => true, // new playlist since last cache
            Some(c) => c.cached_item_count == 0 || c.item_count != p.item_count,
        };
        if needs {
            to_sync.push(p.id.clone());
        }
    }

    // 3. Sync items for changed playlists. Cap to avoid melting quota on accounts
    //    with hundreds of modified playlists in a single pass (very unlikely).
    const MAX_ITEM_SYNCS_PER_PASS: usize = 25;
    let mut errors: Vec<(String, String)> = Vec::new();
    let mut playlists_synced = 0usize;
    for id in to_sync.iter().take(MAX_ITEM_SYNCS_PER_PASS) {
        if let Err(e) = sync_playlist(library, id).await {
            errors.push((id.clone(), e.to_string()));
        } else {
            playlists_synced += 1;
        }
    }

    // 4. Drop playlists from cache that no longer exist remotely (deleted on YT Music).
    let mut playlists_removed = 0usize;
    for c in cached_by_id.keys() {
        if !remote_ids.contains(c) {
            if let Err(e) = library.ytmusic_delete_playlist(c) {
                errors.push((c.clone(), format!("delete: {e}")));
            } else {
                playlists_removed += 1;
            }
        }
    }

    AutosyncReport {
        ran_at,
        playlists_total: remote_count,
        playlists_synced,
        playlists_removed,
        errors,
        status: "ok".into(),
        skipped: false,
    }
}

/// Spawn the background auto-sync loop. Should be called once from `setup()`.
pub fn start_autosync(app: AppHandle, library: std::sync::Arc<crate::library::Library>) {
    tauri::async_runtime::spawn(async move {
        // initial delay so the foreground init() sync goes first
        tokio::time::sleep(std::time::Duration::from_secs(AUTOSYNC_INITIAL_DELAY_SECS)).await;
        loop {
            let report = try_autosync_once(&library).await;
            // Only emit if something happened (avoid spamming the frontend every
            // 15 min when nothing changed and the user is signed in).
            let something_happened = !report.skipped
                && report.status != "noop"
                && (report.playlists_synced > 0
                    || report.playlists_removed > 0
                    || !report.errors.is_empty()
                    || report.status == "error");
            if something_happened {
                let _ = app.emit("ytmusic-autosync-done", &report);
            }
            tokio::time::sleep(std::time::Duration::from_secs(AUTOSYNC_INTERVAL_SECS)).await;
        }
    });
}
