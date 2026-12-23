import { useEffect, useRef, useState } from "react";
import type { Localized } from "../../app/workbench.js";
import {
  memoryScopes,
  type MemoryScope,
  type MemoryRecord,
  type MemoryCommand,
} from "@corax/protocol";
import "./memory.css";
export type MemoryApi = (command: MemoryCommand) => Promise<MemoryRecord[]>;
export function MemoryInspector({
  api,
  t,
  sessionId,
}: Localized & { api: MemoryApi; sessionId?: string }) {
  const [records, setRecords] = useState<MemoryRecord[]>([]);
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(true);
  const [scope, setScope] = useState<MemoryScope>("project");
  const [key, setKey] = useState("");
  const [value, setValue] = useState("");
  const [days, setDays] = useState(90);
  const version = useRef(0);
  async function act(cmd: MemoryCommand) {
    const seq = ++version.current;
    setBusy(true);
    setError(false);
    try {
      const rows = await api(cmd);
      if (seq !== version.current) return;
      setRecords(rows);
      if (cmd.type === "memory.propose") {
        setValue("");
        setKey("");
      }
    } catch {
      if (seq === version.current) setError(true);
    } finally {
      if (seq === version.current) setBusy(false);
    }
  }
  useEffect(() => {
    void act({ type: "memory.list" });
    return () => {
      version.current++;
    };
  }, [sessionId]);
  return (
    <section className="settings-section-panel memory-panel" id="memory">
      <h2>{t("memoryTitle")}</h2>
      <p>{t("memoryHint")}</p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (busy) return;
          void act({ type: "memory.propose", scope, key, value, days });
        }}
      >
        <select
          aria-label={t("memoryScope")}
          value={scope}
          onChange={(e) => setScope(e.target.value as MemoryScope)}
        >
          {memoryScopes
            .filter((x) => x !== "run")
            .map((x) => (
              <option key={x} value={x}>
                {t(`memory_${x}`)}
              </option>
            ))}
        </select>
        <input
          required
          maxLength={64}
          aria-label={t("memoryKey")}
          placeholder={t("memoryKey")}
          value={key}
          onChange={(e) => setKey(e.target.value)}
        />
        <label>
          {t("memoryDays")}
          <input
            type="number"
            min={1}
            max={365}
            value={days}
            onChange={(e) => setDays(Number(e.target.value))}
          />
        </label>
        <input
          className="memory-value"
          required
          maxLength={512}
          aria-label={t("memoryValue")}
          placeholder={t("memoryValue")}
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
        <button disabled={busy}>{t("memoryAdd")}</button>
        {sessionId && (
          <button
            type="button"
            disabled={busy}
            onClick={() => void act({ type: "memory.extract", sessionId })}
          >
            {t("memoryExtract")}
          </button>
        )}
      </form>
      {error && <p role="alert">{t("memoryError")}</p>}
      {records.map((x) => (
        <article key={x.id}>
          <strong>{x.key}</strong> · {t(`memory_${x.scope}`)} ·{" "}
          {t(`memory_${x.state}`)}
          <p>{x.value}</p>
          <small>
            {t(x.source === "user" ? "memoryUser" : "memoryProof")} ·{" "}
            {new Date(x.created).toLocaleDateString()} →{" "}
            {new Date(x.expires).toLocaleDateString()} · {x.provenance}
          </small>
          <div>
            {(["confirm", "revoke", "delete"] as const).map((a) =>
              (a === "confirm" && x.state !== "candidate") ||
              (a === "revoke" &&
                !["candidate", "active"].includes(x.state)) ? null : (
                <button
                  disabled={busy}
                  key={a}
                  onClick={() => void act({ type: `memory.${a}`, id: x.id })}
                >
                  {t(`memory_${a}`)}
                </button>
              ),
            )}
          </div>
        </article>
      ))}
    </section>
  );
}
