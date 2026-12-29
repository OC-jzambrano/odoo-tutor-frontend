/** @odoo-module **/

const KNOWN_CHAT_ERROR_CODES = new Set([
    "TRIAL_QUOTA_EXHAUSTED",
    "PROVIDER_CREDENTIALS_INVALID",
    "RATE_LIMITED",
    "UPSTREAM_UNAVAILABLE",
    "INTERNAL_ERROR",
    "BYOK_ERROR",
]);

const NON_CHAT_ERROR_MESSAGES = new Set([
    "failed to save ui event",
    "failed to process ui event",
    "failed to process instruction modification",
    "failed to save feedback",
    "feedback could not be persisted",
    "invalid json format",
    "unknown message type",
]);

/**
 * Determine which pending chat entry (if any) should be rejected for an incoming
 * WebSocket `type: "error"` frame, preventing background/stale errors from corrupting
 * the pendingChats FIFO queue.
 *
 * @param {object} data
 * @param {Array<{ requestId?: string | null }>} pendingChats
 * @returns {number | null} Index in `pendingChats` to reject, or null if unrelated.
 */
export function resolveChatErrorTarget(data, pendingChats) {
    if (
        !data ||
        typeof data !== "object" ||
        data.type !== "error" ||
        !Array.isArray(pendingChats) ||
        !pendingChats.length
    ) {
        return null;
    }

    const requestId = typeof data.request_id === "string" ? data.request_id.trim() : "";
    if (requestId) {
        const matchIdx = pendingChats.findIndex((entry) => entry?.requestId === requestId);
        return matchIdx >= 0 ? matchIdx : null;
    }

    // Background feedback/modification errors carry interaction_id rather than a chat request_id.
    if (data.interaction_id) {
        return null;
    }

    const code = typeof data.code === "string" ? data.code.trim().toUpperCase() : "";
    if (code && KNOWN_CHAT_ERROR_CODES.has(code)) {
        return 0;
    }

    const normalizedMsg =
        typeof data.message === "string" ? data.message.trim().toLowerCase() : "";
    if (normalizedMsg && NON_CHAT_ERROR_MESSAGES.has(normalizedMsg)) {
        return null;
    }

    // Accept uncoded chat validation errors (e.g. "Message cannot be empty") only when
    // there is a clean user-facing message and no non-chat markers.
    if (normalizedMsg && !data.event_name) {
        return 0;
    }

    return null;
}

/**
 * Construct a sanitized Error instance for a rejected chat WebSocket frame.
 * Never surfaces raw internal `data.error` strings to end users.
 *
 * @param {object} data
 * @param {{ quotaMessage: string, fallbackMessage?: string }} options
 * @returns {Error}
 */
export function buildChatWsError(
    data,
    { quotaMessage, fallbackMessage = "Unexpected server error" } = {}
) {
    const code = typeof data?.code === "string" ? data.code.trim() : "";
    if (code === "TRIAL_QUOTA_EXHAUSTED") {
        const err = new Error(quotaMessage || fallbackMessage);
        err.code = "TRIAL_QUOTA_EXHAUSTED";
        return err;
    }
    const cleanMessage =
        typeof data?.message === "string" && data.message.trim()
            ? data.message.trim()
            : fallbackMessage;
    const err = new Error(cleanMessage);
    if (code) {
        err.code = code;
    }
    return err;
}
