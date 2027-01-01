import { remoteAgent } from "@corax/protocol";
import { RuntimeStatus } from "../features/workbench/RuntimeStatus.js";
import { Outbox } from "../features/composer/Outbox.js";
import type { DeskControl } from "../features/composer/desk-control.js";
import { ReferenceMenu, mention } from "../features/composer/ReferenceMenu.js";
import {
  DeskExtras,
  SteerButton,
  SentMaterials,
} from "../features/composer/DeskExtras.js";
import type { OutboxControl } from "../features/composer/use-outbox.js";
import { AttachFiles, Materials } from "../features/composer/DraftMaterials.js";
import type { MaterialsControl } from "../features/composer/use-materials.js";
import { ConnectionPrompt } from "../features/onboarding/ConnectionPrompt.js";
import { Field } from "@base-ui/react/field";
import type { ModalHandle } from "../components/ui/Modal.js";
import { Button } from "@base-ui/react/button";
import { Input } from "@base-ui/react/input";
import { Form } from "@base-ui/react/form";
import {
  nativePlanTask,
  supports,
  type AgentProfile,
  type AgentPolicy,
} from "@corax/protocol";
import { useTurnDetails, TurnDetails } from "../features/desk/DetailDensity.js";
import { useDesk } from "../features/desk/use-desk.js";
import { CoraxCommands } from "../features/workbench/CoraxCommands.js";
import { composerCommands } from "../features/workbench/local-commands.js";
import { composerAgent } from "../features/workbench/composer-agent.js";
import { planLocksComposer } from "../features/workbench/plan-composer.js";
import { revisionEvidence } from "../features/workbench/workflow-evidence.js";
import { ComposerPermissions } from "../features/workbench/ComposerPermissions.js";
import { ComposerRouting } from "../features/workbench/ComposerRouting.js";
import { useReturnDraft } from "../features/plan/use-return-draft.js";
import { ComposerModel } from "./ComposerModel.js";
import { composerBinding } from "../features/workbench/composer-models.js";
import { SavedActions } from "../features/bookmarks/SavedActions.js";
import { MessageActions } from "./MessageActions.js";
import { transcriptKey } from "../features/conversation/imported-messages.js";
import { modelName } from "../features/providers/RolePicker.js";
import { PlanReview, type ReviewAction } from "../features/plan/PlanReview.js";
import {
  forwardRef,
  useContext,
  useRef,
  type FormEvent,
  type ReactElement,
} from "react";
import type {
  ConversationMessage,
  ConversationUiState,
} from "../app/conversation-state.js";
import type {
  ApprovalDecision,
  CoraxCommandResultEnvelope,
  ProviderSettings,
  ModelOption,
  ModelSelection,
  UserInputAnswers,
} from "@corax/protocol";
import type { Localized, LocalizedView, Workspace } from "../app/workbench.js";
import {
  PreferencesContext,
  shouldSend,
} from "../features/preferences/runtime.js";
import { AnswerFiles } from "../features/studio/OpenSource.js";
import { MessageContent } from "./MessageContent.js";
import { StopButton } from "./StopButton.js";
import { Icon } from "./Icon.js";
import { ApprovalStack } from "./ApprovalCard.js";
import { Transcript } from "./Transcript.js";
import { conversationTimeline } from "../features/conversation/timeline.js";
import type {
  ConversationTimelineDetailRow,
  ConversationTimelineRow,
} from "../features/conversation/timeline.js";
import { TurnIdentity } from "../features/conversation/TurnIdentity.js";
import { ConversationTurnWork } from "../features/conversation/ConversationTurnWork.js";
import { turnLiveActivity } from "../features/conversation/turn-live-activity.js";
import { ConversationMetrics } from "../features/conversation/ConversationMetrics.js";
import { ConversationWorkGroup } from "../features/conversation/ConversationWorkGroup.js";
import { visibleUserInput } from "../features/conversation/user-input-projection.js";
import { UserInputComposerCard } from "../features/conversation/UserInputComposerCard.js";
import {
  answerSummaries,
  type AnswerSummary,
} from "../features/conversation/answer-summary.js";
import { TurnChanges } from "../features/composer/TurnChanges.js";
import { AnswerMeta } from "../features/conversation/AnswerMeta.js";
import { TaskStrip, type OpenAgent } from "./TaskStrip.js";
type CommandProps = {
  actions?: DeskControl;
  outbox?: OutboxControl;
  materials?: MaterialsControl;
  chatPermission?: import("../features/workbench/use-chat-permission.js").ChatPermissionControl;
  onOpenAgent?: OpenAgent;
  commandDialog?: React.RefObject<ModalHandle | null>;
  onCommandPanel?: (panel: import("../app/workbench.js").WorkPanel) => void;
};
type Props = LocalizedView &
  CommandProps & {
    onExecutorChange?: () => void;
    canCompact?: boolean;
    policy?: AgentPolicy;
    main?: string;
    profile?: AgentProfile;
    exportReport?: (runId: string) => Promise<string>;
    onTreeStep?: (
      step: import("../features/worktrees/step-proposal.js").StepProposal,
    ) => void;
    reviewPlan: ReviewAction;
    conversation: ConversationUiState;
    workspace?: Workspace;
    runnerReady: boolean;
    replaying: boolean;
    busy: boolean;
    canStop: boolean;
    draft: string;
    setDraft: (value: string) => void;
    retryTurn?: (turnId: string) => Promise<void>;
    sendTurn: (
      text: string,
      selection?: ModelSelection,
      executor?: string,
      secondExecutor?: string,
    ) => Promise<void>;
    providers?: ProviderSettings;
    onManageProviders?: () => void;
    onBrowseModels?: () => void;
    onSetup?: () => void;
    progressFailed?: boolean;
    routingError?: import("../i18n/index.js").TranslationKey;
    models: ModelOption[];
    threadModel?: ModelSelection;
    runtimeStatus?: import("@corax/protocol").SessionRuntimeStatus;
    modelSelection?: ModelSelection;
    setModelSelection: (selection: ModelSelection | undefined) => void;
    stopTurn: () => Promise<void>;
    respondToApproval: (
      approvalId: string,
      decision: ApprovalDecision,
    ) => Promise<void>;
    respondToUserInput: (
      inputId: string,
      answers: UserInputAnswers,
    ) => Promise<CoraxCommandResultEnvelope>;
    onLoadOlder?: () => Promise<void>;
    onWorkspace: () => void;
    onStartUnassociated?: () => void;
    unassociated?: boolean;
    onContext: () => void;
    onPrompts: () => void;
    promptsOpen: boolean;
    onClearSearch: () => void;
    searchQuery: string;
    searchOpen: boolean;
    onSearchChange: (value: string) => void;
    promptDisabled: boolean;
  };

