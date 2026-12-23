import { PlanReview, type ReviewAction } from "../features/plan/PlanReview.js";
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
import type {
  ApprovalDecision,
  ModelOption,
  ModelSelection,
} from "@corax/protocol";
import type { Localized, Preferences, Workspace } from "../app/workbench.js";
import { Icon } from "./Icon.js";
import { ApprovalCard } from "./ApprovalCard.js";

type Props = Preferences & {
  exportReport?: (runId: string) => Promise<string>;
  reviewPlan: ReviewAction;
  conversation: ConversationUiState;
  workspace?: Workspace;
  runnerReady: boolean;
  busy: boolean;
  canStop: boolean;
  draft: string;
  setDraft: (value: string) => void;
  sendTurn: (text: string, selection?: ModelSelection) => Promise<void>;
  models: ModelOption[];
  modelSelection?: ModelSelection;
  setModelSelection: (selection: ModelSelection | undefined) => void;
  stopTurn: () => Promise<void>;
  respondToApproval: (
    approvalId: string,
    decision: ApprovalDecision,
  ) => Promise<void>;
  onPrompts: () => void;
  promptsOpen: boolean;
  onClearSearch: () => void;
  searchQuery: string;
  searchOpen: boolean;
  onSearchChange: (value: string) => void;
  promptDisabled: boolean;
};

