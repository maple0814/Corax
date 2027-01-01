import { build } from "esbuild";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { CORAX_VERSION, CORAX_PROTOCOL_VERSION } from "@corax/protocol";

const windows = process.platform === "win32";
if (!windows && process.platform !== "darwin")
  throw new Error("unsupported_host");
const folder = "src-tauri/target/runtime";
mkdirSync(folder, { recursive: true });
const node = join(folder, windows ? "node.exe" : "node");
const entry = join(folder, "runner.mjs");
const license = ["LICENSE", "LICENSE.txt", "../LICENSE"]
  .map((name) => join(dirname(process.execPath), name))
  .find((path) => existsSync(path));
if (!license) throw new Error("node_license_required");
copyFileSync(license, join(folder, "NODE-LICENSE.txt"));
copyFileSync(
  "node_modules/@babel/parser/LICENSE",
  join(folder, "BABEL-PARSER-LICENSE.txt"),
);
copyFileSync(
  "node_modules/@anthropic-ai/claude-agent-sdk/LICENSE.md",
  join(folder, "CLAUDE-AGENT-SDK-LICENSE.md"),
);
copyFileSync("node_modules/ws/LICENSE", join(folder, "WS-LICENSE.txt"));
const platform = windows
  ? `win32-${process.arch}-msvc`
  : `darwin-${process.arch}`;
const resolve = createRequire(import.meta.url).resolve;
const native = resolve(`@napi-rs/keyring-${platform}`);
const keyring = join(folder, "keyring.node");
copyFileSync(native, keyring);
copyFileSync(
  join(dirname(resolve("@napi-rs/keyring")), "LICENSE"),
  join(folder, "KEYRING-LICENSE.txt"),
);
copyFileSync(
  join(dirname(native), "LICENSE.third-party.md"),
  join(folder, "KEYRING-THIRD-PARTY.md"),
);
copyFileSync(process.execPath, node);
chmodSync(node, 0o755);
await build({
  entryPoints: ["apps/runner/src/main.ts"],
  outfile: entry,
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22.18",
  legalComments: "eof",
  define: {
    CORAX_PACKAGED: "true",
    "process.env.WS_NO_BUFFER_UTIL": "'1'",
    "process.env.WS_NO_UTF_8_VALIDATE": "'1'",
  },
  banner: {
    js: `import {createRequire as createRuntimeRequire} from 'node:module';const require=createRuntimeRequire(import.meta.url);`,
  },
});
execFileSync(process.execPath, ["--check", entry], { stdio: "inherit" });
const sha = (path: string) =>
  createHash("sha256").update(readFileSync(path)).digest("hex");
writeFileSync(
  join(folder, "runtime.json"),
  JSON.stringify({
    version: CORAX_VERSION,
    protocolVersion: CORAX_PROTOCOL_VERSION,
    node: sha(node),
    runner: sha(entry),
    keyring: sha(keyring),
    nodeVersion: process.version,
    platform: process.platform,
    arch: process.arch,
  }),
);
