/** @odoo-module **/

import {
    ONBOARDING_TOPIC_META,
    extractOnboardingFirstName,
    normalizeSelectedTopics,
} from "./onboarding_panel";

export const FEATURE_QUEST_STORAGE_KEY = "odoo_tutor.feature_quest.v1";
export const CREATOR_NUDGE_DISMISS_KEY = "odoo_tutor.creator_nudge_dismissed_until.v1";
export const FEATURE_QUEST_UPDATED_EVENT = "ai:feature_quest_updated";
export const OPEN_RECORDER_PANEL_EVENT = "ai:open_recorder_panel";
export const RECORDER_CAPABILITY_EVENT = "ai:recorder_capability_update";
export const CREATOR_NUDGE_SNOOZE_MS = 7 * 24 * 60 * 60 * 1000;
export const CREATOR_NUDGE_DELAY_MS = 4500;
export const CREATOR_REWARD_DAYS = 15;

export const FEATURE_QUEST_KEYS = Object.freeze(["exercise", "question"]);
const FEATURE_QUEST_STATE_KEYS = Object.freeze([...FEATURE_QUEST_KEYS, "record"]);

function resolveStorage(storage = null) {
    if (storage) return storage;
    try {
        return globalThis.localStorage || null;
    } catch {
        return null;
    }
}

export function createEmptyFeatureQuestState() {
    return {
        exercise: false,
        question: false,
        record: false,
    };
}

export function loadFeatureQuestState(storage = null) {
    const store = resolveStorage(storage);
    const base = createEmptyFeatureQuestState();
    if (!store) return base;
    try {
        const raw = store.getItem(FEATURE_QUEST_STORAGE_KEY);
        if (!raw) return base;
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== "object") return base;
        return {
            exercise: parsed.exercise === true,
            question: parsed.question === true,
            record: parsed.record === true,
        };
    } catch {
        return base;
    }
}

export function saveFeatureQuestState(nextState, storage = null) {
    const store = resolveStorage(storage);
    const clean = {
        exercise: nextState?.exercise === true,
        question: nextState?.question === true,
        record: nextState?.record === true,
    };
    if (store) {
        try {
            store.setItem(FEATURE_QUEST_STORAGE_KEY, JSON.stringify(clean));
        } catch {
            // Ignore storage write errors (private mode / quota).
        }
    }
    return clean;
}

export function markFeatureQuestCompleted(key, storage = null) {
    if (!FEATURE_QUEST_STATE_KEYS.includes(key)) {
        return loadFeatureQuestState(storage);
    }
    const current = loadFeatureQuestState(storage);
    if (current[key]) return current;
    const updated = saveFeatureQuestState({ ...current, [key]: true }, storage);
    try {
        globalThis.dispatchEvent?.(
            new CustomEvent(FEATURE_QUEST_UPDATED_EVENT, { detail: updated })
        );
    } catch {
        // Ignore in non-DOM test environments.
    }
    return updated;
}

export function getFeatureQuestProgress(questState = null) {
    const state = questState && typeof questState === "object"
        ? questState
        : createEmptyFeatureQuestState();
    const completedCount = FEATURE_QUEST_KEYS.reduce(
        (count, key) => count + (state[key] === true ? 1 : 0),
        0
    );
    const totalCount = FEATURE_QUEST_KEYS.length;
    // Keep a subtle 14% visual floor at 0/2 so the progress rail feels inviting.
    const progressPercent =
        completedCount === 0
            ? 14
        : Math.min(100, Math.round((completedCount / totalCount) * 100));
    return {
        completedCount,
        totalCount,
        progressPercent,
        allCompleted: completedCount >= totalCount,
    };
}

export function dismissCreatorNudgeHint({
    now = Date.now(),
    snoozeMs = CREATOR_NUDGE_SNOOZE_MS,
    storage = null,
} = {}) {
    const store = resolveStorage(storage);
    const until = Number(now) + Math.max(0, Number(snoozeMs) || 0);
    if (store) {
        try {
            store.setItem(CREATOR_NUDGE_DISMISS_KEY, String(until));
        } catch {
            // Ignore storage errors.
        }
    }
    return until;
}

export function isCreatorNudgeDismissed({ now = Date.now(), storage = null } = {}) {
    const store = resolveStorage(storage);
    if (!store) return false;
    try {
        const raw = store.getItem(CREATOR_NUDGE_DISMISS_KEY);
        const until = Number(raw);
        return Number.isFinite(until) && until > Number(now);
    } catch {
        return false;
    }
}

