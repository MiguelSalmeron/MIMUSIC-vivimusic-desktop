# 07 — PRD: Mejoras de UI/UX (Now Playing, Karaoke, Letras, Cola)

**Product Requirements Document** de la oleada de mejoras de experiencia de usuario
entregadas en MIMUSIC-Desktop. Estado: **Implementado y verificado en build**.

---

## 1. Contexto y problema

El usuario reportó 4 deficiencias críticas de UX en la versión previa:

| # | Problema | Impacto |
|---|---|---|
| P1 | *Now Playing* (ExpandedPlayer) bugueado: scroll gigante, espacio vacío, "se mueve solo" y nunca se veían portada/detalles/controles. | Inusable la vista ampliada. |
| P2 | Modo Karaoke abría una **ventana del SO separada** (`WebviewWindow("karaoke")`), rompiendo el flujo y generando ventanas huérfanas. | Contexto perdido, ventanas flotantes molestas. |
| P3 | 1 de cada 3 canciones no encontraba letras: solo 2 proveedores (LRCLIB + NetEase). | Cobertura insuficiente. |
| P4 | No había "Reproducir a continuación" accesible desde las listas; el botón `ListPlus` solo existía dentro del drawer de cola. | Fricción para armar colas. |

---

## 2. Objetivos

1. **O1** — Now Playing robusto: portada, título, controles y barra **siempre visibles**, sin scroll espúreo.
2. **O2** — Karaoke como **overlay dentro de la misma ventana** (no ventana SO).
3. **O3** — Multi-proveedor de letras en **cadena de fallback** con política "nunca sin letra" + selección manual de proveedor.
4. **O4** — "Reproducir a continuación" accesible desde **cualquier** lista (SongRow) con feedback visual (toast).

---

## 3. Alcance

### En scope
- Rediseño de layout del `ExpandedPlayer` (3 zonas: header / main scrollable / footer fixed).
- Aislar capas de fondo (`.ep-bg-blur`) con `position: fixed` para que no participen del flujo flex.
- Overlay de Karaoke (`KaraokeOverlay.tsx`) montado en `App.tsx` con `z-index: 10000`.
- Backend de letras Rust: 5 proveedores (LRCLIB, YouLyPlus, BetterLyrics, NetEase, SimpMusic), cache LRU 24h, evento `lyrics-progress`.
- Dropdown de selección de proveedor en drawer de letras (ExpandedPlayer) y en KaraokeView.
- `SongRow` con iconos hover (`ListPlus`, `Plus`, `Heart`) + `ToastHost` efímero.

### Fuera de scope
- Migrar el PiP (picture-in-picture) a overlay — se mantiene como ventana SO (tiene sentido ser flotante sobre otras apps).
- Rediseño de paleta/colores.
- Integración de otros módulos de `vivi-music` que no sean proveedores de letras (LastFM, Shazam, JioSaavn, etc.).
- Sincronización YouTube Music / Listen Together.
- Backend de audio/playback (solo el de lyrics).
- Proveedor **PaxSenix** (requiere token Apple Music efímero) — dejado como `TODO` futuro.

---

## 4. Diseño de solución

### 4.1 Now Playing (O1)
- `ExpandedPlayer.tsx`: jerarquía `ep-layout > ep-main > ep-body` + `ep-footer` fuera del main.
  - `.ep-header` → `flex-shrink: 0`
  - `.ep-main` → `flex: 1; min-height: 0; display: flex; flex-direction: column`
  - `.ep-body` → única zona `overflow-y: auto` (scroll solo si el contenido excede)
  - `.ep-footer` → `flex-shrink: 0` (controles siempre visibles abajo)
- `.ep-bg-blur` pasa de `position: absolute; inset: -20%` a `position: fixed` → ya no empuja el layout.
- Resultado: portada (`min(320px, 40vh)`), título/artista, seekbar y controles **siempre visibles**; solo las letras laterales hacen scroll.

### 4.2 Karaoke overlay (O2)
- Eliminado `openKaraokeWindow()` (ventana SO) de `lib/window.ts`.
- Nuevo estado en `store.ts`: `isKaraokeOpen`, `openKaraoke()`, `closeKaraoke()`.
- `KaraokeOverlay.tsx` monta `KaraokeView` dentro de `motion.div.karaoke-fullscreen-overlay` (`position: fixed; inset: 0; z-index: 10000`).
- `PlayerBar`, `Sidebar` y `ExpandedPlayer` disparan `store.openKaraoke()` (no abren ventana).
- `KaraokeView.closeKaraoke` ahora usa `store.closeKaraoke()` (antes cerraba la ventana SO).
- Ruta `#/karaoke` removida de `App.tsx` (ya no hay vista standalone por URL).

