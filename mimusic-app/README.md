# 🎵 MIMUSIC

**Reproductor de música de escritorio para Linux, sincronizado con tu celular.**

MIMUSIC es una aplicación de escritorio nativa para Linux (probada en Linux Mint) que reproduce música de YouTube, gestiona tu biblioteca local (favoritos, historial, playlists) y se sincroniza en tiempo real con la app Android **ViVi Music** mediante el protocolo *Listen Together*: ambos dispositivos escuchan la misma canción, sincronizados al segundo.

Construida con **Tauri 2 + React + TypeScript** (frontend) y **Rust** (backend), con **mpv + yt-dlp** como motor de audio. Ligera, nativa y con integración completa al escritorio (MPRIS, system tray, teclas multimedia).

---

## ✨ Características

- 🔍 **Búsqueda** de música en YouTube
- ▶️ **Reproducción de audio** con controles completos (play/pausa/seek/volumen/cola)
- 📚 **Biblioteca local** — favoritos, historial, playlists (SQLite)
- 🔄 **Escuchar juntos** — sincronización en tiempo real con el celular (crear/unirse a sala con código)
- 🎛️ **Integración Linux** — MPRIS2 (controles del sistema), teclas multimedia, system tray
- 🌙 **Tema oscuro y modo Motion Art** — interfaz inmersiva con *Motion Covers / Animated Album Artwork* (video loop / foto nítida a pantalla completa estilo Apple Music y Spotify Canvas, sin cajas negras encajonadas)
- 🎤 **Karaoke integrado** — modo karaoke con letras sincronizadas, sin abrir ventanas separadas
- 📝 **Letras multi-proveedor** — búsqueda automática en KuGou, Paxsenix, LRCLIB, YouLyPlus, BetterLyrics, NetEase y SimpMusic con algoritmo de multi-búsqueda por artista principal
- 🔄 **Reproducción continua** — avance automático fluido al finalizar cada canción en la cola (respetando aleatorio y repetición)
- ➡️ **Reproducir a continuación** — menú contextual en todas las listas con toast de confirmación

---

## 🚀 Inicio rápido

```bash
# 1. Dependencias del sistema (Linux Mint / Ubuntu / Debian)
sudo apt-get install -y libwebkit2gtk-4.1-dev libmpv-dev \
  libayatana-appindicator3-dev build-essential libssl-dev \
  libxdo-dev librsvg2-dev pkg-config mpv yt-dlp

# 2. Rust (si no lo tenés)
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y

# 3. Dependencias del frontend
npm install

# 4. Correr en modo desarrollo
npm run tauri dev
```

> ℹ️ La **primera canción tarda ~6 segundos** en empezar (arranque en frío de yt-dlp). Es normal.

Para generar un instalable `.deb` / `.AppImage`:

```bash
npm run tauri build
```

---

## 📖 Documentación

Toda la documentación está en la carpeta [`docs/`](./docs/):

| Documento | Contenido |
|---|---|
| [Instalación](./docs/01-INSTALACION.md) | Dependencias, build, empaquetado `.deb`/`.AppImage` |
| [Arquitectura](./docs/02-ARQUITECTURA.md) | Diseño general, módulos backend/frontend, flujo de datos |
| [Guía del desarrollador](./docs/03-GUIA_DESARROLLADOR.md) | Estructura del código, cómo agregar features, convenciones |
| [API de comandos](./docs/04-API_COMANDOS.md) | Referencia de los comandos Tauri (Rust ↔ React) |
| [Sincronización](./docs/05-SINCRONIZACION.md) | Protocolo Listen Together, cómo sincronizar con el celular |
| [Solución de problemas](./docs/06-SOLUCION_PROBLEMAS.md) | Errores comunes y sus arreglos |
| [PRD: Mejoras UI/UX](./docs/07-PRD.md) | Documento de requerimientos: Now Playing, Karaoke, letras, cola |

---

## 🛠️ Stack

| Capa | Tecnología |
|---|---|
| Frontend | React 19, TypeScript, Zustand, React Router, Framer Motion, Lucide |
| Backend | Rust, Tauri 2 |
| Audio | mpv (libmpv2) + yt-dlp |
| Base de datos | SQLite (rusqlite) |
| Búsqueda | rusty_ytdl |
| Sincronización | tokio-tungstenite (WebSocket) |
| Integración SO | souvlaki (MPRIS2), Tauri tray |

---

## 📝 Licencia

Deriva del protocolo y esquemas de **ViVi Music** (GPL-3.0). Como obra derivada, MIMUSIC también se distribuye bajo **GPL-3.0**.
