import assert from "node:assert/strict";
import { chromium } from "playwright";
import { mkdir, writeFile } from "node:fs/promises";
import { greenhouseTarget } from "../src/employer-greenhouse.ts";
import { acceptsOrdinaryAnswer } from "../src/application-package.ts";

const origin = process.env.WORKSPACE_ORIGIN;
const destination = process.env.GREENHOUSE_JOB_URL;
const checkRenderedPackage = process.env.CHECK_RENDERED_PACKAGE_FIXTURE === "1";
const checkPackage = process.env.CHECK_PACKAGE_FIXTURE === "1" || checkRenderedPackage;
const checkRendered = process.env.CHECK_RENDERED_FIXTURE === "1" || checkRenderedPackage;
if (checkPackage && checkRendered && !checkRenderedPackage) throw Error("Run package and rendered fixture checks separately, or explicitly select the six-unit rendered-package fixture.");
if (origin !== "https://william.biggers.family" || !destination || !greenhouseTarget(destination)) throw Error("Explicit deployment origin and hosted GREENHOUSE_JOB_URL required. This performs one public metadata read, never an application.");
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
const page = await context.newPage(); page.setDefaultTimeout(30000);
const name = `Executor cloud fixture ${Date.now()}`;
const cdp = await context.newCDPSession(page);
await cdp.send("WebAuthn.enable");
await cdp.send("WebAuthn.addVirtualAuthenticator", { options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
let deleted = false;
const api = (path, data) => context.request.post(`${origin}/job-search/api/${path}`, { headers: { Origin: origin }, data, timeout: 30000 });
try {
  await page.goto(`${origin}/job-search/workspace`, { waitUntil: "networkidle" });
  await page.getByLabel("Workspace name (a nickname is fine)").fill(name);
  await page.locator("#consent").check();
  await page.getByRole("button", { name: "Create with a passkey", exact: true }).click();
  await page.getByRole("heading", { name: "Save your recovery code now", exact: true }).waitFor();
  await page.getByRole("button", { name: "I saved it safely", exact: true }).click(); // Fictional account; never export/read recovery values.
  const saved = await api("records", { kind: "job", expected_revision: 0, data: { company: "Public metadata test fixture", title: "Public inspection only — not an application", source_url: destination, location: "Unknown", compensation: "Unknown", posting: "Fictional workspace record solely to test public job metadata routing. No applicant profile or materials.", checked_at: new Date().toISOString() } });
  assert.equal(saved.status(), 200);
  let fixtureProfile, fixtureDraft;
  if (checkPackage) {
    const job = (await saved.json()).record;
    const profile = await api("records", { kind: "profile", expected_revision: 0, data: { goals: "Fictional package test only", preferences: "", constraints: "No real candidate or employer disclosure", evidence: [{ id: "fixture-writing", claim: "Fictional writing", source: "Owned infrastructure fixture", confirmed: true }] } });
    assert.equal(profile.status(), 200); fixtureProfile = (await profile.json()).record;
    const draft = await api("records", { kind: "draft", job_id: job.id, expected_revision: 0, data: { type: "resume", content: "FICTIONAL CANDIDATE — exact-package infrastructure test only. Never send this to an employer.", evidence_ids: ["fixture-writing"], unresolved_claims: "" } });
    assert.equal(draft.status(), 200); fixtureDraft = (await draft.json()).record;
  }
  await page.getByRole("button", { name: "Jobs & drafts", exact: true }).click();
  const pending = page.waitForResponse(response => response.url().endsWith("/job-search/api/executor/inspect") && response.request().method() === "POST");
  await page.getByRole("button", { name: "Inspect this employer form (no applicant data)", exact: true }).click();
  const response = await pending, result = await response.json();
  assert.equal(response.status(), 200, JSON.stringify(result));
  assert.ok(result.inspection, JSON.stringify(result));
  assert.equal(result.inspection.adapter, "greenhouse-public-v1");
  assert.equal(result.inspection.live_submission_enabled, false);
  assert.equal(result.inspection.execution_supported, false);
  assert.equal(result.inspection.applicant_data_entered, false);
  assert.match(result.inspection.fingerprint, /^[a-f0-9]{64}$/);
  await page.getByRole("heading", { name: "Greenhouse job-specific preflight", exact: true }).waitFor();
  let renderedEvidence;
  const verifyRenderedUI = async (expectedPackageDigest) => {
    const pendingRender = page.waitForResponse(response => response.url().endsWith("/job-search/api/executor/render"), { timeout: 60000 });
    await page.getByRole("button", { name: "Verify rendered controls (no applicant data)", exact: true }).click();
    const renderedResponse = await pendingRender, renderedResult = await renderedResponse.json();
    assert.equal(renderedResponse.status(), 200, JSON.stringify(renderedResult));
    assert.ok(renderedResult.rendered, JSON.stringify(renderedResult));
    const report = renderedResult.rendered;
    assert.equal(report.execution_enabled, false); assert.equal(report.values_collected, false); assert.equal(report.applicant_data_entered, false); assert.equal(report.interactive_takeover_available, false);
    assert.equal(report.native_http_denial_verified, true); assert.equal(report.network_policy, "native-http-denied-anonymous-proxy-v1");
    assert.equal(report.destination, destination); assert.match(report.form_fingerprint, /^[a-f0-9]{64}$/);
    assert.ok(report.form.controls.length > 0);
    await page.getByRole("heading", { name: "Rendered Greenhouse control review", exact: true }).waitFor();
    const plan = renderedResult.control_plan;
    if (expectedPackageDigest) {
      assert.ok(plan, "Stored preparation must compile to an exact control plan");
      assert.equal(plan.package_digest, expectedPackageDigest); assert.equal(plan.execution_enabled, false); assert.equal(plan.applicant_data_entered, false);
      assert.equal(plan.ordinary_bindings_complete, true);
      await page.getByRole("heading", { name: "Exact preparation-to-control mapping", exact: true }).waitFor();
    }
    renderedEvidence = { fingerprint: report.form_fingerprint, controlCount: report.form.controls.length, questionStructureMatches: report.questions_match_metadata, nativeHttpDenialVerified: report.native_http_denial_verified, networkPolicy: report.network_policy, interventions: report.interventions, observation: report.observation, assetCount: report.observed_assets.length, valuesCollected: false, executionEnabled: false, ...(plan ? { controlPlanDigest: plan.plan_digest, boundControlCount: plan.bindings.length, unmappedRenderedControls: plan.rendered_only_controls } : {}) };
    if (process.env.CAPTURE_PUBLIC_FORM === "1") {
      await mkdir("test-results", { recursive: true });
      await writeFile("test-results/greenhouse-public-form.json", JSON.stringify({ inspection: result.inspection, rendered: report }, null, 2));
    }
  };
  if (checkRendered && !checkRenderedPackage) await verifyRenderedUI();
  let packageDigest;
  if (checkPackage) {
    const contact = { first_name: "Fictional", last_name: "Candidate", email: "fixture@example.invalid", phone: "+1 202 555 0100" };
    let resumeSelected = false;
    for (const [index, question] of result.inspection.questions.entries()) {
      const field = question.alternatives[0].name;
      if (acceptsOrdinaryAnswer(question) && Object.hasOwn(contact, field)) {
        await page.locator(`#package-choice-${index}`).selectOption("answer");
        await page.locator(`#package-answer-${index}`).fill(contact[field]);
      } else if (question.handling === "document" && question.alternatives.some(field => field.name === "resume") && !resumeSelected) {
        await page.locator(`#package-choice-${index}`).selectOption("document:0"); resumeSelected = true;
      } else await page.locator(`#package-choice-${index}`).selectOption(!question.required && question.handling !== "unsupported" ? "skip" : "defer");
    }
    assert.equal(resumeSelected, true, "This explicit read-only fixture requires a supported résumé question");
    await page.getByRole("button", { name: "Preview exact package", exact: true }).click();
    await page.getByRole("heading", { name: "Exact preparation package", exact: true }).waitFor();
    assert.equal(await page.locator("[data-package-approve]").isDisabled(), true);
    await page.locator("[data-package-consent]").check();
    const approvalResponse = page.waitForResponse(response => response.url().endsWith("/job-search/api/packages/approve"));
    await page.getByRole("button", { name: "Approve exact preparation package", exact: true }).click();
    const approved = await approvalResponse; assert.equal(approved.status(), 200, await approved.text());
    const approvedBody = await approved.json(); assert.equal(approvedBody.execution_enabled, false); packageDigest = approvedBody.digest;
    await page.getByText("Preparation package: approved — not submitted", { exact: true }).waitFor();
    const exact = await (await context.request.get(`${origin}/job-search/api/packages/${approvedBody.id}`)).json();
    assert.equal(exact.package.documents[0].content, fixtureDraft.data.content);
    assert.equal(exact.package.package_digest, approvedBody.digest);
    assert.equal(exact.package.execution_enabled, false);
    if (checkRenderedPackage) {
      const again = page.waitForResponse(response => response.url().endsWith("/job-search/api/executor/inspect"));
      await page.getByRole("button", { name: "Inspect this employer form (no applicant data)", exact: true }).click();
      assert.equal((await again).status(), 200);
      await verifyRenderedUI(approvedBody.digest);
    }
    await page.getByRole("button", { name: "Applications", exact: true }).click();
    await page.getByText("Exact package approved — execution pending", { exact: true }).waitFor();
    const changed = await api("records", { kind: "profile", id: fixtureProfile.id, expected_revision: fixtureProfile.revision, data: fixtureProfile.data });
    assert.equal(changed.status(), 200);
    const stale = await (await context.request.get(`${origin}/job-search/api/packages/${approvedBody.id}`)).json(); assert.equal(stale.status, "stale");
  }
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, "Public preflight must fit a phone");
  const state = await (await context.request.get(`${origin}/job-search/api/state`)).json();
  assert.equal(state.records.length, checkPackage ? 3 : 1); assert.equal(state.reviews.length, 0); assert.equal(state.handoffs.length, 0);
  const executor = await (await context.request.get(`${origin}/job-search/api/executor`)).json();
  assert.deepEqual(executor.intents, []);
  const removed = await api("delete", { confirmation: "DELETE MY WORKSPACE" });
  assert.equal(removed.status(), 200); deleted = true;
  assert.equal((await context.request.get(`${origin}/job-search/api/state`)).status(), 401);
  const evidence = { origin, checkedAt: new Date().toISOString(), fictionalWorkspaceOnly: true, publicDestination: destination, questionCount: result.inspection.questions.length, interventionCount: result.inspection.interventions.length, fingerprint: result.inspection.fingerprint, employerDataEntered: false, actualEmployerSubmissions: 0, fixtureAccountDeleted: deleted, fictionalPackageApprovalVerified: checkPackage, packageDigest, renderedEvidence };
  await mkdir("test-results", { recursive: true }); await writeFile("test-results/greenhouse-deployed.json", JSON.stringify(evidence, null, 2));
  console.log(JSON.stringify(evidence, null, 2));
} finally {
  if (!deleted) {
    const cleanup = await api("delete", { confirmation: "DELETE MY WORKSPACE" }).catch(() => undefined);
    if (cleanup?.status() !== 200) console.error("Fictional fixture cleanup not confirmed; check fixture metadata before any new run.");
  }
  await browser.close();
}
