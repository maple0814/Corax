import { flushSync } from "react-dom";
function open(trigger: Element | null) {
  if (
    !(trigger instanceof HTMLButtonElement) ||
    !trigger.matches(".ui-select:enabled")
  )
    throw Error("dropdown_trigger");
  if (!trigger.hasAttribute("data-popup-open"))
    flushSync(() => trigger.click());
  const list = document.getElementById(
    trigger.getAttribute("aria-controls") ?? "",
  );
  if (!list) throw Error("dropdown_list");
  return Array.from(list.querySelectorAll<HTMLElement>("[role=option]"));
}
export function dropdownOptions(trigger: Element | null) {
  const options = open(trigger).map((item) => ({
    value: item.dataset.value,
    textContent: item.textContent,
    disabled: item.hasAttribute("data-disabled"),
  }));
  flushSync(() => (trigger as HTMLButtonElement).click());
  return options;
}
export function chooseDropdown(trigger: Element | null, value: string) {
  const item = open(trigger).find((item) => item.dataset.value === value);
  if (!item || item.hasAttribute("data-disabled")) throw Error("dropdown_item");
  flushSync(() => item.click());
}
