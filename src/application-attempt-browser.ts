import type { Page, Request as BrowserRequest } from "@cloudflare/playwright";
import { ApplicationAttemptObserver, type AttemptObservationBinding } from "./application-attempt-observer.ts";

// Isolated-world hashing avoids page-mutated built-ins and never returns confirmation text.
const confirmationSource = String.raw`async function() {
  const body = document.body.cloneNode(true);
  body.querySelectorAll('input,textarea,select,[contenteditable],script,style,svg').forEach(e => e.remove());
  const text = (body.textContent || '').replace(/\s+/g, ' ').trim();
  if (!text || text.length > 100000) throw Error('Confirmation content unavailable');
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, '0')).join('');
}`;

/** Passive, pre-action observer only. Does not fill, upload, click, fetch, continue routes,
 * or enable employer networking. Fresh owned page/lifetime and permission checks remain caller duties.
 */
export function observeApplicationAttempt(page: Page, binding: AttemptObservationBinding, now: () => number = Date.now) {
  binding = structuredClone(binding);
  const observer = new ApplicationAttemptObserver(binding, now);
  const ids = new WeakMap<BrowserRequest, string>();
  let tail: Promise<void> = Promise.resolve(), closed = false, pending = 0;
  const enqueue = (action: () => Promise<void>) => {
    if (closed) return;
    if (pending >= 100) { observer.interrupted(); return; }
    pending++;
    tail = tail.then(action).catch(() => { observer.interrupted(); }).finally(() => { pending--; });
  };
  const onRequest = (request: BrowserRequest) => {
    if (request.url() !== binding.submit_url || request.method() !== "POST") return;
    enqueue(async () => {
      const id = crypto.randomUUID(); ids.set(request, id);
      let bytes: ReturnType<BrowserRequest["postDataBuffer"]> = null;
      try { bytes = request.postDataBuffer(); } catch { /* A matching unreadable write is still a potentially sent attempt. */ }
      let mainFrame = false; try { mainFrame = request.frame() === page.mainFrame(); } catch { /* Never accept a worker as the applicant page. */ }
      // Bound processing; no raw payload is retained or returned. Hash exact bytes, not reserialized JSON.
      let bodyDigest = "";
      if (bytes && bytes.byteLength <= 100000) {
        const rawDigest = await crypto.subtle.digest("SHA-256", Uint8Array.from(bytes));
        bodyDigest = Array.from(new Uint8Array(rawDigest), b => b.toString(16).padStart(2, "0")).join("");
      }
      observer.request({ id, url: request.url(), method: request.method(), body_digest: bodyDigest, main_frame: mainFrame, redirected: Boolean(request.redirectedFrom()) });
    });
  };
  const onResponse = (response: import("@cloudflare/playwright").Response) => {
    if (response.request().url() !== binding.submit_url || response.request().method() !== "POST") return;
    enqueue(async () => {
      const request = response.request(), id = ids.get(request);
      if (id) observer.response({ request_id: id, url: response.url(), status: response.status(), redirected: Boolean(response.headers()["location"]) });
    });
  };
  const onFailed = (request: BrowserRequest) => {
    if (request.url() === binding.submit_url && request.method() === "POST") enqueue(async () => { if (ids.has(request)) observer.interrupted(); });
  };
  const onClosed = () => enqueue(async () => { observer.interrupted(); });
  const browser = page.context().browser();
  page.on("request", onRequest); page.on("response", onResponse); page.on("requestfailed", onFailed); page.on("close", onClosed); page.on("crash", onClosed);
  page.context().on("close", onClosed); browser?.on("disconnected", onClosed);
  return {
    async inspectConfirmation() {
      enqueue(async () => {
        if (page.url() !== binding.confirmation_url) { observer.interrupted(); return; }
        const cdp = await page.context().newCDPSession(page);
        try {
          const { frameTree } = await cdp.send("Page.getFrameTree");
          if (frameTree.frame.url !== binding.confirmation_url) throw Error();
          const { executionContextId } = await cdp.send("Page.createIsolatedWorld", { frameId: frameTree.frame.id, worldName: `receipt-${crypto.randomUUID()}`, grantUniveralAccess: false });
          const result = await cdp.send("Runtime.callFunctionOn", { executionContextId, functionDeclaration: confirmationSource, awaitPromise: true, returnByValue: true, userGesture: false });
          if (result.exceptionDetails || result.result.type !== "string" || page.url() !== binding.confirmation_url) throw Error();
          observer.confirmation({ url: page.url(), content_digest: String(result.result.value), main_frame: true });
        } finally { await cdp.detach(); }
      });
      await tail; return observer.summary();
    },
    async close() {
      closed = true;
      page.off("request", onRequest); page.off("response", onResponse); page.off("requestfailed", onFailed); page.off("close", onClosed); page.off("crash", onClosed);
      page.context().off("close", onClosed); browser?.off("disconnected", onClosed);
      await tail; return observer.close();
    },
  };
}
