import { createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import type { ProjectNavigation } from "../src/app/ProjectHost.js";
import { GlobalSearch } from "../src/features/global-search/GlobalSearch.js";
import { translate } from "../src/i18n/index.js";
import type { Choice } from "../src/features/global-search/search.js";
import { visit } from "../src/features/global-search/visit.js";

type Wait = (name: string, check: () => unknown) => Promise<void>;
export async function verifyGlobalSearch(
  wait: Wait,
  projects: ProjectNavigation,
) {
  if (!import.meta.env.DEV || import.meta.env.VITE_CORAX_WINDOW_TEST !== "1")
    throw Error("palette_scope");
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  let selected: Choice | undefined;
  const held: (() => void)[] = [];
  const rows = projects.rows.map((p, i) => {
    const path = p.path + "/shared";
    return {
      ...p,
      path,
      library: undefined,
      sessions: p.sessions.map((s) => ({ ...s, workspace: path })),
      lookup: async (query: string, before?: number) => {
        if (query === "stale")
          await new Promise<void>((resolve) => held.push(resolve));
        const hit = {
          id: "s",
          threadId: "root",
          seq: 5,
          excerpt: `${query} ${i}`,
          occurredAt: "2026-01-01T00:00:00Z",
        };
        if (query === "bad" && i === 1)
          return { workspace: "/wrong", hits: [hit] };
        if (query === "empty") return { workspace: path, hits: [] };
        return {
          workspace: path,
          hits: before ? [hit] : [],
          ...(!before ? { nextBefore: 7 } : {}),
        };
      },
    };
  });
  const find = (selector: string) =>
    document.querySelector<HTMLElement>(".global-palette " + selector);
  const hits = () =>
    Array.from(
      document.querySelectorAll<HTMLElement>(
        '.global-palette [data-group="myMessageMatches"]',
      ),
    );
  const type = (value: string) => {
    const field = find("input")!;
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )!.set!.call(field, value);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  };
  try {
    root.render(
      h(GlobalSearch, {
        projects: { ...projects, rows },
        enabled: true,
        t: (k) => translate("zh-CN", k),
        close: () => {},
        choose: (c) => {
          selected = c;
        },
      }),
    );
    await wait(
      "global_input",
      () => !!find("input") && find("input") === document.activeElement,
    );
    type("stale");
    await wait("global_held", () => held.length === 2);
    type("bad");
    await wait(
      "global_partial",
      () =>
        find(".global-status")?.textContent ===
        translate("zh-CN", "globalPartial"),
    );
    type("empty");
    await wait(
      "global_empty",
      () =>
        find(".global-status")?.textContent ===
        translate("zh-CN", "globalEmpty"),
    );
    type("needle");
    await wait("global_next", () => find(".global-next"));
    find(".global-next")!.click();
    await wait("global_scope", () => hits().length === 2);
    held.splice(0).forEach((resolve) => resolve());
    await new Promise(requestAnimationFrame);
    if (
      !hits().every(
        (hit, i) =>
          hit.textContent?.includes("needle") &&
          hit.textContent.includes(rows[i].path),
      )
    )
      throw Error("global_late");
    for (const key of ["ArrowDown", "Enter"])
      flushSync(() => {
        find("input")!.dispatchEvent(
          new KeyboardEvent("keydown", {
            key,
            bubbles: true,
            cancelable: true,
          }),
        );
      });
    if (
      selected?.target?.key !== rows[1].key ||
      selected.target.seq !== 5 ||
      selected.target.thread !== "root"
    )
      throw Error("global_key");
    // A result issued for a different path must not activate a reused project slot.
    visit(
      {
        ...projects,
        selectSession: () => {
          throw Error("global_reused_slot");
        },
      },
      selected.target,
    );
  } finally {
    root.unmount();
    host.remove();
  }
}