export function ConversationView({
  actions,
  outbox,
  materials,
  chatPermission,
  commandDialog,
  onCommandPanel,
  onOpenAgent,
  onExecutorChange,
  canCompact,
  main,
  policy,
  profile,
  exportReport,
  reviewPlan,
  onTreeStep,
  t,
  language,
  conversation,
  workspace,
  runnerReady,
  replaying,
  busy,
  canStop,
  draft,
  setDraft,
  retryTurn,
  sendTurn,
  providers,
  onManageProviders,
  onBrowseModels,
  onSetup,
  progressFailed,
  routingError,
  models,
  threadModel,
  runtimeStatus,
  modelSelection,
  setModelSelection,
  stopTurn,
  respondToApproval,
  respondToUserInput,
  onLoadOlder = async () => undefined,
  onWorkspace,
  onStartUnassociated = () => undefined,
  unassociated = false,
  onContext,
  onPrompts,
  promptsOpen,
  onClearSearch,
  searchQuery,
  searchOpen,
  onSearchChange,
  promptDisabled,
}: Props): ReactElement {
  const observationsReady = runnerReady && !replaying;
  const details = useTurnDetails(conversation, observationsReady);
  const desk = useDesk();
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const returnDraft = useReturnDraft(
    {
      workspace,
      sessionId: conversation.sessionId,
      revisionId: conversation.plans?.at(-1)?.revision.revisionId,
      main,
      draft,
      runnerReady,
    },
    composerRef,
    setDraft,
  );
  const submit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const executor = data.get("executor");
    const second = data.get("secondExecutor");
    void sendTurn(
      draft,
      undefined,
      typeof executor === "string" ? executor : undefined,
      typeof second === "string" && second ? second : undefined,
    );
  };
  const empty = conversation.messages.length === 0;
  const query = searchQuery.trim();
  const normalizedQuery = query.toLocaleLowerCase(language);
  const { summaries, withoutAnswer, requests } = answerSummaries(conversation);
  const visibleMessages = query
    ? conversation.messages.filter((message) =>
        message.text.toLocaleLowerCase(language).includes(normalizedQuery),
      )
    : conversation.messages;
  const transcriptRows = conversationTimeline(
    visibleMessages,
    query ? [] : conversation.activities,
    query ? [] : conversation.progress,
    conversation.turnTimings,
    !query,
    !!query,
  );
  const renderDetailRow = (row: ConversationTimelineDetailRow): ReactElement =>
    row.kind === "activityGroup" ? (
      <ConversationWorkGroup
        key={row.key}
        activities={row.activities}
        density={desk?.state.density ?? "standard"}
        t={t}
        language={language}
      />
    ) : (
      <div
        className="conversation-progress"
        key={row.key}
        role="note"
        aria-label={t("agentProgress")}
      >
        <Icon name="brain" size={15} />
        <div className="conversation-progress-text message-content">
          <MessageContent
            text={row.progress.text}
            query=""
            markdown
            renderDiagrams={false}
            t={t}
          />
        </div>
      </div>
    );
  const renderTimelineRow = (row: ConversationTimelineRow): ReactElement => {
    if (row.kind === "turnWork") {
      return (
        <div key={row.key} className="turn-heading">
          <TurnIdentity
            instances={conversation.instances}
            turn={row.timing.turnId}
          />
          <ConversationTurnWork
            timing={row.timing}
            original={
              row.timing.requestMessageId
                ? requests.get(row.timing.requestMessageId)
                : undefined
            }
            retryTurn={
              observationsReady &&
              !busy &&
              conversation.turnStatus === "failed" &&
              !conversation.historyReadOnly &&
              !planLocksComposer(
                conversation.plans?.at(-1),
                conversation.workflows,
                conversation.workflowIssues,
                conversation.facts,
              ) &&
              conversation.turnTimings.at(-1) === row.timing &&
              row.timing.retry &&
              row.timing.requestMessageId === row.timing.retry.messageId &&
              requests.has(row.timing.retry.messageId)
                ? retryTurn
                : undefined
            }
            live={turnLiveActivity(row.timing, row.details, conversation)}
            t={t}
            language={language}
          />
          {withoutAnswer.has(row.timing.turnId) && (
            <AnswerMeta
              summary={withoutAnswer.get(row.timing.turnId)!}
              t={t}
              language={language}
            />
          )}
        </div>
      );
    }
    if (row.kind !== "message") return renderDetailRow(row);
    return (
      <MessageBlock
        key={row.key}
        message={row.message}
        run={query ? undefined : details.get(row.message.id)}
        t={t}
        language={language}
        query={query}
        observationsReady={observationsReady}
        summary={summaries.get(transcriptKey(row.message))}
        busy={busy}
        runnerReady={runnerReady}
        draft={draft}
        setDraft={setDraft}
        actions={actions}
        materials={observationsReady ? materials : undefined}
        focusComposer={() => composerRef.current?.focus()}
      />
    );
  };
  const composer = (
    <Composer
      actions={actions}
      outbox={outbox}
      materials={materials}
      commandDialog={commandDialog}
      onCommandPanel={onCommandPanel}
      onOpenAgent={onOpenAgent}
      chatPermission={chatPermission}
      onExecutorChange={onExecutorChange}
      canCompact={canCompact}
      main={main}
      policy={policy}
      profile={profile}
      t={t}
      draft={draft}
      setDraft={setDraft}
      submit={submit}
      runnerReady={runnerReady}
      busy={busy}
      canStop={canStop}
      stopTurn={stopTurn}
      providers={providers}
      onManageProviders={onManageProviders}
      onBrowseModels={onBrowseModels}
      routingError={routingError}
      models={models}
      threadModel={threadModel}
      runtimeStatus={runtimeStatus}
      modelSelection={modelSelection}
      setModelSelection={setModelSelection}
      onWorkspace={onWorkspace}
      onContext={onContext}
      onPrompts={onPrompts}
      promptsOpen={promptsOpen}
      promptDisabled={promptDisabled}
      contextUsageVisible={!query}
      metricsReady={observationsReady}
      language={language}
      workspace={workspace}
      respondToUserInput={respondToUserInput}
      ref={composerRef}
      conversation={conversation}
    />
  );
  const approvalStack = (
    <ApprovalStack
      conversation={conversation}
      runnerReady={runnerReady}
      t={t}
      language={language}
      profile={profile}
      onDecision={respondToApproval}
    />
  );
  return (
    <div className="conversation-pane">
      {searchOpen && (
        <div className="conversation-search">
          <Icon name="search" size={15} />
          <Input
            autoFocus
            value={searchQuery}
            onChange={(event) => onSearchChange(event.target.value)}
            placeholder={t("searchPlaceholder")}
            aria-label={t("searchPlaceholder")}
          />
          <span aria-live="polite">
            {t("matchCount").replace("{count}", String(visibleMessages.length))}
          </span>
          <Button type="button" onClick={onClearSearch} aria-label={t("close")}>
            <Icon name="close" size={15} />
          </Button>
        </div>
      )}
      {empty && !query ? (
        <div className="empty-stage">
          <EmptyConversation
            t={t}
            workspace={unassociated ? undefined : workspace}
            onWorkspace={onWorkspace}
            onStartUnassociated={onStartUnassociated}
            unassociated={unassociated}
            prompt={
              <ConnectionPrompt
                t={t}
                onSetup={onSetup}
                providers={providers}
                failed={progressFailed}
                busy={busy}
                workspace={!!workspace}
              />
            }
            busy={busy}
          />
          {approvalStack}
          {composer}
        </div>
      ) : (
        <>
          <Transcript
            key={desk?.scope ?? conversation.sessionId}
            t={t}
            filter={query}
            canLoadOlder={
              conversation.transcriptBeforeSeq !== undefined &&
              !conversation.transcriptComplete
            }
            pageRevision={conversation.transcriptPageCount}
            onLoadOlder={onLoadOlder}
          >
            {query && transcriptRows.length === 0 ? (
              <div className="no-search-results">
                <Icon name="search" size={20} />
                <p>{t("noMatches")}</p>
              </div>
            ) : (
              <div className="message-column">
                {transcriptRows.map(renderTimelineRow)}
                {!query &&
                  conversation.plans?.map((view) => (
                    <PlanReview
                      onTreeStep={onTreeStep}
                      onReturn={returnDraft}
                      key={view.revision.revisionId}
                      t={t}
                      view={view}
                      plans={conversation.plans}
                      disabled={
                        busy ||
                        !runnerReady ||
                        !!conversation.invalidPlan ||
                        view !== conversation.plans?.at(-1)
                      }
                      {...revisionEvidence(conversation, view)}
                      exportReport={exportReport}
                      onReview={reviewPlan}
                    />
                  ))}
                {conversation.invalidPlan && (
                  <p role="alert">{t("invalidPlan")}</p>
                )}
              </div>
            )}
            {approvalStack}
          </Transcript>
          {composer}
        </>
      )}
    </div>
  );
}

