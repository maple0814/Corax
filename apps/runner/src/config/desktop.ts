import { lstatSync, realpathSync, statSync } from "node:fs";
import { isAbsolute, basename } from "node:path";
import { CORAX_PROTOCOL_VERSION, CORAX_VERSION } from "@corax/protocol";

export type DesktopLaunch = {
  mode: "desktop";
  workspace: string;
  projectRoot: string;
  instanceId: string;
  token: string;
  providerOnly?: boolean;
  unassociated?: boolean;
};

const launchKeys = new Set([
  "version",
  "protocolVersion",
  "workspace",
  "projectRoot",
  "instanceId",
  "token",
  "providerOnly",
  "unassociated",
]);

export function decodeLaunch(input: unknown): DesktopLaunch {
  if (!input || typeof input !== "object" || Array.isArray(input))
    throw new Error("invalid_launch");
  const data = input as Record<string, unknown>;
  const { workspace, projectRoot, instanceId, token } = data;
  if (
    Object.keys(data).some((key) => !launchKeys.has(key)) ||
    data.version !== CORAX_VERSION ||
    data.protocolVersion !== CORAX_PROTOCOL_VERSION ||
    typeof workspace !== "string" ||
    !isAbsolute(workspace) ||
    workspace.length > 4096 ||
    typeof projectRoot !== "string" ||
    !isAbsolute(projectRoot) ||
    ![".corax", "ai.corax.desktop"].includes(basename(projectRoot)) ||
    typeof instanceId !== "string" ||
    !/^app-[a-f0-9]{32}$/.test(instanceId) ||
    typeof token !== "string" ||
    !/^[a-f0-9]{48}$/.test(token) ||
    (Object.hasOwn(data, "providerOnly") &&
      typeof data.providerOnly !== "boolean") ||
    (Object.hasOwn(data, "unassociated") &&
      typeof data.unassociated !== "boolean") ||
    (data.unassociated === true && data.providerOnly === true) ||
    !statSync(workspace).isDirectory() ||
    !lstatSync(projectRoot).isDirectory()
  )
    throw new Error("invalid_launch");
  return {
    mode: "desktop",
    workspace: realpathSync(workspace),
    projectRoot: realpathSync(projectRoot),
    instanceId,
    token,
    ...(data.providerOnly ? { providerOnly: true } : {}),
    ...(data.unassociated ? { unassociated: true } : {}),
  };
}

// The parent keeps this pipe open after the single launch frame; EOF is shutdown.
export async function readDesktopLaunch(): Promise<DesktopLaunch> {
  const line = await new Promise<string>((resolve, reject) => {
    let buffer = Buffer.alloc(0);
    const timer = setTimeout(fail, 8000);
    function done() {
      clearTimeout(timer);
      process.stdin.pause();
      process.stdin.off("data", receive).off("end", fail).off("error", fail);
    }
    function fail() {
      done();
      reject(new Error("invalid_launch"));
    }
    function receive(chunk: Buffer) {
      if (buffer.length + chunk.length > 32768) return fail();
      buffer = Buffer.concat([buffer, chunk]);
      const end = buffer.indexOf(10);
      if (end < 0) return;
      if (end !== buffer.length - 1) return fail();
      done();
      resolve(buffer.toString("utf8"));
    }
    process.stdin.on("data", receive).once("end", fail).once("error", fail);
  });
  return decodeLaunch(JSON.parse(line));
}
