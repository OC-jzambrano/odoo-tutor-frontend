/** @odoo-module **/

const SUPPORTED_TUTOR_LANGS = new Set(["en", "es"]);

/**
 * Normalize an Odoo locale or language tag (e.g. "es_MX", "es_CO", "es-ES", "en_US")
 * to a canonical two-letter tutor language ("es" or "en"), or null when absent/invalid.
 */
export function normalizeTutorLang(rawLang) {
    if (typeof rawLang !== "string") {
        return null;
    }
    const clean = rawLang.trim().toLowerCase().replace(/-/g, "_");
    if (!clean) {
        return null;
    }
    const primary = clean.split("_")[0];
    if (SUPPORTED_TUTOR_LANGS.has(primary)) {
        return primary;
    }
    return "en";
}

/**
 * Resolve the active Odoo user's tutor language from server config, Odoo session info,
 * or document language, returning "es" for any Spanish locale (es_ES, es_MX, es_CO, etc.).
 */
export function detectOdooUserLang({
    wsConfig = null,
    doc = typeof globalThis !== "undefined" ? globalThis.document ?? null : null,
    win = typeof globalThis !== "undefined" ? globalThis.window ?? null : null,
    fallback = "en",
} = {}) {
    const candidates = [
        wsConfig?.userLang,
        wsConfig?.user_lang,
        wsConfig?.odooLang,
        wsConfig?.odoo_lang,
        win?.odoo?.session_info?.user_context?.lang,
        doc?.documentElement?.lang,
    ];
    for (const candidate of candidates) {
        const normalized = normalizeTutorLang(candidate);
        if (normalized) {
            return normalized;
        }
    }
    return fallback;
}
