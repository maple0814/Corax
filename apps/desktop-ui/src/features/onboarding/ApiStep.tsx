import { useState } from "react";
import type { Localized } from "../../app/workbench.js";
import { ProviderForm } from "../providers/ProviderForm.js";
import { ProviderModels } from "../providers/ProviderModels.js";
import type { ProbeState } from "../providers/provider-view.js";
import type { ConnectedApi, Onboarding } from "./use-onboarding.js";
export function ApiStep({
  t,
  api,
  flow,
}: Localized & { api: ConnectedApi; flow: Onboarding }) {
  const [probe, setProbe] = useState<ProbeState>({ state: "idle" });
  const [models, setModels] = useState<string[]>([]);
  const [failed, setFailed] = useState(false);
  function reset() {
    setFailed(false);
    setModels([]);
    setProbe({ state: "idle" });
  }
  return (
    <>
      <ProviderForm
        guided
        t={t}
        editor="new"
        busy={api.providerBusy || probe.state === "pending"}
        onClose={() => flow.go("welcome")}
        probe={probe}
        onCredentialsChange={reset}
        saveError={
          failed ? (api.providerError ?? "providerUnknown") : undefined
        }
        onProbe={async (cmd) => {
          reset();
          setProbe({ state: "pending", mode: "models" });
          const result = await api.probeProvider(cmd);
          if (result.ok) {
            setModels(result.probe.models);
            setProbe({ state: "success", mode: "models" });
          } else setProbe({ state: "error", error: result.error });
        }}
        onSave={async (cmd) => {
          reset();
          if (await api.manageProvider(cmd)) flow.go("model");
          else setFailed(true);
        }}
      />
      {models.length > 0 && (
        <section className="setup-preview">
          <strong role="status">
            {t("setupConnectionReady").replace(
              "{count}",
              String(models.length),
            )}
          </strong>
          <ProviderModels t={t} models={models} />
        </section>
      )}
    </>
  );
}
