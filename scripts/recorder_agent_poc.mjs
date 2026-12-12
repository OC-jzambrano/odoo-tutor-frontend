/* eslint-disable */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { chromium } from "@playwright/test";
import { buildRecordingDraftPayload } from "../odoo_mentor/static/src/core/recording_draft.js";

const ODOO_BASE_URL = (process.env.ODOO_BASE_URL || "http://127.0.0.1:8069").replace(/\/+$/, "");
const ODOO_LOGIN = process.env.ODOO_LOGIN || "admin";
const ODOO_PASSWORD = process.env.ODOO_PASSWORD || "admin";
const OPENAI_API_KEY = (process.env.OPENAI_API_KEY || "").trim();
const AGENT_MODEL = process.env.AGENT_MODEL || "gpt-4.1-mini";
const EXERCISE_FILE =
  process.env.EXERCISE_FILE ||
  "scripts/poc_exercises/ex-inventory-create-storable-product.json";
const OUT_DIR = process.env.OUT_DIR || "test-results/recorder-agent";
const SAVE_TO_BACKEND = String(process.env.SAVE_TO_BACKEND || "false").toLowerCase() === "true";
const POLISH_DRAFT = String(process.env.POLISH_DRAFT || "true").toLowerCase() !== "false";

// Approximate USD per 1M tokens for cost reporting (gpt-4.1-mini defaults).
const INPUT_COST_PER_M = 0.4;
const OUTPUT_COST_PER_M = 1.6;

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
  await page.goto(`${ODOO_BASE_URL}/web/login`, { waitUntil: "domcontentloaded" });
  const loginInput = page.locator('input[name="login"]');
  await loginInput.waitFor({ state: "visible", timeout: 30000 });
  await loginInput.fill(ODOO_LOGIN);
  await page.locator('input[name="password"]').fill(ODOO_PASSWORD);
  await Promise.all([
    page.waitForURL((url) => !url.pathname.includes("/web/login"), { timeout: 60000 }),
    page.locator('button[type="submit"]').click(),
  ]);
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

    // Clear previous agent markers
    document.querySelectorAll("[data-agent-idx]").forEach((el) => el.removeAttribute("data-agent-idx"));

    const selector = [
      ".o_menu_sections button",
      ".o_menu_sections a",
      ".o-dropdown--menu a",
      ".o-dropdown--menu button",
      ".o-dropdown--menu .o-dropdown-item",
      ".o_control_panel button",
      ".o_form_statusbar button",
      ".o_notebook_headers .nav-link",
      ".o_form_view input:not([type='hidden'])",
      ".o_form_view textarea",
      ".o_form_view select",
      ".o_form_view .o_radio_item label",
      ".o_form_view .o_field_widget button",
    ].join(", ");

    const rawNodes = Array.from(document.querySelectorAll(selector));
    const seen = new Set();
    const items = [];

    for (const el of rawNodes) {
      if (seen.has(el) || !isVisible(el)) continue;
      // Ignore Tutor sidebar elements so agent only interacts with Odoo UI
      if (el.closest(".ai-sidebar, .ai-floating-button, .ai-recorder-panel")) continue;
      seen.add(el);

      const fieldWrap = el.closest("[name].o_field_widget, [data-odoo-field]");
      const fieldName =
        fieldWrap?.getAttribute("data-odoo-field") ||
        fieldWrap?.getAttribute("name") ||
        el.getAttribute("name") ||
        "";

      let labelText = "";
      if (el.id) {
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
      if (items.length >= 90) break;
    }

    return {
      url: window.location.href,
      title: document.title,
      items,
    };
  });
}

