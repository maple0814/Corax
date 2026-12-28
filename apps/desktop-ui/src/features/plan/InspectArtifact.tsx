import { Button } from "@base-ui/react/button";
import { useState } from "react";
import {
  isInspection,
  type InspectRequest,
  type Inspection,
} from "@corax/protocol";
import type { Localized } from "../../app/workbench.js";
import type { DiagramApi } from "../workbench/ImplementationPanel.js";
import { useTimestamp } from "../preferences/runtime.js";
export function InspectArtifact({
  t,
  api,
  request,
}: Localized & { api: DiagramApi; request: InspectRequest }) {
  const [result, setResult] = useState<Inspection | "failed" | "pending">();
  const timestamp = useTimestamp();
  async function check() {
    if (result === "pending") return;
    setResult("pending");
    try {
      const { ok, sessionId, inspection: v } = await api(request);
      setResult(
        ok &&
          sessionId === request.sessionId &&
          isInspection(v) &&
          v.runId === request.runId &&
          v.hash === request.hash &&
          v.index === request.index
          ? v
          : "failed",
      );
    } catch {
      setResult("failed");
    }
  }
  return (
    <>
      <Button
        type="button"
        disabled={result === "pending"}
        onClick={() => void check()}
      >
        {t("inspectNow")}
      </Button>
      <small role="status">
        {result === "failed"
          ? t("inspectFailed")
          : result && result !== "pending"
            ? `${timestamp(result.observedAt, true)} · ${t(`inspect_${result.state}`)}`
            : ""}
      </small>
      <small>{t("inspectHint")}</small>
    </>
  );
}
