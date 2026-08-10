// Listen Together — WebSocket client speaking the ViVi Music protocol.
// Wire format: binary frames carrying a JSON envelope {"type": <str>, "payload": <obj>}.
// (Server also supports protobuf; JSON path is used here and is accepted by the public servers.)
use futures_util::{SinkExt, StreamExt};
use serde_json::json;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use tauri::{AppHandle, Emitter};
use tokio::sync::mpsc;
use tokio_tungstenite::tungstenite::Message;

pub struct SyncHandle {
    tx: mpsc::UnboundedSender<String>,
    pub connected: Arc<AtomicBool>,
}

impl SyncHandle {
    /// Queue a raw JSON envelope string for sending.
    pub fn send(&self, envelope: String) -> bool {
        self.tx.send(envelope).is_ok()
    }
    pub fn is_connected(&self) -> bool {
        self.connected.load(Ordering::Relaxed)
    }
}

pub fn build_envelope(msg_type: &str, payload: serde_json::Value) -> String {
    json!({ "type": msg_type, "payload": payload }).to_string()
}

/// Connect to a Listen Together server. Returns a handle for sending; inbound
/// messages are emitted to the frontend as `lt-message` events.
pub fn connect(app: AppHandle, server_url: String) -> SyncHandle {
    let (tx, mut rx) = mpsc::unbounded_channel::<String>();
    let connected = Arc::new(AtomicBool::new(false));
    let connected_task = connected.clone();

    tauri::async_runtime::spawn(async move {
        let emit_status = |app: &AppHandle, state: &str, detail: &str| {
            let _ = app.emit("lt-status", json!({ "state": state, "detail": detail }));
        };

        emit_status(&app, "connecting", &server_url);
        let stream = match tokio_tungstenite::connect_async(&server_url).await {
            Ok((s, _)) => s,
            Err(e) => {
                emit_status(&app, "error", &format!("connect failed: {e}"));
                return;
            }
        };
        connected_task.store(true, Ordering::Relaxed);
        emit_status(&app, "connected", &server_url);

        let (mut write, mut read) = stream.split();
        let mut ping = tokio::time::interval(std::time::Duration::from_secs(25));

        loop {
            tokio::select! {
                // outbound queue -> server (binary frame, JSON bytes)
                outgoing = rx.recv() => {
                    match outgoing {
                        Some(text) => {
                            if write.send(Message::Binary(text.into_bytes().into())).await.is_err() {
                                break;
                            }
                        }
                        None => break, // sender dropped -> disconnect
                    }
                }
                // periodic keepalive
                _ = ping.tick() => {
                    let ping_env = build_envelope("ping", json!({}));
                    if write.send(Message::Binary(ping_env.into_bytes().into())).await.is_err() {
                        break;
                    }
                }
                // inbound from server
                incoming = read.next() => {
                    match incoming {
                        Some(Ok(Message::Text(t))) => forward(&app, t.as_str()),
                        Some(Ok(Message::Binary(b))) => {
                            if let Ok(s) = std::str::from_utf8(&b) {
                                forward(&app, s);
                            }
                        }
                        Some(Ok(Message::Close(_))) | None => break,
                        Some(Ok(_)) => {} // ping/pong frames handled by tungstenite
                        Some(Err(e)) => {
                            emit_status(&app, "error", &format!("read: {e}"));
                            break;
                        }
                    }
                }
            }
        }

        connected_task.store(false, Ordering::Relaxed);
        emit_status(&app, "disconnected", "");
    });

    SyncHandle { tx, connected }
}

/// Parse a JSON envelope and forward {type, payload} to the frontend.
fn forward(app: &AppHandle, raw: &str) {
    if let Ok(val) = serde_json::from_str::<serde_json::Value>(raw) {
        let msg_type = val.get("type").and_then(|t| t.as_str()).unwrap_or("unknown");
        let payload = val.get("payload").cloned().unwrap_or(json!({}));
        let _ = app.emit(
            "lt-message",
            json!({ "type": msg_type, "payload": payload }),
        );
    }
}
