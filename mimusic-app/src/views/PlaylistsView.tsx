import { useEffect, useState, useCallback } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { api } from "../lib/api";
import { useStore } from "../lib/store";
import { SongRow } from "../components/SongRow";
import { PlaylistThumb } from "../components/PlaylistThumb";
import {
  ListMusic,
  Radio,
  Plus,
  RefreshCw,
  Loader2,
  AlertCircle,
  Play,
  ExternalLink,
} from "lucide-react";
import type { Playlist, SongMeta, YtmusicPlaylist, YtmusicPlaylistItem } from "../lib/types";
import { ytmusicDisplayCount } from "../lib/types";

// ── Modelo unificado ──
// Una playlist puede venir de SQLite (local) o de YouTube Music (remota).
// Ambas se muestran en secciones separadas (nunca se ocultan entre sí).
type PlaylistKind = "local" | "ytmusic";

interface UnifiedPlaylist {
  kind: PlaylistKind;
  key: string;
  title: string;
  thumbnail: string;
  fallbackThumbs: string[];
  count: number | null;
  raw: Playlist | YtmusicPlaylist;
}

interface OpenPlaylistState {
  kind: PlaylistKind;
  id: string | number;
}

function mapLocal(p: Playlist): UnifiedPlaylist {
  return {
    kind: "local",
    key: `local:${p.id}`,
    title: p.name,
    thumbnail: "",
    fallbackThumbs: [],
    count: null,
    raw: p,
  };
}

function mapYtmusic(p: YtmusicPlaylist): UnifiedPlaylist {
  return {
    kind: "ytmusic",
    key: `yt:${p.id}`,
    title: p.title,
    thumbnail: p.thumbnail,
    fallbackThumbs: p.fallback_thumbs ?? [],
    count: ytmusicDisplayCount(p),
    raw: p,
  };
}

function itemToSong(it: YtmusicPlaylistItem): SongMeta {
  return {
    id: it.video_id,
    title: it.title,
    artist: it.artist,
    durationSecs: it.duration_secs,
    thumbnail: it.thumbnail,
  };
}

function PlaylistGrid({
  items,
  onOpen,
}: {
  items: UnifiedPlaylist[];
  onOpen: (p: UnifiedPlaylist) => void;
}) {
  return (
    <div className="playlists-grid">
      {items.map((p) => (
        <article
          key={p.key}
          className="playlist-card"
          onClick={() => onOpen(p)}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === "Enter") onOpen(p);
          }}
        >
          <PlaylistThumb
            className="playlist-card-thumb"
            thumbnail={p.thumbnail}
            fallbackThumbs={p.fallbackThumbs}
            alt={p.title}
          >
            <span
              className={`source-badge ${p.kind === "ytmusic" ? "yt" : "local"}`}
            >
              {p.kind === "ytmusic" ? (
                <>
                  <Radio size={10} /> YT Music
                </>
              ) : (
                <>
                  <ListMusic size={10} /> Local
                </>
              )}
            </span>
          </PlaylistThumb>
          <div className="playlist-card-body">
            <h3 title={p.title}>{p.title}</h3>
            {p.count != null && (
              <span className="muted small">
                {p.count} {p.count === 1 ? "canción" : "canciones"}
              </span>
            )}
          </div>
          {p.kind === "ytmusic" && (
            <a
              className="playlist-card-link"
              href={`https://music.youtube.com/playlist?list=${(p.raw as YtmusicPlaylist).id}`}
              target="_blank"
              rel="noreferrer"
              onClick={(e) => e.stopPropagation()}
              title="Abrir en YouTube Music"
            >
              <ExternalLink size={12} />
            </a>
          )}
        </article>
      ))}
    </div>
  );
}

