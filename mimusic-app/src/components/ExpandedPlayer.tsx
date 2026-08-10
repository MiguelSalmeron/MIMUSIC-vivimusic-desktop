import { useEffect, useState, useRef, useCallback } from "react";
import { listen } from "@tauri-apps/api/event";
import {
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Heart,
  ChevronDown,
  Volume2,
  VolumeX,
  Volume1,
  Mic,
  ListMusic,
  Shuffle,
  Repeat,
  Repeat1,
  X,
  Captions,
  ListPlus,
  Trash2,
  PictureInPicture2,
  Palette,
  Share2,
  Film,
  Sparkles,
  Music,
} from "lucide-react";
import { AnimatePresence, motion } from "framer-motion";
import { useStore } from "../lib/store";
import { useToastStore } from "../lib/toast";
import { useShallow } from "zustand/react/shallow";
import { api } from "../lib/api";
import { fmt } from "./SongRow";
import { SeekBar } from "./SeekBar";
import { AudioVisualizer } from "./AudioVisualizer";
import { DEFAULT_COLORS, extractColors, type AlbumColors } from "../lib/colors";
import { parseLrc, activeLrcIndex, type LrcLine } from "../lib/lrc";
import { openPipWindow } from "../lib/window";
import { usePlayerTheme } from "../hooks/usePlayerTheme";
import { PLAYER_THEME_LABELS, nextPlayerTheme } from "../lib/prefs";
import type { LyricsResult, SongMeta } from "../lib/types";

type SidePanel = "none" | "queue" | "lyrics";

const LYRICS_PROVIDERS = [
  { id: "auto", label: "Auto" },
  { id: "lrclib", label: "LRCLIB" },
  { id: "kugou", label: "KuGou" },
  { id: "paxsenix", label: "Paxsenix" },
  { id: "youlyplus", label: "YouLyPlus" },
  { id: "betterlyrics", label: "BetterLyrics" },
  { id: "netease", label: "NetEase" },
  { id: "simpmusic", label: "SimpMusic" },
];

function EqualizerBars() {
  return (
    <span className="eq-bars" aria-hidden>
      <span /><span /><span />
    </span>
  );
}

function QueueItem({
  song,
  i,
  isActive,
  isPlaying,
  onPlay,
  onPlayNext,
  onRemove,
  showRemove,
}: {
  song: SongMeta;
  i: number;
  isActive: boolean;
  isPlaying: boolean;
  onPlay: () => void;
  onPlayNext: () => void;
  onRemove: () => void;
  showRemove: boolean;
}) {
  return (
    <div
      className={`ep-queue-item ${isActive ? "active" : ""}`}
      onClick={onPlay}
    >
      <div className="ep-queue-pos">
        {isActive && isPlaying ? (
          <EqualizerBars />
        ) : (
          <span>{i + 1}</span>
        )}
      </div>
      <img src={song.thumbnail} alt="" className="ep-queue-thumb" />
      <div className="ep-queue-info">
        <span className="ep-queue-song-title">{song.title}</span>
        <span className="ep-queue-song-artist">{song.artist}</span>
      </div>
      <span className="ep-queue-dur">{fmt(song.durationSecs)}</span>
      <div className="ep-queue-actions" onClick={(e) => e.stopPropagation()}>
        {!isActive && (
          <button
            className="ep-queue-action"
            title="Reproducir a continuación"
            onClick={onPlayNext}
          >
            <ListPlus size={16} />
          </button>
        )}
        {showRemove && (
          <button
            className="ep-queue-action danger"
            title="Quitar de la cola"
            onClick={onRemove}
          >
            <Trash2 size={15} />
          </button>
        )}
      </div>
    </div>
  );
}

