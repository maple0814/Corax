import { useLayoutEffect, useState } from "react";
import type { ProviderSettings } from "@corax/protocol";

type Input = {
  scope: string;
  existing: boolean;
  creating: boolean;
  draft: string;
  choice?: string;
  nativeModel: boolean;
  providers?: ProviderSettings;
  providerBusy: boolean;
};

// Only the unbound composer follows the project. Remember what it displayed
// before typing, including an unresolved recipient. A restored scratch draft
// has no trusted recipient after leaving its scope and requires a fresh pick.
export function useDefaultRecipient({
  scope,
  existing,
  creating,
  draft,
  choice,
  nativeModel,
  providers,
  providerBusy,
}: Input) {
  const [anchor, setAnchor] = useState<{ scope: string; target: string }>();
  const prior = anchor?.scope === scope ? anchor : undefined;
  const configured =
    providers && !providerBusy ? (providers.main ?? "codex") : "";
  const target =
    choice ??
    (nativeModel
      ? "codex"
      : draft || creating
        ? (prior?.target ?? "")
        : configured);
  useLayoutEffect(() => {
    if (existing) {
      setAnchor(undefined);
    } else if (!prior || prior.target !== target) {
      setAnchor({ scope, target });
    }
  }, [scope, existing, prior, target]);
  return target;
}
