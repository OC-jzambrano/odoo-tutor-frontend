import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
    createActionOutcomeGuard,
    isAbortedRpcError,
    isReadOnlyCallKwUrl,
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
    listenerCount(type) {
        return this.listeners.get(type)?.size || 0;
    }
}

function makeFakeElement(matchedSelectors = [], scopedRoot = null) {
    return {
        closest(selector) {
            if (scopedRoot && (selector.includes(".o_dialog") || selector.includes(".o_form_view"))) {
                if (matchedSelectors.some((sel) => selector.includes(sel))) {
                    return scopedRoot;
                }
            }
            return matchedSelectors.some((sel) => selector.includes(sel)) ? this : null;
        },
    };
}

function makeFakeDoc(counts = { dialogs: 0, notifications: 0, invalidFields: 0 }) {
    return {
        counts: { dialogs: 0, notifications: 0, invalidFields: 0, ...counts },
        querySelectorAll(selector) {
            if (selector.includes("o_error_dialog")) {
                return new Array(this.counts.dialogs);
            }
            if (selector.includes("o_notification_bar.bg-danger")) {
                return new Array(this.counts.notifications);
            }
            if (selector.includes("o_field_invalid")) {
                return new Array(this.counts.invalidFields);
            }
            return [];
        },
    };
}