function MessageBlock({
  actions,
  materials,
  message,
  run,
  t,
  language,
  query,
  observationsReady,
  summary,
  busy,
  runnerReady,
  draft,
  setDraft,
  focusComposer,
}: LocalizedView & {
  materials?: MaterialsControl;
  actions?: DeskControl;
  message: ConversationMessage;
  run?: Parameters<typeof TurnDetails>[0]["run"];
  query: string;
  observationsReady: boolean;
  summary?: AnswerSummary;
  busy: boolean;
  runnerReady: boolean;
  draft: string;
  setDraft: (value: string) => void;
  focusComposer: () => void;
}): ReactElement {
  const key = transcriptKey(message);
  const saved =
    message.role === "user"
      ? actions?.snapshot?.references.find((x) => x.id === message.id)?.items
      : undefined;
  const fork =
    actions &&
    summary &&
    !busy &&
    runnerReady &&
    message.firstSeq &&
    !message.streaming &&
    !message.incomplete &&
    !message.delivery &&
    !message.compaction
      ? actions.fork
      : undefined;
  const older =
    message.role === "user" &&
    !saved &&
    actions?.snapshot?.older?.includes(message.id);
  const canEdit =
    !older &&
    message.role === "user" &&
    !busy &&
    runnerReady &&
    !draft &&
    !materials?.items.length;
  const onEdit = canEdit
    ? () => {
        if (saved) materials?.add(saved);
        setDraft(message.text);
        focusComposer();
      }
    : undefined;
  return (
    <article
      className={`message message-block message-${message.role}`}
      data-message-id={message.imported ? key : message.id}
      data-source-id={message.id}
      data-message-seq={message.firstSeq}
      tabIndex={-1}
    >
      <div className="message-label">
        <span className="sr-only">
          {message.role === "user"
            ? t("you")
            : message.role === "assistant"
              ? t("assistantReply")
              : t("corax")}
        </span>
        {message.imported && (
          <span className="message-origin">{t("importedMessage")}</span>
        )}
        {message.incomplete && (
          <span className="message-incomplete" role="status">
            {t(message.incomplete)}
          </span>
        )}
        {message.delivery && (
          <span className="message-delivery">
            {t(message.delivery === "failed" ? "sendFailed" : "sendUnknown")}
          </span>
        )}
        {message.compaction && (
          <span className="compact-status" role="status">
            {t(message.compaction.label)}
          </span>
        )}
      </div>
      {older && (
        <Button
          type="button"
          onClick={() => void actions?.loadReferences(message.id)}
        >
          {t("deskLoadRefs")}
        </Button>
      )}
      {saved && <SentMaterials t={t} items={saved} add={materials?.add} />}
      {run && (
        <TurnDetails
          run={run}
          t={t}
          language={language}
          connected={observationsReady}
        />
      )}
      <div
        className="message-body message-content"
        aria-live={message.streaming ? "polite" : undefined}
      >
        <MessageContent
          text={message.text}
          query={query}
          markdown={message.role === "assistant"}
          streaming={message.streaming}
          t={t}
        />
        {!message.text && (
          <span className="cursor-block" aria-label={t("working")} />
        )}
      </div>
      {message.text && !message.streaming && (summary || onEdit) && (
        <div
          className="message-footer"
          data-final-output={
            summary && message.role === "assistant" ? "true" : undefined
          }
        >
          <MessageActions
            t={t}
            text={summary?.text ?? message.text}
            copyable={!!summary}
            extra={
              summary &&
              !message.compaction &&
              !message.delivery &&
              !message.incomplete && (
                <SavedActions
                  tools={actions?.tools}
                  text={summary.text}
                  t={t}
                  bookmark={actions?.bookmarks?.action(message)}
                  answer={
                    message.role === "assistant" &&
                    (message.imported ||
                      summary.timing?.outcome === "completed")
                      ? summary.text
                      : undefined
                  }
                  edit={
                    fork &&
                    message.role === "user" &&
                    !message.imported &&
                    !message.text.trimStart().startsWith("/")
                      ? () => void fork(message, "edit")
                      : undefined
                  }
                />
              )
            }
            onFork={fork ? () => void fork(message, "branch") : undefined}
            onAnswer={
              fork &&
              message.role === "assistant" &&
              !message.imported &&
              summary?.timing?.outcome === "completed"
                ? () => void fork(message, "answer")
                : undefined
            }
            onQuote={
              materials &&
              summary &&
              !message.delivery &&
              !message.incomplete &&
              !message.compaction
                ? () => {
                    materials.add([
                      {
                        version: 1,
                        kind: "message",
                        label: t(
                          message.role === "user" ? "you" : "assistantReply",
                        ),
                        text: summary.text,
                      },
                    ]);
                    focusComposer();
                  }
                : undefined
            }
            onEdit={onEdit}
          />
          {summary?.timing && (
            <AnswerMeta t={t} language={language} summary={summary} />
          )}
        </div>
      )}
      {actions?.reviewGroup &&
        message.role === "assistant" &&
        !message.streaming &&
        !message.imported &&
        summary?.timing?.outcome && (
          <TurnChanges
            key={summary.timing.turnId}
            actions={actions}
            group={actions.reviewGroup}
            turn={summary.timing.turnId}
            t={t}
          />
        )}
      {message.role === "assistant" && summary && !message.streaming && (
        <AnswerFiles t={t} text={summary.text} />
      )}
    </article>
  );
}

