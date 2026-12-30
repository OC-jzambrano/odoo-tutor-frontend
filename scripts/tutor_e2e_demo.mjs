/* eslint-disable */
/**
 * Tutor-Mode E2E Demo Runner (NOT Recorder mode).
 *
 * Boots into a live Odoo 20 instance with `odoo_mentor` connected to the real
 * Tutor backend, opens the AI Tutor sidebar, requests an exercise in chat,
 * accepts the exercise invitation, follows every real Tutor step instruction +
 * spotlight until the Tutor marks the exercise completed, and records a full
 * video + step screenshots.
 */
import fs from "node:fs";
import path from "node:path";
import { chromium } from "@playwright/test";

const ODOO_BASE_URL = (process.env.ODOO_BASE_URL || "http://127.0.0.1:8069").replace(/\/+$/, "");
const ODOO_VERSION = (process.env.ODOO_VERSION || "20.0").trim();
const ODOO_LANG = (process.env.ODOO_LANG || "en_US").trim();
const ODOO_LOGIN = process.env.ODOO_LOGIN || "admin";
const ODOO_PASSWORD = process.env.ODOO_PASSWORD || "admin";
const OPENAI_API_KEY = (process.env.OPENAI_API_KEY || "").trim();
const AGENT_MODEL = process.env.AGENT_MODEL || "gpt-4.1-mini";
const BACKEND_URL = (process.env.BACKEND_URL || "").replace(/\/+$/, "");
const BACKEND_API_KEY = (process.env.BACKEND_API_KEY || "").trim();
const RAW_CHAT_PROMPT =
  process.env.CHAT_PROMPT ||
  "How to create a product configured as inventory-tracked goods, with a sales price and a cost";
const DEMO_MODE = (
  process.env.DEMO_MODE ||
  (/^\[ADHOC\]/i.test(RAW_CHAT_PROMPT)
    ? "adhoc"
    : /^\[FRICTION\]/i.test(RAW_CHAT_PROMPT)
      ? "friction"
      : "guided")
)
  .trim()
  .toLowerCase();
const CHAT_PROMPT = RAW_CHAT_PROMPT.replace(/^\[(ADHOC|FRICTION)\]\s*/i, "").trim();
const APP_MENU_XMLID = process.env.APP_MENU_XMLID || "stock.menu_stock_root";
const OUT_DIR = process.env.OUT_DIR || "test-results/tutor-e2e-demo";
const MAX_TURNS = Number(process.env.MAX_TURNS || "35");
const MAX_STUCK_TURNS = Number(process.env.MAX_STUCK_TURNS || "4");
const MAX_CONSECUTIVE_ACTION_ERRORS = Number(process.env.MAX_CONSECUTIVE_ACTION_ERRORS || "3");
const CHAIN_MISSIONS = (process.env.CHAIN_MISSIONS || "true").toLowerCase() !== "false";
const FORWARDED_HOST = (process.env.FORWARDED_HOST || "").trim();

const COMPLETION_RE =
  /(exercise\s+completed|congratulations|well\s+done|great\s+job|all\s+steps\s+(?:are\s+)?complete|ejercicio\s+completado|felicidades|¡?enhorabuena|has\s+completado\s+(?:el\s+ejercicio|todos\s+los\s+pasos))/i;
