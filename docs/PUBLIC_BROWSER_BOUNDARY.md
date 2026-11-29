# Public browser boundary and exact control compilation

## Native HTTP denied; trusted anonymous reads only

Rendered Greenhouse inspection launches Browser Run with `guardrails.allowedDomains: []`, not employer/CDN native access. In a separate fresh context **without route interception**, it first attempts a GET of the owned fictional ATS page. It proceeds only if the response is HTTP 403 with `cf-mitigated: guardrails` and `cf-brapi-guardrails-reason: not-in-allowlist`. A local abort, CAPTCHA, normal HTTP 403 or transport exception does not count as proof.

The actual requisition and static assets then load through `src/employer-public-proxy.ts`: Playwright fulfills intercepted browser requests from bounded server-side HTTPS fetches. The browser retains the exact real page/resource URLs; no HTML/script rewriting or fake employer origin is introduced. The server permits only the exact saved hosted document and existing hashed query-free Greenhouse CDN script/style allowlist. No browser cookies, headers, credentials, bodies or applicant data are accepted or forwarded. Fetch is anonymous GET-only with manual redirects; changed endpoints, redirects, wrong content types, non-UTF8 text and oversized streams stop.

Each read has a 15-second timeout and 2 MiB decoded-text bound, with serialized reads and an 8 MiB total bound. The existing 100 browser-request cap and 45-second browser deadline remain. Reconstructed responses preserve rendering/security/CORS headers but strip cookies, redirect targets, compressed encodings and lengths. Unsupported active resources and writes are still blocked and reported, not silently allowed for convenience.

This eliminates native HTTP/HTTPS fallback when page-local routing disappears: Browser Run's session guardrails are latched for the session lifetime. The trusted proxy stops with the controller; it is not a public open proxy and cannot accept arbitrary application payloads. This boundary is currently **anonymous inspection only**, not an authenticated/personal-data forwarder. The network policy is included in the rendered fingerprint and the platform denial witness is separately exposed. Reports without a verified witness remain interventions.

Important limits: the verified boundary is **native HTTP/HTTPS**, not all possible browser transports. Socket routing during inspection is blocked locally; persistent socket/other-channel enforcement and reconnect behavior still need explicit evidence before real applicant entry. [Browser Run outbound Workers](https://developers.cloudflare.com/browser-run/features/outbound-workers/) route selected **HTTP**, not native HTTPS, so they are not silently treated as an HTTPS enforcement solution. [Session guardrails](https://developers.cloudflare.com/browser-run/features/guardrails/) are the independently enforced deny layer here.

## Exact preparation-to-control compiler

`src/employer-control-plan.ts` compiles an owned, current, already-approved **preparation package** to rendered controls. `executor/render` may receive an optional `package_id`; the website verifies owner, job, status and expiry, and the private service verifies current job/profile revisions and exact destination. A final status/digest check prevents returning a mapping for a package invalidated, cancelled, deleted or expired during the render. The private command carries IDs, not answer/document bodies; package contents never enter the browser context or public proxy.

The compiler verifies the package digest, metadata identity, rendered form/network fingerprint, exact question decision coverage and document hashes. A chosen provider alternative must identify exactly one matching, available control with stable ID, compatible type, labels and requiredness. Unknown patterns, too-short maximum lengths, changed upload formats, ambiguous bindings and renamed/disabled controls are stops. Exact answers and documents are never truncated or rewritten. The returned mapping contains IDs and payload hashes, **not answer/document contents**.

Explicit ordinary Website/LinkedIn URL decisions and optional blank choices need not be asked again merely because the public API calls custom questions "candidate" questions. Sensitive/legal questions, deferred decisions, extra controls and other structural/network interventions remain unresolved. In particular, a country combobox and an anonymous country/phone widget input are not answered from a telephone number or résumé, silently ignored, or assumed to be separate questions. Provider-specific widget handling is still required.

No new approval checkbox or grant is introduced by compilation. The plan is ephemeral and has `approval_scope: preparation-control-mapping-only`, `execution_enabled: false`, and `applicant_data_entered: false`. It is **not** permission to disclose, fill, upload, attest or submit, and it cannot authorize the existing executor. A real runner still needs separately permitted disclosure/execution authority, safe candidate takeover/resume, the actual submission adapter and independent employer receipt/response evidence.

## Validation

- `test/employer-public-proxy.test.ts`: exact allowlist, anonymous GET headers, no cookies/body, content/redirect/encoding/size bounds and platform-specific denial proof.
- `test/employer-control-plan.test.ts`: exact payload bindings, content-free output, country/anonymous controls, retained interventions, stale/tampered hashes, decision coverage, constraints/ambiguity and inert rendering.
- `npm run test:rendered`: real Chromium with a mocked trusted fetch; asserts **zero native request fallback**, page-script isolation, write/GET/socket/popup denial and no field-value collection. This alone does not prove Cloudflare's guardrails.
- The existing package ownership tests also deny another owner's or a cancelled package before any private-service call. The regular protocol/runtime suite still exercises session/CSRF boundaries.

An explicitly scoped six-unit deployed fixture tests exact fictional package approval, a second metadata inspection after approval refresh, the platform-native denial witness, actual public rendering through the anonymous proxy, exact stored-package control compilation and synchronous profile-change invalidation. It sends fictional contact/document bytes only to the owned workspace, never into employer fields or requests:

```sh
WORKSPACE_ORIGIN=https://william.biggers.family \
GREENHOUSE_JOB_URL='<exact public hosted requisition URL>' \
CHECK_RENDERED_PACKAGE_FIXTURE=1 npm run check:greenhouse:deployed
```

This requires **six remaining shared budget units**. Do not widen the ten-unit limit or directly acquire browsers to bypass it. A failed result is not automatically retried. `CAPTURE_PUBLIC_FORM=1` optionally saves only the public metadata/structural report to ignored test results; there are no form values or credentials in that report.
