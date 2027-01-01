import { useEffect, useState } from "react";
import { Button } from "@base-ui/react/button";
import { type Product, type ChangeSet } from "@corax/protocol";
import { AuxiliaryModels } from "./AuxiliaryModels.js";
import { packTransfer } from "./transfer-budget.js";
import type { StudioProps } from "./types.js";
export function Transfer({
  t,
  call,
  recipient,
  providers,
  conversation: c,
  attach,
  existing,
  fail,
}: StudioProps) {
  const [mode, select] = useState<"Auto" | "More" | "Pick">("Auto"),
    [picked, pick] = useState<string[]>([]),
    [docs, set] = useState<Product[]>([]),
    [changes, show] = useState<ChangeSet>();
  useEffect(() => {
    let active = true;
    void call({ kind: "library" })
      .then((r) => {
        if (active) set(r.items);
      })
      .catch(() => {
        if (active) fail("studioFailure");
      });
    if (c.sessionId)
      void call({ kind: "review", group: c.sessionId })
        .then((r) => {
          if (active) show(r.changes);
        })
        .catch(() => {});
    return () => {
      active = false;
    };
  }, [call, c.sessionId, fail]);
  const history = c.messages
    .filter(
      (m) =>
        m.role !== "system" &&
        m.id !== c.pendingLocalSend?.id &&
        m.firstSeq &&
        !m.incomplete &&
        !m.delivery &&
        !m.streaming &&
        !m.compaction &&
        m.text.trim(),
    )
    .map((m) => ({
      key: `${m.firstSeq}:${m.id}`,
      label: t(m.role === "user" ? "you" : "assistantReply"),
      text: m.text,
    }));
  const list = [
    ...history,
    ...docs.map((d) => ({
      key: d.id,
      label: d.title + " v" + d.versions.length,
      text: d.versions.at(-1)!.text,
    })),
  ];
  const selected =
    mode === "Pick"
      ? list.filter((m) => picked.includes(m.key))
      : mode === "More"
        ? history.slice(-16)
        : history.length > 5
          ? [history[0], ...history.slice(-4)]
          : history;
  const tests =
    c.implementations
      ?.filter((i) => i.sessionId === c.sessionId)
      .flatMap((i) =>
        i.tests === "unknown"
          ? []
          : i.tests.map((s) => `${s.path} · ${s.exitCode}`),
      )
      .slice(-8) ?? [];
  const support =
    mode === "Auto"
      ? [
          changes?.files.length
            ? t("studioChange") +
              ": " +
              changes.files
                .slice(0, 20)
                .map((f) => f.path)
                .join(", ")
            : "",
          tests.length ? t("studioChecks") + ": " + tests.join(", ") : "",
        ]
          .filter(Boolean)
          .join("\n")
      : "";
  const cap = mode === "Auto" ? 650 : mode === "More" ? 1600 : 8192;
  const sources = support
    ? [{ label: t("studioChecksAndChanges"), text: support }, ...selected]
    : selected;
  const { preview, truncated } = packTransfer(
    sources,
    existing,
    t("studiotransfer"),
    cap,
  );
  return (
    <>
      <strong>
        {t("studioReceiver")} · {recipient || t("studioUnknown")}
      </strong>
      <small>{t("studioReference")}</small>
      <div className="studio-bar">
        {(["Auto", "More", "Pick"] as const).map((k) => (
          <Button aria-pressed={mode === k} key={k} onClick={() => select(k)}>
            {t(`studio${k}`)}
          </Button>
        ))}
      </div>
      {mode === "Pick" &&
        list.map((m) => (
          <Button
            key={m.key}
            aria-pressed={picked.includes(m.key)}
            onClick={() =>
              pick((p) =>
                p.includes(m.key)
                  ? p.filter((k) => k !== m.key)
                  : [...p, m.key],
              )
            }
          >
            {m.label} · {m.text.slice(0, 84)}
          </Button>
        ))}
      <strong>{t("studioPreview")}</strong>
      <pre>{preview || t(sources.length ? "studioLimit" : "studioEmpty")}</pre>
      <small>
        {t("studioEstimate")} ≈{" "}
        {Math.ceil(new TextEncoder().encode(preview).length / 3)}
      </small>
      {(truncated ||
        (mode === "Auto" &&
          (changes?.partial || (changes?.files.length ?? 0) > 20)) ||
        (mode !== "Pick" && history.length > selected.length)) && (
        <small>{t("nativeTruncated")}</small>
      )}
      <Button
        className="studio-primary"
        disabled={!preview}
        onClick={() => attach(preview)}
      >
        {t("studioAttach")}
      </Button>
      {preview && (
        <AuxiliaryModels
          key={JSON.stringify([
            c.sessionId,
            preview,
            providers?.managed?.revision,
          ])}
          t={t}
          call={call}
          initial={preview}
          only="summary"
          providers={providers}
        />
      )}
    </>
  );
}
