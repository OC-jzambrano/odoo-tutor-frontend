import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
    ONBOARDING_ODOO_VERSIONS,
    ONBOARDING_TOPICS,
    ONBOARDING_TOPIC_META,
    ONBOARDING_TRANSITION_TIMING,
    buildEmptyChatWelcomeSuggestion,
    buildOnboardingPayload,
    buildOnboardingPrepStepLabel,
    buildOnboardingTransitionSchedule,
    buildOnboardingWelcomeSuggestion,
    createEmptyOnboardingForm,
    extractOnboardingFirstName,
    formatTopicList,
    getOnboardingPreviewExercise,
    getOrCreateOnboardingVisitorId,
    isGenericIdleWelcomeText,
    isOnboardingFormReady,
    isOnboardingOverlayVisible,
    isOnlyGenericWelcomeHistory,
    normalizeOnboardingStatusResponse,
    readForceOnboardingUrlFlag,
    resolveOnboardingTopicCatalog,
    shouldDeferOnboardingForActiveSession,
    shouldShowEmptyChatSuggestion,
    toggleOnboardingTopic,
    validateOnboardingForm,
} from "../../../odoo_mentor/static/src/core/onboarding_panel.js";

describe("onboarding_panel", () => {
    it("exposes only verified DB-backed topics and exercises in the static fallback catalog", () => {
        expect(ONBOARDING_TOPICS).toEqual([
            "Sales",
            "CRM",
            "Inventory",
            "Purchase",
            "Project",
        ]);
        expect(ONBOARDING_TOPICS).not.toContain("Accounting");
        expect(ONBOARDING_TOPICS).not.toContain("Manufacturing");
        expect(ONBOARDING_TOPICS).not.toContain("Team Onboarding");

        for (const topic of ONBOARDING_TOPIC_META) {
            expect(topic.module).toBeTruthy();
            expect(topic.exerciseCode).toBeTruthy();
            expect(topic.sampleSteps).toBeGreaterThan(0);
            expect(Array.isArray(topic.exercises)).toBe(true);
            expect(topic.exercises.length).toBeGreaterThanOrEqual(2);
            for (const ex of topic.exercises) {
                expect(ex.code).toBeTruthy();
                expect(ex.title).toBeTruthy();
                expect(ex.prompt).toBeTruthy();
                expect(ex.steps).toBeGreaterThan(0);
            }
        }
    });

    it("dynamically resolves topics and exercises from live backend DB catalog", () => {
        const dynamicCatalog = resolveOnboardingTopicCatalog([
            {
                exercise_code: "ex-accounting-customer-invoice",
                module: "account",
                title: "Confirm a customer invoice",
                prompt: "How to confirm a customer invoice in Odoo Accounting?",
                step_count: 9,
            },
            {
                exercise_code: "ex-sales-create-b2b-sales-quotation",
                module: "sales",
                goal: "how to create a sales quotation from scratch for a new customer",
                step_count: 15,
            },
        ]);

        expect(dynamicCatalog.map((item) => item.id)).toEqual(["Sales", "Accounting"]);
        expect(dynamicCatalog[0]).toMatchObject({
            id: "Sales",
            exerciseCode: "ex-sales-create-b2b-sales-quotation",
            sampleExercise: "Create a B2B sales quotation from scratch",
            sampleSteps: 15,
        });
        expect(dynamicCatalog[1]).toMatchObject({
            id: "Accounting",
            iconUrl: "/account/static/description/icon.png",
            exerciseCode: "ex-accounting-customer-invoice",
            sampleExercise: "Confirm a customer invoice",
            sampleSteps: 9,
        });
    });

    it("allows implicit optional fields and requires email + at least one DB-backed topic", () => {
        const empty = createEmptyOnboardingForm();
        const invalid = validateOnboardingForm(empty);
        expect(invalid.valid).toBe(false);
        expect(invalid.errors.email).toBe("Please enter your work email.");
        expect(invalid.errors.topics).toBe("Select at least one focus area to continue.");

        const minimal = validateOnboardingForm({
            email: "  Alex@Acme.IO ",
            topics: ["Sales"],
        });
        expect(minimal.valid).toBe(true);
        expect(minimal.errors).toEqual({ email: "", topics: "" });
        expect(minimal.payload).toEqual({
            email: "alex@acme.io",
            topics: ["Sales"],
        });
    });

    it("rejects malformed email addresses", () => {
        const res = validateOnboardingForm({
            email: "not-an-email",
            topics: ["CRM"],
        });
        expect(res.valid).toBe(false);
        expect(res.errors.email).toBe("Please enter a valid work email.");
        expect(res.errors.topics).toBe("");
    });

    it("includes filled optional fields and filters unknown or unbacked topics/roles", () => {
        const payload = buildOnboardingPayload({
            email: "alex@acme.io",
            fullName: "  Alex   Rivera ",
            phone: " +34 600 000 000 ",
            company: " Acme Corp ",
            role: "sales",
            topics: ["Sales", "Accounting", "UnknownModule", "Inventory", "Sales"],
        });
        expect(payload).toEqual({
            email: "alex@acme.io",
            full_name: "Alex Rivera",
            phone: "+34 600 000 000",
            company: "Acme Corp",
            role: "sales",
            topics: ["Sales", "Inventory"],
        });

        const unknownRolePayload = buildOnboardingPayload({
            email: "alex@acme.io",
            role: "hacker_role",
            topics: ["CRM"],
        });
        expect(unknownRolePayload.role).toBeUndefined();
    });

    it("toggles valid DB-backed topics cleanly and ignores unknown topics", () => {
        let topics = toggleOnboardingTopic([], "Sales");
        expect(topics).toEqual(["Sales"]);
        topics = toggleOnboardingTopic(topics, "Inventory");
        expect(topics).toEqual(["Sales", "Inventory"]);
        topics = toggleOnboardingTopic(topics, "Sales");
        expect(topics).toEqual(["Inventory"]);
        topics = toggleOnboardingTopic(topics, "InvalidTopic");
        expect(topics).toEqual(["Inventory"]);
        expect(ONBOARDING_TOPICS).toContain("Project");
    });

    it("gracefully degrades status normalization and preserves profile and available exercises", () => {
        expect(normalizeOnboardingStatusResponse(null)).toEqual({
            checked: true,
            needsProfile: false,
            canSkip: false,
            autoOpen: false,
            unsupported: true,
            profile: null,
            availableExercises: null,
        });
        expect(normalizeOnboardingStatusResponse({ status: 404 })).toEqual({
            checked: true,
            needsProfile: false,
            canSkip: false,
            autoOpen: false,
            unsupported: true,
            profile: null,
            availableExercises: null,
        });
        expect(normalizeOnboardingStatusResponse({ unsupported: true })).toEqual({
            checked: true,
            needsProfile: false,
            canSkip: false,
            autoOpen: false,
            unsupported: true,
            profile: null,
            availableExercises: null,
        });
        expect(
            normalizeOnboardingStatusResponse({
                ok: true,
                needs_profile: false,
                can_skip: false,
                auto_open: false,
                profile: {
                    full_name: "Juan",
                    email: "juan@example.com",
                    topics: ["Sales", "Accounting"],
                },
                available_exercises: [{ exercise_code: "ex-1", module: "sales" }],
            })
        ).toEqual({
            checked: true,
            needsProfile: false,
            canSkip: false,
            autoOpen: false,
            unsupported: false,
            isDemo: false,
            exerciseCreationEnabled: true,
            creatorRewardEnabled: true,
            creatorRewardDays: 15,
            profile: {
                fullName: "Juan",
                email: "juan@example.com",
                topics: ["Sales", "Accounting"],
            },
            availableExercises: [{ exercise_code: "ex-1", module: "sales" }],
        });
    });

    it("provides official Odoo module icon URLs and persists a safe per-session visitor ID", () => {
        for (const item of ONBOARDING_TOPIC_META) {
            expect(item.iconUrl).toMatch(/^\/[a-z_]+\/static\/description\/icon\.png$/);
        }

        const mem = new Map();
        const storage = {
            getItem: (k) => (mem.has(k) ? mem.get(k) : null),
            setItem: (k, v) => mem.set(k, String(v)),
        };
        const first = getOrCreateOnboardingVisitorId(storage);
        expect(first).toMatch(/^[A-Za-z0-9_-]{8,64}$/);
        expect(getOrCreateOnboardingVisitorId(storage)).toBe(first);

        mem.set("odoo_tutor.onboarding_visitor_id", "bad id!!");
        const regenerated = getOrCreateOnboardingVisitorId(storage);
        expect(regenerated).not.toBe("bad id!!");
        expect(regenerated).toMatch(/^[A-Za-z0-9_-]{8,64}$/);
    });

    it("defers onboarding overlay while recording, paused, dry-running, or running an exercise", () => {
        expect(shouldDeferOnboardingForActiveSession()).toBe(false);
        expect(shouldDeferOnboardingForActiveSession({ recorderStatus: "recording" })).toBe(true);
        expect(shouldDeferOnboardingForActiveSession({ recorderStatus: "paused" })).toBe(true);
        expect(shouldDeferOnboardingForActiveSession({ showRecorderPanel: true })).toBe(true);
        expect(shouldDeferOnboardingForActiveSession({ dryRunActive: true })).toBe(true);
        expect(shouldDeferOnboardingForActiveSession({ processActive: true })).toBe(true);
        expect(shouldDeferOnboardingForActiveSession({ proactiveLaunchActive: true })).toBe(true);

        expect(
            isOnboardingOverlayVisible({
                onboardingActive: true,
                proactiveLaunchActive: true,
            })
        ).toBe(false);
        expect(
            shouldShowEmptyChatSuggestion({
                onboardingOverlayVisible: false,
                showRecorderPanel: false,
                processActive: false,
                proactiveLaunchActive: true,
            })
        ).toBe(false);

        expect(
            isOnboardingOverlayVisible({
                onboardingActive: true,
                recorderStatus: "recording",
                showRecorderPanel: false,
            })
        ).toBe(false);
        expect(
            isOnboardingOverlayVisible({
                onboardingActive: true,
                processActive: true,
            })
        ).toBe(false);
        expect(
            isOnboardingOverlayVisible({
                onboardingActive: true,
                recorderStatus: "idle",
                showRecorderPanel: false,
                dryRunActive: false,
                processActive: false,
            })
        ).toBe(true);
        expect(isOnboardingOverlayVisible({ onboardingActive: false })).toBe(false);
    });

    it("formats topic lists and dynamic transition checklist copy", () => {
        expect(formatTopicList(["Sales"])).toBe("Sales");
        expect(formatTopicList(["Sales", "Inventory"])).toBe("Sales & Inventory");
        expect(formatTopicList(["Sales", "CRM", "Inventory"])).toBe("Sales, CRM & Inventory");
        expect(buildOnboardingPrepStepLabel(["Sales", "Inventory"])).toBe(
            "Loading Sales & Inventory guides"
        );
        expect(buildOnboardingPrepStepLabel([])).toBe("Loading guided Odoo exercises");
    });

    it("builds live exercise preview with real DB step counts and extracts first name", () => {
        expect(getOnboardingPreviewExercise([])).toBeNull();
        expect(getOnboardingPreviewExercise(["Sales", "Inventory", "CRM"])).toEqual({
            topic: "Sales",
            exerciseCode: "ex-sales-create-b2b-sales-quotation",
            title: "Create a B2B sales quotation from scratch",
            prompt: "How to create a sales quotation from scratch for a new B2B customer?",
            steps: 15,
            extraCount: 2,
        });
        expect(extractOnboardingFirstName("  Alex   Rivera ")).toBe("Alex");
        expect(extractOnboardingFirstName("")).toBe("");
    });

    it("builds DB-backed post-onboarding and zero-message chat recommendations", () => {
        expect(buildOnboardingWelcomeSuggestion({ topics: [] })).toBeNull();
        expect(isOnboardingFormReady({ email: "", topics: ["Sales"] })).toBe(false);
        expect(isOnboardingFormReady({ email: "alex@acme.io", topics: ["Sales"] })).toBe(true);

        // Two DB-backed topics: primary exercise from each + 3rd real exercise from first topic
        const twoTopicSuggestion = buildOnboardingWelcomeSuggestion({
            fullName: "Alex Rivera",
            topics: ["Sales", "Inventory"],
        });
        expect(twoTopicSuggestion.text).toContain("Welcome, **Alex**!");
        expect(twoTopicSuggestion.text).toContain("**Sales & Inventory**");
        expect(twoTopicSuggestion.quickReplies).toEqual([
            {
                id: "onboarding_sa_0",
                exerciseCode: "ex-sales-create-b2b-sales-quotation",
                label: "Create a B2B sales quotation from scratch",
                message: "How to create a sales quotation from scratch for a new B2B customer?",
                variant: "primary",
            },
            {
                id: "onboarding_in_1",
                exerciseCode: "ex-inventory-adjust-stock-with-inventory-count",
                label: "Adjust stock with an inventory count",
                message: "How to adjust stock with an inventory count?",
                variant: "secondary",
            },
            {
                id: "onboarding_sa_2",
                exerciseCode: "ex-sales-configure-customer-with-delivery-and-invoice-address",
                label: "Configure separate delivery & invoice addresses",
                message: "How to configure a customer with separate delivery and invoice addresses?",
                variant: "secondary",
            },
        ]);

        // Legacy profile containing an unbacked topic ("Accounting") never suggests non-DB exercises
        const legacyProfileSuggestion = buildEmptyChatWelcomeSuggestion({
            full_name: "Juan",
            topics: ["Sales", "Accounting"],
        });
        expect(legacyProfileSuggestion.text).toContain("Welcome, **Juan**!");
        expect(legacyProfileSuggestion.text).toContain("**Sales**");
        expect(legacyProfileSuggestion.text).not.toContain("Accounting");
        expect(legacyProfileSuggestion.quickReplies).toHaveLength(3);
        expect(
            legacyProfileSuggestion.quickReplies.every((r) => r.exerciseCode.startsWith("ex-sales-"))
        ).toBe(true);

        // Zero-message empty chat with no profile still suggests real verified DB starters
        const genericEmptySuggestion = buildEmptyChatWelcomeSuggestion(null);
        expect(genericEmptySuggestion.text).toContain("Your workspace is ready!");
        expect(genericEmptySuggestion.personalized).toBe(false);
        expect(genericEmptySuggestion.quickReplies.map((r) => r.exerciseCode)).toEqual([
            "ex-sales-create-b2b-sales-quotation",
            "ex-crm-create-opportunity-manual",
            "ex-inventory-adjust-stock-with-inventory-count",
        ]);
    });

    it("gates zero-message empty-chat suggestions strictly on empty, unobstructed chat state", () => {
        expect(shouldShowEmptyChatSuggestion()).toBe(true);
        expect(shouldShowEmptyChatSuggestion({ onboardingOverlayVisible: true })).toBe(false);
        expect(shouldShowEmptyChatSuggestion({ showRecorderPanel: true })).toBe(false);
        expect(shouldShowEmptyChatSuggestion({ processActive: true })).toBe(false);
        expect(shouldShowEmptyChatSuggestion({ hasRealChatMessages: true })).toBe(false);
        expect(shouldShowEmptyChatSuggestion({ hasPendingHistoryMessages: true })).toBe(false);
        expect(shouldShowEmptyChatSuggestion({ hasPendingTutorMessages: true })).toBe(false);
    });

    it("detects generic 0-user-message welcome history without suppressing real conversations", () => {
        const genericEn =
            "Hi, I’m Odoo Tutor.\nI can help you with:\n\n• Practice exercises\n• Answer questions\n• Track your progress\n\nWhat would you like to do first?";
        const genericEs =
            "Hola, soy Odoo Tutor.\nPuedo ayudarte con:\n• Ejercicios prácticos\n• Responder preguntas\n• Seguir tu progreso\n\n¿Qué te gustaría hacer primero?";
        const welcomeBack =
            "Welcome back. Do you want to continue where you left off or start something new?";

        expect(isGenericIdleWelcomeText(genericEn)).toBe(true);
        expect(isGenericIdleWelcomeText(genericEs)).toBe(true);
        expect(isGenericIdleWelcomeText(welcomeBack)).toBe(true);
        expect(
            isGenericIdleWelcomeText("Do you want to continue the exercise? Yes / Later / Cancel")
        ).toBe(false);

        expect(isOnlyGenericWelcomeHistory([])).toBe(true);
        expect(isOnlyGenericWelcomeHistory([{ role: "assistant", text: genericEn }])).toBe(true);
        expect(isOnlyGenericWelcomeHistory([{ role: "assistant", text: genericEs }])).toBe(true);
        expect(
            isOnlyGenericWelcomeHistory([
                { role: "assistant", text: genericEn },
                { role: "user", text: "How do I create a sales quotation?" },
            ])
        ).toBe(false);
        expect(
            isOnlyGenericWelcomeHistory([
                { role: "assistant", text: "Step 1: Open the Sales app." },
            ])
        ).toBe(false);
    });

    it("keeps onboarding transition beats comfortably paced and synchronized with CSS durations", () => {
        const schedule = buildOnboardingTransitionSchedule();
        expect(schedule).toHaveLength(6);

        // Strictly monotonic beat delays
        for (let i = 1; i < schedule.length; i += 1) {
            expect(schedule[i].delayMs).toBeGreaterThan(schedule[i - 1].delayMs);
        }

        const [step1, step2, step3, allDone, exiting, reveal] = schedule;
        expect(step1).toMatchObject({ phase: "transition", step: 1 });
        expect(step2).toMatchObject({ phase: "transition", step: 2 });
        expect(step3).toMatchObject({ phase: "transition", step: 3, progress: 100 });
        expect(allDone).toMatchObject({ phase: "transition", step: 4, progress: 100 });
        expect(exiting).toMatchObject({ phase: "exiting", step: 4, progress: 100 });
        expect(reveal).toMatchObject({ reveal: true });

        // Each checklist beat is comfortably readable and outlasts its CSS animation
        const t = ONBOARDING_TRANSITION_TIMING;
        expect(step1.delayMs).toBeGreaterThanOrEqual(t.cssFoldMs);
        expect(step2.delayMs - step1.delayMs).toBeGreaterThan(t.cssIrisMs);
        expect(step3.delayMs - step2.delayMs).toBeGreaterThanOrEqual(900);
        expect(allDone.delayMs - step3.delayMs).toBeGreaterThanOrEqual(900);
        expect(exiting.delayMs - allDone.delayMs).toBeGreaterThanOrEqual(400);
        expect(reveal.delayMs - exiting.delayMs).toBeGreaterThan(t.cssCurtainMs);
        expect(t.chatRevealResetMs).toBeGreaterThan(t.cssChatRevealMs);
        expect(reveal.delayMs).toBeGreaterThanOrEqual(4000);

        // Verify CSS custom properties stay aligned with JS timing constants
        const cssPath = path.resolve(
            process.cwd(),
            "odoo_mentor/static/src/webclient/sidebar/ai_onboarding.css"
        );
        const css = fs.readFileSync(cssPath, "utf8");
        const readCssMs = (prop) => {
            const match = css.match(new RegExp(`${prop}:\\s*(\\d+)ms;`));
            return match ? Number(match[1]) : null;
        };
        expect(readCssMs("--onboard-fold-duration")).toBe(t.cssFoldMs);
        expect(readCssMs("--onboard-iris-duration")).toBe(t.cssIrisMs);
        expect(readCssMs("--onboard-rail-duration")).toBe(t.cssRailMs);
        expect(readCssMs("--onboard-curtain-duration")).toBe(t.cssCurtainMs);
        expect(readCssMs("--onboard-chat-reveal-duration")).toBe(t.cssChatRevealMs);
    });

    it("includes valid optional odoo_version in onboarding payload and drops unknown values", () => {
        expect(ONBOARDING_ODOO_VERSIONS.map((item) => item.value)).toEqual([
            "20",
            "19",
            "18",
            "17",
            "16",
            "older",
            "not_using_yet",
            "not_sure",
        ]);
        expect(createEmptyOnboardingForm().odooVersion).toBe("");

        const validPayload = buildOnboardingPayload({
            email: "lead@company.com",
            topics: ["Sales"],
            odooVersion: "19",
        });
        expect(validPayload.odoo_version).toBe("19");

        const invalidPayload = buildOnboardingPayload({
            email: "lead@company.com",
            topics: ["Sales"],
            odooVersion: "invalid-version",
        });
        expect(invalidPayload.odoo_version).toBeUndefined();
    });

    it("detects dev onboarding URL flag from search or hash before SPA router strips it", () => {
        expect(readForceOnboardingUrlFlag({ search: "?tutor_onboarding=1", hash: "" })).toBe(true);
        expect(readForceOnboardingUrlFlag({ search: "?foo=bar&tutor_onboarding=true", hash: "" })).toBe(true);
        expect(readForceOnboardingUrlFlag({ search: "", hash: "#tutor_onboarding=1" })).toBe(true);
        expect(readForceOnboardingUrlFlag({ search: "", hash: "#action=12&tutor_onboarding=yes" })).toBe(true);
        expect(readForceOnboardingUrlFlag({ search: "?tutor_onboarding=0", hash: "" })).toBe(false);
        expect(readForceOnboardingUrlFlag({ search: "", hash: "" })).toBe(false);
    });

    it("normalizes demo mode capability flags from onboarding status", () => {
        const demoStatus = normalizeOnboardingStatusResponse({
            ok: true,
            needs_profile: true,
            auto_open: true,
            is_demo: true,
            exercise_creation_enabled: false,
            creator_reward_enabled: false,
            creator_reward_days: 0,
        });
        expect(demoStatus.isDemo).toBe(true);
        expect(demoStatus.exerciseCreationEnabled).toBe(false);
        expect(demoStatus.creatorRewardEnabled).toBe(false);
        expect(demoStatus.creatorRewardDays).toBe(0);
        expect(demoStatus.needsProfile).toBe(true);
        expect(demoStatus.autoOpen).toBe(true);

        const prodStatus = normalizeOnboardingStatusResponse({
            ok: true,
            needs_profile: false,
            is_demo: false,
            exercise_creation_enabled: true,
            creator_reward_enabled: true,
            creator_reward_days: 15,
        });
        expect(prodStatus.isDemo).toBe(false);
        expect(prodStatus.exerciseCreationEnabled).toBe(true);
        expect(prodStatus.creatorRewardEnabled).toBe(true);
        expect(prodStatus.creatorRewardDays).toBe(15);
    });

    it("preserves dynamic backend Spanish exercise titles/prompts instead of clobbering with English curated defaults", () => {
        const liveSpanishExercises = [
            {
                module: "inventory",
                exercise_code: "ex-inventory-adjust-stock-with-inventory-count",
                lang: "es",
                title: "Ajustar existencias con un inventario físico",
                prompt: "¿Cómo ajustar existencias con un inventario físico?",
                step_count: 8,
            },
            {
                module: "purchase",
                exercise_code: "ex-purchase-merge-rfqs",
                title: "Merge two RFQs into one purchase order",
                prompt: "How to merge two RFQs into one purchase order?",
                translations: {
                    es: {
                        title: "Unificar dos solicitudes de presupuesto",
                        prompt: "¿Cómo unificar dos solicitudes de presupuesto?",
                    },
                },
                step_count: 18,
            },
        ];

        const catalog = resolveOnboardingTopicCatalog(liveSpanishExercises, { lang: "es_ES" });
        const inv = catalog.find((item) => item.id === "Inventory");
        const pur = catalog.find((item) => item.id === "Purchase");

        expect(inv.sampleExercise).toBe("Ajustar existencias con un inventario físico");
        expect(inv.samplePrompt).toBe("¿Cómo ajustar existencias con un inventario físico?");
        expect(inv.sampleLocalized).toBe(true);

        expect(pur.sampleExercise).toBe("Unificar dos solicitudes de presupuesto");
        expect(pur.samplePrompt).toBe("¿Cómo unificar dos solicitudes de presupuesto?");
        expect(pur.sampleLocalized).toBe(true);

        const preview = getOnboardingPreviewExercise(["Inventory"], catalog);
        expect(preview.title).toBe("Ajustar existencias con un inventario físico");
        expect(preview.localized).toBe(true);

        const esTranslate = (text) => `[ES:${text}]`;
        const suggestion = buildOnboardingWelcomeSuggestion(
            { topics: ["Inventory"] },
            esTranslate,
            { catalog, maxSuggestions: 1 }
        );
        // Backend-localized title & prompt are kept verbatim (not double-translated)
        expect(suggestion.quickReplies[0].label).toBe("Ajustar existencias con un inventario físico");
        expect(suggestion.quickReplies[0].message).toBe("¿Cómo ajustar existencias con un inventario físico?");
    });

    it("translates unlocalized fallback exercise titles and prompts when building welcome suggestions", () => {
        const esMap = {
            "Adjust stock with an inventory count": "Ajustar el stock con un recuento de inventario",
            "How to adjust stock with an inventory count?": "¿Cómo ajustar el stock con un recuento de inventario?",
            Inventory: "Inventario",
        };
        const translate = (text) => esMap[text] || text;
        const suggestion = buildOnboardingWelcomeSuggestion(
            { topics: ["Inventory"] },
            translate,
            { maxSuggestions: 1 }
        );
        expect(suggestion.quickReplies[0].label).toBe("Ajustar el stock con un recuento de inventario");
        expect(suggestion.quickReplies[0].message).toBe("¿Cómo ajustar el stock con un recuento de inventario?");
    });

    it("tracks title and prompt localization independently when backend supplies partial translations", () => {
        const partialExercises = [
            {
                module: "inventory",
                exercise_code: "ex-inventory-adjust-stock-with-inventory-count",
                title: "Adjust stock with an inventory count",
                prompt_es: "¿Cómo ajustar existencias en almacén?",
                step_count: 8,
            },
        ];
        const catalog = resolveOnboardingTopicCatalog(partialExercises, { lang: "es" });
        const preview = getOnboardingPreviewExercise(["Inventory"], catalog);
        // Title was not localized by backend, so preview remains eligible for es.po translation
        expect(preview.localized).toBeUndefined();

        const esMap = {
            "Adjust stock with an inventory count": "Ajustar el stock con un recuento de inventario",
            Inventory: "Inventario",
        };
        const suggestion = buildOnboardingWelcomeSuggestion(
            { topics: ["Inventory"] },
            (text) => esMap[text] || text,
            { catalog, maxSuggestions: 1 }
        );
        expect(suggestion.quickReplies[0].label).toBe("Ajustar el stock con un recuento de inventario");
        expect(suggestion.quickReplies[0].message).toBe("¿Cómo ajustar existencias en almacén?");
    });
});
