import type { SettingsSection } from "../../app/workbench.js";
import type { IconName } from "../../components/Icon.js";
import { translate, type TranslationKey } from "../../i18n/index.js";
import { themePresets } from "./model.js";

export const monitorFields = [
  "autoOpenMonitor",
  "showEndedAgents",
  "showNativeChildren",
] as const;
export const workbenchKeys = [
  ["globalSearch", "K"],
  ["globalCommands", "Shift", "P"],
  ["newConversation", "N"],
  ["globalFind", "F"],
  ["settings", ","],
] as const;

type Section = {
  title: TranslationKey;
  icon: IconName;
  scope: "desktop" | "app" | "workspace";
  fields?: readonly TranslationKey[];
  aliases?: readonly string[];
};

export const sections: Record<SettingsSection, Section> = {
  general: {
    title: "general",
    icon: "sliders",
    scope: "desktop",
    fields: ["language", "timeFormat", "sessionSort", "showCompleted"],
  },
  appearance: {
    title: "appearance",
    icon: "palette",
    scope: "desktop",
    fields: [
      "colorScheme",
      "themePreset",
      "accentPalette",
      "contrast",
      "glassOpacity",
      "chatWidth",
      "effortDisplay",
      "reduceMotion",
      "panelDuration",
      "interfaceFont",
      "interfaceSize",
      "inputFont",
      "inputSize",
      "codeFont",
      "codeSize",
      "chatTextSize",
      "codeWrap",
    ],
  },
  conversation: {
    title: "chatPreferences",
    icon: "chat",
    scope: "app",
    fields: ["sendShortcut", "confirmStop", "permissionDefault"],
    aliases: ["对话操作", "chat"],
  },
  notifications: {
    title: "desktopNotices",
    icon: "bell",
    scope: "app",
    aliases: [
      translate("zh-CN", "noticeEnable"),
      translate("en-US", "noticeEnable"),
    ],
    fields: [
      "notice_input",
      "notice_approval",
      "notice_review",
      "notice_completed",
      "notice_failed",
      "noticeQuiet",
      "noticeHours",
    ],
  },
  keybindings: {
    title: "keybindings",
    icon: "keyboard",
    scope: "desktop",
    fields: workbenchKeys.map(([key]) => key),
  },
  studio: {
    title: "studioSettings",
    icon: "code",
    scope: "app",
    fields: [
      "studioEditor",
      "searchModels",
      "modelDisplaySettings",
      "favoriteModel",
      "hideModel",
    ],
  },
  agents: {
    title: "refreshAgents",
    icon: "robot",
    scope: "desktop",
    fields: ["providerDiscoverLocal", "refreshRescan"],
    aliases: [
      "模型提供方",
      "provider",
      "agent 连接",
      "Codex",
      "Claude",
      "Gemini",
      "Grok",
      "Antigravity",
    ],
  },
  providers: {
    title: "refreshStations",
    icon: "link",
    scope: "app",
    fields: ["providerAdd", "providerApiConnections"],
    aliases: ["模型提供方", "provider", "API Key", "密钥"],
  },
  roles: {
    title: "roleTitle",
    icon: "layers",
    scope: "app",
    aliases: [
      "主 Agent",
      "默认模型",
      "Default model",
      "Planner",
      "Executor",
      "规划者",
      "执行者",
    ],
  },
  orchestration: {
    title: "agentPolicy",
    icon: "workflow",
    scope: "app",
    fields: [
      "policy_mode",
      "policy_participation",
      "policy_report",
      "policyReporter",
      "policyParallel",
      "policyThreshold",
    ],
  },
  monitor: {
    title: "monitorSettings",
    icon: "activity",
    scope: "desktop",
    fields: monitorFields,
  },
  channels: {
    title: "channelsTitle",
    icon: "link",
    scope: "app",
    fields: ["channelFeishu", "channelLark", "channelDing", "channelTelegram"],
    aliases: ["机器人", "bot"],
  },
  project: {
    title: "projectInfo",
    icon: "folder",
    scope: "workspace",
    fields: ["projectPath"],
  },
  history: {
    title: "localHistory",
    icon: "clock",
    scope: "workspace",
    fields: ["saveBackup"],
  },
  memory: { title: "memoryTitle", icon: "brain", scope: "workspace" },
  mcp: {
    title: "extMcp",
    icon: "plug",
    scope: "workspace",
    aliases: ["扩展", "extensions", "stdio", "model context protocol"],
    fields: ["extReviewMcp", "extDiscovery_mcp"],
  },
  skills: {
    title: "extSkills",
    icon: "spark",
    scope: "workspace",
    aliases: ["扩展", "extensions", "/skill", "skill.md"],
    fields: ["extReviewSkill", "extDiscovery_skill", "extRemove"],
  },
  hooks: {
    title: "extHooks",
    icon: "branch",
    scope: "desktop",
    aliases: ["扩展", "extensions"],
    fields: ["extDiscovery_hook"],
  },
  computer: {
    title: "extComputer",
    icon: "computer",
    scope: "desktop",
    aliases: ["扩展", "extensions", "computer_use", "电脑操作"],
    fields: ["extDiscovery_computer"],
  },
  storage: {
    title: "storageTitle",
    icon: "database",
    scope: "desktop",
    fields: ["storageLocations", "storageClear", "uninstallCorax"],
  },
  about: {
    title: "aboutApp",
    icon: "info",
    scope: "desktop",
    aliases: ["version", "Corax 版本"],
  },
};

