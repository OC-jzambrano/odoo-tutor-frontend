/**
 * In-Browser Autonomous AI Exercise Creator Runner.
 *
 * Executes Stage 2 (live DOM observation + fast action execution) and Stage 4
 * (fast Dry-Run / Student-mode replay) directly inside the expert's live
 * Odoo browser tab with the blue cursor + click ripple and dark top HUD pill.
 */

import { isSensitiveInputElement } from "./recording_draft";
import { captureOdooActionScreenshot } from "./visual_check";

const SENSITIVE_FIELD_NAME_RE =
    /(password|passwd|pwd|secret|token|api[_-]?key|credential|private[_-]?key|iban|bic|swift|cvv|cvc|card[_-]?number|ssn|social[_-]?security|tax[_-]?id|otp|pin|totp|auth[_-]?code)/i;

function sleep(ms) {
    return new Promise((resolve) => globalThis.setTimeout(resolve, ms));
}

function cleanText(raw, maxLen = 120) {
    return String(raw || "")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, maxLen);
}

function isElementVisible(el) {
    if (!el || !el.isConnected) return false;
    const win = globalThis.window;
    if (win?.getComputedStyle) {
        const st = win.getComputedStyle(el);
        if (!st || st.display === "none" || st.visibility === "hidden" || parseFloat(st.opacity) === 0) {
            return false;
        }
    }
    if (typeof el.getBoundingClientRect === "function") {
        const r = el.getBoundingClientRect();
        if (r.width < 2 || r.height < 2) return false;
    }
    return true;
}

function isTutorElement(el) {
    if (!el || typeof el.closest !== "function") return false;
    return Boolean(
        el.closest('#offcanvasAiSidebar, [data-ai-tutor-ignore-event="true"], [data-ai-tutor-overlay]')
    );
}

function isSensitiveCreatorField(widget, input) {
    if (input && isSensitiveInputElement(input)) {
        return true;
    }
    const widgetName = cleanText(widget?.getAttribute?.("name"), 80);
    const inputName = cleanText(input?.getAttribute?.("name") || input?.id, 80);
    const autoComplete = cleanText(input?.getAttribute?.("autocomplete"), 60).toLowerCase();
    if (widget?.classList?.contains?.("o_field_password")) return true;
    if (SENSITIVE_FIELD_NAME_RE.test(widgetName) || SENSITIVE_FIELD_NAME_RE.test(inputName)) {
        return true;
    }
    if (
        autoComplete.includes("password") ||
        autoComplete.includes("one-time-code") ||
        autoComplete.includes("cc-")
    ) {
        return true;
    }
    return false;
}

function findLabelForInput(scope, input) {
    const id = input?.id;
    if (!id || !scope?.querySelectorAll) return null;
    return (
        Array.from(scope.querySelectorAll("label[for]")).find(
            (lbl) => lbl.getAttribute("for") === id
        ) || null
    );
}

function waitForLoadingHidden(timeoutMs = 5000) {
    const doc = globalThis.document;
    if (!doc) return Promise.resolve();
    const start = Date.now();
    return new Promise((resolve) => {
        const check = () => {
            const loader = doc.querySelector(".o_loading_indicator");
            if (!loader || !isElementVisible(loader) || Date.now() - start >= timeoutMs) {
                resolve();
                return;
            }
            globalThis.setTimeout(check, 120);
        };
        check();
    });
}

/**
 * Show or update the sleek dark top HUD pill while AI Creator runs with sidebar minimized.
 */
export function setCreatorHudPill(text, { onStop = null, stopLabel = "Stop" } = {}) {
    const doc = globalThis.document;
    if (!doc?.body) return;
    let pill = doc.getElementById("odoo-tutor-creator-hud");
    if (!pill) {
        pill = doc.createElement("div");
        pill.id = "odoo-tutor-creator-hud";
        pill.setAttribute("data-ai-tutor-ignore-event", "true");
        Object.assign(pill.style, {
            position: "fixed",
            top: "10px",
            left: "50%",
            transform: "translateX(-50%)",
            zIndex: "999990",
            background: "rgba(17, 24, 39, 0.92)",
            color: "#ffffff",
            padding: "7px 14px",
            borderRadius: "999px",
            fontSize: "13px",
            fontWeight: "600",
            fontFamily: "system-ui, -apple-system, sans-serif",
            boxShadow: "0 8px 24px rgba(0, 0, 0, 0.28)",
            display: "flex",
            alignItems: "center",
            gap: "10px",
            maxWidth: "85vw",
        });
        const labelSpan = doc.createElement("span");
        labelSpan.setAttribute("data-hud-text", "true");
        labelSpan.style.whiteSpace = "nowrap";
        labelSpan.style.overflow = "hidden";
        labelSpan.style.textOverflow = "ellipsis";
        pill.appendChild(labelSpan);

        if (typeof onStop === "function") {
            const stopBtn = doc.createElement("button");
            stopBtn.type = "button";
            stopBtn.setAttribute("data-ai-tutor-ignore-event", "true");
            stopBtn.textContent = stopLabel;
            Object.assign(stopBtn.style, {
                background: "#ef4444",
                color: "#ffffff",
                border: "none",
                borderRadius: "999px",
                padding: "2px 10px",
                fontSize: "11px",
                fontWeight: "700",
                cursor: "pointer",
                flexShrink: "0",
            });
            stopBtn.addEventListener("click", (ev) => {
                ev.preventDefault();
                ev.stopPropagation();
                onStop();
            });
            pill.appendChild(stopBtn);
        }
        doc.body.appendChild(pill);
    }
    const labelSpan = pill.querySelector('[data-hud-text="true"]');
    if (labelSpan) {
        labelSpan.textContent = cleanText(text, 140);
    }
}

export function removeCreatorHudPill() {
    const doc = globalThis.document;
    const pill = doc?.getElementById?.("odoo-tutor-creator-hud");
    if (pill) {
        pill.remove();
    }
}

