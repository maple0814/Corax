import { useEffect, useState } from "react";
import { Button } from "@base-ui/react/button";
import {
  isCliAgent,
  runtimeNames,
  type TerminalTab,
  type DeskResult,
  type ResourceControl,
  type SessionRuntimeStatus,
} from "@corax/protocol";
import type { Localized } from "../../app/workbench.js";
import type { CallDesk } from "../composer/desk-client.js";
import { RuntimeStatus } from "./RuntimeStatus.js";
import "../providers/managed.css";

export type ResourceApi = {
  status?: SessionRuntimeStatus;
  call?: CallDesk;
  control: (
    generation: string,
    action: ResourceControl["action"],
  ) => Promise<boolean>;
};
type Preview = Extract<DeskResult, { kind: "prepareShell" }>;
export function ResourceBoard({
  t,
  api,
  workspace,
}: Localized & { api: ResourceApi; workspace?: string }) {
  const { status, call } = api;
  const [tabs, setTabs] = useState<TerminalTab[]>([]);
  const [now, tick] = useState(Date.now);
  const [epoch, refresh] = useState(0);
  const [error, fail] = useState(false);
  const [readError, failRead] = useState(false);
  const [pending, lock] = useState(false);
  const [proposal, preview] = useState<Preview>();
  const resources = status?.resources ?? [];
  useEffect(() => {
    if (!resources.length && !tabs.some((tab) => tab.state === "running"))
      return;
    const timer = setInterval(() => tick(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [resources.length, tabs]);
  useEffect(() => {
    if (!call) return;
    let valid = true,
      timer: ReturnType<typeof setTimeout>;
    const load = async () => {
      try {
        const result = await call({ kind: "terminals", metadataOnly: true });
        if (!valid) return;
        setTabs(result.tabs);
        failRead(false);
      } catch {
        if (valid) {
          setTabs([]);
          failRead(true);
        }
      }
      if (valid) timer = setTimeout(load, 4000);
    };
    void load();
    return () => {
      valid = false;
      clearTimeout(timer);
    };
  }, [call, epoch]);
  async function act(work: () => Promise<unknown>) {
    if (pending) return;
    lock(true);
    fail(false);
    preview(undefined);
    try {
      if ((await work()) === false) fail(true);
    } catch {
      fail(true);
    } finally {
      refresh((n) => n + 1);
      lock(false);
    }
  }
  const age = (at: number) =>
    t("managedAge").replace(
      "{n}",
      String(Math.max(0, Math.floor((now - at) / 1000))),
    );
  const blocked =
    pending ||
    !!status?.backgroundTasks ||
    !!status?.childAgents ||
    !!status?.approvals ||
    !!status?.userInputs ||
    resources.some((r) => r.state === "running" || r.state === "starting");
  return (
    <section className="managed-board" aria-label={t("runtimeStatus")}>
      <strong>{t("managedSession")}</strong>
      <RuntimeStatus t={t} status={status} />
      {status?.reclaim === "ready" && !resources.length && (
        <small>{t("managedEmpty")}</small>
      )}
      {resources.map((r) => (
        <div className="managed-row" key={r.generation}>
          <div>
            {isCliAgent(r.kind) ? runtimeNames[r.kind] : t(`managed_${r.kind}`)}{" "}
            · {t(`managed_${r.state}`)}
            <small>
              {age(r.startedAt)}
              {r.expiresAt
                ? " · " +
                  t("managedRemaining").replace(
                    "{n}",
                    String(Math.max(0, Math.ceil((r.expiresAt - now) / 1000))),
                  )
                : ""}
            </small>
          </div>
          {r.state === "idle" && (
            <>
              <Button
                disabled={blocked}
                title={t("managedReopen")}
                onClick={() =>
                  void act(() => api.control(r.generation, "release"))
                }
              >
                {t("managedRelease")}
              </Button>
              {r.kind === "mcp" && (
                <Button
                  disabled={blocked}
                  onClick={() =>
                    void act(() => api.control(r.generation, "restart"))
                  }
                >
                  {t("managedRestart")}
                </Button>
              )}
            </>
          )}
        </div>
      ))}
      {call && (
        <>
          <div className="managed-row">
            <strong>{t("managedTerminal")}</strong>
            <Button onClick={() => refresh((n) => n + 1)} disabled={pending}>
              {t("managedRefresh")}
            </Button>
          </div>
          {!tabs.length && !readError && <small>{t("managedEmpty")}</small>}
          {tabs.map((tab) => (
            <div key={tab.id} className="managed-row">
              <div>
                <code>{tab.command}</code>
                <small>
                  {t(`managed_${tab.state}`)}{" "}
                  {tab.startedAt &&
                    tab.state === "running" &&
                    age(tab.startedAt)}
                </small>
              </div>
              {tab.generation && tab.state === "running" && (
                <Button
                  disabled={pending}
                  onClick={() =>
                    void act(() =>
                      call({
                        kind: "tab",
                        action: "stop",
                        tab: tab.id,
                        generation: tab.generation,
                      }),
                    )
                  }
                >
                  {t("managedStop")}
                </Button>
              )}
              {tab.generation && tab.state === "ended" && (
                <Button
                  disabled={pending}
                  onClick={() =>
                    void act(async () => {
                      const next = await call({
                        kind: "prepareShell",
                        command: tab.command,
                        tab: tab.id,
                        generation: tab.generation,
                      });
                      if (
                        next.cwd !== workspace ||
                        next.command !== tab.command ||
                        next.tab !== tab.id
                      )
                        throw Error("desk_conflict");
                      preview(next);
                    })
                  }
                >
                  {t("managedRestart")}
                </Button>
              )}
            </div>
          ))}
          {proposal && (
            <div>
              <code>
                {proposal.shell} · {proposal.cwd}
              </code>
              <p>
                <code>{proposal.command}</code>
              </p>
              <div className="managed-actions">
                <Button
                  disabled={pending}
                  onClick={() =>
                    void act(() =>
                      call({ kind: "runShell", ticket: proposal.ticket }),
                    )
                  }
                >
                  {t("managedApprove")}
                </Button>
                <Button onClick={() => preview(undefined)}>
                  {t("extCancel")}
                </Button>
              </div>
            </div>
          )}
        </>
      )}
      {(error || readError) && <p role="alert">{t("managedStale")}</p>}
    </section>
  );
}
