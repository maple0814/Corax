# Corax 0.2 desktop approval smoke

- **Check ID:** `02-DESKTOP-APPROVAL`
- **Status:** `pass` for the macOS development window only
- **Command:** `npm run desktop:smoke`
- **Environment:** macOS arm64; Corax `0.1.0`; Codex CLI/app-server `0.177.4`; Node `v24.14.1`
- **Workspace:** one Corax-created empty temporary workspace under `.corax/dev`; the path is intentionally omitted

The cold window scenario exercised the real Codex file-change approval path after the existing two-turn, stop, settings, language, activity, and responsive layout checks. The UI observed an `approval.requested` event, rendered the independent approval card, enabled the one-time decline and cancel controls, sent decline through the Corax command path, and observed `approval.resolved` followed by `turn.completed`. The card displayed the declined terminal state and the turn returned to an enabled composer.

The run output reached these stages:

```text
cold ready
cold width320
cold width768
cold width1440
cold first
cold second
cold stopping
cold approval
cold passed
restart ready
restart restart
restart passed
```

Both scenarios exited with code `0`. The independent shutdown checks reported `gone=true`, `portsClosed=true`, and `removed=true` for the Corax desktop, Runner, Codex process group, loopback listeners, and instance manifest.

This smoke uses the development default Chinese UI. The approval dictionary has matching `zh-CN` and `en-US` entries, and the existing settings/language smoke plus i18n unit tests cover language switching. Windows native approval interaction, expiry, deliberate socket loss during a response, and repeated-click manual evidence remain open in CP-0.2-03.
