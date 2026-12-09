import type { LanguagePreference } from "./i18n";
import type { ConflictStrategy, SyncSnapshot } from "./sync/types";

export interface R2PqcSyncSettings {
  accountId: string;
  bucketName: string;
  accessKeyId: string;
  secretAccessKey: string;
  customEndpoint: string;
  remotePrefix: string;
  passphrase: string;
  autoSync: boolean;
  syncOnStartup: boolean;
  syncIntervalMinutes: number;
  conflictStrategy: ConflictStrategy;
  syncObsidianDir: boolean;
  ignoredPatterns: string;
  language: LanguagePreference;
  debugLogging: boolean;
}

export interface PluginPersistedData {
  settings: R2PqcSyncSettings;
  deviceId: string;
  lastSyncTime: string | null;
  lastSyncState: SyncSnapshot;
}

export const DEFAULT_SETTINGS: R2PqcSyncSettings = {
  accountId: "",
  bucketName: "",
  accessKeyId: "",
  secretAccessKey: "",
  customEndpoint: "",
  remotePrefix: "",
  passphrase: "",
  autoSync: false,
  syncOnStartup: false,
  syncIntervalMinutes: 5,
  conflictStrategy: "keep-both",
  syncObsidianDir: false,
  ignoredPatterns: ".git/\n.trash/\n.DS_Store\n*.tmp",
  language: "auto",
  debugLogging: false,
};

export function isR2Configured(settings: R2PqcSyncSettings): boolean {
  const hasEndpoint =
    settings.accountId.trim().length > 0 ||
    settings.customEndpoint.trim().length > 0;
  return (
    hasEndpoint &&
    settings.bucketName.trim().length > 0 &&
    settings.accessKeyId.trim().length > 0 &&
    settings.secretAccessKey.trim().length > 0
  );
}

export function isSyncReady(settings: R2PqcSyncSettings): boolean {
  return isR2Configured(settings) && settings.passphrase.length > 0;
}