export function shouldShowCreatorNudgeHint({
    canRecord = false,
    chatOpen = false,
    dragging = false,
    dryRunVisible = false,
    recordingVisible = false,
    previewVisible = false,
    previewCompleted = false,
    hintHoverVisible = false,
    completedCount = 0,
    questState = null,
    rewardClaimed = null,
    creatorRewardEnabled = true,
    isDemo = false,
    now = Date.now(),
    storage = null,
} = {}) {
    if (!canRecord) return false;
    if (chatOpen || dragging) return false;
    if (dryRunVisible || recordingVisible || hintHoverVisible) return false;
    if (previewVisible && !previewCompleted) return false;
    const hasCompletedExercise =
        Number(completedCount) >= 1 || questState?.exercise === true || previewCompleted === true;
    if (
        isDemo ||
        creatorRewardEnabled === false ||
        rewardClaimed === true ||
        questState?.record === true ||
        !hasCompletedExercise
    ) {
        return false;
    }
    if (isCreatorNudgeDismissed({ now, storage })) return false;
    return true;
}

function pickPrimaryTopicAndExercise(profile, catalog) {
    const effectiveCatalog =
        Array.isArray(catalog) && catalog.length ? catalog : ONBOARDING_TOPIC_META;
    const byId = new Map(effectiveCatalog.map((item) => [item.id, item]));
    const selectedTopics = normalizeSelectedTopics(profile?.topics, effectiveCatalog);
    const primaryMeta = selectedTopics.length
        ? byId.get(selectedTopics[0]) || effectiveCatalog[0]
        : effectiveCatalog[0];
    const primaryExercise =
        primaryMeta?.exercises?.[0] ||
        (primaryMeta
            ? {
                  code: primaryMeta.exerciseCode || primaryMeta.id.toLowerCase(),
                  title: primaryMeta.sampleExercise,
                  prompt: primaryMeta.samplePrompt,
                  steps: primaryMeta.sampleSteps || 1,
              }
            : null);
    return {
        primaryTopic: selectedTopics.length ? primaryMeta?.id || "" : "",
        primaryMeta,
        primaryExercise,
    };
}

const TOPIC_TO_QUESTION_MODULE = Object.assign(Object.create(null), {
    sales: "sale",
    sale: "sale",
    sale_management: "sale",
    crm: "crm",
    inventory: "stock",
    stock: "stock",
    purchase: "purchase",
    purchases: "purchase",
    project: "project",
    projects: "project",
    project_management: "project",
    accounting: "account",
    invoicing: "account",
    account: "account",
    account_accountant: "account",
    employees: "hr",
    hr: "hr",
    team_onboarding: "hr",
    "team onboarding": "hr",
});

function normalizeQuestionModule(value) {
    const raw = String(value || "").trim().toLowerCase();
    if (!raw) return "";
    const prefix = raw.split(".")[0];
    return TOPIC_TO_QUESTION_MODULE[raw] || TOPIC_TO_QUESTION_MODULE[prefix] || "";
}

function getModuleQuestionPool(translate) {
    return {
        sale: [
            translate("How do pricelists and discounts work in Sales?"),
            translate("How do I convert a quotation into a sales order and invoice it?"),
        ],
        crm: [
            translate("How do I set up CRM stages for my team?"),
            translate("How do I convert a lead into an opportunity and schedule activities?"),
        ],
        stock: [
            translate("How do internal transfers and storage locations work in Inventory?"),
            translate("How do I check stock levels and configure reordering rules?"),
        ],
        purchase: [
            translate("How do I create an RFQ and turn it into a Purchase Order?"),
            translate("How do vendor pricelists and three-way matching work in Purchase?"),
        ],
        project: [
            translate("How do I track tasks, stages, and timesheets in Project?"),
            translate("How do I enable billable timesheets on a project?"),
        ],
        account: [
            translate("How do I create, post, and register payment on a customer invoice?"),
            translate("How do taxes, journals, and bank reconciliation work in Accounting?"),
        ],
        hr: [
            translate("How do I organize departments, job positions, and managers in Employees?"),
            translate("How do I manage employee onboarding and approval workflows?"),
        ],
        general: [
            translate("How do I search, filter, and group records efficiently in Odoo?"),
            translate("How do I schedule activities and mention teammates in the chatter?"),
        ],
    };
}

