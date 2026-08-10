import { invoke } from "@tauri-apps/api/core";
import type {
  SongMeta,
  Playlist,
  PlayerStatus,
  LyricsResult,
  YtmusicStatus,
  YtmusicPlaylist,
  YtmusicPlaylistItem,
  YtmusicOAuthConfig,
} from "./types";

export const api = {
  // search / playback
  search: (query: string) => invoke<SongMeta[]>("search", { query }),
  trackMeta: (id: string) => invoke<SongMeta>("track_meta", { id }),
  playTrack: (song: SongMeta) => invoke<void>("play_track", { song }),
  togglePlay: () => invoke<boolean>("toggle_play"),
  resume: () => invoke<void>("resume"),
  pause: () => invoke<void>("pause"),
  seek: (secs: number) => invoke<void>("seek", { secs }),
  setVolume: (volume: number) => invoke<void>("set_volume", { volume }),
  playerStatus: () => invoke<PlayerStatus>("player_status"),
  getCurrentSong: () => invoke<SongMeta | null>("get_current_song"),
  getLyrics: (title: string, artist: string, durationSecs?: number, provider?: string, videoId?: string) =>
    invoke<LyricsResult>("get_lyrics", { title, artist, durationSecs, provider, videoId }),

  // library
  addFavorite: (song: SongMeta) => invoke<void>("add_favorite", { song }),
  removeFavorite: (id: string) => invoke<void>("remove_favorite", { id }),
  isFavorite: (id: string) => invoke<boolean>("is_favorite", { id }),
  listFavorites: () => invoke<SongMeta[]>("list_favorites"),
  listHistory: () => invoke<SongMeta[]>("list_history"),
  createPlaylist: (name: string) => invoke<number>("create_playlist", { name }),
  listPlaylists: () => invoke<Playlist[]>("list_playlists"),
  addToPlaylist: (playlistId: number, song: SongMeta) =>
    invoke<void>("add_to_playlist", { playlistId, song }),
  listPlaylistSongs: (playlistId: number) =>
    invoke<SongMeta[]>("list_playlist_songs", { playlistId }),

  // listen together
  ltConnect: (serverUrl: string) => invoke<void>("lt_connect", { serverUrl }),
  ltDisconnect: () => invoke<void>("lt_disconnect"),
  ltSend: (msgType: string, payload: any) =>
    invoke<void>("lt_send", { msgType, payload }),
  ltIsConnected: () => invoke<boolean>("lt_is_connected"),

  // youtube music (OAuth + YouTube Data API v3)
  ytmusicStatus: () => invoke<YtmusicStatus>("ytmusic_status_cmd"),
  ytmusicGetOAuthConfig: () => invoke<YtmusicOAuthConfig>("ytmusic_get_oauth_config"),
  ytmusicSetOAuthConfig: (clientId: string, clientSecret: string) =>
    invoke<void>("ytmusic_set_oauth_config", {
      input: { client_id: clientId, client_secret: clientSecret },
    }),
  ytmusicClearOAuthConfig: () => invoke<void>("ytmusic_clear_oauth_config"),
  ytmusicLoginBegin: () => invoke<{ auth_url: string; redirect_uri: string }>(
    "ytmusic_login_begin"
  ),
  ytmusicLogout: () => invoke<void>("ytmusic_logout"),
  ytmusicListPlaylists: () => invoke<YtmusicPlaylist[]>("ytmusic_list_playlists"),
  ytmusicSyncPlaylist: (playlistId: string) =>
    invoke<YtmusicPlaylistItem[]>("ytmusic_sync_playlist", { playlistId }),
  ytmusicCachedPlaylists: () => invoke<YtmusicPlaylist[]>("ytmusic_cached_playlists"),
  ytmusicCachedItems: (playlistId: string) =>
    invoke<YtmusicPlaylistItem[]>("ytmusic_cached_items", { playlistId }),
  /** Manual / focus-driven sync. Reuses autosync_once; may no-op if another sync is running. */
  ytmusicForceSync: () =>
    invoke<{
      ran_at: number;
      playlists_total: number;
      playlists_synced: number;
      playlists_removed: number;
      errors: [string, string][];
      status: string;
      skipped?: boolean;
    }>("ytmusic_force_sync"),
};

export const LT_SERVERS = [
  { name: "Hugging Face Sync", url: "wss://devilmi-vivi-music-listen-together.hf.space" },
  { name: "ViviMusic Sync Server", url: "wss://vivimusic-listen-together.onrender.com" },
];
