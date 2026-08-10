// MPRIS2 system media controls (Linux) via souvlaki.
// Runs on a dedicated thread that owns the MediaControls handle; media-key
// events are emitted to the frontend as `mpris-event`.
use serde_json::json;
use souvlaki::{MediaControlEvent, MediaControls, MediaMetadata, MediaPlayback, MediaPosition, PlatformConfig};
use std::sync::mpsc::{channel, Sender};
use std::time::Duration;
use tauri::{AppHandle, Emitter};

pub enum MprisUpdate {
    Metadata {
        title: String,
        artist: String,
        album: String,
        cover_url: String,
        duration_ms: u64,
    },
    Playing(bool),  // true = playing, false = paused
    Progress(u64),  // milliseconds
    Stopped,
}

pub fn start(app: AppHandle) -> Sender<MprisUpdate> {
    let (tx, rx) = channel::<MprisUpdate>();

    std::thread::spawn(move || {
        let config = PlatformConfig {
            dbus_name: "mimusic",
            display_name: "MIMUSIC",
            hwnd: None,
        };
        let mut controls = match MediaControls::new(config) {
            Ok(c) => c,
            Err(e) => {
                eprintln!("MPRIS init failed: {e:?}");
                return;
            }
        };

        let app_cb = app.clone();
        let _ = controls.attach(move |event: MediaControlEvent| {
            let action = match event {
                MediaControlEvent::Play => "play",
                MediaControlEvent::Pause => "pause",
                MediaControlEvent::Toggle => "toggle",
                MediaControlEvent::Next => "next",
                MediaControlEvent::Previous => "previous",
                MediaControlEvent::Stop => "stop",
                MediaControlEvent::SetVolume(_) => "volume",
                _ => return,
            };
            let _ = app_cb.emit("mpris-event", json!({ "action": action }));
        });

        let mut playing = false;
        let mut last_progress = Duration::ZERO;

        // Block on updates; keeps `controls` alive for the dbus loop.
        for upd in rx {
            match upd {
                MprisUpdate::Metadata { title, artist, album, cover_url, duration_ms } => {
                    let _ = controls.set_metadata(MediaMetadata {
                        title: Some(&title),
                        artist: Some(&artist),
                        album: if album.is_empty() { None } else { Some(&album) },
                        cover_url: if cover_url.is_empty() { None } else { Some(&cover_url) },
                        duration: Some(Duration::from_millis(duration_ms)),
                    });
                }
                MprisUpdate::Playing(p) => {
                    playing = p;
                    let pb = if p {
                        MediaPlayback::Playing { progress: Some(MediaPosition(last_progress)) }
                    } else {
                        MediaPlayback::Paused { progress: Some(MediaPosition(last_progress)) }
                    };
                    let _ = controls.set_playback(pb);
                }
                MprisUpdate::Progress(ms) => {
                    last_progress = Duration::from_millis(ms);
                    let pb = if playing {
                        MediaPlayback::Playing { progress: Some(MediaPosition(last_progress)) }
                    } else {
                        MediaPlayback::Paused { progress: Some(MediaPosition(last_progress)) }
                    };
                    let _ = controls.set_playback(pb);
                }
                MprisUpdate::Stopped => {
                    playing = false;
                    let _ = controls.set_playback(MediaPlayback::Stopped);
                }
            }
        }
    });

    tx
}