async function decideWithOpenAI({ step, exercise, domSnapshot }) {
  const systemPrompt = [
    "You are an Odoo UI automation agent driving a real Odoo 20 browser with a Recorder active.",
    "Given the current step instruction, hint, and the list of visible interactive DOM elements (indexed by `idx`),",
    "pick the single best element and action to execute this step.",
    "Reply ONLY with valid JSON matching:",
    '{"action": "click" | "fill" | "check" | "select", "idx": <integer>, "value": <string or null>, "reason": "<short reason>"}',
    "Rules:",
    "- For 'Click Products in the top menu', pick an element in area='top_menu'.",
    "- For 'Click Products in the submenu', pick an element in area='dropdown'.",
    "- For 'Enter <val> in <field>', use action='fill' with value='<val>' on the matching input/textarea.",
    "- For 'Enable <toggle>', use action='check' on the matching checkbox input.",
    "- For 'Select <option> as <field>', if it's a radio label/input click it; if it's a <select>, use action='select' with value='<option>'.",
  ].join("\n");

  const userPrompt = JSON.stringify({
    goal: exercise.goal,
    step_index: step.index,
    instruction: step.instruction,
    hints: step.hints || [],
    elements: domSnapshot.items,
  });

  const body = {
    model: AGENT_MODEL,
    response_format: { type: "json_object" },
    messages: [
      { role: "system", content: systemPrompt },
      { role: "user", content: userPrompt },
    ],
  };
  if (/^gpt-4/i.test(AGENT_MODEL)) {
    body.temperature = 0;
  }

  const resp = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${OPENAI_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });

  if (!resp.ok) {
    const body = await resp.text();
    throw new Error(`OpenAI API error (${resp.status}): ${body.slice(0, 300)}`);
  }

  const data = await resp.json();
  const content = data.choices?.[0]?.message?.content || "{}";
  const decision = JSON.parse(content);
  const usage = data.usage || { prompt_tokens: 0, completion_tokens: 0 };
  return { decision, usage };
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

