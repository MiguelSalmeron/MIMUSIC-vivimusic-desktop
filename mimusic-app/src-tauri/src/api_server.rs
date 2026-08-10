// api_server.rs — Lightweight local HTTP API for external control (Jarvis integration).
// Runs an axum server on 127.0.0.1:21592, exposing player and library operations.
// Only binds to localhost — no external access.

use crate::audio::Player;
use crate::library::Library;
use crate::mpris::MprisUpdate;
use crate::youtube::{self, SongMeta};

use axum::{
    extract::{Query, State as AxumState},
    http::StatusCode,
    response::Json,
    routing::{get, post},
    Router,
};
use parking_lot::Mutex as ParkingMutex;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::sync::mpsc::Sender;
use std::sync::Arc;

/// Shared state between the API server and the Tauri app.
pub struct ApiState {
    pub player: Arc<Player>,
    pub library: Arc<Library>,
    pub mpris: Arc<ParkingMutex<Sender<MprisUpdate>>>,
    /// Currently playing song metadata (set when play_track is called).
    pub now_playing: ParkingMutex<Option<SongMeta>>,
}

type SharedState = Arc<ApiState>;

// ─── Request / Response types ──────────────────────────────

#[derive(Deserialize)]
struct SearchQuery {
    q: Option<String>,
}

#[derive(Deserialize)]
struct PlayRequest {
    query: Option<String>,
    id: Option<String>,
}

#[derive(Deserialize)]
struct PlaylistRequest {
    name: Option<String>,
    id: Option<i64>,
}

#[derive(Serialize)]
struct NowPlaying {
    title: String,
    artist: String,
    thumbnail: String,
    position: f64,
    duration: f64,
    paused: bool,
    eof: bool,
}

// ─── Route handlers ────────────────────────────────────────

async fn health() -> Json<Value> {
    Json(json!({"status": "ok", "app": "MIMUSIC", "version": "0.1.0"}))
}

async fn now_playing(AxumState(state): AxumState<SharedState>) -> Json<Value> {
    let position = state.player.position();
    let duration = state.player.duration();
    let paused = state.player.is_paused();
    let eof = state.player.eof_reached();

    let np = state.now_playing.lock();
    match np.as_ref() {
        Some(song) => Json(json!({
            "title": song.title,
            "artist": song.artist,
            "thumbnail": song.thumbnail,
            "position": position,
            "duration": duration,
            "paused": paused,
            "eof": eof,
        })),
        None => Json(json!({
            "title": null,
            "artist": null,
            "position": position,
            "duration": duration,
            "paused": paused,
            "eof": eof,
        })),
    }
}

async fn player_status(AxumState(state): AxumState<SharedState>) -> Json<Value> {
    Json(json!({
        "position": state.player.position(),
        "duration": state.player.duration(),
        "paused": state.player.is_paused(),
        "eof": state.player.eof_reached(),
    }))
}

async fn toggle_play(AxumState(state): AxumState<SharedState>) -> Result<Json<Value>, StatusCode> {
    match state.player.toggle() {
        Ok(paused) => {
            let _ = state.mpris.lock().send(MprisUpdate::Playing(!paused));
            Ok(Json(json!({"paused": paused})))
        }
        Err(e) => {
            eprintln!("[API] toggle error: {e}");
            Err(StatusCode::INTERNAL_SERVER_ERROR)
        }
    }
}

async fn resume_play(AxumState(state): AxumState<SharedState>) -> Result<Json<Value>, StatusCode> {
    match state.player.play() {
        Ok(()) => {
            let _ = state.mpris.lock().send(MprisUpdate::Playing(true));
            Ok(Json(json!({"status": "playing"})))
        }
        Err(e) => {
            eprintln!("[API] resume error: {e}");
            Err(StatusCode::INTERNAL_SERVER_ERROR)
        }
    }
}

async fn pause_play(AxumState(state): AxumState<SharedState>) -> Result<Json<Value>, StatusCode> {
    match state.player.pause() {
        Ok(()) => {
            let _ = state.mpris.lock().send(MprisUpdate::Playing(false));
            Ok(Json(json!({"status": "paused"})))
        }
        Err(e) => {
            eprintln!("[API] pause error: {e}");
            Err(StatusCode::INTERNAL_SERVER_ERROR)
        }
    }
}

async fn search_songs(
    Query(params): Query<SearchQuery>,
) -> Result<Json<Vec<SongMeta>>, StatusCode> {
    let query = params.q.unwrap_or_default();
    if query.is_empty() {
        return Ok(Json(vec![]));
    }
    match youtube::search(&query).await {
        Ok(results) => Ok(Json(results)),
        Err(e) => {
            eprintln!("[API] search error: {e}");
            Err(StatusCode::INTERNAL_SERVER_ERROR)
        }
    }
}

