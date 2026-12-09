import { describe, expect, it } from "vitest";
import { utf8ToBytes } from "@noble/hashes/utils";
import { signAwsV4Request } from "../src/r2/sigv4";
import {
  R2Client,
  parseListObjectsV2Xml,
  type HttpRequest,
  type HttpResponse,
  type HttpTransport,
} from "../src/r2/client";

describe("AWS Signature Version 4 signer", () => {
  it("produces deterministic SigV4 authorization headers for R2 requests", () => {
    const signed = signAwsV4Request({
      method: "PUT",
      url: "https://acct123.r2.cloudflarestorage.com/my-bucket/objects/hello%20world.r2pq",
      headers: { "content-type": "application/octet-stream" },
      body: utf8ToBytes("hello r2"),
      credentials: {
        accessKeyId: "AKIAIOSFODNN7EXAMPLE",
        secretAccessKey: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
        region: "auto",
        service: "s3",
      },
      now: new Date("2026-12-09T20:00:00.000Z"),
    });

    expect(signed.headers["x-amz-date"]).toBe("20261209T200000Z");
    expect(signed.headers["authorization"]).toMatch(
      /^AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE\/20261209\/auto\/s3\/aws4_request, SignedHeaders=content-type;host;x-amz-content-sha256;x-amz-date, Signature=[0-9a-f]{64}$/
    );
    // Outbound headers must not manually override host (set by requestUrl)
    expect(signed.headers["host"]).toBeUndefined();
  });
});

describe("R2Client", () => {
  it("handles putObject, getObject, 404, deleteObject, and listObjects with prefix", async () => {
    const store = new Map<string, Uint8Array>();
    const requests: HttpRequest[] = [];

    const mockTransport: HttpTransport = {
      async request(req: HttpRequest): Promise<HttpResponse> {
        requests.push(req);
        const url = new URL(req.url);
        const pathParts = url.pathname.replace(/^\/+/, "").split("/");
        const key = pathParts.slice(1).map(decodeURIComponent).join("/");

        if (req.method === "PUT") {
          store.set(key, req.body ?? new Uint8Array(0));
          return {
            status: 200,
            headers: { etag: '"mock-etag"' },
            arrayBuffer: new ArrayBuffer(0),
            text: "",
          };
        }

        if (req.method === "GET" && url.searchParams.get("list-type") === "2") {
          const prefix = url.searchParams.get("prefix") ?? "";
          const items = Array.from(store.entries())
            .filter(([k]) => k.startsWith(prefix))
            .map(
              ([k, v]) =>
                `<Contents><Key>${k}</Key><Size>${v.length}</Size><ETag>"e"</ETag></Contents>`
            )
            .join("");
          const xml = `<ListBucketResult><IsTruncated>false</IsTruncated>${items}</ListBucketResult>`;
          return {
            status: 200,
            headers: {},
            arrayBuffer: new ArrayBuffer(0),
            text: xml,
          };
        }

        if (req.method === "GET") {
          const data = store.get(key);
          if (!data) {
            return { status: 404, headers: {}, arrayBuffer: new ArrayBuffer(0), text: "" };
          }
          const copy = data.slice();
          return {
            status: 200,
            headers: {},
            arrayBuffer: copy.buffer,
            text: "",
          };
        }

        if (req.method === "DELETE") {
          store.delete(key);
          return { status: 204, headers: {}, arrayBuffer: new ArrayBuffer(0), text: "" };
        }

        return { status: 405, headers: {}, arrayBuffer: new ArrayBuffer(0), text: "" };
      },
    };

    const client = new R2Client(
      {
        accountId: "acc123",
        bucketName: "vault-bucket",
        accessKeyId: "key-id",
        secretAccessKey: "secret-key",
        remotePrefix: "vaults/main",
      },
      mockTransport
    );

    await client.testConnection();
    expect(await client.getObject("missing.bin")).toBeNull();

    const payload = utf8ToBytes("encrypted-bytes");
    const putRes = await client.putObject("objects/test.r2pq", payload);
    expect(putRes.etag).toBe('"mock-etag"');
    expect(store.has("vaults/main/objects/test.r2pq")).toBe(true);

    const fetched = await client.getObject("objects/test.r2pq");
    expect(fetched).toEqual(payload);

    const listed = await client.listObjects("objects/");
    expect(listed).toHaveLength(1);
    expect(listed[0].key).toBe("objects/test.r2pq");
    expect(listed[0].size).toBe(payload.length);

    await client.deleteObject("objects/test.r2pq");
    expect(await client.getObject("objects/test.r2pq")).toBeNull();
  });

  it("parses ListObjectsV2 XML including entities and pagination token", () => {
    const xml = `
      <ListBucketResult>
        <IsTruncated>true</IsTruncated>
        <NextContinuationToken>tok-123</NextContinuationToken>
        <Contents>
          <Key>notes/a&amp;b.r2pq</Key>
          <Size>512</Size>
          <ETag>&quot;abc&quot;</ETag>
          <LastModified>2026-12-09T20:00:00Z</LastModified>
        </Contents>
      </ListBucketResult>
    `;
    const parsed = parseListObjectsV2Xml(xml);
    expect(parsed.isTruncated).toBe(true);
    expect(parsed.nextContinuationToken).toBe("tok-123");
    expect(parsed.contents).toEqual([
      {
        key: "notes/a&b.r2pq",
        size: 512,
        etag: '"abc"',
        lastModified: "2026-12-09T20:00:00Z",
      },
    ]);
  });
});
