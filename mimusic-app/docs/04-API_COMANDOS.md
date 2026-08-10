# 04 — API de comandos

Referencia de todos los comandos Tauri (puente Rust ↔ React). Definidos en `src-tauri/src/lib.rs`, expuestos en `src/lib/api.ts`.

> **Convención de nombres:** Rust usa `snake_case`, JS usa `camelCase`. Tauri convierte automáticamente. Abajo se muestra el nombre del comando (Rust) y la firma desde JS.

## Búsqueda y reproducción

| Comando (Rust) | Llamada (JS) | Devuelve | Descripción |
|---|---|---|---|
| `search` | `api.search(query)` | `SongMeta[]` | Busca canciones en YouTube. |
| `track_meta` | `api.trackMeta(id)` | `SongMeta` | Metadata de un video por id. *(usa rusty_ytdl, puede ser inestable)* |
| `play_track` | `api.playTrack(song)` | `void` | Carga y reproduce una canción (mpv+yt-dlp). Registra en historial, actualiza MPRIS. |
| `toggle_play` | `api.togglePlay()` | `boolean` | Alterna play/pausa. Devuelve el nuevo estado `paused`. |
| `resume` | `api.resume()` | `void` | Reanuda la reproducción. |
| `pause` | `api.pause()` | `void` | Pausa. |
| `seek` | `api.seek(secs)` | `void` | Salta a la posición `secs` (segundos). |
| `set_volume` | `api.setVolume(volume)` | `void` | Volumen 0–100. |
| `player_status` | `api.playerStatus()` | `PlayerStatus` | `{ position, duration, paused, eof }`. |
| `get_lyrics` | `api.getLyrics(title, artist, durationSecs?, provider?, videoId?)` | `LyricsResult` | Busca letras sincronizadas/planas. |

## Biblioteca

| Comando (Rust) | Llamada (JS) | Devuelve | Descripción |
|---|---|---|---|
| `add_favorite` | `api.addFavorite(song)` | `void` | Marca como favorito. |
| `remove_favorite` | `api.removeFavorite(id)` | `void` | Quita de favoritos. |
| `is_favorite` | `api.isFavorite(id)` | `boolean` | ¿Es favorito? |
| `list_favorites` | `api.listFavorites()` | `SongMeta[]` | Lista de favoritos (más reciente primero). |
| `list_history` | `api.listHistory()` | `SongMeta[]` | Historial (últimas 100, sin duplicados). |
| `create_playlist` | `api.createPlaylist(name)` | `number` | Crea playlist, devuelve su id. |
| `list_playlists` | `api.listPlaylists()` | `Playlist[]` | Lista de playlists. |
| `add_to_playlist` | `api.addToPlaylist(playlistId, song)` | `void` | Agrega canción a una playlist. |
| `list_playlist_songs` | `api.listPlaylistSongs(playlistId)` | `SongMeta[]` | Canciones de una playlist. |

## Listen Together (sincronización)

| Comando (Rust) | Llamada (JS) | Devuelve | Descripción |
|---|---|---|---|
| `lt_connect` | `api.ltConnect(serverUrl)` | `void` | Abre la conexión WebSocket al servidor. |
| `lt_disconnect` | `api.ltDisconnect()` | `void` | Cierra la conexión (sale de la sala). |
| `lt_send` | `api.ltSend(msgType, payload)` | `void` | Envía un mensaje del protocolo. Falla si no está conectado. |
| `lt_is_connected` | `api.ltIsConnected()` | `boolean` | ¿Conectado al servidor? |

## Eventos (Backend → Frontend)

Registrados en `store.init()` con `listen()`.

| Evento | Payload | Descripción |
|---|---|---|
| `player-tick` | `{ position, duration, paused, eof }` | Emitido cada 500 ms por el hilo de tick. Actualiza la barra de progreso y dispara el auto-avance al terminar la canción. |
| `mpris-event` | `{ action }` | Acción de teclas multimedia o del tray. `action` ∈ `toggle, play, pause, next, previous, stop, volume`. |
| `lt-status` | `{ state, detail }` | Estado de la conexión Listen Together. `state` ∈ `connecting, connected, disconnected, error`. |
| `lt-message` | `{ type, payload }` | Mensaje entrante del protocolo Listen Together. Ver [Sincronización](./05-SINCRONIZACION.md) para los tipos. |
| `lyrics-progress` | `{ tried: string[], current: string, found: boolean }` | Emitido durante búsqueda de letras; `current` es el proveedor probándose, `tried` son los ya fallados, `found` true si encontró. |

## Tipos

```ts
interface SongMeta {
  id: string;
  title: string;
  artist: string;
  durationSecs: number;
  thumbnail: string;
}

interface Playlist {
  id: number;
  name: string;
}

interface PlayerStatus {
  position: number;   // segundos
  duration: number;   // segundos
  paused: boolean;
  eof: boolean;       // llegó al final del track
}

interface LyricsResult {
  synced?: string;    // letra sincronizada (LRC)
  plain?: string;     // letra plana
  provider: string;   // proveedor que respondió
}
```
