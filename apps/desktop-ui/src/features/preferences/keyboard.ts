type Conversion = Pick<KeyboardEvent, "isComposing" | "keyCode">;

// Some WebViews drop isComposing on the key ending a conversion but still
// report the input method's processing key code.
export function composingKey(event: Conversion) {
  return event.isComposing || event.keyCode === 229;
}

type Layers = {
  modal: boolean;
  sidebar: boolean;
  prompts: boolean;
  search: boolean;
};

export function workbenchShortcut(
  event: Conversion &
    Pick<
      KeyboardEvent,
      "key" | "defaultPrevented" | "repeat" | "ctrlKey" | "metaKey" | "altKey"
    >,
  layers: Layers,
) {
  if (
    event.defaultPrevented ||
    event.repeat ||
    composingKey(event) ||
    layers.modal
  )
    return;
  if (event.key === "Escape") {
    if (layers.sidebar) return "sidebar";
    if (layers.prompts) return "prompts";
    if (layers.search) return "search";
    return "panel";
  }
  if ((!event.metaKey && !event.ctrlKey) || event.altKey) return;
  switch (event.key.toLowerCase()) {
    case ",":
      return "settings";
    case "k":
      return "palette";
    case "n":
      return "new";
    case "f":
      return "find";
  }
}
