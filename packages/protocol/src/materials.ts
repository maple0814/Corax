export type ContextReference = {
  version: 1;
  kind: "message" | "file" | "image";
  label: string;
  text: string;
};
export const materialBytes = 12 * 1024;
export const materialLimit = 6;
export function validMaterialName(name: string) {
  return (
    name.length > 0 &&
    name.length <= 160 &&
    name === name.trim() &&
    !/[\\/:\p{Cc}\p{Cf}]/u.test(name) &&
    !name.startsWith(".") &&
    !/(?:^|[._-])(?:env|id_rsa|id_ed25519|passwords?|credentials?|secrets?|tokens?|auth|private|key|pem|pfx|p12|kdbx)(?:$|[._-])/i.test(
      name,
    )
  );
}
export function encodeMaterials(items: readonly ContextReference[]) {
  return JSON.stringify(
    items.map(({ version, kind, label, text }) => ({
      version,
      kind,
      label,
      text,
    })),
  );
}
export function imageData(text: string) {
  return (
    text.length <= 87000 &&
    /^data:image\/(?:png;base64,iVBORw0KGgo|jpeg;base64,\/9j\/)[A-Za-z0-9+/]+={0,2}$/.test(
      text,
    ) &&
    text.slice(text.indexOf(",") + 1).length % 4 === 0
  );
}
export function referenceLabels(items: ContextReference[]) {
  return encodeMaterials(
    items.map((i) => (i.kind === "image" ? { ...i, text: "[image]" } : i)),
  );
}
export function isMaterials(value: unknown): value is ContextReference[] {
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    value.length <= materialLimit &&
    value.every(
      (item) =>
        item &&
        typeof item === "object" &&
        !Array.isArray(item) &&
        Object.keys(item).length === 4 &&
        item.version === 1 &&
        (item.kind === "message" ||
          item.kind === "file" ||
          item.kind === "image") &&
        typeof item.label === "string" &&
        validMaterialName(item.label) &&
        typeof item.text === "string" &&
        (item.kind === "image"
          ? imageData(item.text)
          : item.text.length <= materialBytes) &&
        !!item.text.trim() &&
        !/[\p{Cc}\uFFFD\uD800-\uDFFF]/u.test(
          item.text.replace(/[\t\r\n]/g, ""),
        ),
    ) &&
    new TextEncoder().encode(referenceLabels(value)).length <= materialBytes &&
    new TextEncoder().encode(encodeMaterials(value)).length <= 99000
  );
}
