import test from "node:test";
import assert from "node:assert/strict";
import { ApplicationAttemptObserver, type AttemptObservationBinding } from "../src/application-attempt-observer.ts";

const destination = "https://job-boards.greenhouse.io/fictional/jobs/123";
function fixture() {
  let clock = 1000;
  const binding: AttemptObservationBinding = { attempt_id: crypto.randomUUID(), owner_id: crypto.randomUUID(), package_digest: "a".repeat(64), rendered_fingerprint: "b".repeat(64), resource_snapshot_digest: "c".repeat(64),
    destination, submit_url: "https://job-boards.greenhouse.io/fictional/submit", confirmation_url: "https://job-boards.greenhouse.io/fictional/confirmation", request_body_digest: "d".repeat(64), confirmation_content_digest: "e".repeat(64), armed_at: clock, expires_at: 2000 };
  const observer = new ApplicationAttemptObserver(binding, () => clock), id = crypto.randomUUID();
  const request = { id, url: binding.submit_url, method: "POST", body_digest: binding.request_body_digest, main_frame: true, redirected: false };
  const response = { request_id: id, url: binding.submit_url, status: 200, redirected: false };
  const confirmation = { url: binding.confirmation_url, content_digest: binding.confirmation_content_digest, main_frame: true };
  return { binding, observer, request, response, confirmation, advance(at: number) { clock = at; } };
}
test("one exact request and its response plus confirmation produce correlation, never applied status or a receipt ID", () => {
  const f = fixture(); f.observer.request(f.request); f.advance(1100); f.observer.response(f.response); f.advance(1200); f.observer.confirmation(f.confirmation);
  const result = f.observer.close();
  assert.equal(result.status, "transport_correlated"); assert.equal(result.request_count, 1);
  assert.equal(result.request_observed_at, 1000); assert.equal(result.response_observed_at, 1100); assert.equal(result.confirmation_observed_at, 1200);
  assert.equal(result.application_submitted, false); assert.equal(result.automatic_retry, false); assert.equal(result.candidate_confirmation_required, true);
  assert.equal(result.source_bindings.package_digest, f.binding.package_digest);
  assert.equal(result.source_bindings.request_body_digest, f.binding.request_body_digest);
  assert.equal("receipt_id" in result, false);
});
test("confirmation URL/content alone, parent messages and unrelated responses establish nothing", () => {
  const f = fixture(); f.observer.confirmation(f.confirmation);
  f.observer.response({ ...f.response, request_id: crypto.randomUUID() });
  f.observer.request({ ...f.request, url: "https://job-boards.greenhouse.io/telemetry" });
  f.observer.request({ ...f.request, method: "GET" });
  assert.equal(f.observer.close().status, "not_observed");
});
test("response must belong to the exact transport request, not a concurrent POST or success page GET", () => {
  const f = fixture(); f.observer.request(f.request);
  f.observer.response({ ...f.response, request_id: crypto.randomUUID() }); f.observer.confirmation(f.confirmation);
  const result = f.observer.close(); assert.equal(result.status, "uncertain"); assert.equal(result.response_status, null);
});
for (const change of [{ body_digest: "f".repeat(64) }, { redirected: true }, { main_frame: false }, { id: "page-supplied-id" }]) test(`unreviewed write is uncertain, not safe to retry: ${JSON.stringify(change)}`, () => {
  const f = fixture(); f.observer.request({ ...f.request, ...change }); f.observer.response(f.response); f.observer.confirmation(f.confirmation);
  const result = f.observer.close(); assert.equal(result.status, "uncertain"); assert.equal(result.request_count, 1); assert.equal(result.automatic_retry, false);
});
for (const status of [201, 400, 401, 403, 409, 429, 500, 302]) test(`HTTP ${status} does not by itself establish submission or retry safety`, () => {
  const f = fixture(); f.observer.request(f.request); f.observer.response({ ...f.response, status });
  assert.equal(f.observer.close().status, "uncertain");
});
test("repeated writes remain uncertain even after initially correlated success", () => {
  const f = fixture(); f.observer.request(f.request); f.observer.response(f.response); f.observer.confirmation(f.confirmation);
  f.observer.request({ ...f.request, id: crypto.randomUUID() });
  assert.equal(f.observer.close().status, "uncertain"); assert.equal(f.observer.summary().request_count, 2);
});
for (const change of [{ url: "https://job-boards.greenhouse.io/other/confirmation" }, { content_digest: "f".repeat(64) }, { main_frame: false }]) test(`confirmation must exactly match reviewed evidence: ${JSON.stringify(change)}`, () => {
  const f = fixture(); f.observer.request(f.request); f.observer.response(f.response); f.observer.confirmation({ ...f.confirmation, ...change });
  assert.equal(f.observer.close().status, "uncertain");
});
test("response loss, disconnect and window expiry cannot become a retryable failure or late success", () => {
  for (const failure of ["interrupted", "expired", "backwards"] as const) {
    const f = fixture(); f.observer.request(f.request);
    if (failure === "interrupted") f.observer.interrupted(); else f.advance(failure === "expired" ? 2000 : 999);
    f.observer.response(f.response); f.observer.confirmation(f.confirmation);
    assert.equal(f.observer.close().status, "uncertain");
  }
});
test("write arriving after expiry is still counted as potentially sent", () => {
  const f = fixture(); f.advance(2000); f.observer.request(f.request);
  assert.equal(f.observer.close().status, "uncertain"); assert.equal(f.observer.summary().request_count, 1);
});
test("bindings and returned summaries cannot be mutated to upgrade later events", () => {
  const f = fixture(); f.binding.request_body_digest = "f".repeat(64);
  const summary = f.observer.summary(); summary.status = "transport_correlated";
  f.observer.request(f.request); f.observer.response(f.response); f.observer.confirmation(f.confirmation);
  assert.equal(f.observer.close().status, "transport_correlated");
});
test("binding rejects unknown fields, cross-origin/query-bearing endpoints and invalid windows", () => {
  const f = fixture();
  for (const change of [{ expires_at: 1000 }, { armed_at: 1001 }, { expires_at: 2000000 }, { submit_url: "https://untrusted.example/submit" }, { confirmation_url: f.binding.confirmation_url + "?token=secret" }, { submit_url: destination }, { submit_url: f.binding.confirmation_url }, { request_body_digest: "invalid" }, { execute: true }]) {
    assert.throws(() => new ApplicationAttemptObserver({ ...f.binding, ...change }, () => 1000));
  }
});
