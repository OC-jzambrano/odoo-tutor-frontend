/** @odoo-module **/

export const ODOO_APPS_ACTION = "base.open_module_tree";

const UPPERCASE_MODULE_TOKENS = new Set(["crm", "hr", "mrp", "pos", "erp", "bi", "edi", "sms", "voip"]);
const TECHNICAL_NAME_RE = /^[a-z][a-z0-9_]{0,63}$/;

function cleanText(value, maxLen = 120) {
    if (value === null || value === undefined) {
        return "";
    }
    return String(value).replace(/\s+/g, " ").trim().slice(0, maxLen);
}

export function normalizeTechnicalModuleName(value) {
    const clean = cleanText(value, 64).toLowerCase();
    return TECHNICAL_NAME_RE.test(clean) ? clean : "";
}

export function humanizeModuleName(technicalName) {
    const clean = normalizeTechnicalModuleName(technicalName);
    if (!clean) {
        return "";
    }
    return clean
        .split("_")
        .filter(Boolean)
        .map((token) =>
            UPPERCASE_MODULE_TOKENS.has(token)
                ? token.toUpperCase()
                : token.charAt(0).toUpperCase() + token.slice(1)
        )
        .join(" ");
}

function normalizeMissingModuleEntry(raw) {
    if (typeof raw === "string") {
        const technicalName = normalizeTechnicalModuleName(raw);
        if (!technicalName) {
            return null;
        }
        return {
            technicalName,
            displayName: humanizeModuleName(technicalName),
            actionLabel: null,
        };
    }

    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
        return null;
    }

    const technicalCandidate =
        raw.technical_name ?? raw.technicalName ?? raw.module ?? raw.addon ?? raw.name ?? "";
    const technicalName = normalizeTechnicalModuleName(technicalCandidate);

    const hasDistinctTechnicalField = Boolean(
        raw.technical_name ?? raw.technicalName ?? raw.module ?? raw.addon
    );
    const displayCandidate =
        raw.display_name ??
        raw.displayName ??
        raw.label ??
        raw.title ??
        (hasDistinctTechnicalField ? raw.name : "") ??
        "";
    const displayName = cleanText(displayCandidate, 80) || humanizeModuleName(technicalName);

    if (!technicalName && !displayName) {
        return null;
    }

    const actionLabel = cleanText(raw.action_label ?? raw.actionLabel ?? raw.cta_label ?? "", 60) || null;

    return {
        technicalName,
        displayName,
        actionLabel,
    };
}

export function extractMissingModule(payload) {
    if (!payload || typeof payload !== "object") {
        return null;
    }

    const candidates = [
        payload.missing_module,
        payload.raw?.missing_module,
        payload.result?.missing_module,
        payload.data?.missing_module,
    ];

    for (const candidate of candidates) {
        const normalized = normalizeMissingModuleEntry(candidate);
        if (normalized) {
            return normalized;
        }
    }

    return null;
}

export function buildOpenAppsActionOptions(missingModule = null) {
    const technicalName = normalizeTechnicalModuleName(
        typeof missingModule === "string" ? missingModule : missingModule?.technicalName
    );
    if (!technicalName) {
        return {};
    }
    return {
        additionalContext: {
            search_default_app: 0,
            search_default_name: technicalName,
        },
    };
}

export function openAppsForModule(actionService, missingModule = null) {
    if (!actionService || typeof actionService.doAction !== "function") {
        return Promise.resolve(false);
    }
    return actionService.doAction(
        ODOO_APPS_ACTION,
        buildOpenAppsActionOptions(missingModule)
    );
}
