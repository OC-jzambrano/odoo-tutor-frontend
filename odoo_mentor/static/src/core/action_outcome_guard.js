/* eslint-disable */
/** @odoo-module **/

const IGNORED_RPC_PREFIXES = [
    "/ai_chat/",
    "/odoo_mentor/",
    "/longpolling/",
    "/websocket/",
    "/bus/",
    "/mail/",
];

const READ_ONLY_CALL_KW_METHODS = new Set([
    "search",
    "search_read",
    "web_search_read",
    "read",
    "web_read",
    "read_group",
    "web_read_group",
    "formatted_read_group",
    "name_search",
    "onchange",
    "get_views",
    "fields_get",
    "default_get",
    "search_count",
    "has_access",
    "has_group",
    "systray_get_activities",
]);

const ACTION_RPC_URL_PATTERNS = [
    /\/web\/action\/load\b(?!_breadcrumbs)/,
    /\/web\/action\/run\b/,
    /\/web\/dataset\/call_button\b/,
    /\/web\/dataset\/call_kw\/[^/]+\/(web_save|web_save_multi|write|create|unlink|copy|execute|toggle_active|action_[a-z0-9_]+|button_[a-z0-9_]+)\b/i,
];

const ERROR_DIALOG_SELECTOR =
    ".o_error_dialog, .o_warning_dialog, .modal-dialog .o_dialog_warning";
const ERROR_NOTIFICATION_SELECTOR = [
    ".o_notification .o_notification_bar.bg-danger",
    ".o_notification .o_notification_bar.bg-warning",
    ".o_notification.border-danger",
    ".o_notification.bg-danger",
    ".o_notification.border-warning",
    ".o_notification.bg-warning",
].join(", ");
const INVALID_FIELD_SELECTOR = ".o_field_invalid, .o_invalid_field, :invalid";

const DROPDOWN_TOGGLE_SELECTOR =
    "button.dropdown-toggle, .o_dropdown_toggler_btn, [aria-haspopup='menu']";
const NAV_MENU_ITEM_SELECTOR =
    "[data-menu-xmlid], a[href], .o_app, .o_menuitem, .o_nav_entry, .o_navbar, .o_home_menu";
const ACTION_ITEM_SELECTOR =
    ".o-dropdown--menu .o-dropdown-item, .o-dropdown--menu .dropdown-item, .dropdown-menu .dropdown-item, .o_cp_action_menus .dropdown-item";
const ACTION_BUTTON_SELECTOR = [
    ".o_statusbar_buttons button",
    ".o_form_button_save",
    ".o_list_button_save",
    "button[name]",
    ".o_dialog .modal-footer button.btn-primary",
    ".o_dialog .modal-footer button.btn-danger",
].join(", ");
const SAVE_BUTTON_SELECTOR =
    ".o_form_button_save, .o_list_button_save, button[name='save']";
const INVALID_SCOPE_SELECTOR = ".o_dialog, .o_form_view, .o_list_view";

export function isReadOnlyCallKwUrl(url) {
    if (typeof url !== "string" || !url) return false;
    const match = url.match(/\/web\/dataset\/call_kw\/[^/]+\/([a-z0-9_]+)\b/i);
    if (!match) return false;
    return READ_ONLY_CALL_KW_METHODS.has(match[1].toLowerCase());
}

export function isTrackedActionRpcUrl(url) {
    if (typeof url !== "string" || !url) return false;
    if (IGNORED_RPC_PREFIXES.some((prefix) => url.startsWith(prefix))) {
        return false;
    }
    return ACTION_RPC_URL_PATTERNS.some((pattern) => pattern.test(url));
}

export function isAbortedRpcError(error) {
    if (!error) return false;
    return (
        error?.constructor?.name === "ConnectionAbortedError" ||
        error?.name === "ConnectionAbortedError" ||
        error?.message === "XmlHttpRequestError abort"
    );
}

export function isRpcErrorOutcome(detail) {
    if (!detail || typeof detail !== "object") return false;
    if (detail.error) {
        if (isAbortedRpcError(detail.error)) return false;
        return true;
    }
    const result = detail.result;
    if (
        result &&
        typeof result === "object" &&
        result.type === "ir.actions.client" &&
        result.tag === "display_notification"
    ) {
        const notifType = String(result.params?.type || "").toLowerCase();
        if (notifType === "danger" || notifType === "warning") {
            return true;
        }
    }
    return false;
}

