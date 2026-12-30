import { Disclosure, DisclosureTitle } from "../../components/ui/Disclosure.js";
import { Button } from "@base-ui/react/button";
import { PanelEmpty } from "../../components/PanelEmpty.js";
import type { ConversationUiState } from "../../app/conversation-state.js";
import type { LocalizedView } from "../../app/workbench.js";
import { ActivityEntry } from "../activity/ActivityEntry.js";
import type { Instance } from "./agent-projection.js";
import { staleReading } from "./instance-tree.js";
import { nativeFlow } from "./native-flow.js";

export function NativeActivity({
  conversation,
  connected,
  t,
  language,
  open,
  expanded,
}: LocalizedView & {
  conversation: ConversationUiState;
  connected: boolean;
  open: (key: string) => void;
  expanded: boolean;
}) {
  const { runs, detached } = nativeFlow(conversation, connected);
  const receipt = (start: number, end?: number) =>
    end && end !== start ? `#${start} · #${end}` : `#${start}`;
  const status = (row: Instance) =>
    t(
      staleReading(row, connected)
        ? "instance_unknown"
        : `instance_${row.state}`,
    );
  const inspect = (row: Instance) => (
    <Button
      type="button"
      className="native-instance"
      onClick={() => open(row.key)}
    >
      <strong>
        {t(`instance_${row.role}`)} · {row.model ?? "—"}
      </strong>
      <small>
        {row.turn} · {status(row)}
      </small>
    </Button>
  );
  return (
    <Disclosure className="native-flow" open={expanded}>
      <DisclosureTitle>{t("workflowNative")}</DisclosureTitle>
      {!runs.length && !detached.length ? (
        <PanelEmpty icon="activity">{t("activityEmpty")}</PanelEmpty>
      ) : (
        <p>{t("nativeFlowScope")}</p>
      )}
      {runs.map(({ main, steps }, i) => (
        <Disclosure className="native-run" key={main.key} open={i === 0}>
          <DisclosureTitle>
            <strong>
              {main.nativeReceipt.compact
                ? t("nativeCompact")
                : main.nativeReceipt.plan
                  ? t("nativeFlowPlan")
                  : t("instance_main")}{" "}
              · {main.model ?? "—"}
            </strong>
            <small>
              {receipt(main.nativeReceipt.start, main.nativeReceipt.end)} ·{" "}
              {status(main)}
            </small>
          </DisclosureTitle>
          {inspect(main)}
          {main.activityLimited && <p>{t("activityLimit")}</p>}
          {!!steps.length && (
            <ol>
              {steps.map((step) => (
                <li key={step.seq}>
                  {step.kind === "child" ? (
                    <>
                      <small>
                        {receipt(step.seq, step.instance.nativeReceipt.end)} ·{" "}
                        {step.parentSeq
                          ? `${t("instanceParent")} #${step.parentSeq}`
                          : t("instanceDetached")}
                      </small>
                      {inspect(step.instance)}
                    </>
                  ) : (
                    <>
                      <small>{receipt(step.seq, step.last)}</small>
                      <ActivityEntry
                        t={t}
                        language={language}
                        activity={step.activity}
                      />
                    </>
                  )}
                </li>
              ))}
            </ol>
          )}
        </Disclosure>
      ))}
      {!!detached.length && (
        <section>
          <strong>{t("instanceDetached")}</strong>
          {detached.map((row) => (
            <div key={row.key}>
              <small>
                {receipt(row.nativeReceipt.start, row.nativeReceipt.end)}
              </small>
              {inspect(row)}
            </div>
          ))}
        </section>
      )}
    </Disclosure>
  );
}
