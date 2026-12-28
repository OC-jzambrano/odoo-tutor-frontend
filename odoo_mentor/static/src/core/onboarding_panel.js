/** @odoo-module **/

export const ONBOARDING_APP_DIRECTORY = [
    {
        id: "Sales",
        module: "sales",
        aliases: ["sales", "sale", "sale_management"],
        code: "SA",
        iconUrl: "/sale_management/static/description/icon.png",
        subtitle: "Quotes & orders",
    },
    {
        id: "CRM",
        module: "crm",
        aliases: ["crm"],
        code: "CR",
        iconUrl: "/crm/static/description/icon.png",
        subtitle: "Leads & pipeline",
    },
    {
        id: "Inventory",
        module: "inventory",
        aliases: ["inventory", "stock"],
        code: "IN",
        iconUrl: "/stock/static/description/icon.png",
        subtitle: "Stock & routes",
    },
    {
        id: "Purchase",
        module: "purchase",
        aliases: ["purchase"],
        code: "PU",
        iconUrl: "/purchase/static/description/icon.png",
        subtitle: "RFQs & vendors",
    },
    {
        id: "Project",
        module: "project_management",
        aliases: ["project_management", "project"],
        code: "PR",
        iconUrl: "/project/static/description/icon.png",
        subtitle: "Tasks & stages",
    },
    {
        id: "Accounting",
        module: "accounting",
        aliases: ["accounting", "account", "account_accountant"],
        code: "AC",
        iconUrl: "/account/static/description/icon.png",
        subtitle: "Invoices & bank",
    },
    {
        id: "Manufacturing",
        module: "manufacturing",
        aliases: ["manufacturing", "mrp"],
        code: "MF",
        iconUrl: "/mrp/static/description/icon.png",
        subtitle: "BOMs & orders",
    },
    {
        id: "Team Onboarding",
        module: "hr",
        aliases: ["hr", "team_onboarding"],
        code: "TO",
        iconUrl: "/hr/static/description/icon.png",
        subtitle: "Custom flows",
    },
];

