import { Form } from "@base-ui/react/form";
import { useRef, useState } from "react";
import { Input } from "@base-ui/react/input";
import { Button } from "@base-ui/react/button";
import { steeringLimit, type SteerCommand } from "@corax/protocol";
import type { Text } from "../../app/workbench.js";
import type { Instance } from "./agent-projection.js";
export type SendSteering = (
  cmd: SteerCommand,
) => Promise<"pending" | "unknown" | "denied">;
const messages = {
  pending: "steerPending",
  accepted: "steerAccepted",
  refused: "steerRefused",
  unknown: "steerUnknown",
} as const;
export function AttemptSteering({
  item,
  sessionId,
  send,
  pin,
  connected,
  t,
}: {
  item: Instance;
  sessionId?: string;
  send?: SendSteering;
  pin: () => void;
  connected: boolean;
  t: Text;
}) {
  const [draft, setDraft] = useState("");
  const [local, setLocal] = useState<"pending" | "unknown" | "denied">();
  const sending = useRef(false);
  const f = item.fact;
  const status = item.steering ?? local;
  if (status && status !== "denied") {
    const shown =
      status === "pending" &&
      (!connected || item.state !== "running" || item.end)
        ? "unknown"
        : status;
    return (
      <p className="steering-receipt" role="status">
        {t(messages[shown])}
      </p>
    );
  }
  if (item.end) return null;
  if (
    !f?.steer ||
    !send ||
    !sessionId ||
    !f.nativeThread ||
    !f.nativeTurn ||
    !f.attempt ||
    !f.stepId
  )
    return <small>{t("instanceLimits")}</small>;
  const { nativeThread, nativeTurn, stepId, attempt, hash, revisionId, runId } =
    f;
  const text = draft.trim();
  return (
    <Form
      className="attempt-steering"
      onSubmit={(event) => {
        event.preventDefault();
        event.stopPropagation();
        if (!text || sending.current) return;
        sending.current = true;
        pin();
        setLocal("pending");
        void send({
          type: "attempt.steer",
          sessionId,
          runId,
          revisionId,
          hash,
          stepId,
          attempt,
          nativeThread,
          nativeTurn,
          text,
        }).then(
          (result) => {
            sending.current = result !== "denied";
            setLocal(result);
          },
          () => setLocal("unknown"),
        );
      }}
    >
      <label>
        {t("steerLabel")}
        <Input
          onFocus={pin}
          maxLength={steeringLimit}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
        />
      </label>
      <small>{t("steerScope")}</small>
      <Button type="submit" disabled={!text}>
        {t("steerSend")}
      </Button>
      {local === "denied" && <p role="alert">{t("steerDenied")}</p>}
    </Form>
  );
}
