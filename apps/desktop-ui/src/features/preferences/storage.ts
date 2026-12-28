import {
  decodePreferencesJson,
  defaultPreferences,
  encodePreferences,
  type DesktopPreferences,
} from "./model.js";

const desktopPreferencesKey = "corax.desktop.preferences.v1";
const isolated =
  import.meta.env?.DEV && import.meta.env.VITE_CORAX_WINDOW_TEST === "1";
type Store = Pick<Storage, "getItem" | "setItem">;

export function readDesktopPreferences(store?: Store) {
  try {
    const raw = isolated
      ? null
      : (store ?? window.localStorage).getItem(desktopPreferencesKey);
    return {
      preferences:
        raw === null ? defaultPreferences : decodePreferencesJson(raw),
      failed: false,
    };
  } catch {
    return { preferences: defaultPreferences, failed: true };
  }
}
export function writeDesktopPreferences(
  preferences: DesktopPreferences,
  store?: Store,
): boolean {
  try {
    if (!isolated)
      (store ?? window.localStorage).setItem(
        desktopPreferencesKey,
        encodePreferences(preferences),
      );
    return true;
  } catch {
    return false;
  }
}
