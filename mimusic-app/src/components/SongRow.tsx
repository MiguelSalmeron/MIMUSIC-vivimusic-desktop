import { Play, Heart, Plus, ListPlus } from "lucide-react";
import { memo } from "react";
import { useStore } from "../lib/store";
import { useToastStore } from "../lib/toast";
import type { SongMeta } from "../lib/types";

function fmt(secs: number) {
  if (!secs || secs < 0) return "0:00";
  const m = Math.floor(secs / 60);
  const s = Math.floor(secs % 60);
  return `${m}:${s.toString().padStart(2, "0")}`;
}

export const SongRow = memo(function SongRow({
  song,
  queue,
  source,
}: {
  song: SongMeta;
  queue?: SongMeta[];
  /** Label shown in expanded player ("Búsqueda", playlist name, etc.) */
  source?: string;
}) {
  const playSong = useStore((s) => s.playSong);
  const enqueue = useStore((s) => s.enqueue);
  const playNext = useStore((s) => s.playNext);
  const playing = useStore((s) => s.current?.id === song.id);
  const toggleFavorite = useStore((s) => s.toggleFavorite);
  const fav = useStore((s) => s.favorites.some((f) => f.id === song.id));
  const pushToast = useToastStore((s) => s.push);

  const toggleFav = (e: React.MouseEvent) => {
    e.stopPropagation();
    toggleFavorite(song);
    pushToast(fav ? `Quitado de favoritos: ${song.title}` : `Añadido a favoritos: ${song.title}`);
  };

  const play = () => playSong(song, queue, source);

  const handlePlayNext = (e: React.MouseEvent) => {
    e.stopPropagation();
    playNext(song);
    pushToast(`Añadido a continuación: ${song.title}`);
  };

  const handleEnqueue = (e: React.MouseEvent) => {
    e.stopPropagation();
    enqueue(song);
    pushToast(`Añadido a la cola: ${song.title}`);
  };

  return (
    <div className={`song-row ${playing ? "playing" : ""}`} onDoubleClick={play}>
      <img className="song-thumb" src={song.thumbnail} alt="" loading="lazy" />
      <button className="icon-btn" onClick={play} title="Reproducir">
        <Play size={18} />
      </button>
      <div className="song-info">
        <div className="song-title">{song.title}</div>
        <div className="song-artist">{song.artist}</div>
      </div>
      <span className="song-dur">{fmt(song.durationSecs)}</span>
      <div className="song-actions">
        <button className="icon-btn" onClick={handlePlayNext} title="Reproducir a continuación">
          <ListPlus size={18} />
        </button>
        <button className="icon-btn" onClick={handleEnqueue} title="Agregar a la cola">
          <Plus size={18} />
        </button>
        <button className={`icon-btn ${fav ? "fav-on" : ""}`} onClick={toggleFav} title="Favorito">
          <Heart size={18} fill={fav ? "currentColor" : "none"} />
        </button>
      </div>
    </div>
  );
});

export { fmt };
