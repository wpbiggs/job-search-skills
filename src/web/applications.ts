import { applicationQueue, canRecordHandoffReceipt, postingNeedsRecheck } from "../application-queue.ts";
import { escapeHtml as esc } from "../security.ts";

export function applicationsView(state: Parameters<typeof applicationQueue>[0]): string {
  const queue = applicationQueue(state);
  const cards = queue.map(item => {
    const handoff = item.handoff;
    let action = item.reviewable ? "Review application materials" : "Open job & next steps";
    if (handoff?.status === "approved") action = "Go to approved handoff";
    if (handoff && canRecordHandoffReceipt(handoff)) {
      action = handoff.status === "stale" ? "Go to receipt for opened handoff" : "Continue handoff or record receipt";
    }
    return `<section class="box"><p class="eyebrow">${esc(item.job.data.company)}</p><h3>${esc(item.job.data.title)}</h3><p><span class="badge">${esc(item.label)}</span></p><p>${esc(item.detail)}</p><p class="muted">Posting checked as recorded: ${esc(item.job.data.checked_at)}${postingNeedsRecheck(item.job.data.checked_at) ? " — recheck required (over seven days old or invalid date)." : " — still recheck availability and any redirects before sharing data."}</p><button class="secondary" data-application-job="${esc(item.job.id)}"${handoff ? ` data-application-handoff="${esc(handoff.id)}"` : ""}>${action}</button></section>`;
  }).join("");
  return `<section class="box"><h2>Applications — your next action</h2><p>Discovery reports and drafts are not submissions. Use this queue to review materials, open an employer form yourself and record a real confirmation.</p><ol><li>Confirm your experience under My profile.</li><li>Recheck the live role and review the exact saved document and destination.</li><li>Download the reviewed text, open a manual handoff and complete the employer form yourself. Check accepted file formats; plain text is not a PDF résumé.</li><li>You handle authentication, sensitive answers, consent and final Submit. Return to Applications to find the opened handoff and record the employer confirmation.</li></ol><p><strong>No autonomous employer submission is enabled.</strong> Cloud browser tests are fictional and never appear as applications here. A ChatGPT schedule is separate: it is not connected to this workspace unless its tools actually save records.</p></section>${cards || '<section class="box"><h3>No saved opportunities yet</h3><p>Add a current employer posting under Jobs & drafts, or connect your assistant and ask it to save a sourced opportunity. Shared-chat reports are not imported automatically.</p><button data-go="jobs">Add a posting</button></section>'}`;
}
