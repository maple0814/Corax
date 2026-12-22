import assert from "node:assert/strict";
import test from "node:test";
import { redactSensitiveText } from "../src/security/redaction.js";
import { StreamRedaction } from "../src/security/stream-redaction.js";

test("redacts common authorization, cookie, API key, and private key material", () => {
  const value = [
    "Authorization: Bearer bearer-example-123",
    "Cookie: session=cookie-example-123",
    "OPENAI_API_KEY=" + ["api", "key", "example", "123"].join("-"),
    [
      "-----BEGIN ",
      "PRIVATE KEY-----private-key-body-----END ",
      "PRIVATE KEY-----",
    ].join(""),
  ].join("\n");

  const result = redactSensitiveText(value);

  assert.doesNotMatch(
    result,
    /bearer-example-123|cookie-example-123|private-key-body/,
  );
  assert.equal((result.match(/\[REDACTED\]/g) ?? []).length, 4);
});

test("redacts secret assignments in JSON-like diagnostics", () => {
  const apiKeyField = "api" + "Key";
  const secretKey = "pass" + "word";
  const input = `{"${apiKeyField}":"api-example-value","${secretKey}":"hidden-example-value"}`;
  const result = redactSensitiveText(input);

  assert.equal(result.includes("api-example-value"), false);
  assert.equal(result.includes("hidden-example-value"), false);
  assert.match(result, new RegExp(`${apiKeyField}.*\\[REDACTED\\]`));
  assert.match(result, new RegExp(`${secretKey}.*\\[REDACTED\\]`, "i"));
});

test("bounds retained diagnostics", () => {
  assert.equal(
    redactSensitiveText("x".repeat(20), 8),
    `${"x".repeat(8)}[TRUNCATED]`,
  );
});

test("interleaved items redact credentials split at every character before publishing", () => {
  const secrets = [
    'api_key = "hidden value"',
    "Authorization: Bearer hidden-value",
    "Cookie: " + "name=hidden; other=hidden",
    ["-----BEGIN ", "PRIVATE KEY-----\nhidden\n"].join(""),
    "sk-" + "hidden".repeat(4),
    ["eyJ" + "a".repeat(17), "hiddenaaa", "hiddenbbb"].join("."),
  ];
  for (const field of secrets) {
    const parts: string[] = [];
    const regular: string[] = [];
    const stream = new StreamRedaction((text, id) =>
      (id === "secret" ? parts : regular).push(text),
    );
    for (const ch of `prefix ${field}`) {
      stream.push(ch, "secret");
      stream.push("普通内容。", "other");
      assert.doesNotMatch(parts.join(""), /hidden/);
    }
    assert.ok(regular.length > 1);
    stream.finish("secret");
    stream.finishAll();
    assert.equal(parts.join(""), redactSensitiveText(`prefix ${field}`));
    assert.doesNotMatch(parts.join(""), /hidden|普通内容/);
  }
});

test("an oversized sensitive tail is discarded through item completion", () => {
  const parts: string[] = [];
  const stream = new StreamRedaction((text) => parts.push(text));
  stream.push("ok token = ");
  stream.push("x".repeat(16385));
  stream.push("private suffix");
  stream.finishAll();
  assert.equal(parts.join(""), "ok [TRUNCATED]");
});
