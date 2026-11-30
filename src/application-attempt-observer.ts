import { z } from "zod";
import { greenhouseTarget } from "./employer-greenhouse.ts";
import { HttpError } from "./security.ts";

const digest = z.string().regex(/^[a-f0-9]{64}$/);
const bindingSchema = z.object({
  attempt_id: z.string().uuid(), owner_id: z.string().uuid(),
  package_digest: digest, rendered_fingerprint: digest, resource_snapshot_digest: digest,
  destination: z.string().max(2048), submit_url: z.string().max(2048), confirmation_url: z.string().max(2048),
  request_body_digest: digest, confirmation_content_digest: digest,
  armed_at: z.number().int().nonnegative(), expires_at: z.number().int().nonnegative(),
}).strict();
export type AttemptObservationBinding = z.infer<typeof bindingSchema>;
export type AttemptObservation = {
  attempt_id: string;
  source_bindings: Pick<AttemptObservationBinding, "package_digest" | "rendered_fingerprint" | "resource_snapshot_digest" | "request_body_digest" | "confirmation_content_digest">;
  status: "armed" | "request_observed" | "response_observed" | "transport_correlated" | "uncertain" | "not_observed";
  reason: string; request_count: number; response_status: number | null;
  request_observed_at: number | null; response_observed_at: number | null; confirmation_observed_at: number | null;
  confirmation_content_digest: string | null;
  evidence_scope: "browser-transport-correlation-only";
  automatic_retry: false; application_submitted: false; candidate_confirmation_required: true;
};

/** Trusted transport events only, never page postMessage/console or an assistant/API assertion.
 * No action permission, receipt ID, applied status, retry authority or persistence is created here.
 */
export class ApplicationAttemptObserver {
  private binding: AttemptObservationBinding;
  private state: AttemptObservation;
  private requestId: string | null = null;
  private lastAt: number;
  private closed = false;
  constructor(input: AttemptObservationBinding, private now: () => number = Date.now) {
    this.binding = bindingSchema.parse(input);
    const b = this.binding, start = now();
    if (!greenhouseTarget(b.destination) || b.armed_at > start || b.expires_at <= start || b.expires_at - b.armed_at > 30 * 60_000) throw new HttpError(409, "Invalid observation binding or window.");
    for (const value of [b.submit_url, b.confirmation_url]) {
      const url = new URL(value);
      if (url.origin !== new URL(b.destination).origin || url.href !== value || url.search || url.hash || url.username || url.password || url.port || value === b.destination) throw new HttpError(409, "Observation endpoints require exact same-origin review.");
    }
    if (b.submit_url === b.confirmation_url) throw new HttpError(409, "Submission and confirmation endpoints must be distinct.");
    this.lastAt = start;
    this.state = { attempt_id: b.attempt_id,
      source_bindings: { package_digest: b.package_digest, rendered_fingerprint: b.rendered_fingerprint, resource_snapshot_digest: b.resource_snapshot_digest, request_body_digest: b.request_body_digest, confirmation_content_digest: b.confirmation_content_digest },
      status: "armed", reason: "Awaiting candidate action; observation grants no action permission.", request_count: 0, response_status: null,
      request_observed_at: null, response_observed_at: null, confirmation_observed_at: null, confirmation_content_digest: null,
      evidence_scope: "browser-transport-correlation-only", automatic_retry: false, application_submitted: false, candidate_confirmation_required: true };
  }
  private stop(reason: string) {
    this.state.status = this.state.request_count ? "uncertain" : "not_observed";
    this.state.reason = reason; this.closed = true;
  }
  private live(): boolean {
    if (this.closed) return false;
    const at = this.now();
    if (at < this.lastAt || at >= this.binding.expires_at) { this.stop("Observation clock/window changed; reconcile before any new attempt."); return false; }
    this.lastAt = at; return true;
  }
  request(event: { id: string; url: string; method: string; body_digest: string; main_frame: boolean; redirected: boolean }) {
    // Telemetry and confirmation GETs are not the submission transaction.
    if (event.url !== this.binding.submit_url || event.method !== "POST") return;
    this.state.request_count++;
    if (!this.live()) { this.stop("A write was observed outside the active observation window; reconcile the outcome."); return; }
    if (this.state.request_count !== 1 || !event.main_frame || event.redirected || !z.string().uuid().safeParse(event.id).success || event.body_digest !== this.binding.request_body_digest) {
      this.stop("Repeated, redirected, foreign-frame or changed-payload write observed. No retry."); return;
    }
    this.requestId = event.id; this.state.request_observed_at = this.lastAt;
    this.state.status = "request_observed"; this.state.reason = "Exact request observed; employer outcome is not known.";
  }
  response(event: { request_id: string; url: string; status: number; redirected: boolean }) {
    if (!this.live() || event.request_id !== this.requestId) return;
    if (this.state.status !== "request_observed" || event.url !== this.binding.submit_url || event.redirected || !Number.isInteger(event.status) || event.status < 200 || event.status > 299) {
      this.stop("Submission response is rejected, redirected or ambiguous; reconcile, never retry automatically."); return;
    }
    this.state.response_status = event.status; this.state.response_observed_at = this.lastAt;
    this.state.status = "response_observed"; this.state.reason = "Success transport observed; waiting for the exact confirmation content.";
  }
  confirmation(event: { url: string; content_digest: string; main_frame: boolean }) {
    if (!this.live()) return;
    if (this.state.status !== "response_observed") return;
    if (event.url !== this.binding.confirmation_url || !event.main_frame || event.content_digest !== this.binding.confirmation_content_digest) {
      this.stop("Confirmation does not match the reviewed destination/content. Reconcile the outcome."); return;
    }
    this.state.confirmation_content_digest = event.content_digest; this.state.confirmation_observed_at = this.lastAt;
    this.state.status = "transport_correlated";
    this.state.reason = "One exact request, its success response and reviewed confirmation content were observed. Candidate confirmation is still required; no employer receipt ID is asserted.";
  }
  interrupted() { if (!this.closed) this.stop("Observer interrupted or request failed; the write may have reached the employer. Reconcile before another attempt."); }
  close(): AttemptObservation {
    if (this.live() && this.state.status !== "transport_correlated") this.stop("Observation ended without full correlation; no retry or submission assertion.");
    this.closed = true; return this.summary();
  }
  summary(): AttemptObservation { this.live(); return structuredClone(this.state); }
}
