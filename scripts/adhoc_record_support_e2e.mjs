import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";

const ODOO_BASE_URL = process.env.ODOO_BASE_URL || "http://127.0.0.1:8069";
const OUT_DIR = process.env.OUT_DIR || path.resolve("test-results/adhoc-record/es");

fs.mkdirSync(OUT_DIR, { recursive: true });

async function sleep(ms) {
    return new Promise((r) => setTimeout(r, ms));
}

async function sendChatAndWaitReply(page, question, prevAssistantCount) {
    const input = page
        .locator("#offcanvasAiSidebar textarea, #offcanvasAiSidebar .nlux-comp-composer textarea")
        .first();
    await input.waitFor({ state: "visible", timeout: 20000 });
    await input.click();
    await input.fill(question);
    await sleep(600);
    await input.press("Enter");

    const assistantMsgs = page.locator("#offcanvasAiSidebar .nlux-comp-chatItem--received");
    const deadline = Date.now() + 60000;
    let lastText = "";
    let stableCount = 0;

    while (Date.now() < deadline) {
        const count = await assistantMsgs.count().catch(() => 0);
        if (count > prevAssistantCount) {
            const text = (await assistantMsgs.nth(count - 1).innerText().catch(() => "")).trim();
            if (text && text.length > 20 && !/pensando|thinking|cargando/i.test(text)) {
                if (text === lastText) {
                    stableCount += 1;
                    if (stableCount >= 3) {
                        return { count, text };
                    }
                } else {
                    lastText = text;
                    stableCount = 0;
                }
            }
        }
        await sleep(800);
    }
    const finalCount = await assistantMsgs.count().catch(() => prevAssistantCount);
    const finalText =
        finalCount > prevAssistantCount
            ? (await assistantMsgs.nth(finalCount - 1).innerText().catch(() => "")).trim()
            : "";
    return { count: finalCount, text: finalText };
}

