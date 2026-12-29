/** @odoo-module **/

import { isSensitiveInputElement } from "./recording_draft";

const MILESTONE_TARGET_KEYS = new Set([
    "form.save",
    "execute",
    "action_confirm",
    "button_confirm",
    "action_validate",
    "button_validate",
    "action_done",
    "action_post",
    "action_scrap",
    "action_assign",
    "action_apply",
    "action_merge",
    "button_mark_done",
    "action_invoice_create",
]);

const MILESTONE_LABEL_RE =
    /\b(save|confirm|validate|apply|post|send|scrap|merge|approve|done|publish|submit|create\s+invoice|receive\s+products|guardar|confirmar|validar|aplicar|publicar|enviar|desechar|fusionar|aprobar|hecho|crear\s+factura|recibir\s+productos)\b/i;

export const STUDENT_VISUAL_FALLBACK_THRESHOLD = 2;
export const STUDENT_VISUAL_FALLBACK_COOLDOWN_MS = 8000;
const MAX_SCREENSHOT_DATA_URI_CHARS = 460_000;
const SENSITIVE_FIELD_NAME_RE =
    /(password|passwd|pwd|secret|token|api[_-]?key|access[_-]?key|private[_-]?key|credential|iban|cvv|cvc|ssn|credit[_-]?card|card[_-]?number)/i;

function isSensitiveWidgetOrInput(widget, input) {
    if (input) {
        if (input.type === "password" || isSensitiveInputElement(input)) return true;
        const inputName = cleanText(input.getAttribute?.("name") || input.getAttribute?.("id"), 80);
        if (inputName && SENSITIVE_FIELD_NAME_RE.test(inputName)) return true;
    }
    const widgetName = cleanText(widget?.getAttribute?.("name"), 80);
    if (widgetName && SENSITIVE_FIELD_NAME_RE.test(widgetName)) return true;
    if (widget?.classList?.contains?.("o_field_password")) return true;
    return false;
}

function cleanText(value, maxLen = 200) {
    return String(value || "")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, maxLen);
}

/**
 * Return true only for business-state milestone steps (save, confirm, validate,
 * settings execute, wizard submit, or final step) to keep recording lightweight.
 */
export function isBusinessMilestoneTarget(step = {}, { isLastStep = false } = {}) {
    if (isLastStep) return true;
    const target = step?.target || {};
    const action = cleanText(target.action || step?.action, 40).toLowerCase();
    const key = cleanText(target.target_key || step?.target_key, 120).toLowerCase();
    const label = cleanText(step?.target_hint?.label || target.label || step?.label, 120);
    const instruction = cleanText(step?.instruction, 240);

    if (key && (MILESTONE_TARGET_KEYS.has(key) || [...MILESTONE_TARGET_KEYS].some((k) => key.endsWith(`.${k}`)))) {
        return true;
    }
    if (action === "click" || action === "button_clicked" || action === "form_saved") {
        if (MILESTONE_LABEL_RE.test(label) || MILESTONE_LABEL_RE.test(instruction)) {
            return true;
        }
    }
    return false;
}

/**
 * Extract a compact semantic UI snapshot of the active Odoo viewport (.o_action_manager),
 * strictly excluding #offcanvasAiSidebar and tutor overlay nodes.
 */
