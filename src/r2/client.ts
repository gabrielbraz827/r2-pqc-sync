import { encodeRfc3986, encodeS3Path, signAwsV4Request } from "./sigv4";

export interface R2Config {
  accountId: string;
  bucketName: string;
  accessKeyId: string;
  secretAccessKey: string;
  customEndpoint?: string;
  remotePrefix?: string;
}

export interface HttpRequest {
  url: string;
  method: "GET" | "PUT" | "DELETE" | "HEAD";
  headers: Record<string, string>;
  body?: Uint8Array;
}

export interface HttpResponse {
  status: number;
  headers: Record<string, string>;
  arrayBuffer: ArrayBuffer;
  text: string;
}

export interface HttpTransport {
  request(req: HttpRequest): Promise<HttpResponse>;
}

export interface R2ObjectInfo {
  key: string;
  size: number;
  etag?: string;
  lastModified?: string;
}

export class R2Error extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly body?: string
  ) {
    super(message);
    this.name = "R2Error";
  }
}

/**
 * Direct Cloudflare R2 S3-compatible API client.
 */
export class R2Client {
  private readonly endpoint: string;
  private readonly prefix: string;

  constructor(
    private readonly config: R2Config,
    private readonly transport: HttpTransport
  ) {
    const rawEndpoint =
      config.customEndpoint && config.customEndpoint.trim().length > 0
        ? config.customEndpoint.trim()
        : `https://${config.accountId.trim()}.r2.cloudflarestorage.com`;
    this.endpoint = rawEndpoint.replace(/\/+$/, "");

    const cleanPrefix = (config.remotePrefix ?? "").trim().replace(/^\/+|\/+$/g, "");
    this.prefix = cleanPrefix.length > 0 ? `${cleanPrefix}/` : "";
  }

  private resolveKey(key: string): string {
    const cleanKey = key.replace(/^\/+/, "");
    return `${this.prefix}${cleanKey}`;
  }

  private buildObjectUrl(key: string): string {
    const fullKey = this.resolveKey(key);
    const bucketSegment = encodeRfc3986(this.config.bucketName.trim());
    return `${this.endpoint}/${bucketSegment}/${encodeS3Path(fullKey)}`;
  }

