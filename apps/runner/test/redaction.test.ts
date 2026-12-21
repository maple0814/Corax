import assert from "node:assert/strict";
import test from "node:test";
import { redactSensitiveText } from "../src/security/redaction.js";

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
