import type { AppearancePreferences } from "./model.js";

type Mode = AppearancePreferences["theme"];
type Preset = AppearancePreferences["preset"];

function WorkspaceSample({
  mode,
  preset,
}: {
  mode: Exclude<Mode, "system">;
  preset: Preset;
}) {
  return (
    <svg
      className="theme-sample"
      data-mode={mode}
      data-preset={preset}
      viewBox="0 0 240 124"
      fill="var(--color-muted)"
      focusable="false"
    >
      <path fill="var(--color-surface)" d="M0 0h66v124H0z" />
      <path stroke="var(--color-border)" d="M66 0v124M66 20h174" />
      <g opacity=".55">
        <circle cx="11" cy="10" r="2.3" />
        <circle cx="19" cy="10" r="2.3" />
        <circle cx="27" cy="10" r="2.3" />
        <rect x="77" y="8" width="40" height="4" rx="2" />
      </g>
      <rect
        x="6"
        y="39"
        width="54"
        height="14"
        rx="4"
        fill="var(--color-surface-active)"
      />
      <g fill="none" strokeLinecap="round" strokeWidth="3.5">
        <path stroke="var(--color-muted)" d="M11 30h29" />
        <path stroke="var(--color-accent)" d="M15 46h32" />
        <path
          stroke="var(--color-faint)"
          opacity=".45"
          d="M15 62h38M15 75h25M11 113h21"
        />
        <path stroke="var(--color-ink-soft)" opacity=".8" d="M88 57h35" />
        <path
          stroke="var(--color-muted)"
          opacity=".52"
          d="M88 67h108M88 77h73"
        />
      </g>
      <rect x="149" y="30" width="70" height="16" rx="7" fill="var(--bubble)" />
      <rect x="159" y="36" width="50" height="4" rx="2" opacity=".55" />
      <rect
        x="85"
        y="90"
        width="136"
        height="25"
        rx="7"
        fill="var(--color-surface-raised)"
        stroke="var(--color-border-strong)"
      />
      <path
        d="M94 103h7m-3.5-3.5v7"
        stroke="var(--color-muted)"
        strokeWidth="1.5"
      />
      <circle cx="208" cy="102.5" r="7.5" fill="var(--color-accent)" />
      <path
        d="M208 106v-7m-3 3 3-3 3 3"
        fill="none"
        stroke="var(--color-accent-ink)"
        strokeWidth="1.5"
      />
    </svg>
  );
}

export function ThemePreview({ mode, preset }: { mode: Mode; preset: Preset }) {
  return (
    <span className={`theme-preview preview-${mode}`} aria-hidden="true">
      {mode !== "dark" && <WorkspaceSample mode="light" preset={preset} />}
      {mode !== "light" && <WorkspaceSample mode="dark" preset={preset} />}
    </span>
  );
}
