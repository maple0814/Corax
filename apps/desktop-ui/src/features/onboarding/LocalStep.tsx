import { StationSources } from "../providers/StationSources.js";
import { ApiStep } from "./ApiStep.js";
import { Button } from "@base-ui/react/button";
import { useState } from "react";
import type { ProviderDiscovery, LocalProviderInfo } from "@corax/protocol";
import type { Localized } from "../../app/workbench.js";
import { CheckboxControl } from "../../components/ui/CheckboxControl.js";
import { AgentMark } from "../../components/AgentMark.js";
import { Icon } from "../../components/Icon.js";
import { ModelCount, ProviderModels } from "../providers/ProviderModels.js";
import type { ConnectedApi, Onboarding } from "./use-onboarding.js";
type Props = Localized & { api: ConnectedApi; flow: Onboarding };
function Source({
  t,
  source,
  checked,
  busy,
  toggle,
}: Localized & {
  source: LocalProviderInfo;
  checked: boolean;
  busy: boolean;
  toggle: (value: boolean) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="setup-source">
      <div className="setup-source-line">
        <label>
          <CheckboxControl
            checked={checked}
            disabled={busy}
            onCheckedChange={toggle}
            aria-label={source.name}
          />
          <AgentMark
            kind={source.id === "claude-code" ? "claude" : source.id}
            size={20}
          />
          <strong>{source.name}</strong>
        </label>
        <Button
          type="button"
          aria-expanded={open}
          aria-label={t("setupShow") + " · " + source.name}
          onClick={() => setOpen(!open)}
        >
          <ModelCount t={t} count={source.models.length} />
          <Icon name={open ? "chevron" : "right"} size={14} />
        </Button>
      </div>
      {source.id !== "codex" && <small>{t("setupUnsupported")}</small>}
      {open && <ProviderModels t={t} models={source.models} />}
    </div>
  );
}
function Candidates({
  api,
  t,
  flow,
  discovery,
}: Props & { discovery: ProviderDiscovery }) {
  const [station, choose] = useState<import("@corax/protocol").StationSource>();
  const [sources, setSources] = useState(() =>
    discovery.candidates.map((c) => c.id),
  );
  if (station) return <ApiStep t={t} api={api} flow={flow} source={station} />;
  return (
    <>
      <StationSources
        t={t}
        stations={discovery.stations}
        settings={api.providers}
        choose={choose}
        disabled={api.providerBusy}
      />
      <div className="setup-sources">
        {discovery.candidates.map((source) => (
          <Source
            key={source.id}
            t={t}
            source={source}
            busy={api.providerBusy}
            checked={sources.includes(source.id)}
            toggle={(checked) =>
              setSources((prev) =>
                checked
                  ? [...prev, source.id]
                  : prev.filter((id) => id !== source.id),
              )
            }
          />
        ))}
      </div>
      <Button
        type="button"
        className="setup-primary"
        disabled={!sources.length || api.providerBusy}
        onClick={async () => {
          if (
            await api.manageProvider({
              type: "provider.manage",
              action: "import-local",
              discoveryId: discovery.discoveryId,
              sources,
            })
          )
            flow.go("model");
        }}
      >
        {t(api.providerBusy ? "providerSaving" : "providerDiscoveryImport")}
      </Button>
    </>
  );
}
export function LocalStep(props: Props) {
  const { t, api, flow } = props;
  const preview = flow.requested ? api.providerDiscovery : undefined;
  return (
    <>
      {flow.requested && api.providerError && !api.providerBusy && (
        <p role="alert">{t(api.providerError)}</p>
      )}
      {!flow.requested && <p>{t("setupLocalResume")}</p>}
      {preview ? (
        <Candidates {...props} key={preview.discoveryId} discovery={preview} />
      ) : api.providerBusy ? (
        <p role="status">{t("setupReading")}</p>
      ) : null}
      <div className="setup-actions">
        <Button
          type="button"
          className="setup-link"
          disabled={api.providerBusy}
          onClick={flow.readLocal}
        >
          {t(flow.requested ? "setupReadAgain" : "setupRead")}
        </Button>
        <Button
          type="button"
          className="setup-link"
          disabled={api.providerBusy}
          onClick={() => flow.go("api")}
        >
          {t("setupInstead")}
        </Button>
      </div>
    </>
  );
}
