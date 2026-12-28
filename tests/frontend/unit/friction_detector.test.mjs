import { describe, expect, it } from "vitest";

import {
    buildContextualScreenKey,
    createFrictionTracker,
    sanitizeContextualRoute,
    shouldShowContextualBadge,
    shouldShowProactiveSuggestion,
} from "../../../odoo_mentor/static/src/core/friction_detector.js";

function createMemoryStorage() {
    const map = new Map();
    return {
        getItem(k) {
            return map.has(k) ? map.get(k) : null;
        },
        setItem(k, v) {
            map.set(k, String(v));
        },
        removeItem(k) {
            map.delete(k);
        },
    };
}

describe("friction_detector", () => {
    it("Signal 1: triggers error_dialog on Odoo UserError, ignores aborted/transient errors, and deduplicates", () => {
        let t = 1_000_000;
        const tracker = createFrictionTracker({ now: () => t, storage: createMemoryStorage() });

        expect(
            tracker.recordError({
                model: "purchase.order",
                errorMessage: "Connection lost: failed to fetch",
            })
        ).toBeNull();
        expect(
            tracker.recordError({
                model: "purchase.order",
                errorMessage: "ConnectionAbortedError: XmlHttpRequestError abort",
            })
        ).toBeNull();
        expect(
            tracker.recordError({
                model: "purchase.order",
                errorMessage: 'Connection to "/web/dataset/call_kw" couldn\'t be established or was interrupted',
            })
        ).toBeNull();

        const trigger = tracker.recordError({
            model: "purchase.order",
            route: "Purchase / Requests for Quotation",
            errorMessage: "You cannot merge RFQs from different vendors.",
        });
        expect(trigger).toBeTruthy();
        expect(trigger.friction_type).toBe("error_dialog");

        t += 1_000;
        expect(
            tracker.recordError({
                model: "purchase.order",
                errorMessage: "You cannot merge RFQs from different vendors.",
            })
        ).toBeNull();
    });

    it("Signal 2: triggers nav_thrashing on oscillation and ignores linear browsing or global bucket", () => {
        let t = 1_000_000;
        const tracker = createFrictionTracker({ now: () => t, storage: createMemoryStorage() });

        for (let i = 0; i < 6; i++) {
            t += 2_000;
            expect(
                tracker.recordNavigation({ model: "ir.ui.menu", viewType: "list", route: "" })
            ).toBeNull();
        }

        for (let i = 1; i <= 5; i++) {
            t += 2_000;
            expect(
                tracker.recordNavigation({
                    model: "purchase.order",
                    viewType: "list",
                    route: `Purchase / Screen ${i}`,
                })
            ).toBeNull();
        }

        t += 60_000;
        const nav = (route) => {
            t += 4_000;
            return tracker.recordNavigation({
                model: "purchase.order",
                viewType: "list",
                route,
            });
        };
        expect(nav("Purchase / RFQs")).toBeNull();
        expect(nav("Purchase / Vendors")).toBeNull();
        expect(nav("Purchase / RFQs")).toBeNull();
        const trigger = nav("Purchase / Vendors");
        expect(trigger).toBeTruthy();
        expect(trigger.friction_type).toBe("nav_thrashing");
    });

    it("Signal 3: form_abandonment + form_hesitation (does NOT fire on read-only existing forms or after leaving form)", () => {
        let t = 1_000_000;
        const tracker = createFrictionTracker({
            now: () => t,
            storage: createMemoryStorage(),
            hesitationMs: 30_000,
        });

        tracker.recordNavigation({
            model: "sale.order",
            viewType: "form",
            route: "Sales / S0001",
            isNew: false,
        });
        t += 40_000;
        expect(tracker.checkHesitation({ viewType: "form" })).toBeNull();

        expect(
            tracker.recordFormAction("discard", { model: "sale.order", route: "Sales / New" })
        ).toBeNull();
        t += 5_000;
        const abandon = tracker.recordFormAction("discard", {
            model: "sale.order",
            route: "Sales / New",
        });
        expect(abandon).toBeTruthy();
        expect(abandon.friction_type).toBe("form_abandonment");

        tracker.recordNavigation({
            model: "sale.order",
            viewType: "form",
            route: "Sales / New",
            isNew: true,
        });
        t += 35_000;
        expect(tracker.checkHesitation({ viewType: "list" })).toBeNull();

        tracker.recordNavigation({
            model: "sale.order",
            viewType: "form",
            route: "Sales / New",
            isNew: true,
        });
        t += 35_000;
        const hesitate = tracker.checkHesitation({ viewType: "form" });
        expect(hesitate).toBeTruthy();
        expect(hesitate.friction_type).toBe("form_hesitation");

        // Editing an existing form + syncForm poll must preserve dirty=true and fire hesitation
        tracker.recordFormAction("save");
        const existingCtx = {
            model: "sale.order",
            viewType: "form",
            route: "Sales / S0002",
            menuXmlId: "sale.sale_menu_root",
            isNew: false,
        };
        tracker.recordFormAction("edit", existingCtx);
        t += 10_000;
        tracker.syncForm(existingCtx);
        expect(tracker.checkHesitation(existingCtx)).toBeNull();
        t += 25_000;
        tracker.syncForm(existingCtx);
        const editHesitate = tracker.checkHesitation(existingCtx);
        expect(editHesitate).toBeTruthy();
        expect(editHesitate.friction_type).toBe("form_hesitation");
    });

    it("Signal 4: empty_search ignores 2 non-empty searches and triggers on 2 empty searches", () => {
        let t = 1_000_000;
        const tracker = createFrictionTracker({ now: () => t, storage: createMemoryStorage() });

        expect(
            tracker.recordSearch({ model: "project.task", query: "design", resultCount: 5 })
        ).toBeNull();
        t += 3_000;
        expect(
            tracker.recordSearch({ model: "project.task", query: "audit", resultCount: 2 })
        ).toBeNull();

        tracker.recordRecordOpened();

        t += 3_000;
        expect(
            tracker.recordSearch({ model: "project.task", query: "gantt", resultCount: 0 })
        ).toBeNull();
        t += 4_000;
        const trigger = tracker.recordSearch({
            model: "project.task",
            query: "dependencies",
            resultCount: 0,
        });
        expect(trigger).toBeTruthy();
        expect(trigger.friction_type).toBe("empty_search");
    });

    it("Anti-spam guardrails: cooldown, max per session, 24h snooze, mute, and multi-tab storage sync", () => {
        let t = 1_000_000;
        const storage = createMemoryStorage();
        const tabA = createFrictionTracker({
            now: () => t,
            storage,
            storageKey: "odoo_tutor.friction_state_v1:odoo19:2",
            cooldownMs: 60_000,
            maxPerSession: 2,
            snoozeMs: 24 * 60 * 60 * 1000,
        });
        const tabB = createFrictionTracker({
            now: () => t,
            storage,
            storageKey: "odoo_tutor.friction_state_v1:odoo19:2",
            cooldownMs: 60_000,
            maxPerSession: 2,
            snoozeMs: 24 * 60 * 60 * 1000,
        });

        tabA.dismissExercise("ex-1");
        expect(tabB.getDismissedExerciseIds()).toEqual(["ex-1"]);

        tabA.markSuggested("ex-2");
        expect(tabA.canSuggest()).toBe(false);
        expect(tabB.canSuggest()).toBe(false);

        t += 61_000;
        expect(tabA.canSuggest()).toBe(true);
        tabA.markSuggested("ex-3");

        t += 120_000;
        expect(tabA.canSuggest()).toBe(false);

        t += 24 * 60 * 60 * 1000 + 1;
        expect(tabB.getDismissedExerciseIds()).toEqual([]);

        tabB.setMuted(true);
        expect(tabA.isMuted()).toBe(true);
    });

    it("shouldShowProactiveSuggestion suppresses bubble whenever tutor is busy", () => {
        const suggestion = {
            exercise_code: "ex-purchase-merge",
            title: "Merge RFQs",
            reason: "Hit a snag?",
        };
        expect(shouldShowProactiveSuggestion({ suggestion })).toBe(true);
        expect(shouldShowProactiveSuggestion({ suggestion, chatOpen: true })).toBe(false);
        expect(shouldShowProactiveSuggestion({ suggestion, previewVisible: true })).toBe(false);
        expect(shouldShowProactiveSuggestion({ suggestion, dryRunVisible: true })).toBe(false);
        expect(shouldShowProactiveSuggestion({ suggestion, recordingVisible: true })).toBe(false);
        expect(shouldShowProactiveSuggestion({ suggestion, exerciseActive: true })).toBe(false);
        expect(shouldShowProactiveSuggestion({ suggestion: null })).toBe(false);
    });

    it("buildContextualScreenKey skips universal/discuss/contacts screens and normalizes form record names", () => {
        expect(buildContextualScreenKey({ model: "res.partner", route: "" })).toBe("");
        expect(
            buildContextualScreenKey({
                model: "res.partner",
                menuXmlId: "contacts.menu_contacts",
                route: "Contacts",
            })
        ).toBe("");
        expect(
            buildContextualScreenKey({
                model: "res.partner",
                route: "Contactos",
            })
        ).toBe("");
        expect(buildContextualScreenKey({ model: "mail.channel", route: "Discuss" })).toBe("");

        expect(
            sanitizeContextualRoute("Requests for Quotation / P00042", "form", "purchase.order")
        ).toBe("Requests for Quotation");
        expect(
            sanitizeContextualRoute("Settings / Purchase", "form", "res.config.settings")
        ).toBe("Settings / Purchase");

        const keyRecordA = buildContextualScreenKey({
            model: "purchase.order",
            viewType: "form",
            menuXmlId: "purchase.menu_purchase_rfq",
            route: "Requests for Quotation / P00001",
        });
        const keyRecordB = buildContextualScreenKey({
            model: "purchase.order",
            viewType: "form",
            menuXmlId: "purchase.menu_purchase_rfq",
            route: "Requests for Quotation / P00002",
        });
        expect(keyRecordA).toBe("purchase|purchase.order|form|purchase.menu_purchase_rfq");
        expect(keyRecordA).toBe(keyRecordB);
    });

    it("shouldShowContextualBadge suppresses dot when chat is open or proactive/exercise/recording/dry-run/dragging active", () => {
        const suggestion = {
            exercise_code: "ex-inventory-scrap",
            title: "Scrap a Product",
        };
        expect(shouldShowContextualBadge({ suggestion })).toBe(true);
        expect(shouldShowContextualBadge({ suggestion, chatOpen: true })).toBe(false);
        expect(shouldShowContextualBadge({ suggestion, dragging: true })).toBe(false);
        expect(shouldShowContextualBadge({ suggestion, proactiveVisible: true })).toBe(false);
        expect(shouldShowContextualBadge({ suggestion, dryRunVisible: true })).toBe(false);
        expect(shouldShowContextualBadge({ suggestion, recordingVisible: true })).toBe(false);
        expect(shouldShowContextualBadge({ suggestion, exerciseActive: true })).toBe(false);
        expect(shouldShowContextualBadge({ suggestion: null })).toBe(false);
    });
});
