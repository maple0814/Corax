import { useRef, useState } from "react";
import { Input } from "@base-ui/react/input";
import { Button } from "@base-ui/react/button";
import type { ContextReference } from "@corax/protocol";
import { Icon } from "../../components/Icon.js";
import type { Localized } from "../../app/workbench.js";
import type { MaterialsControl } from "./use-materials.js";
import "./materials.css";

type Props = Localized & { control: MaterialsControl };
export function AttachFiles({ t, control }: Props) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <Input
        type="file"
        multiple
        hidden
        ref={input}
        aria-label={t("attachText")}
        onChange={(e) => {
          const files = Array.from(e.currentTarget.files ?? []);
          e.currentTarget.value = "";
          if (files.length) void control.files(files);
        }}
      />
      <Button
        className="composer-icon-button"
        type="button"
        aria-label={t("attachText")}
        title={t("attachText")}
        disabled={!!control.pending}
        onClick={() => input.current?.click()}
      >
        <Icon name="paperclip" size={16} />
      </Button>
    </>
  );
}
export function Materials({
  t,
  control,
  unsupported,
}: Props & { unsupported: boolean }) {
  const [preview, show] = useState<ContextReference>();
  const { items, error, pending } = control;
  if (!items.length && !error && !pending && !control.saved && !control.full)
    return null;
  return (
    <div
      className="draft-materials"
      role="group"
      aria-label={t("composerMaterials")}
    >
      {control.saved && (
        <div role="status">
          {t("heldMaterials")} · {control.saved.map((x) => x.label).join(", ")}
          <Button
            type="button"
            disabled={!!pending || !!items.length || !control.canAdd}
            onClick={() => {
              control.add(control.saved!);
              control.forget();
            }}
          >
            {t("recoverMaterials")}
          </Button>
          <Button type="button" onClick={control.forget}>
            {t("discardMaterials")}
          </Button>
        </div>
      )}
      {items.map((item, index) => {
        const name =
          item.kind === "message"
            ? `${item.label} · ${item.text.slice(0, 36)}`
            : item.label;
        return (
          <div className="draft-chip" key={`${index}:${item.label}`}>
            <Button
              type="button"
              aria-expanded={item === preview}
              title={name}
              onClick={() => show(item === preview ? undefined : item)}
            >
              <Icon
                name={item.kind === "file" ? "paperclip" : "chat"}
                size={13}
              />
              {item.kind === "image" && (
                <img src={item.text} alt={item.label} width="24" height="24" />
              )}
              <span>{name}</span>
            </Button>
            <Button
              type="button"
              aria-label={t("removeMaterial").replace("{name}", name)}
              onClick={() => control.remove(item)}
            >
              <Icon name="close" size={13} />
            </Button>
          </div>
        );
      })}
      {preview &&
        items.includes(preview) &&
        (preview.kind === "image" ? (
          <img
            className="draft-preview"
            src={preview.text}
            alt={preview.label}
          />
        ) : (
          <pre tabIndex={0}>{preview.text}</pre>
        ))}
      {pending && <span role="status">{t("readingMaterial")}</span>}
      {(error || control.full) && (
        <div role="alert">
          {t(control.full ? "materialDraftLimit" : "materialError")}{" "}
          <Button type="button" onClick={control.dismiss}>
            {t("close")}
          </Button>
        </div>
      )}
      {unsupported && <div role="alert">{t("materialRoute")}</div>}
    </div>
  );
}
