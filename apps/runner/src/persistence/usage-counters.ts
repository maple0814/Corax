import {
  isObservation,
  isRemoteRef,
  isRemoteModel,
  type Counter,
  type Usage,
} from "@corax/protocol";
import type { DatabaseSync } from "node:sqlite";
import { redactSensitiveText } from "../security/redaction.js";
export function counters(db: DatabaseSync, owner: string, since: number) {
  const rows = db
    .prepare(
      `SELECT seq,session_id,turn_id,type,payload_json,occurred_at FROM event WHERE session_id IN (SELECT conversation_id FROM conversation WHERE workspace_id=?) AND type IN ('turn.started','agent.observed') ORDER BY seq DESC LIMIT 4097`,
    )
    .all(owner);
  let partial = rows.length > 4096;
  const starts = new Map<
      string,
      { model: string; provider: string; agent: string }
    >(),
    missing = new Map<string, Counter>(),
    prior = new Map<string, Usage>(),
    results = new Map<string, Counter>();
  // Read at most one additional observation window for baseline receipts. For
  // untouched sessions the session index proves absence without a journal scan.
  const cutoff = rows[4095]?.seq;
  let budget = 4096;
  const baselines = new Map<string, boolean>();
  const previous = db.prepare(
    `SELECT payload_json FROM event WHERE session_id=? AND seq<? AND type='agent.observed' ORDER BY seq DESC LIMIT ?`,
  );
  function fillBaseline(session: string) {
    if (baselines.has(session)) return baselines.get(session);
    const limit = Math.min(256, budget);
    const older = previous.all(session, cutoff!, limit + 1);
    budget -= Math.min(limit, older.length);
    let complete = older.length <= limit;
    for (const row of older.slice(0, limit)) {
      try {
        const observed: unknown = JSON.parse(String(row.payload_json));
        if (!isObservation(observed)) {
          complete = false;
          continue;
        }
        if (
          observed.kind !== "usage" &&
          !(observed.kind === "reporter" && observed.phase === "usage")
        )
          continue;
        const id = JSON.stringify([session, observed.nativeThread]);
        if (!prior.has(id)) prior.set(id, observed.usage);
      } catch {
        complete = false;
      }
    }
    baselines.set(session, complete);
    return complete;
  }
  const label = (value: unknown) =>
    isRemoteModel(value) && redactSensitiveText(value) === value ? value : "";
  for (const row of rows.slice(0, 4096).reverse()) {
    const at = Date.parse(String(row.occurred_at));
    if (!Number.isFinite(at)) {
      partial = true;
      continue;
    }
    const key = JSON.stringify([row.session_id, row.turn_id]);
    let p: unknown;
    try {
      p = JSON.parse(String(row.payload_json));
    } catch {
      partial = true;
      continue;
    }
    if (row.type === "turn.started") {
      if (
        !p ||
        typeof p !== "object" ||
        !("source" in p) ||
        (p.source !== "native" && p.source !== "api")
      )
        continue;
      const fields = p as Record<string, unknown>;
      const provider = isRemoteRef(fields.main) ? fields.main.slice(7, 43) : "";
      starts.set(key, {
        model: label(fields.model),
        provider,
        agent:
          fields.runtime === "claude"
            ? "Claude Code"
            : fields.runtime === "gemini"
              ? "Gemini CLI"
              : p.source === "api"
                ? "API"
                : "Codex",
      });
      if (fields.nativeMode !== "compact")
        missing.set(key, {
          ...starts.get(key)!,
          at,
          input: null,
          output: null,
          total: null,
        });
      continue;
    }
    if (!isObservation(p)) {
      partial = true;
      continue;
    }
    const start = starts.get(key);
    if (p.kind === "api") {
      if (!start || start.agent === "Codex") {
        partial = true;
        continue;
      }
      if (p.responses.length) missing.delete(key);
      p.responses.forEach((r, i) => {
        results.set(key + ":" + i, {
          ...start,
          model: label(r.model) || start.model,
          at,
          input: r.usage?.input ?? null,
          output: r.usage?.output ?? null,
          total: r.usage?.total ?? null,
        });
      });
      continue;
    }
    if (
      p.kind === "child" ||
      p.kind === "compacted" ||
      (p.kind === "reporter" && p.phase !== "usage")
    )
      continue;
    const usage = p.usage,
      id = JSON.stringify([row.session_id, p.nativeThread]);
    const complete =
      rows.length <= 4096 || fillBaseline(String(row.session_id));
    const prev = prior.get(id);
    if (prev && prev.total > usage.total) {
      partial = true;
      continue;
    }
    prior.set(id, usage);
    const token = JSON.stringify([id, p.nativeTurn]),
      old = results.get(token);
    if (!prev && !complete) {
      partial = true;
      continue;
    }
    const delta = (
      k: "cumulativeInput" | "cumulativeOutput",
      before: number | null | undefined,
    ) => {
      const n = usage[k],
        v = prev?.[k] ?? 0;
      return n === undefined ||
        n < v ||
        (prev && prev[k] === undefined) ||
        before === null
        ? null
        : (before ?? 0) + n - v;
    };
    if (p.kind !== "reporter" && !p.origin) missing.delete(key);
    results.set(token, {
      agent:
        p.kind === "reporter"
          ? "Reporter"
          : p.origin
            ? "Worker"
            : (start?.agent ?? ""),
      provider:
        p.kind === "reporter" || p.origin ? "" : (start?.provider ?? ""),
      model:
        p.kind === "reporter"
          ? label(p.model)
          : p.origin
            ? ""
            : (start?.model ?? ""),
      at,
      input: delta("cumulativeInput", old?.input),
      output: delta("cumulativeOutput", old?.output),
      total: (old?.total ?? 0) + usage.total - (prev?.total ?? 0),
    });
  }
  const all = [...results.values(), ...missing.values()]
    .filter((r) => r.at >= since)
    .sort((a, b) => b.at - a.at);
  return {
    kind: "counters" as const,
    items: all.slice(0, 512),
    partial: partial || all.length > 512 || all.some((r) => r.total === null),
  };
}
