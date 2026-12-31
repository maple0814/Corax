import {
  constants,
  closeSync,
  fstatSync,
  lstatSync,
  openSync,
  opendirSync,
  readSync,
  realpathSync,
} from "node:fs";
import { basename, join } from "node:path";
import {
  validMaterialName,
  isMaterials,
  materialBytes,
  type DeskResult,
  type ContextReference,
} from "@corax/protocol";
import { redactSensitiveText } from "../security/redaction.js";
function safe(name: string) {
  return (
    validMaterialName(name) &&
    !["node_modules", "target", "dist", "vendor", "build"].includes(name) &&
    redactSensitiveText(name) === name
  );
}
export function entry(root: string, path: string) {
  if (!path) return root;
  if (!path.split("/").every(safe)) throw Error("desk_scope");
  const file = join(root, ...path.split("/"));
  if (realpathSync(file) !== file) throw Error("desk_scope");
  return file;
}
function list(root: string, path: string) {
  const dir = opendirSync(entry(root, path));
  const entries: { name: string; dir: boolean }[] = [];
  try {
    for (let i = 0; i < 1500 && entries.length < 250; i++) {
      const f = dir.readSync();
      if (!f) break;
      if ((f.isDirectory() || f.isFile()) && safe(f.name))
        entries.push({ name: f.name, dir: f.isDirectory() });
    }
  } finally {
    dir.closeSync();
  }
  return entries.sort(
    (a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name),
  );
}
export function browse(root: string, path: string, read: boolean): DeskResult {
  if (!read) return { kind: "paths", entries: list(root, path) };
  const file = entry(root, path);
  const meta = lstatSync(file);
  let text: string;
  if (meta.isDirectory())
    text = JSON.stringify({
      directory: path,
      entries: list(root, path).map((e) => e.name + (e.dir ? "/" : "")),
    });
  else {
    if (!meta.isFile() || meta.nlink !== 1 || meta.size > materialBytes)
      throw Error("desk_limit");
    const fd = openSync(
      file,
      constants.O_RDONLY |
        (constants.O_NOFOLLOW ?? 0) |
        (constants.O_NONBLOCK ?? 0),
    );
    try {
      const check = fstatSync(fd);
      if (
        check.ino !== meta.ino ||
        check.dev !== meta.dev ||
        check.nlink !== 1 ||
        entry(root, path) !== file
      )
        throw Error("desk_scope");
      const buf = Buffer.alloc(meta.size + 1);
      if (readSync(fd, buf, 0, buf.length, 0) !== meta.size)
        throw Error("desk_conflict");
      text = new TextDecoder("utf-8", { fatal: true }).decode(
        buf.subarray(0, meta.size),
      );
    } finally {
      closeSync(fd);
    }
  }
  const item: ContextReference = {
    version: 1,
    kind: "file",
    label: basename(file),
    text: meta.isDirectory() ? text : JSON.stringify({ path, text }),
  };
  if (!isMaterials([item]) || redactSensitiveText(text) !== text)
    throw Error("desk_limit");
  return { kind: "read", item };
}

// A name-only, bounded traversal. Never ask a file reader or an Agent to search.
export function findFiles(root: string, matches: (path: string) => boolean) {
  const dirs = [""];
  const files: string[] = [];
  let partial = false,
    scanned = 0;
  for (const prefix of dirs) {
    try {
      const handle = opendirSync(entry(root, prefix));
      try {
        for (let item = handle.readSync(); item; item = handle.readSync()) {
          if (++scanned > 4096) return { files, partial: true };
          if (!safe(item.name)) continue;
          const path = prefix ? prefix + "/" + item.name : item.name;
          if (path.length > 1024) {
            partial = true;
            continue;
          }
          if (item.isDirectory()) {
            if (dirs.length >= 64) partial = true;
            else dirs.push(path);
          } else if (item.isFile() && matches(path)) {
            if (files.length === 24) return { files, partial: true };
            files.push(path);
          }
        }
      } finally {
        handle.closeSync();
      }
    } catch {
      partial = true;
    }
  }
  return { files, partial };
}
