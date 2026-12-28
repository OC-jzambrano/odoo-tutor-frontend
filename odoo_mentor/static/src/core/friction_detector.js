/** @odoo-module **/

export const PROACTIVE_SUGGESTION_EVENT = "ai:proactive_suggestion";
export const PROACTIVE_SUGGESTION_CLEAR_EVENT = "ai:proactive_suggestion_clear";
export const PROACTIVE_EXERCISE_LAUNCH_EVENT = "ai:proactive_exercise_launch";
export const CONTEXTUAL_SUGGESTION_EVENT = "ai:contextual_suggestion";
export const CONTEXTUAL_SUGGESTION_CLEAR_EVENT = "ai:contextual_suggestion_clear";
export const CONTEXTUAL_SUGGESTION_STATE_KEY = "__AI_TUTOR_CONTEXTUAL_SUGGESTION__";
export const FRICTION_STORAGE_KEY = "odoo_tutor.friction_state_v1";

export const FRICTION_COOLDOWN_MS = 10 * 60 * 1000; // 10 minutes between proactive suggestions
export const FRICTION_MAX_PER_SESSION = 3;
export const FRICTION_SNOOZE_MS = 24 * 60 * 60 * 1000; // 24 hours per dismissed exercise
export const FRICTION_WINDOW_MS = 45 * 1000; // 45s rolling window
export const FRICTION_HESITATION_MS = 35 * 1000; // 35s stuck on an unsaved/new form
export const FRICTION_NAV_THRASH_COUNT = 4;
export const FRICTION_DISCARD_COUNT = 2;
export const FRICTION_EMPTY_SEARCH_COUNT = 2;
export const FRICTION_UNOPENED_SEARCH_COUNT = 3;
export const FRICTION_ERROR_DEDUPE_MS = 5 * 1000;

const TRANSIENT_ERROR_RE =
    /\b(connection lost|connectionabortederror|connectionlosterror|couldn't be established or was interrupted|xmlhttprequesterror abort|aborted|network error|failed to fetch|session expired|timeout|offline|502|503|504)\b/i;

function cleanText(value, maxLen = 240) {
    return String(value || "")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, maxLen);
}

const IGNORED_CONTEXTUAL_BUCKETS = new Set([
    "global",
    "mail",
    "discuss",
    "conversaciones",
    "contacts",
    "contactos",
]);

export function sanitizeContextualRoute(route, viewType, model) {
    const cleaned = cleanText(route, 240);
    if (!cleaned) return "";
    const normalizedModel = cleanText(model, 80).toLowerCase();
    const normalizedView = cleanText(viewType, 32).toLowerCase();
    // On form views (except Settings), strip the trailing record display name so we never
    // thrash cache per record or send customer/lead/record titles to embeddings on passive visits.
    if (normalizedView === "form" && normalizedModel !== "res.config.settings") {
        const parts = cleaned
            .split("/")
            .map((p) => p.trim())
            .filter(Boolean);
        if (parts.length > 1) {
            return parts.slice(0, -1).join(" / ");
        }
    }
    return cleaned;
}

export function buildContextualScreenKey(ctx = {}) {
    const model = cleanText(ctx.model, 80).toLowerCase();
    const menuXmlId = cleanText(ctx.menuXmlId || ctx.menu_xml_id, 120).toLowerCase();
    const actionXmlId = cleanText(ctx.actionXmlId || ctx.action_xml_id, 120).toLowerCase();
    const viewType = cleanText(ctx.viewType || ctx.view_type, 32).toLowerCase();
    const rawRoute = cleanText(ctx.route, 120);
    const appBucket = resolveAppBucket(model, menuXmlId, rawRoute);
    if (!appBucket || IGNORED_CONTEXTUAL_BUCKETS.has(appBucket)) {
        return "";
    }
    const xmlKey = actionXmlId || menuXmlId;
    if (model && xmlKey && model !== "res.config.settings") {
        return `${appBucket}|${model}|${viewType}|${xmlKey}`;
    }
    const safeRoute = sanitizeContextualRoute(rawRoute, viewType, model).toLowerCase();
    return `${appBucket}|${model}|${viewType}|${xmlKey}|${safeRoute}`;
}

export function shouldShowContextualBadge({
    suggestion = null,
    chatOpen = false,
    dragging = false,
    proactiveVisible = false,
    dryRunVisible = false,
    recordingVisible = false,
    exerciseActive = false,
} = {}) {
    if (!suggestion || !suggestion.exercise_code || !suggestion.title) return false;
    if (chatOpen || dragging || proactiveVisible || dryRunVisible || recordingVisible || exerciseActive) {
        return false;
    }
    return true;
}

