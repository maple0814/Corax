import { Meter } from "@base-ui/react/meter";
import { Disclosure, DisclosureTitle } from "../../components/ui/Disclosure.js";
import { contextAlert } from "./instance-tree.js";
import { contextReading } from "./context-reading.js";
import { ContextSources } from "../../components/ContextSources.js";
import type { LocalizedView } from "../../app/workbench.js";
import type { Instance } from "./agent-projection.js";
import { useTimestamp } from "../preferences/runtime.js";
import { ApiResponseReceipts } from "./ApiResponseReceipts.js";
export function ContextInspector({
  item,
  t,
  language,
  threshold,
  connected,
}: LocalizedView & { item: Instance; threshold: number; connected: boolean }) {
  const ts = useTimestamp();
  const { context } = item;
  const { label, usage, window, sampled, timeLabel } = contextReading(
    item,
    connected,
  );
  return (
    <section className="usage-inspector" aria-label={t("contextSources")}>
      <strong>{t("contextSources")}</strong>
      {item.api && (
        <p className="instance-connection">
          {t(
            item.role === "delegated"
              ? "apiPlannedConnection"
              : "apiRequestedConnection",
          )}{" "}
          {item.connectionId ? (
            <>
              {item.recipient?.source === "api" &&
                item.recipient.stationName && (
                  <bdi>{item.recipient.stationName} · </bdi>
                )}
              <code>{item.connectionId}</code>
            </>
          ) : (
            t("apiConnectionUnknown")
          )}
        </p>
      )}
      {item.reporter && (
        <small>
          {t("reporterInput")} · {item.reporter.runId.slice(0, 12)}
        </small>
      )}
      <p>{t(label)}</p>
      {usage && (
        <>
          <dl>
            <dt>{t("inputUsed")}</dt>
            <dd>{usage.input.toLocaleString(language)}</dd>
            <dt>{t("inputWindow")}</dt>
            <dd>{usage.window?.toLocaleString(language) ?? "—"}</dd>
            <dt>{t("inputTotal")}</dt>
            <dd>{usage.total.toLocaleString(language)}</dd>
          </dl>
          {window && (
            <>
              <Meter.Root
                render={<meter value={window.percent} min={0} max={100} />}
                aria-label={t("inputUsed")}
                min={0}
                max={100}
                value={window.percent}
              />
              <p>
                {window.percent}% · {t("estimatedLeft")}{" "}
                {window.remaining.toLocaleString(language)}
              </p>
              {contextAlert(item, connected, threshold) && (
                <strong>{t("contextAlert")}</strong>
              )}
            </>
          )}
        </>
      )}
      {sampled && timeLabel && (
        <time dateTime={sampled}>
          {t(timeLabel)} · {ts(sampled, true)}
        </time>
      )}
      {context && (
        <ContextSources context={context} t={t} language={language} />
      )}
      <ApiResponseReceipts item={item} t={t} language={language} />
      {item.fact && <AttemptInputs item={item} t={t} language={language} />}
      {item.handoff && (
        <small>
          {t("contextHandoff").replace("{digest}", item.handoff.slice(0, 12))}
        </small>
      )}
      {item.handoffTool && (
        <small>
          {item.handoffTool.verifiedAt
            ? t("handoffToolRead").replace(
                "{seq}",
                String(item.handoffTool.verifiedAt),
              )
            : t("handoffToolPending")}
        </small>
      )}
      <small>{t("contextLimits")}</small>
    </section>
  );
}

function AttemptInputs({
  item,
  t,
  language,
}: LocalizedView & { item: Instance }) {
  const ts = useTimestamp();
  if (!item.dispatchIndex) return <small>{t("inputNoDispatch")}</small>;
  return (
    <Disclosure className="attempt-inputs">
      <DisclosureTitle>
        {t("inputSnapshot")} · {t("run_dispatch")} #{item.dispatchIndex}
      </DisclosureTitle>
      {item.role === "delegated" && !item.thread && (
        <p>{t("workflowUnbound")}</p>
      )}
      {item.inputs && item.readAt ? (
        <>
          <time dateTime={item.readAt}>{ts(item.readAt, true)}</time>
          {!item.inputs.length && <p>{t("inputNone")}</p>}
          {item.inputs.map((input) => (
            <p key={input.file}>
              <strong>{input.file}</strong> ·{" "}
              {t("contextBytes").replace(
                "{count}",
                input.bytes.toLocaleString(language),
              )}
              <br />
              <code>SHA-256 {input.sha256}</code>
            </p>
          ))}
          <small>{t("inputSnapshotLimits")}</small>
        </>
      ) : (
        <p>{t("inputNotListed")}</p>
      )}
    </Disclosure>
  );
}
