import { describe, expect, it } from "vitest";

import { normalizeDomEvent } from "../../../odoo_mentor/static/src/core/normalize_event.js";
import {
    buildDraftStepFromEvent,
    buildRecordingDraftPayload,
    doesEventMatchRecordedStep,
    hydrateDraftForEditing,
    sanitizePersistedRecordingSession,
} from "../../../odoo_mentor/static/src/core/recording_draft.js";

function makeRadioDom() {
    const fieldWidget = {
        tagName: "DIV",
        className: "o_field_widget o_field_radio",
        dataset: {},
        getAttribute(attr) {
            if (attr === "name") return "type";
            return null;
        },
        closest(sel) {
            if (sel.includes(".o_field_widget") || sel.includes("[name]")) return fieldWidget;
            return null;
        },
    };

    const labelEl = {
        tagName: "LABEL",
        className: "form-check-label",
        innerText: "Bienes",
        textContent: "Bienes",
        dataset: {},
        getAttribute(attr) {
            if (attr === "for") return "radio_field_0";
            return null;
        },
        closest(sel) {
            if (sel.includes(".o_radio_item") || sel.includes(".form-check")) return radioItem;
            if (sel.includes(".o_field_widget") || sel.includes("[name]")) return fieldWidget;
            return null;
        },
    };

    const inputEl = {
        tagName: "INPUT",
        type: "radio",
        id: "radio_field_0",
        className: "form-check-input",
        dataset: { value: "consu" },
        ownerDocument: {
            querySelector(sel) {
                if (sel.includes("radio_field_0")) return labelEl;
                return null;
            },
        },
        getAttribute(attr) {
            if (attr === "type") return "radio";
            if (attr === "name") return "radio_field_0";
            if (attr === "data-value") return "consu";
            return null;
        },
        closest(sel) {
            if (sel.includes(".o_radio_item") || sel.includes(".form-check")) return radioItem;
            if (sel.includes(".o_field_widget") || sel.includes("[name]")) return fieldWidget;
            return null;
        },
    };

    const radioItem = {
        tagName: "DIV",
        className: "o_radio_item form-check",
        querySelector(sel) {
            if (sel.includes("input")) return inputEl;
            if (sel.includes("label")) return labelEl;
            return null;
        },
        closest(sel) {
            if (sel.includes(".o_radio_item") || sel.includes(".form-check")) return radioItem;
            if (sel.includes(".o_field_widget") || sel.includes("[name]")) return fieldWidget;
            return null;
        },
    };

    return { labelEl, inputEl };
}

describe("normalizeDomEvent radio/checkbox semantic capture", () => {
    it("resolves both radio label and radio input clicks to the same semantic field and dom_key", () => {
        const { labelEl, inputEl } = makeRadioDom();
        const contextService = {
            getContext: () => ({ model: "product.template", view_type: "form" }),
        };

        const fromLabel = normalizeDomEvent({
            el: labelEl,
            domEventType: "click",
            originalEvent: { target: labelEl },
            contextService,
        });

        const fromInput = normalizeDomEvent({
            el: inputEl,
            domEventType: "click",
            originalEvent: { target: inputEl },
            contextService,
        });

        expect(fromLabel.field).toBe("type");
        expect(fromLabel.meta.target_name).toBe("type");
        expect(fromLabel.meta.radio_value).toBe("consu");
        expect(fromLabel.dom.dom_key).toBe("input.type:consu");

        expect(fromInput.field).toBe("type");
        expect(fromInput.meta.target_name).toBe("type");
        expect(fromInput.meta.radio_value).toBe("consu");
        expect(fromInput.dom.dom_key).toBe("input.type:consu");
    });

    it("distinguishes different radio options on the same field and supports native value fallback", () => {
        const fieldWidget = {
            tagName: "DIV",
            className: "o_field_widget o_field_radio",
            dataset: {},
            getAttribute(attr) {
                return attr === "name" ? "type" : null;
            },
            closest(sel) {
                return sel.includes(".o_field_widget") ? fieldWidget : null;
            },
        };
        const serviceInput = {
            tagName: "INPUT",
            type: "radio",
            id: "radio_field_1",
            className: "form-check-input",
            dataset: {},
            value: "service",
            getAttribute(attr) {
                if (attr === "type") return "radio";
                if (attr === "name") return "radio_field_1";
                if (attr === "value") return "service";
                return null;
            },
            closest(sel) {
                if (sel.includes(".o_field_widget")) return fieldWidget;
                if (sel.includes(".form-check")) return { querySelector: () => serviceInput };
                return null;
            },
        };
        const contextService = {
            getContext: () => ({ model: "product.template", view_type: "form" }),
        };

        const fromService = normalizeDomEvent({
            el: serviceInput,
            domEventType: "click",
            originalEvent: { target: serviceInput },
            contextService,
        });

        expect(fromService.field).toBe("type");
        expect(fromService.meta.radio_value).toBe("service");
        expect(fromService.dom.dom_key).toBe("input.type:service");
    });

    it("preserves radio_value across draft serialization, hydration, and session persistence", () => {
        const { inputEl } = makeRadioDom();
        const contextService = {
            getContext: () => ({ model: "product.template", view_type: "form" }),
        };
        const consuEvent = normalizeDomEvent({
            el: inputEl,
            domEventType: "click",
            originalEvent: { target: inputEl },
            contextService,
        });
        const step = buildDraftStepFromEvent(consuEvent, { el: inputEl, id: "step-radio-1" });
        expect(step.target.radio_value).toBe("consu");

        const payload = buildRecordingDraftPayload({
            title: "Create Storable Product",
            module: "inventory",
            steps: [step],
        });
        expect(payload.steps[0].target.radio_value).toBe("consu");

        const hydrated = hydrateDraftForEditing(payload);
        expect(hydrated.steps[0].target.radio_value).toBe("consu");

        const persisted = sanitizePersistedRecordingSession({
            status: "recording",
            sessionId: "rec-session-radio-1",
            title: "Create Storable Product",
            steps: hydrated.steps,
        });
        const reloadedStep = persisted.steps[0];
        expect(reloadedStep.target.radio_value).toBe("consu");

        expect(doesEventMatchRecordedStep(reloadedStep, consuEvent)).toBe(true);
        const serviceEvent = {
            ...consuEvent,
            meta: { ...consuEvent.meta, radio_value: "service" },
        };
        expect(doesEventMatchRecordedStep(reloadedStep, serviceEvent)).toBe(false);
    });
});
