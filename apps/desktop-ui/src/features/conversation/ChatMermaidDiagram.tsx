import { Button } from "@base-ui/react/button";
import React, {
  lazy,
  Suspense,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import type { Text } from "../../app/workbench.js";
import { Icon } from "../../components/Icon.js";
import { renderChatMermaid, type ChatDiagramResult } from "./chat-mermaid.js";

const DiagramPreview = lazy(() => import("./ChatMermaidPreview.js"));

type Diagram = Extract<ChatDiagramResult, { kind: "rendered" }>;

export function ChatMermaidDiagram({
  source,
  streaming,
  t,
}: {
  source: string;
  streaming: boolean;
  t: Text;
}) {
  const reactId = useId();
  const id = `corax-mermaid-${reactId.replace(/[^a-z\d_-]/gi, "")}`;
  const [rendered, setRendered] = useState<{
    source: string;
    result: ChatDiagramResult;
  }>();

  useEffect(() => {
    if (streaming) return;
    let active = true;
    void renderChatMermaid(source, id).then((result) => {
      if (active) setRendered({ source, result });
    });
    return () => {
      active = false;
    };
  }, [id, source, streaming]);

  const result =
    !streaming && rendered?.source === source ? rendered.result : undefined;
  if (result?.kind === "rendered")
    return (
      <RenderedDiagram
        key={source}
        source={source}
        diagram={result}
        t={t}
        onError={() => setRendered({ source, result: { kind: "unavailable" } })}
      />
    );

  return (
    <div className="chat-diagram-fallback">
      {!streaming && result && (
        <p role="status" className="chat-diagram-status">
          {t(
            result.kind === "tooLarge"
              ? "chatDiagramTooLarge"
              : result.kind === "rejected"
                ? "chatDiagramRejected"
                : "chatDiagramFailed",
          )}
        </p>
      )}
      {!streaming && !result && (
        <p role="status" className="chat-diagram-status">
          {t("chatDiagramRendering")}
        </p>
      )}
      <pre>
        <code className="language-mermaid">{source}</code>
      </pre>
    </div>
  );
}

function RenderedDiagram({
  source,
  diagram,
  t,
  onError,
}: {
  source: string;
  diagram: Diagram;
  t: Text;
  onError: () => void;
}) {
  const sourceId = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const [showingSource, setShowingSource] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const toggleLabel = t(
    showingSource ? "chatDiagramShowDiagram" : "chatDiagramSource",
  );
  return (
    <figure className="chat-diagram">
      <div
        className="chat-diagram-toolbar"
        role="group"
        aria-label={t("chatDiagramToolbar")}
      >
        <Button
          type="button"
          className="icon-button"
          aria-label={toggleLabel}
          title={toggleLabel}
          aria-expanded={showingSource}
          aria-controls={sourceId}
          onClick={() => setShowingSource(!showingSource)}
        >
          <Icon name={showingSource ? "diagram" : "code"} size={16} />
        </Button>
        <CopySource source={source} t={t} />
      </div>
      <Button
        type="button"
        ref={trigger}
        className="chat-diagram-viewport"
        hidden={showingSource}
        aria-label={t("chatDiagramEnlarge")}
        aria-haspopup="dialog"
        title={t("chatDiagramEnlarge")}
        onClick={() => setPreviewOpen(true)}
      >
        <img
          className="chat-diagram-image"
          width={diagram.width}
          onError={onError}
          src={diagram.sourceUrl}
          alt={t("chatDiagramAlt")}
        />
      </Button>
      <pre
        id={sourceId}
        className="chat-diagram-source"
        hidden={!showingSource}
        aria-label={t("chatDiagramSource")}
      >
        <code className="language-mermaid">{source}</code>
      </pre>
      {previewOpen && (
        <Suspense fallback={null}>
          <DiagramPreview
            diagram={diagram}
            t={t}
            trigger={trigger}
            onClose={() => setPreviewOpen(false)}
          />
        </Suspense>
      )}
    </figure>
  );
}

function CopySource({ source, t }: { source: string; t: Text }) {
  const [status, setStatus] = useState<"copied" | "failed" | "copying">();
  const feedback =
    status === "copied"
      ? t("chatDiagramCopied")
      : status === "failed"
        ? t("chatDiagramCopyFailed")
        : "";
  const label = feedback || t("chatDiagramCopySource");
  useEffect(() => {
    if (!feedback) return;
    const timer = window.setTimeout(() => setStatus(undefined), 2200);
    return () => window.clearTimeout(timer);
  }, [feedback]);
  async function copy() {
    if (status === "copying") return;
    setStatus("copying");
    try {
      await navigator.clipboard.writeText(source);
      setStatus("copied");
    } catch {
      setStatus("failed");
    }
  }
  return (
    <>
      <Button
        type="button"
        className="icon-button"
        aria-label={label}
        title={label}
        onClick={copy}
      >
        <Icon name={status === "copied" ? "check" : "copy"} size={16} />
      </Button>
      <span
        role="status"
        className={status === "failed" ? "chat-diagram-copy-error" : "sr-only"}
      >
        {feedback}
      </span>
    </>
  );
}
