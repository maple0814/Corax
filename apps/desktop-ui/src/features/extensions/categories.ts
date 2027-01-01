import type { DiscoveryType } from "@corax/protocol";

export const extensionPages = {
  mcp: "mcp",
  skill: "skills",
  hook: "hooks",
  computer: "computer",
} as const satisfies Record<DiscoveryType, string>;
export type ExtensionPage = (typeof extensionPages)[DiscoveryType];

export const extensionTypes = {
  mcp: "mcp",
  skills: "skill",
  hooks: "hook",
  computer: "computer",
} as const satisfies Record<ExtensionPage, DiscoveryType>;

export function isExtensionPage(page: string): page is ExtensionPage {
  return Object.hasOwn(extensionTypes, page);
}
