import { Popover } from "@base-ui/react/popover";
import { Button } from "@base-ui/react/button";
import {
  useImperativeHandle,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type RefObject,
} from "react";
import { flushSync } from "react-dom";
import { FloatingPanel } from "../../components/ui/FloatingPanel.js";
import type { ModalHandle } from "../../components/ui/Modal.js";
import type { Localized, WorkPanel } from "../../app/workbench.js";
import type { ConversationUiState } from "../../app/conversation-state.js";
import { StopButton } from "../../components/StopButton.js";
import {
  commandMatches,
  type CodexMenu,
  taskBody,
  isCommandMenu,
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
  draftMenuQuery,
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
  native?: CodexMenu;
  draftMenuQuery?: string;
  stopTurn: () => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const container = useRef<HTMLDivElement>(null);
  const anchor = useRef<HTMLButtonElement>(null);
  const previousMenuQuery = useRef(draftMenuQuery);
  useImperativeHandle(
    dialog,
    () => ({
      showModal: () => setOpen(true),
      close: () => setOpen(false),
      get open() {
        return open;
      },
      get isConnected() {
        return !!anchor.current?.isConnected;
      },
    }),
    [open],
  );
  useEffect(() => {
    if (draftMenuQuery !== undefined) setOpen(true);
    else if (previousMenuQuery.current !== undefined) setOpen(false);
    previousMenuQuery.current = draftMenuQuery;
  }, [draftMenuQuery]);
  const body = taskBody(draft);
  const editable = ready && !busy && body !== undefined;
  const {
    codex,
    corax,
    panels: showPanels,
    stop: showStop,
  } = commandMatches(draftMenuQuery ?? "", native);
  const close = () => dialog.current?.close();
  const onOptionKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      close();
      write(draft);
      return;
    }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    const options = Array.from(
      container.current?.querySelectorAll<HTMLButtonElement>(
        ".command-option:not(:disabled)",
      ) ?? [],
    );
    const index = options.indexOf(event.currentTarget);
    if (index < 0 || options.length < 2) return;
    event.preventDefault();
    const offset = event.key === "ArrowDown" ? 1 : -1;
    options[(index + offset + options.length) % options.length]?.focus();
  };
  // Draft actions immediately focus the composer. Commit the portal close
  // first so that the workbench is interactive when the edit runs.
  const closeForEdit = () => flushSync(close);
  const show = (panel: WorkPanel) => {
    close();
    if (isCommandMenu(draft) && ready && !busy) write("");
    openPanel(panel);
  };
  return (
    <div
      className="command-palette-anchor"
      ref={container}
      data-testid="command-palette-anchor"
    >
      <Popover.Root open={open} onOpenChange={setOpen}>
        <Popover.Trigger
          ref={anchor}
          className="command-palette-anchor-trigger"
          type="button"
          tabIndex={-1}
          aria-hidden="true"
          aria-label={t("commandOpen")}
        />
        {open && (
          <FloatingPanel
            className="corax-commands"
            testId="command-palette"
            container={container}
            label={t("commandTitle")}
            side="top"
            align="center"
            fixedSide
            keepEditorFocus={draftMenuQuery !== undefined}
          >
            <header>
              <strong>{t("commandTitle")}</strong>
              <Button
                type="button"
                onClick={close}
                data-testid="command-palette-close"
              >
                {t("close")}
              </Button>
            </header>
            {native && codex.length > 0 && (
              <div className="command-groups">
                <p className="command-group-title">
                  {t("codex")} · {t("agentCommandsGroup")}
                </p>
                {codex.map((name) => {
                  const unavailable =
                    native.source === "api" ||
                    (name === "compact" && !native.compact);
                  const conflict = !editable || !!body;
                  const label = name === "goal" ? "commandGoal" : "deskCompact";
                  const hint =
                    native.source === "api"
                      ? "commandCodexApi"
                      : unavailable
                        ? "compactUnavailable"
                        : conflict
                          ? "commandConflict"
                          : name === "goal"
                            ? "commandGoal"
                            : "compactHint";
                  return (
                    <Button
                      key={name}
                      className="command-option"
                      type="button"
                      onKeyDown={onOptionKeyDown}
                      disabled={unavailable || conflict}
                      title={t(hint)}
                      onClick={() => {
                        closeForEdit();
                        write(`/${name} `);
                      }}
                    >
                      <code>/{name}</code>
                      <span className="command-option-description">
                        {t(label)}
                      </span>
                    </Button>
                  );
                })}
                <p className="command-group-hint">
                  {t(
                    native.source === "api"
                      ? "commandCodexApi"
                      : codex.includes("compact") && !native.compact
                        ? "compactUnavailable"
                        : "agentCommandsHint",
                  )}
                </p>
                <hr />
              </div>
            )}
            {corax.length > 0 && (
              <>
                <p className="command-group-title">{t("coraxCommandsGroup")}</p>
                <p className="command-group-hint">{t("coraxCommandsHint")}</p>
                {corax.map(([name, [panel, label]]) => (
                  <Button
                    className="command-option"
                    key={name}
                    type="button"
                    onKeyDown={onOptionKeyDown}
                    onClick={() => show(panel)}
                  >
                    <code>/corax {name}</code>
                    <span className="command-option-description">
                      {t(label)}
                    </span>
                  </Button>
                ))}
                {showPanels && (
                  <div
                    className="command-panels"
                    role="group"
                    aria-label={t("deskViews")}
                  >
                    {panelActions.map((id) => (
                      <Button
                        className="command-option"
                        type="button"
                        key={id}
                        onKeyDown={onOptionKeyDown}
                        onClick={() => show(id)}
                      >
                        <Icon name={panels[id][0]} size={15} />
                        <span className="command-option-description">
                          {t(panels[id][2])}
                        </span>
                      </Button>
                    ))}
                  </div>
                )}
              </>
            )}
            {showStop &&
              (busy ? (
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
              ))}
            {showStop && runStop && (
              <p role="status" className="command-group-hint">
                {t(`runStop_${runStop}`)}
              </p>
            )}
          </FloatingPanel>
        )}
      </Popover.Root>
    </div>
  );
}
