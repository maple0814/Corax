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
  profile,
}: Localized & {
  textOnly: boolean;
  ordinaryNative: boolean;
  profile?: AgentProfile;
}) {
  const container = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const approvals =
    ordinaryNative &&
    profile?.runtime === "codex" &&
    profile.capabilities.includes("approvals");
  const label = t(
    textOnly ? "textPermission" : approvals ? "readOnlyDefault" : "readOnly",
  );
  const detail = t(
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
          aria-label={label}
          title={detail}
        >
          <Icon name="lock" size={15} />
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
            <strong>
              <Icon name="lock" size={15} />
              {label}
              <Icon name="check" size={15} />
            </strong>
            <p>{detail}</p>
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
