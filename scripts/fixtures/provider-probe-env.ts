import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  openSync,
  readFileSync,
  realpathSync,
} from "node:fs";
import { join } from "node:path";
import { parseEnv } from "node:util";
import { projectRoot } from "../../apps/runner/src/config/index.js";

// Explicit probe entry points own this read. Production never imports it.
export function providerProbeConfiguration(live: boolean) {
  if (!live)
    return {
      api1: "https://first.invalid",
      api2: "https://second.invalid/v1",
      key1: randomUUID(),
      key2: randomUUID(),
      model1: "worker",
      model2: "worker",
    };
  const path = join(projectRoot(), ".env");
  const st = lstatSync(path);
  assert(
    st.isFile() &&
      st.nlink === 1 &&
      st.size <= 32768 &&
      (st.mode & 0o077) === 0 &&
      realpathSync(path) === path,
  );
  const fd = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
  try {
    const opened = fstatSync(fd);
    assert(
      opened.ino === st.ino && opened.dev === st.dev && opened.size === st.size,
    );
    const raw = readFileSync(fd, "utf8");
    const values = parseEnv(raw);
    const required = ["api1", "api2", "key1", "key2", "model1", "model2"];
    assert(
      required.every(
        (k) =>
          values[k] &&
          raw.split(/\r?\n/).filter((l) => l.trim().split(/\s*=/)[0] === k)
            .length === 1,
      ),
    );
    return values;
  } finally {
    closeSync(fd);
  }
}