export const groups: {
  heading: TranslationKey;
  items: SettingsSection[];
  hidden?: boolean;
}[] = [
  {
    heading: "appSettings",
    hidden: true,
    items: [
      "general",
      "appearance",
      "conversation",
      "notifications",
      "keybindings",
      "studio",
    ],
  },
  {
    heading: "agentConnectionsGroup",
    items: [
      "agents",
      "providers",
      "roles",
      "orchestration",
      "monitor",
      "channels",
    ],
  },
  {
    heading: "studioextensions",
    items: ["mcp", "skills", "hooks", "computer"],
  },
  {
    heading: "workspaceTools",
    items: ["project", "memory", "history"],
  },
  { heading: "settingsMore", hidden: true, items: ["storage", "about"] },
];

const fieldTerms: Partial<Record<TranslationKey, string[]>> = {
  extReviewSkill: ["/skill review"],
  language: ["中文", "English", "简体中文"],
  timeFormat: ["12 小时", "24 小时"],
  sessionSort: ["最近修改", "最早修改", "sort"],
  showCompleted: ["已完成会话"],
  colorScheme: [
    "云笺",
    "夜航",
    "浅色",
    "深色",
    "主题",
    "theme",
    "dark",
    "light",
  ],
  themePreset: themePresets.flatMap((preset) => [
    translate("zh-CN", `preset_${preset}`),
    translate("en-US", `preset_${preset}`),
  ]),
  accentPalette: ["配色", "palette"],
  sendShortcut: ["Enter", "回车"],
  noticeQuiet: ["免打扰", "do not disturb"],
  studioEditor: ["VS Code", "Cursor"],
  favoriteModel: ["取消收藏", "favorites"],
  hideModel: ["恢复显示", "hidden"],
  channelDing: ["DingTalk"],
  channelFeishu: ["Feishu"],
};

export type SettingsHit = { id: SettingsSection; target?: TranslationKey };
export function settingsResults(query: string, available: { memory: boolean }) {
  const term = query.trim().toLowerCase();
  const match = (key: TranslationKey, aliases: readonly string[] = []) =>
    [translate("zh-CN", key), translate("en-US", key), ...aliases].some(
      (text) => text.toLowerCase().includes(term),
    );
  return groups
    .map((group) => ({
      ...group,
      items: group.items.flatMap((id): SettingsHit[] => {
        if (id === "memory" && !available.memory) return [];
        const { title, fields, aliases } = sections[id];
        if (!term) return [{ id }];
        const items: SettingsHit[] = (fields ?? [])
          .filter((key) => match(key, fieldTerms[key]))
          .map((target) => ({ id, target }));
        if (match(title) || (!items.length && match(title, aliases)))
          items.unshift({ id });
        return items;
      }),
    }))
    .filter((group) => group.items.length);
}