/**
 * Show the signature blue cursor + expanding click ripple over a target DOM element.
 */
export async function showBlueCursorRipple(el, { isAborted = null } = {}) {
    const doc = globalThis.document;
    if (!doc || !el || typeof el.getBoundingClientRect !== "function") return;
    if (isAborted?.()) return;
    try {
        if (typeof el.scrollIntoView === "function") {
            el.scrollIntoView({ block: "center", inline: "center", behavior: "instant" });
        }
        const rect = el.getBoundingClientRect();
        if (!rect || (rect.width < 1 && rect.height < 1)) return;
        const x = Math.round(rect.left + rect.width / 2);
        const y = Math.round(rect.top + rect.height / 2);

        let cursor = doc.getElementById("odoo-tutor-demo-cursor");
        if (!cursor) {
            cursor = doc.createElement("div");
            cursor.id = "odoo-tutor-demo-cursor";
            cursor.setAttribute("data-ai-tutor-ignore-event", "true");
            Object.assign(cursor.style, {
                position: "fixed",
                width: "18px",
                height: "18px",
                borderRadius: "50%",
                background: "rgba(37, 99, 235, 0.88)",
                border: "2.5px solid #ffffff",
                boxShadow: "0 2px 10px rgba(37, 99, 235, 0.55)",
                pointerEvents: "none",
                zIndex: "999999",
                transform: "translate(-50%, -50%)",
                transition: "left 0.22s ease, top 0.22s ease",
            });
            doc.body.appendChild(cursor);
        }
        cursor.style.left = `${x}px`;
        cursor.style.top = `${y}px`;

        const ring = doc.createElement("div");
        ring.setAttribute("data-ai-tutor-ignore-event", "true");
        ring.setAttribute("data-ai-creator-ripple", "true");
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
            transition: "transform 0.48s ease-out, opacity 0.48s ease-out",
        });
        doc.body.appendChild(ring);
        ring.getBoundingClientRect();
        const raf = globalThis.requestAnimationFrame || ((fn) => globalThis.setTimeout(fn, 16));
        raf(() => {
            ring.style.transform = "translate(-50%, -50%) scale(1.45)";
            ring.style.opacity = "0";
        });
        globalThis.setTimeout(() => ring.remove(), 560);
        await sleep(520);
    } catch {
        // Non-blocking visual cursor feedback.
    }
}

export function removeBlueCursor(doc = globalThis.document) {
    if (!doc) return;
    const cursor = doc.getElementById?.("odoo-tutor-demo-cursor");
    if (cursor) {
        cursor.remove();
    }
    for (const ring of doc.querySelectorAll?.('[data-ai-creator-ripple="true"]') || []) {
        ring.remove();
    }
}

export function clearCreatorDomMarkers(doc = globalThis.document) {
    if (!doc?.querySelectorAll) return;
    for (const el of doc.querySelectorAll("[data-ai-creator-idx]")) {
        el.removeAttribute("data-ai-creator-idx");
    }
}

/**
 * Observe the live Odoo viewport and tag up to 60 interactive elements with data-ai-creator-idx.
 * Strictly ignores #offcanvasAiSidebar, tutor overlays, and sensitive/password inputs.
 * Emits schema-compliant DomElementCandidate.kind values matching backend Literal enum.
 */
