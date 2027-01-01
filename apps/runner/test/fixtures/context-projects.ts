import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { isContextAudit, remoteRef, type MemoryScope } from "@corax/protocol";
import { LegacyApiProviders } from "./legacy-api.js";
import type { sameNameProjects } from "./same-name-projects.js";

export type Client = Awaited<
  ReturnType<ReturnType<typeof sameNameProjects>["launch"]>
>;
export const mark = () => randomUUID().slice(0, 8);

export function prepare(cwd: string) {
  const rules = `rule-${mark()}`,
    standards = `standard-${mark()}`;
  mkdirSync(join(cwd, "docs"));
  writeFileSync(join(cwd, "AGENTS.md"), rules);
  writeFileSync(join(cwd, "docs", "ENGINEERING_STANDARDS.md"), standards);
  return {
    rules,
    standards,
    project: `local-${mark()}`,
    workspace: `work-${mark()}`,
  };
}

export async function confirm(
  { send }: Client,
  scope: MemoryScope,
  key: string,
  value: string,
) {
  const item = (
    await send({ type: "memory.propose", scope, key, value, days: 1 })
  ).memories?.[0];
  assert(item && item.value === value && item.state === "candidate");
  const reply = await send({ type: "memory.confirm", id: item.id });
  assert(
    reply.memories?.some((row) => row.id === item.id && row.state === "active"),
  );
  return item.id;
}

export function excludes(content: unknown, markers: string[]) {
  const body = JSON.stringify(content);
  for (const marker of markers) assert(!body.includes(marker));
}

export async function ask(client: Client, sessionId: string, text: string) {
  const { turnId, error } = await client.send({
    type: "turn.send",
    sessionId,
    text,
    messageId: randomUUID(),
  });
  assert(turnId, error?.code);
  client.agent.finish(turnId);
  return client.agent.prompts.at(-1)!;
}

export async function replay({ send }: Client, sessionId: string) {
  const { events, replayComplete } = await send({
    type: "session.replay",
    sessionId,
    lastSeq: 0,
  });
  assert(events && replayComplete);
  return events
    .filter((e) => e.type === "turn.starting")
    .map(({ payload }) => {
      const audit = payload.context;
      assert(isContextAudit(audit));
      return { audit, scopes: payload.memoryScopes };
    });
}

export function textOnly(prompts: string[], reply: string) {
  let entry: string | undefined;
  return (path: string) =>
    new LegacyApiProviders(
      path,
      () => ({
        getPassword: () => entry ?? null,
        setPassword: (value) => {
          entry = value;
        },
        deletePassword: () => false,
      }),
      async (url, init) => {
        if (String(url).endsWith("/models"))
          return Response.json({ data: [{ id: "helper" }] });
        prompts.push(JSON.parse(String(init?.body)).messages[0].content);
        return Response.json({
          choices: [{ finish_reason: "stop", message: { content: reply } }],
        });
      },
    );
}

export async function addTarget({ send }: Client) {
  const provider = (
    await send({
      type: "provider.manage",
      action: "save",
      name: "fixture",
      baseUrl: "https://example.invalid/v1",
      key: randomUUID(),
    })
  ).providers?.providers[0];
  assert(provider);
  return remoteRef(provider.id, "helper");
}
