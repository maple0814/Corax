import { fileURLToPath } from "node:url";
import { isAbsolute, resolve } from "node:path";
import { existsSync, realpathSync, statSync } from "node:fs";

export { CORAX_VERSION } from "@corax/protocol";
export const CORAX_MODE = "dev-isolated" as const;

export type RunnerConfig = {
  mode: typeof CORAX_MODE;
  projectRoot: string;
  workspace: string;
  instanceId?: string;
};

function argumentValue(argv: string[], name: string): string | undefined {
  const index = argv.indexOf(name);
  if (index < 0) return undefined;
  const value = argv[index + 1];
  if (!value || value.startsWith("--")) {
    throw new Error(`${name} requires a value`);
  }
  return value;
}

export function projectRoot(): string {
  return fileURLToPath(new URL("../../../../", import.meta.url));
}

export function parseRunnerConfig(
  argv: string[] = process.argv.slice(2),
): RunnerConfig {
  const mode = argumentValue(argv, "--mode") ?? CORAX_MODE;
  if (mode !== CORAX_MODE) {
    throw new Error(`unsupported Corax mode: ${mode}`);
  }

  const rootArg = argumentValue(argv, "--project-root");
  const root = rootArg
    ? isAbsolute(rootArg)
      ? resolve(rootArg)
      : resolve(projectRoot(), rootArg)
    : projectRoot();
  if (!existsSync(root) || !statSync(root).isDirectory()) {
    throw new Error(`project root is not an existing directory: ${root}`);
  }
  const workspaceArg = argumentValue(argv, "--workspace");
  if (!workspaceArg) {
    throw new Error(
      "--workspace is required; Corax never falls back to the current directory",
    );
  }

  const workspace = isAbsolute(workspaceArg)
    ? resolve(workspaceArg)
    : resolve(root, workspaceArg);
  if (!existsSync(workspace) || !statSync(workspace).isDirectory()) {
    throw new Error(`workspace is not an existing directory: ${workspace}`);
  }

  return {
    mode: CORAX_MODE,
    projectRoot: root,
    workspace: realpathSync(workspace),
    instanceId: argumentValue(argv, "--instance-id"),
  };
}
