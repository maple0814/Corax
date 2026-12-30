import { useEffect, useState, useLayoutEffect } from "react";
import type { ProviderSettings } from "@corax/protocol";
import type { ProviderProps } from "../providers/provider-view.js";
import type { RunnerState } from "../../runner/client.js";
import {
  configured,
  initialStage,
  loadProgress,
  storeProgress,
  type Stage,
  type Step,
  type Progress,
} from "./state.js";
export type SetupApi = Required<
  Pick<ProviderProps, "manageProvider" | "probeProvider" | "providerBusy">
> &
  Pick<ProviderProps, "providerDiscovery" | "providerError" | "providers"> & {
    runnerState: RunnerState;
    providerRunnerReady: boolean;
    reconnect: () => void;
    workspace?: string;
  };
export type ConnectedApi = SetupApi & { providers: ProviderSettings };
export function useOnboarding(api: SetupApi) {
  const [saved, setSaved] = useState(loadProgress);
  const [stage, setStage] = useState<Stage>(() =>
    saved === "skipped" || saved === "completed" || saved === "deferred"
      ? "workbench"
      : "checking",
  );
  const [failed, setFailed] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const [requested, request] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [slow, setSlow] = useState(false);
  const {
    providers,
    providerRunnerReady,
    runnerState,
    providerBusy,
    providerError,
  } = api;
  const ready = runnerState === "ready";
  const active = stage !== "workbench";
  function record(value: Progress) {
    setSaved(value);
    setFailed(!storeProgress(value));
  }
  function go(step: Step) {
    if (!reviewing) record(step);
    setStage(step);
    request(false);
  }
  function leave(progress?: Progress) {
    if (progress) record(progress);
    setStage("workbench");
    setReviewing(false);
    request(false);
  }
  useLayoutEffect(() => {
    if (stage !== "checking" || !ready) return;
    if (!providerRunnerReady) {
      setStage("workbench");
      return;
    }
    if (!providers || providerBusy || providers.pending) return;
    const next = initialStage(saved, providers);
    if (next === "workbench") {
      setFailed(!storeProgress("completed"));
      setSaved("completed");
    }
    setStage(next);
  }, [stage, ready, providerRunnerReady, providers, providerBusy, saved]);
  const waiting = active && (!ready || !providers);
  useEffect(() => {
    setSlow(false);
    if (!waiting) return;
    const timer = setTimeout(() => setSlow(true), 10000);
    return () => clearTimeout(timer);
  }, [waiting, attempt]);
  const unavailable =
    runnerState === "error" ||
    (waiting && slow) ||
    (ready && !providers && !!providerError);
  const needsSetup = providers
    ? !configured(providers) || saved === "deferred"
    : !!providerError || runnerState === "error";
  function retry() {
    setAttempt((n) => n + 1);
    if (!ready) api.reconnect();
    else
      void api.manageProvider({
        type: "provider.manage",
        action: providers?.pending ? "cleanup" : "list",
      });
  }
  function readLocal() {
    go("local");
    request(true);
    void api.manageProvider({
      type: "provider.manage",
      action: "discover-local",
    });
  }
  return {
    stage,
    failed,
    unavailable,
    requested,
    needsSetup,
    go,
    readLocal,
    retry,
    reopen: () => {
      if (!providers || providerBusy || providers.pending) return;
      setReviewing(configured(providers));
      setStage("welcome");
      request(false);
    },
    resume: () => go(providers && configured(providers) ? "model" : "welcome"),
    skip: () =>
      leave(
        stage === "checking" || reviewing
          ? undefined
          : providers && configured(providers)
            ? "deferred"
            : "skipped",
      ),
    complete: () => leave("completed"),
  };
}
export type Onboarding = ReturnType<typeof useOnboarding>;
