import { describe, expect, it } from "vitest";

import {
    createStudentVisualFallbackTracker,
    extractOdooViewportSummary,
    isBusinessMilestoneTarget,
} from "../../../odoo_mentor/static/src/core/visual_check.js";
import {
    buildRecordingDraftPayload,
    hydrateDraftForEditing,
} from "../../../odoo_mentor/static/src/core/recording_draft.js";

describe("visual_check", () => {
    it("flags only business milestones (save, confirm, validate, settings, last step)", () => {
        expect(
            isBusinessMilestoneTarget({
                target: { action: "click", target_key: "form.save" },
                instruction: "Save record",
            })
        ).toBe(true);
        expect(
            isBusinessMilestoneTarget({
                target: { action: "click", label: "Confirmar pedido" },
                instruction: "Haz clic en Confirmar pedido",
            })
        ).toBe(true);
        expect(
            isBusinessMilestoneTarget(
                { target: { action: "click", label: "Next" }, instruction: "Finish" },
                { isLastStep: true }
            )
        ).toBe(true);
        expect(
            isBusinessMilestoneTarget({
                target: { action: "click", target_key: "purchase.menu_rfq", label: "Orders" },
                instruction: "Open Orders menu",
            })
        ).toBe(false);
        expect(
            isBusinessMilestoneTarget({
                target: { action: "change", label: "Vendor" },
                instruction: "Select Vendor",
            })
        ).toBe(false);
    });

    it("triggers Student Mode visual fallback only after threshold failures and respects cooldown", () => {
        let nowMs = 1_000_000;
        const tracker = createStudentVisualFallbackTracker({
            failThreshold: 2,
            cooldownMs: 8000,
            now: () => nowMs,
        });

        expect(tracker.recordFailureAndShouldTrigger("ex1:0")).toBe(false);
        expect(tracker.recordFailureAndShouldTrigger("ex1:0")).toBe(true);
        // Within 8s cooldown -> blocked
        nowMs += 3000;
        expect(tracker.recordFailureAndShouldTrigger("ex1:0")).toBe(false);
        // After 8s cooldown -> allowed again
        nowMs += 6000;
        expect(tracker.recordFailureAndShouldTrigger("ex1:0")).toBe(true);
        // Step changes -> resets fail counter
        tracker.onStepChanged("ex1:1");
        expect(tracker.recordFailureAndShouldTrigger("ex1:1")).toBe(false);

        // inFlight guard blocks trigger, and rollbackCooldown restores cooldown on failed send
        tracker.setInFlight(true);
        expect(tracker.recordFailureAndShouldTrigger("ex1:1")).toBe(false);
        tracker.setInFlight(false);
        expect(tracker.recordFailureAndShouldTrigger("ex1:1")).toBe(true);
        tracker.rollbackCooldown();
        expect(tracker.recordFailureAndShouldTrigger("ex1:1")).toBe(true);

        // reset() clears step state so restarting the same exercise starts fresh
        tracker.reset();
        expect(tracker.recordFailureAndShouldTrigger("ex1:1")).toBe(false);
    });

    it("redacts sensitive fields and ignores #offcanvasAiSidebar in extractOdooViewportSummary", () => {
        const makeEl = ({
            attrs = {},
            classes = [],
            textContent = "",
            type = "text",
            value = "",
            checked = false,
            closestMatch = false,
            children = {},
        } = {}) => ({
            textContent,
            type,
            value,
            checked,
            classList: { contains: (c) => classes.includes(c) },
            getAttribute: (k) => (k in attrs ? attrs[k] : null),
            closest: () => (closestMatch ? {} : null),
            querySelector: (sel) => children[sel] || null,
            querySelectorAll: (sel) => children[sel] || [],
        });

        const secretWidget = makeEl({
            attrs: { name: "api_key" },
            children: {
                "input, textarea, select": makeEl({
                    attrs: { name: "api_key" },
                    type: "password",
                    value: "sk-live-secret-123",
                }),
            },
        });
        const normalWidget = makeEl({
            attrs: { name: "partner_id" },
            children: {
                "input, textarea, select": makeEl({
                    attrs: { name: "partner_id" },
                    type: "text",
                    value: "Azure Interior",
                }),
            },
        });
        const sidebarWidget = makeEl({
            attrs: { name: "chat_input" },
            closestMatch: true,
            children: {
                "input, textarea, select": makeEl({ value: "Should be ignored" }),
            },
        });

        const root = makeEl({
            children: {
                ".o_breadcrumb .breadcrumb-item, .o_last_breadcrumb_item": [
                    makeEl({ textContent: "Requests for Quotation" }),
                ],
                ".o_statusbar_status button, .o_statusbar_status .o_arrow_button": [],
                ".o_statusbar_buttons button:not(.d-none):not(.o_invisible_modifier)": [],
                ".o_form_view .o_field_widget": [secretWidget, normalWidget, sidebarWidget],
                ".o_form_view": makeEl(),
            },
        });
        const fakeDoc = {
            body: root,
            querySelector: (sel) => (sel === ".o_action_manager" ? root : null),
            querySelectorAll: () => [],
        };

        const summary = extractOdooViewportSummary(fakeDoc);
        expect(summary.viewClass).toBe("form");
        expect(summary.breadcrumbs).toBe("Requests for Quotation");
        expect(summary.fields).toContain("api_key: [REDACTED]");
        expect(summary.fields).toContain("partner_id: Azure Interior");
        expect(summary.fields.join(" ")).not.toContain("sk-live-secret-123");
        expect(summary.fields.join(" ")).not.toContain("Should be ignored");
    });

    it("round-trips visual fields in recording_draft and rejects SVG data URIs", () => {
        const validJpeg = "data:image/jpeg;base64,/9j/4AAQSkZJRg==";
        const svgUri = "data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=";

        const payload = buildRecordingDraftPayload({
            title: "Confirm RFQ",
            module: "purchase",
            steps: [
                {
                    id: "s1",
                    instruction: "Click Confirm Order",
                    target: { action: "click", label: "Confirm Order", target_key: "button_confirm" },
                    visual_checkpoint: true,
                    reference_screenshot: validJpeg,
                    visual_criteria: "Status changes to Purchase Order",
                },
                {
                    id: "s2",
                    instruction: "Bad SVG step",
                    target: { action: "click", label: "Next", target_key: "next" },
                    visual_checkpoint: true,
                    reference_screenshot: svgUri,
                },
            ],
        });

        expect(payload.steps[0].visual_checkpoint).toBe(true);
        expect(payload.steps[0].reference_screenshot).toBe(validJpeg);
        expect(payload.steps[0].visual_criteria).toBe("Status changes to Purchase Order");
        expect(payload.steps[1].reference_screenshot).toBeUndefined();

        const hydrated = hydrateDraftForEditing({
            recording_id: "rec_1",
            title: payload.title,
            module: payload.module,
            steps: payload.steps,
        });
        expect(hydrated.steps[0].visual_checkpoint).toBe(true);
        expect(hydrated.steps[0].reference_screenshot).toBe(validJpeg);
        expect(hydrated.steps[0].visual_criteria).toBe("Status changes to Purchase Order");
    });
});
