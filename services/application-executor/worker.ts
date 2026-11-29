import { launch } from "@cloudflare/playwright";
import { z } from "zod";
import { employerUrl, formSchema, payloadSchema, EXECUTOR_FIXTURE_DOCUMENT } from "../../src/executor-contract.ts";
import { inspectBrowser, runBrowser } from "../../src/executor-browser.ts";
import { hash, HttpError, jsonBody } from "../../src/security.ts";
import { greenhouseTarget, inspectGreenhouse, type GreenhouseInspection } from "../../src/employer-greenhouse.ts";
import { inspectGreenhouseRendered } from "../../src/employer-rendered-browser.ts";
import { claimInspectionBudget } from "../../src/executor-budget.ts";
import { verifyNativeHttpDenied } from "../../src/employer-network-boundary.ts";
import { compileGreenhouseControlPlan } from "../../src/employer-control-plan.ts";
import type { ApplicationPackage } from "../../src/application-package.ts";
export { CandidateTakeover } from "./takeover.ts";

const command = z.discriminatedUnion("operation", [
  z.object({ operation: z.literal("takeover"), user_id: z.string().uuid(), epoch: z.string().regex(/^[a-f0-9]{64}$/), action: z.enum(["start_fixture", "status", "view", "cancel", "complete", "revoke"]), id: z.string().uuid().optional() }).strict(),
  z.object({ operation: z.literal("inspect"), destination: z.string().max(2048) }).strict(),
  z.object({ operation: z.literal("render"), destination: z.string().max(2048), user_id: z.string().uuid(), package_id: z.string().uuid().optional() }).strict(),
  z.object({ operation: z.literal("fixture") }).strict(),
  z.object({ operation: z.literal("run"), id: z.string().uuid(), user_id: z.string().uuid(), nonce: z.string().regex(/^[a-f0-9]{64}$/) }).strict(),
]);

