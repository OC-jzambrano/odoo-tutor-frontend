/** @odoo-module **/

const ACTIVE_STEP_PUSH_TYPES = new Set([
    "instruction_push",
    "reinforce_push",
]);

const ACTIVE_EXERCISE_MODES = new Set([
    "exercise_active",
    "active_exercise",
    "reinforce",
    "module_gate",
]);

const NON_PROMPT_MODES = new Set([
    "exercise_active",
    "active_exercise",
    "reinforce",
    "module_gate",
    "idle",
    "completed",
    "exercise_completed",
    "awaiting_exercise_switch",
]);

const CONFIRMATION_MODES = new Set([
    "awaiting_confirmation",
    "awaiting_resume_confirmation",
    "confirm_exercise",
]);

function normalizeToken(value) {
    if (value === null || value === undefined) return "";
    return String(value).trim().toLowerCase();
}

function getPayloadMode(payload) {
    if (!payload || typeof payload !== "object") return "";
    return normalizeToken(
        payload.mode ||
        payload.raw?.mode ||
        payload.result?.mode ||
        payload.data?.mode ||
        ""
    );
}

function getPayloadReason(payload) {
    if (!payload || typeof payload !== "object") return "";
    return normalizeToken(
        payload.reason ||
        payload.raw?.reason ||
        payload.result?.reason ||
        payload.data?.reason ||
        ""
    );
}

function getPayloadType(payload) {
    if (!payload || typeof payload !== "object") return "";
    return normalizeToken(payload.type || payload.raw?.type || "");
}

function hasNextExerciseId(payload) {
    if (!payload || typeof payload !== "object") return false;
    const candidate =
        payload.next_exercise_id ??
        payload.raw?.next_exercise_id ??
        payload.result?.next_exercise_id ??
        payload.data?.next_exercise_id;
    return typeof candidate === "string" && candidate.trim().length > 0;
}

/**
 * Return true when a WebSocket payload represents an active guided exercise step
 * (e.g. `instruction_push`, `reinforce_push`, `exercise_active`, `module_gate`)
 * rather than a confirmation prompt asking whether to start an exercise.
 */
export function isActiveExerciseStepPayload(payload, { isExerciseCompleted = false } = {}) {
    if (!payload || typeof payload !== "object" || isExerciseCompleted) {
        return false;
    }
    const type = getPayloadType(payload);
    if (ACTIVE_STEP_PUSH_TYPES.has(type)) {
        return true;
    }
    const mode = getPayloadMode(payload);
    return ACTIVE_EXERCISE_MODES.has(mode);
}

/**
 * Return true only when the Yes / Not now exercise confirmation buttons should
 * be attached to the rendered assistant message.
 *
 * Active step instructions (`instruction_push`, `reinforce_push`, `exercise_active`,
 * `module_gate`, etc.) must never render Yes / Not now buttons even if the
 * frontend's `processActive` flag was momentarily false.
 */
export function shouldAttachExercisePromptActions(
    payload,
    { isExerciseCompleted = false, allowWhileActive = false } = {}
) {
    if (!payload || typeof payload !== "object") {
        return false;
    }
    if (isExerciseCompleted) {
        return hasNextExerciseId(payload);
    }
    const type = getPayloadType(payload);
    if (ACTIVE_STEP_PUSH_TYPES.has(type)) {
        return false;
    }
    const mode = getPayloadMode(payload);
    const reason = getPayloadReason(payload);
    if (CONFIRMATION_MODES.has(mode) || CONFIRMATION_MODES.has(reason)) {
        return true;
    }
    if (NON_PROMPT_MODES.has(mode)) {
        return false;
    }
    if (allowWhileActive) {
        return true;
    }
    return true;
}
