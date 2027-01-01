import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from "react";
import {
  remoteAgent,
  allowsHandoffTool,
  modelConnection,
  type AgentPolicy,
  type ModelOption,
  type ModelSelection,
  type ProviderSettings,
} from "@corax/protocol";
import type { CoraxRunnerClient } from "../../runner/client.js";
import type { ConversationUiState } from "../../app/conversation-state.js";
import { localSend } from "../conversation/imported-messages.js";

import { HandoffDecision, type Review } from "./handoff-decision.js";
import { newConversationModel } from "./model-selection.js";
import { useDefaultRecipient } from "./use-default-recipient.js";
import { useDraftChoice } from "./draft-binding.js";
import {
  composerSelection,
  nativeRecipient,
  type HandoffRecipient,
} from "./composer-models.js";
export function useMainAgent(
  runner: CoraxRunnerClient,
  conversation: ConversationUiState,
  setDraft: Dispatch<SetStateAction<string>>,
  scope: string,
  draft: string,
  ready: boolean,
  {
    models,
    setModelSelection,
    modelSelection: draftModel,
    threadModel,
    policy,
    providers,
    providerBusy,
    busy,
  }: {
    models: ModelOption[];
    setModelSelection: (value?: ModelSelection) => void;
    modelSelection?: ModelSelection;
    threadModel?: ModelSelection;
    policy?: AgentPolicy;
    providers?: ProviderSettings;
    providerBusy: boolean;
    busy: boolean;
  },
) {
  const {
    value: choice,
    choose,
    clear,
  } = useDraftChoice<{
    target: string;
    messageId?: string;
    initial?: true;
  }>(scope);
  const { value: previous, choose: rememberReturn } =
    useDraftChoice<HandoffRecipient>(scope);
  const [review, setReview] = useState<{
    owner: HandoffDecision;
    value: Review;
    native?: ModelSelection;
  }>();
  const [rejectedId, rejectSend] = useState<string>();
  const pending = useRef<
    | {
        scope: string;
        messageId: string;
        text: string;
        recipient: HandoffRecipient;
        initial: boolean;
        unchanged: () => boolean;
        refilled?: true;
      }
    | undefined
  >(undefined);
  const bound = conversation.main ?? "codex";
  const recipient = useDefaultRecipient({
    scope,
    draft,
    providers,
    providerBusy,
    choice: choice?.target,
    nativeModel: !!draftModel,
    existing: !!conversation.sessionId,
    creating: busy,
  });
  const initial = !conversation.sessionId || !!choice?.initial;
  const selected =
    choice?.target ?? (conversation.sessionId ? bound : recipient.main);
  const modelSelection =
    draftModel ??
    newConversationModel(recipient, models, conversation.sessionId);
  const { selection } = composerSelection({
    models,
    main: selected,
    continuation: conversation.continuation,
    threadModel,
    choice: modelSelection,
    text: draft,
  });
  const returned =
    ready && draft && !choice && previous?.target !== bound
      ? previous
      : undefined;
  useLayoutEffect(() => {
    if (previous && !returned) rememberReturn();
  }, [previous, rememberReturn, returned]);
  // Editing while the preview loads retires its decision, even on A → B → A.
  const owner = useMemo(
    () => new HandoffDecision(),
    [
      scope,
      bound,
      selected,
      ready,
      draft,
      models,
      draftModel,
      selection?.id,
      selection?.effort,
      selection?.serviceTier,
      policy,
      providers,
      providerBusy,
      busy,
      conversation.historyReadOnly,
    ],
  );
  useLayoutEffect(() => () => owner.invalidate(), [owner]);
  const invalidateHandoff = () => {
    owner.invalidate();
    setReview(undefined);
  };
  useLayoutEffect(() => {
    if (pending.current?.scope !== scope) pending.current = undefined;
  }, [scope]);
  useEffect(() => {
    const send = pending.current;
    if (!send || send.scope !== scope) return;
    // A refused start returns to idle. Reconcile it after the reducer has
    // processed any start or terminal notifications delivered with the reply.
    const refused =
      rejectedId === send.messageId &&
      conversation.turnStatus === "idle" &&
      conversation.confirmedMessageId !== send.messageId;
    if (
      !refused &&
      !["start_unknown", "failed", "completed", "interrupted"].includes(
        conversation.turnStatus,
      )
    )
      return;
    const last = [...conversation.messages].reverse().find(localSend);
    if (!refused && last?.id !== send.messageId) return;
    if (
      conversation.turnStatus === "start_unknown" &&
      last?.delivery === "unknown" &&
      send.unchanged() &&
      !send.refilled &&
      !draft
    ) {
      send.refilled = true;
      setDraft((previous) => previous || send.text);
    }
    if (conversation.turnStatus === "start_unknown") return;
    pending.current = undefined;
    const { target } = send.recipient;
    const keepTarget = send.initial && conversation.turnStatus !== "completed";
    if (choice?.messageId === send.messageId) {
      if (keepTarget) choose({ target, initial: true });
      else clear(choice);
    }
    if (refused || conversation.turnStatus === "failed") {
      const hasRetry =
        conversation.turnTimings.at(-1)?.retry?.messageId === send.messageId;
      if (!hasRetry && send.unchanged())
        setDraft((previous) => previous || send.text);
      if (
        !keepTarget &&
        target !== bound &&
        choice?.messageId === send.messageId
      ) {
        if (target === "codex") setModelSelection();
        rememberReturn(send.recipient);
      }
    } else if (
      send.refilled &&
      send.unchanged() &&
      conversation.confirmedMessageId === send.messageId
    ) {
      setDraft((previous) => (previous === send.text ? "" : previous));
    }
  }, [
    rejectedId,
    conversation.confirmedMessageId,
    draft,
    conversation.turnStatus,
    conversation.messages,
    scope,
    setDraft,
    choice,
    choose,
    clear,
    bound,
    rememberReturn,
    setModelSelection,
  ]);
  function reset(native?: ModelSelection) {
    choose(undefined);
    if (selected !== bound) {
      if (selected === "codex") setModelSelection();
      rememberReturn({ target: selected, native }, scope);
    }
  }
  async function authorize(
    native?: ModelSelection,
    queued = false,
    continuation?: import("@corax/protocol").ChatPermission,
  ) {
    if (!selected) return;
    const sessionId = conversation.sessionId;
    if (
      !sessionId ||
      (selected === "codex" &&
        (!conversation.main || conversation.main === "codex"))
    )
      return { main: selected };
    const result = await owner.request(
      {
        type: "agent.handoff",
        ...(continuation && remoteAgent(selected) ? { continuation } : {}),
        sessionId,
        target: selected,
        historySource: "corax",
      },
      (command) => runner.command(command),
      runner.connectionGuard(),
      (value) => setReview(value ? { owner, value, native } : undefined),
      !queued &&
        !remoteAgent(selected) &&
        modelConnection(providers, selected)?.transport !== "anthropic" &&
        !!draft.trim() &&
        !!policy &&
        allowsHandoffTool(draft, policy),
    );
    if (result === false) {
      reset(native);
      return;
    }
    return result;
  }
  function select(target?: string, native?: ModelSelection) {
    invalidateHandoff();
    rememberReturn();
    choose(target === undefined ? undefined : { target });
    setModelSelection(native);
  }
  return {
    selected,
    modelSelection,
    native: review?.owner === owner ? review.native : selection,
    models,
    returned: returned?.target,
    returnedNative: returned?.native,
    reselect: () => {
      if (returned && nativeRecipient(models, returned.native))
        select(returned.target, returned.native);
    },
    rejectSend,
    invalidateHandoff,
    choose: select,
    authorize,
    review: review?.owner === owner ? review.value : undefined,
    sending: (
      active: string,
      messageId: string,
      text: string,
      unchanged: () => boolean,
      native?: ModelSelection,
    ) => {
      rememberReturn();
      pending.current = {
        scope: active,
        unchanged,
        messageId,
        text,
        recipient: { target: selected, native },
        initial,
      };
      choose({ target: selected, messageId }, active);
    },
    reset,
  };
}