export async function observeOdooScreenForCreator({
    includeScreenshot = true,
    currentModel = null,
    doc = globalThis.document,
} = {}) {
    if (!doc) {
        return { url: "", elements: [] };
    }
    clearCreatorDomMarkers(doc);

    const elements = [];
    const seen = new Set();
    const pushEl = (el, meta) => {
        if (!el || seen.has(el) || elements.length >= 60 || isTutorElement(el) || !isElementVisible(el)) {
            return;
        }
        seen.add(el);
        const index = elements.length;
        el.setAttribute("data-ai-creator-idx", String(index));
        elements.push({ index, ...meta });
    };

    const modals = Array.from(
        doc.querySelectorAll(".modal.show .modal-content, .o_dialog .modal-content")
    ).filter((m) => !isTutorElement(m) && isElementVisible(m));
    const modal = modals[0] || null;
    let activeModalTitle = null;
    let errorDialogText = null;

    if (modal) {
        activeModalTitle = cleanText(modal.querySelector(".modal-title")?.textContent, 120) || "Dialog";
        const modalHasSensitive = Array.from(modal.querySelectorAll("input, textarea, select")).some(
            (inp) => isSensitiveCreatorField(inp.closest?.(".o_field_widget"), inp)
        );
        if (
            modal.closest?.(".o_error_dialog, .o_warning_dialog, .o_dialog_warning") ||
            modal.querySelector?.(".o_error_dialog, .o_warning_dialog, .o_dialog_warning")
        ) {
            errorDialogText = modalHasSensitive
                ? activeModalTitle
                : cleanText(modal.querySelector(".modal-body")?.textContent || modal.textContent, 260);
        }
        for (const btn of modal.querySelectorAll(".modal-footer button, .o_form_button_save")) {
            pushEl(btn, {
                kind: "modal_button",
                label: cleanText(btn.textContent, 80),
                name: cleanText(btn.getAttribute("name"), 80) || null,
                xmlid: null,
                field_type: null,
                current_value: null,
                is_active: btn.classList.contains("btn-primary"),
            });
        }
        for (const w of modal.querySelectorAll(".o_field_widget[name]")) {
            const inp = w.querySelector("input, textarea, select");
            if (!inp || !isElementVisible(inp) || isSensitiveCreatorField(w, inp)) continue;
            const name = cleanText(w.getAttribute("name"), 80);
            const lblEl = findLabelForInput(modal, inp);
            const label = cleanText(lblEl?.textContent || inp.placeholder || name, 80);
            const isM2o = w.classList.contains("o_field_many2one") || Boolean(w.querySelector(".o-autocomplete"));
            const isCheckbox = inp.type === "checkbox";
            pushEl(inp, {
                kind: isCheckbox ? "checkbox" : "field",
                label,
                name,
                xmlid: null,
                field_type: isM2o ? "many2one" : inp.type || inp.tagName.toLowerCase(),
                current_value: isCheckbox ? String(Boolean(inp.checked)) : cleanText(inp.value, 60) || null,
                is_active: false,
            });
        }
    } else {
        const root = doc.querySelector(".o_action_manager") || doc.body;
        const navSelectors = [
            { sel: ".o_main_navbar .o_menu_sections button", scope: doc, kind: "menu" },
            { sel: ".o_main_navbar .o_menu_sections a", scope: doc, kind: "menu" },
            {
                sel: ".o-dropdown--menu .o-dropdown-item, .o-dropdown--menu .dropdown-item, .dropdown-menu.show .dropdown-item, .o-dropdown--menu [role='menuitem']",
                scope: doc,
                kind: "dropdown_item",
            },
            { sel: ".o_control_panel .o_list_button_add", scope: root, kind: "button" },
            { sel: ".o_control_panel .o-kanban-button-new", scope: root, kind: "button" },
            { sel: ".o_control_panel .o_form_button_save", scope: root, kind: "button" },
            { sel: ".o_control_panel .o_form_button_create", scope: root, kind: "button" },
            { sel: ".o_statusbar_buttons button", scope: root, kind: "button" },
            { sel: ".o_form_view button[name]", scope: root, kind: "button" },
            { sel: ".o_notebook .nav-link", scope: root, kind: "tab" },
            { sel: ".o_field_x2many_list_row_add a, .o_field_x2many_list_row_add button", scope: root, kind: "button", defaultName: "x2many_add" },
            { sel: ".o_kanban_quick_create .o_kanban_add", scope: root, kind: "button" },
            { sel: ".o_kanban_quick_create .o_kanban_edit", scope: root, kind: "button" },
            { sel: ".o_kanban_view .o_kanban_record", scope: root, kind: "row" },
            { sel: ".o_list_view tbody tr.o_data_row", scope: root, kind: "row" },
        ];
        for (const { sel, scope, kind, defaultName = null } of navSelectors) {
            for (const el of scope.querySelectorAll(sel)) {
                if (kind === "row" && elements.filter((e) => e.kind === "row").length >= 4) {
                    continue;
                }
                const xmlid = cleanText(el.getAttribute("data-menu-xmlid"), 120) || null;
                const name = cleanText(el.getAttribute("name"), 80) || defaultName;
                const label = cleanText(
                    el.getAttribute("aria-label") || el.textContent || el.getAttribute("title") || name,
                    80
                );
                if (!label) continue;
                pushEl(el, {
                    kind,
                    label,
                    name,
                    xmlid,
                    field_type: null,
                    current_value: null,
                    is_active: el.classList.contains("btn-primary") || el.classList.contains("active"),
                });
            }
        }
        const widgetNodes = [
            ...root.querySelectorAll("tr.o_selected_row .o_field_widget[name]"),
            ...root.querySelectorAll(
                ".o_form_view .o_field_widget[name], .o_kanban_quick_create .o_field_widget[name]"
            ),
        ];
        const seenWidgets = new Set();
        for (const w of widgetNodes) {
            if (seenWidgets.has(w)) continue;
            seenWidgets.add(w);
            const inp = w.querySelector("input, textarea, select");
            if (!inp || !isElementVisible(inp) || isSensitiveCreatorField(w, inp)) continue;
            const name = cleanText(w.getAttribute("name"), 80);
            const lblEl = findLabelForInput(root, inp);
            const label = cleanText(lblEl?.textContent || inp.placeholder || name, 80);
            const isM2o = w.classList.contains("o_field_many2one") || Boolean(w.querySelector(".o-autocomplete"));
            const isCheckbox = inp.type === "checkbox";
            pushEl(inp, {
                kind: isCheckbox ? "checkbox" : "field",
                label,
                name,
                xmlid: null,
                field_type: isM2o ? "many2one" : inp.type || inp.tagName.toLowerCase(),
                current_value: isCheckbox ? String(Boolean(inp.checked)) : cleanText(inp.value, 60) || null,
                is_active: false,
            });
        }
    }

    const breadcrumbs = Array.from(
        doc.querySelectorAll(".o_breadcrumb .breadcrumb-item, .o_last_breadcrumb_item"),
        (el) => cleanText(el.textContent, 80)
    )
        .filter(Boolean)
        .join(" / ")
        .slice(0, 300);

    const statusPills = Array.from(
        doc.querySelectorAll(".o_statusbar_status button, .o_statusbar_status .o_arrow_button"),
        (el) => cleanText(el.textContent, 40)
    )
        .filter(Boolean)
        .slice(0, 12);

    const viewType = doc.querySelector(".o_form_view")
        ? "form"
        : doc.querySelector(".o_list_view")
          ? "list"
          : doc.querySelector(".o_kanban_view")
            ? "kanban"
            : "other";

    const url = cleanText(globalThis.location?.href || "", 400);
    const modelMatch = url.match(/model=([a-z0-9_.]+)/i);
    const resolvedModel = cleanText(currentModel || (modelMatch ? modelMatch[1] : ""), 120) || null;
    const screenshot = includeScreenshot ? await captureOdooActionScreenshot().catch(() => null) : null;

    return {
        url,
        model: resolvedModel,
        view_type: viewType,
        breadcrumbs,
        status_pills: statusPills,
        active_modal_title: activeModalTitle,
        error_dialog_text: errorDialogText,
        elements,
        screenshot_data_uri: screenshot,
    };
}

