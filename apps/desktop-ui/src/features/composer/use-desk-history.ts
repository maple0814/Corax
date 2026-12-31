import { useEffect, useState } from "react";
import type { DeskResult, PendingInput } from "@corax/protocol";
import type { CallDesk } from "./desk-client.js";
type Snapshot = Extract<DeskResult, { kind: "load" }>;
// Keep later edits writable after a failed save. A lost acknowledgement is not
// permission to replace a different writer's revision or to dispatch a message.
export class QueueWriter {
  private tail = Promise.resolve();
  private uncertain?: PendingInput[];
  constructor(
    readonly owner: CallDesk,
    private group: string,
    private thread: string,
    private revision: number,
  ) {}
  persist(input: PendingInput[], call = this.owner) {
    const items = input.map(({ id, target, text, materials }) => ({
      id,
      target,
      text,
      materials,
    }));
    const { group, thread } = this;
    const sync = this.tail.then(async () => {
      if (this.uncertain) {
        const actual = await call({ kind: "load", group, thread });
        if (actual.revision !== this.revision) {
          if (
            actual.revision !== this.revision + 1 ||
            JSON.stringify(actual.items) !== JSON.stringify(this.uncertain)
          )
            throw Error("desk_conflict");
          this.revision = actual.revision;
        }
      }
      this.uncertain = items;
      const saved = await call({
        kind: "save",
        group,
        thread,
        revision: this.revision,
        items,
      });
      if (saved.revision !== this.revision + 1) throw Error("desk_conflict");
      this.revision = saved.revision;
      this.uncertain = undefined;
    });
    this.tail = sync.catch(() => {});
    return sync;
  }
}
export function useDeskHistory(
  call: CallDesk,
  group: string | undefined,
  thread: string | undefined,
  ready: boolean,
  epoch: number,
) {
  const [data, set] = useState<{
    owner: CallDesk;
    value: Snapshot;
    writer: QueueWriter;
  }>();
  const [failure, fail] = useState<CallDesk>();
  const [refresh, bump] = useState(0);
  useEffect(() => {
    if (!ready || !group || !thread) return;
    let current = true;
    void call({ kind: "load", group, thread })
      .then((value) => {
        if (!current) return;
        fail(undefined);
        set((prev) => ({
          owner: call,
          value,
          writer:
            prev?.owner === call
              ? prev.writer
              : new QueueWriter(call, group, thread, value.revision),
        }));
      })
      .catch(() => {
        if (current) fail(() => call);
      });
    return () => {
      current = false;
    };
  }, [call, group, thread, ready, refresh, epoch]);
  const snapshot = data?.owner === call ? data.value : undefined;
  return {
    call,
    snapshot,
    failed: failure === call,
    async loadReferences(message: string) {
      if (!group || !thread) return;
      try {
        const result = await call({
          kind: "attachments",
          group,
          thread,
          message,
        });
        set((prev) =>
          prev?.owner !== call
            ? prev
            : {
                ...prev,
                value: {
                  ...prev.value,
                  references: [
                    { id: message, items: result.items },
                    ...prev.value.references.filter((r) => r.id !== message),
                  ].slice(0, 64),
                },
              },
        );
      } catch {
        fail(() => call);
      }
    },
    reload: () => bump((x) => x + 1),
    writer: data?.owner === call ? data.writer : undefined,
  };
}
export type DeskHistory = ReturnType<typeof useDeskHistory>;