// Verified fallback catalog: strictly matches published exercises in the tutor DB.
// When the backend supplies live `available_exercises`, `resolveOnboardingTopicCatalog`
// dynamically builds the catalog from the database instead of this fallback.
export const ONBOARDING_TOPIC_META = [
    {
        id: "Sales",
        module: "sales",
        code: "SA",
        iconUrl: "/sale_management/static/description/icon.png",
        subtitle: "Quotes & orders",
        exerciseCode: "ex-sales-create-b2b-sales-quotation",
        sampleExercise: "Create a B2B sales quotation from scratch",
        samplePrompt: "How to create a sales quotation from scratch for a new B2B customer?",
        sampleSteps: 15,
        exercises: [
            {
                code: "ex-sales-create-b2b-sales-quotation",
                title: "Create a B2B sales quotation from scratch",
                prompt: "How to create a sales quotation from scratch for a new B2B customer?",
                steps: 15,
            },
            {
                code: "ex-sales-configure-customer-with-delivery-and-invoice-address",
                title: "Configure separate delivery & invoice addresses",
                prompt: "How to configure a customer with separate delivery and invoice addresses?",
                steps: 15,
            },
            {
                code: "ex-sales-create-quotation-with-line-discounts",
                title: "Apply percentage discounts on quotation lines",
                prompt: "How to enable line discounts in Sales settings and apply a percentage discount directly on quotation lines?",
                steps: 12,
            },
        ],
    },
    {
        id: "CRM",
        module: "crm",
        code: "CR",
        iconUrl: "/crm/static/description/icon.png",
        subtitle: "Leads & pipeline",
        exerciseCode: "ex-crm-create-opportunity-manual",
        sampleExercise: "Create and qualify a CRM opportunity",
        samplePrompt: "How to manually create an opportunity in Odoo CRM?",
        sampleSteps: 8,
        exercises: [
            {
                code: "ex-crm-create-opportunity-manual",
                title: "Create and qualify a CRM opportunity",
                prompt: "How to manually create an opportunity in Odoo CRM?",
                steps: 8,
            },
            {
                code: "ex-crm-activities-management",
                title: "Configure and manage activities in Odoo CRM",
                prompt: "How to configure and manage activities in Odoo CRM?",
                steps: 21,
            },
            {
                code: "ex-crm-define-pipeline-stages",
                title: "Define and configure CRM pipeline stages",
                prompt: "How to define, configure, and validate pipeline stages in Odoo CRM?",
                steps: 7,
            },
        ],
    },
    {
        id: "Inventory",
        module: "inventory",
        code: "IN",
        iconUrl: "/stock/static/description/icon.png",
        subtitle: "Stock & routes",
        exerciseCode: "ex-inventory-adjust-stock-with-inventory-count",
        sampleExercise: "Adjust stock with an inventory count",
        samplePrompt: "How to adjust stock with an inventory count?",
        sampleSteps: 8,
        exercises: [
            {
                code: "ex-inventory-adjust-stock-with-inventory-count",
                title: "Adjust stock with an inventory count",
                prompt: "How to adjust stock with an inventory count?",
                steps: 8,
            },
            {
                code: "ex-inventory-configure-replenishment-manufacture",
                title: "Create a replenishment rule",
                prompt: "How to create a replenishment rule?",
                steps: 5,
            },
            {
                code: "ex-inventory-create-storable-product",
                title: "Create a storable product with price & cost",
                prompt: "How to create a product configured as inventory-tracked goods, with a sales price and a cost?",
                steps: 8,
            },
        ],
    },
    {
        id: "Purchase",
        module: "purchase",
        code: "PU",
        iconUrl: "/purchase/static/description/icon.png",
        subtitle: "RFQs & vendors",
        exerciseCode: "ex-purchase-merge-rfqs",
        sampleExercise: "Merge two RFQs into one purchase order",
        samplePrompt: "How to merge two RFQs into one purchase order?",
        sampleSteps: 18,
        exercises: [
            {
                code: "ex-purchase-merge-rfqs",
                title: "Merge two RFQs into one purchase order",
                prompt: "How to merge two RFQs into one purchase order?",
                steps: 18,
            },
            {
                code: "ex-purchase-configure-product-warnings",
                title: "Configure purchase warnings on products",
                prompt: "How to configure purchase warnings on products?",
                steps: 14,
            },
            {
                code: "ex-purchase-blanket-order",
                title: "Create a vendor blanket order and RFQ",
                prompt: "How to create a blanket order with a vendor, set validity dates and product lines, then generate and confirm an RFQ from it?",
                steps: 15,
            },
        ],
    },
    {
        id: "Project",
        module: "project_management",
        code: "PR",
        iconUrl: "/project/static/description/icon.png",
        subtitle: "Tasks & stages",
        exerciseCode: "ex-project-configure-task-dependencies",
        sampleExercise: "Configure task dependencies in Odoo Project",
        samplePrompt: "How to configure task dependencies in Odoo Project?",
        sampleSteps: 11,
        exercises: [
            {
                code: "ex-project-configure-task-dependencies",
                title: "Configure task dependencies in Odoo Project",
                prompt: "How to configure task dependencies in Odoo Project?",
                steps: 11,
            },
            {
                code: "project_management-ex-project-view-and-filter-all-tasks-by-01",
                title: "View and filter tasks by stage & assignee",
                prompt: "How to view and filter all tasks by stage and assignee in Odoo Project?",
                steps: 30,
            },
            {
                code: "project_management-ex-project-learn-how-to-invoice-tasks-based-02",
                title: "Invoice tasks based on completed deliverables",
                prompt: "How to invoice tasks based on objectives with completed deliverables?",
                steps: 47,
            },
        ],
    },
];

export const ONBOARDING_TOPICS = ONBOARDING_TOPIC_META.map((item) => item.id);

export const ONBOARDING_ROLES = [
    { value: "operations", label: "Operations / Admin" },
    { value: "sales", label: "Sales / CRM" },
    { value: "finance", label: "Accounting / Finance" },
    { value: "inventory", label: "Inventory / Logistics" },
    { value: "consultant", label: "Odoo Consultant / IT" },
    { value: "founder", label: "Founder / Manager" },
    { value: "other", label: "Other" },
];

