import test from "node:test";
import assert from "node:assert/strict";
import { inspectGreenhouse } from "../src/employer-greenhouse.ts";
import { buildApplicationPackage, type ApplicationPackage } from "../src/application-package.ts";
import { reviewRenderedForm, type RenderedForm, type RenderedObservation } from "../src/employer-rendered.ts";
import { compileGreenhouseControlPlan } from "../src/employer-control-plan.ts";
import { controlPlanReview } from "../src/web/employer-review.ts";
import { hash } from "../src/security.ts";

const destination = "https://job-boards.greenhouse.io/fictional/jobs/123";
async function fixture() {
  const q = (label: string, name: string, required: boolean, type = "input_text") => ({ label, required, fields: [{ name, type, values: [] }] });
  const result = await inspectGreenhouse(destination, async () => Response.json({ id: 123, internal_job_id: 1, absolute_url: destination, title: "Fictional writer", company_name: "Fictional", location: { name: "Unknown" }, content: "Fictional only", updated_at: new Date().toISOString(), questions: [q("First Name", "first_name", true), q("Resume/CV", "resume", true, "input_file"), q("Website", "question_123", false), q("Work authorization", "question_456", true)], data_compliance: [] }));
  assert.ok("inspection" in result); const metadata = result.inspection;
  const snapshot = { job_id: crypto.randomUUID(), job_revision: 1, profile_id: crypto.randomUUID(), profile_revision: 1, draft_id: crypto.randomUUID(), draft_revision: 1, destination, draft_type: "resume", content: "PRIVATE_FICTIONAL_DOCUMENT", payload_digest: "a".repeat(64) };
  const exact = await buildApplicationPackage({ job_id: snapshot.job_id, inspection_fingerprint: metadata.fingerprint, answers: [{ question_id: "application:0", field_name: "first_name", value: "PRIVATE_FICTIONAL_NAME" }, { question_id: "application:2", field_name: "question_123", value: "https://example.com/fictional" }], documents: [{ question_id: "application:1", field_name: "resume", draft_id: snapshot.draft_id }], skips: [], deferred: ["application:3"] }, metadata, [snapshot]);
  const control = (id: string, label: string, type = "text", required = true) => ({ id, name: "", type, role: "", labels: [label], required_hint: required, disabled: false, readonly: false, visible: true, accept: type === "file" ? ".pdf,.txt" : "", pattern: "", max_length: -1, options: [] });
  const form: RenderedForm = { destination, action: destination, method: "get", enctype: "application/x-www-form-urlencoded", page_title: "Fictional", role_headings: [metadata.title], page_content_digest: "a".repeat(64), controls: [control("first_name", "First Name*"), control("resume", "Resume/CV*", "file"), control("question_123", "Website", "text", false), control("question_456", "Work authorization*"), { ...control("country", "Country*"), role: "combobox" }, control("", "Country* / Phone")], submit_controls: [{ id: "", type: "submit", label: "Submit application", disabled: false }], legal_notices: [], challenge_present: false, password_present: false, frames_present: false };
  const observed: RenderedObservation = { assets: [], blocked_writes: 0, blocked_active_resources: 0, blocked_decorative_resources: 0, blocked_websockets: 0, popup_attempts: 0, load_failures: 0, stable: true, request_limit_reached: false, native_http_denial_verified: true };
  return { exact, metadata, form, observed, report: await reviewRenderedForm(metadata, form, observed) };
}
async function resign(exact: ApplicationPackage) { const { package_digest: _digest, ...core } = exact; return { ...core, package_digest: await hash(JSON.stringify(core)) }; }
test("compiled controls bind exact approved bytes without sending contents to browser or granting execution", async () => {
  const f = await fixture(), plan = await compileGreenhouseControlPlan(f.exact, f.metadata, f.report);
  assert.equal(plan.ordinary_bindings_complete, true); assert.equal(plan.bindings.length, 3);
  assert.equal(plan.bindings[0].control_id, "first_name"); assert.equal(plan.bindings[0].payload_digest, await hash("PRIVATE_FICTIONAL_NAME"));
  assert.equal(plan.bindings.find(item => item.kind === "document")?.payload_digest, await hash("PRIVATE_FICTIONAL_DOCUMENT"));
  assert.equal(JSON.stringify(plan).includes("PRIVATE_FICTIONAL"), false);
  assert.equal(plan.execution_enabled, false); assert.equal(plan.approval_scope, "preparation-control-mapping-only"); assert.equal(plan.applicant_data_entered, false);
  const { plan_digest, ...core } = plan; assert.equal(plan_digest, await hash(JSON.stringify(core)));
});
test("country and anonymous widgets remain explicit candidate questions; no country is inferred", async () => {
  const f = await fixture(), plan = await compileGreenhouseControlPlan(f.exact, f.metadata, f.report);
  assert.equal(plan.rendered_only_controls.length, 2);
  assert.equal(plan.rendered_only_controls[0].control_id, "country"); assert.equal(plan.rendered_only_controls[1].control_id, null);
  assert.ok(plan.rendered_only_controls.every(item => item.handling === "candidate" && item.required));
  assert.ok(plan.interventions.some(item => item.code === "script_managed_form"));
  assert.ok(plan.interventions.some(item => item.code === "candidate_question" && item.control === "application:3"));
  assert.equal(plan.interventions.some(item => item.code === "candidate_question" && item.control === "application:2"), false, "Explicit approved ordinary URL is mapped, not inferred or asked again");
});
test("changed package content, rendered constraints, metadata or destination cannot reuse old hashes", async () => {
  const f = await fixture();
  await assert.rejects(compileGreenhouseControlPlan({ ...f.exact, answers: f.exact.answers.map(item => ({ ...item, value: "tampered" })) }, f.metadata, f.report), /changed/);
  await assert.rejects(compileGreenhouseControlPlan(f.exact, { ...f.metadata, fingerprint: "b".repeat(64) }, f.report), /changed/);
  await assert.rejects(compileGreenhouseControlPlan(f.exact, f.metadata, { ...f.report, form: { ...f.form, controls: [] } }), /binding changed/);
  await assert.rejects(compileGreenhouseControlPlan(f.exact, f.metadata, { ...f.report, destination: destination.replace("123", "456") }), /changed/);
});
const mutations: Partial<RenderedForm["controls"][number]>[] = [{ max_length: 3 }, { pattern: "[A-Z]+" }, { role: "combobox" }, { disabled: true }, { labels: ["Sensitive renamed field"] }];
for (const mutation of mutations) test(`ordinary binding is withheld for changed constraints: ${JSON.stringify(mutation)}`, async () => {
  const f = await fixture(); f.form.controls[0] = { ...f.form.controls[0], ...mutation };
  const report = await reviewRenderedForm(f.metadata, f.form, f.observed), plan = await compileGreenhouseControlPlan(f.exact, f.metadata, report);
  assert.equal(plan.ordinary_bindings_complete, false); assert.equal(plan.bindings.some(item => item.control_id === "first_name"), false);
});
test("missing and ambiguous controls cannot receive an assignment", async () => {
  for (const duplicate of [false, true]) {
    const f = await fixture(); f.form.controls = duplicate ? [...f.form.controls, f.form.controls[0]] : f.form.controls.slice(1);
    const plan = await compileGreenhouseControlPlan(f.exact, f.metadata, await reviewRenderedForm(f.metadata, f.form, f.observed));
    assert.equal(plan.ordinary_bindings_complete, false); assert.ok(plan.interventions.some(item => item.code === "binding_not_unique"));
  }
});
test("exact decision coverage, required skips and document hashes are checked even with a rebuilt package digest", async () => {
  const f = await fixture();
  await assert.rejects(compileGreenhouseControlPlan(await resign({ ...f.exact, deferred: [] }), f.metadata, f.report), /exactly cover/);
  await assert.rejects(compileGreenhouseControlPlan(await resign({ ...f.exact, deferred: [], skips: [{ question_id: "application:3", question_label: "Work authorization" }] }), f.metadata, f.report), /cannot be skipped/);
  await assert.rejects(compileGreenhouseControlPlan(await resign({ ...f.exact, documents: f.exact.documents.map(item => ({ ...item, document_digest: "0".repeat(64) })) }), f.metadata, f.report), /document bytes/);
});
test("unverified native HTTP boundary remains an intervention and rendered-only labels are inert", async () => {
  const f = await fixture(); f.form.controls[4].labels = ['<img src="https://untrusted.example">'];
  const report = await reviewRenderedForm(f.metadata, f.form, { ...f.observed, native_http_denial_verified: false });
  const plan = await compileGreenhouseControlPlan(f.exact, f.metadata, report);
  assert.ok(plan.interventions.some(item => item.code === "native_boundary_unverified"));
  assert.equal(controlPlanReview(plan).includes("<img src="), false); assert.equal(plan.execution_enabled, false);
});
test("exact content snapshot digest is bound into rendered and preparation-control fingerprints", async () => {
  const f = await fixture();
  const first = await reviewRenderedForm(f.metadata, f.form, { ...f.observed, resource_snapshot_digest: "a".repeat(64) });
  const second = await reviewRenderedForm(f.metadata, f.form, { ...f.observed, resource_snapshot_digest: "b".repeat(64) });
  assert.notEqual(first.form_fingerprint, second.form_fingerprint);
  const firstPlan = await compileGreenhouseControlPlan(f.exact, f.metadata, first);
  const secondPlan = await compileGreenhouseControlPlan(f.exact, f.metadata, second);
  assert.notEqual(firstPlan.plan_digest, secondPlan.plan_digest);
  await assert.rejects(compileGreenhouseControlPlan(f.exact, f.metadata, { ...first, observation: second.observation }), /binding changed/);
  await assert.rejects(reviewRenderedForm(f.metadata, f.form, { ...f.observed, resource_snapshot_digest: "not-a-hash" }));
});
