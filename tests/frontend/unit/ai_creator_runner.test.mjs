import { describe, expect, it } from "vitest";

import {
    executeCreatorDomAction,
    observeOdooScreenForCreator,
    removeBlueCursor,
} from "../../../odoo_mentor/static/src/core/ai_creator_runner.js";

describe("ai_creator_runner", () => {
    it("observes visible Odoo controls, ignores #offcanvasAiSidebar, redacts sensitive modal inputs, and detects .o_error_dialog", async () => {
        const makeEl = ({
            tagName = "BUTTON",
            type = "text",
            value = "",
            textContent = "",
            attrs = {},
            classes = [],
            inTutor = false,
            errorAncestor = false,
            children = {},
        } = {}) => ({
            tagName,
            type,
            value,
            textContent,
            isConnected: true,
            classList: { contains: (c) => classes.includes(c) },
            getAttribute: (k) => (k in attrs ? attrs[k] : null),
            setAttribute: (k, v) => {
                attrs[k] = v;
            },
            removeAttribute: (k) => {
                delete attrs[k];
            },
            getBoundingClientRect: () => ({ width: 80, height: 32, left: 10, top: 10 }),
            closest: (sel) => {
                if (sel.includes("#offcanvasAiSidebar") && inTutor) return {};
                if (sel.includes(".o_error_dialog") && errorAncestor) return {};
                return null;
            },
            querySelector: (sel) => children[sel] || null,
            querySelectorAll: (sel) => children[sel] || [],
        });

        const modalBtn = makeEl({
            textContent: "Ok",
            classes: ["btn-primary"],
        });
        const secretInp = makeEl({
            tagName: "INPUT",
            type: "password",
            value: "super-secret-123",
            attrs: { name: "api_key" },
        });
        const secretWidget = makeEl({
            tagName: "DIV",
            attrs: { name: "api_key" },
            children: { "input, textarea, select": secretInp },
        });
        const tutorModal = makeEl({
            inTutor: true,
            textContent: "Tutor modal",
        });
        const errorModal = makeEl({
            errorAncestor: true,
            textContent: "Validation Error: super-secret-123",
            children: {
                ".modal-title": makeEl({ textContent: "Invalid Operation" }),
                ".modal-body": makeEl({ textContent: "Validation Error: super-secret-123" }),
                ".modal-footer button, .o_form_button_save": [modalBtn],
                ".o_field_widget[name]": [secretWidget],
                "input, textarea, select": [secretInp],
            },
        });

        const fakeDoc = {
            body: makeEl(),
            querySelector: () => null,
            querySelectorAll: (sel) => {
                if (sel === "[data-ai-creator-idx]") return [];
                if (sel.includes(".modal-content")) return [tutorModal, errorModal];
                return [];
            },
        };

        const obs = await observeOdooScreenForCreator({
            includeScreenshot: false,
            currentModel: "hr.department",
            doc: fakeDoc,
        });

        expect(obs.model).toBe("hr.department");
        expect(obs.active_modal_title).toBe("Invalid Operation");
        // Sensitive modal must NOT leak modal.textContent
        expect(obs.error_dialog_text).toBe("Invalid Operation");
        // Only the modal button is emitted; password/api_key input is completely excluded
        expect(obs.elements).toHaveLength(1);
        expect(obs.elements[0].label).toBe("Ok");
        expect(obs.elements[0].kind).toBe("modal_button");
    });

    it("rejects non-integer element_index and cleans up cursor + ripple rings", async () => {
        const res = await executeCreatorDomAction({ elements: [{ index: 0 }] }, { element_index: "toString" });
        expect(res.succeeded).toBe(false);

        let removed = 0;
        const fakeNode = { remove: () => { removed += 1; } };
        removeBlueCursor({
            getElementById: () => fakeNode,
            querySelectorAll: () => [fakeNode, fakeNode],
        });
        expect(removed).toBe(3);
    });
});