const NON_FILLABLE_INPUT_TYPES = new Set([
    "hidden",
    "checkbox",
    "radio",
    "file",
    "button",
    "submit",
    "reset",
    "image",
]);

function isFillableInputElement(el) {
    if (!el || el.disabled || el.readOnly) return false;
    const tag = String(el.tagName || "").toUpperCase();
    if (tag === "INPUT") {
        const type = String(el.type || el.getAttribute?.("type") || "text").toLowerCase();
        return !NON_FILLABLE_INPUT_TYPES.has(type);
    }
    return tag === "TEXTAREA" || tag === "SELECT";
}

function isInlineEditableTrigger(el) {
    if (!el || typeof el.closest !== "function") return false;
    return Boolean(
        el.closest(".o_field_x2many_list_row_add, .o_data_row, .o_data_cell, .o_field_widget")
    );
}

function resolveFillTarget(el, doc, { prevActive = null, allowActiveFallback = true } = {}) {
    if (isFillableInputElement(el)) return el;
    const nestedNodes = el?.querySelectorAll
        ? Array.from(el.querySelectorAll("input, textarea, select"))
        : [el?.querySelector?.("input, textarea, select")].filter(Boolean);
    const nested = nestedNodes.find(
        (n) => isFillableInputElement(n) && isElementVisible(n) && !isTutorElement(n)
    );
    if (nested) {
        return nested;
    }
    if (allowActiveFallback) {
        const active = doc?.activeElement;
        const focusMoved = Boolean(active && (active !== prevActive || el?.contains?.(active)));
        if (focusMoved && isFillableInputElement(active) && isElementVisible(active) && !isTutorElement(active)) {
            return active;
        }
    }
    return null;
}

function setNativeInputValue(el, value) {
    if (!el || !isFillableInputElement(el)) return false;
    const strVal = String(value ?? "");
    const tag = String(el.tagName || "").toUpperCase();
    const win = el?.ownerDocument?.defaultView || globalThis.window;
    let proto = null;
    if (tag === "TEXTAREA" && (!win?.HTMLTextAreaElement || el instanceof win.HTMLTextAreaElement)) {
        proto = win?.HTMLTextAreaElement?.prototype || null;
    } else if (tag === "SELECT" && (!win?.HTMLSelectElement || el instanceof win.HTMLSelectElement)) {
        proto = win?.HTMLSelectElement?.prototype || null;
    } else if (tag === "INPUT" && (!win?.HTMLInputElement || el instanceof win.HTMLInputElement)) {
        proto = win?.HTMLInputElement?.prototype || null;
    }
    const descriptor = proto ? Object.getOwnPropertyDescriptor(proto, "value") : null;
    let wrote = false;
    if (descriptor?.set) {
        try {
            descriptor.set.call(el, strVal);
            wrote = true;
        } catch {
            try {
                el.value = strVal;
                wrote = true;
            } catch {
                return false;
            }
        }
    } else {
        try {
            el.value = strVal;
            wrote = true;
        } catch {
            return false;
        }
    }
    const EventCtor = globalThis.Event;
    if (wrote && EventCtor && el.dispatchEvent) {
        el.dispatchEvent(new EventCtor("input", { bubbles: true }));
        el.dispatchEvent(new EventCtor("change", { bubbles: true }));
    }
    return wrote;
}

async function dismissOdooErrorModalIfPresent() {
    const doc = globalThis.document;
    if (!doc) return null;
    const errModal = Array.from(
        doc.querySelectorAll(".o_error_dialog, .o_warning_dialog, .o_dialog_warning")
    ).find((m) => !isTutorElement(m) && isElementVisible(m));
    if (!errModal) return null;
    const errText = cleanText(errModal.textContent, 220) || "Odoo error dialog";
    const okBtn = errModal.querySelector(".btn-primary") || doc.querySelector(".modal.show .btn-primary");
    if (okBtn && isElementVisible(okBtn)) {
        okBtn.click();
        await sleep(300);
    }
    return errText;
}

/**
 * Dismiss any orphaned non-tutor Odoo modals (e.g. accidental "Create Product" dialog)
 * so they cannot block subsequent missions or interactive Dry-Run clicks.
 */
export async function dismissOpenOdooModals({ maxAttempts = 3, doc = globalThis.document } = {}) {
    if (!doc) return 0;
    let dismissed = 0;
    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
        const modal = Array.from(
            doc.querySelectorAll(".modal.show .modal-content, .o_dialog .modal-content")
        ).find((m) => !isTutorElement(m) && isElementVisible(m));
        if (!modal) break;

        const dismissBtn =
            Array.from(modal.querySelectorAll(".modal-footer button, .modal-header button")).find(
                (btn) =>
                    !isTutorElement(btn) &&
                    isElementVisible(btn) &&
                    (btn.classList.contains("btn-close") ||
                        btn.classList.contains("o_form_button_cancel") ||
                        /^(discard|cancel|close|descartar|cancelar|cerrar)$/i.test(
                            cleanText(btn.textContent || btn.getAttribute("aria-label"), 40)
                        ))
            ) ||
            modal.querySelector(".btn-close") ||
            null;

        if (dismissBtn && isElementVisible(dismissBtn)) {
            dismissBtn.click();
        } else if (globalThis.KeyboardEvent) {
            doc.dispatchEvent(new globalThis.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
        } else {
            break;
        }
        dismissed += 1;
        await sleep(300);
    }
    return dismissed;
}

/**
 * Execute a single Stage 2 action inside the live Odoo browser tab.
 */
