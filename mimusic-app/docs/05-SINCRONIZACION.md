# 05 — Sincronización (Listen Together)

MIMUSIC se sincroniza con la app Android **ViVi Music** usando el protocolo *Listen Together*: ambos dispositivos se conectan al mismo servidor WebSocket y reproducen la misma canción al mismo tiempo.

## Cómo usarlo (usuario)

1. Abrí MIMUSIC y andá a **"Escuchar juntos"** en la barra lateral.
2. Elegí tu nombre y un servidor.
3. **Crear sala** → te da un código de 6 letras (ej. `ABC123`). Sos el **anfitrión**.
4. En el celular, abrí ViVi Music → Listen Together → **Unirse** → meté el código.
5. Aprobás la solicitud de unión desde el desktop.
6. Listo: lo que reproduzcas en el anfitrión se sincroniza en el invitado (play, pausa, seek, cambio de canción).

También podés hacerlo al revés: crear la sala en el celular y **unirte** desde el desktop con el código.

## El protocolo (técnico)

### Transporte

- **WebSocket** a un servidor público (configurados en `src/lib/api.ts`):
  - `wss://devilmi-vivi-music-listen-together.hf.space` (Hugging Face)
  - `wss://vivimusic-listen-together.onrender.com` (Render)
- Los mensajes van en **frames binarios** que contienen un **envelope JSON**:

  ```json
  { "type": "<tipo>", "payload": { ... } }
  ```

> 📦 El protocolo original también soporta **Protobuf** (ver `vivi-music/app/src/main/proto/listentogether.proto`). El cliente Android arranca en JSON y se actualiza a protobuf si el servidor lo manda. MIMUSIC implementa **solo JSON** por ahora — los servidores públicos lo aceptan. Migrar a protobuf es el camino futuro-seguro (el JSON está marcado como *deprecated* en el código de ViVi Music).

### Mensajes Cliente → Servidor

| Tipo | Payload | Uso |
|---|---|---|
| `create_room` | `{ username }` | Crear sala (te volvés anfitrión). |
| `join_room` | `{ room_code, username }` | Unirse a una sala. |
| `leave_room` | `{}` | Salir. |
| `approve_join` | `{ user_id }` | Anfitrión aprueba a quien quiere unirse. |
| `reject_join` | `{ user_id }` | Anfitrión rechaza. |
| `playback_action` | `{ action, position, track_id, track_info, ... }` | Anfitrión transmite una acción de reproducción. |
| `chat` | `{ message }` | Mensaje de chat. |
| `ping` | `{}` | Keepalive (cada 25 s). |

### Mensajes Servidor → Cliente

| Tipo | Payload | Uso |
|---|---|---|
| `room_created` | `{ room_code, user_id, session_token }` | Confirmación de sala creada. |
| `join_request` | `{ user_id, username }` | Alguien quiere unirse (le llega al anfitrión). |
| `join_approved` | `{ room_code, user_id, session_token, state }` | Te aceptaron; `state` trae el track/posición actual para sincronizar. |
| `join_rejected` | `{ reason }` | Te rechazaron. |
| `user_joined` / `user_left` | `{ user_id, username }` | Alguien entró/salió. |
| `sync_playback` | `{ action, position, track_info, ... }` | El invitado aplica esta acción del anfitrión. |
| `chat` | `{ username, message }` | Mensaje de chat entrante. |
| `sync_state` | `{ users, ... }` | Estado de la sala. |

### Acciones de `playback_action` / `sync_playback`

`action` puede ser: `play`, `pause`, `seek`, `change_track`, `skip_next`, `skip_prev`, `set_volume`, `queue_add`, etc.

Campos relevantes:
- `position` — milisegundos.
- `track_id` — id del video.
- `track_info` — `{ id, title, artist, album, duration (ms), thumbnail }`.

## Cómo está implementado en MIMUSIC

### Backend (`sync.rs`)

- `lt_connect` abre el WebSocket en una tarea async de Tokio.
- Mensajes salientes: una cola `mpsc`; cada string JSON se envía como frame binario.
- Mensajes entrantes: se parsean y se reenvían al frontend como evento `lt-message` con `{ type, payload }`. El backend es un **relay fino**; la lógica de sincronización vive en el frontend.
- Keepalive `ping` cada 25 s.

### Frontend (`store.ts`)

- **Anfitrión:** cuando el usuario hace una acción local (play/pausa/seek/cambiar canción), el store la transmite con `playback_action` — *salvo* que la acción venga de un comando remoto (bandera `applyingRemote`).
- **Invitado:** al recibir `sync_playback`, aplica la acción al reproductor local (`resume`/`pause`/`seek`/`playSong`) con `applyingRemote = true` para **no retransmitirla** (evita bucles).
- Al unirse (`join_approved`), si la sala ya tiene una canción sonando, el invitado la carga y salta a la posición del anfitrión.

```
ANFITRIÓN                     SERVIDOR                      INVITADO
   │  playback_action(play) ─────▶│                            │
   │                              │── sync_playback(play) ─────▶│ aplica (applyingRemote)
   │                              │                            │
   │◀──── sync_playback(seek) ────│◀──── playback_action ──────│  (si el invitado fuera host)
```

## Limitaciones actuales

- Solo JSON (no protobuf todavía).
- La compensación de latencia es básica (el invitado salta a la posición recibida, sin ajustar por el retardo de red). El protocolo soporta `server_time` para compensar — pendiente de implementar.
- El "buffer sync" (esperar a que ambos estén listos antes de reproducir) del protocolo original no está implementado en el desktop todavía.
