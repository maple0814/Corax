import {
  forwardRef,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactElement,
  type ReactNode,
} from "react";
import type { ConversationUiState } from "../app/conversation-state.js";
import type { Localized, Preferences, Workspace } from "../app/workbench.js";
import { Icon } from "./Icon.js";

type Props = Preferences & {
  conversation: ConversationUiState;
  workspace?: Workspace;
  runnerReady: boolean;
  busy: boolean;
  canStop: boolean;
  draft: string;
  setDraft: (value: string) => void;
  sendTurn: (text: string) => Promise<void>;
  stopTurn: () => Promise<void>;
  onPrompts: () => void;
  promptsOpen: boolean;
  onClearSearch: () => void;
  searchQuery: string;
  searchOpen: boolean;
  onSearchChange: (value: string) => void;
  promptDisabled: boolean;
};

export function ConversationView({
  t,
  language,
  conversation,
  workspace,
  runnerReady,
  busy,
  canStop,
  draft,
  setDraft,
  sendTurn,
  stopTurn,
  onPrompts,
  promptsOpen,
  onClearSearch,
  searchQuery,
  searchOpen,
  onSearchChange,
  promptDisabled,
}: Props): ReactElement {
  const transcriptRef = useRef<HTMLDivElement>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const [isPinned, setIsPinned] = useState(true);
  useEffect(() => {
    const node = transcriptRef.current;
    if (node && isPinned) node.scrollTop = node.scrollHeight;
  }, [conversation.messages, isPinned]);
  const submit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    void sendTurn(draft);
  };
  const empty = conversation.messages.length === 0;
  const query = searchQuery.trim();
  const normalizedQuery = query.toLocaleLowerCase(language);
  const visibleMessages = query
    ? conversation.messages.filter((message) =>
        message.text.toLocaleLowerCase(language).includes(normalizedQuery),
      )
    : conversation.messages;
  const composer = (
    <Composer
      t={t}
      draft={draft}
      setDraft={setDraft}
      submit={submit}
      runnerReady={runnerReady}
      busy={busy}
      canStop={canStop}
      stopTurn={stopTurn}
      sendTurn={sendTurn}
      onPrompts={onPrompts}
      promptsOpen={promptsOpen}
      promptDisabled={promptDisabled}
      ref={composerRef}
      conversation={conversation}
    />
  );
  return (
    <div className="conversation-pane">
      {searchOpen && (
        <div className="conversation-search">
          <Icon name="search" size={15} />
          <input
            autoFocus
            value={searchQuery}
            onChange={(event) => onSearchChange(event.target.value)}
            placeholder={t("searchPlaceholder")}
            aria-label={t("searchPlaceholder")}
          />
          <span aria-live="polite">
            {t("matchCount").replace("{count}", String(visibleMessages.length))}
          </span>
          <button type="button" onClick={onClearSearch} aria-label={t("close")}>
            <Icon name="close" size={15} />
          </button>
        </div>
      )}
      {empty && !query ? (
        <div className="empty-stage">
          <EmptyConversation t={t} workspace={workspace} />
          {composer}
        </div>
      ) : (
        <>
          <div
            className="transcript"
            ref={transcriptRef}
            onScroll={(event) => {
              const node = event.currentTarget;
              setIsPinned(
                node.scrollHeight - node.scrollTop - node.clientHeight < 80,
              );
            }}
          >
            {query && visibleMessages.length === 0 ? (
              <div className="no-search-results">
                <Icon name="search" size={20} />
                <p>{t("noMatches")}</p>
              </div>
            ) : (
              <div className="message-column">
                {visibleMessages.map((message) => (
                  <article
                    className={`message message-block message-${message.role}`}
                    key={message.id}
                  >
                    <div className="message-label">
                      <span className={`message-avatar avatar-${message.role}`}>
                        {message.role === "user"
                          ? t("you").slice(0, 1)
                          : message.role === "assistant"
                            ? "C"
                            : "·"}
                      </span>
                      <span>
                        {message.role === "user"
                          ? t("you")
                          : message.role === "assistant"
                            ? t("codex")
                            : t("corax")}
                      </span>
                      {message.streaming && (
                        <span className="message-streaming">
                          {t("streaming")}
                        </span>
                      )}
                      {message.delivery && (
                        <span className="message-delivery">
                          {t(
                            message.delivery === "failed"
                              ? "sendFailed"
                              : "sendUnknown",
                          )}
                        </span>
                      )}
                    </div>
                    <div
                      className="message-body message-content"
                      aria-live={message.streaming ? "polite" : undefined}
                    >
                      {query
                        ? highlightMatches(message.text, query)
                        : message.text}
                      {!message.text && (
                        <span
                          className="cursor-block"
                          aria-label={t("working")}
                        />
                      )}
                    </div>
                  </article>
                ))}
              </div>
            )}
          </div>
          {!isPinned && !empty && (
            <button
              className="jump-latest"
              type="button"
              onClick={() => {
                const node = transcriptRef.current;
                if (node) {
                  node.scrollTop = node.scrollHeight;
                  setIsPinned(true);
                }
              }}
            >
              <Icon name="down" size={14} />
              {t("jumpToLatest")}
            </button>
          )}
          {composer}
        </>
      )}
    </div>
  );
}