export async function executeCreatorDomAction(
    observation,
    action,
    { showCursor = true, isAborted = null } = {}
) {
    const doc = globalThis.document;
    const idx = action?.element_index;
    const total = observation?.elements?.length || 0;
    if (!doc || !Number.isInteger(idx) || idx < 0 || idx >= total) {
        return { succeeded: false, error: `Invalid element_index ${idx}`, candidate: null };
    }
    const candidate = observation.elements[idx];
    const el = Array.from(doc.querySelectorAll("[data-ai-creator-idx]")).find(
        (node) => node.getAttribute("data-ai-creator-idx") === String(idx)
    );
    if (!el || isTutorElement(el) || !isElementVisible(el)) {
        return { succeeded: false, error: `Element ${idx} not visible`, candidate };
    }
    if (isAborted?.()) {
        return { succeeded: false, error: "Aborted", candidate };
    }

    if (showCursor) {
        await showBlueCursorRipple(el, { isAborted });
    }
    if (isAborted?.()) {
        return { succeeded: false, error: "Aborted", candidate };
    }

    if (action.action_type === "click") {
        const isKanbanAdd = Boolean(el.closest(".o_kanban_quick_create") && el.classList.contains("o_kanban_add"));
        el.click();
        await sleep(candidate.kind === "button" ? 1100 : 700);
        await waitForLoadingHidden(5000);
        await sleep(250);
        if (isKanbanAdd) {
            const quickCreate = doc.querySelector(".o_kanban_quick_create");
            const hasErr = doc.querySelector(".o_error_dialog, .o_warning_dialog, .o_field_invalid");
            if (!hasErr && quickCreate && isElementVisible(quickCreate)) {
                const KeyboardEventCtor = globalThis.KeyboardEvent;
                if (KeyboardEventCtor) {
                    doc.dispatchEvent(new KeyboardEventCtor("keydown", { key: "Escape", bubbles: true }));
                }
                await sleep(350);
            }
        }
    } else if (action.action_type === "fill") {
        let targetInput = resolveFillTarget(el, doc, { allowActiveFallback: false });
        if (targetInput) {
            if (isSensitiveCreatorField(targetInput.closest?.(".o_field_widget"), targetInput)) {
                return { succeeded: false, error: "Refusing to fill sensitive field", candidate };
            }
            targetInput.focus?.();
            targetInput.click?.();
        } else {
            if (!isInlineEditableTrigger(el)) {
                return {
                    succeeded: false,
                    error: `Target "${candidate.label || idx}" is not a fillable input`,
                    candidate,
                };
            }
            const prevActive = doc.activeElement;
            el.focus?.();
            el.click?.();
            await sleep(250);
            if (isAborted?.()) return { succeeded: false, error: "Aborted", candidate };
            targetInput = resolveFillTarget(el, doc, { prevActive, allowActiveFallback: true });
            if (!targetInput) {
                return {
                    succeeded: false,
                    error: `Target "${candidate.label || idx}" is not a fillable input`,
                    candidate,
                };
            }
            if (isSensitiveCreatorField(targetInput.closest?.(".o_field_widget"), targetInput)) {
                return { succeeded: false, error: "Refusing to fill sensitive field", candidate };
            }
        }
        let wrote = false;
        if (String(targetInput.tagName || "").toUpperCase() === "SELECT") {
            const targetText = String(action.value ?? "").toLowerCase();
            const matched = Array.from(targetInput.options || []).find(
                (o) => o.text.toLowerCase().includes(targetText) || o.value.toLowerCase() === targetText
            );
            wrote = setNativeInputValue(
                targetInput,
                matched ? matched.value : targetInput.options?.[1]?.value || ""
            );
        } else {
            wrote = setNativeInputValue(targetInput, action.value ?? "");
            targetInput.blur?.();
        }
        if (!wrote) {
            return { succeeded: false, error: `Could not write value to "${candidate.label || idx}"`, candidate };
        }
        await sleep(400);
    } else if (action.action_type === "select_many2one") {
        let targetInput = resolveFillTarget(el, doc, { allowActiveFallback: false });
        if (targetInput) {
            if (isSensitiveCreatorField(targetInput.closest?.(".o_field_widget"), targetInput)) {
                return { succeeded: false, error: "Refusing to fill sensitive field", candidate };
            }
            targetInput.focus?.();
            targetInput.click?.();
        } else {
            if (!isInlineEditableTrigger(el)) {
                return {
                    succeeded: false,
                    error: `Target "${candidate.label || idx}" is not a fillable input`,
                    candidate,
                };
            }
            const prevActive = doc.activeElement;
            el.focus?.();
            el.click?.();
            await sleep(250);
            if (isAborted?.()) return { succeeded: false, error: "Aborted", candidate };
            targetInput = resolveFillTarget(el, doc, { prevActive, allowActiveFallback: true });
            if (!targetInput) {
                return {
                    succeeded: false,
                    error: `Target "${candidate.label || idx}" is not a fillable input`,
                    candidate,
                };
            }
            if (isSensitiveCreatorField(targetInput.closest?.(".o_field_widget"), targetInput)) {
                return { succeeded: false, error: "Refusing to fill sensitive field", candidate };
            }
        }
        if (action.value && !setNativeInputValue(targetInput, action.value)) {
            return { succeeded: false, error: `Could not write value to "${candidate.label || idx}"`, candidate };
        }
        await sleep(650);
        const querySelectableM2oOptions = () =>
            Array.from(
                doc.querySelectorAll(
                    ".o-autocomplete--dropdown-item a, .o-autocomplete--dropdown-item, .o-autocomplete .dropdown-item, .ui-autocomplete .ui-menu-item a"
                )
            ).filter(
                (o) =>
                    !isTutorElement(o) &&
                    isElementVisible(o) &&
                    !/Search More|Create|Buscar más|Crear/i.test(o.textContent || "")
            );
        let opts = querySelectableM2oOptions();
        if (!opts.length && action.value) {
            setNativeInputValue(targetInput, "");
            targetInput.click?.();
            await sleep(550);
            if (isAborted?.()) return { succeeded: false, error: "Aborted", candidate };
            opts = querySelectableM2oOptions();
        }
        if (opts[0]) {
            if (showCursor) await showBlueCursorRipple(opts[0], { isAborted });
            if (isAborted?.()) return { succeeded: false, error: "Aborted", candidate };
            opts[0].click();
        } else {
            return { succeeded: false, error: "No existing autocomplete option available", candidate };
        }
        await sleep(500);
    } else if (action.action_type === "checkbox") {
        el.click();
        await sleep(350);
    } else if (action.action_type === "press_enter") {
        const targetInput = resolveFillTarget(el, doc, { allowActiveFallback: false }) || el;
        if (isSensitiveCreatorField(targetInput.closest?.(".o_field_widget"), targetInput)) {
            return { succeeded: false, error: "Refusing to interact with sensitive field", candidate };
        }
        targetInput.focus?.();
        if (action.value && isFillableInputElement(targetInput)) {
            if (!setNativeInputValue(targetInput, action.value)) {
                return { succeeded: false, error: `Could not write value to "${candidate.label || idx}"`, candidate };
            }
        }
        const KeyboardEventCtor = globalThis.KeyboardEvent;
        if (KeyboardEventCtor) {
            targetInput.dispatchEvent(new KeyboardEventCtor("keydown", { key: "Enter", bubbles: true }));
            targetInput.dispatchEvent(new KeyboardEventCtor("keyup", { key: "Enter", bubbles: true }));
        }
        await sleep(600);
    } else {
        return { succeeded: false, error: `Unsupported action_type: ${action.action_type}`, candidate };
    }

    const errText = await dismissOdooErrorModalIfPresent();
    if (errText) {
        return { succeeded: false, error: errText, candidate };
    }
    return { succeeded: true, error: null, candidate };
}

