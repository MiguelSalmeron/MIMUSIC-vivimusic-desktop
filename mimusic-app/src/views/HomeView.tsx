import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  Heart,
  Clock,
  Search,
  Play,
  ChevronRight,
  ListMusic,
  Radio,
} from "lucide-react";
import { api } from "../lib/api";
import { useStore } from "../lib/store";
import { SongRow } from "../components/SongRow";
import { EmptyState } from "../components/EmptyState";
import { PlaylistThumb } from "../components/PlaylistThumb";
import type { Playlist, SongMeta, YtmusicPlaylist } from "../lib/types";
import { ytmusicDisplayCount } from "../lib/types";

function greeting(): string {
  const h = new Date().getHours();
  if (h < 12) return "Buenos días";
  if (h < 19) return "Buenas tardes";
  return "Buenas noches";
}

function TrackCard({
  song,
  queue,
  source,
}: {
  song: SongMeta;
  queue: SongMeta[];
  source: string;
}) {
  const playSong = useStore((s) => s.playSong);
  return (
    <button
      type="button"
      className="track-card"
      onClick={() => playSong(song, queue, source)}
      title={`${song.title} — ${song.artist}`}
    >
      <div className="track-card-art">
        {song.thumbnail ? (
          <img src={song.thumbnail} alt="" loading="lazy" />
        ) : (
          <div className="track-card-placeholder" />
        )}
        <span className="track-card-play" aria-hidden>
          <Play size={22} fill="currentColor" />
        </span>
      </div>
      <span className="track-card-title">{song.title}</span>
      <span className="track-card-artist">{song.artist}</span>
    </button>
  );
}

function PlaylistCard({
  title,
  thumbnail,
  fallbackThumbs,
  count,
  kind,
  onOpen,
  onPlay,
}: {
  title: string;
  thumbnail: string;
  fallbackThumbs?: string[];
  count: number | null;
  kind: "local" | "ytmusic";
  onOpen: () => void;
  onPlay?: () => void;
}) {
  return (
    <article
      className="playlist-card home-playlist-card"
      onClick={onOpen}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === "Enter") onOpen();
      }}
    >
      <PlaylistThumb
        className="playlist-card-thumb"
        thumbnail={thumbnail}
        fallbackThumbs={fallbackThumbs}
        alt={title}
      >
        <span className={`source-badge ${kind === "ytmusic" ? "yt" : "local"}`}>
          {kind === "ytmusic" ? (
            <>
              <Radio size={10} /> YT Music
            </>
          ) : (
            <>
              <ListMusic size={10} /> Local
            </>
          )}
        </span>
        {onPlay && (
          <button
            type="button"
            className="home-playlist-play"
            title="Reproducir"
            onClick={(e) => {
              e.stopPropagation();
              onPlay();
            }}
          >
            <Play size={18} fill="currentColor" />
          </button>
        )}
      </PlaylistThumb>
      <div className="playlist-card-body">
        <h3 title={title}>{title}</h3>
        {count != null && (
          <span className="muted small">
            {count} {count === 1 ? "canción" : "canciones"}
          </span>
        )}
      </div>
    </article>
  );
}

