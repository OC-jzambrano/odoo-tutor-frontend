import { describe, it, expect } from "vitest";
import {
    isActiveExerciseStepPayload,
    shouldAttachExercisePromptActions,
} from "../../../odoo_mentor/static/src/core/exercise_prompt_guard.js";

describe("exercise_prompt_guard", () => {
    it("identifies active step pushes and modes as active steps", () => {
        expect(
            isActiveExerciseStepPayload({
                type: "instruction_push",
                exercise_id: "global:ex-sales-linedisc-01-enable-discounts:v20",
                response: "1. Abrir Configuración",
            })
        ).toBe(true);
        expect(
            isActiveExerciseStepPayload({
                type: "reinforce_push",
                exercise_id: "global:ex-sales-linedisc-01-enable-discounts:v20",
            })
        ).toBe(true);
        expect(
            isActiveExerciseStepPayload({
                mode: "exercise_active",
                exercise_id: "global:ex-sales-linedisc-01-enable-discounts:v20",
            })
        ).toBe(true);
        expect(
            isActiveExerciseStepPayload({
                mode: "module_gate",
                exercise_id: "global:ex-sales-linedisc-01-enable-discounts:v20",
            })
        ).toBe(true);
    });

    it("never treats completed exercises as active steps", () => {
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
    });

    it("blocks Yes/Not now buttons on instruction_push and reinforce_push even if exercise_id is present", () => {
        expect(
            shouldAttachExercisePromptActions({
                type: "instruction_push",
                exercise_id: "global:ex-sales-linedisc-01-enable-discounts:v20",
                response: "1. Abrir Configuración",
            })
        ).toBe(false);
        expect(
            shouldAttachExercisePromptActions({
                type: "instruction_push",
                exercise_id: "global:ex-sales-linedisc-01-enable-discounts:v20",
                response: "2. Abrir Ajustes",
            })
        ).toBe(false);
        expect(
            shouldAttachExercisePromptActions({
                type: "reinforce_push",
                exercise_id: "global:ex-sales-linedisc-01-enable-discounts:v20",
            })
        ).toBe(false);
    });

    it("blocks Yes/Not now buttons on exercise_active, module_gate, idle, and awaiting_exercise_switch", () => {
        for (const mode of [
            "exercise_active",
            "active_exercise",
            "reinforce",
            "module_gate",
            "idle",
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

    it("allows Yes/Not now buttons on chained-mission completion ONLY when next_exercise_id is present", () => {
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
                },
                { isExerciseCompleted: true }
            )
        ).toBe(false);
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
