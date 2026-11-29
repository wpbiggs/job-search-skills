import type { Browser } from "@cloudflare/playwright";

export function isNativeHttpGuardrailBlock(status: number, headers: Record<string, string>): boolean {
  return status === 403 && headers["cf-mitigated"] === "guardrails" && headers["cf-brapi-guardrails-reason"] === "not-in-allowlist";
}

/** Fresh context with NO interception: verify the platform, not our route handler, denies native HTTP. */
export async function verifyNativeHttpDenied(browser: Browser, ownedProbe: string): Promise<boolean> {
  const context = await browser.newContext({ javaScriptEnabled: false, serviceWorkers: "block", acceptDownloads: false, permissions: [] });
  try {
    const page = await context.newPage();
    const response = await page.goto(ownedProbe, { waitUntil: "domcontentloaded", timeout: 10000 });
    return Boolean(response && isNativeHttpGuardrailBlock(response.status(), response.headers()));
  } catch { return false; }
  finally { await context.close(); }
}