export function extractOdooViewportSummary(doc = globalThis.document || null) {
    if (!doc) return null;
    const root = doc.querySelector(".o_action_manager") || doc.body;
    if (!root) return null;

    const breadcrumbs = Array.from(
        root.querySelectorAll(".o_breadcrumb .breadcrumb-item, .o_last_breadcrumb_item"),
        (el) => cleanText(el.textContent, 80)
    ).filter(Boolean);

    const statusPills = Array.from(
        root.querySelectorAll(".o_statusbar_status button, .o_statusbar_status .o_arrow_button"),
        (el) => ({
            text: cleanText(el.textContent, 40),
            active:
                el.classList.contains("o_arrow_button_current") ||
                el.classList.contains("btn-primary") ||
                el.getAttribute("aria-checked") === "true" ||
                el.getAttribute("aria-current") === "step",
        })
    ).filter((p) => p.text);

    const headerButtons = Array.from(
        root.querySelectorAll(".o_statusbar_buttons button:not(.d-none):not(.o_invisible_modifier)"),
        (el) => cleanText(el.textContent, 40)
    )
        .filter(Boolean)
        .slice(0, 8);

    const fields = [];
    for (const widget of root.querySelectorAll(".o_form_view .o_field_widget")) {
        if (fields.length >= 14) break;
        if (widget.closest('[data-ai-tutor-ignore-event="true"], #offcanvasAiSidebar, .d-none, .o_invisible_modifier')) {
            continue;
        }
        const name = cleanText(widget.getAttribute("name"), 40);
        const input = widget.querySelector("input, textarea, select");
        if (isSensitiveWidgetOrInput(widget, input)) {
            if (name) fields.push(`${name}: [REDACTED]`);
            continue;
        }
        let val = "";
        if (input) {
            val = input.type === "checkbox" ? String(Boolean(input.checked)) : cleanText(input.value, 60);
        } else {
            val = cleanText(widget.textContent, 60);
        }
        if (name && val) {
            fields.push(`${name}: ${val}`);
        }
    }

    const dialogCandidates = Array.from(
        doc.querySelectorAll(".modal.show .modal-content, .o_dialog .modal-content")
    ).filter((el) => !el.closest('[data-ai-tutor-ignore-event="true"], #offcanvasAiSidebar'));
    const activeDialog = dialogCandidates[0] || null;
    const hasSensitiveDialogInput = Boolean(
        activeDialog?.querySelector('input[type="password"]') ||
            Array.from(activeDialog?.querySelectorAll("input, textarea") || []).some((el) =>
                isSensitiveWidgetOrInput(el.closest(".o_field_widget"), el)
            )
    );
    const dialogText = activeDialog
        ? hasSensitiveDialogInput
            ? cleanText(activeDialog.querySelector(".modal-title")?.textContent || "Sensitive dialog", 120)
            : cleanText(activeDialog.textContent, 200)
        : "";

    return {
        breadcrumbs: breadcrumbs.join(" / "),
        statusPills,
        headerButtons,
        fields,
        dialogText,
        viewClass: root.querySelector(".o_form_view")
            ? "form"
            : root.querySelector(".o_list_view")
              ? "list"
              : root.querySelector(".o_kanban_view")
                ? "kanban"
                : "other",
    };
}

function renderSummaryToCanvasJpeg(summary, { maxWidth = 1024, maxHeight = 640, quality = 0.65 } = {}) {
    const doc = globalThis.document || null;
    if (!doc || !summary) return null;
    const canvas = doc.createElement("canvas");
    canvas.width = maxWidth;
    canvas.height = maxHeight;
    const ctx = canvas.getContext?.("2d");
    if (!ctx) return null;

    ctx.fillStyle = "#f8f9fa";
    ctx.fillRect(0, 0, maxWidth, maxHeight);

    // Header bar
    ctx.fillStyle = "#714b67";
    ctx.fillRect(0, 0, maxWidth, 44);
    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 16px sans-serif";
    ctx.fillText(`Odoo View (${summary.viewClass}) — ${summary.breadcrumbs || "Workspace"}`, 16, 28);

    let y = 72;
    if (summary.statusPills?.length) {
        ctx.font = "bold 13px sans-serif";
        let x = 16;
        for (const pill of summary.statusPills.slice(0, 8)) {
            const w = Math.min(180, Math.max(70, pill.text.length * 8 + 20));
            ctx.fillStyle = pill.active ? "#047857" : "#e5e7eb";
            ctx.fillRect(x, y - 18, w, 26);
            ctx.fillStyle = pill.active ? "#ffffff" : "#374151";
            ctx.fillText(pill.text.slice(0, 20), x + 8, y);
            x += w + 8;
            if (x > maxWidth - 100) break;
        }
        y += 34;
    }

    if (summary.headerButtons?.length) {
        ctx.fillStyle = "#111827";
        ctx.font = "13px sans-serif";
        ctx.fillText(`Buttons: ${summary.headerButtons.join(" | ")}`, 16, y);
        y += 28;
    }

    if (summary.dialogText) {
        ctx.fillStyle = "#fef2f2";
        ctx.fillRect(16, y - 16, maxWidth - 32, 44);
        ctx.fillStyle = "#991b1b";
        ctx.font = "bold 13px sans-serif";
        ctx.fillText(`Dialog: ${summary.dialogText.slice(0, 120)}`, 24, y + 8);
        y += 54;
    }

    ctx.fillStyle = "#1f2937";
    ctx.font = "14px monospace";
    for (const line of summary.fields || []) {
        if (y > maxHeight - 24) break;
        ctx.fillText(line.slice(0, 110), 16, y);
        y += 24;
    }

    try {
        const uri = canvas.toDataURL("image/jpeg", quality);
        return uri &&
            uri.startsWith("data:image/jpeg;base64,") &&
            uri.length <= MAX_SCREENSHOT_DATA_URI_CHARS
            ? uri
            : null;
    } catch {
        return null;
    }
}

