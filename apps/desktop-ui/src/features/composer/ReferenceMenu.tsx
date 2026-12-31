import { useLayoutEffect, useEffect, useRef, useState } from "react";
import { Button } from "@base-ui/react/button";
import type { Localized } from "../../app/workbench.js";
import type { ConversationUiState } from "../../app/conversation-state.js";
import type { DeskControl } from "./desk-control.js";
import type { MaterialsControl } from "./use-materials.js";
import { Icon } from "../../components/Icon.js";
export function mention(draft: string) {
  return !draft.trimStart().startsWith("/")
    ? draft.match(/(?:^|\s)@([^@\s]*)$/u)?.[1]
    : undefined;
}
export function ReferenceMenu({
  t,
  api,
  draft,
  setDraft,
  materials,
  conversation,
  focus,
}: Localized & {
  api: DeskControl;
  draft: string;
  setDraft: (s: string) => void;
  materials: MaterialsControl;
  conversation: ConversationUiState;
  focus: () => void;
}) {
  const [dir, change] = useState("");
  const [error, fail] = useState(false);
  const [rows, set] = useState<{ name: string; dir: boolean }[]>([]);
  const live = useRef(false);
  const generation = useRef(0);
  useLayoutEffect(() => {
    generation.current++;
  }, [draft, dir, api.call]);
  const query = mention(draft)?.toLowerCase();
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  useEffect(() => {
    let current = true;
    set([]);
    fail(false);
    void api
      .call({ kind: "paths", dir })
      .then((res) => {
        if (current) set(res.entries);
      })
      .catch(() => {
        if (current) fail(true);
      });
    return () => {
      current = false;
    };
  }, [api.call, dir]);
  const matches = (name: string) => name.toLowerCase().includes(query ?? "");
  const close = () => {
    setDraft(draft.slice(0, draft.lastIndexOf("@")));
    focus();
  };
  const read = async (path: string) => {
    try {
      const at = ++generation.current;
      const result = await api.call({ kind: "read", path });
      if (live.current && at === generation.current) {
        materials.add([result.item]);
        close();
      }
    } catch {
      if (live.current) fail(true);
    }
  };
  const local = conversation.messages
    .filter(
      (m) =>
        m.role !== "system" &&
        !m.streaming &&
        !m.delivery &&
        !m.incomplete &&
        m.text &&
        matches(m.text),
    )
    .slice(-10)
    .reverse();
  const outputs = conversation.activities
    .filter((a) => a.execution?.output && matches(a.execution.output))
    .slice(-6);
  return (
    <div
      className="reference-menu"
      role="group"
      aria-label={t("composerMaterials")}
    >
      <div>
        <strong>
          {t("deskFiles")} {dir}
        </strong>
        <Button type="button" onClick={close}>
          {t("close")}
        </Button>
      </div>
      {error && <p role="alert">{t("deskReadError")}</p>}
      {dir && (
        <Button
          type="button"
          onClick={() => change(dir.split("/").slice(0, -1).join("/"))}
        >
          ..
        </Button>
      )}
      {rows
        .filter((row) => matches(row.name))
        .map((row) => {
          const path = dir ? dir + "/" + row.name : row.name;
          return (
            <div key={path}>
              <Button
                type="button"
                onClick={() => (row.dir ? change(path) : void read(path))}
              >
                <Icon name={row.dir ? "folder" : "paperclip"} size={14} />
                {row.name}
              </Button>
              {row.dir && (
                <Button type="button" onClick={() => void read(path)}>
                  {t("deskDirectory")}
                </Button>
              )}
            </div>
          );
        })}
      {!!local.length && <strong>{t("deskMessages")}</strong>}
      {local.map((m) => (
        <Button
          key={m.id}
          type="button"
          onClick={() => {
            materials.add([
              {
                kind: "message",
                version: 1,
                label: t(m.role === "user" ? "you" : "assistantReply"),
                text: m.text,
              },
            ]);
            close();
          }}
        >
          {m.text.slice(0, 100)}
        </Button>
      ))}
      {conversation.implementations
        ?.filter(
          (r) =>
            r.sessionId === conversation.sessionId &&
            (matches(r.id) || r.files.some((f) => matches(f.path))),
        )
        .slice(-6)
        .map((r) => (
          <Button
            type="button"
            key={r.id}
            onClick={() => {
              const { id, basis, files, tests, changes, gaps } = r;
              materials.add([
                {
                  kind: "message",
                  version: 1,
                  label: t("deskArtifact"),
                  text: JSON.stringify({
                    id,
                    basis,
                    files,
                    tests,
                    changes,
                    gaps,
                  }),
                },
              ]);
              close();
            }}
          >
            {t("deskArtifact")} · {r.files[0]?.path ?? r.id} · {r.createdAt}
          </Button>
        ))}
      {outputs.map((a) => (
        <Button
          type="button"
          key={a.id}
          onClick={() => {
            materials.add([
              {
                kind: "message",
                version: 1,
                label: t("deskOutput"),
                text: a.execution!.output,
              },
            ]);
            close();
          }}
        >
          {t("deskOutput")} · {a.execution!.output.slice(0, 60)}
        </Button>
      ))}
      <strong>{t("deskChats")}</strong>
      {api.sessions
        .filter(
          (s) => s.id !== conversation.sessionId && matches(s.title ?? s.id),
        )
        .map((s) => (
          <Button
            key={s.id}
            type="button"
            onClick={async () => {
              try {
                const at = ++generation.current;
                const text = await api.excerpt(s);
                if (live.current && at === generation.current) {
                  materials.add([
                    {
                      kind: "message",
                      version: 1,
                      label: t("deskChats"),
                      text,
                    },
                  ]);
                  close();
                }
              } catch {
                if (live.current) fail(true);
              }
            }}
          >
            {s.title ?? s.id}
          </Button>
        ))}
    </div>
  );
}
