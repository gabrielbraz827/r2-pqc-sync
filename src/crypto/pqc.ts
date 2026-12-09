import { ml_kem1024 } from "@noble/post-quantum/ml-kem";
import { gcm } from "@noble/ciphers/aes";
import { sha256 } from "@noble/hashes/sha2";
import { hmac } from "@noble/hashes/hmac";
import { hkdf } from "@noble/hashes/hkdf";
import { scryptAsync } from "@noble/hashes/scrypt";
import {
  bytesToHex,
  concatBytes,
  randomBytes,
  utf8ToBytes,
} from "@noble/hashes/utils";
import {
  base64ToBytes,
  bytesToBase64,
  readUint16BE,
  writeUint16BE,
} from "./encoding";

/** Magic bytes "R2PQ" identifying a post-quantum encrypted envelope. */
export const ENVELOPE_MAGIC = new Uint8Array([0x52, 0x32, 0x50, 0x51]);
export const ENVELOPE_VERSION = 1;
export const KEY_BUNDLE_VERSION = 1;
export const KEM_ALGORITHM = "ML-KEM-1024" as const;

const HKDF_INFO_ENVELOPE = utf8ToBytes("r2-pqc-sync:v1:aes-256-gcm");
const HKDF_INFO_PATH_MAC = utf8ToBytes("r2-pqc-sync:v1:path-mac");
const KEY_ID_BYTES = 8;
const SALT_BYTES = 32;
const NONCE_BYTES = 12;

export interface ScryptParams {
  N: number;
  r: number;
  p: number;
}

/**
 * Memory-hard scrypt parameters balanced for both desktop and mobile WebViews.
 * N = 2^14 (16384), r = 8, p = 1 (~16 MiB RAM).
 */
export const DEFAULT_SCRYPT_PARAMS: ScryptParams = {
  N: 16384,
  r: 8,
  p: 1,
};

export interface PqcKeyPair {
  publicKey: Uint8Array;
  secretKey: Uint8Array;
  /** 16-character hex fingerprint (first 8 bytes of SHA-256(publicKey)). */
  keyId: string;
}

export interface EncryptedKeyBundle {
  version: typeof KEY_BUNDLE_VERSION;
  kemAlgorithm: typeof KEM_ALGORITHM;
  keyId: string;
  kdf: {
    algorithm: "scrypt";
    salt: string;
    N: number;
    r: number;
    p: number;
  };
  publicKey: string;
  encryptedSecretKey: {
    nonce: string;
    ciphertext: string;
  };
  createdAt: string;
}

export function computeKeyIdBytes(publicKey: Uint8Array): Uint8Array {
  return sha256(publicKey).slice(0, KEY_ID_BYTES);
}

export function computeKeyId(publicKey: Uint8Array): string {
  return bytesToHex(computeKeyIdBytes(publicKey));
}

export function computeContentHash(data: Uint8Array): string {
  return bytesToHex(sha256(data));
}

/**
 * Generates a fresh NIST FIPS 203 ML-KEM-1024 key pair.
 */
export function generatePqcKeyPair(): PqcKeyPair {
  const { publicKey, secretKey } = ml_kem1024.keygen();
  return {
    publicKey,
    secretKey,
    keyId: computeKeyId(publicKey),
  };
}

/**
 * Wraps the ML-KEM-1024 secret key with a passphrase-derived AES-256-GCM key (via scrypt),
 * producing a JSON-serializable bundle safe to store in Cloudflare R2.
 */
