import { useState } from "react";
import type { StationSource } from "@corax/protocol";
import type { Localized } from "../../app/workbench.js";
import { importedStation } from "../providers/StationSources.js";
import { ProviderForm } from "../providers/ProviderForm.js";
import { ModelChecks } from "../providers/ModelChecks.js";
import type { ConnectedApi, Onboarding } from "./use-onboarding.js";
export function ApiStep({
  t,
  api,
  flow,
  source,
}: Localized & {
  api: ConnectedApi;
  flow: Onboarding;
  source?: StationSource;
}) {
  const [saved, setSaved] = useState<string>();
  const current = importedStation(api.providers, source);
  const provider = api.providers.providers.find((p) => p.name === saved);
  if (provider?.routing)
    return (
      <ModelChecks
        t={t}
        provider={provider}
        error={api.providerError}
        run={api.manageProvider}
        done={() => flow.go("model")}
        busy={api.providerBusy}
      />
    );
  return (
    <ProviderForm
      t={t}
      source={source}
      names={api.providers.providers
        .filter((p) => p.id !== current?.id)
        .map((p) => p.name)}
      editor={current ?? "new"}
      busy={api.providerBusy}
      onClose={() => flow.go("welcome")}
      onCredentialsChange={() => setSaved(undefined)}
      saveError={api.providerError}
      onSave={async (cmd) => {
        if (cmd.action === "save" && (await api.manageProvider(cmd)))
          setSaved(cmd.name);
      }}
    />
  );
}
