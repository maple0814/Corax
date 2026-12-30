import assert from "node:assert/strict";
import {
  CodexAppServer,
  safeEnvironment,
} from "../../apps/runner/src/codex/app-server.js";
import { constraint, marker, question } from "./provider-tool-api.js";

export const firstQuestion = `${constraint} Reply with just the marker. Do not use tools or access files.`;
export const firstHistory = `User: ${firstQuestion}\nAssistant: ${marker}`;
export const returnQuestion =
  "Repeat only the previous assistant's public marker. Do not use tools or access files.";
export const returnHistory = `${firstHistory}\nUser: ${question}\nAssistant: ${marker}`;

export class F3Native extends CodexAppServer {
  nativeThread?: string;
  threadStarts = 0;
  turnStarts = 0;
  readonly methods: string[] = [];
  constructor(private readonly workspacePath: string) {
    super({ cwd: workspacePath, env: safeEnvironment() });
    this.on("requestMethod", ({ method }) => this.methods.push(method));
  }
  override async startThread(
    ...args: Parameters<CodexAppServer["startThread"]>
  ) {
    assert(
      args[0] === this.workspacePath && args[1] === false && args[2] === "user",
    );
    assert(++this.threadStarts <= 2);
    return super.startThread(...args);
  }
  override async startTurn(...args: Parameters<CodexAppServer["startTurn"]>) {
    const [thread, text, , mode, references] = args;
    assert.equal(this.threadStarts, this.turnStarts + 1);
    assert.equal(mode, undefined);
    assert.equal(text, this.turnStarts ? returnQuestion : firstQuestion);
    if (this.turnStarts) assert.equal(references?.history, returnHistory);
    assert(++this.turnStarts <= 2);
    this.nativeThread = thread;
    return super.startTurn(...args);
  }
  verify() {
    assert.deepEqual(
      this.methods.filter(
        (m) =>
          !["initialize", "model/list", "collaborationMode/list"].includes(m),
      ),
      ["thread/start", "turn/start", "thread/start", "turn/start"],
    );
  }
}
