import {
  App,
  PluginSettingTab,
  Setting,
  requireApiVersion,
  type SettingDefinitionItem,
} from "obsidian";
import { t, type LanguagePreference } from "../i18n";
import type R2PqcSyncPlugin from "../main";
import type { ConflictStrategy } from "../sync/types";

export class R2PqcSyncSettingTab extends PluginSettingTab {
  constructor(app: App, private readonly plugin: R2PqcSyncPlugin) {
    super(app, plugin);
  }

  /**
   * Declarative settings API (Obsidian 1.13.0+) so all plugin settings appear
   * in Obsidian's built-in settings search.
   */
  getSettingDefinitions(): SettingDefinitionItem[] {
    const refresh = () => {
      if (requireApiVersion("1.13.0")) {
        this.update();
      }
    };

    const activeKeyId = this.plugin.getActiveKeyId();
    const keyStatusText = activeKeyId
      ? t("settings.keyStatus.unlocked", { keyId: activeKeyId })
      : t("settings.keyStatus.locked");

    return [
      // General settings at top without a heading (per Obsidian plugin guidelines).
      {
        id: "language",
        name: t("settings.language.name"),
        desc: t("settings.language.desc"),
        render: (setting) => {
          this.buildLanguageControl(setting, refresh);
        },
      },
      {
        id: "debugLogging",
        name: t("settings.debugLogging.name"),
        desc: t("settings.debugLogging.desc"),
        render: (setting) => {
          this.buildDebugLoggingControl(setting);
        },
      },

      // Section 1: Cloudflare R2 connection
      {
        type: "group",
        id: "r2-connection",
        heading: t("settings.heading.r2"),
        items: [
          {
            id: "accountId",
            name: t("settings.accountId.name"),
            desc: t("settings.accountId.desc"),
            render: (setting) => this.buildAccountIdControl(setting),
          },
          {
            id: "bucketName",
            name: t("settings.bucketName.name"),
            desc: t("settings.bucketName.desc"),
            render: (setting) => this.buildBucketNameControl(setting),
          },
          {
            id: "accessKeyId",
            name: t("settings.accessKeyId.name"),
            desc: t("settings.accessKeyId.desc"),
            render: (setting) => this.buildAccessKeyIdControl(setting),
          },
          {
            id: "secretAccessKey",
            name: t("settings.secretAccessKey.name"),
            desc: t("settings.secretAccessKey.desc"),
            render: (setting) => this.buildSecretAccessKeyControl(setting),
          },
          {
            id: "customEndpoint",
            name: t("settings.customEndpoint.name"),
            desc: t("settings.customEndpoint.desc"),
            render: (setting) => this.buildCustomEndpointControl(setting),
          },
          {
            id: "remotePrefix",
            name: t("settings.remotePrefix.name"),
            desc: t("settings.remotePrefix.desc"),
            render: (setting) => this.buildRemotePrefixControl(setting),
          },
          {
            id: "testConnection",
            name: t("settings.testConnection.name"),
            desc: t("settings.testConnection.desc"),
            render: (setting) => this.buildTestConnectionControl(setting),
          },
        ],
      },

      // Section 2: Post-quantum encryption
      {
        type: "group",
        id: "pqc-encryption",
        heading: t("settings.heading.crypto"),
        items: [
          {
            id: "passphrase",
            name: t("settings.passphrase.name"),
            desc: t("settings.passphrase.desc"),
            render: (setting) => this.buildPassphraseControl(setting),
          },
          {
            id: "keyStatus",
            name: t("settings.keyStatus.name"),
            desc: `${t("settings.keyStatus.desc")} (${keyStatusText})`,
            render: (setting) => this.buildKeyStatusControl(setting, refresh),
          },
        ],
      },

      // Section 3: Synchronization
      {
        type: "group",
        id: "synchronization",
        heading: t("settings.heading.sync"),
        items: [
          {
            id: "autoSync",
            name: t("settings.autoSync.name"),
            desc: t("settings.autoSync.desc"),
            render: (setting) => this.buildAutoSyncControl(setting),
          },
          {
            id: "syncOnStartup",
            name: t("settings.syncOnStartup.name"),
            desc: t("settings.syncOnStartup.desc"),
            render: (setting) => this.buildSyncOnStartupControl(setting),
          },
          {
            id: "syncIntervalMinutes",
            name: t("settings.syncInterval.name"),
            desc: t("settings.syncInterval.desc"),
            render: (setting) => this.buildSyncIntervalControl(setting),
          },
          {
            id: "conflictStrategy",
            name: t("settings.conflictStrategy.name"),
            desc: t("settings.conflictStrategy.desc"),
            render: (setting) => this.buildConflictStrategyControl(setting),
          },
          {
            id: "syncObsidianDir",
            name: t("settings.syncObsidianDir.name"),
            desc: t("settings.syncObsidianDir.desc"),
            render: (setting) => this.buildSyncObsidianDirControl(setting),
          },
          {
            id: "ignoredPatterns",
            name: t("settings.ignoredPatterns.name"),
            desc: t("settings.ignoredPatterns.desc"),
            render: (setting) => this.buildIgnoredPatternsControl(setting),
          },
        ],
      },
    ];
  }

