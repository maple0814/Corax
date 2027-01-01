import {
  isRemoteRef,
  remoteAgent,
  remoteModel,
  relayProfile,
  runtimeNames,
  supportedChatPermissions,
  supports,
  type AgentProfile,
  type ProviderInfo,
  type WorkbenchCapability,
} from "@corax/protocol";
import type { Localized } from "../../app/workbench.js";
import { permissionNames } from "../workbench/permission-labels.js";
import { statusKeys } from "../providers/check-status.js";

const capabilities = [
  ["plan", "studioPlan"],
  ["tools", "studioToolCalls"],
  ["mcp", "studioMcp"],
  ["skills", "studioSkills"],
] as const satisfies readonly [WorkbenchCapability, string][];

type Props = Localized & {
  model: string;
  provider?: ProviderInfo;
  local?: AgentProfile;
  managed?: import("@corax/protocol").ManagedAgentProfile;
};

export function ModelCapabilities({
  t,
  model,
  provider,
  local,
  managed,
}: Props) {
  const remote = isRemoteRef(model);
  const agent = remoteAgent(model);
  const routing =
    remote && provider?.id === model.slice(7, 43)
      ? provider.routing
      : undefined;
  const check = routing?.checks.find(
    (item) => item.model === remoteModel(model),
  );
  const matches =
    agent &&
    check?.agents.includes(agent) &&
    (!routing?.available || routing.available.includes(agent));
  const profile = remote
    ? matches
      ? relayProfile(routing, model)
      : undefined
    : local?.runtime === "codex"
      ? local
      : undefined;
  const known =
    profile &&
    profile.runtimeVersion !== "unknown" &&
    profile.capabilities.length > 0;
  const permissions = supportedChatPermissions(profile)
    .filter((mode) => !managed?.requireApproval || mode === "approval-required")
    .map((mode) => t(permissionNames[mode]));
  const unknown = t("studioUnknown");
  const label = agent
    ? runtimeNames[agent]
    : remote
      ? unknown
      : runtimeNames.codex;
  const checkLabel = !remote
    ? t("studioLocalCatalog")
    : check && (check.status !== "passed" || matches)
      ? t(statusKeys[check.status])
      : unknown;
  return (
    <dl className="studio-model-matrix" aria-label={t("studioMatrix")}>
      <div>
        <dt>{t("studioProvider")}</dt>
        <dd>{remote ? (provider?.name ?? unknown) : t("thisDevice")}</dd>
      </div>
      <div>
        <dt>{t("studioAgent")}</dt>
        <dd>{label}</dd>
      </div>
      <div>
        <dt>{t("studioCheckStatus")}</dt>
        <dd>{checkLabel}</dd>
      </div>
      <div>
        <dt>{t("studioProfile")}</dt>
        <dd>{known ? [label, profile.runtimeVersion].join(" ") : unknown}</dd>
      </div>
      {managed && (
        <div className="studio-permission-modes">
          <dt>{t("managedTitle")}</dt>
          <dd>
            {managed.name}
            {managed.reviewSource &&
              " · " +
                t("managedReview") +
                " · " +
                t(
                  managed.reviewSource === "off"
                    ? "managedDisabled"
                    : "managedBuiltin",
                )}
            {managed.readOnlyWorkflows &&
              " · " + t("managed_readOnlyWorkflows")}
            {!!managed.disabledMcp.length &&
              " · " +
                t("managedDisabled") +
                " " +
                managed.disabledMcp.join(", ")}
          </dd>
        </div>
      )}
      <div className="studio-permission-modes">
        <dt>{t("studioPermission")}</dt>
        <dd>
          {permissions.length
            ? permissions.join(" / ")
            : known
              ? supports(profile, "readOnly")
                ? t("readOnly")
                : t("studioUnsupported")
              : unknown}
        </dd>
      </div>
      {capabilities.map(([key, title]) => (
        <div key={key}>
          <dt>{t(title)}</dt>
          <dd>
            {known
              ? supports(profile, key)
                ? t("studioEnabled")
                : t("studioUnsupported")
              : unknown}
          </dd>
        </div>
      ))}
    </dl>
  );
}
