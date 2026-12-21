import { existsSync, readdirSync, rmSync, rmdirSync } from "node:fs";
import { dirname } from "node:path";
import type { DevInstance } from "./manifest.js";

export function cleanupDevInstance(instance: DevInstance): { removed: boolean; retained: string[] } {
  const retained: string[] = [];
  const instanceDir = instance.manifest.instanceDir;
  if (existsSync(instanceDir)) {
    try {
      rmSync(instanceDir, { recursive: true, force: false });
    } catch {
      retained.push(instanceDir);
    }
  }

  const devDir = dirname(instanceDir);
  if (instance.createdDevDir && existsSync(devDir)) {
    try {
      if (readdirSync(devDir).length === 0) rmdirSync(devDir);
    } catch {
      retained.push(devDir);
    }
  }

  const coraxDir = dirname(devDir);
  if (instance.createdCoraxDir && existsSync(coraxDir)) {
    try {
      if (readdirSync(coraxDir).length === 0) rmdirSync(coraxDir);
    } catch {
      retained.push(coraxDir);
    }
  }

  return { removed: retained.length === 0, retained };
}