async function executeDecision(page, decision) {
  const loc = page.locator(`[data-agent-idx="${decision.idx}"]`).first();
  await loc.waitFor({ state: "visible", timeout: 8000 });

  if (decision.action === "click") {
    await loc.click();
  } else if (decision.action === "fill") {
    await loc.click();
    await loc.fill(String(decision.value ?? ""));
    await loc.press("Tab").catch(() => {});
  } else if (decision.action === "check") {
    const isChecked = await loc.isChecked().catch(() => false);
    if (!isChecked) {
      await loc.click();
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
  const exercise = JSON.parse(fs.readFileSync(EXERCISE_FILE, "utf8"));
  const startedAt = Date.now();
  const mode = OPENAI_API_KEY ? `openai:${AGENT_MODEL}` : "heuristic-fallback";

  let totalPromptTokens = 0;
  let totalCompletionTokens = 0;
  const stepResults = [];

  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();

  try {
    console.log(`[recorder-agent] Mode=${mode} Exercise=${exercise.exercise_id} Odoo=${ODOO_BASE_URL}`);
    await loginToOdoo(page);
    await openTargetApp(page, exercise);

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

    for (const step of exercise.steps) {
      const stepStart = Date.now();
      const domSnapshot = await extractInteractiveDom(page);
      const { decision, usage } = OPENAI_API_KEY
        ? await decideWithOpenAI({ step, exercise, domSnapshot })
        : decideHeuristic({ step, domSnapshot });

      totalPromptTokens += usage.prompt_tokens || 0;
      totalCompletionTokens += usage.completion_tokens || 0;

      const targetEl = domSnapshot.items.find((it) => it.idx === decision.idx) || null;
      await executeDecision(page, decision);

      const shotName = `step-${String(step.index).padStart(2, "0")}.png`;
      await page.screenshot({ path: path.join(OUT_DIR, shotName) });

      const elapsedMs = Date.now() - stepStart;
      console.log(
        `[recorder-agent] Step ${step.index}/${exercise.steps.length} OK (${elapsedMs}ms): ` +
          `${decision.action} idx=${decision.idx} (${targetEl?.field || targetEl?.xmlid || targetEl?.text || ""})`
      );
      stepResults.push({
        index: step.index,
        instruction: step.instruction,
        action: decision.action,
        value: decision.value ?? null,
        reason: decision.reason || "",
        target: targetEl,
        elapsed_ms: elapsedMs,
        screenshot: shotName,
      });
    }

    // Save the form if the Save button is visible so Odoo persists the created record
    const saveBtn = page.locator("button.o_form_button_save").first();
    if (await saveBtn.isVisible({ timeout: 2000 }).catch(() => false)) {
      await saveBtn.click();
      await page.waitForTimeout(1200);
    }

    await page.screenshot({ path: path.join(OUT_DIR, "final.png") });

    // Extract the REAL captured draft from window.aiRecorder!
    const capturedState = await page.evaluate(() => window.aiRecorder.getSessionState());
    let draftPayload = buildRecordingDraftPayload({
      recordingId: capturedState?.sessionId || crypto.randomUUID(),
      title: capturedState?.title || exercise.goal || exercise.exercise_id,
      module: capturedState?.module || exercise.required_module || "stock",
      steps: Array.isArray(capturedState?.steps) ? capturedState.steps : [],
    });

    let backendSave = { enabled: SAVE_TO_BACKEND, saved: false, polished: false };
    if (SAVE_TO_BACKEND) {
      if (POLISH_DRAFT) {
        const polishRes = await page.evaluate(async (draft) => {
          const resp = await fetch("/ai_chat/recording_drafts/polish", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ jsonrpc: "2.0", method: "call", params: { draft } }),
          });
          const data = await resp.json().catch(() => ({}));
          return { httpStatus: resp.status, result: data?.result || null, error: data?.error || null };
        }, draftPayload);
        const polishedSteps = polishRes?.result?.steps || polishRes?.result?.draft?.steps;
        if (Array.isArray(polishedSteps) && polishedSteps.length > 0) {
          draftPayload = { ...draftPayload, steps: polishedSteps };
          backendSave.polished = true;
        } else {
          backendSave.polish_warning =
            polishRes?.result?.error || polishRes?.error?.message || `HTTP ${polishRes?.httpStatus}`;
        }
      }

      const saveRes = await page.evaluate(async (draft) => {
        const resp = await fetch("/ai_chat/recording_drafts/save", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ jsonrpc: "2.0", method: "call", params: { draft } }),
        });
        const data = await resp.json().catch(() => ({}));
        return { httpStatus: resp.status, result: data?.result || null, error: data?.error || null };
      }, draftPayload);

      const errMsg = saveRes?.result?.error || saveRes?.error?.message || null;
      backendSave = {
        ...backendSave,
        saved: !errMsg && saveRes?.httpStatus === 200,
        http_status: saveRes?.httpStatus,
        recording_id: saveRes?.result?.recording_id || draftPayload.recording_id,
        review_status: saveRes?.result?.review_status || saveRes?.result?.status || null,
        error: errMsg,
      };
      console.log("[recorder-agent] Backend save result:", JSON.stringify(backendSave));
    }

    const totalElapsedSec = Number(((Date.now() - startedAt) / 1000).toFixed(2));
    const estimatedUsd = Number(
      (
        (totalPromptTokens / 1_000_000) * INPUT_COST_PER_M +
        (totalCompletionTokens / 1_000_000) * OUTPUT_COST_PER_M
      ).toFixed(5)
    );

    const report = {
      exercise_id: exercise.exercise_id,
      goal: exercise.goal,
      mode,
      elapsed_seconds: totalElapsedSec,
      input_steps: exercise.steps.length,
      captured_recorder_steps: Array.isArray(capturedState?.steps) ? capturedState.steps.length : 0,
      draft_payload_steps: Array.isArray(draftPayload?.steps) ? draftPayload.steps.length : 0,
      tokens: {
        prompt: totalPromptTokens,
        completion: totalCompletionTokens,
      },
      estimated_usd: estimatedUsd,
      backend_save: backendSave,
      executed_steps: stepResults,
    };

    fs.writeFileSync(
      path.join(OUT_DIR, "captured-draft.json"),
      JSON.stringify(capturedState, null, 2)
    );
    fs.writeFileSync(
      path.join(OUT_DIR, "recording-draft-payload.json"),
      JSON.stringify(draftPayload, null, 2)
    );
    fs.writeFileSync(path.join(OUT_DIR, "report.json"), JSON.stringify(report, null, 2));

    console.log(
      `[recorder-agent] DONE in ${totalElapsedSec}s! Captured ${report.captured_recorder_steps} raw / ${report.draft_payload_steps} draft steps. Est cost: $${estimatedUsd}`
    );
  } catch (err) {
    await page.screenshot({ path: path.join(OUT_DIR, "error.png"), fullPage: true }).catch(() => {});
    throw err;
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error("[recorder-agent] FAILED:", err);
  process.exit(1);
});
