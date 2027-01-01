import assert from "node:assert/strict";
import { appendFileSync } from "node:fs";
import { join } from "node:path";
import { record } from "@corax/protocol";
import { LegacyApiProviders } from "./legacy-api.js";
import { legacyWorkspaceDatabasePath } from "../../src/persistence/session-repository.js";

// Isolated transport only. Keep the production provider catalogue and the
// actual outgoing message body, but never access the system vault or network.
export function sameNameProviders(
  root: string,
  workspace: string,
  stage: string,
) {
  const vault = new Map<string, string>();
  return new LegacyApiProviders(
    legacyWorkspaceDatabasePath(root, workspace),
    (account) => ({
      getPassword: () =>
        vault.get(account) ?? (stage === "local-seed" ? null : "fixture-only"),
      setPassword: (value) => {
        vault.set(account, value);
      },
      deletePassword: () => vault.delete(account),
    }),
    async (url, init) => {
      const address = String(url);
      const match = new RegExp(
        "^https://(east|west)[.]invalid/v1/(models|chat/completions)$",
      ).exec(address);
      assert(match);
      const [, site, resource] = match;
      if (resource === "models") {
        assert.equal(stage, "local-seed");
        return Response.json({ data: [{ id: "same" }] });
      }
      assert.equal(init?.method, "POST");
      const body: unknown = JSON.parse(String(init?.body));
      assert(
        record(body) &&
          body.model === "same" &&
          Array.isArray(body.messages) &&
          body.messages.length === 1,
      );
      const message: unknown = body.messages[0];
      assert(
        record(message) &&
          message.role === "user" &&
          typeof message.content === "string",
      );
      appendFileSync(
        join(root, "calls.jsonl"),
        JSON.stringify({
          stage,
          site,
          model: body.model,
          prompt: message.content,
        }) + "\n",
        { mode: 0o600 },
      );
      return Response.json({
        model: "same",
        choices: [
          { finish_reason: "stop", message: { content: "reply from " + site } },
        ],
      });
    },
  );
}
