import { App, PluginSettingTab, Setting } from "obsidian";
import { t, type LanguagePreference } from "../i18n";
import type R2PqcSyncPlugin from "../main";
import type { ConflictStrategy } from "../sync/types";

export class R2PqcSyncSettingTab extends PluginSettingTab {
  constructor(app: App, private readonly plugin: R2PqcSyncPlugin) {
    super(app, plugin);
  }

  display(): void {
    const { containerEl } = this;
    containerEl.empty();

    // --- Section 1: Cloudflare R2 connection ---
    new Setting(containerEl)
      .setName(t("settings.heading.r2"))
      .setHeading();

    new Setting(containerEl)
      .setName(t("settings.accountId.name"))
      .setDesc(t("settings.accountId.desc"))
      .addText((text) =>
        text
          .setPlaceholder(t("settings.accountId.placeholder"))
          .setValue(this.plugin.settings.accountId)
          .onChange(async (value) => {
            this.plugin.settings.accountId = value.trim();
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName(t("settings.bucketName.name"))
      .setDesc(t("settings.bucketName.desc"))
      .addText((text) =>
        text
          .setPlaceholder(t("settings.bucketName.placeholder"))
          .setValue(this.plugin.settings.bucketName)
          .onChange(async (value) => {
            this.plugin.settings.bucketName = value.trim();
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName(t("settings.accessKeyId.name"))
      .setDesc(t("settings.accessKeyId.desc"))
      .addText((text) =>
        text
          .setPlaceholder(t("settings.accessKeyId.placeholder"))
          .setValue(this.plugin.settings.accessKeyId)
          .onChange(async (value) => {
            this.plugin.settings.accessKeyId = value.trim();
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName(t("settings.secretAccessKey.name"))
      .setDesc(t("settings.secretAccessKey.desc"))
      .addText((text) => {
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

    new Setting(containerEl)
      .setName(t("settings.customEndpoint.name"))
      .setDesc(t("settings.customEndpoint.desc"))
      .addText((text) =>
        text
          .setPlaceholder(t("settings.customEndpoint.placeholder"))
          .setValue(this.plugin.settings.customEndpoint)
          .onChange(async (value) => {
            this.plugin.settings.customEndpoint = value.trim();
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName(t("settings.remotePrefix.name"))
      .setDesc(t("settings.remotePrefix.desc"))
      .addText((text) =>
        text
          .setPlaceholder(t("settings.remotePrefix.placeholder"))
          .setValue(this.plugin.settings.remotePrefix)
          .onChange(async (value) => {
            this.plugin.settings.remotePrefix = value.trim();
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName(t("settings.testConnection.name"))
      .setDesc(t("settings.testConnection.desc"))
      .addButton((button) =>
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

    // --- Section 2: Post-quantum encryption ---
    new Setting(containerEl)
      .setName(t("settings.heading.crypto"))
      .setHeading();

    new Setting(containerEl)
      .setName(t("settings.passphrase.name"))
      .setDesc(t("settings.passphrase.desc"))
      .addText((text) => {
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

    const activeKeyId = this.plugin.getActiveKeyId();
    const keyStatusText = activeKeyId
      ? t("settings.keyStatus.unlocked", { keyId: activeKeyId })
      : t("settings.keyStatus.locked");

    new Setting(containerEl)
      .setName(t("settings.keyStatus.name"))
      .setDesc(`${t("settings.keyStatus.desc")} (${keyStatusText})`)
      .addButton((button) =>
        button
          .setButtonText(t("settings.keyStatus.button"))
          .onClick(async () => {
            button.setDisabled(true);
            button.setButtonText(t("settings.keyStatus.working"));
            try {
              await this.plugin.initializeOrUnlockKey();
              this.display();
            } finally {
              button.setDisabled(false);
              button.setButtonText(t("settings.keyStatus.button"));
            }
          })
      );

    // --- Section 3: Synchronization ---
    new Setting(containerEl)
      .setName(t("settings.heading.sync"))
      .setHeading();

    new Setting(containerEl)
      .setName(t("settings.autoSync.name"))
      .setDesc(t("settings.autoSync.desc"))
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.autoSync)
          .onChange(async (value) => {
            this.plugin.settings.autoSync = value;
            await this.plugin.saveSettings();
            this.plugin.configureAutoSync();
          })
      );

    new Setting(containerEl)
      .setName(t("settings.syncOnStartup.name"))
      .setDesc(t("settings.syncOnStartup.desc"))
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.syncOnStartup)
          .onChange(async (value) => {
            this.plugin.settings.syncOnStartup = value;
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName(t("settings.syncInterval.name"))
      .setDesc(t("settings.syncInterval.desc"))
      .addText((text) => {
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

    new Setting(containerEl)
      .setName(t("settings.conflictStrategy.name"))
      .setDesc(t("settings.conflictStrategy.desc"))
      .addDropdown((dropdown) =>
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

    new Setting(containerEl)
      .setName(t("settings.syncObsidianDir.name"))
      .setDesc(t("settings.syncObsidianDir.desc"))
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.syncObsidianDir)
          .onChange(async (value) => {
            this.plugin.settings.syncObsidianDir = value;
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName(t("settings.ignoredPatterns.name"))
      .setDesc(t("settings.ignoredPatterns.desc"))
      .addTextArea((text) => {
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

    // --- Section 4: General ---
    new Setting(containerEl)
      .setName(t("settings.heading.general"))
      .setHeading();

    new Setting(containerEl)
      .setName(t("settings.language.name"))
      .setDesc(t("settings.language.desc"))
      .addDropdown((dropdown) =>
        dropdown
          .addOption("auto", t("settings.language.auto"))
          .addOption("en-US", t("settings.language.enUS"))
          .setValue(this.plugin.settings.language)
          .onChange(async (value) => {
            this.plugin.settings.language = value as LanguagePreference;
            await this.plugin.saveSettings();
            this.plugin.applyLocale();
            this.display();
          })
      );

    new Setting(containerEl)
      .setName(t("settings.debugLogging.name"))
      .setDesc(t("settings.debugLogging.desc"))
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.debugLogging)
          .onChange(async (value) => {
            this.plugin.settings.debugLogging = value;
            await this.plugin.saveSettings();
          })
      );
  }
}
