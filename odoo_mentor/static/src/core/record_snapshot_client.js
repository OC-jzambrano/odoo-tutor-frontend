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
    if (!Number.isInteger(num) || num <= 0 || num > 2147483647) {
        return null;
    }
    return num;
}

export function isAdhocRecordModelAllowed(model) {
    const clean = String(model || "").trim().toLowerCase();
    return Boolean(clean && ADHOC_RECORD_ALLOWED_MODELS.has(clean));
}

function parseUrlRecordHints(locationHref) {
    if (!locationHref || typeof locationHref !== "string") {
        return { model: "", resId: null, viewType: "", isNew: false };
    }
    const pathOnly = locationHref.split("#")[0].split("?")[0];
    if (/\/new\/?$/i.test(pathOnly)) {
        return { model: "", resId: null, viewType: "form", isNew: true };
    }
    let model = "";
    let resId = null;
    let viewType = "";
    const hashPart = locationHref.includes("#") ? locationHref.split("#")[1] : "";
    if (hashPart) {
        const params = new URLSearchParams(hashPart);
        model = String(params.get("model") || "").trim().toLowerCase();
        resId = normalizePositiveInt(params.get("id") || params.get("res_id"));
        viewType = String(params.get("view_type") || "").trim().toLowerCase();
    }
    if (!resId) {
        const m = pathOnly.match(/\/(\d+)\/?$/);
        if (m) {
            resId = normalizePositiveInt(m[1]);
        }
    }
    return { model, resId, viewType, isNew: false };
}

/**
 * Extract the active open form record `{ model, resId }` from Odoo sidebar context or URL.
 * Prefers live URL resId over stale context resId (e.g. Form pager navigation) and ignores `/new`.
 */
export function extractOpenRecordRef(context = null, locationHref = "") {
    const urlHints = parseUrlRecordHints(locationHref);
    if (urlHints.isNew) {
        return null;
    }
    if (urlHints.viewType && urlHints.viewType !== "form") {
        return null;
    }
    const ctx = context && typeof context === "object" ? context : {};
    const ctxViewType = String(ctx.viewType || ctx.view_type || "").trim().toLowerCase();
    // Note: Odoo 19/20 form views with inline One2Many tables (e.g. sale.order order_line)
    // contain `.o_list_renderer`, which causes DOM-based view detection to report "list".
    // When the live URL explicitly points to a record path (/odoo/.../<id>), trust it as a form.
    if (!urlHints.resId && ctxViewType && ctxViewType !== "form") {
        return null;
    }
    const model = String(ctx.model || ctx.resModel || urlHints.model || "").trim().toLowerCase();
    const resId = urlHints.resId ?? normalizePositiveInt(ctx.resId ?? ctx.res_id);
    if (!model || !resId || !isAdhocRecordModelAllowed(model)) {
        return null;
    }
    return { model, resId };
}

/**
 * Create a cached, timeout-bounded, fail-open fetcher for `/ai_chat/record_snapshot`.
 */
export function createRecordSnapshotFetcher({
    rpcFn,
    ttlMs = 5000,
    timeoutMs = 2500,
    now = () => Date.now(),
    getScopeKey = () => "",
    onServerDisabled = null,
} = {}) {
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
            const scope = String(getScopeKey?.() || "");
            const key = `${scope}|${cleanModel}:${cleanId}`;
            const currentTs = now();
            if (lastKey === key && lastSnapshot && currentTs - lastTs < ttlMs) {
                return lastSnapshot;
            }
            let timerId = null;
            try {
                const rpcPromise = rpcFn("/ai_chat/record_snapshot", {
                    model: cleanModel,
                    res_id: cleanId,
                    include_lines: true,
                    include_chatter: true,
                });
                const res = await Promise.race([
                    rpcPromise,
                    new Promise((resolve) => {
                        timerId = globalThis.setTimeout(() => resolve(null), timeoutMs);
                    }),
                ]);
                if (!res || res.ok !== true) {
                    if (res?.reason === "disabled" && typeof onServerDisabled === "function") {
                        onServerDisabled();
                    }
                    return null;
                }
                lastKey = key;
                lastTs = currentTs;
                lastSnapshot = res;
                return res;
            } catch {
                return null;
            } finally {
                if (timerId !== null) {
                    globalThis.clearTimeout(timerId);
                }
            }
        },
        clear() {
            lastKey = null;
            lastTs = 0;
            lastSnapshot = null;
        },
    };
}
