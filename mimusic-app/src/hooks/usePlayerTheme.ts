import { useCallback, useEffect, useState } from "react";
import {
  getPlayerTheme,
  nextPlayerTheme,
  setPlayerTheme,
  subscribePlayerTheme,
  type PlayerTheme,
} from "../lib/prefs";

type PlayerThemeApi = {
  theme: PlayerTheme;
  themeClass: string;
  setTheme: (theme: PlayerTheme) => void;
  cycleTheme: () => void;
};

export function usePlayerTheme(): PlayerThemeApi {
  const [theme, setTheme] = useState<PlayerTheme>(() => getPlayerTheme());

  useEffect(() => subscribePlayerTheme(setTheme), []);

  const cycleTheme = useCallback(() => {
    setPlayerTheme(nextPlayerTheme(getPlayerTheme()));
  }, []);

  return {
    theme,
    themeClass: `player-theme-${theme}`,
    setTheme: setPlayerTheme,
    cycleTheme,
  };
}
