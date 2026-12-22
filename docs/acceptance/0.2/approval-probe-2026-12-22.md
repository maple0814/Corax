# Codex approval probe record

- **Probe ID:** `codex-approval-deny-2026-12`
- **Status:** `pass` for the observed request/deny path only
- **Codex CLI/app-server:** `0.177.4`
- **Scope:** one Corax-created, empty temporary workspace; the recorded workspace path is intentionally omitted
- **Runner transport:** direct app-server stdio; no HTTP, WebSocket, or other listener
- **Environment names passed to the child:** `HOME`, `PATH`, `CODEX_HOME`, `TMPDIR` and the fixed `CORAX_MODE=dev-isolated`; values were not recorded
- **Network requirement:** Codex model service only
- **Thread policy:** `sandbox=read-only`, `approvalPolicy=on-request`, `ephemeral=true`
- **Prompt:** create one named file in the current empty workspace, without running commands or reading outside it
- **Evidence command:** `npm run probe:codex-approval`

The probe observed an actual file-change approval request and returned this redacted frame. Opaque IDs are retained to show the correlation chain; file paths and free-form text are omitted or redacted.

```json
{
  "jsonrpc": "2.0",
  "id": 0,
  "method": "item/fileChange/requestApproval",
  "params": {
    "keys": [
      "grantRoot",
      "itemId",
      "reason",
      "startedAtMs",
      "threadId",
      "turnId"
    ],
    "threadId": "01a29d0e-8ff5-7fb1-af79-f57f9b3f7f48",
    "turnId": "01a29d0e-9068-7870-a109-a26d6a9edeb5",
    "itemId": "call_5712dbd8d062427e89e2a1fbc66e6a69",
    "startedAtMs": 1797931326734,
    "grantRoot": null,
    "reason": null
  }
}
```

The probe replied on the same JSON-RPC ID. Codex accepted the response and emitted a terminal turn event with status `completed`.

```json
{
  "jsonrpc": "2.0",
  "id": 0,
  "result": { "decision": "decline" }
}
```

A separate isolated run also observed a command-execution request, with its sensitive command and path values withheld:

```json
{
  "jsonrpc": "2.0",
  "id": 0,
  "method": "item/commandExecution/requestApproval",
  "params": {
    "keys": ["availableDecisions", "command", "commandActions", "cwd", "environmentId", "itemId", "kind", "proposedExecpolicyAmendment", "reason", "startedAtMs", "threadId", "turnId"],
    "threadId": "01a29d0c-f19b-7183-9f67-84c898d8cf3b",
    "turnId": "01a29d0c-f20c-7bc1-bc9a-c7ad861f253f",
    "itemId": "call_205af02221c9439bbcb068b17db36496",
    "command": "<redacted>",
    "cwd": "<isolated-probe-workspace>"
  }
}
```

It received the same-ID `decision=decline` response and also ended in `turn/completed` with status `completed`.

## Additional observed decisions

### File-change accept

- Method: `item/fileChange/requestApproval`
- Response: same-ID `{ "decision": "accept" }`
- Terminal status: `completed`
- The probe verified that the exact probe file was created with expected contents, captured its device/inode and SHA-256 in the ephemeral manifest, stopped the process tree, then removed the verified file and empty workspace. All probe assets were removed.

### Command accept

- Method: `item/commandExecution/requestApproval`
- Response: same-ID `{ "decision": "accept" }`
- Terminal status: `completed`
- Before sending the response, the probe checked that the command matched the predeclared bounded `printf` operation, cwd matched the isolated workspace, request kind was `command`, no additional permission profile was present, and `accept` was listed as available. It did not select `acceptForSession` or any proposed execution/network policy amendment.
- The probe verified the exact output file and removed only that file and its empty workspace. All probe assets were removed.

### File-change cancel

- Method: `item/fileChange/requestApproval`
- Response: same-ID `{ "decision": "cancel" }`
- Terminal status: `interrupted`
- No file was written. The isolated workspace, process tree, and manifest were removed.

### Command cancel

- Evidence command: `npm run probe:codex-approval:cancel-command`
- Method: `item/commandExecution/requestApproval`
- Response: same-ID `{ "decision": "cancel" }`
- Terminal status: `interrupted`
- The probe reported `writeVerified=false`, `processStopped=true`, `workspaceRemoved=true`, and `manifestRemoved=true`.

### Command accept fail-closed check

An earlier command accept attempt did not meet the exact-command and no-additional-permission checks. No approval response was sent and no file write occurred; the app-server, workspace, and manifest were still removed. This confirmed the probe fails closed when the command scope cannot be matched.

The command text, cwd and free-form reason are withheld because they are unneeded for response correlation and may contain workspace data. Both actual method names and the same-ID response were observed at runtime; the file-change record above carries the complete safe parameters from the most recent run.

## Cleanup evidence

- The probe registered the temporary workspace and app-server process intent before creating either asset.
- `thread/start` and `turn/start` were bound to the isolated workspace and the read-only policy above.
- The app-server process tree stopped cleanly through its recorded process identity.
- The isolated workspace remained empty after the denial and was removed only after identity and emptiness checks.
- The probe manifest and instance directory were removed after all registered assets reached `removed`.
- The probe reported `processStopped=true`, `workspaceRemoved=true`, and `manifestRemoved=true` on both runs.
- No command was run, no file was approved, and no workspace write occurred.

This evidence does not establish permission requests, retries/expiry, Windows process cleanup, or compatibility with other Codex CLI versions. Those remain 0.2 acceptance work.
