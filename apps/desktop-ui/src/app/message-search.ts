import {
  isMessageSearchPage,
  type MessageHit,
  type MessageSearchPage,
} from "@corax/protocol";
import { sameProject } from "../runner/workspace.js";

export type SearchMessages = (
  query: string,
  before?: number,
) => Promise<MessageSearchPage>;
export type SearchState = {
  phase: "loading" | "ready" | "failed";
  hits: MessageHit[];
  before?: number;
};

// Search cursors are event sequences, never conversation-list positions.
export function mergeMessageHits(
  workspace: string,
  page: MessageSearchPage,
  previous?: SearchState,
): SearchState {
  const before = previous?.before ?? Infinity;
  if (
    !isMessageSearchPage(page) ||
    !sameProject(workspace, page.workspace) ||
    (page.nextBefore !== undefined && page.nextBefore >= before) ||
    page.hits.some((hit) => hit.seq >= before)
  )
    throw Error("history_unavailable");
  const hits = new Map(previous?.hits.map((hit) => [hit.id, hit]));
  for (const hit of page.hits) {
    const known = hits.get(hit.id);
    if (known && known.threadId !== hit.threadId)
      throw Error("history_unavailable");
    if (!known) hits.set(hit.id, hit);
  }
  return { phase: "ready", hits: [...hits.values()], before: page.nextBefore };
}
