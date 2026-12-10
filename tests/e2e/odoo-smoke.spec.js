const fs = require("node:fs");
const path = require("node:path");
const { test, expect } = require("@playwright/test");

const OUT_DIR = path.resolve(process.cwd(), "test-results", "e2e-smoke");

test.describe("Odoo Tutor live webclient smoke", () => {
  test("logs in, loads Odoo webclient with zero uncaught OWL/JS errors, and mounts Tutor UI", async ({
    page,
  }) => {
    fs.mkdirSync(OUT_DIR, { recursive: true });

    const pageErrors = [];
    const criticalConsoleErrors = [];

    page.on("pageerror", (err) => {
      pageErrors.push(String(err?.stack || err?.message || err));
    });

    page.on("console", (msg) => {
      if (msg.type() !== "error") return;
      const text = msg.text();
      // Ignore only expected offline WebSocket connection failures when backend WS is not running in CI.
      // Preserve application-level errors such as "[ai_ws] listener error" and unrelated resource failures.
      if (
        /websocket|ws:\/\/|wss:\/\/|ws_ticket|ERR_CONNECTION_REFUSED/i.test(text) &&
        !/\[ai_ws\]\s+listener error/i.test(text)
      ) {
        return;
      }
      criticalConsoleErrors.push(text);
    });

    const login = process.env.ODOO_LOGIN || "admin";
    const password = process.env.ODOO_PASSWORD || "admin";

    await page.goto("/web/login", { waitUntil: "domcontentloaded" });
    await page.locator('input[name="login"]').fill(login);
    await page.locator('input[name="password"]').fill(password);
    await Promise.all([
      page.waitForURL((url) => !url.pathname.includes("/web/login"), { timeout: 30000 }),
      page.locator('button[type="submit"]').click(),
    ]);

    await expect(page.locator(".o_web_client")).toBeVisible({ timeout: 30000 });
    await page.waitForTimeout(2000);

    await page.screenshot({
      path: path.join(OUT_DIR, "01-odoo-webclient-loaded.png"),
      fullPage: true,
    });

    // Verify the authenticated Odoo controller responds with valid WS configuration.
    const wsConfigResult = await page.evaluate(async () => {
      const resp = await fetch("/ai_chat/ws_config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", method: "call", params: {} }),
      });
      const data = await resp.json();
      return { status: resp.status, result: data?.result || null, error: data?.error || null };
    });

    expect(wsConfigResult.status).toBe(200);
    expect(wsConfigResult.error).toBeNull();
    expect(typeof wsConfigResult.result?.ws_base_url).toBe("string");
    expect(wsConfigResult.result.ws_base_url.length).toBeGreaterThan(0);

    // Verify Tutor sidebar/launcher assets mounted into the Odoo webclient DOM.
    const tutorSidebar = page.locator("#offcanvasAiSidebar");
    await expect(tutorSidebar).toBeAttached({ timeout: 15000 });

    const launcherBtn = page.locator('button[data-ai-sidebar-toggle="1"]');
    await expect(launcherBtn).toBeVisible({ timeout: 15000 });
    await launcherBtn.click();
    await expect(tutorSidebar).toBeVisible({ timeout: 10000 });
    await expect(tutorSidebar).toHaveClass(/\bshow\b/, { timeout: 10000 });
    await page.screenshot({
      path: path.join(OUT_DIR, "02-tutor-sidebar-opened.png"),
      fullPage: true,
    });

    expect(pageErrors, `Uncaught page errors:\n${pageErrors.join("\n")}`).toEqual([]);
    expect(
      criticalConsoleErrors,
      `Critical console errors:\n${criticalConsoleErrors.join("\n")}`,
    ).toEqual([]);
  });
});
