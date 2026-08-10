import { create } from "zustand";
import { listen } from "@tauri-apps/api/event";
import { api } from "./api";
import type { SongMeta, LtUser, YtmusicStatus, YtmusicPlaylist } from "./types";

type Role = "none" | "host" | "guest";
export type RepeatMode = "off" | "all" | "one";

interface ChatMsg {
  username: string;
  message: string;
}

interface State {
  // player
  queue: SongMeta[];
  index: number;
  current: SongMeta | null;
  isPlaying: boolean;
  position: number; // seconds
  duration: number; // seconds
  volume: number; // 0..100
  volumeBeforeMute: number;
  shuffle: boolean;
  repeat: RepeatMode;
  playingFrom: string;
  loadingTrack: boolean;
  isExpanded: boolean;
  isKaraokeOpen: boolean;

  // listen together
  ltConnected: boolean;
  ltStatus: string;
  role: Role;
  roomCode: string;
  users: LtUser[];
  pendingJoins: { userId: string; username: string }[];
  chat: ChatMsg[];

  // library cache
  favorites: SongMeta[];

  // youtube music
  ytmusic: YtmusicStatus | null;
  ytmusicPlaylists: YtmusicPlaylist[];
  ytmusicPlaylistsSyncing: boolean;
  /** True while a force/background library sync is in flight. */
  ytmusicIsSyncing: boolean;
  /** Epoch ms of last successful playlist list/sync refresh. */
  ytmusicLastSyncAt: number | null;
  /** Non-fatal remote error while cache may still be usable. */
  ytmusicSyncError: string | null;
  ytmusicLoginPending: boolean;
  ytmusicLoginError: string | null;

  // actions — player
  playSong: (song: SongMeta, queue?: SongMeta[], source?: string) => Promise<void>;
  playAt: (i: number) => Promise<void>;
  togglePlay: () => Promise<void>;
  next: () => Promise<void>;
  prev: () => Promise<void>;
  seekTo: (secs: number) => Promise<void>;
  setVolume: (v: number) => Promise<void>;
  toggleMute: () => Promise<void>;
  toggleShuffle: () => void;
  cycleRepeat: () => void;
  enqueue: (song: SongMeta) => void;
  /** Insert song right after the currently playing track. */
  playNext: (song: SongMeta) => void;
  /** Move an existing queue item to play right after current. */
  moveToPlayNext: (i: number) => void;
  /** Remove item at queue index (adjusts current index). */
  removeFromQueue: (i: number) => void;
  expandPlayer: () => void;
  collapsePlayer: () => void;
  openKaraoke: () => void;
  closeKaraoke: () => void;

  // actions — library
  toggleFavorite: (song: SongMeta) => Promise<void>;

  // actions — listen together
  ltConnect: (url: string, username: string, mode: "create" | "join", code?: string) => Promise<void>;
  ltLeave: () => Promise<void>;
  ltApprove: (userId: string) => void;
  ltReject: (userId: string) => void;
  ltChat: (message: string) => void;

  // actions — youtube music
  refreshYtmusic: () => Promise<void>;
  /** Cache-first: paint SQLite immediately, then revalidate from network. */
  refreshYtmusicPlaylists: () => Promise<void>;
  /** Load only local cache (no network). Used after autosync events. */
  loadYtmusicPlaylistsFromCache: () => Promise<void>;
  /** Run backend autosync if signed in and last sync older than maxAgeMs (default 5 min). */
  syncYtmusicIfStale: (maxAgeMs?: number) => Promise<void>;
  startYtmusicLogin: () => Promise<{ auth_url: string; redirect_uri: string } | null>;
  logoutYtmusic: () => Promise<void>;
  clearYtmusicError: () => void;

  init: () => void;
}

/** Default freshness window for focus/Home-driven sync (5 minutes). */
export const YTMUSIC_STALE_MS = 5 * 60 * 1000;

const toTrackInfo = (s: SongMeta) => ({
  id: s.id,
  title: s.title,
  artist: s.artist,
  album: "",
  duration: s.durationSecs * 1000,
  thumbnail: s.thumbnail,
});

