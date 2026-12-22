# 0010: Codex app-server approval request contract

- **Status:** Accepted for Corax 0.2 Codex CLI `0.177.4` only; re-probe required on supported-version change
- **Date:** 2026-12-22
- **Evidence:** [isolated approval probe](../acceptance/0.2/approval-probe-2026-12-22.md)
- **Related plan:** [PLAN_0.2.md](../PLAN_0.2.md)

## Context

The 0.1 Codex adapter discarded method and params for server-originated JSON-RPC requests and replied with `-32601`. Static schemas identified candidate approval methods but could not confirm actual frames or response correlation. 0.2 requires the adapter to preserve and verify the real protocol before it can expose approval behavior.

## Observed wire contract

Isolated runs against the local Codex `0.177.4` app-server observed both `item/fileChange/requestApproval` and `item/commandExecution/requestApproval` as JSON-RPC server requests. The request uses the server-selected JSON-RPC `id`; observed IDs were numeric `0`. Both request types carried `threadId`, `turnId`, and `itemId`, and the probe verified the first two matched the active thread and turn before responding.

For the file-change request, the sanitized params contained `itemId`, `startedAtMs`, `threadId`, and `turnId` as required fields, with optional `grantRoot: null` and `reason: null`. The command request included `command`, `cwd`, `kind`, `availableDecisions`, `commandActions`, `environmentId`, `reason`, `startedAtMs`, `threadId`, `turnId`, and `itemId`; command and path values are intentionally redacted from the committed record.

For both observed requests, the probe sent a JSON-RPC response using the same `id`:

```json
{ "jsonrpc": "2.0", "id": 0, "result": { "decision": "decline" } }
```

The app-server accepted `decline` for both request types and emitted `turn/completed` with status `completed`. It accepted `accept` for an isolated file-change request and created only the probe file; the probe checked exact content, inode identity and SHA-256 before deleting that exact managed file. It accepted `accept` for a command request only after runtime checks confirmed the exact predeclared `printf` operation, the exact temporary workspace cwd, `kind=command`, no additional permission profile, and `accept` present in `availableDecisions`; the probe verified the exact output file and removed it. A `cancel` response to a file-change request produced `turn/completed` with status `interrupted` and no file write.

## Decision

1. The Codex adapter must preserve server request method, ID, and params until a bounded, method-specific decoder has validated them. Unsupported requests must remain fail-closed and receive a stable rejection.
2. Approval response must be sent as a JSON-RPC `result` on the exact server-provided request ID. A response may only be created after validating method, payload, active session/thread/turn/item ownership, and one unresolved approval record.
3. Corax may return only the one-request decisions `accept`, `decline` and `cancel`. `acceptForSession`, execpolicy amendments and network-policy amendments are unsupported and must never be emitted. For `accept`, the response must be the literal one-time `accept` decision even when the request offers session or amendment choices.
4. A file-change request with a non-null `grantRoot` must not be accepted in this contract. A command request may be accepted only when its command and cwd are in the exact approved display scope, no additional permission profile is requested, and `accept` is an available decision. The Runner must validate these conditions before accepting the UI response.
5. `decline` continues the turn; `cancel` stops the turn. On the observed cancel path, the terminal status was `interrupted`. The UI must distinguish these outcomes.
6. `read-only` + `on-request` remains the product default until all 0.2 UI, protocol, cleanup and gate tests pass. These probes are isolated proof of the approval callback contract; they do not authorize wider default sandbox permissions.
7. The Corax event contract must not expose raw Codex JSON. It may expose only bounded and redacted approval fields required for display and exact request correlation.

## Scope and unresolved evidence

This decision covers file-change and command-execution accept/decline requests, plus file-change cancel, on macOS with Codex CLI `0.177.4`. It does not confirm command cancel behavior, `item/permissions/requestApproval`, expiry semantics, process cleanup on Windows, or another CLI version. It does not define those behaviors by analogy. They require separate real probes and tests before support.

The repeated isolated probe left no process, workspace, listener, or manifest asset. It did not modify the user's selected workspace, Codex configuration, authentication state, or application defaults.
