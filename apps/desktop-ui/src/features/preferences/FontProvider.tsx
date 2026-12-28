import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { invoke } from "@tauri-apps/api/core";
import { decodeCatalog, type FontCatalog } from "./font-catalog.js";

const initial: FontCatalog = { status: "idle", rows: [] };
const Fonts = createContext<{
  catalog: FontCatalog;
  load: (force?: boolean) => void;
}>({ catalog: initial, load: () => {} });

export function FontProvider({ children }: { children: ReactNode }) {
  const [catalog, setCatalog] = useState(initial);
  const active = useRef(false);
  const status = useRef(initial.status);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  const load = useCallback((force = false) => {
    if (status.current === "loading" || (!force && status.current !== "idle"))
      return;
    status.current = "loading";
    setCatalog((previous) => ({ ...previous, status: "loading" }));
    void invoke<unknown>("list_system_fonts")
      .then(decodeCatalog)
      .catch(() => [])
      .then((rows) => {
        if (!active.current) return;
        status.current = rows.length ? "ready" : "failed";
        setCatalog({ status: status.current, rows });
      });
  }, []);
  return <Fonts value={{ catalog, load }}>{children}</Fonts>;
}
export function useSystemFonts(needed = true) {
  const value = useContext(Fonts);
  const { load } = value;
  useEffect(() => {
    if (needed) load();
  }, [needed, load]);
  return value;
}
