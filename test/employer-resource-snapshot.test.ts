import test from "node:test";
import assert from "node:assert/strict";
import { EmployerResourceSnapshot } from "../src/employer-resource-snapshot.ts";
import { hash } from "../src/security.ts";

const destination = "https://job-boards.greenhouse.io/fictional/jobs/123";
const asset = "https://job-boards.cdn.greenhouse.io/assets/root-Abcd_123.js";
const response = (body = "<form></form>", type = "text/html") => ({ body, bytes: new TextEncoder().encode(body).byteLength, status: 200, headers: { "content-type": type } });
async function fixture() {
  const snapshot = new EmployerResourceSnapshot(destination);
  await snapshot.record(destination, "document", response());
  await snapshot.record(asset, "script", response("/* fictional */", "text/javascript"));
  return { snapshot, ...(await snapshot.seal()) };
}
test("frozen manifest binds exact URL, type, headers, status and UTF-8 content, without retaining authority", async () => {
  const { snapshot, manifest, digest } = await fixture();
  assert.equal(digest, await hash(JSON.stringify(manifest)));
  assert.equal(manifest.resources.length, 2);
  assert.equal(manifest.resources.find(item => item.url === destination)?.body_digest, await hash("<form></form>"));
  assert.equal(JSON.stringify(manifest).includes("<form>"), false);
  assert.deepEqual(await snapshot.replay(destination, digest, destination, "document"), response());
  await assert.rejects(snapshot.record(asset, "script", response("new", "text/javascript")), /closed/);
});
test("replay cannot fetch a new hashed-looking URL, query, wrong role, write, destination or digest", async () => {
  const { snapshot, digest } = await fixture();
  for (const url of [asset.replace("Abcd_123", "SECRET_123"), asset + "?value=SECRET", asset + "#fragment", "https://untrusted.example/collect"]) {
    await assert.rejects(snapshot.replay(destination, digest, url, "script"), /outside/);
  }
  await assert.rejects(snapshot.replay(destination, digest, asset, "stylesheet"));
  await assert.rejects(snapshot.replay(destination, digest, asset, "script", "POST"));
  await assert.rejects(snapshot.replay(destination.replace("123", "456"), digest, asset, "script"));
  await assert.rejects(snapshot.replay(destination, "0".repeat(64), asset, "script"));
});
test("captured and replayed objects cannot mutate frozen data; ordering and identical duplicate loads are stable", async () => {
  const { snapshot, digest } = await fixture();
  const replay = await snapshot.replay(destination, digest, destination, "document");
  replay.body = "changed"; replay.headers["content-type"] = "text/plain";
  const publicManifest = await snapshot.seal(); publicManifest.manifest.resources[0].headers["content-type"] = "changed";
  assert.equal((await snapshot.seal()).digest, digest);
  assert.deepEqual(await snapshot.replay(destination, digest, destination, "document"), response());
  const other = new EmployerResourceSnapshot(destination), captured = response("/* fictional */", "text/javascript");
  await other.record(asset, "script", captured); captured.body = "mutated after capture";
  await other.record(destination, "document", response()); await other.record(destination, "document", response());
  assert.equal((await other.seal()).digest, digest);
});
test("same URL returning different content or headers poisons the entire snapshot", async () => {
  for (const changed of [response("changed"), { ...response(), headers: { ...response().headers, "content-security-policy": "default-src 'none'" } }]) {
    const snapshot = new EmployerResourceSnapshot(destination);
    await snapshot.record(destination, "document", response());
    await assert.rejects(snapshot.record(destination, "document", changed), /changed/);
    await assert.rejects(snapshot.seal(), /invalid/);
    await assert.rejects(snapshot.record(destination, "document", response()), /closed/);
  }
});
test("incomplete, oversized, non-200 and wrong-type snapshots cannot be sealed or replayed", async () => {
  const empty = new EmployerResourceSnapshot(destination);
  await assert.rejects(empty.seal(), /incomplete/);
  await assert.rejects(empty.replay(destination, "0".repeat(64), destination, "document"));
  for (const bad of [{ ...response(), status: 302 }, response("json", "application/json"), { ...response(), bytes: 1 }, response("x".repeat(2 * 1024 * 1024 + 1))]) {
    const snapshot = new EmployerResourceSnapshot(destination);
    await assert.rejects(snapshot.record(destination, "document", bad));
    await assert.rejects(snapshot.seal());
  }
});
test("aggregate bytes and resource counts remain bounded even for individually valid CDN assets", async () => {
  const bytes = new EmployerResourceSnapshot(destination);
  await bytes.record(destination, "document", response());
  for (let i = 0; i < 3; i++) await bytes.record(asset.replace("root-", `part${i}-`), "script", response("x".repeat(2 * 1024 * 1024), "text/javascript"));
  await assert.rejects(bytes.record(asset, "script", response("x".repeat(2 * 1024 * 1024), "text/javascript")));
  await assert.rejects(bytes.seal());
  const count = new EmployerResourceSnapshot(destination);
  await count.record(destination, "document", response());
  for (let i = 0; i < 99; i++) await count.record(asset.replace("root-", `part${i}-`), "script", response("/* small */", "text/javascript"));
  await assert.rejects(count.record(asset, "script", response("/* overflow */", "text/javascript")));
  await assert.rejects(count.seal());
});
test("same filenames with changed bytes or security headers require a different content approval digest", async () => {
  const first = await fixture();
  for (const changed of [response("<form>changed</form>"), { ...response(), headers: { ...response().headers, "content-security-policy": "default-src 'none'" } }]) {
    const snapshot = new EmployerResourceSnapshot(destination);
    await snapshot.record(destination, "document", changed);
    await snapshot.record(asset, "script", response("/* fictional */", "text/javascript"));
    assert.notEqual((await snapshot.seal()).digest, first.digest);
    await assert.rejects(snapshot.replay(destination, first.digest, asset, "script"));
  }
});