/**
 * Execute a single compiled step in-browser with the blue cursor + click ripple (fast Stage 4 verification).
 */
export async function executeCompiledStepInBrowser(step, recordedValue, { isAborted = null } = {}) {
    const doc = globalThis.document;
    if (!doc || !step || isAborted?.()) return false;
    const t = step.target || {};
    const field = cleanText(t.field, 80);
    const key = cleanText(t.target_key, 120);
    const label = cleanText(t.label, 80).toLowerCase();

    const activeModal = Array.from(
        doc.querySelectorAll(".modal.show .modal-content, .o_dialog .modal-content")
    ).find((m) => !isTutorElement(m) && isElementVisible(m));
    const scopes = activeModal ? [activeModal, doc] : [doc];

    if (t.action === "change" && field) {
        let widget = null;
        for (const sc of scopes) {
            widget = Array.from(sc.querySelectorAll(".o_field_widget[name]")).find(
                (w) => w.getAttribute("name") === field && !isTutorElement(w) && isElementVisible(w)
            );
            if (widget) break;
        }
        const inp = widget?.querySelector("input, textarea, select");
        if (!inp || !isElementVisible(inp)) {
            throw new Error(`Field "${field}" not visible`);
        }
        if (isSensitiveCreatorField(widget, inp)) {
            throw new Error(`Refusing to interact with sensitive field "${field}"`);
        }
        await showBlueCursorRipple(inp, { isAborted });
        if (isAborted?.()) return false;

        const isM2o = widget.classList.contains("o_field_many2one") || Boolean(widget.querySelector(".o-autocomplete"));
        const val = recordedValue ?? "Demo Value";
        if (inp.tagName.toLowerCase() === "select") {
            const targetText = String(val).toLowerCase();
            const matched = Array.from(inp.options || []).find(
                (o) => o.text.toLowerCase().includes(targetText) || o.value.toLowerCase() === targetText
            );
            setNativeInputValue(inp, matched ? matched.value : inp.options?.[1]?.value || "");
        } else if (inp.type === "checkbox") {
            inp.click();
        } else if (isM2o) {
            inp.focus?.();
            inp.click?.();
            if (val && val !== "Demo Value") setNativeInputValue(inp, val);
            await sleep(650);
            const findM2oOpt = () =>
                Array.from(
                    doc.querySelectorAll(
                        ".o-autocomplete--dropdown-item a, .o-autocomplete--dropdown-item, .o-autocomplete .dropdown-item, .ui-autocomplete .ui-menu-item a"
                    )
                ).find(
                    (o) =>
                        !isTutorElement(o) &&
                        isElementVisible(o) &&
                        !/Search More|Create|Buscar más|Crear/i.test(o.textContent || "")
                );
            let opt = findM2oOpt();
            if (!opt && val && val !== "Demo Value") {
                setNativeInputValue(inp, "");
                inp.click?.();
                await sleep(550);
                opt = findM2oOpt();
            }
            if (opt) {
                await showBlueCursorRipple(opt, { isAborted });
                if (isAborted?.()) return false;
                opt.click();
            } else {
                throw new Error(`No selectable option for many2one field "${field}"`);
            }
        } else {
            inp.focus?.();
            inp.click?.();
            setNativeInputValue(inp, val);
            inp.blur?.();
        }
        await sleep(380);
        const errText = await dismissOdooErrorModalIfPresent();
        if (errText) throw new Error(errText);
        return true;
    }

    // Click target resolution (modal-first, exact attribute matching — zero CSS selector injection)
    let targetEl = null;
    const menuXmlid = key.replace(/^menu\./, "");
    if (menuXmlid && menuXmlid.includes(".") && menuXmlid !== "form.save" && menuXmlid !== "list.create") {
        targetEl = Array.from(doc.querySelectorAll("[data-menu-xmlid]")).find(
            (el) => el.getAttribute("data-menu-xmlid") === menuXmlid && !isTutorElement(el) && isElementVisible(el)
        );
    }
    if (!targetEl && key === "list.create") {
        for (const sc of scopes) {
            targetEl = Array.from(
                sc.querySelectorAll(".o_list_button_add, .o-kanban-button-new, .o_form_button_create")
            ).find((el) => !isTutorElement(el) && isElementVisible(el));
            if (targetEl) break;
        }
    }
    if (!targetEl && key === "form.save") {
        for (const sc of scopes) {
            targetEl = Array.from(sc.querySelectorAll(".o_form_button_save, .o_kanban_add")).find(
                (el) => !isTutorElement(el) && isElementVisible(el)
            );
            if (targetEl) break;
        }
    }
    if (!targetEl && key === "x2many_add") {
        for (const sc of scopes) {
            targetEl = Array.from(
                sc.querySelectorAll(".o_field_x2many_list_row_add a, .o_field_x2many_list_row_add button")
            ).find((el) => !isTutorElement(el) && isElementVisible(el));
            if (targetEl) break;
        }
    }
    if (!targetEl && key && !key.includes(".")) {
        for (const sc of scopes) {
            targetEl = Array.from(sc.querySelectorAll("button[name]")).find(
                (el) => el.getAttribute("name") === key && !isTutorElement(el) && isElementVisible(el)
            );
            if (targetEl) break;
        }
    }
    if (!targetEl && label) {
        for (const sc of scopes) {
            targetEl = Array.from(
                sc.querySelectorAll(
                    "button, a, .o-dropdown-item, .dropdown-item, [role='menuitem'], .o_menu_sections button, .o_menu_sections a"
                )
            ).find(
                (el) =>
                    !isTutorElement(el) &&
                    isElementVisible(el) &&
                    cleanText(el.textContent || el.getAttribute("aria-label"), 80).toLowerCase().includes(label)
            );
            if (targetEl) break;
        }
    }
    if (!targetEl || !isElementVisible(targetEl)) {
        throw new Error(`Target "${t.label || key}" not visible`);
    }
    await showBlueCursorRipple(targetEl, { isAborted });
    if (isAborted?.()) return false;
    targetEl.click();
    await sleep(850);
    await waitForLoadingHidden(5000);
    await sleep(250);
    // Odoo 20 split-button "New" (e.g. Sales Quotations): clicking opens a dropdown instead of a form.
    if (key === "list.create" && !doc.querySelector(".o_form_view")) {
        const splitItem = Array.from(
            doc.querySelectorAll(
                ".o-dropdown--menu .o-dropdown-item, .o-dropdown--menu .dropdown-item, .dropdown-menu.show .dropdown-item"
            )
        ).find((el) => !isTutorElement(el) && isElementVisible(el));
        if (splitItem) {
            await showBlueCursorRipple(splitItem, { isAborted });
            if (isAborted?.()) return false;
            splitItem.click();
            await sleep(850);
            await waitForLoadingHidden(5000);
            await sleep(250);
        }
    }
    const errText = await dismissOdooErrorModalIfPresent();
    if (errText) throw new Error(errText);
    return true;
}

