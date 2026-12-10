/** @odoo-module **/

export const TUTOR_SETTINGS_ACTION = "base.res_config_setting_act_window";
export const TUTOR_PLANS_URL = "https://odoo-tutor.odoo.com/pricing";
export const TRIAL_QUOTA_EXHAUSTED_MESSAGE =
    "Your trial quota has finished. Get a subscription to continue.";

export function resolveTutorPlansUrl(url, fallback = TUTOR_PLANS_URL) {
    const raw = typeof url === "string" ? url.trim() : "";
    if (!raw) {
        return fallback;
    }
    try {
        const parsed = new URL(raw);
        if (parsed.protocol === "https:" || parsed.protocol === "http:") {
            return raw;
        }
    } catch {
        // Fall back to default URL on malformed input.
    }
    return fallback;
}

export function openTutorSettings(actionService) {
    return actionService.doAction(TUTOR_SETTINGS_ACTION);
}

export function openTutorPlans(win = globalThis.window, url = undefined) {
    const targetUrl = resolveTutorPlansUrl(url ?? win?.aiWs?.plansUrl);
    return win?.open?.(targetUrl, "_blank", "noopener,noreferrer") ?? null;
}
