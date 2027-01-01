import { copyFileSync, existsSync, mkdirSync, symlinkSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";

// Prefer the file symlink. Windows without symlink privileges can still exercise
// the reparse-point boundary using a junction. Return the readable sentinel so
// callers can also check its bytes after the operation has been rejected.
export function fixtureLink(target: string, link: string): string {
  try {
    symlinkSync(target, link);
    return link;
  } catch (error) {
    if (
      process.platform !== "win32" ||
      (error as NodeJS.ErrnoException).code !== "EPERM"
    )
      throw error;
  }
  const source = resolve(dirname(link), target);
  if (!existsSync(source)) {
    symlinkSync(source, link, "junction");
    return link;
  }
  const directory = link + "-target";
  mkdirSync(directory);
  const name = basename(source);
  copyFileSync(source, join(directory, name));
  symlinkSync(directory, link, "junction");
  return join(link, name);
}
