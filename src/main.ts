import { Notice, Plugin, getLanguage, requireApiVersion } from "obsidian";
import { setLocale, t } from "./i18n";
import { R2Client } from "./r2/client";
import { ObsidianHttpTransport } from "./r2/obsidian-transport";
import {
  DEFAULT_SETTINGS,
  isR2Configured,
  isSyncReady,
  type PluginPersistedData,
  type R2PqcSyncSettings,
} from "./settings";
import { SyncEngine } from "./sync/engine";
import { parseIgnorePatterns } from "./sync/ignore";
import { ObsidianVaultAdapter } from "./sync/obsidian-vault-adapter";
import type { SyncLogEntry, SyncSnapshot } from "./sync/types";
import { R2PqcSyncSettingTab } from "./ui/settings-tab";
import { SyncLogModal } from "./ui/sync-log-modal";

type SyncStatusState = "idle" | "syncing" | "synced" | "error" | "unconfigured";

const MAX_ACTIVITY_LOG_ENTRIES = 200;
const AUTO_SYNC_DEBOUNCE_MS = 10_000;

export default class R2PqcSyncPlugin extends Plugin {
  settings: R2PqcSyncSettings = { ...DEFAULT_SETTINGS };
  private deviceId = "";
  private lastSyncTime: string | null = null;
  private lastSyncState: SyncSnapshot = {};
  private activityLog: SyncLogEntry[] = [];
  private statusBarEl: HTMLElement | null = null;
  private syncEngine: SyncEngine | null = null;
  private autoSyncIntervalId: number | null = null;
  private debounceTimerId: number | null = null;
  private currentStatus: SyncStatusState = "unconfigured";

  async onload(): Promise<void> {
    await this.loadPersistedData();
    this.applyLocale();

    this.addRibbonIcon("refresh-cw", t("ribbon.syncTooltip"), () => {
      void this.runSync();
    });

    this.statusBarEl = this.addStatusBarItem();
    this.statusBarEl.addClass("r2-pqc-sync-status-bar");
    this.statusBarEl.addEventListener("click", () => {
      new SyncLogModal(this.app, this).open();
    });
    this.updateStatus(isSyncReady(this.settings) ? "idle" : "unconfigured");

    this.addCommand({
      id: "sync-now",
      name: t("command.syncNow"),
      callback: () => {
        void this.runSync();
      },
    });

    this.addCommand({
      id: "test-connection",
      name: t("command.testConnection"),
      callback: () => {
        void this.testR2Connection();
      },
    });

    this.addCommand({
      id: "view-sync-log",
      name: t("command.openSyncLog"),
      callback: () => {
        new SyncLogModal(this.app, this).open();
      },
    });

    this.addCommand({
      id: "show-status",
      name: t("command.checkStatus"),
      callback: () => {
        const lastSync = this.lastSyncTime
          ? new Date(this.lastSyncTime).toLocaleString()
          : t("status.neverSynced");
        new Notice(
          t("notice.statusSummary", {
            status: this.getStatusText(this.currentStatus),
            lastSync,
            tracked: Object.keys(this.lastSyncState).length,
          })
        );
      },
    });

    this.addSettingTab(new R2PqcSyncSettingTab(this.app, this));

    // Watch vault edits for debounced auto-sync.
    const scheduleDebouncedSync = () => {
      if (!this.settings.autoSync || !isSyncReady(this.settings)) return;
      if (this.syncEngine?.isSyncing()) return;

      if (this.debounceTimerId !== null) {
        window.clearTimeout(this.debounceTimerId);
      }
      this.debounceTimerId = window.setTimeout(() => {
        this.debounceTimerId = null;
        void this.runSync(true);
      }, AUTO_SYNC_DEBOUNCE_MS);
    };

    this.registerEvent(this.app.vault.on("create", scheduleDebouncedSync));
    this.registerEvent(this.app.vault.on("modify", scheduleDebouncedSync));
    this.registerEvent(this.app.vault.on("delete", scheduleDebouncedSync));
    this.registerEvent(this.app.vault.on("rename", scheduleDebouncedSync));

    this.configureAutoSync();

    if (this.settings.syncOnStartup && isSyncReady(this.settings)) {
      this.app.workspace.onLayoutReady(() => {
        window.setTimeout(() => {
          void this.runSync(true);
        }, 2500);
      });
    }
  }