/**
 * Capture a lightweight JPEG screenshot of `.o_action_manager` (excluding the tutor sidebar).
 * Uses SVG foreignObject when permitted by the browser, and gracefully degrades to a
 * semantic canvas snapshot so CORS/tainted-canvas restrictions never break capture.
 */
export async function captureOdooActionScreenshot({
    maxWidth = 1280,
    maxHeight = 720,
    quality = 0.65,
} = {}) {
    const doc = globalThis.document || null;
    if (!doc) return null;
    const summary = extractOdooViewportSummary(doc);
    // When a modal dialog is open (e.g., Odoo wizard/UserError), prefer the semantic canvas
    // summary which captures the modal state cleanly without unstyled background leakage.
    if (summary?.dialogText) {
        return renderSummaryToCanvasJpeg(summary, { maxWidth: 1024, maxHeight: 640, quality });
    }
    const target = doc.querySelector(".o_action_manager");
    if (!target) {
        return renderSummaryToCanvasJpeg(summary, { maxWidth: 1024, maxHeight: 640, quality });
    }

    const XMLSerializerCtor = globalThis.XMLSerializer;
    const BlobCtor = globalThis.Blob;
    const ImageCtor = globalThis.Image;
    if (!XMLSerializerCtor || !BlobCtor || !ImageCtor) {
        return renderSummaryToCanvasJpeg(summary, { maxWidth: 1024, maxHeight: 640, quality });
    }

    try {
        const rect = target.getBoundingClientRect();
        const srcW = Math.max(320, Math.round(rect.width || 1280));
        const srcH = Math.max(240, Math.round(rect.height || 720));
        const scale = Math.min(1, maxWidth / srcW, maxHeight / srcH);
        const outW = Math.max(320, Math.round(srcW * scale));
        const outH = Math.max(200, Math.round(srcH * scale));

        const clone = target.cloneNode(true);
        for (const node of clone.querySelectorAll(
            '.d-none, .o_invisible_modifier, input[type="password"], script, iframe, video, audio, object, embed, link, style, #offcanvasAiSidebar, [data-ai-tutor-ignore-event="true"], [data-ai-tutor-overlay], img[src^="http" i], img[src^="//"], image[href^="http" i], image[href^="//"]'
        )) {
            node.remove();
        }
        for (const widget of clone.querySelectorAll(".o_field_widget")) {
            const inputs = Array.from(widget.querySelectorAll("input, textarea, select"));
            const isSensitive = inputs.length
                ? inputs.some((inp) => isSensitiveWidgetOrInput(widget, inp))
                : isSensitiveWidgetOrInput(widget, null);
            if (isSensitive) {
                widget.textContent = "[REDACTED]";
            }
        }
        for (const inp of clone.querySelectorAll("input, textarea, select")) {
            if (isSensitiveWidgetOrInput(inp.closest(".o_field_widget"), inp)) {
                inp.remove();
            }
        }
        for (const el of clone.querySelectorAll("*")) {
            for (const attr of Array.from(el.attributes || [])) {
                if (/^on/i.test(attr.name)) {
                    el.removeAttribute(attr.name);
                }
            }
        }
        const serialized = new XMLSerializerCtor().serializeToString(clone);
        const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${srcW}" height="${srcH}"><foreignObject width="100%" height="100%"><div xmlns="http://www.w3.org/1999/xhtml" style="background:#f8f9fa;width:${srcW}px;height:${srcH}px;overflow:hidden;font-family:sans-serif;">${serialized}</div></foreignObject></svg>`;
        const blob = new BlobCtor([svg], { type: "image/svg+xml;charset=utf-8" });
        const url = URL.createObjectURL(blob);

        try {
            const img = await new Promise((resolve, reject) => {
                const image = new ImageCtor();
                image.onload = () => resolve(image);
                image.onerror = reject;
                image.src = url;
            });
            const canvas = doc.createElement("canvas");
            canvas.width = outW;
            canvas.height = outH;
            const ctx = canvas.getContext("2d");
            if (ctx) {
                ctx.fillStyle = "#f8f9fa";
                ctx.fillRect(0, 0, outW, outH);
                ctx.drawImage(img, 0, 0, outW, outH);
                const dataUri = canvas.toDataURL("image/jpeg", quality);
                if (dataUri && dataUri.startsWith("data:image/jpeg;base64,") && dataUri.length <= MAX_SCREENSHOT_DATA_URI_CHARS) {
                    return dataUri;
                }
            }
        } finally {
            URL.revokeObjectURL(url);
        }
    } catch {
        // Fallback to clean semantic canvas rendering on tainted-canvas/SVG restriction.
    }

    return renderSummaryToCanvasJpeg(summary, { maxWidth: 1024, maxHeight: 640, quality });
}

