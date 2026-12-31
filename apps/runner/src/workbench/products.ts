import { randomUUID } from "node:crypto";
import {
  isProducts,
  type StudioRequest,
  type StudioResult,
} from "@corax/protocol";
import { publicThrough } from "./fork.js";
import { makeWorkspaceId } from "../persistence/session-repository.js";
import type { PersistenceStore } from "../persistence/store-port.js";
import { redactSensitiveText } from "../security/redaction.js";
export function products(
  store: PersistenceStore,
  root: string,
  q: Extract<
    StudioRequest,
    { kind: "library" | "createProduct" | "reviseProduct" | "removeProduct" }
  >,
): StudioResult {
  const owner = makeWorkspaceId(root),
    db = store.desk!,
    key = "products-v1";
  const { items, revision } = db.get(owner, key) ?? { items: [], revision: 0 };
  if (
    !isProducts(items) ||
    typeof revision !== "number" ||
    !Number.isSafeInteger(revision)
  )
    throw Error("desk_invalid");
  if (q.kind === "library") return { kind: q.kind, items, revision };
  if (revision !== q.revision) throw Error("desk_conflict");
  const id = q.kind === "createProduct" ? randomUUID() : q.id;
  const at = Date.now();
  if (q.kind === "createProduct") {
    const { last } = publicThrough(store, root, q.anchor, true);
    items.unshift({
      id,
      anchor: q.anchor,
      title: q.title.trim(),
      format: q.format,
      versions: [{ at, text: last.text, note: "" }],
    });
  } else {
    const index = items.findIndex((v) => v.id === q.id);
    if (index < 0) throw Error("desk_scope");
    if (q.kind === "removeProduct") items.splice(index, 1);
    else {
      if (items[index].versions.at(-1)?.text === q.text)
        throw Error("desk_conflict");
      items[index].versions.push({ at, text: q.text, note: q.note });
    }
  }
  if (
    !isProducts(items) ||
    Buffer.byteLength(JSON.stringify(items)) > 380 * 1024
  )
    throw Error("desk_limit");
  for (const item of items) {
    for (const value of [
      item.title,
      ...item.versions.flatMap((v) => [v.note, v.text]),
    ])
      if (redactSensitiveText(value, 65536) !== value)
        throw Error("desk_scope");
  }
  db.set(owner, key, { items, revision: revision + 1 }, revision);
  return { kind: q.kind, id };
}
