import { useEffect, useState, useRef, useCallback } from "react";
import { listen } from "@tauri-apps/api/event";
import { useStore } from "../lib/store";
import { api } from "../lib/api";
import {
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Volume2,
  ArrowLeft,
  ChevronDown,
} from "lucide-react";
import { SeekBar } from "../components/SeekBar";
import { fmt } from "../components/SongRow";
import { DEFAULT_COLORS, extractColors, type AlbumColors } from "../lib/colors";
import { usePlayerTheme } from "../hooks/usePlayerTheme";
import type { LyricsResult } from "../lib/types";

/* ── LRC types ── */
interface WordSpan {
  time: number;
  text: string;
}

interface LrcLine {
  time: number;
  text: string;
  words?: WordSpan[]; // word-level timestamps (Apple Music style)
}

/* ── LRC Parser (supports both line-level and word-level timestamps) ── */
function parseLrc(lrcText: string): LrcLine[] {
  const lines = lrcText.split("\n");
  const result: LrcLine[] = [];
  const lineTimeRegex = /\[(\d+):(\d+)(?:\.(\d+))?\]/g;
  // Word-level: <00:12.34> Hello or similar inline tags
  const wordTimeRegex = /<(\d+):(\d+)(?:\.(\d+))?>/g;

  for (let line of lines) {
    line = line.trim();
    if (!line) continue;

    lineTimeRegex.lastIndex = 0;
    const lineMatches: { time: number; raw: string }[] = [];
    let match;
    while ((match = lineTimeRegex.exec(line)) !== null) {
      const minutes = parseInt(match[1], 10);
      const seconds = parseInt(match[2], 10);
      const ms = match[3] ? parseInt(match[3].padEnd(3, "0").slice(0, 3), 10) : 0;
      lineMatches.push({ time: minutes * 60 + seconds + ms / 1000, raw: match[0] });
    }

    if (lineMatches.length === 0) continue;

    // Strip line timestamps to get remaining text
    let remaining = line;
    for (const m of lineMatches) {
      remaining = remaining.replace(m.raw, "");
    }
    remaining = remaining.trim();

    // Check for word-level timestamps
    wordTimeRegex.lastIndex = 0;
    const wordMatches: { time: number; raw: string; index: number }[] = [];
    while ((match = wordTimeRegex.exec(remaining)) !== null) {
      const minutes = parseInt(match[1], 10);
      const seconds = parseInt(match[2], 10);
      const ms = match[3] ? parseInt(match[3].padEnd(3, "0").slice(0, 3), 10) : 0;
      wordMatches.push({
        time: minutes * 60 + seconds + ms / 1000,
        raw: match[0],
        index: match.index,
      });
    }

    let words: WordSpan[] | undefined;
    let plainText = remaining;

    if (wordMatches.length > 0) {
      words = [];
      // Extract text between word timestamps
      let cleanText = remaining;
      for (const wm of wordMatches) {
        cleanText = cleanText.replace(wm.raw, "");
      }
      // Split by whitespace and assign times
      const textParts = cleanText.trim().split(/\s+/);
      for (let i = 0; i < textParts.length; i++) {
        const wTime = wordMatches[i]?.time ?? wordMatches[wordMatches.length - 1]?.time ?? lineMatches[0].time;
        words.push({ time: wTime, text: textParts[i] });
      }
      plainText = textParts.join(" ");
    }

    for (const lm of lineMatches) {
      result.push({ time: lm.time, text: plainText, words });
    }
  }

  return result.sort((a, b) => a.time - b.time);
}

/* ── Provider options ── */
const PROVIDERS = [
  { id: "auto", label: "Auto" },
  { id: "lrclib", label: "LRCLIB" },
  { id: "youlyplus", label: "YouLyPlus" },
  { id: "betterlyrics", label: "BetterLyrics" },
  { id: "netease", label: "NetEase" },
  { id: "simpmusic", label: "SimpMusic" },
];

