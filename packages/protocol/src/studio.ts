export const editors = [
  "system",
  "code",
  "cursor",
  "windsurf",
  "zed",
  "idea",
  "webstorm",
  "pycharm",
] as const;
export type Editor = (typeof editors)[number];
