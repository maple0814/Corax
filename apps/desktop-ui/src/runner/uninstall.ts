import { invoke } from "@tauri-apps/api/core";

export type UninstallStatus = "clean" | "retained" | "partial" | "blocked";

export type UninstallResult = {
  status: UninstallStatus;
  dataRoot: string;
  removed: string[];
  retained: string[];
};

export type UninstallApi = {
  uninstall: (removeData: boolean) => Promise<UninstallResult>;
};

export const uninstallApi: UninstallApi = {
  uninstall: (removeData) =>
    invoke<UninstallResult>("uninstall_corax", { removeData }),
};
