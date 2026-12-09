import { describe, expect, it } from "vitest";
import { utf8ToBytes, bytesToUtf8 } from "@noble/hashes/utils";
import {
  createEncryptedKeyBundle,
  decryptEnvelope,
  deriveObjectKey,
  encryptEnvelope,
  generatePqcKeyPair,
  unlockKeyBundle,
} from "../src/crypto/pqc";
import { base64ToBytes, bytesToBase64 } from "../src/crypto/encoding";

const FAST_SCRYPT = { N: 1024, r: 8, p: 1 };

describe("Base64 encoding", () => {
  it("round-trips arbitrary byte arrays including empty and non-3-aligned lengths", () => {
    for (const len of [0, 1, 2, 3, 4, 15, 32, 255]) {
      const input = new Uint8Array(len);
      for (let i = 0; i < len; i++) input[i] = (i * 37) & 0xff;
      const encoded = bytesToBase64(input);
      const decoded = base64ToBytes(encoded);
      expect(decoded).toEqual(input);
    }
  });
});

describe("Post-Quantum Cryptography (ML-KEM-1024 + AES-256-GCM)", () => {
  it("generates an ML-KEM-1024 keypair, wraps it in a key bundle, and unlocks it", async () => {
    const keyPair = generatePqcKeyPair();
    expect(keyPair.publicKey.length).toBe(1568);
    expect(keyPair.secretKey.length).toBe(3168);
    expect(keyPair.keyId).toMatch(/^[0-9a-f]{16}$/);

    const bundle = await createEncryptedKeyBundle(
      keyPair,
      "correct-horse-battery-staple",
      FAST_SCRYPT
    );
    expect(bundle.kemAlgorithm).toBe("ML-KEM-1024");
    expect(bundle.keyId).toBe(keyPair.keyId);

    const unlocked = await unlockKeyBundle(bundle, "correct-horse-battery-staple");
    expect(unlocked.keyId).toBe(keyPair.keyId);
    expect(unlocked.publicKey).toEqual(keyPair.publicKey);
    expect(unlocked.secretKey).toEqual(keyPair.secretKey);
  });

  it("rejects an incorrect passphrase when unlocking a key bundle", async () => {
    const keyPair = generatePqcKeyPair();
    const bundle = await createEncryptedKeyBundle(
      keyPair,
      "my-strong-passphrase",
      FAST_SCRYPT
    );

    await expect(unlockKeyBundle(bundle, "wrong-passphrase")).rejects.toThrow(
      /Invalid passphrase/
    );
  });

  it("encrypts and decrypts text, empty, and binary payloads with ML-KEM-1024 envelopes", () => {
    const keyPair = generatePqcKeyPair();

    // Text payload
    const textBytes = utf8ToBytes("# Quantum-safe note\nHello Cloudflare R2!");
    const envelope = encryptEnvelope(textBytes, keyPair.publicKey, "objects/test.r2pq");
    expect(bytesToUtf8(envelope.subarray(0, 4))).toBe("R2PQ");

    const decrypted = decryptEnvelope(envelope, keyPair, "objects/test.r2pq");
    expect(bytesToUtf8(decrypted)).toBe("# Quantum-safe note\nHello Cloudflare R2!");

    // Empty payload
    const emptyEnv = encryptEnvelope(new Uint8Array(0), keyPair.publicKey, "objects/empty.r2pq");
    expect(decryptEnvelope(emptyEnv, keyPair, "objects/empty.r2pq")).toEqual(new Uint8Array(0));

    // Binary payload
    const binary = new Uint8Array(4096);
    for (let i = 0; i < binary.length; i++) binary[i] = i & 0xff;
    const binEnv = encryptEnvelope(binary, keyPair.publicKey, "objects/bin.r2pq");
    expect(decryptEnvelope(binEnv, keyPair, "objects/bin.r2pq")).toEqual(binary);
  });

  it("detects AAD context swapping and ciphertext tampering", () => {
    const keyPair = generatePqcKeyPair();
    const data = utf8ToBytes("Sensitive vault note");
    const envelope = encryptEnvelope(data, keyPair.publicKey, "objects/note-a.r2pq");

    // Wrong AAD context (object swapping attack)
    expect(() =>
      decryptEnvelope(envelope, keyPair, "objects/note-b.r2pq")
    ).toThrow(/decryption or authentication failed/i);

    // Tampered ciphertext byte
    const tampered = new Uint8Array(envelope);
    tampered[tampered.length - 1] ^= 0xff;
    expect(() =>
      decryptEnvelope(tampered, keyPair, "objects/note-a.r2pq")
    ).toThrow(/decryption or authentication failed/i);
  });

  it("derives deterministic zero-knowledge object keys that hide vault paths", () => {
    const keyPair = generatePqcKeyPair();
    const key1 = deriveObjectKey(keyPair.secretKey, "Private/Secret Note.md");
    const key2 = deriveObjectKey(keyPair.secretKey, "Private/Secret Note.md");
    const key3 = deriveObjectKey(keyPair.secretKey, "Private/Other Note.md");

    expect(key1).toBe(key2);
    expect(key1).not.toBe(key3);
    expect(key1).toMatch(/^objects\/[0-9a-f]{64}\.r2pq$/);
    expect(key1).not.toContain("Secret");
  });
});
