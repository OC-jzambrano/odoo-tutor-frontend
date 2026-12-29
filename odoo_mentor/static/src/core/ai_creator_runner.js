/**
 * In-Browser Autonomous AI Exercise Creator Runner.
 *
 * Executes Stage 2 (live DOM observation + action execution) and Stage 4
 * (fast Dry-Run / Student-mode replay) directly inside the expert's live
 * Odoo browser tab with the blue cursor + click ripple indicator.
 */

import { captureOdooActionScreenshot } from "./visual_check";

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
 * Show the signature blue cursor + expanding click ripple over a target DOM element.
 */
export async function showBlueCursorRipple(el) {
    const doc = globalThis.document;
    if (!doc || !el || typeof el.getBoundingClientRect !== "function") return;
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
        void ring.offsetWidth;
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

export function removeBlueCursor() {
    const doc = globalThis.document;
    const cursor = doc?.getElementById?.("odoo-tutor-demo-cursor");
    if (cursor) {
        cursor.remove();
    }
}

/**
 * Observe the live Odoo viewport and tag up to 60 interactive elements with data-ai-creator-idx.
 * Strictly ignores #offcanvasAiSidebar and tutor overlay nodes.
 */
export async function observeOdooScreenForCreator({ includeScreenshot = true, doc = globalThis.document } = {}) {
    if (!doc) {
        return { url: "", elements: [] };
    }
    for (const old of doc.querySelectorAll("[data-ai-creator-idx]")) {
        old.removeAttribute("data-ai-creator-idx");
    }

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
        if (
            modal.closest?.(".o_error_dialog, .o_warning_dialog, .o_dialog_warning") ||
            modal.querySelector?.(".o_error_dialog, .o_warning_dialog, .o_dialog_warning")
        ) {
            errorDialogText = cleanText(
                modal.querySelector(".modal-body")?.textContent || modal.textContent,
                260
            );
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
            if (!inp || !isElementVisible(inp)) continue;
            const name = cleanText(w.getAttribute("name"), 80);
            const lblEl = inp.id ? modal.querySelector(`label[for="${inp.id}"]`) : null;
            const label = cleanText(lblEl?.textContent || inp.placeholder || name, 80);
            const isM2o = w.classList.contains("o_field_many2one") || Boolean(w.querySelector(".o-autocomplete"));
            pushEl(inp, {
                kind: isM2o ? "many2one" : inp.tagName.toLowerCase() === "select" ? "select" : "field",
                label,
                name,
                xmlid: null,
                field_type: isM2o ? "many2one" : inp.type || inp.tagName.toLowerCase(),
                current_value: cleanText(inp.value, 60) || null,
                is_active: false,
            });
        }
    } else {
        const root = doc.querySelector(".o_action_manager") || doc.body;
        const navSelectors = [
            ".o_main_navbar .o_menu_sections button",
            ".o_main_navbar .o_menu_sections a",
            ".dropdown-menu.show .dropdown-item",
            ".o_control_panel .o_list_button_add",
            ".o_control_panel .o-kanban-button-new",
            ".o_control_panel .o_form_button_save",
            ".o_control_panel .o_form_button_create",
            ".o_statusbar_buttons button",
            ".o_form_sheet_bg .o_field_x2many_list_row_add a",
            ".o_kanban_quick_create .o_kanban_add",
            ".o_kanban_quick_create .o_kanban_edit",
            ".o_kanban_view .o_kanban_record",
            ".o_list_view tbody tr.o_data_row",
        ];
        for (const sel of navSelectors) {
            const scope = sel.startsWith(".o_main_navbar") || sel.startsWith(".dropdown-menu") ? doc : root;
            for (const el of scope.querySelectorAll(sel)) {
                if (sel.includes("o_kanban_record") && elements.filter((e) => e.kind === "record").length >= 4) {
                    continue;
                }
                if (sel.includes("o_data_row") && elements.filter((e) => e.kind === "record").length >= 4) {
                    continue;
                }
                const xmlid = cleanText(el.getAttribute("data-menu-xmlid"), 120) || null;
                const name = cleanText(el.getAttribute("name"), 80) || null;
                const isMenu = Boolean(xmlid || el.closest(".o_main_navbar, .dropdown-menu"));
                const isRecord = sel.includes("o_kanban_record") || sel.includes("o_data_row");
                const label = cleanText(
                    el.getAttribute("aria-label") || el.textContent || el.getAttribute("title") || name,
                    80
                );
                if (!label) continue;
                pushEl(el, {
                    kind: isMenu ? "menu" : isRecord ? "record" : "button",
                    label,
                    name,
                    xmlid,
                    field_type: null,
                    current_value: null,
                    is_active: el.classList.contains("btn-primary"),
                });
            }
        }
        for (const w of root.querySelectorAll(".o_form_view .o_field_widget[name], .o_kanban_quick_create .o_field_widget[name]")) {
            const inp = w.querySelector("input, textarea, select");
            if (!inp || !isElementVisible(inp)) continue;
            if (inp.type === "password") continue;
            const name = cleanText(w.getAttribute("name"), 80);
            const lblEl = inp.id ? root.querySelector(`label[for="${inp.id}"]`) : null;
            const label = cleanText(lblEl?.textContent || inp.placeholder || name, 80);
            const isM2o = w.classList.contains("o_field_many2one") || Boolean(w.querySelector(".o-autocomplete"));
            pushEl(inp, {
                kind: isM2o ? "many2one" : inp.tagName.toLowerCase() === "select" ? "select" : "field",
                label,
                name,
                xmlid: null,
                field_type: isM2o ? "many2one" : inp.type || inp.tagName.toLowerCase(),
                current_value: cleanText(inp.value, 60) || null,
                is_active: false,
            });
        }
    }

    const breadcrumbs = Array.from(
        doc.querySelectorAll(".o_breadcrumb .breadcrumb-item, .o_last_breadcrumb_item"),
        (el) => cleanText(el.textContent, 80)
    ).filter(Boolean);

    const statusPills = Array.from(
        doc.querySelectorAll(".o_statusbar_status button, .o_statusbar_status .o_arrow_button"),
        (el) => cleanText(el.textContent, 40)
    ).filter(Boolean);

    const viewType = doc.querySelector(".o_form_view")
        ? "form"
        : doc.querySelector(".o_list_view")
          ? "list"
          : doc.querySelector(".o_kanban_view")
            ? "kanban"
            : "other";

    const url = globalThis.location?.href || "";
    const modelMatch = url.match(/model=([a-z0-9_.]+)/i);
    const screenshot = includeScreenshot ? await captureOdooActionScreenshot().catch(() => null) : null;

    return {
        url,
        model: modelMatch ? modelMatch[1] : null,
        view_type: viewType,
        breadcrumbs: breadcrumbs.join(" / "),
        status_pills: statusPills,
        active_modal_title: activeModalTitle,
        error_dialog_text: errorDialogText,
        elements,
        screenshot_data_uri: screenshot,
    };
}

