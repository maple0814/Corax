import { codexResponse } from "./fixtures/codex-response.js";
import { execFileSync } from "node:child_process";
import { writeFileSync, readFileSync } from "node:fs";
import { defaultPolicy } from "@corax/protocol";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { existsSync, unlinkSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
import { setup } from "../apps/runner/test/fixtures/continuity.js";
import {
  isCoraxCommand,
  isRunFact,
  relayWorkerVersion,
  isCoraxEvent,
  relayProfile,
  supportedChatPermissions,
  type ChatPermissionMode,
} from "@corax/protocol";
import { join } from "node:path";
import { providerTargets, record } from "@corax/protocol";
import { Providers } from "../apps/runner/src/providers/service.js";
import { claudeRuntime } from "../apps/runner/src/claude/runtime.js";
import { geminiRuntime } from "../apps/runner/src/gemini/runtime.js";
let blockedWorker: Promise<void> | undefined;
let clarificationSeen = false;
let writeNext = false;
const vault = new Map<string, string>();
const modelCodex = "gpt-5.4";
const modelClaude = "claude-sonnet-4-6",
  modelGemini = "gemini-2.5-pro";
const key = randomUUID();
const targets: string[] = [];
let assistantText = "Hi";
function endpoint(
  calls: string[],
  reply: () => string,
  tools = false,
): typeof fetch {
  return async (url, options) => {
    if (String(url).startsWith("https://codex.test/v1/")) {
      if (!options?.body) return Response.json({ data: [{ id: modelCodex }] });
      if (String(url).endsWith("/messages"))
        return new Response(null, { status: 404 });
      assert.equal(String(url), "https://codex.test/v1/responses");
      assert.equal(
        new Headers(options.headers).get("authorization"),
        "Bearer " + key,
      );
      const input: unknown = JSON.parse(String(options.body));
      assert.ok(
        record(input) && input.model === modelCodex && input.stream === true,
      );
      calls.push(modelCodex);
      if (blockedWorker) {
        if (String(options.body).includes("check empty input"))
          clarificationSeen = true;
        await blockedWorker;
      }
      return new Response(codexResponse(modelCodex, reply()), {
        headers: { "content-type": "text/event-stream" },
      });
    }
    const gemini = String(url).includes("gemini.test");
    const model = gemini ? modelGemini : modelClaude;
    if (!options?.body) return Response.json({ data: [{ id: model }] });
    assert.ok(!String(options.body).includes("[corax-turn:"));
    const input: unknown = JSON.parse(String(options.body));
    assert.ok(record(input));
    const headers = new Headers(options.headers);
    assert.equal(
      headers.get(gemini ? "x-goog-api-key" : "x-api-key") === key,
      true,
    );
    assert.equal(
      String(url),
      gemini
        ? "https://gemini.test/v1beta/models/" +
            model +
            ":streamGenerateContent?alt=sse"
        : "https://claude.test/v1/messages",
    );
    if (!gemini) assert.equal(input.model, model);
    calls.push(model);
    const assistantText = reply();
    const tool = tools && writeNext;
    if (tools) writeNext = false;
    const events = gemini
      ? [
          {
            modelVersion: model,
            candidates: [
              {
                content: {
                  role: "model",
                  parts: tool
                    ? [
                        {
                          functionCall: {
                            name: "write_file",
                            args: { file_path: "marker.txt", content: "ok" },
                          },
                        },
                      ]
                    : [{ text: assistantText }],
                },
                finishReason: "STOP",
                index: 0,
              },
            ],
            usageMetadata: {
              promptTokenCount: 5,
              candidatesTokenCount: 1,
              totalTokenCount: 6,
            },
          },
        ]
      : [
          {
            type: "message_start",
            message: {
              id: "msg_" + randomUUID(),
              type: "message",
              role: "assistant",
              content: [],
              model,
              stop_reason: null,
              stop_sequence: null,
              usage: { input_tokens: 5, output_tokens: 0 },
            },
          },
          {
            type: "content_block_start",
            index: 0,
            content_block: tool
              ? {
                  type: "tool_use",
                  id: "toolu_" + randomUUID(),
                  name: "Edit",
                  input: {},
                }
              : { type: "text", text: "" },
          },
          {
            type: "content_block_delta",
            index: 0,
            delta: tool
              ? {
                  type: "input_json_delta",
                  partial_json: JSON.stringify({
                    file_path: marker,
                    old_string: "",
                    new_string: "ok",
                  }),
                }
              : { type: "text_delta", text: assistantText },
          },
          { type: "content_block_stop", index: 0 },
          {
            type: "message_delta",
            delta: {
              stop_reason: tool ? "tool_use" : "end_turn",
              stop_sequence: null,
            },
            usage: { output_tokens: 1 },
          },
          { type: "message_stop" },
        ];
    return new Response(
      events
        .map(
          (e) =>
            ("type" in e ? "event: " + e.type + "\n" : "") +
            "data: " +
            JSON.stringify(e) +
            "\n\n",
        )
        .join(""),
      { headers: { "content-type": "text/event-stream" } },
    );
  };
}
const request = endpoint(targets, () => assistantText, true);
let providers!: Providers;
const fixture = setup(
  (path) =>
    (providers = new Providers(
      path,
      (id) => ({
        getPassword: () => vault.get(id) ?? null,
        setPassword: (secret) => {
          vault.set(id, secret);
        },
        deletePassword: () => vault.delete(id),
      }),
      request,
    )),
);
const marker = join(fixture.workspace, "marker.txt");
const runner = fixture.launch();
async function permissions(
  main: string,
  instanceId: string,
  modes: readonly ChatPermissionMode[],
  gemini: boolean,
) {
  const { sessionId } = await runner.send({
    type: "session.create",
    historySource: "corax",
  });
  assert.ok(sessionId);
  const expected = gemini
    ? ["approval-required", "auto-accept-edits", "full-access"]
    : ["approval-required", "auto-accept-edits", "auto", "full-access"];
  assert.deepEqual(modes, expected);
  const base = {
    type: "turn.send" as const,
    main,
    historySource: "corax" as const,
    sessionId,
    text: "Create marker.txt",
    selection: { id: main },
  };
  const mismatch = await runner.send({
    ...base,
    messageId: randomUUID(),
    permission: {
      mode: "approval-required",
      instanceId:
        instanceId.slice(0, -1) + (instanceId.endsWith("0") ? "1" : "0"),
    },
  });
  assert.equal(mismatch.error?.code, "binding_changed");
  {
    const live = (
      await runner.send({ type: "session.create", historySource: "corax" })
    ).sessionId!;
    const permission = { mode: "approval-required" as const, instanceId };
    const elapsed = [];
    const prior = targets.length;
    for (let index = 0; index < 3; index++) {
      const preview = index
        ? (
            await runner.send({
              type: "agent.handoff",
              target: main,
              sessionId: live,
              historySource: "corax",
              continuation: permission,
            })
          ).handoff
        : undefined;
      if (index) assert.equal(preview?.live, true);
      const start = Date.now();
      const receipt = await runner.send({
        ...base,
        sessionId: live,
        text: "Hi " + index,
        messageId: randomUUID(),
        permission,
        ...(preview ? { handoff: preview.digest } : {}),
      });
      assert.ok(receipt.turnId, receipt.error?.code);
      for (;;) {
        const terminal = runner.store
          .listEvents(live, 0)
          .events.find(
            (event) =>
              event.turnId === receipt.turnId &&
              ["turn.completed", "turn.interrupted", "turn.failed"].includes(
                event.type,
              ),
          );
        if (terminal) {
          assert.equal(
            terminal.type,
            "turn.completed",
            String(terminal.payload.code),
          );
          break;
        }
        assert.ok(Date.now() - start < 30000);
        await delay(25);
      }
      elapsed.push(Date.now() - start);
    }
    assert.equal(targets.length - prior, 3);
    console.log(
      gemini ? "Gemini ACP" : "Claude SDK",
      "3 turns, one session",
      elapsed,
    );
    await providers.releaseSession(live);
  }
  const attempts: [
    ChatPermissionMode,
    "accept" | "decline" | "stop" | "plan" | "direct",
  ][] = [
    ["approval-required", "accept"],
    ["approval-required", "decline"],
    ["auto-accept-edits", "direct"],
  ];
  if (!gemini) attempts.push(["auto", "direct"]);
  attempts.push(
    ["full-access", "direct"],
    ["full-access", "plan"],
    ["approval-required", "stop"],
  );
  for (const [mode, action] of attempts) {
    const preview = await runner.send({
      type: "agent.handoff",
      ...(action === "decline" ? { continuation: { mode, instanceId } } : {}),
      sessionId,
      target: main,
      historySource: "corax",
    });
    if (action === "decline") assert.equal(preview.handoff?.live, true);
    const command = {
      ...base,
      messageId: randomUUID(),
      text: action === "plan" ? "/plan inspect" : base.text,
      permission: { mode, instanceId },
      ...(preview.handoff?.summary || preview.handoff?.live
        ? { handoff: preview.handoff.digest }
        : {}),
    };
    assert(isCoraxCommand(command));
    writeNext = true;
    const receipt = await runner.send(command);
    assert.ok(receipt.turnId, receipt.error?.code);
    const events = (): import("@corax/protocol").CoraxEvent[] =>
      runner.store
        .listEvents(sessionId, 0)
        .events.filter((e) => e.turnId === receipt.turnId);
    let asked = false;
    const deadline = Date.now() + 40000;
    while (Date.now() < deadline) {
      const own = events();
      const request = own.find((e) => e.type === "approval.requested");
      if (request && !asked) {
        asked = true;
        assert.equal(
          request.payload.kind,
          gemini ? "native_tool" : "claude_tool",
        );
        assert.match(String(request.payload.reason), /marker.txt/);
        assert(!existsSync(marker));
        if (action === "stop")
          assert((await runner.send({ type: "turn.interrupt", sessionId })).ok);
        else {
          assert(action === "decline" || action === "accept");
          const reply = {
            type: "approval.respond",
            sessionId,
            approvalId: String(request.payload.approvalId),
            decision: action,
          } as const;
          assert((await runner.send(reply)).ok);
          assert(!(await runner.send(reply)).ok);
        }
      }
      if (
        own.some((e) =>
          ["turn.completed", "turn.interrupted", "turn.failed"].includes(
            e.type,
          ),
        )
      )
        break;
      await delay(50);
    }
    const own = events();
    const last = own.at(-1);
    console.log(
      gemini ? "gemini" : "claude",
      mode,
      action,
      last?.type,
      last?.payload.code,
      "asked",
      asked,
      "written",
      existsSync(marker),
    );
    assert.equal(
      last?.type,
      action === "stop" ? "turn.interrupted" : "turn.completed",
    );
    assert.equal(
      last.payload.chatPermission,
      action === "plan" ? "read-only" : mode,
    );
    assert.equal(
      asked,
      action === "accept" || action === "decline" || action === "stop",
    );
    assert.equal(
      existsSync(marker),
      action === "accept" || action === "direct",
    );
    if (existsSync(marker)) unlinkSync(marker);
    assert.equal(
      own.filter((e) => e.type === "approval.resolved").length,
      Number(asked),
    );
    assert(own.every(isCoraxEvent));
    if (action !== "stop") assert(own.some((e) => e.type === "message.delta"));
  }
  assert.equal(fixture.agent.threadStarts, 0);
}

try {
  for (const transport of ["anthropic", "gemini"] as const) {
    try {
      const gemini = transport === "gemini";
      const version = gemini
        ? geminiRuntime()?.profile.runtimeVersion
        : claudeRuntime()?.profile.runtimeVersion;
      console.log(transport, version);
      assert.ok(version);
      const target = await register(providers, transport);
      const before = targets.length;
      let streamed = "";
      const actual = await providers.respond(
        target.ref,
        "Hi",
        AbortSignal.timeout(35000),
        (delta) => {
          streamed += delta;
        },
      );
      assert.equal(actual.text, "Hi");
      assert.equal(streamed, actual.text);
      assert.ok(targets.length > before);
      console.log(transport, "CLI destination, model, key, output verified");
      if (process.platform === "win32") {
        const live = relayProfile(
          providers.resolve(target.ref)?.provider.routing,
          target.ref,
        );
        assert(live);
        await permissions(
          target.ref,
          live.instanceId,
          supportedChatPermissions(live),
          gemini,
        );
      }
    } catch (error) {
      console.error(
        transport,
        error instanceof Error
          ? error.stack?.split("\n").slice(0, 5)
          : "unknown",
      );
      process.exitCode = 1;
    }
  }
  if (!process.exitCode && process.platform === "win32") {
    const sites = providers.settings().providers;
    const ref = (name: string) =>
      providerTargets(sites.find((s) => s.name === name)!)[0].ref;
    const main = ref("anthropic"),
      executor = ref("gemini");
    await runPlan(
      runner,
      main,
      executor,
      targets,
      (text) => {
        assistantText = text;
      },
      modelGemini,
    );
    console.log(
      "Claude to Gemini CLI read-only delegation, revision gate and result verified",
    );
    const codex = await register(providers, "codex");
    await runPlan(
      runner,
      main,
      codex.ref,
      targets,
      (text) => {
        assistantText = text;
      },
      modelCodex,
    );
    await runPlan(
      runner,
      main,
      codex.ref,
      targets,
      (text) => {
        assistantText = text;
      },
      modelCodex,
      undefined,
      true,
    );
    console.log(
      "Claude to Codex native read-only delegation, steer, stop and stale control rejection verified",
    );
    await linkedRuns();
  }
} finally {
  await providers.drainSessions();
  runner.close();
  fixture.cleanup();
  console.log("Requests", targets.length);
}

async function register(
  providers: Providers,
  transport: "anthropic" | "gemini" | "codex",
) {
  const gemini = transport === "gemini";
  const baseUrl =
    transport === "codex"
      ? "https://codex.test/v1"
      : gemini
        ? "https://gemini.test/v1beta/openai"
        : "https://claude.test/v1";
  const saved = await providers.command(
    {
      type: "provider.manage",
      action: "save",
      name: transport,
      baseUrl,
      key,
      ...(transport === "codex" ? {} : { transport }),
    },
    () => false,
  );
  assert.equal(saved.ok, true);
  const p = providers.settings().providers.find((p) => p.name === transport)!;
  const checked = await providers.command(
    {
      type: "provider.manage",
      action: "check-model",
      version: 1,
      id: p.id,
      model: p.models[0],
      revision: p.routing!.revision,
      requestId: randomUUID(),
    },
    () => false,
  );
  assert.equal(checked.ok, true);
  const target = providerTargets(
    providers.settings().providers.find((x) => x.id === p.id)!,
  )[0];
  assert.ok(target);

  return target;
}
async function runPlan(
  runner: ReturnType<typeof fixture.launch>,
  main: string,
  executor: string,
  calls: string[],
  setReply: (text: string) => void,
  worker: string,
  file?: string,
  stop = false,
) {
  assert.ok(
    (
      await runner.send({
        type: "policy.set",
        policy: {
          ...defaultPolicy,
          mode: "manual",
          participation: "coordinate",
          report: "manual",
        },
      })
    ).ok,
  );
  const { sessionId } = await runner.send({
    type: "session.create",
    historySource: "corax",
  });
  assert.ok(sessionId);
  const waitFor = async (type: string) => {
    const deadline = Date.now() + 45000;
    for (;;) {
      const list = runner.store.listEvents(sessionId, 0).events;
      const found = list.find((e) =>
        type === "done" || type === "bound" || type === "cancelled"
          ? e.type === "run.fact" &&
            e.payload.state === (type === "done" ? "completed" : type)
          : e.type === type,
      );
      if (found) return found;
      assert.ok(
        Date.now() < deadline &&
          !list.some(
            (e) =>
              e.type === "plan.invalid" ||
              e.type === "turn.failed" ||
              (e.type === "run.fact" && e.payload.state === "failed"),
          ),
        list
          .map(
            (e) =>
              e.type + ":" + String(e.payload.code ?? e.payload.state ?? ""),
          )
          .join(","),
      );
      await delay(50);
    }
  };
  setReply(
    JSON.stringify({
      summary: "Review",
      risks: [],
      steps: [
        {
          stepId: "s1",
          title: "inspect",
          description: "inspect",
          dependsOn: [],
          executorProfileId: "custom",
          allowedCapabilities: file ? ["create"] : ["read"],
          workspaceScope: file ? [file] : [],
          expectedArtifacts: file ? [file] : [],
          acceptanceCriteria: ["review"],
          timeout: 45,
          retryPolicy: { maxRetries: 0 },
        },
      ],
    }),
  );
  const intent = await runner.send({
    type: "turn.send",
    sessionId,
    historySource: "corax",
    messageId: randomUUID(),
    main,
    executor,
    text: "@executor inspect",
  });
  assert.ok(intent.ok, intent.error?.code);
  await waitFor("plan.revised");
  await waitFor("turn.completed");
  const plan = runner.store.latestPlan(sessionId)!;
  const scope = {
    sessionId,
    revisionId: plan.revision.revisionId,
    hash: plan.revision.hash,
  };
  if (file)
    assert.ok(plan.revision.worktree?.head && plan.revision.worktree.branch);
  const before = calls.length;
  assert.ok(!(await runner.send({ type: "run.start", ...scope })).ok);
  assert.ok(
    !(
      await runner.send({
        type: "plan.review",
        ...scope,
        hash: "0".repeat(64),
        decision: "approved",
      })
    ).ok,
  );
  assert.equal(calls.length, before);
  setReply(
    JSON.stringify({
      summary: "reviewed",
      files: file ? [{ path: file, text: worker }] : [],
    }),
  );
  assert.ok(
    (
      await runner.send({
        type: "plan.review",
        ...scope,
        decision: "approved",
      })
    ).ok,
  );
  const native = worker === modelCodex;
  let release: (() => void) | undefined;
  if (native) clarificationSeen = false;
  if (native)
    blockedWorker = new Promise<void>((resolve) => {
      release = resolve;
    });
  try {
    assert.ok((await runner.send({ type: "run.start", ...scope })).ok);
    if (native) {
      const fact = (await waitFor("bound")).payload;
      assert.ok(
        isRunFact(fact) &&
          fact.steer &&
          fact.identity === relayWorkerVersion &&
          fact.harness === "codex" &&
          !fact.callId &&
          fact.nativeThread &&
          fact.nativeTurn,
      );
      const request = {
        type: "attempt.steer" as const,
        ...scope,
        runId: fact.runId,
        stepId: "s1",
        attempt: 1,
        nativeThread: fact.nativeThread,
        nativeTurn: fact.nativeTurn,
        text: "check empty input",
      };
      assert.equal(
        (await runner.send({ ...request, nativeTurn: "stale" })).error?.code,
        "steer_refused",
      );
      const deadline = Date.now() + 10000;
      while (calls.length === before && Date.now() < deadline) await delay(20);
      assert.equal(calls.length, before + 1);
      if (stop) {
        assert.ok(
          (
            await runner.send({
              type: "attempt.stop",
              ...scope,
              runId: fact.runId,
              stepId: "s1",
              attempt: 1,
            })
          ).ok,
        );
        assert.equal((await runner.send(request)).error?.code, "steer_refused");
      } else {
        const response = await runner.send(request);
        assert.ok(response.ok, response.error?.code);
      }
      assert.equal((await runner.send(request)).error?.code, "steer_refused");
    }
  } finally {
    release?.();
  }
  if (stop) {
    await waitFor("cancelled");
    blockedWorker = undefined;
    assert.deepEqual(calls.slice(before), [worker]);
    return;
  }
  await waitFor("done");
  if (native) {
    blockedWorker = undefined;
    assert.ok(clarificationSeen);
    const events = runner.store.listEvents(sessionId, 0).events;
    assert.deepEqual(
      events
        .filter((e) => e.type === "attempt.steering")
        .map((e) => e.payload.status),
      ["pending", "accepted"],
    );
    console.log(
      "Native worker requests",
      calls.length - before,
      "clarification delivered",
      clarificationSeen,
    );
  }
  const facts = runner.store
    .listEvents(sessionId, 0)
    .events.filter((e) => e.type === "run.fact");
  assert.ok(
    facts.some(
      (e) => e.payload.state === "succeeded" && e.payload.detail === "reviewed",
    ),
  );
  assert.equal(
    facts.some((e) => e.payload.state === "intent"),
    !!file,
  );
  assert.deepEqual(calls.slice(before), native ? [worker, worker] : [worker]);
}
async function linkedRuns() {
  const source = setup();
  const git = (...args: string[]) =>
    execFileSync(
      "git",
      [
        "-c",
        "user.name=Corax",
        "-c",
        "user.email=fixture@example.invalid",
        ...args,
      ],
      { cwd: source.workspace, windowsHide: true, stdio: "pipe" },
    );
  try {
    git("init", "-b", "main");
    const existing = join(source.workspace, "notes.txt");
    writeFileSync(existing, "base");
    git("add", "notes.txt");
    git("commit", "-m", "base");
    writeFileSync(existing, "dirty");
    const file = "result.txt";
    async function run(worker: "gemini" | "anthropic") {
      let answer = "Hi";
      const calls: string[] = [];
      let providers!: Providers;
      const keys = new Map<string, string>();
      const child = setup(
        (path) =>
          (providers = new Providers(
            path,
            (id) => ({
              getPassword: () => keys.get(id) ?? null,
              setPassword: (value) => {
                keys.set(id, value);
              },
              deletePassword: () => keys.delete(id),
            }),
            endpoint(calls, () => answer),
          )),
      );
      try {
        git("worktree", "add", "-b", worker, child.workspace, "HEAD");
        const runner = child.launch();
        const claude = await register(providers, "anthropic");
        const gemini = await register(providers, "gemini");
        const fromClaude = worker === "gemini";
        const expected = fromClaude ? modelGemini : modelClaude;
        await runPlan(
          runner,
          fromClaude ? claude.ref : gemini.ref,
          fromClaude ? gemini.ref : claude.ref,
          calls,
          (text) => {
            answer = text;
          },
          expected,
          file,
        );
        assert.equal(
          readFileSync(join(child.workspace, file), "utf8"),
          expected,
        );
        assert.equal(
          readFileSync(join(child.workspace, "notes.txt"), "utf8"),
          "base",
        );
      } finally {
        child.cleanup();
      }
    }
    const results = await Promise.allSettled([run("gemini"), run("anthropic")]);
    for (const result of results)
      if (result.status === "rejected") throw result.reason;
    assert.equal(readFileSync(existing, "utf8"), "dirty");
    assert.ok(!existsSync(join(source.workspace, file)));
    console.log(
      "Two approved project runners created result.txt in separate worktrees, dirty source preserved",
    );
  } finally {
    source.cleanup();
  }
}
