import {
  isDeskResult,
  isReadingState,
  type DeskRequest,
  type DeskResult,
} from "@corax/protocol";
import type { DeskRecords } from "../persistence/desk-records.js";
import { redactSensitiveText } from "../security/redaction.js";

type Request = Extract<
  DeskRequest,
  { kind: "resumeState" | "draft" | "reading" }
>;
export function resumeState(db: DeskRecords, req: Request): DeskResult {
  const { kind, group, thread } = req;
  if (kind === "draft") {
    const old = db.get(group, "draft");
    if (old && old.thread !== thread) throw Error("desk_scope");
    const stored = redactSensitiveText(req.text, 65536) === req.text;
    const revision = req.revision + 1;
    db.set(
      group,
      "draft",
      { thread, revision, text: stored ? req.text : "" },
      req.revision,
    );
    return { kind, group, thread, revision, stored };
  }
  const reading = db.get(group, "reading");
  if (reading && (reading.thread !== thread || !isReadingState(reading.state)))
    throw Error("desk_scope");
  const state =
    reading && isReadingState(reading.state)
      ? reading.state
      : { point: null, seen: 0 };
  if (kind === "reading") {
    if (req.state.seen > db.through(group, thread)) throw Error("desk_scope");
    const seen = Math.max(state.seen, req.state.seen);
    db.set(group, "reading", {
      thread,
      state: { point: req.state.point, seen },
    });
    return { kind, group, thread, seen };
  }
  const draft = db.get(group, "draft") ?? { thread, revision: 0, text: "" };
  const result = {
    kind,
    group,
    thread,
    state,
    text: draft.text,
    revision: draft.revision,
  };
  if (
    draft.thread !== thread ||
    !isDeskResult(result) ||
    result.kind !== "resumeState" ||
    redactSensitiveText(result.text, 65536) !== result.text
  )
    throw Error("desk_scope");
  return result;
}
