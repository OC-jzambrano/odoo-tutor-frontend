import { describe, it, expect } from "vitest";
import {
    canonicalExerciseKey,
    exerciseIdsMatch,
    extractNextExerciseId,
    isActiveExerciseStepPayload,
    isExplicitExerciseConfirmationPayload,
    normalizeExerciseId,
    shouldAttachExercisePromptActions,
} from "../../../odoo_mentor/static/src/core/exercise_prompt_guard.js";

describe("exercise_prompt_guard", () => {
    it("normalizes exercise IDs matching AiSidebar semantics", () => {
        expect(normalizeExerciseId("global:ex-1:v20")).toBe("global:ex-1:v20");
        expect(normalizeExerciseId("  ex-42  ")).toBe("ex-42");
        expect(normalizeExerciseId(42)).toBe("42");
        expect(normalizeExerciseId(0)).toBeNull();
        expect(normalizeExerciseId("0")).toBeNull();
        expect(normalizeExerciseId("000-000")).toBeNull();
        expect(normalizeExerciseId("null")).toBeNull();
        expect(normalizeExerciseId("false")).toBeNull();
        expect(normalizeExerciseId("undefined")).toBeNull();
        expect(normalizeExerciseId("none")).toBeNull();
        expect(normalizeExerciseId("NaN")).toBeNull();
        expect(normalizeExerciseId(NaN)).toBeNull();
        expect(normalizeExerciseId(Infinity)).toBeNull();
        expect(normalizeExerciseId(false)).toBeNull();
        expect(normalizeExerciseId(null)).toBeNull();
        expect(normalizeExerciseId(undefined)).toBeNull();
    });

    it("matches canonical exercise IDs across bare slugs, global: prefix, and version suffixes", () => {
        expect(canonicalExerciseKey("global:ex-sales-create-b2b-sales-quotation:v20")).toBe(
            "ex-sales-create-b2b-sales-quotation"
        );
        expect(canonicalExerciseKey("EX-SALES-CREATE-B2B-SALES-QUOTATION-v19")).toBe(
            "ex-sales-create-b2b-sales-quotation"
        );
        expect(
            exerciseIdsMatch(
                "global:ex-sales-create-b2b-sales-quotation:v20",
                "ex-sales-create-b2b-sales-quotation"
            )
        ).toBe(true);
        expect(
            exerciseIdsMatch(
                "global:ex-project-invoice-01-enable-timesheets:v20",
                "global:ex-project-invoice-02-create-service:v20"
            )
        ).toBe(false);
        expect(exerciseIdsMatch(null, "ex-1")).toBe(false);
    });

    it("extracts next_exercise_id across nested envelopes and skips empty/sentinel values", () => {
        expect(extractNextExerciseId({ next_exercise_id: 42 })).toBe("42");
        expect(
            extractNextExerciseId({
                next_exercise_id: "",
                raw: { next_exercise_id: "global:ex-2:v20" },
            })
        ).toBe("global:ex-2:v20");
        expect(
            extractNextExerciseId({
                next_exercise_id: "null",
                result: { next_exercise_id: "global:ex-3:v20" },
            })
        ).toBe("global:ex-3:v20");
        expect(
            extractNextExerciseId({
                data: { next_exercise_id: "global:ex-4:v20" },
            })
        ).toBe("global:ex-4:v20");
        expect(
            extractNextExerciseId({
                payload: { nextExerciseId: "global:ex-5:v20" },
            })
        ).toBe("global:ex-5:v20");
        expect(extractNextExerciseId({ next_exercise_id: "0" })).toBeNull();
        expect(extractNextExerciseId(null)).toBeNull();
    });

    it("identifies active step pushes and modes as active steps (including nested/mixed case)", () => {
        expect(
            isActiveExerciseStepPayload({
                type: " INSTRUCTION_PUSH ",
                exercise_id: "global:ex-sales-linedisc-01-enable-discounts:v20",
                response: "1. Abrir Configuración",
            })
        ).toBe(true);
        expect(
            isActiveExerciseStepPayload({
                payload: { type: "reinforce_push" },
                exercise_id: "global:ex-sales-linedisc-01-enable-discounts:v20",
            })
        ).toBe(true);
        expect(
            isActiveExerciseStepPayload({
                result: { mode: "Exercise_Active" },
                exercise_id: "global:ex-sales-linedisc-01-enable-discounts:v20",
            })
        ).toBe(true);
        expect(
            isActiveExerciseStepPayload({
                data: { mode: "module_gate" },
                exercise_id: "global:ex-sales-linedisc-01-enable-discounts:v20",
            })
        ).toBe(true);
    });

    it("never treats completed exercises, welcome_push, or resume confirmation prompts as active steps", () => {
        expect(
            isActiveExerciseStepPayload(
                {
                    type: "instruction_push",
                    mode: "exercise_active",
                    next_exercise_id: "global:ex-next:v20",
                },
                { isExerciseCompleted: true }
            )
        ).toBe(false);
        expect(
            isActiveExerciseStepPayload({
                type: "welcome_push",
                mode: "exercise_active",
                exercise_id: "global:ex-1:v20",
            })
        ).toBe(false);
        expect(
            isActiveExerciseStepPayload({
                mode: "exercise_active",
                reason: "awaiting_resume_confirmation",
                exercise_id: "global:ex-1:v20",
            })
        ).toBe(false);
        expect(
            isActiveExerciseStepPayload(
                {
                    mode: "exercise_active",
                    exercise_id: "global:ex-1:v20",
                },
                { allowWhileActive: true }
            )
        ).toBe(false);
        // Active push types still win even if allowWhileActive is true
        expect(
            isActiveExerciseStepPayload(
                {
                    type: "instruction_push",
                    exercise_id: "global:ex-1:v20",
                },
                { allowWhileActive: true }
            )
        ).toBe(true);
    });

    it("blocks Yes/Not now buttons on instruction_push and reinforce_push even with confirmation mode", () => {
        expect(
            shouldAttachExercisePromptActions({
                type: "instruction_push",
                mode: "awaiting_confirmation",
                exercise_id: "global:ex-sales-linedisc-01-enable-discounts:v20",
                response: "1. Abrir Configuración",
            })
        ).toBe(false);
        expect(
            shouldAttachExercisePromptActions(
                {
                    type: "instruction_push",
                    exercise_id: "global:ex-sales-linedisc-01-enable-discounts:v20",
                },
                { allowWhileActive: true }
            )
        ).toBe(false);
        expect(
            shouldAttachExercisePromptActions({
                type: "reinforce_push",
                exercise_id: "global:ex-sales-linedisc-01-enable-discounts:v20",
            })
        ).toBe(false);
    });

    it("blocks Yes/Not now buttons on active, idle, completed, and switch modes", () => {
        for (const mode of [
            "exercise_active",
            "active_exercise",
            "reinforce",
            "module_gate",
            "idle",
            "completed",
            "exercise_completed",
            "awaiting_exercise_switch",
        ]) {
            expect(
                shouldAttachExercisePromptActions({
                    mode,
                    exercise_id: "global:ex-sales-linedisc-01-enable-discounts:v20",
                })
            ).toBe(false);
        }
    });

    it("allows Yes/Not now buttons when allowWhileActive is true on resume prompts", () => {
        expect(
            shouldAttachExercisePromptActions(
                {
                    type: "welcome_push",
                    mode: "exercise_active",
                    exercise_id: "global:ex-1:v20",
                },
                { allowWhileActive: true }
            )
        ).toBe(true);
    });

    it("allows Yes/Not now buttons on chained-mission completion ONLY when a valid next_exercise_id is present", () => {
        expect(
            shouldAttachExercisePromptActions(
                {
                    type: "exercise_completed_push",
                    exercise_id: "global:ex-1:v20",
                    next_exercise_id: "global:ex-2:v20",
                },
                { isExerciseCompleted: true }
            )
        ).toBe(true);
        expect(
            shouldAttachExercisePromptActions(
                {
                    type: "exercise_completed_push",
                    exercise_id: "global:ex-1:v20",
                    next_exercise_id: 99,
                },
                { isExerciseCompleted: true }
            )
        ).toBe(true);
        expect(
            shouldAttachExercisePromptActions(
                {
                    type: "exercise_completed_push",
                    exercise_id: "global:ex-1:v20",
                    next_exercise_id: "null",
                },
                { isExerciseCompleted: true }
            )
        ).toBe(false);
        expect(
            shouldAttachExercisePromptActions(
                {
                    type: "exercise_completed_push",
                    exercise_id: "global:ex-1:v20",
                },
                { isExerciseCompleted: true }
            )
        ).toBe(false);
    });

    it("detects explicit confirmation payloads and ignores non-object inputs", () => {
        expect(isExplicitExerciseConfirmationPayload({ mode: "awaiting_confirmation" })).toBe(true);
        expect(
            isExplicitExerciseConfirmationPayload({
                raw: { reason: "awaiting_resume_confirmation" },
            })
        ).toBe(true);
        expect(
            isExplicitExerciseConfirmationPayload({
                type: "instruction_push",
                mode: "awaiting_confirmation",
            })
        ).toBe(false);
        expect(isExplicitExerciseConfirmationPayload({ type: "chat_response" })).toBe(false);
        expect(isExplicitExerciseConfirmationPayload(null)).toBe(false);
        expect(shouldAttachExercisePromptActions(null)).toBe(false);
        expect(isActiveExerciseStepPayload(undefined)).toBe(false);
    });

    it("allows Yes/Not now buttons on confirmation prompts and welcome prompts", () => {
        expect(
            shouldAttachExercisePromptActions({
                mode: "awaiting_confirmation",
                exercise_id: "global:ex-sales-linedisc-01-enable-discounts:v20",
            })
        ).toBe(true);
        expect(
            shouldAttachExercisePromptActions({
                type: "welcome_push",
                mode: "awaiting_resume_confirmation",
                exercise_id: "global:ex-sales-linedisc-01-enable-discounts:v20",
            })
        ).toBe(true);
        expect(
            shouldAttachExercisePromptActions({
                type: "chat_response",
                exercise_id: "global:ex-sales-linedisc-01-enable-discounts:v20",
            })
        ).toBe(true);
    });
});
