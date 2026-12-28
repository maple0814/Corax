import { createElement as h, type ComponentProps } from "react";
import { createRoot } from "react-dom/client";
import { NativeHistory } from "../src/features/workbench/NativeHistory.js";
import {
  conversationReducer,
  initialConversationState,
} from "../src/app/conversation-reducer.js";
import { translate } from "../src/i18n/index.js";

type Api = ComponentProps<typeof NativeHistory>["api"];
export async function verifyRebuildBoundary(
  wait: (key: string, predicate: () => unknown) => Promise<void>,
) {
  if (!import.meta.env.DEV || import.meta.env.VITE_CORAX_WINDOW_TEST !== "1")
    throw new Error("rebuild_scope");
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const digest = "a".repeat(64);
  const summary = "User: prior public";
  const requests: string[] = [];
  let resumePreview: (() => void) | undefined;
  const profile: Api["profile"] = {
    version: 1,
    runtime: "codex",
    instanceId: "codex:fixture",
    runtimeVersion: "0.177.4",
    capabilities: ["history", "resume"],
  };
  const preview: Api["conversation"] = {
    ...initialConversationState,
    sessionId: "A",
    threadId: "local",
    continuation: "rebuild",
    nativePersistence: "legacy",
    historyReadOnly: true,
  };
  const restored = conversationReducer(preview, {
    type: "runner_event",
    event: {
      version: 1,
      seq: 2,
      sessionId: "A",
      threadId: "local",
      eventId: "restored",
      occurredAt: "2026-12-24T00:00:00.000Z",
      type: "session.status",
      payload: {
        status: "idle",
        reason: "history_rebuilt",
        throughSeq: 1,
        generation: 2,
        nativeId: "new",
        instanceId: profile.instanceId,
        digest,
        summary,
      },
    },
  });
  let fault:
    | "history.rebuild"
    | "history.preview"
    | "transport"
    | "wrongGroup"
    | "wrongThread"
    | "missingThread"
    | "reloadFailure"
    | "late"
    | "refused"
    | undefined;
  let settle: (() => void) | undefined;
  let delivered = 0;
  let displayed: Api["conversation"];
  const render = (
    conversation: Api["conversation"],
    online = true,
    language: "zh-CN" | "en-US" = "zh-CN",
  ) => {
    displayed = conversation;
    const api: Api = {
      conversation,
      dispatch: (action) => render(conversationReducer(conversation, action)),
      profile: online ? profile : undefined,
      isBusy: false,
      runnerState: "ready",
      workbenchCommand: async (command) => {
        requests.push(command.type);
        if (command.type === "history.preview" && requests.length === 2)
          await new Promise<void>((resolve) => {
            resumePreview = resolve;
          });
        if (
          !("sessionId" in command) ||
          command.sessionId !== "A" ||
          (command.type === "history.rebuild" && command.digest !== digest)
        )
          throw new Error("rebuild_command");
        if (fault === "transport" && command.type === "history.rebuild")
          throw new Error("lost");
        if (command.type === "history.rebuild" && fault === "late") {
          await new Promise<void>((resolve) => {
            settle = resolve;
          });
          delivered++;
        }
        if (command.type === "history.rebuild" && fault === "refused")
          return {
            version: 1,
            kind: "result",
            requestId: "fixture",
            ok: false,
            error: { code: "rebuild_rejected", message: "denied" },
          };
        if (command.type === fault)
          return {
            version: 1,
            kind: "result",
            requestId: "fixture",
            ok: false,
            error: { code: "rebuild_uncertain", message: "unconfirmed" },
          };
        return {
          version: 1,
          kind: "result",
          requestId: "fixture",
          sessionId: "A",
          ok: true,
          ...(command.type === "history.preview"
            ? { rebuild: { summary, digest } }
            : {
                sessionId: fault === "wrongGroup" ? "B" : "A",
                threadId:
                  fault === "missingThread"
                    ? undefined
                    : fault === "wrongThread"
                      ? "new"
                      : "local",
              }),
        };
      },
      reloadConversation: async (id, current) => {
        if (id !== "A" || !current()) throw new Error("rebuild_owner");
        if (fault === "reloadFailure") throw new Error("history_unavailable");
        requests.push("reload");
        render({
          ...restored,
          nativePersistence: "persistent",
          continuation: "live",
          historyReadOnly: false,
        });
      },
    };
    root.render(
      h(NativeHistory, {
        key: JSON.stringify([
          conversation.sessionId,
          conversation.continuation,
        ]),
        api,
        t: (key) => translate(language, key),
      }),
    );
  };
  const button = (name: string) =>
    [
      ...host.querySelectorAll("button"),
      ...document.querySelectorAll<HTMLButtonElement>(
        "dialog[open].workbench-dialog button",
      ),
    ].find((el) => el.textContent === name && !el.disabled);
  const boundary = () =>
    [...host.querySelectorAll(".native-history > span")].find(
      (el) =>
        el.textContent?.includes("较早的上下文可能不完整") &&
        el.getBoundingClientRect().height > 0,
    );
  const inspect = async () => {
    const trigger = button("预览续聊摘要");
    if (!trigger) throw new Error("rebuild_entry_missing");
    trigger.click();
    if (resumePreview) {
      await wait("rebuild_refresh", () =>
        document.querySelector("dialog[open] progress"),
      );
      if (document.querySelector("dialog pre") || button("在原对话重建上下文"))
        throw new Error("rebuild_stale_preview");
      resumePreview();
      resumePreview = undefined;
    }
    await wait(
      "rebuild_preview",
      () =>
        document.querySelector("dialog[open] pre")?.textContent === summary &&
        document
          .querySelector("dialog[open]")
          ?.textContent?.includes("旧审批和任务不会重放") &&
        button("在原对话重建上下文"),
    );
  };
  try {
    const storage = () =>
      host.querySelector<HTMLDetailsElement>(".native-storage");
    for (const language of ["zh-CN", "en-US"] as const) {
      for (const [nativePersistence, title, detail] of [
        ["temporary", "storageTemporary", "storageTemporaryDetail"],
        ["persistent", "storagePersistent", "storagePersistentDetail"],
        ["legacy", "storageLegacy", "storageLegacyDetail"],
        [undefined, "storageUnknown", "storageUnknownDetail"],
      ] as const) {
        render(
          { ...preview, nativePersistence },
          nativePersistence !== "persistent",
          language,
        );
        await wait(
          "native_storage_title",
          () =>
            storage()?.querySelector("summary")?.textContent ===
            translate(language, title),
        );
        const item = storage()!;
        if (item.open) throw Error("native_storage_leak");
        item.querySelector("summary")!.click();
        await wait(
          "native_storage_body",
          () =>
            item.open &&
            item.querySelector("p")?.textContent ===
              translate(language, detail),
        );
        if (requests.length || item.querySelector("button,a"))
          throw Error("native_storage_requests");
      }
    }
    for (const state of [
      initialConversationState,
      { ...preview, selectionBlocked: true },
    ]) {
      render(state);
      await wait("native_storage_clear", () => !storage());
    }
    render(preview);
    await wait("rebuild_entry", () => button("预览续聊摘要"));
    await inspect();
    const close = document.querySelector<HTMLButtonElement>(
      "dialog.workbench-dialog[open] header button",
    );
    if (!close) throw new Error("rebuild_close_missing");
    close.click();
    await wait(
      "rebuild_cancel",
      () => !document.querySelector("dialog[open]") && button("预览续聊摘要"),
    );
    if (requests.join() !== "history.preview" || boundary())
      throw new Error("rebuild_cancel_dispatch");
    await wait(
      "rebuild_closed_preview",
      () => !document.querySelector("dialog pre"),
    );
    await inspect();
    const confirm = button("在原对话重建上下文");
    if (!confirm) throw new Error("rebuild_confirm_missing");
    confirm.click();
    await wait(
      "rebuild_notice",
      () =>
        !document.querySelector("dialog[open]") &&
        boundary() &&
        storage()?.querySelector("summary")?.textContent ===
          translate("zh-CN", "storagePersistent"),
    );
    render({ ...initialConversationState, sessionId: "B", threadId: "other" });
    await wait(
      "rebuild_other_group",
      () => !boundary() && button("导入 Codex 历史"),
    );
    render(restored, false);
    await wait(
      "rebuild_offline_replay",
      () => boundary() && !host.querySelector("button"),
    );
    if (
      requests.join() !==
        "history.preview,history.preview,history.rebuild,reload" ||
      boundary()?.textContent?.includes("{time}")
    )
      throw new Error("rebuild_repeat");
    for (fault of [
      "history.preview",
      "history.rebuild",
      "transport",
      "wrongGroup",
      "wrongThread",
      "missingThread",
      "reloadFailure",
    ] as const) {
      const start = requests.length;
      render(preview);
      await wait("pending_entry", () => button("预览续聊摘要"));
      if (fault === "history.preview") button("预览续聊摘要")!.click();
      else {
        await inspect();
        button("在原对话重建上下文")!.click();
      }
      await wait(
        "pending_closed",
        () =>
          displayed.rebuildPending &&
          !storage() &&
          !document.querySelector("dialog[open]") &&
          button("导入 Codex 历史"),
      );
      if (
        button("预览续聊摘要") ||
        button("在原对话重建上下文") ||
        host.querySelector("pre") ||
        requests.length !== start + (fault === "history.preview" ? 1 : 2)
      )
        throw new Error("pending_retry");
    }
    fault = "refused";
    render(preview);
    await wait("rejected_entry", () => button("预览续聊摘要"));
    await inspect();
    button("在原对话重建上下文")!.click();
    await wait(
      "rejected_confirmation",
      () =>
        document.querySelector("dialog[open] [role=alert]") &&
        button("在原对话重建上下文"),
    );
    for (const changeGroup of [false, true]) {
      fault = "late";
      const start = requests.length;
      button("在原对话重建上下文")!.click();
      await wait(
        "rebuild_submitted",
        () => settle && document.querySelector("dialog[open] progress"),
      );
      document
        .querySelector<HTMLButtonElement>(
          "dialog.workbench-dialog[open] header button",
        )!
        .click();
      await wait(
        "submitted_closed",
        () =>
          !document.querySelector("dialog[open]") &&
          !document.querySelector("dialog.workbench-dialog pre"),
      );
      if (button("预览续聊摘要") || button("在原对话重建上下文"))
        throw Error("rebuild_reopened");
      if (changeGroup) {
        render({
          ...initialConversationState,
          sessionId: "B",
          threadId: "other",
        });
        await wait("submitted_switch", () => button("导入 Codex 历史"));
      }
      const previous = delivered;
      settle?.();
      settle = undefined;
      // The command can settle without a repaint in a covered WebView.
      await wait("late_rebuild_receipt", () => delivered === previous + 1);
      if (changeGroup) {
        if (
          requests.slice(start).join() !== "history.rebuild" ||
          displayed!.sessionId !== "B" ||
          boundary()
        )
          throw Error("late_rebuild_crossed_group");
      } else {
        await wait("late_rebuild_current", boundary);
        if (requests.slice(start).join() !== "history.rebuild,reload")
          throw Error("late_rebuild_repeat");
        render(preview);
        await wait("late_rebuild_entry", () => button("预览续聊摘要"));
        await inspect();
      }
    }
  } finally {
    settle?.();
    resumePreview?.();
    root.unmount();
    host.remove();
  }
}