export function ExpandedPlayer() {
  const {
    current,
    isPlaying,
    position,
    duration,
    volume,
    isExpanded,
    loadingTrack,
    queue,
    index,
    shuffle,
    repeat,
    playingFrom,
  } = useStore(
    useShallow((s) => ({
      current: s.current,
      isPlaying: s.isPlaying,
      position: s.position,
      duration: s.duration,
      volume: s.volume,
      isExpanded: s.isExpanded,
      loadingTrack: s.loadingTrack,
      queue: s.queue,
      index: s.index,
      shuffle: s.shuffle,
      repeat: s.repeat,
      playingFrom: s.playingFrom,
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
  const collapsePlayer = useStore((s) => s.collapsePlayer);
  const toggleFavorite = useStore((s) => s.toggleFavorite);
  const playNext = useStore((s) => s.playNext);
  const moveToPlayNext = useStore((s) => s.moveToPlayNext);
  const removeFromQueue = useStore((s) => s.removeFromQueue);
  const isFav = useStore((s) =>
    current ? s.favorites.some((f) => f.id === current.id) : false
  );

  // dual palette for smooth crossfade of gradient
  const [colorsA, setColorsA] = useState<AlbumColors>(DEFAULT_COLORS);
  const [colorsB, setColorsB] = useState<AlbumColors>(DEFAULT_COLORS);
  const [useA, setUseA] = useState(true);
  const [artA, setArtA] = useState<string | null>(null);
  const [artB, setArtB] = useState<string | null>(null);
  const [artShowA, setArtShowA] = useState(true);
  const [sidePanel, setSidePanel] = useState<SidePanel>("none");

  type BgMode = "live-mesh" | "apple-music" | "live-light" | "live-canvas";
  const KNOWN_BG_MODES: BgMode[] = ["live-mesh", "apple-music", "live-light", "live-canvas"];
  const [bgMode, setBgMode] = useState<BgMode>(() => {
    const stored = localStorage.getItem("mimusic_bg_mode") as BgMode | null;
    return stored && (KNOWN_BG_MODES as string[]).includes(stored) ? stored : "live-mesh";
  });

  const cycleBgMode = () => {
    const nextIdx = (KNOWN_BG_MODES.indexOf(bgMode) + 1) % KNOWN_BG_MODES.length;
    const nextMode = KNOWN_BG_MODES[nextIdx];
    setBgMode(nextMode);
    localStorage.setItem("mimusic_bg_mode", nextMode);
  };

  const { theme, themeClass, cycleTheme } = usePlayerTheme();

  const pushToast = useToastStore((s) => s.push);

  const handleShare = () => {
    if (!current) return;
    const url = `https://music.youtube.com/watch?v=${current.id}`;
    navigator.clipboard.writeText(url);
    pushToast(`Enlace copiado: ${current.title} 🔗`);
  };

  // lyrics
  const [lyrics, setLyrics] = useState<LyricsResult | null>(null);
  const [parsedLrc, setParsedLrc] = useState<LrcLine[]>([]);
  const [lyricsLoading, setLyricsLoading] = useState(false);
  const [lyricsError, setLyricsError] = useState<string | null>(null);
  const [lyricsProvider, setLyricsProvider] = useState("auto");
  const [showProviderMenu, setShowProviderMenu] = useState(false);
  const [lyricsProgress, setLyricsProgress] = useState<string>("");
  const lyricsRef = useRef<HTMLDivElement>(null);

  const dur = duration || current?.durationSecs || 0;
  const activeColors = useA ? colorsA : colorsB;

  // Always have a visible cover URL even if dual-buffer state lags.
  const coverUrl =
    (artShowA ? artA || artB : artB || artA) || current?.thumbnail || null;

  // Crossfade cover + colors when the song thumbnail changes.
  // Critical: never leave both layers "off" — seed the active layer
  // immediately, only wait on extractColors for palette swap.
  useEffect(() => {
    const url = current?.thumbnail?.trim();
    if (!url) return;

    // First cover (or both buffers empty): paint active layer now.
    if (!artA && !artB) {
      setArtA(url);
      setArtShowA(true);
      extractColors(url, (c) => {
        setColorsA(c);
        setUseA(true);
      });
      return;
    }

    if (artShowA) {
      if (artA === url) return;
      // Incoming on B; keep A visible until colors ready, then swap.
      setArtB(url);
      extractColors(url, (c) => {
        setColorsB(c);
        setUseA(false);
        setArtShowA(false);
      });
    } else {
      if (artB === url) return;
      setArtA(url);
      extractColors(url, (c) => {
        setColorsA(c);
        setUseA(true);
        setArtShowA(true);
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current?.thumbnail]);

  // Fetch lyrics when song changes (only if lyrics panel may be used)
  const fetchLyrics = useCallback(() => {
    if (!current) {
      setLyrics(null);
      setParsedLrc([]);
      setLyricsError(null);
      return;
    }
    setLyricsLoading(true);
    setLyricsError(null);
    setLyrics(null);
    setParsedLrc([]);
    api
      .getLyrics(
        current.title,
        current.artist,
        current.durationSecs,
        lyricsProvider === "auto" ? undefined : lyricsProvider,
        current.id
      )
      .then((res) => {
        setLyrics(res);
        if (res.synced) {
          setParsedLrc(parseLrc(res.synced));
        }
      })
      .catch((err) => {
        console.error(err);
        setLyricsError("No se encontraron letras para este tema.");
      })
      .finally(() => setLyricsLoading(false));
  }, [current, lyricsProvider]);

  useEffect(() => {
    if (sidePanel === "lyrics") fetchLyrics();
  }, [sidePanel, fetchLyrics]);

  // Also prefetch when expanded + track changes and lyrics already open
  useEffect(() => {
    if (isExpanded && sidePanel === "lyrics") fetchLyrics();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current?.id]);

  // Listen to lyrics-progress events from the backend
  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let active = true;
    listen<{ tried: string[]; current: string; found: boolean }>("lyrics-progress", (e) => {
      if (!active) return;
      const p = e.payload;
      if (p.found) {
        setLyricsProgress("");
      } else if (!p.current) {
        setLyricsProgress("Sin resultados en ningún proveedor.");
      } else {
        const triedStr = p.tried.length > 0 ? ` probados: ${p.tried.join(", ")} ✗ → ` : "";
        setLyricsProgress(`${triedStr}${p.current} ⌛`);
      }
    }).then((fn) => {
      if (active) unlisten = fn;
      else fn();
    });
    return () => {
      active = false;
      if (unlisten) unlisten();
    };
  }, []);

  const activeLyric = activeLrcIndex(parsedLrc, position);

  // Scroll lyrics to active line
  useEffect(() => {
    if (sidePanel !== "lyrics" || activeLyric < 0 || !lyricsRef.current) return;
    const el = lyricsRef.current.querySelector(`.ep-lyric-line-${activeLyric}`);
    if (el) el.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [activeLyric, sidePanel]);

  // Close with Escape (panel first, then collapse)
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || !isExpanded) return;
      if (sidePanel !== "none") {
        setSidePanel("none");
      } else {
        collapsePlayer();
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [isExpanded, sidePanel, collapsePlayer]);

  // Reset panel when collapsing
  useEffect(() => {
    if (!isExpanded) setSidePanel("none");
  }, [isExpanded]);

  const openKaraoke = useStore((s) => s.openKaraoke);

  const togglePanel = (panel: SidePanel) => {
    setSidePanel((cur) => (cur === panel ? "none" : panel));
  };

  const VolumeIcon = volume === 0 ? VolumeX : volume < 40 ? Volume1 : Volume2;
  const headerLabel = loadingTrack
    ? "Cargando…"
    : playingFrom || "Reproduciendo ahora";

  const repeatTitle =
    repeat === "off"
      ? "Repetir: desactivado"
      : repeat === "all"
        ? "Repetir: toda la cola"
        : "Repetir: una canción";

  const nowPlaying = index >= 0 && index < queue.length ? queue[index] : null;
  const upNext = index >= 0 ? queue.slice(index + 1) : queue;
  const alreadyPlayed = index > 0 ? queue.slice(0, index) : [];

  const panelOpen = sidePanel !== "none";

  return (
    <AnimatePresence>
      {isExpanded && (
        <motion.div
          className={`expanded-player ${themeClass}`}
          style={
            {
              "--player-accent": activeColors.accent,
              "--player-dominant": activeColors.dominant,
              "--player-secondary": activeColors.secondary,
            } as React.CSSProperties
          }
          initial={{ y: "100%" }}
          animate={{ y: 0 }}
          exit={{ y: "100%" }}
          transition={{ type: "spring", damping: 28, stiffness: 300 }}
        >
          {/* Background Layer: full-cover (Apple Music / Live modes) */}
          <AnimatePresence mode="wait">
            {current?.id ? (
              <motion.div
                key={current.id}
                className="ep-bg-host"
                aria-hidden="true"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 1, ease: "easeInOut" }}
              >
                {bgMode === "live-mesh" ? (
                  <>
                    <div className="ep-live-layer ep-live-1" style={{ backgroundImage: `url(${coverUrl})` }} />
                    <div className="ep-live-layer ep-live-2" style={{ backgroundImage: `url(${coverUrl})` }} />
                    <div className="ep-live-layer ep-live-3" style={{ backgroundImage: `url(${coverUrl})` }} />
                    <div className="ep-fc-overlay" />
                  </>
                ) : bgMode === "apple-music" ? (
                  <>
                    <div className="ep-fc-base" style={{ backgroundImage: `url(${coverUrl})` }} />
                    <div className="ep-fc-sharp" style={{ backgroundImage: `url(${coverUrl})` }} />
                    <div className="ep-fc-overlay" />
                  </>
                ) : bgMode === "live-light" ? (
                  <>
                    <div className="ep-live-layer ep-live-light" style={{ backgroundImage: `url(${coverUrl})` }} />
                    <div className="ep-fc-overlay" />
                  </>
                ) : (
                  <>
                    <div className="ep-kenburns" style={{ backgroundImage: `url(${coverUrl})` }} />
                    <div className="ep-fc-overlay" />
                    {/* TODO: si el backend provee URL de video canvas (YouTube themed), reemplazar Ken Burns por <video loop muted autoPlay> */}
                  </>
                )}
              </motion.div>
            ) : (
              <div className="ep-fc-empty" aria-hidden="true" />
            )}
          </AnimatePresence>

          {/* Top bar */}
          <header className="ep-header">
            <button className="ep-collapse-btn" onClick={collapsePlayer} title="Minimizar">
              <ChevronDown size={28} />
            </button>
            <span className="ep-playing-from" title={headerLabel}>
              {headerLabel}
            </span>
            <div className="ep-header-actions">
              <button
                className="ep-theme-btn"
                onClick={cycleBgMode}
                title={`Fondo: ${
                  bgMode === "live-mesh"
                    ? "Live Mesh"
                    : bgMode === "apple-music"
                    ? "Apple Music"
                    : bgMode === "live-light"
                    ? "Live Light"
                    : "Live Canvas"
                }`}
              >
                {bgMode === "live-mesh" ? (
                  <Sparkles size={16} />
                ) : bgMode === "apple-music" ? (
                  <Music size={16} />
                ) : bgMode === "live-light" ? (
                  <Sparkles size={16} />
                ) : (
                  <Film size={16} />
                )}
                <span>
                  {bgMode === "live-mesh"
                    ? "Live Mesh"
                    : bgMode === "apple-music"
                    ? "Apple Music"
                    : bgMode === "live-light"
                    ? "Live Light"
                    : "Live Canvas"}
                </span>
              </button>
              <button
                className="ep-theme-btn"
                onClick={cycleTheme}
                title={`Tema: ${PLAYER_THEME_LABELS[theme]} (clic para ${
                  PLAYER_THEME_LABELS[nextPlayerTheme(theme)]
                })`}
              >
                <Palette size={16} />
                <span>{PLAYER_THEME_LABELS[theme]}</span>
              </button>
              <button
                className="ep-action-btn"
                onClick={openPipWindow}
                title="Mini player (ventana flotante)"
              >
                <PictureInPicture2 size={18} />
              </button>
              <button
                className={`ep-action-btn ${sidePanel === "lyrics" ? "active" : ""}`}
                onClick={() => togglePanel("lyrics")}
                title="Letras"
              >
                <Captions size={20} />
              </button>
              <button
                className={`ep-action-btn ${sidePanel === "queue" ? "active" : ""}`}
                onClick={() => togglePanel("queue")}
                title="Cola de reproducción"
              >
                <ListMusic size={22} />
              </button>
            </div>
          </header>

          {/* Body: main player + optional side drawer */}
          <div className={`ep-layout ${panelOpen ? "with-drawer" : ""}`}>
            <div className="ep-main">
              <div className="ep-body">

              {/* Song info + Badges + Favorite */}
              <div className="ep-info-row">
                <div className="ep-info">
                  <div className="ep-badges-row">
                    <span className="ep-badge quality">HI-RES AUDIO</span>
                    {parsedLrc.length > 0 && (
                      <span className="ep-badge lyrics">SYNCED LYRICS</span>
                    )}
                  </div>
                  <h2 className="ep-title" key={current?.id + "-t"}>
                    {current?.title || "Sin reproducción"}
                  </h2>
                  <p className="ep-artist" key={current?.id + "-a"}>
                    {current?.artist || ""}
                  </p>
                </div>
                {current && (
                  <button
                    className={`ep-fav-btn ${isFav ? "on" : ""}`}
                    onClick={() => toggleFavorite(current)}
                    title="Favorito"
                  >
                    <Heart size={24} fill={isFav ? "currentColor" : "none"} />
                  </button>
                )}
              </div>

              {/* Progress bar */}
              {(bgMode === "apple-music" || bgMode === "live-light") && (
                <AudioVisualizer
                  active={isPlaying && !!current}
                  accent={activeColors.accent}
                  secondary={activeColors.secondary}
                  bars={48}
                  className="ep-viz"
                />
              )}
              <div className="ep-progress">
                <SeekBar
                  variant="expanded"
                  position={position}
                  duration={dur}
                  onSeek={seekTo}
                  accent="#fff"
                />
                <div className="ep-times">
                  <span>{fmt(position)}</span>
                  <span>{fmt(dur)}</span>
                </div>
              </div>

              {/* Transport */}
              <div className="ep-controls">
                <button
                  className={`ep-ctrl-btn ep-mode-btn ${shuffle ? "on" : ""}`}
                  onClick={toggleShuffle}
                  title={shuffle ? "Aleatorio: activado" : "Aleatorio: desactivado"}
                >
                  <Shuffle size={20} />
                </button>
                <button className="ep-ctrl-btn" onClick={prev} title="Anterior">
                  <SkipBack size={26} fill="currentColor" />
                </button>
                <button className="ep-play-btn" onClick={togglePlay} title="Play/Pausa">
                  {isPlaying ? (
                    <Pause size={30} fill="currentColor" />
                  ) : (
                    <Play size={30} fill="currentColor" />
                  )}
                </button>
                <button className="ep-ctrl-btn" onClick={next} title="Siguiente">
                  <SkipForward size={26} fill="currentColor" />
                </button>
                <button
                  className={`ep-ctrl-btn ep-mode-btn ${repeat !== "off" ? "on" : ""}`}
                  onClick={cycleRepeat}
                  title={repeatTitle}
                >
                  {repeat === "one" ? <Repeat1 size={20} /> : <Repeat size={20} />}
                </button>
              </div>

              {/* Rich secondary tool bar */}
              <div className="ep-secondary-tools">
                <button
                  className="ep-tool-btn"
                  onClick={openKaraoke}
                  title="Modo Karaoke Sing"
                >
                  <Mic size={18} />
                  <span>Karaoke</span>
                </button>
                <button
                  className="ep-tool-btn"
                  onClick={handleShare}
                  title="Copiar enlace del tema"
                >
                  <Share2 size={17} />
                  <span>Compartir</span>
                </button>
                <button
                  className="ep-tool-btn"
                  onClick={() => {
                    if (current) {
                      pushToast(`Tema "${current.title}" añadido a guardados 🎵`);
                    }
                  }}
                  title="Añadir a playlist / guardados"
                >
                  <ListPlus size={18} />
                  <span>Guardar</span>
                </button>

                <div className="ep-volume">
                  <button
                    className="ep-vol-btn"
                    onClick={toggleMute}
                    title={volume === 0 ? "Activar sonido" : "Silenciar"}
                  >
                    <VolumeIcon size={18} />
                  </button>
                  <input
                    className="ep-vol-slider"
                    type="range"
                    min={0}
                    max={100}
                    value={volume}
                    onChange={(e) => setVolume(Number(e.target.value))}
                    style={{ accentColor: activeColors.accent }}
                  />
                  <span className="ep-vol-badge">{volume}%</span>
                </div>
              </div>
            </div>
          </div>

            {/* Side drawer: queue or lyrics */}
            <AnimatePresence>
              {sidePanel === "queue" && (
                <motion.aside
                  className="ep-drawer"
                  initial={{ x: "100%", opacity: 0 }}
                  animate={{ x: 0, opacity: 1 }}
                  exit={{ x: "100%", opacity: 0 }}
                  transition={{ type: "spring", damping: 30, stiffness: 320 }}
                >
                  <div className="ep-drawer-head">
                    <div>
                      <h3 className="ep-queue-title">Cola</h3>
                      <p className="ep-queue-source">{playingFrom}</p>
                    </div>
                    <button
                      className="ep-action-btn"
                      onClick={() => setSidePanel("none")}
                      title="Cerrar"
                    >
                      <X size={20} />
                    </button>
                  </div>

                  <div className="ep-queue-list">
                    {queue.length === 0 && (
                      <p className="ep-queue-empty">La cola está vacía.</p>
                    )}

                    {nowPlaying && (
                      <>
                        <div className="ep-queue-section">Reproduciendo</div>
                        <QueueItem
                          song={nowPlaying}
                          i={index}
                          isActive
                          isPlaying={isPlaying}
                          onPlay={() => useStore.getState().playAt(index)}
                          onPlayNext={() => {}}
                          onRemove={() => removeFromQueue(index)}
                          showRemove={queue.length > 1}
                        />
                      </>
                    )}

                    {upNext.length > 0 && (
                      <>
                        <div className="ep-queue-section">A continuación</div>
                        {upNext.map((song, offset) => {
                          const qi = index + 1 + offset;
                          return (
                            <QueueItem
                              key={`${song.id}-${qi}`}
                              song={song}
                              i={qi}
                              isActive={false}
                              isPlaying={false}
                              onPlay={() => useStore.getState().playAt(qi)}
                              onPlayNext={() => moveToPlayNext(qi)}
                              onRemove={() => removeFromQueue(qi)}
                              showRemove
                            />
                          );
                        })}
                      </>
                    )}

                    {alreadyPlayed.length > 0 && (
                      <>
                        <div className="ep-queue-section">Ya reproducidas</div>
                        {alreadyPlayed.map((song, qi) => (
                          <QueueItem
                            key={`${song.id}-past-${qi}`}
                            song={song}
                            i={qi}
                            isActive={false}
                            isPlaying={false}
                            onPlay={() => useStore.getState().playAt(qi)}
                            onPlayNext={() => playNext(song)}
                            onRemove={() => removeFromQueue(qi)}
                            showRemove
                          />
                        ))}
                      </>
                    )}
                  </div>
                </motion.aside>
              )}

              {sidePanel === "lyrics" && (
                <motion.aside
                  className="ep-drawer ep-drawer-lyrics"
                  initial={{ x: "100%", opacity: 0 }}
                  animate={{ x: 0, opacity: 1 }}
                  exit={{ x: "100%", opacity: 0 }}
                  transition={{ type: "spring", damping: 30, stiffness: 320 }}
                >
                  <div className="ep-drawer-head">
                    <div>
                      <h3 className="ep-queue-title">Letras</h3>
                      <div className="ep-lyrics-provider-wrap">
                        <button
                          className="ep-lyrics-provider-btn"
                          onClick={() => setShowProviderMenu(!showProviderMenu)}
                        >
                          <span>{lyrics?.provider || lyricsProvider.toUpperCase()}</span>
                          <ChevronDown size={14} />
                        </button>
                        {showProviderMenu && (
                          <div className="ep-lyrics-provider-menu">
                            {LYRICS_PROVIDERS.map((p) => (
                              <button
                                key={p.id}
                                className={`provider-option ${lyricsProvider === p.id ? "active" : ""}`}
                                onClick={() => {
                                  setLyricsProvider(p.id);
                                  setShowProviderMenu(false);
                                }}
                              >
                                {p.label}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                    <button
                      className="ep-action-btn"
                      onClick={() => setSidePanel("none")}
                      title="Cerrar"
                    >
                      <X size={20} />
                    </button>
                  </div>

                  <div className="ep-lyrics" ref={lyricsRef}>
                    {!current && (
                      <p className="ep-queue-empty">Reproducí un tema para ver las letras.</p>
                    )}
                    {current && lyricsLoading && (
                      <div className="ep-lyrics-loading">
                        <div className="spinner" />
                        <p>Buscando letras…</p>
                        {lyricsProgress && (
                          <p className="lyrics-progress-text">{lyricsProgress}</p>
                        )}
                      </div>
                    )}
                    {current && !lyricsLoading && lyricsError && (
                      <div className="ep-lyrics-empty">
                        <p>{lyricsError}</p>
                        <button className="ep-lyrics-retry" onClick={fetchLyrics}>
                          Reintentar
                        </button>
                        <button className="ep-lyrics-retry ghost" onClick={openKaraoke}>
                          Abrir Karaoke
                        </button>
                      </div>
                    )}
                    {current && !lyricsLoading && !lyricsError && parsedLrc.length > 0 && (
                      <div className="ep-lyrics-list">
                        <div className="ep-lyrics-pad" />
                        {parsedLrc.map((line, i) => (
                          <p
                            key={`${line.time}-${i}`}
                            className={`ep-lyric-line ep-lyric-line-${i} ${
                              i === activeLyric ? "active" : i < activeLyric ? "past" : ""
                            }`}
                            onClick={() => seekTo(line.time)}
                          >
                            {line.text || "♪"}
                          </p>
                        ))}
                        <div className="ep-lyrics-pad" />
                      </div>
                    )}
                    {current &&
                      !lyricsLoading &&
                      !lyricsError &&
                      parsedLrc.length === 0 &&
                      lyrics?.plain && (
                        <div className="ep-lyrics-plain">
                          {lyrics.plain.split("\n").map((line, i) => (
                            <p key={i}>{line || "\u00A0"}</p>
                          ))}
                        </div>
                      )}
                    {current &&
                      !lyricsLoading &&
                      !lyricsError &&
                      parsedLrc.length === 0 &&
                      !lyrics?.plain && (
                        <div className="ep-lyrics-empty">
                          <p>Sin letras disponibles.</p>
                          <button className="ep-lyrics-retry" onClick={fetchLyrics}>
                            Reintentar
                          </button>
                        </div>
                      )}
                  </div>
                </motion.aside>
              )}
            </AnimatePresence>
          </div>

        </motion.div>
      )}
    </AnimatePresence>
  );
}
