# Public browser boundary and exact control compilation

## Native HTTP denied; trusted anonymous reads only

Rendered Greenhouse inspection launches Browser Run with `guardrails.allowedDomains: []`, not employer/CDN native access. In a separate fresh context **without route interception**, it first attempts a GET of the owned fictional ATS page. It proceeds only if the response is HTTP 403 with `cf-mitigated: guardrails` and `cf-brapi-guardrails-reason: not-in-allowlist`. A local abort, CAPTCHA, normal HTTP 403 or transport exception does not count as proof.

The actual requisition and static assets then load through `src/employer-public-proxy.ts`: Playwright fulfills intercepted browser requests from bounded server-side HTTPS fetches. The browser retains the exact real page/resource URLs; no HTML/script rewriting or fake employer origin is introduced. The server permits only the exact saved hosted document and existing hashed query-free Greenhouse CDN script/style allowlist. No browser cookies, headers, credentials, bodies or applicant data are accepted or forwarded. Fetch is anonymous GET-only with manual redirects; changed endpoints, redirects, wrong content types, non-UTF8 text and oversized streams stop.

Each read has a 15-second timeout and 2 MiB decoded-text bound, with serialized reads and an 8 MiB total bound. The existing 100 browser-request cap and 45-second browser deadline remain. Reconstructed responses preserve rendering/security/CORS headers but strip cookies, redirect targets, compressed encodings and lengths. Unsupported active resources and writes are still blocked and reported, not silently allowed for convenience.

This eliminates native HTTP/HTTPS fallback when page-local routing disappears: Browser Run's session guardrails are latched for the session lifetime. The trusted proxy stops with the controller; it is not a public open proxy and cannot accept arbitrary application payloads. This boundary is currently **anonymous inspection only**, not an authenticated/personal-data forwarder. The network policy is included in the rendered fingerprint and the platform denial witness is separately exposed. Reports without a verified witness remain interventions.

Important limits: the verified boundary is **native HTTP/HTTPS**, not all possible browser transports. Socket routing during inspection is blocked locally; persistent socket/other-channel enforcement and reconnect behavior still need explicit evidence before real applicant entry. [Browser Run outbound Workers](https://developers.cloudflare.com/browser-run/features/outbound-workers/) route selected **HTTP**, not native HTTPS, so they are not silently treated as an HTTPS enforcement solution. [Session guardrails](https://developers.cloudflare.com/browser-run/features/guardrails/) are the independently enforced deny layer here.

The CDN allowlist during anonymous loading constrains hostname/path syntax, not an immutable approved asset set or actual content hashes. Before any applicant entry, a future runner must freeze exact allowed URLs/content bindings and deny additional asset-path requests: an arbitrary new filename could otherwise encode a field value. A hashed-looking filename is not cryptographic integrity proof. Do not reuse this anonymous-loader policy as personal-data forwarding authority.

### Local implementation: frozen content snapshot (not deployed)

`src/employer-resource-snapshot.ts` now records exact public response bodies and security/rendering headers in an ephemeral bounded snapshot. It permanently seals before replay, and returns a manifest containing exact URLs, resource types, status, headers, UTF-8 byte counts and SHA-256 body hashes. Ordering is canonical. A changed response at the same URL poisons the snapshot; missing documents, non-200 resources, count/byte excess and type mismatches stop it. Caller mutations of captured responses, manifests or replay results cannot mutate the stored snapshot.

Replay accepts an exact destination and manifest digest and serves **cached bytes only**. It has no fetch callback or network fallback. New hashed-looking filenames, query/fragment changes, different resource roles and non-GET methods are denied. Inspection now closes its page and drains pending proxy reads before sealing; its observation includes `resource_snapshot_digest`, and the rendered/control-plan fingerprints bind that digest. Existing reports lacking it are not retrospectively given a content binding.

The retained bytes are not returned through the inspection API, persisted, exported or logged. A future runner must explicitly manage their owned lifetime and exact approval binding; a digest alone cannot reconstruct a replay session. This change does **not** wire replay into a production applicant-entry path, prove durable socket/other-channel enforcement, sandbox scripts, or grant disclosure/submission permission. Anonymous initial collection still uses the broader public allowlist. No employer writes or cloud checks were used to test this component.

Local tests cover changed content under unchanged filenames, exact request rejection, mutation isolation, duplicate handling, poisoned snapshots and resource limits. Real local Chromium additionally runs a fictional input listener that attempts to leak a value through a new allowlisted-looking CDN path: frozen replay aborts it with zero native/fetch fallback. Content-digest changes invalidate rendered and preparation-control fingerprints. This local evidence does not upgrade the earlier deployed verification below.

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

## Deployed verification — November 29, 2026

- Runtime `35b4662` plus fixed-stage diagnostics `bfd5b61`: workspace `59b248bc-09a1-4cfe-a669-b543ad03783a`, private executor `0168c053-8f52-412b-b292-5b471a1d966e`. No schema migration, real-data forwarding route or approval-scope expansion was introduced.
- Passed typechecks, 147 Node tests, 17 Python tests, both dry-run bundles, intercepted Chromium security/package/takeover UI checks, actual workerd takeover persistence tests with the browser mocked, and the isolated full workerd/OAuth/MCP suite.
- All 20 deployed browser/OAuth/MCP regression groups passed at `2026-11-29T20:07:30.932Z`, including existing token/CSRF, privacy, recovery and deletion checks. These fictional protocol tests do not consume cloud-browser budget or establish employer outcomes.
- The actual six-unit deployed fixture passed at `2026-11-29T20:04:45.323Z`: candidate-owned fictional approval in D1, fresh metadata and rendered page, a **platform-specific native HTTP denial response in a context without routing**, anonymous proxied HTML plus seven allowed assets, five exact stored-package/control bindings, and synchronous profile-change invalidation. No applicant values/documents were entered in or forwarded to the employer browser/site.
- Rendered fingerprint `64bebd7aa8ef4d7a64879a50e1304d7c4c6a32162baf80ed3571f6556f053081`; control-plan digest `ea10eec6afbea3ad68fe033d9fbdba8224443665db446634c947a18d63d9f721`. Ten rendered controls still differ from eight API groups. The country combobox and anonymous country/phone control, the script-managed form and two blocked active resources remain unresolved interventions. This is **not execution readiness**.
- The temporary account was deleted. Read-only metadata checks found zero render/takeover fixture accounts, packages/document links, executor intents/attempts and browser leases. Today's budget increased from four to **ten**, unchanged cap. No additional inspection/browser retry is permitted today.
- Deployed JavaScript matches the build (SHA-256 `eada35fcc1e817bc626e6348f41c040cdf7912957f40e212d397be4b1fed9e1a`); portfolio/workspace public smoke checks passed. GitHub check-run `141476001673` was unable to start due to account billing, not a hosted-CI pass.
- The separate actual fictional takeover check also passed connected-viewer cancellation on November 29 (`TAKEOVER.md`). Neither check proves real-employer takeover/resume, permitted applicant disclosure, final submission, receipt capture, suitable-role/material validation or actual hiring outcomes. Real employer submissions and receipts remain zero.
