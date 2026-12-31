import { lstatSync, realpathSync } from "node:fs";
import { basename, join } from "node:path";
import { rootIdentity } from "../workspace/approved-files.js";

export const unassociatedDirectory = "unassociated-workspace";

// The shell supplies an execution directory, never an arbitrary history path.
export function unassociatedHistory(root: string, cwd: string) {
  const instances = join(realpathSync(root), "instances");
  if (
    basename(root) !== ".corax" ||
    !lstatSync(root).isDirectory() ||
    !lstatSync(instances).isDirectory() ||
    cwd !== join(instances, unassociatedDirectory)
  )
    throw Error("invalid_launch");
  rootIdentity(cwd);
  return join(realpathSync(root), "data", "unassociated", "history.sqlite");
}
