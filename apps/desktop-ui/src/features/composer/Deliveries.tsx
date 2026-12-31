import { useEffect, useState } from "react";
import type { Delivery } from "@corax/protocol";
import type { Localized } from "../../app/workbench.js";
import type { CallDesk } from "./desk-client.js";
export function Deliveries({
  group,
  thread,
  t,
  call,
  epoch,
}: Localized & {
  group: string;
  thread: string;
  call: CallDesk;
  epoch: number;
}) {
  const [items, set] = useState<Delivery[] | null>();
  useEffect(() => {
    let active = true;
    void call({ kind: "deliveries", group, thread })
      .then((r) => {
        if (active) set(r.items);
      })
      .catch(() => {
        if (active) set(null);
      });
    return () => {
      active = false;
    };
  }, [group, thread, call, epoch]);
  if (items === null) return <small>{t("reviewLedgerError")}</small>;
  if (!items?.length) return null;
  return (
    <section className="delivery-receipts">
      <strong>{t("reviewLedger")}</strong>
      {items.map((r, i) => (
        <div key={r.at + ":" + i}>
          <div>
            {t(`desk_${r.action}`)} · {r.branch} {r.target && "→ " + r.target} ·{" "}
            {r.head.slice(0, 8)}
          </div>
          <small>
            {new Date(r.at).toLocaleString()} ·{" "}
            {t(r.state === "completed" ? "deskDone" : "deskUnknown")}
          </small>
          {r.result && <pre>{r.result}</pre>}
        </div>
      ))}
    </section>
  );
}
