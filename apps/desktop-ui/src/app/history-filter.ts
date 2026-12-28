import type { Language } from "../i18n/index.js";

// A number is a temporary display label, never a session identifier.
export function historyFilter(input: string, language: Language) {
  const normalize = (text: string) =>
    text
      .normalize("NFC")
      .trim()
      .replace(/\s+/gu, " ")
      .toLocaleLowerCase(language);
  const query = normalize(input);
  const number = /^[#＃]([0-9０-９]+)$/u.exec(query)?.[1].normalize("NFKC");
  return {
    query,
    matches: (index: number, text: () => string) =>
      number !== undefined
        ? String(index) === number
        : !query || normalize(text()).includes(query),
  };
}
