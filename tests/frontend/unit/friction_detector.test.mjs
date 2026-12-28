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

test("Signal 1: triggers error_dialog on Odoo UserError and ignores transient network errors", () => {
    let t = 1_000_000;
    const tracker = createFrictionTracker({ now: () => t, storage: createMemoryStorage() });

    // Transient network error must be ignored
    assert.equal(
        tracker.recordError({
            model: "purchase.order",
            errorMessage: "Connection lost: failed to fetch",
        }),
        null
    );

    // Substantive Odoo UserError triggers immediately
    const trigger = tracker.recordError({
        model: "purchase.order",
        route: "Purchase / Requests for Quotation",
        errorMessage: "You cannot merge RFQs from different vendors.",
    });
    assert.ok(trigger);
    assert.equal(trigger.friction_type, "error_dialog");
    assert.equal(trigger.model, "purchase.order");
    assert.match(trigger.error_message, /merge RFQs/);
});

test("Signal 2: triggers nav_thrashing on oscillating navigation within the same app", () => {
    let t = 1_000_000;
    const tracker = createFrictionTracker({ now: () => t, storage: createMemoryStorage() });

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

test("Signal 3: triggers form_abandonment on repeated discards and form_hesitation when stuck unsaved", () => {
    let t = 1_000_000;
    const tracker = createFrictionTracker({
        now: () => t,
        storage: createMemoryStorage(),
        hesitationMs: 30_000,
    });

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

    // Editing a form and waiting >30s without saving triggers form_hesitation
    tracker.recordNavigation({
        model: "sale.order",
        viewType: "form",
        route: "Sales / New",
        isNew: true,
    });
    t += 10_000;
    assert.equal(tracker.checkHesitation(), null);
    t += 25_000;
    const hesitate = tracker.checkHesitation();
    assert.ok(hesitate);
    assert.equal(hesitate.friction_type, "form_hesitation");

    // Saving resets hesitation
    tracker.recordFormAction("save");
    assert.equal(tracker.checkHesitation(), null);
});

test("Signal 4: triggers empty_search on repeated searches without opening a record", () => {
    let t = 1_000_000;
    const tracker = createFrictionTracker({ now: () => t, storage: createMemoryStorage() });

    assert.equal(
        tracker.recordSearch({ model: "project.task", query: "gantt", resultCount: 0 }),
        null
    );
    // Opening a record resets search friction
    tracker.recordRecordOpened();
    t += 3_000;
    assert.equal(
        tracker.recordSearch({ model: "project.task", query: "blocked", resultCount: 0 }),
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

test("Anti-spam guardrails: cooldown, max per session, 24h snooze, and mute", () => {
    let t = 1_000_000;
    const storage = createMemoryStorage();
    const tracker = createFrictionTracker({
        now: () => t,
        storage,
        cooldownMs: 60_000,
        maxPerSession: 2,
        snoozeMs: 24 * 60 * 60 * 1000,
    });

    tracker.dismissExercise("ex-1");
    assert.deepEqual(tracker.getDismissedExerciseIds(), ["ex-1"]);

    tracker.markSuggested("ex-2");
    // Cooldown blocks immediate re-trigger
    assert.equal(tracker.canSuggest(), false);

    t += 61_000;
    assert.equal(tracker.canSuggest(), true);
    tracker.markSuggested("ex-3");

    // Max per session (2) reached
    t += 120_000;
    assert.equal(tracker.canSuggest(), false);

    // Snooze expires after 24h
    t += 24 * 60 * 60 * 1000 + 1;
    assert.deepEqual(tracker.getDismissedExerciseIds(), []);

    // Mute blocks permanently
    const tracker2 = createFrictionTracker({ now: () => t, storage });
    tracker2.setMuted(true);
    assert.equal(tracker2.canSuggest(), false);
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