export async function createEncryptedKeyBundle(
  keyPair: PqcKeyPair,
  passphrase: string,
  scryptParams: ScryptParams = DEFAULT_SCRYPT_PARAMS
): Promise<EncryptedKeyBundle> {
  if (!passphrase || passphrase.length === 0) {
    throw new Error("Passphrase must not be empty.");
  }

  const salt = randomBytes(SALT_BYTES);
  const nonce = randomBytes(NONCE_BYTES);
  const kek = await scryptAsync(utf8ToBytes(passphrase), salt, {
    N: scryptParams.N,
    r: scryptParams.r,
    p: scryptParams.p,
    dkLen: 32,
  });

  const aad = utf8ToBytes(`r2-pqc-sync:key-bundle:v${KEY_BUNDLE_VERSION}:${keyPair.keyId}`);
  const ciphertext = gcm(kek, nonce, aad).encrypt(keyPair.secretKey);
  kek.fill(0);

  return {
    version: KEY_BUNDLE_VERSION,
    kemAlgorithm: KEM_ALGORITHM,
    keyId: keyPair.keyId,
    kdf: {
      algorithm: "scrypt",
      salt: bytesToBase64(salt),
      N: scryptParams.N,
      r: scryptParams.r,
      p: scryptParams.p,
    },
    publicKey: bytesToBase64(keyPair.publicKey),
    encryptedSecretKey: {
      nonce: bytesToBase64(nonce),
      ciphertext: bytesToBase64(ciphertext),
    },
    createdAt: new Date().toISOString(),
  };
}

/**
 * Unlocks a remote EncryptedKeyBundle using the user's passphrase.
 * Throws if the passphrase is incorrect or the bundle is corrupted.
 */
export async function unlockKeyBundle(
  bundle: EncryptedKeyBundle,
  passphrase: string
): Promise<PqcKeyPair> {
  if (bundle.version !== KEY_BUNDLE_VERSION) {
    throw new Error(`Unsupported key bundle version: ${String(bundle.version)}`);
  }
  if (bundle.kemAlgorithm !== KEM_ALGORITHM) {
    throw new Error(`Unsupported KEM algorithm: ${String(bundle.kemAlgorithm)}`);
  }
  if (!passphrase || passphrase.length === 0) {
    throw new Error("Passphrase must not be empty.");
  }

  const publicKey = base64ToBytes(bundle.publicKey);
  const expectedKeyId = computeKeyId(publicKey);
  if (expectedKeyId !== bundle.keyId) {
    throw new Error("Key bundle integrity check failed: keyId mismatch.");
  }

  const salt = base64ToBytes(bundle.kdf.salt);
  const nonce = base64ToBytes(bundle.encryptedSecretKey.nonce);
  const ciphertext = base64ToBytes(bundle.encryptedSecretKey.ciphertext);

  const kek = await scryptAsync(utf8ToBytes(passphrase), salt, {
    N: bundle.kdf.N,
    r: bundle.kdf.r,
    p: bundle.kdf.p,
    dkLen: 32,
  });

  const aad = utf8ToBytes(`r2-pqc-sync:key-bundle:v${KEY_BUNDLE_VERSION}:${bundle.keyId}`);
  let secretKey: Uint8Array;
  try {
    secretKey = gcm(kek, nonce, aad).decrypt(ciphertext);
  } catch {
    throw new Error("Invalid passphrase or corrupted key bundle.");
  } finally {
    kek.fill(0);
  }

  // Verify the recovered ML-KEM-1024 keypair works end-to-end.
  const test = ml_kem1024.encapsulate(publicKey);
  const recovered = ml_kem1024.decapsulate(test.cipherText, secretKey);
  if (!constantTimeEqual(test.sharedSecret, recovered)) {
    throw new Error("Recovered ML-KEM-1024 secret key does not match public key.");
  }

  return {
    publicKey,
    secretKey,
    keyId: bundle.keyId,
  };
}

/**
 * Encrypts plaintext bytes into a self-describing post-quantum envelope:
 *   [MAGIC(4)] [VERSION(1)] [KEY_ID(8)] [KEM_CT_LEN(2 BE)] [KEM_CT] [SALT(32)] [NONCE(12)] [AES-GCM CT + TAG]
 *
 * Every call performs a fresh ML-KEM-1024 encapsulation and derives a unique AES-256-GCM key
 * via HKDF-SHA256. Both the envelope header and aadContext are authenticated as AAD.
 */
