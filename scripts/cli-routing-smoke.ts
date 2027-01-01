import { codexResponse } from "./fixtures/codex-response.js";
import { join } from "node:path";
import {
  mkdirSync,
  readdirSync,
  existsSync,
  unlinkSync,
  writeFileSync,
  readFileSync,
} from "node:fs";
import type { CliScope } from "../apps/runner/src/codex/relay.js";
import { createServer } from "node:http";
import { once } from "node:events";
import { randomUUID } from "node:crypto";

import assert from "node:assert/strict";
import { Providers } from "../apps/runner/src/providers/service.js";
import {
  openFixture,
  sendCommand,
} from "../apps/runner/test/fixtures/runner-server.js";
import {
  emptyManagedSettings,
  isCoraxCommandResultEnvelope,
  remoteRef,
} from "@corax/protocol";
import { record, isCoraxEvent, type ChatPermissionMode } from "@corax/protocol";
const keys = new Map<string, string>();
class IsolatedConversation extends Providers {
  override attachWorkspace(scope: CliScope) {
    const codexUserHome = join(scope.workspace, "..", "fixture-codex");
    mkdirSync(codexUserHome, { recursive: true });
    super.attachWorkspace({ ...scope, codexUserHome });
  }
}
const fixture = await openFixture(
  undefined,
  (path) =>
    new IsolatedConversation(path, (id) => ({
      getPassword: () => keys.get(id) ?? null,
      setPassword: (value) => {
        keys.set(id, value);
      },
      deletePassword: () => keys.delete(id),
    })),
);
const send = async (command: import("@corax/protocol").CoraxCommand) => {
  const result: unknown = await sendCommand(fixture, randomUUID(), command);
  if (!isCoraxCommandResultEnvelope(result))
    throw Error("Invalid result for " + command.type);
  if (!result.ok) throw Error(command.type + " " + result.error?.code);
  return result;
};
function waitForTurn(sessionId: string, expected = "turn.completed") {
  const terminal = new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(Error("Missing terminal event"));
    }, 20000);
    function event(data: Buffer) {
      const msg: unknown = JSON.parse(data.toString());
      if (
        !record(msg) ||
        !record(msg.event) ||
        msg.event.sessionId !== sessionId ||
        !["turn.completed", "turn.failed", "turn.interrupted"].includes(
          String(msg.event.type),
        )
      )
        return;
      clearTimeout(timer);
      fixture.socket.off("message", event);
      if (msg.event.type === expected) resolve();
      else
        reject(
          Error(
            "Turn failed " +
              (record(msg.event.payload) ? msg.event.payload.code : "unknown"),
          ),
        );
    }
    fixture.socket.on("message", event);
  });
  void terminal.catch(() => {});
  return terminal;
}
let notifyPending: (() => void) | undefined;
let toolRequested = false;
let reviews = 0;
const calls: string[] = [];
const model = "gpt-5.4";
function station(name: string) {
  const key = randomUUID();
  const server = createServer(async (req, res) => {
    if (req.url === "/v1/models") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ data: [{ id: model }] }));
      return;
    }
    if (req.url === "/v1/messages") {
      res.writeHead(404);
      res.end();
      return;
    }
    let body = "";
    for await (const part of req) body += part;
    const json: unknown = JSON.parse(body);
    if (
      req.url !== "/v1/responses" ||
      req.headers.authorization !== "Bearer " + key ||
      !record(json) ||
      json.model !== model ||
      json.stream !== true
    ) {
      res.writeHead(400);
      res.end();
      return;
    }
    if (Array.isArray(json.input)) {
      assert.ok(!body.includes("[corax-turn:"));
      calls.push(name);
      if (name === "A" && notifyPending) {
        notifyPending();
        notifyPending = undefined;
        return;
      }
    }
    const reviewer =
      record(json.text) &&
      record(json.text.format) &&
      json.text.format.type === "json_schema";
    if (reviewer) reviews++;
    const tool = toolRequested && !reviewer;
    toolRequested = false;
    const reply = reviewer
      ? JSON.stringify({ outcome: "deny", rationale: "fixture" })
      : "reply-" + name;
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    res.end(codexResponse(model, reply, tool));
  });
  return { name, key, server };
}
const a = station("A"),
  b = station("B");
