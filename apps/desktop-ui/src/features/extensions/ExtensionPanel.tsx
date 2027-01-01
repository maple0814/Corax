import { Button } from "@base-ui/react/button";
import type { Localized, Workspace } from "../../app/workbench.js";
import { Icon } from "../../components/Icon.js";
import { Switch } from "../preferences/Controls.js";
import { extensionIssues } from "./health.js";
import { extensionTypes, type ExtensionPage } from "./categories.js";
import { LocalInventory, type DiscoveryProps } from "./LocalInventory.js";
import { useReviewControls, type ExtensionApi } from "./use-review-controls.js";
import "./extensions.css";
export type { ExtensionApi } from "./use-review-controls.js";

type Project = Localized & {
  busy: boolean;
  workspace?: Workspace;
  onChoose: () => void;
};
type ManagedType = "mcp" | "skill";

function ReviewControls({
  api,
  t,
  type,
  busy,
}: Localized & { api: ExtensionApi; type: ManagedType; busy: boolean }) {
  const { report, pending, act } = useReviewControls(api);
  const controls = report?.controls;
  const key = type === "mcp" ? "extReviewMcp" : "extReviewSkill";
  const enabled = controls?.[type];
  const locked = !!pending || busy;
  const issues = extensionIssues(report);
  const message = !report
    ? t("studioWorking")
    : report.state === "blocked"
      ? t(`ext_${report.result}`)
      : !controls
        ? t("extUnavailable")
        : report.result !== "ready"
          ? t(`ext_${report.result}`)
          : undefined;
  return (
    <div className="setting-card extension-managed" aria-busy={!!pending}>
      <div className="settings-row" id={`pref-${key}`}>
        <div>
          <strong>{t(key)}</strong>
          <p>{t(type === "mcp" ? "extMcpHelp" : "extSkillHelp")}</p>
          {enabled && type === "skill" && (
            <p>{t(controls?.mcp ? "extFromMcp" : "extFromPackage")}</p>
          )}
        </div>
        {controls && (
          <Switch
            label={t(key)}
            checked={!!enabled}
            disabled={locked || !!report?.ticket}
            onChange={(checked) =>
              void act(checked ? `enable-${type}` : `disable-${type}`)
            }
          />
        )}
      </div>
      <div className="extension-actions">
        {issues.length > 0 && !report?.ticket ? (
          <span role="alert">
            {issues.map((issue) => t(`extIssue_${issue}`)).join(" ")}
          </span>
        ) : message ? (
          <span role={report?.state === "blocked" ? "alert" : "status"}>
            {message}
          </span>
        ) : (
          <span role="status">
            {t(
              enabled
                ? "ext_active"
                : report?.state === "absent"
                  ? "ext_absent"
                  : "ext_disabled",
            )}
            {type === "mcp" && enabled && (
              <>
                {" "}
                · {t("extClients").replace("{count}", String(report?.clients))}
              </>
            )}
          </span>
        )}
        {report?.ticket ? (
          <>
            <Button
              type="button"
              disabled={!!pending}
              className="field-control"
              onClick={() => void act("status")}
            >
              {t("extCancel")}
            </Button>
            <Button
              type="button"
              disabled={locked}
              className="field-control danger-control"
              onClick={() => void act("uninstall", report.ticket)}
            >
              {t("ext_uninstall")}
            </Button>
          </>
        ) : (
          <>
            {type === "mcp" && enabled && (
              <>
                <Button
                  type="button"
                  disabled={locked}
                  className="field-control"
                  onClick={() => void act("check-mcp")}
                >
                  {t(
                    issues.includes("mcp_check_failed")
                      ? "extRetryCheck"
                      : "extCheck",
                  )}
                </Button>
                <Button
                  type="button"
                  disabled={locked}
                  className="field-control"
                  onClick={() => void act("reload")}
                >
                  {t("ext_reload")}
                </Button>
              </>
            )}
            {type === "skill" && controls && report?.state !== "absent" && (
              <Button
                type="button"
                disabled={locked}
                className="field-control"
                id="pref-extRemove"
                onClick={() => void act("plan")}
              >
                {t("ext_plan")}
              </Button>
            )}
            <Button
              type="button"
              className="icon-button"
              disabled={!!pending}
              aria-label={t("ext_status")}
              title={t("ext_status")}
              onClick={() => void act("status")}
            >
              <Icon name="reconnect" size={15} />
            </Button>
          </>
        )}
      </div>
    </div>
  );
}

export function ExtensionPanel({
  page,
  api,
  t,
  workspace,
  busy,
  onChoose,
  ...discovery
}: Project & DiscoveryProps & { page: ExtensionPage; api?: ExtensionApi }) {
  const type = extensionTypes[page];
  return (
    <div id={page} className="extension-settings">
      {(type === "mcp" || type === "skill") && (
        <section className="settings-section-panel">
          <div className="extension-heading">
            <h2>{t("extManaged")}</h2>
            <Button
              type="button"
              onClick={onChoose}
              disabled={busy}
              title={workspace?.path}
            >
              <Icon name="folder" size={14} />
              <span>
                {workspace?.name ??
                  t(api ? "unassociatedConversation" : "chooseWorkspace")}
              </span>
              <Icon name="chevron" size={13} />
            </Button>
          </div>
          {api ? (
            <ReviewControls api={api} type={type} busy={busy} t={t} />
          ) : (
            <p>{t("extNoRunner")}</p>
          )}
        </section>
      )}
      <LocalInventory key={type} {...discovery} busy={busy} type={type} t={t} />
    </div>
  );
}