function EmptyConversation({
  prompt,
  t,
  workspace,
  onWorkspace,
  onStartUnassociated,
  unassociated,
  busy,
}: Localized & {
  workspace?: Workspace;
  prompt: ReactElement;
  onWorkspace: () => void;
  onStartUnassociated: () => void;
  unassociated: boolean;
  busy: boolean;
}): ReactElement {
  return (
    <div className="empty-conversation empty-state">
      <h1>
        {workspace ? (
          <>
            {t("heroBefore")}
            <Button
              type="button"
              className="workspace-inline-name"
              disabled={busy}
              title={workspace.path}
              onClick={onWorkspace}
            >
              {workspace.name}
            </Button>
            {t("heroAfter")}
          </>
        ) : (
          t(unassociated ? "unassociatedConversation" : "startingPrompt")
        )}
      </h1>
      {prompt}
      <Button
        type="button"
        className="empty-project"
        disabled={busy}
        onClick={onWorkspace}
      >
        {t(
          workspace
            ? "changeFolder"
            : unassociated
              ? "addProject"
              : "projectPrompt",
        )}
      </Button>
      {!workspace && !unassociated && (
        <Button
          type="button"
          className="empty-project empty-unassociated"
          disabled={busy}
          onClick={onStartUnassociated}
        >
          {t("startWithoutProject")}
        </Button>
      )}
    </div>
  );
}

