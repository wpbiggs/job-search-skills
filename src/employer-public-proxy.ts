import { greenhouseTarget } from "./employer-greenhouse.ts";
import { greenhouseStaticAsset } from "./employer-rendered.ts";
import { boundedBody, HttpError } from "./security.ts";

export type PublicProxyResource = "document" | "script" | "stylesheet";
export type PublicProxyResponse = { status: number; headers: Record<string, string>; body: string; bytes: number };

/** Anonymous public reads only. No browser headers/cookies/body, redirects, credentials or writes are forwarded. */
export async function proxyEmployerPublicResource(destination: string, url: string, resource: PublicProxyResource, fetchPublic: typeof fetch = fetch): Promise<PublicProxyResponse> {
  if (!greenhouseTarget(destination) || (resource === "document" ? url !== destination : !greenhouseStaticAsset(url, resource))) throw new HttpError(409, "Public browser resource is not allowlisted.");
  const response = await fetchPublic(url, {
    method: "GET", redirect: "manual", credentials: "omit", signal: AbortSignal.timeout(15000),
    headers: { Accept: resource === "document" ? "text/html" : resource === "script" ? "text/javascript, application/javascript" : "text/css" },
  });
  if (!response.ok || response.redirected || (response.url && response.url !== url)) {
    await response.body?.cancel(); throw new HttpError(409, "Public browser resource unavailable or redirected.");
  }
  const contentType = response.headers.get("content-type")?.toLowerCase() ?? "";
  const allowed = resource === "document" ? /^text\/html(?:;|$)/ : resource === "script" ? /^(?:text|application)\/(?:java|ecma)script(?:;|$)/ : /^text\/css(?:;|$)/;
  if (!allowed.test(contentType) || (/charset\s*=/.test(contentType) && !/charset\s*=\s*["']?utf-?8\b/.test(contentType))) {
    await response.body?.cancel(); throw new HttpError(409, "Unsupported public browser resource content type or encoding.");
  }
  let body: string;
  try { body = await boundedBody(response, 2 * 1024 * 1024); }
  catch (error) { await response.body?.cancel().catch(() => {}); throw error; }
  const headers: Record<string, string> = { "content-type": contentType };
  // Preserve rendering/security semantics, not cookies, redirects, encodings or response lengths.
  // fetch() decodes compressed text, and fulfill() constructs a new UTF-8 response.
  for (const name of ["content-security-policy", "content-security-policy-report-only", "x-content-type-options", "access-control-allow-origin", "access-control-allow-methods", "access-control-allow-headers", "cross-origin-resource-policy", "cross-origin-opener-policy", "cross-origin-embedder-policy", "referrer-policy"]) {
    const value = response.headers.get(name); if (value) headers[name] = value;
  }
  return { status: response.status, headers, body, bytes: new TextEncoder().encode(body).byteLength };
}
