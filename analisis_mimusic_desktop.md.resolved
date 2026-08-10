# 🎵 MIMUSIC Desktop — Análisis y Plan de Migración

> Migración de ViVi Music (Android) → MIMUSIC Desktop (Linux Mint)

---

## 📊 1. Análisis del Proyecto Actual (ViVi Music)

### Stack Tecnológico Actual
| Componente | Tecnología |
|---|---|
| **Lenguaje** | Kotlin |
| **UI Framework** | Jetpack Compose (Material 3) |
| **Build System** | Gradle (KTS) |
| **DI** | Hilt/Dagger |
| **Database** | Room (SQLite) |
| **Networking** | Ktor Client + OkHttp |
| **Media Player** | ExoPlayer (Media3) |
| **Arquitectura** | MVVM (ViewModels + Compose) |
| **Serialización** | Kotlinx Serialization + Protobuf |

### Módulos del Proyecto (14 módulos)
```
vivimusic/
├── app/                  ← App principal (396 archivos Kotlin)
├── innertube/            ← YouTube Music API client
├── canvas/               ← Visualizadores de música
├── betterlyrics/         ← Letras sincronizadas
├── simpmusic/            ← Lógica de letras
├── youlyplus/            ← Estilizado de letras
├── kugou/                ← Proveedor de letras KuGou
├── lrclib/               ← Proveedor de letras LRCLib
├── paxsenixlyrics/       ← Proveedor de letras adicional
├── lastfm/               ← Integración Last.fm
├── kizzy/                ← Discord Rich Presence
├── shazamkit/            ← Reconocimiento de música
├── artistvideo/          ← Videos de artistas
├── applecanvas/          ← Canvas estilo Apple Music
├── vivimusiccanvas/      ← Canvas personalizado
├── jiosaavn/             ← Integración JioSaavn
└── spotify/              ← Integración Spotify
```

### Funcionalidades Clave Identificadas

#### 🟢 Core (Esenciales para Desktop)
- **Streaming de YouTube Music** (via InnerTube API)
- **Reproducción de audio** con controles completos (play/pause/seek/skip)
- **Búsqueda** de canciones, álbumes, artistas
- **Biblioteca local** (playlists, favoritos, historial)
- **Base de datos local** (Room/SQLite)
- **Letras sincronizadas** (múltiples proveedores)
- **Descarga de canciones** para escucha offline
- **Ecualizador** paramétrico integrado

#### 🟡 Sincronización (Tu requisito clave)
- **Listen Together** — Ya existe un protocolo WebSocket completo con:
  - Crear/unirse a salas con código
  - Sincronización de playback (play/pause/seek/skip)
  - Cola de reproducción compartida
  - Chat en sala
  - Sugerencias de canciones
  - Reconexión automática
  - Buffer synchronization

#### 🔴 Android-Específico (No portables directamente)
- Android Services (MusicService, ExoDownloadService)
- Notificaciones del sistema Android
- Android Auto
- Widgets de Android
- Bluetooth Utils
- Permisos Android
- Google Cast (flavor GMS)

---

## 🔍 2. Análisis de Spotube (Referencia)

### Lo que Spotube hace bien para Desktop Linux

| Aspecto | Implementación en Spotube |
|---|---|
| **Framework** | Flutter (Dart) — código único para mobile + desktop |
| **Player** | MPV via media_kit — nativo, alto rendimiento |
| **Linux Integration** | MPRIS (controles multimedia del sistema), tray icon, window manager |
| **Audio** | audio_service + audio_service_mpris para integración Linux |
| **DB** | Drift (SQLite) — funciona en todas las plataformas |
| **UI** | shadcn_flutter + Material — adaptativo desktop/mobile |
| **Networking** | Dio + youtube_explode_dart |
| **Estado** | Riverpod (reactive state management) |
| **Plugins** | Sistema extensible con Hetu scripting |
| **Sync** | Bonsoir (Zeroconf/mDNS) para descubrimiento en red local |

### Lecciones Clave de Spotube para MIMUSIC Desktop

