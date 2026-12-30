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

export type Recipient = { main: string; nativeModel?: string };

// The default is a pair. Preserve both parts while typing, even if the
// global default changes or the provider list is temporarily unavailable.
export function draftRecipient(
  {
    choice,
    nativeModel,
    draft,
    creating,
    providers,
    providerBusy,
  }: Omit<Input, "existing" | "scope">,
  prior?: Recipient,
): Recipient {
  if (choice !== undefined || nativeModel) return { main: choice ?? "codex" };
  // A restored draft has no trusted recipient until the user picks one.
  if (draft || creating) return prior ?? { main: "" };
  if (!providers || providerBusy) return { main: "" };
  return {
    main: providers.main ?? "codex",
    nativeModel: providers.nativeModel,
  };
}
export function useDefaultRecipient(input: Input) {
  const { scope, existing } = input;
  const [anchor, setAnchor] = useState<Recipient & { scope: string }>();
  const prior = anchor?.scope === scope ? anchor : undefined;
  const { main, nativeModel } = draftRecipient(input, prior);
  useLayoutEffect(() => {
    if (existing) setAnchor(undefined);
    else if (prior?.main !== main || prior.nativeModel !== nativeModel)
      setAnchor({ scope, main, nativeModel });
  }, [scope, existing, prior, main, nativeModel]);
  return { main, nativeModel };
}
