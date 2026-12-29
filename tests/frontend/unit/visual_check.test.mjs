import { describe, expect, it } from "vitest";

import {
    createStudentVisualFallbackTracker,
    isBusinessMilestoneTarget,
} from "../../../odoo_mentor/static/src/core/visual_check.js";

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
});
