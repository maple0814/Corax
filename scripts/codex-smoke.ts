import {
  CodexAppServer,
  safeEnvironment,
  type CodexNotification,
} from "../apps/runner/src/codex/app-server.js";
import {
  CORAX_VERSION,
  parseRunnerConfig,
} from "../apps/runner/src/config/index.js";
import {
  createDevInstance,
  retainFailure,
} from "../apps/runner/src/isolation/manifest.js";
import { createRunnerAssetRegistry } from "../apps/runner/src/server/runner-assets.js";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function notificationStatus(notification: CodexNotification): unknown {
  const turn = notification.params.turn;
  if (isRecord(turn)) return turn.status;
  return notification.params.status;
}

function notificationThreadId(
  notification: CodexNotification,
): string | undefined {
  return typeof notification.params.threadId === "string"
    ? notification.params.threadId
    : undefined;
}

function notificationDelta(notification: CodexNotification): string {
  if (typeof notification.params.delta === "string")
    return notification.params.delta;
  if (typeof notification.params.text === "string")
    return notification.params.text;
  const item = notification.params.item;
  if (!isRecord(item)) return "";
  if (typeof item.delta === "string") return item.delta;
  return typeof item.text === "string" ? item.text : "";
}

async function verifyTurn(
  codex: CodexAppServer,
  threadId: string,
  marker: string,
): Promise<number> {
  const pending = new Map<
    string,
    { text: string; count: number; status?: unknown }
  >();
  let resolve!: () => void;
  const finished = new Promise<void>((done) => {
    resolve = done;
  });
  let turnId: string | undefined;
  const onNotification = (notification: CodexNotification): void => {
    if (notificationThreadId(notification) !== threadId) return;
    const { turn, turnId: explicit } = notification.params;
    const id = isRecord(turn) ? turn.id : explicit;
    if (typeof id !== "string" || (turnId && turnId !== id)) return;
    if (
      notification.method !== "turn/completed" &&
      notification.method !== "item/agentMessage/delta"
    )
      return;
    if (!pending.has(id) && pending.size >= 4) return;
    const state = pending.get(id) ?? { text: "", count: 0 };
    pending.set(id, state);
    if (notification.method === "turn/completed") {
      state.status = notificationStatus(notification);
      if (turnId === id) resolve();
    } else {
      const delta = notificationDelta(notification);
      if (delta) {
        state.count++;
        state.text = (state.text + delta).slice(0, 1024);
      }
    }
  };
  const timer = setTimeout(resolve, 45000);
  codex.on("notification", onNotification);
  codex.once("exit", resolve);
  try {
    const turn = await codex.startTurn(
      threadId,
      `Reply with only this exact text: ${marker}. Do not use tools.`,
    );
    turnId = turn.id;
    if (!pending.get(turnId)?.status) await finished;
    const result = pending.get(turnId);
    if (
      result?.status !== "completed" ||
      !result.text.includes(marker) ||
      !result.count
    )
      throw new Error("turn_not_verified");
    return result.count;
  } finally {
    clearTimeout(timer);
    codex.off("notification", onNotification);
    codex.off("exit", resolve);
  }
}

async function main(): Promise<void> {
  const config = parseRunnerConfig();
  const instance = createDevInstance({
    ...config,
    coraxVersion: CORAX_VERSION,
  });
  const assets = createRunnerAssetRegistry(instance, CORAX_VERSION);
  const codex = new CodexAppServer({
    cwd: config.workspace,
    env: safeEnvironment(),
  });
  const cleanup = async (): Promise<void> => {
    try {
      if (!(await codex.stop())) throw new Error("unverified_exit");
      assets.markProcessRemoved();
      if (!assets.cleanup().removed) throw new Error("unverified_cleanup");
    } catch {
      retainFailure(assets.instance, "smoke");
      process.stderr.write(
        "Corax smoke cleanup incomplete; manifest retained\n",
      );
      process.exitCode = 2;
    }
  };
  const deltas: number[] = [];
  const cancel = (): void => {
    process.exitCode = 130;
    void codex.stop();
  };
  process.on("SIGINT", cancel);
  process.on("SIGTERM", cancel);
  let phase = "initialize";
  try {
    await codex.start(assets.markProcessCreated);
    if (!codex.identity) throw new Error("missing_identity");
    assets.markProcessCreated(codex.identity);
    phase = "thread.start";
    const thread = await codex.startThread(config.workspace);
    for (const marker of ["CORAX_SMOKE_FIRST_OK", "CORAX_SMOKE_SECOND_OK"]) {
      phase = `turn.${deltas.length + 1}`;
      deltas.push(await verifyTurn(codex, thread.id, marker));
    }
  } catch {
    process.stderr.write(`Corax Codex smoke failed during ${phase}\n`);
    process.exitCode ??= 1;
  } finally {
    await cleanup();
    process.off("SIGINT", cancel);
    process.off("SIGTERM", cancel);
  }
  if (!process.exitCode)
    console.log(
      JSON.stringify({
        status: "ok",
        codex: "app-server",
        transport: "stdio",
        turns: deltas.length,
        deltaCounts: deltas,
        streamedTextValidated:
          deltas.length === 2 && deltas.every((count) => count > 0),
        stderr: codex.stderrText || "empty",
      }),
    );
}

main().catch(() => {
  process.stderr.write(
    "Corax Codex smoke failed before a safe result was recorded\n",
  );
  process.exitCode = 1;
});