const NEXT_MISSION_RE =
  /(ready\s+for\s+the\s+next\s+mission|reply\s+['"]?yes['"]?\s+to\s+start|siguiente\s+misi[oó]n)/i;

function clean(value) {
  return String(value ?? "").replace(/\s+/g, " ").trim();
}

async function loginToOdoo(page) {
  await page.goto(`${ODOO_BASE_URL}/web/login`, { waitUntil: "domcontentloaded", timeout: 60000 });
  const loginInput = page.locator('input[name="login"]');
  const webClient = page.locator(".o_web_client");
  const visibleTarget = await Promise.race([
    loginInput.waitFor({ state: "visible", timeout: 30000 }).then(() => "login"),
    webClient.waitFor({ state: "visible", timeout: 30000 }).then(() => "web_client"),
  ]);
  if (visibleTarget === "login") {
    await loginInput.fill(ODOO_LOGIN);
    await page.locator('input[name="password"]').fill(ODOO_PASSWORD);
    await Promise.all([
      page.waitForURL((url) => !url.pathname.includes("/web/login"), { timeout: 60000 }),
      page.locator('button[type="submit"]').click(),
    ]);
  }
  await page.waitForSelector(".o_web_client", { timeout: 60000 });
  await page.waitForTimeout(2500);
}

async function openTargetApp(page, xmlid) {
  if (!xmlid) return;
  const direct = page.locator(`[data-menu-xmlid="${xmlid}"]`).first();
  if (await direct.isVisible({ timeout: 3000 }).catch(() => false)) {
    await direct.click();
    await page.waitForTimeout(1500);
    return;
  }
  const appMenuToggle = page
    .locator('.o_navbar_apps_menu button, button[title="Home Menu"], .o_menu_toggle')
    .first();
  if (await appMenuToggle.isVisible({ timeout: 3000 }).catch(() => false)) {
    await appMenuToggle.click();
    await page.waitForTimeout(700);
    const item = page.locator(`[data-menu-xmlid="${xmlid}"]`).first();
    if (await item.isVisible({ timeout: 4000 }).catch(() => false)) {
      await item.click();
      await page.waitForTimeout(1500);
    }
  }
}

async function openTutorSidebarAndBypassOnboarding(page) {
  const toggle = page.locator("[data-ai-sidebar-toggle]").first();
  await toggle.waitFor({ state: "visible", timeout: 20000 });
  await toggle.click();
  await page.waitForTimeout(1200);

  // If onboarding is displayed, skip it or complete it quickly.
  const skipBtn = page.locator("#offcanvasAiSidebar .ai-onboard-skip").first();
  if (await skipBtn.isVisible({ timeout: 2500 }).catch(() => false)) {
    await skipBtn.click();
    await page.waitForTimeout(1500);
  } else {
    const onboardPanel = page.locator("#offcanvasAiSidebar .ai-onboarding-panel").first();
    if (await onboardPanel.isVisible({ timeout: 1500 }).catch(() => false)) {
      const nameInput = page.locator("#aiOnboardName, #offcanvasAiSidebar input[type='text']").first();
      if (await nameInput.isVisible({ timeout: 1000 }).catch(() => false)) {
        await nameInput.fill("Demo Learner");
      }
      const emailInput = page.locator("#aiOnboardEmail, #offcanvasAiSidebar input[type='email']").first();
      if (await emailInput.isVisible({ timeout: 1000 }).catch(() => false)) {
        await emailInput.fill("demo-e2e@example.com");
      }
      const topicCard = page.locator("#offcanvasAiSidebar .ai-onboard-topic-card").first();
      if (await topicCard.isVisible({ timeout: 1000 }).catch(() => false)) {
        await topicCard.click();
      }
      const submitBtn = page.locator("#offcanvasAiSidebar .ai-onboard-submit").first();
      if (await submitBtn.isVisible({ timeout: 1000 }).catch(() => false)) {
        await submitBtn.click();
        await page.waitForTimeout(2500);
      }
    }
  }

  // Wait briefly for onboarding transition + initial WS connection to settle
  await page.waitForTimeout(2500);
  const composer = page.locator("#offcanvasAiSidebar textarea").first();
  if (!(await composer.isVisible({ timeout: 5000 }).catch(() => false))) {
    // Onboarding may have auto-closed the sidebar when starting the first exercise
    return null;
  }
  return composer;
}

async function readTutorState(page) {
  try {
    return await page.evaluate(() => {
      const cleanText = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
      const received = Array.from(
        document.querySelectorAll("#offcanvasAiSidebar .nlux-comp-chatItem--received")
      )
        .map((n) => cleanText(n.innerText || n.textContent))
        .filter(Boolean);
      const previewEl = document.querySelector(".ai-owl-preview");
      const previewText = cleanText(
        document.querySelector(".ai-owl-preview-text")?.innerText ||
          document.querySelector(".ai-owl-preview-text")?.textContent ||
          ""
      );
      const previewCompleted = Boolean(previewEl?.classList?.contains("is-completed"));
      return {
        received,
        latestReceived: received[received.length - 1] || "",
        previewText,
        previewCompleted,
        activeText: previewText || received[received.length - 1] || "",
      };
    });
  } catch (err) {
    // Odoo Settings -> Save triggers a full page reload; tolerate transient navigation errors.
    if (/execution context was destroyed|cannot find context|target closed/i.test(String(err?.message || err))) {
      return { received: [], latestReceived: "", previewText: "", previewCompleted: false, activeText: "" };
    }
    throw err;
  }
}

async function waitForTutorUpdate(page, prevState, timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const state = await readTutorState(page);
    const countChanged = state.received.length > prevState.received.length;
    const textChanged =
      state.activeText &&
      state.activeText !== prevState.activeText &&
      state.activeText.length > 3;
    if (countChanged || textChanged || state.previewCompleted) {
      await page.waitForTimeout(900);
      return await readTutorState(page);
    }
    await page.waitForTimeout(350);
  }
  return await readTutorState(page);
}

async function extractInteractiveDom(page) {
  return page.evaluate(() => {
    const cleanText = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
    const isVisible = (el) => {
      if (!el) return false;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return false;
      const style = window.getComputedStyle(el);
      return style.visibility !== "hidden" && style.display !== "none" && style.opacity !== "0";
    };

    document.querySelectorAll("[data-agent-idx]").forEach((el) => el.removeAttribute("data-agent-idx"));

    const selector = [
      ".o_menu_sections button",
      ".o_menu_sections a",
      ".o-dropdown--menu a",
      ".o-dropdown--menu button",
      ".o-dropdown--menu .o-dropdown-item",
      ".dropdown-menu .dropdown-item",
      ".o_search_bar_menu [role='menuitemcheckbox']",
      ".o_search_bar_menu [role='menuitem']",
      ".o_control_panel button",
      ".o_breadcrumb a",
      ".o_form_statusbar button",
      ".o_notebook_headers .nav-link",
      ".o_form_view input:not([type='hidden'])",
      ".o_form_view textarea",
      ".o_form_view select",
      ".o_form_view .o_radio_item label",
      ".o_form_view .o_selection_badge:not(.pe-none)",
      ".o_form_view .o_field_widget button",
      ".o_form_view .o_field_x2many_list_row_add a",
      ".o_form_view button[name]",
      ".o_form_view button.btn",
      ".o-mail-Chatter button",
      ".o-mail-Activity button",
      ".o_kanban_view .o_kanban_record",
      ".o_kanban_view input:not([type='hidden'])",
      ".o_kanban_view button",
      ".o_list_view tr.o_data_row td.o_data_cell[name='name']",
      ".o_list_view tr.o_data_row td.o_data_cell[name='display_name']",
      ".o_list_view tr.o_data_row td.o_data_cell[name='complete_name']",
      ".o_list_view tr.o_data_row td.o_list_record_selector input",
      ".o_list_view tr.o_selected_row input:not([type='hidden']):not([disabled])",
      ".o_list_view tr.o_selected_row button:not([disabled])",
      ".modal input:not([type='hidden'])",
      ".modal .o_radio_item label",
      ".modal .o_selection_badge:not(.pe-none)",
      ".modal button",
      ".modal textarea",
    ].join(", ");

    const rawNodes = Array.from(document.querySelectorAll(selector));
    const seen = new Set();
    const items = [];

    for (const el of rawNodes) {
      if (seen.has(el) || !isVisible(el)) continue;
      if (el.closest("#offcanvasAiSidebar, .ai-sidebar, .ai-floating-button, .ai-recorder-panel")) continue;
      seen.add(el);

      const fieldWrap = el.closest("[name].o_field_widget, [data-odoo-field]");
      const fieldName =
        fieldWrap?.getAttribute("data-odoo-field") ||
        fieldWrap?.getAttribute("name") ||
        el.getAttribute("name") ||
        "";

      let labelText = "";
      if (el.closest("td.o_list_record_selector")) {
        const row = el.closest("tr.o_data_row");
        if (row) {
          const cells = Array.from(row.querySelectorAll("td.o_data_cell"))
            .map((td) => cleanText(td.textContent).slice(0, 40))
            .filter(Boolean)
            .slice(0, 10);
          if (cells.length) labelText = `Row checkbox: ${cells.join(" | ")}`.slice(0, 200);
        }
      }
      if (!labelText && el.id) {
        const lbl = document.querySelector(`label[for="${CSS.escape(el.id)}"]`);
        if (lbl) labelText = cleanText(lbl.textContent);
      }
      if (!labelText && fieldName) {
        const lbl = document.querySelector(
          `label[for^="${CSS.escape(fieldName)}"], .o_wrap_label label[for="${CSS.escape(fieldName)}"]`
        );
        if (lbl) labelText = cleanText(lbl.textContent);
      }
      if (!labelText && el.closest(".o_wrap_field, .o_cell")) {
        const cell = el.closest(".o_cell");
        const prev = cell?.previousElementSibling;
        if (prev?.classList?.contains("o_td_label")) {
          labelText = cleanText(prev.textContent);
        }
      }

      const idx = items.length;
      el.setAttribute("data-agent-idx", String(idx));

      const tag = el.tagName.toLowerCase();
      const inputType = tag === "input" ? (el.getAttribute("type") || "text").toLowerCase() : "";
      const text = cleanText(el.textContent || el.getAttribute("aria-label") || el.getAttribute("placeholder"));
      const xmlid = el.getAttribute("data-menu-xmlid") || el.getAttribute("data-menu-xml-id") || "";
      const classes = typeof el.className === "string" ? el.className : "";
      const inDropdown = Boolean(el.closest(".o-dropdown--menu, .dropdown-menu"));
      const inTopMenu = Boolean(el.closest(".o_menu_sections"));

      items.push({
        idx,
        tag,
        ...(inputType ? { type: inputType } : {}),
        ...(fieldName ? { field: fieldName } : {}),
        ...(xmlid ? { xmlid } : {}),
        ...(labelText ? { label: labelText } : {}),
        ...(text ? { text: text.slice(0, 80) } : {}),
        ...(inDropdown ? { area: "dropdown" } : inTopMenu ? { area: "top_menu" } : {}),
        ...(tag === "input" && (inputType === "checkbox" || inputType === "radio")
          ? { checked: Boolean(el.checked) }
          : {}),
        ...(classes.includes("o_list_button_add") || classes.includes("o-kanban-button-new")
          ? { hint: "create_button" }
          : {}),
        ...(classes.includes("o_form_button_save") ? { hint: "save_button" } : {}),
      });
      if (items.length >= 90) break;
    }

    return { url: window.location.href, title: document.title, items };
  });
}

async function fetchOdooDocsContext(query) {
  if (!BACKEND_URL || !BACKEND_API_KEY || !clean(query)) return "";
  try {
    const resp = await fetch(`${BACKEND_URL}/odoo-docs/search`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": BACKEND_API_KEY,
      },
      body: JSON.stringify({
        query: clean(query),
        odoo_version: ODOO_VERSION,
        max_results: 3,
        max_total_chars: 1800,
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (!resp.ok) return "";
    const data = await resp.json();
    return String(data.formatted_context || "");
  } catch {
    return "";
  }
}

async function decideTutorStepWithOpenAI({ tutorMessage, domSnapshot, history, docsContext = "", skipAvailable = false }) {
  const systemPrompt = [
    `You are a learner following an interactive Odoo ${ODOO_VERSION} AI Tutor step by step.`,
    "Given the latest Tutor instruction message, optional official Odoo docs for this version, and the visible Odoo DOM elements (indexed by `idx`),",
    "choose the single best UI action in Odoo to satisfy the Tutor's current step.",
    "Reply ONLY with valid JSON:",
    '{"action": "click" | "fill" | "check" | "select" | "skip", "idx": <integer or null>, "value": <string or null>, "reason": "<short reason>"}',
    "Rules:",
    "- CRITICAL (OPTIONAL ALREADY-SELECTED FIELDS): If `skip_available` is true AND the instruction asks to select/enable a radio button or checkbox (such as Goods/Bienes, Track Inventory/Rastrear inventario, or any default-selected option) that ALREADY has `checked: true` in `elements`, IMMEDIATELY return `{\"action\": \"skip\", \"idx\": null, \"value\": null, \"reason\": \"optional field already selected\"}` on the first turn instead of clicking the already-checked control.",
    "- If asked to enter a product name without a specific name, use 'Industrial Sensor X100'.",
    "- If asked to enter a sales price without a specific number, use '250'.",
    "- If asked to enter a cost without a specific number, use '120'.",
    "- CRITICAL: If an element with area='dropdown' is currently visible and matches the step (e.g. 'Products'/'Productos'), ALWAYS click the area='dropdown' item, NEVER click the area='top_menu' button again (clicking top_menu again closes the dropdown).",
    "- If asked to open Products from the top menu and NO area='dropdown' item is visible yet, click area='top_menu' Products/Productos.",
    "- If asked to click New/Nuevo, click the button with hint='create_button' or text New/Nuevo.",
    "- If asked to select a field (e.g. 'Select the Name field' / 'Selecciona el campo Nombre'), click the matching input/textarea.",
    "- If asked to enter/type a value in a field, use action='fill' on the matching input/textarea.",
    "- If asked to select Goods / Bienes / Product Type / Tipo de producto and it is NOT already checked, click the radio label or radio input for Goods/Bienes.",
    "- If asked to click Save / Guardar, click the button with hint='save_button' or aria-label/text Save/Guardar.",
  ].join("\n");

  const requestBody = {
    model: AGENT_MODEL,
    response_format: { type: "json_object" },
    messages: [
      { role: "system", content: systemPrompt },
      {
        role: "user",
        content: JSON.stringify({
          tutor_instruction: tutorMessage,
          skip_available: Boolean(skipAvailable),
          ...(docsContext ? { official_odoo_docs: docsContext } : {}),
          recent_actions: history.slice(-4),
          elements: domSnapshot.items,
        }),
      },
    ],
  };
  if (AGENT_MODEL.startsWith("gpt-4")) {
    requestBody.temperature = 0;
  }

  const resp = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${OPENAI_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(requestBody),
  });
  if (!resp.ok) {
    throw new Error(`OpenAI API error (${resp.status}): ${(await resp.text()).slice(0, 300)}`);
  }
  const data = await resp.json();
  return JSON.parse(data.choices?.[0]?.message?.content || "{}");
}

async function ensurePlumCursor(page) {
  await page.evaluate(() => {
    const styleId = "odoo-tutor-plum-cursor-style";
    if (!document.getElementById(styleId)) {
      const st = document.createElement("style");
      st.id = styleId;
      st.textContent = `
        @keyframes odooTutorPlumRipple {
          0% { transform: translate(-50%, -50%) scale(0.45); opacity: 0.95; }
          100% { transform: translate(-50%, -50%) scale(1.6); opacity: 0; }
        }
        #odoo-tutor-plum-cursor {
          position: fixed;
          left: 50vw;
          top: 50vh;
          width: 18px;
          height: 18px;
          border-radius: 50%;
          background: rgba(113, 75, 103, 0.94);
          border: 2.5px solid #ffffff;
          box-shadow: 0 4px 14px rgba(113, 75, 103, 0.45), 0 0 0 1px rgba(113, 75, 103, 0.25);
          transform: translate(-50%, -50%);
          pointer-events: none;
          z-index: 2147483647;
          transition: left 260ms cubic-bezier(0.22, 1, 0.36, 1), top 260ms cubic-bezier(0.22, 1, 0.36, 1), transform 140ms ease;
        }
      `;
      document.head.appendChild(st);
    }
    if (!document.getElementById("odoo-tutor-plum-cursor")) {
      const cur = document.createElement("div");
      cur.id = "odoo-tutor-plum-cursor";
      cur.setAttribute("data-ai-tutor-ignore-event", "true");
      document.body.appendChild(cur);
    }
  }).catch(() => {});
}

async function glideCursorAndRipple(page, x, y, { ripple = true, box = null } = {}) {
  await ensurePlumCursor(page);
  await page.evaluate(({ cx, cy }) => {
    const cur = document.getElementById("odoo-tutor-plum-cursor");
    if (cur) {
      cur.style.left = `${cx}px`;
      cur.style.top = `${cy}px`;
    }
  }, { cx: x, cy: y }).catch(() => {});
  await page.waitForTimeout(280);
  if (!ripple) return;
  await page.evaluate(({ cx, cy, b }) => {
    const cur = document.getElementById("odoo-tutor-plum-cursor");
    if (cur) {
      cur.style.transform = "translate(-50%, -50%) scale(0.82)";
      setTimeout(() => { cur.style.transform = "translate(-50%, -50%) scale(1)"; }, 160);
    }
    if (b && b.width > 0 && b.height > 0) {
      const boxEl = document.createElement("div");
      boxEl.setAttribute("data-ai-tutor-ignore-event", "true");
      boxEl.style.cssText = `
        position: fixed; left: ${b.x}px; top: ${b.y}px; width: ${b.width}px; height: ${b.height}px;
        border: 2.5px solid #714b67; border-radius: 8px; background: rgba(113, 75, 103, 0.14);
        pointer-events: none; z-index: 2147483646; box-sizing: border-box;
      `;
      document.body.appendChild(boxEl);
      setTimeout(() => boxEl.remove(), 650);
    }
    const ring = document.createElement("div");
    ring.setAttribute("data-ai-tutor-ignore-event", "true");
    ring.style.cssText = `
      position: fixed; left: ${cx}px; top: ${cy}px; width: 42px; height: 42px;
      border: 3px solid #714b67; background: rgba(113, 75, 103, 0.22); border-radius: 50%;
      pointer-events: none; z-index: 2147483647;
      animation: odooTutorPlumRipple 0.62s ease-out forwards;
    `;
    document.body.appendChild(ring);
    setTimeout(() => ring.remove(), 680);
  }, { cx: x, cy: y, b: box }).catch(() => {});
  await page.waitForTimeout(220);
}

async function showClickIndicator(page, loc, actionLabel = "") {
  try {
    const box = await loc.boundingBox({ timeout: 2000 });
    if (!box || box.width <= 0 || box.height <= 0) return;
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;
    await glideCursorAndRipple(page, cx, cy, { ripple: true, box });
  } catch {
    // Non-fatal visual helper
  }
}

async function clickTargetSafely(loc) {
  try {
    await loc.click({ timeout: 6000 });
  } catch (err) {
    const msg = String(err?.message || err);
    if (/target closed|page closed|execution context was destroyed|not attached|detached/i.test(msg)) {
      throw err;
    }
    const probe = await loc
      .evaluate((el) => {
        const disabled = Boolean(el.disabled) || el.getAttribute("aria-disabled") === "true";
        const r = el.getBoundingClientRect();
        const cx = r.left + r.width / 2;
        const cy = r.top + r.height / 2;
        const topEl = document.elementFromPoint(cx, cy);
        const inModal = Boolean(el.closest(".modal"));
        const blockedByModal =
          !inModal && Boolean(topEl?.closest?.(".modal, .modal-backdrop, .offcanvas-backdrop"));
        const topDesc = topEl
          ? `${topEl.tagName.toLowerCase()}.${String(topEl.className || "").trim().replace(/\s+/g, ".")}`
          : "none";
        return { disabled, blockedByModal, topDesc };
      })
      .catch(() => null);

    if (!probe || probe.disabled || probe.blockedByModal) {
      console.warn(
        `[tutor-e2e] Click failed without safe fallback (probe=${JSON.stringify(probe)}): ${msg.slice(0, 500)}`
      );
      throw err;
    }
    console.warn(
      `[tutor-e2e] Normal click failed (topEl=${probe.topDesc}); falling back to DOM el.click(): ${msg.slice(0, 350)}`
    );
    await loc.evaluate((el) => el.click());
  }
}

async function executeDecision(page, decision) {
  // Generic fallback: if an unexpected Product Configurator modal is open while editing a non-modal field, confirm it first.
  const configuratorConfirm = page.locator('.modal button[name="sale_product_configurator_confirm_button"]').first();
  if (await configuratorConfirm.isVisible({ timeout: 200 }).catch(() => false)) {
    const isTargetInsideModal = await page
      .locator(`.modal [data-agent-idx="${decision.idx}"]`)
      .first()
      .isVisible({ timeout: 200 })
      .catch(() => false);
    if (!isTargetInsideModal) {
      await configuratorConfirm.click({ timeout: 5000 }).catch(() => {});
      await page.waitForTimeout(500);
    }
  }
  const loc = page.locator(`[data-agent-idx="${decision.idx}"]`).first();
  await loc.waitFor({ state: "visible", timeout: 10000 });
  await loc
    .evaluate((el) => el.scrollIntoView({ block: "center", inline: "center", behavior: "instant" }))
    .catch(() => {});
  await showClickIndicator(page, loc, decision.action);
  if (decision.action === "click") {
    await clickTargetSafely(loc);
  } else if (decision.action === "fill") {
    const val = String(decision.value ?? "");
    const isAutocomplete = await loc
      .evaluate((el) =>
        Boolean(
          el.classList?.contains("o-autocomplete--input") ||
            el.closest(".o_field_many2one, .o-autocomplete")
        )
      )
      .catch(() => false);
    await clickTargetSafely(loc).catch(async () => {
      await loc.evaluate((el) => el.focus());
    });
    await loc.fill(val, { timeout: 10000 });
    if (isAutocomplete && val.trim()) {
      const menuItems = page.locator(
        ".o-autocomplete--dropdown-menu .o-autocomplete--dropdown-item a, .ui-autocomplete .ui-menu-item a"
      );
      const needle = val.trim().toLowerCase();
      let picked = false;
      const deadline = Date.now() + 2000;
      while (Date.now() < deadline && !picked) {
        await page.waitForTimeout(250);
        const count = await menuItems.count().catch(() => 0);
        let exactIdx = -1;
        let prefixIdx = -1;
        let containsIdx = -1;
        for (let i = 0; i < count; i += 1) {
          const item = menuItems.nth(i);
          if (!(await item.isVisible().catch(() => false))) continue;
          const txt = ((await item.innerText().catch(() => "")) || "").trim();
          const lower = txt.toLowerCase();
          if (
            !txt ||
            /^(search more|create\b|start typing|buscar m[aá]s|crear\b|empiece a escribir|comience a escribir|empieza a escribir|no se encontraron resultados|no records)/i.test(
              lower
            )
          ) {
            continue;
          }
          if (lower === needle && exactIdx === -1) exactIdx = i;
          else if (lower.startsWith(needle) && prefixIdx === -1) prefixIdx = i;
          else if (lower.includes(needle) && containsIdx === -1) containsIdx = i;
        }
        const matchIdx = exactIdx >= 0 ? exactIdx : prefixIdx >= 0 ? prefixIdx : containsIdx;
        if (matchIdx >= 0) {
          const targetItem = menuItems.nth(matchIdx);
          await showClickIndicator(page, targetItem, "click");
          await targetItem.click({ timeout: 5000 });
          picked = true;
          break;
        }
      }
      if (!picked) {
        await loc.press("Tab").catch(() => {});
      }
    } else {
      await loc.press("Tab").catch(() => {});
    }
  } else if (decision.action === "check") {
    const isChecked = await loc.isChecked().catch(() => false);
    if (!isChecked) await clickTargetSafely(loc);
  } else if (decision.action === "select") {
    await loc.selectOption({ label: String(decision.value ?? "") }, { timeout: 10000 }).catch(async () => {
      await loc.selectOption(String(decision.value ?? ""), { timeout: 10000 });
    });
  } else {
    throw new Error(`Unsupported action: ${decision.action}`);
  }
}

async function main() {
  if (!OPENAI_API_KEY) {
    throw new Error("OPENAI_API_KEY is required for tutor_e2e_demo.mjs");
  }
  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.rmSync(path.join(OUT_DIR, "trim_start_sec.txt"), { force: true });
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    viewport: { width: 1600, height: 900 },
    locale: ODOO_LANG.replace("_", "-"),
    ignoreHTTPSErrors: true,
    recordVideo: { dir: OUT_DIR, size: { width: 1600, height: 900 } },
    ...(FORWARDED_HOST
      ? {
          extraHTTPHeaders: {
            "X-Forwarded-Proto": "https",
            "X-Forwarded-Host": FORWARDED_HOST,
          },
        }
      : {}),
  });
  const page = await context.newPage();
  const videoStartMs = performance.now();
  const pageVideo = page.video();
  const history = [];
  let completed = false;

  try {
    console.log(`[tutor-e2e] Starting Odoo ${ODOO_VERSION} Tutor-mode E2E demo`);
    await loginToOdoo(page);
    await openTargetApp(page, APP_MENU_XMLID);

    const composer = await openTutorSidebarAndBypassOnboarding(page);
    await page.waitForTimeout(1000);
    await page.screenshot({ path: path.join(OUT_DIR, "tutor-00-opened.png") });

    let tutorState = await readTutorState(page);
    const ENABLED_YES_SELECTOR = [
      ".ai-owl-exercise-choice-yes:not([disabled])",
      "#offcanvasAiSidebar .ai-exercise-choice-yes:not([disabled])",
      '#offcanvasAiSidebar button[data-action="start"]:not([disabled])',
    ].join(", ");
    const yesBtn = page.locator(ENABLED_YES_SELECTOR).locator("visible=true").last();

    const dismissSidebarIfOpen = async () => {
      const sidebarShow = page.locator("#offcanvasAiSidebar.show");
      const backdrop = page.locator(".offcanvas-backdrop.show, .offcanvas-backdrop.fade.show").first();

      const sidebarOpen = await sidebarShow.isVisible({ timeout: 200 }).catch(() => false);
      const backdropVisible = await backdrop.isVisible({ timeout: 200 }).catch(() => false);
      if (!sidebarOpen && !backdropVisible) return;

      const closeBtn = page.locator("#offcanvasAiSidebar .ai-sidebar-close").first();
      if (await closeBtn.isVisible({ timeout: 200 }).catch(() => false)) {
        await closeBtn.click().catch(() => {});
      } else {
        await page.evaluate(() => {
          const bd = document.querySelector(".offcanvas-backdrop.show, .offcanvas-backdrop");
          if (bd) {
            bd.click();
            return;
          }
          const el = document.getElementById("offcanvasAiSidebar");
          const inst = el && window.bootstrap?.Offcanvas?.getInstance(el);
          if (inst) inst.hide();
        }).catch(() => {});
      }

      await Promise.all([
        sidebarShow.waitFor({ state: "hidden", timeout: 1200 }).catch(() => {}),
        backdrop.waitFor({ state: "hidden", timeout: 1200 }).catch(() => {}),
      ]);

      const stillOpen =
        (await sidebarShow.isVisible({ timeout: 150 }).catch(() => false)) ||
        (await backdrop.isVisible({ timeout: 150 }).catch(() => false));
      if (stillOpen) {
        await page.evaluate(() => {
          const el = document.getElementById("offcanvasAiSidebar");
          if (el) {
            try {
              window.bootstrap?.Offcanvas?.getInstance(el)?.dispose();
            } catch {}
            el.classList.remove("show", "showing", "hiding");
            el.setAttribute("aria-hidden", "true");
            el.removeAttribute("aria-modal");
            el.style.removeProperty("visibility");
            el.style.removeProperty("pointer-events");
            el.style.removeProperty("transform");
            el.style.removeProperty("display");
          }
          if (!document.querySelector(".offcanvas.show")) {
            document.querySelectorAll(".offcanvas-backdrop").forEach((b) => b.remove());
            document.body.classList.remove("offcanvas-open");
          }
          if (!document.querySelector(".modal.show")) {
            document.body.classList.remove("modal-open");
            document.body.style.removeProperty("overflow");
            document.body.style.removeProperty("padding-right");
          }
          if (el) {
            el.dispatchEvent(new CustomEvent("hidden.bs.offcanvas", { bubbles: true }));
          }
          window.dispatchEvent(
            new CustomEvent("ai:sidebar_closed", { detail: { source: "e2e_fallback" } })
          );
        }).catch(() => {});
        await page.waitForTimeout(200);
      }
    };

    // Only send CHAT_PROMPT if onboarding didn't already start or offer the exercise
    const alreadyStarted =
      Boolean(tutorState.previewText) ||
      (await yesBtn.isVisible({ timeout: 1500 }).catch(() => false)) ||
      /(open products|abre productos|click products|haz clic en productos)/i.test(tutorState.activeText);

    // Record monotonic trim offset right before sending the exercise prompt (1.5s pre-roll absorbs Playwright first-frame startup latency)
    const trimStartSec = Math.max(0, (performance.now() - videoStartMs) / 1000 - 1.5).toFixed(2);
    try {
      fs.writeFileSync(path.join(OUT_DIR, "trim_start_sec.txt"), `${trimStartSec}\n`, "utf8");
      console.log(`[tutor-e2e] Video trim start: ${trimStartSec}s (skipping login & onboarding)`);
    } catch (err) {
      console.log(`[tutor-e2e] Warning: could not write trim_start_sec.txt: ${err?.message || err}`);
    }

    await ensurePlumCursor(page);

    if (DEMO_MODE === "adhoc") {
      // Ad-Hoc Open-Record Diagnosis Demo: open an existing record, ask Tutor why it cannot be invoiced yet, showcase live diagnosis.
      await dismissSidebarIfOpen();
      const firstRow = page.locator(".o_list_view tbody tr.o_data_row").first();
      if (await firstRow.isVisible({ timeout: 10000 }).catch(() => false)) {
        await showClickIndicator(page, firstRow, "open_record");
        await firstRow.click();
        await page.waitForSelector(".o_form_view", { timeout: 15000 }).catch(() => {});
        await page.waitForTimeout(1500);
      }
      const trimAdhoc = Math.max(0, (performance.now() - videoStartMs) / 1000 - 1.0).toFixed(2);
      fs.writeFileSync(path.join(OUT_DIR, "trim_start_sec.txt"), `${trimAdhoc}\n`, "utf8");
      const toggleBtn = page.locator("[data-ai-sidebar-toggle]").first();
      if (await toggleBtn.isVisible({ timeout: 5000 }).catch(() => false)) {
        await showClickIndicator(page, toggleBtn, "open_tutor");
        await toggleBtn.click();
        await page.waitForTimeout(1200);
      }
      const adhocInput = page
        .locator("#offcanvasAiSidebar textarea, #offcanvasAiSidebar input[type='text']")
        .locator("visible=true")
        .last();
      if (await adhocInput.isVisible({ timeout: 8000 }).catch(() => false)) {
        await showClickIndicator(page, adhocInput, "type_prompt");
        await adhocInput.click();
        await adhocInput.type(CHAT_PROMPT, { delay: 28 });
        await page.waitForTimeout(400);
        await adhocInput.press("Enter");
        const beforeState = await readTutorState(page);
        await waitForTutorUpdate(page, beforeState, 30000);
        await page.waitForTimeout(3500);
        const lastBot = page.locator("#offcanvasAiSidebar .ai-message-bot, #offcanvasAiSidebar .o_tutor_message_bot").last();
        if (await lastBot.isVisible({ timeout: 2000 }).catch(() => false)) {
          await showClickIndicator(page, lastBot, "highlight_diagnosis");
        }
        await page.waitForTimeout(2500);
      }
      completed = true;
      await page.screenshot({ path: path.join(OUT_DIR, "tutor-completed.png") });
      return;
    }

    if (DEMO_MODE === "friction") {
      // Proactive Friction / Blocking + Exercise Suggestion Demo
      await dismissSidebarIfOpen();
      const trimFriction = Math.max(0, (performance.now() - videoStartMs) / 1000 - 1.0).toFixed(2);
      fs.writeFileSync(path.join(OUT_DIR, "trim_start_sec.txt"), `${trimFriction}\n`, "utf8");
      const newBtn = page.locator("button.o_list_button_add, button.o_form_button_create, button:has-text('New'), button:has-text('Nuevo')").first();
      if (await newBtn.isVisible({ timeout: 8000 }).catch(() => false)) {
        await showClickIndicator(page, newBtn, "new_record");
        await newBtn.click();
        await page.waitForSelector(".o_form_view", { timeout: 15000 }).catch(() => {});
        await page.waitForTimeout(1200);
      }
      // Trigger a real blocking validation error (e.g. Confirm/Save empty required record)
      const confirmBtn = page.locator("button[name='action_confirm'], button.o_form_button_save, button:has-text('Confirm'), button:has-text('Confirmar')").first();
      if (await confirmBtn.isVisible({ timeout: 6000 }).catch(() => false)) {
        await showClickIndicator(page, confirmBtn, "trigger_block");
        await confirmBtn.click().catch(() => {});
        await page.waitForTimeout(2200);
        const modalOk = page.locator(".modal.show button.btn-primary, .modal.show button:has-text('Ok'), .modal.show button:has-text('Aceptar'), .modal.show .btn-close").first();
        if (await modalOk.isVisible({ timeout: 3000 }).catch(() => false)) {
          await showClickIndicator(page, modalOk, "close_error_modal");
          await modalOk.click().catch(() => {});
          await page.waitForTimeout(1500);
        }
      }
      // Wait for proactive Owl friction badge / suggestion card to appear (up to 18s)
      const proactiveCard = page.locator(".ai-proactive-card, .ai-friction-card, .ai-tutor-floating-bubble, [data-ai-proactive-cta]").first();
      if (await proactiveCard.isVisible({ timeout: 18000 }).catch(() => false)) {
        await showClickIndicator(page, proactiveCard, "proactive_suggestion");
        const cta = proactiveCard.locator("button, a").first();
        if (await cta.isVisible({ timeout: 2000 }).catch(() => false)) {
          await showClickIndicator(page, cta, "accept_suggestion");
          await cta.click().catch(() => {});
          await page.waitForTimeout(3000);
        }
      } else {
        // Fallback: open Tutor sidebar so contextual suggestion is visible
        const toggleBtn = page.locator("[data-ai-sidebar-toggle]").first();
        if (await toggleBtn.isVisible({ timeout: 3000 }).catch(() => false)) {
          await showClickIndicator(page, toggleBtn, "open_tutor");
          await toggleBtn.click().catch(() => {});
          await page.waitForTimeout(2500);
        }
      }
      await page.waitForTimeout(2500);
      completed = true;
      await page.screenshot({ path: path.join(OUT_DIR, "tutor-completed.png") });
      return;
    }

    if (!alreadyStarted && composer && (await composer.isVisible({ timeout: 3000 }).catch(() => false))) {
      console.log(`[tutor-e2e] Sending prompt: "${CHAT_PROMPT}"`);
      await showClickIndicator(page, composer, "type_prompt");
      await composer.click();
      await composer.type(CHAT_PROMPT, { delay: 24 });
      await page.waitForTimeout(350);
      await composer.press("Enter");
      // Wait directly for the Yes confirmation button (or fallback after 15s)
      await yesBtn.waitFor({ state: "visible", timeout: 25000 }).catch(() => {});
      await page.waitForTimeout(800);
      tutorState = await readTutorState(page);
      console.log(`[tutor-e2e] Bot reply: ${tutorState.activeText || "(none)"}`);
      if (
        /trial\s+service\s+is\s+unavailable|service\s+unavailable|requires\s+an\s+https\s+origin|authentication\s+failed|rejected\s+the\s+request/i.test(
          `${tutorState.activeText || ""} ${tutorState.lastBotMessage || ""}`
        )
      ) {
        await page.screenshot({ path: path.join(OUT_DIR, "tutor-01-error.png") });
        throw new Error(`Tutor backend unavailable: ${tutorState.activeText || tutorState.lastBotMessage}`);
      }
    } else {
      console.log(`[tutor-e2e] Exercise already offered/started: ${tutorState.activeText || "(none)"}`);
    }
    await page.screenshot({ path: path.join(OUT_DIR, "tutor-01-offer.png") });

    // Accept exercise confirmation if offered (wait up to 15s for async backend reply)
    if (await yesBtn.isVisible({ timeout: 15000 }).catch(() => false)) {
      console.log("[tutor-e2e] Clicking Yes to start exercise...");
      await showClickIndicator(page, yesBtn, "accept_yes");
      await yesBtn.click();
      tutorState = await waitForTutorUpdate(page, tutorState, 25000);
      console.log(`[tutor-e2e] Exercise started: ${tutorState.activeText || "(none)"}`);
    }

    // Close the offcanvas sidebar so the backdrop does not block Odoo clicks and the floating Tutor bubble + spotlights are visible
    await dismissSidebarIfOpen();

    const skippedSteps = [];
    let lastInstruction = "";
    let stuckCount = 0;
    let consecutiveActionErrors = 0;
    let missionsCompleted = 0;

    for (let turn = 1; turn <= MAX_TURNS; turn += 1) {
      // Ensure backdrop is gone before clicking Odoo
      await dismissSidebarIfOpen();

      tutorState = await readTutorState(page);
      const latestMsg = tutorState.activeText || "";
      console.log(`[tutor-e2e] Turn ${turn} | Tutor says: ${latestMsg}`);

      const isCompletedMsg = tutorState.previewCompleted || COMPLETION_RE.test(latestMsg);

      // If the Owl floating bubble or sidebar is asking to confirm starting an exercise/mission (not a completion offer), click Yes!
      if (
        !isCompletedMsg &&
        ((await yesBtn.isVisible({ timeout: 500 }).catch(() => false)) ||
          /do\s+you\s+want\s+step-by-step\s+instructions|quieres\s+instrucciones\s+paso\s+a\s+paso/i.test(latestMsg))
      ) {
        const confirmYes = page.locator(ENABLED_YES_SELECTOR).locator("visible=true").last();
        if (
          (await confirmYes.isVisible({ timeout: 2000 }).catch(() => false)) &&
          (await confirmYes.isEnabled().catch(() => false))
        ) {
          console.log(`[tutor-e2e] Turn ${turn} -> accepting Tutor exercise confirmation (Yes)`);
          await confirmYes.click({ timeout: 10000 });
          await waitForTutorUpdate(page, tutorState, 25000);
          await page.waitForTimeout(1000);
          continue;
        }
      }
      if (
        /trial\s+service\s+is\s+unavailable|service\s+unavailable|requires\s+an\s+https\s+origin/i.test(
          `${latestMsg} ${tutorState.lastBotMessage || ""}`
        )
      ) {
        throw new Error(`Tutor backend unavailable: ${latestMsg || tutorState.lastBotMessage}`);
      }
      await page.screenshot({
        path: path.join(OUT_DIR, `tutor-turn-${String(turn).padStart(2, "0")}.png`),
      });

      if (tutorState.previewCompleted || COMPLETION_RE.test(latestMsg)) {
        missionsCompleted += 1;
        console.log(`[tutor-e2e] Mission #${missionsCompleted} COMPLETED!`);
        await page.waitForTimeout(1500);
        const reopenToggle = page.locator("[data-ai-sidebar-toggle]").first();
        if (await reopenToggle.isVisible({ timeout: 2000 }).catch(() => false)) {
          await reopenToggle.click().catch(() => {});
          await page.waitForTimeout(2000);
        }
        await page.screenshot({
          path: path.join(OUT_DIR, `tutor-mission-${missionsCompleted}-completed.png`),
        });

        // Re-read sidebar text to see if the backend automatically offered the next mission
        const sidebarState = await readTutorState(page);
        const fullChatText = `${latestMsg} ${sidebarState.activeText || ""} ${sidebarState.lastBotMessage || ""}`;
        if (CHAIN_MISSIONS && missionsCompleted < 3 && NEXT_MISSION_RE.test(fullChatText)) {
          console.log("[tutor-e2e] Next mission offer detected in chat! Accepting to chain missions...");
          await page.waitForTimeout(2000);
          const nextYesBtn = page.locator(ENABLED_YES_SELECTOR).locator("visible=true").last();
          if (
            (await nextYesBtn.isVisible({ timeout: 2000 }).catch(() => false)) &&
            (await nextYesBtn.isEnabled().catch(() => false))
          ) {
            console.log("[tutor-e2e] Clicking enabled next-mission Yes button...");
            await nextYesBtn.click({ timeout: 10000 });
          } else {
            const chatInput = page
              .locator("#offcanvasAiSidebar textarea, #offcanvasAiSidebar input[type='text']")
              .locator("visible=true")
              .last();
            if (await chatInput.isVisible({ timeout: 3000 }).catch(() => false)) {
              const yesWord = ODOO_LANG.toLowerCase().startsWith("es") ? "sí" : "yes";
              console.log(`[tutor-e2e] Typing "${yesWord}" in chat to start next mission...`);
              await chatInput.fill(yesWord);
              await chatInput.press("Enter");
            }
          }
          tutorState = await waitForTutorUpdate(page, sidebarState, 25000);
          console.log(`[tutor-e2e] Next mission started: ${tutorState.activeText || "(none)"}`);
          await dismissSidebarIfOpen();
          lastInstruction = "";
          stuckCount = 0;
          continue;
        }

        completed = true;
        await page.screenshot({ path: path.join(OUT_DIR, "tutor-completed.png") });
        break;
      }

      if (latestMsg && latestMsg === lastInstruction) {
        stuckCount += 1;
      } else {
        lastInstruction = latestMsg;
        stuckCount = 0;
      }

      // Level 3 recovery: after 1 normal attempt + 1 RAG-assisted retry, skip the stuck step and continue
      if (stuckCount >= 2) {
        const stateBeforeSkip = tutorState;
        let skipped = false;
        const floatingSkip = page.locator(".ai-owl-trigger-skip").first();
        if (await floatingSkip.isVisible({ timeout: 1000 }).catch(() => false)) {
          await floatingSkip.click();
          skipped = true;
        } else {
          // Open sidebar to use the skip-step button if enabled
          const openBtn = page.locator("[data-ai-sidebar-toggle]").first();
          if (await openBtn.isVisible({ timeout: 1000 }).catch(() => false)) {
            await openBtn.click();
            await page.waitForTimeout(600);
          }
          const sidebarSkip = page.locator("#offcanvasAiSidebar .ai-skip-step-button").first();
          if (await sidebarSkip.isVisible({ timeout: 1500 }).catch(() => false)) {
            await sidebarSkip.click();
            skipped = true;
            await page.waitForTimeout(900);
          }
          await dismissSidebarIfOpen();
        }
        if (skipped) {
          skippedSteps.push({
            turn,
            instruction: latestMsg,
            reason: "step_did_not_advance_after_rag_retry",
            screenshot: `tutor-turn-${String(turn).padStart(2, "0")}.png`,
          });
          console.warn(`[tutor-e2e] Turn ${turn} SKIPPED stuck step and continuing: ${latestMsg}`);
          tutorState = await waitForTutorUpdate(page, stateBeforeSkip, 10000);
          stuckCount = 0;
          consecutiveActionErrors = 0;
          lastInstruction = "";
          continue;
        }
        // Circuit breaker: abort early instead of burning CI minutes and OpenAI tokens in a stuck loop
        if (stuckCount >= MAX_STUCK_TURNS) {
          throw new Error(
            `Circuit breaker: stuck for ${stuckCount} consecutive turns on "${latestMsg}" (skip unavailable)`
          );
        }
      }

      // Level 2 recovery: consult version-scoped Odoo docs RAG on first stuck retry
      let docsContext = "";
      if (stuckCount === 1) {
        docsContext = await fetchOdooDocsContext(`${latestMsg} ${CHAT_PROMPT}`);
        if (docsContext) {
          console.log(`[tutor-e2e] Turn ${turn} consulting Odoo ${ODOO_VERSION} docs RAG for retry`);
        }
      }

      const skipLocator = page.locator(".ai-owl-trigger-skip:not([disabled])").first();
      const skipAvailable = await skipLocator.isVisible({ timeout: 300 }).catch(() => false);
      const domSnapshot = await extractInteractiveDom(page);
      const decision = await decideTutorStepWithOpenAI({
        tutorMessage: latestMsg,
        domSnapshot,
        history,
        docsContext,
        skipAvailable,
      });

      if (decision.action === "skip") {
        if (await skipLocator.isVisible({ timeout: 1000 }).catch(() => false)) {
          console.log(
            `[tutor-e2e] Turn ${turn} -> skip optional already-selected step (${decision.reason || "already set"})`
          );
          const stateBeforeSkip = tutorState;
          try {
            await showClickIndicator(page, skipLocator, "skip");
            await skipLocator.click({ timeout: 10000 });
            history.push({
              turn,
              tutor_instruction: latestMsg,
              action: "skip",
              target: "bubble.skip",
              value: null,
            });
            tutorState = await waitForTutorUpdate(page, stateBeforeSkip, 10000);
            stuckCount = 0;
            consecutiveActionErrors = 0;
            lastInstruction = "";
            continue;
          } catch (err) {
            const msg = String(err?.message || err).slice(0, 200);
            consecutiveActionErrors += 1;
            console.warn(
              `[tutor-e2e] Turn ${turn} skip click error (${consecutiveActionErrors}/${MAX_CONSECUTIVE_ACTION_ERRORS}): ${msg}`
            );
            history.push({
              turn,
              tutor_instruction: latestMsg,
              action: "skip",
              target: "bubble.skip",
              action_error: msg,
            });
            if (consecutiveActionErrors >= MAX_CONSECUTIVE_ACTION_ERRORS) {
              throw new Error(`Circuit breaker: ${consecutiveActionErrors} consecutive action errors (${msg})`);
            }
            continue;
          }
        } else {
          const msg = "Skip requested but skip button is not visible; choose a DOM action";
          consecutiveActionErrors += 1;
          console.warn(
            `[tutor-e2e] Turn ${turn} action error (${consecutiveActionErrors}/${MAX_CONSECUTIVE_ACTION_ERRORS}): ${msg}`
          );
          history.push({
            turn,
            tutor_instruction: latestMsg,
            action: "skip",
            target: null,
            action_error: msg,
          });
          if (consecutiveActionErrors >= MAX_CONSECUTIVE_ACTION_ERRORS) {
            throw new Error(`Circuit breaker: ${consecutiveActionErrors} consecutive action errors (${msg})`);
          }
          continue;
        }
      }

      const targetEl = domSnapshot.items.find((it) => it.idx === decision.idx) || null;
      const targetDesc = targetEl?.field || targetEl?.xmlid || targetEl?.text || targetEl?.label || "";
      console.log(
        `[tutor-e2e] Turn ${turn} -> ${decision.action} idx=${decision.idx} (${targetDesc}) value=${decision.value ?? ""}`
      );

      const stateBeforeAction = tutorState;
      let actionError = null;
      try {
        await executeDecision(page, decision);
        consecutiveActionErrors = 0;
      } catch (err) {
        actionError = String(err?.message || err).slice(0, 600);
        consecutiveActionErrors += 1;
        console.warn(
          `[tutor-e2e] Turn ${turn} action error (${consecutiveActionErrors}/${MAX_CONSECUTIVE_ACTION_ERRORS}): ${actionError}`
        );
        if (consecutiveActionErrors >= MAX_CONSECUTIVE_ACTION_ERRORS) {
          throw new Error(
            `Circuit breaker: ${consecutiveActionErrors} consecutive Playwright action errors on "${latestMsg}": ${actionError}`
          );
        }
      }
      history.push({
        turn,
        tutor_instruction: latestMsg,
        action: decision.action,
        target: targetEl?.field || targetEl?.xmlid || targetEl?.text || "",
        value: decision.value ?? null,
        used_rag: Boolean(docsContext),
        ...(actionError ? { action_error: actionError } : {}),
      });

      // Wait for Tutor WebSocket validation & next instruction bubble
      tutorState = actionError
        ? await readTutorState(page)
        : await waitForTutorUpdate(page, stateBeforeAction, 12000);
      await page.waitForTimeout(600);
    }

    const finalStatus = !completed
      ? "failed"
      : skippedSteps.length > 0
        ? "completed_with_skips"
        : "passed";
    fs.writeFileSync(
      path.join(OUT_DIR, "tutor-report.json"),
      JSON.stringify(
        {
          status: finalStatus,
          completed,
          turns: history.length,
          skipped_steps: skippedSteps,
          final_message: tutorState.activeText || "",
          history,
        },
        null,
        2
      )
    );
    if (!completed) {
      throw new Error(`Exercise did not reach completion within ${MAX_TURNS} turns. Last tutor message: ${tutorState.activeText || "(none)"}`);
    }
  } catch (err) {
    await page.screenshot({ path: path.join(OUT_DIR, "tutor-error.png"), fullPage: true }).catch(() => {});
    throw err;
  } finally {
    await context.close().catch(() => {});
    if (pageVideo) {
      try {
        const rawPath = await pageVideo.path();
        if (rawPath && fs.existsSync(rawPath)) {
          fs.renameSync(rawPath, path.join(OUT_DIR, "tutor-recording.webm"));
        }
      } catch {}
    }
    await browser.close();
  }
}

main().catch((err) => {
  console.error("[tutor-e2e] FAILED:", err);
  process.exit(1);
});