function buildDynamicQuestionItems({
    currentModule = "",
    selectedTopics = [],
    state = {},
    translate = (text) => text,
    rotationSeed = 0,
}) {
    const pool = getModuleQuestionPool(translate);
    const activeMod = normalizeQuestionModule(currentModule);
    const topicMods = selectedTopics
        .map((t) => normalizeQuestionModule(t))
        .filter(Boolean);
    const orderedModules = [];
    const pushUnique = (mod) => {
        if (mod && pool[mod] && !orderedModules.includes(mod)) {
            orderedModules.push(mod);
        }
    };
    pushUnique(activeMod);
    topicMods.forEach(pushUnique);
    ["sale", "crm", "stock", "purchase", "project", "account", "hr", "general"].forEach(pushUnique);

    const seed = Number.isFinite(rotationSeed) ? Math.abs(Math.floor(rotationSeed)) : 0;
    const pickedTitles = [translate("What can I do on this screen?")];
    const addTitle = (title) => {
        if (title && !pickedTitles.includes(title) && pickedTitles.length < 3) {
            pickedTitles.push(title);
        }
    };

    if (activeMod && pool[activeMod]?.length) {
        const list = pool[activeMod];
        addTitle(list[seed % list.length]);
    }

    const preferredOtherMods = [...new Set(topicMods)].filter(
        (m) => m !== activeMod && pool[m]
    );
    const fallbackMods = [
        "sale",
        "crm",
        "stock",
        "purchase",
        "project",
        "account",
        "hr",
        "general",
    ].filter((m) => m !== activeMod && !preferredOtherMods.includes(m));

    for (const bucket of [preferredOtherMods, fallbackMods]) {
        for (let i = 0; i < bucket.length && pickedTitles.length < 3; i += 1) {
            const mod = bucket[(seed + i) % bucket.length];
            const list = pool[mod];
            if (list?.length) {
                addTitle(list[(seed + i) % list.length]);
            }
        }
    }

    // Fill any remaining slot from active module's second question or general pool
    for (const mod of orderedModules) {
        for (const title of pool[mod] || []) {
            addTitle(title);
            if (pickedTitles.length >= 3) break;
        }
        if (pickedTitles.length >= 3) break;
    }

    return pickedTitles.map((title, idx) => ({
        id: "question",
        completed: state.question === true,
        featured: !state.question && idx === 0,
        title,
        subtitle:
            idx === 0
                ? translate("Understand this page and its purpose")
                : translate("Get step-by-step help for this screen"),
        ctaLabel: translate("Ask"),
        action: "ask_question",
        prompt:
            idx === 0
                ? translate("Which Odoo screen am I on, and what is it used for?")
                : title,
    }));
}

export function buildFeatureQuestWelcome(
    profile,
    translate = (text) => text,
    {
        catalog = ONBOARDING_TOPIC_META,
        questState = null,
        currentModule = "",
        rotationSeed = 0,
    } = {}
) {
    const state = questState || createEmptyFeatureQuestState();
    const progress = getFeatureQuestProgress(state);
    const firstName = extractOnboardingFirstName(profile?.fullName ?? profile?.full_name);
    const { primaryExercise } = pickPrimaryTopicAndExercise(profile, catalog);

    const leadText = firstName
        ? translate("Welcome, **%s**! Learn Odoo by doing — start a live exercise below or ask any question about this screen.").replace(
              "%s",
              firstName
          )
        : translate("Welcome! Learn Odoo by doing — start a live exercise below or ask any question about this screen.");

    const selectedTopics = normalizeSelectedTopics(profile?.topics, catalog);
    const topicIds = selectedTopics.length ? selectedTopics : (catalog || ONBOARDING_TOPIC_META).map((item) => item.id);
    const exerciseItems = topicIds.flatMap((topicId) => {
        const meta = (catalog || ONBOARDING_TOPIC_META).find((item) => item.id === topicId);
        return (meta?.exercises || []).map((exercise) => ({
            id: "exercise",
            completed: state.exercise === true,
            featured: !state.exercise,
            title: exercise.titleLocalized ? exercise.title : translate(exercise.title),
            subtitle: exercise.goal
                ? exercise.goalLocalized
                    ? exercise.goal
                    : translate(exercise.goal)
                : exercise.promptLocalized
                  ? exercise.prompt
                  : translate(exercise.prompt),
            module: translate(topicId),
            steps: exercise.steps,
            ctaLabel: state.exercise ? translate("Again") : translate("Start"),
            action: "start_exercise",
            exerciseCode: exercise.code || "",
            prompt: exercise.promptLocalized ? (exercise.prompt || "") : translate(exercise.prompt || ""),
            ...(exercise.learningPathId
                ? {
                      learningPathId: exercise.learningPathId,
                      learningPathLabel: exercise.learningPathLabel || null,
                  }
                : {}),
            ...(exercise.missionOrder ? { missionOrder: exercise.missionOrder } : {}),
            ...(exercise.nextExerciseId ? { nextExerciseId: exercise.nextExerciseId } : {}),
        }));
    });
    const questionItems = buildDynamicQuestionItems({
        currentModule,
        selectedTopics,
        state,
        translate,
        rotationSeed,
    });
    const guidedExercises = exerciseItems.length ? exerciseItems : [{
        id: "exercise", completed: state.exercise === true, featured: !state.exercise,
        title: translate("Run a guided Odoo exercise"),
        subtitle: translate("Step-by-step walkthrough with live spotlights"),
        ctaLabel: state.exercise ? translate("Again") : translate("Start"),
        action: "start_exercise",
        exerciseCode: primaryExercise?.code || "",
        prompt: primaryExercise?.prompt || "",
    }];

    return {
        eyebrow: translate("Explore Odoo Tutor"),
        progressLabel: translate("%s / %s tried")
            .replace("%s", String(progress.completedCount))
            .replace("%s", String(progress.totalCount)),
        progressPercent: progress.progressPercent,
        completedCount: progress.completedCount,
        totalCount: progress.totalCount,
        leadText,
        items: [
            ...guidedExercises,
            ...questionItems,
        ],
        exerciseItems: guidedExercises,
        questionItems,
    };
}
