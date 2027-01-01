import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { type TestContext } from "node:test";
import { isCoraxEvent, remoteRef } from "@corax/protocol";
import type { SqliteStore } from "../../src/persistence/sqlite-store.js";
import { LegacyApiProviders } from "./legacy-api.js";
import { sameNameProjects } from "./same-name-projects.js";
import { waitForMessage } from "./runner-server.js";

export function answer() {
  return Response.json({
    model: "reader",
    choices: [
      {
        index: 0,
        finish_reason: "stop",
        message: { role: "assistant", content: "answer B" },
      },
    ],
  });
}
type Respond = (signal: AbortSignal) => Response | Promise<Response>;
function project(t: TestContext) {
  const { a, b, launch } = sameNameProjects(t);
  let key: string | undefined;
  const requests: string[] = [];
  const open = async (respond: Respond = answer) => {
    let store!: SqliteStore;
    const runner = await launch(
      a,
      b,
      (path) =>
        new LegacyApiProviders(
          path,
          () => ({
            getPassword: () => key ?? null,
            setPassword: (v) => {
              key = v;
            },
            deletePassword: () => false,
          }),
          async (url, init) => {
            if (String(url).endsWith("/models"))
              return Response.json({ data: [{ id: "reader" }] });
            requests.push(String(init?.body));
            assert(init?.signal);
            return respond(init.signal);
          },
        ),
      (db) => {
        store = db;
      },
    );
    const terminal = (type = "turn.completed") =>
      waitForMessage(
        runner.socket,
        (m) => isCoraxEvent(m.event) && m.event.type === type,
      );
    return { ...runner, store, terminal };
  };
  return { a, open, requests };
}
export async function restarted(
  t: TestContext,
  first: "api" | "native" = "native",
  respond?: Respond,
) {
  const { a, open, requests } = project(t);
  const f = await open();
  const { providers } = await f.send({
    type: "provider.manage",
    action: "save",
    baseUrl: "https://fixture.invalid/v1",
    name: "Reader",
    key: randomUUID(),
  });
  assert(providers);
  const target = remoteRef(providers.providers[0].id, "reader");
  const { sessionId, threadId } = await f.send({ type: "session.create" });
  assert(sessionId && threadId);
  const done = f.terminal();
  const { turnId } = await f.send({
    type: "turn.send",
    sessionId,
    main: first === "api" ? target : "codex",
    text: "opening question",
    messageId: randomUUID(),
  });
  assert(turnId);
  if (first === "native") f.agent.finish(turnId);
  await done;
  const r = await open(respond);
  const binding = r.store.bindings.latest(sessionId);
  assert(binding?.state === "detached");
  assert.equal(binding.head, first === "native" ? turnId : undefined);
  const offer = await r.send({ type: "agent.handoff", sessionId, target });
  assert(offer.handoff);
  const command = {
    type: "turn.send",
    sessionId,
    main: target,
    text: "another question",
    messageId: randomUUID(),
    handoff: offer.handoff.digest,
  } as const;
  return {
    a,
    open,
    requests,
    r,
    stopRunner: r.stopRunner,
    binding,
    sessionId,
    threadId,
    command,
    offer,
  };
}

export function requestSummary() {
  return Response.json({
    model: "reader",
    choices: [
      {
        index: 0,
        finish_reason: "tool_calls",
        message: {
          role: "assistant",
          tool_calls: [
            {
              type: "function",
              id: "call_read",
              function: { name: "corax_read_handoff", arguments: "{}" },
            },
          ],
        },
      },
    ],
  });
}
