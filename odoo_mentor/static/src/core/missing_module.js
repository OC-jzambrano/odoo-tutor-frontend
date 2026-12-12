/** @odoo-module **/

export const ODOO_APPS_ACTION = "base.open_module_tree";

const UPPERCASE_MODULE_TOKENS = new Set(["crm", "hr", "mrp", "pos", "erp", "bi", "edi", "sms", "voip"]);
const TECHNICAL_NAME_RE = /^[a-z][a-z0-9_]{0,63}$/;

const APP_DISPLAY_NAME_TO_TECHNICAL = {
    accounting: "account",
    ausencias: "hr_holidays",
    barcode: "stock_barcode",
    calendar: "calendar",
    calendario: "calendar",
    calidad: "quality_control",
    "codigo de barras": "stock_barcode",
    "comercio electronico": "website_sale",
    compras: "purchase",
    contactos: "contacts",
    contacts: "contacts",
    contabilidad: "account",
    conversaciones: "mail",
    crm: "crm",
    discuss: "mail",
    documentos: "documents",
    documents: "documents",
    "e-commerce": "website_sale",
    ecommerce: "website_sale",
    "email marketing": "mass_mailing",
    empleados: "hr",
    employees: "hr",
    eventos: "event",
    events: "event",
    expenses: "hr_expense",
    fabricacion: "mrp",
    facturacion: "account",
    "field service": "industry_fsm",
    firmas: "sign",
    fleet: "fleet",
    flota: "fleet",
    gastos: "hr_expense",
    helpdesk: "helpdesk",
    hr: "hr",
    inventario: "stock",
    inventory: "stock",
    invoicing: "account",
    maintenance: "maintenance",
    mantenimiento: "maintenance",
    manufacturing: "mrp",
    "mesa de ayuda": "helpdesk",
    "partes de horas": "hr_timesheet",
    planificacion: "planning",
    planning: "planning",
    "point of sale": "point_of_sale",
    pos: "point_of_sale",
    project: "project",
    proyecto: "project",
    "punto de venta": "point_of_sale",
    purchase: "purchase",
    quality: "quality_control",
    reparaciones: "repair",
    repairs: "repair",
    sales: "sale_management",
    sign: "sign",
    "sitio web": "website",
    subscriptions: "sale_subscription",
    suscripciones: "sale_subscription",
    "time off": "hr_holidays",
    timesheets: "hr_timesheet",
    ventas: "sale_management",
    website: "website",
};

const MISSING_APP_TEXT_PATTERNS = [
    /(?:but\s+)?the\s+\*{0,2}([A-Za-z][A-Za-z0-9 &/-]{1,40}?)\*{0,2}\s+app(?:\s*\(`?([a-z][a-z0-9_]{0,63})`?\))?\s+is\s+not\s+installed\b[\s\S]{0,180}?\bApps\b/i,
    /requires\s+the\s+\*{0,2}([A-Za-z][A-Za-z0-9 &/-]{1,40}?)\*{0,2}\s+app(?:\s*\(`?([a-z][a-z0-9_]{0,63})`?\))?[\s\S]{0,140}?\bnot\s+installed\b/i,
    /(?:la\s+app|la\s+aplicaci[oó]n|el\s+m[oó]dulo)\s+(?:de\s+)?\*{0,2}([A-Za-zÁÉÍÓÚÜÑáéíóúüñ][A-Za-zÁÉÍÓÚÜÑáéíóúüñ0-9 &/-]{1,40}?)\*{0,2}(?:\s*\(`?([a-z][a-z0-9_]{0,63})`?\))?\s+(?:a[uú]n\s+)?no\s+est[aá]\s+instalad[oa]\b/i,
];

function cleanText(value, maxLen = 120) {
    if (value === null || value === undefined) {
        return "";
    }
    return String(value).replace(/\s+/g, " ").trim().slice(0, maxLen);
}

function normalizeLookupKey(value) {
    return cleanText(value, 80)
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase();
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

export function inferMissingModuleFromText(text) {
    const raw = cleanText(text, 800);
    if (!raw) {
        return null;
    }

    for (const pattern of MISSING_APP_TEXT_PATTERNS) {
        const match = raw.match(pattern);
        if (!match) {
            continue;
        }
        const displayName = cleanText(match[1], 80).replace(/^[`'"]+|[`'"]+$/g, "");
        const explicitTechnical = normalizeTechnicalModuleName(match[2] || "");
        const mappedTechnical = APP_DISPLAY_NAME_TO_TECHNICAL[normalizeLookupKey(displayName)] || "";
        const technicalName = explicitTechnical || mappedTechnical;
        if (displayName || technicalName) {
            return {
                technicalName,
                displayName: displayName || humanizeModuleName(technicalName),
                actionLabel: null,
            };
        }
    }

    return null;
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

    const textCandidates = [
        payload.response,
        payload.raw?.response,
        payload.result?.response,
        payload.data?.response,
        payload.message,
    ];
    for (const text of textCandidates) {
        if (typeof text === "string" && text.trim()) {
            const inferred = inferMissingModuleFromText(text);
            if (inferred) {
                return inferred;
            }
        }
    }

    return null;
}

export function buildOpenAppsActionOptions(missingModule = null) {
    const technicalName = normalizeTechnicalModuleName(
        typeof missingModule === "string" ? missingModule : missingModule?.technicalName
    );
    if (technicalName) {
        return {
            additionalContext: {
                search_default_app: 0,
                search_default_name: technicalName,
            },
        };
    }
    const displayName =
        missingModule && typeof missingModule === "object"
            ? cleanText(missingModule.displayName, 80)
            : "";
    if (displayName) {
        return {
            additionalContext: {
                search_default_name: displayName,
            },
        };
    }
    return {};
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
