import { describe, expect, it } from "vitest";

import { normalizeDomEvent } from "../../../odoo_mentor/static/src/core/normalize_event.js";
import { doesEventMatchDraftStep } from "../../../odoo_mentor/static/src/core/recording_draft.js";
import { resolveTargetElement } from "../../../odoo_mentor/static/src/core/target_hint_resolver.js";

function makeButtonEl({ className = "", text = "", attrs = {} } = {}) {
    const el = {
        tagName: "BUTTON",
        className,
        innerText: text,
        textContent: text,
        dataset: {},
        getAttribute: (k) => attrs[k] ?? null,
        closest(sel) {
            if (sel.split(",").some((s) => s.trim() === "button")) return el;
            return null;
        },
        matches: (sel) => sel.split(",").some((s) => className.includes(s.trim().replace(/^\./, ""))),
    };
    return el;
}

function makeTextareaEl({ className = "", value = "" } = {}) {
    const el = {
        tagName: "TEXTAREA",
        className,
        value,
        dataset: {},
        getAttribute: () => null,
        closest: () => null,
        matches: (sel) => sel.split(",").some((s) => className.includes(s.trim().replace(/^\./, ""))),
    };
    return el;
}

describe("OWL Chatter & Kanban matchers", () => {
    it("normalizes Chatter and Kanban OWL controls into canonical semantic keys", () => {
        const logNote = normalizeDomEvent({
            domEventType: "click",
            originalEvent: { target: makeButtonEl({ className: "btn o-mail-Chatter-logNote", text: "Log note" }) },
        });
        expect(logNote.meta.target_name).toBe("chatter.log_note");

        const sendBtn = normalizeDomEvent({
            domEventType: "click",
            originalEvent: { target: makeButtonEl({ className: "btn o-mail-Composer-send", text: "Log" }) },
        });
        expect(sendBtn.meta.target_name).toBe("chatter.composer_send");

        const composer = normalizeDomEvent({
            domEventType: "change",
            originalEvent: { target: makeTextareaEl({ className: "o-mail-Composer-input", value: "Internal note" }) },
        });
        expect(composer.field).toBe("chatter.composer_input");
        expect(composer.meta.target_name).toBe("chatter.composer_input");

        const quickAdd = normalizeDomEvent({
            domEventType: "click",
            originalEvent: { target: makeButtonEl({ className: "btn btn-primary o_kanban_add", text: "Add" }) },
        });
        expect(quickAdd.meta.target_name).toBe("kanban.quick_create_add");

        const mentionItem = normalizeDomEvent({
            domEventType: "click",
            originalEvent: {
                target: makeButtonEl({
                    className: "o-mail-NavigableList-item d-flex",
                    text: "Mitchell Admin (admin@example.com)",
                }),
            },
        });
        expect(mentionItem.meta.target_name).toBe("chatter.mention_item");
    });

    it("matches legacy CSS Chatter draft steps against canonical normalized events", () => {
        const legacyLogNoteStep = {
            instruction: "Click Log note",
            target: { action: "click", model: null, field: null, target_key: "button.button-o-mail-chatter-lognote" },
            target_hint: { kind: "button", label: "Log note" },
        };
        const canonicalEvent = {
            type: "button_clicked",
            field: null,
            label: "Registrar nota",
            meta: { target_name: "chatter.log_note", model: "crm.lead" },
            dom: {},
        };
        expect(doesEventMatchDraftStep(legacyLogNoteStep, canonicalEvent)).toBe(true);

        const legacyComposerStep = {
            instruction: "Write internal note",
            target: { action: "change", model: null, field: null, target_key: "textarea.textarea-o-mail-composer-input" },
            target_hint: { kind: "field", label: "Log an internal note…" },
        };
        const canonicalComposerEvent = {
            type: "field_changed",
            field: "chatter.composer_input",
            label: "Escribir una nota interna…",
            meta: { target_name: "chatter.composer_input", model: "crm.lead" },
            dom: {},
        };
        expect(doesEventMatchDraftStep(legacyComposerStep, canonicalComposerEvent)).toBe(true);

        const mentionStep = {
            instruction: "Click Mitchell Admin",
            target: { action: "click", model: null, field: null, target_key: "chatter.mention_item" },
            target_hint: { kind: "button", label: "Mitchell Admin" },
        };
        const mentionEvent = {
            type: "button_clicked",
            field: null,
            label: "Administrator",
            meta: { target_name: "chatter.mention_item", model: "crm.lead" },
            dom: {},
        };
        expect(doesEventMatchDraftStep(mentionStep, mentionEvent)).toBe(true);
    });

    it("resolves Chatter and Kanban semantic hints to visible DOM elements", () => {
        const visibleBtn = {
            textContent: "Log note",
            getAttribute: () => null,
            getBoundingClientRect: () => ({ width: 90, height: 30 }),
        };
        const visibleComposer = {
            textContent: "",
            getAttribute: () => null,
            getBoundingClientRect: () => ({ width: 320, height: 80 }),
        };
        const root = {
            querySelectorAll(sel) {
                if (sel === "button.o-mail-Chatter-logNote") return [visibleBtn];
                if (sel === "textarea.o-mail-Composer-input") return [visibleComposer];
                return [];
            },
        };

        expect(resolveTargetElement({ kind: "button", name: "chatter.log_note" }, root)).toBe(visibleBtn);
        expect(resolveTargetElement({ kind: "field", field: "chatter.composer_input" }, root)).toBe(visibleComposer);
    });
});
