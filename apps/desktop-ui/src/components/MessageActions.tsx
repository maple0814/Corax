import { Button } from "@base-ui/react/button";
import React, { useEffect, useState } from "react";
import type { Localized } from "../app/workbench.js";
import { Icon } from "./Icon.js";

export function MessageActions({
  t,
  text,
  onEdit,
  onQuote,
  onFork,
  onAnswer,
  extra,
  copyable = false,
}: Localized & {
  text: string;
  onEdit?: () => void;
  onQuote?: () => void;
  onFork?: () => void;
  onAnswer?: () => void;
  extra?: React.ReactNode;
  copyable?: boolean;
}) {
  const [copy, setCopy] = useState<
    "copyMessage" | "copiedMessage" | "summaryCopyFailed"
  >("copyMessage");

  useEffect(() => {
    if (copy === "copyMessage") return;
    const timer = window.setTimeout(
      () => setCopy("copyMessage"),
      copy === "copiedMessage" ? 1500 : 4000,
    );
    return () => window.clearTimeout(timer);
  }, [copy]);
  if (!onEdit && !onQuote && !copyable && !onFork && !onAnswer) return null;

  return (
    <div className="message-actions">
      {extra}
      {onFork && (
        <Button
          type="button"
          className="icon-button"
          aria-label={t("deskFork")}
          title={t("deskFork")}
          onClick={onFork}
        >
          <Icon name="branch" size={14} />
        </Button>
      )}
      {onAnswer && (
        <Button
          type="button"
          className="icon-button"
          aria-label={t("deskAnswer")}
          title={t("deskAnswer")}
          onClick={onAnswer}
        >
          <Icon name="reconnect" size={14} />
        </Button>
      )}
      {onQuote && (
        <Button
          type="button"
          className="icon-button"
          aria-label={t("quoteMessage")}
          title={t("quoteMessage")}
          onClick={onQuote}
        >
          <Icon name="chat" size={14} />
        </Button>
      )}
      {onEdit && (
        <Button
          type="button"
          className="icon-button"
          aria-label={t("editDraft")}
          title={t("editDraft")}
          onClick={onEdit}
        >
          <Icon name="compose" size={14} />
        </Button>
      )}
      {copyable && (
        <Button
          type="button"
          className="icon-button"
          aria-label={t(copy)}
          title={t(copy)}
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(text);
              setCopy("copiedMessage");
            } catch {
              setCopy("summaryCopyFailed");
            }
          }}
        >
          <Icon name={copy === "copiedMessage" ? "check" : "copy"} size={14} />
        </Button>
      )}
      {copy !== "copyMessage" && (
        <span
          role="status"
          className={copy === "copiedMessage" ? "sr-only" : "copy-error"}
        >
          {t(copy)}
        </span>
      )}
    </div>
  );
}
