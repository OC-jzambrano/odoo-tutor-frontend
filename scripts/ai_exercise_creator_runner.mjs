import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";

const BASE_URL = (process.env.ODOO_BASE_URL || "https://ci-demo.odoo-tutor.example").replace(/\/$/, "");
const BACKEND_URL = (process.env.TUTOR_BACKEND_URL || "").replace(/\/$/, "");
const API_KEY = process.env.TUTOR_BACKEND_API_KEY || "";
const LOGIN = process.env.ODOO_LOGIN || "admin";
const PASSWORD = process.env.ODOO_PASSWORD || "admin";
const SCENARIO_ID = (process.env.SCENARIO_ID || "01_purchase_rfq_en").trim();
const PROMPT = (process.env.EXERCISE_PROMPT || "").trim();
const MODULE = (process.env.EXERCISE_MODULE || "purchase").trim();
const DEMO_LANG = (process.env.DEMO_LANG || "en_US").trim();
const LANG_SHORT = DEMO_LANG.startsWith("es") ? "es" : "en";
const APP_MENU_XMLID = (process.env.APP_MENU_XMLID || "").trim();
const OUT_DIR = process.env.OUT_DIR || path.resolve(`test-results/ai-creator/${SCENARIO_ID}`);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const cssAttr = (v) => JSON.stringify(String(v));
const isLoopbackUrl = (raw) => {
    try {
        const u = new URL(raw);
        return u.hostname === "127.0.0.1" || u.hostname === "localhost" || u.hostname === "::1";
    } catch {
        return false;
    }
};
const IGNORE_HTTPS_ERRORS = process.env.IGNORE_HTTPS_ERRORS === "1" || isLoopbackUrl(BASE_URL);
const MAX_TOTAL_SELF_HEALS = 6;
const MAX_DRAFT_STEPS = 20;

if (!BACKEND_URL || !API_KEY || !PROMPT) {
    console.error("Missing required env vars: TUTOR_BACKEND_URL, TUTOR_BACKEND_API_KEY, EXERCISE_PROMPT");
    process.exit(1);
}
if (!/^https?:\/\//i.test(BACKEND_URL)) {
    console.error(`Invalid TUTOR_BACKEND_URL scheme (must be http:// or https://): ${BACKEND_URL}`);
    process.exit(1);
}

async function callCreatorApi(endpoint, payload) {
    const timeoutMs = endpoint.includes("compile") ? 90_000 : 45_000;
    const res = await fetch(`${BACKEND_URL}${endpoint}`, {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            "X-API-Key": API_KEY,
        },
        body: JSON.stringify(payload),
        redirect: "error",
        signal: AbortSignal.timeout(timeoutMs),
    });
    const text = await res.text();
    if (!res.ok) {
        throw new Error(`${endpoint} failed (${res.status}): ${text.slice(0, 300)}`);
    }
    try {
        return JSON.parse(text);
    } catch (err) {
        throw new Error(`${endpoint} returned non-JSON (${res.status}): ${text.slice(0, 200)} (${err?.message || err})`);
    }
}

async function captureJpegDataUri(page, quality = 48) {
    try {
        const buf = await page.screenshot({ type: "jpeg", quality });
        if (buf.length > 340 * 1024) {
            const smaller = await page.screenshot({ type: "jpeg", quality: 30 });
            if (smaller.length > 340 * 1024) return null;
            return `data:image/jpeg;base64,${smaller.toString("base64")}`;
        }
        return `data:image/jpeg;base64,${buf.toString("base64")}`;
    } catch {
        return null;
    }
}

async function setHudPill(page, text, accent = "#111827") {
    await page.evaluate(
        ({ label, bg }) => {
            let el = document.getElementById("odoo-tutor-creator-hud");
            if (!el) {
                el = document.createElement("div");
                el.id = "odoo-tutor-creator-hud";
                el.setAttribute("data-ai-tutor-ignore-event", "true");
                Object.assign(el.style, {
                    position: "fixed",
                    top: "52px",
                    left: "50%",
                    transform: "translateX(-50%)",
                    zIndex: "99999",
                    padding: "7px 16px",
                    borderRadius: "999px",
                    color: "#ffffff",
                    fontFamily: "Inter, system-ui, -apple-system, sans-serif",
                    fontSize: "13px",
                    fontWeight: "600",
                    boxShadow: "0 10px 25px rgba(0, 0, 0, 0.25)",
                    border: "1px solid rgba(255, 255, 255, 0.18)",
                    pointerEvents: "none",
                    maxWidth: "85vw",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                });
                document.body.appendChild(el);
            }
            el.style.background = bg;
            el.textContent = label;
            el.style.opacity = label ? "1" : "0";
        },
        { label: text, bg: accent }
    );
}

