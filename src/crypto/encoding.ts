const BASE64_ALPHABET =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

const BASE64_LOOKUP = new Uint8Array(128).fill(255);
for (let i = 0; i < BASE64_ALPHABET.length; i++) {
  BASE64_LOOKUP[BASE64_ALPHABET.charCodeAt(i)] = i;
}

/**
 * Pure Uint8Array -> Base64 encoder (portable across desktop, mobile WebView, and Node).
 */
export function bytesToBase64(bytes: Uint8Array): string {
  let result = "";
  const len = bytes.length;
  let i = 0;

  for (; i + 2 < len; i += 3) {
    const triplet = (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2];
    result +=
      BASE64_ALPHABET[(triplet >> 18) & 0x3f] +
      BASE64_ALPHABET[(triplet >> 12) & 0x3f] +
      BASE64_ALPHABET[(triplet >> 6) & 0x3f] +
      BASE64_ALPHABET[triplet & 0x3f];
  }

  const remaining = len - i;
  if (remaining === 1) {
    const val = bytes[i];
    result +=
      BASE64_ALPHABET[(val >> 2) & 0x3f] +
      BASE64_ALPHABET[(val << 4) & 0x3f] +
      "==";
  } else if (remaining === 2) {
    const val = (bytes[i] << 8) | bytes[i + 1];
    result +=
      BASE64_ALPHABET[(val >> 10) & 0x3f] +
      BASE64_ALPHABET[(val >> 4) & 0x3f] +
      BASE64_ALPHABET[(val << 2) & 0x3f] +
      "=";
  }

  return result;
}

/**
 * Pure Base64 -> Uint8Array decoder.
 */
export function base64ToBytes(base64: string): Uint8Array {
  const cleaned = base64.replace(/\s+/g, "");
  if (cleaned.length === 0) {
    return new Uint8Array(0);
  }
  if (cleaned.length % 4 !== 0) {
    throw new Error("Invalid base64 string length.");
  }

  let padding = 0;
  if (cleaned.endsWith("==")) {
    padding = 2;
  } else if (cleaned.endsWith("=")) {
    padding = 1;
  }

  const outLen = (cleaned.length / 4) * 3 - padding;
  const output = new Uint8Array(outLen);

  let outIndex = 0;
  for (let i = 0; i < cleaned.length; i += 4) {
    const c0 = cleaned.charCodeAt(i);
    const c1 = cleaned.charCodeAt(i + 1);
    const c2 = cleaned.charCodeAt(i + 2);
    const c3 = cleaned.charCodeAt(i + 3);

    const v0 = c0 < 128 ? BASE64_LOOKUP[c0] : 255;
    const v1 = c1 < 128 ? BASE64_LOOKUP[c1] : 255;
    const v2 = c2 === 61 ? 0 : c2 < 128 ? BASE64_LOOKUP[c2] : 255;
    const v3 = c3 === 61 ? 0 : c3 < 128 ? BASE64_LOOKUP[c3] : 255;

    if (v0 === 255 || v1 === 255 || v2 === 255 || v3 === 255) {
      throw new Error("Invalid character in base64 string.");
    }

    const triplet = (v0 << 18) | (v1 << 12) | (v2 << 6) | v3;
    if (outIndex < outLen) output[outIndex++] = (triplet >> 16) & 0xff;
    if (outIndex < outLen) output[outIndex++] = (triplet >> 8) & 0xff;
    if (outIndex < outLen) output[outIndex++] = triplet & 0xff;
  }

  return output;
}

export function writeUint16BE(value: number): Uint8Array {
  const buf = new Uint8Array(2);
  buf[0] = (value >> 8) & 0xff;
  buf[1] = value & 0xff;
  return buf;
}

export function readUint16BE(bytes: Uint8Array, offset: number): number {
  return ((bytes[offset] << 8) | bytes[offset + 1]) >>> 0;
}
