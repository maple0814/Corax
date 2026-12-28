import { Button } from "@base-ui/react/button";
import { Input } from "@base-ui/react/input";
import { Form } from "@base-ui/react/form";
import { Dropdown } from "../../components/ui/Dropdown.js";
import { useEffect, useRef, useState } from "react";
import type { Localized } from "../../app/workbench.js";
import { modelName } from "../providers/RolePicker.js";
import {
  memoryScopes,
  type MemoryScope,
  type MemoryRecord,
  type MemoryCommand,
  type ProviderSettings,
} from "@corax/protocol";
import "./memory.css";
export type MemoryApi = (command: MemoryCommand) => Promise<MemoryRecord[]>;
export function MemoryInspector({
  api,
  t,
  sessionId,
  model,
  providers,
}: Localized & {
  api: MemoryApi;
  sessionId?: string;
  model?: string;
  providers?: ProviderSettings;
}) {
  const [candidate, setCandidate] = useState(false);
  const alternative =
    providers?.exec && providers.exec !== model ? providers.exec : undefined;
  const executor = candidate && alternative ? alternative : model;
  return (
    <section className="settings-section-panel memory-panel" id="memory">
      <h2>{t("memoryTitle")}</h2>
      <p>{t("memoryHint")}</p>
      <label>
        {t("memoryManageModel")}{" "}
        <Dropdown
          label={t("memoryManageModel")}
          value={candidate && alternative ? "candidate" : "native"}
          disabled={!alternative}
          onChange={(next) => setCandidate(next === "candidate")}
          options={[
            {
              value: "native",
              label: model ? `Codex · ${model}` : t("memoryThread"),
            },
            ...(alternative && providers
              ? [
                  {
                    value: "candidate",
                    label: t("memoryCandidate").replace(
                      "{model}",
                      modelName(providers, alternative),
                    ),
                  },
                ]
              : []),
          ]}
        />
      </label>
      <p>{t("memoryTargetHint")}</p>
      <MemoryRecords
        key={JSON.stringify([sessionId, executor])}
        api={api}
        t={t}
        executor={executor}
        sessionId={sessionId}
      />
    </section>
  );
}

function MemoryRecords({
  api,
  t,
  sessionId,
  executor,
}: Localized & { api: MemoryApi; sessionId?: string; executor?: string }) {
  const [records, setRecords] = useState<MemoryRecord[]>([]);
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(true);
  const [scope, setScope] = useState<MemoryScope>("project");
  const [key, setKey] = useState("");
  const [value, setValue] = useState("");
  const [days, setDays] = useState(90);
  const version = useRef(0);
  async function act(
    cmd: MemoryCommand & { native?: never; executor?: never },
  ) {
    const seq = ++version.current;
    setBusy(true);
    setError(false);
    try {
      const rows = await api(
        executor ? { ...cmd, executor } : { ...cmd, native: true },
      );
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
    <>
      <Form
        noValidate={false}
        onSubmit={(e) => {
          e.preventDefault();
          if (busy) return;
          void act({ type: "memory.propose", scope, key, value, days });
        }}
      >
        <Dropdown<MemoryScope>
          label={t("memoryScope")}
          value={scope}
          onChange={setScope}
          options={memoryScopes
            .filter((x) => x !== "run")
            .map((value) => ({
              value,
              label: t(`memory_${value}`),
              disabled: value === "execution" && !executor && !sessionId,
            }))}
        />
        <Input
          required
          maxLength={64}
          aria-label={t("memoryKey")}
          placeholder={t("memoryKey")}
          value={key}
          onChange={(e) => setKey(e.target.value)}
        />
        <label>
          {t("memoryDays")}
          <Input
            type="number"
            min={1}
            max={365}
            value={days}
            onChange={(e) => setDays(Number(e.target.value))}
          />
        </label>
        <Input
          className="memory-value"
          required
          maxLength={512}
          aria-label={t("memoryValue")}
          placeholder={t("memoryValue")}
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
        <Button type="submit" disabled={busy}>
          {t("memoryAdd")}
        </Button>
        {sessionId && (
          <Button
            type="button"
            disabled={busy}
            onClick={() => void act({ type: "memory.extract", sessionId })}
          >
            {t("memoryExtract")}
          </Button>
        )}
      </Form>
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
                <Button
                  disabled={busy}
                  key={a}
                  onClick={() => void act({ type: `memory.${a}`, id: x.id })}
                >
                  {t(`memory_${a}`)}
                </Button>
              ),
            )}
          </div>
        </article>
      ))}
    </>
  );
}