async function loginAndOpenApp(page, appXmlid) {
    await page.goto(`${BASE_URL}/web/login`, { waitUntil: "domcontentloaded", timeout: 60000 });
    await page.fill('input[name="login"]', LOGIN);
    await page.fill('input[name="password"]', PASSWORD);
    await page.click('button[type="submit"]');
    await page.waitForSelector(".o_main_navbar", { timeout: 60000 });
    await sleep(1200);

    // Dismiss tutor onboarding if visible
    const skipBtn = page.locator("button:has-text('Omitir por ahora'), button:has-text('Skip for now')").first();
    if (await skipBtn.isVisible().catch(() => false)) {
        await skipBtn.click({ timeout: 2500 }).catch(() => {});
        await sleep(500);
    }
    const closeBtn = page.locator("#offcanvasAiSidebar .ai-sidebar-close, #offcanvasAiSidebar .btn-close").first();
    if (await closeBtn.isVisible().catch(() => false)) {
        await closeBtn.click({ timeout: 2000 }).catch(() => {});
        await sleep(400);
    }
    await page.keyboard.press("Escape").catch(() => {});
    await sleep(300);

    if (appXmlid) {
        const appsBtn = page.locator('button[title="Menú de inicio"], button[title="Home Menu"], .o_navbar_apps_menu button').first();
        await appsBtn.waitFor({ state: "visible", timeout: 15000 });
        await appsBtn.click();
        await sleep(350);
        const appItem = page.locator(`[data-menu-xmlid=${cssAttr(appXmlid)}]`).first();
        await appItem.waitFor({ state: "visible", timeout: 15000 });
        await appItem.click();
        await sleep(1600);
    }
}

