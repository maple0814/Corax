import { createHash } from "node:crypto";
import {
  constants,
  closeSync,
  fstatSync,
  fsyncSync,
  lstatSync,
  openSync,
  readSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { scopedPath } from "@corax/protocol";
import { redactSensitiveText } from "../security/redaction.js";
export function checksum(text: string) {
  return createHash("sha256").update(text).digest("hex");
}
export function rootIdentity(root: string) {
  const st = lstatSync(root, { bigint: true });
  if (!st.isDirectory() || realpathSync(root) !== root)
    throw new Error("workspace_changed");
  return `${st.dev}:${st.ino}:${st.birthtimeNs}`;
}
export class ApprovedFiles {
  constructor(
    readonly root: string,
    readonly identity = rootIdentity(root),
  ) {}
  check() {
    if (rootIdentity(this.root) !== this.identity)
      throw new Error("workspace_changed");
  }
  private target(file: string) {
    this.check();
    if (!scopedPath(file) || file.includes("/"))
      throw new Error("invalid_scope");
    return join(this.root, file);
  }
  // Check the entire step before exposing inputs or starting its first write.
  // A dangling link also occupies the name. Only create() can claim it.
  requireVacant(files: readonly string[]) {
    for (const file of files) {
      if (lstatSync(this.target(file), { throwIfNoEntry: false }))
        throw new Error("target_exists");
    }
  }
  read(file: string, expected?: { dev: bigint; ino: bigint; ctimeNs: bigint }) {
    const target = this.target(file);
    const before = lstatSync(target, { bigint: true });
    if (
      (expected &&
        (expected.dev !== before.dev ||
          expected.ino !== before.ino ||
          expected.ctimeNs !== before.ctimeNs)) ||
      !before.isFile() ||
      before.nlink !== 1n ||
      before.size > 32768n ||
      realpathSync(target) !== target
    )
      throw new Error("invalid_input");
    const fd = openSync(
      target,
      constants.O_RDONLY |
        (constants.O_NOFOLLOW ?? 0) |
        (constants.O_NONBLOCK ?? 0),
    );
    try {
      const st = fstatSync(fd, { bigint: true });
      this.check();
      if (
        !st.isFile() ||
        st.ino !== before.ino ||
        st.dev !== before.dev ||
        st.nlink !== 1n ||
        st.size !== before.size ||
        st.ctimeNs !== before.ctimeNs
      )
        throw new Error("invalid_input");
      const buffer = Buffer.alloc(Number(st.size) + 1);
      const n = readSync(fd, buffer, 0, buffer.length, 0);
      if (
        expected &&
        fstatSync(fd, { bigint: true }).ctimeNs !== expected.ctimeNs
      )
        throw new Error("invalid_input");
      const text = buffer.toString("utf8", 0, n);
      if (
        n !== Number(st.size) ||
        /[\0\uFFFD]/u.test(text) ||
        redactSensitiveText(text, 32768) !== text
      )
        throw new Error("invalid_input");
      return { path: file, text };
    } finally {
      closeSync(fd);
    }
  }
  create(file: string, text: string) {
    const target = this.target(file);
    // POSIX resolves a relative open against the pinned cwd vnode. Keep this
    // synchronous section free of callbacks, awaits and user-controlled paths.
    const previous = process.cwd();
    let fd: number;
    try {
      process.chdir(this.root);
      const pinned = lstatSync(".", { bigint: true });
      if (`${pinned.dev}:${pinned.ino}:${pinned.birthtimeNs}` !== this.identity)
        throw new Error("workspace_changed");
      fd = openSync(file, "wx", 0o600);
    } finally {
      process.chdir(previous);
    }
    try {
      this.check();
      const st = fstatSync(fd, { bigint: true });
      const linked = lstatSync(target, { bigint: true });
      if (
        !st.isFile() ||
        st.nlink !== 1n ||
        st.ino !== linked.ino ||
        st.dev !== linked.dev ||
        realpathSync(target) !== target
      )
        throw new Error("workspace_changed");
      writeFileSync(fd, text);
      fsyncSync(fd);
      if (this.read(file).text !== text) throw new Error("verification_failed");
      return `${st.dev}:${st.ino}`;
    } finally {
      closeSync(fd);
    }
  }
}