1. **MPRIS es obligatorio** en Linux — permite controlar la música desde la barra de tareas, teclado y otros apps
2. **System tray icon** — para mantener la app corriendo en background
3. **Window manager** — para minimizar al tray, controles de ventana nativos
4. **MPV como backend de audio** — mejor rendimiento que soluciones web
5. **Diseño adaptativo** — layout sidebar en desktop, no tabs como en mobile
6. **Atajos de teclado** — media keys, shortcuts para buscar, etc.

---

## 🏗️ 3. Decisión de Arquitectura

### Opciones Evaluadas

| Opción | Pros | Contras | Veredicto |
|---|---|---|---|
| **A) Kotlin Multiplatform + Compose Desktop** | Reutiliza ~60% del código Kotlin actual | Compose Desktop inmaduro para Linux, MPRIS limitado, ecosystem pequeño | ❌ |
| **B) Flutter (como Spotube)** | Probado en desktop Linux, MPRIS nativo, rich ecosystem | Reescritura total en Dart, no reutiliza nada del código actual | ❌ |
| **C) Electron + React/TypeScript** | UI premium rápido, huge ecosystem npm, fácil integración Linux | Más pesado en RAM, no reutiliza Kotlin | ⚠️ Viable |
| **D) Tauri + React/TypeScript** | Ligero, nativo, seguro, excelente para Linux | Ecosistema más joven que Electron | ✅ **RECOMENDADO** |

### ✅ Recomendación: **Tauri 2.0 + React + TypeScript**

**¿Por qué Tauri?**
- **Nativo en Linux** — usa WebKitGTK (ya incluido en Linux Mint)
- **~10x más ligero** que Electron (~15MB vs ~150MB)
- **Rust backend** — para el player de audio (rodio/symphonia o MPV binding)
- **Integración Linux nativa** — MPRIS, tray, notificaciones via plugins Tauri
- **React frontend** — para UI premium con las animaciones que ViVi Music tiene
- **Tu código InnerTube** — se puede portar como servicio backend o traducir a TypeScript

---

## 🗺️ 4. Arquitectura Propuesta

```mermaid
graph TB
    subgraph "MIMUSIC Desktop (Tauri)"
        subgraph "Frontend (React + TypeScript)"
            UI[🎨 UI Components<br/>React + CSS]
            State[📦 State Management<br/>Zustand/Jotai]
            Player[🎵 Player UI<br/>Controls + Visualizer]
            Lyrics[📝 Lyrics Display<br/>Synced/Karaoke]
            Search[🔍 Search<br/>Songs/Albums/Artists]
            Library[📚 Library<br/>Playlists/History]
            Sync[🔄 Sync Panel<br/>Listen Together]
        end
        
        subgraph "Backend (Rust via Tauri)"
            API[🌐 InnerTube API<br/>YouTube Music Client]
            Audio[🔊 Audio Engine<br/>MPV/rodio backend]
            DB[💾 SQLite Database<br/>rusqlite]
            MPRIS_B[🎛️ MPRIS Server<br/>Linux media controls]
            Tray[📌 System Tray<br/>Background playback]
            WS[🔗 WebSocket Client<br/>Listen Together Sync]
            DL[⬇️ Download Manager<br/>Offline tracks]
        end
    end
    
    subgraph "External"
        YTM[YouTube Music<br/>InnerTube API]
        LRC[LRCLib / KuGou<br/>Lyrics APIs]
        LT[Listen Together<br/>WebSocket Server]
        Phone[📱 ViVi Music<br/>Android App]
    end
    
    UI --> State
    State --> Player & Lyrics & Search & Library & Sync
    Player <--> Audio
    Search --> API
    API --> YTM
    Lyrics --> LRC
    Sync <--> WS
    WS <--> LT
    Phone <--> LT
    Audio --> MPRIS_B
    DB --> Library
    Audio --> DL
```

---

## 🔄 5. Estrategia de Sincronización Desktop ↔ Celular

> [!IMPORTANT]
> La app Android (ViVi Music) **ya tiene** un módulo completo de "Listen Together" con protocolo WebSocket. La clave es implementar el **mismo protocolo** en el desktop.

### Protocolo Existente (ya implementado en Android)

El protocolo usa WebSocket con mensajes JSON:

```
Client → Server: create_room, join_room, playback_action, buffer_ready, chat...
Server → Client: room_created, sync_playback, buffer_wait, sync_state...
```

### Plan de Sincronización

