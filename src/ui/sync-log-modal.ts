import { App, Modal, Setting } from "obsidian";
import { t } from "../i18n";
import type R2PqcSyncPlugin from "../main";
import type { SyncLogEntryType } from "../sync/types";

export class SyncLogModal extends Modal {
  constructor(app: App, private readonly plugin: R2PqcSyncPlugin) {
    super(app);
  }

  onOpen(): void {
    this.render();
  }

  onClose(): void {
    this.contentEl.empty();
  }

  private render(): void {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.addClass("r2-pqc-sync-log-modal");

    new Setting(contentEl).setName(t("modal.log.title")).setHeading();

    const actionsBar = contentEl.createDiv({ cls: "r2-pqc-sync-log-actions" });

    const syncBtn = actionsBar.createEl("button", {
      text: t("modal.log.syncNowButton"),
      cls: "mod-cta",
    });
    syncBtn.addEventListener("click", () => {
      void this.plugin.runSync().then(() => this.render());
    });

    const clearBtn = actionsBar.createEl("button", {
      text: t("modal.log.clearButton"),
    });
    clearBtn.addEventListener("click", () => {
      this.plugin.clearActivityLog();
      this.render();
    });

    const closeBtn = actionsBar.createEl("button", {
      text: t("modal.log.closeButton"),
    });
    closeBtn.addEventListener("click", () => this.close());

    const entries = this.plugin.getActivityLog();
    if (entries.length === 0) {
      contentEl.createEl("p", {
        text: t("modal.log.empty"),
        cls: "r2-pqc-sync-log-empty",
      });
      return;
    }

    const listEl = contentEl.createDiv({ cls: "r2-pqc-sync-log-list" });
    for (const entry of [...entries].reverse()) {
      const row = listEl.createDiv({ cls: "r2-pqc-sync-log-row" });

      row.createSpan({
        text: this.getBadgeLabel(entry.type),
        cls: `r2-pqc-sync-badge r2-pqc-sync-badge-${entry.type}`,
      });

      const details = row.createDiv({ cls: "r2-pqc-sync-log-details" });
      if (entry.path) {
        details.createDiv({
          text: entry.path,
          cls: "r2-pqc-sync-log-path",
        });
      }
      details.createDiv({
        text: `${new Date(entry.timestamp).toLocaleTimeString()} — ${entry.message}`,
        cls: "r2-pqc-sync-log-meta",
      });
    }
  }

  private getBadgeLabel(type: SyncLogEntryType): string {
    switch (type) {
      case "uploaded":
        return t("modal.log.uploaded");
      case "downloaded":
        return t("modal.log.downloaded");
      case "deleted-local":
        return t("modal.log.deletedLocal");
      case "deleted-remote":
        return t("modal.log.deletedRemote");
      case "conflict":
        return t("modal.log.conflict");
      case "error":
        return t("modal.log.error");
      case "info":
      default:
        return t("modal.log.info");
    }
  }
}
