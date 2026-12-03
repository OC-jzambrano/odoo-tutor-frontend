import { describe, expect, it } from "vitest";
import {
    CREATOR_NUDGE_SNOOZE_MS,
    buildFeatureQuestWelcome,
    createEmptyFeatureQuestState,
    dismissCreatorNudgeHint,
    getFeatureQuestProgress,
    isCreatorNudgeDismissed,
    loadFeatureQuestState,
    markFeatureQuestCompleted,
    shouldShowCreatorNudgeHint,
} from "../../../odoo_mentor/static/src/core/feature_quest.js";

function createMemoryStorage() {
    const map = new Map();
    return {
        getItem: (k) => (map.has(k) ? map.get(k) : null),
        setItem: (k, v) => map.set(k, String(v)),
    };
}

describe("feature_quest", () => {
    it("persists completed feature quest milestones and computes progress accurately", () => {
        const storage = createMemoryStorage();
        expect(loadFeatureQuestState(storage)).toEqual({
            exercise: false,
            question: false,
            record: false,
        });
        expect(getFeatureQuestProgress(loadFeatureQuestState(storage))).toEqual({
            completedCount: 0,
            totalCount: 3,
            progressPercent: 14,
            allCompleted: false,
        });

        markFeatureQuestCompleted("exercise", storage);
        expect(getFeatureQuestProgress(loadFeatureQuestState(storage))).toEqual({
            completedCount: 1,
            totalCount: 3,
            progressPercent: 33,
            allCompleted: false,
        });

        markFeatureQuestCompleted("question", storage);
        markFeatureQuestCompleted("record", storage);
        expect(getFeatureQuestProgress(loadFeatureQuestState(storage))).toEqual({
            completedCount: 3,
            totalCount: 3,
            progressPercent: 100,
            allCompleted: true,
        });
    });

    it("builds a personalized DB-backed 3-step Feature Quest welcome with +15 days reward", () => {
        const quest = buildFeatureQuestWelcome(
            { fullName: "Juan Zambrano", topics: ["Sales", "Accounting"] },
            (text) => text,
            { canRecord: true, questState: createEmptyFeatureQuestState() }
        );

        expect(quest.eyebrow).toBe("Explore Odoo Tutor");
        expect(quest.progressLabel).toBe("0 / 3 tried");
        expect(quest.leadText).toContain("Hi **Juan**!");
        expect(quest.items).toHaveLength(3);
        expect(quest.items[0]).toMatchObject({
            id: "exercise",
            featured: true,
            title: "Run a guided Sales exercise",
            subtitle: "Create a B2B sales quotation from scratch",
            exerciseCode: "ex-sales-create-b2b-sales-quotation",
            action: "start_exercise",
            ctaLabel: "Start",
        });
        expect(quest.items[1]).toMatchObject({
            id: "question",
            action: "focus_question",
            ctaLabel: "Ask",
        });
        expect(quest.items[2]).toMatchObject({
            id: "record",
            badge: "+15 days",
            subtitle: "Create 1 exercise → 15 days free",
            action: "open_recorder",
            ctaLabel: "Record",
        });
    });

    it("hides the +15 days reward badge once record is completed or when user cannot record", () => {
        const completed = buildFeatureQuestWelcome(null, (t) => t, {
            canRecord: true,
            questState: { exercise: true, question: true, record: true },
        });
        expect(completed.progressLabel).toBe("3 / 3 tried");
        expect(completed.items[2].badge).toBe("");
        expect(completed.items[2].completed).toBe(true);

        const nonCreator = buildFeatureQuestWelcome(null, (t) => t, {
            canRecord: false,
            questState: createEmptyFeatureQuestState(),
        });
        expect(nonCreator.items[2].badge).toBe("");
        expect(nonCreator.items[2].action).toBe("ask_recorder");
    });

    it("gates the proactive floating creator nudge on eligibility, idle state, and snooze window", () => {
        const storage = createMemoryStorage();
        const now = 1_700_000_000_000;

        expect(
            shouldShowCreatorNudgeHint({
                canRecord: true,
                now,
                storage,
            })
        ).toBe(true);

        // Hidden when user cannot record, sidebar is open, or higher-priority bubble is visible
        expect(shouldShowCreatorNudgeHint({ canRecord: false, now, storage })).toBe(false);
        expect(shouldShowCreatorNudgeHint({ canRecord: true, chatOpen: true, now, storage })).toBe(false);
        expect(shouldShowCreatorNudgeHint({ canRecord: true, previewVisible: true, now, storage })).toBe(false);
        expect(shouldShowCreatorNudgeHint({ canRecord: true, dryRunVisible: true, now, storage })).toBe(false);
        expect(shouldShowCreatorNudgeHint({ canRecord: true, recordingVisible: true, now, storage })).toBe(false);

        // Snoozing hides it for CREATOR_NUDGE_SNOOZE_MS
        dismissCreatorNudgeHint({ now, storage });
        expect(isCreatorNudgeDismissed({ now: now + 1000, storage })).toBe(true);
        expect(shouldShowCreatorNudgeHint({ canRecord: true, now: now + 1000, storage })).toBe(false);
        expect(
            shouldShowCreatorNudgeHint({
                canRecord: true,
                now: now + CREATOR_NUDGE_SNOOZE_MS + 1,
                storage,
            })
        ).toBe(true);

        // Completing the record milestone permanently hides the nudge
        markFeatureQuestCompleted("record", storage);
        expect(
            shouldShowCreatorNudgeHint({
                canRecord: true,
                now: now + CREATOR_NUDGE_SNOOZE_MS + 1,
                storage,
            })
        ).toBe(false);
    });
});
