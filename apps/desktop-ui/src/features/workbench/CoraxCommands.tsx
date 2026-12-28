import { ActionModal, type ModalHandle } from "../../components/ui/Modal.js";
import { Button } from "@base-ui/react/button";
import { type RefObject } from "react";
import { flushSync } from "react-dom";
import type { Localized, WorkPanel } from "../../app/workbench.js";
import type { ConversationUiState } from "../../app/conversation-state.js";
import { StopButton } from "../../components/StopButton.js";
import {
  tasks,
  views,
  taskBody,
  isCommandMenu,
  commandBinding,
  panelActions,
} from "./local-commands.js";
import { panels } from "../desk/resources.js";
import { Icon } from "../../components/Icon.js";
import "./commands.css";

export function CoraxCommands({
  t,
  dialog,
  draft,
  write,
  openPanel,
  canStop,
  busy,
  ready,
  status,
  runStop,
  textOnly,
  native,
  stopTurn,
}: Localized & {
  dialog: RefObject<ModalHandle | null>;
  draft: string;
  write: (value: string) => void;
  openPanel: (panel: WorkPanel) => void;
  canStop: boolean;
  busy: boolean;
  ready: boolean;
  status: ConversationUiState["turnStatus"];
  runStop?: ConversationUiState["runStop"];
  textOnly: boolean;
  native?: {
    plan: boolean;
    planEnabled: boolean;
    inPlan: boolean;
    togglePlan: () => void;
    compact: boolean;
  };
  stopTurn: () => Promise<void>;
}) {
  const body = taskBody(draft);
  const editable = ready && !busy && body !== undefined;
  const close = () => dialog.current?.close();
  const binding = commandBinding(navigator.platform.startsWith("Mac"));
  // Draft actions immediately focus the composer. Commit the portal close
  // first so that the workbench is interactive when the edit runs.
  const closeForEdit = () => flushSync(close);
  const show = (panel: WorkPanel) => {
    close();
    if (isCommandMenu(draft) && ready && !busy) write("");
    openPanel(panel);
  };
  return (
    <>
      <Button
        type="button"
        className="command-trigger"
        aria-haspopup="dialog"
        aria-label={t("commandOpen")}
        title={`${t("commandOpen")} · ${binding.name}`}
        aria-keyshortcuts={binding.shortcut}
        onClick={() => dialog.current?.showModal()}
      >
        /corax
      </Button>
      <ActionModal
        className="workbench-dialog corax-commands"
        ref={dialog}
        label={t("commandTitle")}
      >
        <header>
          <strong>{t("commandTitle")}</strong>
          <Button type="button" onClick={close}>
            {t("close")}
          </Button>
        </header>
        <p>
          {t(
            runStop
              ? `runStop_${runStop}`
              : !ready
                ? "followupUnavailable"
                : busy
                  ? "waitForTurn"
                  : body === undefined
                    ? "commandConflict"
                    : "commandDraft",
          )}
        </p>
        {Object.entries(tasks).map(([name, label]) => (
          <Button
            key={name}
            type="button"
            disabled={!editable}
            onClick={() => {
              if (!editable) return;
              closeForEdit();
              write("/corax " + name + " " + body);
            }}
          >
            <code>/corax {name}</code>
            {t(label)}
          </Button>
        ))}
        <hr />
        {Object.entries(views).map(([name, [panel, label]]) => (
          <Button key={name} type="button" onClick={() => show(panel)}>
            <code>/corax {name}</code>
            {t(label)}
          </Button>
        ))}
        {busy ? (
          <StopButton
            command
            t={t}
            status={status}
            runStop={runStop}
            textOnly={textOnly}
            canStop={ready && canStop}
            stopTurn={async () => {
              close();
              await stopTurn();
            }}
          />
        ) : (
          <Button
            type="button"
            className="command-stop"
            disabled
            title={t("commandIdle")}
          >
            <code>/corax stop</code>
            {t("stop")}
          </Button>
        )}
        {native && (
          <div className="command-groups">
            <hr />
            <Button
              type="button"
              title={t(
                native.plan
                  ? "nativePlanHint"
                  : native.inPlan
                    ? "removePlanHint"
                    : "nativeUnsupported",
              )}
              disabled={(!native.plan && !native.inPlan) || !native.planEnabled}
              onClick={() => {
                closeForEdit();
                native.togglePlan();
              }}
            >
              <code>/plan</code>
              {t(
                native.inPlan
                  ? "removePlan"
                  : native.plan
                    ? "nativePlanMode"
                    : "nativeUnsupported",
              )}
            </Button>
            <Button
              type="button"
              disabled={!native.compact || !editable || !!body}
              title={t(
                !native.compact
                  ? "compactUnavailable"
                  : body
                    ? "commandConflict"
                    : "compactHint",
              )}
              onClick={() => {
                closeForEdit();
                write("/compact");
              }}
            >
              <code>/compact</code>
              {t(
                !native.compact
                  ? "nativeUnsupported"
                  : body
                    ? "commandConflict"
                    : "deskCompact",
              )}
            </Button>
            <hr />
            <div
              className="command-panels"
              role="group"
              aria-label={t("deskViews")}
            >
              {panelActions.map((id) => (
                <Button type="button" key={id} onClick={() => show(id)}>
                  <Icon name={panels[id][0]} size={15} />
                  {t(panels[id][2])}
                </Button>
              ))}
            </div>
          </div>
        )}
      </ActionModal>
    </>
  );
}
