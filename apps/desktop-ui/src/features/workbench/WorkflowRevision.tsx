import { Disclosure, DisclosureTitle } from "../../components/ui/Disclosure.js";
import { CheckboxControl } from "../../components/ui/CheckboxControl.js";
import { Button } from "@base-ui/react/button";
import { Form } from "@base-ui/react/form";
import { Fieldset } from "@base-ui/react/fieldset";
import { Dropdown } from "../../components/ui/Dropdown.js";
import { useState } from "react";
import type {
  Adjustment,
  ExecutorReturn,
  PlanRevision,
  PlanStep,
  PlanView,
} from "@corax/protocol";
import type { Localized } from "../../app/workbench.js";
import { executorOption } from "./plan-identity.js";
import {
  assignmentChanges,
  downstreamOf,
  stepName,
} from "./workflow-assignments.js";

export type Adjust = (command: Adjustment) => Promise<boolean>;

export function AssignmentDiff({
  t,
  revision,
  plans,
}: Localized & { revision: PlanRevision; plans: PlanView[] }) {
  if (!revision.parentId) return null;
  const changes = assignmentChanges(revision, plans);
  if (!changes) return <small>{t("workflowParentMissing")}</small>;
  if (!changes.length) return null;
  return (
    <Disclosure className="assignment-diff" open>
      <DisclosureTitle>{t("workflowAssignmentChanges")}</DisclosureTitle>
      {changes.map(({ id, before, after }) => (
        <div key={id}>
          <strong>{id}</strong>
          {(
            [
              ["workflowBefore", before],
              ["workflowAfter", after],
            ] as const
          ).map(([key, value]) => (
            <p key={key}>
              {t(key)} ·{" "}
              {value ? (
                <>
                  {value.executor} · {t("planRequires")} {value.dependencies}
                </>
              ) : (
                "—"
              )}
            </p>
          ))}
        </div>
      ))}
    </Disclosure>
  );
}

export function EditNode({
  t,
  adjust,
  revision: r,
  step,
  previous,
}: Localized & {
  adjust: Adjust;
  revision: PlanRevision;
  step: PlanStep;
  previous?: ExecutorReturn;
}) {
  const [failed, setFailed] = useState(false);
  const [pending, setPending] = useState(false);
  const [executor, setExecutor] = useState(step.executorProfileId);
  const [dependsOn, setDependencies] = useState(step.dependsOn);
  const profiles = new Set(r.executors?.map((e) => e.id));
  if (r.policy?.participation !== "coordinate") profiles.add("main");
  const choice =
    previous?.targetHash === r.hash && previous.stepId === step.stepId
      ? previous
      : undefined;
  if (choice) profiles.add(choice.profile.id);
  const blocked = downstreamOf(r.draft.steps, step.stepId);
  const unchanged =
    executor === step.executorProfileId &&
    dependsOn.length === step.dependsOn.length &&
    step.dependsOn.every((id) => dependsOn.includes(id));
  const disabled =
    pending ||
    unchanged ||
    !profiles.has(executor) ||
    dependsOn.some((id) => blocked.has(id));
  return (
    <Form
      noValidate={false}
      className="assignment-edit"
      onSubmit={async (event) => {
        event.preventDefault();
        if (disabled) return;
        setPending(true);
        try {
          setFailed(
            !(await adjust({
              type: "plan.adjust",
              sessionId: r.sessionId,
              revisionId: r.revisionId,
              hash: r.hash,
              stepId: step.stepId,
              executor,
              ...(choice?.profile.id === executor
                ? { restore: choice.source.hash }
                : {}),
              dependsOn,
            })),
          );
        } catch {
          setFailed(true);
        } finally {
          setPending(false);
        }
      }}
    >
      <label>
        {t("executorTitle")}
        <Dropdown
          name="executor"
          label={t("executorTitle")}
          value={executor}
          disabled={pending}
          onChange={setExecutor}
          options={[...profiles].map((value) => ({
            value,
            label:
              (value === "main" ? `${t("mainAgent")} · ` : "") +
              executorOption(
                choice?.profile.id === value ? choice.source : r,
                value,
              ),
          }))}
        />
      </label>
      {r.draft.steps.length > 1 && (
        <Fieldset.Root disabled={pending}>
          <legend>{t("planRequires")}</legend>
          {r.draft.steps
            .filter((s) => s.stepId !== step.stepId)
            .map((s) => (
              <label key={s.stepId}>
                <CheckboxControl
                  name="dependency"
                  value={s.stepId}
                  checked={dependsOn.includes(s.stepId)}
                  disabled={blocked.has(s.stepId)}
                  onCheckedChange={(next) =>
                    setDependencies(
                      next
                        ? [...dependsOn, s.stepId]
                        : dependsOn.filter((id) => id !== s.stepId),
                    )
                  }
                />
                {stepName(s)}
                {blocked.has(s.stepId) && ` · ${t("workflowCycle")}`}
              </label>
            ))}
        </Fieldset.Root>
      )}
      <Button type="submit" disabled={disabled}>
        {t("workflowRevise")}
      </Button>
      {failed && <p role="alert">{t("staleReview")}</p>}
    </Form>
  );
}
