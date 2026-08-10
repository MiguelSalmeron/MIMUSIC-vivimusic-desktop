import { useEffect } from "react";
import { NavLink } from "react-router-dom";
import { Home, Search, Heart, Clock, ListMusic, Mic, User } from "lucide-react";
import { useStore } from "../lib/store";
import { SyncIndicator } from "./SyncIndicator";

const items = [
  { to: "/", label: "Inicio", icon: Home, end: true },
  { to: "/search", label: "Buscar", icon: Search, end: false },
  { to: "/favorites", label: "Favoritos", icon: Heart, end: false },
  { to: "/history", label: "Historial", icon: Clock, end: false },
  { to: "/playlists", label: "Playlists", icon: ListMusic, end: false },
  { to: "/account", label: "Cuenta", icon: User, end: false },
];

export function Sidebar() {
  const ytmusic = useStore((s) => s.ytmusic);
  const refreshYtmusic = useStore((s) => s.refreshYtmusic);
  const openKaraoke = useStore((s) => s.openKaraoke);

  useEffect(() => {
    refreshYtmusic();
  }, [refreshYtmusic]);

  // refresh ytmusic status periodically so the indicator updates when the user
  // signs in from another window or completes the OAuth flow.
  useEffect(() => {
    const id = setInterval(() => {
      refreshYtmusic();
    }, 15000);
    return () => clearInterval(id);
  }, [refreshYtmusic]);

  const signedIn = ytmusic?.signed_in ?? false;
  const accountLabel = ytmusic?.account?.name || ytmusic?.account?.email || null;

  return (
    <aside className="sidebar">
      <div className="logo">MIMUSIC</div>
      <SyncIndicator />
      {items.map((it) => (
        <NavLink
          key={it.to}
          to={it.to}
          end={it.end}
          className={({ isActive }) => `nav-item ${isActive ? "active" : ""}`}
        >
          <it.icon size={19} />
          <span className="nav-label">{it.label}</span>
          {it.to === "/playlists" && (
            <span
              className={`ytmusic-dot ${signedIn ? "on" : "off"}`}
              title={signedIn ? `YouTube Music conectado${accountLabel ? ` como ${accountLabel}` : ""}` : "YouTube Music sin conectar — ver Cuenta"}
            />
          )}
        </NavLink>
      ))}

      {/* Karaoke opens an in-app overlay, not a route */}
      <button
        className="nav-item karaoke-nav"
        onClick={openKaraoke}
        title="Abrir Karaoke"
      >
        <Mic size={19} />
        <span className="nav-label">Karaoke</span>
      </button>
    </aside>
  );
}
