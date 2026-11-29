# Candidate takeover controller — fictional transport only

This is execution infrastructure, **not a production employer takeover or an application submission capability**. `CandidateTakeover` is a private SQLite-backed Durable Object per workspace owner, invoked through the existing private executor service. The only start operation opens a built-in fictional practice page in `about:blank`. No employer URL, candidate profile, ordinary package, document, authentication secret or screening answer is accepted. Browser guardrails deny all HTTP/HTTPS hosts; context routing denies network and sockets. Recording, JavaScript, service workers, downloads and permissions are disabled.

## Ownership and authorization

- Website route: `POST executor/takeover`. A passkey browser session and same-origin check are required. `start_fixture` and `view` each require explicit fictional-scope confirmation. Extra fields/destinations are rejected. There is no MCP takeover tool and no general run/resume operation.
- The website supplies the authenticated owner ID and current epoch to the private service, never values from applicant data. The Durable Object name must equal that owner. Status/view/end check the active generation and original epoch; a different account, epoch or generation cannot obtain its capability.
- Each start claims persistent state **before** external I/O. It reserves one unit from the unchanged global ten-unit metadata/browser budget and one of two shared browser leases. Simultaneous starts do not acquire duplicate browsers. Ambiguous start outcomes require status reconciliation, not an automatic retry.
- Browser/session identity is persisted immediately after acquisition, before page setup and before any Live View URL is minted. Browser transport is reconnectable from stored identity following a runtime restart. No control URL is stored in SQLite, D1, audit events, exports or MCP results.

## Capability release and closure

- `Cloudflare.handoff` marks a structured pause. Only an explicit website `view` request mints a tab-scoped Live View capability, limited to 60 seconds for new connections and never beyond the original two-minute authorization deadline. Browser Run requires this 60-second minimum; issuance is denied when less than 60 authorized seconds remain rather than extending the deadline. Ownership/state/expiry are rechecked **after** asynchronous minting. Unexpected control origins are rejected. The browser-only link uses `noopener noreferrer` and no-referrer; it must never be shared, saved, logged, traced or screenshotted.
- Token expiry only limits new connections. It does not revoke an established viewer. The controller therefore closes the browser on cancellation, end, revocation or expiry. Successful end means **close**, never resume, legal clearance, execution approval, submission or employer confirmation.
- Durable alarms recheck owner epoch, account existence, pause and operator disable state at ten-second intervals and at the deadline. Pause, connection revocation and workspace deletion also request immediate best-effort closure through the private service. Alarm delivery/transport availability are not real-time guarantees. Errors preserve a future cleanup alarm rather than relying only on the platform's finite automatic retries.
- Closing state revokes new link issuance before external work. Close failures preserve session identity and return `closing`, not `closed`; alarms retry. A reconnect failure is not proof of closure: the driver confirms absence from active Browser Run sessions before releasing a lease. Completed cleanup deletes the per-owner state and alarm. An older concurrent close cannot erase a newer generation.
- Takeover leases are not expired/reaped simply because authorization expired: connected viewers may still exist until closure is confirmed. The Durable Object owns lease deletion. A pre-identity abandoned start, which could never issue a capability, can clear its claim after the startup/idle grace period. An outage may temporarily retain a lease and block further acquisitions; never resolve this by blindly deleting active lease rows.
- The UI keeps diagnostics lazy, clears displayed links on end/check/expiry or when its details close, and exposes no resume action. A controller does not depend on UI polling to perform cleanup.

## Tests and deployment

`test/takeover-controller.test.ts` tests state/race/ownership/expiry/cleanup behavior with mocked dependencies. `npm run test:takeover` uses actual workerd RPC, SQLite and D1 with only the browser transport mocked; it restarts the whole runtime to prove persistent recovery and verifies owner isolation, expiry, epoch revocation, state erasure and lease cleanup. Test-only subclass/debug methods exist only in the isolated generated test Worker, not the deployed class. The regular browser suite checks token/CSRF boundaries and extra destination/payload rejection without consuming cloud-browser budget.

The additive Durable Object migration is `v1-takeovers` in the executor Wrangler configuration. No D1 migration or existing ordinary-package approval change is required. Deploy the executor before the workspace. This migration creates a new SQLite namespace; do not remove the class/migration or revert resource state when rolling back unrelated Worker code.

Optional actual Cloudflare transport check:

```sh
WORKSPACE_ORIGIN=https://william.biggers.family \
CHECK_FICTIONAL_TAKEOVER=1 npm run check:takeover:deployed
```