  onunload(): void {
    this.clearTimers();
    this.syncEngine?.clearCachedKey();
    this.syncEngine = null;
  }

  applyLocale(): void {
    const obsidianLocale = requireApiVersion("1.8.7") ? getLanguage() : undefined;
    setLocale(this.settings.language, obsidianLocale);
    this.updateStatus(this.currentStatus);
  }

  getActiveKeyId(): string | null {
    return this.syncEngine?.getActiveKeyId() ?? null;
  }

  invalidateCryptoSession(): void {
    this.syncEngine?.clearCachedKey();
    this.syncEngine = null;
  }

  getActivityLog(): readonly SyncLogEntry[] {
    return this.activityLog;
  }

  clearActivityLog(): void {
    this.activityLog = [];
  }

  configureAutoSync(): void {
    if (this.autoSyncIntervalId !== null) {
      window.clearInterval(this.autoSyncIntervalId);
      this.autoSyncIntervalId = null;
    }

    if (!this.settings.autoSync) {
      return;
    }

    const minutes = Math.max(1, this.settings.syncIntervalMinutes || 5);
    this.autoSyncIntervalId = this.registerInterval(
      window.setInterval(() => {
        if (isSyncReady(this.settings) && !this.syncEngine?.isSyncing()) {
          void this.runSync(true);
        }
      }, minutes * 60 * 1000)
    );
  }

  async testR2Connection(): Promise<boolean> {
    if (!isR2Configured(this.settings)) {
      new Notice(t("notice.missingConfig"));
      return false;
    }

    try {
      const client = this.createR2Client();
      await client.testConnection();
      new Notice(t("notice.connectionSuccess"));
      return true;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.debugLog("R2 connection error:", error);
      new Notice(t("notice.connectionFailed", { error: message }));
      return false;
    }
  }

  async initializeOrUnlockKey(): Promise<boolean> {
    if (!isR2Configured(this.settings)) {
      new Notice(t("notice.missingConfig"));
      return false;
    }
    if (!this.settings.passphrase) {
      new Notice(t("notice.passphraseRequired"));
      return false;
    }

    try {
      const engine = this.getOrCreateSyncEngine();
      const result = await engine.initializeOrUnlockKey(this.settings.passphrase);
      new Notice(
        result.created ? t("notice.keyInitialized") : t("notice.keyUnlocked")
      );
      return true;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.debugLog("Key initialization/unlock error:", error);
      new Notice(t("notice.keyFailed", { error: message }));
      return false;
    }
  }