  /**
   * Imperative fallback for Obsidian versions prior to 1.13.0.
   */
  display(): void {
    this.renderLegacySettings();
  }

  private renderLegacySettings(): void {
    const { containerEl } = this;
    containerEl.empty();

    const rerender = () => this.renderLegacySettings();

    // General settings at the top without a heading.
    this.buildLanguageControl(
      new Setting(containerEl)
        .setName(t("settings.language.name"))
        .setDesc(t("settings.language.desc")),
      rerender
    );

    this.buildDebugLoggingControl(
      new Setting(containerEl)
        .setName(t("settings.debugLogging.name"))
        .setDesc(t("settings.debugLogging.desc"))
    );

    // Section 1: Cloudflare R2 connection
    new Setting(containerEl).setName(t("settings.heading.r2")).setHeading();

    this.buildAccountIdControl(
      new Setting(containerEl)
        .setName(t("settings.accountId.name"))
        .setDesc(t("settings.accountId.desc"))
    );
    this.buildBucketNameControl(
      new Setting(containerEl)
        .setName(t("settings.bucketName.name"))
        .setDesc(t("settings.bucketName.desc"))
    );
    this.buildAccessKeyIdControl(
      new Setting(containerEl)
        .setName(t("settings.accessKeyId.name"))
        .setDesc(t("settings.accessKeyId.desc"))
    );
    this.buildSecretAccessKeyControl(
      new Setting(containerEl)
        .setName(t("settings.secretAccessKey.name"))
        .setDesc(t("settings.secretAccessKey.desc"))
    );
    this.buildCustomEndpointControl(
      new Setting(containerEl)
        .setName(t("settings.customEndpoint.name"))
        .setDesc(t("settings.customEndpoint.desc"))
    );
    this.buildRemotePrefixControl(
      new Setting(containerEl)
        .setName(t("settings.remotePrefix.name"))
        .setDesc(t("settings.remotePrefix.desc"))
    );
    this.buildTestConnectionControl(
      new Setting(containerEl)
        .setName(t("settings.testConnection.name"))
        .setDesc(t("settings.testConnection.desc"))
    );

    // Section 2: Post-quantum encryption
    new Setting(containerEl).setName(t("settings.heading.crypto")).setHeading();

    this.buildPassphraseControl(
      new Setting(containerEl)
        .setName(t("settings.passphrase.name"))
        .setDesc(t("settings.passphrase.desc"))
    );

    const activeKeyId = this.plugin.getActiveKeyId();
    const keyStatusText = activeKeyId
      ? t("settings.keyStatus.unlocked", { keyId: activeKeyId })
      : t("settings.keyStatus.locked");

    this.buildKeyStatusControl(
      new Setting(containerEl)
        .setName(t("settings.keyStatus.name"))
        .setDesc(`${t("settings.keyStatus.desc")} (${keyStatusText})`),
      rerender
    );

    // Section 3: Synchronization
    new Setting(containerEl).setName(t("settings.heading.sync")).setHeading();

    this.buildAutoSyncControl(
      new Setting(containerEl)
        .setName(t("settings.autoSync.name"))
        .setDesc(t("settings.autoSync.desc"))
    );
    this.buildSyncOnStartupControl(
      new Setting(containerEl)
        .setName(t("settings.syncOnStartup.name"))
        .setDesc(t("settings.syncOnStartup.desc"))
    );
    this.buildSyncIntervalControl(
      new Setting(containerEl)
        .setName(t("settings.syncInterval.name"))
        .setDesc(t("settings.syncInterval.desc"))
    );
    this.buildConflictStrategyControl(
      new Setting(containerEl)
        .setName(t("settings.conflictStrategy.name"))
        .setDesc(t("settings.conflictStrategy.desc"))
    );
    this.buildSyncObsidianDirControl(
      new Setting(containerEl)
        .setName(t("settings.syncObsidianDir.name"))
        .setDesc(t("settings.syncObsidianDir.desc"))
    );
    this.buildIgnoredPatternsControl(
      new Setting(containerEl)
        .setName(t("settings.ignoredPatterns.name"))
        .setDesc(t("settings.ignoredPatterns.desc"))
    );
  }

