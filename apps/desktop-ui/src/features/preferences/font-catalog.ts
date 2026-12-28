export type LocalFont = `local:${string}`;
export type SystemFont = {
  family: string;
  aliases: string[];
  monospace: boolean;
};
export type FontCatalog = {
  status: "idle" | "loading" | "ready" | "failed";
  rows: readonly SystemFont[];
};
export type FontRole = "prose" | "code";

export function validFamily(name: unknown): name is string {
  return (
    typeof name === "string" &&
    name.length > 0 &&
    name.length <= 128 &&
    name === name.trim() &&
    !/^[.@]|["\\/:;{}<>\p{Cc}\p{Cs}\u2028-\u202e\u2066-\u2069]/u.test(name)
  );
}
export function isLocalFont(value: unknown): value is LocalFont {
  return (
    typeof value === "string" &&
    value.startsWith("local:") &&
    validFamily(value.slice(6))
  );
}
export function decodeCatalog(input: unknown): SystemFont[] {
  if (!Array.isArray(input) || input.length > 8192) return [];
  const families = new Map<string, SystemFont>();
  for (const raw of input as unknown[]) {
    if (
      !raw ||
      typeof raw !== "object" ||
      !("family" in raw) ||
      !("monospace" in raw) ||
      !("aliases" in raw)
    )
      continue;
    const { family, monospace, aliases } = raw;
    if (
      !validFamily(family) ||
      typeof monospace !== "boolean" ||
      !Array.isArray(aliases) ||
      aliases.length > 8 ||
      !aliases.every(validFamily)
    )
      continue;
    const key = family.toLowerCase();
    if (!families.has(key))
      families.set(key, {
        family,
        monospace,
        aliases: [...new Set<string>(aliases)],
      });
  }
  return [...families.values()].sort((a, b) =>
    a.family.localeCompare(b.family, undefined, { numeric: true }),
  );
}
export function installed(value: string, rows: readonly SystemFont[]) {
  return isLocalFont(value)
    ? rows.find((row) => row.family === value.slice(6))
    : undefined;
}
export function fontStack(row: SystemFont, code = false) {
  return `"${row.family}", var(--${code ? "system-mono" : "system-font"})`;
}
export function resolveFontStack(
  value: unknown,
  rows: readonly SystemFont[],
  role: FontRole,
) {
  if (!isLocalFont(value)) return undefined;
  const row = installed(value, rows);
  if (!row || (role === "prose" && row.monospace)) return undefined;
  return fontStack(row, role === "code");
}
export function matchesFont(row: SystemFont, term: string) {
  const key = (s: string) =>
    s
      .normalize("NFKC")
      .toLowerCase()
      .replace(/[\s_-]/g, "");
  const needle = key(term);
  return [row.family, ...row.aliases].some((name) =>
    key(name).includes(needle),
  );
}

const recommended = ["Fira Code", "JetBrains Mono", "Source Code Pro"] as const;
export function groupFonts(
  rows: readonly SystemFont[],
  query: string,
  fixed: boolean,
  role: FontRole,
) {
  const term = query.trim();
  const seen = new Set<SystemFont>();
  const suggestions = (role === "code" ? recommended : [])
    .map((name) => {
      const exact = (s: string) => s.toLowerCase() === name.toLowerCase();
      const row =
        rows.find((r) => exact(r.family)) ??
        rows.find((r) => r.aliases.some(exact));
      if (row) seen.add(row);
      return { name, row };
    })
    .filter(({ name, row }) =>
      row
        ? (role === "prose" || !fixed || row.monospace) &&
          (role === "code" || !row.monospace) &&
          matchesFont(row, term)
        : matchesFont({ family: name, monospace: true, aliases: [] }, term),
    );
  const local = rows.filter(
    (row) =>
      !seen.has(row) &&
      (role === "prose" ? !row.monospace : !fixed || row.monospace) &&
      (!term || matchesFont(row, term)),
  );
  return { suggestions, local };
}
