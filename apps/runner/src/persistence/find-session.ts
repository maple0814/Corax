import type { PersistenceStore } from "./store-port.js";
export function findSession(
  store: PersistenceStore | undefined,
  workspace: string,
  id: string,
) {
  return store?.findSession
    ? store.findSession(workspace, id)
    : store?.listSessions(workspace).find((s) => s.id === id);
}