/* ── Component ── */
export function KaraokeView() {
  const current = useStore((s) => s.current);
  const position = useStore((s) => s.position);
  const duration = useStore((s) => s.duration);
  const isPlaying = useStore((s) => s.isPlaying);
  const volume = useStore((s) => s.volume);
  const togglePlay = useStore((s) => s.togglePlay);
  const next = useStore((s) => s.next);
  const prev = useStore((s) => s.prev);
  const seekTo = useStore((s) => s.seekTo);
  const setVolume = useStore((s) => s.setVolume);

  const [colors, setColors] = useState<AlbumColors>(DEFAULT_COLORS);
  const { themeClass } = usePlayerTheme();

  useEffect(() => {
    if (current?.thumbnail) extractColors(current.thumbnail, setColors);
    else setColors(DEFAULT_COLORS);
  }, [current?.thumbnail]);

  const dur = duration || current?.durationSecs || 0;

  const [lyrics, setLyrics] = useState<LyricsResult | null>(null);
  const [parsedLrc, setParsedLrc] = useState<LrcLine[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [provider, setProvider] = useState("auto");
  const [showProviders, setShowProviders] = useState(false);
  const [progress, setProgress] = useState<string>("");

  const containerRef = useRef<HTMLDivElement>(null);
  const controlsTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [showControls, setShowControls] = useState(true);

  // Fetch lyrics when song or provider changes
  const fetchLyrics = useCallback(() => {
    if (!current) {
      setLyrics(null);
      setParsedLrc([]);
      return;
    }

    setLoading(true);
    setError(null);
    setLyrics(null);
    setParsedLrc([]);

    api
      .getLyrics(current.title, current.artist, current.durationSecs, provider === "auto" ? undefined : provider, current.id)
      .then((res) => {
        setLyrics(res);
        if (res.synced) {
          setParsedLrc(parseLrc(res.synced));
        }
      })
      .catch((err) => {
        console.error(err);
        setError("No se encontraron letras para este tema.");
      })
      .finally(() => {
        setLoading(false);
      });
  }, [current, provider]);

  useEffect(() => {
    fetchLyrics();
  }, [fetchLyrics]);

  // Listen to lyrics-progress events from the backend
  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let active = true;
    listen<{ tried: string[]; current: string; found: boolean }>("lyrics-progress", (e) => {
      if (!active) return;
      const p = e.payload;
      if (p.found) {
        setProgress("");
      } else if (!p.current) {
        setProgress("Sin resultados en ningún proveedor.");
      } else {
        const triedStr = p.tried.length > 0 ? ` probados: ${p.tried.join(", ")} ✗ → ` : "";
        setProgress(`${triedStr}${p.current} ⌛`);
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

  // Find active line index
  const activeIndex = parsedLrc.findIndex((line, i) => {
    const nextLine = parsedLrc[i + 1];
    return position >= line.time && (!nextLine || position < nextLine.time);
  });

  // Scroll to active line
  useEffect(() => {
    if (activeIndex !== -1 && containerRef.current) {
      const activeEl = containerRef.current.querySelector(`.lyric-line-${activeIndex}`);
      if (activeEl) {
        activeEl.scrollIntoView({ behavior: "smooth", block: "center" });
      }
    }
  }, [activeIndex]);

  // Auto-hide controls
  const handleMouseMove = () => {
    setShowControls(true);
    if (controlsTimeoutRef.current) clearTimeout(controlsTimeoutRef.current);
    controlsTimeoutRef.current = setTimeout(() => setShowControls(false), 3000);
  };

  useEffect(() => {
    return () => {
      if (controlsTimeoutRef.current) clearTimeout(controlsTimeoutRef.current);
    };
  }, []);

  // Close karaoke overlay (in-app). No separate OS window is used anymore.
  const closeKaraoke = useStore((s) => s.closeKaraoke);

  // Word-level rendering for active line
  const renderLine = (line: LrcLine, i: number) => {
    const isActive = i === activeIndex;
    const isPast = i < activeIndex;

    if (isActive && line.words && line.words.length > 0) {
      // Apple Music style: word-by-word highlight
      return (
        <div key={i} className={`lyric-line lyric-line-${i} active word-sync`}>
          {line.words.map((word, wi) => {
            const nextWord = line.words![wi + 1];
            const wordActive = position >= word.time && (!nextWord || position < nextWord.time);
            const wordPast = position >= (nextWord?.time ?? Infinity);
            return (
              <span
                key={wi}
                className={`lyric-word ${wordActive ? "word-active" : ""} ${
                  wordPast || position >= word.time ? "word-past" : ""
                }`}
              >
                {word.text}{" "}
              </span>
            );
          })}
        </div>
      );
    }

    return (
      <div
        key={i}
        className={`lyric-line lyric-line-${i} ${isActive ? "active" : ""} ${isPast ? "past" : ""}`}
      >
        {line.text || "•••"}
      </div>
    );
  };

  return (
    <div
      className={`karaoke-container ${themeClass}`}
      onMouseMove={handleMouseMove}
      style={
        {
          "--player-accent": colors.accent,
          "--player-dominant": colors.dominant,
          "--player-secondary": colors.secondary,
        } as React.CSSProperties
      }
    >
      {/* Background */}
      {current && (
        <div className="karaoke-bg" style={{ backgroundImage: `url(${current.thumbnail})` }} />
      )}
      <div className="karaoke-overlay" />

      {/* Header with Back Button */}
      <header className={`karaoke-header ${showControls ? "visible" : ""}`}>
        <button className="karaoke-back-btn" onClick={closeKaraoke} title="Cerrar Karaoke">
          <ArrowLeft size={22} />
        </button>

        <div className="karaoke-header-center">
          {current ? (
            <>
              <span className="karaoke-mini-cover">
                <img src={current.thumbnail} alt="" className="mini-cover" />
              </span>
              <div className="info">
                <h2>{current.title}</h2>
                <p>{current.artist}</p>
              </div>
            </>
          ) : (
            <h2>MIMUSIC Karaoke</h2>
          )}
        </div>

        {/* Provider selector */}
        <div className="karaoke-provider-wrap">
          <button
            className="karaoke-provider-btn"
            onClick={() => setShowProviders(!showProviders)}
            title="Proveedor de letras"
          >
            <span className="provider-label">{lyrics?.provider || provider.toUpperCase()}</span>
            <ChevronDown size={14} />
          </button>
          {showProviders && (
            <div className="karaoke-provider-menu">
              {PROVIDERS.map((p) => (
                <button
                  key={p.id}
                  className={`provider-option ${provider === p.id ? "active" : ""}`}
                  onClick={() => {
                    setProvider(p.id);
                    setShowProviders(false);
                  }}
                >
                  {p.label}
                </button>
              ))}
            </div>
          )}
        </div>
      </header>

      {/* Lyrics Area */}
      <main className="lyrics-scroller" ref={containerRef}>
        {loading && (
          <div className="karaoke-status">
            <div className="spinner"></div>
            <p>Buscando letras...</p>
            {progress && <p className="lyrics-progress-text">{progress}</p>}
          </div>
        )}

        {error && !loading && (
          <div className="karaoke-status">
            <p className="error-text">{error}</p>
            {lyrics?.plain && (
              <button className="plain-fallback-btn" onClick={() => setError(null)}>
                Ver letra estática
              </button>
            )}
          </div>
        )}

        {!loading && !error && (
          <>
            {parsedLrc.length > 0 ? (
              <div className="lyrics-list">
                <div className="lyrics-pad" />
                {parsedLrc.map((line, i) => renderLine(line, i))}
                <div className="lyrics-pad" />
              </div>
            ) : lyrics?.plain ? (
              <div className="plain-lyrics-container">
                {lyrics.plain.split("\n").map((line, i) => (
                  <p key={i} className="plain-line">
                    {line || <br />}
                  </p>
                ))}
              </div>
            ) : (
              !current && (
                <div className="karaoke-status">
                  <p>No hay ninguna canción reproduciéndose.</p>
                </div>
              )
            )}
          </>
        )}
      </main>

      {/* Controls */}
      <footer className={`karaoke-controls ${showControls ? "visible" : ""}`}>
        <div className="karaoke-seek">
          <span className="karaoke-time">{fmt(position)}</span>
          <SeekBar
            variant="expanded"
            position={position}
            duration={dur}
            onSeek={seekTo}
            accent="#fff"
          />
          <span className="karaoke-time">{fmt(dur)}</span>
        </div>

        <div className="karaoke-controls-row">
          <div className="karaoke-row-side" />

          <div className="controls-left">
            <button className="control-btn" onClick={prev} title="Anterior">
              <SkipBack size={20} />
            </button>
            <button className="play-btn-large" onClick={togglePlay} title="Play/Pausa">
              {isPlaying ? <Pause size={24} fill="currentColor" /> : <Play size={24} fill="currentColor" />}
            </button>
            <button className="control-btn" onClick={next} title="Siguiente">
              <SkipForward size={20} />
            </button>
          </div>

          <div className="controls-right">
            <Volume2 size={18} color="rgba(255,255,255,0.6)" />
            <input
              className="vol-slider"
              type="range"
              min={0}
              max={100}
              value={volume}
              onChange={(e) => setVolume(Number(e.target.value))}
            />
          </div>
        </div>
      </footer>
    </div>
  );
}
