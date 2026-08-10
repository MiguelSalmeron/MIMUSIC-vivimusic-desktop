import { useEffect, useState } from "react";
import {
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
  Volume1,
  Mic,
  Shuffle,
  Repeat,
  Repeat1,
  PictureInPicture2,
  Heart,
} from "lucide-react";
import { useStore } from "../lib/store";
import { useShallow } from "zustand/react/shallow";
import { fmt } from "./SongRow";
import { SeekBar } from "./SeekBar";
import { openPipWindow } from "../lib/window";
import { DEFAULT_COLORS, extractColors, type AlbumColors } from "../lib/colors";
import { usePlayerTheme } from "../hooks/usePlayerTheme";

export function PlayerBar() {
  const {
    current,
    isPlaying,
    position,
    duration,
    volume,
    loadingTrack,
    shuffle,
    repeat,
  } = useStore(
    useShallow((s) => ({
      current: s.current,
      isPlaying: s.isPlaying,
      position: s.position,
      duration: s.duration,
      volume: s.volume,
      loadingTrack: s.loadingTrack,
      shuffle: s.shuffle,
      repeat: s.repeat,
    }))
  );
  const togglePlay = useStore((s) => s.togglePlay);
  const next = useStore((s) => s.next);
  const prev = useStore((s) => s.prev);
  const seekTo = useStore((s) => s.seekTo);
  const setVolume = useStore((s) => s.setVolume);
  const toggleMute = useStore((s) => s.toggleMute);
  const toggleShuffle = useStore((s) => s.toggleShuffle);
  const cycleRepeat = useStore((s) => s.cycleRepeat);
  const expandPlayer = useStore((s) => s.expandPlayer);
  const openKaraoke = useStore((s) => s.openKaraoke);
  const toggleFavorite = useStore((s) => s.toggleFavorite);
  const isFav = useStore((s) =>
    current ? s.favorites.some((f) => f.id === current.id) : false
  );

  const [colors, setColors] = useState<AlbumColors>(DEFAULT_COLORS);
  const { themeClass } = usePlayerTheme();

  useEffect(() => {
    if (current?.thumbnail) {
      extractColors(current.thumbnail, setColors);
    } else {
      setColors(DEFAULT_COLORS);
    }
  }, [current?.thumbnail]);

  const dur = duration || current?.durationSecs || 0;
  const VolumeIcon = volume === 0 ? VolumeX : volume < 40 ? Volume1 : Volume2;

  const repeatTitle =
    repeat === "off"
      ? "Repetir: desactivado"
      : repeat === "all"
        ? "Repetir: toda la cola"
        : "Repetir: una canción";

  return (
    <footer
      className={`player ${themeClass}`}
      style={
        {
          "--player-accent": colors.accent,
          "--player-dominant": colors.dominant,
          "--player-secondary": colors.secondary,
        } as React.CSSProperties
      }
    >
      <div
        className="player-now"
        onClick={() => current && expandPlayer()}
        style={{ cursor: current ? "pointer" : "default" }}
      >
        {current && (
          <div className="player-thumb-wrap">
            <span className="player-thumb-crop">
              <img className="song-thumb" src={current.thumbnail} alt="" />
            </span>
            <div
              className="player-thumb-ring"
              style={{
                background: `conic-gradient(${colors.accent} ${(dur > 0 ? position / dur : 0) * 360}deg, transparent 0)`,
              }}
            />
          </div>
        )}
        <div className="song-info">
          <div className="song-title">{current ? current.title : "Nada sonando"}</div>
          <div className="song-artist">
            {loadingTrack ? "Cargando…" : current?.artist || ""}
          </div>
        </div>
        {current && (
          <button
            className={`icon-btn fav-btn ${isFav ? "fav-on" : ""}`}
            onClick={(e) => {
              e.stopPropagation();
              toggleFavorite(current);
            }}
            title={isFav ? "Quitar de favoritos" : "Añadir a favoritos"}
          >
            <Heart size={18} fill={isFav ? "currentColor" : "none"} />
          </button>
        )}
      </div>

      <div className="player-controls">
        <div className="control-buttons">
          <button
            className={`icon-btn mode-btn ${shuffle ? "on" : ""}`}
            onClick={toggleShuffle}
            title={shuffle ? "Aleatorio: activado" : "Aleatorio: desactivado"}
          >
            <Shuffle size={16} />
          </button>
          <button className="icon-btn" onClick={prev} title="Anterior">
            <SkipBack size={20} />
          </button>
          <button className="play-btn" onClick={togglePlay} title="Play/Pausa">
            {isPlaying ? (
              <Pause size={22} fill="currentColor" />
            ) : (
              <Play size={22} fill="currentColor" />
            )}
          </button>
          <button className="icon-btn" onClick={next} title="Siguiente">
            <SkipForward size={20} />
          </button>
          <button
            className={`icon-btn mode-btn ${repeat !== "off" ? "on" : ""}`}
            onClick={cycleRepeat}
            title={repeatTitle}
          >
            {repeat === "one" ? <Repeat1 size={16} /> : <Repeat size={16} />}
          </button>
        </div>
        <div className="progress-row">
          <span>{fmt(position)}</span>
          <SeekBar
            variant="bar"
            position={position}
            duration={dur}
            onSeek={seekTo}
            accent={colors.accent}
          />
          <span>{fmt(dur)}</span>
        </div>
      </div>

      <div className="player-right">
        <button
          className="icon-btn pip-trigger"
          onClick={openPipWindow}
          title="Mini player flotante"
        >
          <PictureInPicture2 size={16} />
        </button>
        <button
          className="karaoke-trigger"
          onClick={openKaraoke}
          title="Abrir Karaoke"
        >
          <Mic size={16} />
          <span>Karaoke</span>
        </button>
        <button
          className="icon-btn vol-mute-btn"
          onClick={toggleMute}
          title={volume === 0 ? "Activar sonido" : "Silenciar"}
        >
          <VolumeIcon size={18} color="var(--text-dim)" />
        </button>
        <input
          className="vol"
          type="range"
          min={0}
          max={100}
          value={volume}
          onChange={(e) => setVolume(Number(e.target.value))}
          style={{ accentColor: colors.accent }}
        />
      </div>
    </footer>
  );
}