This uses one browser unit, a disposable fictional account and the built-in network-denied practice page. It keeps the capability only in memory, attempts an actual viewer socket connection, cancels the generation, verifies established-viewer closure, stale-generation denial and export exclusion, then deletes the fixture account. It saves only non-secret verification booleans. Do not enable traces/screenshots or print bearer-bearing errors. A failed transport check is not a reason to bypass the daily quota.

Official references: [Browser Run structured handoff](https://developers.cloudflare.com/browser-run/features/human-in-the-loop/), [Live View](https://developers.cloudflare.com/browser-run/features/live-view/), [Durable Object alarms](https://developers.cloudflare.com/durable-objects/api/alarms/), [DO rules/concurrency](https://developers.cloudflare.com/durable-objects/best-practices/rules-of-durable-objects/). Installed runtime/library types remain authoritative for API signatures.

## Still required for employer use

### Verification status — 2026-11-25

- Initial runtime `f0e8d32` was deployed with the additive `v1-takeovers` namespace. The actual Cloudflare check successfully created and paused a fictional browser, but failed at `view` before a viewer connection was established. It is **not a passed takeover/revocation check**.
- Subsequent documentation retrieval found the provider's **60,000 ms minimum** for `expiresInMs`, which the installed numeric types do not express. The original code requested 30,000 ms. This invalid request was corrected; the exact remote failure was not logged, so do not claim its root cause has been conclusively isolated. A separate harness assumption was corrected: the documented viewer socket host is `live.browser.run`, not the account API host.
- Corrections `d0065a9` and `e6b39f3` are deployed: workspace version `ac90fdcd-3146-4463-af73-816b5ad851fe`, private executor version `59cfba74-0a4d-4283-8edd-47b824cfcd2f`. The last correction retains the cached controller connection if startup cleanup fails, so a subsequent close attempt does not unnecessarily lose its existing transport.
- Correction tests enforce the minimum without extending the original deadline, including delayed minting. Error reporting now uses fixed transport-stage diagnostics and suppresses raw URL-bearing SDK/parser errors.
- Passed 130 Node tests (18 controller tests), 17 Python tests, typechecks, both bundles, Chromium package/rendered/UI checks, actual workerd RPC/SQLite restart tests with a mocked browser, and the isolated full browser/OAuth/MCP regression suite. The expanded boundary probes respect the production rate limiter by moving an existing cooldown earlier; no limit was raised or disabled.
- All 20 deployed browser/OAuth/MCP regression groups passed after the corrections, including takeover token/CSRF and extra-payload denial. They do not start real cloud browsers or prove the failed Live View transport check now passes. The deployed application asset matches the build (SHA-256 `5daad2c89be301e1b00c554a035370088c22238c48a75c5d3f4b7454b119f78b`). Final metadata cleanup also confirmed zero protocol/render/takeover fixture accounts, executor intents/attempts, browser leases, packages and package-document links.
- Cleanup metadata after the failed cloud check found zero takeover fixture accounts, browser leases, executor attempts and exact packages. The shared daily budget is **10/10**. No retry or direct browser acquisition may bypass it. A fresh-budget real transport test must still establish control-link issuance, an actual connected viewer and closure of that established viewer on revocation.
- GitHub check-run `139500488807` could not start because of the account billing lock. Local/runtime verification does not establish hosted CI. Draft PR #3 and issue #2 remain open.
- No employer was contacted, no candidate data supplied, no application submitted and no real receipt captured. These remain infrastructure tests, not evidence of achieving the six-part application-agent objective.

The fictional transport proves none of the following: permitted real-employer disclosure, approved ordinary-package/rendered-form binding, browser-level egress enforcement across eviction/reconnect, safe handling of legal/sensitive questions in an employer form, verified session resumption, an autonomous final-action grant, receipt capture or real outcomes. Context routing is not a durable security boundary after controller eviction or a disconnected driver; employer execution needs an independently enforced egress policy and exact grants. Never silently substitute ordinary preparation approval for these missing permissions. Existing governing instructions still reserve final submission to the candidate.

### Actual transport verification — 2026-11-29

The corrected deployed fixture passed at `2026-11-29T18:32:51.377Z`: a real Cloudflare structured handoff paused, a minted tab capability established an actual viewer WebSocket and answered a read-only CDP request, and cancellation closed that already-established connection. The cancelled generation could not mint another link; status was erased and the private export contained neither control URLs nor session identity. The temporary account was deleted. No bearer URL, network trace or screenshot was saved; ignored `test-results/takeover-deployed.json` contains non-secret verification facts only.

This closes the previously unverified **fictional connected-viewer revocation** check, not real-employer takeover, authentication handling, safe resume, applicant disclosure or submission. No candidate information or employer page was involved.
