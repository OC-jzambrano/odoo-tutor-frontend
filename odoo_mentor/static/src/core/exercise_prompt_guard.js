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

const SENTINEL_EXERCISE_IDS = new Set([
    "false",
    "null",
    "undefined",
    "none",
    "nan",
]);

function normalizeToken(value) {
    if (value === null || value === undefined) return "";
    return String(value).trim().toLowerCase();
}

export function normalizeExerciseId(value) {
    if (value === null || value === undefined || value === false) return null;
    if (typeof value !== "string" && typeof value !== "number") return null;
    if (typeof value === "number" && !Number.isFinite(value)) return null;
    const normalized = String(value).trim();
    const lowered = normalized.toLowerCase();
    if (!normalized || normalized === "0") return null;
    if (SENTINEL_EXERCISE_IDS.has(lowered)) return null;
    if (/^0+$/.test(normalized.replace(/[-_]/g, ""))) return null;
    return normalized;
}

export function canonicalExerciseKey(value) {
    const normalized = normalizeExerciseId(value);
    if (!normalized) return "";
    return normalized
        .toLowerCase()
        .replace(/^global:/, "")
        .replace(/[:_-]v[0-9]+(?:\.[0-9]+)?$/, "")
        .trim();
}

export function exerciseIdsMatch(a, b) {
    const keyA = canonicalExerciseKey(a);
    const keyB = canonicalExerciseKey(b);
    return Boolean(keyA && keyB && keyA === keyB);
}

function pickNestedToken(payload, key) {
    if (!payload || typeof payload !== "object") return "";
    const candidates = [
        payload[key],
        payload.raw?.[key],
        payload.result?.[key],
        payload.data?.[key],
        payload.payload?.[key],
    ];
    for (const candidate of candidates) {
        const token = normalizeToken(candidate);
        if (token) return token;
    }
    return "";
}

function getPayloadMode(payload) {
    return pickNestedToken(payload, "mode");
}

function getPayloadReason(payload) {
    return pickNestedToken(payload, "reason");
}

function getPayloadType(payload) {
    return pickNestedToken(payload, "type");
}

/**
 * Extract a normalized `next_exercise_id` from flat or nested WebSocket/API
 * payloads, matching `AiSidebar._normalizeExerciseId` semantics.
 */
export function extractNextExerciseId(payload) {
    if (!payload || typeof payload !== "object") return null;
    const candidates = [
        payload.next_exercise_id,
        payload.nextExerciseId,
        payload.raw?.next_exercise_id,
        payload.raw?.nextExerciseId,
        payload.result?.next_exercise_id,
        payload.result?.nextExerciseId,
        payload.data?.next_exercise_id,
        payload.data?.nextExerciseId,
        payload.payload?.next_exercise_id,
        payload.payload?.nextExerciseId,
    ];
    for (const candidate of candidates) {
        const normalized = normalizeExerciseId(candidate);
        if (normalized) return normalized;
    }
    return null;
}

/**
 * Return true when a payload explicitly asks for exercise start/resume
 * confirmation via mode or reason (and is not an active step push).
 */
export function isExplicitExerciseConfirmationPayload(payload) {
    if (!payload || typeof payload !== "object") return false;
    const type = getPayloadType(payload);
    if (ACTIVE_STEP_PUSH_TYPES.has(type)) {
        return false;
    }
    const mode = getPayloadMode(payload);
    const reason = getPayloadReason(payload);
    return CONFIRMATION_MODES.has(mode) || CONFIRMATION_MODES.has(reason);
}

/**
 * Return true when a WebSocket payload represents an active guided exercise step
 * (e.g. `instruction_push`, `reinforce_push`, `exercise_active`, `module_gate`)
 * rather than a confirmation or welcome resume prompt.
 */
export function isActiveExerciseStepPayload(
    payload,
    { isExerciseCompleted = false, allowWhileActive = false } = {}
) {
    if (!payload || typeof payload !== "object" || isExerciseCompleted) {
        return false;
    }
    const type = getPayloadType(payload);
    if (ACTIVE_STEP_PUSH_TYPES.has(type)) {
        return true;
    }
    if (type === "welcome_push") {
        return false;
    }
    const mode = getPayloadMode(payload);
    const reason = getPayloadReason(payload);
    if (CONFIRMATION_MODES.has(mode) || CONFIRMATION_MODES.has(reason)) {
        return false;
    }
    if (allowWhileActive) {
        return false;
    }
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
        return Boolean(extractNextExerciseId(payload));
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
    if (allowWhileActive) {
        return true;
    }
    if (NON_PROMPT_MODES.has(mode)) {
        return false;
    }
    return true;
}
