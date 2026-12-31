import { unassociatedHistory } from "../config/unassociated.js";
import { terminal, workflowEvent } from "../persistence/workflows.js";
import { randomUUID } from "node:crypto";
import type { CodexAppServerPort } from "../codex/app-server.js";
import { retainFailure } from "../isolation/manifest.js";
import type {
  EventProjection,
  PersistenceStore,
} from "../persistence/store-port.js";
import {
  CORAX_PROTOCOL_VERSION,
  type CoraxEvent,
} from "../protocol/envelope.js";
import type { RunnerAssetRegistry } from "./runner-assets.js";
import type { SessionEventSink } from "./session-state.js";
import { checksum, rootIdentity } from "../workspace/approved-files.js";
import { migrateWorkspaceHistory } from "../persistence/workspace-migration.js";
import { legacyWorkspaceDatabasePath } from "../persistence/session-repository.js";

export function projectionFor(event: CoraxEvent): EventProjection {
  if (event.type !== "approval.requested" && event.type !== "approval.resolved")
    return {};
  const { approvalId, status, decision, expiresAt } = event.payload;
  const { sessionId, threadId, turnId, itemId, occurredAt } = event;
  if (
    !threadId ||
    !turnId ||
    !itemId ||
    typeof approvalId !== "string" ||
    typeof status !== "string" ||
    typeof expiresAt !== "string"
  )
    throw new Error("persistence_invalid_approval");
  return {
    approval: {
      approvalId,
      sessionId,
      threadId,
      turnId,
      itemId,
      status,
      decision: typeof decision === "string" ? decision : undefined,
      occurredAt,
      expiresAt,
    },
  };
}

export async function openRunnerHistory(options: {
  assets: RunnerAssetRegistry;
  workspace: string;
  codex: CodexAppServerPort;
  unassociated?: boolean;
  persistence?: PersistenceStore;
  fail: () => void;
  broadcast: (event: CoraxEvent) => void;
}) {
  const { assets, workspace, codex } = options;
  const { projectRoot, manifest } = assets.instance;
  const { instanceId } = manifest;
  let store: PersistenceStore;
  let workspaceDigest: string;
  try {
    workspaceDigest = checksum(rootIdentity(workspace));
    const { SqliteStore, workspaceDatabasePath } =
      await import("../persistence/sqlite-store.js");
    const databasePath =
      options.persistence?.path ??
      (options.unassociated
        ? unassociatedHistory(projectRoot, workspace)
        : workspaceDatabasePath(projectRoot, workspace));
    assets.registerUserDataAsset({
      assetId: `${instanceId}:history-database`,
      assetType: "sqlite_database",
      locator: databasePath,
      cleanupPolicy: "retain_until_user_data_delete_with_wal_and_shm",
    });
    let migrationAsset = 0;
    const legacyPath = legacyWorkspaceDatabasePath(projectRoot, workspace);
    // The current user-root layout is already the latest location. Its
    // legacy path resolves to the same file, so opening a new Runner must not
    // inspect or migrate a workspace-local `.corax` directory. Packaged
    // compatibility still uses the guarded snapshot path when the locations
    // differ.
    if (
      !options.unassociated &&
      !options.persistence &&
      legacyPath !== databasePath
    )
      migrateWorkspaceHistory(legacyPath, databasePath, (locator) =>
        assets.registerUserDataAsset({
          assetId: `${instanceId}:history-migration:${migrationAsset++}`,
          assetType: "sqlite_migration",
          locator,
          cleanupPolicy: "retain_until_user_data_delete",
        }),
      );
    store = options.persistence ?? new SqliteStore(databasePath);
  } catch (error) {
    if (!assets.cleanup().removed) retainFailure(assets.instance, "startup");
    throw new Error("Corax persistence startup failed", { cause: error });
  }
  let claimed = false;
  let failed = false;
  let sequence: number;
  const releaseStore = (nativeStopped = false): boolean => {
    try {
      if (claimed && nativeStopped)
        store.recordRunnerProcess(
          instanceId,
          process.pid,
          codex.identity ?? {},
          "exited",
        );
    } catch {
      failed = true;
    }
    try {
      store.close();
    } catch {
      failed = true;
    }
    return !failed;
  };
  try {
    store.claimRunnerProcess(instanceId, process.pid);
    claimed = true;
    sequence = store.latestSequence();
  } catch (error) {
    if (!releaseStore() || !assets.cleanup().removed)
      retainFailure(assets.instance, "startup");
    throw new Error("Corax persistence startup failed", { cause: error });
  }

  const emit: SessionEventSink = (type, session, payload, ids) => {
    if (failed) throw new Error("persistence_event_append_failed");
    const event: CoraxEvent = {
      version: CORAX_PROTOCOL_VERSION,
      eventId: randomUUID(),
      seq: sequence + 1,
      type,
      sessionId: session.id,
      threadId: session.threadId,
      turnId: ids?.turnId ?? session.activeTurnId,
      itemId: ids?.itemId,
      occurredAt: new Date().toISOString(),
      payload:
        type === "turn.started" ? { ...payload, workspaceDigest } : payload,
    };
    try {
      event.previousSessionSeq = store.latestSequence(session.id);
      store.appendEvent(event, {
        ...projectionFor(event),

        initialImport: ids?.initialImport,
        importDigest: ids?.importDigest,
        publicReceipt: ids?.publicReceipt,
        resume: ids?.resume,
      });
      sequence = event.seq;
    } catch (error) {
      failed = true;
      options.fail();
      throw new Error("persistence_event_append_failed", { cause: error });
    }
    options.broadcast(event);
    if (type === "run.fact" && terminal(payload) && store.workflow) {
      let result;
      try {
        result = workflowEvent(payload, () =>
          store.workflow!(session.id, payload.runId),
        );
      } catch (error) {
        failed = true;
        options.fail();
        throw new Error("persistence_workflow_failed", { cause: error });
      }
      emit(result.type, session, result.payload);
    }
  };
  return { store, emit, releaseStore };
}
