import { useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { useStore } from "../lib/store";

function isTypingTarget(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  const tag = el.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  return el.isContentEditable;
}

/**
 * Global shortcuts — Apple Music-like, cheap (one listener).
 * Space play/pause · Ctrl/Cmd+L search · Ctrl/Cmd+E expand · arrows volume/seek
 */
export function useKeyboardShortcuts(enabled: boolean) {
  const navigate = useNavigate();

  useEffect(() => {
    if (!enabled) return;

    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      const typing = isTypingTarget(e.target);
      const mod = e.metaKey || e.ctrlKey;

      if (mod && e.key.toLowerCase() === "l") {
        e.preventDefault();
        navigate("/search");
        requestAnimationFrame(() => {
          const input = document.querySelector<HTMLInputElement>(".search-bar input, .home-search input");
          input?.focus();
          input?.select();
        });
        return;
      }

      if (mod && e.key.toLowerCase() === "e") {
        e.preventDefault();
        const s = useStore.getState();
        if (s.isExpanded) s.collapsePlayer();
        else if (s.current) s.expandPlayer();
        return;
      }

      if (typing) return;

      if (e.code === "Space") {
        e.preventDefault();
        useStore.getState().togglePlay();
        return;
      }

      if (e.key === "ArrowRight" && mod) {
        e.preventDefault();
        useStore.getState().next();
        return;
      }
      if (e.key === "ArrowLeft" && mod) {
        e.preventDefault();
        useStore.getState().prev();
        return;
      }

      if (e.key === "ArrowUp" && mod) {
        e.preventDefault();
        const v = useStore.getState().volume;
        useStore.getState().setVolume(Math.min(100, v + 5));
        return;
      }
      if (e.key === "ArrowDown" && mod) {
        e.preventDefault();
        const v = useStore.getState().volume;
        useStore.getState().setVolume(Math.max(0, v - 5));
      }
    };

    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [enabled, navigate]);
}
