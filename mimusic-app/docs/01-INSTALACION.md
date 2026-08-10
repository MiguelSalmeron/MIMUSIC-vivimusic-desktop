# 01 — Instalación

## Requisitos del sistema

MIMUSIC está pensado para **Linux Mint / Ubuntu / Debian** (cualquier distro basada en Debian con WebKitGTK 4.1). En otras distros los nombres de paquetes cambian, pero las librerías son las mismas.

### Dependencias de tiempo de ejecución (runtime)

Estas son necesarias para **usar** la app:

| Paquete | Para qué |
|---|---|
| `mpv` / `libmpv2` | Motor de reproducción de audio |
| `yt-dlp` | Extracción de streams de YouTube (lo invoca mpv) |
| `webkit2gtk-4.1` | Motor del webview (UI) |

```bash
sudo apt-get install -y mpv yt-dlp libmpv2 libwebkit2gtk-4.1-0
```

> ⚠️ **`yt-dlp` debe estar actualizado.** YouTube cambia su backend seguido; un `yt-dlp` viejo deja de reproducir. Actualizá con `sudo yt-dlp -U` o `pip install -U yt-dlp` periódicamente.

### Dependencias de compilación (build)

Necesarias para **compilar** la app desde el código fuente:

```bash
sudo apt-get install -y \
  libwebkit2gtk-4.1-dev \
  libmpv-dev \
  libayatana-appindicator3-dev \
  build-essential \
  libssl-dev \
  libxdo-dev \
  librsvg2-dev \
  pkg-config
```

### Rust

```bash
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y
source "$HOME/.cargo/env"
```

### Node.js

Node 18+ (probado con Node 24). Instalá vía [nvm](https://github.com/nvm-sh/nvm) o el repositorio de tu distro.

---

## Compilar y correr

### Modo desarrollo (con hot-reload)

```bash
cd mimusic-app
npm install            # solo la primera vez
npm run tauri dev
```

La primera compilación de Rust baja y compila muchas dependencias (~3 min). Las siguientes son incrementales (segundos).

### Build de producción

```bash
npm run tauri build
```

Genera:

- **Binario:** `src-tauri/target/release/mimusic-app`
- **Instalable `.deb`:** `src-tauri/target/release/bundle/deb/MIMUSIC_0.1.0_amd64.deb`
- **AppImage:** `src-tauri/target/release/bundle/appimage/MIMUSIC_0.1.0_amd64.AppImage`

Instalar el `.deb`:

```bash
sudo dpkg -i src-tauri/target/release/bundle/deb/MIMUSIC_*_amd64.deb
```

Esto agrega MIMUSIC al menú de aplicaciones del sistema.

---

## Notas

- El `.deb` declara `mpv`/`yt-dlp` como dependencias de runtime, pero conviene verificar que estén instaladas y actualizadas en la máquina destino.
- La base de datos se guarda en `~/.local/share/com.mimusic.desktop/mimusic.db` (o el `app_data_dir` que corresponda).
