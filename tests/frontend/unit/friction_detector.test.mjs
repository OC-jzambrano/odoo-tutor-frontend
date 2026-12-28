import assert from "node:assert/strict";
import test from "node:test";

import {
    createFrictionTracker,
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

test("Signal 1: triggers error_dialog on Odoo UserError, ignores aborted/transient errors, and deduplicates", () => {
    let t = 1_000_000;
    const tracker = createFrictionTracker({ now: () => t, storage: createMemoryStorage() });

    assert.equal(
        tracker.recordError({
            model: "purchase.order",
            errorMessage: "Connection lost: failed to fetch",
        }),
        null
    );
    assert.equal(
        tracker.recordError({
            model: "purchase.order",
            errorMessage: "ConnectionAbortedError: XmlHttpRequestError abort",
        }),
        null
    );

    const trigger = tracker.recordError({
        model: "purchase.order",
        route: "Purchase / Requests for Quotation",
        errorMessage: "You cannot merge RFQs from different vendors.",
    });
    assert.ok(trigger);
    assert.equal(trigger.friction_type, "error_dialog");

    // Duplicate error within 5s window is deduplicated
    t += 1_000;
    assert.equal(
        tracker.recordError({
            model: "purchase.order",
            errorMessage: "You cannot merge RFQs from different vendors.",
        }),
        null
    );
});

test("Signal 2: triggers nav_thrashing on oscillation and ignores linear browsing or global bucket", () => {
    let t = 1_000_000;
    const tracker = createFrictionTracker({ now: () => t, storage: createMemoryStorage() });

    // Global bucket never triggers
    for (let i = 0; i < 6; i++) {
        t += 2_000;
        assert.equal(
            tracker.recordNavigation({ model: "ir.ui.menu", viewType: "list", route: "" }),
            null
        );
    }

    // Linear browsing across 5 distinct screens without oscillation never triggers
    for (let i = 1; i <= 5; i++) {
        t += 2_000;
        assert.equal(
            tracker.recordNavigation({
                model: "purchase.order",
                viewType: "list",
                route: `Purchase / Screen ${i}`,
            }),
            null
        );
    }

    // Oscillating back and forth triggers nav_thrashing
    t += 60_000;
    const nav = (route) => {
        t += 4_000;
        return tracker.recordNavigation({
            model: "purchase.order",
            viewType: "list",
            route,
        });
    };
    assert.equal(nav("Purchase / RFQs"), null);
    assert.equal(nav("Purchase / Vendors"), null);
    assert.equal(nav("Purchase / RFQs"), null);
    const trigger = nav("Purchase / Vendors");
    assert.ok(trigger);
    assert.equal(trigger.friction_type, "nav_thrashing");
});

test("Signal 3: form_abandonment + form_hesitation (does NOT fire on read-only existing forms or after leaving form)", () => {
    let t = 1_000_000;
    const tracker = createFrictionTracker({
        now: () => t,
        storage: createMemoryStorage(),
        hesitationMs: 30_000,
    });

    // Opening an existing record (isNew: false) must NOT trigger hesitation
    tracker.recordNavigation({
        model: "sale.order",
        viewType: "form",
        route: "Sales / S0001",
        isNew: false,
    });
    t += 40_000;
    assert.equal(tracker.checkHesitation({ viewType: "form" }), null);

    // Repeated discards trigger form_abandonment
    assert.equal(
        tracker.recordFormAction("discard", { model: "sale.order", route: "Sales / New" }),
        null
    );
    t += 5_000;
    const abandon = tracker.recordFormAction("discard", {
        model: "sale.order",
        route: "Sales / New",
    });
    assert.ok(abandon);
    assert.equal(abandon.friction_type, "form_abandonment");

    // New form triggers hesitation after >30s, but leaving to list view cancels it
    tracker.recordNavigation({
        model: "sale.order",
        viewType: "form",
        route: "Sales / New",
        isNew: true,
    });
    t += 35_000;
    assert.equal(tracker.checkHesitation({ viewType: "list" }), null);

    // Re-enter new form and stay on form -> triggers hesitation
    tracker.recordNavigation({
        model: "sale.order",
        viewType: "form",
        route: "Sales / New",
        isNew: true,
    });
    t += 35_000;
    const hesitate = tracker.checkHesitation({ viewType: "form" });
    assert.ok(hesitate);
    assert.equal(hesitate.friction_type, "form_hesitation");
});

test("Signal 4: empty_search ignores 2 non-empty searches and triggers on 2 empty searches", () => {
    let t = 1_000_000;
    const tracker = createFrictionTracker({ now: () => t, storage: createMemoryStorage() });

    // Two normal searches that returned results must NOT trigger
    assert.equal(
        tracker.recordSearch({ model: "project.task", query: "design", resultCount: 5 }),
        null
    );
    t += 3_000;
    assert.equal(
        tracker.recordSearch({ model: "project.task", query: "audit", resultCount: 2 }),
        null
    );

    // Opening a record resets search friction
    tracker.recordRecordOpened();

    // Two empty searches trigger empty_search
    t += 3_000;
    assert.equal(
        tracker.recordSearch({ model: "project.task", query: "gantt", resultCount: 0 }),
        null
    );
    t += 4_000;
    const trigger = tracker.recordSearch({
        model: "project.task",
        query: "dependencies",
        resultCount: 0,
    });
    assert.ok(trigger);
    assert.equal(trigger.friction_type, "empty_search");
});

test("Anti-spam guardrails: cooldown, max per session, 24h snooze, mute, and multi-tab storage sync", () => {
    let t = 1_000_000;
    const storage = createMemoryStorage();
    const tabA = createFrictionTracker({
        now: () => t,
        storage,
        storageKey: "odoo_tutor.friction_state_v1:odoo20:2",
        cooldownMs: 60_000,
        maxPerSession: 2,
        snoozeMs: 24 * 60 * 60 * 1000,
    });
    const tabB = createFrictionTracker({
        now: () => t,
        storage,
        storageKey: "odoo_tutor.friction_state_v1:odoo20:2",
        cooldownMs: 60_000,
        maxPerSession: 2,
        snoozeMs: 24 * 60 * 60 * 1000,
    });

    tabA.dismissExercise("ex-1");
    assert.deepEqual(tabB.getDismissedExerciseIds(), ["ex-1"]);

    // Suggesting in tabA activates cooldown in tabB too
    tabA.markSuggested("ex-2");
    assert.equal(tabA.canSuggest(), false);
    assert.equal(tabB.canSuggest(), false);

    t += 61_000;
    assert.equal(tabA.canSuggest(), true);
    tabA.markSuggested("ex-3");

    // Max per session (2) reached in tabA
    t += 120_000;
    assert.equal(tabA.canSuggest(), false);

    // Snooze expires after 24h
    t += 24 * 60 * 60 * 1000 + 1;
    assert.deepEqual(tabB.getDismissedExerciseIds(), []);

    // Mute in tabB blocks tabA
    tabB.setMuted(true);
    assert.equal(tabA.isMuted(), true);
});

test("shouldShowProactiveSuggestion suppresses bubble whenever tutor is busy", () => {
    const suggestion = {
        exercise_code: "ex-purchase-merge",
        title: "Merge RFQs",
        reason: "Hit a snag?",
    };
    assert.equal(shouldShowProactiveSuggestion({ suggestion }), true);
    assert.equal(shouldShowProactiveSuggestion({ suggestion, chatOpen: true }), false);
    assert.equal(shouldShowProactiveSuggestion({ suggestion, previewVisible: true }), false);
    assert.equal(shouldShowProactiveSuggestion({ suggestion, dryRunVisible: true }), false);
    assert.equal(shouldShowProactiveSuggestion({ suggestion, recordingVisible: true }), false);
    assert.equal(shouldShowProactiveSuggestion({ suggestion, exerciseActive: true }), false);
    assert.equal(shouldShowProactiveSuggestion({ suggestion: null }), false);
});