  private buildLanguageControl(setting: Setting, onRefresh: () => void): void {
    setting.addDropdown((dropdown) =>
      dropdown
        .addOption("auto", t("settings.language.auto"))
        .addOption("en-US", t("settings.language.enUS"))
        .setValue(this.plugin.settings.language)
        .onChange(async (value) => {
          this.plugin.settings.language = value as LanguagePreference;
          await this.plugin.saveSettings();
          this.plugin.applyLocale();
          onRefresh();
        })
    );
  }

  private buildDebugLoggingControl(setting: Setting): void {
    setting.addToggle((toggle) =>
      toggle
        .setValue(this.plugin.settings.debugLogging)
        .onChange(async (value) => {
          this.plugin.settings.debugLogging = value;
          await this.plugin.saveSettings();
        })
    );
  }

  private buildAccountIdControl(setting: Setting): void {
    setting.addText((text) =>
      text
        .setPlaceholder(t("settings.accountId.placeholder"))
        .setValue(this.plugin.settings.accountId)
        .onChange(async (value) => {
          this.plugin.settings.accountId = value.trim();
          await this.plugin.saveSettings();
        })
    );
  }

  private buildBucketNameControl(setting: Setting): void {
    setting.addText((text) =>
      text
        .setPlaceholder(t("settings.bucketName.placeholder"))
        .setValue(this.plugin.settings.bucketName)
        .onChange(async (value) => {
          this.plugin.settings.bucketName = value.trim();
          await this.plugin.saveSettings();
        })
    );
  }

  private buildAccessKeyIdControl(setting: Setting): void {
    setting.addText((text) =>
      text
        .setPlaceholder(t("settings.accessKeyId.placeholder"))
        .setValue(this.plugin.settings.accessKeyId)
        .onChange(async (value) => {
          this.plugin.settings.accessKeyId = value.trim();
          await this.plugin.saveSettings();
        })
    );
  }

  private buildSecretAccessKeyControl(setting: Setting): void {
    setting.addText((text) => {
      text.inputEl.type = "password";
      text.inputEl.autocomplete = "off";
      text
        .setPlaceholder(t("settings.secretAccessKey.placeholder"))
        .setValue(this.plugin.settings.secretAccessKey)
        .onChange(async (value) => {
          this.plugin.settings.secretAccessKey = value.trim();
          await this.plugin.saveSettings();
        });
    });
  }

  private buildCustomEndpointControl(setting: Setting): void {
    setting.addText((text) =>
      text
        .setPlaceholder(t("settings.customEndpoint.placeholder"))
        .setValue(this.plugin.settings.customEndpoint)
        .onChange(async (value) => {
          this.plugin.settings.customEndpoint = value.trim();
          await this.plugin.saveSettings();
        })
    );
  }

  private buildRemotePrefixControl(setting: Setting): void {
    setting.addText((text) =>
      text
        .setPlaceholder(t("settings.remotePrefix.placeholder"))
        .setValue(this.plugin.settings.remotePrefix)
        .onChange(async (value) => {
          this.plugin.settings.remotePrefix = value.trim();
          await this.plugin.saveSettings();
        })
    );
  }

