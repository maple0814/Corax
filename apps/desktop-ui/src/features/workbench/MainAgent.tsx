import { Disclosure, DisclosureTitle } from "../../components/ui/Disclosure.js";
import { Button } from "@base-ui/react/button";
import { Modal } from "../../components/ui/Modal.js";
import {
  handoffTool,
  type ContextReference,
  type ModelSelection,
  type ProviderSettings,
} from "@corax/protocol";
import type { Text } from "../../app/workbench.js";
import type { useMainAgent } from "./use-main-agent.js";
import { apiModels } from "../providers/model-label.js";
import { nativeRecipient } from "./composer-models.js";

export function MainAgent({
  model,
  materials = [],
  t,
  providers,
  disabled,
}: {
  materials?: readonly ContextReference[];
  model: ReturnType<typeof useMainAgent>;
  t: Text;
  providers?: ProviderSettings;
  disabled: boolean;
}) {
  const { review } = model;

  const options = apiModels(providers);
  const name = (target?: string, native?: ModelSelection) => {
    if (target !== "codex")
      return options.find((o) => o.value === target)?.name;
    const label = nativeRecipient(model.models, native);
    return label && native?.effort
      ? `${label} · ${t("reasoningEffort")}: ${native.effort}`
      : label;
  };
  const previous = model.returned;
  const previousName = name(previous, model.returnedNative);
  const current = name(
    model.selected,
    review || previous ? model.native : undefined,
  );
  const label = current ?? t("executorMissing");
  const title = `${t("handoffTitle")} · ${label}`;
  const hint = t(
    !model.selected
      ? "mainUnconfirmed"
      : !current
        ? "defaultMainMissing"
        : model.selected === "codex"
          ? "commandMigration"
          : "textOnly",
  );
  return (
    <div className="native-history main-agent">
      <span title={hint}>{hint}</span>
      {previous && (
        <div className="handoff-return">
          <span role="status">
            {t("handoffReturned")}
            <bdi>{label}</bdi>
          </span>{" "}
          {previousName && (
            <Button
              type="button"
              disabled={disabled || !!review}
              onClick={model.reselect}
            >
              {t("handoffReselect")} <bdi>{previousName}</bdi>
            </Button>
          )}
        </div>
      )}
      <Modal
        className="workbench-dialog"
        open={!!review}
        label={title}
        onDismiss={() => review?.resolve(false)}
      >
        {review && (
          <>
            <strong data-handoff-digest={review.preview.digest}>{title}</strong>
            {review.preview.summary ? (
              <>
                <p>{t("handoffDetail")}</p>
                <pre>{review.preview.summary}</pre>
              </>
            ) : (
              <p>{t("handoffNoExcerpt")}</p>
            )}
            {!!materials.length && (
              <>
                <strong>{t("studioSupplement")}</strong>
                {materials.map((m, i) => (
                  <Disclosure key={i}>
                    <DisclosureTitle>{m.label}</DisclosureTitle>
                    {m.kind === "image" ? (
                      <img
                        style={{ maxWidth: "100%" }}
                        alt={m.label}
                        src={m.text}
                      />
                    ) : (
                      <pre>{m.text}</pre>
                    )}
                  </Disclosure>
                ))}
              </>
            )}
            <small>
              {t("studioEstimate")} ≈{" "}
              {Math.ceil(
                new TextEncoder().encode(
                  [
                    review.preview.summary,
                    ...materials
                      .filter((m) => m.kind !== "image")
                      .map((m) => m.text),
                  ].join("\n"),
                ).length / 3,
              )}{" "}
              · {t("studioTextEstimate")}
            </small>
            {review.preview.truncated && <p>{t("nativeTruncated")}</p>}
            <Button
              type="button"
              onClick={() => review.resolve(false)}
              data-testid="handoff-cancel"
            >
              {t("handoffCancel")}
            </Button>{" "}
            <Button
              type="button"
              onClick={() => review.resolve(true)}
              data-testid="handoff-send"
            >
              {t("handoffSend")}
            </Button>
            {review.toolAvailable && (
              <>
                <p>{t("handoffToolHint")}</p>
                <Button
                  type="button"
                  onClick={() => review.resolve(handoffTool)}
                >
                  {t("handoffToolSend")}
                </Button>
              </>
            )}
          </>
        )}
      </Modal>
    </div>
  );
}