/**
 * Stateful tracker for Student Mode visual fallback: only fires after `failThreshold`
 * consecutive non-advancing events on the same step, with an 8s cooldown.
 */
export function createStudentVisualFallbackTracker({
    failThreshold = STUDENT_VISUAL_FALLBACK_THRESHOLD,
    cooldownMs = STUDENT_VISUAL_FALLBACK_COOLDOWN_MS,
    now = () => Date.now(),
} = {}) {
    let activeStepKey = "";
    let failCount = 0;
    let lastTriggeredAt = 0;
    let prevTriggeredAt = 0;
    let inFlight = false;

    return {
        reset() {
            activeStepKey = "";
            failCount = 0;
            lastTriggeredAt = 0;
            prevTriggeredAt = 0;
            inFlight = false;
        },
        onStepChanged(stepKey) {
            const next = String(stepKey || "");
            if (next !== activeStepKey) {
                activeStepKey = next;
                failCount = 0;
                lastTriggeredAt = 0;
                prevTriggeredAt = 0;
            }
        },
        setInFlight(value) {
            inFlight = Boolean(value);
        },
        rollbackCooldown() {
            lastTriggeredAt = prevTriggeredAt;
        },
        recordFailureAndShouldTrigger(stepKey) {
            const key = String(stepKey || "");
            if (!key) return false;
            if (key !== activeStepKey) {
                activeStepKey = key;
                failCount = 0;
                lastTriggeredAt = 0;
                prevTriggeredAt = 0;
            }
            failCount += 1;
            if (inFlight || failCount < failThreshold) {
                return false;
            }
            const ts = now();
            if (lastTriggeredAt && ts - lastTriggeredAt < cooldownMs) {
                return false;
            }
            prevTriggeredAt = lastTriggeredAt;
            lastTriggeredAt = ts;
            return true;
        },
    };
}
