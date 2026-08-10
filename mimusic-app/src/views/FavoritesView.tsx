import { useStore } from "../lib/store";
import { SongRow } from "../components/SongRow";

export function FavoritesView() {
  const songs = useStore((s) => s.favorites);
  return (
    <div className="main">
      <h1>Favoritos</h1>
      {songs.length === 0 ? (
        <p className="empty">Sin favoritos todavía. Tocá el ♥ en cualquier canción.</p>
      ) : (
        songs.map((s) => <SongRow key={s.id} song={s} queue={songs} source="Favoritos" />)
      )}
    </div>
  );
}
