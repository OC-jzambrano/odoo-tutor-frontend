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

const ACTION_RPC_URL_PATTERNS = [
    /\/web\/action\/run\b/,
    /\/web\/dataset\/call_button\b/,
    /\/web\/dataset\/call_kw\/[^/]+\/(web_save|write|create|unlink|action_[a-z0-9_]+|button_[a-z0-9_]+)\b/i,
];

const ERROR_DIALOG_SELECTOR =
    ".o_error_dialog, .o_warning_dialog, .modal-dialog .o_dialog_warning";
const ERROR_NOTIFICATION_SELECTOR =
    ".o_notification.border-danger, .o_notification.bg-danger, .o_notification.border-warning, .o_notification.bg-warning";
const INVALID_FIELD_SELECTOR =
    ".o_form_view .o_field_invalid, .o_form_view .o_invalid_field";

const DROPDOWN_TOGGLE_SELECTOR =
    "button.dropdown-toggle, .o_dropdown_toggler_btn, [aria-haspopup='menu']";
const ACTION_ITEM_SELECTOR =
    ".o-dropdown--menu .o-dropdown-item, .o-dropdown--menu .dropdown-item, .dropdown-menu .dropdown-item, .o_cp_action_menus .dropdown-item";
const ACTION_BUTTON_SELECTOR =
    ".o_statusbar_buttons button, .o_form_button_save, .o_list_button_save, button[type='object'], button[type='action'], button[name]";

export function isTrackedActionRpcUrl(url) {
    if (typeof url !== "string" || !url) return false;
    if (IGNORED_RPC_PREFIXES.some((prefix) => url.startsWith(prefix))) {
        return false;
    }
    return ACTION_RPC_URL_PATTERNS.some((pattern) => pattern.test(url));
}

export function isRpcErrorOutcome(detail) {
    if (!detail || typeof detail !== "object") return false;
    if (detail.error) return true;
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
    if (!normalized || normalized.type !== "button_clicked") return false;
    if (!targetEl || typeof targetEl.closest !== "function") return false;
    if (targetEl.closest(DROPDOWN_TOGGLE_SELECTOR)) return false;
    if (targetEl.closest(ACTION_ITEM_SELECTOR)) return true;
    if (targetEl.closest(ACTION_BUTTON_SELECTOR)) return true;
    return false;
}

function captureDomErrorSnapshot(doc, checkInvalidFields) {
    if (!doc || typeof doc.querySelectorAll !== "function") {
        return { dialogs: 0, notifications: 0, invalidFields: 0 };
    }
    return {
        dialogs: doc.querySelectorAll(ERROR_DIALOG_SELECTOR).length,
        notifications: doc.querySelectorAll(ERROR_NOTIFICATION_SELECTOR).length,
        invalidFields: checkInvalidFields
            ? doc.querySelectorAll(INVALID_FIELD_SELECTOR).length
            : 0,
    };
}

function hasNewDomError(before, after) {
    return (
        after.dialogs > before.dialogs ||
        after.notifications > before.notifications ||
        after.invalidFields > before.invalidFields
    );
}

/**
 * Defers emitting `button_clicked` events for server-mutating Odoo actions until
 * the triggered RPC (or client validation) settles without error. Prevents false
 * positive step completions when Odoo rejects an action with a UserError,
 * ValidationError, AccessError, or danger/warning notification (e.g. Merge RFQs
 * failing because selected orders belong to different vendors).
 */
export function createActionOutcomeGuard({
    rpcBus = null,
    doc = typeof document !== "undefined" ? document : null,
    captureWindowMs = 120,
    rpcTimeoutMs = 3000,
    postRpcSettleMs = 30,
    now = () => Date.now(),
    setTimeoutFn = setTimeout,
    clearTimeoutFn = clearTimeout,
    onSuppressed = null,
} = {}) {
    const pendingClicks = new Set();
    let destroyed = false;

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
        pendingClicks.delete(entry);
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
        const after = captureDomErrorSnapshot(doc, entry.isSaveClick);
        if (hasNewDomError(entry.domBefore, after)) {
            suppressEntry(entry, "dom_error_detected");
            return;
        }
        entry.settled = true;
        cleanupEntry(entry);
        try {
            entry.emit();
        } catch {}
    };

    const onRpcRequest = (ev) => {
        if (destroyed || !pendingClicks.size) return;
        const detail = ev?.detail || {};
        const url = detail.url || "";
        const rpcId = detail.data?.id;
        if (rpcId === undefined || rpcId === null) return;
        if (IGNORED_RPC_PREFIXES.some((prefix) => url.startsWith(prefix))) return;

        const tracked = isTrackedActionRpcUrl(url);
        const ts = now();
        for (const entry of pendingClicks) {
            if (entry.settled) continue;
            if (ts <= entry.captureUntil) {
                entry.anyRpcIds.add(rpcId);
                if (tracked) {
                    entry.trackedRpcIds.add(rpcId);
                    if (entry.shortTimer) {
                        clearTimeoutFn(entry.shortTimer);
                        entry.shortTimer = null;
                    }
                    if (!entry.maxTimer) {
                        entry.maxTimer = setTimeoutFn(() => {
                            emitEntry(entry);
                        }, rpcTimeoutMs);
                    }
                }
            }
        }
    };

    const onRpcResponse = (ev) => {
        if (destroyed || !pendingClicks.size) return;
        const detail = ev?.detail || {};
        const rpcId = detail.data?.id;
        if (rpcId === undefined || rpcId === null) return;

        const isError = isRpcErrorOutcome(detail);
        const errorMessage =
            detail.error?.data?.message ||
            detail.error?.message ||
            detail.result?.params?.message ||
            null;

        for (const entry of Array.from(pendingClicks)) {
            if (entry.settled) continue;
            const inTracked = entry.trackedRpcIds.has(rpcId);
            const inAny = entry.anyRpcIds.has(rpcId);
            if (!inTracked && !inAny) continue;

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
                    entry.settleTimer = setTimeoutFn(() => {
                        emitEntry(entry);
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
            const isSaveClick = Boolean(
                targetEl?.closest?.(".o_form_button_save, .o_list_button_save, button[name='save']")
            );
            const entry = {
                normalized,
                emit,
                isSaveClick,
                domBefore: captureDomErrorSnapshot(doc, isSaveClick),
                captureUntil: now() + captureWindowMs,
                trackedRpcIds: new Set(),
                anyRpcIds: new Set(),
                shortTimer: null,
                maxTimer: null,
                settleTimer: null,
                settled: false,
            };
            pendingClicks.add(entry);
            entry.shortTimer = setTimeoutFn(() => {
                entry.shortTimer = null;
                if (entry.trackedRpcIds.size === 0) {
                    emitEntry(entry);
                }
            }, captureWindowMs);
            return true;
        },

        destroy() {
            destroyed = true;
            for (const entry of Array.from(pendingClicks)) {
                cleanupEntry(entry);
            }
            if (rpcBus && typeof rpcBus.removeEventListener === "function") {
                rpcBus.removeEventListener("RPC:REQUEST", onRpcRequest);
                rpcBus.removeEventListener("RPC:RESPONSE", onRpcResponse);
            }
        },
    };
}
