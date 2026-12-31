import { Button } from "@base-ui/react/button";
import { Icon } from "../../components/Icon.js";
import type { Localized } from "../../app/workbench.js";
import type { OutboxControl } from "./use-outbox.js";
export function Outbox({ t, queue: q }: Localized & { queue: OutboxControl }) {
  const error = q.failed
    ? "deskQueueFailed"
    : q.loadFailed
      ? "deskLoadFailed"
      : q.overLimit
        ? "deskQueueLimit"
        : undefined;
  const warning = error ? (
    <div role="alert">
      {t(error)}{" "}
      {q.failed && (
        <Button type="button" onClick={q.retrySave}>
          {t("retryQueueSave")}
        </Button>
      )}
    </div>
  ) : null;
  if (!q.items.length) return warning;
  return (
    <div className="composer-outbox" role="group" aria-label={t("queueTitle")}>
      {warning}
      <div role="status">{t(q.paused ? "queuePaused" : "queueTitle")}</div>
      {q.items.map((item, i) => (
        <div key={item.id} className="outbox-row">
          <span title={item.text}>{item.text}</span>
          {!!item.materials.length && (
            <small title={item.materials.map((m) => m.label).join(", ")}>
              <Icon name="paperclip" size={12} />
              {item.materials.length}
            </small>
          )}
          <Button
            type="button"
            className="icon-button"
            disabled={!q.editable || (!!item.materials.length && !q.canAdd)}
            aria-label={t("editDraft")}
            title={t("editDraft")}
            onClick={() => q.remove(item, true)}
          >
            <Icon name="compose" size={14} />
          </Button>
          <Button
            type="button"
            className="icon-button"
            disabled={!!q.sending || !i}
            aria-label={t("queueEarlier")}
            onClick={() => q.move(item.id, -1)}
          >
            <Icon name="up" size={14} />
          </Button>
          <Button
            type="button"
            className="icon-button"
            disabled={!!q.sending || i === q.items.length - 1}
            aria-label={t("queueLater")}
            onClick={() => q.move(item.id, 1)}
          >
            <Icon name="down" size={14} />
          </Button>
          <Button
            type="button"
            className="icon-button"
            disabled={!!q.sending}
            aria-label={t("queueRemove")}
            onClick={() => q.remove(item)}
          >
            <Icon name="close" size={14} />
          </Button>
        </div>
      ))}
    </div>
  );
}