async function observeScreen(page, { includeScreenshot = true } = {}) {
    const domObs = await page.evaluate(() => {
        const clean = (s, n = 120) =>
            String(s || "")
                .replace(/\s+/g, " ")
                .trim()
                .slice(0, n);
        const isVisible = (el) => {
            if (!el || el.closest('[data-ai-tutor-ignore-event="true"], #offcanvasAiSidebar')) return false;
            const r = el.getBoundingClientRect();
            if (r.width < 2 || r.height < 2) return false;
            const st = window.getComputedStyle(el);
            return st.visibility !== "hidden" && st.display !== "none" && st.opacity !== "0";
        };

        // Clear previous index tags
        document.querySelectorAll("[data-ai-creator-idx]").forEach((el) => el.removeAttribute("data-ai-creator-idx"));

        const elements = [];
        const seen = new Set();
        const pushEl = (el, meta) => {
            if (!el || seen.has(el) || elements.length >= 60 || !isVisible(el)) return;
            seen.add(el);
            const index = elements.length;
            el.setAttribute("data-ai-creator-idx", String(index));
            elements.push({ index, ...meta });
        };

        // 1. Active modal/dialog buttons & inputs first
        const modal = Array.from(document.querySelectorAll(".modal.show .modal-content, .o_dialog .modal-content")).find(
            (m) => isVisible(m)
        );
        let activeModalTitle = null;
        let errorDialogText = null;
        if (modal) {
            activeModalTitle = clean(modal.querySelector(".modal-title")?.textContent, 120) || "Dialog";
            if (
                modal.closest(".o_error_dialog, .o_warning_dialog, .o_dialog_warning") ||
                modal.querySelector(".o_error_dialog, .o_warning_dialog, .o_dialog_warning")
            ) {
                errorDialogText = clean(modal.querySelector(".modal-body")?.textContent || modal.textContent, 260);
            }
            modal.querySelectorAll(".modal-footer button, .o_form_button_save").forEach((btn) => {
                pushEl(btn, {
                    kind: "modal_button",
                    label: clean(btn.textContent, 80),
                    name: clean(btn.getAttribute("name"), 80) || null,
                    xmlid: null,
                    field_type: null,
                    current_value: null,
                    is_active: btn.classList.contains("btn-primary"),
                });
            });
            modal.querySelectorAll(".o_field_widget[name]").forEach((w) => {
                const inp = w.querySelector("input, textarea, select");
                if (!inp || !isVisible(inp)) return;
                const name = clean(w.getAttribute("name"), 80);
                const lblEl = inp.id ? modal.querySelector(`label[for="${CSS.escape(inp.id)}"]`) : null;
                const label = clean(lblEl?.textContent || inp.placeholder || name, 80);
                const isM2o = w.classList.contains("o_field_many2one") || Boolean(w.querySelector(".o-autocomplete"));
                const isChk = inp.type === "checkbox";
                pushEl(inp, {
                    kind: isChk ? "checkbox" : "field",
                    label,
                    name,
                    xmlid: null,
                    field_type: isM2o ? "many2one" : isChk ? "checkbox" : inp.type || "text",
                    current_value: isChk ? String(Boolean(inp.checked)) : clean(inp.value, 80),
                    is_active: false,
                });
            });
        }

        // 2. Open dropdown items (if any)
        document.querySelectorAll(".o-dropdown--menu .dropdown-item, .dropdown-menu.show .dropdown-item").forEach((item) => {
            pushEl(item, {
                kind: "dropdown_item",
                label: clean(item.textContent, 80),
                name: null,
                xmlid: clean(item.getAttribute("data-menu-xmlid"), 120) || null,
                field_type: null,
                current_value: null,
                is_active: false,
            });
        });

        // 3. Control panel & Form action buttons
        const btnSelectors = [
            "button.o_list_button_add",
            "button.o-kanban-button-new",
            ".o_form_button_save",
            ".o_statusbar_buttons button",
            ".o_form_view button[name]",
            ".o_field_x2many_list_row_add a",
            ".o_kanban_quick_create button.o_kanban_add",
        ];
        document.querySelectorAll(btnSelectors.join(", ")).forEach((btn) => {
            const label = clean(btn.textContent || btn.getAttribute("title") || btn.getAttribute("aria-label"), 80);
            const name = clean(btn.getAttribute("name"), 80) || (btn.classList.contains("o_form_button_save") ? "form.save" : btn.classList.contains("o_list_button_add") || btn.classList.contains("o-kanban-button-new") ? "list.create" : null);
            if (!label && !name) return;
            pushEl(btn, {
                kind: "button",
                label: label || name,
                name,
                xmlid: null,
                field_type: null,
                current_value: null,
                is_active: btn.classList.contains("btn-primary"),
            });
        });

        // 4. Visible form fields (including one2many inline row inputs!)
        document.querySelectorAll(".o_form_view .o_field_widget[name], .o_kanban_quick_create .o_field_widget[name]").forEach((w) => {
            if (modal && modal.contains(w)) return;
            const inp = w.querySelector("input, textarea, select");
            if (!inp || !isVisible(inp)) return;
            const name = clean(w.getAttribute("name"), 80);
            if (!name || name === "id") return;
            const lblEl = inp.id ? document.querySelector(`label[for="${CSS.escape(inp.id)}"]`) : null;
            const wrapLbl = w.closest(".o_wrap_field, tr")?.querySelector(".o_form_label, label");
            const label = clean(lblEl?.textContent || wrapLbl?.textContent || inp.placeholder || name, 80);
            const isM2o = w.classList.contains("o_field_many2one") || Boolean(w.querySelector(".o-autocomplete"));
            const isChk = inp.type === "checkbox";
            pushEl(inp, {
                kind: isChk ? "checkbox" : "field",
                label,
                name,
                xmlid: null,
                field_type: isM2o ? "many2one" : isChk ? "checkbox" : inp.type || "text",
                current_value: isChk ? String(Boolean(inp.checked)) : clean(inp.value, 80),
                is_active: false,
            });
        });

        // 5. Form notebook tabs
        document.querySelectorAll(".o_form_view .o_notebook .nav-link").forEach((tab) => {
            pushEl(tab, {
                kind: "tab",
                label: clean(tab.textContent, 80),
                name: clean(tab.getAttribute("name"), 80) || null,
                xmlid: null,
                field_type: null,
                current_value: null,
                is_active: tab.classList.contains("active"),
            });
        });

        // 6. Top navbar section menus
        document.querySelectorAll(".o_menu_sections button, .o_menu_sections a[data-menu-xmlid]").forEach((m) => {
            pushEl(m, {
                kind: "menu",
                label: clean(m.textContent, 80),
                name: null,
                xmlid: clean(m.getAttribute("data-menu-xmlid"), 120) || null,
                field_type: null,
                current_value: null,
                is_active: false,
            });
        });

        // 7. First 3 Kanban / List records (when no form view is open)
        if (!document.querySelector(".o_form_view")) {
            let rCount = 0;
            document.querySelectorAll(".o_kanban_record, .o_data_row").forEach((row) => {
                if (rCount >= 3 || !isVisible(row)) return;
                rCount += 1;
                const titleEl = row.querySelector(
                    ".o_kanban_record_title, .o_primary, strong, span.fw-bold, td.o_data_cell"
                );
                const rowLabel = clean(titleEl?.textContent || row.textContent, 80);
                pushEl(row, {
                    kind: "row",
                    label: rowLabel,
                    name: null,
                    xmlid: null,
                    field_type: null,
                    current_value: null,
                    is_active: false,
                });
            });
        }

        // Metadata
        const breadcrumbs = Array.from(
            document.querySelectorAll(".o_breadcrumb .breadcrumb-item, .o_last_breadcrumb_item"),
            (el) => clean(el.textContent, 80)
        )
            .filter(Boolean)
            .join(" / ");
        const statusPills = Array.from(
            document.querySelectorAll(".o_statusbar_status button, .o_statusbar_status .o_arrow_button"),
            (el) => {
                const txt = clean(el.textContent, 40);
                const act =
                    el.classList.contains("o_arrow_button_current") ||
                    el.classList.contains("btn-primary") ||
                    el.getAttribute("aria-checked") === "true" ||
                    el.getAttribute("aria-current") === "step";
                return txt ? (act ? `[ACTIVE] ${txt}` : txt) : "";
            }
        ).filter(Boolean);

        const viewType = document.querySelector(".o_form_view")
            ? "form"
            : document.querySelector(".o_list_view")
              ? "list"
              : document.querySelector(".o_kanban_view")
                ? "kanban"
                : null;

        let model = null;
        try {
            const urlObj = new URL(window.location.href);
            const pathSegs = urlObj.pathname.split("/").filter(Boolean);
            const mParam = urlObj.searchParams.get("model");
            if (mParam) model = mParam;
            else if (pathSegs.length >= 2) model = pathSegs[1];
        } catch {}

        return {
            url: window.location.href.slice(0, 400),
            model,
            view_type: viewType,
            breadcrumbs: breadcrumbs.slice(0, 300),
            active_modal_title: activeModalTitle,
            error_dialog_text: errorDialogText,
            status_pills: statusPills.slice(0, 12),
            elements,
        };
    });

    const screenshot = includeScreenshot ? await captureJpegDataUri(page) : null;
    return {
        ...domObs,
        screenshot_data_uri: screenshot,
    };
}