### 4.3 Multi-proveedor de letras (O3)
`lyrics.rs` reescrito:

| Orden | Proveedor | Endpoint | Sync | Notas |
|---|---|---|---|---|
| 1 | LRCLIB | `lrclib.net/api/get` + `/api/search` | LRC | Match exacto + fuzzy por duración |
| 2 | YouLyPlus | 6 servers (`/v2/lyrics/get`) | LRC (line + word) | **Race paralelo** con `tokio::spawn`; el primero que responde gana |
| 3 | BetterLyrics | `lyrics-api.boidu.dev/getLyrics` | TTML→LRC | Parser TTML propio (`ttml_to_lrc`) |
| 4 | NetEase | `music.163.com/api/...` | LRC | Búsqueda + id → lyrics |
| 5 | SimpMusic | `api-lyrics.simpmusic.org/v1/{videoId}` | LRC (richSync) | Por `video_id`; fallback `vivi-yt-music-server` |

- **Cadena "nunca sin letra":** en modo `auto` prueba en orden hasta encontrar; emite `lyrics-progress` antes/después de cada intento.
- **Cache LRU:** `OnceLock<Mutex<HashMap>>`, TTL 24h, evict a 500 entradas.
- **Selección manual:** `get_lyrics(title, artist, duration, provider?, video_id?)` — si `provider != "auto"`, prueba solo ese.
- **Dropdown de UI:** `LYRICS_PROVIDERS` = `[Auto, LRCLIB, YouLyPlus, BetterLyrics, NetEase, SimpMusic]` en ExpandedPlayer y KaraokeView.

### 4.4 "Reproducir a continuación" + Toasts (O4)
- `store.playNext(song)` y `moveToPlayNext(i)` **ya existían**; faltaba descubrimiento en las listas.
- `SongRow.tsx`: agrega `.song-actions` (hover) con `ListPlus` (playNext), `Plus` (enqueue), `Heart`.
- `lib/toast.ts` (store zustand) + `ToastHost.tsx` (`z-index: 11000`, auto-dismiss 2500 ms).
- Cada acción dispara `pushToast("Añadido a continuación: X" | "Añadido a la cola: X" | "Añadido a favoritos")`.

---

## 5. Eventos nuevos

| Evento | Payload | Descripción |
|---|---|---|
| `lyrics-progress` | `{ tried: string[], current: string, found: boolean }` | Emitido por `get_lyrics` en cada intento de proveedor. La UI muestra "probados: LRCLIB ✗ → YouLyPlus ⌛". |

---

## 6. Cambios de API (Rust ↔ React)

```ts
// api.ts
getLyrics: (title, artist, durationSecs?, provider?, videoId?: string) =>
  invoke<LyricsResult>("get_lyrics", { title, artist, durationSecs, provider, videoId })
```

Rust:
```rust
#[tauri::command]
pub async fn get_lyrics(
    app: AppHandle,
    title: String,
    artist: String,
    duration_secs: Option<i64>,
    provider: Option<String>,
    video_id: Option<String>,
) -> Result<LyricsResult, String>
```

---

## 7. Métricas de éxito

| Métrica | Objetivo |
|---|---|
| Bug de scroll Now Playing | 0 reportes |
| Letras encontradas (sample 20 canciones variadas) | ≥ 18/20 |
| Latencia abrir Karaoke | < 200 ms (overlay, no ventana SO) |
| Adopción "Play Next" | accesible en 100% de SongRow (Home/Search/Favorites/History/Playlists) |
| Ventanas SO de Karaoke abiertas | 0 |
| Toast feedback | aparece < 500 ms, desaparece a 2.5 s |

---

## 8. Archivos modificados

**Nuevos:** `components/KaraokeOverlay.tsx`, `components/ToastHost.tsx`, `lib/toast.ts`
**Editados:** `ExpandedPlayer.tsx`, `PlayerBar.tsx`, `Sidebar.tsx`, `SongRow.tsx`,
`views/KaraokeView.tsx`, `lib/store.ts`, `lib/api.ts`, `lib/window.ts`, `App.tsx`,
`styles.css`, `src-tauri/src/lyrics.rs`

---

## 9. Riesgos y mitigaciones (histórico)

| Riesgo | Mitigación |
|---|---|
| YouLyPlus 6 servers inestables | Race paralelo + fallback al siguiente proveedor |
| SimpMusic requiere `video_id` | `SongMeta.id` es el videoId de YouTube; se pasa a `get_lyrics` |
| Cache crece en memoria | LRU 500 entradas + TTL 24h |
| z-index war (overlay vs toast) | Karaoke `10000`, ToastHost `11000` |
