import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { withDelegationRunner } from "./fixtures/delegation-runner.js";
import { coldModels } from "./fixtures/local-cold-contract.js";
import { checkLocalTool } from "./fixtures/local-tool-replay.js";

async function main() {
  assert.deepEqual(process.argv.slice(2), ["--live"]);
  assert.equal(process.platform, "darwin");
  const model = coldModels[0];
  await withDelegationRunner(async (first, codex, workspace, reconnect) => {
    assert.deepEqual(readdirSync(workspace), [".corax"]);
    assert(
      (await codex.listModels()).some(
        (row) => row.id === model && row.efforts.includes("medium"),
      ),
    );
    const result = await checkLocalTool(first, codex, reconnect, model);
    assert.deepEqual(readdirSync(workspace), [".corax"]);
    console.log({ model, ...result });
  });
}
main().catch(() => {
  console.error("Local tool reconnect not verified");
  process.exitCode = 1;
});
