# 02 — Arquitectura

## Visión general

MIMUSIC es una app **Tauri 2**: un frontend web (React + TypeScript) renderizado en WebKitGTK, conectado a un backend nativo en **Rust** mediante "comandos" (RPC) y "eventos" (push del backend al frontend).

```
┌──────────────────────────────────────────────────────────────┐
│                      MIMUSIC (Tauri)                           │
│                                                                │
│  ┌────────────────────────┐         ┌────────────────────────┐│
│  │  Frontend (React/TS)    │         │  Backend (Rust)         ││
│  │                         │ invoke  │                         ││
│  │  Vistas, Store (zustand)│ ───────▶│  Comandos (#[command])  ││
│  │                         │◀─────── │  Eventos (emit)         ││
│  │  - SearchView           │  events │  - audio (libmpv)       ││
│  │  - FavoritesView        │         │  - youtube (rusty_ytdl) ││
│  │  - HistoryView          │         │  - library (sqlite)     ││
│  │  - PlaylistsView        │         │  - sync (websocket)     ││
│  │  - SyncView             │         │  - mpris (souvlaki)     ││
│  │  - PlayerBar / Sidebar  │         │                         ││
│  └────────────────────────┘         └────────────────────────┘│
└──────────────────────────────────────────────────────────────┘
        │                                      │         │
        ▼                                      ▼         ▼
   WebKitGTK                            mpv + yt-dlp   Servidor
   (renderiza UI)                       (audio)        Listen Together
                                                       (WebSocket)
```

## Comunicación Frontend ↔ Backend

- **Comandos** (`invoke`): el frontend llama funciones Rust y recibe el resultado. Ej: `search`, `play_track`, `add_favorite`. Definidos con `#[tauri::command]` en `lib.rs`, expuestos en `src/lib/api.ts`.
- **Eventos** (`emit`/`listen`): el backend empuja datos al frontend sin que este pregunte. Ej:
  - `player-tick` — posición/duración cada 500 ms.
  - `mpris-event` — teclas multimedia / acciones del tray.
  - `lt-status` / `lt-message` — estado y mensajes de Listen Together.
  - `lyrics-progress` — progreso de búsqueda de letras por proveedor (emitido por `get_lyrics`).

## Backend (Rust) — `src-tauri/src/`

| Módulo | Responsabilidad |
|---|---|
| `lib.rs` | Punto de entrada. Define `AppState`, todos los comandos Tauri, el tray, el hilo de "tick" de posición, y el `setup`. |
| `audio.rs` | Motor de audio. Envuelve `libmpv2::Mpv` en un `Mutex`. Carga URLs, play/pausa/seek/volumen, lee posición/duración. |
| `youtube.rs` | Búsqueda en YouTube (`rusty_ytdl`). Devuelve `SongMeta`. (La resolución de stream directa quedó como referencia; la reproducción real la hace mpv+yt-dlp.) |
| `library.rs` | Base de datos SQLite (`rusqlite`). Tablas: `songs`, `favorites`, `history`, `playlists`, `playlist_songs`. |
| `sync.rs` | Cliente WebSocket de Listen Together. Envía/recibe envelopes JSON `{type, payload}`, reenvía mensajes entrantes al frontend como eventos. |
| `mpris.rs` | Controles multimedia del sistema (MPRIS2) vía `souvlaki`, en un hilo dedicado. Emite `mpris-event` al recibir teclas multimedia. |
| `lyrics.rs` | **Letras multi-proveedor.** `get_lyrics(title, artist, duration, provider?, video_id?)` prueba en cadena LRCLIB → YouLyPlus (race 6 servers) → BetterLyrics (TTML→LRC) → NetEase → SimpMusic, con cache LRU 24h y evento `lyrics-progress`. |

### Estado compartido (`AppState`)

```rust
pub struct AppState {
    player: Arc<Player>,                 // motor de audio
    library: Library,                    // SQLite (Mutex interno)
    sync: Mutex<Option<SyncHandle>>,     // conexión Listen Together (si hay)
    mpris: Mutex<Sender<MprisUpdate>>,   // canal hacia el hilo MPRIS
}
```

## Frontend (React) — `src/`

| Carpeta / archivo | Responsabilidad |
|---|---|
| `App.tsx` | Layout + router (HashRouter). Llama `init()` del store una vez. |
| `lib/types.ts` | Tipos TypeScript (`SongMeta`, `Playlist`, etc.). |
| `lib/api.ts` | Wrappers de `invoke` para cada comando + lista de servidores Listen Together. |
| `lib/store.ts` | **Store central** (zustand): estado del reproductor + cola + Listen Together. Registra los `listen()` de eventos en `init()`. |
| `components/Sidebar.tsx` | Navegación lateral. |
| `components/PlayerBar.tsx` | Barra inferior: controles, progreso, volumen. |
| `components/SongRow.tsx` | Fila de canción reutilizable (play, favorito, agregar a cola). |
| `views/*.tsx` | Una pantalla por feature: Search, Favorites, History, Playlists, Sync. |
| `styles.css` | Sistema de diseño (tema oscuro, variables CSS). |

## Flujo: reproducir una canción

```
Usuario hace doble click en una canción
   │
   ▼
SongRow → store.playSong(song, queue)
   │  set({ current: song, queue, loadingTrack: true })
   ▼
api.playTrack(song)  ──invoke──▶  Rust: play_track()
                                     │  load("https://youtube.com/watch?v=ID")
                                     │  mpv + yt-dlp extraen el audio (~6s frío)
                                     │  add_history(song)
                                     │  mpris.send(Metadata + Playing)
                                     ▼
Hilo "tick" (cada 500ms) ──emit "player-tick"──▶ store actualiza posición/duración
                                                  PlayerBar re-renderiza progreso
```

## Decisión clave: por qué mpv + yt-dlp

El enfoque ingenuo sería que `rusty_ytdl` resuelva la URL directa del stream y se la pase a mpv. **No funciona de forma confiable:**

- YouTube firma las URLs (`signature` + parámetro `n`) con un cifrado que cambia seguido. `rusty_ytdl` 0.7.4 a veces falla el deciphering → **HTTP 403**.
- `get_info()` de `rusty_ytdl` es inestable (a veces devuelve "Video is private" para videos públicos).

**Solución:** se le pasa a mpv la URL de la página (`watch?v=ID`) con `ytdl=yes`, y mpv usa su hook integrado de **yt-dlp** para extraer el audio. yt-dlp se mantiene actualizado contra los cambios de YouTube, así que es mucho más robusto. `rusty_ytdl` se usa **solo para la búsqueda**, que sí funciona bien.

Ver más en [Solución de problemas](./06-SOLUCION_PROBLEMAS.md).
