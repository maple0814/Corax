import React, {
  Children,
  isValidElement,
  useMemo,
  type ReactNode,
} from "react";
import Markdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import type { Text } from "../app/workbench.js";
import { MessageActions } from "./MessageActions.js";
import { ChatMermaidDiagram } from "../features/conversation/ChatMermaidDiagram.js";

const markdownComponents: Components = {
  img({ alt }) {
    return <span className="message-image-placeholder">{alt || "Image"}</span>;
  },
};

type CodeBlockProps = { className?: string; children?: ReactNode };

// Render assistant text as Markdown while keeping user messages and search
// results as their original text. Agent HTML is never enabled as markup.
export function MessageContent({
  text,
  query,
  markdown,
  streaming = false,
  renderDiagrams = true,
  t,
}: {
  text: string;
  query: string;
  markdown: boolean;
  streaming?: boolean;
  renderDiagrams?: boolean;
  t: Text;
}) {
  const components = useMemo(
    () => markdownComponentsFor(t, streaming, renderDiagrams),
    [t, streaming, renderDiagrams],
  );
  if (query) return highlightMatches(text, query);
  if (!markdown) return text;
  return (
    <Markdown remarkPlugins={[remarkGfm]} components={components}>
      {text}
    </Markdown>
  );
}

function markdownComponentsFor(
  t: Text,
  streaming: boolean,
  renderDiagrams: boolean,
): Components {
  return {
    ...markdownComponents,
    pre({ children }) {
      const child = Children.toArray(children)[0];
      if (isValidElement<CodeBlockProps>(child)) {
        const language = child.props.className
          ?.trim()
          .split(/\s+/, 1)[0]
          ?.toLowerCase();
        if (language === "language-mermaid" && renderDiagrams)
          return (
            <ChatMermaidDiagram
              source={textContent(child.props.children)}
              t={t}
              streaming={streaming}
            />
          );
      }
      const code = isValidElement<CodeBlockProps>(child)
        ? textContent(child.props.children)
        : "";
      return code && !streaming ? (
        <div className="answer-code">
          <MessageActions t={t} text={code} copyable />
          <pre>{children}</pre>
        </div>
      ) : (
        <pre>{children}</pre>
      );
    },
  };
}

function textContent(value: ReactNode): string {
  if (typeof value === "string" || typeof value === "number")
    return String(value);
  if (Array.isArray(value)) return value.map(textContent).join("");
  return "";
}

function highlightMatches(text: string, query: string): ReactNode[] {
  const escapedQuery = query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(escapedQuery, "giu");
  const parts: ReactNode[] = [];
  let offset = 0;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text))) {
    if (match.index > offset) parts.push(text.slice(offset, match.index));
    parts.push(<mark key={`${match.index}-${match[0]}`}>{match[0]}</mark>);
    offset = match.index + match[0].length;
    if (match[0].length === 0) pattern.lastIndex++;
  }
  if (offset < text.length) parts.push(text.slice(offset));
  return parts;
}