async function executeDomAction(page, observation, action) {
    if (action.element_index == null) {
        throw new Error(`Action ${action.action_type} missing element_index`);
    }
    const candidate = observation.elements[action.element_index];
    if (!candidate) {
        throw new Error(`Invalid element_index ${action.element_index}`);
    }
    const loc = page.locator(`[data-ai-creator-idx="${action.element_index}"]`).first();
    await loc.waitFor({ state: "visible", timeout: 8000 });

    if (action.action_type === "click") {
        const isKanbanAdd = await loc.evaluate((el) => Boolean(el.closest(".o_kanban_quick_create") && el.classList.contains("o_kanban_add"))).catch(() => false);
        const isActionBtn = Boolean(candidate.name && candidate.kind === "button");
        await loc.click({ timeout: 8000 });
        await sleep(isActionBtn ? 1800 : 1000);
        await page.waitForSelector(".o_loading_indicator", { state: "hidden", timeout: 6000 }).catch(() => {});
        await sleep(400);
        if (isKanbanAdd) {
            // Odoo 19 Kanban Quick-Create saves the card and auto-opens a brand-new empty quick-create form.
            // Dismiss the empty second form if no error appeared so the newly created card is cleanly visible.
            const hasErr = await page.locator(".o_error_dialog, .o_warning_dialog, .o_notification.border-danger, .o_field_invalid").first().isVisible().catch(() => false);
            const quickCreate = page.locator(".o_kanban_quick_create").first();
            if (!hasErr && (await quickCreate.isVisible().catch(() => false))) {
                await page.keyboard.press("Escape").catch(() => {});
                await sleep(500);
            }
        }
    } else if (action.action_type === "fill") {
        const tag = await loc.evaluate((el) => el.tagName.toLowerCase()).catch(() => "input");
        if (tag === "select") {
            await loc.selectOption({ label: String(action.value ?? "") }).catch(async () => {
                await loc.selectOption(String(action.value ?? "")).catch(async () => {
                    await loc.selectOption({ index: 1 });
                });
            });
            await sleep(500);
        } else {
            await loc.click({ timeout: 6000 });
            await loc.fill(String(action.value ?? ""));
            await loc.evaluate((el) => {
                el.dispatchEvent(new Event("input", { bubbles: true }));
                el.dispatchEvent(new Event("change", { bubbles: true }));
            }).catch(() => {});
            await loc.press("Tab").catch(() => {});
            await sleep(500);
        }
    } else if (action.action_type === "select_many2one") {
        await loc.click({ timeout: 6000 });
        if (action.value) {
            await loc.fill(String(action.value));
        }
        await sleep(750);
        const opt = page
            .locator(".ui-autocomplete .ui-menu-item a, .o-autocomplete--dropdown-item")
            .filter({ hasNotText: /Search More|Create|Buscar más|Crear/i })
            .first();
        if (await opt.isVisible().catch(() => false)) {
            await opt.click({ timeout: 6000 });
        } else {
            await loc.press("ArrowDown").catch(() => {});
            await loc.press("Enter").catch(() => {});
        }
        await sleep(600);
    } else if (action.action_type === "checkbox") {
        await loc.click({ timeout: 6000 });
        await sleep(450);
    } else if (action.action_type === "press_enter") {
        await loc.click({ timeout: 6000 });
        if (action.value) await loc.fill(String(action.value));
        await loc.press("Enter");
        await sleep(800);
    }

    // Check if an Odoo error dialog popped up after executing
    const errModal = page.locator(".o_error_dialog, .o_warning_dialog, .o_dialog_warning").first();
    if (await errModal.isVisible().catch(() => false)) {
        const errText = (await errModal.textContent().catch(() => ""))?.trim()?.slice(0, 200) || "Odoo error dialog";
        const okBtn = page.locator(".modal .btn-primary, .o_dialog .btn-primary").first();
        if (await okBtn.isVisible().catch(() => false)) {
            await okBtn.click().catch(() => {});
            await sleep(400);
        }
        return { succeeded: false, error: errText, candidate };
    }
    return { succeeded: true, error: null, candidate };
}