describe("action_outcome_guard", () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it("classifies Odoo action RPCs vs read-only and tutor-internal RPCs", () => {
        expect(isTrackedActionRpcUrl("/web/action/load")).toBe(true);
        expect(isTrackedActionRpcUrl("/web/action/load_breadcrumbs")).toBe(false);
        expect(isTrackedActionRpcUrl("/web/action/run")).toBe(true);
        expect(isTrackedActionRpcUrl("/web/dataset/call_button")).toBe(true);
        expect(isTrackedActionRpcUrl("/web/dataset/call_kw/purchase.order/web_save")).toBe(true);
        expect(isTrackedActionRpcUrl("/web/dataset/call_kw/purchase.order/web_save_multi")).toBe(true);
        expect(isTrackedActionRpcUrl("/web/dataset/call_kw/purchase.order/copy")).toBe(true);
        expect(isTrackedActionRpcUrl("/web/dataset/call_kw/res.config.settings/execute")).toBe(true);
        expect(isTrackedActionRpcUrl("/web/dataset/call_kw/purchase.order/action_merge")).toBe(true);
        expect(isTrackedActionRpcUrl("/ai_chat/ws_ticket")).toBe(false);
        expect(isTrackedActionRpcUrl("/web/dataset/call_kw/purchase.order/web_search_read")).toBe(false);

        expect(isReadOnlyCallKwUrl("/web/dataset/call_kw/purchase.order/web_search_read")).toBe(true);
        expect(isReadOnlyCallKwUrl("/web/dataset/call_kw/purchase.order/onchange")).toBe(true);
        expect(isReadOnlyCallKwUrl("/web/dataset/call_kw/purchase.order/action_merge")).toBe(false);
    });

    it("detects RPC errors and danger/warning display_notification while ignoring ConnectionAbortedError", () => {
        expect(isRpcErrorOutcome({ error: new Error("UserError") })).toBe(true);
        expect(
            isAbortedRpcError({ name: "ConnectionAbortedError", message: "XmlHttpRequestError abort" })
        ).toBe(true);
        expect(
            isRpcErrorOutcome({
                error: { name: "ConnectionAbortedError", message: "XmlHttpRequestError abort" },
            })
        ).toBe(false);
        expect(
            isRpcErrorOutcome({
                result: {
                    type: "ir.actions.client",
                    tag: "display_notification",
                    params: { type: "danger", message: "Cannot merge" },
                },
            })
        ).toBe(true);
        expect(
            isRpcErrorOutcome({
                result: {
                    type: "ir.actions.client",
                    tag: "display_notification",
                    params: { type: "warning", message: "Different vendors" },
                },
            })
        ).toBe(true);
        expect(
            isRpcErrorOutcome({
                result: {
                    type: "ir.actions.client",
                    tag: "display_notification",
                    params: { type: "success", message: "Merged" },
                },
            })
        ).toBe(false);
    });

    it("guards ActionMenus menu_clicked items (Merge RFQs) but skips navbar menu items and dropdown toggles", () => {
        const mergeDropdownItem = makeFakeElement([".o-dropdown-item"]);
        const navbarMenuItem = makeFakeElement([".o-dropdown-item", "[data-menu-xmlid]"]);
        const actionsToggle = makeFakeElement(["button.dropdown-toggle"]);
        const confirmModalBtn = makeFakeElement([".o_dialog .modal-footer button.btn-primary"]);

        expect(shouldGuardClickEvent({ type: "menu_clicked", label: "Merge RFQs" }, mergeDropdownItem)).toBe(true);
        expect(shouldGuardClickEvent({ type: "button_clicked", label: "Merge RFQs" }, mergeDropdownItem)).toBe(true);
        expect(shouldGuardClickEvent({ type: "menu_clicked", label: "Orders" }, navbarMenuItem)).toBe(false);
        expect(shouldGuardClickEvent({ type: "button_clicked", label: "Actions" }, actionsToggle)).toBe(false);
        expect(shouldGuardClickEvent({ type: "button_clicked", label: "Delete" }, confirmModalBtn)).toBe(true);
    });

    it("suppresses chained /web/action/load (> captureWindowMs) -> /web/action/run UserError (Merge RFQs)", () => {
        const bus = new FakeEventBus();
        const doc = makeFakeDoc();
        let emitted = 0;
        const suppressed = [];

        const guard = createActionOutcomeGuard({
            rpcBus: bus,
            doc,
            captureWindowMs: 120,
            rpcTimeoutMs: 8000,
            postRpcSettleMs: 60,
            onSuppressed: (info) => suppressed.push(info),
        });

        const mergeItem = makeFakeElement([".o-dropdown-item"]);
        guard.handleClick({
            normalized: { type: "menu_clicked", label: "Merge RFQs" },
            targetEl: mergeItem,
            emit: () => {
                emitted += 1;
            },
        });

        // Step 1: /web/action/load takes 200ms (> 120ms capture window)
        bus.trigger("RPC:REQUEST", { url: "/web/action/load", data: { id: 0 } });
        vi.advanceTimersByTime(200);
        bus.trigger("RPC:RESPONSE", { data: { id: 0 }, result: { id: 42, type: "ir.actions.server" } });

        // Step 2: 10ms later, Odoo dispatches /web/action/run which fails with UserError
        vi.advanceTimersByTime(10);
        bus.trigger("RPC:REQUEST", { url: "/web/action/run", data: { id: 1 } });
        vi.advanceTimersByTime(150);
        bus.trigger("RPC:RESPONSE", {
            data: { id: 1 },
            error: {
                message: "Odoo Server Error",
                data: { message: "In selected purchase order to merge these details must be same" },
            },
        });

        vi.advanceTimersByTime(500);
        expect(emitted).toBe(0);
        expect(suppressed).toHaveLength(1);
        expect(suppressed[0].reason).toBe("rpc_error");
        expect(suppressed[0].errorMessage).toMatch(/must be same/);
        guard.destroy();
    });

    it("emits click when chained /web/action/load -> /web/action/run succeeds", () => {
        const bus = new FakeEventBus();
        const doc = makeFakeDoc();
        let emitted = 0;

        const guard = createActionOutcomeGuard({
            rpcBus: bus,
            doc,
            captureWindowMs: 120,
            postRpcSettleMs: 60,
        });

        const mergeItem = makeFakeElement([".o-dropdown-item"]);
        guard.handleClick({
            normalized: { type: "menu_clicked", label: "Merge RFQs" },
            targetEl: mergeItem,
            emit: () => {
                emitted += 1;
            },
        });

        bus.trigger("RPC:REQUEST", { url: "/web/action/load", data: { id: 10 } });
        vi.advanceTimersByTime(150);
        bus.trigger("RPC:RESPONSE", { data: { id: 10 }, result: { type: "ir.actions.server" } });

        vi.advanceTimersByTime(20);
        bus.trigger("RPC:REQUEST", { url: "/web/action/run", data: { id: 11 } });
        vi.advanceTimersByTime(100);
        bus.trigger("RPC:RESPONSE", { data: { id: 11 }, result: true });

        expect(emitted).toBe(0);
        vi.advanceTimersByTime(60);
        expect(emitted).toBe(1);
        guard.destroy();
    });

    it("does not suppress valid click on ConnectionAbortedError or silent/read-only RPC failures", () => {
        const bus = new FakeEventBus();
        const doc = makeFakeDoc();
        let emitted = 0;

        const guard = createActionOutcomeGuard({
            rpcBus: bus,
            doc,
            captureWindowMs: 100,
            postRpcSettleMs: 50,
        });

        const btn = makeFakeElement(["button[name]"]);
        guard.handleClick({
            normalized: { type: "button_clicked", label: "Confirm" },
            targetEl: btn,
            emit: () => {
                emitted += 1;
            },
        });

        // Silent background RPC fails + read-only RPC aborted by KeepLast
        bus.trigger("RPC:REQUEST", { url: "/web/action/run", data: { id: 50 }, settings: { silent: true } });
        bus.trigger("RPC:RESPONSE", { data: { id: 50 }, error: new Error("Silent fail") });
        bus.trigger("RPC:REQUEST", { url: "/web/dataset/call_kw/purchase.order/web_search_read", data: { id: 51 } });
        bus.trigger("RPC:RESPONSE", {
            data: { id: 51 },
            error: { name: "ConnectionAbortedError", message: "XmlHttpRequestError abort" },
        });

        vi.advanceTimersByTime(120);
        expect(emitted).toBe(1);
        guard.destroy();
    });

    it("isolates rapid consecutive clicks so Button B failure does not suppress valid Button A", () => {
        const bus = new FakeEventBus();
        const doc = makeFakeDoc();
        const emitted = [];
        const suppressed = [];

        const guard = createActionOutcomeGuard({
            rpcBus: bus,
            doc,
            captureWindowMs: 120,
            postRpcSettleMs: 50,
            onSuppressed: (info) => suppressed.push(info.normalized.label),
        });

        const btnA = makeFakeElement(["button[name]"]);
        const btnB = makeFakeElement([".o-dropdown-item"]);

        guard.handleClick({
            normalized: { type: "button_clicked", label: "Button A" },
            targetEl: btnA,
            emit: () => emitted.push("Button A"),
        });

        vi.advanceTimersByTime(50);
        guard.handleClick({
            normalized: { type: "menu_clicked", label: "Button B" },
            targetEl: btnB,
            emit: () => emitted.push("Button B"),
        });

        // Failing RPC belongs to Button B (most recent click)
        bus.trigger("RPC:REQUEST", { url: "/web/action/run", data: { id: 77 } });
        bus.trigger("RPC:RESPONSE", { data: { id: 77 }, error: new Error("UserError") });

        vi.advanceTimersByTime(200);
        expect(emitted).toEqual(["Button A"]);
        expect(suppressed).toEqual(["Button B"]);
        guard.destroy();
    });

    it("suppresses repeated Save clicks when invalid fields already exist and detects Odoo 19/20 danger notifications", () => {
        const bus = new FakeEventBus();
        const scopedForm = makeFakeDoc({ invalidFields: 1 });
        const doc = makeFakeDoc({ notifications: 0 });
        let saveEmitted = 0;
        let notifEmitted = 0;

        const guard = createActionOutcomeGuard({
            rpcBus: bus,
            doc,
            captureWindowMs: 80,
        });

        // Repeated Save click with pre-existing invalid field (no RPC)
        const saveBtn = makeFakeElement([".o_form_button_save", ".o_form_view"], scopedForm);
        guard.handleClick({
            normalized: { type: "button_clicked", label: "Save" },
            targetEl: saveBtn,
            emit: () => {
                saveEmitted += 1;
            },
        });
        vi.advanceTimersByTime(100);
        expect(saveEmitted).toBe(0);

        // Danger notification rendered in Odoo 19/20 (.o_notification .o_notification_bar.bg-danger)
        const actionBtn = makeFakeElement(["button[name]"]);
        guard.handleClick({
            normalized: { type: "button_clicked", label: "Validate" },
            targetEl: actionBtn,
            emit: () => {
                notifEmitted += 1;
            },
        });
        doc.counts.notifications = 1;
        vi.advanceTimersByTime(100);
        expect(notifEmitted).toBe(0);

        guard.destroy();
        expect(bus.listenerCount("RPC:REQUEST")).toBe(0);
        expect(bus.listenerCount("RPC:RESPONSE")).toBe(0);
    });
});
