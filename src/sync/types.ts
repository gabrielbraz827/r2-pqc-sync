export type ConflictStrategy =
  | "keep-both"
  | "newest-wins"
  | "local-wins"
  | "remote-wins";

export interface VaultFileStat {
  path: string;
  mtime: number;
  size: number;
}

export interface LocalFileEntry extends VaultFileStat {
  hash: string;
}

export interface RemoteFileEntry {
  path: string;
  mtime: number;
  size: number;
  hash: string;
  objectKey: string;
}

export interface RemoteManifest {
  version: 1;
  revision: number;
  updatedAt: string;
  deviceId: string;
  files: Record<string, RemoteFileEntry>;
}

export interface SyncSnapshotEntry {
  hash: string;
  mtime: number;
  objectKey: string;
}

export type SyncSnapshot = Record<string, SyncSnapshotEntry>;

export type SyncActionType =
  | "upload"
  | "download"
  | "delete-local"
  | "delete-remote"
  | "conflict-keep-both"
  | "noop";

export interface SyncAction {
  type: SyncActionType;
  path: string;
  reason: string;
  local?: LocalFileEntry;
  remote?: RemoteFileEntry;
}

export type SyncLogEntryType =
  | "uploaded"
  | "downloaded"
  | "deleted-local"
  | "deleted-remote"
  | "conflict"
  | "error"
  | "info";

export interface SyncLogEntry {
  timestamp: string;
  type: SyncLogEntryType;
  path?: string;
  message: string;
}

export interface SyncResult {
  uploaded: number;
  downloaded: number;
  deletedLocal: number;
  deletedRemote: number;
  conflicts: number;
  revision: number;
  snapshot: SyncSnapshot;
  logs: SyncLogEntry[];
}

export interface SyncVaultAdapter {
  listFiles(): Promise<VaultFileStat[]>;
  readBinary(path: string): Promise<Uint8Array>;
  writeBinary(path: string, data: Uint8Array): Promise<void>;
  deleteFile(path: string): Promise<void>;
}

export interface RemoteStorageAdapter {
  getObject(key: string): Promise<Uint8Array | null>;
  putObject(
    key: string,
    data: Uint8Array,
    contentType?: string
  ): Promise<{ etag?: string }>;
  deleteObject(key: string): Promise<void>;
}