function EmptyConversation({
  t,
  workspace,
}: {
  t: Preferences["t"];
  workspace?: Workspace;
}): ReactElement {
  return (
    <div className="empty-conversation empty-state">
      <div className="empty-eyebrow">
        <span className="empty-orb" aria-hidden="true" /> Corax · Codex
      </div>
      <h1>
        {workspace ? t("heroBefore") : t("chooseWorkspaceHero")}
        {workspace && (
          <span className="workspace-inline-name" title={workspace.path}>
            {workspace.name}
          </span>
        )}
        {workspace && t("heroAfter")}
      </h1>
      <p>
        {workspace ? t("emptyDescription") : t("chooseWorkspaceDescription")}
      </p>
    </div>
  );
}

type ComposerProps = Localized & {
  draft: string;
  setDraft: (value: string) => void;
  submit: (event: FormEvent<HTMLFormElement>) => void;
  sendTurn: (text: string) => Promise<void>;
  runnerReady: boolean;
  busy: boolean;
  canStop: boolean;
  stopTurn: () => Promise<void>;
  onPrompts: () => void;
  promptsOpen: boolean;
  conversation: ConversationUiState;
  promptDisabled: boolean;
};
const Composer = forwardRef<HTMLTextAreaElement, ComposerProps>(
  function Composer(
    {
      t,
      draft,
      setDraft,
      submit,
      sendTurn,
      runnerReady,
      busy,
      canStop,
      stopTurn,
      onPrompts,
      promptsOpen,
      conversation,
      promptDisabled,
    },
    ref,
  ): ReactElement {
    return (
      <div className="composer-dock">
        <form
          className={`composer-surface ${busy ? "is-busy" : ""}`}
          onSubmit={submit}
        >
          <textarea
            ref={ref}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (
                event.key === "Enter" &&
                !event.shiftKey &&
                !event.nativeEvent.isComposing
              ) {
                event.preventDefault();
                void sendTurn(draft);
              }
            }}
            placeholder={
              runnerReady
                ? t("messagePlaceholderReady")
                : t("messagePlaceholderConnecting")
            }
            disabled={!runnerReady || busy}
            aria-label={t("messageCodex")}
            rows={1}
          />
          <div className="composer-footer">
            <div className="composer-leading">
              <button
                className="composer-icon-button"
                type="button"
                onClick={onPrompts}
                disabled={promptDisabled}
                aria-label={t("prompts")}
                title={t("prompts")}
                aria-expanded={promptsOpen}
                aria-controls="quick-prompts"
              >
                <Icon name="plus" size={17} />
              </button>
              <span className="composer-mode">
                <Icon name="shield" size={14} /> {t("readOnly")}
              </span>
            </div>
            <div className="composer-trailing">
              <span className="composer-shortcut">↵</span>
              {busy ? (
                <button
                  className="composer-send send-button stop-button is-stop"
                  type="button"
                  onClick={() => void stopTurn()}
                  disabled={!canStop}
                  aria-live="polite"
                >
                  <span className="stop-square" aria-hidden="true" />
                  {conversation.turnStatus === "interrupt_requested"
                    ? t("stopPending")
                    : conversation.turnStatus === "starting"
                      ? t("startingTurn")
                      : canStop
                        ? t("stop")
                        : t("turnStateUnknown")}
                </button>
              ) : (
                <button
                  className="composer-send send-button"
                  type="submit"
                  disabled={!runnerReady || !draft.trim()}
                >
                  <Icon name="up" size={15} />
                  <span>{t("send")}</span>
                </button>
              )}
            </div>
          </div>
        </form>
        <div className="composer-caption">
          <span>{t("composerHint")}</span>
          <span>{t("codexReadOnly")}</span>
        </div>
      </div>
    );
  },
);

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