async function showClickRipple(page, loc) {
    try {
        await loc.scrollIntoViewIfNeeded({ timeout: 2000 }).catch(() => {});
        const box = await loc.boundingBox({ timeout: 2000 });
        if (!box) return;
        const cx = Math.round(box.x + box.width / 2);
        const cy = Math.round(box.y + box.height / 2);
        await page.mouse.move(cx, cy, { steps: 10 }).catch(() => {});
        await page.evaluate(
            ({ x, y }) => {
                let cursor = document.getElementById("odoo-tutor-demo-cursor");
                if (!cursor) {
                    cursor = document.createElement("div");
                    cursor.id = "odoo-tutor-demo-cursor";
                    cursor.setAttribute("data-ai-tutor-ignore-event", "true");
                    Object.assign(cursor.style, {
                        position: "fixed",
                        width: "18px",
                        height: "18px",
                        borderRadius: "50%",
                        background: "rgba(37, 99, 235, 0.85)",
                        border: "2.5px solid #ffffff",
                        boxShadow: "0 2px 10px rgba(37, 99, 235, 0.55)",
                        pointerEvents: "none",
                        zIndex: "999999",
                        transform: "translate(-50%, -50%)",
                        transition: "left 0.25s ease, top 0.25s ease",
                    });
                    document.body.appendChild(cursor);
                }
                cursor.style.left = `${x}px`;
                cursor.style.top = `${y}px`;

                const ring = document.createElement("div");
                ring.setAttribute("data-ai-tutor-ignore-event", "true");
                Object.assign(ring.style, {
                    position: "fixed",
                    left: `${x}px`,
                    top: `${y}px`,
                    width: "44px",
                    height: "44px",
                    borderRadius: "50%",
                    border: "3px solid #2563eb",
                    background: "rgba(37, 99, 235, 0.18)",
                    pointerEvents: "none",
                    zIndex: "999998",
                    transform: "translate(-50%, -50%) scale(0.5)",
                    opacity: "1",
                    transition: "transform 0.55s ease-out, opacity 0.55s ease-out",
                });
                document.body.appendChild(ring);
                void ring.offsetWidth;
                requestAnimationFrame(() => {
                    ring.style.transform = "translate(-50%, -50%) scale(1.45)";
                    ring.style.opacity = "0";
                });
                setTimeout(() => ring.remove(), 650);
            },
            { x: cx, y: cy }
        );
        await sleep(650);
    } catch {}
}

async function assertNoOdooErrorDialog(page) {
    const errModal = page.locator(".o_error_dialog, .o_warning_dialog, .o_dialog_warning").first();
    if (await errModal.isVisible().catch(() => false)) {
        const errText = (await errModal.textContent().catch(() => ""))?.trim()?.slice(0, 220) || "Odoo error dialog";
        const okBtn = page.locator(".modal .btn-primary, .o_dialog .btn-primary").first();
        if (await okBtn.isVisible().catch(() => false)) {
            await okBtn.click().catch(() => {});
            await sleep(400);
        }
        throw new Error(`Odoo error dialog: ${errText}`);
    }
}

