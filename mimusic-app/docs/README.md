# 📖 Documentación de MIMUSIC

Índice de toda la documentación del proyecto.

## Para usuarios

- **[01 — Instalación](./01-INSTALACION.md)** — cómo instalar dependencias, compilar y empaquetar la app.
- **[05 — Sincronización](./05-SINCRONIZACION.md)** — cómo escuchar música sincronizada con el celular.
- **[06 — Solución de problemas](./06-SOLUCION_PROBLEMAS.md)** — errores comunes y cómo arreglarlos.

## Para desarrolladores

- **[02 — Arquitectura](./02-ARQUITECTURA.md)** — diseño general, módulos, flujo de datos.
- **[03 — Guía del desarrollador](./03-GUIA_DESARROLLADOR.md)** — estructura del código, cómo agregar features, convenciones.
- **[04 — API de comandos](./04-API_COMANDOS.md)** — referencia completa de los comandos Tauri (puente Rust ↔ React).
- **[07 — PRD: Mejoras UI/UX](./07-PRD.md)** — Now Playing, Karaoke overlay, multi-proveedor de letras, "Reproducir a continuación".

## Resumen del proyecto

MIMUSIC es un reproductor de música de escritorio para Linux, derivado de la app Android **ViVi Music**. Reutiliza el protocolo de sincronización *Listen Together* de ViVi Music para escuchar música sincronizada entre el desktop y el celular.

**Decisión de arquitectura clave:** la reproducción de audio usa **mpv + yt-dlp** (no resolución directa de URL con `rusty_ytdl`), porque las URLs de googlevideo requieren deciphering de firma que cambia constantemente. mpv + yt-dlp se mantienen actualizados y manejan esto de forma robusta. Ver [Arquitectura](./02-ARQUITECTURA.md) y [Solución de problemas](./06-SOLUCION_PROBLEMAS.md).