  async runSync(silent = false): Promise<void> {
    if (!isSyncReady(this.settings)) {
      this.updateStatus("unconfigured");
      if (!silent) {
        new Notice(t("notice.missingConfig"));
      }
      return;
    }

    const engine = this.getOrCreateSyncEngine();
    if (engine.isSyncing()) {
      if (!silent) {
        new Notice(t("notice.syncAlreadyRunning"));
      }
      return;
    }

    this.updateStatus("syncing");
    if (!silent) {
      new Notice(t("notice.syncStarted"));
    }

    try {
      const result = await engine.sync({
        passphrase: this.settings.passphrase,
        deviceId: this.deviceId,
        conflictStrategy: this.settings.conflictStrategy,
        ignoreOptions: {
          syncObsidianDir: this.settings.syncObsidianDir,
          ignoredPatterns: parseIgnorePatterns(this.settings.ignoredPatterns),
          configDir: this.app.vault.configDir,
          pluginId: this.manifest.id,
        },
        lastSnapshot: this.lastSyncState,
      });

      this.lastSyncState = result.snapshot;
      this.lastSyncTime = new Date().toISOString();
      await this.savePersistedData();

      this.appendLogs(result.logs);
      this.updateStatus("synced");

      const totalDeleted = result.deletedLocal + result.deletedRemote;
      const totalChanges = result.uploaded + result.downloaded + totalDeleted;

      if (!silent || result.conflicts > 0) {
        if (result.conflicts > 0) {
          new Notice(
            t("notice.syncCompletedWithConflicts", {
              conflicts: result.conflicts,
              uploaded: result.uploaded,
              downloaded: result.downloaded,
              deleted: totalDeleted,
            })
          );
        } else if (totalChanges === 0) {
          new Notice(t("notice.syncUpToDate"));
        } else {
          new Notice(
            t("notice.syncCompleted", {
              uploaded: result.uploaded,
              downloaded: result.downloaded,
              deleted: totalDeleted,
            })
          );
        }
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.debugLog("Sync failed:", error);
      this.appendLogs([
        {
          timestamp: new Date().toISOString(),
          type: "error",
          message,
        },
      ]);
      this.updateStatus("error");
      new Notice(t("notice.syncFailed", { error: message }));
    }
  }

  async saveSettings(): Promise<void> {
    // Recreate sync engine on R2 config changes while keeping key cache reset safe.
    this.syncEngine?.clearCachedKey();
    this.syncEngine = null;
    await this.savePersistedData();
    this.updateStatus(isSyncReady(this.settings) ? "idle" : "unconfigured");
  }

  private createR2Client(): R2Client {
    return new R2Client(
      {
        accountId: this.settings.accountId,
        bucketName: this.settings.bucketName,
        accessKeyId: this.settings.accessKeyId,
        secretAccessKey: this.settings.secretAccessKey,
        customEndpoint: this.settings.customEndpoint,
        remotePrefix: this.settings.remotePrefix,
      },
      new ObsidianHttpTransport()
    );
  }

  private getOrCreateSyncEngine(): SyncEngine {
    if (!this.syncEngine) {
      const vaultAdapter = new ObsidianVaultAdapter(
        this.app,
        this.settings.syncObsidianDir
      );
      const r2Client = this.createR2Client();
      this.syncEngine = new SyncEngine(vaultAdapter, r2Client);
    }
    return this.syncEngine;
  }

  private async loadPersistedData(): Promise<void> {
    const raw = (await this.loadData()) as Partial<PluginPersistedData> | null;
    this.settings = {
      ...DEFAULT_SETTINGS,
      ...(raw?.settings ?? {}),
    };
    this.deviceId = raw?.deviceId || generateDeviceId();
    this.lastSyncTime = raw?.lastSyncTime ?? null;
    this.lastSyncState = raw?.lastSyncState ?? {};
  }

  private async savePersistedData(): Promise<void> {
    const data: PluginPersistedData = {
      settings: this.settings,
      deviceId: this.deviceId,
      lastSyncTime: this.lastSyncTime,
      lastSyncState: this.lastSyncState,
    };
    await this.saveData(data);
  }

  private appendLogs(entries: SyncLogEntry[]): void {
    this.activityLog.push(...entries);
    if (this.activityLog.length > MAX_ACTIVITY_LOG_ENTRIES) {
      this.activityLog = this.activityLog.slice(-MAX_ACTIVITY_LOG_ENTRIES);
    }
  }

  private updateStatus(state: SyncStatusState): void {
    this.currentStatus = state;
    if (!this.statusBarEl) return;

    this.statusBarEl.setText(this.getStatusText(state));
    const tooltip = this.lastSyncTime
      ? t("status.lastSynced", {
          time: new Date(this.lastSyncTime).toLocaleString(),
        })
      : t("status.neverSynced");
    this.statusBarEl.setAttribute("aria-label", tooltip);
    this.statusBarEl.setAttribute("title", tooltip);
  }

  private getStatusText(state: SyncStatusState): string {
    switch (state) {
      case "syncing":
        return t("status.syncing");
      case "synced":
        return t("status.synced");
      case "error":
        return t("status.error");
      case "unconfigured":
        return t("status.unconfigured");
      case "idle":
      default:
        return t("status.idle");
    }
  }

  private clearTimers(): void {
    if (this.autoSyncIntervalId !== null) {
      window.clearInterval(this.autoSyncIntervalId);
      this.autoSyncIntervalId = null;
    }
    if (this.debounceTimerId !== null) {
      window.clearTimeout(this.debounceTimerId);
      this.debounceTimerId = null;
    }
  }

  private debugLog(message: string, detail?: unknown): void {
    if (this.settings.debugLogging) {
      console.debug(`[R2 Post-Quantum Sync] ${message}`, detail ?? "");
    }
  }
}

function generateDeviceId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `device-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}