type ComposerProps = LocalizedView &
  CommandProps & {
    onExecutorChange?: () => void;
    canCompact?: boolean;
    policy?: AgentPolicy;
    main?: string;
    profile?: AgentProfile;
    draft: string;
    setDraft: (value: string) => void;
    submit: (event: FormEvent<HTMLFormElement>) => void;
    providers?: ProviderSettings;
    onManageProviders?: () => void;
    onBrowseModels?: () => void;
    routingError?: import("../i18n/index.js").TranslationKey;
    models: ModelOption[];
    threadModel?: ModelSelection;
    runtimeStatus?: import("@corax/protocol").SessionRuntimeStatus;
    modelSelection?: ModelSelection;
    setModelSelection: (selection: ModelSelection | undefined) => void;
    runnerReady: boolean;
    busy: boolean;
    canStop: boolean;
    stopTurn: () => Promise<void>;
    onWorkspace: () => void;
    onContext: () => void;
    onPrompts: () => void;
    promptsOpen: boolean;
    conversation: ConversationUiState;
    workspace?: Workspace;
    promptDisabled: boolean;
    contextUsageVisible: boolean;
    metricsReady: boolean;
    respondToUserInput: (
      inputId: string,
      answers: UserInputAnswers,
    ) => Promise<CoraxCommandResultEnvelope>;
  };