export const ONBOARDING_ODOO_VERSIONS = [
    { value: "20", label: "Odoo 20" },
    { value: "19", label: "Odoo 19" },
    { value: "18", label: "Odoo 18" },
    { value: "17", label: "Odoo 17" },
    { value: "16", label: "Odoo 16" },
    { value: "older", label: "Older than Odoo 16" },
    { value: "not_using_yet", label: "Not using Odoo yet" },
    { value: "not_sure", label: "Not sure" },
];

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const VISITOR_ID_PATTERN = /^[A-Za-z0-9_-]{8,64}$/;
const ONBOARDING_VISITOR_STORAGE_KEY = "odoo_tutor.onboarding_visitor_id";
const ALLOWED_ROLES = new Set(ONBOARDING_ROLES.map((item) => item.value));
const ALLOWED_ODOO_VERSIONS = new Set(ONBOARDING_ODOO_VERSIONS.map((item) => item.value));
const APP_BY_ALIAS = new Map();
for (const app of ONBOARDING_APP_DIRECTORY) {
    APP_BY_ALIAS.set(app.id.toLowerCase(), app);
    APP_BY_ALIAS.set(app.module.toLowerCase(), app);
    for (const alias of app.aliases || []) {
        APP_BY_ALIAS.set(String(alias).toLowerCase(), app);
    }
}
const STATIC_META_BY_ID = new Map(ONBOARDING_TOPIC_META.map((item) => [item.id, item]));

function generateVisitorToken() {
    try {
        if (globalThis.crypto && typeof globalThis.crypto.randomUUID === "function") {
            return globalThis.crypto.randomUUID();
        }
    } catch {
        // Fall back to timestamp + random hex below.
    }
    const rand = Math.random().toString(16).slice(2, 14);
    const ts = Date.now().toString(16);
    return `v_${ts}_${rand}`.slice(0, 48);
}

export function getOrCreateOnboardingVisitorId(storage = null) {
    let targetStorage = storage;
    if (!targetStorage) {
        try {
            targetStorage = globalThis.sessionStorage || null;
        } catch {
            targetStorage = null;
        }
    }
    try {
        const existing = targetStorage?.getItem?.(ONBOARDING_VISITOR_STORAGE_KEY);
        if (typeof existing === "string" && VISITOR_ID_PATTERN.test(existing.trim())) {
            return existing.trim();
        }
    } catch {
        // Ignore storage read errors.
    }
    const fresh = generateVisitorToken();
    try {
        targetStorage?.setItem?.(ONBOARDING_VISITOR_STORAGE_KEY, fresh);
    } catch {
        // Ignore storage write errors (e.g., restricted iframe/private mode).
    }
    return fresh;
}

function cleanField(value, maxLength = 160) {
    return String(value || "")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, maxLength);
}

function normalizePromptFromExercise(raw) {
    const explicitPrompt = cleanField(raw?.prompt, 240);
    if (explicitPrompt) return explicitPrompt;
    const goal = cleanField(raw?.goal || raw?.title, 220);
    if (!goal) return "";
    const capitalized = goal.charAt(0).toUpperCase() + goal.slice(1);
    return capitalized.endsWith("?") ? capitalized : `${capitalized}?`;
}

function normalizeTitleFromExercise(raw) {
    const title = cleanField(raw?.title, 120);
    if (title) return title;
    const goal = cleanField(raw?.goal, 120).replace(/^how to\s+/i, "");
    if (!goal) return "";
    return goal.charAt(0).toUpperCase() + goal.slice(1);
}

function getEffectiveCatalog(catalog) {
    return Array.isArray(catalog) && catalog.length ? catalog : ONBOARDING_TOPIC_META;
}

function getCatalogIndex(catalog) {
    const effective = getEffectiveCatalog(catalog);
    const byId = new Map();
    for (const item of effective) {
        if (item?.id) byId.set(item.id, item);
    }
    return { list: effective, byId };
}

const SUPPORTED_CATALOG_LANGS = new Set(["en", "es"]);

function normalizeCatalogLang(rawLang) {
    if (typeof rawLang !== "string") return null;
    const clean = rawLang.trim().toLowerCase().replace(/-/g, "_");
    if (!clean) return null;
    const primary = clean.split("_")[0];
    return SUPPORTED_CATALOG_LANGS.has(primary) ? primary : "en";
}