export function PlaylistsView() {
  const location = useLocation();
  const navigate = useNavigate();

  const ytmusic = useStore((s) => s.ytmusic);
  const ytPlaylists = useStore((s) => s.ytmusicPlaylists);
  const ytSyncing = useStore((s) => s.ytmusicPlaylistsSyncing || s.ytmusicIsSyncing);
  const ytSyncError = useStore((s) => s.ytmusicSyncError);
  const refreshYtmusic = useStore((s) => s.refreshYtmusic);
  const refreshYtPlaylists = useStore((s) => s.refreshYtmusicPlaylists);
  const syncYtmusicIfStale = useStore((s) => s.syncYtmusicIfStale);

  const [local, setLocal] = useState<Playlist[]>([]);
  const [localLoading, setLocalLoading] = useState(true);

  const [selected, setSelected] = useState<UnifiedPlaylist | null>(null);
  const [songs, setSongs] = useState<SongMeta[]>([]);
  const [songsLoading, setSongsLoading] = useState(false);

  const [name, setName] = useState("");
  const [createHint, setCreateHint] = useState<string | null>(null);

  const [ytError, setYtError] = useState<string | null>(null);
  const [openError, setOpenError] = useState<string | null>(null);

  const signedIn = ytmusic?.signed_in ?? false;
  const localMapped = local.map(mapLocal);
  const ytMapped = ytPlaylists.map(mapYtmusic);

  const loadLocal = useCallback(async () => {
    setLocalLoading(true);
    try {
      const list = await api.listPlaylists();
      setLocal(list);
    } catch (e) {
      console.error("listPlaylists", e);
    } finally {
      setLocalLoading(false);
    }
  }, []);

  const loadAll = useCallback(async () => {
    setCreateHint(null);
    setYtError(null);
    await loadLocal();
    try {
      await refreshYtmusic();
      if (useStore.getState().ytmusic?.signed_in) {
        // Manual refresh: revalidate list; force item sync if stale.
        await refreshYtPlaylists();
        await syncYtmusicIfStale(0);
      }
    } catch (e: any) {
      setYtError(String(e?.message || e || "Error YouTube Music"));
    }
  }, [loadLocal, refreshYtmusic, refreshYtPlaylists, syncYtmusicIfStale]);

  useEffect(() => {
    loadLocal();
    if (signedIn) {
      // Cache is already in store; only refresh if empty.
      if (ytPlaylists.length === 0) {
        useStore.getState().loadYtmusicPlaylistsFromCache().catch(console.error);
      }
      syncYtmusicIfStale().catch(console.error);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- mount + session
  }, [signedIn]);

  // Deep-link from Home: open a specific playlist via location.state
  useEffect(() => {
    const st = location.state as { openPlaylist?: OpenPlaylistState } | null;
    const req = st?.openPlaylist;
    if (!req) return;

    let target: UnifiedPlaylist | null = null;
    if (req.kind === "ytmusic") {
      const p = ytPlaylists.find((x) => x.id === String(req.id));
      if (p) target = mapYtmusic(p);
    } else {
      const p = local.find((x) => x.id === Number(req.id));
      if (p) target = mapLocal(p);
    }
    if (target) {
      // Clear state so back/refresh doesn't re-open forever
      navigate(location.pathname, { replace: true, state: {} });
      open(target);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.state, ytPlaylists, local]);

  // Si la sesión cae con una playlist YT abierta, cerrar el detalle.
  useEffect(() => {
    if (!signedIn && selected?.kind === "ytmusic") {
      setSelected(null);
      setSongs([]);
      setOpenError(null);
    }
  }, [signedIn, selected]);

  const create = async () => {
    if (!name.trim()) return;
    try {
      await api.createPlaylist(name.trim());
      setName("");
      await loadLocal();
      setCreateHint("Playlist local creada.");
    } catch (e) {
      console.error("createPlaylist", e);
    }
  };

  const open = async (p: UnifiedPlaylist) => {
    setSelected(p);
    setSongs([]);
    setOpenError(null);
    setSongsLoading(true);
    try {
      if (p.kind === "local") {
        const lp = p.raw as Playlist;
        const s = await api.listPlaylistSongs(lp.id);
        setSongs(s);
      } else {
        const yp = p.raw as YtmusicPlaylist;
        // Always resync on open: cached rows may be partial (e.g. 20 of 50).
        // Paint cached items instantly if present, then refresh in background.
        const cached = await api.ytmusicCachedItems(yp.id);
        if (cached.length > 0) setSongs(cached.map(itemToSong));
        try {
          await api.ytmusicSyncPlaylist(yp.id);
          const fresh = await api.ytmusicCachedItems(yp.id);
          setSongs(fresh.map(itemToSong));
        } catch (syncErr) {
          // Sync failed: keep cached items if we have them, else surface error.
          if (cached.length === 0) throw syncErr;
        }
      }
    } catch (e: any) {
      setOpenError(String(e?.message || e || "Error al abrir playlist"));
    } finally {
      setSongsLoading(false);
    }
  };

  const retryYt = async () => {
    setYtError(null);
    try {
      await refreshYtmusic();
      if (useStore.getState().ytmusic?.signed_in) {
        await refreshYtPlaylists();
        await syncYtmusicIfStale(0);
      }
    } catch (e: any) {
      setYtError(String(e?.message || e || "Error YouTube Music"));
    }
  };

  const listLoading = localLoading || (signedIn && ytSyncing && ytMapped.length === 0);
  const showEmpty = localMapped.length === 0 && ytMapped.length === 0 && !listLoading;
  const bannerError = ytError || ytSyncError;

  // ── Render: playlist abierta ──
  if (selected) {
    return (
      <div className="main">
        <button
          className="btn ghost"
          onClick={() => setSelected(null)}
          style={{ marginBottom: 16 }}
        >
          ← Volver
        </button>
        <header className="playlist-open-head">
          <PlaylistThumb
            className="playlist-open-thumb"
            thumbnail={selected.thumbnail}
            fallbackThumbs={
              selected.fallbackThumbs.length > 0
                ? selected.fallbackThumbs
                : songs
                    .map((s) => s.thumbnail)
                    .filter(Boolean)
                    .slice(0, 4)
            }
            alt={selected.title}
          />
          <div className="playlist-open-info">
            <span
              className={`source-badge ${selected.kind === "ytmusic" ? "yt" : "local"}`}
            >
              {selected.kind === "ytmusic" ? (
                <>
                  <Radio size={11} /> YT Music
                </>
              ) : (
                <>
                  <ListMusic size={11} /> Local
                </>
              )}
            </span>
            <h1>{selected.title}</h1>
            <p className="muted">
              {(() => {
                // Prefer loaded songs length, then card count (cache-aware).
                const n =
                  songs.length > 0
                    ? songs.length
                    : selected.count != null
                      ? selected.count
                      : null;
                if (n == null) return "—";
                return `${n} ${n === 1 ? "canción" : "canciones"}`;
              })()}
            </p>
          </div>
        </header>

        {openError && (
          <div className="error-banner">
            <AlertCircle size={14} /> {openError}
          </div>
        )}

        {songsLoading ? (
          <div className="empty-state">
            <Loader2 size={32} className="spin" />
            <p>Cargando canciones…</p>
          </div>
        ) : songs.length === 0 ? (
          <p className="empty">
            {selected.kind === "local"
              ? "Playlist vacía. Agregá canciones desde Búsqueda con el botón +."
              : "Sin canciones sincronizadas. Tocá Refrescar y volvé a abrirla."}
          </p>
        ) : (
          <>
            <button
              className="btn primary"
              onClick={() =>
                useStore.getState().playSong(songs[0], songs, selected.title)
              }
              style={{ marginBottom: 16 }}
            >
              <Play size={16} /> Reproducir todo
            </button>
            {songs.map((s) => (
              <SongRow key={s.id} song={s} queue={songs} source={selected.title} />
            ))}
          </>
        )}
      </div>
    );
  }

  // ── Render: listado unificado (secciones) ──
  return (
    <div className="main">
      <header className="view-header">
        <h1>Playlists</h1>
        <button
          className="btn ghost"
          onClick={loadAll}
          disabled={listLoading}
          title="Refrescar"
        >
          {listLoading ? (
            <Loader2 size={14} className="spin" />
          ) : (
            <RefreshCw size={14} />
          )}
          Refrescar
        </button>
      </header>

      <div className="search-bar">
        <input
          placeholder="Nueva playlist local…"
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && create()}
        />
        <button className="btn" onClick={create} disabled={!name.trim()}>
          <Plus size={14} /> Crear
        </button>
      </div>

      {createHint && (
        <p className="muted small" style={{ margin: "8px 0 0" }}>
          {createHint}
        </p>
      )}

      {bannerError && (
        <div className="error-banner">
          <AlertCircle size={14} /> YouTube Music: {bannerError}
          <button className="btn small" onClick={retryYt} disabled={ytSyncing}>
            {ytSyncing ? <Loader2 size={12} className="spin" /> : null}
            Reintentar
          </button>
        </div>
      )}

      {!signedIn && (
        <p className="muted small" style={{ margin: "12px 0" }}>
          YouTube Music sin conectar. Iniciá sesión desde{" "}
          <a href="#/account">Cuenta</a> para ver las playlists de tu cuenta acá.
          Las playlists locales siguen disponibles.
        </p>
      )}

      {listLoading && showEmpty ? (
        <div className="empty-state">
          <Loader2 size={32} className="spin" />
          <p>
            {signedIn
              ? "Sincronizando playlists…"
              : "Cargando playlists…"}
          </p>
        </div>
      ) : showEmpty ? (
        <div className="empty-state">
          <ListMusic size={40} />
          <h2>Sin playlists</h2>
          <p>
            {signedIn
              ? "Creá una playlist local arriba o en YouTube Music. Se sincronizarán en segundo plano."
              : "Creá una arriba para empezar."}
          </p>
          {signedIn && bannerError && (
            <button className="btn" onClick={retryYt} disabled={ytSyncing}>
              Reintentar sincronización
            </button>
          )}
        </div>
      ) : (
        <>
          {signedIn && (
            <section className="playlists-section">
              <div className="section-head">
                <div className="section-title">
                  <Radio size={18} />
                  <h2>YouTube Music</h2>
                </div>
                {ytSyncing && (
                  <span className="muted small">
                    <Loader2 size={12} className="spin" /> Sincronizando…
                  </span>
                )}
              </div>
              {ytMapped.length === 0 ? (
                <p className="muted small">
                  {ytSyncing
                    ? "Cargando playlists de la cuenta…"
                    : "No hay playlists de YouTube Music en caché."}
                </p>
              ) : (
                <PlaylistGrid items={ytMapped} onOpen={open} />
              )}
            </section>
          )}

          <section className="playlists-section">
            <div className="section-head">
              <div className="section-title">
                <ListMusic size={18} />
                <h2>Locales</h2>
              </div>
            </div>
            {localMapped.length === 0 ? (
              <p className="muted small">
                Sin playlists locales. Creá una arriba.
              </p>
            ) : (
              <PlaylistGrid items={localMapped} onOpen={open} />
            )}
          </section>
        </>
      )}
    </div>
  );
}
