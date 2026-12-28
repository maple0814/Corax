import { Button } from "@base-ui/react/button";
import { useCallback, useEffect, useRef, useState } from "react";
import type { StorageInfo, StorageLocation } from "@corax/protocol";
import type { LocalizedView } from "../../app/workbench.js";
import { Icon } from "../../components/Icon.js";
import type { StorageApi } from "../../runner/storage.js";

const labels = {
  history: "storageHistory",
  memory: "storageMemory",
  providers: "storageProviders",
  extensions: "storageExtensions",
} as const;

function formatSize(bytes: number, language: string) {
  const units = [
    "byte",
    "kilobyte",
    "megabyte",
    "gigabyte",
    "terabyte",
    "petabyte",
  ];
  let unit = 0;
  while (bytes >= 1000 && unit < units.length - 1) {
    bytes /= 1000;
    unit++;
  }
  return new Intl.NumberFormat(language, {
    style: "unit",
    unit: units[unit],
    maximumFractionDigits: 1,
  }).format(bytes);
}

function LocationRow({
  location,
  t,
  language,
}: LocalizedView & { location: StorageLocation }) {
  const [copy, setCopy] = useState<"copiedMessage" | "summaryCopyFailed">();
  const label = t(labels[location.kind]);
  const action = t("storageCopy").replace("{label}", label);
  useEffect(() => {
    if (!copy) return;
    const timer = window.setTimeout(() => setCopy(undefined), 2400);
    return () => window.clearTimeout(timer);
  }, [copy]);
  return (
    <div className="settings-row storage-location">
      <div>
        <strong>{label}</strong>
        <p className="storage-path" dir="ltr">
          {location.path}
        </p>
        {copy && <p role="status">{t(copy)}</p>}
      </div>
      <div className="storage-actions">
        <span>
          {location.available
            ? formatSize(location.bytes, language)
            : t("storageMissing")}
        </span>
        <Button
          type="button"
          className="icon-button"
          aria-label={action}
          title={action}
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(location.path);
              setCopy("copiedMessage");
            } catch {
              setCopy("summaryCopyFailed");
            }
          }}
        >
          <Icon name={copy === "copiedMessage" ? "check" : "copy"} size={15} />
        </Button>
      </div>
    </div>
  );
}

type Props = LocalizedView & {
  api?: StorageApi;
  busy: boolean;
  workspace?: string;
};
export function StorageSettingsPanel({
  api,
  t,
  language,
  busy,
  workspace,
}: Props) {
  const [info, setInfo] = useState<StorageInfo>();
  const [pending, setPending] = useState<"read" | "clear">();
  const [failure, setFailure] = useState<
    "storageFailed" | "storageClearFailed" | "storageBusy"
  >();
  const [cleared, setCleared] = useState<number>();
  const generation = useRef(0);
  const refresh = useCallback(async () => {
    if (!api) return;
    const current = ++generation.current;
    setPending("read");
    setFailure(undefined);
    setCleared(undefined);
    try {
      const next = await api.read();
      if (current === generation.current) setInfo(next);
    } catch {
      if (current === generation.current) {
        setFailure("storageFailed");
        setInfo(undefined);
      }
    } finally {
      if (current === generation.current) setPending(undefined);
    }
  }, [api]);
  useEffect(() => {
    void refresh();
    return () => {
      generation.current++;
    };
  }, [refresh]);
  const cache = info?.runtimeCache;
  const clear = async () => {
    if (pending || !api?.clear || busy || !cache?.entries || !cache.clearable)
      return;
    const current = ++generation.current;
    setFailure(undefined);
    setPending("clear");
    setCleared(undefined);
    try {
      const result = await api.clear();
      if (current !== generation.current) return;
      setCleared(result.entries);
      setInfo(
        (previous) =>
          previous && {
            ...previous,
            runtimeCache: { ...previous.runtimeCache, entries: 0, bytes: 0 },
          },
      );
    } catch (error) {
      if (current === generation.current)
        setFailure(
          error instanceof Error && error.message === "storage_busy"
            ? "storageBusy"
            : "storageClearFailed",
        );
    } finally {
      if (current === generation.current) setPending(undefined);
    }
  };
  const total = info?.locations.reduce((sum, item) => sum + item.bytes, 0);
  const readOnly = !api?.clear || !cache?.clearable;
  return (
    <section id="storage" className="settings-section-panel storage-panel">
      <div className="storage-heading" id="pref-storageLocations">
        <h2>{t("storageLocations")}</h2>
        {api && (
          <Button
            type="button"
            className="field-control"
            disabled={!!pending}
            onClick={() => void refresh()}
          >
            {t("storageRefresh")}
          </Button>
        )}
      </div>
      {!api && (
        <p className="settings-note" role="status">
          {t("storageOffline")}
        </p>
      )}
      {pending === "read" && <p role="status">{t("storageLoading")}</p>}
      {failure === "storageFailed" && <p role="alert">{t(failure)}</p>}
      {info && total !== undefined && (
        <div className="setting-card">
          <div className="settings-row storage-summary">
            <div>
              <strong>{t("storageUsage")}</strong>
              {workspace && <p>{workspace}</p>}
            </div>
            <strong>{formatSize(total, language)}</strong>
          </div>
          {info.locations.map((location) => (
            <LocationRow key={location.kind} {...{ location, t, language }} />
          ))}
        </div>
      )}
      <p>
        {info && t("storageDescription")} {t("storagePreferences")}
      </p>
      <div id="pref-storageClear">
        <h2>{t("storageCache")}</h2>
        <div className="setting-card">
          <div className="settings-row">
            <div>
              {cache && (
                <strong>
                  {cache.entries
                    ? t("storageCacheSize")
                        .replace("{count}", String(cache.entries))
                        .replace("{size}", formatSize(cache.bytes, language))
                    : t("storageEmpty")}
                </strong>
              )}
              <p>{t("storageCacheHint")}</p>
            </div>
            <Button
              type="button"
              className="field-control storage-clear"
              disabled={readOnly || !!pending || busy || !cache?.entries}
              onClick={() => void clear()}
            >
              {t(pending === "clear" ? "storageClearing" : "storageClear")}
            </Button>
          </div>
        </div>
        {failure && failure !== "storageFailed" ? (
          <p role="alert">{t(failure)}</p>
        ) : (
          <p role="status">
            {cleared !== undefined
              ? t("storageCleared").replace("{count}", String(cleared))
              : cache && readOnly
                ? t("codexExited")
                : cache && busy
                  ? t("storageBusy")
                  : null}
          </p>
        )}
        <p>{t("storageNoDiskCache")}</p>
      </div>
    </section>
  );
}
