import { Button } from "@base-ui/react/button";
import { useLayoutEffect, useRef, useState } from "react";
import { isMessageQuery } from "@corax/protocol";
import {
  mergeMessageHits,
  type SearchState,
  type SearchMessages,
} from "../app/message-search.js";
import type { Text } from "../app/workbench.js";
import { useTimestamp } from "../features/preferences/runtime.js";
import { Icon } from "./Icon.js";

export function useMessageLookup(
  input: string,
  workspace: string | undefined,
  lookup: SearchMessages | undefined,
) {
  const [state, setState] = useState<SearchState>();
  const generation = useRef(0);
  const pending = useRef(false);
  const query = input.trim();
  useLayoutEffect(() => {
    setState(undefined);
    pending.current = false;
    return () => {
      generation.current++;
    };
  }, [input, workspace, lookup]);
  function clear() {
    generation.current++;
    pending.current = false;
    setState(undefined);
  }
  async function run(more = false) {
    if (!workspace || !lookup || !isMessageQuery(query) || pending.current)
      return;
    const previous = more ? state : undefined;
    const request = ++generation.current;
    pending.current = true;
    const loading = {
      ...previous,
      phase: "loading",
      hits: previous?.hits ?? [],
    } as const;
    setState(loading);
    try {
      const page = await lookup(query, previous?.before);
      if (request === generation.current)
        setState(mergeMessageHits(workspace, page, previous));
    } catch {
      if (request === generation.current)
        setState({ ...loading, phase: "failed" });
    } finally {
      if (request === generation.current) pending.current = false;
    }
  }
  return { state, clear, run, valid: isMessageQuery(query) };
}

type LookupProps = {
  t: Text;
  lookup: ReturnType<typeof useMessageLookup>;
  selected?: string;
  disabled: boolean;
  onChoose: (id: string, threadId: string) => void;
  onBack: () => void;
};
export function MessageLookup({
  t,
  lookup,
  selected,
  disabled,
  onChoose,
  onBack,
}: LookupProps) {
  const timestamp = useTimestamp();
  const { state, run, valid } = lookup;
  if (!state)
    return valid ? (
      <Button
        className="lookup-start"
        type="button"
        disabled={disabled}
        onClick={() => void run()}
      >
        <Icon name="search" size={14} />
        {t("searchMyMessages")}
      </Button>
    ) : (
      <p role="status" className="sidebar-empty-history">
        {t("messageQueryLimit")}
      </p>
    );
  return (
    <section className="message-lookup" aria-label={t("searchMyMessages")}>
      <div className="lookup-heading">
        <strong>{t("myMessageMatches")}</strong>
        <Button type="button" onClick={onBack}>
          {t("backToThreads")}
        </Button>
      </div>
      {state.hits.map((hit) => (
        <Button
          type="button"
          className="message-hit"
          key={hit.id}
          disabled={disabled || hit.id === selected}
          aria-current={hit.id === selected ? "page" : undefined}
          onClick={() => onChoose(hit.id, hit.threadId)}
        >
          <span dir="auto">{hit.excerpt}</span>
          <time dateTime={hit.occurredAt}>
            {timestamp(hit.occurredAt, true)}
          </time>
        </Button>
      ))}
      {state.phase === "loading" && (
        <p role="status">{t("searchingMyMessages")}</p>
      )}
      {state.phase === "failed" && (
        <p role="alert">{t("messageLookupFailed")}</p>
      )}
      {state.phase === "ready" && (
        <p role="status">
          {state.hits.length
            ? t("messageMatchCount").replace(
                "{count}",
                String(state.hits.length),
              )
            : t(state.before ? "messageLookupPartial" : "noMessageMatches")}
        </p>
      )}
      {state.phase !== "loading" &&
        (state.before || state.phase === "failed") && (
          <Button
            type="button"
            className="lookup-next"
            disabled={disabled}
            onClick={() => void run(true)}
          >
            {t(
              state.phase === "failed"
                ? "retryMessageLookup"
                : "searchOlderMessages",
            )}
          </Button>
        )}
    </section>
  );
}
