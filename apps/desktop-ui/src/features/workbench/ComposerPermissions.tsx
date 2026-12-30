import { Button } from "@base-ui/react/button";
import { chatPermissionModes } from "@corax/protocol";
import type { ChatPermissionControl } from "./use-chat-permission.js";
import { Popover } from "@base-ui/react/popover";
import { FloatingPanel } from "../../components/ui/FloatingPanel.js";
import { useRef, useState } from "react";
import type { AgentProfile } from "@corax/protocol";
import type { Localized } from "../../app/workbench.js";
import { Icon } from "../../components/Icon.js";
import { nativeCapabilities } from "./native-capabilities.js";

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
  const active = approvals && !textOnly ? control : undefined;
  const names = {
    "read-only": "readOnlyDefault",
    "on-request": "permissionAsk",
    "full-access": "permissionFull",
  } as const;
  const hints = {
    "read-only": "permissionReadHint",
    "on-request": "nativeApprovalDetail",
    "full-access": "permissionFullHint",
  } as const;
  const label = active
    ? t(names[active.mode])
    : t(
        textOnly
          ? "textPermission"
          : approvals
            ? "readOnlyDefault"
            : "readOnly",
      );
  const detail = active
    ? t(hints[active.mode])
    : t(
        textOnly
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
          data-permission={active?.mode}
          aria-label={`${t("permissionMode")}: ${label}`}
          title={detail}
        >
          <Icon
            name={active?.mode === "full-access" ? "shield" : "lock"}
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
            {active ? (
              <div
                className="permission-choices"
                role="group"
                aria-label={t("permissionMode")}
              >
                {chatPermissionModes.map((mode) => (
                  <Button
                    key={mode}
                    type="button"
                    data-mode={mode}
                    aria-pressed={active.mode === mode}
                    disabled={disabled}
                    onClick={() => {
                      active.choose(mode);
                      setOpen(false);
                    }}
                  >
                    <strong>
                      {t(names[mode])}
                      {active.mode === mode && <Icon name="check" size={15} />}
                    </strong>
                    <span>{t(hints[mode])}</span>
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
            {!textOnly && (
              <NativeCapabilities
                t={t}
                profile={profile}
                approvals={approvals}
              />
            )}
          </FloatingPanel>
        )}
      </Popover.Root>
    </div>
  );
}

function NativeCapabilities({
  t,
  profile,
  approvals,
}: Localized & { profile?: AgentProfile; approvals: boolean }) {
  if (!profile) return <p role="status">{t("nativeProfileMissing")}</p>;
  const labels = nativeCapabilities(profile);
  return (
    <section className="native-capabilities">
      <strong>Codex · {profile.runtimeVersion}</strong>
      <p>
        {labels.length ? labels.map(t).join(" · ") : t("nativeProfileMissing")}
      </p>
      {approvals && <p>{t("nativeApprovalOptions")}</p>}
      <p>{t("nativeExtensionLimits")}</p>
    </section>
  );
}