function resolveLocalizedExerciseText(raw, targetLang) {
    const lang = normalizeCatalogLang(targetLang);
    const rawLang = normalizeCatalogLang(raw?.lang || raw?.language);
    const trans =
        lang && raw?.translations && typeof raw.translations === "object"
            ? raw.translations[lang]
            : null;
    const localizedTitle = lang
        ? cleanField(trans?.title ?? raw?.[`title_${lang}`], 120)
        : "";
    const localizedPrompt = lang
        ? cleanField(trans?.prompt ?? raw?.[`prompt_${lang}`], 240)
        : "";
    const localizedGoal = lang
        ? cleanField(trans?.goal ?? raw?.[`goal_${lang}`], 300)
        : "";

    const isRecordLocalized = Boolean(lang && lang !== "en" && rawLang && rawLang === lang);
    const titleLocalized = Boolean(localizedTitle || isRecordLocalized);
    const promptLocalized = Boolean(localizedPrompt || isRecordLocalized);
    const goalLocalized = Boolean(localizedGoal || isRecordLocalized);

    const baseTitle = localizedTitle || normalizeTitleFromExercise(raw);
    const basePrompt =
        localizedPrompt ||
        normalizePromptFromExercise(
            localizedTitle || localizedGoal
                ? { ...raw, title: localizedTitle || raw?.title, goal: localizedGoal || raw?.goal }
                : raw
        );

    return {
        title: baseTitle,
        prompt: basePrompt,
        goal: localizedGoal || cleanField(raw?.goal || raw?.description || raw?.summary, 300),
        titleLocalized,
        promptLocalized,
        goalLocalized,
    };
}

export function resolveOnboardingTopicCatalog(availableExercises = null, { lang = null } = {}) {
    if (!Array.isArray(availableExercises) || !availableExercises.length) {
        return ONBOARDING_TOPIC_META;
    }

    const targetLang = normalizeCatalogLang(lang);
    const grouped = new Map();
    for (const raw of availableExercises) {
        if (!raw || typeof raw !== "object") continue;
        const moduleKey = cleanField(raw.module || raw.topic, 80).toLowerCase();
        const app = APP_BY_ALIAS.get(moduleKey);
        if (!app) continue;

        const code = cleanField(raw.exercise_code || raw.code || raw.import_exercise_id, 120);
        const resolvedText = resolveLocalizedExerciseText(raw, targetLang);
        const {
            title,
            prompt,
            goal,
            titleLocalized,
            promptLocalized,
            goalLocalized,
        } = resolvedText;
        if (!title || !prompt) continue;

        const rawSteps = Number(raw.step_count ?? raw.steps);
        const steps = Number.isFinite(rawSteps) && rawSteps > 0 ? Math.round(rawSteps) : 1;

        if (!grouped.has(app.id)) {
            grouped.set(app.id, { app, exercises: [], seenCodes: new Set() });
        }
        const bucket = grouped.get(app.id);
        const dedupeKey = code || title.toLowerCase();
        if (bucket.seenCodes.has(dedupeKey)) continue;
        bucket.seenCodes.add(dedupeKey);

        // Resolve each field independently so partial backend localization (e.g., prompt_es
        // without title_es) never disables translation of the remaining unlocalized fields.
        const staticTopic = STATIC_META_BY_ID.get(app.id);
        const curated = code
            ? (staticTopic?.exercises || []).find((ex) => ex.code === code)
            : null;

        const learningPathId = cleanField(raw.learning_path_id, 120) || null;
        const rawMissionOrder = raw.mission_order;
        const missionOrder =
            typeof rawMissionOrder === "number" &&
            Number.isInteger(rawMissionOrder) &&
            rawMissionOrder > 0
                ? rawMissionOrder
                : null;
        const nextExerciseId = cleanField(raw.next_exercise_id, 160) || null;
        const learningPathLabel = learningPathId
            ? learningPathId
                  .replace(/^path[-_]/i, "")
                  .split(/[-_]+/)
                  .filter(Boolean)
                  .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
                  .join(" ")
            : null;

        bucket.exercises.push({
            code: code || dedupeKey,
            title: titleLocalized ? title : curated?.title || title,
            prompt: promptLocalized ? prompt : curated?.prompt || prompt,
            steps,
            goal: goalLocalized ? goal : curated ? "" : goal,
            titleLocalized,
            promptLocalized,
            goalLocalized,
            ...(learningPathId ? { learningPathId, learningPathLabel } : {}),
            ...(missionOrder ? { missionOrder } : {}),
            ...(nextExerciseId ? { nextExerciseId } : {}),
        });
    }

    const resolved = [];
    for (const app of ONBOARDING_APP_DIRECTORY) {
        const bucket = grouped.get(app.id);
        if (!bucket || !bucket.exercises.length) continue;

        // Keep curated starter exercise first when present in the live DB list.
        const staticTopic = STATIC_META_BY_ID.get(app.id);
        const preferredOrder = new Map(
            (staticTopic?.exercises || []).map((ex, idx) => [ex.code, idx])
        );
        bucket.exercises.sort((a, b) => {
            const rankA = preferredOrder.has(a.code) ? preferredOrder.get(a.code) : 999;
            const rankB = preferredOrder.has(b.code) ? preferredOrder.get(b.code) : 999;
            if (rankA !== rankB) return rankA - rankB;
            return a.steps - b.steps;
        });

        const primary = bucket.exercises[0];
        resolved.push({
            id: app.id,
            module: app.module,
            code: app.code,
            iconUrl: app.iconUrl,
            subtitle: app.subtitle,
            exerciseCode: primary.code,
            sampleExercise: primary.title,
            samplePrompt: primary.prompt,
            sampleSteps: primary.steps,
            sampleLocalized: Boolean(primary.titleLocalized),
            exercises: bucket.exercises.slice(0, 5),
        });
    }

    return resolved.length ? resolved : ONBOARDING_TOPIC_META;
}