export function encryptEnvelope(
  plaintext: Uint8Array,
  publicKey: Uint8Array,
  aadContext: string
): Uint8Array {
  const keyIdBytes = computeKeyIdBytes(publicKey);
  const { cipherText: kemCipherText, sharedSecret } = ml_kem1024.encapsulate(publicKey);
  const salt = randomBytes(SALT_BYTES);
  const nonce = randomBytes(NONCE_BYTES);

  const fek = hkdf(sha256, sharedSecret, salt, HKDF_INFO_ENVELOPE, 32);
  sharedSecret.fill(0);

  const header = concatBytes(
    ENVELOPE_MAGIC,
    new Uint8Array([ENVELOPE_VERSION]),
    keyIdBytes,
    writeUint16BE(kemCipherText.length),
    kemCipherText,
    salt,
    nonce
  );

  const aad = concatBytes(header, utf8ToBytes(aadContext));
  const ciphertext = gcm(fek, nonce, aad).encrypt(plaintext);
  fek.fill(0);

  return concatBytes(header, ciphertext);
}

/**
 * Decrypts and authenticates a post-quantum envelope created by encryptEnvelope.
 */
export function decryptEnvelope(
  envelope: Uint8Array,
  keyPair: PqcKeyPair,
  aadContext: string
): Uint8Array {
  const minPrefixLength = 4 + 1 + KEY_ID_BYTES + 2;
  if (envelope.length < minPrefixLength) {
    throw new Error("Encrypted envelope is truncated.");
  }

  for (let i = 0; i < ENVELOPE_MAGIC.length; i++) {
    if (envelope[i] !== ENVELOPE_MAGIC[i]) {
      throw new Error("Invalid post-quantum envelope magic header.");
    }
  }

  const version = envelope[4];
  if (version !== ENVELOPE_VERSION) {
    throw new Error(`Unsupported envelope version: ${version}`);
  }

  const keyIdBytes = envelope.subarray(5, 5 + KEY_ID_BYTES);
  const envelopeKeyId = bytesToHex(keyIdBytes);
  if (envelopeKeyId !== keyPair.keyId) {
    throw new Error(
      `Envelope keyId (${envelopeKeyId}) does not match active key (${keyPair.keyId}).`
    );
  }

  const kemCtLen = readUint16BE(envelope, 5 + KEY_ID_BYTES);
  const kemCtStart = minPrefixLength;
  const kemCtEnd = kemCtStart + kemCtLen;
  const saltEnd = kemCtEnd + SALT_BYTES;
  const nonceEnd = saltEnd + NONCE_BYTES;

  if (envelope.length < nonceEnd + 16) {
    throw new Error("Encrypted envelope payload is truncated.");
  }

  const kemCipherText = envelope.subarray(kemCtStart, kemCtEnd);
  const salt = envelope.subarray(kemCtEnd, saltEnd);
  const nonce = envelope.subarray(saltEnd, nonceEnd);
  const header = envelope.subarray(0, nonceEnd);
  const ciphertext = envelope.subarray(nonceEnd);

  const sharedSecret = ml_kem1024.decapsulate(kemCipherText, keyPair.secretKey);
  const fek = hkdf(sha256, sharedSecret, salt, HKDF_INFO_ENVELOPE, 32);
  sharedSecret.fill(0);

  const aad = concatBytes(header, utf8ToBytes(aadContext));
  try {
    return gcm(fek, nonce, aad).decrypt(ciphertext);
  } catch {
    throw new Error("Envelope decryption or authentication failed.");
  } finally {
    fek.fill(0);
  }
}

/**
 * Derives a deterministic, zero-knowledge R2 object key from a vault path using HMAC-SHA256
 * keyed by a subkey derived from the vault's ML-KEM secret key.
 * This ensures Cloudflare R2 never sees plaintext filenames or folder structure.
 */
export function deriveObjectKey(secretKey: Uint8Array, vaultPath: string): string {
  const pathKey = hkdf(sha256, secretKey, undefined, HKDF_INFO_PATH_MAC, 32);
  const mac = hmac(sha256, pathKey, utf8ToBytes(vaultPath));
  pathKey.fill(0);
  return `objects/${bytesToHex(mac)}.r2pq`;
}

function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}
