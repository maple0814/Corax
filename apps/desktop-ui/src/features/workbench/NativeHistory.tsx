import { Progress } from "@base-ui/react/progress";
import { ActionModal, type ModalHandle } from "../../components/ui/Modal.js";
import { Button } from "@base-ui/react/button";
import { useRef, useState } from "react";
import {
  matchesResultTarget,
  supports,
  type ContinuityCommand,
  type NativePreview,
  type RebuildPreview,
} from "@corax/protocol";
import type { useConversation } from "../../app/use-conversation.js";
import type { Text } from "../../app/workbench.js";
import { displayTitle } from "../../app/session-labels.js";
import { failureKey, type TranslationKey } from "../../i18n/index.js";
import { useTimestamp } from "../preferences/runtime.js";
import { NativeStorage } from "./NativeStorage.js";
import "./workbench.css";
export function NativeHistory({
  api,
  t,
}: {
  api: Pick<
    ReturnType<typeof useConversation>,
    | "conversation"
    | "dispatch"
    | "profile"
    | "workbenchCommand"
    | "reloadConversation"
    | "isBusy"
    | "runnerState"
  >;
  t: Text;
}) {
  const {
    conversation: { sessionId, continuation, importTruncated, rebuiltAt },
    profile,
  } = api;
  const timestamp = useTimestamp();
  const dialog = useRef<ModalHandle>(null);
  const [page, setPage] = useState<{
    items: NativePreview[];
    truncated: boolean;
  }>();
  const generation = useRef(0);
  const submitting = useRef(false);
  const [preview, setPreview] = useState<RebuildPreview>();
  const [failure, setFailure] = useState<TranslationKey>();
  const [listing, setListing] =
    useState<Extract<ContinuityCommand, { type: "history.native" }>>();
  const scoped = listing && "sessionId" in listing ? listing : undefined;
  const [busy, setBusy] = useState(false);
  const boundary = rebuiltAt && (
    <span>
      {t("rebuildBoundary").replace("{time}", timestamp(rebuiltAt, true))}
    </span>
  );
  const storage = <NativeStorage conversation={api.conversation} t={t} />;
  if (!profile || !supports(profile, "history"))
    return boundary || sessionId ? (
      <div className="native-history">
        {storage}
        {boundary}
      </div>
    ) : null;
  const instanceId = profile.instanceId;
  function dismiss() {
    generation.current++;
    setBusy(false);
    setPreview(undefined);
    setPage(undefined);
    setFailure(undefined);
    setListing(undefined);
    dialog.current?.close();
  }
  function closeDialog() {
    if (!submitting.current) return dismiss();
    // Closing a submitted confirmation cannot cancel the native creation.
    setPreview(undefined);
    dialog.current?.close();
  }
  async function action(command: ContinuityCommand) {
    if (busy || submitting.current) return;
    const element = dialog.current;
    if (!element) return;
    const request = ++generation.current;
    const pauseRebuild = () => {
      const { threadId } = api.conversation;
      if (
        !sessionId ||
        !threadId ||
        continuation !== "rebuild" ||
        dialog.current !== element ||
        !element.isConnected
      )
        return;
      dismiss();
      api.dispatch({
        type: "readonly_access",
        sessionId,
        threadId,
        continuation: "replay",
        rebuildPending: true,
      });
    };
    const current = () =>
      request === generation.current &&
      (element.open || submitting.current) &&
      dialog.current === element &&
      element.isConnected;
    if (!element.open) {
      setListing(command.type === "history.native" ? command : undefined);
      setPage(undefined);
      setPreview(undefined);
      element.showModal();
    }
    setFailure(undefined);
    setBusy(true);
    const creating = command.type === "history.rebuild";
    submitting.current = creating;
    try {
      const result = await api.workbenchCommand(
        command.type === "history.native" || command.type === "history.import"
          ? { ...command, instanceId }
          : command,
      );
      if (!current()) return;
      if (
        !matchesResultTarget(
          {
            type: command.type,
            sessionId: "sessionId" in command ? command.sessionId : undefined,
            threadId: api.conversation.threadId,
          },
          result,
        )
      )
        throw new Error("history_unavailable");
      if (
        (command.type === "history.preview" ||
          command.type === "history.rebuild") &&
        !result.ok &&
        result.error?.code === "rebuild_uncertain"
      ) {
        pauseRebuild();
        return;
      }
      if (!result.ok) {
        if (!element.open) return dismiss();
        if (command.type === "history.import") setPage(undefined);
        if (
          command.type === "history.rebuild" &&
          result.error?.code !== "rebuild_rejected" &&
          result.error?.code !== "codex_auth_required"
        )
          setPreview(undefined);
        setFailure(failureKey(result.error?.code));
        return;
      }
      if ("sessionId" in command && command.sessionId !== sessionId)
        throw new Error("history_unavailable");
      if (command.type === "history.native" && result.nativeHistory)
        setPage({
          items: result.nativeHistory,
          truncated: result.nativeHistoryTruncated === true,
        });
      else if (command.type === "history.preview" && result.rebuild)
        setPreview(result.rebuild);
      else if (
        result.sessionId &&
        (command.type === "history.import" || creating)
      ) {
        setPreview(undefined);
        await api.reloadConversation(
          result.sessionId,
          current,
          command.type === "history.import"
            ? command.preview?.title
            : undefined,
        );
        if (current()) dismiss();
      } else setFailure("nativeUnknown");
    } catch {
      if (creating) {
        pauseRebuild();
        return;
      }
      if (!current()) return;
      if (command.type === "history.import") setPage(undefined);
      setFailure("nativeUnknown");
    } finally {
      if (creating) submitting.current = false;
      if (request === generation.current) setBusy(false);
    }
  }
  const disabled = busy || api.isBusy || api.runnerState !== "ready";
  const heading = t(
    preview ? "rebuildPreview" : scoped ? "nativeCurrent" : "nativeHistory",
  );
  return (
    <div className="native-history">
      {storage}
      {boundary}
      {continuation === "resume" && <span>{t("nativeResume")}</span>}
      {importTruncated && <span>{t("nativeTruncated")}</span>}
      {continuation === "rebuild" && sessionId && (
        <Button
          disabled={disabled}
          onClick={() => void action({ type: "history.preview", sessionId })}
        >
          {t("rebuildPreview")}
        </Button>
      )}
      <Button
        disabled={disabled}
        onClick={() => void action({ type: "history.native" })}
      >
        {t("nativeHistory")}
      </Button>
      {continuation === "resume" && sessionId && (
        <Button
          className="native-current"
          disabled={disabled}
          onClick={() =>
            void action({ type: "history.native", instanceId, sessionId })
          }
        >
          {t("nativeCurrent")}
        </Button>
      )}
      <ActionModal
        className="workbench-dialog"
        ref={dialog}
        onDismiss={closeDialog}
        label={heading}
      >
        <header>
          <strong>{heading}</strong>
          <Button onClick={closeDialog} data-testid="workbench-dialog-close">
            {t("close")}
          </Button>
        </header>
        {failure && <p role="alert">{t(failure)}</p>}
        {failure && !page && listing && (
          <Button disabled={disabled} onClick={() => void action(listing)}>
            {t(scoped ? "nativeCurrent" : "nativeRefresh")}
          </Button>
        )}
        {busy && (
          <Progress.Root
            value={null}
            aria-label={t("working")}
            render={<progress />}
          />
        )}
        {page && (
          <>
            {page.items.length > 0 ? (
              <p>{t(scoped ? "nativeCurrentScope" : "nativeScope")}</p>
            ) : (
              !page.truncated && <p>{t("nativeEmpty")}</p>
            )}
            {page.truncated && <p role="status">{t("nativeListIncomplete")}</p>}
            {page.items.map((p) => (
              <Button
                className="native-record"
                key={p.nativeId}
                disabled={disabled}
                onClick={() =>
                  void action({
                    ...(scoped
                      ? {
                          sessionId: scoped.sessionId,
                          instanceId: scoped.instanceId,
                        }
                      : {}),
                    type: "history.import",
                    nativeId: p.nativeId,
                    preview: p,
                  })
                }
              >
                {scoped && <strong>{t("nativeCurrentConfirm")}</strong>}
                {displayTitle(p.title) || p.nativeId}
                <small>
                  {timestamp(new Date(p.updatedAt * 1000).toISOString(), true)}
                </small>
              </Button>
            ))}
          </>
        )}
        {preview && sessionId && (
          <>
            <p>{t("rebuildWarning")}</p>
            <pre>{preview.summary}</pre>
            <Button
              disabled={disabled}
              onClick={() =>
                void action({
                  type: "history.rebuild",
                  sessionId,
                  digest: preview.digest,
                })
              }
            >
              {t("rebuildConfirm")}
            </Button>
          </>
        )}
      </ActionModal>
    </div>
  );
}
