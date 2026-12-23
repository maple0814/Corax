import { build } from "esbuild";
import { createHash } from "node:crypto";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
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
copyFileSync("node_modules/ws/LICENSE", join(folder, "WS-LICENSE.txt"));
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
    js: `import {createRequire} from 'node:module';const require=createRequire(import.meta.url);`,
  },
});
const sha = (path: string) =>
  createHash("sha256").update(readFileSync(path)).digest("hex");
writeFileSync(
  join(folder, "runtime.json"),
  JSON.stringify({
    version: CORAX_VERSION,
    protocolVersion: CORAX_PROTOCOL_VERSION,
    node: sha(node),
    runner: sha(entry),
    nodeVersion: process.version,
    platform: process.platform,
    arch: process.arch,
  }),
);
