// Debug WebView only. These local cards cannot send a Runner command.
import { createElement } from "react";
import { createRoot } from "react-dom/client";
import type { AgentProfile } from "@corax/protocol";
import {
  initialConversationState,
  type ConversationApproval,
} from "../src/app/conversation-state.js";
import { ApprovalStack } from "../src/components/ApprovalCard.js";
import { Trajectory } from "../src/features/desk/Trajectory.js";
import type { Instance } from "../src/features/workbench/agent-projection.js";
import { translate } from "../src/i18n/index.js";

export async function verifyApprovalCards(
  wait: (key: string, predicate: () => unknown) => Promise<void>,
) {
  if (!import.meta.env.DEV || import.meta.env.VITE_CORAX_WINDOW_TEST !== "1")
    throw new Error("fixture_scope");
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const profile: AgentProfile = {
    version: 1,
    runtime: "codex",
    instanceId: "codex:fixture",
    runtimeVersion: "0.177.4",
    capabilities: ["approvals"],
  };
  const item: ConversationApproval = {
    approvalId: "request",
    turnId: "current",
    itemId: "tool",
    kind: "command",
    status: "requested",
    responseState: "idle",
    canAccept: true,
    occurredAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 60000).toISOString(),
  };
  const trajectoryMain: Instance = {
    key: "main:current",
    firstSeq: 1,
    role: "main",
    turn: "current",
    root: "main:current",
    thread: "native-thread",
    nativeReceipt: { start: 1, end: 10 },
    model: "fixture-model",
    start: new Date().toISOString(),
    updated: new Date().toISOString(),
    state: "failed",
  };
  const trajectoryApprovals: ConversationApproval[] = [
    {
      ...item,
      approvalId: "trajectory-failed",
      itemId: "failed-tool",
      turnId: "current",
      status: "failed",
      canAccept: false,
    },
    {
      ...item,
      approvalId: "trajectory-cancelled",
      itemId: "cancelled-tool",
      turnId: "current",
      status: "cancelled",
      decision: "cancel",
      canAccept: false,
    },
    {
      ...item,
      approvalId: "trajectory-orphan",
      itemId: "orphan-tool",
      turnId: "orphan-turn",
      status: "failed",
      canAccept: false,
    },
  ];
  const attempts: string[] = [];
  try {
    for (const language of ["zh-CN", "en-US"] as const) {
      const accepted: ConversationApproval = {
        ...item,
        status: "responded",
        decision: "accept",
        command: "echo fixture",
      };
      const examples = [
        "current",
        "offline",
        "history",
        "missing",
        "old",
        "sending",
        "unknown",
        "responseFailed",
        "expired",
        "decline",
        "cancel",
        "conflict",
        "file",
        "cancelled",
        "allowCancel",
        "allowDecline",
      ];
      root.render(
        createElement("div", { lang: language }, [
          createElement(ApprovalStack, {
            key: "accepted",
            language,
            t: (k) => translate(language, k),
            runnerReady: true,
            profile,
            conversation: {
              ...initialConversationState,
              turnId: "current",
              turnStatus: "running",
              approvals: [accepted],
            },
            onDecision: async () => {
              throw new Error("resolved_action");
            },
          }),
          ...examples.map((key) =>
            createElement(ApprovalStack, {
              key,
              language,
              t: (k) => translate(language, k),
              runnerReady: key !== "offline",
              profile: key === "missing" ? undefined : profile,
              conversation: {
                ...initialConversationState,
                sessionId: "s",
                threadId: "thread",
                turnId: key === "old" ? "next" : "current",
                turnStatus: "running",
                historyReadOnly: key === "history",
                approvals: [
                  {
                    ...item,
                    approvalId: key,
                    kind: key === "file" ? "file_change" : "command",
                    canAccept: key === "current" || key.startsWith("allow"),
                    availableDecisions:
                      key === "allowCancel"
                        ? ["accept", "cancel"]
                        : key === "allowDecline"
                          ? ["accept", "decline"]
                          : undefined,
                    onlyDecision:
                      key === "decline" || key === "cancel" ? key : undefined,
                    status:
                      key === "expired" || key === "cancelled"
                        ? key
                        : key === "conflict"
                          ? "failed"
                          : "requested",
                    decision: key === "cancelled" ? "cancel" : undefined,
                    responseState:
                      key === "sending" ||
                      key === "unknown" ||
                      key === "responseFailed"
                        ? key === "responseFailed"
                          ? "failed"
                          : key
                        : "idle",
                  },
                ],
              },
              onDecision: async (id, decision) => {
                attempts.push(`${id}:${decision}`);
              },
            }),
          ),
          createElement(Trajectory, {
            key: "trajectory",
            language,
            t: (k) => translate(language, k),
            workspace: "/fixture/workspace",
            connected: true,
            threshold: 12,
            c: {
              ...initialConversationState,
              sessionId: "s",
              threadId: "thread",
              turnId: "current",
              turnStatus: "failed",
              instances: [trajectoryMain],
              approvals: trajectoryApprovals,
            },
          }),
        ]),
      );
      // Both languages have the same number of cards and buttons. Wait for
      // this render to commit before checking the translated reasons.
      await wait("approval_language", () =>
        host.querySelector(`:scope > div[lang="${language}"]`),
      );
      const cards = host.querySelectorAll(".approval-card");
      if (
        host.querySelectorAll(".approval-stack").length !== examples.length ||
        cards.length !== examples.length ||
        host.querySelectorAll(".approval-action-allow:enabled").length !== 3 ||
        cards[0].querySelector(".approval-action-allow:disabled") ||
        cards[7].querySelector(".approval-action-allow:enabled") ||
        cards[9].querySelector(".approval-action-allow:enabled") ||
        host.querySelectorAll("button:enabled").length !== 13 ||
        cards[14].querySelector(".approval-action-decline") ||
        cards[15].querySelector(".approval-action-cancel") ||
        cards[8].querySelector("button") ||
        cards[11].querySelector("button") ||
        cards[13].querySelector("button") ||
        !cards[12].textContent?.includes(
          translate(language, "approvalTargetMissing"),
        )
      )
        throw new Error("approval_card_scope");
      for (const [index, label] of [
        [0, "approvalChoiceHint"],
        [7, "approvalResponseFailed"],
        [9, "approvalDeclineOnly"],
        [10, "approvalCancelOnly"],
        [11, "approvalClosedFailed"],
        [12, "approvalNoAllow"],
        [13, "approvalCancelledDetail"],
        [14, "approvalAllowCancel"],
        [15, "approvalAllowDecline"],
      ] as const) {
        if (!cards[index].textContent?.includes(translate(language, label)))
          throw new Error(`approval_card_result_${index}`);
      }
      for (const i of [1, 2, 3, 4, 5, 6]) {
        const expected =
          i === 5
            ? "approvalSending"
            : i === 6
              ? "approvalResponseUnknown"
              : "approvalUnavailable";
        if (
          cards[i].querySelector('[role="status"]')?.textContent !==
          translate(language, expected)
        )
          throw new Error(`approval_card_reason_${examples[i]}`);
      }
      const trail = host.querySelector(`div[lang="${language}"] .desk-trail`);
      const detached = trail?.querySelectorAll(":scope > p");
      const current = trail?.querySelectorAll(
        '[data-reading="main:current"][open] > p',
      );
      const receipt = (
        id: string,
        key: "approvalClosedFailed" | "approvalCancelledDetail",
      ) =>
        `${translate(language, "deskApproval")} · ${id} · ${translate(language, key)}`;
      if (
        !trail ||
        detached?.length !== 1 ||
        detached[0].textContent !==
          receipt("orphan-tool", "approvalClosedFailed") ||
        current?.length !== 2 ||
        current[0].textContent !==
          receipt("failed-tool", "approvalClosedFailed") ||
        current[1].textContent !==
          receipt("cancelled-tool", "approvalCancelledDetail") ||
        trail.querySelector("p :is(button, [role=button], a)") ||
        trail.textContent?.includes(translate(language, "turnStopped"))
      )
        throw new Error("trajectory_approval_semantics");
      attempts.length = 0;
      for (const button of host.querySelectorAll("button")) button.click();
      if (
        attempts.join() !==
        "current:accept,current:decline,current:cancel,responseFailed:decline,responseFailed:cancel,decline:decline,cancel:cancel,file:decline,file:cancel,allowCancel:accept,allowCancel:cancel,allowDecline:accept,allowDecline:decline"
      )
        throw new Error("approval_card_action");
    }
  } finally {
    root.unmount();
    host.remove();
  }
}