// No routes, workers.dev or preview URL. The only caller is an account-scoped private service binding.
export default {
  async fetch(request: Request, env: ExecutorBindings): Promise<Response> {
    if (request.method !== "POST" || request.url !== "https://executor.internal/run") return new Response(null, { status: 404 });
    if (String(env.EXECUTOR_DISABLED) === "true") return Response.json({ status: "needs_user", reason: "Executor disabled by operator." }, { status: 503 });
    let browser: Awaited<ReturnType<typeof launch>> | undefined;
    let leaseId: string | undefined;
    let deadline: ReturnType<typeof setTimeout> | undefined;
    let deadlineClose: Promise<void> | undefined;
    let operation: "inspect" | "render" | "fixture" | "run" | "takeover" | undefined;
    let readOnlyStage = "command";
    try {
      const input = command.parse(await jsonBody(request, 2000));
      operation = input.operation;
      if (input.operation === "takeover") {
        const result = await env.TAKEOVERS.getByName(input.user_id).command({ user_id: input.user_id, epoch: input.epoch }, input.action, input.id);
        return Response.json(result, { headers: { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });
      }
      const hosts = env.ALLOWED_HOSTS.split(",");
      let row: { destination: string; form: string; payload: string } | null = null;
      if (input.operation === "run") {
        row = await env.DB.prepare("SELECT destination,form,payload FROM delegated_intents WHERE id=? AND user_id=? AND nonce_hash=? AND status='running' AND expires_at>?").bind(input.id, input.user_id, await hash(input.nonce), new Date().toISOString()).first();
        if (!row) return Response.json({ status: "needs_user", reason: "No current one-use claim." });
        if (new URL(row.destination).origin !== env.FIXTURE_ORIGIN) return Response.json({ status: "needs_user", reason: "Live final submission is disabled by the candidate-control contract and pending employer-adapter validation." });
      }
      const destination = employerUrl(input.operation === "fixture" ? `${env.FIXTURE_ORIGIN}/job-search/workspace/executor-fixture` : input.operation === "inspect" || input.operation === "render" ? input.destination : row!.destination, hosts);
      if (input.operation === "inspect" && greenhouseTarget(destination)) {
        if (!await claimInspectionBudget(env.DB)) return Response.json({ status: "needs_user", reason: "Daily inspection/browser budget reached; no automatic retry." }, { status: 429 });
        return Response.json(await inspectGreenhouse(destination));
      }
      let metadata: GreenhouseInspection | undefined;
      let preparation: { package: string; digest: string } | null = null;
      if (input.operation === "render") {
        readOnlyStage = "public_metadata";
        if (!greenhouseTarget(destination)) return Response.json({ status: "needs_user", reason: "Rendered verification currently supports exact hosted Greenhouse requisitions only.", applicant_data_entered: false, live_submission_enabled: false });
        if (!await claimInspectionBudget(env.DB, 2)) return Response.json({ status: "needs_user", reason: "Rendered inspection needs two remaining metadata/browser budget units; no automatic retry." }, { status: 429 });
        const inspected = await inspectGreenhouse(destination);
        if (!("inspection" in inspected)) return Response.json(inspected);
        metadata = inspected.inspection;
        if (input.package_id) {
          readOnlyStage = "package_binding";
          preparation = await env.DB.prepare(`SELECT p.package,p.digest FROM application_packages p
            JOIN records j ON j.id=p.job_id AND j.user_id=p.user_id AND j.revision=p.job_revision
            JOIN records r ON r.id=p.profile_id AND r.user_id=p.user_id AND r.revision=p.profile_revision
            WHERE p.id=? AND p.user_id=? AND p.status='approved' AND p.expires_at>? AND json_extract(j.data,'$.source_url')=?`)
            .bind(input.package_id, input.user_id, new Date().toISOString(), destination).first();
          if (!preparation) throw new HttpError(409, "No current owned preparation package for this exact destination.");
        }
      }
      const now = new Date().toISOString();
      await env.DB.prepare("DELETE FROM executor_browser_leases WHERE expires_at<=?").bind(now).run();
      const lease = crypto.randomUUID();
      const acquired = await env.DB.prepare("INSERT INTO executor_browser_leases(id,expires_at) SELECT ?,? WHERE (SELECT count(*) FROM executor_browser_leases)<2 RETURNING id").bind(lease, new Date(Date.now() + 120000).toISOString()).first();
      if (!acquired) return Response.json({ status: "needs_user", reason: "Two isolated browser sessions are already running; no automatic retry." }, { status: 429 });
      leaseId = lease;
      if (input.operation !== "render" && !await claimInspectionBudget(env.DB)) return Response.json({ status: "needs_user", reason: "Global inspection/browser budget reached (10/day); no automatic retries." }, { status: 429 });
      browser = await launch(env.BROWSER, { guardrails: { allowedDomains: metadata ? [] : [new URL(destination).hostname] }, keep_alive: 60000, recording: false });
      deadline = setTimeout(() => { deadlineClose = browser!.close().catch(() => {}); }, 45000);
      const context = await browser.newContext({ javaScriptEnabled: input.operation === "render", serviceWorkers: "block", acceptDownloads: false, viewport: { width: 1280, height: 900 }, permissions: [] });
      context.setDefaultTimeout(10000);
      if (input.operation === "render") {
        if (!metadata) throw new Error("Missing inspected metadata");
        readOnlyStage = "native_http_boundary";
        if (!await verifyNativeHttpDenied(browser, `${env.FIXTURE_ORIGIN}/job-search/workspace/executor-fixture`)) throw new Error("Native HTTP deny boundary unverified");
        readOnlyStage = "anonymous_proxy_render";
        const rendered = await inspectGreenhouseRendered(context, metadata, fetch, true);
        readOnlyStage = "control_compilation";
        const plan = preparation ? await compileGreenhouseControlPlan(JSON.parse(preparation.package) as ApplicationPackage, metadata, rendered) : undefined;
        readOnlyStage = "source_recheck";
        if (preparation && !await env.DB.prepare("SELECT id FROM application_packages WHERE id=? AND user_id=? AND digest=? AND status='approved' AND expires_at>?")
          .bind(input.package_id!, input.user_id, preparation.digest, new Date().toISOString()).first()) throw new HttpError(409, "Preparation changed during rendered mapping.");
        const result = { rendered, ...(plan ? { control_plan: plan } : {}), live_submission_enabled: false };
        if (new TextEncoder().encode(JSON.stringify(result)).byteLength > 24000) throw new HttpError(413, "Rendered mapping exceeds bounded review size.");
        return Response.json(result);
      }
      if (input.operation === "inspect") {
        try { return Response.json({ form: await inspectBrowser(context, destination), live_submission_enabled: false }); }
        catch { return Response.json({ status: "needs_user", reason: "This opening has an authentication, challenge, redirect, sensitive question, unsupported form or untested ATS adapter. No applicant data was entered." }); }
      }
      if (input.operation === "fixture") {
        const form = await inspectBrowser(context, destination);
        const execution = await browser.newContext({ javaScriptEnabled: false, serviceWorkers: "block", acceptDownloads: false });
        const content = EXECUTOR_FIXTURE_DOCUMENT;
        return Response.json(await runBrowser(execution, form, { fields: [{ name: "name", value: "Fictional Candidate" }, { name: "email", value: "fixture@example.invalid" }], document: { name: "resume.txt", content, digest: await hash(content) } }, async () => true, env.FIXTURE_ORIGIN));
      }
      const id = input.id, userId = input.user_id, nonceHash = await hash(input.nonce);
      const result = await runBrowser(context, formSchema.parse(JSON.parse(row!.form)), payloadSchema.parse(JSON.parse(row!.payload)), async () => {
        const claimed = await env.DB.prepare(`UPDATE delegated_intents SET status='committing',updated_at=? WHERE id=? AND user_id=? AND nonce_hash=? AND status='running' AND expires_at>?
          AND NOT EXISTS(SELECT 1 FROM executor_controls WHERE user_id=? AND paused=1) RETURNING id`).bind(new Date().toISOString(), id, userId, nonceHash, new Date().toISOString(), userId).first();
        return Boolean(claimed);
      }, env.FIXTURE_ORIGIN);
      return Response.json(result);
    } catch (error) {
      if (operation === "takeover") return Response.json({ status: "needs_user", reason: "Takeover unavailable, changed or closing. Check its status; do not retry a start automatically.", diagnostic: error instanceof HttpError ? error.message : "private_transport_failure", execution_enabled: false }, { status: error instanceof HttpError ? error.status : 503 });
      if (operation === "render") return Response.json({ status: "needs_user", reason: "Public rendered verification stopped. No applicant data was entered; no automatic retry.", diagnostic: readOnlyStage, execution_enabled: false }, { status: error instanceof HttpError ? error.status : 503 });
      return Response.json(operation === "run" || operation === "fixture"
        ? { status: "uncertain", reason: "Browser service interrupted. Check the attempt; do not retry automatically." }
        : { status: "needs_user", reason: "Read-only inspection interrupted or destination unsupported. No applicant data was entered; no automatic retry." }, { status: 503 });
    } finally {
      clearTimeout(deadline);
      await deadlineClose;
      await browser?.close().catch(() => {});
      if (leaseId) await env.DB.prepare("DELETE FROM executor_browser_leases WHERE id=?").bind(leaseId).run().catch(() => {});
    }
  },
} satisfies ExportedHandler<ExecutorBindings>;