export function shouldGuardClickEvent(normalized, targetEl) {
    if (!normalized || !targetEl || typeof targetEl.closest !== "function") return false;
    if (targetEl.closest(DROPDOWN_TOGGLE_SELECTOR)) return false;

    if (normalized.type === "button_clicked") {
        return Boolean(
            targetEl.closest(ACTION_ITEM_SELECTOR) ||
                targetEl.closest(ACTION_BUTTON_SELECTOR)
        );
    }
    if (normalized.type === "menu_clicked") {
        // Odoo ActionMenus DropdownItem renders role="menuitem", which normalizes
        // to menu_clicked. Guard it unless it is a navigation/navbar menu item.
        return Boolean(
            targetEl.closest(ACTION_ITEM_SELECTOR) &&
                !targetEl.closest(NAV_MENU_ITEM_SELECTOR)
        );
    }
    return false;
}

function resolveInvalidFieldRoot(doc, targetEl) {
    if (targetEl && typeof targetEl.closest === "function") {
        const scoped = targetEl.closest(INVALID_SCOPE_SELECTOR);
        if (scoped && typeof scoped.querySelectorAll === "function") {
            return scoped;
        }
    }
    return doc;
}

function captureDomErrorSnapshot(doc, invalidRoot, checkInvalidFields) {
    const dialogs =
        doc && typeof doc.querySelectorAll === "function"
            ? doc.querySelectorAll(ERROR_DIALOG_SELECTOR).length
            : 0;
    const notifications =
        doc && typeof doc.querySelectorAll === "function"
            ? doc.querySelectorAll(ERROR_NOTIFICATION_SELECTOR).length
            : 0;
    const invalidFields =
        checkInvalidFields && invalidRoot && typeof invalidRoot.querySelectorAll === "function"
            ? invalidRoot.querySelectorAll(INVALID_FIELD_SELECTOR).length
            : 0;
    return { dialogs, notifications, invalidFields };
}

function hasDomErrorBlockingEmit(entry, after) {
    if (after.dialogs > entry.domBefore.dialogs) return true;
    if (after.notifications > entry.domBefore.notifications) return true;
    if (after.invalidFields > entry.domBefore.invalidFields) return true;
    // Repeated Save clicks on an already-invalid form fire no RPC; block if invalid fields remain.
    if (entry.isSaveClick && !entry.hadTrackedRpc && after.invalidFields > 0) {
        return true;
    }
    return false;
}

/**
 * Defers emitting click events for server-mutating Odoo actions until the
 * triggered RPC chain (or client validation) settles without error. Prevents
 * false-positive step completions when Odoo rejects an action with a UserError,
 * ValidationError, AccessError, or danger/warning notification (e.g. Merge RFQs
 * failing because selected orders belong to different vendors).
 */
