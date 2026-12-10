/** @odoo-module **/

export const COMPLETED_EXERCISES_STORAGE_KEY = "odoo_tutor.completed_exercises.v1";
export const EXERCISE_COMPLETED_RECORDED_EVENT = "ai:exercise_completed_recorded";

function resolveStorage(storage = null) {
    if (storage) return storage;
    try {
        return globalThis.localStorage || null;
    } catch {
        return null;
    }
}

function cleanExerciseId(value) {
    if (value === null || value === undefined || value === false) return "";
    const str = String(value).trim();
    if (!str || str === "0" || str.toLowerCase() === "null" || str.toLowerCase() === "undefined") {
        return "";
    }
    return str.slice(0, 160);
}

export function loadCompletedExercises(storage = null) {
    const store = resolveStorage(storage);
    if (!store) return [];
    try {
        const raw = store.getItem(COMPLETED_EXERCISES_STORAGE_KEY);
        if (!raw) return [];
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed)) return [];
        return parsed.filter(
            (entry) => entry && typeof entry === "object" && cleanExerciseId(entry.exerciseId)
        );
    } catch {
        return [];
    }
}

export function recordCompletedExercise(
    { exerciseId, durationSeconds = null, completedAt = new Date().toISOString() } = {},
    storage = null
) {
    const id = cleanExerciseId(exerciseId);
    const existing = loadCompletedExercises(storage);
    if (!id) {
        return {
            recorded: false,
            entry: null,
            completedCount: existing.length,
            exercises: existing,
        };
    }

    const numericDuration = Number(durationSeconds);
    const safeDuration =
        Number.isFinite(numericDuration) && numericDuration >= 0
            ? Math.round(numericDuration)
            : null;
    const timestamp = String(completedAt || new Date().toISOString());

    const next = [...existing];
    const index = next.findIndex((item) => item.exerciseId === id);
    let entry = null;
    if (index >= 0) {
        const prev = next[index];
        const prevBest = Number(prev.bestDurationSeconds);
        const bestDurationSeconds =
            safeDuration === null
                ? Number.isFinite(prevBest)
                    ? prevBest
                    : null
                : Number.isFinite(prevBest)
                  ? Math.min(prevBest, safeDuration)
                  : safeDuration;
        entry = {
            ...prev,
            attempts: (Number(prev.attempts) || 1) + 1,
            lastCompletedAt: timestamp,
            lastDurationSeconds: safeDuration,
            bestDurationSeconds,
        };
        next[index] = entry;
    } else {
        entry = {
            exerciseId: id,
            attempts: 1,
            firstCompletedAt: timestamp,
            lastCompletedAt: timestamp,
            lastDurationSeconds: safeDuration,
            bestDurationSeconds: safeDuration,
        };
        next.push(entry);
    }

    const store = resolveStorage(storage);
    if (store) {
        try {
            store.setItem(COMPLETED_EXERCISES_STORAGE_KEY, JSON.stringify(next));
        } catch {
            // Ignore storage write errors (private mode / quota).
        }
    }

    const summary = {
        recorded: true,
        entry,
        completedCount: next.length,
        exercises: next,
    };

    try {
        globalThis.dispatchEvent?.(
            new CustomEvent(EXERCISE_COMPLETED_RECORDED_EVENT, { detail: summary })
        );
    } catch {
        // Ignore in non-DOM test environments.
    }

    return summary;
}

export function trackTutorEvent(eventName, properties = {}, analyticsClient = null) {
    const cleanName = String(eventName || "").trim();
    if (!cleanName) return false;

    const client =
        analyticsClient ||
        (typeof globalThis !== "undefined" && globalThis.analytics ? globalThis.analytics : null);
    if (!client || typeof client.track !== "function") {
        return false;
    }

    const cleanProps = {};
    if (properties && typeof properties === "object") {
        for (const [key, value] of Object.entries(properties)) {
            if (value !== undefined) {
                cleanProps[key] = value;
            }
        }
    }

    try {
        client.track(cleanName, cleanProps);
        return true;
    } catch {
        return false;
    }
}