const fromTrackInfo = (t: any): SongMeta => ({
  id: t.id,
  title: t.title,
  artist: t.artist,
  durationSecs: Math.round((t.duration || 0) / 1000),
  thumbnail: t.thumbnail || "",
});

// guard to avoid rebroadcasting remote-driven actions
let applyingRemote = false;
// guard against double event-listener registration (React StrictMode)
let initialized = false;
// debounce auto-advance so player-tick doesn't fire next() repeatedly at EOF
let advancingEof = false;
// prevent overlapping force-sync calls from focus/home/init
let forceSyncInFlight = false;

function pickShuffledIndex(queueLen: number, current: number): number {
  if (queueLen <= 1) return 0;
  let nextIdx = Math.floor(Math.random() * queueLen);
  // avoid replaying the same track when possible
  let tries = 0;
  while (nextIdx === current && tries < 8) {
    nextIdx = Math.floor(Math.random() * queueLen);
    tries++;
  }
  return nextIdx;
}

export const useStore = create<State>((set, get) => ({
  queue: [],
  index: -1,
  current: null,
  isPlaying: false,
  position: 0,
  duration: 0,
  volume: 80,
  volumeBeforeMute: 80,
  shuffle: false,
  repeat: "off",
  playingFrom: "Reproduciendo ahora",
  loadingTrack: false,
  isExpanded: false,
  isKaraokeOpen: false,

  ltConnected: false,
  ltStatus: "",
  role: "none",
  roomCode: "",
  users: [],
  pendingJoins: [],
  chat: [],
  favorites: [],

  ytmusic: null,
  ytmusicPlaylists: [],
  ytmusicPlaylistsSyncing: false,
  ytmusicIsSyncing: false,
  ytmusicLastSyncAt: null,
  ytmusicSyncError: null,
  ytmusicLoginPending: false,
  ytmusicLoginError: null,

  async playSong(song, queue, source) {
    const q = queue ?? [song];
    const idx = q.findIndex((s) => s.id === song.id);
    // explicit source wins; single-track play resets label; queue play keeps prior label
    let playingFrom = get().playingFrom;
    if (source) playingFrom = source;
    else if (!queue) playingFrom = "Reproduciendo ahora";
    set({
      queue: q,
      index: idx < 0 ? 0 : idx,
      current: song,
      loadingTrack: true,
      playingFrom,
      position: 0,
      duration: 0,
    });
    advancingEof = false;
    try {
      await api.playTrack(song);
      set({ isPlaying: true });
      // host broadcasts a track change
      const { role } = get();
      if (role === "host" && !applyingRemote) {
        api.ltSend("playback_action", {
          action: "change_track",
          track_id: song.id,
          track_info: toTrackInfo(song),
          position: 0,
        }).catch(() => {});
      }
    } finally {
      set({ loadingTrack: false });
    }
  },

  async playAt(i) {
    const { queue, playingFrom } = get();
    if (i < 0 || i >= queue.length) return;
    await get().playSong(queue[i], queue, playingFrom);
  },

  async togglePlay() {
    const paused = await api.togglePlay(); // returns new paused state
    set({ isPlaying: !paused });
    const { role } = get();
    if (role === "host" && !applyingRemote) {
      api.ltSend("playback_action", {
        action: paused ? "pause" : "play",
        position: Math.round(get().position * 1000),
      }).catch(() => {});
    }
  },

  async next() {
    const { index, queue, shuffle, repeat } = get();
    if (queue.length === 0) return;

    if (shuffle) {
      if (queue.length === 1) {
        // only re-play when repeat is on
        if (repeat !== "off") await get().playAt(0);
        return;
      }
      await get().playAt(pickShuffledIndex(queue.length, index));
      return;
    }

    if (index + 1 < queue.length) {
      await get().playAt(index + 1);
    } else if (repeat === "all") {
      await get().playAt(0);
    }
    // repeat off at end: stop (no-op)
  },

  async prev() {
    const { index, position, queue, shuffle, repeat } = get();
    // restart current track if we're more than 3s in
    if (position > 3) {
      await get().seekTo(0);
      return;
    }

    if (shuffle) {
      if (queue.length === 0) return;
      await get().playAt(pickShuffledIndex(queue.length, index));
      return;
    }

    if (index - 1 >= 0) {
      await get().playAt(index - 1);
    } else if (repeat === "all" && queue.length > 0) {
      await get().playAt(queue.length - 1);
    } else {
      await get().seekTo(0);
    }
  },

  async seekTo(secs) {
    await api.seek(secs);
    set({ position: secs });
    const { role } = get();
    if (role === "host" && !applyingRemote) {
      api.ltSend("playback_action", {
        action: "seek",
        position: Math.round(secs * 1000),
      }).catch(() => {});
    }
  },

  async setVolume(v) {
    const clamped = Math.max(0, Math.min(100, Math.round(v)));
    await api.setVolume(clamped);
    set({
      volume: clamped,
      ...(clamped > 0 ? { volumeBeforeMute: clamped } : {}),
    });
  },

  async toggleMute() {
    const { volume, volumeBeforeMute } = get();
    if (volume === 0) {
      const restore = volumeBeforeMute > 0 ? volumeBeforeMute : 80;
      await api.setVolume(restore);
      set({ volume: restore });
    } else {
      set({ volumeBeforeMute: volume });
      await api.setVolume(0);
      set({ volume: 0 });
    }
  },

  toggleShuffle() {
    set((s) => ({ shuffle: !s.shuffle }));
  },

  cycleRepeat() {
    set((s) => {
      const order: RepeatMode[] = ["off", "all", "one"];
      const i = order.indexOf(s.repeat);
      return { repeat: order[(i + 1) % order.length] };
    });
  },

  enqueue(song) {
    set((s) => ({ queue: [...s.queue, song] }));
  },

  playNext(song) {
    set((s) => {
      if (s.queue.length === 0 || s.index < 0) {
        return { queue: [song], index: 0, current: song };
      }
      const insertAt = s.index + 1;
      const queue = [
        ...s.queue.slice(0, insertAt),
        song,
        ...s.queue.slice(insertAt),
      ];
      return { queue };
    });
  },

  moveToPlayNext(i) {
    set((s) => {
      if (i < 0 || i >= s.queue.length || i === s.index) return s;
      const song = s.queue[i];
      const without = s.queue.filter((_, idx) => idx !== i);
      // after removal, current index may shift if i was before it
      let currentIndex = s.index;
      if (i < s.index) currentIndex = s.index - 1;
      const insertAt = currentIndex + 1;
      const queue = [
        ...without.slice(0, insertAt),
        song,
        ...without.slice(insertAt),
      ];
      return { queue, index: currentIndex };
    });
  },

  removeFromQueue(i) {
    const s = get();
    if (i < 0 || i >= s.queue.length) return;
    const wasCurrent = i === s.index;
    const queue = s.queue.filter((_, idx) => idx !== i);
    let index = s.index;
    let current = s.current;
    if (i < s.index) {
      index = s.index - 1;
    } else if (i === s.index) {
      if (queue.length === 0) {
        index = -1;
        current = null;
      } else {
        index = Math.min(i, queue.length - 1);
        current = queue[index];
      }
    }
    set({ queue, index, current });
    // If we removed the playing track, start the song that slid into place
    if (wasCurrent && current) {
      get().playSong(current, queue, s.playingFrom);
    }
  },

  expandPlayer() {
    set({ isExpanded: true });
  },

  collapsePlayer() {
    set({ isExpanded: false });
  },

  openKaraoke() {
    set({ isKaraokeOpen: true });
  },

  closeKaraoke() {
    set({ isKaraokeOpen: false });
  },

  async toggleFavorite(song) {
    const { favorites } = get();
    const isFav = favorites.some((f) => f.id === song.id);
    try {
      if (isFav) {
        await api.removeFavorite(song.id);
        set({ favorites: favorites.filter((f) => f.id !== song.id) });
      } else {
        await api.addFavorite(song);
        set({ favorites: [song, ...favorites] });
      }
    } catch (e) {
      console.error(e);
    }
  },

  async ltConnect(url, username, mode, code) {
    set({ ltStatus: "connecting" });
    await api.ltConnect(url);
    // wait briefly for socket to open, then send create/join
    const trySend = (attempt = 0) => {
      api.ltIsConnected().then((conn) => {
        if (conn) {
          if (mode === "create") {
            api.ltSend("create_room", { username });
            set({ role: "host" });
          } else {
            api.ltSend("join_room", { room_code: (code || "").toUpperCase(), username });
            set({ role: "guest" });
          }
        } else if (attempt < 20) {
          setTimeout(() => trySend(attempt + 1), 250);
        } else {
          set({ ltStatus: "error: timeout" });
        }
      });
    };
    trySend();
  },

  async ltLeave() {
    api.ltSend("leave_room", {}).catch(() => {});
    await api.ltDisconnect();
    set({ role: "none", roomCode: "", users: [], pendingJoins: [], ltConnected: false });
  },

  ltApprove(userId) {
    api.ltSend("approve_join", { user_id: userId });
    set((s) => ({ pendingJoins: s.pendingJoins.filter((p) => p.userId !== userId) }));
  },

  ltReject(userId) {
    api.ltSend("reject_join", { user_id: userId });
    set((s) => ({ pendingJoins: s.pendingJoins.filter((p) => p.userId !== userId) }));
  },

  ltChat(message) {
    api.ltSend("chat", { message });
    set((s) => ({ chat: [...s.chat, { username: "yo", message }] }));
  },

  // ── YouTube Music ──
  async refreshYtmusic() {
    try {
      const s = await api.ytmusicStatus();
      set({ ytmusic: s });
    } catch (e) {
      console.error("ytmusic status", e);
    }
  },

  async loadYtmusicPlaylistsFromCache() {
    try {
      const list = await api.ytmusicCachedPlaylists();
      set({ ytmusicPlaylists: list });
    } catch (e) {
      console.error("ytmusic cached playlists", e);
    }
  },

  async refreshYtmusicPlaylists() {
    // 1) Cache first — paint immediately, even if empty.
    try {
      const cached = await api.ytmusicCachedPlaylists();
      set({ ytmusicPlaylists: cached });
    } catch (e) {
      console.error("ytmusic cached playlists", e);
    }

    // 2) Revalidate from network (updates SQLite via backend list).
    set({ ytmusicPlaylistsSyncing: true, ytmusicSyncError: null });
    try {
      const list = await api.ytmusicListPlaylists();
      set({
        ytmusicPlaylists: list,
        ytmusicLastSyncAt: Date.now(),
        ytmusicSyncError: null,
      });
    } catch (apiErr: any) {
      const msg = String(apiErr?.message || apiErr || "Error YouTube Music");
      const hasCache = get().ytmusicPlaylists.length > 0;
      // Non-fatal when cache is available — UI keeps last known library.
      set({ ytmusicSyncError: msg });
      console.error("ytmusic playlists remote", apiErr);
      if (!hasCache) throw apiErr;
    } finally {
      set({ ytmusicPlaylistsSyncing: false });
    }
  },

  async syncYtmusicIfStale(maxAgeMs = YTMUSIC_STALE_MS) {
    if (!get().ytmusic?.signed_in) return;
    if (forceSyncInFlight || get().ytmusicIsSyncing) return;
    const last = get().ytmusicLastSyncAt;
    if (last != null && Date.now() - last < maxAgeMs) return;

    forceSyncInFlight = true;
    set({ ytmusicIsSyncing: true, ytmusicSyncError: null });
    try {
      const report = await api.ytmusicForceSync();
      if (report.skipped) {
        // Another pass is running; keep UI calm.
        return;
      }
      if (report.status === "error") {
        const detail =
          report.errors?.[0]?.[1] ||
          "Error al sincronizar YouTube Music";
        const hasCache = get().ytmusicPlaylists.length > 0;
        set({ ytmusicSyncError: detail });
        if (!hasCache) console.warn("[ytmusic] force-sync error", report);
      } else if (report.status !== "noop") {
        set({
          ytmusicLastSyncAt: Date.now(),
          ytmusicSyncError: null,
        });
      }
      // Always re-read cache after a completed pass (ok / partial).
      if (report.status !== "noop" && !report.skipped) {
        await get().loadYtmusicPlaylistsFromCache();
      }
    } catch (e: any) {
      const msg = String(e?.message || e || "Error al sincronizar");
      set({ ytmusicSyncError: msg });
      console.error("ytmusic force sync", e);
    } finally {
      forceSyncInFlight = false;
      set({ ytmusicIsSyncing: false });
    }
  },

  async startYtmusicLogin() {
    set({ ytmusicLoginPending: true, ytmusicLoginError: null });
    try {
      const res = await api.ytmusicLoginBegin();
      return res;
    } catch (e: any) {
      set({
        ytmusicLoginPending: false,
        ytmusicLoginError: String(e?.message || e || "login failed"),
      });
      return null;
    }
  },

  async logoutYtmusic() {
    try {
      await api.ytmusicLogout();
    } catch (e) {
      console.error("ytmusic logout", e);
    }
    await get().refreshYtmusic();
    set({
      ytmusicPlaylists: [],
      ytmusicLastSyncAt: null,
      ytmusicSyncError: null,
      ytmusicIsSyncing: false,
    });
  },

  clearYtmusicError() {
    set({
      ytmusicLoginError: null,
      ytmusicLoginPending: false,
      ytmusicSyncError: null,
    });
  },

  init() {
    if (initialized) return;
    initialized = true;

    // load favorites cache
    api.listFavorites().then((favs) => {
      set({ favorites: favs });
    }).catch(console.error);

    // load current song on startup
    api.getCurrentSong().then((song) => {
      if (song) set({ current: song });
    }).catch(console.error);

    // initial ytmusic status + cache-first library
    get().refreshYtmusic().then(() => {
      if (get().ytmusic?.signed_in) {
        // Paint SQLite immediately, then one force-sync pass (list + changed items).
        get()
          .loadYtmusicPlaylistsFromCache()
          .then(() => get().syncYtmusicIfStale(0))
          .catch(console.error);
      }
    });

    // Sync when the app window regains focus (stale ≥ 5 min).
    const onWindowFocus = () => {
      if (get().ytmusic?.signed_in) {
        get().syncYtmusicIfStale().catch(console.error);
      }
    };
    window.addEventListener("focus", onWindowFocus);
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") onWindowFocus();
    });

    // listen to song-changed events
    listen<SongMeta>("song-changed", (e) => {
      set({ current: e.payload });
    });

    // player position ticks from backend
    listen<{ position: number; duration: number; paused: boolean; eof: boolean }>(
      "player-tick",
      (e) => {
        const p = e.payload;
        set({ position: p.position, duration: p.duration, isPlaying: !p.paused });
        // auto-advance at end of track (respect shuffle / repeat)
        // Require valid duration (>5s) and position near end (>5s into track) to avoid race conditions on track load
        const isEnded =
          p.duration > 5 &&
          p.position > 5 &&
          (p.eof || p.position >= p.duration - 0.8);
        const { loadingTrack } = get();
        if (
          isEnded &&
          !loadingTrack &&
          !advancingEof
        ) {
          advancingEof = true;
          const { repeat, index, queue, shuffle } = get();
          const advance = async () => {
            try {
              if (repeat === "one") {
                await get().seekTo(0);
                await api.resume();
                set({ isPlaying: true });
              } else if (shuffle || index + 1 < queue.length || repeat === "all") {
                await get().next();
              } else {
                set({ isPlaying: false });
              }
            } finally {
              // allow next EOF only after a short cooldown
              setTimeout(() => {
                advancingEof = false;
              }, 1200);
            }
          };
          advance();
        }
      }
    );

    // media keys / tray
    listen<{ action: string }>("mpris-event", (e) => {
      const a = e.payload.action;
      if (a === "toggle") get().togglePlay();
      else if (a === "play") api.resume().then(() => set({ isPlaying: true }));
      else if (a === "pause") api.pause().then(() => set({ isPlaying: false }));
      else if (a === "next") get().next();
      else if (a === "previous") get().prev();
      else if (a === "stop") api.pause().then(() => set({ isPlaying: false }));
    });

    // listen together status
    listen<{ state: string; detail: string }>("lt-status", (e) => {
      const st = e.payload.state;
      set({ ltStatus: st, ltConnected: st === "connected" });
      if (st === "disconnected" || st === "error") {
        set({ role: "none", roomCode: "", users: [] });
      }
    });

    // listen together messages
    listen<{ type: string; payload: any }>("lt-message", (e) => {
      const { type, payload } = e.payload;
      const s = get();
      switch (type) {
        case "room_created":
          set({ roomCode: payload.room_code, role: "host" });
          break;
        case "join_approved":
          set({ roomCode: payload.room_code, role: "guest" });
          if (payload.state) {
            set({ users: payload.state.users || [] });
            // sync to current host state
            if (payload.state.current_track) {
              applyingRemote = true;
              s.playSong(fromTrackInfo(payload.state.current_track)).finally(() => {
                const pos = (payload.state.position || 0) / 1000;
                if (pos > 0) api.seek(pos);
                applyingRemote = false;
              });
            }
          }
          break;
        case "join_request":
          set((st) => ({
            pendingJoins: [...st.pendingJoins, { userId: payload.user_id, username: payload.username }],
          }));
          break;
        case "user_joined":
          set((st) => ({
            users: [...st.users, { user_id: payload.user_id, username: payload.username, is_host: false }],
          }));
          break;
        case "user_left":
          set((st) => ({ users: st.users.filter((u) => u.user_id !== payload.user_id) }));
          break;
        case "sync_playback": {
          // guest applies host actions
          applyingRemote = true;
          const apply = async () => {
            const action = payload.action;
            if (action === "change_track" && payload.track_info) {
              await s.playSong(fromTrackInfo(payload.track_info));
            } else if (action === "play") {
              await api.resume();
              set({ isPlaying: true });
            } else if (action === "pause") {
              await api.pause();
              set({ isPlaying: false });
            } else if (action === "seek" && payload.position != null) {
              await api.seek(payload.position / 1000);
            }
          };
          apply().finally(() => {
            applyingRemote = false;
          });
          break;
        }
        case "chat":
          set((st) => ({
            chat: [...st.chat, { username: payload.username || "?", message: payload.message }],
          }));
          break;
        case "sync_state":
          if (payload.users) set({ users: payload.users });
          break;
        default:
          break;
      }
    });

    // youtube music login events from the backend
    listen<any>("ytmusic-login", () => {
      get().refreshYtmusic().then(() => {
        if (get().ytmusic?.signed_in) {
          get()
            .loadYtmusicPlaylistsFromCache()
            .then(() => get().syncYtmusicIfStale(0))
            .catch(console.error);
        }
      });
      set({ ytmusicLoginPending: false, ytmusicLoginError: null });
    });
    listen<string>("ytmusic-login-error", (e) => {
      set({ ytmusicLoginPending: false, ytmusicLoginError: e.payload });
    });

    // background auto-sync reports (also emitted by ytmusic_force_sync)
    listen<{
      ran_at: number;
      playlists_total: number;
      playlists_synced: number;
      playlists_removed: number;
      errors: [string, string][];
      status: string;
      skipped?: boolean;
    }>("ytmusic-autosync-done", (e) => {
      const r = e.payload;
      if (r.skipped) return;

      // Silent cache refresh — no remote list call (avoids double API hit).
      get().loadYtmusicPlaylistsFromCache().catch(console.error);

      if (r.status === "ok" || r.status === "error") {
        // ran_at is unix seconds from Rust
        const at =
          typeof r.ran_at === "number" && r.ran_at > 0
            ? r.ran_at * 1000
            : Date.now();
        set({ ytmusicLastSyncAt: at, ytmusicIsSyncing: false });
      }

      if (r.status === "error" || (r.errors && r.errors.length > 0)) {
        const detail = r.errors?.[0]?.[1];
        if (detail) set({ ytmusicSyncError: detail });
        console.warn("[ytmusic] auto-sync report:", r);
      } else if (r.status === "ok") {
        set({ ytmusicSyncError: null });
      }
    });
  },
}));