export function createEmptyOnboardingForm() {
    return {
        email: "",
        fullName: "",
        phone: "",
        company: "",
        role: "",
        odooVersion: "",
        topics: [],
    };
}

export function normalizeSelectedTopics(topics, catalog = ONBOARDING_TOPIC_META) {
    if (!Array.isArray(topics)) return [];
    const { byId } = getCatalogIndex(catalog);
    const seen = new Set();
    const cleaned = [];
    for (const raw of topics) {
        const topic = cleanField(raw, 80);
        if (!topic || !byId.has(topic) || seen.has(topic)) continue;
        seen.add(topic);
        cleaned.push(topic);
    }
    return cleaned;
}

export function toggleOnboardingTopic(topics, topic, catalog = ONBOARDING_TOPIC_META) {
    const { byId } = getCatalogIndex(catalog);
    const current = normalizeSelectedTopics(topics, catalog);
    if (!byId.has(topic)) return current;
    if (current.includes(topic)) {
        return current.filter((item) => item !== topic);
    }
    return [...current, topic];
}

export function getOnboardingPreviewExercise(topics, catalog = ONBOARDING_TOPIC_META) {
    const { byId } = getCatalogIndex(catalog);
    const cleaned = normalizeSelectedTopics(topics, catalog);
    if (!cleaned.length) return null;
    const primary = byId.get(cleaned[0]);
    if (!primary) return null;
    return {
        topic: primary.id,
        exerciseCode: primary.exerciseCode || primary.exercises?.[0]?.code || "",
        title: primary.sampleExercise,
        prompt: primary.samplePrompt,
        steps: primary.sampleSteps,
        ...(primary.sampleLocalized ? { localized: true } : {}),
        extraCount: Math.max(0, cleaned.length - 1),
    };
}

export function extractOnboardingFirstName(fullName) {
    const cleaned = cleanField(fullName, 160);
    if (!cleaned) return "";
    return cleaned.split(" ")[0].slice(0, 40);
}

function getTopicExercises(meta) {
    if (!meta) return [];
    if (Array.isArray(meta.exercises) && meta.exercises.length) {
        return meta.exercises;
    }
    if (meta.sampleExercise && meta.samplePrompt) {
        return [
            {
                code: meta.exerciseCode || meta.id.toLowerCase(),
                title: meta.sampleExercise,
                prompt: meta.samplePrompt,
                steps: meta.sampleSteps || 1,
            },
        ];
    }
    return [];
}

