# Corax conversation UI smoke

**Result:** pass for the shared React/Vite UI path

With the local Runner and Vite development server running, the Corax conversation page was exercised in a browser against the same React bundle used by the Tauri WebView:

1. Sent a first message and observed one Codex reply containing the expected marker.
2. Sent a second message in the same session and observed a second reply containing its marker.
3. Started a longer read-only analysis turn, clicked **停止**, and observed the activity order **已请求停止 → 回合已停止 / Codex 已确认中断**. The composer returned to an enabled idle state afterward.

This verifies the UI event reducer, session reuse, incremental message rendering, and stop state transition through the local Runner. It does not replace the native Tauri accessibility/window process-tree evidence because the unsigned debug binary was not addressable as a macOS accessibility app in this session.