  private buildBucketUrl(queryParams?: Record<string, string>): string {
    const bucketSegment = encodeRfc3986(this.config.bucketName.trim());
    const base = `${this.endpoint}/${bucketSegment}`;
    if (!queryParams || Object.keys(queryParams).length === 0) {
      return base;
    }
    const qs = Object.entries(queryParams)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => `${encodeRfc3986(k)}=${encodeRfc3986(v)}`)
      .join("&");
    return `${base}?${qs}`;
  }

  private async send(
    method: "GET" | "PUT" | "DELETE" | "HEAD",
    url: string,
    body?: Uint8Array,
    headers?: Record<string, string>
  ): Promise<HttpResponse> {
    const signed = signAwsV4Request({
      method,
      url,
      headers,
      body,
      credentials: {
        accessKeyId: this.config.accessKeyId.trim(),
        secretAccessKey: this.config.secretAccessKey.trim(),
        region: "auto",
        service: "s3",
      },
    });

    return this.transport.request(signed);
  }

  /**
   * Verifies credentials and bucket accessibility via ListObjectsV2 (max-keys=1).
   */
  async testConnection(): Promise<void> {
    const query: Record<string, string> = {
      "list-type": "2",
      "max-keys": "1",
    };
    if (this.prefix) {
      query.prefix = this.prefix;
    }

    const res = await this.send("GET", this.buildBucketUrl(query));
    if (res.status < 200 || res.status >= 300) {
      throw new R2Error(
        `R2 connection test failed (HTTP ${res.status}): ${extractS3ErrorMessage(res.text)}`,
        res.status,
        res.text
      );
    }
  }

  /**
   * Downloads an object as raw bytes. Returns null if the object does not exist (404).
   */
  async getObject(key: string): Promise<Uint8Array | null> {
    const res = await this.send("GET", this.buildObjectUrl(key));
    if (res.status === 404) {
      return null;
    }
    if (res.status < 200 || res.status >= 300) {
      throw new R2Error(
        `Failed to GET object "${key}" (HTTP ${res.status}): ${extractS3ErrorMessage(res.text)}`,
        res.status,
        res.text
      );
    }
    return new Uint8Array(res.arrayBuffer);
  }

  /**
   * Uploads raw bytes to the given object key.
   */
  async putObject(
    key: string,
    data: Uint8Array,
    contentType = "application/octet-stream"
  ): Promise<{ etag?: string }> {
    const res = await this.send("PUT", this.buildObjectUrl(key), data, {
      "content-type": contentType,
    });
    if (res.status < 200 || res.status >= 300) {
      throw new R2Error(
        `Failed to PUT object "${key}" (HTTP ${res.status}): ${extractS3ErrorMessage(res.text)}`,
        res.status,
        res.text
      );
    }
    return { etag: res.headers["etag"] };
  }

  /**
   * Deletes an object from R2. Succeeds idempotently on 204/200/404.
   */
  async deleteObject(key: string): Promise<void> {
    const res = await this.send("DELETE", this.buildObjectUrl(key));
    if (res.status === 404 || (res.status >= 200 && res.status < 300)) {
      return;
    }
    throw new R2Error(
      `Failed to DELETE object "${key}" (HTTP ${res.status}): ${extractS3ErrorMessage(res.text)}`,
      res.status,
      res.text
    );
  }

  /**
   * Lists all objects under the optional sub-prefix using ListObjectsV2 pagination.
   */
  async listObjects(subPrefix = ""): Promise<R2ObjectInfo[]> {
    const objects: R2ObjectInfo[] = [];
    const fullPrefix = this.resolveKey(subPrefix);
    let continuationToken: string | undefined;

    do {
      const query: Record<string, string> = {
        "list-type": "2",
      };
      if (fullPrefix) {
        query.prefix = fullPrefix;
      }
      if (continuationToken) {
        query["continuation-token"] = continuationToken;
      }

      const res = await this.send("GET", this.buildBucketUrl(query));
      if (res.status < 200 || res.status >= 300) {
        throw new R2Error(
          `Failed to list objects (HTTP ${res.status}): ${extractS3ErrorMessage(res.text)}`,
          res.status,
          res.text
        );
      }

      const parsed = parseListObjectsV2Xml(res.text);
      for (const item of parsed.contents) {
        const relativeKey =
          this.prefix && item.key.startsWith(this.prefix)
            ? item.key.slice(this.prefix.length)
            : item.key;
        objects.push({
          ...item,
          key: relativeKey,
        });
      }

      continuationToken = parsed.isTruncated ? parsed.nextContinuationToken : undefined;
    } while (continuationToken);

    return objects;
  }
}

function decodeXmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

function extractXmlTag(xml: string, tag: string): string | undefined {
  const match = xml.match(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`));
  return match ? decodeXmlEntities(match[1]) : undefined;
}

function extractS3ErrorMessage(xml: string): string {
  const code = extractXmlTag(xml, "Code");
  const message = extractXmlTag(xml, "Message");
  if (code && message) return `${code}: ${message}`;
  if (message) return message;
  if (code) return code;
  return xml.slice(0, 200) || "Unknown error";
}

export function parseListObjectsV2Xml(xml: string): {
  contents: R2ObjectInfo[];
  isTruncated: boolean;
  nextContinuationToken?: string;
} {
  const contents: R2ObjectInfo[] = [];
  const contentsRegex = /<Contents>([\s\S]*?)<\/Contents>/g;
  let match: RegExpExecArray | null;

  while ((match = contentsRegex.exec(xml)) !== null) {
    const block = match[1];
    const key = extractXmlTag(block, "Key");
    if (!key) continue;
    const sizeStr = extractXmlTag(block, "Size") ?? "0";
    const etag = extractXmlTag(block, "ETag");
    const lastModified = extractXmlTag(block, "LastModified");
    contents.push({
      key,
      size: Number.parseInt(sizeStr, 10) || 0,
      etag,
      lastModified,
    });
  }

  const isTruncated = extractXmlTag(xml, "IsTruncated") === "true";
  const nextContinuationToken = extractXmlTag(xml, "NextContinuationToken");

  return { contents, isTruncated, nextContinuationToken };
}
