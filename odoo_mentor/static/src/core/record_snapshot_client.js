/**
 * Client-side helper for read-only open-record snapshots used in ad-hoc chat support.
 */

export const ADHOC_RECORD_ALLOWED_MODELS = new Set([
    "sale.order",
    "purchase.order",
    "account.move",
    "stock.picking",
    "stock.scrap",
    "stock.warehouse.orderpoint",
    "crm.lead",
    "project.project",
    "project.task",
    "product.template",
    "product.product",
    "res.partner",
]);

function normalizePositiveInt(raw) {
    if (typeof raw === "boolean" || raw === null || raw === undefined || raw === "") {
        return null;
    }
    const num = Number(raw);
    if (!Number.isInteger(num) || num <= 0) {
        return null;
    }
    return num;
}

export function isAdhocRecordModelAllowed(model) {
    const clean = String(model || "").trim().toLowerCase();
    return Boolean(clean && ADHOC_RECORD_ALLOWED_MODELS.has(clean));
}

/**
 * Extract the active open form record `{ model, resId }` from Odoo sidebar context or URL.
 */
export function extractOpenRecordRef(context = null, locationHref = "") {
    const ctx = context && typeof context === "object" ? context : {};
    let model = String(ctx.model || ctx.resModel || "").trim().toLowerCase();
    let resId = normalizePositiveInt(ctx.resId ?? ctx.res_id);
    const viewType = String(ctx.viewType || ctx.view_type || "").trim().toLowerCase();

    if (locationHref && typeof locationHref === "string") {
        // Legacy hash URL: #id=42&model=sale.order&view_type=form
        const hashPart = locationHref.includes("#") ? locationHref.split("#")[1] : "";
        if (hashPart) {
            const params = new URLSearchParams(hashPart);
            if (!model) {
                model = String(params.get("model") || "").trim().toLowerCase();
            }
            if (!resId) {
                resId = normalizePositiveInt(params.get("id") || params.get("res_id"));
            }
        }
        // Odoo 19/20 clean path URL: /odoo/.../42 (trailing numeric segment)
        if (!resId) {
            const pathOnly = locationHref.split("#")[0].split("?")[0];
            const m = pathOnly.match(/\/(\d+)\/?$/);
            if (m) {
                resId = normalizePositiveInt(m[1]);
            }
        }
    }

    if (!model || !resId) {
        return null;
    }
    if (viewType && viewType !== "form") {
        return null;
    }
    if (!isAdhocRecordModelAllowed(model)) {
        return null;
    }
    return { model, resId };
}

/**
 * Create a cached, fail-open fetcher for `/ai_chat/record_snapshot`.
 */
export function createRecordSnapshotFetcher({ rpcFn, ttlMs = 5000, now = () => Date.now() } = {}) {
    let lastKey = null;
    let lastTs = 0;
    let lastSnapshot = null;

    return {
        async fetch(model, resId) {
            if (typeof rpcFn !== "function") return null;
            const cleanModel = String(model || "").trim().toLowerCase();
            const cleanId = normalizePositiveInt(resId);
            if (!isAdhocRecordModelAllowed(cleanModel) || !cleanId) {
                return null;
            }
            const key = `${cleanModel}:${cleanId}`;
            const currentTs = now();
            if (lastKey === key && lastSnapshot && currentTs - lastTs < ttlMs) {
                return lastSnapshot;
            }
            try {
                const res = await rpcFn("/ai_chat/record_snapshot", {
                    model: cleanModel,
                    res_id: cleanId,
                    include_lines: true,
                    include_chatter: true,
                });
                if (!res || res.ok !== true) {
                    return null;
                }
                lastKey = key;
                lastTs = currentTs;
                lastSnapshot = res;
                return res;
            } catch {
                return null;
            }
        },
        clear() {
            lastKey = null;
            lastTs = 0;
            lastSnapshot = null;
        },
    };
}
