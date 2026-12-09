import { requestUrl } from "obsidian";
import type { HttpRequest, HttpResponse, HttpTransport } from "./client";

/**
 * Default HTTP transport powered by Obsidian's requestUrl API.
 * Works on both desktop and mobile without CORS restrictions.
 */
export class ObsidianHttpTransport implements HttpTransport {
  async request(req: HttpRequest): Promise<HttpResponse> {
    const bodyBuffer = req.body
      ? req.body.buffer.slice(
          req.body.byteOffset,
          req.body.byteOffset + req.body.byteLength
        )
      : undefined;

    const response = await requestUrl({
      url: req.url,
      method: req.method,
      headers: req.headers,
      body: bodyBuffer as ArrayBuffer | undefined,
      throw: false,
    });

    const normalizedHeaders: Record<string, string> = {};
    for (const [k, v] of Object.entries(response.headers ?? {})) {
      normalizedHeaders[k.toLowerCase()] = v;
    }

    return {
      status: response.status,
      headers: normalizedHeaders,
      arrayBuffer: response.arrayBuffer,
      text: response.text,
    };
  }
}