async function executeCompiledStepInDryRun(page, step, valueByStepIdx) {
    const t = step.target || {};
    const label = (t.label || "").trim();
    const key = (t.target_key || "").trim();
    const field = (t.field || "").trim();

    if (t.action === "change") {
        const activeModal = page.locator(".modal.show .modal-content, .o_dialog .modal-content").first();
        const modalVisible = await activeModal.isVisible().catch(() => false);
        const scope = modalVisible ? activeModal : page;
        const fieldSelector = field ? `.o_field_widget[name=${cssAttr(field)}]` : ".o_field_widget";
        let widget = scope.locator(`${fieldSelector}:visible`).first();
        if (!(await widget.isVisible().catch(() => false)) && modalVisible) {
            widget = page.locator(`${fieldSelector}:visible`).first();
        }
        const inp = widget.locator("input:visible, textarea:visible, select:visible").first();
        await inp.waitFor({ state: "visible", timeout: 8000 });
        const tag = await inp.evaluate((el) => el.tagName.toLowerCase()).catch(() => "input");
        const isChk = (await inp.getAttribute("type")) === "checkbox";
        const isM2o = await widget
            .evaluate((el) => el.classList.contains("o_field_many2one") || Boolean(el.querySelector(".o-autocomplete")))
            .catch(() => false);
        const val = valueByStepIdx ?? "Demo Value";

        await showClickRipple(page, inp);
        if (tag === "select") {
            await inp.selectOption({ label: String(val) }).catch(async () => {
                await inp.selectOption(String(val)).catch(async () => {
                    await inp.selectOption({ index: 1 });
                });
            });
            await sleep(450);
        } else if (isChk) {
            await inp.click();
            await sleep(400);
        } else if (isM2o) {
            await inp.click();
            if (val && val !== "Demo Value") await inp.fill(String(val));
            await sleep(750);
            const opt = page
                .locator(".ui-autocomplete .ui-menu-item a, .o-autocomplete--dropdown-item")
                .filter({ hasNotText: /Search More|Create|Buscar más|Crear/i })
                .first();
            if (await opt.isVisible().catch(() => false)) {
                await showClickRipple(page, opt);
                await opt.click();
            } else {
                await inp.press("ArrowDown").catch(() => {});
                await inp.press("Enter").catch(() => {});
            }
            await sleep(600);
        } else {
            await inp.click();
            await inp.fill(String(val));
            await inp.press("Tab").catch(() => {});
            await sleep(450);
        }
        await assertNoOdooErrorDialog(page);
        return true;
    }

    // Click action: try xmlid -> button[name] -> special keys -> safe hasText filter
    const candidates = [];
    if (key && key.includes(".") && key !== "form.save" && key !== "list.create") {
        candidates.push(page.locator(`[data-menu-xmlid=${cssAttr(key)}]`).first());
    }
    if (key === "form.save") {
        candidates.push(page.locator(".o_form_button_save").first());
    }
    if (key === "list.create") {
        candidates.push(page.locator("button.o_list_button_add, button.o-kanban-button-new").first());
    }
    if (key && !key.includes(".")) {
        candidates.push(page.locator(`button[name=${cssAttr(key)}]`).first());
    }
    if (label) {
        const shortLabel = label.split(/\n/)[0].trim().slice(0, 40);
        candidates.push(page.locator("button").filter({ hasText: label }).first());
        candidates.push(page.locator("a.dropdown-item").filter({ hasText: label }).first());
        candidates.push(page.locator(".o_field_x2many_list_row_add a").filter({ hasText: label }).first());
        candidates.push(page.locator(".o_notebook .nav-link").filter({ hasText: label }).first());
        candidates.push(page.locator(".o_kanban_record").filter({ hasText: shortLabel }).first());
        candidates.push(page.locator(".o_data_row").filter({ hasText: shortLabel }).first());
    }
    if (t.kind === "record" || t.kind === "row") {
        candidates.push(page.locator(".o_kanban_record, .o_data_row").first());
    }

    for (const loc of candidates) {
        if (await loc.isVisible().catch(() => false)) {
            await showClickRipple(page, loc);
            await loc.click({ timeout: 6000 });
            await sleep(1400);
            await page.waitForSelector(".o_loading_indicator", { state: "hidden", timeout: 6000 }).catch(() => {});
            await assertNoOdooErrorDialog(page);
            return true;
        }
    }
    throw new Error(`Could not find visible target (key=${key}, field=${field}, label=${label})`);
}

