import { Button } from "@base-ui/react/button";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  type AgentAuthCommand,
  type AgentAuthState,
  type AgentAuthStatus,
  type CoraxCommandResult,
} from "@corax/protocol";
import type { Localized } from "../../app/workbench.js";
import { AgentMark } from "../../components/AgentMark.js";
import type { TranslationKey } from "../../i18n/index.js";

export type AgentAuthRequest = (
  command: AgentAuthCommand,
) => Promise<CoraxCommandResult>;
const labels = {
  unavailable: "agentAuthUnavailable",
  signedOut: "agentAuthSignedOut",
  chatgpt: "agentAuthConnected",
  alternate: "agentAuthAlternate",
  waiting: "agentAuthWaiting",
  canceled: "agentAuthCanceled",
  expired: "agentAuthExpired",
  failed: "agentAuthFailed",
  unknown: "agentAuthUnknown",
} as const satisfies Record<AgentAuthState, TranslationKey>;

function useCodexAccount(request?: AgentAuthRequest) {
  const [status, setStatus] = useState<AgentAuthStatus>();
  const [busy, setBusy] = useState(false);
  const inFlight = useRef<symbol | undefined>(undefined);
  const run = useCallback(
    async (command: AgentAuthCommand) => {
      if (!request || inFlight.current) return;
      const ticket = Symbol();
      inFlight.current = ticket;
      if (command.action !== "status") setBusy(true);
      let next: AgentAuthStatus = { agent: "codex", state: "unknown" };
      try {
        const result = await request(command);
        if (result.ok && result.agentAuth) next = result.agentAuth;
        else if (
          result.error?.code === "agent_auth_stale" ||
          result.error?.code === "agent_auth_busy"
        ) {
          const fresh = await request({
            type: "agent.auth",
            agent: "codex",
            action: "status",
          });
          if (fresh.ok && fresh.agentAuth) next = fresh.agentAuth;
        }
      } catch {
        // A dropped acknowledgement is not proof of failure or success.
      } finally {
        if (inFlight.current === ticket) {
          inFlight.current = undefined;
          setBusy(false);
          setStatus(next);
        }
      }
    },
    [request],
  );
  const read = useCallback(() => {
    void run({ type: "agent.auth", agent: "codex", action: "status" });
  }, [run]);
  useEffect(() => {
    read();
    return () => {
      inFlight.current = undefined;
    };
  }, [read]);
  useEffect(() => {
    if (status?.state !== "waiting" || busy) return;
    const timer = window.setTimeout(read, status.userCode ? 2_500 : 0);
    return () => window.clearTimeout(timer);
  }, [status, busy, read]);
  return { status, busy, read, run };
}

export function CodexAuthPanel({
  t,
  request,
  locked,
}: Localized & { request?: AgentAuthRequest; locked?: boolean }) {
  const { status, busy, run, read } = useCodexAccount(request);
  const [copy, setCopy] = useState<"done" | "failed">();
  const state = request ? status?.state : "unavailable";
  const canStart =
    state === "signedOut" ||
    state === "failed" ||
    state === "canceled" ||
    state === "expired";
  const pending = request && status?.state === "waiting" ? status : undefined;
  return (
    <div className="provider-native-card">
      <AgentMark kind="codex" size={25} />
      <div className="provider-native-content" aria-busy={busy}>
        <div className="provider-native-heading">
          <strong>{t("providerCodex")}</strong>
          <span className="provider-tag">{t("agentAuthOAuth")}</span>
        </div>
        <p role="status">{t(state ? labels[state] : "agentAuthLoading")}</p>
        {pending?.verificationUrl && (
          <>
            <p>
              {t(
                pending.userCode ? "agentAuthCodeHint" : "agentAuthBrowserHint",
              )}
            </p>
            {pending.userCode && (
              <code className="provider-device-code" translate="no">
                {pending.userCode}
              </code>
            )}
            <p>
              <code>{pending.verificationUrl}</code>
            </p>
          </>
        )}
        {request && state !== "unavailable" && (
          <div className="provider-actions">
            {canStart && (
              <Button
                type="button"
                className="provider-primary"
                disabled={busy || locked}
                onClick={() => {
                  setCopy(undefined);
                  void run({
                    type: "agent.auth",
                    agent: "codex",
                    action: "start",
                  });
                }}
              >
                {t("agentAuthSignIn")}
              </Button>
            )}
            {pending?.verificationUrl && (
              <>
                <Button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    const url = pending.verificationUrl;
                    if (url) window.open(url, "_blank", "noopener,noreferrer");
                  }}
                >
                  {t("agentAuthOpenUrl")}
                </Button>
                <Button
                  type="button"
                  disabled={busy}
                  onClick={async () => {
                    try {
                      const url = pending.verificationUrl;
                      if (!url) throw new Error("missing_verification_url");
                      await navigator.clipboard.writeText(url);
                      setCopy("done");
                    } catch {
                      setCopy("failed");
                    }
                  }}
                >
                  {t("agentAuthCopyUrl")}
                </Button>
              </>
            )}
            {pending && (
              <Button
                type="button"
                disabled={busy}
                onClick={() =>
                  void run({
                    type: "agent.auth",
                    agent: "codex",
                    action: "cancel",
                    attemptId: pending.attemptId,
                  })
                }
              >
                {t("agentAuthCancel")}
              </Button>
            )}
            {state && !pending && (
              <Button type="button" disabled={busy} onClick={read}>
                {t("agentAuthRefresh")}
              </Button>
            )}
          </div>
        )}
        {pending && copy && (
          <p role={copy === "done" ? "status" : "alert"}>
            {t(
              copy === "done" ? "agentAuthUrlCopied" : "agentAuthUrlCopyFailed",
            )}
          </p>
        )}
      </div>
    </div>
  );
}
