import { nativeKey, record } from "@corax/protocol";

// A native child requires the explicit spawn source. Parent-like outer fields
// alone cannot establish that Codex actually delegated a thread.
export function matchesSpawnSource(source: unknown, parent: string) {
  return (
    record(source) &&
    record(source.subAgent) &&
    record(source.subAgent.thread_spawn) &&
    source.subAgent.thread_spawn.parent_thread_id === parent
  );
}

// Root-turn validation applies to child notifications and to delegated/root
// observations. Missing/null values remain compatible with older Codex
// notifications; an explicit value must match the owner that accepted it.
export function matchesRootTurn(turn: unknown, expected: string | undefined) {
  if (turn === undefined) return true;
  if (!record(turn)) return false;
  const root = turn.rootTurnId;
  return root == null || (nativeKey(root) && root === expected);
}
