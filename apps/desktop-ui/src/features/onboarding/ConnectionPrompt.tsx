import { Button } from "@base-ui/react/button";
import type { ProviderSettings } from "@corax/protocol";
import type { Localized } from "../../app/workbench.js";
import { defaultLabel } from "./models.js";
import { configured } from "./state.js";
export function ConnectionPrompt({
  onSetup,
  providers,
  failed,
  busy,
  workspace,
  t,
}: Localized & {
  onSetup?: () => void;
  providers?: ProviderSettings;
  failed?: boolean;
  busy: boolean;
  workspace: boolean;
}) {
  const label = !workspace && providers && defaultLabel(providers);
  return (
    <>
      {failed && <p role="alert">{t("setupProgressFailed")}</p>}
      {onSetup && (!workspace || providers) ? (
        <div className="setup-prompt">
          {providers && !configured(providers) && !workspace && (
            <p>{t("setupNoConnection")}</p>
          )}
          <Button
            type="button"
            className="setup-link"
            disabled={busy}
            onClick={onSetup}
          >
            {t(
              providers && configured(providers)
                ? "setupContinue"
                : "setupConfigure",
            )}
          </Button>
        </div>
      ) : label ? (
        <p className="setup-current">
          {t("setupConfigured").replace("{model}", label)}
        </p>
      ) : null}
    </>
  );
}
