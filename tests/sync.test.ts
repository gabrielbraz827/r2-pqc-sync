import { describe, expect, it } from "vitest";
import { bytesToUtf8, utf8ToBytes } from "@noble/hashes/utils";
import { SyncEngine } from "../src/sync/engine";
import { shouldIgnorePath } from "../src/sync/ignore";
import { planSyncActions } from "../src/sync/reconcile";
import type {
  RemoteStorageAdapter,
  SyncSnapshot,
  SyncVaultAdapter,
  VaultFileStat,
} from "../src/sync/types";

const FAST_SCRYPT = { N: 1024, r: 8, p: 1 };

class InMemoryVault implements SyncVaultAdapter {
  files = new Map<string, { data: Uint8Array; mtime: number }>();

  setText(path: string, content: string, mtime = Date.now()): void {
    this.files.set(path, { data: utf8ToBytes(content), mtime });
  }

  getText(path: string): string | undefined {
    const entry = this.files.get(path);
    return entry ? bytesToUtf8(entry.data) : undefined;
  }

  async listFiles(): Promise<VaultFileStat[]> {
    return Array.from(this.files.entries()).map(([path, entry]) => ({
      path,
      mtime: entry.mtime,
      size: entry.data.length,
    }));
  }

  async readBinary(path: string): Promise<Uint8Array> {
    const entry = this.files.get(path);
    if (!entry) throw new Error(`Missing local file: ${path}`);
    return entry.data.slice();
  }

  async writeBinary(path: string, data: Uint8Array): Promise<void> {
    this.files.set(path, { data: data.slice(), mtime: Date.now() });
  }

  async deleteFile(path: string): Promise<void> {
    this.files.delete(path);
  }
}

class InMemoryR2 implements RemoteStorageAdapter {
  objects = new Map<string, Uint8Array>();

  async getObject(key: string): Promise<Uint8Array | null> {
    const val = this.objects.get(key);
    return val ? val.slice() : null;
  }

  async putObject(key: string, data: Uint8Array): Promise<{ etag?: string }> {
    this.objects.set(key, data.slice());
    return { etag: `"etag-${key}"` };
  }

  async deleteObject(key: string): Promise<void> {
    this.objects.delete(key);
  }
}

describe("Path ignore rules", () => {
  it("always protects plugin data.json and respects ignore patterns", () => {
    const opts = {
      syncObsidianDir: true,
      ignoredPatterns: [".git/", ".trash/", "*.tmp"],
      configDir: ".obsidian",
    };

    expect(shouldIgnorePath(".obsidian/plugins/cloudflare-pqc-sync/data.json", opts)).toBe(true);
    expect(shouldIgnorePath(".obsidian/app.json", opts)).toBe(false);
    expect(shouldIgnorePath(".git/HEAD", opts)).toBe(true);
    expect(shouldIgnorePath("notes/draft.tmp", opts)).toBe(true);
    expect(shouldIgnorePath("notes/daily.md", opts)).toBe(false);

    expect(
      shouldIgnorePath(".obsidian/app.json", {
        syncObsidianDir: false,
        ignoredPatterns: [],
        configDir: ".obsidian",
      })
    ).toBe(true);
  });
});

describe("3-Way Reconciliation Planner", () => {
  it("handles create, modify, delete, and conflict strategies accurately", () => {
    const actions = planSyncActions(
      {
        "new-local.md": { path: "new-local.md", hash: "h1", mtime: 100, size: 10 },
        "edited-local.md": { path: "edited-local.md", hash: "h2-new", mtime: 200, size: 10 },
        "edited-remote.md": { path: "edited-remote.md", hash: "h3-base", mtime: 100, size: 10 },
        "deleted-remote.md": { path: "deleted-remote.md", hash: "h4-base", mtime: 100, size: 10 },
        "conflict.md": { path: "conflict.md", hash: "h5-local", mtime: 300, size: 10 },
      },
      {
        "new-remote.md": {
          path: "new-remote.md",
          hash: "h0",
          mtime: 100,
          size: 10,
          objectKey: "objects/0",
        },
        "edited-local.md": {
          path: "edited-local.md",
          hash: "h2-base",
          mtime: 100,
          size: 10,
          objectKey: "objects/2",
        },
        "edited-remote.md": {
          path: "edited-remote.md",
          hash: "h3-new",
          mtime: 200,
          size: 10,
          objectKey: "objects/3",
        },
        "deleted-local.md": {
          path: "deleted-local.md",
          hash: "h6-base",
          mtime: 100,
          size: 10,
          objectKey: "objects/6",
        },
        "conflict.md": {
          path: "conflict.md",
          hash: "h5-remote",
          mtime: 250,
          size: 10,
          objectKey: "objects/5",
        },
      },
      {
        "edited-local.md": { hash: "h2-base", mtime: 100, objectKey: "objects/2" },
        "edited-remote.md": { hash: "h3-base", mtime: 100, objectKey: "objects/3" },
        "deleted-remote.md": { hash: "h4-base", mtime: 100, objectKey: "objects/4" },
        "deleted-local.md": { hash: "h6-base", mtime: 100, objectKey: "objects/6" },
        "conflict.md": { hash: "h5-base", mtime: 100, objectKey: "objects/5" },
      },
      "keep-both"
    );

    const byPath = Object.fromEntries(actions.map((a) => [a.path, a.type]));
    expect(byPath["new-local.md"]).toBe("upload");
    expect(byPath["new-remote.md"]).toBe("download");
    expect(byPath["edited-local.md"]).toBe("upload");
    expect(byPath["edited-remote.md"]).toBe("download");
    expect(byPath["deleted-remote.md"]).toBe("delete-local");
    expect(byPath["deleted-local.md"]).toBe("delete-remote");
    expect(byPath["conflict.md"]).toBe("conflict-keep-both");
  });
});

