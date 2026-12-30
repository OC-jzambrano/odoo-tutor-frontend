/* eslint-disable */
import { pathToFileURL } from "node:url";
import { activeDialog, assertActive, dismissBlockingAlertDialog, finishEdits, checkedVerdict, creationIntent, requestedChoice, satisfiedAdvance, optionalStepAdvance } from "./lib/recorder_guards.mjs";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "@playwright/test";
import { applyOptionalFlagsToDraftSteps, fetchExerciseViaMcp } from "./lib/mcp_exercise_loader.mjs";
import { fetchModuleUiDeltaFromGitHub } from "./lib/odoo_ui_delta.mjs";

const ODOO_BASE_URL = (process.env.ODOO_BASE_URL || "http://127.0.0.1:8069").replace(/\/+$/, "");
const ODOO_VERSION = (process.env.ODOO_VERSION || "20.0").trim();
const ODOO_LOGIN = process.env.ODOO_LOGIN || "admin";
const ODOO_PASSWORD = process.env.ODOO_PASSWORD || "admin";
const OPENAI_API_KEY = (process.env.OPENAI_API_KEY || "").trim();
const AGENT_MODEL = (process.env.AGENT_MODEL || "gpt-6-luna").trim();
const FALLBACK_AGENT_MODEL = (process.env.FALLBACK_AGENT_MODEL || AGENT_MODEL).trim();
const JUDGE_MODEL = (process.env.JUDGE_MODEL || AGENT_MODEL).trim();
const AGENT_REASONING_EFFORT = (process.env.AGENT_REASONING_EFFORT || "low").trim();
const FALLBACK_REASONING_EFFORT = (process.env.FALLBACK_REASONING_EFFORT || "high").trim();
const JUDGE_REASONING_EFFORT = (process.env.JUDGE_REASONING_EFFORT || "low").trim();
const BACKEND_URL = (process.env.BACKEND_URL || "").replace(/\/+$/, "");
const BACKEND_API_KEY = (process.env.BACKEND_API_KEY || "").trim();
const EXERCISE_ID = (process.env.EXERCISE_ID || "").trim();
const SOURCE_ODOO_VERSION = (process.env.SOURCE_ODOO_VERSION || "19").trim();
const EXERCISE_FILE =
  process.env.EXERCISE_FILE ||
  "scripts/poc_exercises/ex-inventory-create-storable-product.json";
const OUT_DIR = process.env.OUT_DIR || "test-results/recorder-agent";
const VALID_PHASES = new Set(["all", "record_only", "dry_run_only"]);
const PHASE = (process.env.PHASE || "all").trim().toLowerCase();
if (!VALID_PHASES.has(PHASE)) {
  throw new Error(`Invalid PHASE="${PHASE}". Expected one of: all, record_only, dry_run_only`);
}
const VIDEO_FILENAME =
  PHASE === "record_only"
    ? "record-recording.webm"
    : PHASE === "dry_run_only"
      ? "dry-run-recording.webm"
      : "run-recording.webm";
const RUN_DRY_RUN =
  PHASE === "record_only"
    ? false
    : PHASE === "dry_run_only"
      ? true
      : String(process.env.RUN_DRY_RUN || "true").toLowerCase() !== "false";
const USE_VISION = String(process.env.USE_VISION || "true").toLowerCase() !== "false";
const ENABLE_UI_DELTA = String(process.env.ENABLE_UI_DELTA || "true").toLowerCase() !== "false";
const UI_DELTA_FILE = (process.env.UI_DELTA_FILE || "").trim();

// Approximate USD per 1M tokens for cost reporting.
const MODEL_PRICING = {
  "gpt-6-luna": { input: 0.1, cached: 0.01, output: 0.5 },
  "gpt-6.3-astra": { input: 8.0, cached: 0.4, output: 40.0 },
  "gpt-4.1-mini": { input: 0.4, cached: 0.1, output: 1.6 },
  "gpt-4.1": { input: 2.0, cached: 0.5, output: 8.0 },
  "gpt-4.1-nano": { input: 0.1, cached: 0.025, output: 0.4 },
};
const DEFAULT_MODEL_PRICING = MODEL_PRICING["gpt-6-luna"];

export function estimateUsageUsd(model, usage = {}) {
  const pricing = MODEL_PRICING[model] || DEFAULT_MODEL_PRICING;
  const promptTokens = Number(usage?.prompt_tokens || 0);
  const cachedTokens = Math.min(promptTokens, Number(usage?.prompt_tokens_details?.cached_tokens || 0));
  const uncachedPromptTokens = Math.max(0, promptTokens - cachedTokens);
  const completionTokens = Number(usage?.completion_tokens || 0);
  return (
    (uncachedPromptTokens / 1_000_000) * pricing.input +
    (cachedTokens / 1_000_000) * pricing.cached +
    (completionTokens / 1_000_000) * pricing.output
  );
}

function isReasoningModel(model) {
  return /^(gpt-6|gpt-5|o1|o3|o4)/i.test(String(model || ""));
}

async function callOpenAIChat({ model, messages, reasoningEffort = "", timeoutMs = 60_000 }) {
  const buildBody = (includeEffort) => {
    const body = {
      model,
      response_format: { type: "json_object" },
      messages,
    };
    if (String(model).startsWith("gpt-4")) {
      body.temperature = 0;
    } else if (includeEffort && isReasoningModel(model) && reasoningEffort) {
      body.reasoning_effort = reasoningEffort;
    }
    return body;
  };

  let resp = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${OPENAI_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(buildBody(true)),
    signal: AbortSignal.timeout(timeoutMs),
  });

  if (!resp.ok && resp.status === 400 && isReasoningModel(model) && reasoningEffort) {
    const errText = await resp.text();
    if (/reasoning_effort/i.test(errText)) {
      resp = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${OPENAI_API_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(buildBody(false)),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } else {
      throw new Error(`OpenAI API error (${resp.status}): ${errText.slice(0, 300)}`);
    }
  }

  if (!resp.ok) {
    const body = await resp.text();
    throw new Error(`OpenAI API error (${resp.status}): ${body.slice(0, 300)}`);
  }

  return resp.json();
}

async function fetchOdooDocsContext({ query, odooVersion, contextModel, maxResults = 3, maxTotalChars = 1800 }) {
  if (!BACKEND_URL || !BACKEND_API_KEY || !clean(query)) {
    return { hitCount: 0, formattedContext: "", collectionName: "", failed: false };
  }
  try {
    const resp = await fetch(`${BACKEND_URL}/odoo-docs/search`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": BACKEND_API_KEY,
      },
      body: JSON.stringify({
        query: clean(query),
        odoo_version: odooVersion,
        context_model: contextModel || null,
        max_results: maxResults,
        max_total_chars: maxTotalChars,
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (!resp.ok) {
      console.warn(`[recorder-agent] Odoo docs RAG lookup returned HTTP ${resp.status}`);
      return { hitCount: 0, formattedContext: "", collectionName: "", failed: true };
    }
    const data = await resp.json();
    return {
      hitCount: Number(data.hit_count || 0),
      formattedContext: String(data.formatted_context || ""),
      collectionName: String(data.collection_name || ""),
      failed: Boolean(data.failed),
    };
  } catch (err) {
    console.warn(`[recorder-agent] Odoo docs RAG lookup failed: ${err?.message || err}`);
    return { hitCount: 0, formattedContext: "", collectionName: "", failed: true };
  }
}

function clean(value) {
  return String(value ?? "").replace(/\s+/g, " ").trim();
}

function fold(value) {
  return clean(value)
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "");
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
  await page.waitForTimeout(2000);
}

async function openTargetApp(page, exercise) {
  const xmlid = exercise.app_menu_xmlid;
  if (xmlid) {
    const direct = page.locator(`[data-menu-xmlid="${xmlid}"]`).first();
    if (await direct.isVisible({ timeout: 3000 }).catch(() => false)) {
      await direct.click();
      await page.waitForTimeout(1200);
      return;
    }
    const appMenuToggle = page.locator(
      '.o_navbar_apps_menu button, button[title="Home Menu"], .o_menu_toggle'
    ).first();
    if (await appMenuToggle.isVisible({ timeout: 3000 }).catch(() => false)) {
      await appMenuToggle.click();
      await page.waitForTimeout(600);
      const item = page.locator(`[data-menu-xmlid="${xmlid}"]`).first();
      if (await item.isVisible({ timeout: 4000 }).catch(() => false)) {
        await item.click();
        await page.waitForTimeout(1200);
        return;
      }
    }
  }
  if (exercise.app_name) {
    const byName = page.getByRole("menuitem", { name: exercise.app_name }).first();
    if (await byName.isVisible({ timeout: 3000 }).catch(() => false)) {
      await byName.click();
      await page.waitForTimeout(1200);
    }
  }
}

export async function extractInteractiveDom(page) {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      await page.waitForSelector("body", { state: "attached", timeout: 10000 }).catch(() => {});
      const root = await page.evaluateHandle(activeDialog);
      try {
        const result = await root.evaluate(collectControls);
        if (result !== null) return result;
      } finally {
        await root.dispose();
      }
    } catch (err) {
      const msg = String(err?.message || err);
      if (attempt < 2 && /Execution context was destroyed|Cannot read properties of null|navigation/i.test(msg)) {
        await page.waitForLoadState("networkidle", { timeout: 10000 }).catch(() => {});
        await page.waitForTimeout(800);
        continue;
      }
      throw err;
    }
    await page.waitForTimeout(600);
  }
  return { url: page.url(), title: "", dialog: null, dialog_body: null, items: [] };
}