```mermaid
sequenceDiagram
    participant Phone as 📱 ViVi Music (Android)
    participant Server as 🖥️ WebSocket Server
    participant Desktop as 💻 MIMUSIC Desktop
    
    Note over Phone,Desktop: Escenario: Sincronización en red local
    
    Phone->>Server: create_room("mi_usuario")
    Server-->>Phone: room_created(code: "ABC123")
    
    Desktop->>Server: join_room("ABC123", "desktop")
    Server-->>Phone: join_request(user: "desktop")
    Phone->>Server: approve_join(user_id)
    Server-->>Desktop: join_approved(state: {track, position, playing})
    
    Note over Phone,Desktop: Ambos sincronizados
    
    Phone->>Server: playback_action(play, position: 45000)
    Server-->>Desktop: sync_playback(play, position: 45000)
    
    Desktop->>Server: playback_action(seek, position: 90000)
    Server-->>Phone: sync_playback(seek, position: 90000)
```

### Tres Modos de Sincronización

| Modo | Descripción | Complejidad |
|---|---|---|
| **1. Listen Together** (ya existe) | Ambos dispositivos conectados a un servidor WebSocket, reproducción sincronizada en tiempo real | ✅ Ya implementado en Android, solo portar al desktop |
| **2. Sync Library** (nuevo) | Sincronizar playlists, favoritos e historial entre dispositivos | 🟡 Media — necesita un servidor/servicio intermedio |
| **3. Control Remoto** (nuevo) | Desktop controla la reproducción del celular y viceversa | 🟡 Media — extensión del protocolo Listen Together |

---

## 📋 6. Plan de Implementación por Fases

### Fase 1: Foundation (Semana 1-2)
> Objetivo: App desktop funcional con reproducción básica

- [ ] **1.1** Inicializar proyecto Tauri 2.0 + Vite + React + TypeScript
- [ ] **1.2** Configurar estructura de carpetas desktop-ready
- [ ] **1.3** Implementar sistema de diseño (tema oscuro, colores dinámicos, tipografía)
- [ ] **1.4** Crear layout principal desktop (sidebar + content area + bottom player bar)
- [ ] **1.5** Portar InnerTube API client de Kotlin a TypeScript
- [ ] **1.6** Implementar búsqueda de canciones/albums/artistas
- [ ] **1.7** Setup backend Rust para audio (MPV o rodio binding)
- [ ] **1.8** Reproductor básico con controles (play/pause/seek/skip/volumen)

### Fase 2: Core Features (Semana 3-4)
> Objetivo: Feature parity con las funciones esenciales de ViVi Music

- [ ] **2.1** Base de datos SQLite (rusqlite) — esquema compatible con Room
- [ ] **2.2** Biblioteca local: playlists, favoritos, historial de escucha
- [ ] **2.3** Letras sincronizadas (LRCLib + KuGou providers)
- [ ] **2.4** Cola de reproducción (queue management)
- [ ] **2.5** Tema dinámico basado en album art (palette extraction)
- [ ] **2.6** Página de artista / álbum con detalle completo

### Fase 3: Linux Integration (Semana 5)
> Objetivo: Sentirse como una app nativa de Linux Mint

- [ ] **3.1** MPRIS2 — controles multimedia del sistema
- [ ] **3.2** System tray icon con menú contextual
- [ ] **3.3** Media key bindings (play/pause/next/prev del teclado)
- [ ] **3.4** Notificaciones nativas del sistema (libnotify)
- [ ] **3.5** Integración con `.desktop` file y menú de aplicaciones
- [ ] **3.6** Auto-start al iniciar sesión (opcional)
- [ ] **3.7** Ventana: minimizar al tray, recordar posición/tamaño

### Fase 4: Sincronización (Semana 6-7)
> Objetivo: Escuchar música sincronizada con la app del celular

- [ ] **4.1** Implementar WebSocket client con el protocolo Listen Together
- [ ] **4.2** UI de sincronización: crear sala, código, unirse
- [ ] **4.3** Sync de playback en tiempo real (play/pause/seek/skip)
- [ ] **4.4** Buffer synchronization (esperar a que ambos dispositivos estén listos)
- [ ] **4.5** Chat en sala y sugerencias de canciones
- [ ] **4.6** Reconexión automática
- [ ] **4.7** Sync de library (playlists, favoritos) via export/import

