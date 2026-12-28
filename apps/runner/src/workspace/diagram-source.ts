import { lstatSync } from "node:fs";
import { join } from "node:path";
import { diagramSourceName } from "@corax/protocol";
import { ApprovedFiles, checksum, rootIdentity } from "./approved-files.js";
import { redactSensitiveText } from "../security/redaction.js";

// A diagram may read one explicitly named source. Never give the execution
// layer a nested path or a new root, and never derive reads from imports.
export function readDiagramSource(
  inputs: ApprovedFiles,
  path: string,
  expected?: string,
): { text: string; directoryDigest?: string } {
  if (!diagramSourceName(path) || redactSensitiveText(path) !== path)
    throw new Error("invalid_scope");
  if (!path.includes("/")) return inputs.read(path);
  const parts = path.split("/");
  const name = parts.pop()!;
  const dirs = [inputs.root];
  for (const part of parts) dirs.push(join(dirs.at(-1)!, part));
  const chain = () => {
    inputs.check();
    // rootIdentity requires a real, canonical directory at each component.
    const ids = dirs.map(rootIdentity);
    const device = inputs.identity.split(":")[0];
    if (
      ids[0] !== inputs.identity ||
      !ids.every((id) => id.startsWith(device + ":"))
    )
      throw new Error("workspace_changed");
    return {
      directoryDigest: checksum(JSON.stringify(ids)),
      leaf: ids.at(-1)!,
    };
  };
  const { directoryDigest, leaf } = chain();
  if (expected !== undefined && directoryDigest !== expected)
    throw new Error("source_stale");
  const file = join(inputs.root, path);
  const before = lstatSync(file, { bigint: true });
  if (
    !before.isFile() ||
    before.nlink !== 1n ||
    !leaf.startsWith(`${before.dev}:`)
  )
    throw new Error("invalid_input");
  // The existing bounded reader checks the opened descriptor against lstat,
  // the pinned parent identity, size, UTF-8 and redaction policy.
  const { text } = new ApprovedFiles(dirs.at(-1)!, leaf).read(name, before);
  const after = lstatSync(file, { bigint: true });
  if (
    !after.isFile() ||
    after.nlink !== 1n ||
    before.dev !== after.dev ||
    before.ino !== after.ino ||
    before.ctimeNs !== after.ctimeNs ||
    before.size !== after.size ||
    chain().directoryDigest !== directoryDigest
  )
    throw new Error("source_stale");
  return { text, directoryDigest };
}
