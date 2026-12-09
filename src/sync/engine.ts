import { bytesToUtf8, utf8ToBytes } from "@noble/hashes/utils";
import {
  computeContentHash,
  createEncryptedKeyBundle,
  decryptEnvelope,
  deriveObjectKey,
  encryptEnvelope,
  generatePqcKeyPair,
  unlockKeyBundle,
  type EncryptedKeyBundle,
  type PqcKeyPair,
  type ScryptParams,
} from "../crypto/pqc";
import { shouldIgnorePath, type IgnoreOptions } from "./ignore";
import { buildConflictCopyPath, planSyncActions } from "./reconcile";
import type {
  ConflictStrategy,
  LocalFileEntry,
  RemoteManifest,
  RemoteStorageAdapter,
  SyncLogEntry,
  SyncResult,
  SyncSnapshot,
  SyncVaultAdapter,
} from "./types";

export const KEY_BUNDLE_OBJECT_KEY = "_meta/key-bundle.json";
export const MANIFEST_OBJECT_KEY = "_meta/manifest.enc";
const MANIFEST_AAD = "r2-pqc-sync:manifest:v1";

export interface SyncRunOptions {
  passphrase: string;
  deviceId: string;
  conflictStrategy: ConflictStrategy;
  ignoreOptions: IgnoreOptions;
  lastSnapshot: SyncSnapshot;
  scryptParams?: ScryptParams;
}

/**
 * Coordinates end-to-end post-quantum encrypted bidirectional synchronization
 * between a local vault adapter and a Cloudflare R2 remote storage adapter.
 */
export class SyncEngine {
  private keyPair: PqcKeyPair | null = null;
  private syncing = false;

  constructor(
    private readonly vault: SyncVaultAdapter,
    private readonly remote: RemoteStorageAdapter
  ) {}

  isSyncing(): boolean {
    return this.syncing;
  }

  getActiveKeyId(): string | null {
    return this.keyPair?.keyId ?? null;
  }

  clearCachedKey(): void {
    if (this.keyPair) {
      this.keyPair.secretKey.fill(0);
      this.keyPair = null;
    }
  }

  /**
   * Unlocks the remote ML-KEM-1024 key bundle if it exists, or initializes a new one
   * and uploads it to R2 on first-time setup.
   */
  async initializeOrUnlockKey(
    passphrase: string,
    scryptParams?: ScryptParams
  ): Promise<{ keyId: string; created: boolean }> {
    const rawBundle = await this.remote.getObject(KEY_BUNDLE_OBJECT_KEY);

    if (!rawBundle) {
      const keyPair = generatePqcKeyPair();
      const bundle = await createEncryptedKeyBundle(keyPair, passphrase, scryptParams);
      const encoded = utf8ToBytes(JSON.stringify(bundle, null, 2));
      await this.remote.putObject(KEY_BUNDLE_OBJECT_KEY, encoded, "application/json");
      this.keyPair = keyPair;
      return { keyId: keyPair.keyId, created: true };
    }

    const parsed = JSON.parse(bytesToUtf8(rawBundle)) as EncryptedKeyBundle;
    const keyPair = await unlockKeyBundle(parsed, passphrase);
    this.keyPair = keyPair;
    return { keyId: keyPair.keyId, created: false };
  }