export function resolveAppBucket(model, menuXmlId, route) {
    const m = cleanText(model, 80).toLowerCase();
    if (m && m !== "res.partner" && m !== "res.config.settings" && m !== "ir.ui.menu") {
        return m.split(".")[0];
    }
    const xml = cleanText(menuXmlId, 120).toLowerCase();
    if (xml && xml.includes(".")) {
        return xml.split(".")[0];
    }
    const firstCrumb = cleanText(route, 80).split("/")[0]?.trim().toLowerCase();
    return firstCrumb || "global";
}

function readPersistedState(storage, storageKey) {
    if (!storage) {
        return { muted: false, snoozed: {}, lastSuggestedAt: 0 };
    }
    try {
        const raw = storage.getItem(storageKey);
        if (!raw) {
            return { muted: false, snoozed: {}, lastSuggestedAt: 0 };
        }
        const parsed = JSON.parse(raw);
        return {
            muted: Boolean(parsed?.muted),
            snoozed: parsed?.snoozed && typeof parsed.snoozed === "object" ? parsed.snoozed : {},
            lastSuggestedAt: Number(parsed?.lastSuggestedAt) || 0,
        };
    } catch {
        return { muted: false, snoozed: {}, lastSuggestedAt: 0 };
    }
}

function writePersistedState(storage, storageKey, state) {
    if (!storage) return;
    try {
        storage.setItem(storageKey, JSON.stringify(state));
    } catch {
        // Ignore quota/private-mode storage errors.
    }
}

export function shouldShowProactiveSuggestion({
    suggestion,
    chatOpen = false,
    dragging = false,
    dryRunVisible = false,
    recordingVisible = false,
    previewVisible = false,
    exerciseActive = false,
    hintHoverVisible = false,
} = {}) {
    if (!suggestion || !suggestion.exercise_code || !suggestion.title) {
        return false;
    }
    if (
        chatOpen ||
        dragging ||
        dryRunVisible ||
        recordingVisible ||
        previewVisible ||
        exerciseActive ||
        hintHoverVisible
    ) {
        return false;
    }
    return true;
}

