import test from "node:test";
import assert from "node:assert/strict";
import { proxyEmployerPublicResource } from "../src/employer-public-proxy.ts";
import { isNativeHttpGuardrailBlock } from "../src/employer-network-boundary.ts";

const destination = "https://job-boards.greenhouse.io/fictional/jobs/123";
const asset = "https://job-boards.cdn.greenhouse.io/assets/root-Abcd_123.js";
test("native denial proof requires the platform-specific response, not a local abort or ordinary 403", () => {
  assert.equal(isNativeHttpGuardrailBlock(403, { "cf-mitigated": "guardrails", "cf-brapi-guardrails-reason": "not-in-allowlist" }), true);
  for (const [status, headers] of [[200, {}], [403, {}], [403, { "cf-mitigated": "challenge" }], [403, { "cf-mitigated": "guardrails", "cf-brapi-guardrails-reason": "other" }]] as const) assert.equal(isNativeHttpGuardrailBlock(status, headers), false);
});
test("public proxy fetches only anonymous bounded GETs and strips cookies/redirect/encoding headers", async () => {
  const calls: { url: string; init?: RequestInit }[] = [];
  const result = await proxyEmployerPublicResource(destination, destination, "document", async (url, init) => {
    calls.push({ url: String(url), init });
    return new Response("<h1>Fictional</h1>", { headers: { "content-type": "text/html; charset=utf-8", "set-cookie": "provider-secret=DO_NOT_FORWARD", "content-encoding": "gzip", "location": "https://untrusted.example", "content-security-policy": "default-src 'self'", "access-control-allow-origin": "*" } });
  });
  assert.equal(calls.length, 1); assert.equal(calls[0].url, destination);
  assert.equal(calls[0].init?.method, "GET"); assert.equal(calls[0].init?.redirect, "manual"); assert.equal(calls[0].init?.credentials, "omit");
  assert.deepEqual(calls[0].init?.headers, { Accept: "text/html" }); assert.equal(calls[0].init?.body, undefined); assert.ok(calls[0].init?.signal);
  assert.equal(result.headers["set-cookie"], undefined); assert.equal(result.headers["content-encoding"], undefined); assert.equal(result.headers.location, undefined);
  assert.equal(result.headers["content-security-policy"], "default-src 'self'"); assert.equal(result.headers["access-control-allow-origin"], "*");
  assert.equal(result.bytes, new TextEncoder().encode(result.body).byteLength);
});
test("unknown destinations, query-bearing assets and mismatched resource types never invoke fetch", async () => {
  let calls = 0; const fetcher = async () => { calls++; return new Response(""); };
  await assert.rejects(proxyEmployerPublicResource(destination, destination.replace("123", "456"), "document", fetcher));
  await assert.rejects(proxyEmployerPublicResource(destination, asset + "?private=value", "script", fetcher));
  await assert.rejects(proxyEmployerPublicResource(destination, asset, "stylesheet", fetcher));
  await assert.rejects(proxyEmployerPublicResource(destination, "https://untrusted.example/payload.js", "script", fetcher));
  assert.equal(calls, 0);
});
test("redirects, closed roles, HTML challenges in scripts and non-UTF8 text stop without forwarding", async () => {
  for (const response of [new Response(null, { status: 302, headers: { location: "https://untrusted.example" } }), new Response("Closed", { status: 404 }), new Response("<html>Challenge</html>", { headers: { "content-type": "text/html" } }), new Response("wrong encoding", { headers: { "content-type": "text/javascript; charset=windows-1252" } })]) {
    await assert.rejects(proxyEmployerPublicResource(destination, asset, "script", async () => response));
  }
});
test("streaming bytes, misleading content lengths and invalid UTF-8 cannot escape the proxy bound", async () => {
  const oversized = () => new Response("x".repeat(2 * 1024 * 1024 + 1), { headers: { "content-type": "text/html" } });
  await assert.rejects(proxyEmployerPublicResource(destination, destination, "document", async () => oversized()), /large/);
  await assert.rejects(proxyEmployerPublicResource(destination, destination, "document", async () => new Response(new Uint8Array([0xff]), { headers: { "content-type": "text/html" } })));
  await assert.rejects(proxyEmployerPublicResource(destination, destination, "document", async () => new Response("small", { headers: { "content-type": "text/html", "content-length": "9999999" } })), /large/);
});
