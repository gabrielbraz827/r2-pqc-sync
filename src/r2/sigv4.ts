import { sha256 } from "@noble/hashes/sha2";
import { hmac } from "@noble/hashes/hmac";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils";

export interface SigV4Credentials {
  accessKeyId: string;
  secretAccessKey: string;
  region?: string;
  service?: string;
}

export interface SignRequestParams {
  method: "GET" | "PUT" | "DELETE" | "HEAD";
  url: string;
  headers?: Record<string, string>;
  body?: Uint8Array;
  credentials: SigV4Credentials;
  now?: Date;
}

export interface SignedRequest {
  url: string;
  method: "GET" | "PUT" | "DELETE" | "HEAD";
  headers: Record<string, string>;
  body?: Uint8Array;
}

const EMPTY_PAYLOAD_HASH =
  "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";

/**
 * Strict RFC 3986 URI encoding required by AWS Signature Version 4.
 */
export function encodeRfc3986(input: string): string {
  return encodeURIComponent(input).replace(
    /[!'()*]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`
  );
}

/**
 * Encodes each segment of an S3/R2 path while preserving '/' separators.
 */
export function encodeS3Path(path: string): string {
  return path
    .split("/")
    .map((segment) => encodeRfc3986(segment))
    .join("/");
}

function formatAmzDate(date: Date): { amzDate: string; dateStamp: string } {
  const iso = date.toISOString().replace(/[:-]|\.\d{3}/g, "");
  return {
    amzDate: iso, // YYYYMMDDTHHMMSSZ
    dateStamp: iso.slice(0, 8), // YYYYMMDD
  };
}

function deriveSigningKey(
  secretAccessKey: string,
  dateStamp: string,
  region: string,
  service: string
): Uint8Array {
  const kDate = hmac(sha256, utf8ToBytes(`AWS4${secretAccessKey}`), utf8ToBytes(dateStamp));
  const kRegion = hmac(sha256, kDate, utf8ToBytes(region));
  const kService = hmac(sha256, kRegion, utf8ToBytes(service));
  return hmac(sha256, kService, utf8ToBytes("aws4_request"));
}

/**
 * Signs an HTTP request for Cloudflare R2 (S3-compatible API) using AWS Signature Version 4.
 * Pure TypeScript implementation with zero Node.js dependencies (desktop & mobile safe).
 */
export function signAwsV4Request(params: SignRequestParams): SignedRequest {
  const parsedUrl = new URL(params.url);
  const region = params.credentials.region ?? "auto";
  const service = params.credentials.service ?? "s3";
  const now = params.now ?? new Date();
  const { amzDate, dateStamp } = formatAmzDate(now);

  const payloadHash =
    params.body && params.body.length > 0
      ? bytesToHex(sha256(params.body))
      : EMPTY_PAYLOAD_HASH;

  // Build normalized header map for signing (always includes host, x-amz-date, x-amz-content-sha256).
  const signingHeaders: Record<string, string> = {
    host: parsedUrl.host,
    "x-amz-content-sha256": payloadHash,
    "x-amz-date": amzDate,
  };

  const outboundHeaders: Record<string, string> = {
    "x-amz-content-sha256": payloadHash,
    "x-amz-date": amzDate,
  };

  if (params.headers) {
    for (const [key, value] of Object.entries(params.headers)) {
      const lowerKey = key.toLowerCase();
      const trimmedValue = value.trim().replace(/\s+/g, " ");
      signingHeaders[lowerKey] = trimmedValue;
      if (lowerKey !== "host") {
        outboundHeaders[lowerKey] = trimmedValue;
      }
    }
  }

  // Canonical URI: decode pathname first (in case URL constructor encoded some chars) then re-encode per RFC 3986.
  const rawPathname = parsedUrl.pathname || "/";
  const canonicalUri = rawPathname
    .split("/")
    .map((segment) => encodeRfc3986(decodeURIComponent(segment)))
    .join("/");

  // Canonical query string: sorted by encoded key, then encoded value.
  const queryEntries: Array<[string, string]> = [];
  parsedUrl.searchParams.forEach((value, key) => {
    queryEntries.push([encodeRfc3986(key), encodeRfc3986(value)]);
  });
  queryEntries.sort((a, b) => (a[0] === b[0] ? a[1].localeCompare(b[1]) : a[0].localeCompare(b[0])));
  const canonicalQueryString = queryEntries.map(([k, v]) => `${k}=${v}`).join("&");

  // Canonical headers & signed headers list.
  const sortedHeaderKeys = Object.keys(signingHeaders).sort();
  const canonicalHeaders =
    sortedHeaderKeys.map((k) => `${k}:${signingHeaders[k]}`).join("\n") + "\n";
  const signedHeaders = sortedHeaderKeys.join(";");

  const canonicalRequest = [
    params.method,
    canonicalUri,
    canonicalQueryString,
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join("\n");

  const credentialScope = `${dateStamp}/${region}/${service}/aws4_request`;
  const stringToSign = [
    "AWS4-HMAC-SHA256",
    amzDate,
    credentialScope,
    bytesToHex(sha256(utf8ToBytes(canonicalRequest))),
  ].join("\n");

  const signingKey = deriveSigningKey(
    params.credentials.secretAccessKey,
    dateStamp,
    region,
    service
  );
  const signature = bytesToHex(hmac(sha256, signingKey, utf8ToBytes(stringToSign)));
  signingKey.fill(0);

  outboundHeaders["authorization"] =
    `AWS4-HMAC-SHA256 Credential=${params.credentials.accessKeyId}/${credentialScope}, ` +
    `SignedHeaders=${signedHeaders}, Signature=${signature}`;

  return {
    url: params.url,
    method: params.method,
    headers: outboundHeaders,
    body: params.body,
  };
}
