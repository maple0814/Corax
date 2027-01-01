import type { DatabaseSync } from "node:sqlite";
import { isBoardRun, isModelSelection, type BoardRun } from "@corax/protocol";
import { decodeEventRow } from "./event-row.js";

// Project only the last observed main turn. A missing terminal is never proof of a live process.
export function boardRunReader(db: DatabaseSync) {
  const latest = db.prepare(
    `SELECT * FROM event WHERE session_id=? AND thread_id=? AND type='turn.started' ORDER BY seq DESC LIMIT 1`,
  );
  const terminal = db.prepare(
    `SELECT * FROM event WHERE session_id=? AND thread_id=? AND turn_id=? AND seq>? AND type IN ('turn.completed','turn.failed','turn.interrupted') ORDER BY seq LIMIT 2`,
  );
  return (id: string, thread: string): BoardRun | undefined => {
    try {
      const row = latest.get(id, thread);
      if (!row) return;
      const start = decodeEventRow(row);
      const { main, source, stationName, nativeSelection, model, status } =
        start.payload;
      if (
        !start.turnId ||
        start.itemId ||
        status !== "running" ||
        source !== (main === "codex" ? "native" : "api")
      )
        return;
      const ends = terminal.all(id, thread, start.turnId, start.seq);
      const end = ends.length === 1 ? decodeEventRow(ends[0]) : undefined;
      const value = {
        version: 1,
        main,
        turn: start.turnId,
        firstSeq: start.seq,
        model:
          source === "native" && isModelSelection(nativeSelection)
            ? nativeSelection.id
            : (model ?? null),
        ...(stationName !== undefined ? { stationName } : {}),
        start: start.occurredAt,
        updated: end?.occurredAt ?? start.occurredAt,
        state: end?.type.slice(5) ?? "unknown",
      };
      if (isBoardRun(value)) return value;
    } catch {
      // Corrupt historical facts must not block opening the conversation list.
      return;
    }
  };
}
