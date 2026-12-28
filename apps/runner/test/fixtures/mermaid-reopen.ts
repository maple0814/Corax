import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { after } from "node:test";
import type { ExpectedExport } from "./diagram-reopen.js";

// Only the opt-in, single-process offline suite consumes stdin. Never install
// packages, evaluate npm hooks, read local browser profiles or open a URL.
const archiveSize = 14387599;
const integrity =
  "n34QPDPEKmaeCG4WDMGy0OT6PSyxKCfy2pJgShP+Qow2KLrvWjclwbc3yXfSIf4BanqWEhQEpngWwNp/XhZt6w==";
const env = { LANG: "C", PATH: "/usr/bin:/bin" };
function renderer() {
  assert.equal(process.platform, "darwin");
  const read = spawnSync("/usr/bin/head", ["-c", String(archiveSize + 1)], {
    env,
    stdio: [0, "pipe", "pipe"],
    timeout: 10000,
    killSignal: "SIGKILL",
    maxBuffer: archiveSize + 1,
  });
  assert.equal(read.status, 0, "mermaid_archive_unavailable");
  const archive = read.stdout;
  assert.equal(archive.length, archiveSize, "mermaid_archive_length");
  assert.equal(
    createHash("sha512").update(archive).digest("base64"),
    integrity,
    "mermaid_archive_integrity",
  );
  const dist = spawnSync(
    "/usr/bin/tar",
    ["-xzOf", "-", "package/dist/mermaid.min.js"],
    {
      env,
      input: archive,
      timeout: 10000,
      maxBuffer: 5 * 1024 * 1024,
    },
  );
  assert.equal(dist.status, 0, "mermaid_dist_unavailable");
  assert(dist.stdout.length > 1000000);
  console.log(
    "Mermaid 11.12.2 browser SHA-256",
    createHash("sha256").update(dist.stdout).digest("hex"),
  );
  return dist.stdout.toString("utf8");
}

// The WebView runs in a separate process, with a nonpersistent data store.
// Pass only the verified library and the fixed, prechecked diagram by stdin.
const host = [
  'ObjC.import("WebKit"); ObjC.import("AppKit"); $.NSApplication.sharedApplication;',
  "const source=ObjC.unwrap($.NSString.alloc.initWithDataEncoding($.NSFileHandle.fileHandleWithStandardInput.readDataToEndOfFile,$.NSUTF8StringEncoding));",
  "const cfg=$.WKWebViewConfiguration.alloc.init;",
  "cfg.websiteDataStore=$.WKWebsiteDataStore.nonPersistentDataStore;",
  "const script=$.WKUserScript.alloc.initWithSourceInjectionTimeForMainFrameOnly(source,$.WKUserScriptInjectionTimeAtDocumentEnd,true);",
  "cfg.userContentController.addUserScript(script);",
  "const view=$.WKWebView.alloc.initWithFrameConfiguration($.NSMakeRect(0,0,4096,4096),cfg);",
  "const page=\"<!doctype html><meta http-equiv=\\\"Content-Security-Policy\\\" content=\\\"default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'\\\"><body></body>\";",
  'view.loadHTMLStringBaseURL(page,$.NSURL.URLWithString("about:blank"));',
  'const limit=Date.now()+12000;let result="";',
  'while(Date.now()<limit){$.NSRunLoop.currentRunLoop.runUntilDate($.NSDate.dateWithTimeIntervalSinceNow(0.05));result=ObjC.unwrap(view.title)||"";if(result) break;}',
  "view.stopLoading; String(result);",
].join("\n");
const suite = process.env.CORAX_VERIFY_MERMAID;
const library = suite === "1" || suite === "cleanup" ? renderer() : undefined;
const checked = new Set<string>();
if (library)
  after(() => {
    if (suite === "cleanup") {
      assert.deepEqual([...checked].sort(), ["flow:10", "sequence:10"]);
      return;
    }
    assert.deepEqual([...checked].sort(), [
      "flow:12",
      "flow:20",
      "flow:23",
      "sequence:12",
      "sequence:20",
      "sequence:23",
    ]);
  });
export function reopenMermaid(
  body: string,
  view: "sequence" | "flow",
  spec: ExpectedExport,
) {
  if (library === undefined) return;
  assert(body.length < 4096 && /^[a-zA-Z0-9 \n:[\]{}>|-]+$/.test(body));
  const inspect = readFileSync(
    new URL("./mermaid-inspect.js", import.meta.url),
    "utf8",
  );
  const input = [
    library,
    inspect,
    ";inspectDiagram(" + JSON.stringify({ body, view, spec }) + ");",
  ].join("\n");
  const result = spawnSync(
    "/usr/bin/osascript",
    ["-l", "JavaScript", "-e", host],
    { input, env, timeout: 17000, maxBuffer: 8192, encoding: "utf8" },
  );
  assert.equal(result.status, 0, "mermaid_webview_failed");
  const summary = result.stdout.trim();
  if (!/^pass [0-9]+ [0-9]+$/.test(summary))
    throw new Error(
      /^fail [a-z_0-9 ]{1,100}$/.test(summary)
        ? summary
        : "mermaid_render_failed",
    );
  const key = view + ":" + spec.nodes.length;
  assert(!checked.has(key));
  checked.add(key);
  console.log("offline Mermaid reopened", key, summary);
}
