// Runs in the page for both discovery and action-time validation.
export function activeDialog(target) {
  const selector = ".modal, dialog[open], [role=dialog], [aria-modal=true], .o_dialog";
  const dialogs = [...document.querySelectorAll(selector)].filter(el => {
    const style = getComputedStyle(el);
    return el.getClientRects().length && style.visibility !== "hidden" &&
      style.opacity !== "0" && !el.closest('.o_inactive_modal, [inert], [aria-hidden="true"]');
  });
  // Odoo wraps the actual modal in .o_dialog. Prefer the innermost surface.
  const surfaces = dialogs.filter(d => !dialogs.some(other => d !== other && d.contains(other)));
  const layer = el => {
    for (let node = el; node; node = node.parentElement) {
      const z = Number.parseInt(getComputedStyle(node).zIndex, 10);
      if (Number.isFinite(z)) return z;
    }
    return 0;
  };
  const top = surfaces.sort((a, b) => layer(a) - layer(b)).at(-1);
  if (target) return target.isConnected && (!top || top.contains(target));
  return top || document.body;
}

export async function assertActive(locator) {
  if (!await locator.evaluate(activeDialog, undefined, { timeout: 2500 })) {
    throw new Error("Target is outside the active Odoo dialog");
  }
}

export async function dismissBlockingAlertDialog(page, instruction = "") {
  const instr = String(instruction || "");
  // If the current step explicitly mentions a warning/dialog/alert/dismiss action, let the step handle it.
  if (/\b(warning|alert|dialog|popup|modal|ok|close|dismiss|got it|understand|accept|discard|confirm|error|message)\b/i.test(instr)) {
    return null;
  }
  const root = await page.evaluateHandle(activeDialog);
  try {
    const info = await root.evaluate((el) => {
      if (el === document.body) return null;
      const cleanText = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
      const isVisible = (node) => {
        if (!node) return false;
        const rect = node.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return false;
        const style = getComputedStyle(node);
        return style.visibility !== "hidden" && style.display !== "none" && style.opacity !== "0";
      };
      const isErrorDialog = el.classList.contains("o_error_dialog") || Boolean(el.querySelector(".o_error_dialog"));
      const formInputs = [...el.querySelectorAll("input:not([type='hidden']), textarea, select")].filter(isVisible);
      // Never auto-dismiss interactive form dialogs (e.g., Create Vendor, Schedule Activity) unless it's an error dialog.
      if (!isErrorDialog && formInputs.length > 0) return null;

      const buttons = [...el.querySelectorAll("button, [role=button]")].filter(isVisible);
      const dismissRe = /^(ok|close|got it|dismiss|understand|accept)$/i;
      const dismissBtn =
        buttons.find((b) => dismissRe.test(cleanText(b.textContent || b.getAttribute("aria-label")))) ||
        buttons.find((b) => b.classList.contains("btn-close"));
      if (!dismissBtn) return null;

      // Only auto-dismiss if the dialog is an error dialog or purely informational (no non-dismiss action buttons).
      const otherActionBtns = buttons.filter(
        (b) => b !== dismissBtn && !b.classList.contains("btn-close") && !dismissRe.test(cleanText(b.textContent))
      );
      if (!isErrorDialog && otherActionBtns.length > 0) return null;

      const title = cleanText(el.querySelector(".modal-title, h4, header")?.textContent) || "Dialog";
      const body = cleanText(el.querySelector(".modal-body")?.textContent).slice(0, 300);
      const buttonLabel = cleanText(dismissBtn.textContent || dismissBtn.getAttribute("aria-label") || "Close");
      dismissBtn.click();
      return { title, body, button: buttonLabel, is_error_dialog: isErrorDialog };
    });
    if (info) {
      await page.waitForTimeout(500);
    }
    return info;
  } finally {
    await root.dispose();
  }
}

