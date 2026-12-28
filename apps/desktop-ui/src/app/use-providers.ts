import { useCallback, useRef, useState } from "react";
import type { ProviderCommand, ProviderSettings } from "@corax/protocol";
import type { CoraxRunnerClient } from "../runner/client.js";
import { failureKey, type TranslationKey } from "../i18n/index.js";

export function useProviders(runner: CoraxRunnerClient) {
  const [providers, setProviders] = useState<ProviderSettings>();
  const [providerError, setProviderError] = useState<TranslationKey>();
  const version = useRef(0);
  const inFlight = useRef(false);
  const [providerBusy, setProviderBusy] = useState(false);
  const resetProviders = useCallback(() => {
    version.current++;
    inFlight.current = false;
    setProviderBusy(false);
    setProviders(undefined);
    setProviderError(undefined);
  }, []);
  const manageProvider = useCallback(
    async (input: ProviderCommand) => {
      if (inFlight.current) return false;
      inFlight.current = true;
      setProviderBusy(true);
      const instance = runner.instanceId;
      const revision = ++version.current;
      const current = () =>
        instance === runner.instanceId && version.current === revision;
      try {
        const result = await runner.command(input);
        if (!current()) return false;
        if (
          result.ok &&
          input.action === "main" &&
          result.providers?.main !== input.main
        )
          throw new Error("provider_result_unknown");
        if (!result.ok || !result.providers) {
          const code = result.error?.code;
          if (code === "provider_cleanup" || code === "provider_storage") {
            const fresh = await runner.command({
              type: "provider.manage",
              action: "list",
            });
            if (!current()) return false;
            setProviders(fresh.ok ? fresh.providers : undefined);
          }
          if (input.action === "list" || code === "provider_busy")
            setProviders(undefined);
          setProviderError(failureKey(code));
          return false;
        }
        setProviders(result.providers);
        setProviderError(undefined);
        return true;
      } catch {
        if (current()) {
          setProviders(undefined);
          setProviderError("providerUnknown");
        }
        return false;
      } finally {
        if (revision === version.current) {
          inFlight.current = false;
          setProviderBusy(false);
        }
      }
    },
    [runner],
  );
  return {
    providers,
    providerError,
    providerBusy,
    manageProvider,
    resetProviders,
  };
}
