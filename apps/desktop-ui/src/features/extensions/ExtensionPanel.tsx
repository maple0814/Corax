import { Button } from "@base-ui/react/button";
import { Form } from "@base-ui/react/form";
import { useEffect, useState } from "react";
import type { Localized } from "../../app/workbench.js";
import type {
  ExtensionCommand,
  ExtensionReport,
  ExtensionAction,
} from "@corax/protocol";
export type ExtensionApi = (
  command: ExtensionCommand,
) => Promise<ExtensionReport>;
export function ExtensionPanel({ api, t }: Localized & { api: ExtensionApi }) {
  const [report, setReport] = useState<ExtensionReport>();
  const [busy, setBusy] = useState(false);
  async function act(action: ExtensionAction) {
    setBusy(true);
    try {
      setReport(
        await api({
          type: "extension.manage",
          action,
          ...(action === "uninstall" ? { ticket: report?.ticket } : {}),
        }),
      );
    } catch {
      setReport({ state: "blocked", result: "failed", clients: 0 });
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    void act("status");
  }, []);
  return (
    <section id="extensions" className="settings-section-panel memory-panel">
      <h2>{t("extensionTitle")}</h2>
      <p>{t("extensionHelp")}</p>
      {report && (
        <>
          <p role="status">
            {t(`ext_${report.state}`)} · MCP {report.clients} ·{" "}
            {t(`ext_${report.result}`)}
          </p>
          <Form noValidate={false} onSubmit={(e) => e.preventDefault()}>
            {(
              [
                "status",
                ...(report.state === "active"
                  ? ["reload", "disable"]
                  : report.state === "blocked"
                    ? []
                    : ["enable"]),
                ...(report.state === "active" || report.state === "disabled"
                  ? [report.ticket ? "uninstall" : "plan"]
                  : []),
              ] as ExtensionAction[]
            ).map((a) => (
              <Button
                type="button"
                key={a}
                disabled={busy}
                onClick={() => void act(a)}
              >
                {t(`ext_${a}`)}
              </Button>
            ))}
          </Form>
        </>
      )}
    </section>
  );
}
