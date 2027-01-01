import {
  decodeNotices,
  defaultNotices,
  type NoticePreferences,
} from "../notifications/policy.js";
import {
  editors,
  isDiscoveryTypes,
  type DiscoveryType,
  type Editor,
  chatPermissionModes,
  type ChatPermissionMode,
} from "@corax/protocol";
import { isLocalFont, type LocalFont } from "./font-catalog.js";
import { defaultLanguage, type Language } from "../../i18n/index.js";

export const palettes = [
  "indigo",
  "ocean",
  "forest",
  "sunset",
  "rose",
  "iris",
] as const;
export const modes = ["system", "light", "dark"] as const;
export const themePresets = [
  "classic",
  "grove",
  "tide",
  "amber",
  "iris",
  "rose",
] as const;
export type TimeFormat = "locale" | "12-hour" | "24-hour";
export type GeneralPreferences = {
  editor: Editor;
  favoriteModels: string[];
  hiddenModels: string[];
  disabledDiscovery: DiscoveryType[];
  disabledExtensions: string[];
  notices: NoticePreferences;
  language: Language;
  sendShortcut: "enter" | "mod-enter";
  timeFormat: TimeFormat;
  sessionSort: "recent" | "oldest";
  showCompleted: boolean;
  autoOpenMonitor: boolean;
  showEndedAgents: boolean;
  showNativeChildren: boolean;
  defaultPermission: ChatPermissionMode;
  confirmStop: boolean;
};
export type AppearancePreferences = {
  theme: (typeof modes)[number];
  preset: (typeof themePresets)[number];
  palette: (typeof palettes)[number];
  contrast: "standard" | "high";
  chatWidth: "compact" | "comfortable" | "wide";
  chatTextSize: "small" | "medium" | "large";
  effortDisplay: "label" | "bars";
  interfaceFont: "system" | LocalFont;
  inputFont: "inherit" | LocalFont;
  codeFont: "system" | LocalFont;
  interfaceSize: number;
  inputSize: number;
  codeSize: number;
  glassOpacity: number;
  panelDuration: number;
  codeWrap: boolean;
  reduceMotion: boolean;
};
export type DesktopPreferences = {
  general: GeneralPreferences;
  appearance: AppearancePreferences;
};
export const defaultPreferences: DesktopPreferences = {
  general: {
    editor: "system",
    favoriteModels: [],
    hiddenModels: [],
    disabledDiscovery: [],
    disabledExtensions: [],
    notices: defaultNotices,
    language: defaultLanguage,
    sendShortcut: "enter",
    timeFormat: "locale",
    sessionSort: "recent",
    showCompleted: true,
    autoOpenMonitor: false,
    showEndedAgents: true,
    showNativeChildren: true,
    defaultPermission: "approval-required",
    confirmStop: false,
  },
  appearance: {
    theme: "system",
    preset: "classic",
    palette: "indigo",
    contrast: "standard",
    chatWidth: "comfortable",
    chatTextSize: "medium",
    codeWrap: true,
    reduceMotion: false,
    effortDisplay: "label",
    glassOpacity: 80,
    panelDuration: 150,
    interfaceFont: "system",
    inputFont: "inherit",
    codeFont: "system",
    interfaceSize: 14,
    inputSize: 14,
    codeSize: 13,
  },
};
export const ranges = {
  interfaceSize: [12, 20, 1],
  inputSize: [12, 20, 1],
  codeSize: [10, 18, 1],
  glassOpacity: [40, 100, 5],
  panelDuration: [0, 400, 25],
} as const;
export const maxPreferenceJsonBytes = 8192;
const schemaVersion = 1;