async fn search_and_play(
    AxumState(state): AxumState<SharedState>,
    Json(body): Json<PlayRequest>,
) -> Result<Json<Value>, StatusCode> {
    let query = body.query.unwrap_or_default();
    if query.is_empty() {
        return Err(StatusCode::BAD_REQUEST);
    }

    // Search YouTube
    let results = youtube::search(&query)
        .await
        .map_err(|e| {
            eprintln!("[API] search error: {e}");
            StatusCode::INTERNAL_SERVER_ERROR
        })?;

    let song = results.into_iter().next().ok_or(StatusCode::NOT_FOUND)?;

    // Play via mpv
    let watch = format!("https://www.youtube.com/watch?v={}", song.id);
    state.player.load(&watch).map_err(|e| {
        eprintln!("[API] play error: {e}");
        StatusCode::INTERNAL_SERVER_ERROR
    })?;

    // Update MPRIS
    {
        let tx = state.mpris.lock();
        let _ = tx.send(MprisUpdate::Metadata {
            title: song.title.clone(),
            artist: song.artist.clone(),
            album: String::new(),
            cover_url: song.thumbnail.clone(),
            duration_ms: (song.duration_secs * 1000) as u64,
        });
        let _ = tx.send(MprisUpdate::Playing(true));
    }

    // Update now playing
    let response = json!({
        "title": song.title,
        "artist": song.artist,
        "id": song.id,
        "thumbnail": song.thumbnail,
        "durationSecs": song.duration_secs,
    });
    *state.now_playing.lock() = Some(song);

    Ok(Json(response))
}

async fn list_favorites(
    AxumState(state): AxumState<SharedState>,
) -> Result<Json<Vec<SongMeta>>, StatusCode> {
    state
        .library
        .list_favorites()
        .map(Json)
        .map_err(|e| {
            eprintln!("[API] favorites error: {e}");
            StatusCode::INTERNAL_SERVER_ERROR
        })
}

async fn list_history(
    AxumState(state): AxumState<SharedState>,
) -> Result<Json<Vec<SongMeta>>, StatusCode> {
    state
        .library
        .list_history(100)
        .map(Json)
        .map_err(|e| {
            eprintln!("[API] history error: {e}");
            StatusCode::INTERNAL_SERVER_ERROR
        })
}

async fn list_playlists(
    AxumState(state): AxumState<SharedState>,
) -> Result<Json<Value>, StatusCode> {
    state
        .library
        .list_playlists()
        .map(|ps| {
            let arr: Vec<Value> = ps
                .into_iter()
                .map(|p| json!({"id": p.id, "name": p.name}))
                .collect();
            Json(json!(arr))
        })
        .map_err(|e| {
            eprintln!("[API] playlists error: {e}");
            StatusCode::INTERNAL_SERVER_ERROR
        })
}

async fn play_playlist(
    AxumState(state): AxumState<SharedState>,
    Json(body): Json<PlaylistRequest>,
) -> Result<Json<Value>, StatusCode> {
    // Find playlist by name or id
    let playlists = state.library.list_playlists().map_err(|e| {
        eprintln!("[API] playlists error: {e}");
        StatusCode::INTERNAL_SERVER_ERROR
    })?;

    let playlist = if let Some(id) = body.id {
        playlists.into_iter().find(|p| p.id == id)
    } else if let Some(ref name) = body.name {
        let name_lower = name.to_lowercase();
        playlists
            .into_iter()
            .find(|p| p.name.to_lowercase().contains(&name_lower))
    } else {
        return Err(StatusCode::BAD_REQUEST);
    };

    let playlist = playlist.ok_or(StatusCode::NOT_FOUND)?;

    // Get songs from playlist
    let songs = state
        .library
        .list_playlist_songs(playlist.id)
        .map_err(|e| {
            eprintln!("[API] playlist songs error: {e}");
            StatusCode::INTERNAL_SERVER_ERROR
        })?;

    if songs.is_empty() {
        return Ok(Json(json!({"error": "Playlist is empty"})));
    }

    // Play first song
    let first = &songs[0];
    let watch = format!("https://www.youtube.com/watch?v={}", first.id);
    state.player.load(&watch).map_err(|e| {
        eprintln!("[API] play error: {e}");
        StatusCode::INTERNAL_SERVER_ERROR
    })?;

    {
        let tx = state.mpris.lock();
        let _ = tx.send(MprisUpdate::Metadata {
            title: first.title.clone(),
            artist: first.artist.clone(),
            album: playlist.name.clone(),
            cover_url: first.thumbnail.clone(),
            duration_ms: (first.duration_secs * 1000) as u64,
        });
        let _ = tx.send(MprisUpdate::Playing(true));
    }

    *state.now_playing.lock() = Some(first.clone());

    Ok(Json(json!({
        "playlist": playlist.name,
        "songs_count": songs.len(),
        "now_playing": first.title,
    })))
}

// ─── Server setup ──────────────────────────────────────────

pub fn start(
    player: Arc<Player>,
    library: Arc<Library>,
    mpris: Arc<ParkingMutex<Sender<MprisUpdate>>>,
) {
    let shared = Arc::new(ApiState {
        player,
        library,
        mpris,
        now_playing: ParkingMutex::new(None),
    });

    // Spawn in a background thread with its own tokio runtime
    std::thread::spawn(move || {
        let rt = tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
            .expect("API server runtime");

        rt.block_on(async {
            let app = Router::new()
                .route("/health", get(health))
                .route("/now-playing", get(now_playing))
                .route("/status", get(player_status))
                .route("/toggle", post(toggle_play))
                .route("/resume", post(resume_play))
                .route("/pause", post(pause_play))
                .route("/search", get(search_songs))
                .route("/search-and-play", post(search_and_play))
                .route("/favorites", get(list_favorites))
                .route("/history", get(list_history))
                .route("/playlists", get(list_playlists))
                .route("/play-playlist", post(play_playlist))
                .with_state(shared);

            let addr = "127.0.0.1:21592";
            println!("[MIMUSIC API] 🚀 Server starting on http://{addr}");

            let listener = tokio::net::TcpListener::bind(addr)
                .await
                .expect("API bind failed");
            axum::serve(listener, app)
                .await
                .expect("API server crashed");
        });
    });
}
