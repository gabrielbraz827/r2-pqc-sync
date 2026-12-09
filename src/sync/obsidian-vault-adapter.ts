import { TFile, normalizePath, type App } from "obsidian";
import type { SyncVaultAdapter, VaultFileStat } from "./types";

/**
 * Obsidian Vault implementation of SyncVaultAdapter.
 * Uses Obsidian's Vault API for standard vault files and DataAdapter for hidden configDir files.
 */
export class ObsidianVaultAdapter implements SyncVaultAdapter {
  constructor(
    private readonly app: App,
    private readonly includeConfigDir: boolean
  ) {}

  async listFiles(): Promise<VaultFileStat[]> {
    const results: VaultFileStat[] = [];
    const seen = new Set<string>();

    for (const file of this.app.vault.getFiles()) {
      const normalized = normalizePath(file.path);
      seen.add(normalized);
      results.push({
        path: normalized,
        mtime: file.stat.mtime,
        size: file.stat.size,
      });
    }

    if (this.includeConfigDir) {
      await this.collectAdapterFiles(this.app.vault.configDir, results, seen);
    }

    return results;
  }

  private async collectAdapterFiles(
    dir: string,
    results: VaultFileStat[],
    seen: Set<string>
  ): Promise<void> {
    const adapter = this.app.vault.adapter;
    const normalizedDir = normalizePath(dir);
    if (!(await adapter.exists(normalizedDir))) {
      return;
    }

    const listed = await adapter.list(normalizedDir);
    for (const filePath of listed.files) {
      const normalized = normalizePath(filePath);
      if (seen.has(normalized)) continue;
      const stat = await adapter.stat(normalized);
      if (stat && stat.type === "file") {
        seen.add(normalized);
        results.push({
          path: normalized,
          mtime: stat.mtime,
          size: stat.size,
        });
      }
    }

    for (const folderPath of listed.folders) {
      await this.collectAdapterFiles(folderPath, results, seen);
    }
  }

  async readBinary(path: string): Promise<Uint8Array> {
    const normalized = normalizePath(path);
    const abstractFile = this.app.vault.getAbstractFileByPath(normalized);
    if (abstractFile instanceof TFile) {
      const buf = await this.app.vault.readBinary(abstractFile);
      return new Uint8Array(buf);
    }
    const buf = await this.app.vault.adapter.readBinary(normalized);
    return new Uint8Array(buf);
  }

  async writeBinary(path: string, data: Uint8Array): Promise<void> {
    const normalized = normalizePath(path);
    await this.ensureParentFolders(normalized);

    const arrayBuffer = data.buffer.slice(
      data.byteOffset,
      data.byteOffset + data.byteLength
    ) as ArrayBuffer;

    const isConfigFile =
      normalized === this.app.vault.configDir ||
      normalized.startsWith(`${this.app.vault.configDir}/`);

    if (isConfigFile) {
      await this.app.vault.adapter.writeBinary(normalized, arrayBuffer);
      return;
    }

    const existing = this.app.vault.getAbstractFileByPath(normalized);
    if (existing instanceof TFile) {
      await this.app.vault.modifyBinary(existing, arrayBuffer);
    } else {
      await this.app.vault.createBinary(normalized, arrayBuffer);
    }
  }

  async deleteFile(path: string): Promise<void> {
    const normalized = normalizePath(path);
    const existing = this.app.vault.getAbstractFileByPath(normalized);
    if (existing instanceof TFile) {
      await this.app.fileManager.trashFile(existing);
      return;
    }
    if (await this.app.vault.adapter.exists(normalized)) {
      await this.app.vault.adapter.remove(normalized);
    }
  }

  private async ensureParentFolders(filePath: string): Promise<void> {
    const parts = filePath.split("/");
    parts.pop();
    if (parts.length === 0) return;

    let current = "";
    for (const part of parts) {
      current = current ? `${current}/${part}` : part;
      const normalized = normalizePath(current);
      if (!(await this.app.vault.adapter.exists(normalized))) {
        await this.app.vault.adapter.mkdir(normalized);
      }
    }
  }
}