export function HomeView() {
  const navigate = useNavigate();
  const favorites = useStore((s) => s.favorites);
  const current = useStore((s) => s.current);
  const ytmusic = useStore((s) => s.ytmusic);
  const ytPlaylists = useStore((s) => s.ytmusicPlaylists);
  const syncYtmusicIfStale = useStore((s) => s.syncYtmusicIfStale);
  const playSong = useStore((s) => s.playSong);

  const [history, setHistory] = useState<SongMeta[]>([]);
  const [localPlaylists, setLocalPlaylists] = useState<Playlist[]>([]);
  const [query, setQuery] = useState("");

  const signedIn = ytmusic?.signed_in ?? false;

  useEffect(() => {
    api.listHistory().then(setHistory).catch(() => {});
  }, [current?.id]);

  useEffect(() => {
    api.listPlaylists().then(setLocalPlaylists).catch(() => {});
  }, []);

  // Freshness check when landing on Home (stale ≥ 5 min).
  useEffect(() => {
    if (signedIn) {
      syncYtmusicIfStale().catch(console.error);
    }
  }, [signedIn, syncYtmusicIfStale]);

  const recent = history.slice(0, 12);
  const favPreview = favorites.slice(0, 6);
  const ytPreview = ytPlaylists.slice(0, 8);
  const localPreview = localPlaylists.slice(0, 8);

  const goSearch = () => {
    const q = query.trim();
    navigate(q ? `/search?q=${encodeURIComponent(q)}` : "/search");
  };

  const openYt = (p: YtmusicPlaylist) => {
    navigate("/playlists", {
      state: { openPlaylist: { kind: "ytmusic", id: p.id } },
    });
  };

  const openLocal = (p: Playlist) => {
    navigate("/playlists", {
      state: { openPlaylist: { kind: "local", id: p.id } },
    });
  };

  const playYtFirst = async (p: YtmusicPlaylist) => {
    try {
      const items = await api.ytmusicCachedItems(p.id);
      if (items.length === 0) {
        openYt(p);
        return;
      }
      const songs: SongMeta[] = items.map((it) => ({
        id: it.video_id,
        title: it.title,
        artist: it.artist,
        durationSecs: it.duration_secs,
        thumbnail: it.thumbnail,
      }));
      await playSong(songs[0], songs, p.title);
    } catch (e) {
      console.error("play yt playlist", e);
      openYt(p);
    }
  };

  const playLocalFirst = async (p: Playlist) => {
    try {
      const songs = await api.listPlaylistSongs(p.id);
      if (songs.length === 0) {
        openLocal(p);
        return;
      }
      await playSong(songs[0], songs, p.name);
    } catch (e) {
      console.error("play local playlist", e);
      openLocal(p);
    }
  };

  const hasAnyContent =
    recent.length > 0 ||
    favPreview.length > 0 ||
    ytPreview.length > 0 ||
    localPreview.length > 0;

  return (
    <div className="main home">
      <header className="home-hero">
        <p className="home-greeting">{greeting()}</p>
        <h1>Escuchar</h1>
        <div className="home-search search-bar">
          <Search size={18} className="home-search-icon" aria-hidden />
          <input
            placeholder="Buscar canciones, artistas…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && goSearch()}
            aria-label="Buscar música"
          />
          <button type="button" className="btn" onClick={goSearch}>
            Buscar
          </button>
        </div>
      </header>

      {!hasAnyContent ? (
        <EmptyState
          icon={<Search size={36} strokeWidth={1.5} />}
          title="Empezá a escuchar"
          description={
            signedIn
              ? "Tu biblioteca de YouTube Music se está cargando en segundo plano. Mientras tanto podés buscar o crear playlists locales."
              : "Buscá una canción para armar tu historial y favoritos. Conectá YouTube Music en Cuenta para ver tus playlists."
          }
          actionLabel="Buscar música"
          actionTo="/search"
        />
      ) : (
        <>
          {signedIn && ytPreview.length > 0 && (
            <section className="home-section">
              <div className="section-head">
                <div className="section-title">
                  <Radio size={18} />
                  <h2>Tus playlists de YT Music</h2>
                </div>
                <Link to="/playlists" className="section-link">
                  Ver todo <ChevronRight size={16} />
                </Link>
              </div>
              <div className="playlists-grid home-playlists-grid">
                {ytPreview.map((p) => (
                  <PlaylistCard
                    key={p.id}
                    title={p.title}
                    thumbnail={p.thumbnail}
                    fallbackThumbs={p.fallback_thumbs}
                    count={ytmusicDisplayCount(p)}
                    kind="ytmusic"
                    onOpen={() => openYt(p)}
                    onPlay={() => playYtFirst(p)}
                  />
                ))}
              </div>
            </section>
          )}

          {localPreview.length > 0 && (
            <section className="home-section">
              <div className="section-head">
                <div className="section-title">
                  <ListMusic size={18} />
                  <h2>Tus playlists locales</h2>
                </div>
                <Link to="/playlists" className="section-link">
                  Ver todo <ChevronRight size={16} />
                </Link>
              </div>
              <div className="playlists-grid home-playlists-grid">
                {localPreview.map((p) => (
                  <PlaylistCard
                    key={p.id}
                    title={p.name}
                    thumbnail=""
                    count={null}
                    kind="local"
                    onOpen={() => openLocal(p)}
                    onPlay={() => playLocalFirst(p)}
                  />
                ))}
              </div>
            </section>
          )}

          {recent.length > 0 && (
            <section className="home-section">
              <div className="section-head">
                <div className="section-title">
                  <Clock size={18} />
                  <h2>Recientes</h2>
                </div>
                <Link to="/history" className="section-link">
                  Ver todo <ChevronRight size={16} />
                </Link>
              </div>
              <div className="track-shelf">
                {recent.map((s) => (
                  <TrackCard key={s.id} song={s} queue={recent} source="Recientes" />
                ))}
              </div>
            </section>
          )}

          {favPreview.length > 0 && (
            <section className="home-section">
              <div className="section-head">
                <div className="section-title">
                  <Heart size={18} />
                  <h2>Favoritos</h2>
                </div>
                <Link to="/favorites" className="section-link">
                  Ver todo <ChevronRight size={16} />
                </Link>
              </div>
              <div className="song-list">
                {favPreview.map((s) => (
                  <SongRow key={s.id} song={s} queue={favorites} source="Favoritos" />
                ))}
              </div>
            </section>
          )}

          {signedIn && ytPreview.length === 0 && (
            <p className="muted small home-hint">
              No hay playlists de YouTube Music en caché todavía. Se sincronizan
              en segundo plano.
            </p>
          )}
        </>
      )}
    </div>
  );
}