try {
  for (const site of [a, b]) {
    site.server.listen(0, "127.0.0.1");
    await once(site.server, "listening");
  }
  const profiles = new Map<string, string>();
  const targets = [];
  for (const site of [a, b]) {
    const address = site.server.address();
    assert.ok(address && typeof address === "object");
    const result = await send({
      type: "provider.manage",
      action: "save",
      name: site.name,
      key: site.key,
      baseUrl: "http://127.0.0.1:" + address.port + "/v1",
    });
    const p = result.providers!.providers.find((x) => x.name === site.name)!;
    const verified = await send({
      type: "provider.manage",
      action: "check-model",
      version: 1,
      id: p.id,
      model,
      requestId: randomUUID(),
      revision: p.routing!.revision,
    });
    assert.equal(
      verified.providers!.providers.find((x) => x.id === p.id)?.routing
        ?.checks[0]?.status,
      "passed",
    );
    const ref = remoteRef(p.id, model, "codex");
    const profile = verified.providers!.providers.find((x) => x.id === p.id)
      ?.routing?.codexProfile;
    if (profile) profiles.set(ref, profile.instanceId);
    targets.push(ref);
  }
  const recorded: string[] = [];
  fixture.socket.on("message", (data) => {
    const msg: unknown = JSON.parse(data.toString());
    if (
      record(msg) &&
      record(msg.event) &&
      msg.event.type === "turn.started" &&
      record(msg.event.payload) &&
      typeof msg.event.payload.stationName === "string"
    )
      recorded.push(msg.event.payload.stationName);
  });
  const sessionId = (
    await send({ type: "session.create", historySource: "corax" })
  ).sessionId!;
  for (const main of [targets[0], targets[1], targets[0]]) {
    const preview = calls.length
      ? (
          await send({
            type: "agent.handoff",
            target: main,
            historySource: "corax",
            sessionId,
          })
        ).handoff
      : undefined;
    if (calls.length)
      assert.ok(preview?.summary.includes("reply-" + calls.at(-1)));
    if (preview) {
      const before = calls.length;
      const declined = await sendCommand(fixture, randomUUID(), {
        type: "turn.send",
        sessionId,
        messageId: randomUUID(),
        historySource: "corax",
        text: "Say hello",
        main,
        selection: { id: main },
      });
      assert.equal(declined.ok, false);
      assert.equal(calls.length, before);
    }
    const terminal = waitForTurn(sessionId);
    await send({
      type: "turn.send",
      sessionId,
      messageId: randomUUID(),
      historySource: "corax",
      text: "Say hello",
      main,
      selection: { id: main },
      ...(preview ? { handoff: preview.digest } : {}),
      ...(profiles.has(main)
        ? {
            permission: {
              mode: "approval-required",
              instanceId: profiles.get(main)!,
            },
          }
        : {}),
    });
    await terminal;
  }
  assert.deepEqual(calls, ["A", "B", "A"]);
  assert.deepEqual(recorded, calls);
  const histories = readdirSync(
    join(fixture.projectRoot, "fixture-codex", "sessions"),
    { recursive: true, encoding: "utf8" },
  ).filter((file) => file.endsWith(".jsonl"));
  assert.equal(histories.length, 3);
  console.log("Persistent user threads", histories.length);
  console.log(
    "Codex CLI, exact model and independent authorization verified",
    calls,
  );
  const start = async (main: string, expected: string) => {
    const id = (await send({ type: "session.create", historySource: "corax" }))
      .sessionId!;
    const done = waitForTurn(id, expected);
    await send({
      type: "turn.send",
      sessionId: id,
      messageId: randomUUID(),
      historySource: "corax",
      text: "Say hello",
      main,
      selection: { id: main },
    });
    return { id, done };
  };
  const pending = new Promise<void>((resolve) => {
    notifyPending = resolve;
  });
  const slow = await start(targets[0], "turn.interrupted");
  await Promise.race([
    pending,
    slow.done.then(() => {
      throw Error("A did not receive the request");
    }),
  ]);
  const independent = await start(targets[1], "turn.completed");
  await independent.done;
  await send({ type: "turn.interrupt", sessionId: slow.id });
  await slow.done;
  assert.deepEqual(calls, ["A", "B", "A", "A", "B"]);
  assert.deepEqual(recorded, calls);
  console.log(
    "Unconfirmed handoff withheld, B completed while A was pending, A interrupted",
  );
  if (process.platform === "win32") {
    const [main, other] = targets;
    const instanceId = profiles.get(main);
    assert.ok(instanceId, "Missing verified Codex relay");
    assert.notEqual(instanceId, profiles.get(other));
    const group = (
      await send({ type: "session.create", historySource: "corax" })
    ).sessionId!;
    const makeCommand = (mode: ChatPermissionMode) => ({
      type: "turn.send" as const,
      sessionId: group,
      messageId: randomUUID(),
      historySource: "corax" as const,
      text: "Create marker.txt",
      main,
      selection: { id: main },
      permission: { instanceId, mode },
    });
    const warm = (
      await send({ type: "session.create", historySource: "corax" })
    ).sessionId!;
    const configPath = join(
      fixture.projectRoot,
      "fixture-codex",
      "config.toml",
    );
    const mcpMarker = join(fixture.workspace, "fixture-mcp-started");
    const program =
      "require('node:fs').writeFileSync(process.argv[1],'started')";
    const config = [
      "[mcp_servers.fixture_files]",
      "command=" + JSON.stringify(process.execPath),
      "args=" + JSON.stringify(["-e", program, mcpMarker]),
    ].join("\n");
    writeFileSync(configPath, config, { flag: "wx" });
    const managed = await send({
      type: "provider.manage",
      action: "managed",
      settings: {
        ...emptyManagedSettings(),
        profiles: [
          {
            id: randomUUID(),
            name: "Managed A",
            target: main,
            enabled: true,
            requireApproval: true,
            readOnlyWorkflows: true,
            idleSeconds: 60,
            disabledMcp: ["fixture_files", "removed_service"],
          },
        ],
        fallback: other,
        tool: main,
        summary: other,
      },
    });
    const revision = managed.providers?.managed?.revision;
    assert.equal(revision, 1);
    const refused = await sendCommand(fixture, randomUUID(), {
      ...makeCommand("full-access"),
      sessionId: warm,
    });
    assert.equal(refused.error?.code, "capability_unavailable");
    const count = () =>
      readdirSync(join(fixture.projectRoot, "fixture-codex", "sessions"), {
        recursive: true,
        encoding: "utf8",
      }).filter((file) => file.endsWith(".jsonl")).length;
    const before = count();
    const beforeCalls = calls.length;
    const times = [];
    for (let index = 0; index < 3; index++) {
      const command = {
        ...makeCommand("approval-required"),
        sessionId: warm,
        text: "Continue " + index,
      };
      const handoff = index
        ? (
            await send({
              type: "agent.handoff",
              sessionId: warm,
              target: main,
              historySource: "corax",
              continuation: command.permission,
            })
          ).handoff
        : undefined;
      if (index) {
        assert.equal(handoff?.live, true);
        assert.equal(handoff?.summary, "");
      }
      if (handoff) {
        const before = calls.length;
        const stale = await sendCommand(fixture, randomUUID(), {
          ...command,
          permission: { ...command.permission, mode: "full-access" },
          handoff: handoff.digest,
        });
        assert.equal(stale.ok, false);
        assert.equal(calls.length, before);
      }
      const terminal = waitForTurn(warm);
      const start = Date.now();
      await send({
        ...command,
        ...(handoff ? { handoff: handoff.digest } : {}),
      });
      await terminal;
      times.push(Date.now() - start);
    }
    assert.equal(count() - before, 1);
    assert.equal(calls.length - beforeCalls, 3);
    assert(!existsSync(mcpMarker));
    assert.equal(readFileSync(configPath, "utf8"), config);
    unlinkSync(configPath);
    const status = await send({ type: "session.status", sessionId: warm });
    const resource = status.runtime?.resources?.find((r) => r.kind === "codex");
    assert(resource?.state === "idle" && resource.expiresAt && status.threadId);
    assert(resource.expiresAt - Date.now() <= 60000);
    const release = {
      type: "runtime.control",
      sessionId: warm,
      threadId: status.threadId,
      generation: resource.generation,
      action: "release",
    } as const;
    await send(release);
    assert.equal(
      (await sendCommand(fixture, randomUUID(), release)).error?.code,
      "binding_changed",
    );
    assert.equal(
      (await send({ type: "session.status", sessionId: warm })).runtime
        ?.nativeSessions,
      0,
    );
    for (const [role, ref, site] of [
      ["tool", main, "A"],
      ["summary", other, "B"],
    ] as const) {
      const before = calls.length;
      const result = await send({
        type: "desk.action",
        request: {
          kind: "assist",
          role,
          ref,
          revision,
          input: "fixture input",
        },
      });
      assert(
        result.desk?.kind === "assist" &&
          result.desk.output === "reply-" + site,
      );
      assert.deepEqual(calls.slice(before), [site]);
    }
    console.log(
      "MCP disabled, stale override ignored, tool A and summary B verified",
    );
    await send({
      type: "provider.manage",
      action: "managed",
      settings: { ...emptyManagedSettings(), revision },
    });
    console.log(
      "Managed A permission cap, idle deadline, release and stale generation verified",
    );
    console.log(
      "Codex same station, 3 turns, 1 thread. Turn elapsed ms",
      times,
    );
    const stale = await sendCommand(fixture, randomUUID(), {
      ...makeCommand("full-access"),
      permission: { instanceId: profiles.get(other)!, mode: "full-access" },
    });
    assert.equal(stale.ok, false);
    const marker = join(fixture.workspace, "marker.txt");
    const events: import("@corax/protocol").CoraxEvent[] = [];
    const observe = (raw: Buffer) => {
      const frame: unknown = JSON.parse(raw.toString());
      if (
        record(frame) &&
        record(frame.event) &&
        frame.event.sessionId === group
      ) {
        if (!isCoraxEvent(frame.event))
          throw Error("invalid event " + frame.event.type);
        events.push(frame.event);
      }
    };
    fixture.socket.on("message", observe);
    async function attempt(
      mode: ChatPermissionMode,
      action: "accept" | "cancel" | "stop" | "review" | "direct",
    ) {
      const preview = events.length
        ? (
            await send({
              type: "agent.handoff",
              target: main,
              historySource: "corax",
              sessionId: group,
            })
          ).handoff
        : undefined;
      events.length = 0;
      toolRequested = true;
      const interrupted = action === "cancel" || action === "stop";
      const terminal = waitForTurn(
        group,
        interrupted ? "turn.interrupted" : "turn.completed",
      );
      await send({
        ...makeCommand(mode),
        ...(preview ? { handoff: preview.digest } : {}),
      });
      if (action !== "review" && action !== "direct") {
        const deadline = Date.now() + 10000;
        while (
          !events.some((e) => e.type === "approval.requested") &&
          Date.now() < deadline &&
          !events.some((e) => e.type === "turn.failed")
        )
          await new Promise((resolve) => setTimeout(resolve, 25));
        const pending = events.find((e) => e.type === "approval.requested");
        assert.ok(
          pending,
          JSON.stringify(events.map((e) => [e.type, e.payload.code])),
        );
        const approvalId = pending.payload.approvalId;
        assert.ok(typeof approvalId === "string");
        assert.equal(pending.payload.canAccept, true);
        assert.equal(existsSync(marker), false);
        if (action === "stop")
          await send({ type: "turn.interrupt", sessionId: group });
        else
          await send({
            type: "approval.respond",
            sessionId: group,
            approvalId,
            decision: action,
          });
      }
      await terminal;
      const start = events.find((e) => e.type === "turn.started");
      assert.equal(start?.payload.runtime, "codex-relay");
      assert.equal(start?.payload.chatPermission, mode);
      assert.equal(
        events.filter((e) => e.type === "approval.requested").length,
        events.filter((e) => e.type === "approval.resolved").length,
      );
      if (action === "review" || action === "direct")
        assert(!events.some((e) => e.type === "approval.requested"));
      if (action === "review") assert.equal(reviews, 1);
      if (!interrupted)
        assert(events.some((e) => e.type === "activity.updated"));
      const written = existsSync(marker);
      assert.equal(written, action === "accept" || action === "direct");
      if (written) unlinkSync(marker);
      console.log(mode, action, "marker", written);
    }
    try {
      await attempt("approval-required", "accept");
      await attempt("auto-accept-edits", "accept");
      await attempt("auto", "review");
      await attempt("full-access", "direct");
      await attempt("approval-required", "cancel");
      await attempt("approval-required", "stop");
    } finally {
      fixture.socket.off("message", observe);
    }
  }
} finally {
  for (const { server } of [a, b]) {
    server.close();
    server.closeAllConnections();
  }
  await fixture.close();
}
