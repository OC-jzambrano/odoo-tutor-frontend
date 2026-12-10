import { describe, expect, it, vi } from "vitest";
import {
    loadCompletedExercises,
    recordCompletedExercise,
    trackTutorEvent,
} from "../../../odoo_mentor/static/src/core/tutor_analytics.js";

function createMemoryStorage() {
    const map = new Map();
    return {
        getItem: (k) => (map.has(k) ? map.get(k) : null),
        setItem: (k, v) => map.set(k, String(v)),
    };
}

describe("tutor_analytics", () => {
    it("persists completed exercises, deduplicates by exerciseId, and tracks best duration", () => {
        const storage = createMemoryStorage();
        expect(loadCompletedExercises(storage)).toEqual([]);

        const first = recordCompletedExercise(
            {
                exerciseId: "ex-sales-create-b2b-sales-quotation",
                durationSeconds: 185,
                completedAt: "2026-12-03T18:00:00Z",
            },
            storage
        );
        expect(first.recorded).toBe(true);
        expect(first.completedCount).toBe(1);
        expect(first.entry).toEqual({
            exerciseId: "ex-sales-create-b2b-sales-quotation",
            attempts: 1,
            firstCompletedAt: "2026-12-03T18:00:00Z",
            lastCompletedAt: "2026-12-03T18:00:00Z",
            lastDurationSeconds: 185,
            bestDurationSeconds: 185,
        });

        // Second completion of the same exercise increments attempts and updates best duration
        const second = recordCompletedExercise(
            {
                exerciseId: "ex-sales-create-b2b-sales-quotation",
                durationSeconds: 120,
                completedAt: "2026-12-03T18:10:00Z",
            },
            storage
        );
        expect(second.completedCount).toBe(1);
        expect(second.entry.attempts).toBe(2);
        expect(second.entry.bestDurationSeconds).toBe(120);
        expect(second.entry.firstCompletedAt).toBe("2026-12-03T18:00:00Z");
        expect(second.entry.lastCompletedAt).toBe("2026-12-03T18:10:00Z");

        // Invalid exercise IDs are safely ignored
        const invalid = recordCompletedExercise({ exerciseId: "0", durationSeconds: 10 }, storage);
        expect(invalid.recorded).toBe(false);
        expect(invalid.completedCount).toBe(1);
    });

    it("emits structured Segment events when analytics client is present and no-ops otherwise", () => {
        expect(trackTutorEvent("exercise_completed", { exercise_id: "ex-1" })).toBe(false);

        const track = vi.fn();
        const sent = trackTutorEvent(
            "exercise_completed",
            { exercise_id: "ex-1", duration_seconds: 95, ignored: undefined },
            { track }
        );
        expect(sent).toBe(true);
        expect(track).toHaveBeenCalledWith("exercise_completed", {
            exercise_id: "ex-1",
            duration_seconds: 95,
        });

        // Never throws if analytics.track raises
        const throwingClient = {
            track: () => {
                throw new Error("blocked");
            },
        };
        expect(trackTutorEvent("exercise_completed", { exercise_id: "ex-1" }, throwingClient)).toBe(
            false
        );
    });
});
