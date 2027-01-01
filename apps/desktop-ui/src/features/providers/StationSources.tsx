import { Button } from "@base-ui/react/button";
import type { StationSource, ProviderSettings } from "@corax/protocol";
import type { Localized } from "../../app/workbench.js";
import { AgentMark } from "../../components/AgentMark.js";
import { markForAgent } from "./agent-identity.js";
import "./model-checks.css";
export function importedStation(
  settings: ProviderSettings | undefined,
  source?: StationSource,
) {
  if (!source) return;
  return settings?.providers.find(
    (p) =>
      p.routing?.source?.agent === source.agent &&
      p.routing.source.name === source.name,
  );
}
function summary(source: StationSource) {
  return [source.baseUrl, source.model, source.effort]
    .filter(Boolean)
    .join(" · ");
}
export function StationSources({
  t,
  stations,
  settings,
  choose,
  disabled,
}: Localized & {
  stations?: StationSource[];
  settings?: ProviderSettings;
  choose: (source: StationSource) => void;
  disabled: boolean;
}) {
  if (!stations?.length) return null;
  return (
    <section className="relay-sources">
      <h3>{t("routeSource")}</h3>
      {stations.map((source) => {
        const saved = importedStation(settings, source);
        const previous = saved?.routing?.source;
        const changed = previous && summary(previous) !== summary(source);
        return (
          <div
            className="relay-source"
            key={JSON.stringify([source.agent, source.baseUrl, source.name])}
          >
            <AgentMark kind={markForAgent(source.agent)} size={20} />
            <div>
              <strong>{source.name}</strong>
              <small>
                {changed && <>{summary(previous)} → </>}
                {summary(source)}
              </small>
            </div>
            {saved && !changed ? (
              <small>{t("routeAgain")}</small>
            ) : (
              <Button
                type="button"
                disabled={disabled}
                onClick={() => choose(source)}
              >
                {t(changed ? "providerEditTitle" : "routeImport")}
              </Button>
            )}
          </div>
        );
      })}
    </section>
  );
}