### Fase 5: Polish & Premium UX (Semana 8)
> Objetivo: Experiencia visual premium comparable con Spotube

- [ ] **5.1** Animaciones y transiciones fluidas
- [ ] **5.2** Canvas/Visualizador de audio animado
- [ ] **5.3** Modo full-screen para el player
- [ ] **5.4** Drag and drop para reordenar cola
- [ ] **5.5** Atajos de teclado globales
- [ ] **5.6** Descarga de canciones para offline
- [ ] **5.7** Ecualizador paramétrico
- [ ] **5.8** Empaquetado como `.deb` y `.AppImage` para Linux Mint

---

## 📁 7. Estructura de Proyecto Propuesta

```
MIMUSIC-Desktop/
├── src-tauri/                    # Backend Rust
│   ├── src/
│   │   ├── main.rs              # Entry point
│   │   ├── audio/               # Audio engine (MPV binding)
│   │   │   ├── mod.rs
│   │   │   ├── player.rs        # Audio player
│   │   │   └── mpris.rs         # MPRIS2 integration
│   │   ├── api/                 # YouTube Music API
│   │   │   ├── mod.rs
│   │   │   ├── innertube.rs     # InnerTube client
│   │   │   └── models.rs       # API data models
│   │   ├── db/                  # Database
│   │   │   ├── mod.rs
│   │   │   ├── schema.rs        # SQLite schema
│   │   │   └── queries.rs       # DB operations
│   │   ├── sync/                # Listen Together
│   │   │   ├── mod.rs
│   │   │   ├── protocol.rs      # WebSocket protocol
│   │   │   └── client.rs        # WS client
│   │   ├── lyrics/              # Lyrics providers
│   │   │   ├── mod.rs
│   │   │   ├── lrclib.rs
│   │   │   └── kugou.rs
│   │   ├── download/            # Download manager
│   │   │   └── mod.rs
│   │   └── tray.rs              # System tray
│   ├── Cargo.toml
│   └── tauri.conf.json
├── src/                         # Frontend React
│   ├── App.tsx
│   ├── main.tsx
│   ├── index.css                # Design system
│   ├── components/
│   │   ├── layout/
│   │   │   ├── Sidebar.tsx      # Navigation sidebar
│   │   │   ├── PlayerBar.tsx    # Bottom player bar
│   │   │   └── TitleBar.tsx     # Custom title bar
│   │   ├── player/
│   │   │   ├── Controls.tsx     # Play/pause/seek
│   │   │   ├── Queue.tsx        # Queue panel
│   │   │   ├── Lyrics.tsx       # Synced lyrics
│   │   │   └── Visualizer.tsx   # Audio visualizer
│   │   ├── library/
│   │   │   ├── Playlists.tsx
│   │   │   ├── History.tsx
│   │   │   └── Favorites.tsx
│   │   ├── search/
│   │   │   └── SearchResults.tsx
│   │   └── sync/
│   │       ├── SyncPanel.tsx    # Listen Together UI
│   │       └── RoomChat.tsx     # Chat in room
│   ├── hooks/
│   │   ├── usePlayer.ts        # Player state/controls
│   │   ├── useSync.ts          # Sync state
│   │   └── useTheme.ts         # Dynamic theming
│   ├── stores/
│   │   ├── playerStore.ts      # Zustand player state
│   │   ├── libraryStore.ts
│   │   └── syncStore.ts
│   ├── api/
│   │   ├── innertube.ts        # YT Music API calls (via Tauri commands)
│   │   └── lyrics.ts           # Lyrics API calls
│   └── types/
│       ├── music.ts            # Song, Album, Artist types
│       └── sync.ts             # Listen Together types
├── package.json
├── vite.config.ts
└── tsconfig.json
```

---

## 🔧 8. Dependencias Clave

### Backend (Rust/Tauri)
| Crate | Propósito |
|---|---|
| `tauri` 2.x | Framework desktop |
| `tauri-plugin-shell` | Ejecutar MPV |
| `rusqlite` | Base de datos SQLite |
| `reqwest` | HTTP client (InnerTube API) |
| `tokio-tungstenite` | WebSocket client (Listen Together) |
| `mpris-server` | MPRIS2 media controls Linux |
| `tauri-plugin-notification` | Notificaciones nativas |
| `serde` / `serde_json` | Serialización |
| `rodio` o libmpv binding | Audio playback |

