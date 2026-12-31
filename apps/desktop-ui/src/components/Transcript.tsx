import { Button } from "@base-ui/react/button";
import type { ReactElement, ReactNode } from "react";
import { useState } from "react";
import type { Localized } from "../app/workbench.js";
import { useTranscriptScroll } from "../features/conversation/use-transcript-scroll.js";
import { Icon } from "./Icon.js";

export function Transcript({
  t,
  children,
  filter,
  canLoadOlder,
  pageRevision,
  onLoadOlder,
}: Localized & {
  children: ReactNode;
  filter: string;
  canLoadOlder: boolean;
  pageRevision: number;
  onLoadOlder: () => Promise<void>;
}): ReactElement {
  const { viewport, pinned, jump, onScroll, preserveAnchor } =
    useTranscriptScroll(filter, pageRevision, canLoadOlder, onLoadOlder);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  async function loadOlder() {
    if (loading) return;
    preserveAnchor();
    setLoading(true);
    setFailed(false);
    try {
      await onLoadOlder();
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }
  return (
    <div className="transcript-region">
      <div
        className="transcript"
        role="region"
        aria-label={t("conversation")}
        tabIndex={0}
        ref={viewport}
        onScroll={onScroll}
      >
        <div className="transcript-content">
          {canLoadOlder && !filter && (
            <div className="transcript-older">
              <Button
                type="button"
                disabled={loading}
                onClick={() => void loadOlder()}
              >
                {loading
                  ? t("loadingOlderMessages")
                  : failed
                    ? t("retryOlderMessages")
                    : t("loadOlderMessages")}
              </Button>
              {failed && <span role="status">{t("transcriptPageFailed")}</span>}
            </div>
          )}
          {children}
        </div>
      </div>
      {!pinned && (
        <Button className="jump-latest" type="button" onClick={jump}>
          <Icon name="down" size={14} />
          {t("jumpToLatest")}
        </Button>
      )}
    </div>
  );
}