export async function finishEdits(page) {
  const root = await page.evaluateHandle(activeDialog);
  try {
    if (!await root.evaluate(el => el === document.body)) return "dialog_still_open";
  } finally {
    await root.dispose();
  }
  const save = page.locator("button.o_form_button_save:visible, button.o_list_button_save:visible");
  if (await save.count() > 1) return "ambiguous_save";
  if (await save.count()) {
    // A disappearing button alone is not proof of an accepted Odoo write.
    const writes = [];
    const onResponse = response => {
      if (response.request().method() !== "POST" ||
          !/\/web\/dataset\/call_kw\/[^/]+\/(web_save|write|create)(?:\?|$)/.test(response.url())) return;
      writes.push(response.json().then(body => response.ok() && !body.error &&
        !!body.result && (!Array.isArray(body.result) || body.result.length > 0)).catch(() => false));
    };
    page.on("response", onResponse);
    try {
      await assertActive(save);
      await save.click({ timeout: 3500 });
      await save.waitFor({ state: "hidden", timeout: 4000 });
      if (!writes.length || !(await Promise.all(writes)).every(Boolean)) return "save_not_confirmed";
    } catch {
      return "save_not_confirmed";
    } finally {
      page.off("response", onResponse);
    }
  }
  if (await page.locator(".o_field_invalid:visible, .o_notification.bg-danger:visible, .o_data_row.o_selected_row:visible").count()) {
    return "validation_or_edit_pending";
  }
  return null;
}

export function checkedVerdict(verdict, issues) {
  if (!issues.length) return verdict;
  return {
    ...verdict, goal_achieved: false, confidence: 1,
    summary: "Required evidence missing: " + issues.join("; "),
    missing_or_wrong: [...(verdict?.missing_or_wrong || []), ...issues],
    ...(verdict ? { model_verdict: verdict } : {}),
  };
}

// Replay captions say 'Set "Customer" to "Company"' and lose the original
// creation intent. Only carry it over for the exact value in a source step.
export function creationIntent(instruction, value, sourceSteps = []) {
  const name = String(value ?? "").trim().toLowerCase();
  if (!name) return false;
  const creates = text => /\bcreate\b/i.test(text) && !/\b(?:not|never|don't)\s+create\b/i.test(text);
  const namedValue = text => text.match(/\b(?:named|called)\s+["“']?(.+?)["”']?[.!]?\s*$/i)?.[1]?.trim().toLowerCase();
  if (creates(instruction)) {
    const expected = namedValue(instruction);
    if (expected && expected !== name) throw new Error("Requested record name differs from typed value");
    return true;
  }
  return sourceSteps.some(({ instruction: text }) => creates(text) && namedValue(text) === name);
}

export function requestedChoice(instruction) {
  return instruction.match(/^select\s+(.+?)\s+(?:in|as|for)\s+(?:the\s+)?[^.]+(?:field|type)\.?$/i)?.[1];
}

// Mirror recording_draft.isSettingsSaveStep without relying on translated UI text.
export function satisfiedAdvance(current, next, steps) {
  if (next === current + 1) return 1;
  const following = steps[current]; // badges are one-based
  const key = String(following?.target?.target_key ?? "").trim().toLowerCase();
  const settingsSave = following?.target?.model === "res.config.settings" &&
    (key === "execute" || key.includes("save") || /\bsave\b/i.test(following.instruction));
  return next === current + 2 && settingsSave ? 2 : 0;
}

// Mirror recording_draft's optional-step lookahead and Many2One change+click pairs:
// when Dry-Run advances past one or more consecutive optional steps, OR when a single
// Many2One autocomplete fill fires both `change` and `click` on the same field/target_key,
// count all traversed steps.
export function optionalStepAdvance(current, next, steps = []) {
  if (next === current + 1) return 1;
  if (!(next > current + 1) || !Array.isArray(steps)) return 0;
  if (next === current + 2) {
    const first = steps[current - 1]?.target;
    const second = steps[current]?.target;
    const key1 = String(first?.field || first?.target_key || "").trim().toLowerCase();
    const key2 = String(second?.field || second?.target_key || "").trim().toLowerCase();
    const a1 = String(first?.action || "").trim().toLowerCase();
    const a2 = String(second?.action || "").trim().toLowerCase();
    const isSameFieldPair =
      Boolean(key1) &&
      key1 === key2 &&
      ((a1 === "change" && a2 === "click") || (a1 === "click" && a2 === "change"));
    if (isSameFieldPair) return 2;
  }
  const skipped = steps.slice(current - 1, next - 2);
  return skipped.length > 0 && skipped.every((s) => s?.is_optional === true) ? next - current : 0;
}