### Frontend (React/TypeScript)
| Package | Propósito |
|---|---|
| `react` 18+ | UI framework |
| `zustand` | State management (ligero) |
| `framer-motion` | Animaciones premium |
| `@tauri-apps/api` | Bridge frontend ↔ Rust |
| `react-virtuoso` | Listas virtualizadas |
| `color-thief-browser` | Extracción de colores del album art |

---

## 🎯 9. Mapeo de Módulos: Android → Desktop

| Módulo Android | Desktop Equivalente | Estrategia |
|---|---|---|
| `innertube/` (Kotlin) | `src-tauri/src/api/innertube.rs` | **Portar** la lógica a Rust o TypeScript |
| `playback/MusicService` | `src-tauri/src/audio/player.rs` | **Reemplazar** ExoPlayer por MPV/rodio |
| `playback/PlayerConnection` | `src/hooks/usePlayer.ts` | **Reescribir** como React hook → Tauri command |
| `db/MusicDatabase` (Room) | `src-tauri/src/db/` (rusqlite) | **Portar** esquema SQLite (compatible) |
| `listentogether/` | `src-tauri/src/sync/` + `src/components/sync/` | **Portar** protocolo (es JSON/WebSocket, portable) |
| `lyrics/` (6 proveedores) | `src-tauri/src/lyrics/` + `src/api/lyrics.ts` | **Portar** LRCLib + KuGou (principales) |
| `ui/player/` (Compose) | `src/components/player/` (React) | **Reescribir** UI en React con CSS |
| `ui/screens/` (Compose) | `src/components/` (React) | **Reescribir** diseñar UX desktop-first |
| `viewmodels/` | `src/stores/` (Zustand) | **Reescribir** como stores reactivos |
| `canvas/` + `vivimusiccanvas/` | `src/components/player/Visualizer.tsx` | **Reescribir** con Web Audio API + Canvas |
| `eq/` (Ecualizador) | `src-tauri/src/audio/eq.rs` | **Portar** a Rust (DSP nativo) |

---

## ⚠️ 10. Riesgos y Mitigaciones

| Riesgo | Impacto | Mitigación |
|---|---|---|
| InnerTube API inestable (Google puede cambiar endpoints) | Alto | Usar youtube_explode como fallback, mantener API layer aislado |
| WebKitGTK en Linux Mint puede tener bugs | Medio | Testing temprano en Mint, fallback a Electron si necesario |
| MPRIS2 integración puede ser compleja | Bajo | Usar crate `mpris-server` bien mantenido |
| Sincronización latencia | Medio | El protocolo ya maneja buffer sync, agregar compensación de latencia |
| MPV como dependencia externa | Bajo | Bundlear libmpv o usar rodio (Rust puro) |

---

## 🚀 11. Primer Paso Inmediato

> [!TIP]
> Para empezar, necesito confirmar lo siguiente:

1. **¿Quieres que empiece con la Fase 1?** (Setup del proyecto Tauri + layout base + player básico)
2. **¿Tienes un servidor WebSocket para Listen Together ya corriendo?** ¿O necesitamos crear uno?
3. **¿Prefieres la sincronización por Listen Together (tiempo real) o algo más simple como sincronizar playlists?**
4. **¿Qué nombre final quieres para la app?** ¿MIMUSIC, ViVi Music Desktop, u otro?
5. **¿El diseño visual debe ser idéntico al de Android o prefieres un look desktop-first?** (Sidebar con navegación, panel de cola lateral, etc.)

---

> [!NOTE]
> **Resumen**: Tu proyecto ViVi Music es una app Android madura con ~396 archivos Kotlin, que usa YouTube Music vía InnerTube API. Ya tiene un protocolo de sincronización ("Listen Together") por WebSocket perfecto para el caso de uso desktop ↔ celular. La mejor estrategia es crear una app nueva con **Tauri 2.0 + React** (ligera, nativa en Linux) que implemente el mismo protocolo, reutilizando la lógica del InnerTube API y el esquema de base de datos.
