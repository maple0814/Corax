import {
  createContext,
  useContext,
  useState,
  useCallback,
  useEffect,
  useRef,
  type ReactNode,
} from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { runtimeNames } from "@corax/protocol";
import { Button } from "@base-ui/react/button";
import { AgentMark } from "../../components/AgentMark.js";
import { Icon } from "../../components/Icon.js";
import { Modal } from "../../components/ui/Modal.js";
import type { Localized } from "../../app/workbench.js";
import { markForAgent } from "../providers/agent-identity.js";
import {
  products,
  releaseStatus,
  readRelease,
  type Product,
  type Release,
} from "./version.js";
import "./updates.css";

type Inventory = Partial<Record<Product, Release>>;
const Updates = createContext<{
  items: Inventory;
  checking: boolean;
  checked?: number;
  scan: () => void;
}>({ items: {}, checking: false, scan: () => {} });
export const useUpdates = () => useContext(Updates);
export function UpdateProvider({ children }: { children: ReactNode }) {
  const [items, save] = useState<Inventory>({});
  const [checked, setChecked] = useState<number>();
  const [checking, setChecking] = useState(false);
  const flight = useRef<Promise<void> | null>(null);
  const scan = useCallback(() => {
    if (flight.current || !isTauri()) return;
    setChecking(true);
    flight.current = Promise.all(
      products.map(async (product) => {
        let item: Release;
        try {
          item = readRelease(await invoke("desktop_release", { product }));
        } catch {
          item = {
            installed: false,
            failed: true,
            current: null,
            latest: null,
          };
        }
        save((prev) => ({ ...prev, [product]: item }));
      }),
    ).then(() => {
      setChecked(Date.now());
      setChecking(false);
      flight.current = null;
    });
  }, []);
  useEffect(() => {
    const begin = setTimeout(scan, 0);
    const timer = setInterval(scan, 86400000);
    return () => {
      clearTimeout(begin);
      clearInterval(timer);
    };
  }, [scan]);
  return (
    <Updates value={{ items, checking, checked, scan }}>{children}</Updates>
  );
}
function name(id: Product) {
  return id === "corax" ? "Corax" : runtimeNames[id];
}
export function ReleaseButton({
  t,
  product,
  icon = false,
}: { product: Product; icon?: boolean } & Localized) {
  const { items, checking, scan } = useUpdates();
  const item = items[product];
  const status = releaseStatus(item);
  const [open, show] = useState(false);
  const [failed, fail] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const settings = useRef<HTMLButtonElement | null>(null);
  const title = name(product) + " · " + t(status);
  const available = status === "refreshNew";
  const label =
    title + (available ? " · " + item?.current + " → " + item?.latest : "");
  const close = () => {
    show(false);
  };
  if (icon && !available && !open) return null;
  return (
    <>
      <Button
        ref={trigger}
        type="button"
        className={icon ? "icon-button update-icon" : "update-action"}
        data-product={product}
        data-new={available}
        title={label}
        aria-label={icon ? label : name(product) + " · " + t("refreshVersion")}
        onClick={() => {
          settings.current =
            trigger.current
              ?.closest(".sidebar-bottom")
              ?.querySelector<HTMLButtonElement>(".sidebar-settings-button") ??
            null;
          fail(false);
          show(true);
        }}
      >
        {icon ? (
          product === "corax" ? (
            <svg
              width="19"
              height="19"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              aria-hidden="true"
            >
              <circle cx="12" cy="12" r="9.5" />
              <path d="M12 17V7m-5 5 5-5 5 5" />
            </svg>
          ) : (
            <>
              <AgentMark kind={markForAgent(product)} size={18} />
              <svg
                className="update-arrow"
                width="12"
                height="12"
                viewBox="0 0 12 12"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.7"
                aria-hidden="true"
              >
                <path d="M6 11V2M2 6l4-4 4 4" />
              </svg>
            </>
          )
        ) : (
          t(available ? "refreshNew" : "refreshVersion")
        )}
      </Button>
      {open && (
        <Modal
          open
          className="release-detail"
          label={title}
          onDismiss={close}
          finalFocus={icon && !available ? settings : trigger}
        >
          <header>
            <strong>{name(product)}</strong>
            <Button
              className="icon-button"
              aria-label={t("close")}
              onClick={close}
            >
              <Icon name="close" />
            </Button>
          </header>
          <p role="status">
            {checking ? t("refreshChecking") : t(status)} ·{" "}
            {item?.current ?? "—"}
            {available && " → " + item?.latest}
          </p>
          {available && <p>{t("refreshCompat")}</p>}
          {failed && <p role="alert">{t("refreshOpenFailed")}</p>}
          <footer>
            <Button disabled={checking} onClick={scan}>
              {t("refreshAgain")}
            </Button>
            {product !== "antigravity" && (
              <Button
                onClick={() =>
                  void invoke("open_release_page", { product }).catch(() =>
                    fail(true),
                  )
                }
              >
                {t("refreshRelease")}
              </Button>
            )}
          </footer>
        </Modal>
      )}
    </>
  );
}
export function FooterUpdates({ t }: Localized) {
  return products.map((product) => (
    <ReleaseButton key={product} product={product} icon t={t} />
  ));
}
export function ReleaseList({ t }: Localized) {
  const { items, scan, checking, checked } = useUpdates();
  return (
    <>
      <div className="settings-row">
        <span>
          {t("refreshLast")} ·{" "}
          {checked ? new Date(checked).toLocaleString() : "—"}
        </span>
        <Button className="field-control" onClick={scan} disabled={checking}>
          {t(checking ? "refreshChecking" : "refreshAgain")}
        </Button>
      </div>
      {products.map((product) => (
        <div key={product} className="settings-row release-row">
          <strong>{name(product)}</strong>
          <span>
            {items[product]?.current ?? "—"} ·{" "}
            {t(releaseStatus(items[product]))}
          </span>
          <ReleaseButton product={product} t={t} />
        </div>
      ))}
    </>
  );
}