export function createActionOutcomeGuard({
    rpcBus = null,
    doc = typeof document !== "undefined" ? document : null,
    captureWindowMs = 120,
    rpcTimeoutMs = 8000,
    postRpcSettleMs = 60,
    now = () => Date.now(),
    setTimeoutFn = setTimeout,
    clearTimeoutFn = clearTimeout,
    onSuppressed = null,
} = {}) {
    const pendingClicks = [];
    let destroyed = false;

    const removeEntry = (entry) => {
        const idx = pendingClicks.indexOf(entry);
        if (idx !== -1) pendingClicks.splice(idx, 1);
    };

    const cleanupEntry = (entry) => {
        if (entry.shortTimer) {
            clearTimeoutFn(entry.shortTimer);
            entry.shortTimer = null;
        }
        if (entry.maxTimer) {
            clearTimeoutFn(entry.maxTimer);
            entry.maxTimer = null;
        }
        if (entry.settleTimer) {
            clearTimeoutFn(entry.settleTimer);
            entry.settleTimer = null;
        }
        removeEntry(entry);
    };

    const suppressEntry = (entry, reason, errorMessage = null) => {
        if (entry.settled) return;
        entry.settled = true;
        cleanupEntry(entry);
        if (typeof onSuppressed === "function") {
            try {
                onSuppressed({
                    normalized: entry.normalized,
                    reason,
                    errorMessage,
                });
            } catch {}
        }
    };

    const emitEntry = (entry) => {
        if (entry.settled) return;
        const after = captureDomErrorSnapshot(doc, entry.invalidRoot, entry.checkInvalidFields);
        if (hasDomErrorBlockingEmit(entry, after)) {
            suppressEntry(entry, "dom_error_detected");
            return;
        }
        entry.settled = true;
        cleanupEntry(entry);
        try {
            entry.emit();
        } catch {}
    };

    const findMostRecentEligibleEntry = (ts, tracked) => {
        for (let i = pendingClicks.length - 1; i >= 0; i -= 1) {
            const entry = pendingClicks[i];
            if (entry.settled) continue;
            const withinCapture = ts <= entry.captureUntil;
            const chainingFollowUp =
                tracked && (entry.trackedRpcIds.size > 0 || entry.settleTimer !== null);
            if (withinCapture || chainingFollowUp) {
                return entry;
            }
        }
        return null;
    };

    const onRpcRequest = (ev) => {
        if (destroyed || !pendingClicks.length) return;
        const detail = ev?.detail || {};
        if (detail.settings?.silent) return;
        const url = detail.url || "";
        const rpcId = detail.data?.id;
        if (rpcId === undefined || rpcId === null) return;
        if (IGNORED_RPC_PREFIXES.some((prefix) => url.startsWith(prefix))) return;

        const tracked = isTrackedActionRpcUrl(url);
        if (!tracked && isReadOnlyCallKwUrl(url)) return;

        const ts = now();
        const entry = findMostRecentEligibleEntry(ts, tracked);
        if (!entry) return;

        entry.anyRpcIds.add(rpcId);
        if (tracked) {
            entry.hadTrackedRpc = true;
            entry.trackedRpcIds.add(rpcId);
            if (entry.shortTimer) {
                clearTimeoutFn(entry.shortTimer);
                entry.shortTimer = null;
            }
            if (entry.settleTimer) {
                clearTimeoutFn(entry.settleTimer);
                entry.settleTimer = null;
            }
            if (!entry.maxTimer) {
                entry.maxTimer = setTimeoutFn(() => {
                    entry.maxTimer = null;
                    emitEntry(entry);
                }, rpcTimeoutMs);
            }
        }
    };

    const onRpcResponse = (ev) => {
        if (destroyed || !pendingClicks.length) return;
        const detail = ev?.detail || {};
        const rpcId = detail.data?.id;
        if (rpcId === undefined || rpcId === null) return;

        const isError = isRpcErrorOutcome(detail);
        const errorMessage =
            detail.error?.data?.message ||
            detail.error?.message ||
            detail.result?.params?.message ||
            null;

        for (const entry of pendingClicks.slice()) {
            if (entry.settled) continue;
            const inTracked = entry.trackedRpcIds.has(rpcId);
            const inAny = entry.anyRpcIds.has(rpcId);
            if (!inTracked && !inAny) continue;

            entry.anyRpcIds.delete(rpcId);

            if (isError) {
                suppressEntry(entry, "rpc_error", errorMessage);
                continue;
            }

            if (inTracked) {
                entry.trackedRpcIds.delete(rpcId);
                if (entry.trackedRpcIds.size === 0) {
                    if (entry.maxTimer) {
                        clearTimeoutFn(entry.maxTimer);
                        entry.maxTimer = null;
                    }
                    if (entry.settleTimer) {
                        clearTimeoutFn(entry.settleTimer);
                        entry.settleTimer = null;
                    }
                    entry.settleTimer = setTimeoutFn(() => {
                        entry.settleTimer = null;
                        if (entry.trackedRpcIds.size === 0) {
                            emitEntry(entry);
                        }
                    }, postRpcSettleMs);
                }
            }
        }
    };

    if (rpcBus && typeof rpcBus.addEventListener === "function") {
        rpcBus.addEventListener("RPC:REQUEST", onRpcRequest);
        rpcBus.addEventListener("RPC:RESPONSE", onRpcResponse);
    }

    return {
        handleClick({ normalized, targetEl, emit }) {
            if (destroyed || !shouldGuardClickEvent(normalized, targetEl)) {
                emit();
                return false;
            }
            const isSaveClick = Boolean(targetEl?.closest?.(SAVE_BUTTON_SELECTOR));
            const checkInvalidFields =
                isSaveClick || Boolean(targetEl?.closest?.(".o_form_view, .o_list_view"));
            const invalidRoot = resolveInvalidFieldRoot(doc, targetEl);
            const entry = {
                normalized,
                emit,
                isSaveClick,
                checkInvalidFields,
                invalidRoot,
                domBefore: captureDomErrorSnapshot(doc, invalidRoot, checkInvalidFields),
                captureUntil: now() + captureWindowMs,
                hadTrackedRpc: false,
                trackedRpcIds: new Set(),
                anyRpcIds: new Set(),
                shortTimer: null,
                maxTimer: null,
                settleTimer: null,
                settled: false,
            };
            pendingClicks.push(entry);
            entry.shortTimer = setTimeoutFn(() => {
                entry.shortTimer = null;
                if (entry.trackedRpcIds.size === 0 && !entry.settleTimer) {
                    emitEntry(entry);
                }
            }, captureWindowMs);
            return true;
        },

        destroy() {
            destroyed = true;
            for (const entry of pendingClicks.slice()) {
                cleanupEntry(entry);
            }
            if (rpcBus && typeof rpcBus.removeEventListener === "function") {
                rpcBus.removeEventListener("RPC:REQUEST", onRpcRequest);
                rpcBus.removeEventListener("RPC:RESPONSE", onRpcResponse);
            }
        },
    };
}
