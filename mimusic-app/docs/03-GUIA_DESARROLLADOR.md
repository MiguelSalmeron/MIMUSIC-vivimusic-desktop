# 03 — Guía del desarrollador

Esta guía explica cómo está organizado el código y cómo agregar features.

## Estructura del proyecto

```
mimusic-app/
├── index.html                 # HTML raíz (título "MIMUSIC")
├── package.json               # deps y scripts del frontend
├── vite.config.ts             # config de Vite (puerto fijo 1420)
├── tsconfig.json
├── docs/                      # ← esta documentación
│
├── src/                       # FRONTEND (React + TypeScript)
│   ├── main.tsx               # bootstrap React
│   ├── App.tsx                # layout + router
│   ├── styles.css             # sistema de diseño
│   ├── lib/
│   │   ├── types.ts           # tipos compartidos
│   │   ├── api.ts             # wrappers de comandos Tauri
│   │   └── store.ts           # estado global (zustand)
│   ├── components/
│   │   ├── Sidebar.tsx
│   │   ├── PlayerBar.tsx
│   │   └── SongRow.tsx
│   └── views/
│       ├── SearchView.tsx
│       ├── FavoritesView.tsx
│       ├── HistoryView.tsx
│       ├── PlaylistsView.tsx
│       └── SyncView.tsx
│
└── src-tauri/                 # BACKEND (Rust)
    ├── Cargo.toml             # deps de Rust
    ├── tauri.conf.json        # config de la app (nombre, ventana, bundle)
    ├── capabilities/default.json  # permisos del frontend
    ├── examples/smoke.rs      # test manual de búsqueda + reproducción
    └── src/
        ├── main.rs            # entry point (llama lib::run)
        ├── lib.rs             # comandos + setup + tray
        ├── audio.rs           # motor mpv
        ├── youtube.rs         # búsqueda
        ├── library.rs         # SQLite
        ├── sync.rs            # WebSocket Listen Together
        └── mpris.rs           # MPRIS2 + teclas multimedia
        └── lyrics.rs          # letras multi-proveedor (LRCLIB, YouLyPlus, BetterLyrics, NetEase, SimpMusic)
```

## Comandos útiles

```bash
npm run tauri dev          # correr en desarrollo (hot-reload front + Rust)
npm run tauri build        # build de producción + instaladores
npm run dev                # solo Vite (frontend en navegador, sin backend)
npx tsc --noEmit           # chequear tipos del frontend
cd src-tauri && cargo build    # compilar solo el backend
cd src-tauri && cargo run --example smoke -- "tu búsqueda"   # probar audio aislado
```

El `smoke.rs` es un test manual: busca, resuelve y reproduce 15 s de audio por terminal. Útil para diagnosticar problemas de reproducción sin levantar toda la UI.

## Cómo agregar una nueva feature

El patrón es siempre el mismo. Ejemplo: agregar "eliminar de playlist".

### 1. Backend — agregar el comando (Rust)

En `library.rs`, agregá el método:

```rust
pub fn remove_from_playlist(&self, playlist_id: i64, song_id: &str) -> anyhow::Result<()> {
    self.conn.lock().execute(
        "DELETE FROM playlist_songs WHERE playlist_id=?1 AND song_id=?2",
        rusqlite::params![playlist_id, song_id],
    )?;
    Ok(())
}
```

En `lib.rs`, exponelo como comando:

```rust
#[tauri::command]
fn remove_from_playlist(playlist_id: i64, song_id: String, state: State<'_, AppState>) -> Result<(), String> {
    state.library.remove_from_playlist(playlist_id, &song_id).map_err(|e| e.to_string())
}
```

Y registralo en `invoke_handler![ ... , remove_from_playlist]`.

### 2. Frontend — agregar el wrapper (TypeScript)

En `src/lib/api.ts`:

```ts
removeFromPlaylist: (playlistId: number, songId: string) =>
  invoke<void>("remove_from_playlist", { playlistId, songId }),
```

> ⚠️ **Nombres de parámetros:** Tauri convierte automáticamente `snake_case` (Rust) ↔ `camelCase` (JS). El comando Rust `playlist_id` se llama desde JS como `playlistId`. Respetá esto o el comando falla silenciosamente.

### 3. Frontend — usarlo en la UI

```ts
await api.removeFromPlaylist(p.id, song.id);
```

## Convenciones

- **Tipos compartidos** van en `lib/types.ts`. El struct Rust `SongMeta` y la interfaz TS `SongMeta` deben coincidir (campos en `camelCase` en JSON — ver `#[serde(rename)]` en `youtube.rs`).
- **Errores:** los comandos Rust devuelven `Result<T, String>`. El frontend captura con try/catch.
- **Estado:** todo el estado de la app vive en `store.ts` (zustand). Los componentes son tontos; leen del store y llaman acciones.
- **Eventos del backend:** se registran una sola vez en `store.init()`, protegido con la bandera `initialized` (React StrictMode llama los efectos dos veces en dev).
- **Sincronización:** la bandera `applyingRemote` evita bucles de retroalimentación (cuando un invitado aplica una acción del anfitrión, no la retransmite). Ver [Sincronización](./05-SINCRONIZACION.md).

## Puntos de extensión pendientes

| Feature | Dónde encajaría |
|---|---|
| ~~Letras sincronizadas~~ | ✅ **Implementado** — `lyrics.rs` con 5 proveedores + cache + evento `lyrics-progress`. |
| Protobuf en Listen Together | `sync.rs` — agregar codec protobuf con `prost` usando `vivi-music/app/src/main/proto/listentogether.proto`. Detectar formato por el primer byte (`{` = JSON, else protobuf). |
| Descarga offline | Nuevo módulo `download.rs` usando yt-dlp como subproceso. |
| Ecualizador | Propiedades de filtro de audio de mpv (`af`). |
| Selector "agregar a playlist" | Modal en `SongRow` que liste playlists y llame `add_to_playlist`. |
| Proveedor PaxSenix | `lyrics.rs` — requiere token Apple Music efímero, actualmente TODO futuro. |
| Estadísticas de escucha | Nuevo módulo `stats.rs` usando datos de `history`. |
