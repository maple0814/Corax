import { Button } from "@base-ui/react/button";
import { isNativeModel } from "@corax/protocol";
import { Disclosure, DisclosureTitle } from "../../components/ui/Disclosure.js";
import type { ConversationUiState } from "../../app/conversation-state.js";
import type { LocalizedView } from "../../app/workbench.js";
import { ActivityEntry } from "../activity/ActivityEntry.js";
import type { Instance } from "./agent-projection.js";
import { nativeReportRun } from "./native-test-trace.js";
import { nativeFlow } from "./native-flow.js";

export function NativeReportRecord({
  conversation,
  turnId,
  open,
  returnKey,
  t,
  language,
}: LocalizedView & {
  conversation: ConversationUiState;
  turnId: string;
  open?: (key: string) => void;
  returnKey?: string;
}) {
  // A saved report cannot vouch for a tool that was still running. Use the
  // same event boundaries as Workflow and never infer a final tool status.
  const run = nativeReportRun(conversation, turnId);
  if (!run) return <p>{t("diagramToolsUnavailable")}</p>;
  const { model, key, nativeReceipt } = run.main;
  const { start, end } = nativeReceipt;
  const events = t("diagramTurnEvents")
    .replace("{start}", `#${start}`)
    .replace("{end}", end ? `#${end}` : "—");
  return (
    <>
      <div className="native-report-turn">
        <strong>
          {t("diagramTurnModel")} · {isNativeModel(model) ? model : "—"}
        </strong>
        <small>{events}</small>
        {open && (
          <Button
            type="button"
            aria-label={`${t("workflowLocate")} · ${t("instance_main")} · ${events}`}
            data-return-attempt={returnKey === key ? true : undefined}
            onClick={() => open(key)}
          >
            {t("workflowLocate")}
          </Button>
        )}
      </div>
      <ToolReceipts run={run} t={t} language={language} />
    </>
  );
}

export function InstanceTools({
  conversation,
  item,
  connected,
  contextOnly,
  t,
  language,
}: LocalizedView & {
  conversation: ConversationUiState;
  item: Instance;
  connected: boolean;
  contextOnly: boolean;
}) {
  if (item.role !== "main" || item.api) return null;
  const run = nativeFlow(conversation, connected).runs.find(
    ({ main }) => main === item,
  );
  if (!run) return <small>{t("diagramToolsUnavailable")}</small>;
  return (
    <Disclosure
      className="instance-tools"
      open={!contextOnly && !!item.observedTools}
    >
      <DisclosureTitle>
        {t("instanceToolReceipts")} ·{" "}
        {t("instanceFirstEvent").replace(
          "{number}",
          String(run.main.nativeReceipt.start),
        )}
      </DisclosureTitle>
      <small>{t("instanceToolScope")}</small>
      <ToolReceipts run={run} t={t} language={language} />
    </Disclosure>
  );
}

function ToolReceipts({
  run,
  t,
  language,
}: LocalizedView & {
  run: ReturnType<typeof nativeFlow>["runs"][number];
}) {
  const tools = run.steps.filter((s) => s.kind === "tool");
  const count = run.main.observedTools ?? 0;
  return (
    <div className="native-report-tools">
      {run.main.activityLimited && <p>{t("activityLimit")}</p>}
      {count > tools.length ? (
        <p>
          {t("diagramToolsClipped")
            .replace("{shown}", String(tools.length))
            .replace("{count}", String(count))}
        </p>
      ) : !tools.length ? (
        <p>{t("diagramToolsEmpty")}</p>
      ) : null}
      {tools.map(({ seq, last, activity }) => (
        <div key={seq}>
          <small>
            #{seq}
            {last !== seq && ` · #${last}`} · {activity.execution?.itemId}
          </small>
          <ActivityEntry t={t} language={language} activity={activity} />
        </div>
      ))}
    </div>
  );
}
