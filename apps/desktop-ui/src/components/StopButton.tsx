import { Button } from "@base-ui/react/button";
import { useState, useContext } from "react";
import type { Localized } from "../app/workbench.js";
import type { ConversationUiState } from "../app/conversation-state.js";
import { PreferencesContext } from "../features/preferences/runtime.js";

export function StopButton({
  t,
  canStop,
  stopTurn,
  status,
  runStop,
  textOnly,
  command,
}: Localized & {
  canStop: boolean;
  stopTurn: () => Promise<void>;
  status: ConversationUiState["turnStatus"];
  runStop?: ConversationUiState["runStop"];
  textOnly: boolean;
  command?: boolean;
}) {
  const {
    general: { confirmStop },
  } = useContext(PreferencesContext);
  const [armed, setArmed] = useState(false);
  const label =
    runStop && runStop !== "refused"
      ? runStop === "unknown"
        ? "runStopUnknown"
        : "runStopPending"
      : status === "interrupt_requested"
        ? textOnly
          ? "textStopPending"
          : "stopPending"
        : status === "starting"
          ? "startingTurn"
          : !canStop
            ? "turnStateUnknown"
            : armed && confirmStop
              ? "stopAgain"
              : "stop";
  return (
    <Button
      className={
        command
          ? "command-stop"
          : "composer-send send-button stop-button is-stop"
      }
      type="button"
      onClick={() => {
        if (confirmStop && !armed) {
          setArmed(true);
          return;
        }
        setArmed(false);
        void stopTurn();
      }}
      onBlur={() => setArmed(false)}
      onKeyDown={(e) => {
        if (e.key === "Escape" && armed) {
          e.preventDefault();
          setArmed(false);
        }
      }}
      disabled={!canStop}
      aria-live="polite"
      title={
        runStop && runStop !== "refused" ? t(`runStop_${runStop}`) : t(label)
      }
    >
      {command ? (
        <code>/corax stop</code>
      ) : (
        <span className="stop-square" aria-hidden="true" />
      )}
      {t(label)}
    </Button>
  );
}