const Composer = forwardRef<HTMLTextAreaElement, ComposerProps>(
  function Composer(
    {
      actions,
      outbox,
      materials,
      chatPermission,
      commandDialog,
      onCommandPanel,
      onOpenAgent,
      onExecutorChange,
      canCompact,
      t,
      language,
      draft,
      setDraft,
      submit,
      main,
      policy,
      profile,
      providers,
      onManageProviders,
      onBrowseModels,
      routingError,
      models,
      threadModel,
      runtimeStatus,
      modelSelection,
      setModelSelection,
      runnerReady,
      busy,
      canStop,
      stopTurn,
      onWorkspace,
      onContext,
      onPrompts,
      promptsOpen,
      conversation,
      promptDisabled,
      workspace,
      respondToUserInput,
      contextUsageVisible,
      metricsReady,
    },
    ref,
  ): ReactElement {
    const {
      general: { sendShortcut },
    } = useContext(PreferencesContext);
    const localDialog = useRef<ModalHandle>(null);
    const commands = commandDialog ?? localDialog;
    const stopKey = JSON.stringify([
      workspace?.path,
      conversation.sessionId,
      conversation.threadId,
      conversation.turnId,
      conversation.activeRun?.runId,
      conversation.activeRun?.revisionId,
      conversation.activeRun?.hash,
      runnerReady,
      canStop,
    ]);
    const displayed = modelSelection ?? threadModel;
    const selectedModel = models.find((model) => model.id === displayed?.id);
    const userInput = visibleUserInput(conversation);
    const userInputDisabled =
      !runnerReady ||
      conversation.historyReadOnly ||
      conversation.turnStatus !== "running" ||
      userInput?.turnId !== conversation.turnId;
    const task = nativePlanTask(draft);
    const inPlan = task !== undefined;
    const {
      route,
      ordinaryNative,
      textOnly,
      missing,
      unsupported,
      restricted,
      blocked: agentBlocked,
      input,
      invalid,
      candidate,
    } = composerAgent(
      draft,
      main,
      supports(profile, "plan"),
      providers,
      policy,
      canCompact,
      !!workspace,
    );
    const planLocked = planLocksComposer(
      conversation.plans?.at(-1),
      conversation.workflows,
      conversation.workflowIssues,
      conversation.facts,
    );
    const imageBlocked =
      !!materials?.items.some((i) => i.kind === "image") &&
      (main !== "codex" ||
        profile?.runtimeVersion !== "0.177.4" ||
        !(selectedModel ?? models.find((m) => m.isDefault))?.images);
    const showReferences =
      !!actions && !!materials && runnerReady && mention(draft) !== undefined;
    const unsupportedMaterials =
      !!materials?.items.length &&
      (restricted ||
        route !== "native" ||
        input.intent !== "native" ||
        draft.trimStart().startsWith("/"));
    const blocked =
      agentBlocked ||
      planLocked ||
      materials?.blocked ||
      unsupportedMaterials ||
      imageBlocked ||
      showReferences;
    const suggestions = composerCommands(draft, main, providers, canCompact);
    const menuQuery = onCommandPanel ? suggestions.query : undefined;
    const menu = !!onCommandPanel && suggestions.prefix;
    const { enabled: planning, target, intent } = input;
    const routing = planning && !invalid ? providers : undefined;
    const { unavailable: invalidModel, picker } = composerBinding({
      conversation,
      providers,
      models,
      main,
      threadModel,
      choice: modelSelection,
      text: draft,
    });
    const remote = missing
      ? t(
          providers
            ? "executorMissing"
            : routingError
              ? "providerReview"
              : "providerLoading",
        )
      : textOnly && main && providers
        ? modelName(providers, main)
        : undefined;
    return (
      <div className="composer-dock">
        {actions && <DeskExtras api={actions} t={t} busy={busy} />}
        {outbox && <Outbox t={t} queue={outbox} />}
        <TaskStrip
          t={t}
          instances={conversation.instances}
          connected={metricsReady}
          onOpen={onOpenAgent}
          plans={conversation.plans}
        />
        <RuntimeStatus t={t} status={runtimeStatus} />
        {onCommandPanel && (
          <CoraxCommands
            key={stopKey}
            runStop={conversation.runStop}
            t={t}
            dialog={commands}
            native={suggestions.native}
            draftMenuQuery={menuQuery}
            draft={draft}
            openPanel={onCommandPanel}
            busy={busy || planLocked}
            ready={runnerReady}
            canStop={canStop}
            stopTurn={stopTurn}
            status={conversation.turnStatus}
            textOnly={textOnly}
            write={(value) => {
              setDraft(value);
              if (ref && typeof ref !== "function") ref.current?.focus();
            }}
          />
        )}
        <Form
          noValidate={false}
          onDragOver={(e) => {
            if (e.dataTransfer.types.includes("Files")) e.preventDefault();
          }}
          onDrop={(e) => {
            if (!e.dataTransfer.types.includes("Files")) return;
            e.preventDefault();
            if (runnerReady && materials)
              void materials.files(Array.from(e.dataTransfer.files));
          }}
          className={`composer-surface ${busy ? "is-busy" : ""}`}
          onSubmit={(event) => {
            if (busy) {
              event.preventDefault();
              if (!blocked && !menu && !invalidModel) outbox?.enqueue();
              return;
            }
            if (!menu && route !== "stop" && !blocked) return submit(event);
            event.preventDefault();
          }}
        >
          {conversation.runStop && (
            <div
              className="composer-routing"
              data-testid="composer-routing"
              data-routing-state="run-stop"
              role="status"
            >
              {t(`runStop_${conversation.runStop}`)}
            </div>
          )}
          {planLocked && (
            <div className="composer-routing" role="status">
              {t("planComposerLocked")}
            </div>
          )}
          {invalidModel && (
            <div
              className="composer-routing"
              data-testid="composer-routing"
              data-routing-state="model-unavailable"
              role="alert"
            >
              {t("modelChoiceUnavailable")}
              {modelSelection && picker.canFollow && (
                <Button
                  type="button"
                  onClick={() => setModelSelection(undefined)}
                >
                  {t(picker.followLabel)}
                </Button>
              )}
            </div>
          )}
          {(menu || route === "stop") && (
            <div
              className="composer-routing"
              data-testid="composer-routing"
              data-routing-state={menu ? "command-open" : "command-idle"}
              role="status"
            >
              {t(menu ? "commandOpen" : "commandIdle")}
            </div>
          )}
          {!menu && (invalid || intent === "unknown") && (
            <div
              className="composer-routing"
              data-testid="composer-routing"
              data-routing-state="invalid"
              role="status"
            >
              {t(
                invalid
                  ? target === "invalid"
                    ? "invalidAddress"
                    : "invalidCorax"
                  : "policyPending",
              )}
            </div>
          )}
          {remoteAgent(main) === "antigravity" && !unsupported && (
            <div className="composer-routing" role="status">
              {t("antigravityScope")}
            </div>
          )}
          {(inPlan || unsupported || route === "compact") && (
            <div
              className="composer-routing"
              data-testid="composer-routing"
              data-routing-state={
                route === "compact"
                  ? "compact"
                  : inPlan
                    ? "plan"
                    : "unsupported"
              }
              role="status"
            >
              {t(
                route === "compact" && !textOnly && supports(profile, "compact")
                  ? unsupported
                    ? "compactUnavailable"
                    : "compactHint"
                  : unsupported
                    ? restricted
                      ? "projectChatScope"
                      : "commandUnsupported"
                    : "nativePlanHint",
              )}
            </div>
          )}
          {!menu &&
            route !== "stop" &&
            (missing || (planning && !providers)) &&
            !unsupported &&
            !invalid && (
              <div
                className="composer-routing"
                data-testid="composer-routing"
                data-routing-state={missing ? "missing" : "provider"}
                role="status"
              >
                {missing
                  ? remote
                  : t(routingError ? "providerReview" : "providerLoading")}
              </div>
            )}
          {routing && !missing && !picker.unassigned && (
            <ComposerRouting
              onExecutorChange={onExecutorChange}
              key={`${conversation.sessionId}:${main}:${candidate}:${conversation.messages.length}`}
              t={t}
              draft={draft}
              input={input}
              policy={policy}
              mainLabel={
                remote ??
                selectedModel?.name ??
                displayed?.id ??
                t("codexModel")
              }
              providers={routing}
              candidate={candidate}
            />
          )}
          {userInput && (
            <UserInputComposerCard
              key={userInput.inputId}
              request={userInput}
              disabled={userInputDisabled}
              t={t}
              respond={respondToUserInput}
            />
          )}
          {showReferences && (
            <ReferenceMenu
              key={conversation.sessionId}
              api={actions}
              conversation={conversation}
              draft={draft}
              setDraft={setDraft}
              materials={materials}
              t={t}
              focus={() => {
                if (ref && typeof ref !== "function") ref.current?.focus();
              }}
            />
          )}
          {imageBlocked && (
            <div role="alert" className="composer-routing">
              {t("deskImages")}
            </div>
          )}
          {materials && (
            <Materials
              t={t}
              control={materials}
              unsupported={unsupportedMaterials}
            />
          )}
          <Field.Root render={<div style={{ display: "contents" }} />}>
            <Field.Control
              render={
                <textarea
                  ref={ref}
                  value={draft}
                  readOnly={planLocked}
                  onPaste={(e) => {
                    if (
                      !planLocked &&
                      e.clipboardData.files.length &&
                      materials
                    ) {
                      e.preventDefault();
                      void materials.files(Array.from(e.clipboardData.files));
                    }
                  }}
                  onChange={(event) => setDraft(event.target.value)}
                  onKeyDown={(event) => {
                    if (showReferences && event.key === "Escape") {
                      event.preventDefault();
                      setDraft(draft.slice(0, draft.lastIndexOf("@")));
                      return;
                    }
                    if (showReferences && event.key === "ArrowDown") {
                      event.preventDefault();
                      event.currentTarget.form
                        ?.querySelector<HTMLButtonElement>(
                          ".reference-menu button",
                        )
                        ?.focus();
                      return;
                    }
                    if (
                      menu &&
                      (event.key === "ArrowDown" || event.key === "ArrowUp")
                    ) {
                      const options = Array.from(
                        document.querySelectorAll<HTMLButtonElement>(
                          ".corax-commands .command-option:not(:disabled)",
                        ),
                      );
                      const option =
                        event.key === "ArrowDown" ? options[0] : options.at(-1);
                      if (option) {
                        event.preventDefault();
                        option.focus();
                        return;
                      }
                    }
                    if (shouldSend(event.nativeEvent, sendShortcut)) {
                      event.preventDefault();
                      event.currentTarget.form
                        ?.querySelector<HTMLButtonElement>(
                          'button[type="submit"]:enabled',
                        )
                        ?.click();
                    }
                  }}
                  placeholder={
                    conversation.historyReadOnly
                      ? t("historyInputDisabled")
                      : runnerReady
                        ? t(
                            busy
                              ? outbox?.available
                                ? "queueDraft"
                                : "runningDraft"
                              : textOnly && !chatPermission
                                ? "textPlaceholder"
                                : "messagePlaceholderReady",
                          )
                        : t(
                            workspace
                              ? "messagePlaceholderConnecting"
                              : "chatEntryHint",
                          )
                  }
                  disabled={!runnerReady || (!!busy && !conversation.sessionId)}
                  aria-label={t(
                    picker.unassigned
                      ? "messageUnassigned"
                      : textOnly && !chatPermission
                        ? "messageTextAgent"
                        : "messageCodex",
                  )}
                  rows={1}
                />
              }
            />
          </Field.Root>
          <div className="composer-footer">
            <div className="composer-leading">
              {materials &&
                runnerReady &&
                (!busy || conversation.sessionId) && (
                  <AttachFiles control={materials} t={t} />
                )}
              <Button
                className="composer-icon-button"
                type="button"
                onClick={onPrompts}
                onContextMenu={(e) => {
                  if (onCommandPanel && !promptsOpen) {
                    e.preventDefault();
                    commands.current?.showModal();
                  }
                }}
                disabled={promptDisabled}
                aria-label={t("prompts")}
                title={t("prompts")}
                aria-expanded={promptsOpen}
                aria-controls="quick-prompts"
              >
                <Icon name="plus" size={17} />
              </Button>
              <Button
                className="composer-context icon-button"
                type="button"
                onClick={onContext}
                title={t("showContext")}
                aria-label={t("showContext")}
              >
                <Icon name="layers" size={16} />
              </Button>
              {!picker.unassigned && (
                <ComposerPermissions
                  key={`${main}:${conversation.sessionId}:${profile?.instanceId}`}
                  control={chatPermission}
                  disabled={
                    busy ||
                    planLocked ||
                    !metricsReady ||
                    !!conversation.historyReadOnly
                  }
                  t={t}
                  textOnly={textOnly}
                  ordinaryNative={ordinaryNative}
                  profile={profile}
                />
              )}
            </div>
            <div className="composer-trailing">
              <ComposerModel
                key={`${conversation.sessionId}:${main}`}
                t={t}
                models={models}
                providers={providers}
                onManageProviders={onManageProviders}
                onBrowseModels={onBrowseModels}
                {...picker}
                choose={setModelSelection}
                disabled={
                  !runnerReady ||
                  (busy && conversation.turnStatus !== "running") ||
                  planLocked
                }
              />
              {actions?.steer && !blocked && (
                <SteerButton t={t} run={actions.steer} />
              )}
              {busy && outbox?.available && !!draft.trim() && (
                <Button
                  className="composer-icon-button"
                  type="submit"
                  title={t("queueAdd")}
                  aria-label={t("queueAdd")}
                  disabled={
                    !outbox.canQueue || blocked || !!invalidModel || menu
                  }
                >
                  <Icon name="clock" size={16} />
                </Button>
              )}
              {busy ? (
                <StopButton
                  key={stopKey}
                  runStop={conversation.runStop}
                  t={t}
                  canStop={canStop}
                  stopTurn={stopTurn}
                  status={conversation.turnStatus}
                  textOnly={textOnly}
                />
              ) : (
                <Button
                  className="composer-send send-button"
                  type="submit"
                  aria-label={t(menu ? "commandOpen" : "send")}
                  title={
                    menu
                      ? t("commandOpen")
                      : sendShortcut === "enter"
                        ? t("composerHint")
                        : t("composerHintModEnter")
                  }
                  disabled={
                    !runnerReady ||
                    !draft.trim() ||
                    menu ||
                    route === "stop" ||
                    blocked ||
                    (!!invalidModel &&
                      ["native", "plan", "orchestrate"].includes(route)) ||
                    (inPlan && !task)
                  }
                >
                  <Icon name="up" size={20} />
                </Button>
              )}
            </div>
          </div>
        </Form>
        <div className="composer-context-bar">
          <Button
            type="button"
            className="checkout-button"
            title={workspace?.path ?? t("chooseWorkspace")}
            onClick={onWorkspace}
            disabled={busy}
          >
            <Icon name="folder" size={14} />
            <span>{t(workspace ? "localCheckout" : "chooseFolder")}</span>
            <Icon name="chevron" size={12} />
          </Button>
          {contextUsageVisible && (
            <ConversationMetrics
              conversation={conversation}
              providers={providers}
              ready={metricsReady}
              t={t}
              language={language}
            />
          )}
          {workspace && actions && runnerReady && (
            <Button
              className="checkout-button"
              type="button"
              onClick={() => actions.review()}
              title={t(
                conversation.sessionId ? "deskReview" : "deskChooseTree",
              )}
              aria-label={t(
                conversation.sessionId ? "deskReview" : "deskChooseTree",
              )}
            >
              <Icon
                name={conversation.sessionId ? "changes" : "branch"}
                size={15}
              />
              {t(conversation.sessionId ? "deskReview" : "deskChooseTree")}
            </Button>
          )}
          {workspace && (
            <span className="workspace-branch" title={workspace?.path}>
              <Icon name="branch" size={14} />
              <span>{workspace.gitBranch ?? t("branchUnknown")}</span>
            </span>
          )}
        </div>
      </div>
    );
  },
);
