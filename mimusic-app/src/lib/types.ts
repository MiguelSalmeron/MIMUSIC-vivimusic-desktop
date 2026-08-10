export interface SongMeta {
  id: string;
  title: string;
  artist: string;
  durationSecs: number;
  thumbnail: string;
}

export interface Playlist {
  id: number;
  name: string;
}

export interface PlayerStatus {
  position: number;
  duration: number;
  paused: boolean;
  eof: boolean;
}

export interface LtMessage {
  type: string;
  payload: any;
}

export interface LtUser {
  user_id: string;
  username: string;
  is_host: boolean;
  is_connected?: boolean;
}

export interface LyricsResult {
  synced?: string;
  plain?: string;
  provider: string;
}

// ── YouTube Music (OAuth + YouTube Data API v3) ──
export interface YtmusicAccount {
  email: string | null;
  name: string | null;
  picture: string | null;
}

export interface YtmusicStatus {
  configured: boolean;
  signed_in: boolean;
  account: YtmusicAccount | null;
  expires_at: number | null;
}

export interface YtmusicPlaylist {
  id: string;
  title: string;
  description: string;
  /** Count from YouTube API (may be 0 if contentDetails was missing). */
  item_count: number;
  thumbnail: string;
  privacy: string;
  kind: "user" | "auto";
  synced_at: number;
  /** Real row count in local SQLite cache. Prefer for UI when > 0. */
  cached_item_count?: number;
  /** Up to 4 item thumbnail URLs for mosaic fallback when cover is empty. */
  fallback_thumbs?: string[];
}

/** Display count: local cache wins when it has items. */
export function ytmusicDisplayCount(p: {
  item_count: number;
  cached_item_count?: number;
}): number {
  const cached = p.cached_item_count ?? 0;
  return cached > 0 ? cached : p.item_count ?? 0;
}

export interface YtmusicPlaylistItem {
  playlist_id: string;
  video_id: string;
  position: number;
  title: string;
  artist: string;
  duration_secs: number;
  thumbnail: string;
}

export interface YtmusicOAuthConfig {
  client_id: string | null;
  has_secret: boolean;
}
