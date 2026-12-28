import { Button } from "@base-ui/react/button";
import React, { useState } from "react";
import type { Localized } from "../app/workbench.js";
import { Icon } from "./Icon.js";

export function MessageActions({
  t,
  text,
  onEdit,
  copyable = false,
}: Localized & {
  text: string;
  onEdit?: () => void;
  copyable?: boolean;
}) {
  const [copy, setCopy] = useState<
    "copyMessage" | "copiedMessage" | "summaryCopyFailed"
  >("copyMessage");

  if (!onEdit && !copyable) return null;

  return (
    <div
      className="message-actions"
      onMouseLeave={() => setCopy("copyMessage")}
    >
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
    </div>
  );
}
