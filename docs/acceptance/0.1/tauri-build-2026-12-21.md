# Tauri desktop build and launch check

**Result:** build pass; interactive GUI evidence not run

The macOS Tauri release build completed and produced `src-tauri/target/release/corax-desktop`. A development launch also started Vite at `http://127.0.0.1:4173/`, the Tauri debug binary, and the project-local Runner on loopback port `4310`; `/health` returned the Corax Runner health response. Stopping the development command removed the Runner process and left no `.corax/dev` instance directories.

The current execution session could not expose the unsigned debug binary as an accessibility-addressable macOS application, so no GUI typing, two-turn rendering, stop-button ordering, or window-level process-tree screenshot was recorded. Those remain `01-INTERRUPT`, `01-CLEANUP`, and `01-DESKTOP` evidence gaps. This launch check is retained as startup/teardown evidence only.

| Check | Result |
|---|---|
| `npm run tauri:build` | pass |
| release binary | `src-tauri/target/release/corax-desktop` |
| Tauri dev Vite startup | pass |
| Runner `/health` while Tauri dev was running | pass |
| Tauri dev shutdown | pass; no retained Corax instance directory |
| Accessibility-addressable GUI interaction | not run in this session |
