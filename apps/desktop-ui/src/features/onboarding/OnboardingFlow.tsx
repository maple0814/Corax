import { Button } from "@base-ui/react/button";
import { useLayoutEffect, useRef, type ReactElement } from "react";
import { BrandMark, Icon } from "../../components/Icon.js";
import { Dropdown } from "../../components/ui/Dropdown.js";
import { translate, type Language } from "../../i18n/index.js";
import type { Localized } from "../../app/workbench.js";
import { configured } from "./state.js";
import {
  useOnboarding,
  type SetupApi,
  type Onboarding,
  type ConnectedApi,
} from "./use-onboarding.js";
import { ApiStep } from "./ApiStep.js";
import { LocalStep } from "./LocalStep.js";
import { ModelStep } from "./ModelStep.js";
import "./onboarding.css";
import "./steps.css";
type Props = Localized & { api: ConnectedApi; flow: Onboarding };
function Welcome({ api, t, flow }: Props) {
  return (
    <div className="setup-methods">
      {configured(api.providers) && (
        <Button
          type="button"
          className="setup-primary"
          onClick={() => flow.go("model")}
        >
          {t("setupContinue")}
          <Icon name="right" />
        </Button>
      )}
      <Button
        className="setup-method"
        type="button"
        onClick={flow.readLocal}
        disabled={api.providerBusy}
      >
        <span className="setup-icon">
          <Icon name="computer" size={23} />
        </span>
        <span>
          <strong>
            {t("setupLocal")}
            <small>{t("setupRecommended")}</small>
          </strong>
          <span>
            {t(api.workspace ? "setupLocalProject" : "setupLocalHint")}
          </span>
        </span>
        <Icon name="right" size={16} />
      </Button>
      <Button
        className="setup-method"
        type="button"
        onClick={() => flow.go("api")}
        disabled={api.providerBusy}
      >
        <span className="setup-icon">
          <Icon name="code" size={23} />
        </span>
        <span>
          <strong>{t("setupApi")}</strong>
          <span>{t("setupApiHint")}</span>
        </span>
        <Icon name="right" size={16} />
      </Button>
    </div>
  );
}
const steps = {
  welcome: ["setupTitle", "setupIntro", 1, Welcome],
  local: ["setupLocal", "setupLocalIntro", 2, LocalStep],
  api: ["setupApiTitle", "setupApiIntro", 2, ApiStep],
  model: ["setupModelTitle", "setupModelHint", 3, ModelStep],
} as const;
function Page({ api, t, flow }: Props) {
  const step = flow.stage;
  if (step === "workbench" || step === "checking") return null;
  const [title, caption, index, Content] = steps[step];
  return (
    <>
      <header>
        <h1>{t(title)}</h1>
        <p>
          {t(
            step === "welcome" && configured(api.providers)
              ? "setupReview"
              : caption,
          )}
        </p>
      </header>
      <Content t={t} api={api} flow={flow} />
      <footer>
        <Button
          className="setup-skip"
          type="button"
          disabled={api.providerBusy}
          onClick={flow.skip}
        >
          {t(
            step === "model" || configured(api.providers)
              ? "setupLater"
              : "setupSkip",
          )}
        </Button>
        <div
          className="setup-progress"
          role="img"
          aria-label={t("setupStep").replace("{step}", String(index))}
        >
          {[1, 2, 3].map((n) => (
            <span key={n} data-current={index === n} />
          ))}
        </div>
      </footer>
    </>
  );
}
function Check({
  api,
  flow,
  t,
}: Localized & { api: SetupApi; flow: Onboarding }) {
  const pending = api.providers?.pending;
  const problem = flow.unavailable || pending;
  return (
    <>
      <h1 role="status">
        {t(problem ? "setupUnavailable" : "providerLoading")}
      </h1>
      {problem && (
        <>
          <p role="alert">
            {t(
              pending
                ? "provider_cleanup"
                : (api.providerError ?? "providerOffline"),
            )}
          </p>
          <Button
            className="setup-primary"
            type="button"
            disabled={api.providerBusy}
            onClick={flow.retry}
          >
            {t(pending ? "providerCleanup" : "setupRetry")}
          </Button>
        </>
      )}
      {problem && (
        <Button className="setup-skip" type="button" onClick={flow.skip}>
          {t("setupLater")}
        </Button>
      )}
    </>
  );
}
export function OnboardingFlow({
  api,
  language,
  setLanguage,
  children,
}: {
  api: SetupApi;
  language: Language;
  setLanguage: (value: Language) => void;
  children: (
    resume: (() => void) | undefined,
    failed: boolean,
    reopen: () => void,
  ) => ReactElement;
}) {
  const flow = useOnboarding(api);
  const t: Localized["t"] = (key) => translate(language, key);
  const region = useRef<HTMLElement>(null);
  const { stage } = flow;
  const settings = api.providers;
  const checking =
    stage === "checking" ||
    api.runnerState !== "ready" ||
    !settings ||
    settings.pending;
  useLayoutEffect(() => {
    if (region.current) {
      region.current.scrollTop = 0;
      if (stage !== "api") region.current.focus({ preventScroll: true });
    }
  }, [stage, checking]);
  if (stage === "workbench")
    return children(
      flow.needsSetup ? flow.resume : undefined,
      flow.failed,
      flow.reopen,
    );
  return (
    <main className="setup-screen" ref={region} tabIndex={-1} data-step={stage}>
      <div className="setup-bar" data-tauri-drag-region="">
        {!checking && stage !== "welcome" && (
          <Button
            type="button"
            className="setup-back"
            disabled={api.providerBusy}
            onClick={() => flow.go("welcome")}
          >
            <Icon name="left" size={15} />
            {t("setupBack")}
          </Button>
        )}
        <Dropdown<Language>
          className="setup-language"
          label={t("language")}
          value={language}
          options={[
            { value: "zh-CN", label: t("chinese") },
            { value: "en-US", label: t("english") },
          ]}
          onChange={setLanguage}
        />
      </div>
      <section className="setup-content">
        <BrandMark size={stage === "welcome" ? 62 : 42} />
        {flow.failed && <p role="alert">{t("setupProgressFailed")}</p>}
        {checking ? (
          <Check api={api} flow={flow} t={t} />
        ) : (
          <Page api={{ ...api, providers: settings }} flow={flow} t={t} />
        )}
      </section>
    </main>
  );
}
