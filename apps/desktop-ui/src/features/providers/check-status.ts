import type { CheckState } from "@corax/protocol";
import type { TranslationKey } from "../../i18n/index.js";

export const statusKeys: Record<CheckState, TranslationKey> = {
  passed: "routeConnected",
  limited: "routeLimited",
  incompatible: "routeUnsupported",
  auth: "provider_auth",
  timeout: "routeTimeout",
  network: "provider_network",
  invalid: "routeFailed",
  cancelled: "routeStopped",
  unknown: "routeUnknown",
  retired: "routeRetired",
};