  private buildTestConnectionControl(setting: Setting): void {
    setting.addButton((button) =>
      button
        .setButtonText(t("settings.testConnection.button"))
        .setCta()
        .onClick(async () => {
          button.setDisabled(true);
          button.setButtonText(t("settings.testConnection.testing"));
          try {
            await this.plugin.testR2Connection();
          } finally {
            button.setDisabled(false);
            button.setButtonText(t("settings.testConnection.button"));
          }
        })
    );
  }

  private buildPassphraseControl(setting: Setting): void {
    setting.addText((text) => {
      text.inputEl.type = "password";
      text.inputEl.autocomplete = "off";
      text
        .setPlaceholder(t("settings.passphrase.placeholder"))
        .setValue(this.plugin.settings.passphrase)
        .onChange(async (value) => {
          this.plugin.settings.passphrase = value;
          this.plugin.invalidateCryptoSession();
          await this.plugin.saveSettings();
        });
    });
  }

  private buildKeyStatusControl(setting: Setting, onRefresh: () => void): void {
    setting.addButton((button) =>
      button
        .setButtonText(t("settings.keyStatus.button"))
        .onClick(async () => {
          button.setDisabled(true);
          button.setButtonText(t("settings.keyStatus.working"));
          try {
            await this.plugin.initializeOrUnlockKey();
            onRefresh();
          } finally {
            button.setDisabled(false);
            button.setButtonText(t("settings.keyStatus.button"));
          }
        })
    );
  }

  private buildAutoSyncControl(setting: Setting): void {
    setting.addToggle((toggle) =>
      toggle
        .setValue(this.plugin.settings.autoSync)
        .onChange(async (value) => {
          this.plugin.settings.autoSync = value;
          await this.plugin.saveSettings();
          this.plugin.configureAutoSync();
        })
    );
  }

  private buildSyncOnStartupControl(setting: Setting): void {
    setting.addToggle((toggle) =>
      toggle
        .setValue(this.plugin.settings.syncOnStartup)
        .onChange(async (value) => {
          this.plugin.settings.syncOnStartup = value;
          await this.plugin.saveSettings();
        })
    );
  }

  private buildSyncIntervalControl(setting: Setting): void {
    setting.addText((text) => {
      text.inputEl.type = "number";
      text.inputEl.min = "1";
      text.inputEl.max = "1440";
      text
        .setValue(String(this.plugin.settings.syncIntervalMinutes))
        .onChange(async (value) => {
          const parsed = Number.parseInt(value, 10);
          if (!Number.isNaN(parsed) && parsed >= 1 && parsed <= 1440) {
            this.plugin.settings.syncIntervalMinutes = parsed;
            await this.plugin.saveSettings();
            this.plugin.configureAutoSync();
          }
        });
    });
  }

  private buildConflictStrategyControl(setting: Setting): void {
    setting.addDropdown((dropdown) =>
      dropdown
        .addOption("keep-both", t("settings.conflictStrategy.keepBoth"))
        .addOption("newest-wins", t("settings.conflictStrategy.newestWins"))
        .addOption("local-wins", t("settings.conflictStrategy.localWins"))
        .addOption("remote-wins", t("settings.conflictStrategy.remoteWins"))
        .setValue(this.plugin.settings.conflictStrategy)
        .onChange(async (value) => {
          this.plugin.settings.conflictStrategy = value as ConflictStrategy;
          await this.plugin.saveSettings();
        })
    );
  }

  private buildSyncObsidianDirControl(setting: Setting): void {
    setting.addToggle((toggle) =>
      toggle
        .setValue(this.plugin.settings.syncObsidianDir)
        .onChange(async (value) => {
          this.plugin.settings.syncObsidianDir = value;
          await this.plugin.saveSettings();
        })
    );
  }

  private buildIgnoredPatternsControl(setting: Setting): void {
    setting.addTextArea((text) => {
      text.inputEl.rows = 4;
      text.inputEl.addClass("r2-pqc-sync-textarea");
      text
        .setPlaceholder(t("settings.ignoredPatterns.placeholder"))
        .setValue(this.plugin.settings.ignoredPatterns)
        .onChange(async (value) => {
          this.plugin.settings.ignoredPatterns = value;
          await this.plugin.saveSettings();
        });
    });
  }
}
