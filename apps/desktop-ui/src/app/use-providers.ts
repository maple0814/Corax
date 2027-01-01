import { useCallback, useRef, useState } from "react";
import type {
  ProviderDiscovery,
  ProviderCommand,
  ProviderProbe,
  ProviderSettings,
} from "@corax/protocol";
import type { CoraxRunnerClient } from "../runner/client.js";
import { failureKey, type TranslationKey } from "../i18n/index.js";

export function useProviders(runner: CoraxRunnerClient) {
  const [providers, setProviders] = useState<ProviderSettings>();
  const [providerDiscovery, setProviderDiscovery] =
    useState<ProviderDiscovery>();
  const [providerError, setProviderError] = useState<TranslationKey>();
  const version = useRef(0);
  const inFlight = useRef(false);
  const probeInFlight = useRef(false);
  const [providerBusy, setProviderBusy] = useState(false);
  const resetProviders = useCallback(() => {
    version.current++;
    inFlight.current = false;
    probeInFlight.current = false;
    setProviderBusy(false);
    setProviders(undefined);
    setProviderDiscovery(undefined);
    setProviderError(undefined);
  }, []);
  const manageProvider = useCallback(
    async (input: ProviderCommand) => {
      if (input.action === "cancel-check") {
        try {
          return (await runner.command(input)).ok;
        } catch {
          return false;
        }
      }
      if (inFlight.current) return false;
      inFlight.current = true;
      setProviderBusy(true);
      if (input.action === "discover-local") setProviderDiscovery(undefined);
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
          (result.providers?.main !== input.main ||
            result.providers.nativeModel !== input.nativeModel)
        )
          throw new Error("provider_result_unknown");
        if (
          result.ok &&
          input.action === "discover-local" &&
          result.providerDiscovery
        ) {
          setProviderDiscovery(result.providerDiscovery);
          setProviderError(undefined);
          return true;
        }
        if (!result.ok || !result.providers) {
          const code = result.error?.code;
          if (code === "provider_discovery_expired")
            setProviderDiscovery(undefined);
          const staleProfile =
            input.action === "managed" && code === "binding_changed";
          if (
            code === "provider_cleanup" ||
            code === "provider_storage" ||
            staleProfile
          ) {
            const fresh = await runner.command({
              type: "provider.manage",
              action: "list",
            });
            if (!current()) return false;
            setProviders(fresh.ok ? fresh.providers : undefined);
          }
          if (input.action === "list") setProviders(undefined);
          setProviderError(staleProfile ? "managedConflict" : failureKey(code));
          return false;
        }
        setProviders(result.providers);
        if (input.action === "import-local") setProviderDiscovery(undefined);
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
  const probeProvider = useCallback(
    async (
      input: Extract<ProviderCommand, { action: "probe" }>,
    ): Promise<
      { ok: true; probe: ProviderProbe } | { ok: false; error: TranslationKey }
    > => {
      if (probeInFlight.current) return { ok: false, error: "provider_busy" };
      const connected = runner.connectionGuard();
      const revision = version.current;
      probeInFlight.current = true;
      try {
        const result = await runner.command(input);
        if (!connected() || revision !== version.current)
          return { ok: false, error: "providerUnknown" };
        if (result.ok && result.providerProbe)
          return { ok: true, probe: result.providerProbe };
        return { ok: false, error: failureKey(result.error?.code) };
      } catch {
        return { ok: false, error: "providerUnknown" };
      } finally {
        if (connected()) probeInFlight.current = false;
      }
    },
    [runner],
  );
  return {
    providers,
    providerError,
    providerBusy,
    providerDiscovery,
    manageProvider,
    probeProvider,
    resetProviders,
  };
}
