import { useState } from "react";
import { Button } from "@base-ui/react/button";
import type { ContextReference } from "@corax/protocol";
import type { Localized } from "../../app/workbench.js";
import { Icon } from "../../components/Icon.js";
import type { DeskControl } from "./desk-control.js";
export function DeskExtras({
  api,
  t,
  busy,
}: Localized & { api: DeskControl; busy: boolean }) {
  const data = api.snapshot;
  if (!data?.parent && !data?.notes.length) return null;
  const title =
    data.parent &&
    api.sessions.find(
      (s) => s.id === data.parent?.group && s.threadId === data.parent.thread,
    )?.title;
  return (
    <div className="desk-extras">
      {data.parent && (
        <Button
          className="branch-origin"
          type="button"
          disabled={busy || !api.parent}
          onClick={api.parent}
          title={busy || api.parent ? title : t("branchUnavailable")}
        >
          <Icon name="branch" size={14} />
          <span>{t("deskOrigin")}</span>
          {title && <bdi>{title}</bdi>}
        </Button>
      )}
      {data.parent && !busy && !api.parent && (
        <small role="status">{t("branchUnavailable")}</small>
      )}
      {data.truncated && <small role="status">{t("deskTruncated")}</small>}
      {data.reanswer && !busy && <small>{t("deskCheckAgain")}</small>}
      {data?.notes.slice(-2).map((n, i) => (
        <div role="status" key={i}>
          {t(n.status === "accepted" ? "deskSent" : "deskSteerFailed")} ·{" "}
          {n.text}
        </div>
      ))}
    </div>
  );
}
export function SteerButton({
  run,
  t,
}: Localized & { run: () => Promise<void> }) {
  const [pending, set] = useState(false);
  return (
    <Button
      type="button"
      className="composer-icon-button"
      title={t("deskSteer")}
      aria-label={t("deskSteer")}
      disabled={pending}
      onClick={async () => {
        set(true);
        try {
          await run();
        } finally {
          set(false);
        }
      }}
    >
      <Icon name="right" size={16} />
    </Button>
  );
}
export function SentMaterials({
  items,
  add,
  t,
}: Localized & {
  items: ContextReference[];
  add?: (items: ContextReference[]) => void;
}) {
  const [preview, show] = useState<ContextReference>();
  return (
    <div className="draft-materials">
      {items.map((i, k) => (
        <Button
          key={k}
          type="button"
          onClick={() => show(i === preview ? undefined : i)}
        >
          <Icon name="paperclip" size={12} />
          {i.label}
        </Button>
      ))}
      {preview && (
        <>
          {preview.kind === "image" ? (
            <img
              className="draft-preview"
              src={preview.text}
              alt={preview.label}
            />
          ) : (
            <pre>{preview.text}</pre>
          )}
          {add && (
            <Button type="button" onClick={() => add([preview])}>
              {t("quoteMessage")}
            </Button>
          )}
        </>
      )}
    </div>
  );
}