function normalizeCreatorModule(mod, fallback = "general") {
    const clean = String(mod || "").trim().toLowerCase();
    if (clean) return clean;
    return String(fallback || "general").trim().toLowerCase() || "general";
}

/**
 * Expand a Stage-1 ExerciseBlueprint into 1..N standalone mission blueprint specs.
 */
export function buildMissionSpecsFromBlueprint(bp, fallbackModule = "general") {
    if (!bp || typeof bp !== "object") return [];
    const baseModule = normalizeCreatorModule(bp.module, fallbackModule);
    if (Array.isArray(bp.missions) && bp.missions.length >= 2) {
        return bp.missions.map((m, idx) => ({
            ...bp,
            title: String(m?.title || "").trim() || `${bp.title || "Mission"} (M${idx + 1})`,
            goal: String(m?.goal || "").trim() || bp.goal || "",
            module: normalizeCreatorModule(m?.module, baseModule),
            app_menu_xmlid: m?.app_menu_xmlid || bp.app_menu_xmlid || null,
            business_oracle: m?.business_oracle || bp.business_oracle || null,
            planned_outline: Array.isArray(m?.planned_outline) ? m.planned_outline : [],
            missions: [],
        }));
    }
    return [
        {
            ...bp,
            module: baseModule,
            missions: [],
        },
    ];
}

/**
 * Ensure every step in replayEntries has a non-empty, globally unique ID across
 * all missions (prevents collisions when each mission compiles its own step_1..N
 * or when Stage 4 self-heal inserts prerequisite steps).
 */
export function assignUniqueReplayStepIds(replayEntries) {
    const used = new Set();
    return (replayEntries || []).map((entry, idx) => {
        const mIdx = Number.isInteger(entry?.missionIdx) ? entry.missionIdx : 0;
        const step = entry?.step || {};
        const rawId = String(step.id || "").trim();
        let uniqueId = rawId && !used.has(rawId) ? rawId : `m${mIdx + 1}_${rawId || `step_${idx + 1}`}`;
        let suffix = 2;
        while (used.has(uniqueId)) {
            uniqueId = `m${mIdx + 1}_step_${idx + 1}_${suffix}`;
            suffix += 1;
        }
        used.add(uniqueId);
        return {
            missionIdx: mIdx,
            step: { ...step, id: uniqueId },
        };
    });
}

/**
 * Reconcile post-Stage-4 hydrated Recorder steps back into valid chained mission
 * split cards preserving per-mission title, module, and exact step_ids partition.
 */
