import { describe, expect, it } from "vitest";
import {
    CREATOR_NUDGE_SNOOZE_MS,
    buildFeatureQuestWelcome,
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
            totalCount: 2,
            progressPercent: 14,
            allCompleted: false,
        });

        markFeatureQuestCompleted("exercise", storage);
        expect(getFeatureQuestProgress(loadFeatureQuestState(storage))).toEqual({
            completedCount: 1,
            totalCount: 2,
            progressPercent: 50,
            allCompleted: false,
        });

        markFeatureQuestCompleted("question", storage);
        markFeatureQuestCompleted("record", storage);
        expect(getFeatureQuestProgress(loadFeatureQuestState(storage))).toEqual({
            completedCount: 2,
            totalCount: 2,
            progressPercent: 100,
            allCompleted: true,
        });
    });

    it("uses the selected catalog topic and offers three questions without a recording promotion", () => {
        const catalog = [
            { id: "Sales", exercises: [{ code: "quote", title: "Make a quote", goal: "Confirm the quote", prompt: "Start quote", steps: 15 }] },
            { id: "Inventory", exercises: [{ code: "stock", title: "Move stock", prompt: "Start stock", steps: 3 }] },
        ];
        const welcome = buildFeatureQuestWelcome({ fullName: "Juan", topics: ["Sales"] }, (text) => text, { catalog });
        expect(welcome.leadText).toContain("Welcome, **Juan**!");
        expect(welcome.exerciseItems).toEqual([expect.objectContaining({ exerciseCode: "quote", steps: 15, module: "Sales", subtitle: "Confirm the quote" })]);
        expect(welcome.questionItems).toHaveLength(3);
        expect(welcome.items.some((item) => item.id === "record")).toBe(false);
    });

    it("requires a completion and unclaimed reward, and respects access, demo and snooze", () => {
        const storage = createMemoryStorage();
        const now = 1_700_000_000_000;
        const eligible = { canRecord: true, completedCount: 1, rewardClaimed: false, now, storage };
        expect(shouldShowCreatorNudgeHint(eligible)).toBe(true);
        for (const override of [
            { completedCount: 0 }, { rewardClaimed: true }, { creatorRewardEnabled: false },
            { isDemo: true }, { canRecord: false }, { chatOpen: true }, { dryRunVisible: true },
        ]) {
            expect(shouldShowCreatorNudgeHint({ ...eligible, ...override })).toBe(false);
        }
        dismissCreatorNudgeHint({ now, storage });
        expect(isCreatorNudgeDismissed({ now, storage })).toBe(true);
        expect(shouldShowCreatorNudgeHint(eligible)).toBe(false);
        expect(shouldShowCreatorNudgeHint({ ...eligible, now: now + CREATOR_NUDGE_SNOOZE_MS + 1 })).toBe(true);
    });

    it("builds module-aware dynamic questions prioritizing currentModule and selectedTopics safely", () => {
        const catalog = [
            { id: "Sales", exercises: [] },
            { id: "Inventory", exercises: [] },
        ];
        const stockWelcome = buildFeatureQuestWelcome(
            { topics: ["Sales", "Inventory"] },
            (text) => text,
            { catalog, currentModule: "stock.picking", rotationSeed: 0 }
        );
        expect(stockWelcome.questionItems).toHaveLength(3);
        expect(stockWelcome.questionItems[0].title).toBe("What can I do on this screen?");
        expect(stockWelcome.questionItems[1].title).toContain("Inventory");
        expect(stockWelcome.questionItems[2].title).toContain("Sales");

        const accWelcome = buildFeatureQuestWelcome(
            { topics: [] },
            (text) => text,
            { catalog: [], currentModule: "account_accountant", rotationSeed: -3 }
        );
        expect(accWelcome.questionItems).toHaveLength(3);
        expect(accWelcome.questionItems[1].title).toMatch(/invoice|Accounting/i);

        const safeUnknown = buildFeatureQuestWelcome(
            { topics: ["constructor"] },
            (text) => text,
            { catalog: [], currentModule: "toString", rotationSeed: Number.NaN }
        );
        expect(new Set(safeUnknown.questionItems.map((q) => q.title)).size).toBe(3);
    });
});
