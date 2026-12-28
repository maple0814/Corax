import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import type { Vault } from "../../src/providers/credentials.js";

// A test-only vault shared by the crash child and its parent process. The
// directory lives under the per-test temporary root and is removed with it.
export function crashFixtureVault(root: string): Vault {
  const directory = join(root, ".test-vault");
  return (account) => {
    const path = join(directory, account);
    return {
      getPassword() {
        return existsSync(path) ? readFileSync(path, "utf8") : null;
      },
      setPassword(value) {
        mkdirSync(directory, { recursive: true });
        writeFileSync(path, value, { mode: 0o600 });
      },
      deletePassword() {
        if (!existsSync(path)) return false;
        rmSync(path);
        return true;
      },
    };
  };
}
