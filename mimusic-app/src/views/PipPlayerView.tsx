import { useEffect, useState } from "react";
import {
  Play,
  Pause,
  SkipBack,
  SkipForward,
  X,
  Maximize2,
} from "lucide-react";
import { useStore } from "../lib/store";
import { useShallow } from "zustand/react/shallow";
import { SeekBar } from "../components/SeekBar";
import { DEFAULT_COLORS, extractColors, type AlbumColors } from "../lib/colors";
import { usePlayerTheme } from "../hooks/usePlayerTheme";

/**
 * Compact always-on-top mini player hosted in its own Tauri window (`/#/pip`).
 * Shares playback state via backend events (same as Karaoke).
 */
export function PipPlayerView() {
  const { current, isPlaying, position, duration, loadingTrack } = useStore(
    useShallow((s) => ({
      current: s.current,
      isPlaying: s.isPlaying,
      position: s.position,
      duration: s.duration,
      loadingTrack: s.loadingTrack,
    }))
  );
  const togglePlay = useStore((s) => s.togglePlay);
  const next = useStore((s) => s.next);
  const prev = useStore((s) => s.prev);
  const seekTo = useStore((s) => s.seekTo);

  const [colors, setColors] = useState<AlbumColors>(DEFAULT_COLORS);
  const { themeClass } = usePlayerTheme();

  useEffect(() => {
    if (current?.thumbnail) extractColors(current.thumbnail, setColors);
    else setColors(DEFAULT_COLORS);
  }, [current?.thumbnail]);

  const dur = duration || current?.durationSecs || 0;

  const close = async () => {
    try {
      const { getCurrentWindow } = await import("@tauri-apps/api/window");
      await getCurrentWindow().close();
    } catch (e) {
      console.error(e);
    }
  };

  const focusMain = async () => {
    try {
      const { WebviewWindow } = await import("@tauri-apps/api/webviewWindow");
      const main = await WebviewWindow.getByLabel("main");
      if (main) {
        await main.show();
        await main.setFocus();
        useStore.getState().expandPlayer();
      }
    } catch (e) {
      console.error(e);
    }
  };

  return (
    <div
      className={`pip-root ${themeClass}`}
      style={
        {
          "--player-accent": colors.accent,
          "--pip-accent": colors.accent,
          "--pip-dom": colors.dominant,
          "--pip-sec": colors.secondary,
        } as React.CSSProperties
      }
    >
      <div
        className="pip-bg"
        style={{
          background: `linear-gradient(160deg, ${colors.dominant} 0%, ${colors.secondary} 45%, #0c0c10 100%)`,
        }}
      />
      {current?.thumbnail && (
        <div
          className="pip-bg-art"
          style={{ backgroundImage: `url(${current.thumbnail})` }}
        />
      )}
      <div className="pip-overlay" />

      {/* Drag region + window chrome */}
      <header className="pip-chrome" data-tauri-drag-region>
        <span className="pip-brand" data-tauri-drag-region>
          MIMUSIC
        </span>
        <div className="pip-chrome-actions">
          <button className="pip-icon-btn" onClick={focusMain} title="Abrir player">
            <Maximize2 size={14} />
          </button>
          <button className="pip-icon-btn" onClick={close} title="Cerrar">
            <X size={14} />
          </button>
        </div>
      </header>

      <div className="pip-body">
        <div className={`pip-art-wrap ${isPlaying ? "playing" : "paused"}`}>
          {current?.thumbnail ? (
            <img
              className="pip-art"
              src={current.thumbnail}
              alt={current.title}
              draggable={false}
            />
          ) : (
            <div className="pip-art placeholder" />
          )}
        </div>

        <div className="pip-meta">
          <div className="pip-title" title={current?.title}>
            {current?.title || "Nada sonando"}
          </div>
          <div className="pip-artist">
            {loadingTrack ? "Cargando…" : current?.artist || "—"}
          </div>
        </div>

        <div className="pip-progress">
          <SeekBar
            variant="expanded"
            position={position}
            duration={dur}
            onSeek={seekTo}
            accent="#fff"
          />
        </div>

        <div className="pip-controls">
          <button className="pip-ctrl" onClick={prev} title="Anterior">
            <SkipBack size={20} fill="currentColor" />
          </button>
          <button className="pip-play" onClick={togglePlay} title="Play/Pausa">
            {isPlaying ? (
              <Pause size={22} fill="currentColor" />
            ) : (
              <Play size={22} fill="currentColor" />
            )}
          </button>
          <button className="pip-ctrl" onClick={next} title="Siguiente">
            <SkipForward size={20} fill="currentColor" />
          </button>
        </div>
      </div>
    </div>
  );
}
