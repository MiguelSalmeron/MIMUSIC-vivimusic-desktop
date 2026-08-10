# 06 — Solución de problemas

## La compilación falla

### `Package 'openssl' / 'webkit2gtk-4.1' / 'mpv' not found`

Faltan dependencias de sistema. Instalá:

```bash
sudo apt-get install -y libwebkit2gtk-4.1-dev libmpv-dev \
  libayatana-appindicator3-dev build-essential libssl-dev \
  libxdo-dev librsvg2-dev pkg-config
```

> Nota: MIMUSIC usa `rustls` (no openssl) para TLS, así que `libssl-dev` no debería ser estrictamente necesario, pero conviene tenerlo por si alguna dependencia transitiva lo pide.

### `could not find Cargo.toml` / `cargo: command not found`

Rust no está instalado o no está en el PATH:

```bash
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y
source "$HOME/.cargo/env"
```

---

## La app crashea al arrancar

### `panicked at ... audio engine init: mpv init: Null` + `Non-C locale detected`

libmpv requiere el locale numérico **C**. GTK lo cambia al locale del sistema durante su init. El arreglo ya está en el código: se llama `setlocale(LC_NUMERIC, "C")` **dentro de `Player::new`, justo antes de `Mpv::new()`** (`audio.rs`).

Si reaparece tras tocar el código: asegurate de que el `setlocale` siga estando justo antes de crear el `Mpv`, no al principio de `run()` (ahí es demasiado temprano, GTK lo revierte después).

---

## No se escucha audio

### La canción aparece en la barra pero no suena (o tarda)

**La primera canción tarda ~6 segundos** en arrancar: es el arranque en frío de yt-dlp (importar Python + extraer el stream). Es normal. Las siguientes son más rápidas. La barra muestra la canción de inmediato pero el audio entra a los ~6 s.

### Se reproduce (la barra avanza) pero no se escucha nada — stream silenciado en PipeWire

**Síntoma**: la canción se reproduce (la posición avanza) pero no sale sonido. Esto pasa **sin errores** en la app: mpv decodifica y envía audio, pero PipeWire lo recibe silenciado.

**Causa típica**: una regla guardada de WirePlumber (`stream-restore`) con `mute=true` para el rol de medios que usa mpv (`Movie`). Si alguna vez se silenció una app con ese rol (por accidente o desde un mezclador de volumen), PipeWire **restaura ese silencio en cada reproducción futura** con ese rol. Es un estado del sistema, no un bug de la app.

**Diagnóstico**: con la canción reproduciéndose, verificá que el stream esté muteado:

```bash
pactl list sink-inputs | grep -E 'Pausado|Silenciado|Volumen'
# 'Silenciado: sí' = confirmado
# regla guardada:
grep 'media.role:Movie' ~/.local/state/wireplumber/restore-stream
```

**Arreglo** (restaura el sonido al instante y de forma permanente):

```bash
# 1) Des-silenciar el stream actual (ID = el sink-input de la app)
pactl list sink-inputs short
pactl set-sink-input-mute <ID> 0

# 2) Corregir la regla guardada para que no vuelva a aparecer
sed -i 's|^Output/Audio:media.role:Movie:mute=true|Output/Audio:media.role:Movie:mute=false|' \
  ~/.local/state/wireplumber/restore-stream
```

> Al des-silenciar el stream, WirePlumber reescribe la regla con `mute=false` automáticamente; el `sed` es un seguro extra. En la siguiente apertura de la app el stream ya nace sin silencio.

### No suena nada nunca / `HTTP Error 403: Forbidden`

Causa típica: **yt-dlp desactualizado**. YouTube cambia su backend seguido y rompe las versiones viejas.

```bash
sudo yt-dlp -U          # o: pip install -U yt-dlp
```

Para diagnosticar de forma aislada (sin levantar la UI):

```bash
cd src-tauri
cargo run --example smoke -- "coldplay yellow"
```

Si ves la posición avanzar (`pos=0.41`, `0.92`, ...) el audio funciona. Si queda en `pos=-1.00`, yt-dlp no pudo extraer el stream → actualizalo.

### Verificar que el sistema de audio funciona

```bash
# test directo de mpv (debería sonar un tono)
mpv --no-video av://lavfi:sine=frequency=440
# ver streams activos (PipeWire)
wpctl status
```

---

## La búsqueda no devuelve resultados

La búsqueda usa `rusty_ytdl`. Si deja de funcionar tras un cambio de YouTube, puede requerir actualizar la dependencia en `src-tauri/Cargo.toml` a una versión más nueva de `rusty_ytdl`.

> Nota: `track_meta` (metadata detallada por id) usa `get_info()` de rusty_ytdl, que es **inestable** (a veces devuelve "Video is private" para videos públicos). No es crítico — la reproducción no depende de él.

---

## La sincronización con el celular no conecta

1. Verificá que ambos dispositivos usen el **mismo servidor**.
2. Verificá la conexión a internet (los servidores son públicos, en la nube — no hace falta estar en la misma red local).
3. El código de sala se ingresa en **MAYÚSCULAS** (la app lo normaliza, pero confirmá que sean 6 caracteres).
4. Mirá el estado en el panel "Escuchar juntos": debe decir `connected`. Si dice `error`, el servidor puede estar caído (los servidores gratuitos de Render se "duermen" y tardan en despertar — esperá ~30 s y reintentá).
5. Si el anfitrión está en el celular, recordá **aprobar** la solicitud de unión del desktop.

---

## Otros

### Reiniciar la base de datos

La DB está en `~/.local/share/com.mimusic.desktop/mimusic.db`. Borrarla resetea favoritos/historial/playlists:

```bash
rm ~/.local/share/com.mimusic.desktop/mimusic.db
```

### Ver logs en desarrollo

`npm run tauri dev` imprime logs de Rust (incluidos errores de mpv/yt-dlp) en la terminal.
