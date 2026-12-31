import { Field } from "@base-ui/react/field";
import { Disclosure, DisclosureTitle } from "../../components/ui/Disclosure.js";
import { useEffect, useState } from "react";
import { Button } from "@base-ui/react/button";
import { Input } from "@base-ui/react/input";
import { invoke } from "@tauri-apps/api/core";
import {
  documentKinds,
  type DocumentKind,
  type DeskResult,
  type Product,
  type DeskRequest,
} from "@corax/protocol";
import { MessageContent } from "../../components/MessageContent.js";
import { Dropdown } from "../../components/ui/Dropdown.js";
import type { StudioProps } from "./types.js";
function Compare({ before, after }: { before: string; after: string }) {
  const a = before.split("\n"),
    b = after.split("\n");
  let i = 0,
    end = 0;
  while (i < Math.min(a.length, b.length) && a[i] === b[i]) i++;
  while (
    end < Math.min(a.length, b.length) - i &&
    a[a.length - 1 - end] === b[b.length - 1 - end]
  )
    end++;
  return (
    <pre>
      <del>
        {a
          .slice(i, a.length - end)
          .map((s, k) => `− ${k + i + 1}  ${s}\n`)
          .join("")}
      </del>
      <ins>
        {b
          .slice(i, b.length - end)
          .map((s, k) => `+ ${k + i + 1}  ${s}\n`)
          .join("")}
      </ins>
    </pre>
  );
}
function SaveSource({
  p,
  save,
  disabled,
}: {
  p: StudioProps;
  save: (title: string, format: DocumentKind) => void;
  disabled: boolean;
}) {
  const { target, t, memory, fail } = p,
    source = target.source!;
  const [title, name] = useState(
    source.text
      .trim()
      .split("\n")[0]
      .replace(/^#+\s*/, "")
      .slice(0, 60),
  );
  const [format, setFormat] = useState<DocumentKind>("document");
  const [key, setKey] = useState(""),
    [value, write] = useState(source.text.replace(/\s+/gu, " ").slice(0, 512)),
    [days, ttl] = useState("30"),
    [candidate, set] = useState(""),
    [busy, wait] = useState(false);
  async function propose() {
    wait(true);
    fail();
    try {
      const rows = await memory(
        candidate
          ? { type: "memory.confirm", id: candidate, native: true }
          : {
              type: "memory.propose",
              native: true,
              sessionId: source.anchor.group,
              scope: "project",
              anchor: source.anchor,
              key,
              value,
              days: Number(days),
            },
      );
      const row = rows.find(
        (r) =>
          r.scope === "project" &&
          r.key === key &&
          r.value === value &&
          r.state === (candidate ? "active" : "candidate") &&
          r.provenance ===
            `message:${source.anchor.group}:${source.anchor.seq}:${source.anchor.message}`,
      );
      if (!row) throw Error();
      set(candidate ? "done" : row.id);
    } catch {
      fail("studioFailure");
    } finally {
      wait(false);
    }
  }
  return (
    <section>
      <strong>{t("studioSaveAs")}</strong>
      <Input
        aria-label={t("studioTitle")}
        maxLength={100}
        value={title}
        onChange={(e) => name(e.target.value)}
      />
      <div className="studio-bar">
        <Dropdown
          label={t("studioKind")}
          value={format}
          options={documentKinds.map((value) => ({
            value,
            label: t(`studio${value}`),
          }))}
          onChange={setFormat}
        />
        <Button
          className="studio-primary"
          disabled={disabled || !title.trim()}
          onClick={() => save(title, format)}
        >
          {t("studioSave")}
        </Button>
      </div>
      <Disclosure>
        <DisclosureTitle>{t("studioMemory")}</DisclosureTitle>
        <p>{t("studioMemoryHelp")}</p>
        <Input
          aria-label={t("studioMemoryKey")}
          placeholder={t("studioMemoryKey")}
          value={key}
          disabled={busy || !!candidate}
          onChange={(e) => setKey(e.target.value)}
        />
        <Field.Root>
          <Field.Control
            render={
              <textarea
                aria-label={t("studioMemory")}
                value={value}
                maxLength={512}
                disabled={busy || !!candidate}
                onChange={(e) => write(e.target.value)}
              />
            }
          />
        </Field.Root>
        <label>
          {t("studioDays")}
          <Input
            type="number"
            min="1"
            max="365"
            disabled={busy || !!candidate}
            value={days}
            onChange={(e) => ttl(e.target.value)}
          />
        </label>
        <Button
          disabled={busy || candidate === "done" || !key || !value.trim()}
          onClick={() => void propose()}
        >
          {t(
            candidate === "done"
              ? "studioSaved"
              : candidate
                ? "studioConfirm"
                : "studioMemory",
          )}
        </Button>
      </Disclosure>
    </section>
  );
}
type Change = Extract<
  DeskRequest,
  { kind: "createProduct" | "reviseProduct" | "removeProduct" }
>;
export function Library(p: StudioProps) {
  const { call, t, fail, target } = p;
  const [page, set] = useState<Extract<DeskResult, { kind: "library" }>>(),
    [id, choose] = useState(target.product ?? ""),
    [search, filter] = useState(""),
    [busy, wait] = useState(false),
    [created, mark] = useState(false),
    [reload, bump] = useState(0);
  useEffect(() => {
    let alive = true;
    void call({ kind: "library" })
      .then((v) => {
        if (alive) set(v);
      })
      .catch(() => {
        if (alive) fail("studioFailure");
      });
    return () => {
      alive = false;
    };
  }, [call, fail, reload]);
  async function save(change: Change) {
    if (busy) return;
    wait(true);
    fail();
    try {
      const r = await call(change);
      if (change.kind === "createProduct") mark(true);
      choose(change.kind === "removeProduct" ? "" : r.id);
      bump((n) => n + 1);
    } catch (e) {
      fail(
        e instanceof Error && e.message === "desk_limit"
          ? "studioLimit"
          : e instanceof Error && e.message === "desk_conflict"
            ? "deskConflict"
            : "studioFailure",
      );
    } finally {
      wait(false);
    }
  }
  if (!page) return <small>{t("studioWorking")}</small>;
  const selected = page.items.find((i) => i.id === id);
  if (selected)
    return (
      <Reader
        key={id + ":" + page.revision}
        p={p}
        product={selected}
        busy={busy}
        back={() => choose("")}
        save={(text, note) =>
          void save({
            kind: "reviseProduct",
            id,
            text,
            note,
            revision: page.revision,
          })
        }
        remove={() =>
          void save({ kind: "removeProduct", id, revision: page.revision })
        }
      />
    );
  const found = page.items.filter((o) =>
    (o.title + " " + o.versions.at(-1)?.text)
      .toLowerCase()
      .includes(search.toLowerCase()),
  );
  return (
    <>
      {target.source && !created && (
        <SaveSource
          p={p}
          disabled={busy}
          save={(title, format) =>
            void save({
              kind: "createProduct",
              title,
              format,
              anchor: target.source!.anchor,
              revision: page.revision,
            })
          }
        />
      )}
      <Input
        value={search}
        placeholder={t("studioSearch")}
        aria-label={t("studioSearch")}
        onChange={(e) => filter(e.target.value)}
      />
      {!found.length && <small>{t("studioEmpty")}</small>}
      {found.map((o) => (
        <Button className="studio-row" key={o.id} onClick={() => choose(o.id)}>
          <strong>{o.title}</strong>
          <small>
            {t(`studio${o.format}`)} · v{o.versions.length} ·{" "}
            {new Date(o.versions.at(-1)!.at).toLocaleString()}
          </small>
        </Button>
      ))}
    </>
  );
}
function Reader({
  p,
  product: o,
  busy,
  back,
  save,
  remove,
}: {
  p: StudioProps;
  product: Product;
  busy: boolean;
  back: () => void;
  save: (text: string, note: string) => void;
  remove: () => void;
}) {
  const { t, attach, fail, visit } = p,
    last = o.versions.length - 1;
  const [index, pick] = useState(last),
    [edit, editing] = useState(false),
    [compare, diff] = useState(false),
    [confirm, ask] = useState(false),
    [text, write] = useState(o.versions[last].text),
    [note, describe] = useState("");
  const v = o.versions[index];
  async function exportFile() {
    try {
      const result = await invoke<unknown>("save_answer_markdown", {
        text: v.text,
      });
      if (result !== false)
        fail(result === true ? "answerSaved" : "answerSaveFailed");
    } catch {
      fail("answerSaveFailed");
    }
  }
  return (
    <>
      <div className="studio-bar">
        <Button onClick={back}>← {t("studiolibrary")}</Button>
        <strong>{o.title}</strong>
      </div>
      <div className="studio-bar">
        <Dropdown
          label={t("studioHistory")}
          disabled={edit}
          value={index}
          options={o.versions
            .map((e, value) => ({
              value,
              label: `v${value + 1} · ${new Date(e.at).toLocaleString()}`,
            }))
            .reverse()}
          onChange={(n) => {
            pick(n);
            diff(false);
            ask(false);
          }}
        />
        <Button disabled={p.busy} onClick={() => visit(o.anchor)}>
          {t("studioSource")} ↗
        </Button>
      </div>
      <small>
        {t("studioUnverified")} · {v.note || t("studioSource")}
      </small>
      {edit ? (
        <>
          <Field.Root>
            <Field.Control
              render={
                <textarea
                  aria-label={t("studioEdit")}
                  maxLength={65536}
                  value={text}
                  onChange={(e) => write(e.target.value)}
                />
              }
            />
          </Field.Root>
          <Input
            aria-label={t("studioNote")}
            placeholder={t("studioNote")}
            maxLength={160}
            value={note}
            onChange={(e) => describe(e.target.value)}
          />
          <div className="studio-bar">
            <Button
              disabled={busy || !text.trim() || text === v.text || !note.trim()}
              onClick={() => save(text, note)}
            >
              {t("studioSave")}
            </Button>
            <Button onClick={() => editing(false)}>{t("studioCancel")}</Button>
          </div>
        </>
      ) : (
        <>
          <div className="studio-bar">
            {index > 0 && (
              <Button aria-pressed={compare} onClick={() => diff(!compare)}>
                {t("studioCompare")}
              </Button>
            )}
            {index === last ? (
              <Button onClick={() => editing(true)}>{t("studioEdit")}</Button>
            ) : (
              <Button
                disabled={busy || v.text === o.versions[last].text}
                onClick={() =>
                  save(v.text, `${t("studioRestore")} · v${index + 1}`)
                }
              >
                {t("studioRestore")}
              </Button>
            )}
            <Button
              onClick={() =>
                attach(
                  JSON.stringify({
                    title: o.title,
                    version: index + 1,
                    source: o.anchor,
                    text: v.text,
                  }),
                )
              }
            >
              {t("studioQuote")}
            </Button>
            <Button
              onClick={() =>
                void navigator.clipboard
                  .writeText(v.text)
                  .catch(() => fail("studioFailure"))
              }
            >
              {t("studioCopy")}
            </Button>
            <Button onClick={() => void exportFile()}>
              {t("studioExport")}
            </Button>
            <Button
              disabled={busy}
              onClick={() => (confirm ? remove() : ask(true))}
            >
              {t(confirm ? "studioConfirmRemove" : "studioRemove")}
            </Button>
          </div>
          {compare && index > 0 ? (
            <Compare before={o.versions[index - 1].text} after={v.text} />
          ) : (
            <div className="message-content studio-document">
              <MessageContent text={v.text} query="" markdown t={t} />
            </div>
          )}
        </>
      )}
    </>
  );
}