function collectControls(scope) {
    if (!scope || !document.body) return null;
    const cleanText = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
    const isVisible = (el) => {
      if (!el) return false;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return false;
      const style = window.getComputedStyle(el);
      return style.visibility !== "hidden" && style.display !== "none" && style.opacity !== "0";
    };

    // Clear previous agent markers
    document.querySelectorAll("[data-agent-idx]").forEach((el) => el.removeAttribute("data-agent-idx"));

    const genericSelector = [
      "button",
      "a",
      "input:not([type='hidden'])",
      "textarea",
      "select",
      "[role='button']",
      "[role='tab']",
      "[role='menuitem']",
      "[role='menuitemcheckbox']",
      ".dropdown-menu .dropdown-item",
      ".o_field_x2many_list_row_add a",
      "[role='radio']",
      "[role='checkbox']",
      ".o_radio_item label",
      ".o_selection_badge",
      ".o_kanban_record:not(.o_kanban_ghost)",
      ".o_kanban_add_column",
      ".o_list_view tbody tr.o_data_row td.o_data_cell",
      "label[for]",
    ].join(", ");

    const inDialog = scope !== document.body;
    const rawNodes = Array.from(scope.querySelectorAll(genericSelector));
    // Keep modal footer actions reachable even for long lists.
    if (inDialog) rawNodes.sort((a, b) => Number(!!b.closest("footer,.modal-footer")) - Number(!!a.closest("footer,.modal-footer")));
    const seen = new Set();
    const items = [];
    let kanbanCardsSeen = 0;
    let firstDataRow = null;

    for (const el of rawNodes) {
      if (seen.has(el) || !isVisible(el) || el.closest(".o_inactive_modal, [inert]")) continue;
      if (el.disabled || el.getAttribute("aria-disabled") === "true") continue;
      // Ignore Tutor sidebar elements, search-panel sidebar/toggles, systray/user menu noise, and table select-all checkboxes
      if (el.closest(".ai-sidebar, .ai-floating-button, .ai-recorder-panel")) continue;
      if (el.closest(".o_search_panel, .o_menu_systray, .o_user_menu")) continue;
      if (el.closest(".o_searchview_dropdown_toggler")) continue;
      if (el.closest("thead .o_list_record_selector")) continue;
      const tagUpper = (el.tagName || "").toUpperCase();
      // Only index <label for="..."> when its linked control is hidden (e.g. Odoo radio/toggle pills), avoiding duplicate badges.
      if (tagUpper === "LABEL" && !el.closest(".o_radio_item")) {
        const forId = el.getAttribute("for");
        if (forId) {
          const linked = document.getElementById(forId);
          if (linked && isVisible(linked)) continue;
        }
      }
      // Skip child links/buttons nested inside an already-indexed Kanban card to avoid badge clutter.
      if (!el.classList?.contains("o_kanban_record") && el.closest(".o_kanban_record") && !el.closest(".o_kanban_quick_create")) {
        if (tagUpper === "A" && !cleanText(el.textContent)) continue;
      }
      const ariaTitle = `${el.getAttribute("title") || ""} ${el.getAttribute("aria-label") || ""}`.trim();
      if (/toggle search panel/i.test(`${ariaTitle} ${el.textContent || ""}`)) {
        continue;
      }
      if (tagUpper === "BUTTON" && /^search\.{0,3}$/i.test(ariaTitle)) {
        continue;
      }
      // Viewport hit-test: skip controls covered by overlays/dropdowns/modals.
      const rect = el.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      if (cx >= 0 && cy >= 0 && cx < window.innerWidth && cy < window.innerHeight) {
        const hit = document.elementFromPoint(cx, cy);
        if (hit && !el.contains(hit) && !hit.contains(el)) continue;
      }
      // Cap Kanban cards to first 15 visible cards and list cells to first visible data row (or active editing row).
      if (el.classList?.contains("o_kanban_record")) {
        if (kanbanCardsSeen >= 15) continue;
        kanbanCardsSeen += 1;
      }
      if (el.classList?.contains("o_data_cell")) {
        const row = el.closest("tr.o_data_row");
        if (row) {
          if (!firstDataRow) firstDataRow = row;
          if (row !== firstDataRow && !inDialog && !row.classList.contains("o_selected_row")) continue;
        }
      }
      seen.add(el);

      const fieldWrap = el.closest("[name].o_field_widget, [data-odoo-field], td.o_data_cell[name]");
      const fieldName =
        fieldWrap?.getAttribute("data-odoo-field") ||
        fieldWrap?.getAttribute("name") ||
        el.getAttribute("name") ||
        "";

      let labelText = "";
      if (el.id) {
        const lbl = scope.querySelector(`label[for="${CSS.escape(el.id)}"]`);
        if (lbl) labelText = cleanText(lbl.textContent);
      }
      if (!labelText && fieldName) {
        const lbl = scope.querySelector(
          `label[for^="${CSS.escape(fieldName)}"], .o_wrap_label label[for="${CSS.escape(fieldName)}"]`
        );
        if (lbl) labelText = cleanText(lbl.textContent);
      }
      if (!labelText && fieldName && el.closest(".o_list_view")) {
        const th = el
          .closest(".o_list_view")
          ?.querySelector(`thead th[data-name="${CSS.escape(fieldName)}"]`);
        if (th) labelText = cleanText(th.textContent);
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

      const entry = {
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
      };
      items.push(entry);
      if (items.length >= 120) break;
    }

    return {
      url: window.location.href,
      title: document.title,
      dialog: inDialog ? cleanText(scope.querySelector(".modal-title, h4, header")?.textContent) || "Dialog" : null,
      dialog_body: inDialog ? cleanText(scope.querySelector(".modal-body")?.textContent).slice(0, 300) || null : null,
      items,
    };
}

async function captureViewportJpegBase64(page, quality = 70, { setOfMark = false } = {}) {
  if (!USE_VISION) return null;
  try {
    await page
      .evaluate((drawSom) => {
        document.querySelectorAll("[data-ai-demo-cursor='1'], [data-ai-som-tag='1']").forEach((n) => n.remove());
        if (!drawSom) return;
        const nodes = document.querySelectorAll("[data-agent-idx]");
        nodes.forEach((el) => {
          const idx = el.getAttribute("data-agent-idx");
          if (idx === null) return;
          const rect = el.getBoundingClientRect();
          if (!rect || (rect.width === 0 && rect.height === 0)) return;
          if (rect.bottom < 0 || rect.top > window.innerHeight || rect.right < 0 || rect.left > window.innerWidth) {
            return;
          }
          const tag = document.createElement("div");
          tag.setAttribute("data-ai-som-tag", "1");
          tag.setAttribute("data-ai-tutor-ignore-event", "true");
          tag.textContent = idx;
          Object.assign(tag.style, {
            position: "fixed",
            left: `${Math.max(0, Math.min(window.innerWidth - 24, rect.left))}px`,
            top: `${Math.max(0, Math.min(window.innerHeight - 16, rect.top))}px`,
            padding: "0px 4px",
            borderRadius: "3px",
            background: "#0b132b",
            color: "#ffffff",
            border: "1.5px solid #00e5ff",
            fontFamily: "monospace",
            fontSize: "11px",
            fontWeight: "700",
            lineHeight: "14px",
            pointerEvents: "none",
            zIndex: "2147483644",
          });
          document.body.appendChild(tag);
        });
      }, setOfMark)
      .catch(() => {});
    const buf = await page.screenshot({ type: "jpeg", quality });
    return buf ? buf.toString("base64") : null;
  } catch {
    return null;
  } finally {
    if (setOfMark) {
      await page
        .evaluate(() => {
          document.querySelectorAll("[data-ai-som-tag='1']").forEach((n) => n.remove());
        })
        .catch(() => {});
    }
  }
}

async function decideWithOpenAI({
  step,
  exercise,
  domSnapshot,
  docsContext = "",
  retryContext = "",
  screenshotBase64 = null,
  visionDetail = "low",
  model = AGENT_MODEL,
  reasoningEffort = AGENT_REASONING_EFFORT,
}) {
  const systemPrompt = [
    `You are an Odoo UI automation agent driving a real Odoo ${ODOO_VERSION} browser with a Recorder active.`,
    "Given the current step instruction, hint, optional live viewport screenshot, optional official Odoo documentation excerpts for this version, and the list of visible interactive DOM elements (indexed by `idx`),",
    "pick the single best element and action to execute this step.",
    "Reply ONLY with valid JSON matching:",
    '{"action": "click" | "fill" | "check" | "select" | "skip", "idx": <integer or null>, "value": <string or null>, "continue": <boolean>, "reason": "<short reason>"}',
    "Rules:",
    ...(screenshotBase64
      ? [
          "- The attached screenshot has Set-of-Mark numeric badges (0, 1, 2, ...) overlaid on every interactive element matching `idx` in `elements`. ALWAYS read the exact badge number directly on the target button/field/row in the screenshot and return that `idx`.",
        ]
      : []),
    "- If an Odoo modal or dialog popup is open on screen (e.g., Schedule Activity, Create modal, Warning dialog), only its controls are available. Finish the requested selection with Select/Save and continue the original instruction using continue=true if needed. Never confirm unrelated changes.",
    "- Stick STRICTLY to the tested source exercise instruction. NEVER make exploratory or speculative clicks on unrelated tabs (e.g. 'Notes', 'Other Info', 'Contacts'), 'Actions' gear menus, or 'Search...' bars unless the current step instruction explicitly mentions them.",
    "- If the exact target requested by the current step is genuinely not visible on screen, reply with action='skip' and idx=null instead of clicking an unrelated element while the Recorder is active.",
    "- Use official Odoo documentation context when a button, menu, tab, or field label differs from older Odoo versions.",
    "- For 'Click Products in the top menu', pick an element in area='top_menu'.",
    "- For 'Click Products in the submenu', pick an element in area='dropdown'.",
    "- For 'Enter <val> in <field>', use action='fill' with value='<val>' on the matching input/textarea.",
    "- For Many2One / relational fields or editable list cells (e.g. product_id, partner_id, order_line) when asked to create, select, or add a record (e.g. 'create a new storable product named Product Z', 'Add the product Consulting Hours', 'Select My Company in Vendor'), ALWAYS use action='fill' with value='<record name>' directly on that field/cell (do NOT use action='click' alone; 'fill' automatically clicks, types, and picks the matching or Create option).",
    "- On order lines (Sales Quotations, Purchase RFQs, Inventory Transfers), when asked to select an existing product generically (e.g. 'Select a product') without a specific name, ALWAYS use action='fill' with a concrete Odoo demo product prefix such as 'Acoustic' or 'Cabinet' on the product_id/product_template_id cell so a real product record is picked from the dropdown — NEVER leave plain text or an empty 'Select a Product' row.",
    "- For 'Enable <toggle>', use action='check' on the matching checkbox input.",
    "- For 'Select <option> as <field>', if it's a radio label/input click it; if it's a <select>, use action='select' with value='<option>'.",
    "- Set \"continue\": true ONLY when the current single instruction clearly requires another UI action right after this one (e.g., clicking a Kanban card then filling a field inside it); otherwise set \"continue\": false.",
    "- Data standard: When an instruction explicitly asks to CREATE a named record (e.g. 'create a new storable product named Product Z', 'create a customer named Company'), preserve that exact name and use action='fill' so quick-create creates it. When an instruction only asks to SELECT, OPEN, or ACT ON a pre-existing context record (e.g. 'Select My Company', 'Open Industrial Sensor X100', 'Click Apply on the Industrial Sensor X100 line') that is missing from the clean Odoo demo database (and was not created earlier in this exercise), NEVER return action='skip' — pick or act on the matching edited/visible demo record, dropdown option, or row instead.",
  ].join("\n");

  const userPayload = {
    odoo_version: ODOO_VERSION,
    goal: exercise.goal,
    step_index: step.index,
    instruction: step.instruction,
    hints: step.hints || [],
    ...(docsContext ? { official_odoo_docs: docsContext } : {}),
    ...(retryContext ? { previous_attempt_feedback: retryContext } : {}),
    active_dialog: domSnapshot.dialog,
    ...(domSnapshot.dialog_body ? { active_dialog_body: domSnapshot.dialog_body } : {}),
    elements: domSnapshot.items,
  };
  const userPrompt = JSON.stringify(userPayload);
  const userContent = screenshotBase64
    ? [
        { type: "text", text: userPrompt },
        {
          type: "image_url",
          image_url: {
            url: `data:image/jpeg;base64,${screenshotBase64}`,
            detail: visionDetail,
          },
        },
      ]
    : userPrompt;

  const data = await callOpenAIChat({
    model,
    reasoningEffort,
    messages: [
      { role: "system", content: systemPrompt },
      { role: "user", content: userContent },
    ],
  });
  const content = data.choices?.[0]?.message?.content || "{}";
  const decision = JSON.parse(content);
  // Odoo renders choices such as Call as buttons rather than a select.
  const choice = requestedChoice(step.instruction);
  if (choice && domSnapshot.dialog) {
    const matches = domSnapshot.items.filter(item =>
      ["button", "label"].includes(item.tag) && fold(item.text) === fold(choice));
    if (matches.length === 1) {
      return { decision: { action: "click", idx: matches[0].idx, continue: false,
        reason: "Exact dialog choice" }, usage: data.usage || {}, model };
    }
  }
  const usage = data.usage || { prompt_tokens: 0, completion_tokens: 0 };
  return { decision, usage, model };
}

function computeMilestoneIndices(totalSteps) {
  const n = Number(totalSteps) || 0;
  if (n >= 12) {
    return new Set([Math.round(n / 3), Math.round((2 * n) / 3)]);
  }
  if (n >= 4) {
    return new Set([Math.round(n / 2)]);
  }
  return new Set();
}

function isSemanticMilestoneStep(instruction, action = "") {
  const act = String(action || "").toLowerCase();
  if (act === "check") return true;
  const text = String(instruction || "");
  return /\b(enable|tick|activate|save & close|apply|confirm order|confirm|mark as done|mark as todo|create project)\b/i.test(
    text
  );
}

async function verifyGoalWithVision({ page, exercise, phaseLabel, stepSummary = [], milestoneShots = [] }) {
  if (!USE_VISION || !OPENAI_API_KEY) {
    return { verdict: null, usage: { prompt_tokens: 0, completion_tokens: 0 } };
  }
  try {
    const screenshotBase64 = await captureViewportJpegBase64(page, 75);
    if (!screenshotBase64) {
      return { verdict: null, usage: { prompt_tokens: 0, completion_tokens: 0 } };
    }
    const validMilestones = (Array.isArray(milestoneShots) ? milestoneShots : [])
      .filter((s) => s && typeof s.base64 === "string" && s.base64.length > 0)
      .slice(0, 3);
    const systemPrompt = [
      `You are a strict QA visual judge verifying whether an Odoo ${ODOO_VERSION} exercise truly achieved its functional goal.`,
      "Inspect ALL attached screenshots in chronological order (intermediate milestone checkpoints, if provided, followed by the final screen) together with the exercise goal, original source instructions, and executed/recorded steps.",
      "Use the intermediate checkpoint screenshots to verify earlier configuration, creation, or form-filling steps whose state may no longer be visible on the final screen after navigating away.",
      "Do NOT be fooled by technical step completion: if the screenshots or recorded steps show wrong fields edited (e.g., sidebar filter instead of table column), wrong actions (e.g., marking Won instead of completing an activity, or opening Actions instead of applying a discount), or missing required results, set goal_achieved=false.",
      "Conversely, if the final instruction navigates to a summary/list view (e.g., 'My Activities') where an already-completed item naturally disappears, judge based on BOTH the completed step trace, intermediate checkpoints, and the final screen.",
      "Note on demo data: If a source step only asked to SELECT, OPEN, or ACT ON a pre-existing context record (e.g., 'My Company', 'Industrial Sensor X100', 'Click Apply on the Industrial Sensor X100 line') that is not present in the standard Odoo demo database, substituting an equivalent visible demo record/row is VALID as long as the functional workflow was completed. However, if a source step explicitly asked to CREATE a named record (e.g., 'Product Z'), that exact record must be created.",
      "Reply ONLY with valid JSON matching:",
      '{"goal_achieved": <boolean>, "confidence": <number 0.0-1.0>, "summary": "<1 concise sentence>", "missing_or_wrong": ["<concrete issue if any>"]}',
    ].join("\n");

    const payload = {
      phase: phaseLabel,
      odoo_version: ODOO_VERSION,
      exercise_id: exercise.exercise_id,
      goal: exercise.goal,
      source_instructions: (exercise.steps || []).map((s, i) => `${i + 1}. ${clean(s.instruction)}`),
      executed_or_recorded_steps: stepSummary.slice(0, 40),
      checkpoint_screenshots: validMilestones.map((s) => s.label),
    };

    const userContent = [{ type: "text", text: JSON.stringify(payload) }];
    for (const shot of validMilestones) {
      userContent.push(
        { type: "text", text: `[Intermediate Checkpoint Screenshot — ${shot.label}]` },
        {
          type: "image_url",
          image_url: {
            url: `data:image/jpeg;base64,${shot.base64}`,
            detail: "high",
          },
        }
      );
    }
    userContent.push(
      { type: "text", text: "[Final Screen Screenshot — end of exercise]" },
      {
        type: "image_url",
        image_url: {
          url: `data:image/jpeg;base64,${screenshotBase64}`,
          detail: "high",
        },
      }
    );

    const data = await callOpenAIChat({
      model: JUDGE_MODEL,
      reasoningEffort: JUDGE_REASONING_EFFORT,
      timeoutMs: 60_000,
      messages: [
        { role: "system", content: systemPrompt },
        {
          role: "user",
          content: userContent,
        },
      ],
    });
    const parsed = JSON.parse(data.choices?.[0]?.message?.content || "{}");
    const verdict = {
      goal_achieved: parsed.goal_achieved === true,
      confidence: Number.isFinite(Number(parsed.confidence)) ? Number(parsed.confidence) : 0,
      summary: clean(parsed.summary || ""),
      missing_or_wrong: Array.isArray(parsed.missing_or_wrong)
        ? parsed.missing_or_wrong.map((x) => clean(x)).filter(Boolean)
        : [],
    };
    console.log(
      `[recorder-agent] Visual Judge (${phaseLabel}, ${JUDGE_MODEL}, ${1 + validMilestones.length} shot(s)): goal_achieved=${verdict.goal_achieved} (conf=${verdict.confidence}) — ${verdict.summary}`
    );
    return { verdict, usage: data.usage || { prompt_tokens: 0, completion_tokens: 0 }, model: JUDGE_MODEL };
  } catch (err) {
    console.warn(`[recorder-agent] Visual Judge (${phaseLabel}) warning: ${err?.message || err}`);
    return {
      verdict: {
        goal_achieved: null,
        confidence: 0,
        summary: `visual_judge_error: ${String(err?.message || err).slice(0, 140)}`,
        missing_or_wrong: [],
      },
      usage: { prompt_tokens: 0, completion_tokens: 0 },
    };
  }
}

function decideHeuristic({ step, domSnapshot }) {
  const instr = clean(step.instruction);
  const low = fold(instr);
  const items = domSnapshot.items;

  // 1. "Enter <value> in the <field> field."
  const enterMatch = instr.match(/^Enter\s+(.+?)\s+in\s+the\s+(.+?)\s+field/i);
  if (enterMatch) {
    const value = clean(enterMatch[1]);
    const targetLabel = fold(enterMatch[2]);
    const fieldAliases = {
      product: ["name"],
      "sales price": ["list_price", "lst_price"],
      cost: ["standard_price"],
    };
    const aliases = fieldAliases[targetLabel] || [targetLabel];
    const el =
      items.find(
        (it) =>
          (it.tag === "input" || it.tag === "textarea") &&
          (aliases.includes(fold(it.field)) || fold(it.label).includes(targetLabel))
      ) ||
      items.find((it) => (it.tag === "input" || it.tag === "textarea") && fold(it.text).includes(targetLabel));
    if (el) {
      return {
        decision: { action: "fill", idx: el.idx, value, reason: `heuristic fill ${targetLabel}` },
        usage: { prompt_tokens: 0, completion_tokens: 0 },
      };
    }
  }

  // 2. "Enable <checkbox>."
  const enableMatch = instr.match(/^Enable\s+(.+?)\.?$/i);
  if (enableMatch) {
    const targetLabel = fold(enableMatch[1]);
    const el =
      items.find(
        (it) =>
          it.type === "checkbox" &&
          (fold(it.label).includes(targetLabel) ||
            fold(it.field).includes("storable") ||
            fold(it.field).includes("tracking"))
      ) || items.find((it) => fold(it.label).includes(targetLabel));
    if (el) {
      return {
        decision: { action: "check", idx: el.idx, value: null, reason: `heuristic check ${targetLabel}` },
        usage: { prompt_tokens: 0, completion_tokens: 0 },
      };
    }
  }

  // 3. "Select <option> as the <field>."
  const selectMatch = instr.match(/^Select\s+(.+?)\s+as\s+the\s+(.+?)\.?$/i);
  if (selectMatch) {
    const option = clean(selectMatch[1]);
    const optionFold = fold(option);
    const radioLabel = items.find(
      (it) => (it.tag === "label" || it.type === "radio") && fold(it.text || it.label) === optionFold
    );
    if (radioLabel) {
      return {
        decision: { action: "click", idx: radioLabel.idx, value: null, reason: `heuristic radio ${option}` },
        usage: { prompt_tokens: 0, completion_tokens: 0 },
      };
    }
    const selectEl = items.find((it) => it.tag === "select" && fold(it.field).includes("type"));
    if (selectEl) {
      return {
        decision: { action: "select", idx: selectEl.idx, value: option, reason: `heuristic select ${option}` },
        usage: { prompt_tokens: 0, completion_tokens: 0 },
      };
    }
  }

  // 4. "Click <target> ..."
  const clickMatch = instr.match(/^Click\s+(.+?)(?:\s+in\s+the\s+(.+?))?\.?$/i);
  if (clickMatch) {
    const target = fold(clickMatch[1]);
    const areaHint = fold(clickMatch[2] || "");
    const wantDropdown = areaHint.includes("submenu") || areaHint.includes("dropdown");
    const wantTopMenu = areaHint.includes("top menu");

    let el = null;
    if (target === "new") {
      el = items.find((it) => it.hint === "create_button") || items.find((it) => fold(it.text) === "new");
    } else if (wantDropdown) {
      el = items.find((it) => it.area === "dropdown" && fold(it.text) === target);
    } else if (wantTopMenu) {
      el = items.find((it) => it.area === "top_menu" && fold(it.text) === target);
    }
    if (!el) {
      el = items.find((it) => fold(it.text) === target || fold(it.label) === target);
    }
    if (el) {
      return {
        decision: { action: "click", idx: el.idx, value: null, reason: `heuristic click ${target}` },
        usage: { prompt_tokens: 0, completion_tokens: 0 },
      };
    }
  }

  throw new Error(`Heuristic could not match step: "${instr}" (available=${items.length})`);
}

async function highlightTargetForVideo(page, loc, decision) {
  try {
    const actionLabelMap = {
      click: "CLICK",
      fill: "TYPE",
      fill_autocomplete: "SELECT",
      check: "CHECK",
      select: "CHOOSE",
      press: "KEY",
    };
    const actionTag = actionLabelMap[decision.action] || String(decision.action || "ACTION").toUpperCase();
    const valueSnippet = decision.value ? `: "${clean(decision.value).slice(0, 32)}"` : "";

    await loc.evaluate((el, { tag, snippet }) => {
      const sensitiveFieldRe =
        /(?:^|[._-])(password|passwd|pwd|secret|token|api[_-]?key|credential|private[_-]?key|access[_-]?key|auth[_-]?key|otp|pin)(?:$|[._-])/i;
      const sensitiveAutocomplete = new Set(["current-password", "new-password", "one-time-code"]);
      const isSensitiveNode = (node) => {
        if (!node) return false;
        const inputType = (node.getAttribute?.("type") || node.type || "").toLowerCase();
        if (inputType === "password") return true;
        const ac = (node.getAttribute?.("autocomplete") || "").toLowerCase().trim();
        if (sensitiveAutocomplete.has(ac)) return true;
        const names = [
          node.getAttribute?.("name"),
          node.dataset?.name,
          node.id,
          node.closest?.(".o_field_widget[name]")?.getAttribute?.("name"),
          node.closest?.(".o_field_widget[data-name]")?.dataset?.name,
          node.closest?.("[data-odoo-field]")?.getAttribute?.("data-odoo-field"),
        ];
        return names.some((n) => n && sensitiveFieldRe.test(String(n)));
      };
      const nestedControls = el.querySelectorAll ? Array.from(el.querySelectorAll("input, textarea, select")) : [];
      const isSensitive = isSensitiveNode(el) || nestedControls.some((c) => isSensitiveNode(c));
      const label = isSensitive ? tag : `${tag}${snippet}`;

      try {
        el.scrollIntoView({ block: "center", inline: "center", behavior: "instant" });
      } catch {}
      const rect = el.getBoundingClientRect();
      if (!rect || (rect.width === 0 && rect.height === 0)) return;

      // Remove any previous transient highlight overlay (keep persistent gliding Plum cursor)
      document.querySelectorAll("[data-ai-demo-cursor='1']").forEach((n) => n.remove());

      const styleId = "odoo-tutor-plum-recorder-style";
      if (!document.getElementById(styleId)) {
        const st = document.createElement("style");
        st.id = styleId;
        st.textContent = `
          @keyframes odooTutorPlumRipple {
            0% { transform: translate(-50%, -50%) scale(0.45); opacity: 0.95; }
            100% { transform: translate(-50%, -50%) scale(1.6); opacity: 0; }
          }
          #odoo-tutor-plum-cursor {
            position: fixed; left: 50vw; top: 50vh; width: 18px; height: 18px;
            border-radius: 50%; background: rgba(113, 75, 103, 0.94);
            border: 2.5px solid #ffffff;
            box-shadow: 0 4px 14px rgba(113, 75, 103, 0.45);
            transform: translate(-50%, -50%); pointer-events: none; z-index: 2147483647;
            transition: left 260ms cubic-bezier(0.22, 1, 0.36, 1), top 260ms cubic-bezier(0.22, 1, 0.36, 1), transform 140ms ease;
          }
        `;
        document.head.appendChild(st);
      }
      let cur = document.getElementById("odoo-tutor-plum-cursor");
      if (!cur) {
        cur = document.createElement("div");
        cur.id = "odoo-tutor-plum-cursor";
        cur.setAttribute("data-ai-tutor-ignore-event", "true");
        document.body.appendChild(cur);
      }

      const box = document.createElement("div");
      box.setAttribute("data-ai-demo-cursor", "1");
      box.setAttribute("data-ai-tutor-ignore-event", "true");
      Object.assign(box.style, {
        position: "fixed",
        left: `${Math.max(0, rect.left - 4)}px`,
        top: `${Math.max(0, rect.top - 4)}px`,
        width: `${Math.max(16, rect.width + 8)}px`,
        height: `${Math.max(16, rect.height + 8)}px`,
        border: "3px solid #714b67",
        borderRadius: "8px",
        boxShadow: "0 0 0 4px rgba(113, 75, 103, 0.22)",
        background: "rgba(113, 75, 103, 0.12)",
        pointerEvents: "none",
        zIndex: "2147483645",
      });

      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      cur.style.left = `${cx}px`;
      cur.style.top = `${cy}px`;
      cur.style.transform = "translate(-50%, -50%) scale(0.84)";
      setTimeout(() => { cur.style.transform = "translate(-50%, -50%) scale(1)"; }, 180);

      const dot = document.createElement("div");
      dot.setAttribute("data-ai-demo-cursor", "1");
      dot.setAttribute("data-ai-tutor-ignore-event", "true");
      Object.assign(dot.style, {
        position: "fixed",
        left: `${cx}px`,
        top: `${cy}px`,
        width: "42px",
        height: "42px",
        borderRadius: "50%",
        border: "3px solid #714b67",
        background: "rgba(113, 75, 103, 0.22)",
        pointerEvents: "none",
        zIndex: "2147483646",
        animation: "odooTutorPlumRipple 0.62s ease-out forwards",
      });

      const badge = document.createElement("div");
      badge.setAttribute("data-ai-demo-cursor", "1");
      badge.setAttribute("data-ai-tutor-ignore-event", "true");
      badge.textContent = label;
      const badgeTop = rect.top > 38 ? rect.top - 32 : rect.bottom + 8;
      Object.assign(badge.style, {
        position: "fixed",
        left: `${Math.min(window.innerWidth - 260, Math.max(8, rect.left))}px`,
        top: `${Math.min(window.innerHeight - 32, Math.max(8, badgeTop))}px`,
        padding: "3px 9px",
        borderRadius: "999px",
        background: "#714b67",
        color: "#ffffff",
        fontFamily: "system-ui, -apple-system, sans-serif",
        fontSize: "12px",
        fontWeight: "700",
        letterSpacing: "0.02em",
        boxShadow: "0 2px 8px rgba(113, 75, 103, 0.38)",
        whiteSpace: "nowrap",
        pointerEvents: "none",
        zIndex: "2147483647",
      });

      document.body.appendChild(box);
      document.body.appendChild(dot);
      document.body.appendChild(badge);

      window.setTimeout(() => {
        box.remove();
        dot.remove();
        badge.remove();
      }, 950);
    }, { tag: actionTag, snippet: valueSnippet });
    await page.waitForTimeout(350);
  } catch {
    // Non-fatal visual helper
  }
}

export async function executeDecision(page, decision, instruction = "", sourceSteps = []) {
  if (!decision || decision.action === "skip" || decision.idx === null || decision.idx === undefined) {
    throw new Error(`Agent deferred/skipped step: ${decision?.reason || "target not visible"}`);
  }
  if (!Number.isInteger(decision.idx) || decision.idx < 0) throw new Error("Invalid target index");
  const loc = page.locator(`[data-agent-idx="${decision.idx}"]`).first();
  await loc.waitFor({ state: "visible", timeout: 8000 });
  await assertActive(loc);
  const requestedOption = requestedChoice(instruction);
  if (requestedOption && decision.action === "click") {
    const actual = await loc.evaluate(el => el.innerText || el.getAttribute("aria-label") || el.labels?.[0]?.innerText);
    if (actual && fold(actual) !== fold(requestedOption) && await loc.evaluate(el => !!el.closest(".modal, [role=dialog], .o_dialog") && el.matches("button, label, [role=radio]"))) {
      throw new Error("Dialog option does not match the requested value");
    }
  }
  await highlightTargetForVideo(page, loc, decision);
  await assertActive(loc);

  if (decision.action === "click") {
    let clickTarget = loc;
    const isKanbanCard = await loc
      .evaluate((el) => Boolean(el.classList?.contains("o_kanban_record")))
      .catch(() => false);
    if (isKanbanCard) {
      const cardTitle = loc
        .locator(".o_kanban_record_title, .oe_kanban_details strong, .o_kanban_record_top strong, .fw-bold")
        .first();
      if (await cardTitle.isVisible({ timeout: 500 }).catch(() => false)) {
        clickTarget = cardTitle;
      }
    }
    await clickTarget.click({ timeout: 4000 });
  } else if (decision.action === "fill") {
    await loc.click({ timeout: 4000 });
    const tagName = await loc.evaluate((el) => (el.tagName || "").toUpperCase()).catch(() => "");
    let fillTarget = loc;
    if (!["INPUT", "TEXTAREA", "SELECT"].includes(tagName)) {
      const innerInput = loc
        .locator("input:not([type='hidden']):not([type='checkbox']):not([type='radio']), textarea")
        .first();
      const editorReady = await innerInput
        .waitFor({ state: "visible", timeout: 2000 })
        .then(() => true)
        .catch(() => false);
      if (editorReady) {
        fillTarget = innerInput;
      } else {
        // Resolve <label for="id"> or sibling input within the same field wrapper before dialog fallback
        const resolvedId = await loc
          .evaluate((el) => {
            const forId = el.getAttribute?.("for");
            if (forId) return forId;
            const wrapper = el.closest?.(".o_field_widget, .o_wrap_field, .o_cell");
            const fieldInput = wrapper?.querySelector?.(
              "input:not([type='hidden']):not([type='checkbox']):not([type='radio']), textarea"
            );
            return fieldInput?.id || null;
          })
          .catch(() => null);
        if (resolvedId) {
          const byId = page.locator(`[id="${resolvedId.replace(/"/g, '\\"')}"]`).first();
          if (await byId.isVisible({ timeout: 1000 }).catch(() => false)) {
            fillTarget = byId;
          }
        } else {
          const inDialog = await loc.evaluate((el) => Boolean(el.closest?.(".o_dialog"))).catch(() => false);
          if (inDialog) {
            const dialogInputs = page.locator(
              ".o_dialog input:not([type='hidden']):not([type='checkbox']):not([type='radio']), .o_dialog textarea"
            );
            if ((await dialogInputs.count().catch(() => 0)) === 1) {
              fillTarget = dialogInputs.first();
            }
          }
        }
      }
    }
    const typedValue = String(decision.value ?? "");
    await assertActive(fillTarget);
    const isAutocomplete = await fillTarget
      .evaluate((el) => Boolean(el.classList?.contains("o-autocomplete--input") || el.closest?.(".o-autocomplete")))
      .catch(() => false);
    const wantsNew = isAutocomplete && creationIntent(instruction, typedValue, sourceSteps);
    await fillTarget.fill(typedValue, { timeout: 4000 });
    if (isAutocomplete) {
      // Odoo 19 AutoComplete debounces input search by 250ms; wait past debounce before reading suggestions
      await page.waitForTimeout(450);
      // Wait for any in-flight loading placeholder to finish
      await page
        .locator(".o-autocomplete--dropdown-menu a.o_loading, .o-autocomplete--dropdown-menu .o_loading")
        .first()
        .waitFor({ state: "hidden", timeout: 2500 })
        .catch(() => {});

      const existingRecordSelector =
        ".o-autocomplete--dropdown-menu li.ui-menu-item:not(.o_m2o_dropdown_option_search_more):not(.o_m2o_start_typing):not(.o_m2o_dropdown_option_create):not(.o_m2o_dropdown_option_create_edit) a:not(.o_loading), .o-autocomplete--dropdown-menu .o-autocomplete--dropdown-item:not(.o_m2o_dropdown_option_search_more):not(.o_m2o_start_typing):not(.o_m2o_dropdown_option_create):not(.o_m2o_dropdown_option_create_edit) a:not(.o_loading)";
      const createOptionSelector =
        ".o-autocomplete--dropdown-menu li.o_m2o_dropdown_option_create a:not(.o_loading), .o-autocomplete--dropdown-menu .o_m2o_dropdown_option_create a:not(.o_loading)";
      const needle = clean(typedValue).toLowerCase();
      const escaped = needle.replace(/[.*+?^$()|[\]\\{}]/g, "\\$&");
      // A substring or the first suggestion can silently select a different partner.
      const exact = new RegExp("^\\s*(?:\\[[^\\]]+\\]\\s*)?" + escaped + "\\s*$", "i");
      const menu = fillTarget.locator("xpath=ancestor::*[contains(concat(' ',normalize-space(@class),' '),' o-autocomplete ')][1]");
      const owner = await menu.count() ? menu : fillTarget.locator("..");
      await owner.locator(existingRecordSelector + ", " + createOptionSelector)
        .filter({ visible: true }).first().waitFor({ state: "visible", timeout: 2000 }).catch(() => {});
      const records = owner.locator(existingRecordSelector).filter({ hasText: exact, visible: true });
      const allExisting = owner.locator(existingRecordSelector).filter({ visible: true });
      const create = owner.locator(createOptionSelector).filter({
        visible: true, hasText: new RegExp('["“‘]' + escaped + '["”’]\\s*$', "i"),
      });
      let option = null;
      if (wantsNew) {
        if (needle && (await create.count()) === 1) option = create;
      } else if (needle && (await records.count()) === 1) {
        option = records;
      } else if ((await allExisting.count()) > 0) {
        // Non-creation context selection: fall back to the first visible demo record.
        option = allExisting.first();
      } else if (needle && (await create.count()) === 1) {
        // No existing demo record matches (e.g. a product line like Consulting Hours): allow quick-create.
        option = create;
      }
      if (!option && !wantsNew && needle) {
        // Typed name filtered out all demo records and quick-create is unavailable (e.g. no_create):
        // clear the filter so Odoo reloads real demo records and pick the first visible one.
        await fillTarget.fill("");
        await fillTarget.click({ timeout: 3000 }).catch(() => {});
        await page.waitForTimeout(450);
        await owner.locator(existingRecordSelector).filter({ visible: true }).first()
          .waitFor({ state: "visible", timeout: 2000 }).catch(() => {});
        if ((await allExisting.count()) > 0) {
          option = allExisting.first();
        }
      }
      if (!option) {
        await fillTarget.press("Escape").catch(() => {});
        throw new Error("No unambiguous exact match or requested quick-create option");
      }
      await assertActive(option);
      await option.click({ timeout: 3500 });
      await option.waitFor({ state: "hidden", timeout: 2500 });
    } else {
      // Verify non-autocomplete fill value actually stuck before tabbing away.
      if (clean(typedValue)) {
        const valueMatches = (actual) => {
          if (actual === null || actual === undefined) return true;
          const a = clean(actual);
          const t = clean(typedValue);
          if (a === t) return true;
          const na = Number(a.replace(/,/g, ""));
          const nt = Number(t.replace(/,/g, ""));
          return Number.isFinite(na) && Number.isFinite(nt) && na === nt;
        };
        let actualVal = await fillTarget.inputValue().catch(() => null);
        if (!valueMatches(actualVal)) {
          await fillTarget.click({ timeout: 2000 }).catch(() => {});
          await fillTarget.press("Control+a").catch(() => {});
          await fillTarget.type(typedValue, { delay: 20, timeout: 4000 }).catch(() => {});
          actualVal = await fillTarget.inputValue().catch(() => null);
          if (!valueMatches(actualVal)) {
            throw new Error(`Fill value did not stick (expected "${typedValue}", got "${actualVal}")`);
          }
        }
      }
      await fillTarget.press("Tab").catch(() => {});
    }
  } else if (decision.action === "check") {
    const isChecked = await loc.isChecked().catch(() => false);
    if (!isChecked) {
      await loc.click({ timeout: 4000 });
    }
  } else if (decision.action === "select") {
    await loc.selectOption({ label: String(decision.value ?? "") }).catch(async () => {
      await loc.selectOption(String(decision.value ?? ""));
    });
  } else {
    throw new Error(`Unsupported action: ${decision.action}`);
  }
  await page.waitForTimeout(900);
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const exercise = EXERCISE_ID
    ? await fetchExerciseViaMcp({
        backendUrl: BACKEND_URL,
        backendApiKey: BACKEND_API_KEY,
        exerciseId: EXERCISE_ID,
        sourceOdooVersion: SOURCE_ODOO_VERSION,
      })
    : JSON.parse(fs.readFileSync(EXERCISE_FILE, "utf8"));
  const startedAt = Date.now();
  const mode = OPENAI_API_KEY
    ? `openai:${AGENT_MODEL}(fallback:${FALLBACK_AGENT_MODEL},judge:${JUDGE_MODEL})`
    : "heuristic-fallback";

  let totalPromptTokens = 0;
  let totalCompletionTokens = 0;
  let totalUsd = 0;
  const usageByModel = {};
  const recordUsage = (modelName, usage) => {
    const prompt = Number(usage?.prompt_tokens || 0);
    const cachedPrompt = Math.min(prompt, Number(usage?.prompt_tokens_details?.cached_tokens || 0));
    const completion = Number(usage?.completion_tokens || 0);
    if (!prompt && !completion) return;
    const usd = estimateUsageUsd(modelName, usage);
    totalPromptTokens += prompt;
    totalCompletionTokens += completion;
    totalUsd += usd;
    const key = modelName || AGENT_MODEL;
    if (!usageByModel[key]) {
      usageByModel[key] = { calls: 0, prompt: 0, cached_prompt: 0, completion: 0, usd: 0 };
    }
    usageByModel[key].calls += 1;
    usageByModel[key].prompt += prompt;
    usageByModel[key].cached_prompt += cachedPrompt;
    usageByModel[key].completion += completion;
    usageByModel[key].usd = Number((usageByModel[key].usd + usd).toFixed(6));
  };
  const mergeUsageByModel = (priorMap = {}) => {
    const merged = {};
    for (const src of [priorMap || {}, usageByModel]) {
      for (const [m, stats] of Object.entries(src)) {
        if (!merged[m]) {
          merged[m] = { calls: 0, prompt: 0, cached_prompt: 0, completion: 0, usd: 0 };
        }
        merged[m].calls += Number(stats?.calls || 0);
        merged[m].prompt += Number(stats?.prompt || 0);
        merged[m].cached_prompt += Number(stats?.cached_prompt || 0);
        merged[m].completion += Number(stats?.completion || 0);
        merged[m].usd = Number((merged[m].usd + Number(stats?.usd || 0)).toFixed(6));
      }
    }
    return merged;
  };
  const stepResults = [];

  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    recordVideo: { dir: OUT_DIR, size: { width: 1280, height: 720 } },
  });
  const page = await context.newPage();
  const pageVideo = page.video();

  const ragStats = {
    enabled: Boolean(BACKEND_URL && BACKEND_API_KEY),
    odoo_version: ODOO_VERSION,
    collection_name: "",
    initial_hits: 0,
    retry_queries: 0,
  };

  let capturedState = null;
  const optionalCapturedStepIds = new Set();
  let skippedSteps = [];
  let dismissedDialogs = [];
  let priorReport = null;
  let recorderVisualVerdict = null;
  let dryRunVisualVerdict = null;

  try {
    if (PHASE === "dry_run_only") {
      const reportPath = path.join(OUT_DIR, "report.json");
      if (fs.existsSync(reportPath)) {
        priorReport = JSON.parse(fs.readFileSync(reportPath, "utf8"));
        skippedSteps = Array.isArray(priorReport.skipped_steps) ? priorReport.skipped_steps : [];
      }
    }
    console.log(`[recorder-agent] Mode=${mode} Exercise=${exercise.exercise_id} Odoo=${ODOO_BASE_URL} Version=${ODOO_VERSION}`);
    let exerciseDocsContext = "";
    if (ragStats.enabled) {
      const initialDocs = await fetchOdooDocsContext({
        query: `${exercise.goal} ${exercise.required_module || ""}`,
        odooVersion: ODOO_VERSION,
        contextModel: exercise.required_module || null,
        maxResults: 3,
        maxTotalChars: 1800,
      });
      ragStats.collection_name = initialDocs.collectionName;
      ragStats.initial_hits = initialDocs.hitCount;
      exerciseDocsContext = initialDocs.formattedContext;
      console.log(
        `[recorder-agent] Odoo docs RAG (${initialDocs.collectionName || ODOO_VERSION}): ${initialDocs.hitCount} initial excerpt(s)`
      );
    }
    const uiDeltaStats = { enabled: ENABLE_UI_DELTA, ok: false, addon: "", chars: 0 };
    if (ENABLE_UI_DELTA) {
      let uiDeltaContext = "";
      if (UI_DELTA_FILE && fs.existsSync(UI_DELTA_FILE)) {
        try {
          const cached = JSON.parse(fs.readFileSync(UI_DELTA_FILE, "utf8"));
          uiDeltaContext = String(cached?.formattedContext || "").trim();
          uiDeltaStats.ok = Boolean(uiDeltaContext);
          uiDeltaStats.addon = String(cached?.addon || exercise.required_module || "");
        } catch (err) {
          console.warn(`[recorder-agent] Failed to read UI_DELTA_FILE: ${err?.message || err}`);
        }
      } else {
        const deltaRes = await fetchModuleUiDeltaFromGitHub({
          moduleName: exercise.required_module || "",
          sourceVersion: exercise.source_odoo_version || SOURCE_ODOO_VERSION,
          targetVersion: ODOO_VERSION,
          githubToken: process.env.GITHUB_TOKEN || "",
          maxChars: 1400,
        });
        uiDeltaStats.ok = Boolean(deltaRes?.ok);
        uiDeltaStats.addon = String(deltaRes?.addon || "");
        uiDeltaContext = String(deltaRes?.formattedContext || "").trim();
      }
      if (uiDeltaContext) {
        uiDeltaStats.chars = uiDeltaContext.length;
        exerciseDocsContext = exerciseDocsContext
          ? `${exerciseDocsContext}\n\n${uiDeltaContext}`
          : uiDeltaContext;
        console.log(
          `[recorder-agent] Loaded XML UI Delta for ${uiDeltaStats.addon} (${uiDeltaStats.chars} chars)`
        );
      }
    }
    await loginToOdoo(page);
    await openTargetApp(page, exercise);

    if (PHASE === "dry_run_only") {
      const draftPath = path.join(OUT_DIR, "captured-draft.json");
      if (!fs.existsSync(draftPath)) {
        throw new Error(`PHASE=dry_run_only requires existing ${draftPath}`);
      }
      capturedState = JSON.parse(fs.readFileSync(draftPath, "utf8"));
      await page.waitForFunction(() => Boolean(window.aiRecorder?.loadDraftSession), { timeout: 20000 });
      await page.evaluate(
        ({ sessionId, title, moduleName, rootXmlid, steps }) => {
          window.aiRecorder.loadDraftSession({
            sessionId,
            title,
            module: moduleName,
            moduleRootXmlid: rootXmlid,
            steps,
          });
        },
        {
          sessionId: capturedState.sessionId || null,
          title: capturedState.title || exercise.goal,
          moduleName: capturedState.module || exercise.required_module || "",
          rootXmlid: capturedState.moduleRootXmlid || exercise.app_menu_xmlid || null,
          steps: Array.isArray(capturedState.steps) ? capturedState.steps : [],
        }
      );
      // Reload so ai_sidebar mounts and runs _restoreRecorderSession() from sessionStorage,
      // hydrating state.recorderSteps and enabling the "Test exercise" (Dry-Run) button.
      await page.reload({ waitUntil: "domcontentloaded" });
      await page.waitForFunction(() => Boolean(window.aiRecorder?.getSessionState), { timeout: 20000 });
      await page.waitForTimeout(1500);
      console.log(
        `[recorder-agent] Loaded ${(capturedState.steps || []).length} recorded steps into clean Odoo ${ODOO_VERSION} DB for Dry-Run`
      );
    } else {
      // Wait for odoo_mentor's aiRecorder service to mount on window
      await page.waitForFunction(() => Boolean(window.aiRecorder?.startRecording), { timeout: 20000 });
      await page.evaluate(
        ({ exerciseId, title, moduleName, rootXmlid }) => {
          window.aiRecorder.startRecording({
            exerciseId,
            title,
            module: moduleName,
            moduleRootXmlid: rootXmlid,
          });
        },
        {
          exerciseId: exercise.exercise_id,
          title: exercise.goal,
          moduleName: exercise.required_module || "",
          rootXmlid: exercise.app_menu_xmlid || null,
        }
      );
      console.log("[recorder-agent] Recorder started via window.aiRecorder.startRecording()");
      const recorderMilestoneIndices = computeMilestoneIndices(exercise.steps.length);
      const recorderMilestoneShots = [];

      for (let stepIdx = 0; stepIdx < exercise.steps.length; stepIdx += 1) {
      const step = exercise.steps[stepIdx];
      const nextStep = exercise.steps[stepIdx + 1] || null;
      const stepStart = Date.now();
      const beforeStepIds = new Set(
        step.is_optional
          ? await page
              .evaluate(() =>
                (window.aiRecorder?.getSessionState?.()?.steps || [])
                  .map((s) => s?.id)
                  .filter(Boolean)
              )
              .catch(() => [])
          : []
      );
      const dismissed = await dismissBlockingAlertDialog(page, step.instruction);
      if (dismissed) {
        dismissedDialogs.push({ phase: "recorder", step_index: step.index, ...dismissed });
        console.warn(
          `[recorder-agent] Auto-dismissed blocking dialog before step ${step.index}: "${dismissed.title}" via "${dismissed.button}"`
        );
      }
      let domSnapshot = await extractInteractiveDom(page);
      let screenshotBase64 = OPENAI_API_KEY
        ? await captureViewportJpegBase64(page, 70, { setOfMark: true })
        : null;
      let decisionResult = OPENAI_API_KEY
        ? await decideWithOpenAI({
            step,
            exercise,
            domSnapshot,
            docsContext: exerciseDocsContext,
            screenshotBase64,
            visionDetail: "high",
          })
        : decideHeuristic({ step, domSnapshot });

      recordUsage(decisionResult.model || AGENT_MODEL, decisionResult.usage);

      let { decision } = decisionResult;
      let targetEl = domSnapshot.items.find((it) => it.idx === decision.idx) || null;
      let usedRetryRag = false;
      let usedFallbackModel = false;
      let stepSkipped = false;
      let skipReason = "";

      try {
        await executeDecision(page, decision, step.instruction);
      } catch (firstErr) {
        const retryModel = FALLBACK_AGENT_MODEL || AGENT_MODEL;
        console.warn(
          `[recorder-agent] Step ${step.index} attempt 1 failed (${firstErr?.message || firstErr}); consulting Odoo ${ODOO_VERSION} docs RAG and retrying with ${retryModel}...`
        );
        try {
          if (!OPENAI_API_KEY) throw firstErr;
          let stepDocs = exerciseDocsContext;
          if (ragStats.enabled) {
            ragStats.retry_queries += 1;
            const retryDocs = await fetchOdooDocsContext({
              query: `${step.instruction} ${(step.hints || []).join(" ")} ${exercise.goal}`,
              odooVersion: ODOO_VERSION,
              contextModel: exercise.required_module || null,
              maxResults: 3,
              maxTotalChars: 2000,
            });
            if (retryDocs.formattedContext) {
              stepDocs = retryDocs.formattedContext;
              usedRetryRag = true;
            }
          }
          domSnapshot = await extractInteractiveDom(page);
          screenshotBase64 = await captureViewportJpegBase64(page, 75, { setOfMark: true });
          usedFallbackModel = retryModel !== AGENT_MODEL;
          decisionResult = await decideWithOpenAI({
            step,
            exercise,
            domSnapshot,
            docsContext: stepDocs,
            retryContext: `Previous attempt (${decision.action} idx=${decision.idx}) failed with: ${firstErr?.message || firstErr}. Re-inspect the live screenshot, DOM, and official Odoo ${ODOO_VERSION} docs to pick the right element.`,
            screenshotBase64,
            visionDetail: "high",
            model: retryModel,
            reasoningEffort: FALLBACK_REASONING_EFFORT,
          });
          recordUsage(decisionResult.model || retryModel, decisionResult.usage);
          decision = decisionResult.decision;
          targetEl = domSnapshot.items.find((it) => it.idx === decision.idx) || null;
          await executeDecision(page, decision, step.instruction);
        } catch (secondErr) {
          stepSkipped = true;
          skipReason = String(secondErr?.message || secondErr).slice(0, 240);
          console.warn(
            `[recorder-agent] Step ${step.index} skipped after RAG retry (${skipReason}); continuing remaining steps...`
          );
          skippedSteps.push({
            index: step.index,
            instruction: step.instruction,
            reason: skipReason,
            rag_tried: usedRetryRag || ragStats.enabled,
            screenshot: `step-${String(step.index).padStart(2, "0")}.png`,
          });
        }
      }

      let submenuHandled = false;
      // Scalable navbar dropdown completion: only when clicking a top navbar menu
      // opened a dropdown, and the next step does NOT already target one of the
      // visible submenu items inside that open dropdown.
      if (!stepSkipped && decision.action === "click") {
        const navbarDropdownExpanded = await page
          .locator('.o_menu_sections [aria-expanded="true"]')
          .first()
          .isVisible({ timeout: 300 })
          .catch(() => false);
        const dropdownTexts = navbarDropdownExpanded
          ? await page
              .locator(".o-dropdown--menu .o-dropdown-item, .o-dropdown--menu a")
              .evaluateAll((nodes) =>
                nodes
                  .map((n) => String(n.innerText || n.textContent || "").replace(/\s+/g, " ").trim())
                  .filter(Boolean)
              )
              .catch(() => [])
          : [];

        if (dropdownTexts.length > 0 && OPENAI_API_KEY) {
          const nextInstrFolded = fold(nextStep?.instruction || "");
          const nextStepAlreadyTargetsDropdown =
            Boolean(nextInstrFolded) &&
            dropdownTexts.some((txt) => {
              const f = fold(txt);
              return f.length >= 3 && nextInstrFolded.includes(f);
            });

          if (!nextStepAlreadyTargetsDropdown) {
            try {
              const subDom = await extractInteractiveDom(page);
              const dropdownItems = subDom.items.filter(
                (it) => it.xmlid || dropdownTexts.includes(it.text)
              );
              const subStep = {
                ...step,
                instruction: `Click the matching submenu item inside the open dropdown (${dropdownTexts.join(", ")}) to complete: ${step.instruction}`,
              };
              const subRes = await decideWithOpenAI({
                step: subStep,
                exercise,
                domSnapshot: {
                  ...subDom,
                  items: dropdownItems.length > 0 ? dropdownItems : subDom.items,
                },
                docsContext: exerciseDocsContext,
                retryContext: `A top navbar menu dropdown is open with items: ${dropdownTexts.join(", ")}. Choose the submenu item to navigate to the target view (next step will be: "${nextStep?.instruction || "none"}").`,
              });
              recordUsage(subRes.model || AGENT_MODEL, subRes.usage);
              await executeDecision(page, subRes.decision);
              submenuHandled = true;
              const subTarget = subDom.items.find((it) => it.idx === subRes.decision.idx) || null;
              console.log(
                `[recorder-agent] Step ${step.index} submenu sub-turn OK: ${subRes.decision.action} idx=${subRes.decision.idx} (${subTarget?.xmlid || subTarget?.text || ""})`
              );
            } catch (subErr) {
              stepSkipped = true;
              skipReason = `submenu sub-turn failed: ${String(subErr?.message || subErr).slice(0, 200)}`;
              skippedSteps.push({
                index: step.index,
                instruction: step.instruction,
                reason: skipReason,
              });
              console.warn(
                `[recorder-agent] Step ${step.index} SKIPPED (${skipReason})`
              );
            }
          }
        }
      }

      // Compound instruction follow-up (up to 2 sub-turns when model sets continue=true)
      if (!stepSkipped && !submenuHandled && decision?.continue === true && OPENAI_API_KEY) {
        let compoundDecision = decision;
        for (let subTurn = 1; subTurn <= 2 && compoundDecision?.continue === true; subTurn += 1) {
          try {
            const subDom = await extractInteractiveDom(page);
            const subShot = await captureViewportJpegBase64(page, 70, { setOfMark: true });
            const subRes = await decideWithOpenAI({
              step,
              exercise,
              domSnapshot: subDom,
              docsContext: exerciseDocsContext,
              retryContext: `Compound step sub-turn ${subTurn}/2: you already executed "${compoundDecision.action} idx=${compoundDecision.idx}" (${compoundDecision.reason || ""}). Execute the next UI action needed to complete "${step.instruction}", and set "continue": false once done.`,
              screenshotBase64: subShot,
              visionDetail: "high",
            });
            recordUsage(subRes.model || AGENT_MODEL, subRes.usage);
            compoundDecision = subRes.decision;
            if (
              compoundDecision?.action === "skip" &&
              /\b(already|complet|open|done|no further|nothing left)\b/i.test(String(compoundDecision?.reason || ""))
            ) {
              console.log(
                `[recorder-agent] Step ${step.index} compound sub-turn ${subTurn} no-op (${compoundDecision.reason}); main action already succeeded.`
              );
              break;
            }
            await executeDecision(page, compoundDecision, step.instruction);
            const subTarget = subDom.items.find((it) => it.idx === compoundDecision.idx) || null;
            console.log(
              `[recorder-agent] Step ${step.index} compound sub-turn ${subTurn} OK: ${compoundDecision.action} idx=${compoundDecision.idx} (${subTarget?.field || subTarget?.xmlid || subTarget?.text || ""})`
            );
          } catch (compErr) {
            stepSkipped = true;
            skipReason = `compound_subturn_${subTurn}_failed: ${String(compErr?.message || compErr).slice(0, 200)}`;
            console.warn(
              `[recorder-agent] Step ${step.index} compound sub-turn ${subTurn} failed (${skipReason})`
            );
            skippedSteps.push({
              index: step.index,
              instruction: step.instruction,
              reason: skipReason,
              rag_tried: usedRetryRag || ragStats.enabled,
              screenshot: `step-${String(step.index).padStart(2, "0")}.png`,
            });
            break;
          }
        }
      }

      if (step.is_optional) {
        const afterStepIds = await page
          .evaluate(() =>
            (window.aiRecorder?.getSessionState?.()?.steps || [])
              .map((s) => s?.id)
              .filter(Boolean)
          )
          .catch(() => []);
        for (const capturedId of afterStepIds) {
          if (!beforeStepIds.has(capturedId)) {
            optionalCapturedStepIds.add(capturedId);
          }
        }
      }

      const shotName = `step-${String(step.index).padStart(2, "0")}.png`;
      await page.screenshot({ path: path.join(OUT_DIR, shotName) });
      const isRecMilestone =
        recorderMilestoneShots.length < 3 &&
        (isSemanticMilestoneStep(step.instruction, decision?.action) ||
          recorderMilestoneIndices.has(step.index));
      if (USE_VISION && isRecMilestone) {
        const milestoneB64 = await captureViewportJpegBase64(page, 65).catch(() => null);
        if (milestoneB64) {
          recorderMilestoneShots.push({
            label: `Step ${step.index}/${exercise.steps.length}: ${clean(step.instruction).slice(0, 80)}`,
            base64: milestoneB64,
          });
        }
      }

      const elapsedMs = Date.now() - stepStart;
      console.log(
        `[recorder-agent] Step ${step.index}/${exercise.steps.length}${step.is_optional ? " [optional]" : ""} ${stepSkipped ? "SKIPPED" : "OK"} (${elapsedMs}ms): ` +
          `${decision.action} idx=${decision.idx} (${targetEl?.field || targetEl?.xmlid || targetEl?.text || ""})`
      );
      stepResults.push({
        index: step.index,
        instruction: step.instruction,
        is_optional: Boolean(step.is_optional),
        action: decision.action,
        value: decision.value ?? null,
        reason: decision.reason || "",
        target: targetEl,
        elapsed_ms: elapsedMs,
        screenshot: shotName,
        used_retry_rag: usedRetryRag,
        used_fallback_model: usedFallbackModel,
        skipped: stepSkipped,
        ...(skipReason ? { skip_reason: skipReason } : {}),
      });
    }

      const recorderIssue = skippedSteps.length ? "source_incomplete" : await finishEdits(page);
      await page.screenshot({ path: path.join(OUT_DIR, "final.png") });

      // Extract the REAL captured draft from window.aiRecorder!
      capturedState = await page.evaluate(() => window.aiRecorder.getSessionState());
      if (capturedState && Array.isArray(capturedState.steps)) {
        capturedState = {
          ...capturedState,
          steps: applyOptionalFlagsToDraftSteps(capturedState.steps, optionalCapturedStepIds),
        };
        if (optionalCapturedStepIds.size > 0) {
          console.log(
            `[recorder-agent] Copied is_optional=true onto ${optionalCapturedStepIds.size} captured step(s) from source exercise.`
          );
        }
      }

      // Visual Goal Judge on final Recorder screen (+ intermediate milestone checkpoints)
      const recJudge = await verifyGoalWithVision({
        page,
        exercise,
        phaseLabel: "recorder",
        stepSummary: Array.isArray(capturedState?.steps)
          ? capturedState.steps.map((s, i) => `${i + 1}. ${clean(s.instruction)}`)
          : [],
        milestoneShots: recorderMilestoneShots,
      });
      recorderVisualVerdict = checkedVerdict(recJudge.verdict, [
        recorderIssue, ...skippedSteps.map(s => "Skipped source step " + s.index + ": " + s.instruction),
      ].filter(Boolean));
      recordUsage(recJudge.model || JUDGE_MODEL, recJudge.usage);
    }

    // Post-Recorder Dry-Run verification: replay the captured draft through odoo_mentor's real Dry-Run mode
    const dryRunReport = {
      enabled: RUN_DRY_RUN,
      status: PHASE === "record_only" ? "deferred" : "skipped",
      total_steps: Array.isArray(capturedState?.steps) ? capturedState.steps.length : 0,
      verified_steps: 0,
      already_satisfied_steps: 0,
      skipped_steps: [],
    };
    if (RUN_DRY_RUN && dryRunReport.total_steps > 0) {
      try {
        console.log(`[recorder-agent] Starting post-recorder Dry-Run verification (${dryRunReport.total_steps} steps)...`);
        if (PHASE === "all" && optionalCapturedStepIds.size > 0 && Array.isArray(capturedState?.steps)) {
          await page.evaluate(
            ({ sessionId, title, moduleName, rootXmlid, steps }) => {
              window.aiRecorder?.loadDraftSession?.({
                sessionId,
                title,
                module: moduleName,
                moduleRootXmlid: rootXmlid,
                steps,
              });
            },
            {
              sessionId: capturedState.sessionId || null,
              title: capturedState.title || exercise.goal,
              moduleName: capturedState.module || exercise.required_module || "",
              rootXmlid: capturedState.moduleRootXmlid || exercise.app_menu_xmlid || null,
              steps: capturedState.steps,
            }
          );
          await page.reload({ waitUntil: "domcontentloaded" });
          await page.waitForFunction(() => Boolean(window.aiRecorder?.getSessionState), { timeout: 20000 });
          await page.waitForTimeout(1000);
        }
        await page.evaluate(() => window.aiRecorder?.pauseRecording?.());
        await openTargetApp(page, exercise).catch((err) => {
          console.warn(`[recorder-agent] Dry-Run openTargetApp warning: ${err?.message || err}`);
        });

        // Open sidebar -> Recorder panel -> click "Test exercise" (Dry-Run)
        const toggle = page.locator("[data-ai-sidebar-toggle]").first();
        if (await toggle.isVisible({ timeout: 4000 }).catch(() => false)) {
          await toggle.click();
          await page.waitForTimeout(800);
        }
        const recToggle = page.locator("#offcanvasAiSidebar .ai-sidebar-recorder-toggle").first();
        if (await recToggle.isVisible({ timeout: 2000 }).catch(() => false)) {
          const testBtnCheck = page.locator('[data-testid="ai-recorder-start-dry-run"]').first();
          if (!(await testBtnCheck.isVisible({ timeout: 1000 }).catch(() => false))) {
            await recToggle.click();
            await page.waitForTimeout(600);
          }
        }
        const startDryRunBtn = page.locator('[data-testid="ai-recorder-start-dry-run"]').first();
        if (await startDryRunBtn.isVisible({ timeout: 5000 }).catch(() => false)) {
          await startDryRunBtn.click();
          await page.waitForTimeout(1000);

          const maxDryTurns = dryRunReport.total_steps * 3 + 6;
          let lastBadge = "";
          let stuckOnBadge = 0;
          let dryRunReachedEnd = false;
          const verifiedBadges = new Set();
          const dryRunMilestoneIndices = computeMilestoneIndices(dryRunReport.total_steps);
          const dryRunCapturedMilestones = new Set();
          const dryRunMilestoneShots = [];

          for (let dTurn = 1; dTurn <= maxDryTurns; dTurn += 1) {
            const dryBubble = page.locator(".ai-owl-dry-run-bubble").first();
            const allAccountedFor =
              verifiedBadges.size + dryRunReport.skipped_steps.length >= dryRunReport.total_steps;
            const bubbleWaitMs = allAccountedFor ? 2000 : 12000;
            const bubbleVisible = await dryBubble
              .waitFor({ state: "visible", timeout: bubbleWaitMs })
              .then(() => true)
              .catch(() => false);
            if (!bubbleVisible) {
              console.log("[recorder-agent] Dry-Run bubble closed — Dry-Run finished!");
              dryRunReachedEnd = verifiedBadges.size + dryRunReport.skipped_steps.length === dryRunReport.total_steps;
              break;
            }
            const badge = clean(await page.locator(".ai-owl-dry-run-badge").first().innerText().catch(() => ""));
            const instr = clean(await page.locator(".ai-owl-dry-run-instruction").first().innerText().catch(() => ""));

            const badgeNumber = Number(badge.match(/(\d+)\s*\//)?.[1]);
            const markAdvanced = async (satisfied = false) => {
              const next = clean(await page.locator(".ai-owl-dry-run-badge").first().innerText({ timeout: 500 }).catch(() => ""));
              const nextNumber = !next && !await dryBubble.isVisible()
                ? dryRunReport.total_steps + 1 : Number(next.match(/(\d+)\s*\//)?.[1]);
              if (!(badgeNumber > 0 && badgeNumber <= dryRunReport.total_steps)) return 0;
              const delta = satisfied
                ? satisfiedAdvance(badgeNumber, nextNumber, capturedState.steps)
                : optionalStepAdvance(badgeNumber, nextNumber, capturedState.steps);
              const before = verifiedBadges.size;
              for (let i = 0; i < delta; i++) verifiedBadges.add(badgeNumber + i);
              dryRunReport.verified_steps = verifiedBadges.size;
              return verifiedBadges.size - before;
            };

            // If Odoo already satisfies this step (e.g. default radio option), click Continue
            const satisfiedBtn = page.locator(".ai-owl-dry-run-satisfied-btn").first();
            if (stuckOnBadge < 2 && await satisfiedBtn.isVisible({ timeout: 500 }).catch(() => false)) {
              await satisfiedBtn.click();
              await page.waitForTimeout(800);
              dryRunReport.already_satisfied_steps += await markAdvanced(true);
              continue;
            }

            if (badge && badge === lastBadge) {
              stuckOnBadge += 1;
            } else {
              lastBadge = badge;
              stuckOnBadge = 0;
            }

            if (stuckOnBadge >= 2) {
              const skipBtn = page
                .locator(
                  '[data-testid="ai-dry-run-skip"], .ai-owl-dry-run-btn:has(i[data-icon="skip_next"]), .ai-owl-dry-run-btn:has(i.fa-step-forward)'
                )
                .first();
              if (await skipBtn.isVisible({ timeout: 1000 }).catch(() => false)) {
                await skipBtn.click({ force: true, timeout: 5000 }).catch((skipErr) => {
                  console.warn(`[recorder-agent] Dry-Run skip click warning on ${badge}: ${skipErr?.message || skipErr}`);
                });
                dryRunReport.skipped_steps.push({ badge, instruction: instr, reason: "dry_run_step_did_not_advance" });
                console.warn(`[recorder-agent] Dry-Run skipped stuck step ${badge}: ${instr}`);
                stuckOnBadge = 0;
                await page.waitForTimeout(800);
                continue;
              }
            }

            const dryDismissed = await dismissBlockingAlertDialog(page, instr);
            if (dryDismissed) {
              dismissedDialogs.push({ phase: "dry_run", badge, ...dryDismissed });
              console.warn(
                `[recorder-agent] Auto-dismissed blocking dialog during Dry-Run ${badge}: "${dryDismissed.title}" via "${dryDismissed.button}"`
              );
            }
            const dryDom = await extractInteractiveDom(page);
            let dryDocs = exerciseDocsContext;
            if (stuckOnBadge === 1 && ragStats.enabled) {
              ragStats.retry_queries += 1;
              const rDocs = await fetchOdooDocsContext({
                query: `${instr} ${exercise.goal}`,
                odooVersion: ODOO_VERSION,
                contextModel: exercise.required_module || null,
                maxResults: 3,
                maxTotalChars: 1800,
              });
              if (rDocs.formattedContext) dryDocs = rDocs.formattedContext;
            }

            // Enrich Dry-Run prompt with recorded target metadata and source exercise values
            const badgeMatch = badge.match(/(\d+)\s*\/\s*(\d+)/);
            const recordedIdx = badgeMatch ? Number(badgeMatch[1]) - 1 : -1;
            const recordedStep =
              recordedIdx >= 0 && Array.isArray(capturedState?.steps)
                ? capturedState.steps[recordedIdx] || null
                : null;
            const dryHints = [];
            if (recordedStep?.target) {
              const t = recordedStep.target;
              const parts = [
                t.action ? `action="${t.action}"` : "",
                t.field ? `field="${t.field}"` : "",
                t.model ? `model="${t.model}"` : "",
                t.target_key ? `target_key="${t.target_key}"` : "",
              ].filter(Boolean);
              if (parts.length) dryHints.push(`Recorded target: ${parts.join(", ")}`);
            }
            if (recordedStep?.target_hint) {
              const h = recordedStep.target_hint;
              const parts = [
                h.kind ? `kind="${h.kind}"` : "",
                h.label ? `label="${h.label}"` : "",
                h.xmlid ? `xmlid="${h.xmlid}"` : "",
                h.selector ? `selector="${h.selector}"` : "",
              ].filter(Boolean);
              if (parts.length) dryHints.push(`Target hint: ${parts.join(", ")}`);
            }
            if (Array.isArray(exercise.steps) && exercise.steps.length > 0) {
              const sourceSummary = exercise.steps
                .map((s, idx) => `${idx + 1}. ${clean(s.instruction)}`)
                .join(" | ")
                .slice(0, 1400);
              dryHints.push(
                `Source exercise steps (use exact record names, field values, and numbers from here when filling fields): ${sourceSummary}`
              );
            }

            const dryStep = { index: dTurn, instruction: instr, hints: dryHints };
            const dryShot = OPENAI_API_KEY
              ? await captureViewportJpegBase64(page, 70, { setOfMark: true })
              : null;
            const dryModel = stuckOnBadge >= 1 && FALLBACK_AGENT_MODEL ? FALLBACK_AGENT_MODEL : AGENT_MODEL;
            const dryEffort = stuckOnBadge >= 1 && FALLBACK_AGENT_MODEL ? FALLBACK_REASONING_EFFORT : AGENT_REASONING_EFFORT;
            const dryRes = OPENAI_API_KEY
              ? await decideWithOpenAI({
                  step: dryStep,
                  exercise,
                  domSnapshot: dryDom,
                  docsContext: dryDocs,
                  screenshotBase64: dryShot,
                  visionDetail: "high",
                  model: dryModel,
                  reasoningEffort: dryEffort,
                })
              : decideHeuristic({ step: dryStep, domSnapshot: dryDom });
            recordUsage(dryRes.model || dryModel, dryRes.usage);

            const isSettingsSave =
              recordedStep?.target?.model === "res.config.settings" &&
              (String(recordedStep?.target?.target_key || "").toLowerCase() === "execute" ||
                String(recordedStep?.target?.target_key || "").toLowerCase().includes("save") ||
                /\bsave\b/i.test(instr));
            const reloadPromise = isSettingsSave
              ? page.waitForEvent("load", { timeout: 12000 }).catch(() => null)
              : null;
            const performed = await executeDecision(page, dryRes.decision, instr, exercise.steps).then(() => true).catch((err) => {
              console.warn(`[recorder-agent] Dry-Run action error on ${badge}: ${err?.message || err}`);
            });
            if (performed && isSettingsSave) {
              // Saving res.config.settings triggers an async Odoo web client reload; wait for
              // the reload 'load' event first so we don't read the stale pre-reload bubble.
              await reloadPromise;
              await page.waitForSelector(".o_web_client", { timeout: 20000 }).catch(() => {});
              await dryBubble.waitFor({ state: "visible", timeout: 15000 }).catch(() => {});
            }
            if (performed) await markAdvanced();
            const stepNum = recordedIdx >= 0 ? recordedIdx + 1 : -1;
            const isDryMilestone =
              dryRunMilestoneShots.length < 3 &&
              stepNum > 0 &&
              !dryRunCapturedMilestones.has(stepNum) &&
              (isSemanticMilestoneStep(instr, dryRes?.decision?.action) ||
                dryRunMilestoneIndices.has(stepNum));
            if (USE_VISION && performed && isDryMilestone) {
              dryRunCapturedMilestones.add(stepNum);
              const milestoneB64 = await captureViewportJpegBase64(page, 65).catch(() => null);
              if (milestoneB64) {
                dryRunMilestoneShots.push({
                  label: `Dry-Run Step ${stepNum}/${dryRunReport.total_steps}: ${clean(instr).slice(0, 80)}`,
                  base64: milestoneB64,
                });
              }
            }
          }
          dryRunReport.status = !dryRunReachedEnd
            ? "incomplete"
            : dryRunReport.skipped_steps.length > 0
              ? "completed_with_skips"
              : "passed";
          const replayIssue = dryRunReachedEnd && !dryRunReport.skipped_steps.length && !skippedSteps.length
            ? await finishEdits(page) : "replay_incomplete";
          await page.screenshot({ path: path.join(OUT_DIR, "dry-run-final.png") });
          // Visual Goal Judge on final Dry-Run screen (+ intermediate milestone checkpoints)
          const dryJudge = await verifyGoalWithVision({
            page,
            exercise,
            phaseLabel: "dry_run",
            stepSummary: Array.isArray(capturedState?.steps)
              ? capturedState.steps.map((s, i) => `${i + 1}. ${clean(s.instruction)}`)
              : [],
            milestoneShots: dryRunMilestoneShots,
          });
          dryRunVisualVerdict = checkedVerdict(dryJudge.verdict, [
            replayIssue, ...skippedSteps.map(s => "Skipped source step " + s.index + ": " + s.instruction),
            ...dryRunReport.skipped_steps.map(s => "Skipped replay step " + s.badge),
          ].filter(Boolean));
          recordUsage(dryJudge.model || JUDGE_MODEL, dryJudge.usage);
        } else {
          dryRunReport.status = "button_not_found";
        }
      } catch (dryErr) {
        dryRunReport.status = `error: ${String(dryErr?.message || dryErr).slice(0, 160)}`;
        console.warn(`[recorder-agent] Dry-Run verification error: ${dryRunReport.status}`);
      }
    }

    const mergedPromptTokens = (priorReport?.tokens?.prompt || 0) + totalPromptTokens;
    const mergedCompletionTokens = (priorReport?.tokens?.completion || 0) + totalCompletionTokens;
    const totalElapsedSec = Number(
      ((priorReport?.elapsed_seconds || 0) + (Date.now() - startedAt) / 1000).toFixed(2)
    );
    const mergedUsageByModel = mergeUsageByModel(priorReport?.tokens_by_model);
    const estimatedUsd = Number(((priorReport?.estimated_usd || 0) + totalUsd).toFixed(5));

    const mergedVisualVerification = {
      enabled: USE_VISION,
      recorder: recorderVisualVerdict || priorReport?.visual_verification?.recorder || null,
      dry_run: dryRunVisualVerdict || priorReport?.visual_verification?.dry_run || null,
    };
    const visualGoalFailed =
      (mergedVisualVerification.dry_run?.goal_achieved === false &&
        (mergedVisualVerification.dry_run?.confidence || 0) >= 0.7) ||
      (mergedVisualVerification.recorder?.goal_achieved === false &&
        (mergedVisualVerification.recorder?.confidence || 0) >= 0.7);

    const dryRunFailed =
      dryRunReport.enabled &&
      dryRunReport.status !== "passed" &&
      dryRunReport.status !== "completed_with_skips";
    const missingVerdict = USE_VISION && OPENAI_API_KEY && (
      mergedVisualVerification.recorder?.goal_achieved !== true ||
      (RUN_DRY_RUN && mergedVisualVerification.dry_run?.goal_achieved !== true)
    );
    const overallStatus = dryRunFailed
      ? "failed"
      : visualGoalFailed || missingVerdict
        ? "goal_not_achieved"
        : skippedSteps.length > 0 || dryRunReport.skipped_steps.length > 0
          ? "completed_with_skips"
          : "passed";

    const report = {
      exercise_id: exercise.exercise_id,
      odoo_version: ODOO_VERSION,
      goal: exercise.goal,
      status: overallStatus,
      mode,
      elapsed_seconds: totalElapsedSec,
      input_steps: exercise.steps.length,
      optional_source_steps: exercise.steps.filter((s) => Boolean(s?.is_optional)).length,
      captured_recorder_steps: Array.isArray(capturedState?.steps) ? capturedState.steps.length : 0,
      optional_captured_steps: Array.isArray(capturedState?.steps)
        ? capturedState.steps.filter((s) => s?.is_optional === true).length
        : 0,
      skipped_steps: skippedSteps,
      dismissed_dialogs: [
        ...(Array.isArray(priorReport?.dismissed_dialogs) ? priorReport.dismissed_dialogs : []),
        ...dismissedDialogs,
      ],
      dry_run: dryRunReport,
      visual_verification: mergedVisualVerification,
      tokens: {
        prompt: mergedPromptTokens,
        completion: mergedCompletionTokens,
      },
      tokens_by_model: mergedUsageByModel,
      estimated_usd: estimatedUsd,
      rag: priorReport?.rag
        ? {
            ...priorReport.rag,
            retry_queries: (priorReport.rag.retry_queries || 0) + (ragStats.retry_queries || 0),
          }
        : ragStats,
      ui_delta: priorReport?.ui_delta?.chars ? priorReport.ui_delta : uiDeltaStats,
      video: VIDEO_FILENAME,
      executed_steps:
        PHASE === "dry_run_only" && Array.isArray(priorReport?.executed_steps)
          ? priorReport.executed_steps
          : stepResults,
    };

    if (PHASE !== "dry_run_only") {
      fs.writeFileSync(
        path.join(OUT_DIR, "captured-draft.json"),
        JSON.stringify(capturedState, null, 2)
      );
    }
    fs.writeFileSync(path.join(OUT_DIR, "report.json"), JSON.stringify(report, null, 2));

    console.log(
      `[recorder-agent] DONE in ${totalElapsedSec}s! Captured ${report.captured_recorder_steps} real Recorder steps. Est cost: $${estimatedUsd}`
    );
  } catch (err) {
    await page.screenshot({ path: path.join(OUT_DIR, "error.png"), fullPage: true }).catch(() => {});
    try {
      if (!capturedState) {
        const liveState = await page.evaluate(() => window.aiRecorder?.getSessionState?.() || null).catch(() => null);
        if (liveState) {
          capturedState = Array.isArray(liveState.steps)
            ? { ...liveState, steps: applyOptionalFlagsToDraftSteps(liveState.steps, optionalCapturedStepIds) }
            : liveState;
        }
      }
      const mergedPromptTokens = (priorReport?.tokens?.prompt || 0) + totalPromptTokens;
      const mergedCompletionTokens = (priorReport?.tokens?.completion || 0) + totalCompletionTokens;
      const totalElapsedSec = Number(
        ((priorReport?.elapsed_seconds || 0) + (Date.now() - startedAt) / 1000).toFixed(2)
      );
      const mergedUsageByModel = mergeUsageByModel(priorReport?.tokens_by_model);
      const estimatedUsd = Number(((priorReport?.estimated_usd || 0) + totalUsd).toFixed(5));
      const failureReport = {
        exercise_id: exercise.exercise_id,
        odoo_version: ODOO_VERSION,
        goal: exercise.goal,
        status: "failed",
        error: String(err?.message || err).slice(0, 500),
        mode,
        elapsed_seconds: totalElapsedSec,
        input_steps: Array.isArray(exercise.steps) ? exercise.steps.length : 0,
        captured_recorder_steps: Array.isArray(capturedState?.steps)
          ? capturedState.steps.length
          : (priorReport?.captured_recorder_steps ?? null),
        skipped_steps: skippedSteps,
        dismissed_dialogs: [
          ...(Array.isArray(priorReport?.dismissed_dialogs) ? priorReport.dismissed_dialogs : []),
          ...dismissedDialogs,
        ],
        visual_verification: {
          enabled: USE_VISION,
          recorder: recorderVisualVerdict || priorReport?.visual_verification?.recorder || null,
          dry_run: dryRunVisualVerdict || priorReport?.visual_verification?.dry_run || null,
        },
        tokens: {
          prompt: mergedPromptTokens,
          completion: mergedCompletionTokens,
        },
        tokens_by_model: mergedUsageByModel,
        estimated_usd: estimatedUsd,
        rag: priorReport?.rag
          ? {
              ...priorReport.rag,
              retry_queries: (priorReport.rag.retry_queries || 0) + (ragStats.retry_queries || 0),
            }
          : ragStats,
        video: VIDEO_FILENAME,
        executed_steps:
          PHASE === "dry_run_only" && Array.isArray(priorReport?.executed_steps)
            ? priorReport.executed_steps
            : stepResults,
      };
      fs.writeFileSync(path.join(OUT_DIR, "report.json"), JSON.stringify(failureReport, null, 2));
    } catch (reportErr) {
      console.warn(`[recorder-agent] Could not write failure report.json: ${reportErr?.message || reportErr}`);
    }
    throw err;
  } finally {
    await context.close().catch(() => {});
    if (pageVideo) {
      try {
        const rawVideoPath = await pageVideo.path();
        if (rawVideoPath && fs.existsSync(rawVideoPath)) {
          const finalVideoPath = path.join(OUT_DIR, VIDEO_FILENAME);
          fs.renameSync(rawVideoPath, finalVideoPath);
          console.log(`[recorder-agent] Saved video recording: ${finalVideoPath}`);
        }
      } catch (videoErr) {
        console.warn(`[recorder-agent] Could not finalize video path: ${videoErr?.message || videoErr}`);
      }
    }
    await browser.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main().catch((err) => {
  console.error("[recorder-agent] FAILED:", err);
  process.exit(1);
});