  /**
   * Executes a full 3-way bidirectional sync cycle.
   */
  async sync(options: SyncRunOptions): Promise<SyncResult> {
    if (this.syncing) {
      throw new Error("A synchronization operation is already in progress.");
    }

    this.syncing = true;
    const logs: SyncLogEntry[] = [];
    const addLog = (
      type: SyncLogEntry["type"],
      message: string,
      path?: string
    ) => {
      logs.push({
        timestamp: new Date().toISOString(),
        type,
        path,
        message,
      });
    };

    try {
      // 1. Ensure PQC keypair is unlocked.
      if (!this.keyPair) {
        const keyResult = await this.initializeOrUnlockKey(
          options.passphrase,
          options.scryptParams
        );
        addLog(
          "info",
          keyResult.created
            ? `Initialized ML-KEM-1024 key (${keyResult.keyId}).`
            : `Unlocked ML-KEM-1024 key (${keyResult.keyId}).`
        );
      }
      const keyPair = this.keyPair!;

      // 2. Fetch and decrypt remote manifest.
      const manifest = await this.fetchRemoteManifest(keyPair, options.deviceId);

      // 3. Scan local vault files and compute content hashes.
      const localFiles: Record<string, LocalFileEntry> = {};
      const localBytesCache = new Map<string, Uint8Array>();
      const stats = await this.vault.listFiles();

      for (const stat of stats) {
        if (shouldIgnorePath(stat.path, options.ignoreOptions)) {
          continue;
        }
        const content = await this.vault.readBinary(stat.path);
        const hash = computeContentHash(content);
        localFiles[stat.path] = {
          path: stat.path,
          mtime: stat.mtime,
          size: content.length,
          hash,
        };
        localBytesCache.set(stat.path, content);
      }

      // Filter remote manifest entries against ignore rules as well.
      const activeRemoteFiles: Record<string, RemoteManifest["files"][string]> = {};
      for (const [path, entry] of Object.entries(manifest.files)) {
        if (!shouldIgnorePath(path, options.ignoreOptions)) {
          activeRemoteFiles[path] = entry;
        }
      }

      // 4. Plan 3-way reconciliation actions.
      const actions = planSyncActions(
        localFiles,
        activeRemoteFiles,
        options.lastSnapshot,
        options.conflictStrategy
      );

      let uploaded = 0;
      let downloaded = 0;
      let deletedLocal = 0;
      let deletedRemote = 0;
      let conflicts = 0;
      let remoteDirty = false;

      const nextManifestFiles = { ...manifest.files };
      const nextSnapshot: SyncSnapshot = {};

      // 5. Execute planned actions.
      for (const action of actions) {
        if (action.type === "noop") {
          if (action.local && action.remote) {
            nextSnapshot[action.path] = {
              hash: action.local.hash,
              mtime: action.local.mtime,
              objectKey: action.remote.objectKey,
            };
          }
          continue;
        }

        if (action.type === "upload" && action.local) {
          const data =
            localBytesCache.get(action.path) ??
            (await this.vault.readBinary(action.path));
          const objectKey = deriveObjectKey(keyPair.secretKey, action.path);
          const encrypted = encryptEnvelope(data, keyPair.publicKey, objectKey);
          await this.remote.putObject(objectKey, encrypted);

          nextManifestFiles[action.path] = {
            path: action.path,
            mtime: action.local.mtime,
            size: data.length,
            hash: action.local.hash,
            objectKey,
          };
          nextSnapshot[action.path] = {
            hash: action.local.hash,
            mtime: action.local.mtime,
            objectKey,
          };
          uploaded++;
          remoteDirty = true;

          if (action.reason.startsWith("conflict-")) {
            conflicts++;
            addLog("conflict", `Uploaded (${action.reason})`, action.path);
          } else {
            addLog("uploaded", action.reason, action.path);
          }
          continue;
        }

        if (action.type === "download" && action.remote) {
          const encrypted = await this.remote.getObject(action.remote.objectKey);
          if (!encrypted) {
            addLog(
              "error",
              `Remote object missing (${action.remote.objectKey}); skipped.`,
              action.path
            );
            continue;
          }
          const plaintext = decryptEnvelope(
            encrypted,
            keyPair,
            action.remote.objectKey
          );
          await this.vault.writeBinary(action.path, plaintext);

          nextSnapshot[action.path] = {
            hash: action.remote.hash,
            mtime: action.remote.mtime,
            objectKey: action.remote.objectKey,
          };
          downloaded++;

          if (action.reason.startsWith("conflict-")) {
            conflicts++;
            addLog("conflict", `Downloaded (${action.reason})`, action.path);
          } else {
            addLog("downloaded", action.reason, action.path);
          }
          continue;
        }

        if (action.type === "delete-local") {
          await this.vault.deleteFile(action.path);
          deletedLocal++;
          if (action.reason.startsWith("conflict-")) {
            conflicts++;
            addLog("conflict", `Deleted locally (${action.reason})`, action.path);
          } else {
            addLog("deleted-local", action.reason, action.path);
          }
          continue;
        }

        if (action.type === "delete-remote" && action.remote) {
          await this.remote.deleteObject(action.remote.objectKey);
          delete nextManifestFiles[action.path];
          deletedRemote++;
          remoteDirty = true;
          if (action.reason.startsWith("conflict-")) {
            conflicts++;
            addLog("conflict", `Deleted remotely (${action.reason})`, action.path);
          } else {
            addLog("deleted-remote", action.reason, action.path);
          }
          continue;
        }

        if (action.type === "conflict-keep-both" && action.local && action.remote) {
          // 1. Download remote version and save it under a conflict copy filename.
          const remoteEncrypted = await this.remote.getObject(action.remote.objectKey);
          if (remoteEncrypted) {
            const remotePlaintext = decryptEnvelope(
              remoteEncrypted,
              keyPair,
              action.remote.objectKey
            );
            const conflictPath = buildConflictCopyPath(action.path);
            await this.vault.writeBinary(conflictPath, remotePlaintext);

            // Also upload the conflict copy so both devices converge with both copies.
            const conflictObjectKey = deriveObjectKey(keyPair.secretKey, conflictPath);
            const conflictEnvelope = encryptEnvelope(
              remotePlaintext,
              keyPair.publicKey,
              conflictObjectKey
            );
            await this.remote.putObject(conflictObjectKey, conflictEnvelope);

            const conflictHash = computeContentHash(remotePlaintext);
            const conflictMtime = Date.now();
            nextManifestFiles[conflictPath] = {
              path: conflictPath,
              mtime: conflictMtime,
              size: remotePlaintext.length,
              hash: conflictHash,
              objectKey: conflictObjectKey,
            };
            nextSnapshot[conflictPath] = {
              hash: conflictHash,
              mtime: conflictMtime,
              objectKey: conflictObjectKey,
            };
            downloaded++;
            uploaded++;
            addLog(
              "conflict",
              `Saved remote version as "${conflictPath}"`,
              action.path
            );
          }

          // 2. Upload local version to the canonical path.
          const localData =
            localBytesCache.get(action.path) ??
            (await this.vault.readBinary(action.path));
          const localObjectKey = deriveObjectKey(keyPair.secretKey, action.path);
          const localEnvelope = encryptEnvelope(
            localData,
            keyPair.publicKey,
            localObjectKey
          );
          await this.remote.putObject(localObjectKey, localEnvelope);

          nextManifestFiles[action.path] = {
            path: action.path,
            mtime: action.local.mtime,
            size: localData.length,
            hash: action.local.hash,
            objectKey: localObjectKey,
          };
          nextSnapshot[action.path] = {
            hash: action.local.hash,
            mtime: action.local.mtime,
            objectKey: localObjectKey,
          };
          uploaded++;
          conflicts++;
          remoteDirty = true;
        }
      }

      // 6. Persist updated encrypted manifest if remote changed.
      let finalRevision = manifest.revision;
      if (remoteDirty) {
        finalRevision = manifest.revision + 1;
        const updatedManifest: RemoteManifest = {
          version: 1,
          revision: finalRevision,
          updatedAt: new Date().toISOString(),
          deviceId: options.deviceId,
          files: nextManifestFiles,
        };
        const encodedManifest = utf8ToBytes(JSON.stringify(updatedManifest));
        const encryptedManifest = encryptEnvelope(
          encodedManifest,
          keyPair.publicKey,
          MANIFEST_AAD
        );
        await this.remote.putObject(MANIFEST_OBJECT_KEY, encryptedManifest);
      }

      return {
        uploaded,
        downloaded,
        deletedLocal,
        deletedRemote,
        conflicts,
        revision: finalRevision,
        snapshot: nextSnapshot,
        logs,
      };
    } finally {
      this.syncing = false;
    }
  }

  private async fetchRemoteManifest(
    keyPair: PqcKeyPair,
    deviceId: string
  ): Promise<RemoteManifest> {
    const raw = await this.remote.getObject(MANIFEST_OBJECT_KEY);
    if (!raw) {
      return {
        version: 1,
        revision: 0,
        updatedAt: new Date().toISOString(),
        deviceId,
        files: {},
      };
    }

    const decrypted = decryptEnvelope(raw, keyPair, MANIFEST_AAD);
    const parsed = JSON.parse(bytesToUtf8(decrypted)) as RemoteManifest;
    if (parsed.version !== 1 || typeof parsed.files !== "object") {
      throw new Error("Unsupported or corrupted remote sync manifest.");
    }
    return parsed;
  }
}
