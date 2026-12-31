import { createRoot } from "react-dom/client";
import { useState } from "react";
import type { ChangeSet, DeskRequest, ContextReference } from "@corax/protocol";
import { ReviewPanel } from "../src/features/composer/ReviewPanel.js";
import { TurnChanges } from "../src/features/composer/TurnChanges.js";
import type { DeskControl } from "../src/features/composer/desk-control.js";
import type { CallDesk } from "../src/features/composer/desk-client.js";
import { useMaterials } from "../src/features/composer/use-materials.js";
import { translate, type TranslationKey } from "../src/i18n/index.js";
export async function verifyReview(
  wait: (name: string, check: () => unknown) => Promise<void>,
) {
  if (!import.meta.env.DEV || import.meta.env.VITE_CORAX_WINDOW_TEST !== "1")
    throw Error("review_scope");
  const t = (k: TranslationKey) => translate("zh-CN", k);
  const mount = document.createElement("div");
  document.body.append(mount);
  const root = createRoot(mount);
  const path = "src/answer.ts",
    version = "c".repeat(64),
    head = "a".repeat(40);
  const changes: ChangeSet = {
    version,
    head,
    branch: "feature",
    trees: [],
    partial: false,
    files: [
      {
        path,
        status: " M",
        digest: version,
        added: 2,
        removed: 1,
        patch:
          "@@ -3,2 +3,3 @@\n unchanged\n-oldValue\n+const answer = 1;\n+nextLine",
        binary: false,
      },
    ],
  };
  const calls: DeskRequest[] = [];
  let attached: ContextReference[] = [];
  const call = (async (q: DeskRequest) => {
    calls.push(q);
    if (q.kind === "review") return { kind: q.kind, changes };
    if (q.kind === "compare")
      return {
        kind: q.kind,
        changes,
        base: q.base,
        oid: head,
        ahead: 2,
        behind: 1,
        ancestor: head,
      };
    if (q.kind === "deliveries")
      return {
        kind: q.kind,
        items: [
          {
            action: "push",
            state: "completed",
            at: 1,
            head,
            branch: "feature",
            result: "pushed-commit",
            target: "",
          },
        ],
      };
    throw Error("unexpected_write");
  }) as CallDesk;
  function Probe() {
    const [target, open] = useState<{ turn?: string; file?: string }>();
    const materials = useMaterials("one", () => {});
    attached = materials.items;
    const actions = {
      call,
      snapshot: {
        stats: [
          { turn: "first", count: 1, added: 2, removed: 1, partial: false },
        ],
      },
      review: (turn?: string, file?: string) => open({ turn, file }),
    } as DeskControl;
    return (
      <>
        <TurnChanges group="group" turn="first" t={t} actions={actions} />
        {target && (
          <ReviewPanel
            path="/demo"
            group="group"
            thread="thread"
            turn={target.turn}
            initialTurn={target.turn}
            initialFile={target.file}
            t={t}
            call={call}
            busy={false}
            openTree={() => {}}
            close={() => open(undefined)}
            materials={materials}
          />
        )}
      </>
    );
  }
  const query = (sel: string) => mount.querySelector<HTMLElement>(sel);
  const button = (key: TranslationKey) =>
    Array.from(mount.querySelectorAll("button")).find((b) =>
      b.textContent?.includes(t(key)),
    );
  try {
    root.render(<Probe />);
    await wait("review_stat", () =>
      query(".turn-changes button")?.textContent?.includes("+2"),
    );
    query(".turn-changes button")!.click();
    await wait("review_expand", () =>
      query(".turn-changes button:nth-of-type(2)"),
    );
    query(".turn-changes button:nth-of-type(2)")!.click();
    await wait(
      "review_patch",
      () =>
        query(".patch-view b") &&
        query(".delivery-receipts")?.textContent?.includes("pushed-commit"),
    );
    if (
      button("desk_push") ||
      calls.some((q) => q.kind === "review" && q.turn !== "first")
    )
      throw Error("wrong_review");
    button("deskSplit")!.click();
    await wait("review_split", () => query(".review-pair .removed + .added"));
    query('[data-old="4"]')!.click();
    await wait("review_range_start", () => button("reviewAttach"));
    query('[data-new="4"]')!.click();
    await wait("review_range", () =>
      button("reviewAttach")?.textContent?.includes("(2)"),
    );
    button("reviewAttach")!.click();
    await wait(
      "review_attached",
      () => attached.length === 1 && !query(".review-panel"),
    );
    const text = attached[0].text;
    if (
      ![version, "first", "oldValue", "const answer", path].every((s) =>
        text.includes(s),
      ) ||
      text.includes("nextLine")
    )
      throw Error("wrong_reference");
    query(".turn-changes button:nth-of-type(2)")!.click();
    await wait("review_reopen", () => query(".patch-view"));
    button("desk_workspace")!.click();
    await wait("review_workspace", () => button("reviewCompare"));
    button("reviewStaged")!.click();
    await wait(
      "review_layer",
      () =>
        calls.some((q) => q.kind === "review" && q.layer === "staged") &&
        button("reviewCompare"),
    );
    query(".review-file button[aria-pressed]")!.click();
    await wait("review_selection", () => button("deskSuggest"));
    button("deskSuggest")!.click();
    await wait("review_suggest", () =>
      Array.from(mount.querySelectorAll("input")).some(
        (i) => i.value.includes("answer") && i.value.includes("+2"),
      ),
    );
    button("reviewCompare")!.click();
    await wait(
      "review_compare",
      () =>
        mount.textContent?.includes(t("reviewAhead") + " 2") &&
        !button("desk_push"),
    );
    if (calls.some((q) => q.kind === "propose" || q.kind === "confirm"))
      throw Error("review_wrote");
  } finally {
    root.unmount();
    mount.remove();
  }
}
