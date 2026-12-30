import { RadioGroup } from "@base-ui/react/radio-group";
import { Radio } from "@base-ui/react/radio";
import { Button } from "@base-ui/react/button";
import type { ModelOption, ModelSelection } from "@corax/protocol";
import type { Localized } from "../../app/workbench.js";
import { AgentMark } from "../../components/AgentMark.js";
import { Icon } from "../../components/Icon.js";
import type { AgentMarkKind } from "../providers/agent-identity.js";
import { pickerSelection } from "./model-selection.js";

export function ModelTraits({
  model,
  displayed,
  mark,
  choose,
  close,
  t,
}: Localized & {
  model: ModelOption;
  displayed: ModelSelection;
  mark: AgentMarkKind;
  choose: (next: ModelSelection) => void;
  close: () => void;
}) {
  if (!model.efforts.length && !model.serviceTiers?.length) return null;
  const tiers = [
    {
      id: "default",
      name: t("modelSpeedStandard"),
      description: t("modelSpeedStandardHint"),
    },
    ...(model.serviceTiers ?? []),
  ];
  return (
    <div className="model-effort-options">
      <div className="model-effort-heading">
        {!!model.efforts.length && <strong>{t("reasoningEffort")}</strong>}
        <span className="model-effort-current" title={model.name}>
          <AgentMark kind={mark} size={15} />
          <span>{model.name}</span>
        </span>
      </div>
      {!!model.efforts.length && (
        <div
          className="model-effort-list"
          role="group"
          aria-label={t("reasoningEffort")}
        >
          {model.efforts.map((value) => (
            <Button
              type="button"
              className="model-effort-option"
              key={value}
              aria-pressed={displayed.effort === value}
              onClick={() => {
                choose({ ...displayed, effort: value });
                close();
              }}
            >
              <span>{value}</span>
              {model.defaultEffort === value && (
                <small>{t("modelDefault")}</small>
              )}
              {displayed.effort === value && <Icon name="check" size={14} />}
            </Button>
          ))}
        </div>
      )}
      {!!model.serviceTiers?.length && (
        <section className="model-speed-section">
          <strong>{t("modelSpeed")}</strong>
          {!displayed.serviceTier && <small>{t("modelSpeedInherited")}</small>}
          <RadioGroup
            className="model-speed-options"
            aria-label={t("modelSpeed")}
            value={displayed.serviceTier ?? ""}
            onValueChange={(serviceTier: string) =>
              choose({ ...pickerSelection(model, displayed), serviceTier })
            }
          >
            {tiers.map((tier) => (
              <Radio.Root
                className="model-speed-option"
                key={tier.id}
                value={tier.id}
                title={tier.description || tier.name}
              >
                {tier.name}
              </Radio.Root>
            ))}
          </RadioGroup>
        </section>
      )}
    </div>
  );
}
