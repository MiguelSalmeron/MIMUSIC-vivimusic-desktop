import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { api } from "../lib/api";
import { SongRow } from "../components/SongRow";
import type { SongMeta } from "../lib/types";

export function SearchView() {
  const [searchParams] = useSearchParams();
  const [query, setQuery] = useState(() => searchParams.get("q") ?? "");
  const [results, setResults] = useState<SongMeta[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const run = async (q?: string) => {
    const term = (q ?? query).trim();
    if (!term) return;
    setLoading(true);
    setError("");
    try {
      const r = await api.search(term);
      setResults(r);
    } catch (e) {
      setError(String(e));
    } finally {
      setLoading(false);
    }
  };

  // Deep-link from Home quick-search: /search?q=…
  useEffect(() => {
    const q = searchParams.get("q");
    if (q?.trim()) {
      setQuery(q);
      run(q);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only on mount / param change
  }, [searchParams]);

  return (
    <div className="main">
      <h1>Buscar música</h1>
      <div className="search-bar">
        <input
          autoFocus
          placeholder="Canción, artista, álbum…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && run()}
        />
        <button className="btn" onClick={() => run()}>Buscar</button>
      </div>
      {loading && <p className="empty">Buscando…</p>}
      {error && <p className="empty" style={{ color: "var(--danger)" }}>{error}</p>}
      {!loading && results.length === 0 && !error && (
        <p className="empty">Escribí algo y dale Buscar. Doble click para reproducir.</p>
      )}
      {results.map((s) => (
        <SongRow key={s.id} song={s} queue={results} source="Búsqueda" />
      ))}
    </div>
  );
}