export function ConversationView({
  exportReport,
  reviewPlan,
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
  models,
  modelSelection,
  setModelSelection,
  stopTurn,
  respondToApproval,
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
  }, [
    conversation.messages,
    conversation.plans,
    conversation.facts,
    conversation.workflows,
    conversation.assessments,
    isPinned,
  ]);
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
      models={models}
      modelSelection={modelSelection}
      setModelSelection={setModelSelection}
      onPrompts={onPrompts}
      promptsOpen={promptsOpen}
      promptDisabled={promptDisabled}
      workspace={workspace}
      ref={composerRef}
      conversation={conversation}
    />
  );
  const approvals = conversation.approvals.slice(0, 4);
  const approvalStack = approvals.length > 0 && (
    <div className="approval-stack" aria-label={t("approvalRequested")}>
      {approvals.map((approval) => (
        <ApprovalCard
          key={approval.approvalId}
          t={t}
          language={language}
          approval={approval}
          onDecision={(decision) =>
            respondToApproval(approval.approvalId, decision)
          }
        />
      ))}
    </div>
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
          {approvalStack}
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
                {!query &&
                  conversation.plans?.map((view) => (
                    <PlanReview
                      key={view.revision.revisionId}
                      t={t}
                      view={view}
                      disabled={
                        busy ||
                        !runnerReady ||
                        !!conversation.invalidPlan ||
                        view !== conversation.plans?.at(-1)
                      }
                      facts={conversation.facts?.filter(
                        (f) =>
                          f.revisionId === view.revision.revisionId &&
                          f.hash === view.revision.hash,
                      )}
                      issue={conversation.workflowIssues?.find(
                        (g) =>
                          g.revisionId === view.revision.revisionId &&
                          g.hash === view.revision.hash,
                      )}
                      assessment={conversation.assessments?.find(
                        (a) =>
                          a.revisionId === view.revision.revisionId &&
                          a.hash === view.revision.hash &&
                          a.model === view.revision.author,
                      )}
                      graph={conversation.workflows?.find(
                        (g) =>
                          g.revisionId === view.revision.revisionId &&
                          g.hash === view.revision.hash,
                      )}
                      exportReport={exportReport}
                      onReview={reviewPlan}
                    />
                  ))}
                {conversation.invalidPlan && (
                  <p role="alert">{t("invalidPlan")}</p>
                )}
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
          {approvalStack}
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
  models: ModelOption[];
  modelSelection?: ModelSelection;
  setModelSelection: (selection: ModelSelection | undefined) => void;
  runnerReady: boolean;
  busy: boolean;
  canStop: boolean;
  stopTurn: () => Promise<void>;
  onPrompts: () => void;
  promptsOpen: boolean;
  conversation: ConversationUiState;
  workspace?: Workspace;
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
      models,
      modelSelection,
      setModelSelection,
      runnerReady,
      busy,
      canStop,
      stopTurn,
      onPrompts,
      promptsOpen,
      conversation,
      promptDisabled,
      workspace,
    },
    ref,
  ): ReactElement {
    const [modelOpen, setModelOpen] = useState(false);
    const [modelQuery, setModelQuery] = useState("");
    const selectedModel =
      models.find((model) => model.id === modelSelection?.id) ??
      models.find((model) => model.isDefault) ??
      models[0];
    const selectedEffort =
      modelSelection?.effort ?? selectedModel?.defaultEffort;
    const visibleModels = models.filter((model) =>
      `${model.name} ${model.id}`
        .toLocaleLowerCase()
        .includes(modelQuery.trim().toLocaleLowerCase()),
    );
    const chooseModel = (model: ModelOption): void => {
      const effort =
        modelSelection?.id === model.id ? selectedEffort : model.defaultEffort;
      setModelSelection({ id: model.id, ...(effort ? { effort } : {}) });
      setModelOpen(false);
    };
    const chooseEffort = (
      model: ModelOption,
      effort: ModelOption["efforts"][number],
    ): void => {
      setModelSelection({ id: model.id, effort });
    };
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
              conversation.historyReadOnly
                ? t("historyInputDisabled")
                : runnerReady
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
              <button
                type="button"
                className="plan-trigger"
                disabled={!runnerReady || busy}
                aria-pressed={draft.startsWith("/plan ")}
                onClick={() => {
                  setDraft(
                    draft.startsWith("/plan ")
                      ? draft.slice(6)
                      : "/plan " + draft,
                  );
                  if (ref && typeof ref !== "function") ref.current?.focus();
                }}
              >
                {t("planMode")}
              </button>
              <span className="composer-mode" title={t("permissionDetail")}>
                <Icon name="shield" size={14} /> {t("readOnly")}
              </span>
            </div>
            <div className="composer-trailing">
              <div className="model-picker">
                <button
                  className="model-picker-button"
                  disabled={!runnerReady}
                  type="button"
                  onClick={() => setModelOpen((value) => !value)}
                  aria-expanded={modelOpen}
                  aria-haspopup="listbox"
                  aria-label={t("model")}
                  title={t("model")}
                >
                  <Icon name="spark" size={15} />
                  <span>{selectedModel?.name ?? t("codexModel")}</span>
                  <Icon name="chevron" size={13} />
                </button>
                {modelOpen && runnerReady && (
                  <div
                    className="model-picker-menu"
                    role="listbox"
                    aria-label={t("model")}
                  >
                    <input
                      className="model-picker-search"
                      value={modelQuery}
                      onChange={(event) => setModelQuery(event.target.value)}
                      placeholder={t("searchModels")}
                      aria-label={t("searchModels")}
                    />
                    {models.length === 0 ? (
                      <div className="model-picker-empty">
                        {t("modelsUnavailable")}
                      </div>
                    ) : visibleModels.length === 0 ? (
                      <div className="model-picker-empty">
                        {t("noModelsMatch")}
                      </div>
                    ) : (
                      visibleModels.map((model) => (
                        <div
                          className={`model-picker-group ${model.id === modelSelection?.id ? "is-selected" : ""}`}
                          key={model.id}
                        >
                          <button
                            className="model-picker-option"
                            type="button"
                            role="option"
                            aria-selected={model.id === modelSelection?.id}
                            onClick={() => chooseModel(model)}
                          >
                            <span>{model.name}</span>
                            <small>{model.id}</small>
                            {model.id === modelSelection?.id && (
                              <span className="theme-check">✓</span>
                            )}
                          </button>
                          {model.id === modelSelection?.id &&
                            model.efforts.length > 0 && (
                              <div
                                className="model-effort-options"
                                aria-label={t("reasoningEffort")}
                              >
                                {model.efforts.map((effort) => (
                                  <button
                                    key={effort}
                                    type="button"
                                    className={
                                      effort === selectedEffort
                                        ? "is-selected"
                                        : ""
                                    }
                                    onClick={() => chooseEffort(model, effort)}
                                  >
                                    {effort}
                                  </button>
                                ))}
                              </div>
                            )}
                        </div>
                      ))
                    )}
                  </div>
                )}
              </div>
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
                  disabled={
                    !runnerReady || !draft.trim() || draft.trim() === "/plan"
                  }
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
        <div className="composer-context-bar">
          <span className="workspace-branch" title={workspace?.path}>
            <Icon name="branch" size={14} />
            <span>{workspace?.gitBranch ?? t("noGitBranch")}</span>
          </span>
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