export function reconcileHydratedMissionSplits(
    missionSpecs,
    normalizedEntries,
    hydratedSteps,
    fallbackModule = "general"
) {
    if (!Array.isArray(missionSpecs) || missionSpecs.length < 2) return null;
    const steps = Array.isArray(hydratedSteps) ? hydratedSteps : [];
    if (!steps.length) return null;

    const stepToMission = new Map();
    for (const entry of normalizedEntries || []) {
        const sid = entry?.step?.id;
        if (sid && Number.isInteger(entry.missionIdx)) {
            stepToMission.set(sid, entry.missionIdx);
        }
    }

    const buckets = missionSpecs.map(() => []);
    for (const st of steps) {
        if (!st?.id) continue;
        const mIdx = stepToMission.get(st.id);
        if (Number.isInteger(mIdx) && mIdx >= 0 && mIdx < buckets.length) {
            buckets[mIdx].push(st.id);
        } else {
            buckets[buckets.length - 1].push(st.id);
        }
    }

    const missions = [];
    for (let i = 0; i < missionSpecs.length; i += 1) {
        if (!buckets[i].length) continue;
        const spec = missionSpecs[i] || {};
        missions.push({
            title: String(spec.title || "").trim() || `Mission ${i + 1}`,
            module: normalizeCreatorModule(spec.module, fallbackModule),
            step_ids: buckets[i],
        });
    }
    if (missions.length < 2) return null;

    return {
        recommended: true,
        required: steps.length > 20,
        missions,
    };
}

// ---------------------------------------------------------------------------
// Reload checkpointing (survives Odoo full-page reloads like res.config.settings Save)
// ---------------------------------------------------------------------------

export const AI_CREATOR_RELOAD_CHECKPOINT_KEY = "odoo_tutor_ai_creator_checkpoint_v1";
export const AI_CREATOR_RELOAD_CHECKPOINT_TTL_MS = 3 * 60 * 1000;

export function isPotentialReloadAction(obs, candidate) {
    if (!obs || !candidate) return false;
    const model = String(obs.model || "").trim().toLowerCase();
    const name = String(candidate.name || "").trim().toLowerCase();
    const label = String(candidate.label || "").trim().toLowerCase();
    if (model === "res.config.settings") {
        if (
            candidate.kind === "button" ||
            candidate.kind === "modal_button"
        ) {
            return (
                name === "execute" ||
                name === "form.save" ||
                /^(save|guardar|apply|aplicar)$/.test(label)
            );
        }
    }
    if (model === "ir.module.module" && (name === "button_immediate_install" || /install|instalar/.test(label))) {
        return true;
    }
    return false;
}

export function saveAiCreatorReloadCheckpoint(payload, storage = globalThis.sessionStorage) {
    if (!storage || !payload || typeof payload !== "object") return false;
    try {
        const sanitizedRawSteps = Array.isArray(payload.rawSteps)
            ? payload.rawSteps.map((s) => ({ ...s, reference_screenshot: null }))
            : [];
        const sanitizedReplay = Array.isArray(payload.replayEntries)
            ? payload.replayEntries.map((e) => ({
                  missionIdx: e.missionIdx,
                  step: e.step ? { ...e.step, reference_screenshot: null } : e.step,
              }))
            : [];
        const record = {
            ...payload,
            savedAt: Date.now(),
            rawSteps: sanitizedRawSteps,
            replayEntries: sanitizedReplay,
        };
        storage.setItem(AI_CREATOR_RELOAD_CHECKPOINT_KEY, JSON.stringify(record));
        return true;
    } catch {
        return false;
    }
}

export function loadAiCreatorReloadCheckpoint(
    storage = globalThis.sessionStorage,
    nowMs = Date.now()
) {
    if (!storage) return null;
    try {
        const raw = storage.getItem(AI_CREATOR_RELOAD_CHECKPOINT_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== "object" || !parsed.bp || !Array.isArray(parsed.missionSpecs)) {
            storage.removeItem(AI_CREATOR_RELOAD_CHECKPOINT_KEY);
            return null;
        }
        const age = nowMs - Number(parsed.savedAt || 0);
        if (!Number.isFinite(age) || age < 0 || age > AI_CREATOR_RELOAD_CHECKPOINT_TTL_MS) {
            storage.removeItem(AI_CREATOR_RELOAD_CHECKPOINT_KEY);
            return null;
        }
        return parsed;
    } catch {
        try {
            storage.removeItem(AI_CREATOR_RELOAD_CHECKPOINT_KEY);
        } catch {
            // ignore
        }
        return null;
    }
}

export function clearAiCreatorReloadCheckpoint(storage = globalThis.sessionStorage) {
    if (!storage) return;
    try {
        storage.removeItem(AI_CREATOR_RELOAD_CHECKPOINT_KEY);
    } catch {
        // ignore
    }
}

const MODEL_TO_MODULE_MAP = {
    "crm.lead": "crm",
    "sale.order": "sale",
    "purchase.order": "purchase",
    "mrp.bom": "mrp",
    "mrp.production": "mrp",
    "mrp.workcenter": "mrp",
    "stock.picking": "stock",
    "stock.scrap": "stock",
    "stock.warehouse": "stock",
    "account.move": "account",
    "project.project": "project",
    "project.task": "project",
    "hr.employee": "hr",
    "hr.department": "hr",
    "product.template": "sale",
    "product.product": "sale",
};

/**
 * Infer the starting Odoo app/module for interactive Dry-Run from the step 1 target
 * (preferred over draft-level module when cross-module or generic) with fallback to recorderModule.
 */
export function inferStartingModuleForDryRun(recorderModule, firstStep) {
    const t = firstStep?.target || {};
    const stepModel = String(t.model || "").trim().toLowerCase();
    if (stepModel && MODEL_TO_MODULE_MAP[stepModel]) {
        return MODEL_TO_MODULE_MAP[stepModel];
    }
    const tkey = String(t.target_key || "").trim().toLowerCase();
    const menuMatch = tkey.match(/^menu\.([a-z0-9_]+)\./);
    if (menuMatch && menuMatch[1]) {
        return menuMatch[1];
    }
    if (stepModel && stepModel.includes(".")) {
        const prefix = stepModel.split(".")[0];
        if (prefix && prefix !== "res" && prefix !== "ir") {
            return prefix;
        }
    }
    return normalizeCreatorModule(recorderModule, "general");
}
