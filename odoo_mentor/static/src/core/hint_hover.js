/** @odoo-module **/

export const OPEN_TUTOR_HINT_EVENT = "ai:open_tutor_hint";
export const DEFAULT_HINT_BADGE_AUTO_HIDE_MS = 30000;

export function resolveHintBadgeAutoHideMs(
    value,
    fallbackMs = DEFAULT_HINT_BADGE_AUTO_HIDE_MS,
) {
    const parsed = Number(value);
    if (Number.isFinite(parsed) && parsed > 0) {
        return Math.round(parsed);
    }
    return fallbackMs;
}

export function cleanHintPreviewText(text) {
    return (text || "")
        .toString()
        .replace(/\*\*/g, "")
        .replace(/`/g, "")
        .replace(/\n+/g, " ")
        .replace(/\s+/g, " ")
        .trim();
}

export function extractTutorHintPayload(msg) {
    if (!msg || typeof msg !== "object") {
        return null;
    }

    const rawText =
        msg.message ||
        msg.response ||
        msg.content ||
        msg.text ||
        "";
    const text = cleanHintPreviewText(rawText);

    const target =
        (msg.target && typeof msg.target === "object" ? msg.target : null) ||
        (msg.target_hint && typeof msg.target_hint === "object" ? msg.target_hint : null) ||
        null;

    return {
        text,
        timestamp: msg.timestamp || msg.created_at || null,
        target,
    };
}

export function resolveHintCardPlacement({
    dragX = 0,
    launcherWidth = 96,
    viewportWidth = 1280,
    cardWidth = 224,
    gap = 12,
    edgeMargin = 16,
} = {}) {
    const safeViewportWidth = Number.isFinite(viewportWidth) ? viewportWidth : 1280;
    const safeDragX = Number.isFinite(dragX) ? dragX : 0;
    const rightSpace = safeViewportWidth - (safeDragX + launcherWidth) - edgeMargin;

    if (rightSpace >= cardWidth + gap) {
        return "right";
    }
    return "shift-left";
}
