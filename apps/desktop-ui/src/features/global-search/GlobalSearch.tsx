import { sections, settingsResults } from "../preferences/settings-catalog.js";
import { useEffect, useLayoutEffect, useState, useRef, useId } from "react";
import { Button } from "@base-ui/react/button";
import { Input } from "@base-ui/react/input";
import { isMessageQuery } from "@corax/protocol";
import { Icon } from "../../components/Icon.js";
import { Modal } from "../../components/ui/Modal.js";
import type { ProjectNavigation } from "../../app/ProjectHost.js";
import type { Localized } from "../../app/workbench.js";
import { composingKey } from "../preferences/keyboard.js";
import {
  choices,
  searchProject,
  type Choice,
  type Batch,
  type Project,
} from "./search.js";
import "./search.css";

import type { CallDesk } from "../composer/desk-client.js";
type Props = Localized & {
  memoryAvailable?: boolean;
  tools?: CallDesk;
  projects: ProjectNavigation;
  enabled: boolean;
  close: () => void;
  choose: (choice: Choice) => void;
};
function useResults(rows: Project[], query: string) {
  const identity = JSON.stringify(rows.map((r) => [r.key, r.path, r.ready]));
  const [pages, set] = useState(new Map<string, Batch>());
  const [busy, loading] = useState(false);
  const epoch = useRef(0);
  const valid = !query || isMessageQuery(query);
  async function run(previous: Map<string, Batch>) {
    const token = ++epoch.current;
    loading(true);
    const results = await Promise.allSettled(
      rows.map((row) => searchProject(row, query, previous.get(row.key))),
    );
    if (token !== epoch.current) return;
    set(
      new Map(
        rows.map((row, i) => {
          const result = results[i];
          return [
            row.key,
            result.status === "fulfilled"
              ? result.value
              : { titles: [], failed: true },
          ];
        }),
      ),
    );
    loading(false);
  }
  useLayoutEffect(() => {
    set(new Map());
    loading(!!query && valid);
    const timer =
      query && valid ? setTimeout(() => void run(new Map()), 200) : undefined;
    return () => {
      epoch.current++;
      clearTimeout(timer);
    };
  }, [query, identity]);
  const values = [...pages.values()];
  return {
    pages,
    busy,
    valid,
    failed: values.some((p) => p.failed),
    more: values.some((p) => p.next || p.messages?.before),
    next: () => void run(pages),
    retry: () => void run(new Map()),
  };
}
function useToolMatches(call: CallDesk | undefined, query: string) {
  const [results, set] = useState<{ items: Choice[]; partial: boolean }>();
  useLayoutEffect(() => {
    set(undefined);
    if (!call || !isMessageQuery(query)) return;
    let live = true;
    const timer = setTimeout(
      () =>
        void call({ kind: "findTools", query })
          .then((r) => {
            if (live)
              set({
                items: [
                  ...r.products.map(({ id, title }): Choice => ({
                    group: "studiolibrary",
                    id: "artifact:" + id,
                    title,
                    product: id,
                  })),
                  ...r.files.map((file): Choice => ({
                    group: "studioFiles",
                    id: "file:" + file,
                    title: file,
                    file,
                  })),
                ],
                partial: r.partial,
              });
          })
          .catch(() => {
            if (live) set({ items: [], partial: true });
          }),
      250,
    );
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [call, query]);
  return results;
}
export function GlobalSearch({
  memoryAvailable = false,
  projects,
  t,
  enabled,
  choose,
  close,
  tools,
}: Props) {
  const field = useRef<HTMLInputElement>(null);
  const list = useId();
  const [value, edit] = useState("");
  const [composing, convert] = useState(false);
  const query = value.trim();
  const result = useResults(projects.rows, composing ? "" : query);
  const resultsWithoutSettings = choices(
    t,
    projects.rows,
    query,
    result.pages,
    enabled,
    !!tools,
  );
  const settingsChoices: Choice[] = query.trim()
    ? settingsResults(query, { memory: memoryAvailable })
        .flatMap((group) => group.items)
        .slice(0, 8)
        .map((setting) => ({
          id: "setting:" + setting.id + ":" + (setting.target ?? ""),
          setting,
          action: "settings",
          group: "globalActions",
          title: t(setting.target ?? sections[setting.id].title),
          detail: t("settings") + " · " + t(sections[setting.id].title),
        }))
    : [];
  const items = [...resultsWithoutSettings, ...settingsChoices];
  const local = useToolMatches(tools, composing ? "" : query);
  if (local) items.push(...local.items);
  const [cursor, select] = useState<string>();
  const available = items.filter((r) => !r.blocked);
  const current = available.find((r) => r.id === cursor) ?? available[0];
  const active = current && `${list}-${items.indexOf(current)}`;
  useEffect(() => {
    if (active)
      document.getElementById(active)?.scrollIntoView({ block: "nearest" });
  }, [active]);
  return (
    <Modal
      open
      label={t("globalSearch")}
      className="global-palette"
      onDismiss={close}
      initialFocus={field}
    >
      <div className="global-field">
        <Icon name="search" size={19} />
        <Input
          ref={field}
          role="combobox"
          aria-autocomplete="list"
          aria-expanded="true"
          aria-controls={list}
          aria-activedescendant={active}
          aria-label={t("globalSearch")}
          placeholder={t("globalPlaceholder")}
          autoComplete="off"
          value={value}
          onCompositionStart={() => convert(true)}
          onCompositionEnd={() => convert(false)}
          onChange={(e) => {
            edit(e.target.value);
            select(undefined);
          }}
          onKeyDown={(e) => {
            if (
              composing ||
              composingKey(e.nativeEvent) ||
              e.altKey ||
              e.ctrlKey ||
              e.metaKey
            )
              return;
            if (e.key === "Enter") {
              e.preventDefault();
              if (!e.repeat && current && !projects.pending) choose(current);
              return;
            }
            if (!current || (e.key !== "ArrowDown" && e.key !== "ArrowUp"))
              return;
            e.preventDefault();
            const i = available.indexOf(current);
            select(
              available[
                (i + (e.key === "ArrowDown" ? 1 : -1) + available.length) %
                  available.length
              ].id,
            );
          }}
        />
        <Button className="icon-button" aria-label={t("close")} onClick={close}>
          <Icon name="close" size={16} />
        </Button>
      </div>
      <div className="global-scroll">
        <div role="listbox" id={list} aria-label={t("globalSearch")}>
          {items.map((item, i) => (
            <div key={item.id} role="presentation">
              {items[i - 1]?.group !== item.group && (
                <div className="global-label" role="presentation">
                  {t(item.group)}
                </div>
              )}
              <Button
                role="option"
                id={`${list}-${i}`}
                aria-selected={item === current}
                tabIndex={-1}
                disabled={projects.pending || item.blocked}
                data-group={item.group}
                className="global-match"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => choose(item)}
              >
                <Icon
                  name={
                    item.project
                      ? "folder"
                      : item.target?.seq
                        ? "search"
                        : item.target
                          ? "layers"
                          : item.action === "settings"
                            ? "settings"
                            : item.action === "newConversation"
                              ? "compose"
                              : item.action === "addProject"
                                ? "plus"
                                : item.action === "globalFind"
                                  ? "search"
                                  : "terminal"
                  }
                  size={16}
                />
                <span dir="auto" title={item.title}>
                  {item.title}
                </span>
                {item.detail && (
                  <small title={item.detail}>{item.detail}</small>
                )}
              </Button>
            </div>
          ))}
        </div>
        <div className="global-status" role="status">
          {!result.valid
            ? t("messageQueryLimit")
            : result.busy
              ? t("globalBusy")
              : result.failed || local?.partial
                ? t("globalPartial")
                : !items.length && !result.more
                  ? t("globalEmpty")
                  : null}
        </div>
        {!result.busy && result.failed && (
          <Button className="global-next" onClick={result.retry}>
            {t("globalRetry")}
          </Button>
        )}
        {!result.busy && result.more && (
          <Button className="global-next" onClick={result.next}>
            {t("globalMore")}
          </Button>
        )}
      </div>
      <footer>{t("globalHint")}</footer>
    </Modal>
  );
}
