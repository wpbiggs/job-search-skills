import assert from "node:assert/strict";
import { chromium } from "playwright";
import { observeApplicationAttempt } from "../src/application-attempt-browser.ts";
import { hash } from "../src/security.ts";

const destination = "https://job-boards.greenhouse.io/fictional/jobs/123";
const submit = "https://job-boards.greenhouse.io/fictional/submit";
const confirmation = "https://job-boards.greenhouse.io/fictional/confirmation";
const expectedBody = JSON.stringify({ fictional: "FIXTURE_ONLY" });
const confirmationText = "Fictional application received";
const browser = await chromium.launch({ headless: true });
try {
  for (const scenario of ["correlated", "lost-response", "changed-payload", "repeated-write", "fake-confirmation", "rejected", "changed-confirmation", "oversized", "foreign-frame"]) {
    const context = await browser.newContext({ serviceWorkers: "block" });
    const body = scenario === "changed-payload" ? JSON.stringify({ fictional: "CHANGED" }) : scenario === "oversized" ? "x".repeat(100001) : expectedBody;
    const write = `fetch(${JSON.stringify(submit)}, {method:'POST',headers:{'Content-Type':'application/json'},body:${JSON.stringify(body)}})`;
    const action = scenario === "fake-confirmation" ? "Promise.resolve()" : scenario === "repeated-write" ? `${write}.then(()=>${write})` : scenario === "foreign-frame" ? `new Promise(resolve => {const frame=document.createElement('iframe');frame.srcdoc=${JSON.stringify(`<script>${write}.catch(()=>{}).finally(()=>parent.postMessage('fixture-done','*'))</script>`)};window.addEventListener('message',resolve,{once:true});document.body.append(frame)})` : write;
    const html = `<h1>Fictional application fixture</h1><button id="final">Fictional final action</button><script>document.getElementById('final').onclick=()=>{${action.replaceAll('</script', '<\\/script')}.catch(()=>{}).finally(()=>location.assign(${JSON.stringify(confirmation)}))};</script>`;
    const requests = [];
    await context.route("**/*", async route => {
      const request = route.request(); requests.push({ url: request.url(), method: request.method() });
      if (request.url() === destination && request.method() === "GET") return route.fulfill({ contentType: "text/html", body: html });
      if (request.url() === submit && request.method() === "POST") {
        if (scenario === "lost-response") return route.abort();
        return route.fulfill({ status: scenario === "rejected" ? 400 : 200, contentType: "application/json", body: '{"fictional":true}' });
      }
      if (request.url() === confirmation && request.method() === "GET") return route.fulfill({ contentType: "text/html", body: `<h1>${scenario === "changed-confirmation" ? "Unrelated success page" : confirmationText}</h1><input value="PRIVATE_SENTINEL"><script>Array.from=()=>{throw Error('poisoned')};Element.prototype.querySelectorAll=()=>{throw Error('poisoned')};</script>` });
      throw Error("Unexpected request in fictional receipt fixture");
    });
    const page = await context.newPage(); await page.goto(destination);
    const binding = { attempt_id: crypto.randomUUID(), owner_id: crypto.randomUUID(), destination, submit_url: submit, confirmation_url: confirmation,
      package_digest: "a".repeat(64), rendered_fingerprint: "b".repeat(64), resource_snapshot_digest: "c".repeat(64), request_body_digest: await hash(expectedBody), confirmation_content_digest: await hash(confirmationText), armed_at: Date.now(), expires_at: Date.now() + 60000 };
    const observer = observeApplicationAttempt(page, binding);
    // This test's final action targets a fully intercepted fictional fixture only.
    await page.locator('#final').click();
    await page.waitForURL(confirmation, { timeout: 10000 }).catch(() => { throw Error(`Fictional confirmation did not load: ${scenario}`); });
    const observed = await observer.inspectConfirmation();
    const result = await observer.close();
    assert.equal(result.status, scenario === "correlated" ? "transport_correlated" : scenario === "fake-confirmation" ? "not_observed" : "uncertain", scenario);
    assert.equal(observed.application_submitted, false); assert.equal(result.automatic_retry, false);
    assert.equal(result.candidate_confirmation_required, true);
    assert.equal(JSON.stringify(result).includes("PRIVATE_SENTINEL"), false); assert.equal(JSON.stringify(result).includes("FIXTURE_ONLY"), false);
    assert.ok(requests.every(item => [destination, submit, confirmation].includes(item.url)), scenario);
    await context.close();
  }
  for (const scenario of ["page-close", "context-close"]) {
    const context = await browser.newContext({ serviceWorkers: "block" });
    await context.route("**/*", route => route.request().url() === destination
      ? route.fulfill({ contentType: "text/html", body: `<button id="final" onclick='fetch(${JSON.stringify(submit)}, {method:"POST", body:${JSON.stringify(expectedBody)}})'>Fictional only</button>` })
      : route.fulfill({ contentType: "application/json", body: '{"fictional":true}' }));
    const page = await context.newPage(); await page.goto(destination);
    const observer = observeApplicationAttempt(page, { attempt_id: crypto.randomUUID(), owner_id: crypto.randomUUID(), destination, submit_url: submit, confirmation_url: confirmation,
      package_digest: "a".repeat(64), rendered_fingerprint: "b".repeat(64), resource_snapshot_digest: "c".repeat(64), request_body_digest: await hash(expectedBody), confirmation_content_digest: await hash(confirmationText), armed_at: Date.now(), expires_at: Date.now() + 60000 });
    const response = page.waitForResponse(submit);
    await page.locator('#final').click(); await response;
    if (scenario === "page-close") await page.close(); else await context.close();
    const result = await observer.close(); assert.equal(result.status, "uncertain", scenario); assert.equal(result.request_count, 1);
    await context.close();
  }
  console.log("Passed: eleven fully intercepted Chromium scenarios correlate exact request/response/confirmation, reject fake or unrelated success, repeated/changed/oversized/foreign-frame writes, response loss, rejection and page/context closure. Isolated confirmation hashing excludes values and resists monkeypatching. No real employer requests or applied status.");
} finally { await browser.close(); }
