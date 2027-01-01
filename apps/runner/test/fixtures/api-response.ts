import assert from "node:assert/strict";
import type { TestContext } from "node:test";
import { randomUUID } from "node:crypto";
import { remoteRef } from "@corax/protocol";
import { LegacyApiProviders } from "./legacy-api.js";
import { setup } from "./continuity.js";

export const usage = {
  prompt_tokens: 19,
  completion_tokens: 7,
  total_tokens: 26,
};
export const body = {
  model: "service-snapshot",
  usage,
  choices: [{ finish_reason: "stop", message: { content: "public answer" } }],
};

export async function apiFixture(
  t: TestContext,
  options: {
    deferred?: boolean;
    response?: unknown;
    chat?: (init?: RequestInit) => Response;
  } = {},
) {
  let key: string | undefined;
  let calls = 0;
  let release: (() => void) | undefined;
  const f = setup(
    (path) =>
      new LegacyApiProviders(
        path,
        () => ({
          getPassword: () => key ?? null,
          setPassword: (value) => {
            key = value;
          },
          deletePassword: () => {
            key = undefined;
            return true;
          },
        }),
        async (url, init) => {
          if (String(url).endsWith("/models"))
            return Response.json({ data: [{ id: "requested-alias" }] });
          calls++;
          if (options.chat) return options.chat(init);
          if (options.deferred)
            await new Promise<void>((resolve) => {
              release = resolve;
            });
          return Response.json(options.response ?? body);
        },
      ),
  );
  t.after(f.cleanup);
  let r = f.launch();
  t.after(() => r.close());
  const saved = await r.send({
    type: "provider.manage",
    action: "save",
    name: "API fixture",
    baseUrl: "https://fixture.invalid/v1",
    key: randomUUID(),
  });
  assert(saved.providers);
  const main = remoteRef(saved.providers.providers[0]!.id, "requested-alias");
  const created = await r.send({
    type: "session.create",
    historySource: "corax",
  });
  assert(created.sessionId && created.threadId);
  const { sessionId, threadId } = created;
  return {
    get r() {
      return r;
    },
    f,
    main,
    sessionId,
    threadId,
    calls: () => calls,
    rotate: () => {
      key = randomUUID();
    },
    release: () => {
      assert(release);
      release();
    },
    restart: () => {
      r.close();
      r = f.launch();
    },
  };
}

export async function settled(
  f: Awaited<ReturnType<typeof apiFixture>>,
  status = "idle",
) {
  for (
    let i = 0;
    i < 100 &&
    f.r.store.findSession(f.f.workspace, f.sessionId)?.status !== status;
    i++
  )
    await new Promise((resolve) => setImmediate(resolve));
  assert.equal(
    f.r.store.findSession(f.f.workspace, f.sessionId)?.status,
    status,
  );
}
