import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import type { Page } from "@cloudflare/playwright";
import { observeApplicationAttempt } from "../src/application-attempt-browser.ts";
import { hash } from "../src/security.ts";

async function fixture() {
  const page = new EventEmitter(), context = new EventEmitter(), browser = new EventEmitter(), frame = {};
  Object.assign(context, { browser: () => browser });
  Object.assign(page, { context: () => context, mainFrame: () => frame });
  const destination = "https://job-boards.greenhouse.io/fictional/jobs/123", submit = "https://job-boards.greenhouse.io/fictional/submit";
  const body = "FICTIONAL_ONLY";
  let reads = 0;
  const request = (url = submit) => ({ url: () => url, method: () => "POST", frame: () => frame, redirectedFrom: () => null, postDataBuffer: () => { reads++; return Buffer.from(body); } });
  const observer = observeApplicationAttempt(page as unknown as Page, { attempt_id: crypto.randomUUID(), owner_id: crypto.randomUUID(), destination, submit_url: submit, confirmation_url: "https://job-boards.greenhouse.io/fictional/confirmation",
    package_digest: "a".repeat(64), rendered_fingerprint: "b".repeat(64), resource_snapshot_digest: "c".repeat(64), request_body_digest: await hash(body), confirmation_content_digest: "d".repeat(64), armed_at: 1000, expires_at: 2000 }, () => 1000);
  return { page, context, browser, observer, request, reads: () => reads };
}
test("unrelated event floods are ignored before body access or observation queueing; close detaches listeners", async () => {
  const f = await fixture();
  for (let i = 0; i < 1000; i++) f.page.emit("request", f.request("https://job-boards.greenhouse.io/telemetry"));
  assert.equal((await f.observer.close()).status, "not_observed"); assert.equal(f.reads(), 0);
  for (const event of ["request", "response", "requestfailed", "close", "crash"]) assert.equal(f.page.listenerCount(event), 0);
  assert.equal(f.context.listenerCount("close"), 0); assert.equal(f.browser.listenerCount("disconnected"), 0);
});
test("matching event queue overflow preserves uncertainty and bounds payload processing", async () => {
  const f = await fixture();
  for (let i = 0; i < 101; i++) f.page.emit("request", f.request());
  const result = await f.observer.close();
  assert.equal(result.status, "uncertain"); assert.equal(result.automatic_retry, false); assert.equal(f.reads(), 100);
});
test("browser disconnection after a queued request cannot be mistaken for no write", async () => {
  const f = await fixture(); f.page.emit("request", f.request()); f.browser.emit("disconnected");
  const result = await f.observer.close(); assert.equal(result.request_count, 1); assert.equal(result.status, "uncertain");
});