describe("Two-Device End-to-End Post-Quantum Bidirectional Sync", () => {
  it("syncs creates, edits, deletions, and conflicts across two vaults via encrypted R2", async () => {
    const r2 = new InMemoryR2();
    const vaultA = new InMemoryVault();
    const vaultB = new InMemoryVault();

    const engineA = new SyncEngine(vaultA, r2);
    const engineB = new SyncEngine(vaultB, r2);

    const passphrase = "quantum-resistant-vault-passphrase";
    const ignoreOptions = {
      syncObsidianDir: false,
      ignoredPatterns: [".git/"],
      configDir: ".obsidian",
    };

    let snapA: SyncSnapshot = {};
    let snapB: SyncSnapshot = {};

    // 1. Device A creates two notes and syncs
    vaultA.setText("Inbox/Welcome.md", "# Welcome\nEncrypted with ML-KEM-1024.");
    vaultA.setText("Projects/Roadmap.md", "- Phase 1\n- Phase 2");

    const resA1 = await engineA.sync({
      passphrase,
      deviceId: "device-a",
      conflictStrategy: "keep-both",
      ignoreOptions,
      lastSnapshot: snapA,
      scryptParams: FAST_SCRYPT,
    });
    snapA = resA1.snapshot;
    expect(resA1.uploaded).toBe(2);
    expect(resA1.downloaded).toBe(0);

    // Verify R2 does NOT store plaintext filenames or plaintext contents
    for (const [key, bytes] of r2.objects.entries()) {
      expect(key).not.toContain("Welcome");
      expect(key).not.toContain("Roadmap");
      if (key !== "_meta/key-bundle.json") {
        expect(bytesToUtf8(bytes)).not.toContain("ML-KEM-1024");
      }
    }

    // 2. Device B syncs with the same passphrase and receives both notes
    const resB1 = await engineB.sync({
      passphrase,
      deviceId: "device-b",
      conflictStrategy: "keep-both",
      ignoreOptions,
      lastSnapshot: snapB,
      scryptParams: FAST_SCRYPT,
    });
    snapB = resB1.snapshot;
    expect(resB1.downloaded).toBe(2);
    expect(vaultB.getText("Inbox/Welcome.md")).toBe(
      "# Welcome\nEncrypted with ML-KEM-1024."
    );
    expect(vaultB.getText("Projects/Roadmap.md")).toBe("- Phase 1\n- Phase 2");

    // 3. Device B edits Roadmap.md and deletes Welcome.md, then syncs
    vaultB.setText("Projects/Roadmap.md", "- Phase 1\n- Phase 2\n- Phase 3");
    await vaultB.deleteFile("Inbox/Welcome.md");

    const resB2 = await engineB.sync({
      passphrase,
      deviceId: "device-b",
      conflictStrategy: "keep-both",
      ignoreOptions,
      lastSnapshot: snapB,
      scryptParams: FAST_SCRYPT,
    });
    snapB = resB2.snapshot;
    expect(resB2.uploaded).toBe(1);
    expect(resB2.deletedRemote).toBe(1);

    // 4. Device A syncs and receives the edit + deletion
    const resA2 = await engineA.sync({
      passphrase,
      deviceId: "device-a",
      conflictStrategy: "keep-both",
      ignoreOptions,
      lastSnapshot: snapA,
      scryptParams: FAST_SCRYPT,
    });
    snapA = resA2.snapshot;
    expect(resA2.downloaded).toBe(1);
    expect(resA2.deletedLocal).toBe(1);
    expect(vaultA.getText("Inbox/Welcome.md")).toBeUndefined();
    expect(vaultA.getText("Projects/Roadmap.md")).toBe(
      "- Phase 1\n- Phase 2\n- Phase 3"
    );

    // 5. Concurrent conflict: both A and B edit Roadmap.md differently
    vaultA.setText("Projects/Roadmap.md", "Version from Device A");
    vaultB.setText("Projects/Roadmap.md", "Version from Device B");

    const resA3 = await engineA.sync({
      passphrase,
      deviceId: "device-a",
      conflictStrategy: "keep-both",
      ignoreOptions,
      lastSnapshot: snapA,
      scryptParams: FAST_SCRYPT,
    });
    snapA = resA3.snapshot;

    const resB3 = await engineB.sync({
      passphrase,
      deviceId: "device-b",
      conflictStrategy: "keep-both",
      ignoreOptions,
      lastSnapshot: snapB,
      scryptParams: FAST_SCRYPT,
    });
    snapB = resB3.snapshot;

    expect(resB3.conflicts).toBe(1);
    // Device B keeps its own version at canonical path and saves Device A's version as conflict copy
    expect(vaultB.getText("Projects/Roadmap.md")).toBe("Version from Device B");
    const conflictFiles = Array.from(vaultB.files.keys()).filter((p) =>
      p.includes(".conflict-")
    );
    expect(conflictFiles).toHaveLength(1);
    expect(vaultB.getText(conflictFiles[0])).toBe("Version from Device A");
  });
});
