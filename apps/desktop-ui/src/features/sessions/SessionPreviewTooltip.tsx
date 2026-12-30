import { Tooltip } from "@base-ui/react/tooltip";
import { useEffect, useState, type ReactElement } from "react";
import type { LocalizedView } from "../../app/workbench.js";
import { ThreadAge } from "./ThreadAge.js";

type PreviewLoader = (
  sessionId: string,
  threadId: string,
) => Promise<string | undefined>;

export function SessionPreviewTooltip({
  sessionId,
  threadId,
  title,
  updatedAt,
  loadPreview,
  children,
  t,
  language,
}: LocalizedView & {
  sessionId: string;
  threadId: string;
  title: string;
  updatedAt: string;
  loadPreview?: PreviewLoader;
  children: ReactElement;
}) {
  const [open, setOpen] = useState(false);
  const [preview, setPreview] = useState<string | null | undefined>();
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open || preview !== undefined) return;
    let current = true;
    setLoading(true);
    void (
      loadPreview
        ? loadPreview(sessionId, threadId)
        : Promise.resolve(undefined)
    )
      .then((text) => {
        if (current) setPreview(text ?? null);
      })
      .catch(() => {
        if (current) setPreview(null);
      })
      .finally(() => {
        if (current) setLoading(false);
      });
    return () => {
      current = false;
    };
  }, [loadPreview, open, preview, sessionId, threadId]);

  return (
    <Tooltip.Root open={open} onOpenChange={setOpen}>
      <Tooltip.Trigger render={children} />
      <Tooltip.Portal>
        <Tooltip.Positioner
          className="session-preview-positioner"
          side="right"
          sideOffset={8}
          align="start"
          collisionPadding={8}
        >
          <Tooltip.Popup className="session-preview-card">
            <div className="session-preview-heading">
              <strong>{title}</strong>
              <ThreadAge date={updatedAt} t={t} language={language} />
            </div>
            <p className="session-preview-content" aria-live="polite">
              {loading
                ? t("sessionPreviewLoading")
                : (preview ?? t("sessionPreviewEmpty"))}
            </p>
          </Tooltip.Popup>
        </Tooltip.Positioner>
      </Tooltip.Portal>
    </Tooltip.Root>
  );
}
