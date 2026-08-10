// MIMUSIC — Tauri backend entry point. Wires audio, youtube, library, sync, MPRIS, API server.
mod api_server;
mod audio;
mod library;
mod mpris;
mod sync;
mod youtube;
mod lyrics;
mod ytmusic;

use audio::Player;
use library::{Library, Playlist};
use mpris::MprisUpdate;
use parking_lot::Mutex;
use std::sync::mpsc::Sender;
use std::sync::Arc;
use std::time::{SystemTime, UNIX_EPOCH};
use sync::SyncHandle;
use tauri::menu::{MenuBuilder, MenuItemBuilder};
use tauri::tray::TrayIconBuilder;
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_opener::OpenerExt;
use youtube::SongMeta;

pub struct AppState {
    player: Arc<Player>,
    library: Arc<Library>,
    sync: Mutex<Option<SyncHandle>>,
    mpris: Arc<Mutex<Sender<MprisUpdate>>>,
    current_song: Mutex<Option<SongMeta>>,
}

fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

// ---------- Search / playback ----------

#[tauri::command]
async fn search(query: String) -> Result<Vec<SongMeta>, String> {
    youtube::search(&query).await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn track_meta(id: String) -> Result<SongMeta, String> {
    youtube::track_meta(&id).await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn play_track(song: SongMeta, app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    // mpv + yt-dlp handle extraction (signature/n-param/PoToken) from the watch URL.
    let watch = format!("https://www.youtube.com/watch?v={}", song.id);
    state.player.load(&watch).map_err(|e| e.to_string())?;
    *state.current_song.lock() = Some(song.clone());
    let _ = app.emit("song-changed", song.clone());
    let _ = state.library.add_history(&song, now_ms());
    let tx = state.mpris.lock();
    let _ = tx.send(MprisUpdate::Metadata {
        title: song.title.clone(),
        artist: song.artist.clone(),
        album: String::new(),
        cover_url: song.thumbnail.clone(),
        duration_ms: (song.duration_secs * 1000) as u64,
    });
    let _ = tx.send(MprisUpdate::Playing(true));
    Ok(())
}

#[tauri::command]
fn get_current_song(state: State<'_, AppState>) -> Option<SongMeta> {
    state.current_song.lock().clone()
}

#[tauri::command]
fn toggle_play(state: State<'_, AppState>) -> Result<bool, String> {
    let paused = state.player.toggle().map_err(|e| e.to_string())?;
    let _ = state.mpris.lock().send(MprisUpdate::Playing(!paused));
    Ok(paused)
}

#[tauri::command]
fn resume(state: State<'_, AppState>) -> Result<(), String> {
    state.player.play().map_err(|e| e.to_string())?;
    let _ = state.mpris.lock().send(MprisUpdate::Playing(true));
    Ok(())
}

#[tauri::command]
fn pause(state: State<'_, AppState>) -> Result<(), String> {
    state.player.pause().map_err(|e| e.to_string())?;
    let _ = state.mpris.lock().send(MprisUpdate::Playing(false));
    Ok(())
}

#[tauri::command]
fn seek(secs: f64, state: State<'_, AppState>) -> Result<(), String> {
    state.player.seek(secs).map_err(|e| e.to_string())
}

#[tauri::command]
fn set_volume(volume: i64, state: State<'_, AppState>) -> Result<(), String> {
    state.player.set_volume(volume).map_err(|e| e.to_string())
}

#[derive(serde::Serialize)]
struct PlayerStatus {
    position: f64,
    duration: f64,
    paused: bool,
    eof: bool,
}

#[tauri::command]
fn player_status(state: State<'_, AppState>) -> PlayerStatus {
    PlayerStatus {
        position: state.player.position(),
        duration: state.player.duration(),
        paused: state.player.is_paused(),
        eof: state.player.eof_reached(),
    }
}

// ---------- Library ----------

#[tauri::command]
fn add_favorite(song: SongMeta, state: State<'_, AppState>) -> Result<(), String> {
    state.library.add_favorite(&song, now_ms()).map_err(|e| e.to_string())
}

#[tauri::command]
fn remove_favorite(id: String, state: State<'_, AppState>) -> Result<(), String> {
    state.library.remove_favorite(&id).map_err(|e| e.to_string())
}

#[tauri::command]
fn is_favorite(id: String, state: State<'_, AppState>) -> Result<bool, String> {
    state.library.is_favorite(&id).map_err(|e| e.to_string())
}

#[tauri::command]
fn list_favorites(state: State<'_, AppState>) -> Result<Vec<SongMeta>, String> {
    state.library.list_favorites().map_err(|e| e.to_string())
}

#[tauri::command]
fn list_history(state: State<'_, AppState>) -> Result<Vec<SongMeta>, String> {
    state.library.list_history(100).map_err(|e| e.to_string())
}

#[tauri::command]
fn create_playlist(name: String, state: State<'_, AppState>) -> Result<i64, String> {
    state.library.create_playlist(&name).map_err(|e| e.to_string())
}

#[tauri::command]
fn list_playlists(state: State<'_, AppState>) -> Result<Vec<Playlist>, String> {
    state.library.list_playlists().map_err(|e| e.to_string())
}

#[tauri::command]
fn add_to_playlist(playlist_id: i64, song: SongMeta, state: State<'_, AppState>) -> Result<(), String> {
    state.library.add_to_playlist(playlist_id, &song).map_err(|e| e.to_string())
}

#[tauri::command]
fn list_playlist_songs(playlist_id: i64, state: State<'_, AppState>) -> Result<Vec<SongMeta>, String> {
    state.library.list_playlist_songs(playlist_id).map_err(|e| e.to_string())
}

// ---------- Listen Together ----------

#[tauri::command]
fn lt_connect(server_url: String, app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    let handle = sync::connect(app, server_url);
    *state.sync.lock() = Some(handle);
    Ok(())
}

#[tauri::command]
fn lt_disconnect(state: State<'_, AppState>) -> Result<(), String> {
    *state.sync.lock() = None; // dropping sender ends the WS task
    Ok(())
}

#[tauri::command]
fn lt_send(msg_type: String, payload: serde_json::Value, state: State<'_, AppState>) -> Result<(), String> {
    let guard = state.sync.lock();
    match guard.as_ref() {
        Some(h) if h.is_connected() => {
            let env = sync::build_envelope(&msg_type, payload);
            if h.send(env) { Ok(()) } else { Err("send failed".into()) }
        }
        _ => Err("not connected".into()),
    }
}

#[tauri::command]
fn lt_is_connected(state: State<'_, AppState>) -> bool {
    state.sync.lock().as_ref().map(|h| h.is_connected()).unwrap_or(false)
}

// ---------- YouTube Music (OAuth + YouTube Data API v3) ----------

#[derive(serde::Serialize)]
struct YtmusicStatusDto {
    configured: bool,
    signed_in: bool,
    account: Option<ytmusic::AccountInfo>,
    expires_at: Option<i64>,
}

#[tauri::command]
fn ytmusic_status_cmd(state: State<'_, AppState>) -> YtmusicStatusDto {
    let s = ytmusic::status(&state.library);
    YtmusicStatusDto {
        configured: s.configured,
        signed_in: s.signed_in,
        account: s.account,
        expires_at: s.expires_at,
    }
}

#[derive(serde::Deserialize)]
struct OAuthConfigInput {
    client_id: String,
    client_secret: String,
}

#[tauri::command]
fn ytmusic_set_oauth_config(
    input: OAuthConfigInput,
    state: State<'_, AppState>,
) -> Result<(), String> {
    ytmusic::set_oauth_config(&state.library, &input.client_id, &input.client_secret)
        .map_err(|e| e.to_string())
}

#[derive(serde::Serialize)]
struct OAuthConfigDto {
    client_id: Option<String>,
    has_secret: bool,
}

#[tauri::command]
fn ytmusic_get_oauth_config(state: State<'_, AppState>) -> OAuthConfigDto {
    let (id, secret) = ytmusic::get_oauth_config(&state.library);
    OAuthConfigDto {
        client_id: id,
        has_secret: secret.map(|s| !s.is_empty()).unwrap_or(false),
    }
}

#[tauri::command]
fn ytmusic_clear_oauth_config(state: State<'_, AppState>) -> Result<(), String> {
    ytmusic::clear_oauth_config(&state.library).map_err(|e| e.to_string())
}

#[derive(serde::Serialize)]
struct LoginBeginDto {
    auth_url: String,
    redirect_uri: String,
}

/// Kick off the OAuth flow: bind a loopback server, return the consent URL so
/// the frontend can also open it in the default browser, and spawn a task that
/// waits for the callback → exchanges → fetches userinfo → emits login event.
#[tauri::command]
async fn ytmusic_login_begin(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<LoginBeginDto, String> {
    let handle = ytmusic::login_begin(&state.library).map_err(|e| e.to_string())?;
    let auth_url = handle.auth_url.clone();
    let _ = app.opener().open_path(auth_url, None::<&str>);
    let redirect_uri = handle.redirect_uri.clone();
    let receiver = handle.receiver;
    let app_clone = app.clone();
    tauri::async_runtime::spawn(async move {
        let code = match tokio::task::spawn_blocking(move || {
            receiver.recv_timeout(std::time::Duration::from_secs(180))
        })
        .await
        {
            Ok(Ok(Ok(c))) => c,
            Ok(Ok(Err(e))) => {
                let _ = app_clone.emit("ytmusic-login-error", e);
                return;
            }
            Ok(Err(_)) | Err(_) => {
                let _ = app_clone.emit("ytmusic-login-error", "callback channel closed");
                return;
            }
        };
        let st: State<AppState> = app_clone.state();
        match ytmusic::login_complete(&app_clone, &st.library, code, redirect_uri).await {
            Ok(info) => {
                let _ = app_clone.emit("ytmusic-login", info);
            }
            Err(e) => {
                let _ = app_clone.emit("ytmusic-login-error", e.to_string());
            }
        }
    });
    Ok(LoginBeginDto {
        auth_url: handle.auth_url,
        redirect_uri: handle.redirect_uri,
    })
}

#[tauri::command]
fn ytmusic_logout(state: State<'_, AppState>) -> Result<(), String> {
    ytmusic::logout(&state.library).map_err(|e| e.to_string())
}

#[tauri::command]
async fn ytmusic_list_playlists(
    state: State<'_, AppState>,
) -> Result<Vec<ytmusic::CachedPlaylist>, String> {
    ytmusic::list_playlists(&state.library)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn ytmusic_sync_playlist(
    playlist_id: String,
    state: State<'_, AppState>,
) -> Result<Vec<ytmusic::CachedPlaylistItem>, String> {
    ytmusic::sync_playlist(&state.library, &playlist_id)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn ytmusic_cached_playlists(
    state: State<'_, AppState>,
) -> Result<Vec<ytmusic::CachedPlaylist>, String> {
    ytmusic::cached_playlists(&state.library).map_err(|e| e.to_string())
}

#[tauri::command]
fn ytmusic_cached_items(
    playlist_id: String,
    state: State<'_, AppState>,
) -> Result<Vec<ytmusic::CachedPlaylistItem>, String> {
    ytmusic::cached_items(&state.library, &playlist_id).map_err(|e| e.to_string())
}

/// Manual / focus-driven library sync. Reuses `autosync_once` with a global
/// mutex so it never races the 15-minute background loop. Always emits
/// `ytmusic-autosync-done` (unless skipped) so the UI can refresh lastSyncAt.
#[tauri::command]
async fn ytmusic_force_sync(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<ytmusic::AutosyncReport, String> {
    let report = ytmusic::try_autosync_once(&state.library).await;
    // Frontend also awaits this return value; still emit for other listeners
    // and for parity with the background loop.
    if !report.skipped {
        let _ = app.emit("ytmusic-autosync-done", &report);
    }
    Ok(report)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // libmpv requires the C numeric locale; the desktop session may set another.
    unsafe {
        libc::setlocale(libc::LC_NUMERIC, c"C".as_ptr());
    }

    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_notification::init())
        .setup(|app| {
            let handle = app.handle().clone();

            // data dir for the SQLite library
            let data_dir = app
                .path()
                .app_data_dir()
                .unwrap_or_else(|_| std::path::PathBuf::from("."));
            std::fs::create_dir_all(&data_dir).ok();
            let db_path = data_dir.join("mimusic.db");

            let player = Arc::new(Player::new().expect("audio engine init"));
            let library = Arc::new(Library::open(&db_path).expect("library open"));
            let mpris_tx = mpris::start(handle.clone());
            let mpris_arc = Arc::new(Mutex::new(mpris_tx.clone()));

            // Start the local API server for external control (Jarvis, etc.)
            api_server::start(
                player.clone(),
                library.clone(),
                mpris_arc.clone(),
            );

            app.manage(AppState {
                player: player.clone(),
                library: library.clone(),
                sync: Mutex::new(None),
                mpris: mpris_arc,
                current_song: Mutex::new(None),
            });

            // background auto-sync of YouTube Music playlists (every 15 min).
            // No-ops when not signed in. See ytmusic::start_autosync.
            ytmusic::start_autosync(handle.clone(), library.clone());

            // background player tick: emit position + drive MPRIS progress
            let tick_app = handle.clone();
            let tick_player = player.clone();
            let tick_mpris = mpris_tx.clone();
            std::thread::spawn(move || {
                let mut last_position = -1.0;
                let mut last_duration = -1.0;
                let mut last_paused = true;
                let mut last_eof = false;

                loop {
                    std::thread::sleep(std::time::Duration::from_millis(500));
                    let position = tick_player.position();
                    let duration = tick_player.duration();
                    let paused = tick_player.is_paused();
                    let eof = tick_player.eof_reached();

                    if position != last_position
                        || duration != last_duration
                        || paused != last_paused
                        || eof != last_eof
                    {
                        let _ = tick_app.emit(
                            "player-tick",
                            serde_json::json!({
                                "position": position, "duration": duration,
                                "paused": paused, "eof": eof
                            }),
                        );
                        let _ = tick_mpris.send(MprisUpdate::Progress((position * 1000.0) as u64));

                        last_position = position;
                        last_duration = duration;
                        last_paused = paused;
                        last_eof = eof;
                    }
                }
            });

            // system tray
            let toggle = MenuItemBuilder::with_id("toggle", "Play / Pause").build(app)?;
            let show = MenuItemBuilder::with_id("show", "Mostrar MIMUSIC").build(app)?;
            let quit = MenuItemBuilder::with_id("quit", "Salir").build(app)?;
            let menu = MenuBuilder::new(app).items(&[&toggle, &show, &quit]).build()?;
            let _tray = TrayIconBuilder::new()
                .icon(app.default_window_icon().unwrap().clone())
                .menu(&menu)
                .tooltip("MIMUSIC")
                .on_menu_event(|app, event| match event.id().as_ref() {
                    "toggle" => {
                        let _ = app.emit("mpris-event", serde_json::json!({ "action": "toggle" }));
                    }
                    "show" => {
                        if let Some(w) = app.get_webview_window("main") {
                            let _ = w.show();
                            let _ = w.set_focus();
                        }
                    }
                    "quit" => app.exit(0),
                    _ => {}
                })
                .build(app)?;

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            search, track_meta, play_track, toggle_play, resume, pause, seek, set_volume,
            player_status, add_favorite, remove_favorite, is_favorite, list_favorites,
            list_history, create_playlist, list_playlists, add_to_playlist, list_playlist_songs,
            lt_connect, lt_disconnect, lt_send, lt_is_connected,
            lyrics::get_lyrics, get_current_song,
            ytmusic_status_cmd, ytmusic_set_oauth_config, ytmusic_get_oauth_config,
            ytmusic_clear_oauth_config, ytmusic_login_begin, ytmusic_logout,
            ytmusic_list_playlists, ytmusic_sync_playlist,
            ytmusic_cached_playlists, ytmusic_cached_items, ytmusic_force_sync
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