export function buildOnboardingWelcomeSuggestion(
    form,
    translate = (text) => text,
    { catalog = ONBOARDING_TOPIC_META, allowGenericFallback = false, maxSuggestions = 3 } = {}
) {
    const source = form && typeof form === "object" ? form : {};
    const { list, byId } = getCatalogIndex(catalog);
    const topics = normalizeSelectedTopics(source.topics, list);
    if (!topics.length && !allowGenericFallback) return null;

    const firstName = extractOnboardingFirstName(source.fullName ?? source.full_name);
    const greeting = firstName
        ? translate("Welcome, **%s**!").replace("%s", firstName)
        : translate("Your workspace is ready!");

    const limit = Math.max(1, Math.min(5, Number(maxSuggestions) || 3));
    const chosenEntries = [];
    const seenCodes = new Set();

    const pushExercise = (meta, ex) => {
        if (!meta || !ex || chosenEntries.length >= limit) return;
        const code = ex.code || ex.title;
        if (seenCodes.has(code)) return;
        seenCodes.add(code);
        chosenEntries.push({ meta, ex });
    };

    if (topics.length) {
        // First pass: primary real DB exercise for each selected topic.
        for (const topic of topics) {
            const meta = byId.get(topic);
            const listForTopic = getTopicExercises(meta);
            if (listForTopic.length) pushExercise(meta, listForTopic[0]);
        }
        // Second pass: if user selected fewer topics than `limit` (e.g. 1 topic),
        // fill remaining slots with additional real DB exercises from those same topics.
        for (const topic of topics) {
            if (chosenEntries.length >= limit) break;
            const meta = byId.get(topic);
            for (const ex of getTopicExercises(meta).slice(1)) {
                pushExercise(meta, ex);
            }
        }
    } else {
        // Zero-message empty chat without onboarding topics: suggest top verified DB starters.
        for (const meta of list) {
            if (chosenEntries.length >= limit) break;
            const listForTopic = getTopicExercises(meta);
            if (listForTopic.length) pushExercise(meta, listForTopic[0]);
        }
    }

    const quickReplies = chosenEntries.map(({ meta, ex }, index) => ({
        id: `onboarding_${String(meta.code || meta.id).toLowerCase()}_${index}`,
        exerciseCode: ex.code,
        label: ex.titleLocalized ? ex.title : translate(ex.title),
        message: ex.promptLocalized ? ex.prompt : translate(ex.prompt),
        variant: index === 0 ? "primary" : "secondary",
    }));

    if (!quickReplies.length) return null;

    const promptLine = topics.length
        ? translate(
              "Here is your first suggested guided exercise for **%s** — click below to start right away, or ask me anything in Odoo:"
          ).replace("%s", formatTopicList(topics.slice(0, 3).map((topic) => translate(topic))))
        : translate(
              "Here are some guided exercises you can try right now — click below to start right away, or ask me anything in Odoo:"
          );

    return {
        text: `${greeting} ${promptLine}`,
        quickReplies,
        personalized: topics.length > 0,
    };
}

export function buildEmptyChatWelcomeSuggestion(
    profile,
    translate = (text) => text,
    { catalog = ONBOARDING_TOPIC_META, maxSuggestions = 3 } = {}
) {
    return buildOnboardingWelcomeSuggestion(profile, translate, {
        catalog,
        allowGenericFallback: true,
        maxSuggestions,
    });
}

