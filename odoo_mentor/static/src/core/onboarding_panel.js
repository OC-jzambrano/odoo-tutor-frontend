/** @odoo-module **/

export const ONBOARDING_TOPIC_META = [
    {
        id: "Sales",
        code: "SA",
        iconUrl: "/sale_management/static/description/icon.png",
        subtitle: "Quotes & orders",
        sampleExercise: "Create a B2B sales quotation from scratch",
        samplePrompt: "How to create a sales quotation from scratch for a new B2B customer?",
        sampleSteps: 6,
    },
    {
        id: "CRM",
        code: "CR",
        iconUrl: "/crm/static/description/icon.png",
        subtitle: "Leads & pipeline",
        sampleExercise: "Create and qualify a CRM opportunity",
        samplePrompt: "How to manually create an opportunity in Odoo CRM?",
        sampleSteps: 5,
    },
    {
        id: "Inventory",
        code: "IN",
        iconUrl: "/stock/static/description/icon.png",
        subtitle: "Stock & routes",
        sampleExercise: "Adjust stock with an inventory count",
        samplePrompt: "How to adjust stock with an inventory count?",
        sampleSteps: 5,
    },
    {
        id: "Purchase",
        code: "PU",
        iconUrl: "/purchase/static/description/icon.png",
        subtitle: "RFQs & vendors",
        sampleExercise: "Merge two RFQs into one purchase order",
        samplePrompt: "How to merge two RFQs into one purchase order?",
        sampleSteps: 5,
    },
    {
        id: "Accounting",
        code: "AC",
        iconUrl: "/account/static/description/icon.png",
        subtitle: "Invoices & bank",
        sampleExercise: "Confirm a customer invoice and register payment",
        samplePrompt: "How to confirm a customer invoice and register payment in Odoo Accounting?",
        sampleSteps: 4,
    },
    {
        id: "Project",
        code: "PR",
        iconUrl: "/project/static/description/icon.png",
        subtitle: "Tasks & stages",
        sampleExercise: "Configure task dependencies in Odoo Project",
        samplePrompt: "How to configure task dependencies in Odoo Project?",
        sampleSteps: 5,
    },
    {
        id: "Manufacturing",
        code: "MF",
        iconUrl: "/mrp/static/description/icon.png",
        subtitle: "BOMs & orders",
        sampleExercise: "Plan and complete a manufacturing order",
        samplePrompt: "How to plan and complete a manufacturing order in Odoo Manufacturing?",
        sampleSteps: 6,
    },
    {
        id: "Team Onboarding",
        code: "TO",
        iconUrl: "/hr/static/description/icon.png",
        subtitle: "Custom flows",
        sampleExercise: "Record a custom guided walkthrough for your team",
        samplePrompt: "How can I record a custom guided exercise for my team?",
        sampleSteps: 4,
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

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const VISITOR_ID_PATTERN = /^[A-Za-z0-9_-]{8,64}$/;
const ONBOARDING_VISITOR_STORAGE_KEY = "odoo_tutor.onboarding_visitor_id";
const ALLOWED_TOPICS = new Set(ONBOARDING_TOPICS);
const TOPIC_META_BY_ID = new Map(ONBOARDING_TOPIC_META.map((item) => [item.id, item]));
const ALLOWED_ROLES = new Set(ONBOARDING_ROLES.map((item) => item.value));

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

export function createEmptyOnboardingForm() {
    return {
        email: "",
        fullName: "",
        phone: "",
        company: "",
        role: "",
        topics: [],
    };
}

export function normalizeSelectedTopics(topics) {
    if (!Array.isArray(topics)) return [];
    const seen = new Set();
    const cleaned = [];
    for (const raw of topics) {
        const topic = cleanField(raw, 80);
        if (!topic || !ALLOWED_TOPICS.has(topic) || seen.has(topic)) continue;
        seen.add(topic);
        cleaned.push(topic);
    }
    return cleaned;
}

export function toggleOnboardingTopic(topics, topic) {
    const current = normalizeSelectedTopics(topics);
    if (!ALLOWED_TOPICS.has(topic)) return current;
    if (current.includes(topic)) {
        return current.filter((item) => item !== topic);
    }
    return [...current, topic];
}

export function getOnboardingPreviewExercise(topics) {
    const cleaned = normalizeSelectedTopics(topics);
    if (!cleaned.length) return null;
    const primary = TOPIC_META_BY_ID.get(cleaned[0]);
    if (!primary) return null;
    return {
        topic: primary.id,
        title: primary.sampleExercise,
        prompt: primary.samplePrompt,
        steps: primary.sampleSteps,
        extraCount: Math.max(0, cleaned.length - 1),
    };
}

export function extractOnboardingFirstName(fullName) {
    const cleaned = cleanField(fullName, 160);
    if (!cleaned) return "";
    return cleaned.split(" ")[0].slice(0, 40);
}

export function buildOnboardingWelcomeSuggestion(form, translate = (text) => text) {
    const source = form && typeof form === "object" ? form : {};
    const topics = normalizeSelectedTopics(source.topics);
    if (!topics.length) return null;

    const firstName = extractOnboardingFirstName(source.fullName ?? source.full_name);
    const topicSummary = formatTopicList(
        topics.slice(0, 3).map((topic) => translate(topic))
    );

    const greeting = firstName
        ? translate("Welcome, **%s**!").replace("%s", firstName)
        : translate("Your workspace is ready!");
    const promptLine = translate(
        "Here is your first suggested guided exercise for **%s** — click below to start right away, or ask me anything in Odoo:"
    ).replace("%s", topicSummary);

    const quickReplies = topics
        .slice(0, 3)
        .map((topic, index) => {
            const meta = TOPIC_META_BY_ID.get(topic);
            if (!meta) return null;
            return {
                id: `onboarding_${meta.code.toLowerCase()}_${index}`,
                label: translate(meta.sampleExercise),
                message: meta.samplePrompt,
                variant: index === 0 ? "primary" : "secondary",
            };
        })
        .filter(Boolean);

    if (!quickReplies.length) return null;

    return {
        text: `${greeting} ${promptLine}`,
        quickReplies,
    };
}

export function isOnboardingFormReady(form) {
    return validateOnboardingForm(form).valid;
}

export function shouldDeferOnboardingForActiveSession({
    recorderStatus = "idle",
    showRecorderPanel = false,
    dryRunActive = false,
    processActive = false,
} = {}) {
    return (
        recorderStatus === "recording" ||
        recorderStatus === "paused" ||
        Boolean(showRecorderPanel) ||
        Boolean(dryRunActive) ||
        Boolean(processActive)
    );
}

export function isOnboardingOverlayVisible({
    onboardingActive = false,
    recorderStatus = "idle",
    showRecorderPanel = false,
    dryRunActive = false,
    processActive = false,
} = {}) {
    if (!onboardingActive) return false;
    return !shouldDeferOnboardingForActiveSession({
        recorderStatus,
        showRecorderPanel,
        dryRunActive,
        processActive,
    });
}

export function buildOnboardingPayload(form) {
    const source = form && typeof form === "object" ? form : {};
    const email = cleanField(source.email, 254).toLowerCase();
    const fullName = cleanField(source.fullName ?? source.full_name, 160);
    const phone = cleanField(source.phone, 40);
    const company = cleanField(source.company, 160);
    const rawRole = cleanField(source.role, 64).toLowerCase();
    const role = ALLOWED_ROLES.has(rawRole) ? rawRole : "";
    const topics = normalizeSelectedTopics(source.topics);

    const payload = {
        email,
        topics,
    };
    if (fullName) payload.full_name = fullName;
    if (phone) payload.phone = phone;
    if (company) payload.company = company;
    if (role) payload.role = role;

    return payload;
}

export function validateOnboardingForm(form) {
    const payload = buildOnboardingPayload(form);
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

export function normalizeOnboardingStatusResponse(response) {
    if (!response || typeof response !== "object") {
        return {
            checked: true,
            needsProfile: false,
            canSkip: false,
            autoOpen: false,
            unsupported: true,
        };
    }

    if (response.unsupported === true || response.status === 404 || response.status === 405 || response.status === 501) {
        return {
            checked: true,
            needsProfile: false,
            canSkip: false,
            autoOpen: false,
            unsupported: true,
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
        };
    }

    return {
        checked: true,
        needsProfile: response.needs_profile === true,
        canSkip: response.can_skip === true,
        autoOpen: response.auto_open === true,
        unsupported: false,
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

export function buildOnboardingPrepStepLabel(topics, translate = (text) => text) {
    const cleaned = normalizeSelectedTopics(topics);
    if (!cleaned.length) {
        return translate("Loading guided Odoo exercises");
    }
    const summary = formatTopicList(cleaned.slice(0, 2).map((topic) => translate(topic)));
    return translate("Loading %s guides").replace("%s", summary);
}