function fields(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value))
    : {};
}
function choice<T extends string>(
  input: unknown,
  values: readonly T[],
  fallback: T,
): T {
  return values.find((value) => value === input) ?? fallback;
}
function flag(input: unknown, fallback: boolean) {
  return typeof input === "boolean" ? input : fallback;
}
function bounded(key: keyof typeof ranges, value: unknown) {
  const [min, max, step] = ranges[key];
  return typeof value === "number" &&
    Number.isInteger(value) &&
    value >= min &&
    value <= max &&
    (value - min) % step === 0
    ? value
    : defaultPreferences.appearance[key];
}
// Only for ordering and hiding rows. Never use as a routing or authorization ID.
export function displayFingerprint(id: string) {
  let value = 0xcbf29ce484222325n;
  for (const byte of new TextEncoder().encode(id))
    value = BigInt.asUintN(64, (value ^ BigInt(byte)) * 0x100000001b3n);
  return value.toString(16).padStart(16, "0");
}
export const hiddenExtensionLimit = 128;
function fingerprintList(x: unknown, limit: number) {
  if (!Array.isArray(x)) return [];
  return [
    ...new Set(
      x.filter(
        (v): v is string => typeof v === "string" && /^[a-f0-9]{16}$/.test(v),
      ),
    ),
  ].slice(0, limit);
}
function decodeGeneral(value: unknown): GeneralPreferences {
  const i = fields(value);
  const d = defaultPreferences.general;
  return {
    editor: choice(i.editor, editors, d.editor),
    favoriteModels: fingerprintList(i.favoriteModels, 12),
    hiddenModels: fingerprintList(i.hiddenModels, 12),
    disabledDiscovery: isDiscoveryTypes(i.disabledDiscovery)
      ? i.disabledDiscovery
      : [],
    disabledExtensions: fingerprintList(
      i.disabledExtensions,
      hiddenExtensionLimit,
    ),
    notices: decodeNotices(fields(i.notices)),
    language: choice(i.language, ["zh-CN", "en-US"], d.language),
    sendShortcut: choice(
      i.sendShortcut,
      ["enter", "mod-enter"],
      d.sendShortcut,
    ),
    timeFormat: choice(
      i.timeFormat,
      ["locale", "12-hour", "24-hour"],
      d.timeFormat,
    ),
    sessionSort: choice(i.sessionSort, ["recent", "oldest"], d.sessionSort),
    showCompleted: flag(i.showCompleted, d.showCompleted),
    autoOpenMonitor: flag(i.autoOpenMonitor, d.autoOpenMonitor),
    showEndedAgents: flag(i.showEndedAgents, d.showEndedAgents),
    showNativeChildren: flag(i.showNativeChildren, d.showNativeChildren),
    defaultPermission: choice(
      i.defaultPermission,
      chatPermissionModes,
      d.defaultPermission,
    ),
    confirmStop: flag(i.confirmStop, d.confirmStop),
  };
}
function decodeAppearance(value: unknown): AppearancePreferences {
  const i = fields(value);
  const d = defaultPreferences.appearance;
  return {
    theme: choice(i.theme, modes, d.theme),
    preset: choice(i.preset, themePresets, d.preset),
    palette: choice(i.palette, palettes, d.palette),
    contrast: choice(i.contrast, ["standard", "high"], d.contrast),
    chatWidth: choice(
      i.chatWidth,
      ["compact", "comfortable", "wide"],
      d.chatWidth,
    ),
    chatTextSize: choice(
      i.chatTextSize,
      ["small", "medium", "large"],
      d.chatTextSize,
    ),
    effortDisplay: choice(i.effortDisplay, ["label", "bars"], d.effortDisplay),
    interfaceFont: isLocalFont(i.interfaceFont)
      ? i.interfaceFont
      : d.interfaceFont,
    inputFont: isLocalFont(i.inputFont) ? i.inputFont : d.inputFont,
    codeFont: isLocalFont(i.codeFont) ? i.codeFont : d.codeFont,
    interfaceSize: bounded("interfaceSize", i.interfaceSize),
    inputSize: bounded("inputSize", i.inputSize),
    codeSize: bounded("codeSize", i.codeSize),
    glassOpacity: bounded("glassOpacity", i.glassOpacity),
    panelDuration: bounded("panelDuration", i.panelDuration),
    codeWrap: flag(i.codeWrap, d.codeWrap),
    reduceMotion: flag(i.reduceMotion, d.reduceMotion),
  };
}
export function decodePreferencesJson(json: string): DesktopPreferences {
  if (
    json.length > maxPreferenceJsonBytes ||
    new TextEncoder().encode(json).byteLength > maxPreferenceJsonBytes
  )
    return defaultPreferences;
  try {
    const root = fields(JSON.parse(json));
    if (root.schemaVersion !== schemaVersion) return defaultPreferences;
    return {
      general: decodeGeneral(root.general),
      appearance: decodeAppearance(root.appearance),
    };
  } catch {
    return defaultPreferences;
  }
}
export function encodePreferences({
  general,
  appearance,
}: DesktopPreferences): string {
  return JSON.stringify({
    schemaVersion,
    general: decodeGeneral(general),
    appearance: decodeAppearance(appearance),
  });
}
