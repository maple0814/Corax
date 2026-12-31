import { Button } from "@base-ui/react/button";
import { Fieldset } from "@base-ui/react/fieldset";
import { Radio } from "@base-ui/react/radio";
import { RadioGroup } from "@base-ui/react/radio-group";
import { useState } from "react";
import type { LocalizedView } from "../../app/workbench.js";
import { Modal } from "../../components/ui/Modal.js";
import type { UninstallApi, UninstallResult } from "../../runner/uninstall.js";
import "../../components/ui/controls.css";

type Props = LocalizedView & {
  api?: UninstallApi;
  busy: boolean;
  onExit: () => void;
};

function resultKey(status: UninstallResult["status"]) {
  switch (status) {
    case "clean":
      return "uninstallCoraxCleaned" as const;
    case "retained":
      return "uninstallCoraxRetained" as const;
    case "partial":
      return "uninstallCoraxPartial" as const;
    case "blocked":
      return "uninstallCoraxBlocked" as const;
  }
}

export function UninstallCoraxPanel({ t, api, busy, onExit }: Props) {
  const [open, setOpen] = useState(false);
  const [removeData, setRemoveData] = useState(false);
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<UninstallResult>();
  const [failure, setFailure] = useState(false);

  const execute = async () => {
    if (!api || pending || busy) return;
    setPending(true);
    setFailure(false);
    setResult(undefined);
    try {
      setResult(await api.uninstall(removeData));
    } catch {
      setFailure(true);
    } finally {
      setPending(false);
    }
  };

  return (
    <section id="uninstall" className="settings-section-panel">
      <h2 id="pref-uninstallCorax">{t("uninstallCorax")}</h2>
      <div className="setting-card">
        <div className="settings-row">
          <div>
            <strong>{t("uninstallCoraxTitle")}</strong>
            <p>{t("uninstallCoraxHint")}</p>
            <p dir="ltr">{t("uninstallCoraxDataRoot")}</p>
          </div>
          <Button
            type="button"
            className="field-control danger-control"
            disabled={!api || busy || pending}
            onClick={() => {
              setResult(undefined);
              setFailure(false);
              setRemoveData(false);
              setOpen(true);
            }}
          >
            {t("uninstallCorax")}
          </Button>
        </div>
      </div>
      {!api && <p role="status">{t("uninstallCoraxUnavailable")}</p>}
      <Modal
        open={open}
        label={t("uninstallCoraxTitle")}
        className="settings-confirm-dialog"
        onDismiss={() => {
          if (!pending) setOpen(false);
        }}
      >
        <h2>{t("uninstallCoraxTitle")}</h2>
        {!result && !failure && (
          <>
            <p>{t("uninstallCoraxPlan")}</p>
            <p>{t("uninstallCoraxPackageHint")}</p>
            <Fieldset.Root disabled={pending}>
              <legend>{t("uninstallCoraxDataChoice")}</legend>
              <RadioGroup
                aria-label={t("uninstallCoraxDataChoice")}
                name="corax-uninstall-data"
                value={removeData ? "remove" : "keep"}
                onValueChange={(value: "keep" | "remove") =>
                  setRemoveData(value === "remove")
                }
              >
                <label>
                  <Radio.Root value="keep" className="ui-radio">
                    <Radio.Indicator />
                  </Radio.Root>
                  {t("uninstallCoraxKeepData")}
                </label>
                <label>
                  <Radio.Root value="remove" className="ui-radio">
                    <Radio.Indicator />
                  </Radio.Root>
                  {t("uninstallCoraxRemoveData")}
                </label>
              </RadioGroup>
            </Fieldset.Root>
            {removeData && (
              <>
                <p role="alert">{t("uninstallCoraxWarning")}</p>
                <p>{t("channelUninstall")}</p>
              </>
            )}
            <div className="settings-dialog-actions">
              <Button
                type="button"
                className="field-control"
                disabled={pending}
                onClick={() => setOpen(false)}
              >
                {t("uninstallCoraxCancel")}
              </Button>
              <Button
                type="button"
                className="field-control danger-control"
                disabled={pending}
                onClick={() => void execute()}
              >
                {t(pending ? "uninstallCoraxRunning" : "uninstallCoraxConfirm")}
              </Button>
            </div>
          </>
        )}
        {failure && <p role="alert">{t("uninstallCoraxFailed")}</p>}
        {result && (
          <>
            <p role={result.status === "blocked" ? "alert" : "status"}>
              {t(
                result.retained.includes("channel_credentials_pending")
                  ? "channelUninstall"
                  : resultKey(result.status),
              )}
            </p>
            <p dir="ltr">
              {t("uninstallCoraxResult")
                .replace("{root}", result.dataRoot)
                .replace("{removed}", String(result.removed.length))
                .replace("{retained}", String(result.retained.length))}
            </p>
            {result.status === "clean" || result.status === "retained" ? (
              <Button type="button" className="field-control" onClick={onExit}>
                {t("uninstallCoraxExit")}
              </Button>
            ) : (
              <Button
                type="button"
                className="field-control"
                onClick={() => setOpen(false)}
              >
                {t("uninstallCoraxCancel")}
              </Button>
            )}
          </>
        )}
      </Modal>
    </section>
  );
}