export function createFrictionTracker({
    now = () => Date.now(),
    storage = null,
    storageKey = FRICTION_STORAGE_KEY,
    cooldownMs = FRICTION_COOLDOWN_MS,
    maxPerSession = FRICTION_MAX_PER_SESSION,
    snoozeMs = FRICTION_SNOOZE_MS,
    windowMs = FRICTION_WINDOW_MS,
    hesitationMs = FRICTION_HESITATION_MS,
} = {}) {
    let persisted = readPersistedState(storage, storageKey);
    let sessionSuggestions = 0;
    let inFlight = false;

    let navEvents = [];
    let discardEvents = [];
    let searchEvents = [];
    let recentLabels = [];
    let currentForm = null;
    let hesitationFiredForKey = null;
    let lastErrorFingerprint = "";
    let lastErrorAt = 0;

    // Re-read & merge localStorage so concurrent browser tabs share cooldowns & snoozes.
    const syncFromStorage = () => {
        if (!storage) return persisted;
        const latest = readPersistedState(storage, storageKey);
        const mergedSnoozed = { ...persisted.snoozed };
        for (const [code, until] of Object.entries(latest.snoozed || {})) {
            const num = Number(until) || 0;
            if (num > (mergedSnoozed[code] || 0)) {
                mergedSnoozed[code] = num;
            }
        }
        persisted = {
            muted: Boolean(latest.muted),
            snoozed: mergedSnoozed,
            lastSuggestedAt: Math.max(persisted.lastSuggestedAt || 0, latest.lastSuggestedAt || 0),
        };
        return persisted;
    };

    const pruneSnoozed = (ts) => {
        syncFromStorage();
        let changed = false;
        const next = {};
        for (const [code, until] of Object.entries(persisted.snoozed || {})) {
            if (Number(until) > ts) {
                next[code] = Number(until);
            } else {
                changed = true;
            }
        }
        if (changed) {
            persisted = { ...persisted, snoozed: next };
            writePersistedState(storage, storageKey, persisted);
        }
        return next;
    };

    const pushLabel = (label) => {
        const cleaned = cleanText(label, 80);
        if (!cleaned) return;
        recentLabels = [cleaned, ...recentLabels.filter((l) => l !== cleaned)].slice(0, 6);
    };

    const canSuggest = () => {
        const ts = now();
        syncFromStorage();
        if (persisted.muted || inFlight) return false;
        if (sessionSuggestions >= maxPerSession) return false;
        if (persisted.lastSuggestedAt && ts - persisted.lastSuggestedAt < cooldownMs) {
            return false;
        }
        return true;
    };

    const buildTrigger = (frictionType, ctx = {}, extra = {}) => ({
        friction_type: frictionType,
        model: cleanText(ctx.model, 128) || null,
        route: cleanText(ctx.route, 240) || null,
        view_type: cleanText(ctx.viewType || ctx.view_type, 32) || null,
        action_xml_id: cleanText(ctx.actionXmlId || ctx.action_xml_id, 128) || null,
        menu_xml_id: cleanText(ctx.menuXmlId || ctx.menu_xml_id, 128) || null,
        error_message: cleanText(extra.errorMessage, 240) || null,
        recent_labels: [...recentLabels],
        dismissed_exercise_ids: Object.keys(pruneSnoozed(now())),
    });

    const resetSessionActivity = () => {
        navEvents = [];
        discardEvents = [];
        searchEvents = [];
        currentForm = null;
        hesitationFiredForKey = null;
    };

    const buildFormKey = (ctx = {}) => {
        const model = cleanText(ctx.model, 128);
        const route = cleanText(ctx.route, 240);
        const menuXmlId = cleanText(ctx.menuXmlId || ctx.menu_xml_id, 128);
        return `${model}|form|${route}|${menuXmlId}`;
    };

    const syncFormState = (ctx = {}) => {
        const ts = now();
        const viewType = cleanText(ctx.viewType || ctx.view_type, 32).toLowerCase();
        if (viewType !== "form") {
            currentForm = null;
            return;
        }
        const key = buildFormKey(ctx);
        if (!currentForm || currentForm.key !== key) {
            currentForm = {
                key,
                model: cleanText(ctx.model, 128),
                route: cleanText(ctx.route, 240),
                viewType: "form",
                actionXmlId: cleanText(ctx.actionXmlId || ctx.action_xml_id, 128),
                menuXmlId: cleanText(ctx.menuXmlId || ctx.menu_xml_id, 128),
                startedAt: ts,
                dirty: Boolean(ctx.isNew),
            };
        }
    };

    return {
        canSuggest,
        syncForm: syncFormState,
        setInFlight(value) {
            inFlight = Boolean(value);
        },
        isMuted() {
            syncFromStorage();
            return Boolean(persisted.muted);
        },
        setMuted(value) {
            syncFromStorage();
            persisted = { ...persisted, muted: Boolean(value) };
            writePersistedState(storage, storageKey, persisted);
        },
        getDismissedExerciseIds() {
            return Object.keys(pruneSnoozed(now()));
        },
        dismissExercise(exerciseCode) {
            const code = cleanText(exerciseCode, 160);
            if (!code) return;
            const ts = now();
            const snoozed = { ...pruneSnoozed(ts), [code]: ts + snoozeMs };
            persisted = { ...persisted, snoozed };
            writePersistedState(storage, storageKey, persisted);
        },
        markSuggested(exerciseCode) {
            const ts = now();
            syncFromStorage();
            sessionSuggestions += 1;
            persisted = { ...persisted, lastSuggestedAt: Math.max(persisted.lastSuggestedAt || 0, ts) };
            writePersistedState(storage, storageKey, persisted);
            resetSessionActivity();
            if (exerciseCode) {
                hesitationFiredForKey = null;
            }
        },
        recordLabel(label) {
            pushLabel(label);
        },

        // Signal 1: Odoo UserError / ValidationError / Danger notification
        recordError(ctx = {}) {
            const ts = now();
            const errorMessage = cleanText(ctx.errorMessage || ctx.message, 240);
            if (!errorMessage || errorMessage.length < 4) return null;
            if (TRANSIENT_ERROR_RE.test(errorMessage)) return null;

            const fingerprint = `${cleanText(ctx.model, 80)}|${errorMessage.toLowerCase()}`;
            if (fingerprint === lastErrorFingerprint && ts - lastErrorAt < FRICTION_ERROR_DEDUPE_MS) {
                return null;
            }
            lastErrorFingerprint = fingerprint;
            lastErrorAt = ts;

            if (!canSuggest()) return null;
            return buildTrigger("error_dialog", ctx, { errorMessage });
        },

        // Signal 2: Back-and-forth navigation thrashing in the same app
        recordNavigation(ctx = {}) {
            const ts = now();
            const model = cleanText(ctx.model, 128);
            const route = cleanText(ctx.route, 240);
            const viewType = cleanText(ctx.viewType || ctx.view_type, 32).toLowerCase();
            const menuXmlId = cleanText(ctx.menuXmlId || ctx.menu_xml_id, 128);
            const actionXmlId = cleanText(ctx.actionXmlId || ctx.action_xml_id, 128);
            const key = `${model}|${viewType}|${route}|${menuXmlId}`;
            const bucket = resolveAppBucket(model, menuXmlId, route);

            // Track form entry for hesitation detection (only truly new records start dirty).
            syncFormState(ctx);

            if (bucket === "global") {
                return null;
            }
            if (navEvents.length && navEvents[navEvents.length - 1].key === key) {
                return null;
            }
            navEvents = [
                ...navEvents.filter((e) => ts - e.ts <= windowMs),
                { ts, key, bucket },
            ];

            const sameBucket = navEvents.filter((e) => e.bucket === bucket);
            if (sameBucket.length < FRICTION_NAV_THRASH_COUNT) {
                return null;
            }
            // Require actual oscillation (revisiting an earlier screen) so linear browsing never triggers.
            const uniqueKeys = new Set(sameBucket.map((e) => e.key));
            if (uniqueKeys.size >= sameBucket.length || !canSuggest()) {
                return null;
            }
            navEvents = [];
            return buildTrigger("nav_thrashing", ctx);
        },

        // Signal 3: Form abandonment (repeated Discard) + Form hesitation (stuck >35s unsaved)
        recordFormAction(kind, ctx = {}) {
            const ts = now();
            if (ctx.label) pushLabel(ctx.label);

            if (kind === "save") {
                resetSessionActivity();
                return null;
            }
            if (kind === "edit") {
                const key = buildFormKey(ctx);
                if (currentForm && currentForm.key === key) {
                    if (!currentForm.dirty) {
                        currentForm.dirty = true;
                        currentForm.startedAt = ts;
                    }
                } else {
                    currentForm = {
                        key,
                        model: cleanText(ctx.model, 128),
                        route: cleanText(ctx.route, 240),
                        viewType: "form",
                        actionXmlId: cleanText(ctx.actionXmlId || ctx.action_xml_id, 128),
                        menuXmlId: cleanText(ctx.menuXmlId || ctx.menu_xml_id, 128),
                        startedAt: ts,
                        dirty: true,
                    };
                }
                return null;
            }
            if (kind === "discard") {
                currentForm = null;
                const bucket = resolveAppBucket(ctx.model, ctx.menuXmlId, ctx.route);
                discardEvents = [
                    ...discardEvents.filter((e) => ts - e.ts <= windowMs),
                    { ts, bucket },
                ];
                const sameBucket = discardEvents.filter((e) => e.bucket === bucket);
                if (sameBucket.length >= FRICTION_DISCARD_COUNT && canSuggest()) {
                    discardEvents = [];
                    return buildTrigger("form_abandonment", ctx);
                }
            }
            return null;
        },

        checkHesitation(ctx = {}) {
            const ts = now();
            const liveViewType = cleanText(ctx.viewType || ctx.view_type, 32).toLowerCase();
            if (liveViewType && liveViewType !== "form") {
                currentForm = null;
                return null;
            }
            if (!currentForm || !currentForm.dirty) return null;
            if (ts - currentForm.startedAt < hesitationMs) return null;
            if (hesitationFiredForKey === currentForm.key) return null;
            if (!canSuggest()) return null;
            hesitationFiredForKey = currentForm.key;
            return buildTrigger("form_hesitation", {
                ...currentForm,
                ...ctx,
            });
        },

        // Signal 4: Repeated empty or unfruitful searches
        recordSearch(ctx = {}) {
            const ts = now();
            const query = cleanText(ctx.query, 80);
            if (!query || query.length < 2) return null;
            pushLabel(query);

            const resultCount =
                typeof ctx.resultCount === "number" && Number.isFinite(ctx.resultCount)
                    ? ctx.resultCount
                    : null;

            searchEvents = [
                ...searchEvents.filter((e) => ts - e.ts <= windowMs),
                { ts, query: query.toLowerCase(), resultCount },
            ];

            const emptySearches = searchEvents.filter((e) => e.resultCount === 0);
            const distinctQueries = new Set(searchEvents.map((e) => e.query));
            const shouldTrigger =
                emptySearches.length >= FRICTION_EMPTY_SEARCH_COUNT ||
                distinctQueries.size >= FRICTION_UNOPENED_SEARCH_COUNT;

            if (shouldTrigger && canSuggest()) {
                searchEvents = [];
                return buildTrigger("empty_search", ctx);
            }
            return null;
        },

        recordRecordOpened() {
            searchEvents = [];
        },
    };
}
