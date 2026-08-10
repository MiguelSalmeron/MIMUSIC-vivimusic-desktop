import { useEffect } from "react";
import { HashRouter, Routes, Route, useLocation } from "react-router-dom";
import { Sidebar } from "./components/Sidebar";
import { PlayerBar } from "./components/PlayerBar";
import { ExpandedPlayer } from "./components/ExpandedPlayer";
import { KaraokeOverlay } from "./components/KaraokeOverlay";
import { ToastHost } from "./components/ToastHost";
import { HomeView } from "./views/HomeView";
import { SearchView } from "./views/SearchView";
import { FavoritesView } from "./views/FavoritesView";
import { HistoryView } from "./views/HistoryView";
import { PlaylistsView } from "./views/PlaylistsView";
import { SyncView } from "./views/SyncView";
import { PipPlayerView } from "./views/PipPlayerView";
import { AccountView } from "./views/AccountView";
import { useStore } from "./lib/store";
import "./styles.css";

function AppContent() {
  const location = useLocation();
  const isPip = location.pathname === "/pip";

  if (isPip) {
    return (
      <Routes>
        <Route path="/pip" element={<PipPlayerView />} />
      </Routes>
    );
  }

  return (
    <>
      <div className="app">
        <Sidebar />
        <Routes>
          <Route path="/" element={<HomeView />} />
          <Route path="/search" element={<SearchView />} />
          <Route path="/favorites" element={<FavoritesView />} />
          <Route path="/history" element={<HistoryView />} />
          <Route path="/playlists" element={<PlaylistsView />} />
          <Route path="/sync" element={<SyncView />} />
          <Route path="/account" element={<AccountView />} />
        </Routes>
        <PlayerBar />
      </div>
      <ExpandedPlayer />
      <KaraokeOverlay />
      <ToastHost />
    </>
  );
}

function App() {
  const init = useStore((s) => s.init);
  useEffect(() => {
    init();
  }, [init]);

  return (
    <HashRouter>
      <AppContent />
    </HashRouter>
  );
}

export default App;
