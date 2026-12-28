export type NativeRound = {
  id: string;
  status?: "completed" | "failed" | "interrupted";
  publicDigest?: string;
};

export type NativePublicReceipt = { nativeId: string; digest: string };

export type NativeSequence = {
  after?: string;
  rounds: Iterable<NativeRound>;
};

// The imported prefix has its own receipt. Match the exact interval after
// that prefix, stopping before any new turns proposed for explicit import.
export function matchesSequence(
  turns: readonly Record<string, unknown>[],
  through: number,
  sequence: NativeSequence,
  digestOf: (turn: Record<string, unknown>) => string,
) {
  const { after, rounds } = sequence;
  let next = after ? turns.findIndex((turn) => turn.id === after) + 1 : 0;
  if (after && !next) return false;
  for (const { id, status, publicDigest } of rounds) {
    const turn = turns[next++];
    if (turn?.id !== id || (status && turn.status !== status)) return false;
    if (publicDigest !== undefined && digestOf(turn) !== publicDigest)
      return false;
  }
  return next === through;
}
