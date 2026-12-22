import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const tracked = spawnSync(
  "git",
  ["ls-files", "--cached", "--others", "--exclude-standard", "-z"],
  {
    cwd: projectRoot,
    encoding: "utf8",
    maxBuffer: 32 * 1024 * 1024,
  },
);

if (tracked.error || tracked.status !== 0) {
  process.stderr.write("Sensitive scan could not list tracked source files\n");
  process.exitCode = 2;
} else {
  const patterns: Array<{ name: string; expression: RegExp }> = [
    {
      name: "private_key_material",
      expression: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/,
    },
    {
      name: "github_token",
      expression: /\bgh[pousr]_[A-Za-z0-9_]{30,}\b/,
    },
    {
      name: "openai_token",
      expression: /\bsk-(?:proj-|svcacct-)?[A-Za-z0-9_-]{32,}\b/,
    },
    {
      name: "assigned_secret_literal",
      expression:
        /\b(?:api[_-]?key|secret|credential|access[_-]?token|refresh[_-]?token)\b\s*[:=]\s*["'`]((?!\s*(?:process\.env|env\.|<|REDACTED|example|your_|placeholder))[^"'`\s]{12,})["'`]/gi,
    },
  ];
  const findings: Array<{ path: string; line: number; rule: string }> = [];
  const files = tracked.stdout.split("\0").filter(Boolean);

  for (const relativePath of files) {
    let content: Buffer;
    try {
      content = readFileSync(resolve(projectRoot, relativePath));
    } catch {
      continue;
    }
    if (content.includes(0)) continue;
    const lines = content.toString("utf8").split(/\r?\n/);
    for (const [index, line] of lines.entries()) {
      for (const pattern of patterns) {
        pattern.expression.lastIndex = 0;
        if (pattern.expression.test(line)) {
          findings.push({
            path: relativePath,
            line: index + 1,
            rule: pattern.name,
          });
        }
      }
    }
  }

  if (findings.length > 0) {
    for (const finding of findings) {
      process.stderr.write(
        `${finding.path}:${finding.line} ${finding.rule} (value withheld)\n`,
      );
    }
    process.exitCode = 1;
  } else {
    process.stdout.write(
      `Sensitive scan passed: ${files.length} version-controlled or non-ignored files checked; no findings\n`,
    );
  }
}