function setNativeInputValue(el, value) {
    const strVal = String(value ?? "");
    const win = globalThis.window;
    const proto =
        el.tagName === "TEXTAREA"
            ? win?.HTMLTextAreaElement?.prototype
            : el.tagName === "SELECT"
              ? win?.HTMLSelectElement?.prototype
              : win?.HTMLInputElement?.prototype;
    const descriptor = proto ? Object.getOwnPropertyDescriptor(proto, "value") : null;
    if (descriptor?.set) {
        descriptor.set.call(el, strVal);
    } else {
        el.value = strVal;
    }
    const EventCtor = globalThis.Event;
    if (EventCtor) {
        el.dispatchEvent(new EventCtor("input", { bubbles: true }));
        el.dispatchEvent(new EventCtor("change", { bubbles: true }));
    }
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
 * Execute a single Stage 2 action inside the live Odoo browser tab.
 */
export async function executeCreatorDomAction(observation, action, { showCursor = true } = {}) {
    const doc = globalThis.document;
    if (!doc || action?.element_index === null || action?.element_index === undefined) {
        return { succeeded: false, error: "Missing element_index", candidate: null };
    }
    const candidate = observation?.elements?.[action.element_index];
    if (!candidate) {
        return { succeeded: false, error: `Invalid element_index ${action.element_index}`, candidate: null };
    }
    const el = doc.querySelector(`[data-ai-creator-idx="${action.element_index}"]`);
    if (!el || !isElementVisible(el)) {
        return { succeeded: false, error: `Element ${action.element_index} not visible`, candidate };
    }

    if (showCursor) {
        await showBlueCursorRipple(el);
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
        el.focus?.();
        el.click?.();
        if (el.tagName.toLowerCase() === "select") {
            const targetText = String(action.value ?? "").toLowerCase();
            const matched = Array.from(el.options || []).find(
                (o) => o.text.toLowerCase().includes(targetText) || o.value.toLowerCase() === targetText
            );
            setNativeInputValue(el, matched ? matched.value : el.options?.[1]?.value || "");
        } else {
            setNativeInputValue(el, action.value ?? "");
            el.blur?.();
        }
        await sleep(400);
    } else if (action.action_type === "select_many2one") {
        el.focus?.();
        el.click?.();
        if (action.value) {
            setNativeInputValue(el, action.value);
        }
        await sleep(650);
        const opts = Array.from(
            doc.querySelectorAll(".ui-autocomplete .ui-menu-item a, .o-autocomplete--dropdown-item")
        ).filter(
            (o) =>
                isElementVisible(o) &&
                !/Search More|Create|Buscar más|Crear/i.test(o.textContent || "")
        );
        if (opts[0]) {
            if (showCursor) await showBlueCursorRipple(opts[0]);
            opts[0].click();
        }
        await sleep(500);
    } else if (action.action_type === "checkbox") {
        el.click();
        await sleep(350);
    } else if (action.action_type === "press_enter") {
        el.focus?.();
        if (action.value) setNativeInputValue(el, action.value);
        const KeyboardEventCtor = globalThis.KeyboardEvent;
        if (KeyboardEventCtor) {
            el.dispatchEvent(new KeyboardEventCtor("keydown", { key: "Enter", bubbles: true }));
            el.dispatchEvent(new KeyboardEventCtor("keyup", { key: "Enter", bubbles: true }));
        }
        await sleep(600);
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
export async function executeCompiledStepInBrowser(step, recordedValue) {
    const doc = globalThis.document;
    if (!doc || !step) return false;
    const t = step.target || {};
    const field = cleanText(t.field, 80);
    const key = cleanText(t.target_key, 120);
    const label = cleanText(t.label, 80).toLowerCase();

    if (t.action === "change" && field) {
        const widget = Array.from(doc.querySelectorAll(`.o_field_widget[name="${field}"]`)).find(
            (w) => !isTutorElement(w) && isElementVisible(w)
        );
        const inp = widget?.querySelector("input, textarea, select");
        if (!inp || !isElementVisible(inp)) {
            throw new Error(`Field "${field}" not visible`);
        }
        await showBlueCursorRipple(inp);
        const isM2o = widget.classList.contains("o_field_many2one") || Boolean(widget.querySelector(".o-autocomplete"));
        const val = recordedValue ?? "Demo Value";
        if (inp.type === "checkbox") {
            inp.click();
        } else if (isM2o) {
            inp.focus?.();
            inp.click?.();
            if (val && val !== "Demo Value") setNativeInputValue(inp, val);
            await sleep(650);
            const opt = Array.from(
                doc.querySelectorAll(".ui-autocomplete .ui-menu-item a, .o-autocomplete--dropdown-item")
            ).find(
                (o) =>
                    isElementVisible(o) &&
                    !/Search More|Create|Buscar más|Crear/i.test(o.textContent || "")
            );
            if (opt) {
                await showBlueCursorRipple(opt);
                opt.click();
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

    // Click target resolution: xmlid -> button[name] -> special keys -> text match
    let targetEl = null;
    if (key && key.includes(".") && key !== "form.save" && key !== "list.create") {
        targetEl = doc.querySelector(`[data-menu-xmlid="${key}"]`);
    }
    if (!targetEl && key === "list.create") {
        targetEl = Array.from(
            doc.querySelectorAll(".o_list_button_add, .o-kanban-button-new, .o_form_button_create")
        ).find((el) => !isTutorElement(el) && isElementVisible(el));
    }
    if (!targetEl && key === "form.save") {
        targetEl = Array.from(
            doc.querySelectorAll(".o_form_button_save, .o_kanban_add")
        ).find((el) => !isTutorElement(el) && isElementVisible(el));
    }
    if (!targetEl && key && !key.includes(".")) {
        targetEl = Array.from(doc.querySelectorAll(`button[name="${key}"]`)).find(
            (el) => !isTutorElement(el) && isElementVisible(el)
        );
    }
    if (!targetEl && label) {
        targetEl = Array.from(
            doc.querySelectorAll("button, a, .dropdown-item, .o_menu_sections button, .o_menu_sections a")
        ).find(
            (el) =>
                !isTutorElement(el) &&
                isElementVisible(el) &&
                cleanText(el.textContent || el.getAttribute("aria-label"), 80).toLowerCase().includes(label)
        );
    }
    if (!targetEl || !isElementVisible(targetEl)) {
        throw new Error(`Target "${t.label || key}" not visible`);
    }
    await showBlueCursorRipple(targetEl);
    targetEl.click();
    await sleep(850);
    await waitForLoadingHidden(5000);
    await sleep(250);
    const errText = await dismissOdooErrorModalIfPresent();
    if (errText) throw new Error(errText);
    return true;
}
