import type {
  ConflictStrategy,
  LocalFileEntry,
  RemoteFileEntry,
  SyncAction,
  SyncSnapshot,
} from "./types";

/**
 * Generates a deterministic conflict copy filename preserving the original extension.
 * Example: "notes/plan.md" -> "notes/plan.conflict-20261209-201500.md"
 */
export function buildConflictCopyPath(originalPath: string, now: Date = new Date()): string {
  const stamp = now
    .toISOString()
    .replace(/[-:]/g, "")
    .replace("T", "-")
    .slice(0, 15); // YYYYMMDD-HHMMSS

  const lastSlash = originalPath.lastIndexOf("/");
  const dir = lastSlash >= 0 ? originalPath.slice(0, lastSlash + 1) : "";
  const filename = lastSlash >= 0 ? originalPath.slice(lastSlash + 1) : originalPath;

  const lastDot = filename.lastIndexOf(".");
  if (lastDot > 0) {
    const base = filename.slice(0, lastDot);
    const ext = filename.slice(lastDot);
    return `${dir}${base}.conflict-${stamp}${ext}`;
  }
  return `${dir}${filename}.conflict-${stamp}`;
}

/**
 * Performs 3-way reconciliation between:
 *  - localFiles: current state of the local Obsidian vault
 *  - remoteFiles: current state of the decrypted remote manifest on Cloudflare R2
 *  - baseSnapshot: state recorded at the end of the last successful sync
 */
export function planSyncActions(
  localFiles: Record<string, LocalFileEntry>,
  remoteFiles: Record<string, RemoteFileEntry>,
  baseSnapshot: SyncSnapshot,
  strategy: ConflictStrategy
): SyncAction[] {
  const allPaths = new Set<string>([
    ...Object.keys(localFiles),
    ...Object.keys(remoteFiles),
    ...Object.keys(baseSnapshot),
  ]);

  const sortedPaths = Array.from(allPaths).sort();
  const actions: SyncAction[] = [];

  for (const path of sortedPaths) {
    const local = localFiles[path];
    const remote = remoteFiles[path];
    const base = baseSnapshot[path];

    // Case 1: Present on both local and remote
    if (local && remote) {
      if (local.hash === remote.hash) {
        actions.push({
          type: "noop",
          path,
          reason: "identical-content",
          local,
          remote,
        });
        continue;
      }

      if (base) {
        const localChanged = local.hash !== base.hash;
        const remoteChanged = remote.hash !== base.hash;

        if (localChanged && !remoteChanged) {
          actions.push({
            type: "upload",
            path,
            reason: "local-modified",
            local,
            remote,
          });
          continue;
        }

        if (!localChanged && remoteChanged) {
          actions.push({
            type: "download",
            path,
            reason: "remote-modified",
            local,
            remote,
          });
          continue;
        }
      }

      // Both changed since last sync, or created independently on both sides -> conflict
      actions.push(resolveModifyModifyConflict(path, local, remote, strategy));
      continue;
    }

    // Case 2: Present locally, absent remotely
    if (local && !remote) {
      if (!base) {
        actions.push({
          type: "upload",
          path,
          reason: "local-created",
          local,
        });
      } else if (local.hash === base.hash) {
        actions.push({
          type: "delete-local",
          path,
          reason: "remote-deleted",
          local,
        });
      } else {
        // Modified locally while deleted remotely
        if (strategy === "remote-wins") {
          actions.push({
            type: "delete-local",
            path,
            reason: "conflict-remote-delete-wins",
            local,
          });
        } else {
          actions.push({
            type: "upload",
            path,
            reason: "conflict-local-edit-preserved",
            local,
          });
        }
      }
      continue;
    }

    // Case 3: Absent locally, present remotely
    if (!local && remote) {
      if (!base) {
        actions.push({
          type: "download",
          path,
          reason: "remote-created",
          remote,
        });
      } else if (remote.hash === base.hash) {
        actions.push({
          type: "delete-remote",
          path,
          reason: "local-deleted",
          remote,
        });
      } else {
        // Deleted locally while modified remotely
        if (strategy === "local-wins") {
          actions.push({
            type: "delete-remote",
            path,
            reason: "conflict-local-delete-wins",
            remote,
          });
        } else {
          actions.push({
            type: "download",
            path,
            reason: "conflict-remote-edit-preserved",
            remote,
          });
        }
      }
      continue;
    }

    // Case 4: Absent on both sides (deleted on both) -> noop
    actions.push({
      type: "noop",
      path,
      reason: "both-deleted",
    });
  }

  return actions;
}

function resolveModifyModifyConflict(
  path: string,
  local: LocalFileEntry,
  remote: RemoteFileEntry,
  strategy: ConflictStrategy
): SyncAction {
  switch (strategy) {
    case "local-wins":
      return {
        type: "upload",
        path,
        reason: "conflict-local-wins",
        local,
        remote,
      };
    case "remote-wins":
      return {
        type: "download",
        path,
        reason: "conflict-remote-wins",
        local,
        remote,
      };
    case "newest-wins":
      if (local.mtime >= remote.mtime) {
        return {
          type: "upload",
          path,
          reason: "conflict-newest-local-wins",
          local,
          remote,
        };
      }
      return {
        type: "download",
        path,
        reason: "conflict-newest-remote-wins",
        local,
        remote,
      };
    case "keep-both":
    default:
      return {
        type: "conflict-keep-both",
        path,
        reason: "conflict-keep-both",
        local,
        remote,
      };
  }
}
