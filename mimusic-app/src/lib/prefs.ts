/** Look of every playback surface: expanded player, karaoke, player bar, PiP. */
export type PlayerTheme = "apple" | "glow";

export const PLAYER_THEMES: PlayerTheme[] = ["apple", "glow"];

export const PLAYER_THEME_LABELS: Record<PlayerTheme, string> = {
  apple: "Apple Music",
  glow: "Glow",
};

const THEME_KEY = "mimusic.playerTheme";
const THEME_EVENT = "mimusic-player-theme";

/** Pre-theme toggles: separate artwork shape + background mode. */
const LEGACY_KEYS = ["mimusic_art_style", "mimusic_bg_mode"];

function migrateLegacyKeys(): void {
  let hadLegacy = false;
  for (const key of LEGACY_KEYS) {
    if (localStorage.getItem(key) !== null) {
      hadLegacy = true;
      localStorage.removeItem(key);
    }
  }
  if (hadLegacy) localStorage.setItem(THEME_KEY, "apple");
}

export function getPlayerTheme(): PlayerTheme {
  try {
    const stored = localStorage.getItem(THEME_KEY);
    if (stored === "glow" || stored === "apple") return stored;
    migrateLegacyKeys();
    return "apple";
  } catch {
    return "apple";
  }
}

export function setPlayerTheme(theme: PlayerTheme): void {
  try {
    localStorage.setItem(THEME_KEY, theme);
  } catch {
    /* ignore quota / private mode */
  }
  window.dispatchEvent(new CustomEvent(THEME_EVENT, { detail: theme }));
}

export function nextPlayerTheme(theme: PlayerTheme): PlayerTheme {
  const i = PLAYER_THEMES.indexOf(theme);
  return PLAYER_THEMES[(i + 1) % PLAYER_THEMES.length];
}

/** Fires on same-window changes (custom event) and other windows (storage event). */
export function subscribePlayerTheme(cb: (theme: PlayerTheme) => void): () => void {
  const handler = () => cb(getPlayerTheme());
  window.addEventListener(THEME_EVENT, handler);
  window.addEventListener("storage", handler);
  return () => {
    window.removeEventListener(THEME_EVENT, handler);
    window.removeEventListener("storage", handler);
  };
}

/** Recent search queries (max 8). */
const SEARCH_KEY = "mimusic.recentSearches";

export function getRecentSearches(): string[] {
  try {
    const raw = localStorage.getItem(SEARCH_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === "string").slice(0, 8) : [];
  } catch {
    return [];
  }
}

export function pushRecentSearch(query: string): string[] {
  const q = query.trim();
  if (!q) return getRecentSearches();
  const next = [q, ...getRecentSearches().filter((x) => x.toLowerCase() !== q.toLowerCase())].slice(0, 8);
  try {
    localStorage.setItem(SEARCH_KEY, JSON.stringify(next));
  } catch {
    /* ignore */
  }
  return next;
}
