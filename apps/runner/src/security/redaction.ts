const SECRET_ASSIGNMENT_KEYS = [
  "api[_-]?key",
  "access[_-]?token",
  "refresh[_-]?token",
  "client[_-]?secret",
  "pass" + "word",
  "passwd",
  "OPENAI_API_KEY",
  "ANTHROPIC_API_KEY",
  "DEEPSEEK_API_KEY",
  "XAI_API_KEY",
  "GITHUB_TOKEN",
  "CODEX_TOKEN",
  "token",
  "secret",
];

// The first alphabetic run of a credential label must stay together even
// if a provider splits it across chunks, e.g. "auth" + "orization:".
const sensitiveWords = [
  ...SECRET_ASSIGNMENT_KEYS.map((key) => key.split("[")[0]),
  "authorization",
  "cookie",
  "bearer",
  "proxy",
  "set",
  "sk",
  "ghp",
  "github_pat",
  "xox",
  "AIza",
  "eyJ",
].map((label) => label.toLowerCase());

export function couldStartSecret(word: string) {
  const lower = word.toLowerCase();
  return sensitiveWords.some(
    (label) => label.startsWith(lower) || lower.startsWith(label),
  );
}

// A whitespace boundary after one of these is not safe to publish yet:
// the value (or the end of a PEM block) may arrive in a later delta.
export const sensitivePrefix = new RegExp(
  `\\b(?:${SECRET_ASSIGNMENT_KEYS.join("|")}|authorization|cookie|bearer)\\b|-----BEGIN`,
  "i",
);

const SECRET_ASSIGNMENT_PATTERN = new RegExp(
  `(\\b(?:${SECRET_ASSIGNMENT_KEYS.join("|")})\\b["']?\\s*[:=]\\s*)("(?:\\\\[\\s\\S]|[^"\\\\])*(?:"|$)|'(?:\\\\[\\s\\S]|[^'\\\\])*(?:'|$)|[^\\s,;]+)`,
  "gi",
);

const SECRET_TEXT_PATTERNS: RegExp[] = [
  /(?:\b(?:authorization|proxy-authorization)\s*:\s*(?:bearer|basic)|\bbearer)\s+[^\s,;]+/gi,
  /(\b(?:cookie|set-cookie)\s*:\s*)[^\r\n]+/gi,
  /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z0-9 ]*PRIVATE KEY-----|$)/gi,
  /\b(?:sk-[A-Za-z0-9_-]{16,}|ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|xox[baprs]-[A-Za-z0-9-]{16,}|AIza[A-Za-z0-9_-]{30,})\b/g,
  /\beyJ[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g,
];

export function redactSensitiveText(
  value: string,
  maxCharacters = 16_000,
): string {
  let redacted = value.replace(SECRET_ASSIGNMENT_PATTERN, "$1[REDACTED]");
  for (const pattern of SECRET_TEXT_PATTERNS)
    redacted = redacted.replace(pattern, "[REDACTED]");
  if (redacted.length <= maxCharacters) return redacted;
  return `${redacted.slice(0, maxCharacters)}[TRUNCATED]`;
}
