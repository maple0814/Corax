import {
  permissionNames as names,
  permissionHints as hints,
} from "./permission-labels.js";
import { Button } from "@base-ui/react/button";
import { chatPermissionModes } from "@corax/protocol";
import type { ChatPermissionControl } from "./use-chat-permission.js";
import { Popover } from "@base-ui/react/popover";
import { FloatingPanel } from "../../components/ui/FloatingPanel.js";
import { useRef, useState } from "react";
import type { AgentProfile } from "@corax/protocol";
import type { Localized } from "../../app/workbench.js";
import { Icon } from "../../components/Icon.js";

export function ComposerPermissions({
  t,
  textOnly,
  ordinaryNative,
  control,
  disabled,
  profile,
}: Localized & {
  textOnly: boolean;
  ordinaryNative: boolean;
  control?: ChatPermissionControl;
  disabled?: boolean;
  profile?: AgentProfile;
}) {
  const container = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const approvals =
    ordinaryNative &&
    profile?.runtime === "codex" &&
    profile.capabilities.includes("approvals");
  const active =
    ordinaryNative && (control?.relay || (approvals && !textOnly))
      ? control
      : undefined;
  const hint = (mode: ChatPermissionControl["mode"]) => {
    if (active?.agent === "Grok Build") return t("permissionGrokWrite");
    if (active?.agent === "Gemini CLI") {
      if (mode === "full-access") return t("permissionGeminiFull");
      if (mode === "auto-accept-edits") return t("permissionGeminiEdits");
    }
    return t(hints[mode]);
  };
  const selected = active?.mode;
  const label = active
    ? (active.agent ? `${active.agent} · ` : "") + t(names[active.mode])
    : t(
        textOnly && !control?.agent
          ? "textPermission"
          : approvals
            ? "readOnlyDefault"
            : "readOnly",
      );
  const detail = active
    ? active.supervised
      ? t("permissionFallback")
      : hint(active.mode)
    : t(
        textOnly && !control?.agent
          ? "textPermissionDetail"
          : approvals
            ? "nativeApprovalDetail"
            : "permissionDetail",
      );
  return (
    <div className="permission-control" ref={container}>
      <Popover.Root open={open} onOpenChange={(next) => setOpen(next)}>
        <Popover.Trigger
          type="button"
          className="composer-mode"
          data-permission={selected}
          aria-label={`${t("permissionMode")}: ${label}`}
          title={detail}
        >
          <Icon
            name={selected === "full-access" ? "shield" : "lock"}
            size={15}
          />
          <span>{label}</span>
          <Icon name="chevron" size={14} />
        </Popover.Trigger>
        {open && (
          <FloatingPanel
            container={container}
            className="permission-menu"
            label={t("permissionMode")}
            side="top"
            align="start"
          >
            {active?.agent === "Gemini CLI" && active.modes?.length === 1 && (
              <p role="status">{t("permissionGeminiRestricted")}</p>
            )}
            {active?.supervised && (
              <p role="status">{t("permissionFallback")}</p>
            )}
            {active ? (
              <div
                className="permission-choices"
                role="group"
                aria-label={t("permissionMode")}
              >
                {(active.modes ?? chatPermissionModes).map((mode) => (
                  <Button
                    key={mode}
                    type="button"
                    data-mode={mode}
                    aria-pressed={selected === mode}
                    disabled={disabled}
                    onClick={() => {
                      active.choose(mode);
                      setOpen(false);
                    }}
                  >
                    <strong>{t(names[mode])}</strong>
                    <span>{hint(mode)}</span>
                    {selected === mode && <Icon name="check" size={16} />}
                  </Button>
                ))}
              </div>
            ) : (
              <>
                <strong>
                  <Icon name="lock" size={15} />
                  {label}
                </strong>
                <p>{detail}</p>
              </>
            )}
            {!textOnly && !active && !profile && (
              <p role="status">{t("nativeProfileMissing")}</p>
            )}
          </FloatingPanel>
        )}
      </Popover.Root>
    </div>
  );
}
