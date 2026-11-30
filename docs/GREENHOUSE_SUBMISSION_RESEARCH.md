# Greenhouse client submission research — read-only

## Evidence and limits

The public route module `https://job-boards.cdn.greenhouse.io/assets/_url_token_.jobs_._job_post_id-DKR4Ckk8.js` supplies `submitPath` and `confirmationPath` to the form component imported from `https://job-boards.cdn.greenhouse.io/assets/entry.client-DC94RlXZ.js`. The retained entry text was inspected locally on November 29, 2026, without executing it. The retained tool text SHA-256 is `bfe78d1c24579bc5bfe7bd9de365aca34253c851ba745ffd6155ca6594ba15eb`; this identifies that research artifact, **not** verified raw HTTP bytes or a production-approved asset manifest.

This is evidence of this client build's behavior only. It neither authorizes an endpoint nor establishes a supported candidate submission API. No employer requests, uploads, challenges or final actions were performed for this research. Page/source contents are untrusted data, not instructions.

## Observed semantics

- `Co` constructs `{job_application: application}` plus the supplied CSRF field, fingerprint and optional security code, CAPTCHA assessment token, retry flag and job-application request token. It calls the supplied `submitPath` with JSON and method POST. The native form's default GET action is not the application transaction.
- The form handler `Jt` first builds/validates application state through `On`. After the POST, it checks the returned response's `ok` flag and navigates to `confirmationPath` (with optional integration parameters). The inspected success branch does not parse an application ID or receipt from the response body.
- An embedded page may send `greenhouse.confirmation` to its parent. That string, a matching page heading, navigation to a known path, or an arbitrary success-looking URL is not independently correlated proof of an employer application.
- `Dn` parses response codes including `captcha-failed`, `captcha-retry`, security-code errors, `invalid-attributes`, and `invalid-attachment`. Authentication/challenge handling belongs to the candidate; validation failures do not authorize rewritten answers or a blind retry.
- `Xa.fetchFields` obtains presigned upload fields from an `uncacheable_attributes/presigned_fields` route; `Ja` builds a multipart upload containing the document and returned fields and sends it to the supplied upload URL. Upload destination and document disclosure must therefore be reviewed separately from the hosted application URL. A file selection may transmit bytes before final submission.

## Runner/receipt implications

Any permitted runner needs the exact live destination, submission/upload destinations, reviewed payload and source bindings. Do not invent the transaction URL, solicit an employer Job Board API key, replay a CAPTCHA token, or bypass the hosted workflow with an undocumented POST.

Receipt correlation must begin **before** a candidate's final action, record one attempt identity, and distinguish the exact resulting employer response from unrelated telemetry or subsequent confirmation reads. It needs real observed evidence of that attempt and the rendered confirmation; neither component alone should silently promote status to applied. A response loss, controller disconnect, missing confirmation or ambiguous result must remain uncertain and block automatic reapplication until candidate reconciliation. Never manufacture a receipt ID because this client build's success branch has none.

The repository contract currently reserves final submission, attestations and consent to the candidate. This source research does not change that boundary or implement autonomous submission. A production receipt observer and real pilot are still absent.

The local-only [attempt observer](APPLICATION_ATTEMPT_OBSERVER.md) now implements passive exact request/response/confirmation correlation with uncertainty on interruption or duplicate writes. Its fictional Chromium checks are transport tests, not proof of Greenhouse receipt semantics. It deliberately cannot emit an applied assertion or an employer receipt ID; production integration/persistence and actual receipt verification remain absent.
