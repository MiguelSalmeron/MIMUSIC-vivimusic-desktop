import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { SongRow } from "../components/SongRow";
import type { SongMeta } from "../lib/types";

export function HistoryView() {
  const [songs, setSongs] = useState<SongMeta[]>([]);
  useEffect(() => {
    api.listHistory().then(setSongs).catch(() => {});
  }, []);
  return (
    <div className="main">
      <h1>Historial</h1>
      {songs.length === 0 ? (
        <p className="empty">Todavía no reprodujiste nada.</p>
      ) : (
        songs.map((s) => <SongRow key={s.id} song={s} queue={songs} source="Historial" />)
      )}
    </div>
  );
}
