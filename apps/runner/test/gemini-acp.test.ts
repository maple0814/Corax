import { spawn } from "node:child_process";
import { once } from "node:events";
import { afterEach, test } from "node:test";
import assert from "node:assert/strict";
import { AcpClient } from "../src/gemini/acp-client.js";

const children = new Set<ReturnType<typeof spawn>>();
afterEach(async () => {
  for (const child of children) {
    child.kill();
    await once(child, "exit").catch(() => undefined);
  }
  children.clear();
});

test("Gemini ACP initializes, asks Corax for permission and completes a prompt", async () => {
  const script = String.raw`
    let input = "";
    let sessionId = "";
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", chunk => {
      input += chunk;
      for (;;) {
        const index = input.indexOf("\n");
        if (index < 0) break;
        const line = input.slice(0, index);
        input = input.slice(index + 1);
        const m = JSON.parse(line);
        if (m.method === "initialize") process.stdout.write(JSON.stringify({jsonrpc:"2.0",id:m.id,result:{protocolVersion:1,agentInfo:{name:"gemini-cli",version:"0.69.0"}}})+"\n");
        else if (m.method === "session/new") {
          sessionId = "fixture-session";
          process.stdout.write(JSON.stringify({jsonrpc:"2.0",id:m.id,result:{sessionId}})+"\n");
        } else if (m.method === "session/prompt") {
          process.stdout.write(JSON.stringify({jsonrpc:"2.0",method:"session/update",params:{sessionId,update:{sessionUpdate:"tool_call_update",toolCall:{toolCallId:"fixture-command",kind:"execute",status:"in_progress",rawInput:{command:"pwd"}}}}})+"\n");
          const request = {jsonrpc:"2.0",id:77,method:"session/request_permission",params:{sessionId,title:"Run focused check",options:[{optionId:"allow",kind:"allow_once"},{optionId:"deny",kind:"reject_once"}]}};
          process.stdout.write(JSON.stringify(request)+"\n");
          process.stdin.once("data", answerBytes => {
            const answer = JSON.parse(String(answerBytes).trim());
            process.stdout.write(JSON.stringify({jsonrpc:"2.0",method:"session/update",params:{sessionId,update:{sessionUpdate:"agent_message_chunk",content:{type:"text",text:answer.result.outcome.optionId === "allow" ? "check complete" : "check denied"}}}})+"\n");
            process.stdout.write(JSON.stringify({jsonrpc:"2.0",id:m.id,result:{stopReason:"end_turn"}})+"\n");
          });
        }
      }
    });
  `;
  const updates: Record<string, unknown>[] = [];
  let permission: Record<string, unknown> | undefined;
  const client = await AcpClient.start(process.execPath, ["-e", script], {
    cwd: process.cwd(),
    env: { PATH: process.env.PATH },
    onSpawn: (child) => children.add(child as ReturnType<typeof spawn>),
    onUpdate: (value) => updates.push(value),
    permission: async (request) => {
      permission = request;
      return { outcome: "selected", optionId: "allow" };
    },
  });
  const result = await client.prompt("inspect safely", 2000);
  assert.equal(permission?.title, "Run focused check");
  assert.equal(result.stopReason, "end_turn");
  assert.equal(
    (updates[0]?.update as Record<string, unknown>)?.sessionUpdate,
    "tool_call_update",
  );
  assert.equal(
    (
      (updates[0]?.update as Record<string, unknown>)?.toolCall as Record<
        string,
        unknown
      >
    )?.toolCallId,
    "fixture-command",
  );
  await client.close();
});

test("Gemini ACP refuses the wrong runtime and an incomplete response", async () => {
  const script = String.raw`
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", data => {
      for (const line of String(data).trim().split("\n")) {
        const m = JSON.parse(line);
        if (m.method === "initialize") process.stdout.write(JSON.stringify({jsonrpc:"2.0",id:m.id,result:{protocolVersion:1,agentInfo:{name:"other-agent",version:"1"}}})+"\n");
      }
    });
  `;
  await assert.rejects(
    AcpClient.start(process.execPath, ["-e", script], {
      cwd: process.cwd(),
      env: { PATH: process.env.PATH },
      onSpawn: (child) => children.add(child as ReturnType<typeof spawn>),
      onUpdate: () => undefined,
      permission: async () => ({ outcome: "cancelled" }),
    }),
  );
});
