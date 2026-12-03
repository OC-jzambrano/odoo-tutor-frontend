/** @odoo-module **/

export const ONBOARDING_TOPICS = [
    "Sales",
    "CRM",
    "Inventory",
    "Purchase",
    "Accounting",
    "Project",
    "Manufacturing",
    "Team Onboarding",
];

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
const ALLOWED_TOPICS = new Set(ONBOARDING_TOPICS);
const ALLOWED_ROLES = new Set(ONBOARDING_ROLES.map((item) => item.value));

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
            unsupported: true,
        };
    }

    if (response.unsupported === true || response.status === 404 || response.status === 405 || response.status === 501) {
        return {
            checked: true,
            needsProfile: false,
            canSkip: false,
            unsupported: true,
        };
    }

    if (response.error && response.needs_profile !== true) {
        return {
            checked: true,
            needsProfile: false,
            canSkip: false,
            unsupported: false,
            error: String(response.error),
        };
    }

    return {
        checked: true,
        needsProfile: response.needs_profile === true,
        canSkip: response.can_skip === true,
        unsupported: false,
    };
}

export function formatTopicList(topics, conjunction = "&") {
    const cleaned = normalizeSelectedTopics(topics);
    if (!cleaned.length) return "";
    if (cleaned.length === 1) return cleaned[0];
    if (cleaned.length === 2) return `${cleaned[0]} ${conjunction} ${cleaned[1]}`;
    return `${cleaned.slice(0, -1).join(", ")} ${conjunction} ${cleaned[cleaned.length - 1]}`;
}

export function buildOnboardingPrepStepLabel(topics, translate = (text) => text) {
    const cleaned = normalizeSelectedTopics(topics);
    if (!cleaned.length) {
        return translate("Loading guided Odoo exercises");
    }
    const summary = formatTopicList(cleaned.slice(0, 2));
    return translate("Loading %s guides").replace("%s", summary);
}
