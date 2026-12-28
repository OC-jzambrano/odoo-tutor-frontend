import test from "node:test";
import assert from "node:assert/strict";

import {
    createActionOutcomeGuard,
    isRpcErrorOutcome,
    isTrackedActionRpcUrl,
    shouldGuardClickEvent,
} from "../../../odoo_mentor/static/src/core/action_outcome_guard.js";

class FakeEventBus {
    constructor() {
        this.listeners = new Map();
    }
    addEventListener(type, fn) {
        if (!this.listeners.has(type)) this.listeners.set(type, new Set());
        this.listeners.get(type).add(fn);
    }
    removeEventListener(type, fn) {
        this.listeners.get(type)?.delete(fn);
    }
    trigger(type, detail) {
        for (const fn of this.listeners.get(type) || []) {
            fn({ detail });
        }
    }
}

function makeFakeElement(matchedSelectors = []) {
    return {
        closest(selector) {
            return matchedSelectors.some((sel) => selector.includes(sel)) ? this : null;
        },
    };
}

function makeFakeDoc(counts = { dialogs: 0, notifications: 0, invalidFields: 0 }) {
    return {
        counts,
        querySelectorAll(selector) {
            if (selector.includes("o_error_dialog")) {
                return new Array(this.counts.dialogs);
            }
            if (selector.includes("o_notification")) {
                return new Array(this.counts.notifications);
            }
            if (selector.includes("o_field_invalid")) {
                return new Array(this.counts.invalidFields);
            }
            return [];
        },
    };
}

test("isTrackedActionRpcUrl matches Odoo server actions and mutations, ignores tutor/read RPCs", () => {
    assert.equal(isTrackedActionRpcUrl("/web/action/run"), true);
    assert.equal(isTrackedActionRpcUrl("/web/dataset/call_button"), true);
    assert.equal(isTrackedActionRpcUrl("/web/dataset/call_kw/purchase.order/web_save"), true);
    assert.equal(isTrackedActionRpcUrl("/web/dataset/call_kw/purchase.order/action_merge"), true);
    assert.equal(isTrackedActionRpcUrl("/ai_chat/ws_ticket"), false);
    assert.equal(isTrackedActionRpcUrl("/web/dataset/call_kw/purchase.order/web_search_read"), false);
});

test("isRpcErrorOutcome detects RPC errors and danger/warning display_notification", () => {
    assert.equal(isRpcErrorOutcome({ error: new Error("UserError") }), true);
    assert.equal(
        isRpcErrorOutcome({
            result: {
                type: "ir.actions.client",
                tag: "display_notification",
                params: { type: "danger", message: "Cannot merge" },
            },
        }),
        true
    );
    assert.equal(
        isRpcErrorOutcome({
            result: {
                type: "ir.actions.client",
                tag: "display_notification",
                params: { type: "warning", message: "Different vendors" },
            },
        }),
        true
    );
    assert.equal(
        isRpcErrorOutcome({
            result: {
                type: "ir.actions.client",
                tag: "display_notification",
                params: { type: "success", message: "Merged" },
            },
        }),
        false
    );
    assert.equal(isRpcErrorOutcome({ result: { type: "ir.actions.act_window" } }), false);
});

test("shouldGuardClickEvent guards action dropdown items and buttons, skips dropdown toggles and non-buttons", () => {
    const mergeItem = makeFakeElement([".o-dropdown-item"]);
    const actionsToggle = makeFakeElement(["button.dropdown-toggle"]);
    const confirmBtn = makeFakeElement(["button[name]"]);

    assert.equal(shouldGuardClickEvent({ type: "button_clicked", label: "Merge RFQs" }, mergeItem), true);
    assert.equal(shouldGuardClickEvent({ type: "button_clicked", label: "Confirm" }, confirmBtn), true);
    assert.equal(shouldGuardClickEvent({ type: "button_clicked", label: "Actions" }, actionsToggle), false);
    assert.equal(shouldGuardClickEvent({ type: "menu_clicked", label: "Orders" }, mergeItem), false);
});

test("suppresses button_clicked when /web/action/run returns a UserError (Merge RFQs false positive)", async () => {
    const bus = new FakeEventBus();
    const doc = makeFakeDoc();
    let emitted = 0;
    const suppressed = [];

    const guard = createActionOutcomeGuard({
        rpcBus: bus,
        doc,
        captureWindowMs: 50,
        rpcTimeoutMs: 500,
        postRpcSettleMs: 10,
        onSuppressed: (info) => suppressed.push(info),
    });

    const mergeItem = makeFakeElement([".o-dropdown-item"]);
    guard.handleClick({
        normalized: { type: "button_clicked", label: "Merge RFQs" },
        targetEl: mergeItem,
        emit: () => {
            emitted += 1;
        },
    });

    // Odoo dispatches /web/action/run immediately after click
    bus.trigger("RPC:REQUEST", { url: "/web/action/run", data: { id: 101 } });
    // Odoo returns UserError because selected RFQs have different vendors
    bus.trigger("RPC:RESPONSE", {
        data: { id: 101 },
        error: {
            message: "Odoo Server Error",
            data: { message: "In selected purchase order to merge these details must be same" },
        },
    });

    await new Promise((r) => setTimeout(r, 80));
    assert.equal(emitted, 0);
    assert.equal(suppressed.length, 1);
    assert.equal(suppressed[0].reason, "rpc_error");
    assert.match(suppressed[0].errorMessage, /must be same/);
    guard.destroy();
});

test("emits button_clicked when /web/action/run succeeds without error", async () => {
    const bus = new FakeEventBus();
    const doc = makeFakeDoc();
    let emitted = 0;

    const guard = createActionOutcomeGuard({
        rpcBus: bus,
        doc,
        captureWindowMs: 50,
        rpcTimeoutMs: 500,
        postRpcSettleMs: 10,
    });

    const mergeItem = makeFakeElement([".o-dropdown-item"]);
    guard.handleClick({
        normalized: { type: "button_clicked", label: "Merge RFQs" },
        targetEl: mergeItem,
        emit: () => {
            emitted += 1;
        },
    });

    bus.trigger("RPC:REQUEST", { url: "/web/action/run", data: { id: 202 } });
    bus.trigger("RPC:RESPONSE", { data: { id: 202 }, result: true });

    await new Promise((r) => setTimeout(r, 40));
    assert.equal(emitted, 1);
    guard.destroy();
});

test("suppresses Save button_clicked when client-side invalid fields appear without RPC", async () => {
    const bus = new FakeEventBus();
    const doc = makeFakeDoc({ dialogs: 0, notifications: 0, invalidFields: 0 });
    let emitted = 0;
    const suppressed = [];

    const guard = createActionOutcomeGuard({
        rpcBus: bus,
        doc,
        captureWindowMs: 30,
        onSuppressed: (info) => suppressed.push(info),
    });

    const saveBtn = makeFakeElement([".o_form_button_save"]);
    guard.handleClick({
        normalized: { type: "button_clicked", label: "Save" },
        targetEl: saveBtn,
        emit: () => {
            emitted += 1;
        },
    });

    // Odoo marks a required field invalid locally without firing an RPC
    doc.counts.invalidFields = 1;

    await new Promise((r) => setTimeout(r, 60));
    assert.equal(emitted, 0);
    assert.equal(suppressed.length, 1);
    assert.equal(suppressed[0].reason, "dom_error_detected");
    guard.destroy();
});
