import { createRoot } from "react-dom/client";
import { useState, useLayoutEffect, useMemo } from "react";
import { flushSync } from "react-dom";
import {
  useMaterials,
  type MaterialsControl,
} from "../src/features/composer/use-materials.js";
import { Materials } from "../src/features/composer/DraftMaterials.js";
import {
  useOutbox,
  type OutboxControl,
} from "../src/features/composer/use-outbox.js";
import { useDeskHistory } from "../src/features/composer/use-desk-history.js";
import type { CallDesk } from "../src/features/composer/desk-client.js";
import { Studio, useStudio } from "../src/features/studio/Studio.js";
import { defaultPreferences } from "../src/features/preferences/model.js";
import type { Target } from "../src/features/studio/types.js";
import type { useRunnerConversation } from "../src/app/use-conversation.js";
import type { ProjectNavigation } from "../src/app/ProjectHost.js";
import type { DeskRequest, ContextReference } from "@corax/protocol";
import { initialConversationState } from "../src/app/conversation-state.js";
import { translate, type TranslationKey } from "../src/i18n/index.js";
export async function verifyStudio(
  wait: (name: string, check: () => unknown) => Promise<void>,
) {
  if (!import.meta.env.DEV || import.meta.env.VITE_CORAX_WINDOW_TEST !== "1")
    throw Error("studio_scope");
  const t = (key: TranslationKey) => translate("zh-CN", key);
  const mount = document.createElement("div");
  mount.className = "work-column";
  mount.style.cssText =
    "position:fixed;inset:0 auto auto 0;width:320px;height:680px;z-index:9999";
  document.body.append(mount);
  const root = createRoot(mount);
  const calls: DeskRequest[] = [];
  let attached: ContextReference[] = [];
  let usageUnavailable = true;
  const anchor = { group: "g", thread: "x", message: "msg", seq: 1 };
  const api = {
    workspace: "/project",
    runnerState: "ready",
    conversation: {
      ...initialConversationState,
      sessionId: "g",
      pendingLocalSend: { id: "pending", starting: true },
      threadId: "x",
      messages: [
        { role: "user", text: "Question marker", id: "msg", firstSeq: 1 },
        {
          role: "assistant",
          text: "中文🧭".repeat(2000) + "END",
          id: "big",
          firstSeq: 2,
        },
        { role: "user", text: "unconfirmed", id: "pending", firstSeq: 3 },
      ],
    },
    materials: {
      items: [],
      add: (v: ContextReference[]) => {
        attached = v;
      },
    },
    catalog: [{ id: "m", name: "Local example", efforts: [] }],
    mainAgent: { selected: "codex" },
    workspaceDesk: async (q: DeskRequest) => {
      calls.push(q);
      switch (q.kind) {
        case "terminals":
          return { kind: q.kind, tabs: [] };
        case "prepareShell":
          return {
            kind: q.kind,
            tab: "t",
            ticket: "test",
            command: q.command,
            shell: "shell",
            cwd: "/project",
          };
        case "library":
          return {
            kind: q.kind,
            revision: 2,
            items: [
              {
                id: "doc",
                anchor,
                title: "Design",
                format: "document",
                versions: [
                  { at: 1, text: "Old marker", note: "" },
                  { at: 2, text: "Latest marker", note: "changed" },
                ],
              },
            ],
          };
        case "review":
          throw Error("desk_unavailable");
        case "schedules":
          return {
            kind: q.kind,
            revision: 0,
            items: Array.from({ length: 24 }, (_, i) => ({
              id: String(i),
              task: "test",
              next: 1,
              minutes: 60,
              history: [],
              paused: true,
            })),
          };
        case "discover":
          return {
            kind: q.kind,
            partial: false,
            items: [
              {
                type: "skill",
                source: ".agents/skills",
                name: "DemoSkill",
                agent: "Shared",
              },
            ],
          };
        case "counters":
          if (usageUnavailable) {
            usageUnavailable = false;
            throw Error("desk_unavailable");
          }
          return {
            kind: q.kind,
            partial: false,
            items: [
              {
                agent: "Codex",
                model: "test-model",
                provider: "",
                at: 10,
                input: 120,
                output: 12,
                total: 132,
              },
            ],
          };
        default:
          throw Error("unexpected");
      }
    },
  } as unknown as ReturnType<typeof useRunnerConversation>;
  function Probe() {
    const c = useStudio(api, defaultPreferences.general, () => {});
    const [target, set] = useState<Target | undefined>({
      page: "terminal",
      command: "pnpm test",
    });
    return target ? (
      <Studio
        key={target.page}
        control={{ ...c, open: set }}
        t={t}
        api={api}
        projects={{} as ProjectNavigation}
        target={target}
        review={() => {}}
        manage={() => {}}
      />
    ) : null;
  }
  let control: MaterialsControl,
    queue: OutboxControl,
    loaded = false,
    saves = 0;
  const pending = { id: "q", target: "codex", materials: [], text: "pending" };
  function DraftProbe({ owner }: { owner: string }) {
    const draft = useMaterials(owner, () => {});
    const call = useMemo(
      () =>
        (async (q: DeskRequest) => {
          if (q.kind === "load")
            return {
              kind: "load",
              revision: 1,
              items: owner === "a" ? [pending] : [],
              references: [],
            };
          if (
            q.kind !== "save" ||
            owner !== "a" ||
            q.items.length ||
            q.revision !== 1
          )
            throw Error("queue_scope");
          if (++saves === 1) throw Error("unavailable");
          return { kind: "save", revision: 2 };
        }) as CallDesk,
      [owner],
    );
    const history = useDeskHistory(call, owner, "t", true, 0);
    const outbox = useOutbox({
      history,
      owner,
      conversation: initialConversationState,
      draft: "",
      setDraft: () => {},
      materials: draft,
      send: async () => {
        throw Error("unexpected_send");
      },
    });
    useLayoutEffect(() => {
      control = draft;
      queue = outbox;
      loaded = !!history.snapshot;
    });
    return <Materials t={t} control={draft} unsupported={false} />;
  }
  function select(owner: string) {
    flushSync(() => root.render(<DraftProbe owner={owner} />));
    return control;
  }
  const button = (key: TranslationKey) =>
    Array.from(mount.querySelectorAll("button")).find(
      (b) => b.textContent === t(key),
    );
  const click = (k: TranslationKey) => button(k)!.click();
  const content = (s: string) => mount.textContent?.includes(s);
  try {
    root.render(<Probe />);
    await wait("studio_open", () => button("studioPrepare"));
    click("studioPrepare");
    await wait(
      "studio_proposal",
      () => button("studioExecute") && content("pnpm test"),
    );
    click("studioCancel");
    click("studiotasks");
    await wait("studio_quick", () => button("studiotypecheck"));
    await wait(
      "studio_capacity",
      () => content(t("studioScheduleFull")) && button("studioAdd")?.disabled,
    );
    click("studiotypecheck");
    await wait(
      "studio_draft",
      () =>
        mount.querySelector<HTMLInputElement>(".studio-bar input")?.value ===
        "pnpm run typecheck",
    );
    click("studiomodels");
    await wait("studio_models", () => content("Local example"));
    click("studiousage");
    await wait(
      "studio_retry",
      () =>
        content(t("studioFailure")) &&
        !content(t("studioWorking")) &&
        button("studioRefresh"),
    );
    click("studioRefresh");
    await wait("studio_usage", () => content("test-model") && content("132"));
    click("studioextensions");
    await wait("studio_discover", () => content("DemoSkill"));
    click("studiolibrary");
    await wait("studio_library", () => content("Design"));
    mount.querySelector<HTMLButtonElement>(".studio-row")!.click();
    await wait("studio_render", () => content("Latest marker"));
    click("studioCompare");
    await wait(
      "studio_compare",
      () => content("Old marker") && content("Latest marker"),
    );
    for (const width of [320, 768, 1440]) {
      mount.style.width = width + "px";
      const body = mount.querySelector<HTMLElement>(".studio-body")!;
      if (body.scrollWidth > body.clientWidth + 1)
        throw Error("studio_overflow");
    }
    click("studiotransfer");
    await wait("studio_handoff", () => content("Question marker"));
    click("studioPick");
    await wait("studio_custom", () =>
      Array.from(mount.querySelectorAll("button")).some((b) =>
        b.textContent?.includes("Design v2"),
      ),
    );
    if (content("unconfirmed")) throw Error("unconfirmed_handoff");
    const long = Array.from(mount.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("中文🧭"),
    )!;
    long.click();
    await wait(
      "studio_trim",
      () =>
        content("END") &&
        content(t("nativeTruncated")) &&
        !button("studioAttach")?.disabled,
    );
    long.click();
    await wait("studio_unpick", () => button("studioAttach")?.disabled);
    Array.from(mount.querySelectorAll("button"))
      .find((b) => b.textContent?.includes("Design v2"))!
      .click();
    await wait(
      "studio_preview",
      () => content("Latest marker") && !button("studioAttach")?.disabled,
    );
    click("studioAttach");
    await wait("studio_attached", () => attached.length === 1);
    if (
      attached[0].text.includes("Question marker") ||
      !attached[0].text.includes("Latest marker") ||
      calls.some((q) =>
        ["runShell", "schedule", "createProduct"].includes(q.kind),
      )
    )
      throw Error("studio_scope");
    const a: ContextReference = {
      version: 1,
      kind: "file",
      text: "first",
      label: "A.txt",
    };
    const b = { ...a, label: "B.txt" };
    select("a");
    await wait("queue_load", () => queue.items.length === 1);
    flushSync(() => queue.remove(queue.items[0]));
    await wait("queue_failure", () => queue.failed);
    select("b");
    await wait("queue_switch", () => loaded && !queue.failed);
    select("a");
    await wait(
      "queue_return",
      () => loaded && queue.failed && !queue.items.length,
    );
    flushSync(() => queue.retrySave());
    await wait(
      "queue_retry",
      () => saves === 2 && !queue.failed && !queue.items.length,
    );
    flushSync(() => control.add([a]));
    const old = select("a");
    flushSync(() => old.clear());
    flushSync(() => control.add([b]));
    flushSync(() => old.keep("a"));
    if (!button("recoverMaterials")?.disabled || select("a").items[0] !== b)
      throw Error("materials_mixed");
    flushSync(() => control.remove(b));
    flushSync(() => click("recoverMaterials"));
    if (select("a").items[0] !== a || button("recoverMaterials"))
      throw Error("materials_restore");
    for (let i = 1; i <= 32; i++) {
      const target = select(String(i));
      flushSync(() => target.add([b]));
    }
    if (!content(t("materialDraftLimit")) || select("a").items[0] !== a)
      throw Error("materials_evicted");
  } finally {
    root.unmount();
    mount.remove();
  }
}
