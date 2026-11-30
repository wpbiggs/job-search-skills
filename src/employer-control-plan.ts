import { acceptsOrdinaryAnswer, type ApplicationPackage } from "./application-package.ts";
import { reviewRenderedForm, type RenderedInspection } from "./employer-rendered.ts";
import type { GreenhouseInspection } from "./employer-greenhouse.ts";
import { hash, HttpError } from "./security.ts";

const normalized = (value: string) => value.normalize("NFKC").replace(/\*/g, "").replace(/\s+/g, " ").trim().toLowerCase();

/** Compile stored preparation decisions to exact rendered controls, not to disclosure/execution authority.
 * Never return answer/document contents or infer a value for a rendered-only question.
 */
export async function compileGreenhouseControlPlan(exact: ApplicationPackage, metadata: GreenhouseInspection, report: RenderedInspection) {
  const { package_digest: packageDigest, ...core } = exact;
  if (await hash(JSON.stringify(core)) !== packageDigest || exact.destination !== metadata.destination || exact.destination !== report.destination || exact.inspection_fingerprint !== metadata.fingerprint || report.metadata_fingerprint !== metadata.fingerprint)
    throw new HttpError(409, "Preparation package, public metadata or rendered destination changed.");
  const rebuilt = await reviewRenderedForm(metadata, report.form, { ...report.observation, assets: report.observed_assets });
  if (report.form_fingerprint !== rebuilt.form_fingerprint || report.network_policy !== rebuilt.network_policy) throw new HttpError(409, "Rendered control/policy binding changed.");
  const allDecisions = [...exact.answers, ...exact.documents, ...exact.skips, ...exact.deferred];
  if (allDecisions.length !== metadata.questions.length || new Set(allDecisions.map(item => item.question_id)).size !== allDecisions.length || allDecisions.some(item => !metadata.questions.some(question => question.id === item.question_id && question.label === item.question_label)))
    throw new HttpError(409, "Preparation decisions do not exactly cover current provider questions.");
  const bindingStops: { code: string; control: string | null; reason: string }[] = [];
  const bindings: { question_id: string; question_label: string; field_name: string; control_index: number; control_id: string; kind: "answer" | "document"; payload_digest: string }[] = [];
  for (const item of [...exact.answers, ...exact.documents]) {
    const question = metadata.questions.find(question => question.id === item.question_id)!;
    const field = question.alternatives.find(field => field.name === item.field_name);
    const candidates = report.form.controls.map((control, index) => ({ control, index })).filter(({ control }) => control.id === item.field_name || control.name === item.field_name);
    if (!field || candidates.length !== 1) { bindingStops.push({ code: "binding_not_unique", control: item.field_name, reason: "The exact approved provider alternative has no unique rendered control." }); continue; }
    const { control, index } = candidates[0];
    const labels = control.labels.filter(label => control.type !== "file" || !/^(attach|browse|choose file|google drive|enter manually)$/i.test(label.trim()));
    if (!control.id || (control.name && control.name !== control.id) || control.role || control.disabled || control.readonly || (!control.visible && control.type !== "file") || !labels.length || labels.some(label => normalized(label) !== normalized(question.label)) || question.required !== control.required_hint) {
      bindingStops.push({ code: "binding_requires_review", control: item.field_name, reason: "Control identity, labels, role, availability or requiredness changed; do not fill it." }); continue;
    }
    if ("value" in item) {
      if (!acceptsOrdinaryAnswer(question) || field.type !== "input_text" || !["text", "email", "tel", "url"].includes(control.type)) throw new HttpError(409, "Preparation answer is not an explicitly supported ordinary field.");
      if (control.pattern || (control.max_length >= 0 && item.value.length > control.max_length)) {
        bindingStops.push({ code: "answer_constraint_unverified", control: item.field_name, reason: "The exact answer does not have verified rendered constraints. Do not truncate or rewrite it." }); continue;
      }
      bindings.push({ question_id: item.question_id, question_label: item.question_label, field_name: item.field_name, control_index: index, control_id: control.id, kind: "answer", payload_digest: await hash(item.value) });
    } else {
      if (question.handling !== "document" || item.mime_type !== "text/plain" || item.document_digest !== await hash(item.content) || field.type !== item.provider_type || !["input_file", "textarea"].includes(field.type)) throw new HttpError(409, "Exact document bytes or provider alternative changed.");
      if ((field.type === "input_file" && control.type !== "file") || (field.type === "textarea" && control.type !== "textarea") || (control.type === "file" && control.accept && !control.accept.toLowerCase().split(",").some(value => [".txt", "text/plain", "text/*"].includes(value.trim())))) {
        bindingStops.push({ code: "document_binding_unverified", control: item.field_name, reason: "Rendered document type/format differs from the exact saved alternative." }); continue;
      }
      if (control.pattern || (control.type === "textarea" && control.max_length >= 0 && item.content.length > control.max_length)) {
        bindingStops.push({ code: "document_constraint_unverified", control: item.field_name, reason: "The exact saved document exceeds or lacks verified rendered constraints. Never truncate it." }); continue;
      }
      bindings.push({ question_id: item.question_id, question_label: item.question_label, field_name: item.field_name, control_index: index, control_id: control.id, kind: "document", payload_digest: item.document_digest });
    }
  }
  for (const skip of exact.skips) if (metadata.questions.find(question => question.id === skip.question_id)!.required) throw new HttpError(409, "Required provider questions cannot be skipped.");
  const represented = new Set(metadata.questions.flatMap(question => question.alternatives.map(field => field.name)));
  const renderedOnly = report.form.controls.flatMap((control, index) => represented.has(control.id) || (control.name && represented.has(control.name)) ? [] : [{ control_index: index, control_id: control.id || null, labels: control.labels, required: control.required_hint, handling: "candidate" as const }]);
  // An explicitly approved ordinary URL/optional blank is already a preparation decision;
  // it does not waive any structural, sensitive, legal or rendered-only intervention.
  const resolvedOrdinary = new Set(exact.answers.filter(answer => metadata.questions.some(question => question.id === answer.question_id && acceptsOrdinaryAnswer(question))).map(answer => answer.question_id));
  for (const skip of exact.skips) resolvedOrdinary.add(skip.question_id);
  const interventions = [...rebuilt.interventions.filter(item => item.code !== "candidate_question" || !item.control || !resolvedOrdinary.has(item.control)), ...bindingStops];
  const plan = {
    version: 1 as const, adapter: "greenhouse-control-plan-v1" as const, package_digest: packageDigest, metadata_fingerprint: metadata.fingerprint,
    rendered_fingerprint: report.form_fingerprint, destination: exact.destination, network_policy: report.network_policy,
    ordinary_bindings_complete: bindings.length === exact.answers.length + exact.documents.length && new Set(bindings.map(binding => binding.control_index)).size === bindings.length,
    bindings, explicit_skips: exact.skips.map(item => item.question_id), deferred_questions: exact.deferred,
    rendered_only_controls: renderedOnly, interventions,
    pending_steps: ["separate_disclosure_authorization", "candidate_interventions", "provider_submission_adapter", "final_submission_policy", "employer_receipt_verifier"],
    approval_scope: "preparation-control-mapping-only" as const, applicant_data_entered: false as const, execution_enabled: false as const,
  };
  return { ...plan, plan_digest: await hash(JSON.stringify(plan)) };
}
export type GreenhouseControlPlan = Awaited<ReturnType<typeof compileGreenhouseControlPlan>>;
