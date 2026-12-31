import { questionTitle } from "../persistence/question-title.js";
import { randomUUID } from "node:crypto";
import {
  isAnchor,
  isImportedHistory,
  isMaterials,
  type ContextReference,
  type Anchor,
  type TranscriptMessage,
  type DeskResult,
} from "@corax/protocol";
import type { PersistenceStore } from "../persistence/store-port.js";
import type { SessionEventSink } from "../orchestration/session-port.js";
import { internalPrompt } from "../security/history-visibility.js";
export function publicThrough(
  store: PersistenceStore,
  workspace: string,
  anchor: Anchor,
  onlyPoint = false,
) {
  const { group, thread, seq, message } = anchor;
  const db = store.desk;
  if (
    !db ||
    store.findSession?.(workspace, group)?.threadId !== thread ||
    !store.transcriptPage
  )
    throw Error("desk_scope");
  const source = db.get(group, "parent");
  if (
    source &&
    (source.workspace !== workspace ||
      source.thread !== thread ||
      !isAnchor(source.anchor) ||
      typeof source.truncated !== "boolean")
  )
    throw Error("desk_scope");
  let before: number | undefined,
    found = false,
    truncated = source?.truncated === true;
  const list: TranscriptMessage[] = [];
  for (let i = 0; i < 512; i++) {
    const page = store.transcriptPage(workspace, group, thread, before);
    const end = found
      ? page.messages.length
      : page.messages.findIndex((m) => m.id === message && m.firstSeq === seq) +
        1;
    if (end > 0) {
      found = true;
      list.unshift(...page.messages.slice(0, end));
    }
    if (page.complete || (found && onlyPoint)) break;
    if (list.length >= 128) {
      truncated = true;
      break;
    }
    if (!page.beforeSeq || page.beforeSeq === before || i === 511)
      throw Error("desk_limit");
    before = page.beforeSeq;
  }
  const last = list.at(-1);
  if (!found || !last || last.streaming || last.incomplete)
    throw Error("desk_scope");
  const allowed = (m: TranscriptMessage) =>
    m.imported || db.confirmed(group, m.id, m.firstSeq);
  if (last.role === "user" && !allowed(last)) throw Error("desk_scope");
  const question = [...list].reverse().find((m) => m.role === "user");
  if (
    !last.text.trim() ||
    internalPrompt(last.text) ||
    (!last.imported &&
      (!question || !allowed(question) || internalPrompt(question.text)))
  )
    throw Error("desk_scope");
  return { list, last, allowed, partial: truncated };
}
export function forkAt(
  store: PersistenceStore,
  workspace: string,
  emit: SessionEventSink,
  anchor: Anchor,
  mode: "answer" | "branch" | "edit",
): DeskResult {
  const { group } = anchor;
  const db = store.desk;
  if (!db) throw Error("desk_scope");
  const { list, last, allowed, partial } = publicThrough(
    store,
    workspace,
    anchor,
  );
  let truncated = partial;
  const answer = mode !== "branch";
  let prompt: string | undefined;
  let materials: ContextReference[] | undefined;
  if (answer) {
    if (last.imported) throw Error("desk_scope");
    if (mode === "edit") {
      if (last.role !== "user") throw Error("desk_scope");
    } else {
      if (last.role !== "assistant" || !last.replyTurnId)
        throw Error("desk_scope");
      while (list.at(-1)?.role === "assistant") list.pop();
    }
    const question = list.pop();
    if (
      !question ||
      question.role !== "user" ||
      question.imported ||
      !question.text.trim() ||
      question.text.length > 65536 ||
      !allowed(question) ||
      question.text.trimStart().startsWith("/") ||
      internalPrompt(question.text)
    )
      throw Error("desk_scope");
    prompt = question.text;
    const saved = db.get(group, "ref:" + question.id);
    if (saved) {
      if (!isMaterials(saved.items)) throw Error("desk_invalid");
      materials = saved.items;
    }
  }
  const id = randomUUID(),
    threadId = randomUUID();
  const messages: { role: "assistant" | "user"; text: string }[] = [];
  let include = false;
  for (const m of list) {
    if (m.role === "user") include = !!allowed(m) && !internalPrompt(m.text);
    if (
      !include ||
      m.incomplete ||
      m.streaming ||
      !m.text.trim() ||
      internalPrompt(m.text)
    ) {
      if (!answer && m === last) throw Error("desk_scope");
      truncated = true;
      continue;
    }
    if (m.text.length > 8192) truncated = true;
    messages.push({
      role: m.role,
      text: m.text.slice(0, 8192).replace(/[\uD800-\uDBFF]$/, ""),
    });
  }
  if (!answer && !messages.length) throw Error("desk_scope");
  const payload = { head: id, truncated, messages };
  while (messages.length && !isImportedHistory({ ...payload })) {
    messages.shift();
    while (messages[0]?.role === "assistant") messages.shift();
    payload.truncated = true;
  }
  if (!isImportedHistory(payload) || (!answer && !messages.length))
    throw Error("desk_limit");
  db.set(
    id,
    "parent",
    {
      workspace,
      thread: threadId,
      anchor,
      truncated: payload.truncated,
      reanswer: answer,
    },
    0,
  );
  emit("history.forked", { id, threadId }, payload);
  const title = questionTitle(
    messages.find((m) => m.role === "user")?.text ?? prompt,
  );
  if (title) store.renameSession?.(workspace, id, threadId, "⑂ " + title);
  return {
    kind: "fork",
    group: id,
    thread: threadId,
    prompt,
    materials,
    truncated: payload.truncated,
  };
}