async function run() {
    const startTs = Date.now();
    const browser = await chromium.launch({ headless: true });
    const context = await browser.newContext({
        viewport: { width: 1440, height: 900 },
        ignoreHTTPSErrors: true,
        recordVideo: { dir: OUT_DIR, size: { width: 1440, height: 900 } },
    });
    const page = await context.newPage();

    const consoleErrors = [];
    page.on("console", (msg) => {
        if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    page.on("pageerror", (err) => consoleErrors.push(String(err)));

    const report = {
        odooVersion: "20.0",
        lang: "es_ES",
        ok: false,
        recordBarVisible: false,
        firstOrderRef: "",
        firstReply: "",
        secondOrderRef: "",
        secondReply: "",
        snapshotRpcCalls: [],
        consoleErrors: [],
    };

    page.on("response", async (resp) => {
        if (resp.url().includes("/ai_chat/record_snapshot")) {
            try {
                const body = await resp.json();
                report.snapshotRpcCalls.push({
                    status: resp.status(),
                    ok: body?.result?.ok,
                    model: body?.result?.model,
                    display_name: body?.result?.display_name,
                    state: body?.result?.state,
                    lines_count: body?.result?.lines_summary?.count ?? null,
                });
            } catch {}
        }
    });

    try {
        console.log("[ADHOC-E2E] Logging into Odoo 20.0 (es_ES)...");
        await page.goto(`${ODOO_BASE_URL}/web/login`, { waitUntil: "domcontentloaded", timeout: 60000 });
        await page.fill('input[name="login"]', "admin");
        await page.fill('input[name="password"]', "admin");
        await Promise.all([
            page.waitForURL(/\/odoo|\/web/, { timeout: 60000 }),
            page.click('button[type="submit"]'),
        ]);
        await page.waitForSelector(".o_main_navbar", { timeout: 60000 });
        await sleep(1500);

        // Navigate to Sales -> Quotations
        await page.goto(`${ODOO_BASE_URL}/odoo/sales`, { waitUntil: "domcontentloaded", timeout: 60000 });
        await page.waitForSelector(".o_list_view tbody tr.o_data_row", { timeout: 30000 });
        await sleep(1200);

        const trimSec = Math.max(0, (Date.now() - startTs) / 1000 - 0.5).toFixed(2);
        fs.writeFileSync(path.join(OUT_DIR, "trim_start_sec.txt"), `${trimSec}\n`);
        console.log(`[ADHOC-E2E] Trim start recorded at ${trimSec}s`);

        // Click a draft quotation row (Presupuesto) if present, else first row
        const draftRow = page
            .locator('.o_list_view tbody tr.o_data_row:has-text("Presupuesto")')
            .first();
        if (await draftRow.isVisible().catch(() => false)) {
            await draftRow.click();
        } else {
            await page.locator(".o_list_view tbody tr.o_data_row").first().click();
        }
        await page.waitForSelector(".o_form_view", { timeout: 20000 });
        await sleep(1500);

        report.firstOrderRef = (
            await page.locator('.o_form_view [name="name"], .o_breadcrumb .o_last_breadcrumb_item').first().innerText().catch(() => "")
        ).trim();
        console.log(`[ADHOC-E2E] Opened first order: ${report.firstOrderRef} (${page.url()})`);

        // Open AI Tutor sidebar
        const toggleBtn = page.locator("[data-ai-sidebar-toggle]").first();
        await toggleBtn.waitFor({ state: "visible", timeout: 20000 });
        await toggleBtn.click();
        await page.waitForSelector("#offcanvasAiSidebar.show, #offcanvasAiSidebar", { timeout: 20000 });
        await sleep(1800);

        // Dismiss onboarding if present
        const skipBtn = page.locator("#offcanvasAiSidebar .ai-onboard-skip").first();
        if (await skipBtn.isVisible().catch(() => false)) {
            await skipBtn.click();
            await sleep(1000);
        }

        // Verify "Leyendo registro abierto" bar is visible
        const recordBar = page.locator("#offcanvasAiSidebar .ai-chat-record-context-bar").first();
        report.recordBarVisible = await recordBar.isVisible().catch(() => false);
        console.log(`[ADHOC-E2E] Record context bar visible: ${report.recordBarVisible}`);
        await sleep(1000);

        const initialCount = await page
            .locator("#offcanvasAiSidebar .nlux-comp-chatItem--received")
            .count()
            .catch(() => 0);

        // Question 1: Ad-hoc diagnostic on open draft quotation
        const q1 = "¿Por qué no puedo facturar este presupuesto todavía?";
        console.log(`[ADHOC-E2E] Asking Q1: ${q1}`);
        const r1 = await sendChatAndWaitReply(page, q1, initialCount);
        report.firstReply = r1.text;
        console.log(`[ADHOC-E2E] Reply 1: ${r1.text}`);
        await sleep(2000);
        await page.screenshot({ path: path.join(OUT_DIR, "01_draft_quotation_diagnosis.png") });

        // Navigate to a different Sales Order (e.g. /odoo/sales/4) and reopen sidebar to test reactive live URL resId
        await page.goto(`${ODOO_BASE_URL}/odoo/sales/4`, { waitUntil: "domcontentloaded", timeout: 60000 });
        await page.waitForSelector(".o_form_view", { timeout: 20000 });
        await sleep(1500);
        const toggleBtn2 = page.locator("[data-ai-sidebar-toggle]").first();
        if (await toggleBtn2.isVisible().catch(() => false)) {
            await toggleBtn2.click();
            await page.waitForSelector("#offcanvasAiSidebar.show, #offcanvasAiSidebar", { timeout: 20000 });
            await sleep(1500);
        }
        report.secondOrderRef = (
            await page.locator('.o_form_view [name="name"], .o_breadcrumb .o_last_breadcrumb_item').first().innerText().catch(() => "")
        ).trim();
        console.log(`[ADHOC-E2E] Opened second order: ${report.secondOrderRef} (${page.url()})`);
        const countBeforeQ2 = await page
            .locator("#offcanvasAiSidebar .nlux-comp-chatItem--received")
            .count()
            .catch(() => 0);

        // Question 2: Ask about customer & total of the newly opened record
        const q2 = "¿Qué cliente y qué importe total tiene este pedido abierto?";
        console.log(`[ADHOC-E2E] Asking Q2: ${q2}`);
        const r2 = await sendChatAndWaitReply(page, q2, countBeforeQ2);
        report.secondReply = r2.text;
        console.log(`[ADHOC-E2E] Reply 2: ${r2.text}`);
        await sleep(2500);
        await page.screenshot({ path: path.join(OUT_DIR, "02_second_record_diagnosis.png") });

        const snapOk = report.snapshotRpcCalls.some((c) => c.ok === true && c.model === "sale.order");
        const notHijacked = !/quieres que hagamos un ejercicio|step[- ]by[- ]step exercise/i.test(
            report.firstReply
        );
        const notUnavailable =
            !/unavailable|no disponible|requires an https origin/i.test(report.firstReply) &&
            !/unavailable|no disponible|requires an https origin/i.test(report.secondReply);
        report.ok =
            report.recordBarVisible &&
            snapOk &&
            notHijacked &&
            notUnavailable &&
            report.firstReply.length > 30 &&
            report.secondReply.length > 20;
    } catch (err) {
        console.error("[ADHOC-E2E] Fatal error:", err);
        report.error = String(err);
        await page.screenshot({ path: path.join(OUT_DIR, "error.png") }).catch(() => {});
    } finally {
        report.consoleErrors = consoleErrors.slice(0, 30);
        fs.writeFileSync(path.join(OUT_DIR, "report.json"), JSON.stringify(report, null, 2));
        await context.close();
        await browser.close();
    }

    console.log("[ADHOC-E2E] Final report:", JSON.stringify(report, null, 2));
    if (!report.ok) {
        process.exitCode = 1;
    }
}

run();
