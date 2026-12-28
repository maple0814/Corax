import { useCallback, useRef, useState } from "react";
import {
  defaultPreferences,
  type AppearancePreferences,
  type DesktopPreferences,
  type GeneralPreferences,
} from "./model.js";
import { readDesktopPreferences, writeDesktopPreferences } from "./storage.js";

export type PreferenceUpdates = {
  general: (change: Partial<GeneralPreferences>) => void;
  appearance: (change: Partial<AppearancePreferences>) => void;
  resetAppearance: () => void;
};

export function usePreferences(): {
  preferences: DesktopPreferences;
  storageFailed: boolean;
  updates: PreferenceUpdates;
} {
  const [initial] = useState(() => readDesktopPreferences());
  const [preferences, setPreferences] = useState(initial.preferences);
  const preferencesRef = useRef(preferences);
  const [storageFailed, setStorageFailed] = useState(initial.failed);

  const commit = useCallback((next: DesktopPreferences) => {
    preferencesRef.current = next;
    setPreferences(next);
    setStorageFailed(!writeDesktopPreferences(next));
  }, []);

  const updateGeneral = useCallback(
    (change: Partial<GeneralPreferences>) => {
      const current = preferencesRef.current;
      commit({ ...current, general: { ...current.general, ...change } });
    },
    [commit],
  );

  const updateAppearance = useCallback(
    (change: Partial<AppearancePreferences>) => {
      const current = preferencesRef.current;
      commit({
        ...current,
        appearance: { ...current.appearance, ...change },
      });
    },
    [commit],
  );

  const resetAppearance = useCallback(() => {
    const current = preferencesRef.current;
    commit({ ...current, appearance: defaultPreferences.appearance });
  }, [commit]);

  return {
    preferences,
    storageFailed,
    updates: {
      general: updateGeneral,
      appearance: updateAppearance,
      resetAppearance,
    },
  };
}