export function isGenericIdleWelcomeText(text) {
    const normalized = String(text || "")
        .replace(/[’‘`]/g, "'")
        .replace(/\s+/g, " ")
        .trim()
        .toLowerCase();
    if (!normalized) return false;
    return (
        (normalized.includes("hi, i'm odoo tutor") &&
            normalized.includes("what would you like to do first?")) ||
        (normalized.includes("hola, soy odoo tutor") &&
            normalized.includes("qué te gustaría hacer primero?")) ||
        normalized ===
            "welcome back. do you want to continue where you left off or start something new?" ||
        normalized ===
            "bienvenido de nuevo. ¿quieres continuar donde lo dejaste o empezar algo nuevo?"
    );
}

export function isOnlyGenericWelcomeHistory(messages) {
    if (!Array.isArray(messages) || messages.length === 0) return true;
    let sawNonEmpty = false;
    for (const entry of messages) {
        if (!entry || typeof entry !== "object") continue;
        const text = String(entry.text || "").trim();
        if (!text) continue;
        sawNonEmpty = true;
        if (entry.role === "user") return false;
        if (!isGenericIdleWelcomeText(text)) return false;
    }
    return sawNonEmpty || messages.length === 0;
}

export function shouldShowEmptyChatSuggestion({
    onboardingOverlayVisible = false,
    showRecorderPanel = false,
    processActive = false,
    proactiveLaunchActive = false,
    hasRealChatMessages = false,
    hasPendingHistoryMessages = false,
    hasPendingTutorMessages = false,
} = {}) {
    return (
        !onboardingOverlayVisible &&
        !showRecorderPanel &&
        !processActive &&
        !proactiveLaunchActive &&
        !hasRealChatMessages &&
        !hasPendingHistoryMessages &&
        !hasPendingTutorMessages
    );
}

export function isOnboardingFormReady(form, catalog = ONBOARDING_TOPIC_META) {
    return validateOnboardingForm(form, catalog).valid;
}

export function shouldDeferOnboardingForActiveSession({
    recorderStatus = "idle",
    showRecorderPanel = false,
    dryRunActive = false,
    processActive = false,
    proactiveLaunchActive = false,
} = {}) {
    return (
        recorderStatus === "recording" ||
        recorderStatus === "paused" ||
        Boolean(showRecorderPanel) ||
        Boolean(dryRunActive) ||
        Boolean(processActive) ||
        Boolean(proactiveLaunchActive)
    );
}

export function isOnboardingOverlayVisible({
    onboardingActive = false,
    recorderStatus = "idle",
    showRecorderPanel = false,
    dryRunActive = false,
    processActive = false,
    proactiveLaunchActive = false,
} = {}) {
    if (!onboardingActive) return false;
    return !shouldDeferOnboardingForActiveSession({
        recorderStatus,
        showRecorderPanel,
        dryRunActive,
        processActive,
        proactiveLaunchActive,
    });
}

export function buildOnboardingPayload(form, catalog = ONBOARDING_TOPIC_META) {
    const source = form && typeof form === "object" ? form : {};
    const email = cleanField(source.email, 254).toLowerCase();
    const fullName = cleanField(source.fullName ?? source.full_name, 160);
    const phone = cleanField(source.phone, 40);
    const company = cleanField(source.company, 160);
    const rawRole = cleanField(source.role, 64).toLowerCase();
    const role = ALLOWED_ROLES.has(rawRole) ? rawRole : "";
    const rawOdooVersion = cleanField(source.odooVersion ?? source.odoo_version, 32).toLowerCase();
    const odooVersion = ALLOWED_ODOO_VERSIONS.has(rawOdooVersion) ? rawOdooVersion : "";
    const topics = normalizeSelectedTopics(source.topics, catalog);

    const payload = {
        email,
        topics,
    };
    if (fullName) payload.full_name = fullName;
    if (phone) payload.phone = phone;
    if (company) payload.company = company;
    if (role) payload.role = role;
    if (odooVersion) payload.odoo_version = odooVersion;

    return payload;
}

export function validateOnboardingForm(form, catalog = ONBOARDING_TOPIC_META) {
    const payload = buildOnboardingPayload(form, catalog);
    const errors = {
        email: "",
        topics: "",
    };

    if (!payload.email) {
        errors.email = "Please enter your work email.";
    } else if (!EMAIL_PATTERN.test(payload.email)) {
        errors.email = "Please enter a valid work email.";
    }

    if (!payload.topics.length) {
        errors.topics = "Select at least one focus area to continue.";
    }

    return {
        valid: !errors.email && !errors.topics,
        errors,
        payload,
    };
}

function normalizeOnboardingProfile(rawProfile) {
    if (!rawProfile || typeof rawProfile !== "object") return null;
    const fullName = cleanField(rawProfile.fullName ?? rawProfile.full_name, 160);
    const email = cleanField(rawProfile.email, 254).toLowerCase();
    const rawOdooVersion = cleanField(rawProfile.odooVersion ?? rawProfile.odoo_version, 32).toLowerCase();
    const odooVersion = ALLOWED_ODOO_VERSIONS.has(rawOdooVersion) ? rawOdooVersion : "";
    const topics = Array.isArray(rawProfile.topics)
        ? rawProfile.topics.map((t) => cleanField(t, 80)).filter(Boolean)
        : [];
    if (!fullName && !email && !topics.length) return null;
    return {
        email,
        fullName,
        ...(odooVersion ? { odooVersion } : {}),
        topics,
    };
}

export function normalizeOnboardingStatusResponse(response) {
    if (!response || typeof response !== "object") {
        return {
            checked: true,
            needsProfile: false,
            canSkip: false,
            autoOpen: false,
            unsupported: true,
            profile: null,
            availableExercises: null,
        };
    }

    if (response.unsupported === true || response.status === 404 || response.status === 405 || response.status === 501) {
        return {
            checked: true,
            needsProfile: false,
            canSkip: false,
            autoOpen: false,
            unsupported: true,
            profile: null,
            availableExercises: null,
        };
    }

    if (response.error && response.needs_profile !== true) {
        return {
            checked: true,
            needsProfile: false,
            canSkip: false,
            autoOpen: false,
            unsupported: false,
            error: String(response.error),
            profile: null,
            availableExercises: null,
        };
    }

    const isDemo = response.is_demo === true || response.demo_mode === true;
    const exerciseCreationEnabled =
        typeof response.exercise_creation_enabled === "boolean"
            ? response.exercise_creation_enabled
            : !isDemo;
    const creatorRewardEnabled =
        typeof response.creator_reward_enabled === "boolean"
            ? response.creator_reward_enabled
            : !isDemo;
    const parsedRewardDays = Number(response.creator_reward_days);
    const creatorRewardDays = Number.isFinite(parsedRewardDays) && parsedRewardDays >= 0
        ? Math.floor(parsedRewardDays)
        : creatorRewardEnabled
          ? 15
          : 0;

    return {
        checked: true,
        needsProfile: response.needs_profile === true,
        canSkip: response.can_skip === true,
        autoOpen: response.auto_open === true,
        unsupported: false,
        isDemo,
        exerciseCreationEnabled,
        creatorRewardEnabled,
        creatorRewardDays,
        profile: normalizeOnboardingProfile(response.profile),
        availableExercises: Array.isArray(response.available_exercises)
            ? response.available_exercises
            : null,
    };
}

export function formatTopicList(topics, conjunction = "&") {
    const cleaned = Array.isArray(topics) ? topics.map((t) => cleanField(t, 80)).filter(Boolean) : [];
    if (!cleaned.length) return "";
    if (cleaned.length === 1) return cleaned[0];
    if (cleaned.length === 2) return `${cleaned[0]} ${conjunction} ${cleaned[1]}`;
    return `${cleaned.slice(0, -1).join(", ")} ${conjunction} ${cleaned[cleaned.length - 1]}`;
}

export const ONBOARDING_TRANSITION_TIMING = Object.freeze({
    cssFoldMs: 300,
    cssIrisMs: 720,
    cssRailMs: 720,
    cssCurtainMs: 620,
    cssChatRevealMs: 680,
    foldMs: 320,
    step1HoldMs: 1050,
    step2HoldMs: 1150,
    step3HoldMs: 1050,
    completeHoldMs: 550,
    curtainLiftMs: 680,
    chatRevealResetMs: 780,
    skipFoldMs: 320,
});

export function buildOnboardingTransitionSchedule(timing = ONBOARDING_TRANSITION_TIMING) {
    const t = { ...ONBOARDING_TRANSITION_TIMING, ...(timing || {}) };
    const enterStageMs = t.foldMs;
    const step2Ms = enterStageMs + t.step1HoldMs;
    const step3Ms = step2Ms + t.step2HoldMs;
    const allDoneMs = step3Ms + t.step3HoldMs;
    const exitMs = allDoneMs + t.completeHoldMs;
    const revealMs = exitMs + t.curtainLiftMs;

    return [
        { delayMs: enterStageMs, phase: "transition", step: 1, progress: 28 },
        { delayMs: step2Ms, phase: "transition", step: 2, progress: 68 },
        { delayMs: step3Ms, phase: "transition", step: 3, progress: 100 },
        { delayMs: allDoneMs, phase: "transition", step: 4, progress: 100 },
        { delayMs: exitMs, phase: "exiting", step: 4, progress: 100 },
        { delayMs: revealMs, reveal: true },
    ];
}

export function buildOnboardingPrepStepLabel(topics, translate = (text) => text, catalog = ONBOARDING_TOPIC_META) {
    const cleaned = normalizeSelectedTopics(topics, catalog);
    if (!cleaned.length) {
        return translate("Loading guided Odoo exercises");
    }
    const summary = formatTopicList(cleaned.slice(0, 2).map((topic) => translate(topic)));
    return translate("Loading %s guides").replace("%s", summary);
}

const FORCE_ONBOARDING_TRUTHY_VALUES = new Set(["1", "true", "yes", "on"]);

export function readForceOnboardingUrlFlag(locationLike = null) {
    const loc = locationLike || (typeof globalThis !== "undefined" ? globalThis.location : null);
    if (!loc) return false;
    try {
        const searchParams = new URLSearchParams(String(loc.search || ""));
        const fromSearch = String(searchParams.get("tutor_onboarding") || "").trim().toLowerCase();
        if (FORCE_ONBOARDING_TRUTHY_VALUES.has(fromSearch)) {
            return true;
        }
        const rawHash = String(loc.hash || "").replace(/^#/, "");
        if (rawHash) {
            const hashQuery = rawHash.includes("?") ? rawHash.split("?")[1] : rawHash;
            const hashParams = new URLSearchParams(hashQuery);
            const fromHash = String(hashParams.get("tutor_onboarding") || "").trim().toLowerCase();
            if (FORCE_ONBOARDING_TRUTHY_VALUES.has(fromHash)) {
                return true;
            }
        }
    } catch {
        return false;
    }
    return false;
}
