import { useLayoutEffect, useRef, useState } from "react";
import type { SettingsSection } from "../../app/workbench.js";
import type { SettingsHit } from "./settings-catalog.js";
import type { TranslationKey } from "../../i18n/index.js";

const control =
  'button:not(:disabled), input:not(:disabled):not([type="hidden"]), a[href]';

// Never enable a parent setting or open a confirmation as a side effect of search.
export function useSettingsTarget(active: SettingsSection) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [hit, setHit] = useState<SettingsHit>();
  useLayoutEffect(() => {
    const root = dialog.current;
    if (!root || !hit || hit.id !== active) return;
    const { target } = hit;
    const field = (key: TranslationKey) =>
      root.querySelector<HTMLElement>(`#pref-${key}`);
    let row =
      target &&
      field(target === "modelDisplaySettings" ? "searchModels" : target);
    if (target && !row) {
      if (active === "notifications")
        row = field("noticeQuiet") ?? field("desktopNotices");
      if (active === "studio") row = field("searchModels");
      if (target === "providerApiConnections")
        row =
          root.querySelector<HTMLElement>("#api-connections-heading") ??
          field("providerAdd");
      if (target === "policyReporter") row = field("policy_report");
    }
    const heading = root.querySelector<HTMLElement>(".settings-toolbar h1");
    if (!row) {
      root.querySelector(".settings-scroll")?.scrollTo(0, 0);
      heading?.focus({ preventScroll: true });
      return;
    }
    const focus = row.matches(control)
      ? row
      : (row.querySelector<HTMLElement>(control) ??
        (row.tagName === "H2"
          ? row.nextElementSibling?.querySelector<HTMLElement>(control)
          : null));
    const region = row.closest<HTMLElement>(".settings-row") ?? row;
    region.scrollIntoView({ block: "center" });
    if (!focus) region.tabIndex = -1;
    (focus ?? region).focus({ preventScroll: true });
    region.classList.add("pref-highlight");
    const timer = window.setTimeout(
      () => region.classList.remove("pref-highlight"),
      1500,
    );
    return () => {
      window.clearTimeout(timer);
      region.classList.remove("pref-highlight");
    };
  }, [active, hit]);
  return {
    dialog,
    searchHit: hit?.id === active ? hit : undefined,
    setHit,
  };
}