async function main() {
    fs.mkdirSync(OUT_DIR, { recursive: true });
    console.log(`\n=== AI EXERCISE CREATOR BENCHMARK: ${SCENARIO_ID} (${MODULE}, ${DEMO_LANG}) ===`);

    // ---------------------------------------------------------
    // STAGE 1: PLAN WITH SEALED GOLDEN DATASET FEW-SHOTS
    // ---------------------------------------------------------
    const blueprint = await callCreatorApi("/ai-creator/plan", {
        prompt: PROMPT,
        module: MODULE,
        odoo_version: process.env.ODOO_VERSION || "20",
        lang: LANG_SHORT,
        max_steps: 10,
        include_golden_examples: true,
    });
    console.log(`[Stage 1] Blueprint: "${blueprint.title}" (goldens=${blueprint.golden_example_ids?.length || 0})`);

    const browser = await chromium.launch({ headless: true });
    let rawSteps = [];
    let history = [];
    let recordedValues = new Map();
    let finalScreenshot = null;
    let ormOraclePassed = true;
    let compiled = null;

    try {
        for (let exploreAttempt = 1; exploreAttempt <= 2; exploreAttempt++) {
            rawSteps = [];
            history = [];
            recordedValues = new Map();
            finalScreenshot = null;
            ormOraclePassed = true;

            // ---------------------------------------------------------
            // STAGE 2: LIVE ODOO EXPLORER
            // ---------------------------------------------------------
            const exploreCtx = await browser.newContext({
                viewport: { width: 1600, height: 900 },
                ignoreHTTPSErrors: IGNORE_HTTPS_ERRORS,
            });
            try {
                const explorePage = await exploreCtx.newPage();
                await loginAndOpenApp(explorePage, APP_MENU_XMLID || blueprint.app_menu_xmlid || "");

                const maxExploreSteps = 12;
                for (let stepNum = 1; stepNum <= maxExploreSteps; stepNum++) {
                    const obs = await observeScreen(explorePage, { includeScreenshot: true });
                    const decision = await callCreatorApi("/ai-creator/decide-action", {
                        blueprint,
                        observation: obs,
                        history,
                        remaining_steps: maxExploreSteps - stepNum + 1,
                    });
                    console.log(
                        `[Stage 2 · Attempt ${exploreAttempt} · Step ${stepNum}] ${decision.action_type} idx=${decision.element_index} val=${decision.value ?? ""} -> "${decision.instruction}"`
                    );

                    if (decision.action_type === "done") {
                        finalScreenshot = obs.screenshot_data_uri;
                        break;
                    }
                    if (decision.action_type === "backtrack" || decision.element_index == null) {
                        history.push({
                            step_num: stepNum,
                            action_type: decision.action_type,
                            label: "",
                            succeeded: false,
                            error: "No valid element_index chosen",
                        });
                        continue;
                    }

                    const safeVal = decision.value != null ? String(decision.value).slice(0, 160) : null;
                    let execRes;
                    try {
                        execRes = await executeDomAction(explorePage, obs, decision);
                    } catch (err) {
                        history.push({
                            step_num: stepNum,
                            action_type: decision.action_type,
                            label: obs.elements[decision.element_index]?.label || "",
                            value: safeVal,
                            succeeded: false,
                            error: String(err?.message || err).slice(0, 200),
                        });
                        continue;
                    }

                    history.push({
                        step_num: stepNum,
                        action_type: decision.action_type,
                        label: execRes.candidate.label || "",
                        value: safeVal,
                        succeeded: execRes.succeeded,
                        error: execRes.error,
                    });

                    const postSs = decision.is_business_milestone ? await captureJpegDataUri(explorePage) : null;
                    const mappedAction =
                        decision.action_type === "fill" ||
                        decision.action_type === "select_many2one" ||
                        decision.action_type === "checkbox"
                            ? "change"
                            : "click";
                    const mappedKind =
                        execRes.candidate.kind === "menu" || execRes.candidate.kind === "dropdown_item"
                            ? "menu"
                            : execRes.candidate.kind === "tab"
                              ? "tab"
                              : execRes.candidate.kind === "row"
                                ? "record"
                                : mappedAction === "change"
                                  ? "field"
                                  : "button";

                    const stepKeyTag = (execRes.candidate.xmlid || execRes.candidate.name || execRes.candidate.label || "").trim();
                    if (stepKeyTag && decision.value != null) {
                        recordedValues.set(stepKeyTag, decision.value);
                    }

                    rawSteps.push({
                        action: mappedAction,
                        instruction: decision.instruction || `${mappedAction} ${execRes.candidate.label}`,
                        model: obs.model || blueprint.business_oracle?.expected_model || null,
                        field: mappedAction === "change" ? execRes.candidate.name : null,
                        target_key: execRes.candidate.xmlid || execRes.candidate.name || null,
                        label: execRes.candidate.label || execRes.candidate.name || null,
                        kind: mappedKind,
                        value_mode: mappedAction === "change" ? "non_empty" : null,
                        visual_checkpoint: Boolean(decision.is_business_milestone),
                        visual_criteria: decision.visual_criteria || null,
                        reference_screenshot: postSs,
                        succeeded: execRes.succeeded,
                        backtracked: false,
                    });
                }

                if (!finalScreenshot) {
                    finalScreenshot = await captureJpegDataUri(explorePage);
                }
                const finalErr = await explorePage
                    .locator(".o_error_dialog, .o_warning_dialog")
                    .first()
                    .isVisible()
                    .catch(() => false);
                ormOraclePassed = !finalErr && rawSteps.some((s) => s.succeeded);
            } finally {
                await exploreCtx.close();
            }

            // ---------------------------------------------------------
            // STAGE 3: COMPILE TRACE + BUSINESS ORACLE + QUALITY GATE
            // ---------------------------------------------------------
            compiled = await callCreatorApi("/ai-creator/compile", {
                blueprint,
                raw_steps: rawSteps.length ? rawSteps : [{ action: "click", instruction: "No steps", succeeded: false }],
                final_screenshot: finalScreenshot,
                orm_oracle_passed: ormOraclePassed,
                run_visual_oracle: true,
            });
            console.log(
                `[Stage 3 · Attempt ${exploreAttempt}] Compiled ok=${compiled.ok} score=${compiled.quality_score} steps=${compiled.draft?.steps?.length || 0} pruned=${compiled.pruned_step_count} oracle=${JSON.stringify(compiled.visual_oracle)}`
            );
            if (compiled.ok && compiled.draft?.steps?.length) {
                break;
            }
            if (exploreAttempt < 2) {
                console.log(`[Stage 3] Retrying exploration once after quality gate rejection...`);
            }
        }

        if (!compiled.ok || !compiled.draft?.steps?.length) {
            fs.writeFileSync(
                path.join(OUT_DIR, "report.json"),
                JSON.stringify({ scenario: SCENARIO_ID, passed: false, stage: "compile", compiled }, null, 2)
            );
            process.exitCode = 1;
            return;
        }

        // ---------------------------------------------------------
        // STAGE 4: CLEAN STUDENT DRY-RUN + SELF-HEALING (RECORDED!)
        // ---------------------------------------------------------
        const dryRunCtx = await browser.newContext({
            viewport: { width: 1600, height: 900 },
            ignoreHTTPSErrors: IGNORE_HTTPS_ERRORS,
            recordVideo: { dir: OUT_DIR, size: { width: 1600, height: 900 } },
        });
        const draftSteps = compiled.draft.steps.slice();
        let selfHeals = 0;
        let dryRunPassed = true;
        let failDetail = null;

        try {
            const dryPage = await dryRunCtx.newPage();
            const t0 = Date.now();
            await loginAndOpenApp(dryPage, APP_MENU_XMLID || blueprint.app_menu_xmlid || "");
            const trimSec = Math.max(0, (Date.now() - t0) / 1000 - 0.3);
            fs.writeFileSync(path.join(OUT_DIR, "trim_start_sec.txt"), trimSec.toFixed(2));

            for (let i = 0; i < draftSteps.length; i++) {
                await setHudPill(
                    dryPage,
                    `AI Created Exercise · Step ${i + 1}/${draftSteps.length}: ${draftSteps[i].instruction}`,
                    "rgba(17, 24, 39, 0.90)"
                );
                await sleep(1200);

                let ok = false;
                for (let attempt = 0; attempt < 3; attempt++) {
                    const curStep = draftSteps[i];
                    const stepKeyTag = (curStep.target?.target_key || curStep.target?.field || curStep.target?.label || "").trim();
                    const val = stepKeyTag ? recordedValues.get(stepKeyTag) : undefined;
                    try {
                        await executeCompiledStepInDryRun(dryPage, curStep, val);
                        ok = true;
                        break;
                    } catch (err) {
                        if (attempt >= 2 || selfHeals >= MAX_TOTAL_SELF_HEALS || i > MAX_DRAFT_STEPS) {
                            failDetail = `Step ${i + 1} failed after self-heal: ${err?.message || err}`;
                            break;
                        }
                        const reasonText = String(err?.message || err || "Unknown error").trim().slice(0, 350) || "Unknown error";
                        console.log(`[Stage 4 · Self-Heal] Step ${i + 1} failed (${reasonText}). Calling /ai-creator/heal-step...`);
                        const obs = await observeScreen(dryPage, { includeScreenshot: true });
                        const heal = await callCreatorApi("/ai-creator/heal-step", {
                            blueprint,
                            failed_step_index: i,
                            failed_step: draftSteps[i],
                            failure_reason: reasonText,
                            observation: obs,
                        });
                        console.log(`[Stage 4 · Self-Heal] Strategy=${heal.strategy} reason="${heal.reason}"`);
                        if (heal.strategy === "visual_already_satisfied" || heal.strategy === "mark_optional_and_skip") {
                            selfHeals += 1;
                            if (heal.patched_step) draftSteps[i] = heal.patched_step;
                            ok = true;
                            break;
                        } else if (heal.strategy === "remap_target" && heal.patched_step) {
                            selfHeals += 1;
                            draftSteps[i] = heal.patched_step;
                        } else if (
                            heal.strategy === "insert_prerequisite_step" &&
                            heal.prerequisite_step &&
                            draftSteps.length < MAX_DRAFT_STEPS
                        ) {
                            const preKey = (
                                heal.prerequisite_step.target?.target_key ||
                                heal.prerequisite_step.target?.field ||
                                heal.prerequisite_step.target?.label ||
                                ""
                            ).trim();
                            const preVal = preKey ? recordedValues.get(preKey) : undefined;
                            await executeCompiledStepInDryRun(dryPage, heal.prerequisite_step, preVal);
                            selfHeals += 1;
                            draftSteps.splice(i, 0, heal.prerequisite_step);
                            i += 1;
                        } else {
                            failDetail = `Unrecoverable at step ${i + 1}: ${heal.reason}`;
                            break;
                        }
                    }
                }

                if (!ok) {
                    dryRunPassed = false;
                    break;
                }
            }

            if (dryRunPassed) {
                await setHudPill(
                    dryPage,
                    `✓ Verified AI Exercise (${draftSteps.length} steps · Quality ${compiled.quality_score}/100 · Heals: ${selfHeals})`,
                    "rgba(4, 120, 87, 0.94)"
                );
                await sleep(2500);
            }
        } catch (stage4Err) {
            dryRunPassed = false;
            failDetail = String(stage4Err?.message || stage4Err);
        } finally {
            await dryRunCtx.close();
        }

        const report = {
            scenario: SCENARIO_ID,
            module: MODULE,
            lang: DEMO_LANG,
            passed: dryRunPassed,
            title: compiled.draft.title,
            quality_score: compiled.quality_score,
            steps_count: draftSteps.length,
            pruned_step_count: compiled.pruned_step_count,
            optional_step_count: compiled.optional_step_count,
            milestone_step_count: compiled.milestone_step_count,
            self_heals: selfHeals,
            visual_oracle: compiled.visual_oracle,
            golden_example_ids: blueprint.golden_example_ids,
            fail_detail: failDetail,
        };
        fs.writeFileSync(path.join(OUT_DIR, "report.json"), JSON.stringify(report, null, 2));
        console.log(`[FINAL] ${SCENARIO_ID}: ${dryRunPassed ? "PASS" : "FAIL"} | score=${compiled.quality_score} | steps=${draftSteps.length} | heals=${selfHeals}`);
        if (!dryRunPassed) {
            process.exitCode = 1;
        }
    } finally {
        await browser.close();
    }
}

main().catch((err) => {
    console.error(err);
    process.exit(1);
});
