import { useStore } from "../lib/store";

function formatAgo(ms: number | null): string {
  if (ms == null) return "";
  const secs = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (secs < 45) return "ahora";
  if (secs < 3600) return `hace ${Math.floor(secs / 60)} min`;
  if (secs < 86400) return `hace ${Math.floor(secs / 3600)} h`;
  return `hace ${Math.floor(secs / 86400)} d`;
}

/**
 * Subtle library sync status for the sidebar.
 * Non-blocking: never covers content or requires interaction.
 */
export function SyncIndicator() {
  const signedIn = useStore((s) => s.ytmusic?.signed_in ?? false);
  const isSyncing = useStore((s) => s.ytmusicIsSyncing || s.ytmusicPlaylistsSyncing);
  const lastSyncAt = useStore((s) => s.ytmusicLastSyncAt);
  const syncError = useStore((s) => s.ytmusicSyncError);
  const hasCache = useStore((s) => s.ytmusicPlaylists.length > 0);

  if (!signedIn) return null;

  let label = "Biblioteca lista";
  let mode: "idle" | "syncing" | "offline" | "error" = "idle";

  if (isSyncing) {
    label = "Sincronizando…";
    mode = "syncing";
  } else if (syncError && hasCache) {
    label = "Sin conexión · caché";
    mode = "offline";
  } else if (syncError && !hasCache) {
    label = "Error de sync";
    mode = "error";
  } else if (lastSyncAt) {
    label = `Actualizado ${formatAgo(lastSyncAt)}`;
    mode = "idle";
  }

  const title =
    syncError && !isSyncing
      ? `YouTube Music: ${syncError}`
      : mode === "syncing"
        ? "Sincronizando biblioteca de YouTube Music…"
        : lastSyncAt
          ? `Última sync: ${new Date(lastSyncAt).toLocaleString()}`
          : "Biblioteca de YouTube Music";

  return (
    <div className={`sync-indicator sync-indicator--${mode}`} title={title}>
      <span className={`sync-indicator-dot ${mode === "syncing" ? "pulse" : ""}`} />
      <span className="sync-indicator-label">{label}</span>
    </div>
  );
}
