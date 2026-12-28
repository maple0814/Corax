import { Button } from "@base-ui/react/button";
import { useState, type RefObject } from "react";
import type { Text } from "../../app/workbench.js";
import { Icon } from "../../components/Icon.js";
import { Modal } from "../../components/ui/Modal.js";
import { RangeControl } from "../../components/ui/RangeControl.js";
import type { ChatDiagramResult } from "./chat-mermaid.js";

export default function ChatMermaidPreview({
  diagram,
  t,
  trigger,
  onClose,
}: {
  diagram: Extract<ChatDiagramResult, { kind: "rendered" }>;
  t: Text;
  trigger: RefObject<HTMLButtonElement | null>;
  onClose: () => void;
}) {
  const [zoom, setZoom] = useState(120);
  return (
    <Modal
      open
      className="chat-diagram-preview"
      label={t("chatDiagramPreview")}
      onDismiss={onClose}
      finalFocus={trigger}
    >
      <header className="chat-diagram-preview-header">
        <h2 className="chat-diagram-preview-title">
          {t("chatDiagramPreview")}
        </h2>
        <div className="chat-diagram-preview-controls">
          <span>{t("chatDiagramZoom")}</span>
          <RangeControl
            label={t("chatDiagramZoom")}
            min={50}
            max={200}
            step={10}
            unit="%"
            value={zoom}
            onChange={setZoom}
          />
          <output>{zoom}%</output>
          <Button
            type="button"
            className="icon-button"
            aria-label={t("close")}
            title={t("close")}
            onClick={onClose}
          >
            <Icon name="close" size={16} />
          </Button>
        </div>
      </header>
      <div
        className="chat-diagram-preview-viewport"
        role="region"
        tabIndex={0}
        aria-label={t("chatDiagramPreview")}
      >
        <img
          className="chat-diagram-preview-image"
          width={Math.round((diagram.width * zoom) / 100)}
          src={diagram.sourceUrl}
          alt={t("chatDiagramAlt")}
        />
      </div>
    </Modal>
  );
}
