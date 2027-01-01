import { useEffect, useState, useRef } from "react";
import { Button } from "@base-ui/react/button";
import { Input } from "@base-ui/react/input";
import { editors, type TerminalTab, type DeskResult } from "@corax/protocol";
import { Dropdown } from "../../components/ui/Dropdown.js";
import type { StudioProps } from "./types.js";
import { AuxiliaryModels } from "./AuxiliaryModels.js";
import { locations } from "./locations.js";
export function Terminal({
  call,
  t,
  fail,
  target,
  busy,
  editor,
  setEditor,
  root,
  attach,
  providers,
  review,
}: StudioProps) {
  const [tabs, list] = useState<TerminalTab[]>([]),
    [tab, select] = useState<string>(),
    [command, edit] = useState(target.command ?? ""),
    [pending, wait] = useState(false),
    [selection, pick] = useState(""),
    [file, path] = useState(target.file ?? ""),
    [line, locate] = useState(String(target.line ?? 1));
  const [proposal, preview] =
    useState<Extract<DeskResult, { kind: "prepareShell" }>>();
  const output = useRef<HTMLPreElement>(null);
  const [epoch, bump] = useState(0);
  const current = tabs.find((x) => x.id === tab);
  const running = current?.state === "running";
  useEffect(() => {
    let active = true,
      timer: ReturnType<typeof setTimeout>;
    async function load() {
      try {
        const r = await call({ kind: "terminals" });
        if (!active) return;
        list(r.tabs);
        select((id) => id ?? (target.command ? "" : (r.tabs.at(-1)?.id ?? "")));
        if (r.tabs.some((x) => x.state === "running"))
          timer = setTimeout(load, 700);
      } catch {
        if (active) fail("studioFailure");
      }
    }
    void load();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [epoch, call, fail, target.command]);
  useEffect(() => {
    const el = output.current;
    if (el && !selection) el.scrollTop = el.scrollHeight;
  }, [current?.output, selection]);
  function switchTo(id: string) {
    select(id);
    pick("");
    preview(undefined);
  }
  async function run(
    action: "prepare" | "execute" | "stop" | "clear" | "close",
  ) {
    if (pending) return;
    wait(true);
    fail();
    try {
      if (action === "prepare") {
        const p = await call({ kind: "prepareShell", command, tab: tab ?? "" });
        if (p.command !== command || p.cwd !== root || (tab && p.tab !== tab))
          throw Error();
        preview(p);
      } else if (action === "execute" && proposal) {
        preview(undefined);
        const r = await call({ kind: "runShell", ticket: proposal.ticket });
        switchTo(r.id);
        edit("");
      } else if (tab && action !== "execute") {
        await call({ kind: "tab", tab, action });
        pick("");
        if (action === "close") select(undefined);
      }
    } catch {
      fail(action === "execute" ? "deskUnknown" : "studioFailure");
    } finally {
      wait(false);
      bump((n) => n + 1);
    }
  }
  const links = [
    ...new Set(
      current?.output.match(
        /https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\]):\d+(?:\/[\w./-]*)?/g,
      ),
    ),
  ].slice(0, 6);
  function launch(path: string, line: number) {
    void call({ kind: "openLocal", path, line, editor }).catch(() =>
      fail("studioFailure"),
    );
  }
  function selected() {
    const s = window.getSelection();
    if (
      s &&
      output.current?.contains(s.anchorNode) &&
      output.current.contains(s.focusNode)
    )
      pick(s.toString());
  }
  return (
    <>
      <div className="studio-bar">
        {tabs.map((x, i) => (
          <Button
            key={x.id}
            aria-pressed={x.id === tab}
            disabled={pending}
            onClick={() => switchTo(x.id)}
          >
            {t("studioterminal")} {i + 1} {x.state === "running" ? "●" : ""}
          </Button>
        ))}
        <Button
          disabled={pending || tabs.length >= 6}
          onClick={() => switchTo("")}
        >
          ＋ {t("studioNew")}
        </Button>
        {current && (
          <>
            <small>
              {running
                ? t("studioRunning")
                : current.exit === null
                  ? t("studioUnknown")
                  : t("studioExit") + " " + current.exit}
            </small>
            {running && (
              <Button disabled={pending} onClick={() => void run("stop")}>
                {t("studioStop")}
              </Button>
            )}
            <Button disabled={pending} onClick={() => void run("clear")}>
              {t("studioClear")}
            </Button>
            <Button disabled={pending} onClick={() => void run("close")}>
              {t("close")}
            </Button>
          </>
        )}
        <Button onClick={review}>{t("deskReview")}</Button>
      </div>
      <pre
        className="studio-output"
        tabIndex={0}
        ref={output}
        onMouseUp={selected}
        onKeyUp={selected}
      >
        {current?.cut ? t("studioPartial") + "\n" : ""}
        {current?.output || root}
      </pre>
      {selection.trim() && (
        <AuxiliaryModels
          key={JSON.stringify([tab, selection, providers?.managed?.revision])}
          t={t}
          call={call}
          initial={selection}
          only="tool"
          providers={providers}
        />
      )}
      <div className="studio-bar">
        {selection ? (
          <>
            <Button
              onClick={() =>
                void navigator.clipboard
                  .writeText(selection)
                  .catch(() => fail("studioFailure"))
              }
            >
              {t("studioCopy")}
            </Button>
            {(["studioQuote", "studioExplain", "studioRepair"] as const).map(
              (k) => (
                <Button
                  key={k}
                  onClick={() =>
                    attach(selection, k === "studioQuote" ? undefined : t(k))
                  }
                >
                  {t(k)}
                </Button>
              ),
            )}
          </>
        ) : (
          <small>{t("studioSelect")}</small>
        )}
        {links.map((url) => (
          <span className="studio-bar" key={url}>
            <Button
              onClick={() =>
                void call({ kind: "browseLocal", url }).catch(() =>
                  fail("studioFailure"),
                )
              }
            >
              {url}
            </Button>
            <Button
              aria-label={t("studioCopy") + " " + url}
              onClick={() =>
                void navigator.clipboard
                  .writeText(url)
                  .catch(() => fail("studioFailure"))
              }
            >
              {t("studioCopy")}
            </Button>
          </span>
        ))}
        {locations(current?.output ?? "", root).map((ref) => {
          const [p, n] = ref.split(":");
          return (
            <Button key={ref} onClick={() => launch(p, Number(n))}>
              {ref}
            </Button>
          );
        })}
      </div>
      {proposal ? (
        <section>
          <code>
            {proposal.cwd} · {proposal.shell}
          </code>
          <pre>{proposal.command}</pre>
          <div className="studio-bar">
            <Button onClick={() => preview(undefined)}>
              {t("studioCancel")}
            </Button>
            <Button
              className="studio-primary"
              disabled={pending || busy}
              onClick={() => void run("execute")}
            >
              {t("studioExecute")}
            </Button>
          </div>
        </section>
      ) : (
        <div className="studio-bar">
          <Input
            value={command}
            aria-label={t("studioCommand")}
            placeholder={t("studioCommand")}
            disabled={pending}
            onChange={(e) => edit(e.target.value)}
            onKeyDown={(e) => {
              if (
                e.key === "Enter" &&
                !e.nativeEvent.isComposing &&
                !busy &&
                !running &&
                command.trim()
              )
                void run("prepare");
            }}
          />
          <Button
            className="studio-primary"
            disabled={pending || busy || running || !command.trim()}
            onClick={() => void run("prepare")}
          >
            {t("studioPrepare")}
          </Button>
        </div>
      )}
      <div className="studio-bar">
        <small>{t("studioPathHint")}</small>
        <Dropdown
          label={t("studioEditor")}
          value={editor}
          options={editors.map((value) => ({
            value,
            label: value === "system" ? t("studioSystem") : value,
          }))}
          onChange={setEditor}
        />
        <Input
          placeholder={t("studioFile")}
          aria-label={t("studioFile")}
          value={file}
          onChange={(e) => path(e.target.value)}
        />
        <Input
          className="studio-number"
          type="number"
          min="1"
          value={line}
          aria-label={t("studioLine")}
          onChange={(e) => locate(e.target.value)}
        />
        <Button disabled={!file} onClick={() => launch(file, Number(line))}>
          {t("studioOpen")}
        </Button>
      </div>
    </>
  );
}
