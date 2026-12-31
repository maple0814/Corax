import {
  isMaterials,
  materialBytes,
  materialLimit,
  validMaterialName,
  type ContextReference,
} from "@corax/protocol";

async function image(file: File): Promise<ContextReference> {
  const url = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(Error("image_limit"));
    reader.readAsDataURL(file);
  });
  {
    const view = new Image();
    view.src = url;
    await view.decode();
    if (!view.naturalWidth || view.naturalWidth * view.naturalHeight > 25000000)
      throw Error("image_limit");
    for (const size of [1600, 1200, 900, 640, 480]) {
      const ratio = Math.min(
        1,
        size / Math.max(view.naturalWidth, view.naturalHeight),
      );
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(view.naturalWidth * ratio));
      canvas.height = Math.max(1, Math.round(view.naturalHeight * ratio));
      const ctx = canvas.getContext("2d");
      if (!ctx) break;
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(view, 0, 0, canvas.width, canvas.height);
      const text = canvas.toDataURL("image/jpeg", 0.84);
      if (text.length <= 87000)
        return { version: 1, kind: "image", label: file.name, text };
    }
    throw Error("image_limit");
  }
}
export async function readMaterials(
  files: readonly File[],
): Promise<ContextReference[]> {
  if (
    !files.length ||
    files.length > materialLimit ||
    files.some(
      (file) =>
        !validMaterialName(file.name) ||
        file.size >
          (["image/png", "image/jpeg", "image/webp"].includes(file.type)
            ? 8 * 1024 * 1024
            : materialBytes),
    )
  )
    throw Error("unsupported_material");
  const batch = await Promise.all(
    files.map(async (file) =>
      file.type.startsWith("image/")
        ? image(file)
        : {
            version: 1 as const,
            kind: "file" as const,
            label: file.name,
            text: new TextDecoder("utf-8", { fatal: true }).decode(
              await file.arrayBuffer(),
            ),
          },
    ),
  );
  if (!isMaterials(batch)) throw Error("unsupported_material");
  return batch;
}

export type MaterialDraft = {
  items: ContextReference[];
  pending?: string;
  error?: boolean;
};
export type MaterialEdit =
  | { type: "read"; id: string }
  | { type: "add"; items: ContextReference[]; id?: string }
  | { type: "remove"; item: ContextReference }
  | { type: "dismiss" }
  | { type: "clear"; items: ContextReference[] };
export function updateMaterials(
  state: MaterialDraft,
  action: MaterialEdit,
): MaterialDraft {
  switch (action.type) {
    case "clear":
      return state.items === action.items ? { items: [] } : state;
    case "dismiss":
      return { ...state, error: false };
    case "remove":
      return { ...state, items: state.items.filter((i) => i !== action.item) };
    case "read":
      return state.pending ? state : { ...state, pending: action.id };
    case "add": {
      if (action.id && state.pending !== action.id) return state;
      const items = [...state.items, ...action.items];
      const pending = action.id ? undefined : state.pending;
      return action.items.length && isMaterials(items)
        ? { items, pending, error: state.error }
        : { items: state.items, pending, error: true };
    }
  }
}
