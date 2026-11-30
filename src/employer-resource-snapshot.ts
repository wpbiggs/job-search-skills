import { greenhouseTarget } from "./employer-greenhouse.ts";
import { greenhouseStaticAsset } from "./employer-rendered.ts";
import type { PublicProxyResource, PublicProxyResponse } from "./employer-public-proxy.ts";
import { hash, HttpError } from "./security.ts";

type Entry = { url: string; resource: PublicProxyResource; response: PublicProxyResponse };
export type ResourceManifest = {
  version: 1; destination: string;
  resources: { url: string; resource: PublicProxyResource; status: number; headers: Record<string, string>; bytes: number; body_digest: string }[];
};
const copy = <T>(value: T): T => structuredClone(value);

/** Ephemeral anonymous content only. Sealing permanently removes the ability to add resources.
 * Replay has deliberately NO fetch callback: unknown URLs cannot disclose values via a CDN path.
 * This is a content binding, not authority to enter applicant data or execute site scripts.
 */
export class EmployerResourceSnapshot {
  private entries = new Map<string, Entry>();
  private total = 0;
  private sealed = false;
  private failed = false;
  constructor(readonly destination: string) {
    if (!greenhouseTarget(destination)) throw new HttpError(409, "Unsupported snapshot destination.");
  }
  async record(url: string, resource: PublicProxyResource, response: PublicProxyResponse): Promise<void> {
    if (this.sealed || this.failed) throw new HttpError(409, "Resource snapshot is closed.");
    try {
      if (resource === "document" ? url !== this.destination : !greenhouseStaticAsset(url, resource)) throw Error();
      const bytes = new TextEncoder().encode(response.body).byteLength;
      const contentType = response.headers["content-type"] ?? "";
      const expected = resource === "document" ? /^text\/html(?:;|$)/ : resource === "script" ? /^(?:text|application)\/(?:java|ecma)script(?:;|$)/ : /^text\/css(?:;|$)/;
      if (!expected.test(contentType) || response.status !== 200 || bytes !== response.bytes || bytes > 2 * 1024 * 1024) throw Error();
      const headers = Object.fromEntries(Object.entries(response.headers).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0));
      const entry = { url, resource, response: { ...response, headers } };
      const previous = this.entries.get(url);
      if (previous) {
        if (JSON.stringify(previous) !== JSON.stringify(entry)) throw Error();
        return;
      }
      if (this.entries.size >= 100 || this.total + bytes > 8 * 1024 * 1024) throw Error();
      this.entries.set(url, copy(entry)); this.total += bytes;
    } catch {
      this.failed = true; this.entries.clear();
      throw new HttpError(409, "Resource snapshot changed or exceeded its anonymous content bounds.");
    }
  }
  async seal(): Promise<{ manifest: ResourceManifest; digest: string }> {
    this.sealed = true;
    if (this.failed || this.entries.get(this.destination)?.resource !== "document") throw new HttpError(409, "Resource snapshot is incomplete or invalid.");
    const resources = await Promise.all([...this.entries.values()].sort((a, b) => a.url < b.url ? -1 : a.url > b.url ? 1 : 0).map(async entry => ({
      url: entry.url, resource: entry.resource, status: entry.response.status, headers: copy(entry.response.headers), bytes: entry.response.bytes, body_digest: await hash(entry.response.body),
    })));
    const manifest: ResourceManifest = { version: 1, destination: this.destination, resources };
    return { manifest, digest: await hash(JSON.stringify(manifest)) };
  }
  async replay(destination: string, expectedDigest: string, url: string, resource: PublicProxyResource, method = "GET"): Promise<PublicProxyResponse> {
    if (!this.sealed || this.failed || destination !== this.destination || method !== "GET") throw new HttpError(409, "Frozen resource replay is not permitted.");
    const entry = this.entries.get(url);
    if (!entry || entry.resource !== resource || expectedDigest !== (await this.seal()).digest) throw new HttpError(409, "Resource is outside the exact frozen content snapshot.");
    return copy(entry.response);
  }
}
