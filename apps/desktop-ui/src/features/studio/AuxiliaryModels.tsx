import { Field } from "@base-ui/react/field";
import { useState } from "react";
import { Button } from "@base-ui/react/button";
import type { ProviderSettings } from "@corax/protocol";
import { targetOptions } from "../providers/ManagedProfiles.js";
import type { Localized } from "../../app/workbench.js";
import type { CallDesk } from "../composer/desk-client.js";

export function AuxiliaryModels({
  providers,
  t,
  call,
  initial = "",
  only,
}: Localized & {
  providers?: ProviderSettings;
  call: CallDesk;
  initial?: string;
  only?: "tool" | "summary";
}) {
  const [input, edit] = useState(initial.slice(0, 8192));
  const [output, show] = useState("");
  const [pending, setPending] = useState(false);
  const [failed, fail] = useState(false);
  const state = providers?.managed;
  if (!state || (only ? !state[only] : !state.tool && !state.summary))
    return null;
  const targets = targetOptions(providers);
  return (
    <section aria-busy={pending}>
      <strong>
        {t(
          only === "tool"
            ? "managed_tool"
            : only === "summary"
              ? "managed_summary"
              : "managedAssist",
        )}
      </strong>
      {initial.length > 8192 && <small>{t("nativeTruncated")}</small>}
      <small>{t("managedAssistHelp")}</small>
      <Field.Root>
        <Field.Control
          render={
            <textarea
              maxLength={8192}
              disabled={pending}
              value={input}
              aria-label={t("managedInput")}
              onChange={(e) => {
                edit(e.currentTarget.value);
                show("");
                fail(false);
              }}
            />
          }
        />
      </Field.Root>
      {(["tool", "summary"] as const).map((role) => {
        const ref = state[role];
        if (!ref || (only && only !== role)) return null;
        const label = targets.find((x) => x.value === ref)?.label;
        return (
          <div className="studio-bar" key={role}>
            <Button
              disabled={!label || pending || !input.trim()}
              onClick={async () => {
                setPending(true);
                fail(false);
                show("");
                try {
                  const result = await call({
                    kind: "assist",
                    input,
                    role,
                    ref,
                    revision: state.revision,
                  });
                  if (result.ref !== ref || result.role !== role)
                    throw Error("binding_changed");
                  show(label + "\n" + result.output);
                } catch {
                  fail(true);
                } finally {
                  setPending(false);
                }
              }}
            >
              {t(role === "tool" ? "managedAnalyze" : "managedSummarize")} ·{" "}
              {label ?? t("executorMissing")}
            </Button>
          </div>
        );
      })}
      {pending && <small role="status">{t("studioWorking")}</small>}
      {failed && <p role="alert">{t("managedStale")}</p>}
      {output && <pre>{output}</pre>}
    </section>
  );
}
