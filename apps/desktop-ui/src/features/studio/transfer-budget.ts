import { isMaterials, type ContextReference } from "@corax/protocol";
// Share the budget among all sources. A truncated excerpt always keeps its label.
export function packTransfer(
  sources: readonly { label: string; text: string }[],
  existing: readonly ContextReference[],
  label: string,
  cap: number,
) {
  if (!sources.length) return { preview: "", truncated: false };
  if (sources.length > 256) return { preview: "", truncated: true };
  const parts = sources.map((s) => ({
    label: s.label,
    chars: Array.from(s.text.trim().slice(-cap * 2)).slice(-cap),
    size: s.text.trim().length,
  }));
  const render = (limit: number) =>
    parts
      .map((s) => {
        const text = s.chars.slice(-limit).join("");
        return `${s.label}: ${text.length < s.size ? "…" : ""}${text}`;
      })
      .join("\n\n");
  let lo = 0,
    hi = cap;
  while (lo < hi) {
    const n = Math.ceil((lo + hi) / 2),
      text = render(n);
    if (
      text.length <= 8000 &&
      isMaterials([...existing, { version: 1, kind: "message", label, text }])
    )
      lo = n;
    else hi = n - 1;
  }
  return {
    preview: lo ? render(lo) : "",
    truncated:
      parts.some((s) => s.chars.slice(-lo).join("").length < s.size) || !lo,
  };
}
