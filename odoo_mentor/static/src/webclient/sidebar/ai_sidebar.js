/* eslint-disable */
/** @odoo-module **/

import { Component, onMounted, onWillUnmount, proxy, signal, useLayoutEffect } from "@odoo/owl";
import { registry } from "@web/core/registry";
import { cookie } from "@web/core/browser/cookie";
import { useService } from "@web/core/utils/hooks";
import { rpc } from "@web/core/network/rpc";
import { user } from "@web/core/user";
import { imageUrl } from "@web/core/utils/urls";
import { useMouseListeners } from "../../core/utils";
import { _t } from "@web/core/l10n/translation";
import {
    buildSkipStepRequest,
    getVisibleSkipResponse,
} from "../../core/skip_step";
import { OPEN_TUTOR_HINT_EVENT } from "../../core/hint_hover";
import {
    extractQuickReplies,
    getQuickReplyVariantClass,
} from "../../core/quick_replies";
import {
    exerciseIdsMatch,
    extractNextExerciseId,
    isActiveExerciseStepPayload,
    isExplicitExerciseConfirmationPayload,
    shouldAttachExercisePromptActions,
} from "../../core/exercise_prompt_guard";
import {
    extractMissingModule,
    openAppsForModule,
} from "../../core/missing_module";
import {
    buildCopySegments,
    normalizeForCopyTargetLookup,
    stripNewlinesAroundCopyTargets,
} from "../../core/copy_targets";
import {
    buildTutorStepKey,
    isDuplicateTutorAssistantMessage,
    shouldQueueTutorMessage,
} from "../../core/tutor_message_delivery";
import {
    applyPolishedInstructionsToSteps,
    buildDraftStepFromEvent,
    buildPickedStepInstruction,
    buildPolishDraftPayload,
    buildRecorderModuleOptions,
    buildRecordingDraftPayload,
    buildStepLocateActionRequest,
    captureDeletedStepEntries,
    checkDryRunToggleAlreadySatisfied,
    detectOptionalBlockSuggestions,
    extractExerciseExplorerModules,
    extractModuleFromApp,
    extractNavigateToModule,
    filterExercisesForExplorer,
    findAppForModule,
    formatExplorerModuleLabel,
    getNextIndexAfterSkip,
    getOptionalBlockRange,
    getPreviousDryRunIndex,
    hydrateDraftForEditing,
    insertStepsAt,
    isRecorderUiElement,
    matchDryRunStepIndex,
    moveStepByOffset,
    moveStepToIndex,
    normalizeExerciseExplorerItem,
    recomputeOptionalGroups,
    reconcileDryRunAfterStepInsertion,
    reconcileDryRunAfterStepMove,
    reconcileDryRunAfterStepRemoval,
    removeRecentRecorderDraft,
    restoreDeletedStepEntries,
    shouldSuppressModuleGatePrompt,
    upsertRecentRecorderDraft,
} from "../../core/recording_draft";
import {
    buildActiveSuspectWarnings,
    dismissStepSuspectWarning,
} from "../../core/mistake_detection";
import { normalizeDomEvent } from "../../core/normalize_event";
import { resolveTutorPlansUrl, TUTOR_PLANS_URL } from "../../core/settings_navigation";
import { renderInlineMarkdownHtml } from "../../core/format_markdown";
import {
    extractTargetHint,
    resolveTargetElement,
    shouldAutoShowTargetHint,
} from "../../core/target_hint_resolver";
import {
    hideTargetHintOverlay,
    showTargetHintOverlay,
} from "../../core/target_hint_overlay";
import {
    ONBOARDING_ODOO_VERSIONS,
    ONBOARDING_ROLES,
    ONBOARDING_TOPIC_META,
    ONBOARDING_TRANSITION_TIMING,
    buildOnboardingPrepStepLabel,
    buildOnboardingTransitionSchedule,
    createEmptyOnboardingForm,
    extractOnboardingFirstName,
    getOnboardingPreviewExercise,
    getOrCreateOnboardingVisitorId,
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
} from "../../core/onboarding_panel";
import {
    FEATURE_QUEST_UPDATED_EVENT,
    OPEN_RECORDER_PANEL_EVENT,
    RECORDER_CAPABILITY_EVENT,
    buildFeatureQuestWelcome,
    loadFeatureQuestState,
    markFeatureQuestCompleted,
} from "../../core/feature_quest";
import {
    recordCompletedExercise,
    trackTutorEvent,
} from "../../core/tutor_analytics";
import {
    CONTEXTUAL_SUGGESTION_CLEAR_EVENT,
    CONTEXTUAL_SUGGESTION_EVENT,
    CONTEXTUAL_SUGGESTION_STATE_KEY,
    PROACTIVE_EXERCISE_LAUNCH_EVENT,
} from "../../core/friction_detector";
import { detectOdooUserLang } from "../../core/user_lang";
import {
    captureOdooActionScreenshot,
    createStudentVisualFallbackTracker,
    isBusinessMilestoneTarget,
} from "../../core/visual_check";
import {
    assignUniqueReplayStepIds,
    buildMissionSpecsFromBlueprint,
    clearAiCreatorReloadCheckpoint,
    clearCreatorDomMarkers,
    dismissOpenOdooModals,
    executeCompiledStepInBrowser,
    executeCreatorDomAction,
    inferStartingModuleForDryRun,
    isPotentialReloadAction,
    loadAiCreatorReloadCheckpoint,
    observeOdooScreenForCreator,
    reconcileHydratedMissionSplits,
    removeBlueCursor,
    removeCreatorHudPill,
    saveAiCreatorReloadCheckpoint,
    setCreatorHudPill,
    waitForLoadingHidden,
} from "../../core/ai_creator_runner";
import {
    buildTeamExportUrl,
    extractProgressCard,
    getProgressStatusBadgeClass,
    isOpenProgressTabAction,
    normalizeStudentProgressSummary,
    normalizeTeamAdoptionDashboard,
} from "../../core/track_progress";
import {
    createRecordSnapshotFetcher,
    extractOpenRecordRef,
} from "../../core/record_snapshot_client";

const INITIAL_FORCE_ONBOARDING_URL_FLAG = readForceOnboardingUrlFlag();

const TUTOR_PUSH_TYPES = new Set([
    "tutor_push",
    "instruction_push",
    "reinforce_push",
    "exercise_completed_push",
    "welcome_push",
    "drift_checkin_push",
]);

const INLINE_HINT_AUTO_HIDE_MS = 15000;

function makeRef() {
    const ref = signal(null);
    Object.defineProperty(ref, "el", { get: () => ref() });
    return ref;
}

function formatTimeAgo(ts) {
    if (!ts) return "";
    const now = Date.now();
    const then = new Date(ts).getTime();
    if (!Number.isFinite(then)) return "";

    const diffSec = Math.max(0, Math.floor((now - then) / 1000));

    if (diffSec < 10) return _t("just now");
    if (diffSec < 60) return _t("%s seconds ago", diffSec);

    const diffMin = Math.floor(diffSec / 60);
    if (diffMin === 1) return _t("1 minute ago");
    if (diffMin < 60) return _t("%s minutes ago", diffMin);

    const diffHour = Math.floor(diffMin / 60);
    if (diffHour === 1) return _t("1 hour ago");
    if (diffHour < 24) return _t("%s hours ago", diffHour);

    const diffDay = Math.floor(diffHour / 24);
    if (diffDay === 1) return _t("1 day ago");
    return _t("%s days ago", diffDay);
}

function normalizeAssistantTextForCompare(text) {
    return String(text || "")
        .replace(/\*\*/g, "")
        .replace(/`/g, "")
        .replace(/\n+/g, " ")
        .replace(/\s+/g, " ")
        .trim()
        .toLowerCase();
}

function getTutorPendingQueue() {
    window.__AI_TUTOR_PENDING_QUEUE__ = window.__AI_TUTOR_PENDING_QUEUE__ || [];
    return window.__AI_TUTOR_PENDING_QUEUE__;
}

const COPY_TARGETS_REGISTRY_MAX_SIZE = 30;

function getCopyTargetsRegistry() {
    window.__AI_TUTOR_COPY_TARGETS__ = window.__AI_TUTOR_COPY_TARGETS__ || new Map();
    return window.__AI_TUTOR_COPY_TARGETS__;
}

function cleanText(value) {
    return String(value || "")
        .replace(/\s+/g, " ")
        .trim();
}

function translateKnownTutorText(value) {
    const raw = String(value || "").trim();
    const normalized = normalizeAssistantTextForCompare(raw);

    if (normalized === "do you want to continue the exercise?") {
        return _t("Do you want to continue the exercise?");
    }

    return raw;
}

function normalizeTutorTimestamp(ts) {
    const now = Date.now();

    if (!ts) {
        return new Date(now).toISOString();
    }

    let parsed = NaN;

    if (typeof ts === "number") {
        parsed = ts < 1e12 ? ts * 1000 : ts;
    } else {
        const raw = String(ts).trim();

        if (/^\d+(\.\d+)?$/.test(raw)) {
            const n = Number(raw);
            parsed = n < 1e12 ? n * 1000 : n;
        } else {
            parsed = new Date(raw).getTime();
        }
    }

    if (!Number.isFinite(parsed) || parsed <= 0) {
        return new Date(now).toISOString();
    }

    if (parsed > now + 5 * 60 * 1000 || parsed < now - 30 * 24 * 60 * 60 * 1000) {
        return new Date(now).toISOString();
    }

    return new Date(parsed).toISOString();
}

function getCurrentColorScheme() {
    const doc = document.documentElement;
    const body = document.body;
    const dataScheme = doc?.dataset?.colorScheme || body?.dataset?.colorScheme;
    if (dataScheme === "dark" || dataScheme === "light") {
        return dataScheme;
    }

    if (doc?.classList?.contains("o_dark") || body?.classList?.contains("o_dark")) {
        return "dark";
    }

    // Inspect rendered Odoo surfaces before falling back to the color_scheme cookie.
    for (const element of [
        document.querySelector(".o_action_manager"),
        document.querySelector(".o_web_client"),
        body,
        doc,
    ]) {
        if (!element) continue;
        const background = getComputedStyle(element).backgroundColor;
        const channels = background.match(/[\d.]+/g)?.map(Number);
        if (!channels || channels.length < 3 || (channels[3] !== undefined && channels[3] === 0)) {
            continue;
        }
        const [red, green, blue] = channels;
        const luminance = (0.2126 * red + 0.7152 * green + 0.0722 * blue) / 255;
        if (luminance > 0.72) return "light";
        if (luminance < 0.35) return "dark";
    }

    const scheme = cookie.get("color_scheme");
    if (scheme === "dark" || scheme === "light") {
        return scheme;
    }

    return "light";
}

const TUTOR_ASSISTANT_AVATAR_URL = "/odoo_mentor/static/images/iabotv2.png";
const ACTIVE_EXERCISE_STORAGE_KEY = "odoo_tutor.active_exercise_session";
const ACTIVE_EXERCISE_MAX_AGE_MS = 12 * 60 * 60 * 1000;
const EXERCISE_CTA_STATE_KEY = "__AI_TUTOR_EXERCISE_CTA__";
const EXERCISE_CTA_EVENT = "ai:exercise_cta_update";
const EXERCISE_CHOICE_EVENT = "ai:exercise_choice";
const SIDEBAR_CLOSED_EVENT = "ai:sidebar_closed";
const EXERCISE_SKIP_STEP_EVENT = "ai:exercise_skip_step";
const DRY_RUN_STATE_KEY = "__AI_TUTOR_DRY_RUN_STATE__";
const DRY_RUN_UPDATE_EVENT = "ai:dry_run_update";
const DRY_RUN_ACTION_EVENT = "ai:dry_run_action";

function getExerciseCtaState() {
    window[EXERCISE_CTA_STATE_KEY] = window[EXERCISE_CTA_STATE_KEY] || {
        exerciseId: null,
        visible: false,
        status: "",
        updatedAt: null,
    };
    return window[EXERCISE_CTA_STATE_KEY];
}

export class AiSidebar extends Component {
    static template = "ai_chat.AiSidebar";

    setup() {
        super.setup();
        // Services
        this.contextService = useService("context_service");
        this.notification = useService("notification");
        this.menuService = useService("menu");
        this.actionService = useService("action");
        this.aiWs = useService("ai_ws");
        this.aiRecorder = useService("ai_recorder");
        this.aiChatStore = useService("ai_chat_store");
        this.rpc = rpc;
        // Refs
        this.containerRef = makeRef();
        this.chatPanelRef = makeRef();
        this.chatUiRef = makeRef();
        this.handleRef = makeRef();
        this.inlineHintRef = makeRef();

        this._offcanvasQueue = Promise.resolve();
        // Internal
        this._activeFeedbackPopover = null;
        this._feedbackObserver = null;
        this._copyButtonsObserver = null;
        this._composerOverflowInput = null;
        this._composerOverflowHandler = null;
        this._exerciseActionsScheduleVersion = 0;
        this._timerStartedAtMs = null;
        this._chatLayoutSyncRaf = null;
        this._conversationReadSyncTimer = null;
        this._onboardingStatusPromise = null;
        this._onboardingTimers = [];
        this._onboardingDebugPreview = false;

        // key -> timestamp
        this._seenTutorPush = new Map();
        this._tutorPushTtlMs = 8000;
        this._lastInjectedTutorText = null;
        this._lastInjectedTutorAt = 0;
        this._lastInjectedTutorStepKey = null;
        this._contextAckSubscribed = false;
        this._pendingRedirectStepWaiter = null;

        // anti-auto-scroll lock
        this._expectingAssistant = false;
        this._lockActive = false;
        this._lockRaf = null;
        this._anchorEl = null;
        this._userScrollingUntil = 0;
        this._onManualConversationScroll = null;
        this._onConversationReadScroll = null;

        // recorder step dedupe
        this._savedStepHashes = new Set();
        this._polishRequestSeq = 0;
        this._editedDuringPolishStepIds = new Set();
        this._visualFallbackTracker = createStudentVisualFallbackTracker();
        this._referenceCaptureTimers = new Set();
        this._dryRunVisualTimers = new Set();
        this._recorderSessionGen = 0;
        this._dryRunRunGen = 0;
        this._studentFallbackGen = 0;
        this._isUnmounted = false;

        // placeholders per model
        this.modelPlaceholders = {
            "sale.order": _t("You're creating a Quotation, want help?"),
            "account.move": _t("Need help with this Invoice?"),
            "project.task": _t("What do you need to know about this Task?"),
            default: _t("How can I help you today?"),
        };

        this._aiCreatorModuleUserEdited = false;
        this._lastDetectedAiCreatorModule = "";
        this._aiCreatorExamplePrompts = [
            _t("e.g. Create a new department in Employees and assign a manager"),
            _t("e.g. Create a new CRM opportunity and move it to Proposition"),
            _t("e.g. Create a quotation in Sales, add a product, and confirm the order"),
            _t("e.g. Create a new Purchase Order for a vendor and confirm it"),
            _t("e.g. Create a new Project and add a task assigned to a user"),
            _t("e.g. Create a new warehouse location in Inventory and configure its parent"),
        ];
        this._aiCreatorExamplesByModule = {
            sale: [
                _t("e.g. Create a quotation in Sales, add a product, and confirm the order"),
                _t("e.g. Enable discounts on sales order lines in Sales Settings"),
            ],
            crm: [
                _t("e.g. Create a new CRM opportunity and move it to Proposition"),
                _t("e.g. Configure a new CRM pipeline stage and assign a sales team"),
            ],
            stock: [
                _t("e.g. Create a new warehouse location in Inventory and configure its parent"),
                _t("e.g. Enable Storage Locations in Inventory Settings and create an internal transfer"),
            ],
            purchase: [
                _t("e.g. Create a new Purchase Order for a vendor and confirm it"),
                _t("e.g. Create an RFQ, add a product, and receive the incoming shipment"),
            ],
            project: [
                _t("e.g. Create a new Project and add a task assigned to a user"),
                _t("e.g. Enable Timesheets in Project Settings and log hours on a task"),
            ],
            account: [
                _t("e.g. Create a customer invoice, confirm it, and register a payment"),
                _t("e.g. Configure a new payment term in Accounting Settings"),
            ],
            hr: [
                _t("e.g. Create a new department in Employees and assign a manager"),
                _t("e.g. Create a new employee profile and assign them to a department"),
            ],
            mrp: [
                _t("e.g. Create a bill of materials and a manufacturing order for a product"),
                _t("e.g. Add a work center and a routing operation to a bill of materials"),
            ],
            point_of_sale: [
                _t("e.g. Configure a new Point of Sale and open a session"),
                _t("e.g. Add a product category and make it available in the Point of Sale"),
            ],
            website: [
                _t("e.g. Create a new website page and publish it"),
                _t("e.g. Add a new product to the eCommerce shop and publish it"),
            ],
            contacts: [
                _t("e.g. Create a new company contact and add an individual contact to it"),
                _t("e.g. Add a contact tag and assign it to a customer"),
            ],
            calendar: [
                _t("e.g. Schedule a meeting and invite an attendee"),
                _t("e.g. Create a recurring event and set a reminder"),
            ],
            mail: [
                _t("e.g. Create a Discuss channel and invite a teammate"),
                _t("e.g. Send a direct message and mention a colleague"),
            ],
            hr_holidays: [
                _t("e.g. Request time off and have a manager approve it"),
                _t("e.g. Configure a new time off type with an allocation"),
            ],
            hr_expense: [
                _t("e.g. Create an expense and submit it for approval"),
                _t("e.g. Create an expense report from several expenses"),
            ],
            hr_recruitment: [
                _t("e.g. Create a job position and add an applicant"),
                _t("e.g. Move an applicant to the next recruitment stage"),
            ],
            fleet: [
                _t("e.g. Register a new vehicle and assign a driver"),
                _t("e.g. Log a service for a vehicle"),
            ],
            maintenance: [
                _t("e.g. Create an equipment record and a maintenance request"),
                _t("e.g. Schedule a preventive maintenance for an equipment"),
            ],
            event: [
                _t("e.g. Create an event with a ticket type and publish it"),
                _t("e.g. Register an attendee for an event"),
            ],
            survey: [
                _t("e.g. Create a survey with a few questions and share it"),
                _t("e.g. Add a scored question and set a passing score"),
            ],
            base_setup: [
                _t("e.g. Activate developer mode and review the technical settings"),
                _t("e.g. Add a new user and assign access rights in Settings"),
            ],
        };
        // State
        this.state = proxy({
            width: "600px",
            isResizing: false,
            isStreamingMode: false,
            isLoading: false,

            colorScheme: getCurrentColorScheme(),
            currentContext: null,
            breadcrumbPath: "",
            placeholder: this.modelPlaceholders.default,
            composerHeight: 0,
            composerTopOffset: 0,
            composerWidth: 0,
            isChatInitialized: false,

            processActive: false,
            timerValue: "00:00:00",
            timerInterval: null,
            timerSeconds: 0,
            timerPaused: false,
            timerPausedReason: "",
            showButtons: false,

            showResultModal: false,
            exerciseId: null,
            exerciseChoicePending: false,
            proactiveLaunchActive: false,
            contextualSuggestion: window[CONTEXTUAL_SUGGESTION_STATE_KEY] || null,
            exerciseCtaStatus: "",
            exerciseCancelLoading: false,
            skipStepEnabled: this.aiWs?.enableSkipStep === true,
            skipStepLoading: false,
            firstFailedStep: null,
            finishLoading: false,
            result: "failed",

            // idle | recording | paused
            recorderStatus: "idle",
            recorderSessionId: null,
            recorderTitle: "",
            recorderModule: "",
            recorderModuleOptions: buildRecorderModuleOptions(),
            recorderSteps: [],
            recorderRecentDrafts: this._readRecentRecorderDrafts(),
            recorderSaving: false,
            recorderPolishing: false,
            recorderPrePolishSnapshot: null,
            recorderMissionSplit: null,
            recorderSplittingPath: false,
            recorderExpandedHintStepIds: [],
            recorderFeed: [],
            recorderStepIndex: 0,
            recorderNote: "",
            recorderPicked: null,
            recorderPicking: false,

            dryRunActive: false,
            dryRunPaused: false,
            dryRunStepIndex: 0,
            dryRunEditStepId: null,
            dryRunSkippedPromptStepId: null,
            dryRunSkippedPromptStepNumber: null,
            dryRunAlreadySatisfied: null,
            selectedRecorderStepIds: [],
            dismissedBlockSuggestionIds: [],
            recorderLocatingStepId: null,
            recorderUndoStack: [],
            recorderInsertAt: null,
            recorderInsertMulti: false,
            recorderInsertCapturing: false,
            recorderRecentInsertedStepId: null,
            recorderDragStepId: null,
            recorderDragOverStepId: null,
            recorderDragOverPosition: null,

            wsStatus: "unknown",
            showRecorderPanel: false,
            showProgressPanel: false,
            progressTab: "me", // me | team
            studentProgressLoading: false,
            studentProgressError: "",
            studentProgressData: null,
            teamProgressLoading: false,
            teamProgressExporting: false,
            teamProgressError: "",
            teamProgressData: null,
            teamProgressDays: 30,
            teamProgressRole: "",
            canViewTeamProgress: false,
            canSeeRecorderToggle: false,
            canReviewRecordings: false,
            recorderTab: "record", // record | review | exercises | ai_creator
            aiCreatorPrompt: "",
            aiCreatorModule: "",
            aiCreatorPlaceholderIndex: 0,
            aiCreatorPlaceholderFading: false,
            aiCreatorLoading: false,
            aiCreatorRunning: false,
            aiCreatorStatusText: "",
            aiCreatorError: "",
            aiCreatorBlueprint: null,
            aiCreatorRunResult: null,
            adhocRecordReadEnabled: true,
            adhocRecordServerDisabled: false,
            currentHref: globalThis.location?.href || "",
            recorderReviewTab: false,
            reviewQueue: [],
            reviewLoading: false,
            reviewDetail: null,
            reviewComment: "",
            reviewPublishFailure: null,

            explorerExercises: [],
            explorerLoading: false,
            explorerUsingFallback: false,
            explorerQuery: "",
            explorerModuleFilter: "",
            explorerStatusFilter: "published",
            explorerScopeFilter: "tenant",
            explorerSelectedId: null,
            explorerDetail: null,
            explorerDetailLoading: false,
            explorerConfirmDeleteId: null,
            explorerDeletingId: null,
            explorerTryingId: null,

            hintMessage: "",
            hintTimestamp: null,
            hintTarget: null,
            activeStepTarget: null,
            hintVisible: false,
            hintHovered: false,
            hintExiting: false,
            hintCycle: 0,

            // Onboarding / Information panel
            onboardingChecked: false,
            onboardingActive: false,
            onboardingPhase: "idle", // idle | loading | form | transition | exiting
            onboardingCanSkip: false,
            onboardingSubmitting: false,
            onboardingSubmitError: "",
            onboardingForm: createEmptyOnboardingForm(),
            onboardingProfile: null,
            onboardingCatalog: ONBOARDING_TOPIC_META,
            onboardingErrors: { email: "", topics: "" },
            onboardingStep: 1,
            onboardingProgress: 0,
            onboardingJustCompleted: false,
        });

        this._reinforceStepKey = null;
        this._reinforceCount = 0;

        this.onShowTargetHint = async () => {
            const target = this.state.hintTarget || this.state.activeStepTarget;
            if (!target) return;
            const shown = showTargetHintOverlay(target);
            if (!shown) {
                this.notification?.add?.(
                    _t("The target element is not visible on this screen yet."),
                    { type: "info" }
                );
                return;
            }
            if (this._isSidebarOpen?.()) {
                await this.hideSidebar();
                showTargetHintOverlay(target);
            }
        };

        this._clearTargetHintState = () => {
            this._reinforceStepKey = null;
            this._reinforceCount = 0;
            this.state.activeStepTarget = null;
            this.state.hintTarget = null;
            hideTargetHintOverlay();
        };

        this._syncStepTargetFromPayload = (payload) => {
            const target = extractTargetHint(payload);
            if (payload && typeof payload === "object" && payload.current_step !== undefined) {
                const stepKey = `${payload.exercise_id || this.state.exerciseId || ""}:${payload.current_step ?? ""}`;
                if (this._reinforceStepKey !== stepKey) {
                    this._reinforceStepKey = stepKey;
                    this._reinforceCount = 0;
                    this.state.activeStepTarget = target || null;
                    this.state.hintTarget = null;
                    hideTargetHintOverlay();
                    return;
                }
            }
            if (target) {
                this.state.activeStepTarget = target;
            }
        };

        window.aiTutorDebug = window.aiTutorDebug || {};

        window.aiTutorDebug.showHint = (text, timestamp = new Date().toISOString(), target = null) => {
            this._setInlineHint(text, timestamp, target);
        };

        window.aiTutorDebug.hideHint = () => {
            this.closeInlineHint();
        };

        window.aiTutorDebug.showTargetHint = (target, caption) => {
            return showTargetHintOverlay(target, caption ? { caption } : {});
        };

        window.aiTutorDebug.hideTargetHint = () => {
            hideTargetHintOverlay();
        };

        window.aiTutorDebug.pushTutorMessage = (
            text,
            copyTargets = [],
            timestamp = new Date().toISOString()
        ) => {
            this._onTutorPush?.({
                type: "tutor_push",
                response: text,
                copy_targets: copyTargets,
                timestamp,
            });
        };

        window.aiTutorDebug.showOnboarding = ({
            canSkip = false,
            phase = "form",
            topics = [],
        } = {}) => {
            this._clearOnboardingTimers();
            if (
                this.state.recorderStatus === "idle" &&
                !this.state.dryRunActive &&
                !this.state.processActive
            ) {
                this.state.showRecorderPanel = false;
            }
            this._onboardingDebugPreview = true;
            this.state.onboardingChecked = true;
            this.state.onboardingActive = true;
            this.state.onboardingCanSkip = Boolean(canSkip);
            this.state.onboardingSubmitting = false;
            this.state.onboardingSubmitError = "";
            this.state.onboardingErrors = { email: "", topics: "" };
            this.state.onboardingForm = {
                ...createEmptyOnboardingForm(),
                topics: Array.isArray(topics) ? topics : [],
            };
            if (phase === "transition") {
                this.state.onboardingPhase = "transition";
                this.state.onboardingStep = 2;
                this.state.onboardingProgress = 68;
            } else {
                this.state.onboardingPhase = phase === "loading" ? "loading" : "form";
                this.state.onboardingStep = 1;
                this.state.onboardingProgress = 0;
            }
            this.showSidebar?.();
        };

        window.aiTutorDebug.hideOnboarding = () => {
            this._clearOnboardingTimers();
            this._onboardingDebugPreview = false;
            this.state.onboardingActive = false;
            this.state.onboardingPhase = "idle";
            this.state.onboardingJustCompleted = false;
        };
        // React to context changes
        useLayoutEffect(
            (currentContext) => {
                if (!currentContext) return;

                const model = currentContext.model;
                const newPlaceholder = this.modelPlaceholders[model] || this.modelPlaceholders.default;

                this._sendCurrentLiveContext();

                if (!this.state.isChatInitialized) {
                    this.state.placeholder = newPlaceholder;
                    this.createAiChat();
                    this.state.isChatInitialized = true;
                } else if (this.state.placeholder !== newPlaceholder) {
                    this.state.placeholder = newPlaceholder;
                    this.updateChatPlaceholder(newPlaceholder);
                }
            },
            () => [this.state.currentContext]
        );

        this._setInlineHint = (text, timestamp, target = null) => {
            const cleaned = (text || "")
                .toString()
                .replace(/\*\*/g, "")
                .replace(/\n+/g, " ")
                .replace(/\s+/g, " ")
                .trim();

            if (!cleaned) return;

            const resolvedTarget =
                extractTargetHint({ target }) ||
                (target && typeof target === "object" ? target : null) ||
                this.state.activeStepTarget ||
                null;
            const translated = translateKnownTutorText(cleaned);
            if (
                this.state.hintVisible &&
                !this.state.hintExiting &&
                this.state.hintMessage === translated
            ) {
                this._clearInlineHintTimers();
                this.state.hintTimestamp = normalizeTutorTimestamp(timestamp);
                if (resolvedTarget) this.state.hintTarget = resolvedTarget;
                this.state.hintHovered = false;
                this._scheduleInlineHintAutoHide();
                return;
            }

            this._clearInlineHintTimers();
            this.state.hintMessage = translated;
            this.state.hintTimestamp = normalizeTutorTimestamp(timestamp);
            this.state.hintTarget = resolvedTarget;
            this.state.hintHovered = false;
            this.state.hintExiting = false;
            this.state.hintCycle += 1;
            this.state.hintVisible = true;
            this._scheduleInlineHintAutoHide();
            // Use two animation frames so Owl renders the hint before measurement.
            requestAnimationFrame(() => {
                requestAnimationFrame(() => this._syncHintScrollPadding());
            });
        };

        this._resetInlineHintState = ({ clearMessage = false } = {}) => {
            this._clearInlineHintTimers();
            this.state.hintVisible = false;
            this.state.hintExiting = false;
            this.state.hintHovered = false;
            if (clearMessage) {
                this.state.hintMessage = "";
                this.state.hintTimestamp = null;
            }
            this._syncHintScrollPadding();
        };

        this.closeInlineHint = () => {
            if (!this.state.hintVisible && !this.state.hintExiting) return;

            this._clearInlineHintTimers();

            if (this.state.hintExiting) return;

            this.state.hintExiting = true;
            this._syncHintScrollPadding();
            this._hintExitTimer = setTimeout(() => {
                this._resetInlineHintState();
            }, 180);
        };

        this.pauseInlineHint = () => {
            this.state.hintHovered = true;
            this._clearInlineHintTimers();
        };

        this.resumeInlineHint = () => {
            this.state.hintHovered = false;
            if (this.state.hintVisible && !this.state.hintExiting) {
                this._scheduleInlineHintAutoHide();
            }
        };

        this._clearInlineHintTimers = () => {
            if (this._hintAutoHideTimer) {
                clearTimeout(this._hintAutoHideTimer);
                this._hintAutoHideTimer = null;
            }
            if (this._hintExitTimer) {
                clearTimeout(this._hintExitTimer);
                this._hintExitTimer = null;
            }
        };

        this._scheduleInlineHintAutoHide = () => {
            if (this._hintAutoHideTimer) {
                clearTimeout(this._hintAutoHideTimer);
            }
            this._hintAutoHideTimer = setTimeout(() => {
                this._hintAutoHideTimer = null;
                if (!this.state.hintHovered) {
                    this.closeInlineHint();
                }
            }, INLINE_HINT_AUTO_HIDE_MS);
        };
        // Lifecycle
        onMounted(() => {
            this.state.recorderRecentDrafts = this._readRecentRecorderDrafts();
            this._setupHistoryListener();
            this._setupTutorPushListener();
            this._syncColorScheme();

            const el = this._getOffcanvasEl();
            if (el) {
                this._onShown = () => this._afterShown();
                this._onHidden = () => this._afterHidden();
                el.addEventListener("shown.bs.offcanvas", this._onShown);
                el.addEventListener("hidden.bs.offcanvas", this._onHidden);
            }

            this._restoreRecorderSession();
            this._recorderPermissionPromise = this._loadRecorderPermission();
            this._loadRecorderModuleOptions();
            this.state.breadcrumbPath = this._getCurrentBreadcrumbPath();
            this._scheduleOnboardingTimer(() => {
                if (!this.state.onboardingChecked && !this._onboardingDebugPreview) {
                    this._loadOnboardingStatus({ preload: true });
                }
            }, 600);

            this.contextInterval = setInterval(() => {
                this._syncColorScheme();
                const liveHref = globalThis.location?.href || "";
                if (liveHref !== this.state.currentHref) {
                    this.state.currentHref = liveHref;
                }

                if (this.state.showRecorderPanel && this.state.recorderTab === "ai_creator") {
                    this._syncAiCreatorModule();
                }

                const newContext = this.contextService.getContext();
                if (!newContext) return;

                if (!this.state.currentContext || JSON.stringify(newContext) !== JSON.stringify(this.state.currentContext)) {
                    this.state.currentContext = newContext;
                }

                const breadcrumbPath = this._getCurrentBreadcrumbPath();
                if (breadcrumbPath !== this.state.breadcrumbPath) {
                    this.state.breadcrumbPath = breadcrumbPath;
                    this._sendCurrentLiveContext();
                }
            }, 250);

            this._aiCreatorPlaceholderInterval = setInterval(() => {
                if (
                    this._isSidebarOpen() &&
                    this.state.showRecorderPanel &&
                    this.state.recorderTab === "ai_creator" &&
                    !this._aiCreatorPromptHovered &&
                    !(this.state.aiCreatorPrompt || "").trim()
                ) {
                    this.state.aiCreatorPlaceholderFading = true;
                    clearTimeout(this._aiCreatorPlaceholderFadeTimer);
                    this._aiCreatorPlaceholderFadeTimer = setTimeout(() => {
                        if (this._isUnmounted) return;
                        const activeList = this.aiCreatorActiveExamplePrompts;
                        if (activeList.length > 1) {
                            this.state.aiCreatorPlaceholderIndex =
                                ((this.state.aiCreatorPlaceholderIndex || 0) + 1) %
                                activeList.length;
                        }
                        this.state.aiCreatorPlaceholderFading = false;
                    }, 280);
                }
            }, 8500);

            this.observer = new MutationObserver(() => this._scheduleChatLayoutSync());

            if (this.chatUiRef?.el) {
                this.observer.observe(this.chatUiRef.el, { childList: true, subtree: true });
            }

            this._recListener = (ev) => {
                this.state.wsStatus = this.aiWs?.isOpen?.() ? "online" : "offline";
                if (!ev) return;

                if (ev.event_type === "STEP_UPDATED" && ev.step?.id) {
                    const updatedSteps = (this.state.recorderSteps || []).map((s) =>
                        s?.id === ev.step.id ? ev.step : s
                    );
                    this.state.recorderSteps = updatedSteps;
                    return;
                }

                if (ev.event_type === "STEP_GENERATED" && ev.step) {
                    const stepId = ev.step.id;
                    const insertIdx = Number.isInteger(ev.insert_index) ? ev.insert_index : null;
                    const res = insertStepsAt(this.state.recorderSteps || [], [ev.step], insertIdx);
                    if (res.insertedCount > 0) {
                        this.state.recorderSteps = res.steps;
                        this.state.recorderMissionSplit = null;
                        if (isBusinessMilestoneTarget(ev.step)) {
                            this._captureReferenceScreenshotForStep(stepId);
                        }
                        if (insertIdx !== null) {
                            this._reconcileDryRunForInsertion(res.insertedIndex, res.insertedCount);
                            this._flashInsertedStep(stepId);
                        }
                    }
                    return;
                }

                if (ev.event_type === "INSERT_CAPTURE_COMPLETED") {
                    this.state.recorderInsertCapturing = false;
                    this.state.recorderInsertAt = null;
                    this.state.recorderStatus = "paused";
                    this.showSidebar?.();
                    if (ev.step?.id) {
                        this._flashInsertedStep(ev.step.id);
                        this._scrollToRecorderStep?.(ev.step.id);
                    }
                    this.notification?.add?.(
                        _t("Inserted step #%s.", (Number(ev.insert_index) || 0) + 1),
                        { type: "success" }
                    );
                    return;
                }

                if (ev.event_type === "INSERT_CURSOR_ADVANCED") {
                    if (Number.isInteger(ev.next_index)) {
                        this.state.recorderInsertAt = ev.next_index;
                    }
                    this.notification?.add?.(
                        _t("Inserted step #%s. Perform the next action or pause.", (Number(ev.insert_index) || 0) + 1),
                        { type: "info" }
                    );
                    return;
                }

                if (ev.event_type !== "STEP_SAVED") return;

                const _id = ev._id || ev.step_id || ev.event_id || `${Date.now()}_${Math.random().toString(16).slice(2)}`;
                if ((this.state.recorderFeed || []).some((x) => x?._id === _id)) return;

                this.state.recorderFeed = [{ ...ev, _id }, ...(this.state.recorderFeed || [])].slice(0, 60);
            };
            this.aiRecorder.subscribe(this._recListener);

            this.state.wsStatus = this.aiWs?.isOpen?.() ? "online" : "offline";
            this._restoreActiveExerciseSession();

            this._onTutorHint = (ev) => {
                const msg = ev?.kind ? ev.data : ev;
                if (!msg || typeof msg !== "object") return;
                if (msg.type !== "tutor_hint") return;

                const text =
                    msg.message ||
                    msg.response ||
                    msg.content ||
                    msg.text ||
                    "";

                if (!text) return;

                const hintTarget = extractTargetHint(msg);
                if (hintTarget) {
                    this.state.activeStepTarget = hintTarget;
                }
                this._setInlineHint(text, msg.timestamp, hintTarget);
            };

            if (!this._tutorHintSubscribed) {
                this.aiWs.subscribe(this._onTutorHint);
                this._tutorHintSubscribed = true;
            }

            this._onContextAck = (ev) => {
                const msg = ev?.kind ? ev.data : ev;
                if (!msg || typeof msg !== "object") return;
                if (msg.type !== "context_ack") return;
                if (
                    msg.mode === "awaiting_resume_confirmation" ||
                    msg.reason === "awaiting_resume_confirmation"
                ) {
                    this._restoreActiveExerciseSession();
                }
            };

            if (!this._contextAckSubscribed) {
                this.aiWs.subscribe(this._onContextAck);
                this._contextAckSubscribed = true;
            }

            this._onTutorHintEvent = (e) => {
                const data = e?.detail;
                if (!data) return;
                this._onTutorHint({ kind: "tutor_hint", data });
            };

            window.addEventListener("ai:tutor_hint", this._onTutorHintEvent);

            this._onOpenTutorHintEvent = (e) => {
                const detail = e?.detail;
                if (!detail || typeof detail !== "object") return;
                const text = String(detail.text || this.state.hintMessage || "").trim();
                if (!text) return;
                const hintTarget =
                    extractTargetHint({ target: detail.target }) ||
                    (detail.target && typeof detail.target === "object" ? detail.target : null) ||
                    this.state.hintTarget ||
                    null;
                if (hintTarget) {
                    this.state.activeStepTarget = hintTarget;
                }
                this._setInlineHint(text, detail.timestamp || this.state.hintTimestamp, hintTarget);
            };

            window.addEventListener(OPEN_TUTOR_HINT_EVENT, this._onOpenTutorHintEvent);

            this._onOpenRecorderPanelEvent = () => {
                this.openRecorderPanel({ openSidebar: true });
            };
            window.addEventListener(OPEN_RECORDER_PANEL_EVENT, this._onOpenRecorderPanelEvent);

            this._onProactiveExerciseLaunchEvent = (e) => {
                const suggestion = e?.detail?.suggestion;
                if (!suggestion) return;
                this._launchProactiveExercise(suggestion);
            };
            window.addEventListener(
                PROACTIVE_EXERCISE_LAUNCH_EVENT,
                this._onProactiveExerciseLaunchEvent
            );

            this._onContextualSuggestionEvent = (e) => {
                const suggestion = e?.detail?.suggestion || null;
                if (suggestion?.exercise_code && suggestion?.title) {
                    this.state.contextualSuggestion = suggestion;
                } else {
                    this.state.contextualSuggestion = null;
                }
            };
            window.addEventListener(
                CONTEXTUAL_SUGGESTION_EVENT,
                this._onContextualSuggestionEvent
            );

            this._onContextualSuggestionClearEvent = () => {
                this.state.contextualSuggestion = null;
            };
            window.addEventListener(
                CONTEXTUAL_SUGGESTION_CLEAR_EVENT,
                this._onContextualSuggestionClearEvent
            );
            this.state.contextualSuggestion = window[CONTEXTUAL_SUGGESTION_STATE_KEY] || null;

            this._onFeatureQuestUpdatedEvent = () => {
                this._ensureEmptyChatSuggestion?.({ refresh: true });
            };
            window.addEventListener(FEATURE_QUEST_UPDATED_EVENT, this._onFeatureQuestUpdatedEvent);

            this._onExerciseChoiceEvent = (e) => {
                const detail = e?.detail || {};
                const action = detail.action === "cancel" ? "cancel" : "start";

                this._handleExerciseChoice({
                    exerciseId: detail.exerciseId || this.state.exerciseId,
                    answer: detail.answer || (action === "start" ? "Yes" : "No"),
                    action,
                });
            };

            window.addEventListener(EXERCISE_CHOICE_EVENT, this._onExerciseChoiceEvent);

            this._onExerciseSkipStepEvent = (e) => {
                const detail = e?.detail || {};
                const exerciseId = this._normalizeExerciseId(
                    detail.exerciseId || this.state.exerciseId
                );
                if (exerciseId) {
                    this.state.exerciseId = exerciseId;
                }
                this.onSkipStep({ allowOptional: true });
            };

            window.addEventListener(EXERCISE_SKIP_STEP_EVENT, this._onExerciseSkipStepEvent);

            this._onDryRunActionEvent = (e) => {
                this._handleDryRunAction(e?.detail || {});
            };
            window.addEventListener(DRY_RUN_ACTION_EVENT, this._onDryRunActionEvent);

            requestAnimationFrame(() => {
                this._startCopyButtonsObserver?.();
                this._installManualSelectionGuard?.();
                this._setupComposerOverflowTracking();
                this._syncComposerOverflowState();
                this._applyColorSchemeToChat();
                this._syncComposerDisabledState();
            });

            const scopeKey = this._aiCreatorCheckpointScope();
            const pendingCreatorCheckpoint = loadAiCreatorReloadCheckpoint({ scopeKey });
            if (pendingCreatorCheckpoint) {
                this._aiCreatorResumeTimer = globalThis.setTimeout(async () => {
                    this._aiCreatorResumeTimer = null;
                    if (this._isUnmounted) return;
                    try {
                        await this._recorderPermissionPromise;
                        await waitForLoadingHidden(8000);
                    } catch {
                        // ignore
                    }
                    if (this._isUnmounted) return;
                    const cp = loadAiCreatorReloadCheckpoint({ scopeKey });
                    if (!cp) return;
                    clearAiCreatorReloadCheckpoint({ scopeKey });
                    if (!this.state.canSeeRecorderToggle) return;
                    this.runAiCreatorEndToEnd({ resumeCheckpoint: cp });
                }, 1200);
            }
        });

        onWillUnmount(() => {
            if (this._aiCreatorResumeTimer) {
                clearTimeout(this._aiCreatorResumeTimer);
                this._aiCreatorResumeTimer = null;
            }
            const el = this._getOffcanvasEl();
            if (el && this._onShown) el.removeEventListener("shown.bs.offcanvas", this._onShown);
            if (el && this._onHidden) el.removeEventListener("hidden.bs.offcanvas", this._onHidden);

            clearInterval(this.contextInterval);
            clearInterval(this._aiCreatorPlaceholderInterval);
            this._aiCreatorPlaceholderInterval = null;
            clearTimeout(this._aiCreatorPlaceholderFadeTimer);
            this._aiCreatorPlaceholderFadeTimer = null;
            this._teardownTutorPushListener();
            this._teardownHistoryListener();
            this._resetInlineHintState({ clearMessage: true });

            if (this.observer) this.observer.disconnect();
            this.observer = null;

            if (this._chatLayoutSyncRaf) {
                cancelAnimationFrame(this._chatLayoutSyncRaf);
                this._chatLayoutSyncRaf = null;
            }
            if (this._conversationReadSyncTimer) {
                clearTimeout(this._conversationReadSyncTimer);
                this._conversationReadSyncTimer = null;
            }
            this._clearOnboardingTimers();
            this._removeEmptyChatSuggestion();
            this._isUnmounted = true;
            this.stopAiCreatorRun({ preserveCheckpoint: true });
            this._cancelPendingProgressCards();
            this._clearReferenceCaptureTimers();
            this._clearDryRunVisualTimers();
            this._visualFallbackTracker?.reset?.();

            this._teardownAntiAutoScroll();
            this._teardownFeedbackObserver();

            document.body.classList.remove("o_ai_pick_mode");

            if (this._recListener) {
                this.aiRecorder.unsubscribe(this._recListener);
                this._recListener = null;
            }

            if (this._tutorPushSubscribed && this._onTutorPush) {
                this.aiWs.unsubscribe(this._onTutorPush);
                this._tutorPushSubscribed = false;
            }

            if (this._tutorHintSubscribed && this._onTutorHint) {
                this.aiWs.unsubscribe(this._onTutorHint);
                this._tutorHintSubscribed = false;
            }

            if (this._contextAckSubscribed && this._onContextAck) {
                this.aiWs.unsubscribe(this._onContextAck);
                this._contextAckSubscribed = false;
            }

            if (this._onTutorHintEvent) {
                window.removeEventListener("ai:tutor_hint", this._onTutorHintEvent);
                this._onTutorHintEvent = null;
            }

            if (this._onOpenTutorHintEvent) {
                window.removeEventListener(OPEN_TUTOR_HINT_EVENT, this._onOpenTutorHintEvent);
                this._onOpenTutorHintEvent = null;
            }

            if (this._onOpenRecorderPanelEvent) {
                window.removeEventListener(OPEN_RECORDER_PANEL_EVENT, this._onOpenRecorderPanelEvent);
                this._onOpenRecorderPanelEvent = null;
            }

            if (this._onProactiveExerciseLaunchEvent) {
                window.removeEventListener(
                    PROACTIVE_EXERCISE_LAUNCH_EVENT,
                    this._onProactiveExerciseLaunchEvent
                );
                this._onProactiveExerciseLaunchEvent = null;
            }
            if (this._onContextualSuggestionEvent) {
                window.removeEventListener(
                    CONTEXTUAL_SUGGESTION_EVENT,
                    this._onContextualSuggestionEvent
                );
                this._onContextualSuggestionEvent = null;
            }
            if (this._onContextualSuggestionClearEvent) {
                window.removeEventListener(
                    CONTEXTUAL_SUGGESTION_CLEAR_EVENT,
                    this._onContextualSuggestionClearEvent
                );
                this._onContextualSuggestionClearEvent = null;
            }

            if (this._onFeatureQuestUpdatedEvent) {
                window.removeEventListener(
                    FEATURE_QUEST_UPDATED_EVENT,
                    this._onFeatureQuestUpdatedEvent
                );
                this._onFeatureQuestUpdatedEvent = null;
            }

            if (this._onExerciseChoiceEvent) {
                window.removeEventListener(EXERCISE_CHOICE_EVENT, this._onExerciseChoiceEvent);
                this._onExerciseChoiceEvent = null;
            }

            if (this._onExerciseSkipStepEvent) {
                window.removeEventListener(EXERCISE_SKIP_STEP_EVENT, this._onExerciseSkipStepEvent);
                this._onExerciseSkipStepEvent = null;
            }

            if (this._onDryRunActionEvent) {
                window.removeEventListener(DRY_RUN_ACTION_EVENT, this._onDryRunActionEvent);
                this._onDryRunActionEvent = null;
            }
            this._detachDryRunListeners();

            if (this.state.timerInterval) {
                clearInterval(this.state.timerInterval);
                this.state.timerInterval = null;
            }

            this._cancelRedirectStepWaiter?.();

            this._seenTutorPushIds = null;

            if (this._copyButtonsObserver) {
                this._copyButtonsObserver.disconnect();
                this._copyButtonsObserver = null;
            }

            this._removeManualSelectionGuard?.();
            this._teardownComposerOverflowTracking();
        });

        this.onHandleMouseDown = useMouseListeners({
            onMouseDown: this.onMouseDown,
            onMouseMove: this.onMouseMove,
            onMouseUp: this.onMouseUp,
        });
    }
    // COPY BUTTON HELPERS
    _getChatContainer() {
        return this.containerRef.el?.querySelector?.("#chat-ui-container") || document.querySelector("#chat-ui-container");
    }

    _getMessageItems() {
        const container = this._getChatContainer();
        if (!container) return [];
        return Array.from(
            container.querySelectorAll(".nlux-comp-chatItem--received, .nlux-comp-chatItem--sent")
        );
    }

    _getMessageHost(itemEl) {
        if (!itemEl) return null;

        return (
            itemEl.querySelector(".nlux-comp-message") ||
            itemEl.querySelector(".nlux-comp-bubble") ||
            itemEl.querySelector('[class*="comp-message"]') ||
            itemEl.querySelector('[class*="bubble"]') ||
            null
        );
    }

    _getMessageTextBlock(messageHost) {
        if (!messageHost) return null;

        return (
            messageHost.querySelector(".nlux-markdown-container") ||
            messageHost.querySelector(".nlux-comp-messageContent") ||
            messageHost.querySelector(".nlux-comp-messageText") ||
            messageHost.querySelector('[class*="messageContent"]') ||
            messageHost.querySelector('[class*="messageText"]') ||
            messageHost.querySelector('[class*="markdown"]') ||
            messageHost.firstElementChild ||
            null
        );
    }

    _findFooterRow(messageHost) {
        if (!messageHost) return null;
        return messageHost.querySelector(".ai-msg-footer");
    }

    _ensureFooterRow(messageHost, itemEl) {
        const textBlock = this._getMessageTextBlock(messageHost);
        if (!textBlock) return null;

        let footer = this._findFooterRow(messageHost);
        if (footer) {
            if (footer.nextElementSibling !== textBlock) {
                textBlock.insertAdjacentElement("beforebegin", footer);
            }
            return footer;
        }

        footer = document.createElement("div");
        footer.className = "ai-msg-footer";
        textBlock.insertAdjacentElement("beforebegin", footer);

        return footer;
    }

    _findExistingFeedbackRows(messageHost) {
        if (!messageHost) return [];
        return Array.from(
            messageHost.querySelectorAll(
                ".nlux-comp-messageFeedback, .nlux-comp-chatItem-actions, .nlux-comp-message-actions"
            )
        );
    }

    _findExistingFeedbackButtons(messageHost) {
        const rows = this._findExistingFeedbackRows(messageHost);
        if (!rows.length) return [];

        return rows.flatMap((row) =>
            Array.from(row.querySelectorAll("button")).filter((btn) => !btn.classList.contains("ai-copy-btn"))
        );
    }

    _moveFeedbackButtonsToFooter(messageHost, footer) {
        return;
    }

    _findCommentButton(containerEl) {
        if (!containerEl) return null;

        const buttons = Array.from(containerEl.querySelectorAll("button"));
        return buttons.find((btn) => {
            const title = (btn.getAttribute("title") || "").toLowerCase();
            const aria = (btn.getAttribute("aria-label") || "").toLowerCase();
            const dataAct = (btn.dataset.act || "").toLowerCase();
            const html = (btn.innerHTML || "").toLowerCase();

            return (
                title.includes("comment") ||
                aria.includes("comment") ||
                dataAct === "comment" ||
                html.includes("fa-comment")
            );
        }) || null;
    }

    _getCopyTextFromItem(itemEl) {
        const messageHost = this._getMessageHost(itemEl);
        const textBlock = this._getMessageTextBlock(messageHost);

        return (
            textBlock?.innerText ||
            textBlock?.textContent ||
            messageHost?.innerText ||
            ""
        ).trim();
    }

    _buildCopyButton(itemEl) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "ai-msg-action ai-copy-btn";
        btn.setAttribute("aria-label", "Copy message");
        btn.setAttribute("title", "Copy");
        btn.setAttribute("data-original-title", "Copy");
        btn.setAttribute("data-copy-icon", this._copySvg());
        btn.setAttribute("data-check-icon", this._checkSvg());

        btn.innerHTML = btn.getAttribute("data-copy-icon");

        btn.addEventListener("click", async (ev) => {
            ev.preventDefault();
            ev.stopPropagation();

            const text = this._getCopyTextFromItem(itemEl);
            if (!text) return;

            const copied = await this._copyTextToClipboard(text);
            this._flashCopyButton(btn, copied);
        });

        return btn;
    }

    _insertCopyButton(actionsRow, copyBtn) {
        if (!actionsRow || !copyBtn) return;
        actionsRow.insertAdjacentElement("afterbegin", copyBtn);
    }

    _isSyntheticQuestItem(itemEl) {
        if (!itemEl) return false;
        return Boolean(
            itemEl.classList?.contains("ai-quest-chat-item") ||
            itemEl.dataset?.aiEmptyChatSuggestion === "true" ||
            itemEl.dataset?.aiCreatorRewardNudge === "true"
        );
    }

    _getRealReceivedChatItems(root = null) {
        const container = root || this.chatUiRef?.el;
        if (!container) return [];
        return Array.from(
            container.querySelectorAll(".nlux-comp-chatItem.nlux-comp-chatItem--received")
        ).filter((itemEl) => !this._isSyntheticQuestItem(itemEl));
    }

    _syncMessageSequenceClasses(items = null) {
        const messageItems = items || this._getMessageItems();
        if (!messageItems.length) return;

        messageItems.forEach((itemEl, index) => {
            itemEl.classList.remove("ai-received-run-start");

            if (!itemEl.classList.contains("nlux-comp-chatItem--received") || this._isSyntheticQuestItem(itemEl)) {
                return;
            }

            const prevItem = messageItems[index - 1];
            const nextItem = messageItems[index + 1];
            const prevIsReceived =
                !!prevItem?.classList?.contains("nlux-comp-chatItem--received") &&
                !this._isSyntheticQuestItem(prevItem);
            const nextIsReceived =
                !!nextItem?.classList?.contains("nlux-comp-chatItem--received") &&
                !this._isSyntheticQuestItem(nextItem);

            if (!prevIsReceived && nextIsReceived) {
                itemEl.classList.add("ai-received-run-start");
            }
        });
    }

    _ensureCopyButtons() {
        const items = this._getMessageItems();
        if (!items.length) return;

        this._syncMessageSequenceClasses(items);

        items.forEach((itemEl) => {
            if (this._isSyntheticQuestItem(itemEl)) return;
            const messageHost = this._getMessageHost(itemEl);
            if (!messageHost) return;

            const footer = this._ensureFooterRow(messageHost, itemEl);
            if (!footer) return;

            this._moveFeedbackButtonsToFooter(messageHost, footer);

            if (!footer.querySelector(".ai-copy-btn")) {
                const copyBtn = this._buildCopyButton(itemEl);
                this._insertCopyButton(footer, copyBtn);
            }
        });

        this._highlightCopyTargets(items);
    }
    // COPY-TARGET HIGHLIGHTING (clickable values inside instructions)
    _registerCopyTargets(displayText, copyTargets) {
        if (!Array.isArray(copyTargets) || !copyTargets.length) return;

        const key = normalizeForCopyTargetLookup(displayText);
        if (!key) return;

        const registry = getCopyTargetsRegistry();
        registry.set(key, copyTargets);

        while (registry.size > COPY_TARGETS_REGISTRY_MAX_SIZE) {
            const oldestKey = registry.keys().next().value;
            registry.delete(oldestKey);
        }
    }

    _prepareAssistantDisplayText(rawText, copyTargets) {
        const cleaned = String(rawText || "").trim();
        if (!cleaned) return "";

        const displayText = stripNewlinesAroundCopyTargets(
            translateKnownTutorText(cleaned),
            copyTargets
        );
        this._registerCopyTargets(displayText, copyTargets);
        return displayText;
    }

    _highlightCopyTargets(items) {
        const registry = getCopyTargetsRegistry();
        if (!registry.size) return;

        items.forEach((itemEl) => {
            if (!itemEl.classList.contains("nlux-comp-chatItem--received")) return;

            const messageHost = this._getMessageHost(itemEl);
            const textBlock = this._getMessageTextBlock(messageHost);
            if (!textBlock || textBlock.dataset.copyHighlighted === "1") return;

            const key = normalizeForCopyTargetLookup(textBlock.textContent || "");
            const targets = registry.get(key);

            if (targets?.length) {
                textBlock.dataset.copyHighlighted = "1";
                this._wrapCopyTargetsInElement(textBlock, targets);
            }
        });
    }

    _wrapCopyTargetsInElement(rootEl, targets) {
        const walker = document.createTreeWalker(rootEl, NodeFilter.SHOW_TEXT, {
            acceptNode: (node) =>
                node.parentElement?.closest(".ai-copy-value")
                    ? NodeFilter.FILTER_REJECT
                    : NodeFilter.FILTER_ACCEPT,
        });

        const textNodes = [];
        let node;
        while ((node = walker.nextNode())) {
            textNodes.push(node);
        }

        textNodes.forEach((textNode) => {
            this._replaceTextNodeWithCopySegments(textNode, targets);
        });
    }

    _replaceTextNodeWithCopySegments(textNode, targets) {
        const raw = textNode.textContent;
        if (!raw) return;

        const segments = buildCopySegments(raw, targets);
        if (segments.length === 1 && !segments[0].isCopy) return;

        const parent = textNode.parentNode;
        if (!parent) return;

        const fragment = document.createDocumentFragment();
        segments.forEach((seg) => {
            if (seg.isCopy) {
                fragment.appendChild(this._buildCopyValueSpan(seg));
            } else if (seg.text) {
                fragment.appendChild(document.createTextNode(seg.text));
            }
        });

        parent.replaceChild(fragment, textNode);
    }

    _buildCopyValueSpan(segment) {
        const span = document.createElement("span");
        span.className = "ai-copy-value";
        span.textContent = segment.text;
        span.setAttribute("role", "button");
        span.setAttribute("tabindex", "0");
        span.setAttribute("title", segment.copyLabel);
        span.setAttribute("aria-label", segment.copyLabel);

        const doCopy = async (ev) => {
            ev.preventDefault();
            ev.stopPropagation();

            const copied = await this._copyTextToClipboard(segment.text);
            this._flashCopyValueSpan(span, copied, segment.copyLabel);
        };

        span.addEventListener("mousedown", (ev) => {
            ev.preventDefault();
            ev.stopPropagation();
        });
        span.addEventListener("click", doCopy);
        span.addEventListener("keydown", (ev) => {
            if (ev.key === "Enter" || ev.key === " ") doCopy(ev);
        });

        return span;
    }

    _flashCopyValueSpan(span, copied, originalLabel) {
        if (!span) return;

        clearTimeout(span.__copyResetTimer);
        span.classList.remove("is-copied", "is-copy-failed");

        const flashLabel = copied ? _t("Copied!") : _t("Copy failed");
        span.classList.add(copied ? "is-copied" : "is-copy-failed");
        span.setAttribute("title", flashLabel);
        span.setAttribute("aria-label", flashLabel);

        span.__copyResetTimer = setTimeout(() => {
            span.classList.remove("is-copied", "is-copy-failed");
            span.setAttribute("title", originalLabel);
            span.setAttribute("aria-label", originalLabel);
        }, 1500);
    }

    _startCopyButtonsObserver() {
        const container = this._getChatContainer();
        if (!container) return;

        this._ensureCopyButtons();

        if (this._copyButtonsObserver) {
            this._copyButtonsObserver.disconnect();
        }

        this._copyButtonsObserver = new MutationObserver(() => {
            this._ensureCopyButtons();
        });

        this._copyButtonsObserver.observe(container, {
            childList: true,
            subtree: true,
        });
    }

    _hasManualSelection() {
        const sel = window.getSelection?.();
        if (!sel) return false;
        return !sel.isCollapsed && !!String(sel).trim();
    }

    _isSelectableMessageTarget(target) {
        if (!target?.closest) return false;

        return !!target.closest(
            ".nlux-markdown-container, " +
            ".nlux-comp-messageContent, " +
            ".nlux-comp-messageText, " +
            ".nlux-comp-message, " +
            ".ai-inline-hint-text, " +
            ".ai_push_body"
        );
    }

    _isNonSelectableActionTarget(target) {
        if (!target?.closest) return false;

        return !!target.closest(
            "button, a, input, textarea, select, label, " +
            ".ai-msg-footer, .ai_feedback_bar, .ai_feedback_popover, " +
            ".ai-copy-btn, .ai_feedback_btn, .ai-exercise-actions, .ai-quick-replies, .ai-quota-actions, .ai-copy-value"
        );
    }

    _installManualSelectionGuard() {
        const root = this._getChatContainer() || this.chatUiRef?.el;
        if (!root || this._manualSelectionGuardInstalled) return;

        this._onSelectionMouseDown = (ev) => {
            if (this._isNonSelectableActionTarget(ev.target)) return;
            if (!this._isSelectableMessageTarget(ev.target)) return;

            this._manualSelecting = true;
            ev.stopPropagation();
        };

        this._onSelectionMouseUp = (ev) => {
            if (!this._manualSelecting) return;

            ev.stopPropagation();

            setTimeout(() => {
                if (this._hasManualSelection()) {
                    this._setComposerAutoFocus(false);

                    const active = document.activeElement;
                    if (active?.closest?.(".nlux-composer-container")) {
                        active.blur();
                    }
                }
                this._manualSelecting = false;
            }, 0);
        };

        this._onSelectionClick = (ev) => {
            if (this._isNonSelectableActionTarget(ev.target)) return;
            if (!this._isSelectableMessageTarget(ev.target)) return;

            if (this._hasManualSelection()) {
                ev.stopPropagation();
            }
        };

        root.addEventListener("mousedown", this._onSelectionMouseDown, true);
        root.addEventListener("mouseup", this._onSelectionMouseUp, true);
        root.addEventListener("click", this._onSelectionClick, true);

        this._manualSelectionGuardInstalled = true;
    }

    _removeManualSelectionGuard() {
        const root = this._getChatContainer() || this.chatUiRef?.el;
        if (!root || !this._manualSelectionGuardInstalled) return;

        if (this._onSelectionMouseDown) {
            root.removeEventListener("mousedown", this._onSelectionMouseDown, true);
        }
        if (this._onSelectionMouseUp) {
            root.removeEventListener("mouseup", this._onSelectionMouseUp, true);
        }
        if (this._onSelectionClick) {
            root.removeEventListener("click", this._onSelectionClick, true);
        }

        this._onSelectionMouseDown = null;
        this._onSelectionMouseUp = null;
        this._onSelectionClick = null;
        this._manualSelectionGuardInstalled = false;
        this._manualSelecting = false;
    }

    get plansUrl() {
        return resolveTutorPlansUrl(this.aiWs?.plansUrl, TUTOR_PLANS_URL);
    }

    get assistantAvatarUrl() {
        return TUTOR_ASSISTANT_AVATAR_URL;
    }

    get onboardingTopicOptions() {
        return (this.state.onboardingCatalog || ONBOARDING_TOPIC_META).map((item) => item.id);
    }

    get onboardingTopicCards() {
        return this.state.onboardingCatalog || ONBOARDING_TOPIC_META;
    }

    get onboardingRoleOptions() {
        return ONBOARDING_ROLES;
    }

    get onboardingOdooVersionOptions() {
        return ONBOARDING_ODOO_VERSIONS;
    }

    get onboardingPreviewExercise() {
        return getOnboardingPreviewExercise(
            this.state.onboardingForm?.topics,
            this.onboardingTopicCards
        );
    }

    get onboardingFormReady() {
        return isOnboardingFormReady(this.state.onboardingForm, this.onboardingTopicCards);
    }

    get isOnboardingDeferred() {
        return shouldDeferOnboardingForActiveSession({
            recorderStatus: this.state.recorderStatus,
            showRecorderPanel: this.state.showRecorderPanel,
            dryRunActive: this.state.dryRunActive,
            processActive: this.state.processActive,
            proactiveLaunchActive: this.state.proactiveLaunchActive,
        });
    }

    get showOnboardingOverlay() {
        return isOnboardingOverlayVisible({
            onboardingActive: this.state.onboardingActive,
            recorderStatus: this.state.recorderStatus,
            showRecorderPanel: this.state.showRecorderPanel,
            dryRunActive: this.state.dryRunActive,
            processActive: this.state.processActive,
            proactiveLaunchActive: this.state.proactiveLaunchActive,
        });
    }

    get onboardingStageGreeting() {
        const firstName = extractOnboardingFirstName(this.state.onboardingForm?.fullName);
        if (firstName) {
            return _t("Welcome, %s", firstName);
        }
        return _t("Your workspace is ready");
    }

    get onboardingPrepStepLabel() {
        return buildOnboardingPrepStepLabel(
            this.state.onboardingForm?.topics,
            (text) => this.translate(text),
            this.onboardingTopicCards
        );
    }

    get hintTimeAgo() {
        return formatTimeAgo(this.state.hintTimestamp);
    }

    get unreadCount() {
        return this.aiChatStore?.state?.unreadCount || 0;
    }

    get showUnreadIndicator() {
        return (
            !this.state.showRecorderPanel &&
            this.unreadCount > 0 &&
            !this.aiChatStore?.state?.isAtBottom
        );
    }

    get unreadIndicatorLabel() {
        return this.unreadCount > 1 ? _t("%s new messages", this.unreadCount) : _t("New message");
    }

    get wsStatusLabel() {
        const status = String(this.state.wsStatus || "unknown").toLowerCase();
        const labels = {
            online: _t("online"),
            offline: _t("offline"),
            unknown: _t("unknown"),
        };
        return labels[status] || this.state.wsStatus || labels.unknown;
    }

    translate(text, ...args) {
        return _t(text, ...args);
    }

    jumpToNewestMessage() {
        this._scrollConversationToBottom({ smooth: true });
        this.aiChatStore?.markRead?.();
        this.aiChatStore?.setAtBottom?.(true);
    }

    get currentRouteLabel() {
        return this.state.breadcrumbPath || this.currentContextLabel || "";
    }

    _getLiveContextRoute() {
        return this.state.breadcrumbPath || this._getCurrentBreadcrumbPath() || this.currentContextLabel || "";
    }

    _sendCurrentLiveContext({ force = false } = {}) {
        const ctx = this.state.currentContext;
        if (!ctx?.model) return;
        try {
            this.aiWs?.sendLiveContext?.({
                context_model: ctx.model,
                route: this._getLiveContextRoute(),
                force,
            });
        } catch (_) {}
    }

    get currentContextLabel() {
        const model = this.state.currentContext?.model;
        if (!model) return "";

        const modelLabels = {
            "sale.order": _t("Sales"),
            "account.move": _t("Accounting"),
            "project.task": _t("Project Tasks"),
        };

        if (modelLabels[model]) return modelLabels[model];

        return model
            .split(".")
            .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
            .join(" / ");
    }

    _getCurrentBreadcrumbPath() {
        const roots = Array.from(
            document.querySelectorAll(
                ".o_control_panel_breadcrumbs .o_breadcrumb, .o_navbar_breadcrumbs .o_breadcrumb, .o_fallback_breadcrumbs .o_breadcrumb"
            )
        );
        const root = roots.find((el) => el?.getClientRects?.().length) || roots[0];
        if (!root) return "";

        const parts = Array.from(root.querySelectorAll(".breadcrumb .breadcrumb-item a"), (el) =>
            cleanText(el.textContent)
        );
        const currentLabel = cleanText(root.querySelector(".o_last_breadcrumb_item")?.textContent);
        if (currentLabel) {
            parts.push(currentLabel);
        }

        return parts
            .filter((part, index, allParts) => part && part !== "..." && allParts[index - 1] !== part)
            .join(" / ");
    }

    _copySvg() {
        return `
            <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
                <path fill="currentColor" d="M16 1H6a2 2 0 0 0-2 2v12h2V3h10V1zm3 4H10a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2zm0 16H10V7h9v14z"/>
            </svg>
        `;
    }

    _checkSvg() {
        return `
            <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
                <path
                    fill="currentColor"
                    d="M9 16.17 4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z"
                />
            </svg>
        `;
    }

    async _copyTextToClipboard(text) {
        const value = (text || "").trim();
        if (!value) return false;

        try {
            if (navigator.clipboard?.writeText) {
                await navigator.clipboard.writeText(value);
                return true;
            }
        } catch {}

        try {
            const ta = document.createElement("textarea");
            ta.value = value;
            ta.setAttribute("readonly", "readonly");
            ta.style.position = "fixed";
            ta.style.opacity = "0";
            ta.style.pointerEvents = "none";
            document.body.appendChild(ta);
            ta.focus();
            ta.select();
            const ok = document.execCommand("copy");
            document.body.removeChild(ta);
            return !!ok;
        } catch {
            return false;
        }
    }

    _flashCopyButton(btn, copied) {
        if (!btn) return;

        const originalTitle = btn.getAttribute("data-original-title") || "Copy";
        const copyIcon = btn.getAttribute("data-copy-icon") || this._copySvg();
        const checkIcon = btn.getAttribute("data-check-icon") || this._checkSvg();

        btn.classList.remove("is-copied", "is-copy-failed");
        clearTimeout(btn.__copyResetTimer);

        if (copied) {
            btn.classList.add("is-copied");
            btn.setAttribute("title", "Copied");
            btn.setAttribute("aria-label", "Copied");
            btn.innerHTML = checkIcon;
        } else {
            btn.classList.add("is-copy-failed");
            btn.setAttribute("title", "Copy failed");
            btn.setAttribute("aria-label", "Copy failed");
            btn.innerHTML = copyIcon;
        }

        btn.__copyResetTimer = setTimeout(() => {
            btn.classList.remove("is-copied", "is-copy-failed");
            btn.setAttribute("title", originalTitle);
            btn.setAttribute("aria-label", originalTitle);
            btn.innerHTML = copyIcon;
        }, copied ? 1400 : 1200);
    }
    // Helpers for tutor_push
    _escapeHtml(s) {
        return String(s)
            .replaceAll("&", "&amp;")
            .replaceAll("<", "&lt;")
            .replaceAll(">", "&gt;")
            .replaceAll('"', "&quot;")
            .replaceAll("'", "&#039;");
    }

    _getRecentAssistantTextsFromDom(limit = 10) {
        const root = this.chatUiRef?.el;
        if (!root) return [];

        const items = Array.from(
            root.querySelectorAll(".nlux-comp-chatItem.nlux-comp-chatItem--received .nlux-markdown-container")
        );

        return items
            .slice(-limit)
            .map((el) => normalizeAssistantTextForCompare(el?.innerText || el?.textContent || ""))
            .filter(Boolean);
    }

    _isDuplicateAssistantText(text, { stepKey = null } = {}) {
        const normalized = normalizeAssistantTextForCompare(text);
        const lastInjectedText = normalizeAssistantTextForCompare(this._lastInjectedTutorText || "");
        const lastDomText = (this._getRecentAssistantTextsFromDom?.(1) || [])[0] || "";
        return isDuplicateTutorAssistantMessage({
            normalizedText: normalized,
            stepKey,
            lastInjectedText,
            lastInjectedAt: this._lastInjectedTutorAt || 0,
            lastInjectedStepKey: this._lastInjectedTutorStepKey || null,
            lastDomText,
        });
    }

    _ensureConversationVisible() {
        const root = this.chatUiRef?.el;
        if (!root) return;

        const chatRoom = root.querySelector(".nlux-chatRoom-container");
        if (chatRoom?.classList?.contains("nlux-chatRoom-starting")) {
            chatRoom.classList.remove("nlux-chatRoom-starting");
        }
    }

    _injectAssistantToNlux(text) {
        const root = this.chatUiRef?.el;
        if (!root) return;

        this._ensureConversationVisible();

        const segments = root.querySelector(".nlux-chatSegments-container");
        if (!segments) {
            console.warn("[AiSidebar] NLUX segments container not found yet");
            return;
        }

        const item = this._buildManualReceivedItem(text);

        segments.appendChild(item);

        try {
            this._anchorEl = item;
            this._startLockToAnchor();
        } catch (_) {}

        requestAnimationFrame(() => window.dispatchEvent(new Event("resize")));
        return item;
    }

    _buildManualReceivedItem(text) {
        const item = document.createElement("div");
        item.className = "nlux-comp-chatItem nlux-comp-chatItem--received nlux-comp-chatItem--bubblesLayout";
        item.innerHTML = `<div class="nlux-comp-chatItem-participantInfo"><div class="nlux-comp-avatar"><div class="nlux-comp-avatarContainer"><div class="nlux-comp-avatarPicture" style="background-image: url('${TUTOR_ASSISTANT_AVATAR_URL}')"></div></div></div></div><div class="nlux-comp-message"><div class="nlux-markdown-container">${renderInlineMarkdownHtml(text)}</div></div>`;
        return item;
    }

    _normalizeExerciseId(value) {
        if (value === null || value === undefined || value === false) return null;
        if (typeof value !== "string" && typeof value !== "number") return null;
        if (typeof value === "number" && !Number.isFinite(value)) return null;
        const normalized = String(value).trim();
        const lowered = normalized.toLowerCase();
        if (!normalized || normalized === "0") return null;
        if (["false", "null", "undefined", "none", "nan"].includes(lowered)) return null;
        if (/^0+$/.test(normalized.replace(/[-_]/g, ""))) return null;
        return normalized;
    }

    _extractExerciseId(payload) {
        if (!payload || typeof payload !== "object") return null;

        const candidates = [
            payload.exercise_id,
            payload.exerciseId,
            payload.result?.exercise_id,
            payload.result?.exerciseId,
            payload.data?.exercise_id,
            payload.data?.exerciseId,
            payload.payload?.exercise_id,
            payload.payload?.exerciseId,
            payload.cta_metadata?.exercise_id,
            payload.cta_metadata?.exerciseId,
            payload.ctaMetadata?.exercise_id,
            payload.ctaMetadata?.exerciseId,
            payload.result?.cta_metadata?.exercise_id,
            payload.result?.cta_metadata?.exerciseId,
            payload.data?.cta_metadata?.exercise_id,
            payload.data?.cta_metadata?.exerciseId,
            payload.payload?.cta_metadata?.exercise_id,
            payload.payload?.cta_metadata?.exerciseId,
            payload.exercise?.id,
        ];

        for (const candidate of candidates) {
            const exerciseId = this._normalizeExerciseId(candidate);
            if (exerciseId) return exerciseId;
        }

        return null;
    }

    _extractResponseText(payload) {
        if (!payload) return "";
        if (typeof payload === "string") return payload.trim();
        if (typeof payload !== "object") return "";

        return String(
            payload.response ||
            payload.message ||
            payload.content ||
            payload.text ||
            (typeof payload.result === "string" ? payload.result : "") ||
            payload.result?.response ||
            payload.result?.message ||
            payload.result?.content ||
            payload.data?.response ||
            payload.data?.message ||
            payload.data?.content ||
            ""
        ).trim();
    }

    _extractCopyTargets(payload) {
        if (!payload || typeof payload !== "object") return [];

        const candidates = [
            payload.copy_targets,
            payload.result?.copy_targets,
            payload.data?.copy_targets,
            payload.raw?.copy_targets,
        ];

        return candidates.find((value) => Array.isArray(value)) || [];
    }

    _isWelcomePromptPayload(payload) {
        if (!payload || typeof payload !== "object") return false;

        if (payload.type === "welcome_push") return true;

        const candidates = [
            payload.is_welcome,
            payload.isWelcome,
            payload.result?.is_welcome,
            payload.result?.isWelcome,
            payload.data?.is_welcome,
            payload.data?.isWelcome,
            payload.payload?.is_welcome,
            payload.payload?.isWelcome,
        ];

        return candidates.some((value) => {
            if (value === true || value === 1) return true;
            if (typeof value === "string") {
                return ["true", "1", "yes"].includes(value.trim().toLowerCase());
            }
            return false;
        });
    }

    _isExerciseCompletedPayload(payload) {
        if (!payload) return false;

        if (typeof payload === "object" && payload.type === "exercise_completed_push") {
            return true;
        }

        const responseText = this._extractResponseText(payload);
        const candidates = [];

        if (typeof payload === "string") {
            candidates.push(payload);
        } else if (typeof payload === "object") {
            candidates.push(
                payload.status,
                payload.exercise_status,
                payload.exerciseStatus,
                payload.event,
                payload.event_name,
                payload.result?.status,
                payload.result?.exercise_status,
                payload.result?.exerciseStatus,
                payload.data?.status,
                payload.data?.exercise_status,
                payload.data?.exerciseStatus,
                payload.payload?.status,
                payload.payload?.exercise_status,
                payload.payload?.exerciseStatus,
                responseText
            );
        }

        return candidates.some((value) => {
            const normalized = normalizeAssistantTextForCompare(value || "").replace(/[\s-]+/g, "_");
            return (
                normalized === "exercise_completed" ||
                normalized === "completed" ||
                normalized.includes("exercise_completed") ||
                normalized.includes("exercise_completado") ||
                normalized.includes("ejercicio_completado")
            );
        });
    }

    _isExerciseResumePromptText(text) {
        const normalized = String(text || "").toLowerCase();
        return (
            normalized.includes("do you want to continue the exercise") ||
            normalized.includes("quieres continuar el ejercicio") ||
            normalized.includes("deseas continuar el ejercicio") ||
            normalized.includes("continuar el ejercicio") ||
            normalized.includes("yes / later / cancel") ||
            normalized.includes("yes/later/cancel")
        );
    }

    _getPromptExerciseId(exerciseId, options = {}) {
        const normalizedExerciseId = this._normalizeExerciseId(exerciseId);
        if (!normalizedExerciseId) return null;
        if (this.state.processActive && !options.allowWhileActive) return null;
        return normalizedExerciseId;
    }

    _publishExerciseCtaState({ exerciseId = this.state.exerciseId, status = this.state.exerciseCtaStatus } = {}) {
        const normalizedExerciseId = this._normalizeExerciseId(exerciseId);
        const visible = !!normalizedExerciseId && !!this.state.exerciseChoicePending;
        const payload = {
            exerciseId: visible ? normalizedExerciseId : null,
            visible,
            status: visible ? String(status || "") : "",
            updatedAt: Date.now(),
        };

        this.state.exerciseCtaStatus = payload.status;
        Object.assign(getExerciseCtaState(), payload);
        window.dispatchEvent(new CustomEvent(EXERCISE_CTA_EVENT, { detail: payload }));
    }

    _clearExerciseCtaState() {
        const payload = {
            exerciseId: null,
            visible: false,
            status: "",
            updatedAt: Date.now(),
        };

        this.state.exerciseCtaStatus = "";
        Object.assign(getExerciseCtaState(), payload);
        window.dispatchEvent(new CustomEvent(EXERCISE_CTA_EVENT, { detail: payload }));
    }

    _registerExercisePrompt(exerciseId, options = {}) {
        const normalizedExerciseId = this._getPromptExerciseId(exerciseId, options);
        if (!normalizedExerciseId) {
            this._cancelPendingExerciseActions();
            return null;
        }
        this.state.exerciseId = normalizedExerciseId;
        this.state.showButtons = true;
        this.state.exerciseChoicePending = true;
        this.state.exerciseCtaStatus = "";
        this._syncComposerDisabledState();
        this._publishExerciseCtaState({ exerciseId: normalizedExerciseId });
        return normalizedExerciseId;
    }

    _cancelPendingExerciseActions() {
        const hadPendingCta = this.state.exerciseChoicePending || !!getExerciseCtaState().visible;
        this._exerciseActionsScheduleVersion += 1;
        this.state.exerciseChoicePending = false;
        if (hadPendingCta) {
            this._clearExerciseCtaState();
        }
        this._syncComposerDisabledState();
    }

    _syncComposerDisabledState() {
        const disabled = !!this.state.exerciseChoicePending;
        const container = this._getChatContainer();
        const root = this.chatUiRef?.el || container;

        container?.classList?.toggle("is-exercise-input-locked", disabled);

        const inputs = root?.querySelectorAll?.(
            ".nlux-composer-container textarea, " +
            ".nlux-composer-container input, " +
            ".nlux-comp-composer textarea, " +
            ".nlux-comp-composer input"
        ) || [];

        inputs.forEach((input) => {
            input.disabled = disabled;
            input.readOnly = disabled;
            input.setAttribute("aria-disabled", disabled ? "true" : "false");
            if (disabled) input.blur();
        });

        const buttons = root?.querySelectorAll?.(
            ".nlux-composer-container button, " +
            ".nlux-comp-composer button"
        ) || [];

        buttons.forEach((button) => {
            button.disabled = disabled;
            button.setAttribute("aria-disabled", disabled ? "true" : "false");
        });
    }

    _getLatestReceivedMessageItem() {
        const root = this.chatUiRef?.el;
        if (!root) return null;

        const items = this._getRealReceivedChatItems(root);
        return items[items.length - 1] || null;
    }

    _getReceivedMessageCount() {
        const root = this.chatUiRef?.el;
        if (!root) return 0;
        return this._getRealReceivedChatItems(root).length;
    }

    _scheduleExerciseActionsForLastMessage(
        exerciseId,
        attempts = 80,
        minReceivedCount = 0,
        scheduleVersion = null,
        options = {}
    ) {
        const normalizedExerciseId = this._getPromptExerciseId(exerciseId, options);
        if (!normalizedExerciseId || attempts <= 0) return;

        const version = scheduleVersion || ++this._exerciseActionsScheduleVersion;

        requestAnimationFrame(() => {
            if (version !== this._exerciseActionsScheduleVersion) return;
            if (this.state.processActive && !options.allowWhileActive) return;

            const receivedItems = this._getRealReceivedChatItems();
            const receivedCount = receivedItems.length;
            const hasExpectedCount = minReceivedCount <= 0 || receivedCount >= minReceivedCount;
            const item = hasExpectedCount && receivedCount > 0
                ? receivedItems[receivedCount - 1]
                : null;
            if (item) {
                if (item.querySelector(".ai-exercise-actions")) return;
                if (this._attachExerciseActions(item, normalizedExerciseId, options)) {
                    requestAnimationFrame(() => this._scrollConversationToBottom?.());
                    return;
                }
            }
            if (attempts > 1) {
                window.setTimeout(
                    () => this._scheduleExerciseActionsForLastMessage(
                        normalizedExerciseId,
                        attempts - 1,
                        minReceivedCount,
                        version,
                        options
                    ),
                    40
                );
            }
        });
    }

    _scheduleQuotaActionsForLastMessage(minReceivedCount = 0, attempts = 80) {
        requestAnimationFrame(() => {
            const receivedItems = this._getRealReceivedChatItems();
            const receivedCount = receivedItems.length;
            const targetIndex = minReceivedCount > 0 ? minReceivedCount - 1 : receivedCount - 1;
            const item = targetIndex >= 0 ? receivedItems[targetIndex] : null;
            if (item) {
                if (item.querySelector(".ai-quota-actions")) return;
                if (this._attachQuotaActions(item)) return;
            }
            if (attempts > 1) {
                window.setTimeout(
                    () => this._scheduleQuotaActionsForLastMessage(minReceivedCount, attempts - 1),
                    40
                );
            }
        });
    }

    _attachQuotaActions(itemEl) {
        if (!itemEl) return false;
        if (itemEl.querySelector(".ai-quota-actions")) return true;

        const messageHost = this._getMessageHost(itemEl);
        const textBlock = this._getMessageTextBlock(messageHost);
        if (!messageHost || !textBlock) return false;

        this._trimMessageBlockEnd(textBlock);

        const actions = document.createElement("div");
        actions.className = "ai-quota-actions";
        const planLink = document.createElement("a");
        planLink.className = "ai-quota-plan-btn";
        planLink.href = this.plansUrl;
        planLink.target = "_blank";
        planLink.rel = "noopener noreferrer";
        planLink.setAttribute("aria-label", _t("Get a subscription"));
        planLink.textContent = _t("Get a subscription");
        actions.appendChild(planLink);

        textBlock.appendChild(actions);
        return true;
    }

    _cancelPendingMissingModuleCards() {
        this._missingModuleCardScheduleVersion =
            (this._missingModuleCardScheduleVersion || 0) + 1;
    }

    _scheduleMissingModuleCardForLastMessage(
        missingModule,
        attempts = 80,
        minReceivedCount = 0,
        scheduleVersion = null
    ) {
        if (!missingModule || attempts <= 0) return;

        const version =
            scheduleVersion ||
            (this._missingModuleCardScheduleVersion =
                (this._missingModuleCardScheduleVersion || 0) + 1);

        requestAnimationFrame(() => {
            if (version !== this._missingModuleCardScheduleVersion) return;

            const receivedItems = this._getRealReceivedChatItems();
            const receivedCount = receivedItems.length;
            const hasExpectedCount = minReceivedCount <= 0 || receivedCount >= minReceivedCount;
            const item =
                hasExpectedCount && receivedCount > 0 ? receivedItems[receivedCount - 1] : null;
            if (item) {
                if (item.querySelector(".ai-missing-module-card")) return;
                if (this._attachMissingModuleCard(item, missingModule)) {
                    requestAnimationFrame(() => this._scrollConversationToBottom?.());
                    return;
                }
            }
            if (attempts > 1) {
                window.setTimeout(
                    () =>
                        this._scheduleMissingModuleCardForLastMessage(
                            missingModule,
                            attempts - 1,
                            minReceivedCount,
                            version
                        ),
                    40
                );
            }
        });
    }

    _attachMissingModuleCard(itemEl, missingModule) {
        if (!itemEl || !missingModule) return false;
        if (itemEl.querySelector(".ai-missing-module-card")) return true;

        const messageHost = this._getMessageHost(itemEl);
        const textBlock = this._getMessageTextBlock(messageHost);
        if (!messageHost || !textBlock) return false;

        this._trimMessageBlockEnd(textBlock);

        const displayName = missingModule.displayName || missingModule.technicalName || _t("Required App");
        const technicalName = missingModule.technicalName || "";
        const buttonLabel = missingModule.actionLabel || _t("Open Apps");

        const card = document.createElement("div");
        card.className = "ai-missing-module-card";
        card.setAttribute("role", "region");
        card.setAttribute("aria-label", _t("Missing Odoo app"));
        if (technicalName) {
            card.dataset.missingModule = technicalName;
        }

        const header = document.createElement("div");
        header.className = "ai-missing-module-card-header";

        const iconWrap = document.createElement("span");
        iconWrap.className = "ai-missing-module-card-icon";
        iconWrap.setAttribute("aria-hidden", "true");
        iconWrap.innerHTML =
            '<svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' +
            '<path d="M10 3.2L17.4 16H2.6L10 3.2z"></path>' +
            '<line x1="10" y1="8.2" x2="10" y2="11.8"></line>' +
            '<circle cx="10" cy="14.2" r="0.6" fill="currentColor" stroke="none"></circle>' +
            "</svg>";

        const meta = document.createElement("div");
        meta.className = "ai-missing-module-card-meta";

        const titleRow = document.createElement("div");
        titleRow.className = "ai-missing-module-card-title-row";

        const title = document.createElement("span");
        title.className = "ai-missing-module-card-title";
        title.textContent = displayName;
        titleRow.appendChild(title);

        if (technicalName) {
            const code = document.createElement("code");
            code.className = "ai-missing-module-card-code";
            code.textContent = technicalName;
            titleRow.appendChild(code);
        }

        const hint = document.createElement("div");
        hint.className = "ai-missing-module-card-hint";
        hint.textContent = _t("App required · Refresh after installing");

        meta.appendChild(titleRow);
        meta.appendChild(hint);
        header.appendChild(iconWrap);
        header.appendChild(meta);

        const actions = document.createElement("div");
        actions.className = "ai-missing-module-card-actions";

        const openBtn = document.createElement("button");
        openBtn.type = "button";
        openBtn.className = "ai-missing-module-open-btn";
        openBtn.setAttribute("aria-label", buttonLabel);
        openBtn.innerHTML =
            '<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
            '<rect x="2" y="2" width="4.5" height="4.5" rx="1"></rect>' +
            '<rect x="9.5" y="2" width="4.5" height="4.5" rx="1"></rect>' +
            '<rect x="2" y="9.5" width="4.5" height="4.5" rx="1"></rect>' +
            '<rect x="9.5" y="9.5" width="4.5" height="4.5" rx="1"></rect>' +
            "</svg>" +
            `<span>${this._escapeHtml(buttonLabel)}</span>`;

        openBtn.addEventListener("click", (ev) => {
            ev.preventDefault();
            ev.stopPropagation();
            this._handleOpenAppsClick(missingModule, openBtn);
        });

        actions.appendChild(openBtn);
        card.appendChild(header);
        card.appendChild(actions);
        textBlock.appendChild(card);
        return true;
    }

    async _handleOpenAppsClick(missingModule, buttonEl = null) {
        if (buttonEl?.disabled) return;
        if (buttonEl) {
            buttonEl.disabled = true;
        }
        try {
            this.aiWs?.invalidateInstalledModules?.();
            await openAppsForModule(this.actionService, missingModule);
        } catch (error) {
            console.warn("[AiSidebar] Unable to open Odoo Apps:", error);
            this.notification?.add?.(
                _t("Ask an administrator to install this app from Odoo Apps."),
                { type: "warning" }
            );
        } finally {
            if (buttonEl) {
                buttonEl.disabled = false;
            }
        }
    }

    _attachExerciseActions(itemEl, exerciseId, options = {}) {
        const normalizedExerciseId = this._getPromptExerciseId(exerciseId, options);
        if (!itemEl || !normalizedExerciseId) return false;
        if (itemEl.querySelector(".ai-exercise-actions")) return true;

        const messageHost = this._getMessageHost(itemEl);
        const textBlock = this._getMessageTextBlock(messageHost);
        if (!messageHost || !textBlock) return false;

        itemEl.dataset.exerciseId = normalizedExerciseId;
        this._trimMessageBlockEnd(textBlock);

        const actions = document.createElement("div");
        actions.className = "ai-exercise-actions";
        actions.dataset.exerciseId = normalizedExerciseId;
        actions.innerHTML = `
            <div class="ai-exercise-actions-buttons">
                <button
                    type="button"
                    class="ai-exercise-choice ai-exercise-choice-yes"
                    data-action="start"
                    aria-label="${this._escapeHtml(_t("Start this exercise"))}"
                >
                    ${this._escapeHtml(_t("Yes"))}
                </button>
                <button
                    type="button"
                    class="ai-exercise-choice ai-exercise-choice-cancel"
                    data-action="cancel"
                    aria-label="${this._escapeHtml(_t("No, not now"))}"
                >
                    ${this._escapeHtml(_t("Not now"))}
                </button>
            </div>
        `;

        const yesBtn = actions.querySelector('[data-action="start"]');
        const cancelBtn = actions.querySelector('[data-action="cancel"]');

        yesBtn?.addEventListener("click", (ev) => {
            ev.preventDefault();
            ev.stopPropagation();
            this._handleExerciseChoice({
                exerciseId: normalizedExerciseId,
                answer: "Yes",
                action: "start",
                card: actions,
            });
        });

        cancelBtn?.addEventListener("click", (ev) => {
            ev.preventDefault();
            ev.stopPropagation();
            this._handleExerciseChoice({
                exerciseId: normalizedExerciseId,
                answer: "No",
                action: "cancel",
                card: actions,
            });
        });

        textBlock.appendChild(actions);
        return true;
    }

    _cancelPendingQuickReplies() {
        this._quickRepliesScheduleVersion = (this._quickRepliesScheduleVersion || 0) + 1;
    }

    _clearStaleQuickReplies() {
        this._getChatContainer()
            ?.querySelectorAll?.(".ai-quick-replies")
            ?.forEach((node) => node.remove());
    }

    _clearStaleExerciseActions() {
        this._getChatContainer()
            ?.querySelectorAll?.(".ai-exercise-actions")
            ?.forEach((node) => node.remove());
    }

    _scheduleQuickRepliesForLastMessage(
        quickReplies,
        attempts = 80,
        minReceivedCount = 0,
        scheduleVersion = null
    ) {
        if (!Array.isArray(quickReplies) || !quickReplies.length || attempts <= 0) return;

        const version =
            scheduleVersion || (this._quickRepliesScheduleVersion = (this._quickRepliesScheduleVersion || 0) + 1);

        requestAnimationFrame(() => {
            if (version !== this._quickRepliesScheduleVersion) return;

            const receivedItems = this._getRealReceivedChatItems();
            const receivedCount = receivedItems.length;
            const hasExpectedCount = minReceivedCount <= 0 || receivedCount >= minReceivedCount;
            const item =
                hasExpectedCount && receivedCount > 0 ? receivedItems[receivedCount - 1] : null;
            if (item) {
                if (item.querySelector(".ai-quick-replies")) return;
                if (this._attachQuickReplies(item, quickReplies)) {
                    requestAnimationFrame(() => this._scrollConversationToBottom?.());
                    return;
                }
            }
            if (attempts > 1) {
                window.setTimeout(
                    () =>
                        this._scheduleQuickRepliesForLastMessage(
                            quickReplies,
                            attempts - 1,
                            minReceivedCount,
                            version
                        ),
                    40
                );
            }
        });
    }

    _attachQuickReplies(itemEl, quickReplies) {
        if (!itemEl || !Array.isArray(quickReplies) || !quickReplies.length) return false;
        if (itemEl.querySelector(".ai-quick-replies")) return true;

        const messageHost = this._getMessageHost(itemEl);
        const textBlock = this._getMessageTextBlock(messageHost);
        if (!messageHost || !textBlock) return false;

        this._trimMessageBlockEnd(textBlock);

        const container = document.createElement("div");
        container.className = "ai-quick-replies";
        container.setAttribute("role", "group");
        container.setAttribute("aria-label", _t("Quick replies"));

        const buttonsRow = document.createElement("div");
        buttonsRow.className = "ai-quick-replies-buttons";

        for (const reply of quickReplies) {
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = `ai-quick-reply-btn ${getQuickReplyVariantClass(reply.variant)}`;
            btn.dataset.replyId = reply.id;
            btn.dataset.replyMessage = reply.message;
            btn.dataset.variant = reply.variant;
            btn.textContent = reply.label;
            btn.setAttribute("aria-label", reply.label);
            btn.addEventListener("click", (ev) => {
                ev.preventDefault();
                ev.stopPropagation();
                this._handleQuickReplyClick({ item: reply, container });
            });
            buttonsRow.appendChild(btn);
        }

        container.appendChild(buttonsRow);
        textBlock.appendChild(container);
        return true;
    }

    async _handleQuickReplyClick({ item, container }) {
        if (!item?.message || !container) return;
        if (isOpenProgressTabAction(item)) {
            await this.openProgressPanel("me");
            return;
        }
        if (container.dataset.status === "sending" || container.dataset.status === "sent") {
            return;
        }

        container.dataset.status = "sending";
        container.querySelectorAll("button").forEach((btn) => {
            btn.disabled = true;
        });

        const segments = this.chatUiRef?.el?.querySelector(".nlux-chatSegments-container");
        if (segments) {
            const sentItem = this._buildManualSentItem(item.label || item.message);
            segments.appendChild(sentItem);
            requestAnimationFrame(() => this._scrollConversationToBottom?.());
        }

        try {
            const replyText = await this.batchText(item.message);
            container.dataset.status = "sent";
            container.remove();

            const cleanReply = String(replyText || "").trim();
            if (cleanReply && !this._isDuplicateAssistantText(cleanReply)) {
                if (
                    shouldQueueTutorMessage({
                        aiChat: this.aiChat,
                        isSidebarOpen: this._isSidebarOpen(),
                    })
                ) {
                    this._queueTutorMessage(cleanReply, new Date().toISOString());
                } else {
                    const inserted = this._pushAssistantMessageToNlux(cleanReply);
                    if (inserted) {
                        this._lastInjectedTutorText = cleanReply;
                        this._lastInjectedTutorAt = Date.now();
                    }
                }
            }
        } catch (error) {
            console.warn("[AiSidebar] quick reply send failed:", error);
            container.dataset.status = "";
            container.querySelectorAll("button").forEach((btn) => {
                btn.disabled = false;
            });
            this.notification.add(_t("Could not send your reply."), { type: "danger" });
        }
    }

    _trimMessageBlockEnd(textBlock) {
        if (!textBlock) return;

        while (textBlock.lastChild) {
            const node = textBlock.lastChild;

            if (node.nodeType === Node.TEXT_NODE) {
                const trimmed = node.textContent.replace(/\s+$/g, "");
                if (trimmed) {
                    node.textContent = trimmed;
                    break;
                }
                node.remove();
                continue;
            }

            if (
                node.nodeType === Node.ELEMENT_NODE &&
                (node.tagName === "BR" || !String(node.textContent || "").trim())
            ) {
                node.remove();
                continue;
            }

            break;
        }
    }

    _setExerciseActionsState(card, status) {
        if (!card) return;

        card.dataset.status = status || "";
        card.querySelectorAll("button").forEach((btn) => {
            btn.disabled = status === "sending" || status === "accepted" || status === "cancelled";
        });
    }

    _setExerciseActionsStateForExercise(exerciseId, status, card = null) {
        const normalizedExerciseId = this._normalizeExerciseId(exerciseId);
        const cards = new Set(card ? [card] : []);

        this._getChatContainer()
            ?.querySelectorAll?.(".ai-exercise-actions")
            ?.forEach((candidate) => {
                if (
                    this._normalizeExerciseId(candidate.dataset.exerciseId) ===
                    normalizedExerciseId
                ) {
                    cards.add(candidate);
                }
            });

        cards.forEach((candidate) => this._setExerciseActionsState(candidate, status));
    }

    async _sendExerciseChoiceToWs({ exerciseId, answer, action }) {
        const normalizedExerciseId = this._normalizeExerciseId(exerciseId);
        if (!normalizedExerciseId) return null;

        const context = {
            ...(this.state.currentContext || {}),
            exercise_id: normalizedExerciseId,
            exercise_action: action,
        };

        return await this.aiWs.chat({
            message: answer,
            context,
            payloadExtra: {
                exercise_id: normalizedExerciseId,
                exercise_action: action,
            },
        });
    }

    _cancelRedirectStepWaiter() {
        const waiter = this._pendingRedirectStepWaiter;
        if (!waiter) return;
        this._pendingRedirectStepWaiter = null;
        clearTimeout(waiter.timer);
        if (!waiter.settled) {
            waiter.settled = true;
            waiter.resolve(null);
        }
    }

    _waitForRedirectInstructionPush(exerciseId = null, timeoutMs = 2200) {
        this._cancelRedirectStepWaiter();
        return new Promise((resolve) => {
            const waiter = {
                exerciseId: this._normalizeExerciseId(exerciseId),
                settled: false,
                resolve,
                timer: setTimeout(() => {
                    if (this._pendingRedirectStepWaiter === waiter) {
                        this._pendingRedirectStepWaiter = null;
                    }
                    if (!waiter.settled) {
                        waiter.settled = true;
                        resolve(null);
                    }
                }, timeoutMs),
            };
            this._pendingRedirectStepWaiter = waiter;
        });
    }

    async _autoNavigateToExerciseModule(payload) {
        const targetModule = extractNavigateToModule(payload);
        if (!targetModule) return false;

        const apps = this.menuService?.getApps?.() || [];
        const targetApp = findAppForModule(apps, targetModule);
        const currentApp = this.menuService?.getCurrentApp?.() || null;
        const beforeCtx = this.contextService?.getContext?.() || this.state.currentContext || {};
        const beforeModel = String(beforeCtx?.model || "").trim().toLowerCase();
        const isHomeMenuOpen = !!document.querySelector(".o_home_menu, .o_apps");

        let navigated = false;
        let switchedApp = false;

        if (targetApp && this.menuService?.selectMenu) {
            switchedApp = currentApp?.id !== targetApp.id;
            // Always select the target app's root menu so exercises start
            // consistently from the app's home view (even when the user is
            // already inside a record form or submenu of the same app).
            try {
                await this.menuService.selectMenu(targetApp);
                navigated = true;
            } catch (e) {
                console.warn("[AiSidebar] auto module selectMenu failed:", e);
                return false;
            }
        } else if (targetModule === "base" && this.actionService?.doAction) {
            try {
                await this.actionService.doAction("base.action_general_configuration");
                switchedApp = beforeModel !== "res.config.settings" || isHomeMenuOpen;
                navigated = true;
            } catch (e) {
                console.warn("[AiSidebar] auto Settings navigation failed:", e);
                return false;
            }
        }

        if (!navigated) return false;

        const deadline = Date.now() + 1500;
        const resolvedAt = Date.now();
        let latestCtx = this.contextService?.getContext?.() || this.state.currentContext;

        while (Date.now() < deadline) {
            latestCtx = this.contextService?.getContext?.() || latestCtx;
            const latestModel = String(latestCtx?.model || "").trim().toLowerCase();
            const isValidModel =
                Boolean(latestModel) &&
                latestModel !== "unknown" &&
                latestModel !== "ir.ui.menu";
            if (isValidModel) {
                const modelChanged = !switchedApp || !beforeModel || latestModel !== beforeModel;
                if (modelChanged || Date.now() - resolvedAt >= 600) {
                    break;
                }
            }
            await new Promise((r) => setTimeout(r, 60));
        }

        if (latestCtx) {
            this.state.currentContext = latestCtx;
        }
        this.state.breadcrumbPath = this._getCurrentBreadcrumbPath();

        const contextModel = latestCtx?.model || this.state.currentContext?.model;
        if (contextModel) {
            try {
                await this.aiWs?.sendLiveContext?.({
                    context_model: contextModel,
                    route: this._getLiveContextRoute(),
                    force: true,
                });
            } catch (_) {}
        }

        return true;
    }

    async _handleExerciseChoice({ exerciseId, answer, action, card }) {
        const normalizedExerciseId = this._normalizeExerciseId(exerciseId);
        if (
            !normalizedExerciseId ||
            card?.dataset?.status === "sending" ||
            this.state.exerciseCtaStatus === "sending"
        ) {
            return;
        }

        this._publishExerciseCtaState({
            exerciseId: normalizedExerciseId,
            status: "sending",
        });

        this._setExerciseActionsStateForExercise(normalizedExerciseId, "sending", card);

        if (action === "start") {
            const wasProcessActive = !!this.state.processActive;
            this.state.exerciseChoicePending = false;
            this._syncComposerDisabledState();
            if (wasProcessActive) {
                this._cancelPendingExerciseActions();
                this._clearStaleExerciseActions();
                this.state.exerciseId = normalizedExerciseId;
                this.state.showButtons = false;
                this._clearExerciseCtaState();
                if (this.state.timerPaused) {
                    this._resumeExerciseTimer({ exerciseId: normalizedExerciseId });
                } else {
                    this._persistActiveExercise({
                        exerciseId: normalizedExerciseId,
                        startedAt: Date.now() - (this.state.timerSeconds || 0) * 1000,
                        paused: false,
                        elapsedSeconds: this.state.timerSeconds,
                    });
                }
            } else {
                this.startProcess(normalizedExerciseId);
            }
        } else {
            this.cancelProcess();
        }

        try {
            const response = await this._sendExerciseChoiceToWs({ exerciseId: normalizedExerciseId, answer, action });
            const rawPayload = response?.raw || response;
            const rawMode = String(rawPayload?.mode || "").trim().toLowerCase();
            const missingModule = extractMissingModule(rawPayload);
            const isChoiceCompleted = this._isExerciseCompletedPayload(rawPayload);
            const cancelledOnStart =
                action === "start" &&
                !isChoiceCompleted &&
                (Boolean(missingModule) || rawMode === "idle");
            if (cancelledOnStart) {
                this.cancelProcess();
            }
            const redirected =
                action === "start" && !cancelledOnStart
                    ? await this._autoNavigateToExerciseModule(rawPayload)
                    : false;
            this._syncStepTargetFromPayload(rawPayload);
            const responseText = this._prepareAssistantDisplayText(
                this._extractResponseText(response),
                this._extractCopyTargets(response)
            );

            const stepKey = buildTutorStepKey(rawPayload, normalizedExerciseId);
            if (isChoiceCompleted) {
                this.completeProcess({
                    preservePreview: true,
                    completedMessage: responseText || "",
                });
            }
            if (
                !shouldSuppressModuleGatePrompt(rawPayload, redirected) &&
                responseText &&
                !this._isDuplicateAssistantText(responseText, { stepKey })
            ) {
                // Queue the response while the sidebar is closed to preserve chat order.
                const promptExId = isChoiceCompleted
                    ? shouldAttachExercisePromptActions(rawPayload, { isExerciseCompleted: true })
                        ? extractNextExerciseId(rawPayload)
                        : null
                    : isExplicitExerciseConfirmationPayload(rawPayload)
                        ? this._normalizeExerciseId(rawPayload?.exercise_id)
                        : null;
                if (shouldQueueTutorMessage({ aiChat: this.aiChat, isSidebarOpen: this._isSidebarOpen() })) {
                    this._queueTutorMessage(responseText, response?.raw?.timestamp || response?.timestamp, {
                        ...(promptExId ? { exerciseId: promptExId } : {}),
                        stepKey,
                        missingModule,
                    });
                } else {
                    const inserted = this._pushAssistantMessageToNlux(responseText, {
                        ...(promptExId ? { exerciseId: promptExId } : {}),
                        missingModule,
                    });
                    if (inserted) {
                        this._lastInjectedTutorText = responseText;
                        this._lastInjectedTutorAt = Date.now();
                        this._lastInjectedTutorStepKey = stepKey;
                    }
                }
            }

            this._setExerciseActionsStateForExercise(
                normalizedExerciseId,
                action === "start" ? "accepted" : "cancelled",
                card
            );
        } catch (e) {
            console.warn("[AiSidebar] exercise choice failed:", e);
            this._setExerciseActionsStateForExercise(normalizedExerciseId, "error", card);
            this.notification.add(_t("Could not send the exercise answer to WebSocket."), { type: "danger" });
        }
    }

    async onTimerCancelExercise() {
        if (!this.state.processActive || this.state.exerciseCancelLoading) return;

        const normalizedExerciseId = this._normalizeExerciseId(this.state.exerciseId);
        if (!normalizedExerciseId) {
            this.cancelProcess();
            return;
        }

        this.state.exerciseCancelLoading = true;
        try {
            const response = await this._sendExerciseChoiceToWs({
                exerciseId: normalizedExerciseId,
                answer: "No",
                action: "cancel",
            });
            const responseText = this._prepareAssistantDisplayText(
                this._extractResponseText(response),
                this._extractCopyTargets(response)
            );
            this.cancelProcess();

            if (responseText && !this._isDuplicateAssistantText(responseText)) {
                const rawPayload = response?.raw || response;
                const cancelPromptExId = isExplicitExerciseConfirmationPayload(rawPayload)
                    ? this._normalizeExerciseId(rawPayload?.exercise_id)
                    : null;
                // Queue the response while the sidebar is closed to preserve chat order.
                if (shouldQueueTutorMessage({ aiChat: this.aiChat, isSidebarOpen: this._isSidebarOpen() })) {
                    this._queueTutorMessage(responseText, response?.raw?.timestamp || response?.timestamp, {
                        ...(cancelPromptExId ? { exerciseId: cancelPromptExId } : {}),
                    });
                } else {
                    const inserted = this._pushAssistantMessageToNlux(responseText, {
                        ...(cancelPromptExId ? { exerciseId: cancelPromptExId } : {}),
                    });
                    if (inserted) {
                        this._lastInjectedTutorText = responseText;
                        this._lastInjectedTutorAt = Date.now();
                    }
                }
            }
        } catch (e) {
            console.warn("[AiSidebar] timer cancel failed:", e);
            this.notification.add(_t("Could not cancel the exercise through WebSocket."), { type: "danger" });
        } finally {
            this.state.exerciseCancelLoading = false;
        }
    }

    async onSkipStep({ allowOptional = false } = {}) {
        if (
            (!this.state.skipStepEnabled && !allowOptional) ||
            !this.state.processActive ||
            this.state.skipStepLoading
        ) {
            return;
        }

        const exerciseId = this._normalizeExerciseId(this.state.exerciseId);
        if (!exerciseId) return;

        this.state.skipStepLoading = true;
        try {
            const response = await this.aiWs.chat(
                buildSkipStepRequest({
                    exerciseId,
                    context: this.state.currentContext || {},
                })
            );
            const rawPayload = response?.raw || response;
            this._syncStepTargetFromPayload(rawPayload);
            const stepKey = buildTutorStepKey(rawPayload, exerciseId);
            const responseText = getVisibleSkipResponse(
                response,
                (payload) =>
                    this._prepareAssistantDisplayText(
                        this._extractResponseText(payload),
                        this._extractCopyTargets(payload)
                    ),
                (text) => this._isDuplicateAssistantText(text, { stepKey })
            );
            if (responseText) {
                const nextMissionId = this._isExerciseCompletedPayload(rawPayload)
                    ? this._normalizeExerciseId(rawPayload?.next_exercise_id)
                    : null;
                // Queue the response while the sidebar is closed to preserve chat order.
                // Never pass the active exerciseId to _queueTutorMessage for a regular skipped step:
                // if the exercise finishes before the sidebar is reopened, flushing with exerciseId
                // would falsely render Yes/No confirmation buttons on normal step instructions.
                if (shouldQueueTutorMessage({ aiChat: this.aiChat, isSidebarOpen: this._isSidebarOpen() })) {
                    this._queueTutorMessage(responseText, response?.raw?.timestamp || response?.timestamp, {
                        ...(nextMissionId ? { exerciseId: nextMissionId } : {}),
                        stepKey,
                    });
                } else {
                    const inserted = this._pushAssistantMessageToNlux(
                        responseText,
                        nextMissionId ? { exerciseId: nextMissionId } : {}
                    );
                    if (inserted) {
                        this._lastInjectedTutorText = responseText;
                        this._lastInjectedTutorAt = Date.now();
                        this._lastInjectedTutorStepKey = stepKey;
                    }
                }
            }
            if (
                this._isExerciseCompletedPayload(
                    response?.raw || response?.result || response
                )
            ) {
                this.completeProcess();
            }
        } catch (error) {
            console.warn("[AiSidebar] skip step failed:", error);
            this.notification.add(_t("Could not skip to the next step."), {
                type: "danger",
            });
        } finally {
            this.state.skipStepLoading = false;
        }
    }
    // Bootstrap Offcanvas helpers
    _runOffcanvasOp(fn) {
        this._offcanvasQueue = (this._offcanvasQueue || Promise.resolve())
            .then(() => fn())
            .catch((e) => console.warn("[ai_sidebar] offcanvas op failed:", e));
        return this._offcanvasQueue;
    }

    async _waitOffcanvasStable(el, timeout = 1200) {
        if (!el) return;
        if (!el.classList.contains("hiding") && !el.classList.contains("showing")) return;

        await Promise.race([
            this._waitEvent(el, "hidden.bs.offcanvas", timeout),
            this._waitEvent(el, "shown.bs.offcanvas", timeout),
            new Promise((r) => setTimeout(r, timeout)),
        ]);
    }

    _getOffcanvasEl() {
        return this.containerRef?.el || document.getElementById("offcanvasAiSidebar");
    }

    _getBsOffcanvas() {
        return this._getBsOffcanvasInstance({ create: true });
    }

    _waitEvent(el, evtName, timeout = 900) {
        return new Promise((resolve) => {
            let done = false;
            const onEvt = () => {
                if (done) return;
                done = true;
                clearTimeout(t);
                el.removeEventListener(evtName, onEvt);
                resolve(true);
            };
            const t = setTimeout(() => {
                if (done) return;
                done = true;
                el.removeEventListener(evtName, onEvt);
                resolve(false);
            }, timeout);
            el.addEventListener(evtName, onEvt, { once: true });
        });
    }

    _normalizeDomAfterTransitions() {
        const el = this._getOffcanvasEl();
        if (!el) return;
        el.classList.remove("hiding", "showing");
        el.style.removeProperty("visibility");
        el.style.removeProperty("pointer-events");
        el.style.removeProperty("transform");
        el.style.removeProperty("display");
    }

    _ensureBackdropVisible() {
        document.body.classList.remove("o_ai_pick_mode");

        const el = this._getOffcanvasEl();
        if (!el || !el.classList.contains("show")) return;

        let bd = document.querySelector(".offcanvas-backdrop.show");
        if (!bd) bd = document.querySelector(".offcanvas-backdrop");

        if (!bd) {
            bd = document.createElement("div");
            bd.className = "offcanvas-backdrop fade show";
            document.body.appendChild(bd);
        } else {
            bd.classList.add("show");
            bd.style.removeProperty("display");
            bd.style.removeProperty("opacity");
            bd.style.removeProperty("visibility");
            bd.style.removeProperty("pointer-events");
        }
        if (!bd.dataset.aiCloseBound) {
            bd.dataset.aiCloseBound = "true";
            bd.addEventListener("click", () => {
                this.onCloseSidebar();
            });
        }
        document.body.classList.add("offcanvas-open");
    }

    _scheduleChatLayoutSync() {
        if (this._chatLayoutSyncRaf) return;

        this._chatLayoutSyncRaf = requestAnimationFrame(() => {
            this._chatLayoutSyncRaf = null;

            const root = this.chatUiRef?.el;
            if (!root) return;

            const composer = root.querySelector(".nlux-composer-container");
            if (composer) {
                const nextWidth = composer.offsetWidth;
                const nextHeight = composer.offsetHeight;
                const panel = this.chatPanelRef?.el || root.closest(".ai-chat-panel");
                const panelRect = panel?.getBoundingClientRect();
                const composerRect = composer.getBoundingClientRect();
                const inputRect = composer.querySelector('textarea')?.getBoundingClientRect();
                if (panelRect && inputRect) {
                    panel.style.setProperty('--tutor-skip-bottom', `${panelRect.bottom - inputRect.top - inputRect.height / 2 - 14}px`);
                }
                const nextTopOffset = panelRect
                    ? Math.max(0, Math.round(panelRect.bottom - composerRect.top))
                    : nextHeight;
                if (this.state.composerWidth !== nextWidth) {
                    this.state.composerWidth = nextWidth;
                }
                if (this.state.composerHeight !== nextHeight) {
                    this.state.composerHeight = nextHeight;
                }
                if (this.state.composerTopOffset !== nextTopOffset) {
                    this.state.composerTopOffset = nextTopOffset;
                }
            }

            this._setupComposerOverflowTracking();
            this._syncComposerOverflowState();
            this._syncComposerDisabledState();
            this._syncHintScrollPadding();
        });
    }

    _setupComposerOverflowTracking() {
        const composerInput = this.chatUiRef?.el?.querySelector(".nlux-composer-container textarea");
        if (!composerInput) {
            this._teardownComposerOverflowTracking();
            return;
        }

        if (this._composerOverflowInput === composerInput) {
            return;
        }

        this._teardownComposerOverflowTracking();

        this._composerOverflowInput = composerInput;
        this._composerOverflowHandler = () => {
            requestAnimationFrame(() => this._syncComposerOverflowState());
        };

        composerInput.addEventListener("input", this._composerOverflowHandler);
        composerInput.addEventListener("scroll", this._composerOverflowHandler);

        requestAnimationFrame(() => this._syncComposerOverflowState());
    }

    _syncComposerOverflowState() {
        const composerInput = this._composerOverflowInput || this.chatUiRef?.el?.querySelector(".nlux-composer-container textarea");
        if (!composerInput) return;

        const hasOverflow = composerInput.scrollHeight > composerInput.clientHeight + 2;
        composerInput.classList.toggle("is-overflowing", hasOverflow);
    }

    _teardownComposerOverflowTracking() {
        if (this._composerOverflowInput && this._composerOverflowHandler) {
            this._composerOverflowInput.removeEventListener("input", this._composerOverflowHandler);
            this._composerOverflowInput.removeEventListener("scroll", this._composerOverflowHandler);
        }
        this._composerOverflowInput = null;
        this._composerOverflowHandler = null;
    }

    _focusComposerInput() {
        if (this.state.exerciseChoicePending) return;
        if (this._hasManualSelection()) return;

        const composerInput =
            this.chatUiRef?.el?.querySelector(".nlux-composer-container textarea, .nlux-composer-container input");
        if (!composerInput) return;

        requestAnimationFrame(() => {
            if (this.state.exerciseChoicePending) return;
            if (this._hasManualSelection()) return;
            try {
                composerInput.focus({ preventScroll: true });
            } catch {
                composerInput.focus();
            }
        });
    }

    _afterShown() {
        this._normalizeDomAfterTransitions();
        this._ensureBackdropVisible();
        this.aiChatStore?.markOpen?.(true);
        this._syncConversationReadState();

        if (!this.state.isChatInitialized && this.chatUiRef?.el) {
            this.createAiChat();
            this.state.isChatInitialized = true;
        }

        if (!this.state.onboardingChecked && !this._onboardingDebugPreview) {
            this._loadOnboardingStatus();
        }

        if (!this.state.showRecorderPanel && !this.showOnboardingOverlay) {
            requestAnimationFrame(() => window.dispatchEvent(new Event("resize")));
        }

        if (this.state.dryRunActive && this.dryRunCurrentStep?.id) {
            this._refreshDryRunAlreadySatisfied();
            if (this.state.showRecorderPanel) {
                this._scrollToRecorderStep(this.dryRunCurrentStep.id);
            }
        }

        this.state.wsStatus = this.aiWs?.isOpen?.() ? "online" : "offline";

        this._sendCurrentLiveContext();

        this._flushPendingHistory?.();
        this._flushPendingTutorMessages?.({ preserveScroll: false });
        if (!this.state.showRecorderPanel && !this.showOnboardingOverlay) {
            this._ensureEmptyChatSuggestion?.({ refresh: true });
            this._scrollToLatestMessageOnOpen?.();
        }
        this._scheduleConversationReadStateSync?.();
        if (this.state.hintVisible && this.state.hintMessage && !this.state.hintExiting) {
            this._scheduleInlineHintAutoHide?.();
        }
        if (!this.showOnboardingOverlay) {
            this._focusComposerInput();
        }
    }

    _clearOnboardingTimers() {
        for (const timerId of this._onboardingTimers || []) {
            clearTimeout(timerId);
        }
        this._onboardingTimers = [];
    }

    _scheduleOnboardingTimer(fn, delayMs) {
        const timerId = setTimeout(() => {
            this._onboardingTimers = (this._onboardingTimers || []).filter((id) => id !== timerId);
            fn();
        }, delayMs);
        this._onboardingTimers.push(timerId);
        return timerId;
    }

    async _loadOnboardingStatus({ preload = false } = {}) {
        if (this.state.onboardingChecked || this._onboardingStatusPromise) {
            return this._onboardingStatusPromise;
        }
        if (!preload && !this.isOnboardingDeferred) {
            this.state.onboardingActive = true;
            this.state.onboardingPhase = "loading";
        }

        const visitorId = getOrCreateOnboardingVisitorId();
        const forceOnboardingQuery =
            INITIAL_FORCE_ONBOARDING_URL_FLAG || readForceOnboardingUrlFlag();
        this._onboardingStatusPromise = (async () => {
            try {
                const payload = { visitor_id: visitorId };
                if (forceOnboardingQuery) {
                    payload.force_onboarding = true;
                }
                const response = await this.rpc("/ai_chat/onboarding/status", payload);
                const status = normalizeOnboardingStatusResponse(response);
                this._isDemoMode = status.isDemo === true;
                this._exerciseCreationEnabled = status.exerciseCreationEnabled !== false;
                this._creatorRewardEnabled = status.creatorRewardEnabled !== false;
                this._creatorRewardDays = Number.isFinite(Number(status.creatorRewardDays))
                    ? Number(status.creatorRewardDays)
                    : 15;
                this._syncRecorderCapability();
                this._publishCreatorPromo({
                    rewardClaimed: response?.creator_reward_claimed,
                    isDemo: this._isDemoMode,
                    creatorRewardEnabled: this._creatorRewardEnabled,
                });
                this.rpc("/ai_chat/exercises/progress", {}).then((progress) => {
                    this._publishCreatorPromo({ completedCount: Number(progress?.completed_count) || 0 });
                }).catch(() => {});
                this._welcomeExercises = status.availableExercises;
                this.state.onboardingChecked = true;
                this.state.onboardingCanSkip = status.canSkip;
                this.state.onboardingCatalog = resolveOnboardingTopicCatalog(
                    status.availableExercises,
                    { lang: this.aiWs?.userLang || detectOdooUserLang() }
                );
                if (status.profile) {
                    this.state.onboardingProfile = status.profile;
                }
                if (status.needsProfile) {
                    this.state.onboardingActive = true;
                    this.state.onboardingPhase = "form";
                    if (status.autoOpen && !this.isOnboardingDeferred && !this._isSidebarOpen?.()) {
                        this.showSidebar?.();
                    }
                    requestAnimationFrame(() => {
                        if (this.showOnboardingOverlay && this._isSidebarOpen?.()) {
                            const emailInput = this.containerRef?.el?.querySelector?.("#aiOnboardEmail");
                            emailInput?.focus?.();
                        }
                    });
                } else {
                    this.state.onboardingActive = false;
                    this.state.onboardingPhase = "idle";
                    if (this._isSidebarOpen?.() && !this.state.showRecorderPanel) {
                        requestAnimationFrame(() => window.dispatchEvent(new Event("resize")));
                        this._ensureEmptyChatSuggestion({ refresh: true });
                        this._scrollToLatestMessageOnOpen?.();
                        this._focusComposerInput();
                    }
                }
            } catch {
                this.state.onboardingChecked = true;
                this.state.onboardingActive = false;
                this.state.onboardingPhase = "idle";
                if (this._isSidebarOpen?.() && !this.state.showRecorderPanel) {
                    this._ensureEmptyChatSuggestion();
                    this._focusComposerInput();
                }
            } finally {
                this._onboardingStatusPromise = null;
            }
        })();

        return this._onboardingStatusPromise;
    }

    onOnboardingTopicIconError(ev) {
        const badge = ev?.currentTarget?.closest?.(".ai-onboard-topic-badge");
        badge?.classList?.add?.("is-fallback");
    }

    onOnboardingFieldInput(field, value) {
        if (!field || !Object.prototype.hasOwnProperty.call(this.state.onboardingForm, field)) {
            return;
        }
        this.state.onboardingForm[field] = value;
        if (field === "email" && this.state.onboardingErrors.email) {
            this.state.onboardingErrors.email = "";
        }
        if (this.state.onboardingSubmitError) {
            this.state.onboardingSubmitError = "";
        }
    }

    onOnboardingToggleTopic(topic) {
        this.state.onboardingForm.topics = toggleOnboardingTopic(
            this.state.onboardingForm.topics,
            topic,
            this.onboardingTopicCards
        );
        if (this.state.onboardingForm.topics.length && this.state.onboardingErrors.topics) {
            this.state.onboardingErrors.topics = "";
        }
        if (this.state.onboardingSubmitError) {
            this.state.onboardingSubmitError = "";
        }
    }

    onOnboardingTopicPointerMove(ev) {
        const card = ev?.currentTarget;
        if (!card || typeof card.getBoundingClientRect !== "function") return;
        const rect = card.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        const x = Math.round(ev.clientX - rect.left);
        const y = Math.round(ev.clientY - rect.top);
        card.style.setProperty("--mx", `${x}px`);
        card.style.setProperty("--my", `${y}px`);
    }

    _hasRealChatMessages() {
        const root = this.chatUiRef?.el;
        if (!root) return false;
        const segments = root.querySelector(".nlux-chatSegments-container");
        if (!segments) return false;
        return Boolean(
            segments.querySelector(
                '.nlux-comp-chatItem:not([data-ai-empty-chat-suggestion="true"])'
            )
        );
    }

    _removeEmptyChatSuggestion() {
        const root = this.chatUiRef?.el;
        if (!root) return;
        root.querySelectorAll('[data-ai-empty-chat-suggestion="true"]').forEach((el) => {
            el._stopQuestCarousel?.();
            el.remove();
        });
    }

    _clearEmptyChatSuggestionActions() {
        this._removeEmptyChatSuggestion();
    }

    _publishCreatorPromo(creatorPromo) {
        if (creatorPromo && typeof creatorPromo.rewardClaimed === "boolean") {
            this._creatorRewardClaimed = creatorPromo.rewardClaimed;
        }
        window.dispatchEvent(new CustomEvent(FEATURE_QUEST_UPDATED_EVENT, { detail: { creatorPromo } }));
    }

    _appendCreatorRewardRecommendationMessage() {
        if (
            !this.state.canSeeRecorderToggle ||
            this._isDemoMode === true ||
            this._exerciseCreationEnabled === false ||
            this._creatorRewardEnabled === false ||
            this._creatorRewardClaimed === true
        ) {
            return;
        }
        const questState = loadFeatureQuestState();
        if (questState?.record) return;

        const root = this.chatUiRef?.el;
        const segments = root?.querySelector?.(".nlux-chatSegments-container");
        if (!segments) return;
        if (segments.querySelector('[data-ai-creator-reward-nudge="true"]')) return;

        const item = document.createElement("div");
        item.className = "nlux-comp-chatItem nlux-comp-chatItem--received nlux-comp-chatItem--bubblesLayout ai-creator-reward-item";
        item.dataset.aiCreatorRewardNudge = "true";
        const leadCopy = this._escapeHtml(this.translate("Record 1 exercise and get"));
        const rewardDays = this._escapeHtml(this.translate("+15 free days"));
        const ctaLabel = this._escapeHtml(this.translate("Record an exercise"));
        const regionLabel = this._escapeHtml(this.translate("Creator reward"));
        item.innerHTML =
            `<div class="nlux-comp-message">` +
            `<div class="nlux-markdown-container ai-creator-reward-card" role="region" aria-label="${regionLabel}">` +
            `<div class="ai-creator-reward-copy">` +
            `<span class="ai-creator-reward-text">${leadCopy}</span>` +
            `<strong class="ai-creator-reward-days">${rewardDays}</strong>` +
            `</div>` +
            `<button type="button" class="ai-creator-reward-btn" data-ai-open-recorder-nudge="1">` +
            `<span>${ctaLabel}</span><span aria-hidden="true"> →</span>` +
            `</button>` +
            `</div>` +
            `</div>`;
        item.querySelector("[data-ai-open-recorder-nudge]")?.addEventListener("click", (ev) => {
            ev.preventDefault();
            ev.stopPropagation();
            this.openRecorderPanel({ openSidebar: true });
        });
        this._ensureConversationVisible?.();
        segments.appendChild(item);
        requestAnimationFrame(() => this._scrollConversationToBottom?.({ smooth: true }));
    }

    _buildFeatureQuestItem(quest) {
        const item = document.createElement("div");
        item.className = "nlux-comp-chatItem nlux-comp-chatItem--received nlux-comp-chatItem--bubblesLayout ai-quest-chat-item";
        item.dataset.aiEmptyChatSuggestion = "true";

        const renderEntry = (entry) => {
                const stateClass = [
                    "ai-quest-item",
                    entry.featured ? "is-featured" : "",
                    entry.completed ? "is-done" : "",
                ]
                    .filter(Boolean)
                    .join(" ");
                return `
                    <button
                        type="button"
                        class="${stateClass}"
                        data-quest-id="${this._escapeHtml(entry.id)}"
                        data-quest-action="${this._escapeHtml(entry.action)}"
                    >
                        <span class="ai-quest-copy">
                            <span class="ai-quest-category">${this._escapeHtml(entry.module)} · ${this._escapeHtml(this.translate("%s steps").replace("%s", entry.steps))}</span>
                            <span class="ai-quest-title">${this._escapeHtml(entry.title)}</span>
                            <span class="ai-quest-sub">${this._escapeHtml(entry.subtitle)}</span>
                        </span>
                        <span class="ai-quest-cta" >${this._escapeHtml(this.translate("Start"))} →</span>
                    </button>
                `;
            };
        const suggestions = this._welcomeExercises?.length ? quest.exerciseItems.filter((entry) => entry.module) : [];
        const renderCarousel = (entries) => `
            <section class="ai-quest-section" data-quest-carousel aria-label="${this._escapeHtml(this.translate("Suggestions"))}">
                <h3 class="ai-quest-heading">${this._escapeHtml(this.translate("Guided exercises"))}</h3>
                <div class="ai-quest-list" role="group" aria-live="off">${renderEntry(entries[0])}</div>
                <div class="ai-quest-carousel-controls">
                    ${entries.map((_, index) => `<button type="button" class="ai-quest-indicator${index === 0 ? " is-active" : ""}" aria-label="${this._escapeHtml(this.translate("Exercise %s").replace("%s", index + 1))}"></button>`).join("")}
                </div>
            </section>`;

        item.innerHTML = `
            <div class="nlux-comp-message">
                <div class="nlux-markdown-container ai-quest-card" role="region" aria-label="${this._escapeHtml(quest.eyebrow)}">

                    <div class="ai-quest-lead">${renderInlineMarkdownHtml(quest.leadText)}</div>
                    ${suggestions.length ? renderCarousel(suggestions) : ""}
                    <h3 class="ai-quest-heading">${this._escapeHtml(this.translate("General questions to ask"))}</h3>
                    <div class="ai-quest-questions">
                        ${quest.questionItems.map((entry, index) => `<button type="button" data-welcome-question="${index}">${this._escapeHtml(entry.title)}</button>`).join("")}
                    </div>
                </div>
            </div>
        `;

        const bindCarousel = (carousel, entries) => {
            if (!carousel || !entries?.length) return;
            let index = 0;
            const listEl = carousel.querySelector(".ai-quest-list");
            const indicators = [...carousel.querySelectorAll(".ai-quest-indicator")];
            let rotationTimer = null;
            const stopRotation = () => {
                if (rotationTimer) clearInterval(rotationTimer);
                rotationTimer = null;
            };
            const startRotation = () => {
                if (!carousel.isConnected) return;
                stopRotation();
                if (entries.length < 2 || carousel.matches(":hover, :focus-within") || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
                rotationTimer = setInterval(() => {
                    if (!carousel.isConnected) return stopRotation();
                    index = (index + 1) % entries.length;
                    paint();
                }, 4000);
            };
            const paint = () => {
                listEl.innerHTML = renderEntry(entries[index]);
                indicators.forEach((indicator, i) => indicator.classList.toggle("is-active", i === index));
                listEl.querySelector("button.ai-quest-item")?.addEventListener("click", (ev) => {
                    ev.preventDefault();
                    ev.stopPropagation();
                    stopRotation();
                    this._handleFeatureQuestAction(entries[index], listEl);
                });
            };
            indicators.forEach((dot, slide) => dot.addEventListener("click", () => {
                index = slide;
                paint();
                startRotation();
            }));
            carousel.addEventListener("mouseenter", stopRotation);
            carousel.addEventListener("mouseleave", startRotation);
            carousel.addEventListener("focusin", stopRotation);
            carousel.addEventListener("focusout", (ev) => {
                if (!carousel.contains(ev.relatedTarget)) queueMicrotask(startRotation);
            });
            carousel.addEventListener("touchstart", stopRotation, { passive: true });
            carousel.addEventListener("touchend", startRotation, { passive: true });
            item._stopQuestCarousel = stopRotation;
            paint();
            startRotation();
        };
        bindCarousel(item.querySelector("[data-quest-carousel]"), suggestions);

        item.querySelectorAll("[data-welcome-question]").forEach((button) => {
            button.addEventListener("click", () => {
                const entry = quest.questionItems[Number(button.dataset.welcomeQuestion)];
                this._handleFeatureQuestAction(
                    { ...entry, prompt: entry.prompt || entry.title },
                    button.parentElement
                );
            });
        });
        return item;
    }

    async _handleFeatureQuestAction(entry, listEl) {
        if (!entry) return;
        trackTutorEvent("feature_quest_clicked", {
            quest_id: entry.id,
            action: entry.action,
            exercise_code: entry.exerciseCode || null,
        });
        if (entry.action === "open_recorder") {
            this.openRecorderPanel({ openSidebar: true });
            return;
        }
        if (entry.action === "focus_question") {
            const composerInput = this.chatUiRef?.el?.querySelector(
                ".nlux-composer-container textarea, .nlux-composer-container input"
            );
            const composerBox = this.chatUiRef?.el?.querySelector(".nlux-composer-container");
            if (composerBox) {
                composerBox.classList.remove("ai-quest-composer-pulse");
                void composerBox.offsetWidth;
                composerBox.classList.add("ai-quest-composer-pulse");
                setTimeout(() => composerBox.classList.remove("ai-quest-composer-pulse"), 1100);
            }
            composerInput?.focus?.();
            return;
        }
        if (entry.action === "start_exercise") {
            const prompt = String(entry.prompt || entry.subtitle || entry.title || "").trim();
            if (!prompt) return;
            if (listEl?.dataset?.status === "sending") return;
            if (listEl?.dataset) {
                listEl.dataset.status = "sending";
                listEl.querySelectorAll("button").forEach((btn) => {
                    btn.disabled = true;
                });
            }
            try {
                await this._launchOnboardingExercise({
                    title: entry.title,
                    prompt,
                    exerciseCode: entry.exerciseCode,
                });
            } finally {
                if (listEl?.dataset) {
                    listEl.dataset.status = "";
                    listEl.querySelectorAll("button").forEach((btn) => {
                        btn.disabled = false;
                    });
                }
            }
            return;
        }
        if (entry.action === "ask_recorder" || entry.action === "ask_question") {
            await this._handleQuickReplyClick({
                item: {
                    id: `quest_${entry.id}`,
                    label: entry.subtitle || entry.title,
                    message: entry.prompt,
                },
                container: listEl,
            });
        }
    }

    _ensureEmptyChatSuggestion({ profileOverride = null, refresh = false, attempts = 25 } = {}) {
        const hasPendingHistoryMessages =
            Array.isArray(this._pendingHistory?.messages) &&
            !isOnlyGenericWelcomeHistory(this._pendingHistory.messages);
        const pendingTutorCount = getTutorPendingQueue().length;
        const allowed = shouldShowEmptyChatSuggestion({
            onboardingOverlayVisible: this.showOnboardingOverlay,
            showRecorderPanel: this.state.showRecorderPanel,
            processActive: this.state.processActive,
            proactiveLaunchActive: this.state.proactiveLaunchActive,
            hasRealChatMessages: this._hasRealChatMessages(),
            hasPendingHistoryMessages,
            hasPendingTutorMessages: pendingTutorCount > 0,
        });
        if (!allowed) return false;

        const profile = profileOverride || this.state.onboardingProfile || null;
        const questState = loadFeatureQuestState();
        const currentModule =
            this._detectActiveAiCreatorModule?.() ||
            String(this.state.currentContext?.model || "").trim();
        if (this._questRotationSeed == null) {
            this._questRotationSeed = Math.floor(Date.now() / 60000);
        }
        const quest = buildFeatureQuestWelcome(
            profile,
            (text) => this.translate(text),
            {
                catalog: this.onboardingTopicCards,
                questState,
                canRecord: Boolean(this.state.canSeeRecorderToggle),
                currentModule,
                rotationSeed: this._questRotationSeed,
            }
        );
        if (!quest) return false;

        if (!this.state.isChatInitialized && this.chatUiRef?.el) {
            this.createAiChat();
            this.state.isChatInitialized = true;
        }

        const root = this.chatUiRef?.el;
        const existing = root?.querySelector?.('[data-ai-empty-chat-suggestion="true"]');
        const signature = JSON.stringify({
            leadText: quest.leadText,
            progressLabel: quest.progressLabel,
            canRecord: Boolean(this.state.canSeeRecorderToggle),
            currentModule,
            questions: (quest.questionItems || []).map((q) => q.title),
            items: quest.items.map((x) => [x.id, x.completed, x.exerciseCode, x.ctaLabel]),
        });
        if (existing) {
            if (!refresh || existing.dataset.aiSuggestionSignature === signature) {
                return true;
            }
            existing._stopQuestCarousel?.();
            existing.remove();
        }

        this._ensureConversationVisible();
        const segments = root?.querySelector?.(".nlux-chatSegments-container");
        if (segments) {
            const item = this._buildFeatureQuestItem(quest);
            item.dataset.aiSuggestionSignature = signature;
            segments.appendChild(item);
            requestAnimationFrame(() => {
                window.dispatchEvent(new Event("resize"));
                this._scrollConversationToBottom?.({ smooth: true });
            });
            return true;
        }

        if (attempts > 1) {
            this._scheduleOnboardingTimer(() => {
                this._ensureEmptyChatSuggestion({
                    profileOverride,
                    refresh,
                    attempts: attempts - 1,
                });
            }, 60);
        }
        return false;
    }

    _finishOnboardingReveal({ completedForm = null } = {}) {
        this._clearOnboardingTimers();
        this._onboardingDebugPreview = false;
        this.state.onboardingActive = false;
        this.state.onboardingPhase = "idle";
        this.state.onboardingSubmitting = false;
        this.state.onboardingJustCompleted = true;

        if (completedForm) {
            this.state.onboardingProfile = {
                email: completedForm.email || "",
                fullName: completedForm.fullName || completedForm.full_name || "",
                topics: [...(completedForm.topics || [])],
            };
        }

        const previewExercise = completedForm
            ? getOnboardingPreviewExercise(completedForm.topics, this.onboardingTopicCards)
            : null;
        const firstName = extractOnboardingFirstName(
            completedForm?.fullName ??
                completedForm?.full_name ??
                this.state.onboardingProfile?.fullName
        );
        const welcomeBubbleMessage = previewExercise?.title
            ? firstName
                ? this.translate('Welcome, %s! Starting "%s".', firstName, this.translate(previewExercise.title))
                : this.translate('Welcome to Odoo Tutor! Starting "%s".', this.translate(previewExercise.title))
            : firstName
              ? this.translate("Welcome, %s! Click here anytime for guided exercises or help.", firstName)
              : this.translate("Welcome to Odoo Tutor! Click here anytime for guided exercises or help.");
        try {
            window.dispatchEvent(
                new CustomEvent("ai:welcome_preview", {
                    detail: {
                        message: welcomeBubbleMessage,
                        timestamp: new Date().toISOString(),
                    },
                })
            );
        } catch {
            // Ignore in non-DOM test environments.
        }

        requestAnimationFrame(() => {
            window.dispatchEvent(new Event("resize"));
            if (!this.state.isChatInitialized && this.chatUiRef?.el) {
                this.createAiChat();
                this.state.isChatInitialized = true;
            }
            if (previewExercise?.prompt && !this.state.processActive) {
                this._launchOnboardingExercise(previewExercise);
            } else {
                this._ensureEmptyChatSuggestion({
                    profileOverride: completedForm || this.state.onboardingProfile,
                    refresh: true,
                });
                if (!completedForm) {
                    this._scrollToLatestMessageOnOpen?.();
                }
            }
            this._focusComposerInput();
        });

        this._scheduleOnboardingTimer(() => {
            this.state.onboardingJustCompleted = false;
        }, ONBOARDING_TRANSITION_TIMING.chatRevealResetMs);
    }

    get contextualCardVisible() {
        const s = this.state.contextualSuggestion;
        if (!s || !s.exercise_code || !s.title) return false;
        if (
            this.state.processActive ||
            this.state.proactiveLaunchActive ||
            this.state.showRecorderPanel ||
            this.showOnboardingOverlay ||
            this.state.dryRunActive
        ) {
            return false;
        }
        return true;
    }

    onDismissContextualSuggestion() {
        const s = this.state.contextualSuggestion;
        if (!s) return;
        if (s.exercise_code) {
            window.__AI_TUTOR_FRICTION_TRACKER__?.dismissExercise?.(s.exercise_code);
            trackTutorEvent("contextual_suggestion_dismissed", {
                exercise_id: s.exercise_code,
                friction_type: "screen_visit",
            });
        }
        this.state.contextualSuggestion = null;
        window[CONTEXTUAL_SUGGESTION_STATE_KEY] = null;
        window.dispatchEvent(new CustomEvent(CONTEXTUAL_SUGGESTION_CLEAR_EVENT));
    }

    async onAcceptContextualSuggestion() {
        const s = this.state.contextualSuggestion;
        if (!s) return;
        if (s.exercise_code) {
            trackTutorEvent("contextual_suggestion_accepted", {
                exercise_id: s.exercise_code,
                friction_type: "screen_visit",
            });
        }
        this.state.contextualSuggestion = null;
        window[CONTEXTUAL_SUGGESTION_STATE_KEY] = null;
        window.dispatchEvent(new CustomEvent(CONTEXTUAL_SUGGESTION_CLEAR_EVENT));
        await this._launchProactiveExercise(s);
    }

    async _launchProactiveExercise(suggestion) {
        const prompt = String(suggestion?.prompt || suggestion?.title || "").trim();
        if (
            !prompt ||
            this.state.processActive ||
            this.state.proactiveLaunchActive ||
            this.state.onboardingSubmitting ||
            ["folding", "transition", "exiting"].includes(this.state.onboardingPhase)
        ) {
            return;
        }
        // Non-destructively defer onboarding via proactiveLaunchActive so the user
        // immediately enters the guided exercise while preserving onboardingActive for later.
        this._proactiveLaunchInFlight = true;
        this.state.proactiveLaunchActive = true;
        if (this.state.showRecorderPanel) {
            this.state.showRecorderPanel = false;
        }
        if (this.state.showProgressPanel) {
            this.state.showProgressPanel = false;
        }
        if (!this.state.isChatInitialized && this.chatUiRef?.el) {
            this.createAiChat();
            this.state.isChatInitialized = true;
        }
        try {
            try {
                await this.aiWs?.ensureConnected?.();
            } catch {
                // Let batchText handle connection fallback/errors cleanly.
            }
            await this._launchOnboardingExercise({
                prompt,
                title: suggestion?.title || prompt,
                exerciseCode: suggestion?.exercise_code || null,
            });
        } finally {
            this._proactiveLaunchInFlight = false;
            if (this.state.processActive || !this._isSidebarOpen?.()) {
                this.state.proactiveLaunchActive = false;
            }
        }
    }

    async _launchOnboardingExercise(previewExercise) {
        const prompt = String(previewExercise?.prompt || "").trim();
        if (!prompt) return;

        this._ensureConversationVisible?.();
        const segments = this.chatUiRef?.el?.querySelector(".nlux-chatSegments-container");
        if (segments) {
            const sentItem = this._buildManualSentItem(previewExercise.title || prompt);
            segments.appendChild(sentItem);
            requestAnimationFrame(() => this._scrollConversationToBottom?.());
        }

        try {
            const explicitExerciseId = this._normalizeExerciseId(previewExercise?.exerciseCode);
            const replyText = await this.batchText(
                prompt,
                explicitExerciseId
                    ? { exerciseId: explicitExerciseId, exerciseAction: "try" }
                    : {}
            );
            // Capture pending confirmation state BEFORE any DOM injection can reset it.
            const pendingExerciseId =
                this.state.exerciseChoicePending && this.state.exerciseId
                    ? this.state.exerciseId
                    : null;

            const shouldAutoConfirm =
                Boolean(pendingExerciseId) &&
                (!explicitExerciseId || exerciseIdsMatch(pendingExerciseId, explicitExerciseId));

            if (shouldAutoConfirm) {
                // User already clicked "Start learning ->" / "Try exercise" for this exact
                // exercise; auto-confirm immediately so Step 1 starts without asking
                // "Do you want step-by-step instructions?". If the backend offered a
                // different prerequisite mission, show the prompt + Yes/No buttons instead.
                this._cancelPendingExerciseActions();
                await this._handleExerciseChoice({
                    exerciseId: pendingExerciseId,
                    answer: "Yes",
                    action: "start",
                });
                // Close sidebar only if the exercise actually started (not blocked by missing_module).
                if (this.state.processActive) {
                    await this.onCloseSidebar();
                }
                return;
            }

            const cleanReply = String(replyText || "").trim();
            if (cleanReply && !this._isDuplicateAssistantText(cleanReply)) {
                const renderOptions = pendingExerciseId ? { exerciseId: pendingExerciseId } : {};
                if (
                    shouldQueueTutorMessage({
                        aiChat: this.aiChat,
                        isSidebarOpen: this._isSidebarOpen(),
                    })
                ) {
                    this._queueTutorMessage(cleanReply, new Date().toISOString(), renderOptions);
                } else {
                    const inserted = this._pushAssistantMessageToNlux(cleanReply, renderOptions);
                    if (inserted) {
                        this._lastInjectedTutorText = cleanReply;
                        this._lastInjectedTutorAt = Date.now();
                    }
                }
            }
            if (this.state.processActive) {
                await this.onCloseSidebar();
            }
        } catch (error) {
            console.warn("[AiSidebar] Could not launch onboarding exercise:", error);
            this._ensureEmptyChatSuggestion({ refresh: true });
        }
    }

    _playOnboardingCompletionTransition(completedForm = null) {
        this._clearOnboardingTimers();
        const formSnapshot = completedForm
            ? {
                  ...completedForm,
                  topics: [...(completedForm.topics || [])],
              }
            : null;
        const reducedMotion = Boolean(
            window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches
        );
        if (reducedMotion) {
            this._finishOnboardingReveal({ completedForm: formSnapshot });
            return;
        }

        this.state.onboardingPhase = "folding";

        for (const beat of buildOnboardingTransitionSchedule()) {
            this._scheduleOnboardingTimer(() => {
                if (beat.reveal) {
                    this._finishOnboardingReveal({ completedForm: formSnapshot });
                    return;
                }
                if (beat.phase) {
                    this.state.onboardingPhase = beat.phase;
                }
                if (typeof beat.step === "number") {
                    this.state.onboardingStep = beat.step;
                }
                if (typeof beat.progress === "number") {
                    this.state.onboardingProgress = beat.progress;
                }
            }, beat.delayMs);
        }
    }

    async onOnboardingSubmit() {
        if (this.state.onboardingSubmitting) return;

        const { valid, errors, payload } = validateOnboardingForm(
            this.state.onboardingForm,
            this.onboardingTopicCards
        );
        this.state.onboardingErrors = { ...errors };
        if (!valid) {
            return;
        }

        const completedForm = {
            ...this.state.onboardingForm,
            topics: [...payload.topics],
        };

        this.state.onboardingSubmitting = true;
        this.state.onboardingSubmitError = "";

        if (this._onboardingDebugPreview) {
            this.state.onboardingSubmitting = false;
            trackTutorEvent("onboarding_completed", {
                topics: payload.topics,
                topic_count: payload.topics.length,
                role: payload.role || null,
                odoo_version: payload.odoo_version || null,
                has_company: Boolean(payload.company),
            });
            this._playOnboardingCompletionTransition(completedForm);
            return;
        }

        try {
            const response = await this.rpc("/ai_chat/onboarding/profile", {
                profile: payload,
                visitor_id: getOrCreateOnboardingVisitorId(),
            });
            if (response?.error) {
                this.state.onboardingSubmitError = String(response.error);
                this.state.onboardingSubmitting = false;
                return;
            }
            this.state.onboardingSubmitting = false;
            trackTutorEvent("onboarding_completed", {
                topics: payload.topics,
                topic_count: payload.topics.length,
                role: payload.role || null,
                odoo_version: payload.odoo_version || null,
                has_company: Boolean(payload.company),
            });
            this._playOnboardingCompletionTransition(completedForm);
        } catch {
            this.state.onboardingSubmitError = _t("Could not save your profile. Please try again.");
            this.state.onboardingSubmitting = false;
        }
    }

    async onOnboardingSkip() {
        if (!this.state.onboardingCanSkip || this.state.onboardingSubmitting) return;

        this.state.onboardingSubmitting = true;
        this.state.onboardingSubmitError = "";

        if (!this._onboardingDebugPreview) {
            try {
                await this.rpc("/ai_chat/onboarding/skip", {
                    visitor_id: getOrCreateOnboardingVisitorId(),
                });
            } catch {
                // Non-blocking: allow user to proceed if skip was explicitly permitted.
            }
        }

        this.state.onboardingPhase = "folding";
        trackTutorEvent("onboarding_skipped", { can_skip: true });
        this._scheduleOnboardingTimer(() => {
            this._finishOnboardingReveal();
        }, ONBOARDING_TRANSITION_TIMING.skipFoldMs);
    }

    _afterHidden() {
        document.body.classList.remove("o_ai_pick_mode");
        this.aiChatStore?.markOpen?.(false);
        this._normalizeDomAfterTransitions();
        this._forceOffcanvasCleanup();
        this._disposeBsOffcanvas();
        this.state.isLoading = false;
        if (!this._proactiveLaunchInFlight) {
            this.state.proactiveLaunchActive = false;
        }
        this.state.wsStatus = this.aiWs?.isOpen?.() ? "online" : "offline";
        this._resetInlineHintState?.({ clearMessage: true });

        if (this.state.dryRunActive && this.state.dryRunPaused && (this.state.recorderSteps || []).length) {
            this.state.dryRunPaused = false;
            this.state.dryRunEditStepId = null;
            this._attachDryRunListeners();
            this._emitDryRunState();
        }
    }

    async hideSidebar() {
        return this._runOffcanvasOp(async () => {
            const el = this._getOffcanvasEl();
            if (!el) return;

            document.body.classList.remove("o_ai_pick_mode");
            await this._waitOffcanvasStable(el, 1200);

            const bs = this._getBsOffcanvas();
            if (!bs) {
                el.classList.remove("show");
                this._normalizeDomAfterTransitions();
                this._forceOffcanvasCleanup();
                this._disposeBsOffcanvas();
                return;
            }

            const p = this._waitEvent(el, "hidden.bs.offcanvas", 1200);
            bs.hide();
            const ok = await p;

            if (!ok) {
                el.classList.remove("show");
                el.setAttribute("aria-hidden", "true");
                el.removeAttribute("aria-modal");
                this._normalizeDomAfterTransitions();
                this._forceOffcanvasCleanup();
                this._disposeBsOffcanvas();
            }
        });
    }

    async showSidebar() {
        return this._runOffcanvasOp(async () => {
            const el = this._getOffcanvasEl();
            if (!el) return;

            document.body.classList.remove("o_ai_pick_mode");
            await this._waitOffcanvasStable(el, 1200);

            const bs = this._getBsOffcanvas();
            if (!bs) {
                el.classList.add("show");
                this._ensureBackdropVisible();
                this._focusComposerInput();
                return;
            }

            const p = this._waitEvent(el, "shown.bs.offcanvas", 1200);
            bs.show();
            await p;
            this._ensureBackdropVisible();
            this._focusComposerInput();
        });
    }

    async onCloseSidebar() {
        await this.hideSidebar();
        window.dispatchEvent(new CustomEvent(SIDEBAR_CLOSED_EVENT, {
            detail: { source: "header_close" },
        }));
    }
    // Recorder / Pick
    _restoreRecorderSession() {
        const restored = this.aiRecorder?.getSessionState?.();
        if (
            !restored ||
            (restored.status !== "recording" && restored.status !== "paused") ||
            !restored.sessionId
        ) {
            return;
        }
        this.state.recorderStatus = restored.status;
        this.state.recorderSessionId = restored.sessionId;
        this.state.recorderTitle = restored.title || "";
        this.state.recorderModule = restored.module || "";
        this.state.recorderSteps = Array.isArray(restored.steps) ? restored.steps : [];
        this.state.recorderFeed = Array.isArray(restored.feed) ? restored.feed : [];
        this.state.recorderStepIndex = Number(restored.stepIndex) || 0;
        this.state.recorderNote = restored.note || "";

        if (restored.dryRun?.active && this.state.recorderSteps.length > 0) {
            this.state.dryRunActive = true;
            this.state.dryRunPaused = restored.dryRun.paused === true;
            this.state.dryRunStepIndex = Math.min(
                this.state.recorderSteps.length - 1,
                Math.max(0, Math.floor(Number(restored.dryRun.stepIndex) || 0))
            );
            this.state.dryRunEditStepId = restored.dryRun.editStepId || null;
            this.state.dryRunSkippedPromptStepId = restored.dryRun.skippedPromptStepId || null;
            this.state.dryRunSkippedPromptStepNumber =
                restored.dryRun.skippedPromptStepNumber || null;
            if (!this.state.dryRunPaused) {
                this._attachDryRunListeners();
            }
            this._emitDryRunState({ persist: false });
        }
    }

    _syncRecorderCapability() {
        const allowCreation =
            this._isDemoMode !== true && this._exerciseCreationEnabled !== false;
        const canRecord = Boolean(this._userIsTutorExpert && allowCreation);
        const canReview = Boolean(this._userIsTutorReviewer && allowCreation);
        const canViewTeam = Boolean(this._userIsTutorReviewer && this._isDemoMode !== true);
        this.state.canSeeRecorderToggle = canRecord;
        this.state.canReviewRecordings = canReview;
        this.state.canViewTeamProgress = canViewTeam;
        if (!canRecord && this.state.showRecorderPanel) {
            this.state.showRecorderPanel = false;
        }
        if (!canViewTeam && this.state.progressTab === "team") {
            this.state.progressTab = "me";
        }
        window.__AI_TUTOR_CAN_RECORD__ = canRecord;
        window.dispatchEvent(
            new CustomEvent(RECORDER_CAPABILITY_EVENT, {
                detail: { canRecord },
            })
        );
    }

    async _loadRecorderPermission() {
        try {
            const [isExpert, isReviewer] = await Promise.all([
                user.hasGroup("odoo_mentor.group_odoo_tutor_expert"),
                user.hasGroup("odoo_mentor.group_odoo_tutor_reviewer"),
            ]);
            this._userIsTutorExpert = !!isExpert;
            this._userIsTutorReviewer = !!isReviewer;
            this._syncRecorderCapability();
            this._ensureEmptyChatSuggestion?.({ refresh: true });
            if (this.state.canSeeRecorderToggle && this.state.recorderStatus !== "idle") {
                this.state.showProgressPanel = false;
                this.state.showRecorderPanel = true;
            } else if (!this.state.canSeeRecorderToggle && this.state.recorderStatus !== "idle") {
                await this.onRecorderFinish();
            }
        } catch (e) {
            this._userIsTutorExpert = false;
            this._userIsTutorReviewer = false;
            this._syncRecorderCapability();
        }
    }

    _loadRecorderModuleOptions() {
        try {
            const apps = this.menuService?.getApps?.() || [];
            const options = buildRecorderModuleOptions(apps);
            this.state.recorderModuleOptions = options;
            if (this.state.recorderStatus === "idle" && !this.state.recorderModule) {
                const currentApp = this.menuService?.getCurrentApp?.();
                const currentModule = extractModuleFromApp(currentApp);
                if (currentModule && options.some((opt) => opt.value === currentModule)) {
                    this.state.recorderModule = currentModule;
                }
            }
        } catch (e) {
            this.state.recorderModuleOptions = buildRecorderModuleOptions();
        }
    }

    async openRecorderPanel({ openSidebar = false } = {}) {
        if (!this.state.canSeeRecorderToggle) {
            if (openSidebar) {
                await this.showSidebar();
            }
            return;
        }
        this.state.showProgressPanel = false;
        this.state.showRecorderPanel = true;
        this.state.recorderTab = "record";
        this.state.recorderReviewTab = false;
        this._closeFeedbackPopover();
        this._loadRecorderModuleOptions();
        if (openSidebar) {
            await this.showSidebar();
        }
    }

    _cancelPendingProgressCards() {
        this._progressCardScheduleVersion = (this._progressCardScheduleVersion || 0) + 1;
    }

    _scheduleProgressCardForLastMessage(
        progressCard,
        quickReplies = [],
        attempts = 80,
        minReceivedCount = 0,
        scheduleVersion = null
    ) {
        if (!progressCard || attempts <= 0 || this._isUnmounted) return;

        const version =
            scheduleVersion ||
            (this._progressCardScheduleVersion = (this._progressCardScheduleVersion || 0) + 1);

        requestAnimationFrame(() => {
            if (this._isUnmounted || version !== this._progressCardScheduleVersion) return;

            const receivedItems = this._getRealReceivedChatItems();
            const receivedCount = receivedItems.length;
            const hasExpectedCount = minReceivedCount <= 0 || receivedCount >= minReceivedCount;
            const item =
                hasExpectedCount && receivedCount > 0 ? receivedItems[receivedCount - 1] : null;
            if (item) {
                if (item.querySelector(".ai-progress-chat-card")) return;
                if (this._attachProgressCard(item, progressCard, quickReplies)) {
                    requestAnimationFrame(() => this._scrollConversationToBottom?.());
                    return;
                }
            }
            if (attempts > 1) {
                window.setTimeout(
                    () =>
                        this._scheduleProgressCardForLastMessage(
                            progressCard,
                            quickReplies,
                            attempts - 1,
                            minReceivedCount,
                            version
                        ),
                    40
                );
            }
        });
    }

    _attachProgressCard(itemEl, progressCard, quickReplies = []) {
        if (!itemEl || !progressCard) return false;
        if (itemEl.querySelector(".ai-progress-chat-card")) return true;

        const messageHost = this._getMessageHost(itemEl);
        const textBlock = this._getMessageTextBlock(messageHost);
        if (!messageHost || !textBlock) return false;

        this._trimMessageBlockEnd(textBlock);

        const card = document.createElement("div");
        card.className = "ai-progress-chat-card";

        const head = document.createElement("div");
        head.className = "ai-progress-chat-head";
        const titleEl = document.createElement("strong");
        titleEl.textContent = progressCard.title;
        const pctEl = document.createElement("span");
        pctEl.className = "ai-progress-chat-pct";
        pctEl.textContent = `${progressCard.completion_pct}%`;
        head.appendChild(titleEl);
        head.appendChild(pctEl);
        card.appendChild(head);

        const kpiRow = document.createElement("div");
        kpiRow.className = "ai-progress-chat-kpis";
        const kpis = [
            {
                val: `${progressCard.completed_count}/${progressCard.total_available}`,
                lbl: _t("Exercises"),
            },
            { val: String(progressCard.mastered_count), lbl: _t("Mastered") },
            { val: progressCard.avg_duration_label || "—", lbl: _t("Avg time") },
            {
                val: progressCard.total_time_label || "—",
                lbl: _t("Total time"),
            },
        ];
        for (const k of kpis) {
            const box = document.createElement("div");
            box.className = "ai-progress-chat-kpi";
            const v = document.createElement("span");
            v.className = "ai-progress-chat-kpi-val";
            v.textContent = k.val;
            const l = document.createElement("span");
            l.className = "ai-progress-chat-kpi-lbl";
            l.textContent = k.lbl;
            box.appendChild(v);
            box.appendChild(l);
            kpiRow.appendChild(box);
        }
        card.appendChild(kpiRow);

        if (Array.isArray(progressCard.modules) && progressCard.modules.length) {
            const modsSection = document.createElement("div");
            modsSection.className = "ai-progress-chat-table-section";
            const modsTitle = document.createElement("div");
            modsTitle.className = "ai-progress-chat-table-title";
            modsTitle.textContent = _t("Modules breakdown");
            modsSection.appendChild(modsTitle);

            const tableWrap = document.createElement("div");
            tableWrap.className = "ai-progress-chat-table-wrap";
            const table = document.createElement("table");
            table.className = "ai-progress-chat-table";

            const thead = document.createElement("thead");
            const headRow = document.createElement("tr");
            for (const colLbl of [_t("Module"), _t("Completed"), _t("Progress"), _t("Status")]) {
                const th = document.createElement("th");
                th.scope = "col";
                th.textContent = colLbl;
                headRow.appendChild(th);
            }
            thead.appendChild(headRow);
            table.appendChild(thead);

            const tbody = document.createElement("tbody");
            for (const m of progressCard.modules.slice(0, 6)) {
                const tr = document.createElement("tr");

                const tdMod = document.createElement("td");
                tdMod.className = "ai-progress-chat-cell-primary";
                tdMod.textContent = m.label;
                tdMod.title = m.label;
                tr.appendChild(tdMod);

                const tdCount = document.createElement("td");
                tdCount.className = "ai-progress-chat-cell-num";
                tdCount.textContent = `${m.completed_count}/${m.total_available}`;
                tr.appendChild(tdCount);

                const tdPct = document.createElement("td");
                tdPct.className = "ai-progress-chat-cell-pct";
                const safePct = Math.max(0, Math.min(100, Math.round(Number(m.completion_pct) || 0)));
                const pctText = document.createElement("span");
                pctText.textContent = `${safePct}%`;
                const bar = document.createElement("div");
                bar.className = "ai-progress-bar is-thin";
                const fill = document.createElement("div");
                fill.className = "ai-progress-bar-fill";
                fill.style.width = `${safePct}%`;
                bar.appendChild(fill);
                tdPct.appendChild(pctText);
                tdPct.appendChild(bar);
                tr.appendChild(tdPct);

                const tdStatus = document.createElement("td");
                const pill = document.createElement("span");
                pill.className = `ai-progress-badge ai-progress-chat-status-pill ${this.getProgressStatusBadgeClass(m.status)}`;
                pill.textContent = this.getProgressStatusLabel(m.status);
                tdStatus.appendChild(pill);
                tr.appendChild(tdStatus);

                tbody.appendChild(tr);
            }
            table.appendChild(tbody);
            tableWrap.appendChild(table);
            modsSection.appendChild(tableWrap);
            card.appendChild(modsSection);
        }

        if (Array.isArray(progressCard.recent_activity) && progressCard.recent_activity.length) {
            const actSection = document.createElement("div");
            actSection.className = "ai-progress-chat-table-section";
            const actTitle = document.createElement("div");
            actTitle.className = "ai-progress-chat-table-title";
            actTitle.textContent = _t("Exercise tracking");
            actSection.appendChild(actTitle);

            const actWrap = document.createElement("div");
            actWrap.className = "ai-progress-chat-table-wrap";
            const actTable = document.createElement("table");
            actTable.className = "ai-progress-chat-table";

            const actHead = document.createElement("thead");
            const actHeadRow = document.createElement("tr");
            for (const colLbl of [_t("Exercise"), _t("Time"), _t("Hints"), _t("Status")]) {
                const th = document.createElement("th");
                th.scope = "col";
                th.textContent = colLbl;
                actHeadRow.appendChild(th);
            }
            actHead.appendChild(actHeadRow);
            actTable.appendChild(actHead);

            const actBody = document.createElement("tbody");
            for (const act of progressCard.recent_activity.slice(0, 5)) {
                const tr = document.createElement("tr");

                const tdTitle = document.createElement("td");
                tdTitle.className = "ai-progress-chat-cell-primary ai-progress-chat-cell-exercise";
                tdTitle.textContent = act.title;
                tdTitle.title = act.title;
                tr.appendChild(tdTitle);

                const tdTime = document.createElement("td");
                tdTime.className = "ai-progress-chat-cell-num";
                tdTime.textContent = act.duration_label || "—";
                tr.appendChild(tdTime);

                const tdHints = document.createElement("td");
                tdHints.className = "ai-progress-chat-cell-num";
                tdHints.textContent = String(act.hints_used ?? 0);
                tr.appendChild(tdHints);

                const tdStatus = document.createElement("td");
                const pill = document.createElement("span");
                const statusKey = act.mastery_level || act.status;
                pill.className = `ai-progress-badge ai-progress-chat-status-pill ${this.getProgressStatusBadgeClass(statusKey)}`;
                pill.textContent = this.getProgressStatusLabel(statusKey);
                tdStatus.appendChild(pill);
                tr.appendChild(tdStatus);

                actBody.appendChild(tr);
            }
            actTable.appendChild(actBody);
            actWrap.appendChild(actTable);
            actSection.appendChild(actWrap);
            card.appendChild(actSection);
        }

        if (progressCard.improvement_focus?.summary) {
            const focus = document.createElement("div");
            focus.className = "ai-progress-chat-focus";
            focus.textContent = `${_t("Focus area")}: ${progressCard.improvement_focus.summary}`;
            card.appendChild(focus);
        }

        textBlock.appendChild(card);
        if (Array.isArray(quickReplies) && quickReplies.length) {
            this._attachQuickReplies(itemEl, quickReplies);
        }
        return true;
    }

    async toggleProgressPanel() {
        if (this.state.showProgressPanel) {
            this.state.showProgressPanel = false;
            await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
            window.dispatchEvent(new Event("resize"));
            this._scrollToLatestMessageOnOpen?.();
            this._focusComposerInput();
            return;
        }
        await this.openProgressPanel(this.state.progressTab || "me");
    }

    async openProgressPanel(tab = "me") {
        const target = tab === "team" && this.state.canViewTeamProgress ? "team" : "me";
        this.state.showRecorderPanel = false;
        this.state.showProgressPanel = true;
        this.state.progressTab = target;
        this._closeFeedbackPopover();
        if (target === "team") {
            await this.loadTeamProgress();
        } else {
            await this.loadStudentProgress();
        }
    }

    async setProgressTab(tab) {
        const target = tab === "team" && this.state.canViewTeamProgress ? "team" : "me";
        this.state.progressTab = target;
        if (target === "team") {
            await this.loadTeamProgress();
        } else {
            await this.loadStudentProgress();
        }
    }

    async loadStudentProgress() {
        const seq = (this._studentProgressSeq = (this._studentProgressSeq || 0) + 1);
        this.state.studentProgressLoading = true;
        this.state.studentProgressError = "";
        try {
            const res = await rpc("/ai_chat/progress/me", {});
            if (this._isUnmounted || seq !== this._studentProgressSeq) return;
            if (res?.error) {
                this.state.studentProgressError = res.error;
                return;
            }
            const normalized = normalizeStudentProgressSummary(res);
            if (!normalized) {
                this.state.studentProgressError = this.translate("Could not load your progress.");
                return;
            }
            this.state.studentProgressData = normalized;
        } catch (err) {
            if (this._isUnmounted || seq !== this._studentProgressSeq) return;
            this.state.studentProgressError =
                err?.message || this.translate("Could not load your progress.");
        } finally {
            if (!this._isUnmounted && seq === this._studentProgressSeq) {
                this.state.studentProgressLoading = false;
            }
        }
    }

    async loadTeamProgress() {
        if (!this.state.canViewTeamProgress) return;
        const seq = (this._teamProgressSeq = (this._teamProgressSeq || 0) + 1);
        this.state.teamProgressLoading = true;
        this.state.teamProgressError = "";
        try {
            const res = await rpc("/ai_chat/progress/team", {
                days: this.state.teamProgressDays || 30,
                role: String(this.state.teamProgressRole || "").trim(),
            });
            if (this._isUnmounted || seq !== this._teamProgressSeq) return;
            if (res?.error) {
                this.state.teamProgressError = res.error;
                return;
            }
            const normalized = normalizeTeamAdoptionDashboard(res);
            if (!normalized) {
                this.state.teamProgressError = this.translate("Could not load team adoption metrics.");
                return;
            }
            this.state.teamProgressData = normalized;
        } catch (err) {
            if (this._isUnmounted || seq !== this._teamProgressSeq) return;
            this.state.teamProgressError =
                err?.message || this.translate("Could not load team adoption metrics.");
        } finally {
            if (!this._isUnmounted && seq === this._teamProgressSeq) {
                this.state.teamProgressLoading = false;
            }
        }
    }

    async onTeamProgressDaysChange(days) {
        this.state.teamProgressDays = Number(days) || 30;
        await this.loadTeamProgress();
    }

    async onTeamProgressRoleChange(role) {
        this.state.teamProgressRole = String(role || "").trim().slice(0, 64);
        await this.loadTeamProgress();
    }

    async onExportTeamProgressCsv() {
        if (!this.state.canViewTeamProgress || this.state.teamProgressExporting) return;
        this.state.teamProgressExporting = true;
        this.state.teamProgressError = "";
        try {
            const resp = await fetch(this.teamProgressExportUrl, {
                method: "GET",
                credentials: "same-origin",
            });
            if (!resp.ok) {
                throw new Error(this.translate("Could not export team adoption report."));
            }
            const blob = await resp.blob();
            if (this._isUnmounted) return;
            const blobUrl = window.URL.createObjectURL(blob);
            const link = document.createElement("a");
            link.href = blobUrl;
            link.download = "odoo-tutor-team-adoption.csv";
            document.body.appendChild(link);
            link.click();
            link.remove();
            window.setTimeout(() => window.URL.revokeObjectURL(blobUrl), 1000);
        } catch (err) {
            if (!this._isUnmounted) {
                const msg = err?.message || this.translate("Could not export team adoption report.");
                this.state.teamProgressError = msg;
                this.notification?.add?.(msg, { type: "warning" });
            }
        } finally {
            if (!this._isUnmounted) {
                this.state.teamProgressExporting = false;
            }
        }
    }

    get teamProgressExportUrl() {
        return buildTeamExportUrl({
            days: this.state.teamProgressDays,
            role: this.state.teamProgressRole,
        });
    }

    getProgressStatusBadgeClass(status) {
        return getProgressStatusBadgeClass(status);
    }

    getProgressStatusLabel(status) {
        switch (String(status || "").trim().toLowerCase()) {
            case "mastered":
                return _t("Mastered");
            case "completed":
                return _t("Completed");
            case "in_progress":
                return _t("In progress");
            case "ready":
                return _t("Ready");
            case "needs_support":
                return _t("Needs support");
            default:
                return _t("Not started");
        }
    }

    async toggleRecorderPanel() {
        if (!this.state.canSeeRecorderToggle) return;

        this.state.showProgressPanel = false;
        this.state.showRecorderPanel = !this.state.showRecorderPanel;
        this._closeFeedbackPopover();

        if (this.state.showRecorderPanel) {
            this._loadRecorderModuleOptions();
            if (this.state.recorderTab === "ai_creator") {
                this._syncAiCreatorModule({ force: true });
            }
            if (this.state.dryRunActive && this.dryRunCurrentStep?.id) {
                this._scrollToRecorderStep(this.dryRunCurrentStep.id);
            }
        } else {
            await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
            window.dispatchEvent(new Event("resize"));
            this._scrollToLatestMessageOnOpen?.();
            this._focusComposerInput();
        }
    }

    async onRecorderStart() {
        if (this.state.dryRunActive) {
            this.onRecorderStopDryRun();
        }
        if (this.state.recorderStatus === "paused") {
            await this.hideSidebar();
            const sid = await this.aiRecorder.resumeRecording();
            this.state.recorderSessionId = sid;
            this.state.recorderStatus = "recording";
            this.state.wsStatus = this.aiWs?.isOpen?.() ? "online" : "offline";
            return;
        }
        const title = (this.state.recorderTitle || "").trim();
        const mod = (this.state.recorderModule || "").trim();
        if (!title || !mod) {
            this.notification.add(
                _t("Enter an exercise title and select an app/module before starting capture."),
                { type: "warning" }
            );
            return;
        }
        this._clearReferenceCaptureTimers();

        const apps = this.menuService?.getApps?.() || [];
        const selectedApp = findAppForModule(apps, mod);
        if (selectedApp && this.menuService?.selectMenu) {
            // Always navigate to the selected app's home view before starting
            // recording so every recorded exercise begins from a consistent screen.
            try {
                await this.menuService.selectMenu(selectedApp);
            } catch {}
        } else if (mod === "base" && this.actionService?.doAction) {
            try {
                await this.actionService.doAction("base.action_general_configuration");
            } catch {}
        }

        await this.hideSidebar();

        const sid = await this.aiRecorder.startRecording({
            exerciseId: this.state.exerciseId || null,
            title,
            module: mod,
            moduleRootXmlid: selectedApp?.xmlid || null,
        });
        this.state.recorderSessionId = sid;
        this.state.recorderStatus = "recording";
        this.state.wsStatus = this.aiWs?.isOpen?.() ? "online" : "offline";
    }

    async onRecorderPause() {
        await this.aiRecorder.pauseRecording();
        this.state.recorderStatus = "paused";
        this.state.recorderInsertCapturing = false;
        if ((this.state.recorderSteps || []).length > 0) {
            this._saveCurrentDraftToRecent();
        }
    }

    async onRecorderFinishCapture() {
        if (this.state.recorderStatus === "recording") {
            await this.aiRecorder.pauseRecording();
            this.state.recorderStatus = "paused";
        }
        if ((this.state.recorderSteps || []).length > 0) {
            this._saveCurrentDraftToRecent();
            // Fire a single batched AI polish pass non-blockingly so Save stays usable.
            this.onRecorderPolishSteps({ trigger: "finish" });
        }
    }

    async onRecorderPolishSteps({ trigger = "button" } = {}) {
        if (this.state.recorderPolishing || this.state.recorderSplittingPath) return;
        const steps = this.state.recorderSteps || [];
        if (!steps.length) {
            if (trigger === "button") {
                this.notification.add(_t("Record at least one step before polishing."), {
                    type: "warning",
                });
            }
            return;
        }

        let draft;
        try {
            draft = buildPolishDraftPayload({
                title: this.state.recorderTitle,
                module: this.state.recorderModule,
                steps,
            });
        } catch (err) {
            if (trigger === "button") {
                this.notification.add(err?.message || _t("Record at least one step before polishing."), {
                    type: "warning",
                });
            }
            return;
        }

        const requestSeq = ++this._polishRequestSeq;
        this._editedDuringPolishStepIds = new Set();
        const prePolishSnapshot = {};
        for (const step of steps) {
            if (step?.id) {
                prePolishSnapshot[step.id] = step.instruction;
            }
        }

        this.state.recorderPolishing = true;
        try {
            const result = await rpc("/ai_chat/recording_drafts/polish", { draft });
            if (requestSeq !== this._polishRequestSeq) {
                return;
            }
            if (result?.error) {
                if ((this.state.recorderSteps || []).length > 20 && !this.state.recorderMissionSplit) {
                    this.state.recorderMissionSplit = this._buildFallbackMissionSplit(
                        this.state.recorderSteps
                    );
                }
                this.notification.add(
                    trigger === "finish"
                        ? _t("Capture finished. AI polish unavailable — kept instant step labels.")
                        : result.error,
                    { type: trigger === "finish" ? "info" : "warning" }
                );
                return;
            }

            const { steps: updatedSteps, changedCount, flaggedCount } = applyPolishedInstructionsToSteps(
                this.state.recorderSteps || [],
                result?.data,
                { skipStepIds: this._editedDuringPolishStepIds }
            );
            this.state.recorderSteps = updatedSteps;
            const splitSuggestion = result?.data?.mission_split_suggestion;
            const shouldConsiderSplit =
                splitSuggestion &&
                (splitSuggestion.recommended !== false ||
                    splitSuggestion.required === true ||
                    updatedSteps.length > 20);
            if (shouldConsiderSplit) {
                const candidateSplit = {
                    recommended: splitSuggestion.recommended !== false,
                    required: splitSuggestion.required === true || updatedSteps.length > 20,
                    reason: splitSuggestion.reason || "",
                    missions: (Array.isArray(splitSuggestion.missions) ? splitSuggestion.missions : []).map(
                        (m, idx) => ({
                            title:
                                m?.title ||
                                `${this.state.recorderTitle || "Mission"} (Part ${idx + 1})`,
                            step_ids: Array.isArray(m?.step_ids) ? [...m.step_ids] : [],
                        })
                    ),
                };
                if (this._validateMissionSplitPartition(candidateSplit, updatedSteps).valid) {
                    this.state.recorderMissionSplit = candidateSplit;
                } else if (updatedSteps.length > 20) {
                    this.state.recorderMissionSplit = this._buildFallbackMissionSplit(updatedSteps);
                } else {
                    this.state.recorderMissionSplit = null;
                }
            } else if (updatedSteps.length > 20) {
                this.state.recorderMissionSplit = this._buildFallbackMissionSplit(updatedSteps);
            } else {
                this.state.recorderMissionSplit = null;
            }
            this.aiRecorder?.syncSessionMeta?.({ steps: this.state.recorderSteps });
            this._syncTrackedRecentDraft();
            if (this.state.dryRunActive) {
                this._emitDryRunState();
            }

            const totalFlagged = this.recorderSuspectCount;
            if (changedCount > 0 && totalFlagged > 0) {
                this.state.recorderPrePolishSnapshot = prePolishSnapshot;
                this.notification.add(
                    _t(
                        "Polished %s step(s) and flagged %s possible extra step(s) for review.",
                        changedCount,
                        totalFlagged
                    ),
                    { type: "info" }
                );
            } else if (changedCount > 0) {
                this.state.recorderPrePolishSnapshot = prePolishSnapshot;
                this.notification.add(
                    _t("Polished %s step instruction(s) with AI.", changedCount),
                    { type: "success" }
                );
            } else if (flaggedCount > 0) {
                this.notification.add(
                    _t("AI flagged %s possible extra step(s) for your review.", flaggedCount),
                    { type: "info" }
                );
            } else if (updatedSteps.length > 20 && !this.state.recorderMissionSplit) {
                this.notification.add(
                    _t("Recording exceeds 200 steps. Remove extra steps before splitting into missions."),
                    { type: "warning" }
                );
            } else if (trigger === "button" && !this.state.recorderMissionSplit) {
                this.notification.add(_t("Step instructions are already clear."), { type: "info" });
            }
        } catch (err) {
            if (requestSeq !== this._polishRequestSeq) {
                return;
            }
            this.notification.add(
                trigger === "finish"
                    ? _t("Capture finished. AI polish unavailable — kept instant step labels.")
                    : err?.message || _t("Could not polish step instructions."),
                { type: trigger === "finish" ? "info" : "warning" }
            );
        } finally {
            if (requestSeq === this._polishRequestSeq) {
                this.state.recorderPolishing = false;
                this._editedDuringPolishStepIds = new Set();
            }
        }
    }

    onRecorderUndoPolish() {
        const snapshot = this.state.recorderPrePolishSnapshot;
        if (!snapshot || typeof snapshot !== "object") return;
        this.state.recorderSteps = (this.state.recorderSteps || []).map((step) => {
            if (!step?.id || !Object.prototype.hasOwnProperty.call(snapshot, step.id)) {
                return step;
            }
            const restoredInstruction = snapshot[step.id];
            const restoredStep = {
                ...step,
                instruction: restoredInstruction,
            };
            delete restoredStep.ai_polished;
            if (restoredStep.target_hint) {
                restoredStep.target_hint = {
                    ...restoredStep.target_hint,
                    actionLabel: restoredInstruction,
                };
            }
            return restoredStep;
        });
        this.state.recorderPrePolishSnapshot = null;
        this.aiRecorder?.syncSessionMeta?.({ steps: this.state.recorderSteps });
        if (this.state.dryRunActive) {
            this._emitDryRunState();
        }
    }

    async onRecorderFinish() {
        const sid = this.state.recorderSessionId;
        this._clearReferenceCaptureTimers();
        this._polishRequestSeq += 1;
        this.state.recorderPolishing = false;
        this.state.recorderPrePolishSnapshot = null;
        this.state.recorderMissionSplit = null;
        this.state.recorderExpandedHintStepIds = [];
        this._editedDuringPolishStepIds = new Set();
        this.onRecorderStopDryRun();
        try {
            await this.aiRecorder.finishRecording();
        } finally {
            this.state.recorderStatus = "idle";
            this.state.recorderSessionId = null;
            this.state.recorderTitle = "";
            this.state.recorderModule = "";
            this.state.recorderSteps = [];
            this.state.selectedRecorderStepIds = [];
            this._lastSelectedRecorderStepId = null;
            this.state.recorderUndoStack = [];
            this.state.recorderInsertAt = null;
            this.state.recorderInsertCapturing = false;
            this.state.recorderRecentInsertedStepId = null;
            this.state.recorderPicked = null;
            this.state.recorderPicking = false;
            this.state.recorderNote = "";
            this.state.recorderStepIndex = 0;
            this.state.recorderFeed = [];
            this.state.selectedRecorderStepIds = [];
            this._lastSelectedRecorderStepId = null;
            this.state.dismissedBlockSuggestionIds = [];
            this._savedStepHashes = new Set();
            this.state.wsStatus = this.aiWs?.isOpen?.() ? "online" : "offline";

            try {
                await this.aiWs.sendEvent({
                    type: "exercise_event",
                    event_name: "recorder_finished",
                    event_data: { recorder_session_id: sid, exercise_id: this.state.exerciseId || null },
                });
            } catch {}
        }
    }

    get recorderOptionalBlockSuggestions() {
        const dismissed = new Set(this.state.dismissedBlockSuggestionIds || []);
        return detectOptionalBlockSuggestions(this.state.recorderSteps || []).filter(
            (suggestion) => !dismissed.has(suggestion.id)
        );
    }

    get recorderSuspectWarnings() {
        return buildActiveSuspectWarnings(this.state.recorderSteps || []);
    }

    get recorderSuspectCount() {
        return Object.keys(this.recorderSuspectWarnings).length;
    }

    get dryRunCurrentStep() {
        const steps = this.state.recorderSteps || [];
        const idx = this.state.dryRunStepIndex || 0;
        return idx >= 0 && idx < steps.length ? steps[idx] : null;
    }

    hasRecorderStepHint(step) {
        return typeof step?.hint === "string" && step.hint.trim().length > 0;
    }

    isRecorderHintExpanded(stepId) {
        return (this.state.recorderExpandedHintStepIds || []).includes(stepId);
    }

    onRecorderToggleStepHint(stepId) {
        if (!stepId) return;
        const current = this.state.recorderExpandedHintStepIds || [];
        if (current.includes(stepId)) {
            this.state.recorderExpandedHintStepIds = current.filter((id) => id !== stepId);
        } else {
            this.state.recorderExpandedHintStepIds = [...current, stepId];
        }
    }

    onRecorderUpdateStepHint(stepId, value) {
        const cleanVal = String(value ?? "").slice(0, 500);
        if (stepId && !this.isRecorderHintExpanded(stepId)) {
            this.state.recorderExpandedHintStepIds = [
                ...(this.state.recorderExpandedHintStepIds || []),
                stepId,
            ];
        }
        this.state.recorderSteps = (this.state.recorderSteps || []).map((step) => {
            if (step.id !== stepId) return step;
            return { ...step, hint: cleanVal };
        });
        this.aiRecorder?.syncSessionMeta?.({ steps: this.state.recorderSteps });
        if (this.state.dryRunActive) {
            this._emitDryRunState();
        }
    }

    onRecorderUpdateStepInstruction(stepId, value) {
        if (this.state.recorderPolishing && stepId) {
            this._editedDuringPolishStepIds?.add(stepId);
        }
        this.state.recorderSteps = (this.state.recorderSteps || []).map((step) => {
            if (step.id !== stepId) return step;
            const nextStep = { ...step, instruction: value };
            delete nextStep.ai_polished;
            return nextStep;
        });
        this.aiRecorder?.syncSessionMeta?.({ steps: this.state.recorderSteps });
        if (this.state.dryRunActive) {
            this._emitDryRunState();
        }
    }

    onRecorderRemoveStep(stepId) {
        this.onRecorderRemoveStepIds([stepId]);
    }

    onRecorderRemoveStepIds(stepIds = [], { fromActivePrompt = false } = {}) {
        const idSet = new Set((Array.isArray(stepIds) ? stepIds : []).filter(Boolean));
        if (!idSet.size) return;

        const prevSteps = this.state.recorderSteps || [];
        const deletedEntries = captureDeletedStepEntries(prevSteps, Array.from(idSet));
        if (deletedEntries.length) {
            this.state.recorderUndoStack = [
                ...(this.state.recorderUndoStack || []).slice(-19),
                {
                    entries: deletedEntries,
                    count: deletedEntries.length,
                },
            ];
        }

        const reconciled = reconcileDryRunAfterStepRemoval(
            prevSteps,
            Array.from(idSet),
            this.state.dryRunActive
                ? {
                      active: true,
                      paused: this.state.dryRunPaused,
                      stepIndex: this.state.dryRunStepIndex,
                      editStepId: this.state.dryRunEditStepId,
                      skippedPromptStepId: this.state.dryRunSkippedPromptStepId,
                      skippedPromptStepNumber: this.state.dryRunSkippedPromptStepNumber,
                  }
                : null,
            { fromActivePrompt }
        );

        this.state.recorderSteps = reconciled.steps;
        this.state.recorderMissionSplit = null;
        if (Number.isInteger(this.state.recorderInsertAt)) {
            this.state.recorderInsertAt = Math.min(
                reconciled.steps.length,
                Math.max(0, this.state.recorderInsertAt)
            );
        }
        this.state.selectedRecorderStepIds = (this.state.selectedRecorderStepIds || []).filter(
            (id) => !idSet.has(id)
        );
        this.state.recorderExpandedHintStepIds = (
            this.state.recorderExpandedHintStepIds || []
        ).filter((id) => !idSet.has(id));
        this.aiRecorder?.syncSessionMeta?.({ steps: this.state.recorderSteps });

        if (!this.state.dryRunActive) {
            return;
        }

        hideTargetHintOverlay();

        if (!reconciled.dryRun) {
            this.onRecorderStopDryRun();
            if (reconciled.completed && reconciled.steps.length > 0) {
                this.notification.add(
                    _t("Step removed — Dry-Run completed! All remaining steps verified."),
                    { type: "success" }
                );
            } else if (reconciled.completed) {
                this.notification.add(_t("All steps removed. Dry-Run stopped."), {
                    type: "info",
                });
            }
            return;
        }

        this.state.dryRunStepIndex = reconciled.dryRun.stepIndex;
        this.state.dryRunEditStepId = reconciled.dryRun.editStepId;
        this.state.dryRunSkippedPromptStepId = reconciled.dryRun.skippedPromptStepId;
        this.state.dryRunSkippedPromptStepNumber = reconciled.dryRun.skippedPromptStepNumber;
        if (!this.state.dryRunPaused) {
            this._attachDryRunListeners();
        }
        this._emitDryRunState();
        if (fromActivePrompt) {
            this.notification.add(_t("Step removed. Continuing Dry-Run."), { type: "info" });
        }
    }

    onRecorderKeepSuspectStep(stepId) {
        const warning = this.recorderSuspectWarnings[stepId];
        if (!warning?.signature) return;
        this.state.recorderSteps = dismissStepSuspectWarning(
            this.state.recorderSteps || [],
            stepId,
            warning.signature
        );
        this.aiRecorder?.syncSessionMeta?.({ steps: this.state.recorderSteps });
    }

    get recorderLastUndoItem() {
        const stack = this.state.recorderUndoStack || [];
        return stack.length ? stack[stack.length - 1] : null;
    }

    get recorderInsertPreviousStep() {
        if (!Number.isInteger(this.state.recorderInsertAt) || this.state.recorderInsertAt <= 0) {
            return null;
        }
        const steps = this.state.recorderSteps || [];
        return steps[this.state.recorderInsertAt - 1] || null;
    }

    _flashInsertedStep(stepId) {
        if (!stepId) return;
        this.state.recorderRecentInsertedStepId = stepId;
        if (this._insertedStepFlashTimer) {
            clearTimeout(this._insertedStepFlashTimer);
        }
        this._insertedStepFlashTimer = setTimeout(() => {
            if (this.state.recorderRecentInsertedStepId === stepId) {
                this.state.recorderRecentInsertedStepId = null;
            }
            this._insertedStepFlashTimer = null;
        }, 2800);
    }

    _reconcileDryRunForInsertion(insertIndex, insertedCount) {
        if (!this.state.dryRunActive || insertedCount <= 0) return;
        const nextDryRun = reconcileDryRunAfterStepInsertion(
            {
                active: true,
                paused: this.state.dryRunPaused,
                stepIndex: this.state.dryRunStepIndex,
                editStepId: this.state.dryRunEditStepId,
                skippedPromptStepId: this.state.dryRunSkippedPromptStepId,
                skippedPromptStepNumber: this.state.dryRunSkippedPromptStepNumber,
            },
            insertIndex,
            insertedCount,
            (this.state.recorderSteps || []).length
        );
        if (nextDryRun) {
            this.state.dryRunStepIndex = nextDryRun.stepIndex;
            this.state.dryRunSkippedPromptStepNumber = nextDryRun.skippedPromptStepNumber;
            this._emitDryRunState();
        }
    }

    onRecorderUndoDelete() {
        const stack = (this.state.recorderUndoStack || []).slice();
        if (!stack.length) return;
        const last = stack.pop();
        this.state.recorderUndoStack = stack;

        const restored = restoreDeletedStepEntries(this.state.recorderSteps || [], last.entries);
        if (!restored.restoredCount) return;

        this.state.recorderSteps = restored.steps;
        this.state.recorderMissionSplit = null;
        this.aiRecorder?.syncSessionMeta?.({ steps: this.state.recorderSteps });

        const firstEntryIndex = Math.min(
            ...last.entries.map((e) => Math.max(0, Number(e.index) || 0))
        );
        this._reconcileDryRunForInsertion(firstEntryIndex, restored.restoredCount);
        if (restored.restoredIds[0]) {
            this._flashInsertedStep(restored.restoredIds[0]);
            this._scrollToRecorderStep?.(restored.restoredIds[0]);
        }
        this.notification.add(
            restored.restoredCount === 1
                ? _t("Restored deleted step.")
                : _t("Restored %s deleted steps.", restored.restoredCount),
            { type: "success" }
        );
    }

    onRecorderDismissUndo() {
        this.state.recorderUndoStack = [];
    }

    onRecorderMoveStep(stepId, delta) {
        const moved = moveStepByOffset(this.state.recorderSteps || [], stepId, delta);
        if (!moved.moved) return;

        this.state.recorderSteps = moved.steps;
        this.state.recorderMissionSplit = null;
        this.aiRecorder?.syncSessionMeta?.({ steps: this.state.recorderSteps });

        if (this.state.dryRunActive) {
            const nextDryRun = reconcileDryRunAfterStepMove(
                { active: true, stepIndex: this.state.dryRunStepIndex },
                moved.fromIndex,
                moved.toIndex
            );
            if (nextDryRun) {
                this.state.dryRunStepIndex = nextDryRun.stepIndex;
                this._emitDryRunState();
            }
        }
    }

    onRecorderDragStart(stepId, ev) {
        if (!stepId) return;
        this.state.recorderDragStepId = stepId;
        this.state.recorderDragOverStepId = null;
        this.state.recorderDragOverPosition = null;
        if (ev?.dataTransfer) {
            ev.dataTransfer.effectAllowed = "move";
            try {
                ev.dataTransfer.setData("text/plain", stepId);
            } catch {}
            const cardEl = ev.currentTarget?.closest?.(".o_ai_rec_feed_item");
            if (cardEl && ev.dataTransfer.setDragImage) {
                try {
                    ev.dataTransfer.setDragImage(cardEl, 18, 18);
                } catch {}
            }
        }
    }

    onRecorderDragOver(stepId, ev) {
        const dragId = this.state.recorderDragStepId;
        if (!dragId || !stepId || dragId === stepId) return;
        ev.preventDefault();
        if (ev.dataTransfer) {
            ev.dataTransfer.dropEffect = "move";
        }
        const rect = ev.currentTarget?.getBoundingClientRect?.();
        const pos = rect && ev.clientY > rect.top + rect.height / 2 ? "after" : "before";
        if (this.state.recorderDragOverStepId !== stepId || this.state.recorderDragOverPosition !== pos) {
            this.state.recorderDragOverStepId = stepId;
            this.state.recorderDragOverPosition = pos;
        }
    }

    onRecorderDrop(targetStepId, ev) {
        ev.preventDefault();
        const draggedId =
            this.state.recorderDragStepId || ev?.dataTransfer?.getData?.("text/plain") || null;
        const pos = this.state.recorderDragOverPosition || "before";
        this.onRecorderDragEnd();
        if (!draggedId || !targetStepId || draggedId === targetStepId) return;

        const steps = this.state.recorderSteps || [];
        const fromIdx = steps.findIndex((s) => s?.id === draggedId);
        const targetIdx = steps.findIndex((s) => s?.id === targetStepId);
        if (fromIdx < 0 || targetIdx < 0) return;

        let desiredIdx = pos === "after" ? targetIdx + 1 : targetIdx;
        if (fromIdx < desiredIdx) {
            desiredIdx -= 1;
        }
        const moved = moveStepToIndex(steps, draggedId, desiredIdx);
        if (!moved.moved) return;

        this.state.recorderSteps = moved.steps;
        this.state.recorderMissionSplit = null;
        this.aiRecorder?.syncSessionMeta?.({ steps: this.state.recorderSteps });

        if (this.state.dryRunActive) {
            const nextDryRun = reconcileDryRunAfterStepMove(
                { active: true, stepIndex: this.state.dryRunStepIndex },
                moved.fromIndex,
                moved.toIndex
            );
            if (nextDryRun) {
                this.state.dryRunStepIndex = nextDryRun.stepIndex;
                this._emitDryRunState();
            }
        }
    }

    onRecorderDragEnd() {
        this.state.recorderDragStepId = null;
        this.state.recorderDragOverStepId = null;
        this.state.recorderDragOverPosition = null;
    }

    async onRecorderOpenInsertSlot(index) {
        if (this.state.recorderStatus === "idle") return;
        const steps = this.state.recorderSteps || [];
        const clamped = Math.max(0, Math.min(steps.length, Math.floor(Number(index) || 0)));
        if (this.state.recorderInsertAt === clamped && !this.state.recorderInsertCapturing) {
            await this.onRecorderCancelInsert();
            return;
        }
        if (this.state.recorderStatus === "recording") {
            await this.aiRecorder.pauseRecording();
            this.state.recorderStatus = "paused";
        }
        this.state.recorderInsertCapturing = false;
        this.state.recorderInsertAt = clamped;
    }

    async onRecorderCancelInsert() {
        if (this.state.recorderInsertCapturing) {
            await this.aiRecorder?.cancelInsertCapture?.();
            this.state.recorderStatus = "paused";
        }
        this.state.recorderInsertCapturing = false;
        this.state.recorderInsertAt = null;
    }

    onRecorderToggleInsertMulti() {
        this.state.recorderInsertMulti = !this.state.recorderInsertMulti;
    }

    async onRecorderStartLiveInsert() {
        if (!Number.isInteger(this.state.recorderInsertAt)) return;
        if (this.state.dryRunActive) {
            this.onRecorderStopDryRun();
        }
        const targetIndex = this.state.recorderInsertAt;
        this.state.recorderInsertCapturing = true;
        await this.hideSidebar();
        const res = await this.aiRecorder.startInsertCapture({
            index: targetIndex,
            autoStop: !this.state.recorderInsertMulti,
        });
        this.state.recorderSessionId = res.sessionId;
        this.state.recorderStatus = "recording";
        this.state.wsStatus = this.aiWs?.isOpen?.() ? "online" : "offline";
    }

    async onRecorderPickInsertStep() {
        if (!Number.isInteger(this.state.recorderInsertAt) || this.state.recorderPicking) return;
        const targetIndex = this.state.recorderInsertAt;
        this.state.recorderPicking = true;
        await this.hideSidebar();
        document.body.classList.add("o_ai_pick_mode");

        try {
            const picked = await this.aiRecorder.pickTarget({ timeoutMs: 30000 });
            if (!picked) return;

            const stepId =
                picked.draft_step?.id ||
                crypto?.randomUUID?.() ||
                `${Date.now()}_${Math.random().toString(16).slice(2, 8)}`;
            const newStep = picked.draft_step
                ? { ...picked.draft_step, id: stepId }
                : {
                      id: stepId,
                      instruction: buildPickedStepInstruction(picked),
                      is_optional: false,
                      optional_group: null,
                      target: {
                          action: "click",
                          model: this.state.currentContext?.model || null,
                          field: picked?.name || null,
                          target_key: picked?.target_key || null,
                      },
                      ...(picked.nav ? { nav: picked.nav } : {}),
                  };

            const res = insertStepsAt(this.state.recorderSteps || [], [newStep], targetIndex);
            if (res.insertedCount > 0) {
                this.state.recorderSteps = res.steps;
                this.state.recorderStepIndex = Math.max(
                    this.state.recorderStepIndex || 0,
                    this.state.recorderSteps.length
                );
                this.aiRecorder?.syncSessionMeta?.({
                    steps: this.state.recorderSteps,
                    stepIndex: this.state.recorderStepIndex,
                });
                this._reconcileDryRunForInsertion(res.insertedIndex, res.insertedCount);
                this._flashInsertedStep(newStep.id);

                const afterStepId =
                    res.insertedIndex > 0 ? this.state.recorderSteps[res.insertedIndex - 1]?.id || null : null;
                this.aiWs
                    ?.sendEvent?.({
                        type: "exercise_step",
                        event_name: "step_saved",
                        event_data: {
                            recorder_session_id: this.state.recorderSessionId,
                            step_id: newStep.id,
                            step_index: res.insertedIndex + 1,
                            insert_index: res.insertedIndex,
                            after_step_id: afterStepId,
                            timestamp: new Date().toISOString(),
                            instruction: newStep.instruction || "",
                            target: newStep.target?.target_key || picked?.target_key || null,
                            target_meta: picked,
                            context: this.state.currentContext || null,
                        },
                    })
                    .catch(() => {});

                if (this.state.recorderInsertMulti) {
                    this.state.recorderInsertAt = Math.min(
                        this.state.recorderSteps.length,
                        res.insertedIndex + 1
                    );
                } else {
                    this.state.recorderInsertAt = null;
                }
                this.notification.add(
                    _t("Inserted step #%s.", res.insertedIndex + 1),
                    { type: "success" }
                );
            }
        } catch (e) {
            console.warn("[ai_recorder] insert pick failed:", e);
        } finally {
            document.body.classList.remove("o_ai_pick_mode");
            await this.showSidebar();
            this.state.recorderPicking = false;
        }
    }

    async onRecorderGoToPreviousStepScreen() {
        const prevStep = this.recorderInsertPreviousStep;
        if (!prevStep) return;
        await this.onRecorderLocateStep(prevStep);
    }

    isRecorderStepSelected(stepId) {
        return (this.state.selectedRecorderStepIds || []).includes(stepId);
    }

    onRecorderToggleStepSelected(stepId, ev = null) {
        if (!stepId) return;
        const steps = this.state.recorderSteps || [];
        const current = new Set(this.state.selectedRecorderStepIds || []);
        const isChecked = current.has(stepId);

        if (ev?.shiftKey && this._lastSelectedRecorderStepId) {
            const idxA = steps.findIndex((s) => s?.id === this._lastSelectedRecorderStepId);
            const idxB = steps.findIndex((s) => s?.id === stepId);
            if (idxA >= 0 && idxB >= 0) {
                const start = Math.min(idxA, idxB);
                const end = Math.max(idxA, idxB);
                for (let i = start; i <= end; i += 1) {
                    if (steps[i]?.id) {
                        if (isChecked) current.delete(steps[i].id);
                        else current.add(steps[i].id);
                    }
                }
                this.state.selectedRecorderStepIds = Array.from(current);
                this._lastSelectedRecorderStepId = stepId;
                return;
            }
        }

        if (isChecked) {
            current.delete(stepId);
        } else {
            current.add(stepId);
        }
        this.state.selectedRecorderStepIds = Array.from(current);
        this._lastSelectedRecorderStepId = stepId;
    }

    onRecorderSelectAllSteps() {
        const allIds = (this.state.recorderSteps || []).map((s) => s?.id).filter(Boolean);
        const current = this.state.selectedRecorderStepIds || [];
        if (current.length === allIds.length) {
            this.state.selectedRecorderStepIds = [];
        } else {
            this.state.selectedRecorderStepIds = allIds;
        }
    }

    onRecorderClearSelectedSteps() {
        this.state.selectedRecorderStepIds = [];
        this._lastSelectedRecorderStepId = null;
    }

    onRecorderBatchSetOptional(makeOptional) {
        const selectedIds = this.state.selectedRecorderStepIds || [];
        if (!selectedIds.length) return;
        const idSet = new Set(selectedIds);
        this.state.recorderSteps = recomputeOptionalGroups(
            (this.state.recorderSteps || []).map((step) =>
                idSet.has(step.id)
                    ? {
                          ...step,
                          is_optional: !!makeOptional,
                          suggested_optional: makeOptional ? false : step.suggested_optional,
                      }
                    : step
            )
        );
        this.aiRecorder?.syncSessionMeta?.({ steps: this.state.recorderSteps });
        this.state.selectedRecorderStepIds = [];
        this._lastSelectedRecorderStepId = null;
        if (this.state.dryRunActive) {
            this._emitDryRunState();
        }
        this.notification.add(
            makeOptional
                ? _t("Marked %s step(s) as optional.", idSet.size)
                : _t("Marked %s step(s) as required.", idSet.size),
            { type: "success" }
        );
    }

    onRecorderBatchDeleteSelected() {
        const selectedIds = (this.state.selectedRecorderStepIds || []).slice();
        if (!selectedIds.length) return;
        this.onRecorderRemoveStepIds(selectedIds);
        this.state.selectedRecorderStepIds = [];
        this._lastSelectedRecorderStepId = null;
    }

    _scrollToRecorderStep(stepId, { focusInput = false } = {}) {
        if (!stepId) return;
        requestAnimationFrame(() => {
            requestAnimationFrame(() => {
                const root = this.containerRef?.el || document;
                const safeId = window.CSS?.escape ? CSS.escape(stepId) : stepId;
                const card = root.querySelector(`[data-recorder-step-id="${safeId}"]`);
                if (!card) return;
                try {
                    card.scrollIntoView({ behavior: "smooth", block: "center" });
                } catch {}
                if (focusInput) {
                    const input = card.querySelector(".o_ai_rec_step_input");
                    if (input) {
                        input.focus();
                        try {
                            input.select();
                        } catch {}
                    }
                }
            });
        });
    }

    onRecorderToggleStepOptional(stepId) {
        this.state.recorderSteps = recomputeOptionalGroups(
            (this.state.recorderSteps || []).map((step) => {
                if (step.id !== stepId) return step;
                const nextOptional = !step.is_optional;
                return {
                    ...step,
                    is_optional: nextOptional,
                    suggested_optional: nextOptional ? false : step.suggested_optional,
                };
            })
        );
        this.aiRecorder?.syncSessionMeta?.({ steps: this.state.recorderSteps });
        if (this.state.dryRunActive) {
            this._emitDryRunState();
        }
    }

    onRecorderAcceptStepOptionalSuggestion(stepId) {
        this.state.recorderSteps = recomputeOptionalGroups(
            (this.state.recorderSteps || []).map((step) =>
                step.id === stepId
                    ? { ...step, is_optional: true, suggested_optional: false }
                    : step
            )
        );
        this.aiRecorder?.syncSessionMeta?.({ steps: this.state.recorderSteps });
        if (this.state.dryRunActive) {
            this._emitDryRunState();
        }
    }

    onRecorderDismissStepOptionalSuggestion(stepId) {
        this.state.recorderSteps = (this.state.recorderSteps || []).map((step) =>
            step.id === stepId
                ? { ...step, optional_suggestion_dismissed: true }
                : step
        );
        this.aiRecorder?.syncSessionMeta?.({ steps: this.state.recorderSteps });
    }

    onRecorderAcceptBlockSuggestion(suggestion) {
        if (!suggestion?.stepIds?.length) return;
        const idSet = new Set(suggestion.stepIds);
        this.state.recorderSteps = recomputeOptionalGroups(
            (this.state.recorderSteps || []).map((step) =>
                idSet.has(step.id)
                    ? { ...step, is_optional: true, suggested_optional: false }
                    : step
            )
        );
        this.aiRecorder?.syncSessionMeta?.({ steps: this.state.recorderSteps });
        if (this.state.dryRunActive) {
            this._emitDryRunState();
        }
        this.notification.add(
            _t("Marked steps %s–%s as an optional block.", suggestion.startIndex + 1, suggestion.endIndex + 1),
            { type: "success" }
        );
    }

    onRecorderDismissBlockSuggestion(suggestionId) {
        if (!suggestionId) return;
        const current = this.state.dismissedBlockSuggestionIds || [];
        if (!current.includes(suggestionId)) {
            this.state.dismissedBlockSuggestionIds = [...current, suggestionId];
        }
    }

    _getDryRunPersistState() {
        if (!this.state.dryRunActive) return null;
        return {
            active: true,
            paused: !!this.state.dryRunPaused,
            stepIndex: Math.max(0, Math.floor(Number(this.state.dryRunStepIndex) || 0)),
            editStepId: this.state.dryRunEditStepId || null,
            skippedPromptStepId: this.state.dryRunSkippedPromptStepId || null,
            skippedPromptStepNumber: this.state.dryRunSkippedPromptStepNumber || null,
        };
    }

    _computeDryRunAlreadySatisfied() {
        if (!this.state.dryRunActive) return null;
        return checkDryRunToggleAlreadySatisfied(
            this.state.recorderSteps || [],
            this.state.dryRunStepIndex || 0,
            {
                resolveElement: resolveTargetElement,
                root: document,
            }
        );
    }

    _refreshDryRunAlreadySatisfied() {
        if (!this.state.dryRunActive) {
            this.state.dryRunAlreadySatisfied = null;
            return;
        }
        const next = this._computeDryRunAlreadySatisfied();
        const prev = this.state.dryRunAlreadySatisfied;
        const changed =
            (prev?.stepId || null) !== (next?.stepId || null) ||
            (prev?.satisfied || false) !== (next?.satisfied || false) ||
            (prev?.skipSaveStep || false) !== (next?.skipSaveStep || false) ||
            (prev?.expectedChecked ?? null) !== (next?.expectedChecked ?? null);
        if (changed) {
            this.state.dryRunAlreadySatisfied = next;
            this._emitDryRunState({ persist: false, skipSatisfiedRecalc: true });
        }
    }

    _emitDryRunState({ persist = true, skipSatisfiedRecalc = false } = {}) {
        const steps = this.state.recorderSteps || [];
        const stepIndex = this.state.dryRunStepIndex || 0;
        const step = this.state.dryRunActive && stepIndex < steps.length ? steps[stepIndex] : null;
        const blockRange = step ? getOptionalBlockRange(steps, stepIndex) : null;
        if (!skipSatisfiedRecalc) {
            this.state.dryRunAlreadySatisfied = this._computeDryRunAlreadySatisfied();
        }
        const detail = {
            active: !!this.state.dryRunActive,
            paused: !!this.state.dryRunPaused,
            stepIndex,
            totalSteps: steps.length,
            step: step ? { ...step } : null,
            blockRange,
            alreadySatisfied: this.state.dryRunAlreadySatisfied
                ? { ...this.state.dryRunAlreadySatisfied }
                : null,
            skippedPromptStepId: this.state.dryRunSkippedPromptStepId || null,
            skippedPromptStepNumber: this.state.dryRunSkippedPromptStepNumber || null,
        };
        window[DRY_RUN_STATE_KEY] = detail.active ? detail : null;
        if (persist) {
            this.aiRecorder?.syncSessionMeta?.({ dryRun: this._getDryRunPersistState() });
        }
        window.dispatchEvent(new CustomEvent(DRY_RUN_UPDATE_EVENT, { detail }));
    }

    _attachDryRunListeners() {
        this._detachDryRunListeners();
        this._onDryRunDomClick = (e) => this._handleDryRunDomEvent("click", e);
        this._onDryRunDomChange = (e) => {
            const el = e?.target;
            if (!el || el.type === "checkbox") return;
            const tag = (el.tagName || "").toUpperCase();
            if (!["INPUT", "TEXTAREA", "SELECT"].includes(tag)) return;
            this._handleDryRunDomEvent("change", e);
        };
        document.addEventListener("click", this._onDryRunDomClick, true);
        document.addEventListener("change", this._onDryRunDomChange, true);
        this._dryRunSatisfiedTimer = setInterval(() => {
            this._refreshDryRunAlreadySatisfied();
        }, 500);
    }

    _detachDryRunListeners() {
        if (this._onDryRunDomClick) {
            document.removeEventListener("click", this._onDryRunDomClick, true);
            this._onDryRunDomClick = null;
        }
        if (this._onDryRunDomChange) {
            document.removeEventListener("change", this._onDryRunDomChange, true);
            this._onDryRunDomChange = null;
        }
        if (this._dryRunSatisfiedTimer) {
            clearInterval(this._dryRunSatisfiedTimer);
            this._dryRunSatisfiedTimer = null;
        }
    }

    _handleDryRunDomEvent(domEventType, e) {
        if (!this.state.dryRunActive || this.state.dryRunPaused) return;
        if (isRecorderUiElement(e?.target)) return;

        const normalized = normalizeDomEvent({
            domEventType,
            originalEvent: e,
            contextService: this.contextService,
        });
        const steps = this.state.recorderSteps || [];
        const match = matchDryRunStepIndex(steps, this.state.dryRunStepIndex, normalized);
        if (!match) return;

        hideTargetHintOverlay();
        this.state.dryRunSkippedPromptStepId = null;
        this.state.dryRunSkippedPromptStepNumber = null;

        if (match.skippedOptionalCount > 0) {
            this.notification.add(
                _t("Skipped %s optional step(s).", match.skippedOptionalCount),
                { type: "info" }
            );
        }

        const completedStep = steps[match.matchedIndex ?? this.state.dryRunStepIndex] || null;
        if (
            completedStep &&
            (completedStep.visual_checkpoint ||
                completedStep.reference_screenshot ||
                isBusinessMilestoneTarget(completedStep, {
                    isLastStep: match.nextIndex >= steps.length,
                }))
        ) {
            this._scheduleDryRunVisualCheck(completedStep);
        }

        if (match.nextIndex >= steps.length) {
            this.onRecorderStopDryRun({ preservePendingCheck: true });
            this.notification.add(_t("Dry-Run completed! All steps verified."), { type: "success" });
            return;
        }

        this.state.dryRunStepIndex = match.nextIndex;
        this._emitDryRunState();
    }

    async onRecorderStartDryRun() {
        const steps = this.state.recorderSteps || [];
        if (!steps.length) {
            this.notification.add(_t("Record at least one step before testing."), { type: "warning" });
            return;
        }
        if (this._dryRunStarting) return;
        this._dryRunStarting = true;
        try {
            this._clearDryRunVisualTimers();
            if (this.state.recorderStatus === "recording") {
                await this.onRecorderPause();
                if (this._isUnmounted) return;
            }
            // Clear any orphaned modal left open by prior exploration or editing.
            await dismissOpenOdooModals();
            if (this._isUnmounted) return;
            // Auto-navigate to the exercise's starting app/module when the current app/model
            // doesn't match Step 1 (works for both model-first and menu-first exercises).
            const firstStep = steps[0] || null;
            const expectedFirstModel = String(firstStep?.target?.model || "").trim().toLowerCase();
            const liveCtx = this.contextService?.getContext?.() || this.state.currentContext || {};
            const currentModel = String(liveCtx.model || "").trim().toLowerCase();
            const startModule = inferStartingModuleForDryRun(this.state.recorderModule, firstStep);
            if (startModule && startModule !== "general" && this.menuService?.selectMenu) {
                const startApp = findAppForModule(this.menuService?.getApps?.() || [], startModule);
                const currentApp = this.menuService?.getCurrentApp?.() || null;
                const wrongApp = Boolean(startApp?.id && currentApp?.id && currentApp.id !== startApp.id);
                const wrongModel = Boolean(expectedFirstModel && currentModel !== expectedFirstModel);
                if (startApp?.id && (wrongApp || wrongModel)) {
                    try {
                        await this.menuService.selectMenu(startApp.id);
                        await new Promise((r) => globalThis.setTimeout(r, 750));
                        if (this._isUnmounted) return;
                    } catch (e) {
                        console.warn("[AiSidebar] Dry-Run starting module navigation failed:", e);
                    }
                }
            }
            if (this._isUnmounted) return;
            this.state.dryRunActive = true;
            this.state.dryRunPaused = false;
            this.state.dryRunStepIndex = 0;
            this.state.dryRunEditStepId = null;
            this.state.dryRunSkippedPromptStepId = null;
            this.state.dryRunSkippedPromptStepNumber = null;
            this._attachDryRunListeners();
            await this.hideSidebar();
            if (this._isUnmounted) return;
            this._emitDryRunState();
        } finally {
            this._dryRunStarting = false;
        }
    }

    async onRecorderResumeDryRun() {
        if (!this.state.dryRunActive) return;
        this.state.dryRunPaused = false;
        this.state.dryRunEditStepId = null;
        this._attachDryRunListeners();
        await this.hideSidebar();
        this._emitDryRunState();
    }

    onRecorderStopDryRun({ preservePendingCheck = false } = {}) {
        this._detachDryRunListeners();
        hideTargetHintOverlay();
        if (!preservePendingCheck) {
            this._clearDryRunVisualTimers();
        }
        const wasActive = this.state.dryRunActive;
        this.state.dryRunActive = false;
        this.state.dryRunPaused = false;
        this.state.dryRunStepIndex = 0;
        this.state.dryRunEditStepId = null;
        this.state.dryRunSkippedPromptStepId = null;
        this.state.dryRunSkippedPromptStepNumber = null;
        this.state.dryRunAlreadySatisfied = null;
        if (wasActive) {
            this._emitDryRunState();
        }
    }

    _clearReferenceCaptureTimers() {
        this._recorderSessionGen += 1;
        for (const timer of this._referenceCaptureTimers || []) {
            clearTimeout(timer);
        }
        this._referenceCaptureTimers?.clear?.();
    }

    _clearDryRunVisualTimers() {
        this._dryRunRunGen += 1;
        for (const timer of this._dryRunVisualTimers || []) {
            clearTimeout(timer);
        }
        this._dryRunVisualTimers?.clear?.();
    }

    _captureReferenceScreenshotForStep(stepId) {
        if (!stepId) return;
        const captureGen = this._recorderSessionGen;
        const timer = setTimeout(async () => {
            this._referenceCaptureTimers.delete(timer);
            if (this._isUnmounted || captureGen !== this._recorderSessionGen) return;
            try {
                const dataUri = await captureOdooActionScreenshot();
                if (!dataUri || this._isUnmounted || captureGen !== this._recorderSessionGen) {
                    return;
                }
                const current = this.state.recorderSteps || [];
                if (!current.some((s) => s?.id === stepId)) return;
                const updated = current.map((s) =>
                    s?.id === stepId
                        ? { ...s, visual_checkpoint: true, reference_screenshot: dataUri }
                        : s
                );
                this.state.recorderSteps = updated;
                this.aiRecorder?.syncSessionMeta?.({ steps: updated });
            } catch {
                // Non-blocking reference screenshot capture.
            }
        }, 650);
        this._referenceCaptureTimers.add(timer);
    }

    _scheduleDryRunVisualCheck(step) {
        if (!step) return;
        const runGen = this._dryRunRunGen;
        const timer = setTimeout(async () => {
            this._dryRunVisualTimers.delete(timer);
            if (this._isUnmounted || runGen !== this._dryRunRunGen) return;
            try {
                const actualScreenshot = await captureOdooActionScreenshot();
                if (!actualScreenshot || this._isUnmounted || runGen !== this._dryRunRunGen) {
                    return;
                }
                const lang = this.aiWs?.userLang || detectOdooUserLang() || "en";
                const res = await rpc("/ai_chat/recording_drafts/visual_check", {
                    actual_screenshot: actualScreenshot,
                    reference_screenshot: step.reference_screenshot || null,
                    instruction: step.instruction || "",
                    visual_criteria: step.visual_criteria || null,
                    goal: this.state.recorderTitle || "",
                    model: step.target?.model || null,
                    lang,
                });
                if (this._isUnmounted || runGen !== this._dryRunRunGen) return;
                if (!res || res.error || res.ok === false) return;
                const payload = res.data && typeof res.data === "object" ? res.data : res;
                if (!payload || payload.degraded) return;
                if (payload.verdict === "pass") {
                    this.notification.add(
                        payload.reason
                            ? `${_t("Visual check OK")}: ${payload.reason}`
                            : _t("Visual check OK"),
                        { type: "success" }
                    );
                } else if (payload.verdict === "fail") {
                    this.notification.add(
                        payload.reason
                            ? `${_t("Visual check needs review")}: ${payload.reason}`
                            : _t("Visual check needs review"),
                        { type: "warning" }
                    );
                }
            } catch {
                // Degrade silently if visual check endpoint is unavailable.
            }
        }, 700);
        this._dryRunVisualTimers.add(timer);
    }

    async _triggerStudentVisualFallback(stepKey) {
        if (!this.state.processActive || !this.aiWs?.isOpen?.() || !this.aiWs?.sendVisualFallbackCheck) {
            this._visualFallbackTracker?.rollbackCooldown?.();
            return;
        }
        const gen = this._studentFallbackGen;
        this._visualFallbackTracker.setInFlight(true);
        let sent = false;
        try {
            const actualScreenshot = await captureOdooActionScreenshot();
            if (
                !actualScreenshot ||
                this._isUnmounted ||
                !this.state.processActive ||
                gen !== this._studentFallbackGen ||
                this._reinforceStepKey !== stepKey
            ) {
                return;
            }
            const lang = this.aiWs?.userLang || detectOdooUserLang() || "en";
            sent = Boolean(
                this.aiWs.sendVisualFallbackCheck({
                    actual_screenshot: actualScreenshot,
                    step_key: stepKey,
                    lang,
                })
            );
        } catch {
            // Silent degradation on capture failure.
        } finally {
            if (gen === this._studentFallbackGen) {
                this._visualFallbackTracker.setInFlight(false);
                if (!sent) {
                    this._visualFallbackTracker?.rollbackCooldown?.();
                }
            }
        }
    }

    async _handleDryRunAction(detail = {}) {
        if (!this.state.dryRunActive) return;
        const action = detail.action;
        const step = this.dryRunCurrentStep;

        if (action === "locate") {
            if (!step) return;
            const hint = step.target_hint || extractTargetHint({ target: step.target });
            if (this._isSidebarOpen?.()) {
                await this.hideSidebar();
            }
            const shown = hint
                ? showTargetHintOverlay(hint, { caption: step.instruction || hint.actionLabel })
                : false;
            if (!shown) {
                this.notification.add(
                    _t("The target element is not visible on this screen yet."),
                    { type: "info" }
                );
            }
            return;
        }

        if (action === "delete") {
            const targetStepId = detail.stepId || step?.id || null;
            if (targetStepId) {
                this.onRecorderRemoveStepIds([targetStepId], { fromActivePrompt: true });
            }
            return;
        }

        if (action === "continue_satisfied") {
            const satisfied = this._computeDryRunAlreadySatisfied() || this.state.dryRunAlreadySatisfied;
            const steps = this.state.recorderSteps || [];
            const nextIdx = satisfied?.nextIndex ?? (this.state.dryRunStepIndex || 0) + 1;
            hideTargetHintOverlay();
            this.state.dryRunSkippedPromptStepId = null;
            this.state.dryRunSkippedPromptStepNumber = null;
            this.state.dryRunAlreadySatisfied = null;
            if (nextIdx >= steps.length) {
                this.onRecorderStopDryRun();
                this.notification.add(_t("Dry-Run completed! All steps verified."), { type: "success" });
                return;
            }
            this.state.dryRunStepIndex = nextIdx;
            this._emitDryRunState();
            return;
        }

        if (action === "edit") {
            const targetStepId = detail.stepId || step?.id || null;
            this._detachDryRunListeners();
            hideTargetHintOverlay();
            this.state.dryRunPaused = true;
            this.state.dryRunEditStepId = targetStepId;
            this.state.showRecorderPanel = true;
            this.state.recorderReviewTab = false;
            this._emitDryRunState();
            await this.showSidebar();
            this._scrollToRecorderStep(targetStepId, { focusInput: true });
            return;
        }

        if (action === "restart") {
            const steps = this.state.recorderSteps || [];
            if (!steps.length) return;
            hideTargetHintOverlay();
            this.state.dryRunStepIndex = 0;
            this.state.dryRunEditStepId = null;
            this.state.dryRunSkippedPromptStepId = null;
            this.state.dryRunSkippedPromptStepNumber = null;
            this.state.dryRunAlreadySatisfied = null;
            this._emitDryRunState();
            this.notification.add(_t("Dry-Run restarted from step 1."), { type: "info" });
            return;
        }

        if (action === "back") {
            const steps = this.state.recorderSteps || [];
            const currentIdx = this.state.dryRunStepIndex || 0;
            const prevIdx = getPreviousDryRunIndex(steps, currentIdx);
            if (prevIdx === null) return;
            hideTargetHintOverlay();
            this.state.dryRunSkippedPromptStepId = null;
            this.state.dryRunSkippedPromptStepNumber = null;
            this.state.dryRunAlreadySatisfied = null;
            this.state.dryRunStepIndex = prevIdx;
            this._emitDryRunState();
            return;
        }

        if (action === "skip") {
            if (!step) return;
            const steps = this.state.recorderSteps || [];
            const currentIdx = this.state.dryRunStepIndex || 0;
            const nextIdx = getNextIndexAfterSkip(steps, currentIdx);
            hideTargetHintOverlay();
            if (!step.is_optional) {
                this.state.dryRunSkippedPromptStepId = step.id;
                this.state.dryRunSkippedPromptStepNumber = currentIdx + 1;
            } else {
                this.state.dryRunSkippedPromptStepId = null;
                this.state.dryRunSkippedPromptStepNumber = null;
            }
            if (nextIdx >= steps.length) {
                this.onRecorderStopDryRun();
                this.notification.add(_t("Dry-Run reached the end of the exercise."), {
                    type: "info",
                });
                return;
            }
            this.state.dryRunStepIndex = nextIdx;
            this._emitDryRunState();
            return;
        }

        if (action === "toggle_optional") {
            const targetStepId = detail.stepId || step?.id;
            if (targetStepId) {
                this.onRecorderToggleStepOptional(targetStepId);
            }
            return;
        }

        if (action === "mark_skipped_optional") {
            const targetStepId = detail.stepId || this.state.dryRunSkippedPromptStepId;
            if (targetStepId) {
                this.onRecorderAcceptStepOptionalSuggestion(targetStepId);
                this.state.dryRunSkippedPromptStepId = null;
                this.state.dryRunSkippedPromptStepNumber = null;
                this._emitDryRunState();
                this.notification.add(_t("Marked step as optional."), { type: "success" });
            }
            return;
        }

        if (action === "dismiss_skipped_prompt") {
            this.state.dryRunSkippedPromptStepId = null;
            this.state.dryRunSkippedPromptStepNumber = null;
            this._emitDryRunState();
            return;
        }

        if (action === "stop") {
            this.onRecorderStopDryRun();
        }
    }

    onChatDryRunLocate() {
        this._handleDryRunAction({ action: "locate" });
    }

    onChatDryRunEdit() {
        this._handleDryRunAction({ action: "edit", stepId: this.dryRunCurrentStep?.id || null });
    }

    onChatDryRunRestart() {
        this._handleDryRunAction({ action: "restart" });
    }

    onChatDryRunBack() {
        this._handleDryRunAction({ action: "back" });
    }

    onChatDryRunSkip() {
        this._handleDryRunAction({ action: "skip" });
    }

    onChatDryRunDelete() {
        this._handleDryRunAction({ action: "delete", stepId: this.dryRunCurrentStep?.id || null });
    }

    onChatDryRunContinueSatisfied() {
        this._handleDryRunAction({ action: "continue_satisfied" });
    }

    onChatDryRunToggleOptional() {
        this._handleDryRunAction({
            action: "toggle_optional",
            stepId: this.dryRunCurrentStep?.id || null,
        });
    }

    async onChatDryRunBackToBubble() {
        if (!this.state.dryRunActive) return;
        this.state.dryRunPaused = false;
        this.state.dryRunEditStepId = null;
        this._attachDryRunListeners();
        await this.hideSidebar();
        this._emitDryRunState();
    }

    async _waitForTargetElement(hint, { timeoutMs = 2600, intervalMs = 100 } = {}) {
        const deadline = Date.now() + timeoutMs;
        while (Date.now() <= deadline) {
            const el = resolveTargetElement(hint, document);
            if (el) return el;
            await new Promise((r) => setTimeout(r, intervalMs));
        }
        return resolveTargetElement(hint, document);
    }

    async onRecorderLocateStep(step) {
        if (!step || this.state.recorderLocatingStepId) return;

        const hint = step.target_hint || extractTargetHint({ target: step.target });
        if (!hint) {
            this.notification.add(
                _t("No target element information is available for this step."),
                { type: "info" }
            );
            return;
        }

        const caption = (step.instruction || "").trim() || undefined;
        this.state.recorderLocatingStepId = step.id;
        try {
            if (this.state.recorderStatus === "recording") {
                await this.onRecorderPause();
            }

            if (resolveTargetElement(hint, document)) {
                await this.hideSidebar();
                showTargetHintOverlay(hint, { caption });
                return;
            }

            const nav = step.nav || null;
            let redirected = false;

            if (nav?.appId && this.menuService?.selectMenu) {
                const currentAppId = this.menuService?.getCurrentApp?.()?.id;
                if (currentAppId !== nav.appId) {
                    const apps = this.menuService?.getApps?.() || [];
                    const targetApp = apps.find((a) => a?.id === nav.appId);
                    if (targetApp) {
                        try {
                            await this.menuService.selectMenu(targetApp);
                            redirected = true;
                        } catch {}
                    }
                }
            }

            const actionReq = buildStepLocateActionRequest(nav);
            if (actionReq && this.actionService?.doAction) {
                try {
                    await this.actionService.doAction(actionReq);
                    redirected = true;
                } catch {}
            }

            await this.hideSidebar();

            const el = await this._waitForTargetElement(hint, {
                timeoutMs: redirected ? 2800 : 400,
                intervalMs: 100,
            });
            if (el) {
                showTargetHintOverlay(el, { caption });
                return;
            }

            const screenLabel = nav?.breadcrumb || nav?.appName || nav?.resModel || "";
            if (nav?.inModal && screenLabel) {
                this.notification.add(
                    _t("Opened %s — open the dialog/modal to view this element.", screenLabel),
                    { type: "info" }
                );
            } else if (hint.kind === "menu" && screenLabel) {
                this.notification.add(
                    _t("Opened %s — open its parent menu to view \"%s\".", screenLabel, caption || hint.label || ""),
                    { type: "info" }
                );
            } else if (screenLabel) {
                this.notification.add(
                    _t("This element belongs to %s and is not currently visible on screen.", screenLabel),
                    { type: "info" }
                );
            } else {
                this.notification.add(
                    _t("The target element is not visible on this screen yet."),
                    { type: "info" }
                );
            }
        } finally {
            this.state.recorderLocatingStepId = null;
        }
    }

    get recorderStepLimitLevel() {
        const count = (this.state.recorderSteps || []).length;
        if (count > 20) return "hard";
        if (count > 12) return "warn";
        return "ok";
    }

    get recorderHardCapExceeded() {
        return (this.state.recorderSteps || []).length > 20;
    }

    _countValidSplitMissionSteps(smission) {
        const validIds = new Set((this.state.recorderSteps || []).map((s) => s?.id).filter(Boolean));
        return (smission?.step_ids || []).filter((sid) => validIds.has(sid)).length;
    }

    _validateMissionSplitPartition(split, steps = this.state.recorderSteps || []) {
        const allSteps = (steps || []).filter((s) => s?.id);
        const byId = new Map(allSteps.map((s) => [s.id, s]));
        if (!split || !Array.isArray(split.missions) || split.missions.length < 2 || split.missions.length > 10) {
            return { valid: false, error: _t("Between 2 and 10 missions are required.") };
        }
        const seen = new Set();
        for (const m of split.missions) {
            const ids = Array.isArray(m?.step_ids) ? m.step_ids : [];
            if (!ids.length) {
                return { valid: false, error: _t("Each split mission must contain at least one step.") };
            }
            if (ids.length > 20) {
                return { valid: false, error: _t("Each mission must have 20 steps or fewer.") };
            }
            for (const sid of ids) {
                if (!byId.has(sid)) {
                    return {
                        valid: false,
                        error: _t("Mission split is out of sync with the current steps. Re-suggest the split first."),
                    };
                }
                if (seen.has(sid)) {
                    return {
                        valid: false,
                        error: _t("Mission split contains duplicate steps. Re-suggest the split first."),
                    };
                }
                seen.add(sid);
            }
        }
        if (seen.size !== byId.size) {
            return {
                valid: false,
                error: _t("Mission split does not cover all recorded steps. Re-suggest the split first."),
            };
        }
        return { valid: true, byId };
    }

    _buildFallbackMissionSplit(steps = this.state.recorderSteps || []) {
        const validSteps = (steps || []).filter((s) => s?.id);
        const total = validSteps.length;
        if (total < 2 || total > 200) return null;
        const missionCount = Math.min(10, Math.max(2, Math.ceil(total / 12)));
        const chunkSize = Math.ceil(total / missionCount);
        if (chunkSize > 20) return null;
        const baseTitle = String(this.state.recorderTitle || "").trim() || "Mission";
        const missions = [];
        for (let idx = 0; idx < total; idx += chunkSize) {
            const chunk = validSteps.slice(idx, idx + chunkSize);
            missions.push({
                title: `${baseTitle} (Part ${missions.length + 1})`,
                step_ids: chunk.map((s) => s.id),
            });
        }
        if (missions.length < 2 || missions.length > 10) return null;
        return {
            recommended: true,
            required: total > 20,
            reason: _t("Split automatically into balanced chained missions."),
            missions,
        };
    }

    async _resetRecorderSessionAfterSave() {
        const savedSessionId = String(this.state.recorderSessionId || "").trim();
        if (savedSessionId) {
            const nextRecent = removeRecentRecorderDraft(
                this.state.recorderRecentDrafts,
                savedSessionId
            );
            this.state.recorderRecentDrafts = nextRecent;
            this._persistRecentRecorderDrafts(nextRecent);
        }
        this._clearReferenceCaptureTimers();
        this._editingExerciseId = null;
        this._editingReviewDraft = null;
        this.state.reviewDetail = null;
        this.state.reviewComment = "";
        this.state.recorderMissionSplit = null;
        this.state.recorderExpandedHintStepIds = [];
        this.onRecorderStopDryRun();
        if (this.state.recorderStatus !== "idle") {
            await this.aiRecorder.finishRecording();
        }
        this._polishRequestSeq += 1;
        this.state.recorderPolishing = false;
        this.state.recorderPrePolishSnapshot = null;
        this._editedDuringPolishStepIds = new Set();
        this.state.recorderStatus = "idle";
        this.state.recorderSessionId = null;
        this.state.recorderTitle = "";
        this.state.recorderModule = "";
        this.state.recorderSteps = [];
        this.state.selectedRecorderStepIds = [];
        this._lastSelectedRecorderStepId = null;
        this.state.recorderUndoStack = [];
        this.state.recorderInsertAt = null;
        this.state.recorderInsertCapturing = false;
        this.state.recorderRecentInsertedStepId = null;
        this.state.recorderPicked = null;
        this.state.recorderNote = "";
        this.state.recorderFeed = [];
    }

    onRecorderUpdateSplitMissionTitle(index, value) {
        const split = this.state.recorderMissionSplit;
        if (!split || !Array.isArray(split.missions) || !split.missions[index]) return;
        const nextMissions = split.missions.map((m, idx) =>
            idx === index ? { ...m, title: String(value ?? "") } : m
        );
        this.state.recorderMissionSplit = { ...split, missions: nextMissions };
    }

    onRecorderDismissMissionSplit() {
        if (this.recorderHardCapExceeded) return;
        this.state.recorderMissionSplit = null;
    }

    async onRecorderSplitAndSaveMissions() {
        if (
            this.state.recorderSplittingPath ||
            this.state.recorderSaving ||
            this.state.recorderPolishing
        ) {
            return;
        }
        const split = this.state.recorderMissionSplit;
        const allSteps = this.state.recorderSteps || [];
        const validation = this._validateMissionSplitPartition(split, allSteps);
        if (!validation.valid) {
            this.notification.add(validation.error || _t("Could not prepare split missions."), {
                type: "warning",
            });
            return;
        }
        const { byId } = validation;
        const missionPayloads = [];
        try {
            for (let i = 0; i < split.missions.length; i += 1) {
                const m = split.missions[i];
                const mSteps = (m.step_ids || []).map((sid) => byId.get(sid));
                const mTitle =
                    String(m.title || "").trim() ||
                    `${this.state.recorderTitle || "Exercise"} — Mission ${i + 1}`;
                const mModule =
                    String(m.module || "").trim() || this.state.recorderModule;
                missionPayloads.push(
                    buildRecordingDraftPayload({
                        recordingId: undefined,
                        title: mTitle,
                        module: mModule,
                        steps: mSteps,
                    })
                );
            }
        } catch (err) {
            this.notification.add(err?.message || _t("Could not prepare split missions."), {
                type: "warning",
            });
            return;
        }

        this.state.recorderSplittingPath = true;
        try {
            const pathTitle =
                String(this.state.recorderTitle || "").trim() ||
                missionPayloads[0]?.title ||
                "Guided Mission Path";
            const result = await rpc("/ai_chat/recording_drafts/publish_path", {
                path_title: pathTitle,
                missions: missionPayloads,
                auto_approve: false,
            });
            if (result?.error) {
                this.notification.add(result.error, { type: "danger" });
                return;
            }
            markFeatureQuestCompleted("record");
            trackTutorEvent("exercise_recording_saved", {
                recording_id: result?.data?.learning_path_id || null,
                module: this.state.recorderModule || null,
                step_count: allSteps.length,
                mission_count: missionPayloads.length,
            });
            await this._resetRecorderSessionAfterSave();
            this.notification.add(
                _t("Saved %s chained missions for review!", missionPayloads.length),
                { type: "success" }
            );
            this.loadExplorerExercises?.();
            if (this.state.canReviewRecordings) {
                this.loadReviewQueue?.();
            }
        } catch (err) {
            console.warn("[AiSidebar] split missions failed:", err);
            this.notification.add(_t("Could not save split missions."), { type: "danger" });
        } finally {
            this.state.recorderSplittingPath = false;
        }
    }

    async onRecorderSaveForReview() {
        if (this.state.recorderSaving || this.state.recorderSplittingPath) return;
        if (this.recorderHardCapExceeded) {
            this.notification.add(
                _t("Exercises cannot exceed 20 steps. Please split this recording into chained missions."),
                { type: "warning" }
            );
            if (!this.state.recorderMissionSplit && !this.state.recorderPolishing) {
                this.onRecorderPolishSteps({ trigger: "button" });
            }
            return;
        }
        let draft;
        try {
            draft = buildRecordingDraftPayload({
                recordingId: this.state.recorderSessionId,
                title: this.state.recorderTitle,
                module: this.state.recorderModule,
                steps: this.state.recorderSteps,
            });
        } catch (err) {
            this.notification.add(err?.message || _t("Complete title, app, and steps first."), {
                type: "warning",
            });
            return;
        }

        this.state.recorderSaving = true;
        const wasEditingExistingExercise = Boolean(this._editingExerciseId);
        try {
            let result;
            let supersededOldDraft = null;
            if (this._editingExerciseId) {
                result = await rpc("/ai_chat/exercises/update", {
                    exercise_id: this._editingExerciseId,
                    draft,
                });
            } else {
                result = await rpc("/ai_chat/recording_drafts/save", { draft });
                if (result?.status === 409) {
                    const previousRecordingId = draft.recording_id;
                    const retryDraft = buildRecordingDraftPayload({
                        recordingId:
                            crypto?.randomUUID?.() ||
                            `${Date.now()}_${Math.random().toString(16).slice(2, 8)}`,
                        title: this.state.recorderTitle,
                        module: this.state.recorderModule,
                        steps: this.state.recorderSteps,
                    });
                    result = await rpc("/ai_chat/recording_drafts/save", { draft: retryDraft });
                    if (!result?.error && previousRecordingId) {
                        supersededOldDraft = {
                            recordingId: previousRecordingId,
                            authorId:
                                this._editingReviewDraft?.recordingId === previousRecordingId
                                    ? this._editingReviewDraft.authorId
                                    : null,
                        };
                    }
                }
            }
            if (result?.error) {
                this.notification.add(result.error, { type: "danger" });
                return;
            }
            const rewardGranted =
                result?.creator_reward_granted === true ||
                result?.data?.creator_reward_granted === true;
            const rewardDays =
                result?.reward_days_added || result?.data?.reward_days_added || 15;
            if (rewardGranted) {
                this._publishCreatorPromo({ rewardClaimed: true });
            }
            markFeatureQuestCompleted("record");
            trackTutorEvent("exercise_recording_saved", {
                recording_id: result?.recording_id || draft?.recording_id || null,
                module: draft?.module || null,
                step_count: Array.isArray(draft?.steps) ? draft.steps.length : 0,
            });
            if (supersededOldDraft && this.state.canReviewRecordings) {
                try {
                    await rpc("/ai_chat/recording_drafts/review_decision", {
                        recording_id: supersededOldDraft.recordingId,
                        decision: "rejected",
                        comment: "Superseded by edited version",
                        author_id: supersededOldDraft.authorId,
                    });
                } catch {}
            }
            const strippedFields = Array.isArray(result?.stripped_fields)
                ? result.stripped_fields
                : [];
            if (strippedFields.includes("is_optional")) {
                this.notification.add(
                    _t("Saved draft, but the backend does not persist 'Optional' step flags yet."),
                    { type: "warning" }
                );
            }
            await this._resetRecorderSessionAfterSave();
            if (wasEditingExistingExercise) {
                this.notification.add(_t("Exercise updated."), { type: "success" });
            } else if (rewardGranted) {
                this.notification.add(
                    _t("Recording saved! We will verify it and send your %s extra free days to your email.", rewardDays),
                    { type: "success" }
                );
            } else {
                this.notification.add(
                    _t("Recording saved! We will verify your exercise and send your 15 extra free days to your email."),
                    { type: "success" }
                );
            }
        } catch (err) {
            this.notification.add(
                err?.message || _t("Could not save recording draft."),
                { type: "danger" }
            );
        } finally {
            this.state.recorderSaving = false;
        }
    }

    async toggleRecorderReviewTab(showReview) {
        await this.setRecorderTab(showReview ? "review" : "record");
    }

    async setRecorderTab(tab) {
        if (!this.state.canSeeRecorderToggle) return;
        const target =
            tab === "review" && this.state.canReviewRecordings
                ? "review"
                : tab === "exercises"
                  ? "exercises"
                  : tab === "ai_creator"
                    ? "ai_creator"
                    : "record";
        this.state.recorderTab = target;
        this.state.recorderReviewTab = target === "review";
        if (target === "review") {
            await this.loadReviewQueue();
        } else if (target === "exercises") {
            await this.loadExplorerExercises();
        } else if (target === "ai_creator") {
            this._syncAiCreatorModule({ force: true });
        }
    }

    _normalizeAiCreatorExampleModule(rawModule) {
        const raw = String(rawModule || "").trim().toLowerCase();
        if (!raw) return "";
        const prefix = raw.split(".")[0];
        const aliases = {
            sale: "sale",
            sales: "sale",
            sale_management: "sale",
            crm: "crm",
            stock: "stock",
            inventory: "stock",
            purchase: "purchase",
            project: "project",
            account: "account",
            accounting: "account",
            invoicing: "account",
            hr: "hr",
            employees: "hr",
            manufacturing: "mrp",
            point_of_sale: "point_of_sale",
            pos: "point_of_sale",
            website_sale: "website",
            ecommerce: "website",
            time_off: "hr_holidays",
            hr_holidays: "hr_holidays",
            expenses: "hr_expense",
            recruitment: "hr_recruitment",
            discuss: "mail",
            base: "base_setup",
            settings: "base_setup",
        };
        const key = aliases[raw] || aliases[prefix];
        if (key) return key;
        if (this._aiCreatorExamplesByModule?.[raw]) return raw;
        if (this._aiCreatorExamplesByModule?.[prefix]) return prefix;
        // Unmapped app: use its own name as the key so examples are still app-specific.
        return raw;
    }

    _aiCreatorModuleLabel(modKey) {
        const options = this.state.recorderModuleOptions || [];
        const opt = options.find((o) => o.value === modKey);
        const label = String(opt?.label || modKey || "").replace(/\s*\([^)]*\)\s*$/, "").trim();
        return label || modKey;
    }

    get aiCreatorActiveExamplePrompts() {
        const modKey = this._normalizeAiCreatorExampleModule(this.state.aiCreatorModule);
        const modList = modKey && this._aiCreatorExamplesByModule?.[modKey];
        if (Array.isArray(modList) && modList.length) {
            return modList;
        }
        if (modKey) {
            // No curated list for this app: build app-specific examples from its name.
            const label = this._aiCreatorModuleLabel(modKey);
            const cacheKey = modKey + "|" + label;
            if (this._aiCreatorGeneratedKey !== cacheKey) {
                this._aiCreatorGeneratedKey = cacheKey;
                this._aiCreatorGeneratedList = [
                    this.translate("e.g. Create a new record in %s and fill in its main fields", label),
                    this.translate("e.g. Find an existing record in %s, edit it, and save", label),
                    this.translate("e.g. Change a setting for %s in Settings and verify its effect", label),
                ];
            }
            return this._aiCreatorGeneratedList;
        }
        return this._aiCreatorExamplePrompts || [];
    }

    get aiCreatorPromptPlaceholder() {
        const list = this.aiCreatorActiveExamplePrompts;
        if (!list.length) return "";
        const idx = (this.state.aiCreatorPlaceholderIndex || 0) % list.length;
        return String(list[idx] || "");
    }

    acceptAiCreatorExamplePrompt() {
        const raw = this.aiCreatorPromptPlaceholder;
        const cleaned = raw.replace(/^(?:e\.g\.|ej\.)\s*/i, "").trim();
        if (!cleaned) return;
        this.state.aiCreatorPrompt = cleaned;
        this.state.aiCreatorPlaceholderFading = false;
        requestAnimationFrame(() => {
            const el = this.chatUiRef?.el?.ownerDocument?.getElementById?.("o_ai_creator_prompt") ||
                globalThis.document?.getElementById?.("o_ai_creator_prompt");
            if (el) {
                el.focus();
                el.setSelectionRange?.(cleaned.length, cleaned.length);
            }
        });
    }

    onAiCreatorPromptKeydown(ev) {
        if (
            ev?.key === "Tab" &&
            !ev.shiftKey &&
            !ev.ctrlKey &&
            !ev.altKey &&
            !ev.metaKey &&
            !(this.state.aiCreatorPrompt || "").trim()
        ) {
            ev.preventDefault();
            this.acceptAiCreatorExamplePrompt();
        }
    }

    get aiCreatorBlueprintModuleLabel() {
        const mod = String(this.state.aiCreatorBlueprint?.module || "").trim();
        if (!mod || mod.toLowerCase() === "general") return "";
        const apps = this.menuService?.getApps?.() || [];
        const matched = findAppForModule(apps, mod);
        const appName = String(matched?.name || "").trim();
        if (appName && appName.toLowerCase() !== mod.toLowerCase()) {
            return `${appName} (${mod})`;
        }
        return mod;
    }

    onAiCreatorModuleInput(ev) {
        const prevKey = this._normalizeAiCreatorExampleModule(this.state.aiCreatorModule);
        const value = String(ev?.target?.value ?? "");
        this.state.aiCreatorModule = value;
        this._aiCreatorModuleUserEdited = Boolean(value);
        if (!value) {
            // "Auto-detect" chosen: resume following the current screen.
            this._syncAiCreatorModule({ force: true });
        }
        if (this._normalizeAiCreatorExampleModule(value) !== prevKey) {
            this.state.aiCreatorPlaceholderIndex = 0;
            this.state.aiCreatorPlaceholderFading = false;
        }
    }

    _syncAiCreatorModule({ force = false } = {}) {
        if (globalThis.document?.activeElement?.id === "o_ai_creator_module") return;
        if (!(this.state.recorderModuleOptions || []).length) {
            this._loadRecorderModuleOptions();
        }
        const detected = this._detectActiveAiCreatorModule();
        const changed = detected !== this._lastDetectedAiCreatorModule;
        this._lastDetectedAiCreatorModule = detected;
        if (changed) {
            this._aiCreatorModuleUserEdited = false;
        }
        if (this._aiCreatorModuleUserEdited) return;
        if ((force || changed || !this.state.aiCreatorModule) && detected !== this.state.aiCreatorModule) {
            const prevKey = this._normalizeAiCreatorExampleModule(this.state.aiCreatorModule);
            this.state.aiCreatorModule = detected;
            if (this._normalizeAiCreatorExampleModule(detected) !== prevKey) {
                this.state.aiCreatorPlaceholderIndex = 0;
                this.state.aiCreatorPlaceholderFading = false;
            }
        }
    }

    noop() {}

    formatExplorerModuleLabel(mod) {
        return formatExplorerModuleLabel(
            mod,
            this.state.recorderModuleOptions,
            (text) => this.translate(text)
        );
    }

    get aiCreatorModuleOptions() {
        const options = [...(this.state.recorderModuleOptions || [])];
        const current = String(this.state.aiCreatorModule || "").trim().toLowerCase();
        if (current && !options.some((opt) => opt.value === current)) {
            options.unshift({ value: current, label: current });
        }
        return options;
    }

    _detectActiveAiCreatorModule() {
        // Only suggest modules that are real, installed apps (the dropdown options).
        // This skips the Tutor app itself (odoo_mentor), which is not a teachable module.
        const options = this.state.recorderModuleOptions || [];
        const isSelectable = (value) =>
            Boolean(value) && (!options.length || options.some((opt) => opt.value === value));
        const currentApp = this.menuService?.getCurrentApp?.();
        const appModule = String(extractModuleFromApp(currentApp) || "").toLowerCase();
        if (isSelectable(appModule)) {
            return appModule;
        }
        const rawModel = String(this.state.currentContext?.model || "").trim().toLowerCase();
        if (rawModel) {
            const prefix = rawModel.split(".")[0];
            if (prefix && !["res", "ir", "base", "mail", "bus", "web"].includes(prefix)) {
                const app = findAppForModule(this.menuService?.getApps?.() || [], prefix);
                const mapped = String(extractModuleFromApp(app) || prefix).toLowerCase();
                if (isSelectable(mapped)) {
                    return mapped;
                }
            }
        }
        const recorderMod = String(this.state.recorderModule || "").trim().toLowerCase();
        if (recorderMod && recorderMod !== "general" && isSelectable(recorderMod)) {
            return recorderMod;
        }
        return "";
    }

    _aiCreatorCheckpointScope() {
        const sess = (globalThis.odoo && globalThis.odoo.session_info) || {};
        const db = sess.db || "default_db";
        const uid = sess.uid || user?.userId || user?.context?.uid || "anon";
        return `${db}:${uid}`;
    }

    stopAiCreatorRun(opts = null) {
        const preserveCheckpoint =
            Boolean(opts && !(opts instanceof Event) && opts.preserveCheckpoint);
        if (!preserveCheckpoint) {
            clearAiCreatorReloadCheckpoint({ scopeKey: this._aiCreatorCheckpointScope() });
        }
        this._aiCreatorRequestSeq = (this._aiCreatorRequestSeq || 0) + 1;
        this._aiCreatorAbort = true;
        if (!this._isUnmounted) {
            this.state.aiCreatorRunning = false;
            this.state.aiCreatorLoading = false;
            this.state.aiCreatorStatusText = "";
        }
        removeBlueCursor();
        removeCreatorHudPill();
        clearCreatorDomMarkers();
    }

    _hydrateAiCreatorDraftIntoRecorder(draft) {
        const hydrated = hydrateDraftForEditing(draft);
        if (!hydrated) return null;
        this._clearReferenceCaptureTimers();
        this.onRecorderStopDryRun();
        this._polishRequestSeq += 1;
        this._editingExerciseId = null;
        this._editingReviewDraft = null;
        this.state.recorderPolishing = false;
        this.state.recorderPrePolishSnapshot = null;
        this.state.recorderMissionSplit = null;
        this.state.recorderExpandedHintStepIds = [];
        this.state.selectedRecorderStepIds = [];
        this._lastSelectedRecorderStepId = null;
        this.state.recorderUndoStack = [];
        this.state.recorderInsertAt = null;
        this.state.recorderInsertMulti = false;
        this.state.recorderInsertCapturing = false;
        this._editedDuringPolishStepIds = new Set();

        if (!(this.state.recorderModuleOptions || []).length) {
            this._loadRecorderModuleOptions();
        }
        const apps = this.menuService?.getApps?.() || [];
        const selectedApp = findAppForModule(apps, hydrated.module);
        const options = this.state.recorderModuleOptions || [];
        let resolvedMod = this.state.recorderModule;
        if (hydrated.module && options.some((opt) => opt.value === hydrated.module)) {
            resolvedMod = hydrated.module;
        } else {
            const appMod = extractModuleFromApp(selectedApp);
            if (appMod && options.some((opt) => opt.value === appMod)) {
                resolvedMod = appMod;
            }
        }
        this.aiRecorder.loadDraftSession({
            sessionId: hydrated.recordingId,
            title: hydrated.title,
            module: resolvedMod || hydrated.module,
            moduleRootXmlid: selectedApp?.xmlid || null,
            steps: hydrated.steps,
        });
        this.state.recorderStatus = "paused";
        this.state.recorderSessionId = hydrated.recordingId;
        this.state.recorderTitle = hydrated.title;
        this.state.recorderModule = resolvedMod || hydrated.module || "";
        this.state.recorderSteps = hydrated.steps;
        this.state.recorderStepIndex = hydrated.steps.length;
        return hydrated;
    }

    _recentRecorderDraftsStorageKey() {
        const sess = (globalThis.odoo && globalThis.odoo.session_info) || {};
        const db = sess.db || "default_db";
        const uid = sess.uid || user?.userId || user?.context?.uid || "anon";
        return `odoo_tutor_recent_recorder_drafts_v1:${db}:${uid}`;
    }

    _readRecentRecorderDrafts() {
        try {
            const raw = globalThis.localStorage?.getItem?.(this._recentRecorderDraftsStorageKey());
            if (!raw) return [];
            const parsed = JSON.parse(raw);
            return upsertRecentRecorderDraft(Array.isArray(parsed) ? parsed : [], null, 20);
        } catch {
            return [];
        }
    }

    _persistRecentRecorderDrafts(list) {
        const key = this._recentRecorderDraftsStorageKey();
        const compact = (list || []).map((item) => ({
            ...item,
            steps: (item.steps || []).map((st) => {
                if (!st || !st.reference_screenshot) return st;
                const copy = { ...st };
                delete copy.reference_screenshot;
                return copy;
            }),
        }));
        try {
            globalThis.localStorage?.setItem?.(key, JSON.stringify(compact));
        } catch {
            // Ignore storage quota errors in private browsing mode
        }
    }

    _saveCurrentDraftToRecent({ source = null, verified = undefined } = {}) {
        const steps = Array.isArray(this.state.recorderSteps) ? this.state.recorderSteps : [];
        const id = String(this.state.recorderSessionId || "").trim();
        if (!id || !steps.length) return;
        const existing = (this.state.recorderRecentDrafts || []).find((d) => d.id === id) || null;
        const resolvedSource = source || existing?.source || "manual";
        const resolvedVerified =
            typeof verified === "boolean"
                ? verified
                : typeof existing?.verified === "boolean"
                  ? existing.verified
                  : null;
        const cleanTitle =
            String(this.state.recorderTitle || "").trim() || this.translate("Untitled draft");
        const next = upsertRecentRecorderDraft(
            this.state.recorderRecentDrafts,
            {
                id,
                recording_id: id,
                title: cleanTitle,
                module: this.state.recorderModule || "",
                steps,
                missionSplit: this.state.recorderMissionSplit || null,
                source: resolvedSource,
                verified: resolvedVerified,
                updatedAt: Date.now(),
            },
            20
        );
        this.state.recorderRecentDrafts = next;
        this._persistRecentRecorderDrafts(next);
    }

    _syncTrackedRecentDraft() {
        const id = String(this.state.recorderSessionId || "").trim();
        if (!id || this._editingExerciseId) return;
        if ((this.state.recorderRecentDrafts || []).some((d) => d.id === id)) {
            this._saveCurrentDraftToRecent();
        }
    }

    onSelectRecentRecorderDraft(draftId) {
        const entry = (this.state.recorderRecentDrafts || []).find((d) => d.id === draftId);
        if (!entry) return;
        if (this.state.recorderStatus === "recording") {
            this.notification?.add?.(
                this.translate("Pause or finish the active recording first."),
                { type: "warning" }
            );
            return;
        }
        if (
            this.state.recorderSessionId &&
            this.state.recorderSessionId !== draftId &&
            (this.state.recorderSteps || []).length > 0 &&
            !this._editingExerciseId
        ) {
            this._saveCurrentDraftToRecent();
        }
        this._hydrateAiCreatorDraftIntoRecorder({
            recording_id: entry.id,
            title: entry.title,
            module: entry.module,
            steps: entry.steps || [],
        });
        if (entry.missionSplit) {
            this.state.recorderMissionSplit = entry.missionSplit;
        }
        this.state.recorderTab = "record";
        this.state.recorderReviewTab = false;
    }

    async onDiscardRecentRecorderDraft(draftId) {
        const next = removeRecentRecorderDraft(this.state.recorderRecentDrafts, draftId);
        this.state.recorderRecentDrafts = next;
        this._persistRecentRecorderDrafts(next);
        if (this.state.recorderSessionId === draftId) {
            await this.onRecorderFinish();
        }
    }

    openAiCreatorInRecorder() {
        this.state.recorderTab = "record";
        this.state.recorderReviewTab = false;
    }

    async runAiCreatorEndToEnd(opts = null) {
        const resumeCheckpoint =
            opts && !(opts instanceof Event) ? opts.resumeCheckpoint || null : null;
        const checkpointScope = this._aiCreatorCheckpointScope();
        if (!this.state.canSeeRecorderToggle) {
            clearAiCreatorReloadCheckpoint({ scopeKey: checkpointScope });
            return;
        }
        if (this.state.recorderStatus === "recording") {
            this.notification?.add?.(
                this.translate("Stop the active recording before loading a blueprint."),
                { type: "warning" }
            );
            return;
        }
        const prompt = String(
            resumeCheckpoint?.prompt ?? this.state.aiCreatorPrompt ?? ""
        ).trim();
        if (
            !resumeCheckpoint &&
            (prompt.length < 4 || this.state.aiCreatorLoading || this.state.aiCreatorRunning)
        ) {
            return;
        }
        if (resumeCheckpoint && (this.state.aiCreatorLoading || this.state.aiCreatorRunning)) {
            return;
        }
        const seq = (this._aiCreatorRequestSeq = (this._aiCreatorRequestSeq || 0) + 1);
        const isAborted = () =>
            Boolean(this._isUnmounted || this._aiCreatorAbort || seq !== this._aiCreatorRequestSeq);

        this._aiCreatorAbort = false;
        this.state.aiCreatorLoading = true;
        this.state.aiCreatorRunning = true;
        this.state.aiCreatorError = "";
        this.state.aiCreatorBlueprint = resumeCheckpoint?.bp || null;
        this.state.aiCreatorRunResult = null;
        this.state.aiCreatorStatusText = resumeCheckpoint
            ? this.translate("Resuming AI Creator after page reload...")
            : this.translate("Stage 1/4: Planning exercise blueprint...");

        const updateHud = (msg) => {
            this.state.aiCreatorStatusText = msg;
            setCreatorHudPill(msg, {
                onStop: () => {
                    this.stopAiCreatorRun();
                    this.showSidebar();
                },
                stopLabel: this.translate("Stop"),
            });
        };

        try {
            const moduleName =
                resumeCheckpoint?.moduleName ||
                String(this.state.aiCreatorModule || "").trim().toLowerCase() ||
                this._detectActiveAiCreatorModule() ||
                "general";

            let bp = resumeCheckpoint?.bp || null;
            if (!bp) {
                // Open the chosen module right away so the exploration starts on the right app.
                const startApp = findAppForModule(this.menuService?.getApps?.() || [], moduleName);
                if (startApp?.id && this.menuService?.selectMenu) {
                    try {
                        await this.menuService.selectMenu(startApp.id);
                    } catch (e) {
                        console.warn("[AiSidebar] AI Creator open module failed:", e);
                    }
                }

                // Stage 1: Plan
                const planRes = await rpc("/ai_chat/recording_drafts/ai_creator/plan", {
                    prompt,
                    module: moduleName,
                    max_steps: 10,
                    mission_mode: "auto",
                });
                if (isAborted()) return;
                bp = planRes?.blueprint || planRes?.data?.blueprint || null;
                if (!bp) {
                    this.state.aiCreatorError =
                        planRes?.error ||
                        planRes?.detail ||
                        planRes?.data?.detail ||
                        this.translate("Could not generate exercise blueprint.");
                    return;
                }
                this.state.aiCreatorBlueprint = bp;
            }

            // Hide sidebar so the user sees the live Odoo screen + blue cursor + dark top HUD pill
            await this.hideSidebar();
            if (isAborted()) return;

            const apps = this.menuService?.getApps?.() || [];
            const missionSpecs =
                Array.isArray(resumeCheckpoint?.missionSpecs) && resumeCheckpoint.missionSpecs.length
                    ? resumeCheckpoint.missionSpecs
                    : buildMissionSpecsFromBlueprint(bp, moduleName);
            const missionRecordedValues = missionSpecs.map((_, idx) => {
                const savedEntries = Array.isArray(resumeCheckpoint?.missionRecordedValues?.[idx])
                    ? resumeCheckpoint.missionRecordedValues[idx]
                    : [];
                return new Map(savedEntries);
            });
            const replayEntries = Array.isArray(resumeCheckpoint?.replayEntries)
                ? [...resumeCheckpoint.replayEntries]
                : [];
            let allCompiledOk =
                resumeCheckpoint?.allCompiledOk !== undefined
                    ? Boolean(resumeCheckpoint.allCompiledOk)
                    : true;
            let scoreSum = Number(resumeCheckpoint?.scoreSum ?? 0);
            let lastOracle = resumeCheckpoint?.lastOracle || null;
            let firstFailedOracle = resumeCheckpoint?.firstFailedOracle || null;
            // Reset lastModule after a Settings reload so the next mission navigates out of /odoo/settings.
            let lastModule = resumeCheckpoint ? null : null;

            const startPhase = resumeCheckpoint?.phase || "stage2";
            const startMissionIdx =
                startPhase === "stage2" && Number.isInteger(resumeCheckpoint?.missionIdx)
                    ? Math.max(0, resumeCheckpoint.missionIdx)
                    : startPhase === "stage4"
                      ? missionSpecs.length
                      : 0;

            for (let mIdx = startMissionIdx; mIdx < missionSpecs.length; mIdx++) {
                if (isAborted()) return;
                const resumingThisMission =
                    Boolean(resumeCheckpoint) &&
                    startPhase === "stage2" &&
                    mIdx === startMissionIdx;
                const missionBp = missionSpecs[mIdx];
                const recordedValues = missionRecordedValues[mIdx];
                const missionPrefix =
                    missionSpecs.length > 1
                        ? `M${mIdx + 1}/${missionSpecs.length} · `
                        : "";
                const targetMod = String(missionBp.module || moduleName).trim().toLowerCase();
                const missionApp = findAppForModule(apps, targetMod);
                if (
                    !resumingThisMission &&
                    (mIdx === 0 || targetMod !== lastModule) &&
                    missionApp?.id &&
                    this.menuService?.selectMenu
                ) {
                    await dismissOpenOdooModals();
                    updateHud(
                        `${missionPrefix}${this.translate("Stage 2/4: Exploring Odoo (step %s)...", 1)}`
                    );
                    await this.menuService.selectMenu(missionApp.id);
                    await new Promise((r) => globalThis.setTimeout(r, 900));
                    if (isAborted()) return;
                    lastModule = targetMod;
                }

                // Stage 2: Autonomous in-browser DOM exploration for this mission
                const rawSteps = resumingThisMission && Array.isArray(resumeCheckpoint.rawSteps)
                    ? [...resumeCheckpoint.rawSteps]
                    : [];
                const history = resumingThisMission && Array.isArray(resumeCheckpoint.history)
                    ? [...resumeCheckpoint.history]
                    : [];
                const maxExploreSteps = Math.min(
                    16,
                    Math.max(8, (missionBp.planned_outline || []).length + 6)
                );
                const startStepIdx =
                    resumingThisMission && Number.isInteger(resumeCheckpoint.stepIdx)
                        ? Math.max(0, resumeCheckpoint.stepIdx)
                        : 0;

                for (let stepIdx = startStepIdx; stepIdx < maxExploreSteps; stepIdx++) {
                    if (isAborted()) return;
                    updateHud(
                        `${missionPrefix}${this.translate("Stage 2/4: Exploring Odoo (step %s)...", stepIdx + 1)}`
                    );
                    const obs = await observeOdooScreenForCreator({
                        includeScreenshot:
                            stepIdx === startStepIdx || stepIdx === 0 || stepIdx % 2 === 1,
                        currentModel: this.state.currentContext?.model || null,
                    });
                    if (isAborted()) return;

                    const decRes = await rpc("/ai_chat/recording_drafts/ai_creator/decide_action", {
                        blueprint: missionBp,
                        observation: obs,
                        history,
                        remaining_steps: Math.max(0, maxExploreSteps - stepIdx),
                    });
                    if (isAborted()) return;
                    const action = decRes?.data && typeof decRes.data === "object" ? decRes.data : decRes;
                    if (!action || action.error || !action.action_type) {
                        this.state.aiCreatorError =
                            action?.error ||
                            action?.detail ||
                            this.translate("AI Action Decider failed during exploration.");
                        await this.showSidebar();
                        return;
                    }
                    if (action.action_type === "done") {
                        break;
                    }
                    if (action.action_type === "backtrack") {
                        for (let bi = rawSteps.length - 1; bi >= 0; bi -= 1) {
                            if (rawSteps[bi].succeeded && !rawSteps[bi].backtracked) {
                                rawSteps[bi].backtracked = true;
                                break;
                            }
                        }
                        history.push({
                            step_num: stepIdx + 1,
                            action_type: "backtrack",
                            label: "",
                            value: null,
                            succeeded: true,
                            error: null,
                        });
                        continue;
                    }

                    if (action.instruction) {
                        updateHud(`${missionPrefix}AI Creator · ${action.instruction}`);
                    }

                    // If this click may trigger a full Odoo page reload (e.g. res.config.settings Save),
                    // checkpoint progress in sessionStorage before clicking so onMounted resumes cleanly.
                    const plannedCand =
                        Number.isInteger(action.element_index) && obs?.elements?.[action.element_index]
                            ? obs.elements[action.element_index]
                            : null;
                    const mayReload =
                        action.action_type === "click" && isPotentialReloadAction(obs, plannedCand);
                    let pageUnloading = false;
                    const markUnloading = () => {
                        pageUnloading = true;
                    };
                    if (mayReload) {
                        const reloadModel =
                            typeof obs.model === "string" && obs.model.includes(".") ? obs.model : null;
                        const pendingStep = {
                            action: "click",
                            instruction:
                                action.instruction ||
                                `Click ${plannedCand?.label || plannedCand?.name || "Save"}`,
                            model: reloadModel,
                            field: null,
                            target_key: plannedCand?.name || "form.save",
                            label: plannedCand?.label || plannedCand?.name || "Save",
                            kind: "button",
                            value_mode: null,
                            visual_checkpoint: true,
                            visual_criteria:
                                missionBp.business_oracle?.expected_visual_criteria || null,
                            reference_screenshot: null,
                            succeeded: true,
                            backtracked: false,
                        };
                        const pendingHistory = {
                            step_num: stepIdx + 1,
                            action_type: "click",
                            label: plannedCand?.label || "",
                            value: null,
                            succeeded: true,
                            error: null,
                        };
                        saveAiCreatorReloadCheckpoint(
                            {
                                phase: "stage2",
                                prompt,
                                moduleName,
                                bp,
                                missionSpecs,
                                missionIdx: mIdx,
                                stepIdx: stepIdx + 1,
                                rawSteps: [...rawSteps, pendingStep],
                                history: [...history, pendingHistory],
                                missionRecordedValues: missionRecordedValues.map((m) =>
                                    Array.from(m.entries())
                                ),
                                replayEntries,
                                allCompiledOk,
                                scoreSum,
                                lastOracle,
                                firstFailedOracle,
                                lastModule: null,
                            },
                            { scopeKey: checkpointScope }
                        );
                        globalThis.window?.addEventListener?.("beforeunload", markUnloading, { once: true });
                        globalThis.window?.addEventListener?.("pagehide", markUnloading, { once: true });
                    }

                    const exec = await executeCreatorDomAction(obs, action, {
                        showCursor: true,
                        isAborted,
                        waitLoadingMs: mayReload ? 20000 : 5000,
                    });
                    if (mayReload) {
                        if (exec.succeeded && !pageUnloading) {
                            await new Promise((r) => globalThis.setTimeout(r, 1200));
                        }
                        globalThis.window?.removeEventListener?.("beforeunload", markUnloading);
                        globalThis.window?.removeEventListener?.("pagehide", markUnloading);
                        if (!pageUnloading) {
                            clearAiCreatorReloadCheckpoint({ scopeKey: checkpointScope });
                        }
                    }
                    if (isAborted() || pageUnloading) return;

                    const cand = exec.candidate || {};
                    const stepAction =
                        action.action_type === "fill" ||
                        action.action_type === "select_many2one" ||
                        action.action_type === "checkbox"
                            ? "change"
                            : "click";
                    const normalizedXmlid =
                        cand.xmlid &&
                        (cand.kind === "menu" || cand.kind === "dropdown_item") &&
                        !String(cand.xmlid).startsWith("menu.")
                            ? `menu.${cand.xmlid}`
                            : cand.xmlid || null;
                    const targetKey =
                        normalizedXmlid ||
                        ((cand.kind === "button" || cand.kind === "modal_button" || cand.kind === "tab") &&
                        cand.name
                            ? cand.name
                            : null) ||
                        (stepAction === "change" && cand.name ? `field.${cand.name}` : null) ||
                        ((cand.kind === "button" || cand.kind === "modal_button") &&
                        /new|nuevo|create|crear/i.test(cand.label || "")
                            ? "list.create"
                            : null) ||
                        ((cand.kind === "button" || cand.kind === "modal_button") &&
                        /save|guardar/i.test(cand.label || "")
                            ? "form.save"
                            : null);

                    const effectiveRecordedValue = exec.selectedLabel || action.value || null;
                    if (effectiveRecordedValue) {
                        if (cand.name) recordedValues.set(cand.name, effectiveRecordedValue);
                        if (targetKey) recordedValues.set(targetKey, effectiveRecordedValue);
                        if (cand.label) recordedValues.set(cand.label, effectiveRecordedValue);
                    }

                    let postScreenshot = null;
                    if (action.is_business_milestone) {
                        removeBlueCursor();
                        removeCreatorHudPill();
                        postScreenshot = await captureOdooActionScreenshot().catch(() => null);
                        if (isAborted()) return;
                    }

                    const rawKind =
                        cand.kind === "dropdown_item"
                            ? "menu"
                            : cand.kind === "modal_button"
                              ? "button"
                              : cand.kind === "row"
                                ? "record"
                                : cand.kind === "checkbox" || cand.kind === "search"
                                  ? "field"
                                  : ["menu", "button", "field", "tab", "record", "list_selection"].includes(
                                          cand.kind
                                      )
                                    ? cand.kind
                                    : stepAction === "change"
                                      ? "field"
                                      : "button";

                    const observedModel =
                        typeof obs.model === "string" && obs.model.includes(".")
                            ? obs.model
                            : null;
                    rawSteps.push({
                        action: stepAction,
                        instruction:
                            action.instruction ||
                            `${stepAction === "change" ? "Fill" : "Click"} ${cand.label || cand.name || "control"}`,
                        model: observedModel,
                        field: stepAction === "change" ? cand.name || null : null,
                        target_key: targetKey,
                        label: cand.label || cand.name || "",
                        kind: rawKind,
                        value_mode: stepAction === "change" ? "non_empty" : null,
                        visual_checkpoint: Boolean(action.is_business_milestone),
                        visual_criteria: action.is_business_milestone
                            ? missionBp.business_oracle?.expected_visual_criteria || null
                            : null,
                        reference_screenshot: postScreenshot,
                        succeeded: Boolean(exec.succeeded),
                        backtracked: false,
                    });
                    history.push({
                        step_num: stepIdx + 1,
                        action_type: action.action_type,
                        label: cand.label || "",
                        value: action.value || null,
                        succeeded: Boolean(exec.succeeded),
                        error: exec.error || null,
                    });
                }

                if (!rawSteps.length) {
                    this.state.aiCreatorError = this.translate(
                        "Could not compile exercise from recorded steps."
                    );
                    await this.showSidebar();
                    return;
                }

                // Stage 3: Compile & Business Visual Oracle for this mission
                if (isAborted()) return;
                updateHud(
                    `${missionPrefix}${this.translate("Stage 3/4: Compiling & verifying with Visual Oracle...")}`
                );
                removeBlueCursor();
                removeCreatorHudPill();
                const finalSs = await captureOdooActionScreenshot().catch(() => null);
                if (isAborted()) return;

                const compRes = await rpc("/ai_chat/recording_drafts/ai_creator/compile", {
                    blueprint: missionBp,
                    raw_steps: rawSteps,
                    final_screenshot: finalSs,
                    run_visual_oracle: true,
                    distill_exploration: true,
                });
                if (isAborted()) return;
                const compiled = compRes?.data && typeof compRes.data === "object" ? compRes.data : compRes;
                if (!compiled || !compiled.draft?.steps?.length) {
                    this.state.aiCreatorError =
                        compiled?.error ||
                        compiled?.visual_oracle?.reason ||
                        this.translate("Could not compile exercise from recorded steps.");
                    await this.showSidebar();
                    return;
                }

                allCompiledOk = allCompiledOk && Boolean(compiled.ok);
                scoreSum += Number(compiled.quality_score ?? 0);
                if (compiled.visual_oracle) {
                    lastOracle = compiled.visual_oracle;
                    if (
                        !firstFailedOracle &&
                        (!compiled.ok ||
                            compiled.visual_oracle.verdict === "fail" ||
                            compiled.visual_oracle.degraded)
                    ) {
                        firstFailedOracle = compiled.visual_oracle;
                    }
                }

                for (const mStep of compiled.draft.steps) {
                    replayEntries.push({ missionIdx: mIdx, step: mStep });
                }
            }

            // Stage 4: Fast automatic verification replay + bounded self-heal
            updateHud(this.translate("Stage 4/4: Running fast verification test..."));
            let dryRunPassed = true;
            let dryRunError = null;
            let selfHeals = Number(resumeCheckpoint?.selfHeals ?? 0);
            let lastReplayModule = resumeCheckpoint?.lastReplayModule || null;
            let lastReplayMissionIdx = Number.isInteger(resumeCheckpoint?.lastReplayMissionIdx)
                ? resumeCheckpoint.lastReplayMissionIdx
                : -1;
            const startReplayIdx =
                startPhase === "stage4" && Number.isInteger(resumeCheckpoint?.replayIdx)
                    ? Math.max(0, resumeCheckpoint.replayIdx)
                    : 0;

            for (let i = startReplayIdx; i < replayEntries.length; i++) {
                if (isAborted()) return;
                const entry = replayEntries[i];
                const currentMissionBp = missionSpecs[entry.missionIdx] || bp;
                const mRecorded = missionRecordedValues[entry.missionIdx] || new Map();

                if (entry.missionIdx !== lastReplayMissionIdx) {
                    const targetReplayMod = String(
                        currentMissionBp.module || bp.module || moduleName
                    )
                        .trim()
                        .toLowerCase();
                    const replayApp = findAppForModule(apps, targetReplayMod);
                    if (
                        (lastReplayMissionIdx === -1 || targetReplayMod !== lastReplayModule) &&
                        replayApp?.id &&
                        this.menuService?.selectMenu
                    ) {
                        await dismissOpenOdooModals();
                        await this.menuService.selectMenu(replayApp.id);
                        await new Promise((r) => globalThis.setTimeout(r, 900));
                        if (isAborted()) return;
                        lastReplayModule = targetReplayMod;
                    }
                    lastReplayMissionIdx = entry.missionIdx;
                }

                const mPrefix =
                    missionSpecs.length > 1
                        ? `M${entry.missionIdx + 1}/${missionSpecs.length} · `
                        : "";
                updateHud(
                    `${mPrefix}Dry-Run · ${i + 1}/${replayEntries.length}: ${entry.step.instruction || ""}`
                );
                let stepOk = false;
                for (let attempt = 0; attempt < 2; attempt++) {
                    if (isAborted()) return;
                    const st = replayEntries[i].step;
                    const val =
                        mRecorded.get(st.target?.field) ??
                        mRecorded.get(st.target?.target_key) ??
                        mRecorded.get(st.target?.label);
                    const nextStep = replayEntries[i + 1]?.step || null;
                    const skipSplitAutoClick = Boolean(
                        nextStep?.target?.action === "click" &&
                            (nextStep?.target?.kind === "menu" ||
                                nextStep?.target?.kind === "dropdown_item")
                    );
                    const mayReloadReplay =
                        st?.target?.action === "click" &&
                        isPotentialReloadAction(
                            { model: st?.target?.model },
                            {
                                kind: "button",
                                name: st?.target?.target_key,
                                label: st?.target?.label,
                            }
                        );
                    let replayUnloading = false;
                    const markReplayUnloading = () => {
                        replayUnloading = true;
                    };
                    if (mayReloadReplay) {
                        saveAiCreatorReloadCheckpoint(
                            {
                                phase: "stage4",
                                prompt,
                                moduleName,
                                bp,
                                missionSpecs,
                                missionIdx: missionSpecs.length,
                                stepIdx: 0,
                                replayIdx: i + 1,
                                selfHeals,
                                lastReplayModule,
                                lastReplayMissionIdx,
                                rawSteps: [],
                                history: [],
                                missionRecordedValues: missionRecordedValues.map((m) =>
                                    Array.from(m.entries())
                                ),
                                replayEntries,
                                allCompiledOk,
                                scoreSum,
                                lastOracle,
                                firstFailedOracle,
                                lastModule,
                            },
                            { scopeKey: checkpointScope }
                        );
                        globalThis.window?.addEventListener?.("beforeunload", markReplayUnloading, {
                            once: true,
                        });
                        globalThis.window?.addEventListener?.("pagehide", markReplayUnloading, {
                            once: true,
                        });
                    }
                    try {
                        const ran = await executeCompiledStepInBrowser(st, val, {
                            isAborted,
                            waitLoadingMs: mayReloadReplay ? 20000 : 5000,
                            skipSplitAutoClick,
                        });
                        if (mayReloadReplay) {
                            if (ran !== false && !replayUnloading) {
                                await new Promise((r) => globalThis.setTimeout(r, 1200));
                            }
                            globalThis.window?.removeEventListener?.(
                                "beforeunload",
                                markReplayUnloading
                            );
                            globalThis.window?.removeEventListener?.(
                                "pagehide",
                                markReplayUnloading
                            );
                            if (!replayUnloading) {
                                clearAiCreatorReloadCheckpoint({ scopeKey: checkpointScope });
                            }
                        }
                        if (isAborted() || ran === false || replayUnloading) return;
                        stepOk = true;
                        break;
                    } catch (err) {
                        if (mayReloadReplay) {
                            globalThis.window?.removeEventListener?.(
                                "beforeunload",
                                markReplayUnloading
                            );
                            globalThis.window?.removeEventListener?.(
                                "pagehide",
                                markReplayUnloading
                            );
                            if (!replayUnloading) {
                                clearAiCreatorReloadCheckpoint({ scopeKey: checkpointScope });
                            }
                        }
                        if (replayUnloading) return;
                        if (attempt >= 1 || selfHeals >= 3) {
                            dryRunError = err?.message || String(err);
                            break;
                        }
                        removeBlueCursor();
                        removeCreatorHudPill();
                        const healObs = await observeOdooScreenForCreator({
                            includeScreenshot: true,
                            currentModel: this.state.currentContext?.model || null,
                        });
                        if (isAborted()) return;
                        let missionLocalIdx = 0;
                        let currentMissionStepCount = 0;
                        for (let j = 0; j < replayEntries.length; j += 1) {
                            if (replayEntries[j].missionIdx === entry.missionIdx) {
                                if (j < i) missionLocalIdx += 1;
                                currentMissionStepCount += 1;
                            }
                        }
                        const healRes = await rpc("/ai_chat/recording_drafts/ai_creator/heal_step", {
                            blueprint: currentMissionBp,
                            failed_step_index: Math.min(missionLocalIdx, 20),
                            failed_step: st,
                            failure_reason: err?.message || String(err),
                            observation: healObs,
                        });
                        if (isAborted()) return;
                        const heal =
                            healRes?.data && typeof healRes.data === "object" ? healRes.data : healRes;
                        if (
                            heal?.strategy === "visual_already_satisfied" ||
                            heal?.strategy === "mark_optional_and_skip"
                        ) {
                            selfHeals += 1;
                            if (heal.patched_step) {
                                replayEntries[i] = {
                                    missionIdx: entry.missionIdx,
                                    step: heal.patched_step,
                                };
                            }
                            stepOk = true;
                            break;
                        } else if (heal?.strategy === "remap_target" && heal.patched_step) {
                            selfHeals += 1;
                            replayEntries[i] = {
                                missionIdx: entry.missionIdx,
                                step: heal.patched_step,
                            };
                        } else if (
                            heal?.strategy === "insert_prerequisite_step" &&
                            heal.prerequisite_step &&
                            currentMissionStepCount < 20
                        ) {
                            selfHeals += 1;
                            const pre = heal.prerequisite_step;
                            const preVal =
                                mRecorded.get(pre.target?.field) ??
                                mRecorded.get(pre.target?.target_key) ??
                                mRecorded.get(pre.target?.label);
                            await executeCompiledStepInBrowser(pre, preVal, { isAborted });
                            replayEntries.splice(i, 0, {
                                missionIdx: entry.missionIdx,
                                step: pre,
                            });
                            i += 1;
                        } else {
                            dryRunError = heal?.reason || err?.message || String(err);
                            break;
                        }
                    }
                }
                if (!stepOk) {
                    dryRunPassed = false;
                    break;
                }
            }

            // Hydrate final (potentially healed) draft cleanly into Recorder
            const normalizedEntries = assignUniqueReplayStepIds(replayEntries);
            const rawBpMod = String(bp.module || "").trim().toLowerCase();
            const firstMissionMod = String(missionSpecs[0]?.module || "").trim().toLowerCase();
            const resolvedDraftModule =
                rawBpMod && rawBpMod !== "general"
                    ? rawBpMod
                    : firstMissionMod && firstMissionMod !== "general"
                      ? firstMissionMod
                      : moduleName;
            const hydrated = this._hydrateAiCreatorDraftIntoRecorder({
                recording_id: bp.recording_id || undefined,
                title: bp.title,
                module: resolvedDraftModule,
                steps: normalizedEntries.map((e) => e.step),
            });
            let appliedMissionCount = 1;
            if (hydrated && missionSpecs.length >= 2) {
                const reconciled = reconcileHydratedMissionSplits(
                    missionSpecs,
                    normalizedEntries,
                    hydrated.steps || [],
                    resolvedDraftModule
                );
                const candidateSplit = reconciled
                    ? {
                          ...reconciled,
                          reason: this.translate("AI Creator multi-mission path"),
                      }
                    : null;
                if (
                    candidateSplit &&
                    this._validateMissionSplitPartition(candidateSplit, hydrated.steps || []).valid
                ) {
                    this.state.recorderMissionSplit = candidateSplit;
                    appliedMissionCount = candidateSplit.missions.length;
                } else {
                    const fallbackSplit = this._buildFallbackMissionSplit(hydrated.steps || []);
                    if (fallbackSplit) {
                        this.state.recorderMissionSplit = fallbackSplit;
                        appliedMissionCount = fallbackSplit.missions.length;
                    }
                }
            }

            await dismissOpenOdooModals();
            clearAiCreatorReloadCheckpoint({ scopeKey: checkpointScope });
            removeBlueCursor();
            removeCreatorHudPill();
            clearCreatorDomMarkers();
            const avgScore = Math.round(scoreSum / Math.max(1, missionSpecs.length));
            const verified = allCompiledOk && dryRunPassed;
            this.state.aiCreatorRunResult = {
                ok: allCompiledOk,
                verified,
                quality_score: avgScore,
                steps_count: normalizedEntries.length,
                missions_count: appliedMissionCount,
                visual_oracle: firstFailedOracle || lastOracle,
                dry_run_passed: dryRunPassed,
                dry_run_error: dryRunError,
            };
            this._saveCurrentDraftToRecent({ source: "ai_creator", verified });
            this.state.recorderTab = "record";
            this.state.recorderReviewTab = false;
            this.state.showRecorderPanel = true;
            await this.showSidebar();
            this.notification?.add?.(
                verified
                    ? this.translate("AI Exercise created & verified! Loaded into Recorder.")
                    : this.translate("AI Exercise created and loaded into Recorder (review steps)."),
                { type: verified ? "success" : "warning" }
            );
        } catch (err) {
            await dismissOpenOdooModals();
            clearAiCreatorReloadCheckpoint({ scopeKey: checkpointScope });
            removeBlueCursor();
            removeCreatorHudPill();
            clearCreatorDomMarkers();
            if (!isAborted()) {
                this.state.aiCreatorError =
                    err?.message || this.translate("Failed to reach AI Exercise Creator.");
                await this.showSidebar();
            }
        } finally {
            if (seq === this._aiCreatorRequestSeq) {
                removeBlueCursor();
                removeCreatorHudPill();
                clearCreatorDomMarkers();
                if (!this._isUnmounted) {
                    this.state.aiCreatorLoading = false;
                    this.state.aiCreatorRunning = false;
                    this.state.aiCreatorStatusText = "";
                }
            }
        }
    }

    async generateAiCreatorBlueprint() {
        if (!this.state.canSeeRecorderToggle) return;
        const prompt = String(this.state.aiCreatorPrompt || "").trim();
        if (prompt.length < 4 || this.state.aiCreatorLoading) return;
        const seq = (this._aiCreatorRequestSeq = (this._aiCreatorRequestSeq || 0) + 1);
        this.state.aiCreatorLoading = true;
        this.state.aiCreatorError = "";
        this.state.aiCreatorBlueprint = null;
        try {
            const moduleName =
                String(this.state.aiCreatorModule || "").trim().toLowerCase() ||
                this._detectActiveAiCreatorModule() ||
                "general";
            const res = await rpc("/ai_chat/recording_drafts/ai_creator/plan", {
                prompt,
                module: moduleName,
                max_steps: 10,
                mission_mode: "auto",
            });
            if (this._isUnmounted || seq !== this._aiCreatorRequestSeq) return;
            const bp = res?.blueprint || res?.data?.blueprint || null;
            if (!bp) {
                this.state.aiCreatorError =
                    res?.error ||
                    res?.detail ||
                    res?.data?.detail ||
                    this.translate("Could not generate exercise blueprint.");
                return;
            }
            this.state.aiCreatorBlueprint = bp;
        } catch (err) {
            if (this._isUnmounted || seq !== this._aiCreatorRequestSeq) return;
            this.state.aiCreatorError =
                err?.message || this.translate("Failed to reach AI Exercise Creator.");
        } finally {
            if (!this._isUnmounted && seq === this._aiCreatorRequestSeq) {
                this.state.aiCreatorLoading = false;
            }
        }
    }

    applyAiCreatorBlueprintToRecorder() {
        const bp = this.state.aiCreatorBlueprint;
        if (!this.state.canSeeRecorderToggle || !bp) return;
        if (this.state.recorderStatus === "recording") {
            this.notification?.add?.(
                this.translate("Stop the active recording before loading a blueprint."),
                { type: "warning" }
            );
            return;
        }
        if (!(this.state.recorderModuleOptions || []).length) {
            this._loadRecorderModuleOptions();
        }
        this.state.recorderTitle = bp.title || this.state.recorderTitle;
        const normalizedMod = String(bp.module || "").trim().toLowerCase();
        const apps = this.menuService?.getApps?.() || [];
        let matchedApp = null;
        if (normalizedMod && normalizedMod !== "general") {
            const options = this.state.recorderModuleOptions || [];
            if (options.some((opt) => opt.value === normalizedMod)) {
                this.state.recorderModule = normalizedMod;
                matchedApp = findAppForModule(apps, normalizedMod);
            } else {
                matchedApp = findAppForModule(apps, normalizedMod);
                const appMod = extractModuleFromApp(matchedApp);
                if (appMod && options.some((opt) => opt.value === appMod)) {
                    this.state.recorderModule = appMod;
                }
            }
        }
        if (this.state.recorderStatus === "paused") {
            const selectedApp =
                matchedApp || findAppForModule(apps, this.state.recorderModule);
            this.aiRecorder?.syncSessionMeta?.({
                title: this.state.recorderTitle,
                module: this.state.recorderModule,
                moduleRootXmlid: selectedApp?.xmlid || null,
            });
        }
        this.state.recorderTab = "record";
        this.state.recorderReviewTab = false;
        this.notification?.add?.(
            this.translate("Blueprint loaded into Recorder. Ready to record or verify!"),
            { type: "success" }
        );
    }

    get explorerModules() {
        return extractExerciseExplorerModules(this.state.explorerExercises || []);
    }

    get filteredExplorerExercises() {
        return filterExercisesForExplorer(this.state.explorerExercises || [], {
            query: this.state.explorerQuery,
            module: this.state.explorerModuleFilter,
            status:
                this.state.explorerScopeFilter === "global"
                    ? ""
                    : this.state.explorerStatusFilter,
            scope: this.state.explorerUsingFallback ? "" : this.state.explorerScopeFilter,
            formatModuleLabel: (mod) => this.formatExplorerModuleLabel(mod),
        });
    }

    async onExplorerScopeChange(scope) {
        const nextScope = scope === "global" || scope === "all" ? scope : "tenant";
        if (this.state.explorerScopeFilter === nextScope) return;
        this.state.explorerScopeFilter = nextScope;
        if (nextScope === "global") {
            this.state.explorerStatusFilter = "published";
        }
        this.state.explorerSelectedId = null;
        this.state.explorerDetail = null;
        this.state.explorerConfirmDeleteId = null;
        await this.loadExplorerExercises();
    }

    async onExplorerStatusChange(ev) {
        const nextStatus = ev?.target?.value || "published";
        this.state.explorerStatusFilter = nextStatus;
        this.state.explorerSelectedId = null;
        this.state.explorerDetail = null;
        this.state.explorerConfirmDeleteId = null;
        if (!this.state.explorerUsingFallback) {
            await this.loadExplorerExercises();
        }
    }

    async loadExplorerExercises() {
        if (!this.state.canSeeRecorderToggle) return;
        const seq = (this._explorerLoadSeq = (this._explorerLoadSeq || 0) + 1);
        this.state.explorerLoading = true;
        this.state.explorerConfirmDeleteId = null;
        try {
            const scope = this.state.explorerScopeFilter || "tenant";
            const statusFilter =
                scope === "global"
                    ? "published"
                    : this.state.explorerStatusFilter || "published";
            const params = { scope };
            if (statusFilter === "all") {
                params.status = "all";
            } else if (statusFilter) {
                params.status = statusFilter;
            }
            const result = await rpc("/ai_chat/exercises/list", params);
            if (seq !== this._explorerLoadSeq) return;
            if (result?.ok) {
                const rawItems = Array.isArray(result?.data?.items)
                    ? result.data.items
                    : Array.isArray(result?.data)
                      ? result.data
                      : [];
                this.state.explorerExercises = rawItems
                    .map((item) => normalizeExerciseExplorerItem(item, { source: "exercise" }))
                    .filter(Boolean);
                this.state.explorerUsingFallback = false;
                if (
                    this.state.explorerModuleFilter &&
                    !this.explorerModules.includes(this.state.explorerModuleFilter)
                ) {
                    this.state.explorerModuleFilter = "";
                }
                return;
            }

            // Graceful fallback while backend /exercises endpoint is not deployed yet:
            // list the creator's own drafts (+ pending review queue for reviewers/admins).
            const fallbackItems = [];
            const seen = new Set();
            const addUnique = (raw, source) => {
                const norm = normalizeExerciseExplorerItem(raw, { source });
                if (norm && !seen.has(norm.id)) {
                    seen.add(norm.id);
                    fallbackItems.push(norm);
                }
            };
            const ownDrafts = await rpc("/ai_chat/recording_drafts/list", {});
            if (seq !== this._explorerLoadSeq) return;
            for (const item of ownDrafts?.data?.items || []) {
                addUnique(item, "draft");
            }
            if (this.state.canReviewRecordings) {
                const reviewDrafts = await rpc("/ai_chat/recording_drafts/review_list", {});
                if (seq !== this._explorerLoadSeq) return;
                for (const item of reviewDrafts?.data?.items || []) {
                    addUnique(item, "draft");
                }
            }
            this.state.explorerExercises = fallbackItems;
            this.state.explorerUsingFallback = true;
        } catch (err) {
            if (seq !== this._explorerLoadSeq) return;
            this.notification.add(
                err?.message || _t("Could not load exercises."),
                { type: "danger" }
            );
        } finally {
            if (seq === this._explorerLoadSeq) {
                this.state.explorerLoading = false;
            }
        }
    }

    async inspectExplorerExercise(item) {
        if (!item?.id) return;
        if (this.state.explorerSelectedId === item.id && this.state.explorerDetail) {
            this.state.explorerSelectedId = null;
            this.state.explorerDetail = null;
            this.state.explorerConfirmDeleteId = null;
            return;
        }
        this.state.explorerSelectedId = item.id;
        this.state.explorerConfirmDeleteId = null;
        this.state.explorerDetailLoading = true;
        try {
            if (item.source === "exercise" && !this.state.explorerUsingFallback) {
                const result = await rpc("/ai_chat/exercises/detail", { exercise_id: item.id });
                if (result?.ok && result.data) {
                    const mergedRaw = {
                        scope: item.scope,
                        read_only: item.readOnly,
                        can_edit: item.canEdit,
                        can_delete: item.canDelete,
                        ...result.data,
                    };
                    const norm = normalizeExerciseExplorerItem(mergedRaw, { source: "exercise" });
                    this.state.explorerDetail = norm || item;
                    return;
                }
            } else if (this.state.canReviewRecordings && item.recordingId) {
                const result = await rpc("/ai_chat/recording_drafts/review_detail", {
                    recording_id: item.recordingId,
                    author_id: item.authorId,
                });
                if (result?.ok && result.data) {
                    const norm = normalizeExerciseExplorerItem(result.data, { source: "draft" });
                    this.state.explorerDetail = norm || item;
                    return;
                }
            }
            this.state.explorerDetail = item;
        } catch {
            this.state.explorerDetail = item;
        } finally {
            this.state.explorerDetailLoading = false;
        }
    }

    async tryExplorerExercise(item) {
        if (!item?.id || this.state.explorerTryingId) return;
        this.state.explorerTryingId = item.id;
        try {
            if (item.status === "published") {
                const prompt = String(item.title || "").trim();
                if (!prompt) return;
                this.state.showRecorderPanel = false;
                this.state.showProgressPanel = false;
                await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
                window.dispatchEvent(new Event("resize"));
                await this._launchOnboardingExercise({
                    title: prompt,
                    prompt,
                    exerciseCode: item.exerciseCode || item.id,
                });
                return;
            }
            if (item.canEdit) {
                await this.editExplorerExercise(item);
                if ((this.state.recorderSteps || []).length > 0) {
                    await this.onRecorderStartDryRun();
                }
            }
        } catch (err) {
            this.notification?.add?.(
                err?.message || _t("Could not start exercise."),
                { type: "danger" }
            );
        } finally {
            this.state.explorerTryingId = null;
        }
    }

    async editExplorerExercise(item = null) {
        const target = item || this.state.explorerDetail;
        if (!this.state.canSeeRecorderToggle || !target) return;
        if (target.readOnly || !target.canEdit) return;

        let fullItem = target;
        if (!Array.isArray(fullItem.steps) || !fullItem.steps.length) {
            await this.inspectExplorerExercise(target);
            fullItem = this.state.explorerDetail || target;
        }
        if (fullItem.readOnly || !fullItem.canEdit) return;

        const hydrated = hydrateDraftForEditing({
            recording_id: fullItem.recordingId || fullItem.id,
            title: fullItem.title,
            module: fullItem.module,
            steps: fullItem.steps || [],
        });
        if (!hydrated) return;

        this._clearReferenceCaptureTimers();
        this.onRecorderStopDryRun();
        this._polishRequestSeq += 1;
        this.state.recorderPolishing = false;
        this.state.recorderPrePolishSnapshot = null;
        this.state.recorderMissionSplit = null;
        this.state.recorderExpandedHintStepIds = [];
        this._editedDuringPolishStepIds = new Set();

        const apps = this.menuService?.getApps?.() || [];
        const selectedApp = findAppForModule(apps, hydrated.module);

        this.aiRecorder.loadDraftSession({
            sessionId: hydrated.recordingId,
            title: hydrated.title,
            module: hydrated.module,
            moduleRootXmlid: selectedApp?.xmlid || null,
            steps: hydrated.steps,
        });

        this.state.recorderStatus = "paused";
        this.state.recorderSessionId = hydrated.recordingId;
        this._editingExerciseId =
            fullItem.source === "exercise" && !this.state.explorerUsingFallback ? fullItem.id : null;
        this._editingReviewDraft =
            fullItem.source === "draft"
                ? { recordingId: hydrated.recordingId, authorId: fullItem.authorId || null }
                : null;
        this.state.recorderTitle = hydrated.title;
        this.state.recorderModule = hydrated.module;
        this.state.recorderSteps = hydrated.steps;
        this.state.selectedRecorderStepIds = [];
        this._lastSelectedRecorderStepId = null;
        this.state.recorderUndoStack = [];
        this.state.recorderInsertAt = null;
        this.state.recorderInsertCapturing = false;
        this.state.recorderRecentInsertedStepId = null;
        this.state.dismissedSuspectKeys = [];
        this.state.dismissedBlockSuggestionIds = [];
        this.state.recorderStepIndex = hydrated.steps.length;
        this.state.recorderPicked = null;
        this.state.recorderNote = "";
        this.state.recorderFeed = [];
        this.state.recorderTab = "record";
        this.state.recorderReviewTab = false;
        this.state.reviewDetail = null;
        this.state.reviewComment = "";

        this.notification.add(
            _t("Loaded exercise into Recorder. Edit steps and save to update it."),
            { type: "info" }
        );
    }

    onExplorerRequestDelete(exerciseId) {
        if (!exerciseId) return;
        const found = (this.state.explorerExercises || []).find((ex) => ex.id === exerciseId);
        if (found && (found.readOnly || !found.canDelete)) return;
        this.state.explorerConfirmDeleteId =
            this.state.explorerConfirmDeleteId === exerciseId ? null : exerciseId;
    }

    async onExplorerConfirmDelete(item) {
        if (!item?.id || item.readOnly || !item.canDelete || this.state.explorerDeletingId) return;
        this.state.explorerDeletingId = item.id;
        try {
            let result;
            if (item.source === "exercise" && !this.state.explorerUsingFallback) {
                result = await rpc("/ai_chat/exercises/delete", { exercise_id: item.id });
            } else if (this.state.canReviewRecordings && item.recordingId) {
                result = await rpc("/ai_chat/recording_drafts/review_decision", {
                    recording_id: item.recordingId,
                    decision: "rejected",
                    comment: "Deleted from Exercises panel",
                    author_id: item.authorId,
                });
            } else {
                this.notification.add(
                    _t("Delete requires the backend /exercises endpoint or reviewer permission."),
                    { type: "warning" }
                );
                return;
            }
            if (result?.error) {
                this.notification.add(result.error, { type: "danger" });
                return;
            }
            this.state.explorerExercises = (this.state.explorerExercises || []).filter(
                (ex) => ex.id !== item.id
            );
            if (this.state.explorerSelectedId === item.id) {
                this.state.explorerSelectedId = null;
                this.state.explorerDetail = null;
            }
            this.state.explorerConfirmDeleteId = null;
            this.notification.add(_t("Exercise deleted."), { type: "success" });
        } catch (err) {
            this.notification.add(
                err?.message || _t("Could not delete exercise."),
                { type: "danger" }
            );
        } finally {
            this.state.explorerDeletingId = null;
        }
    }

    async loadReviewQueue() {
        if (!this.state.canReviewRecordings) return;
        this.state.reviewLoading = true;
        try {
            const result = await rpc("/ai_chat/recording_drafts/review_list", {
                review_status: "pending_review",
            });
            if (result?.error) {
                this.notification.add(result.error, { type: "danger" });
                return;
            }
            const queue = Array.isArray(result?.data) ? result.data : [];
            this.state.reviewQueue = queue;
            const openId = this.state.reviewDetail?.draft?.recording_id;
            if (openId && !queue.some((item) => item.recording_id === openId)) {
                this.state.reviewDetail = null;
                this.state.reviewComment = "";
            }
        } catch (err) {
            this.notification.add(
                err?.message || _t("Could not load review queue."),
                { type: "danger" }
            );
        } finally {
            this.state.reviewLoading = false;
        }
    }

    async inspectReviewDraft(recordingId, authorId) {
        if (!this.state.canReviewRecordings) return;
        this.state.reviewLoading = true;
        try {
            const result = await rpc("/ai_chat/recording_drafts/review_detail", {
                recording_id: recordingId,
                author_id: authorId,
            });
            if (result?.error) {
                this.notification.add(result.error, { type: "danger" });
                return;
            }
            this.state.reviewDetail = result?.data || null;
            this.state.reviewComment = "";
        } catch (err) {
            this.notification.add(
                err?.message || _t("Could not load draft details."),
                { type: "danger" }
            );
        } finally {
            this.state.reviewLoading = false;
        }
    }

    async submitReviewDecision(decision) {
        const detail = this.state.reviewDetail;
        if (!this.state.canReviewRecordings || !detail?.draft?.recording_id) return;
        this.state.reviewLoading = true;
        try {
            const result = await rpc("/ai_chat/recording_drafts/review_decision", {
                recording_id: detail.draft.recording_id,
                author_id: detail.author_id,
                decision,
                comment: (this.state.reviewComment || "").trim() || null,
            });
            if (result?.error) {
                this.notification.add(result.error, { type: "danger" });
                return;
            }
            if (decision === "approved") {
                const publishStatus = String(result?.data?.publish_status || "").trim();
                const publishError = String(result?.data?.publish_error || "").trim() || null;
                if (publishStatus === "chroma_failed" || publishStatus === "publish_failed") {
                    this.state.reviewPublishFailure = {
                        recording_id: detail.draft.recording_id,
                        author_id: detail.author_id,
                        title: detail.draft.title || detail.draft.recording_id,
                        publish_status: publishStatus,
                        publish_error: publishError,
                    };
                    this.notification.add(
                        publishStatus === "chroma_failed"
                            ? _t(
                                  "Exercise approved, but search indexing failed. Click Retry Publish to index it for learners."
                              )
                            : _t(
                                  "Exercise approved, but publishing failed. Click Retry Publish to try again."
                              ),
                        { type: "warning" }
                    );
                } else {
                    if (
                        this.state.reviewPublishFailure?.recording_id ===
                        detail.draft.recording_id
                    ) {
                        this.state.reviewPublishFailure = null;
                    }
                    this.notification.add(_t("Exercise approved for same-tenant learners."), {
                        type: "success",
                    });
                }
            } else {
                if (this.state.reviewPublishFailure?.recording_id === detail.draft.recording_id) {
                    this.state.reviewPublishFailure = null;
                }
                this.notification.add(_t("Exercise rejected."), { type: "success" });
            }
            this.state.reviewDetail = null;
            this.state.reviewComment = "";
            await this.loadReviewQueue();
        } catch (err) {
            this.notification.add(
                err?.message || _t("Could not submit review decision."),
                { type: "danger" }
            );
        } finally {
            this.state.reviewLoading = false;
        }
    }

    dismissReviewPublishFailure() {
        this.state.reviewPublishFailure = null;
    }

    onRecorderTitleInput(ev) {
        this.state.recorderTitle = ev.target.value;
        if (this.state.recorderStatus !== "idle") {
            this.aiRecorder?.syncSessionMeta?.({ title: this.state.recorderTitle });
        }
    }

    onRecorderModuleChange(ev) {
        this.state.recorderModule = ev.target.value;
        if (this.state.recorderStatus !== "idle") {
            const apps = this.menuService?.getApps?.() || [];
            const selectedApp = findAppForModule(apps, this.state.recorderModule);
            this.aiRecorder?.syncSessionMeta?.({
                module: this.state.recorderModule,
                moduleRootXmlid: selectedApp?.xmlid || null,
            });
        }
    }

    editReviewDraft(detail = null) {
        const targetDetail = detail || this.state.reviewDetail;
        if (!this.state.canSeeRecorderToggle || !targetDetail?.draft) return;

        const hydrated = hydrateDraftForEditing(targetDetail.draft);
        if (!hydrated) return;

        this._clearReferenceCaptureTimers();
        this.onRecorderStopDryRun();
        this._polishRequestSeq += 1;
        this.state.recorderPolishing = false;
        this.state.recorderPrePolishSnapshot = null;
        this.state.recorderMissionSplit = null;
        this.state.recorderExpandedHintStepIds = [];
        this._editedDuringPolishStepIds = new Set();

        const apps = this.menuService?.getApps?.() || [];
        const selectedApp = findAppForModule(apps, hydrated.module);

        this.aiRecorder.loadDraftSession({
            sessionId: hydrated.recordingId,
            title: hydrated.title,
            module: hydrated.module,
            moduleRootXmlid: selectedApp?.xmlid || null,
            steps: hydrated.steps,
        });

        this.state.recorderStatus = "paused";
        this.state.recorderSessionId = hydrated.recordingId;
        this._editingReviewDraft = {
            recordingId: hydrated.recordingId,
            authorId: targetDetail.author_id || null,
        };
        this.state.recorderTitle = hydrated.title;
        this.state.recorderModule = hydrated.module;
        this.state.recorderSteps = hydrated.steps;
        this.state.selectedRecorderStepIds = [];
        this._lastSelectedRecorderStepId = null;
        this.state.recorderUndoStack = [];
        this.state.recorderInsertAt = null;
        this.state.recorderInsertCapturing = false;
        this.state.recorderRecentInsertedStepId = null;
        this.state.dismissedSuspectKeys = [];
        this.state.dismissedBlockSuggestionIds = [];
        this.state.recorderStepIndex = hydrated.steps.length;
        this.state.recorderPicked = null;
        this.state.recorderNote = "";
        this.state.recorderFeed = [];
        this.state.recorderTab = "record";
        this.state.recorderReviewTab = false;
        this.state.reviewDetail = null;
        this.state.reviewComment = "";

        this.notification.add(
            _t("Loaded recording into Recorder. Edit steps and click Save for later review to update it."),
            { type: "info" }
        );
    }

    async retryReviewPublish(target = null) {
        const failure = target || this.state.reviewPublishFailure;
        if (!this.state.canReviewRecordings || !failure?.recording_id) return;
        this.state.reviewLoading = true;
        try {
            const result = await rpc("/ai_chat/recording_drafts/review_publish", {
                recording_id: failure.recording_id,
                author_id: failure.author_id,
            });
            if (result?.error) {
                this.notification.add(result.error, { type: "danger" });
                return;
            }
            const publishStatus = String(result?.data?.publish_status || "").trim();
            const publishError = String(result?.data?.publish_error || "").trim() || null;
            if (publishStatus === "chroma_failed" || publishStatus === "publish_failed") {
                this.state.reviewPublishFailure = {
                    ...failure,
                    publish_status: publishStatus,
                    publish_error: publishError,
                };
                this.notification.add(
                    publishStatus === "chroma_failed"
                        ? _t("Retry completed, but search indexing still failed.")
                        : _t("Publish retry failed."),
                    { type: "warning" }
                );
                return;
            }
            this.state.reviewPublishFailure = null;
            this.notification.add(_t("Exercise published and indexed for same-tenant learners."), {
                type: "success",
            });
            await this.loadReviewQueue();
        } catch (err) {
            this.notification.add(
                err?.message || _t("Could not retry exercise publishing."),
                { type: "danger" }
            );
        } finally {
            this.state.reviewLoading = false;
        }
    }

    onRecorderClearPick() {
        this.state.recorderPicked = null;
    }

    async onRecorderPick() {
        if (this.state.recorderStatus === "idle" || this.state.recorderPicking) return;

        this.state.recorderPicking = true;
        await this.hideSidebar();
        document.body.classList.add("o_ai_pick_mode");

        try {
            const picked = await this.aiRecorder.pickTarget({ timeoutMs: 30000 });
            if (picked) this.state.recorderPicked = picked;
        } catch (e) {
            console.warn("[ai_recorder] pick failed:", e);
        } finally {
            document.body.classList.remove("o_ai_pick_mode");
            await this.showSidebar();
            this.state.recorderPicking = false;
        }
    }

    _getBsOffcanvasClass() {
        return window.bootstrap?.Offcanvas || null;
    }

    _getBsOffcanvasInstance({ create = false } = {}) {
        const el = this._getOffcanvasEl();
        const Offcanvas = this._getBsOffcanvasClass();
        if (!el || !Offcanvas) return null;

        const opts = { backdrop: true, keyboard: true, scroll: false };
        return create ? Offcanvas.getOrCreateInstance(el, opts) : Offcanvas.getInstance(el);
    }

    _disposeBsOffcanvas() {
        const inst = this._getBsOffcanvasInstance({ create: false });
        if (!inst) return;
        try {
            inst.dispose();
        } catch (e) {}
    }

    _pushSavedStepToFeed(stepPayload) {
        const item = {
            _id: stepPayload.step_id,
            event_type: "STEP_SAVED",
            target: stepPayload.target || "(instruction only)",
            timestamp: stepPayload.timestamp,
            note: stepPayload.instruction || "",
        };
        this.state.recorderFeed = [item, ...(this.state.recorderFeed || [])].slice(0, 60);
    }

    async onRecorderSaveStep() {
        if (this.state.recorderStatus === "idle") return;

        const instruction = (this.state.recorderNote || "").trim();
        const picked = this.state.recorderPicked || null;

        if (!instruction && !picked) {
            this.notification.add(_t("Add an instruction or pick an element first."), { type: "warning" });
            return;
        }

        const stepIndex = (this.state.recorderStepIndex || 0) + 1;
        const stepId = crypto?.randomUUID?.() || `${Date.now()}_${Math.random().toString(16).slice(2, 8)}`;

        const payload = {
            recorder_session_id: this.state.recorderSessionId,
            step_id: stepId,
            step_index: stepIndex,
            timestamp: new Date().toISOString(),
            instruction: instruction || "",
            target: picked?.target_key || null,
            target_meta: picked || null,
            context: this.state.currentContext || null,
        };

        const dedupeKey = [payload.recorder_session_id, payload.step_index, payload.target || "", payload.instruction || ""].join("|");
        if (this._savedStepHashes.has(dedupeKey)) {
            this.notification.add(_t("Duplicate step ignored."), { type: "warning" });
            return;
        }
        this._savedStepHashes.add(dedupeKey);

        try {
            await this.aiWs.sendEvent({
                type: "exercise_step",
                event_name: "step_saved",
                event_data: payload,
            });

            this._pushSavedStepToFeed(payload);
            const builtStep = picked?.draft_step
                ? {
                      ...picked.draft_step,
                      id: stepId,
                      instruction: instruction || picked.draft_step.instruction || buildPickedStepInstruction(picked),
                  }
                : {
                      id: stepId,
                      instruction: instruction || buildPickedStepInstruction(picked),
                      is_optional: false,
                      optional_group: null,
                      target: {
                          action: "click",
                          model: this.state.currentContext?.model || null,
                          field: picked?.name || null,
                          target_key: picked?.target_key || null,
                      },
                      ...(picked?.nav ? { nav: picked.nav } : {}),
                  };
            const targetInsertIdx = Number.isInteger(this.state.recorderInsertAt)
                ? this.state.recorderInsertAt
                : null;
            const inserted = insertStepsAt(this.state.recorderSteps || [], [builtStep], targetInsertIdx);
            this.state.recorderSteps = inserted.steps;
            this.state.recorderMissionSplit = null;
            if (targetInsertIdx !== null && inserted.insertedCount > 0) {
                this._reconcileDryRunForInsertion(inserted.insertedIndex, inserted.insertedCount);
                this._flashInsertedStep(stepId);
                this.state.recorderInsertAt = this.state.recorderInsertMulti
                    ? Math.min(this.state.recorderSteps.length, inserted.insertedIndex + 1)
                    : null;
            }

            this.state.recorderStepIndex = stepIndex;
            this.state.recorderNote = "";
            this.state.recorderPicked = null;
            this.aiRecorder?.syncSessionMeta?.({
                steps: this.state.recorderSteps,
                feed: this.state.recorderFeed,
                stepIndex: this.state.recorderStepIndex,
                note: this.state.recorderNote,
            });

            this.notification.add(_t("Step saved."), { type: "success" });
        } catch (e) {
            console.warn("[recorder] save step failed:", e);
            this.notification.add(_t("Could not save step to WebSocket."), { type: "danger" });
        }
    }

    _queueTutorMessage(text, timestamp = null, meta = {}) {
        const cleaned = String(text || "").trim();
        if (!cleaned) return;
        const displayText = translateKnownTutorText(cleaned);

        const queue = getTutorPendingQueue();
        const exerciseId = this._normalizeExerciseId(meta.exerciseId);
        const allowExercisePromptWhileActive = !!meta.allowExercisePromptWhileActive;
        const missingModule = meta.missingModule || null;
        const stepKey = meta.stepKey || null;
        const key = `${displayText}__${timestamp || ""}__${exerciseId || ""}__${stepKey || ""}`;

        const alreadyQueued = queue.some((item) => item.key === key);
        if (alreadyQueued) return;

        queue.push({
            key,
            text: displayText,
            timestamp: timestamp || new Date().toISOString(),
            exerciseId,
            stepKey,
            allowExercisePromptWhileActive,
            missingModule,
        });

        if (queue.length > 50) {
            queue.splice(0, queue.length - 50);
        }
    }

    _flushPendingTutorMessages({ preserveScroll: allowPreserveScroll = true } = {}) {
        if (!this.aiChat) return;
        if (!this._isSidebarOpen()) return;

        const queue = getTutorPendingQueue();
        if (!queue.length) return;

        const pending = queue.splice(0, queue.length);
        const failed = [];

        for (const item of pending) {
            const cleaned = String(item.text || "").trim();
            if (!cleaned) continue;
            const displayText = translateKnownTutorText(cleaned);

            if (this._isDuplicateAssistantText(displayText, { stepKey: item.stepKey || null })) {
                if (item.exerciseId) {
                    this._scheduleExerciseActionsForLastMessage(
                        item.exerciseId,
                        80,
                        0,
                        null,
                        { allowWhileActive: !!item.allowExercisePromptWhileActive }
                    );
                }
                continue;
            }

            const preserveScroll =
                allowPreserveScroll && this._shouldPreserveScrollForIncomingMessage();
            const inserted = this._pushAssistantMessageToNlux(displayText, {
                exerciseId: item.exerciseId || null,
                allowExercisePromptWhileActive: !!item.allowExercisePromptWhileActive,
                missingModule: item.missingModule || null,
                preserveScroll,
            });

            if (inserted) {
                this._lastInjectedTutorText = displayText;
                this._lastInjectedTutorAt = Date.now();
                this._lastInjectedTutorStepKey = item.stepKey || null;
            } else {
                failed.push(item);
            }
        }

        if (failed.length) {
            queue.push(...failed);
        }

        requestAnimationFrame(() => {
            this._ensureCopyButtons?.();
            this._installManualSelectionGuard?.();
            this._scheduleConversationReadStateSync?.();
        });
    }

    _isSidebarOpen() {
        const el = this._getOffcanvasEl();
        return !!el?.classList?.contains("show");
    }
    // WS Tutor Push
    _restoreExerciseFromConnectionInfo(info) {
        if (!info || typeof info !== "object") return;
        if (
            info.is_resumed &&
            info.mode === "exercise_active" &&
            info.exercise_id &&
            !this.state.processActive
        ) {
            const restoredFromStorage = this._restoreActiveExerciseSession();
            if (!restoredFromStorage) {
                this.startProcess(info.exercise_id);
            }
            return;
        }

        // Clear stale local exercise state if the backend session is no longer active.
        if (info.mode && info.mode !== "exercise_active") {
            if (this.state.processActive || this._readStoredActiveExercise()) {
                this.completeProcess({ recordCompletion: false });
            }
        }

        if (
            info.is_resumed &&
            info.mode === "awaiting_confirmation" &&
            info.exercise_id &&
            !this.state.processActive
        ) {
            this._pendingConfirmationExerciseId = info.exercise_id;
            this._registerExercisePrompt(info.exercise_id);
            this._scheduleExerciseActionsForLastMessage(info.exercise_id, 80, 1);
        }
    }

    _setupHistoryListener() {
        if (this._historySubscribed) return;

        if (!this._historyReadyPromise) {
            this._historyReadyPromise = new Promise((resolve) => {
                this._resolveHistoryReady = resolve;
            });
            // Never let a slow/failed history fetch block the welcome message forever.
            setTimeout(() => {
                this._resolveHistoryReady?.();
                this._resolveHistoryReady = null;
            }, 4000);
        }

        this._onHistoryLoaded = (ev) => {
            if (!ev || typeof ev !== "object") return;

            if (ev.type === "connection_established") {
                this._restoreExerciseFromConnectionInfo(ev);
                return;
            }

            if (ev.kind !== "history") return;

            const payload = ev.data;
            const sessionId = payload?.session_id;
            const messages = Array.isArray(payload?.messages) ? payload.messages : [];
            if (!sessionId) return;

            if (this._historyRenderedForSessionId === sessionId) {
                this._resolveHistoryReady?.();
                this._resolveHistoryReady = null;
                return;
            }

            this._pendingHistory = { sessionId, messages };
            this._flushPendingHistory();
        };

        this._onHistoryLoadedEvent = (e) =>
            this._onHistoryLoaded({ kind: "history", data: e?.detail });

        try {
            this.aiWs?.subscribe?.(this._onHistoryLoaded);
            this._historySubscribed = true;
        } catch (e) {
            console.warn("[AiSidebar] history subscribe failed:", e);
        }
        window.addEventListener("ai:history_loaded", this._onHistoryLoadedEvent);

        const cachedConn = this.aiWs?.getLastConnectionInfo?.();
        if (cachedConn) {
            this._restoreExerciseFromConnectionInfo(cachedConn);
        }

        const cachedHistory = this.aiWs?.getLastHistory?.();
        if (cachedHistory?.session_id) {
            this._onHistoryLoaded({ kind: "history", data: cachedHistory });
        }
    }

    _flushPendingHistory() {
        const pending = this._pendingHistory;
        if (!pending || !pending.sessionId) return false;

        const { sessionId, messages } = pending;
        if (this._historyRenderedForSessionId === sessionId) {
            this._pendingHistory = null;
            this._resolveHistoryReady?.();
            this._resolveHistoryReady = null;
            return true;
        }

        if (isOnlyGenericWelcomeHistory(messages)) {
            this._historyRenderedForSessionId = sessionId;
            this._pendingHistory = null;
            this._resolveHistoryReady?.();
            this._resolveHistoryReady = null;
            this._ensureEmptyChatSuggestion?.({ refresh: true });
            return true;
        }

        const rendered = this._renderHistory(messages);
        if (!rendered) {
            return false;
        }

        this._historyRenderedForSessionId = sessionId;
        this._pendingHistory = null;
        this._resolveHistoryReady?.();
        this._resolveHistoryReady = null;
        if (this._isSidebarOpen() && !this.state.showRecorderPanel) {
            this._scrollToLatestMessageOnOpen?.();
        }
        return true;
    }

    _teardownHistoryListener() {
        try {
            if (this._onHistoryLoaded) this.aiWs?.unsubscribe?.(this._onHistoryLoaded);
        } catch {}
        if (this._onHistoryLoadedEvent) {
            window.removeEventListener("ai:history_loaded", this._onHistoryLoadedEvent);
        }
        this._onHistoryLoaded = null;
        this._onHistoryLoadedEvent = null;
        this._historySubscribed = false;
    }

    _buildManualSentItem(text) {
        const item = document.createElement("div");
        item.className = "nlux-comp-chatItem nlux-comp-chatItem--sent nlux-comp-chatItem--bubblesLayout";
        item.innerHTML = `<div class="nlux-comp-message"><div class="nlux-markdown-container">${this._escapeHtml(text).replace(/\n/g, "<br/>")}</div></div>`;
        return item;
    }

    _renderHistory(messages) {
        const root = this.chatUiRef?.el;
        if (!root || !Array.isArray(messages) || messages.length === 0) return false;

        this._ensureConversationVisible();

        const segments = root.querySelector(".nlux-chatSegments-container");
        if (!segments) {
            return false;
        }

        this._removeEmptyChatSuggestion();

        const firstExistingNode = segments.firstChild;
        const existingNormalizedTexts = new Set(
            Array.from(
                segments.querySelectorAll(".nlux-comp-chatItem .nlux-markdown-container")
            )
                .map((el) => normalizeAssistantTextForCompare(el?.innerText || el?.textContent || ""))
                .filter(Boolean)
        );

        const fragment = document.createDocumentFragment();
        let addedCount = 0;

        for (const entry of messages) {
            const text = String(entry?.text || "").trim();
            if (!text) continue;
            const normalized = normalizeAssistantTextForCompare(text);
            if (existingNormalizedTexts.has(normalized)) {
                continue;
            }

            const item =
                entry.role === "user"
                    ? this._buildManualSentItem(text)
                    : this._buildManualReceivedItem(
                          this._prepareAssistantDisplayText(text, this._extractCopyTargets(entry))
                      );
            fragment.appendChild(item);
            addedCount += 1;
        }

        if (addedCount > 0) {
            if (firstExistingNode) {
                // Always insert persisted history ABOVE any live NLUX segment that
                // arrived while reconnecting so new messages are never buried.
                segments.insertBefore(fragment, firstExistingNode);
            } else {
                segments.appendChild(fragment);
            }
        }

        if (this._pendingConfirmationExerciseId && !this.state.processActive) {
            const pendingExId = this._pendingConfirmationExerciseId;
            this._pendingConfirmationExerciseId = null;
            this._scheduleExerciseActionsForLastMessage(pendingExId, 40, 1);
        }

        try {
            this._anchorEl = segments.lastElementChild;
            this._startLockToAnchor();
        } catch (_) {}

        requestAnimationFrame(() => {
            this._ensureCopyButtons?.();
            this._installManualSelectionGuard?.();
            this._scrollConversationToBottom?.();
            this._scheduleConversationReadStateSync?.();
            window.dispatchEvent(new Event("resize"));
        });
        return true;
    }

    _setupTutorPushListener() {
        if (this._tutorPushSubscribed) return;

        this._onTutorPush = async (ev) => {
            if (this._historyReadyPromise) {
                try {
                    await this._historyReadyPromise;
                } catch {}
            }

            const msg = ev?.kind ? ev.data : ev;
            if (!msg || typeof msg !== "object") return;

            if (!TUTOR_PUSH_TYPES.has(msg.type)) return;

            const stepTarget = extractTargetHint(msg);
            const stepKey = `${msg.exercise_id || this.state.exerciseId || ""}:${msg.current_step ?? ""}`;
            if (msg.type === "reinforce_push") {
                if (stepTarget) {
                    this.state.activeStepTarget = stepTarget;
                }
                if (this._reinforceStepKey !== stepKey) {
                    this._reinforceStepKey = stepKey;
                    this._reinforceCount = 0;
                }
                this._reinforceCount += 1;
                const autoTarget = stepTarget || this.state.activeStepTarget;
                if (autoTarget && shouldAutoShowTargetHint({ reinforceCount: this._reinforceCount })) {
                    showTargetHintOverlay(autoTarget);
                }
                if (
                    this.state.processActive &&
                    this._visualFallbackTracker?.recordFailureAndShouldTrigger(stepKey)
                ) {
                    this._triggerStudentVisualFallback(stepKey);
                }
            } else if (
                msg.type === "instruction_push" ||
                msg.type === "exercise_completed_push" ||
                msg.type === "welcome_push"
            ) {
                this._reinforceStepKey = stepKey;
                this._reinforceCount = 0;
                this._visualFallbackTracker?.onStepChanged(stepKey);
                hideTargetHintOverlay();
                this.state.hintTarget = null;
                this.state.activeStepTarget = msg.type === "instruction_push" ? (stepTarget || null) : null;
            } else if (stepTarget) {
                this.state.activeStepTarget = stepTarget;
            }

            const text =
                msg.response ||
                msg.message ||
                msg.content ||
                msg.text ||
                "";

            const cleaned = String(text || "").trim();
            if (!cleaned) return;
            const displayText = this._prepareAssistantDisplayText(
                cleaned,
                this._extractCopyTargets(msg)
            );
            const isExerciseCompleted = this._isExerciseCompletedPayload(msg);

            if (
                msg.type === "instruction_push" &&
                this._pendingRedirectStepWaiter &&
                !this._pendingRedirectStepWaiter.settled
            ) {
                const expectedExId = this._normalizeExerciseId(
                    this._pendingRedirectStepWaiter.exerciseId
                );
                const incomingExId = this._normalizeExerciseId(
                    msg.exercise_id || this.state.exerciseId
                );
                if (!expectedExId || !incomingExId || expectedExId === incomingExId) {
                    const waiter = this._pendingRedirectStepWaiter;
                    this._pendingRedirectStepWaiter = null;
                    clearTimeout(waiter.timer);
                    waiter.settled = true;
                    waiter.resolve({ text: displayText, msg });
                    return;
                }
            }

            const allowExercisePromptWhileActive = this._isExerciseResumePromptText(cleaned);
            const incomingExerciseId = this._extractExerciseId(msg);
            const isWelcomePrompt = this._isWelcomePromptPayload(msg);
            let exerciseId = null;

            if (isExerciseCompleted) {
                this.completeProcess({
                    preservePreview: true,
                    completedMessage: cleaned || "",
                });
                const nextMissionId = extractNextExerciseId(msg);
                if (nextMissionId) {
                    exerciseId = this._registerExercisePrompt(nextMissionId);
                }
            } else if (
                isActiveExerciseStepPayload(msg, {
                    allowWhileActive: allowExercisePromptWhileActive,
                })
            ) {
                if (incomingExerciseId && !this.state.processActive) {
                    this.startProcess(incomingExerciseId);
                } else {
                    this._cancelPendingExerciseActions();
                    this._clearStaleExerciseActions();
                    this.state.showButtons = false;
                    if (incomingExerciseId) {
                        this.state.exerciseId = incomingExerciseId;
                    }
                }
            } else if (
                shouldAttachExercisePromptActions(msg, {
                    isExerciseCompleted: false,
                    allowWhileActive: allowExercisePromptWhileActive,
                })
            ) {
                exerciseId = this._registerExercisePrompt(incomingExerciseId, {
                    allowWhileActive: allowExercisePromptWhileActive,
                });
            } else {
                this._cancelPendingExerciseActions();
                this._clearStaleExerciseActions();
            }

            if (
                isWelcomePrompt &&
                !exerciseId &&
                !allowExercisePromptWhileActive &&
                !this.state.processActive &&
                !this._hasRealChatMessages()
            ) {
                if (
                    !this.showOnboardingOverlay &&
                    !this.state.showRecorderPanel &&
                    this._isSidebarOpen?.()
                ) {
                    this._ensureEmptyChatSuggestion({ refresh: true });
                }
                return;
            }

            if (exerciseId && isWelcomePrompt) {
                this._pauseExerciseTimer({ reason: "welcome" });
            }

            const normalized = normalizeAssistantTextForCompare(cleaned);

            console.log("[AI SIDEBAR tutor_push]", {
                type: msg.type,
                cleaned,
                normalized,
                chatReady: !!this.aiChat,
                sidebarOpen: this._isSidebarOpen(),
            });

            const tutorStepKey = buildTutorStepKey(msg, exerciseId || this.state.exerciseId);
            if (this._isDuplicateAssistantText(displayText, { stepKey: tutorStepKey })) {
                if (exerciseId) {
                    this._scheduleExerciseActionsForLastMessage(
                        exerciseId,
                        80,
                        0,
                        null,
                        { allowWhileActive: allowExercisePromptWhileActive }
                    );
                }
                return;
            }

            const preserveScroll = this._shouldPreserveScrollForIncomingMessage();
            this.aiChatStore?.addTutorPush?.(msg, {
                unread: !this._isSidebarOpen() || preserveScroll,
            });

            // Queue the message if chat is not ready or the sidebar is closed.
            if (shouldQueueTutorMessage({ aiChat: this.aiChat, isSidebarOpen: this._isSidebarOpen() })) {
                this._queueTutorMessage(displayText, msg.timestamp, {
                    exerciseId,
                    stepKey: tutorStepKey,
                    allowExercisePromptWhileActive,
                });
                return;
            }

                // Insert the message when the sidebar is open.
            const inserted = this._pushAssistantMessageToNlux(displayText, {
                exerciseId,
                allowExercisePromptWhileActive,
                preserveScroll,
            });

            if (inserted) {
                this._lastInjectedTutorText = displayText;
                this._lastInjectedTutorAt = Date.now();
                this._lastInjectedTutorStepKey = tutorStepKey;
            } else {
                // Keep the message if insertion fails.
                this._queueTutorMessage(displayText, msg.timestamp, {
                    exerciseId,
                    stepKey: tutorStepKey,
                    allowExercisePromptWhileActive,
                });
            }
        };

        try {
            this.aiWs?.subscribe?.(this._onTutorPush);
            this._tutorPushSubscribed = true;
        } catch (e) {
            console.warn("[AiSidebar] aiWs.subscribe failed:", e);
        }
    }

    _teardownTutorPushListener() {
        try {
            if (this._onTutorPush) this.aiWs?.unsubscribe?.(this._onTutorPush);
        } catch {}
        this._onTutorPush = null;
    }

    _pushAssistantMessageToNlux(text, options = {}) {
        if (!this.aiChat) return false;
        const displayText = translateKnownTutorText(text);

        const allowExercisePromptWhileActive = !!options.allowExercisePromptWhileActive;
        const missingModule = options.missingModule || null;
        const preserveScroll = !!options.preserveScroll;
        const preservedScrollTop = preserveScroll ? this._captureConversationScrollTop() : null;
        const exerciseId = this._registerExercisePrompt(options.exerciseId, {
            allowWhileActive: allowExercisePromptWhileActive,
        });

        this._ensureConversationVisible();
        const receivedCountBefore = this._getReceivedMessageCount();

        // First, try the direct NLUX API.
        if (typeof this.aiChat.addMessage === "function") {
            try {
                const scheduleVersion =
                    !missingModule && exerciseId ? ++this._exerciseActionsScheduleVersion : null;
                this.aiChat.addMessage({
                    role: "assistant",
                    content: displayText,
                });

                requestAnimationFrame(() => {
                    if (preserveScroll) {
                        this._restoreConversationScrollTop(preservedScrollTop);
                    }
                    this._scheduleConversationReadStateSync();
                    if (missingModule) {
                        this._scheduleMissingModuleCardForLastMessage(
                            missingModule,
                            80,
                            receivedCountBefore + 1
                        );
                    } else if (
                        exerciseId &&
                        scheduleVersion === this._exerciseActionsScheduleVersion
                    ) {
                        this._scheduleExerciseActionsForLastMessage(
                            exerciseId,
                            80,
                            receivedCountBefore + 1,
                            scheduleVersion,
                            { allowWhileActive: allowExercisePromptWhileActive }
                        );
                    }
                    this._ensureCopyButtons?.();
                    this._installManualSelectionGuard?.();
                });

                return true;
            } catch (e) {
                console.warn("[AiSidebar] aiChat.addMessage failed:", e);
            }
        }

        // Next, try the alternate NLUX API.
        if (typeof this.aiChat.pushMessage === "function") {
            try {
                const scheduleVersion =
                    !missingModule && exerciseId ? ++this._exerciseActionsScheduleVersion : null;
                this.aiChat.pushMessage({
                    role: "assistant",
                    content: displayText,
                });

                requestAnimationFrame(() => {
                    if (preserveScroll) {
                        this._restoreConversationScrollTop(preservedScrollTop);
                    }
                    this._scheduleConversationReadStateSync();
                    if (missingModule) {
                        this._scheduleMissingModuleCardForLastMessage(
                            missingModule,
                            80,
                            receivedCountBefore + 1
                        );
                    } else if (
                        exerciseId &&
                        scheduleVersion === this._exerciseActionsScheduleVersion
                    ) {
                        this._scheduleExerciseActionsForLastMessage(
                            exerciseId,
                            80,
                            receivedCountBefore + 1,
                            scheduleVersion,
                            { allowWhileActive: allowExercisePromptWhileActive }
                        );
                    }
                    this._ensureCopyButtons?.();
                    this._installManualSelectionGuard?.();
                });

                return true;
            } catch (e) {
                console.warn("[AiSidebar] aiChat.pushMessage failed:", e);
            }
        }

        // Fall back to the DOM and use the latest message as a template.
        const root = this.chatUiRef?.el;
        if (!root) return false;

        const segments = root.querySelector(".nlux-chatSegments-container");
        if (!segments) return false;

        const receivedItems = this._getRealReceivedChatItems(root);
        const templateItem = receivedItems[receivedItems.length - 1] || null;

        let item = null;

        if (templateItem) {
            item = templateItem.cloneNode(true);

            // Remove elements added by this module.
            item.querySelectorAll(
                ".ai_feedback_bar, .ai-msg-footer, .ai-copy-btn, .ai_feedback_popover, .ai-exercise-actions, .ai-quick-replies, .ai-quota-actions, .ai-missing-module-card, .ai-progress-chat-card"
            ).forEach((el) => el.remove());

            const md =
                item.querySelector(".nlux-markdown-container") ||
                item.querySelector(".nlux-comp-messageContent") ||
                item.querySelector(".nlux-comp-messageText");

            if (md) {
                delete md.dataset.copyHighlighted;
                md.removeAttribute?.("data-copy-highlighted");
                md.innerHTML = renderInlineMarkdownHtml(text);
                if (md.hasAttribute?.("nlux-message-id")) {
                    md.setAttribute(
                        "nlux-message-id",
                        `tutor_${Date.now()}_${Math.random().toString(16).slice(2, 8)}`
                    );
                }
            } else {
                const msgRoot =
                    item.querySelector(".nlux-comp-message") ||
                    item.querySelector(".nlux-comp-bubble") ||
                    item;

                const body = document.createElement("div");
                body.className = "nlux-markdown-container";
                body.innerHTML = renderInlineMarkdownHtml(text);
                msgRoot.appendChild(body);
            }
        } else {
            item = this._buildManualReceivedItem(text);
        }

        segments.appendChild(item);

        if (missingModule) {
            this._attachMissingModuleCard(item, missingModule);
        } else if (exerciseId) {
            this._attachExerciseActions(item, exerciseId, {
                allowWhileActive: allowExercisePromptWhileActive,
            });
        }

        try {
            if (preserveScroll) {
                this._restoreConversationScrollTop(preservedScrollTop);
            } else {
                this._anchorEl = item;
                this._startLockToAnchor();
                this._syncConversationReadState();
            }
        } catch {}

        requestAnimationFrame(() => {
            if (preserveScroll) {
                this._restoreConversationScrollTop(preservedScrollTop);
            }
            this._scheduleConversationReadStateSync();
            this._ensureCopyButtons?.();
            this._installManualSelectionGuard?.();
            window.dispatchEvent(new Event("resize"));
        });

        return true;
    }
    // Chat (NLUX)
    updateChatPlaceholder(newPlaceholder) {
        if (this.aiChat && this.aiChat.updateComposerOptions) {
            this.aiChat.updateComposerOptions({ placeholder: newPlaceholder });
        }
    }

    _syncColorScheme() {
        const colorScheme = getCurrentColorScheme();
        if (this.state.colorScheme !== colorScheme) {
            this.state.colorScheme = colorScheme;
        }
        this._applyColorSchemeToChat(colorScheme);
    }

    _applyColorSchemeToChat(colorScheme = this.state.colorScheme) {
        const theme = colorScheme === "dark" ? "dark" : "light";
        const root = this.chatUiRef?.el?.querySelector(".nlux-AiChat-root");
        if (root && root.getAttribute("data-color-scheme") !== theme) {
            root.setAttribute("data-color-scheme", theme);
        }
    }

    get openRecordRef() {
        return extractOpenRecordRef(
            this.state.currentContext || this.contextService?.getContext?.() || null,
            this.state.currentHref || globalThis.location?.href || ""
        );
    }

    get recordContextBarVisible() {
        return (
            !this.state.processActive &&
            !this.state.adhocRecordServerDisabled &&
            Boolean(this.openRecordRef)
        );
    }

    toggleAdhocRecordRead() {
        this.state.adhocRecordReadEnabled = !this.state.adhocRecordReadEnabled;
        this._recordSnapshotFetcher?.clear?.();
    }

    async sendMessage(message, options = {}) {
        const opts = options && typeof options === "object" ? options : {};
        const { exerciseId = null, exerciseAction = null } = opts;
        this._clearEmptyChatSuggestionActions();
        markFeatureQuestCompleted("question");
        this._expectingAssistant = true;
        let data;
        const currentContext = this.state.currentContext || this.contextService?.getContext?.() || {};
        const safeContext = {
            ...currentContext,
            model: currentContext.model || this._getCurrentBreadcrumbPath() || "base",
        };
        let payloadExtra = {};
        const normalizedExplicitId = this._normalizeExerciseId(exerciseId);
        if (normalizedExplicitId) {
            payloadExtra.exercise_id = normalizedExplicitId;
            if (exerciseAction) {
                payloadExtra.exercise_action = exerciseAction;
            }
        }
        if (
            !this.state.processActive &&
            this.state.adhocRecordReadEnabled &&
            !this.state.adhocRecordServerDisabled
        ) {
            const openRef = this.openRecordRef;
            if (openRef) {
                if (!this._recordSnapshotFetcher) {
                    this._recordSnapshotFetcher = createRecordSnapshotFetcher({
                        rpcFn: rpc,
                        getScopeKey: () => {
                            const m = String(globalThis.document?.cookie || "").match(/(?:^|;\s*)cids=([^;]+)/);
                            return m ? m[1] : "";
                        },
                        onServerDisabled: () => {
                            this.state.adhocRecordServerDisabled = true;
                        },
                    });
                }
                const snapshot = await this._recordSnapshotFetcher.fetch(openRef.model, openRef.resId);
                if (snapshot) {
                    payloadExtra = { ...payloadExtra, record_snapshot: snapshot };
                }
            }
        }

        try {
            if (!this.aiWs?.chat) {
                throw new Error("El chat seguro no está conectado. Recarga Odoo AI Tutor e inténtalo de nuevo.");
            }
            data = await this.aiWs.chat({ message, context: safeContext, payloadExtra });
            this._syncStepTargetFromPayload(data);
        } catch (error) {
            const isQuotaError = error?.code === "TRIAL_QUOTA_EXHAUSTED";
            data = {
                error: true,
                error_code: isQuotaError ? "TRIAL_QUOTA_EXHAUSTED" : null,
                response: isQuotaError
                    ? _t("Your trial quota has finished. Get a subscription to continue.")
                    : error?.message || String(error),
            };
        }
        const text = this._prepareAssistantDisplayText(
            this._extractResponseText(data),
            this._extractCopyTargets(data)
        );
        return {
            result: {
                response: text,
                exercise_id: this._extractExerciseId(data),
                copy_targets: this._extractCopyTargets(data),
            },
            raw: data,
            response: text,
        };
    }

    createAiChat() {
        this._cancelPendingExerciseActions();

        if (this.aiChat) {
            try {
                this.aiChat.unmount();
            } catch {}
            this.aiChat = null;
        }

        const adapter = this.state.isStreamingMode
            ? { streamText: this.streamText.bind(this) }
            : { batchText: (message) => this.batchText(message) };

        const { partnerId, writeDate } = user;
        const userAvatar = imageUrl("res.partner", partnerId, "avatar_256", { unique: writeDate });
        const theme = getCurrentColorScheme();
        this.state.colorScheme = theme;

        this.aiChat = globalThis["@nlux/core"]
            .createAiChat()
            .withAdapter(adapter)
            .withDisplayOptions({ colorScheme: theme })
            .withConversationOptions({ historyPayloadSize: "max", conversationStarters: [] })
            .withComposerOptions({ placeholder: this.state.placeholder, autoFocus: true })
            .withPersonaOptions({
                assistant: { name: "IAbot", avatar: "/odoo_mentor/static/images/iabotv2.png", tagline: "Your helpful AI assistant!" },
                user: { name: user.name, avatar: userAvatar },
            })
            .withMessageOptions({ waitTimeBeforeStreamCompletion: "never" });

        this._removeManualSelectionGuard?.();

        this.aiChat.mount(this.chatUiRef.el);

        this._waitAndInitAntiAutoScroll();
        this._initFeedbackObserver();

        requestAnimationFrame(() => {
            this._flushPendingHistory?.();
            this._flushPendingTutorMessages?.();
            this._ensureEmptyChatSuggestion?.({ refresh: true });
            this._startCopyButtonsObserver?.();
            this._installManualSelectionGuard?.();
            this._setupComposerOverflowTracking();
            this._syncComposerOverflowState();
            this._applyColorSchemeToChat();
            this._focusComposerInput();
        });
    }

    async reset() {
        const pendingQueue = getTutorPendingQueue();
        pendingQueue.splice(0, pendingQueue.length);
        this._pendingHistory = null;
        this._historyRenderedForSessionId = null;
        this._resolveHistoryReady?.();
        this._resolveHistoryReady = null;
        this._historyReadyPromise = null;
        this._lastInjectedTutorText = null;
        this._lastInjectedTutorAt = 0;
        this._lastInjectedTutorStepKey = null;
        this._clearStoredActiveExercise();
        this._cancelPendingExerciseActions();
        this._clearStaleExerciseActions();
        this._cancelPendingQuickReplies();
        this._cancelPendingMissingModuleCards();
        this._cancelPendingProgressCards();
        this._cancelRedirectStepWaiter();
        this.state.proactiveLaunchActive = false;
        this._studentFallbackGen += 1;
        this._visualFallbackTracker?.reset?.();
        this._clearTargetHintState?.();
        this.aiChatStore?.markRead?.();
        this.aiChatStore?.clearTutorPushes?.();

        this.createAiChat();

        if (this.state.timerInterval) clearInterval(this.state.timerInterval);
        this._timerStartedAtMs = null;
        this.state.isLoading = false;
        this.state.showButtons = false;
        this.state.processActive = false;
        window.__AI_TUTOR_PROCESS_ACTIVE__ = false;
        this.state.exerciseId = null;
        this.state.exerciseChoicePending = false;
        this.state.exerciseCancelLoading = false;
        this.state.skipStepLoading = false;
        this.state.timerInterval = null;
        this.state.timerPaused = false;
        this.state.timerPausedReason = "";
        this.state.timerSeconds = 0;
        this.state.timerValue = "00:00:00";
        this._syncComposerDisabledState();

        window.__AI_TUTOR_OWL_PREVIEW__ = {
            message: "",
            timestamp: "",
            visible: false,
        };

        window.dispatchEvent(new CustomEvent("ai:preview_reset"));

        try {
            await this.aiWs.restart({ reason: "ui_reset", clearSession: true, newSession: true });
        } catch (e) {
            console.warn("[ai_sidebar] ws restart failed:", e);
        }

        this.state.wsStatus = this.aiWs?.isOpen?.() ? "online" : "offline";

        this._sendCurrentLiveContext({ force: true });

        requestAnimationFrame(() => {
            this._startCopyButtonsObserver?.();
            this._focusComposerInput();
        });
    }

    async batchText(message, options = {}) {
        this._expectingAssistant = true;
        this.state.isLoading = true;
        this._cancelPendingExerciseActions();
        this._cancelPendingQuickReplies();
        this._cancelPendingMissingModuleCards();
        this._cancelPendingProgressCards();
        this._clearStaleQuickReplies();
        this._clearStaleExerciseActions();
        const receivedCountBefore = this._getReceivedMessageCount();

        try {
            const response = await this.sendMessage(message, options);
            const messageText = response.result.response;
            const rawPayload = response.raw || response;
            const navTarget = extractNavigateToModule(rawPayload);
            const rawMode = String(rawPayload?.mode || "").trim().toLowerCase();
            const navExerciseId = this._normalizeExerciseId(
                rawPayload?.exercise_id || response.result.exercise_id
            );
            const isExerciseCompleted = this._isExerciseCompletedPayload(
                response.raw || response.result || response
            );

            if (
                navExerciseId &&
                isActiveExerciseStepPayload(rawPayload, { isExerciseCompleted })
            ) {
                if (!this.state.processActive) {
                    this.startProcess(navExerciseId);
                } else {
                    this.state.exerciseId = navExerciseId;
                    this.state.showButtons = false;
                }
            }

            if (navTarget && rawMode === "module_gate") {
                const stepPushPromise = this._waitForRedirectInstructionPush(navExerciseId, 2200);
                const redirected = await this._autoNavigateToExerciseModule(rawPayload);
                if (shouldSuppressModuleGatePrompt(rawPayload, redirected)) {
                    const stepPush = await stepPushPromise;
                    this._cancelRedirectStepWaiter();
                    if (stepPush?.text) {
                        return new String(stepPush.text);
                    }
                    return new String(_t("Opening the required app..."));
                }
                this._cancelRedirectStepWaiter();
            } else if (navTarget) {
                await this._autoNavigateToExerciseModule(rawPayload);
            }

            if (isExerciseCompleted) {
                this.completeProcess({
                    preservePreview: true,
                    completedMessage: messageText || "",
                });
            }

            const quickReplies = extractQuickReplies(rawPayload);
            const missingModule = extractMissingModule(rawPayload);
            const progressCard = extractProgressCard(rawPayload);
            const candidatePromptExId = isExerciseCompleted
                ? extractNextExerciseId(rawPayload)
                : response.result.exercise_id;
            const exercise_id = shouldAttachExercisePromptActions(rawPayload, {
                isExerciseCompleted,
            })
                ? this._getPromptExerciseId(candidatePromptExId)
                : null;
            const isWelcomePrompt = this._isWelcomePromptPayload(response.result || response);

            if (rawMode === "idle" && this.state.processActive) {
                this.cancelProcess();
            }

            if (progressCard) {
                this._cancelPendingExerciseActions();
                setTimeout(
                    () =>
                        this._scheduleProgressCardForLastMessage(
                            progressCard,
                            quickReplies,
                            80,
                            receivedCountBefore + 1
                        ),
                    0
                );
            } else if (missingModule) {
                this._cancelPendingExerciseActions();
                setTimeout(
                    () =>
                        this._scheduleMissingModuleCardForLastMessage(
                            missingModule,
                            80,
                            receivedCountBefore + 1
                        ),
                    0
                );
            } else if (quickReplies.length) {
                this._cancelPendingExerciseActions();
                setTimeout(
                    () =>
                        this._scheduleQuickRepliesForLastMessage(
                            quickReplies,
                            80,
                            receivedCountBefore + 1
                        ),
                    0
                );
            } else if (exercise_id) {
                this._registerExercisePrompt(exercise_id);
                if (isWelcomePrompt) {
                    this._pauseExerciseTimer({ reason: "welcome" });
                }
                const scheduleVersion = ++this._exerciseActionsScheduleVersion;
                setTimeout(() => {
                    if (scheduleVersion !== this._exerciseActionsScheduleVersion) return;
                    this._scheduleExerciseActionsForLastMessage(
                        exercise_id,
                        80,
                        receivedCountBefore + 1,
                        scheduleVersion
                    );
                }, 0);
            } else if (!this.state.processActive) {
                this._cancelPendingExerciseActions();
                this.state.showButtons = false;
                this.state.exerciseId = null;
            }

            if (response.raw?.error_code === "TRIAL_QUOTA_EXHAUSTED") {
                setTimeout(
                    () => this._scheduleQuotaActionsForLastMessage(receivedCountBefore + 1),
                    0
                );
            }

            return new String(messageText);
        } catch (error) {
            return `Error: ${error.message}`;
        } finally {
            this.state.isLoading = false;
            setTimeout(() => {
                this._expectingAssistant = false;
            }, 0);
        }
    }

    async streamText(message, observer) {
        this._expectingAssistant = true;
        this.state.isLoading = true;

        try {
            this.onMessage = (content) => observer.next(String(content));
            this.onStop = () => {
                this.state.isLoading = false;
                this._expectingAssistant = false;
                observer.complete();
            };

            const response = await this.sendMessage(message);

            if (response.stream) {
                response.stream.pipeTo(
                    new WritableStream({
                        write: (chunk) => this.onMessage(chunk),
                        close: () => this.onStop(),
                    })
                );
            } else {
                this.state.isLoading = false;
                this._expectingAssistant = false;
            }
        } catch (error) {
            this.state.isLoading = false;
            this._expectingAssistant = false;
            observer.error(`AI Error: ${error.message}`);
        }
    }

    _getExerciseStorage() {
        try {
            if (window.localStorage) return window.localStorage;
        } catch {}
        try {
            if (window.sessionStorage) return window.sessionStorage;
        } catch {}
        return null;
    }

    _getActiveExerciseStorageKey() {
        const sess = (window.odoo && odoo.session_info) || {};
        const db = sess.db || "default_db";
        const uid = sess.uid || user.userId || user.id || "default_user";
        return `${ACTIVE_EXERCISE_STORAGE_KEY}:${db}:${uid}`;
    }

    _readStoredActiveExercise() {
        const storage = this._getExerciseStorage();
        if (!storage) return null;

        const key = this._getActiveExerciseStorageKey();
        try {
            const raw = storage.getItem(key);
            if (!raw) return null;

            const data = JSON.parse(raw);
            const exerciseId = this._normalizeExerciseId(data?.exerciseId || data?.exercise_id);
            const startedAt = Number(data?.startedAt);
            const paused = data?.paused === true || data?.timerPaused === true;
            const elapsedSeconds = Math.max(0, Math.floor(Number(data?.elapsedSeconds) || 0));
            const now = Date.now();

            if (!exerciseId || (!Number.isFinite(startedAt) && !paused)) {
                storage.removeItem(key);
                return null;
            }

            const effectiveStartedAt = Number.isFinite(startedAt)
                ? startedAt
                : now - elapsedSeconds * 1000;

            if (effectiveStartedAt > now + 60000 || now - effectiveStartedAt > ACTIVE_EXERCISE_MAX_AGE_MS) {
                storage.removeItem(key);
                return null;
            }

            return {
                exerciseId,
                startedAt: effectiveStartedAt,
                paused,
                elapsedSeconds: paused ? elapsedSeconds : Math.max(0, Math.floor((now - effectiveStartedAt) / 1000)),
            };
        } catch {
            try {
                storage.removeItem(key);
            } catch {}
            return null;
        }
    }

    _persistActiveExercise({ exerciseId, startedAt, paused = false, elapsedSeconds = null }) {
        const normalizedExerciseId = this._normalizeExerciseId(exerciseId);
        if (!normalizedExerciseId || !Number.isFinite(Number(startedAt))) return;

        const storage = this._getExerciseStorage();
        if (!storage) return;

        try {
            storage.setItem(
                this._getActiveExerciseStorageKey(),
                JSON.stringify({
                    exerciseId: normalizedExerciseId,
                    startedAt: Number(startedAt),
                    paused: !!paused,
                    elapsedSeconds: Math.max(0, Math.floor(Number(elapsedSeconds) || 0)),
                    updatedAt: Date.now(),
                    wsSessionId: window.__AI_TUTOR_WS_SESSION_ID || null,
                    contextModel: this.state.currentContext?.model || null,
                })
            );
        } catch {}
    }

    _clearStoredActiveExercise() {
        const storage = this._getExerciseStorage();
        if (!storage) return;
        try {
            storage.removeItem(this._getActiveExerciseStorageKey());
        } catch {}
    }

    _formatTimerValue(totalSeconds) {
        const safeSeconds = Math.max(0, Math.floor(Number(totalSeconds) || 0));
        const hours = Math.floor(safeSeconds / 3600);
        const minutes = Math.floor((safeSeconds % 3600) / 60);
        const seconds = safeSeconds % 60;
        return (
            `${hours.toString().padStart(2, "0")}:` +
            `${minutes.toString().padStart(2, "0")}:` +
            `${seconds.toString().padStart(2, "0")}`
        );
    }

    _setTimerSeconds(totalSeconds) {
        const safeSeconds = Math.max(0, Math.floor(Number(totalSeconds) || 0));
        this.state.timerSeconds = safeSeconds;
        this.state.timerValue = this._formatTimerValue(safeSeconds);
    }

    _startExerciseTimer(startedAt = Date.now()) {
        const startedAtMs = Number(startedAt) || Date.now();
        this._timerStartedAtMs = startedAtMs;
        this.state.timerPaused = false;
        this.state.timerPausedReason = "";
        if (this.state.timerInterval) {
            clearInterval(this.state.timerInterval);
            this.state.timerInterval = null;
        }

        const tick = () => {
            this._setTimerSeconds((Date.now() - startedAtMs) / 1000);
        };

        tick();
        this.state.timerInterval = setInterval(tick, 1000);
    }

    _pauseExerciseTimer({ reason = "" } = {}) {
        if (!this.state.processActive || this.state.timerPaused) return;

        const elapsedSeconds = this._timerStartedAtMs
            ? (Date.now() - this._timerStartedAtMs) / 1000
            : this.state.timerSeconds;

        if (this.state.timerInterval) {
            clearInterval(this.state.timerInterval);
            this.state.timerInterval = null;
        }

        this._setTimerSeconds(elapsedSeconds);
        this.state.timerPaused = true;
        this.state.timerPausedReason = reason;
        this._timerStartedAtMs = null;

        const normalizedExerciseId = this._normalizeExerciseId(this.state.exerciseId);
        if (normalizedExerciseId) {
            this._persistActiveExercise({
                exerciseId: normalizedExerciseId,
                startedAt: Date.now() - this.state.timerSeconds * 1000,
                paused: true,
                elapsedSeconds: this.state.timerSeconds,
            });
        }
    }

    _resumeExerciseTimer({ exerciseId = this.state.exerciseId } = {}) {
        if (!this.state.processActive) return;

        const normalizedExerciseId = this._normalizeExerciseId(exerciseId);
        if (normalizedExerciseId) {
            this.state.exerciseId = normalizedExerciseId;
        }

        const startedAt = Date.now() - (this.state.timerSeconds || 0) * 1000;
        this._startExerciseTimer(startedAt);
        this._persistActiveExercise({
            exerciseId: normalizedExerciseId,
            startedAt,
            paused: false,
            elapsedSeconds: this.state.timerSeconds,
        });
    }

    _restoreActiveExerciseSession() {
        const stored = this._readStoredActiveExercise();
        if (!stored || this.state.processActive) return false;

        this._cancelPendingExerciseActions();
        this._clearStaleExerciseActions();
        this.state.exerciseId = stored.exerciseId;
        this.state.showButtons = false;
        this.state.processActive = true;
        window.__AI_TUTOR_PROCESS_ACTIVE__ = true;
        this.state.exerciseChoicePending = false;
        this._syncComposerDisabledState();
        if (stored.paused) {
            this._setTimerSeconds(stored.elapsedSeconds);
            this.state.timerPaused = true;
            this.state.timerPausedReason = "welcome";
            this.state.timerInterval = null;
            this._timerStartedAtMs = null;
        } else {
            this._startExerciseTimer(stored.startedAt);
        }
        return true;
    }
    // Process UI
    startProcess(exerciseId = null, options = {}) {
        const normalizedExerciseId = this._normalizeExerciseId(exerciseId) || this._normalizeExerciseId(this.state.exerciseId);
        const startedAt = Number(options.startedAt) || Date.now();
        this._cancelPendingExerciseActions();
        this._clearStaleExerciseActions();
        if (normalizedExerciseId) {
            this.state.exerciseId = normalizedExerciseId;
        }
        this.state.showButtons = false;
        this.state.processActive = true;
        window.__AI_TUTOR_PROCESS_ACTIVE__ = true;
        this.state.exerciseChoicePending = false;
        this.state.timerPaused = false;
        this.state.timerPausedReason = "";
        this._syncComposerDisabledState();
        this._startExerciseTimer(startedAt);
        this._persistActiveExercise({
            exerciseId: normalizedExerciseId,
            startedAt,
            paused: false,
            elapsedSeconds: 0,
        });
        if (!options.startedAt && normalizedExerciseId) {
            trackTutorEvent("exercise_started", {
                exercise_id: normalizedExerciseId,
            });
        }
    }

    cancelProcess() {
        if (this.state.timerInterval) clearInterval(this.state.timerInterval);
        this._timerStartedAtMs = null;
        this._clearStoredActiveExercise();
        this._cancelPendingExerciseActions();
        this._clearStaleExerciseActions();
        this._cancelPendingQuickReplies();
        this._cancelPendingMissingModuleCards();
        this._cancelPendingProgressCards();
        this._cancelRedirectStepWaiter();
        this.state.proactiveLaunchActive = false;
        this._studentFallbackGen += 1;
        this._visualFallbackTracker?.reset?.();
        this._clearTargetHintState?.();
        this.state.showButtons = false;
        this.state.processActive = false;
        window.__AI_TUTOR_PROCESS_ACTIVE__ = false;
        this.state.exerciseId = null;
        this.state.exerciseCancelLoading = false;
        this.state.timerInterval = null;
        this.state.timerPaused = false;
        this.state.timerPausedReason = "";
        this.state.timerSeconds = 0;
        this.state.timerValue = "00:00:00";
        this._syncComposerDisabledState();
        window.__AI_TUTOR_OWL_PREVIEW__ = {
            message: "",
            timestamp: "",
            visible: false,
        };
        window.dispatchEvent(new CustomEvent("ai:preview_reset"));
    }

    completeProcess({
        preservePreview = false,
        completedMessage = "",
        recordCompletion = true,
    } = {}) {
        const completedExerciseId = this._normalizeExerciseId(this.state.exerciseId);
        const completedDurationSeconds = Number.isFinite(Number(this.state.timerSeconds))
            ? Number(this.state.timerSeconds)
            : null;
        if (recordCompletion) {
            const summary = recordCompletedExercise({
                exerciseId: completedExerciseId,
                durationSeconds: completedDurationSeconds,
            });
            markFeatureQuestCompleted("exercise");
            trackTutorEvent("exercise_completed", {
                exercise_id: completedExerciseId || null,
                duration_seconds: completedDurationSeconds,
                completed_total: summary.completedCount,
            });
            if (completedExerciseId) {
                this._publishCreatorPromo({ completedCount: summary.completedCount });
                this._persistExerciseCompletion({
                    exerciseId: completedExerciseId,
                    durationSeconds: completedDurationSeconds,
                });
            }
            this._appendCreatorRewardRecommendationMessage();
        }
        if (this.state.timerInterval) {
            clearInterval(this.state.timerInterval);
        }

        this._timerStartedAtMs = null;
        this._clearStoredActiveExercise();
        this._cancelPendingExerciseActions();
        this._clearStaleExerciseActions();
        this._cancelPendingQuickReplies();
        this._cancelPendingMissingModuleCards();
        this._cancelPendingProgressCards();
        this._cancelRedirectStepWaiter();
        this.state.proactiveLaunchActive = false;
        this._studentFallbackGen += 1;
        this._visualFallbackTracker?.reset?.();
        this._clearTargetHintState?.();
        this.state.showButtons = false;
        this.state.processActive = false;
        window.__AI_TUTOR_PROCESS_ACTIVE__ = false;
        this.state.exerciseChoicePending = false;
        this.state.exerciseCancelLoading = false;
        this.state.timerInterval = null;
        this.state.timerPaused = false;
        this.state.timerPausedReason = "";
        this.state.timerSeconds = 0;
        this.state.timerValue = "00:00:00";
        this.state.exerciseId = null;
        this._syncComposerDisabledState();
        if (preservePreview) {
            window.dispatchEvent(
                new CustomEvent("ai:exercise_completed_preview", {
                    detail: {
                        message: completedMessage || _t("Exercise completed! Great job."),
                        timestamp: new Date().toISOString(),
                    },
                })
            );
            return;
        }
        window.__AI_TUTOR_OWL_PREVIEW__ = {
            message: "",
            timestamp: "",
            visible: false,
            completed: false,
        };
        window.dispatchEvent(new CustomEvent("ai:preview_reset"));
    }

    formatAuthorDisplay(authorName, authorId, authorLogin = null) {
        const cleanName = String(authorName || "").trim();
        if (cleanName) return cleanName;
        const cleanLogin = String(authorLogin || "").trim();
        if (cleanLogin) return cleanLogin;
        const cleanId = String(authorId ?? "").trim();
        if (cleanId) return this.translate("User #%s", cleanId);
        return "";
    }

    _resolveExerciseMetaForCompletion(exerciseId) {
        const key = String(exerciseId || "").trim();
        if (!key) return { title: null, module: null };
        for (const topic of this.onboardingCatalog || []) {
            for (const ex of topic?.exercises || []) {
                if (ex?.code === key) {
                    return {
                        title: ex.title || null,
                        module: topic.module || topic.id || null,
                    };
                }
            }
        }
        return { title: null, module: null };
    }

    _persistExerciseCompletion({ exerciseId, durationSeconds = null } = {}) {
        const cleanId = this._normalizeExerciseId(exerciseId);
        if (!cleanId) return;
        const meta = this._resolveExerciseMetaForCompletion(cleanId);
        rpc("/ai_chat/exercise_completion", {
            exercise_id: cleanId,
            exercise_title: meta.title,
            module: meta.module,
            duration_seconds: durationSeconds,
        }).catch((err) => {
            console.warn("[AiSidebar] Could not persist exercise completion:", err);
        });
    }

    async showResultModal() {
        this.state.finishLoading = true;

        try {
            const response = await fetch("/ai_chat/validate_exercise", {
                method: "POST",
                headers: { "Content-Type": "application/json", Accept: "application/json" },
                body: JSON.stringify({ exercise_id: this.state.exerciseId }),
            });

            const jsonRpcResponse = JSON.parse(await response.text());
            const actualResult = JSON.parse(jsonRpcResponse?.result?.result || "{}");

            const results = actualResult?.details?.results || [];
            const firstFailure = results.find((r) => r.status === "failed");

            if (firstFailure) {
                this.state.firstFailedStep = { description: firstFailure.description, details: firstFailure.details };
                this.state.result = "failed";
            } else {
                this.state.result = "passed";
                this.state.firstFailedStep = null;

                this.cancelProcess();
                this.state.recorderFeed = [];
                this.state.recorderStepIndex = 0;
                this._savedStepHashes = new Set();
                this.state.recorderPicked = null;
            }

            this.state.showResultModal = true;
        } catch (error) {
            console.error("Network error:", error);
        } finally {
            this.state.finishLoading = false;
        }
    }

    closeResultModal() {
        this.state.showResultModal = false;
        this.state.result = null;
        this.state.firstFailedStep = null;
    }
    // Anti auto-scroll
    _waitAndInitAntiAutoScroll() {
        const root = this.chatUiRef?.el;
        if (!root) return;

        const tryInit = () => {
            const conv = root.querySelector(".nlux-conversation-container");
            const segs = root.querySelector(".nlux-chatSegments-container");
            if (conv && segs) {
                this._initAntiAutoScroll(conv, segs);
                this._flushPendingHistory?.();
                this._disconnectContainerFinder();
                return true;
            }
            return false;
        };

        if (tryInit()) return;

        this._containerFinderObs = new MutationObserver(() => tryInit());
        this._containerFinderObs.observe(root, { childList: true, subtree: true });
        this._containerFinderTimer = setTimeout(() => this._disconnectContainerFinder(), 10000);
    }

    _getConversationContainer() {
        return this._conv || this.chatUiRef?.el?.querySelector(".nlux-conversation-container") || null;
    }

    // Keep the hint as an overlay so it does not shift chat layout or scroll position.
    _syncHintScrollPadding() {
        const conv = this._getConversationContainer();
        if (!conv) return;
        conv.style.paddingBottom = "";
    }

    _isConversationNearBottom(threshold = 72) {
        const conv = this._getConversationContainer();
        if (!conv) return true;
        const distance = conv.scrollHeight - conv.scrollTop - conv.clientHeight;
        return distance <= threshold;
    }

    _getNewestConversationItem() {
        const conv = this._getConversationContainer();
        if (!conv) return null;
        const items = conv.querySelectorAll(".nlux-comp-chatItem");
        return items.length ? items[items.length - 1] : null;
    }

    _isNewestConversationItemVisible() {
        const conv = this._getConversationContainer();
        const newest = this._getNewestConversationItem();
        if (!conv || !newest) return true;

        const convRect = conv.getBoundingClientRect();
        const newestRect = newest.getBoundingClientRect();
        const visibleTop = Math.max(newestRect.top, convRect.top);
        const visibleBottom = Math.min(newestRect.bottom, convRect.bottom);
        const visibleHeight = Math.max(0, visibleBottom - visibleTop);
        const minimumVisibleHeight = Math.min(96, Math.max(32, newestRect.height * 0.2));

        return visibleHeight >= minimumVisibleHeight || newestRect.bottom <= convRect.bottom + 96;
    }

    _syncConversationReadState() {
        const atBottom = this._isConversationNearBottom() || this._isNewestConversationItemVisible();
        this.aiChatStore?.setAtBottom?.(atBottom);
        return atBottom;
    }

    _scheduleConversationReadStateSync() {
        if (this._conversationReadSyncTimer) {
            clearTimeout(this._conversationReadSyncTimer);
            this._conversationReadSyncTimer = null;
        }

        requestAnimationFrame(() => {
            this._syncConversationReadState();
            this._conversationReadSyncTimer = setTimeout(() => {
                this._conversationReadSyncTimer = null;
                this._syncConversationReadState();
            }, 180);
        });
    }

    _shouldPreserveScrollForIncomingMessage() {
        return (
            this._isSidebarOpen() &&
            !!this._getConversationContainer() &&
            !this._isConversationNearBottom(96) &&
            !this._isNewestConversationItemVisible()
        );
    }

    _captureConversationScrollTop() {
        const conv = this._getConversationContainer();
        return conv ? conv.scrollTop : null;
    }

    _restoreConversationScrollTop(scrollTop) {
        const conv = this._getConversationContainer();
        if (!conv || scrollTop === null || scrollTop === undefined) return;
        conv.scrollTop = scrollTop;
        requestAnimationFrame(() => {
            const latestConv = this._getConversationContainer();
            if (latestConv) {
                latestConv.scrollTop = scrollTop;
            }
        });
    }

    _scrollConversationToBottom({ smooth = false } = {}) {
        const conv = this._getConversationContainer();
        if (!conv) {
            this.aiChatStore?.markRead?.();
            this.aiChatStore?.setAtBottom?.(true);
            return;
        }

        try {
            conv.scrollTo({
                top: conv.scrollHeight,
                behavior: smooth ? "smooth" : "auto",
            });
        } catch {
            conv.scrollTop = conv.scrollHeight;
        }

        this.aiChatStore?.markRead?.();
        this.aiChatStore?.setAtBottom?.(true);
    }

    _scrollToLatestMessageOnOpen() {
        if (this.state.showRecorderPanel) return;
        this._stopLock();
        this._userScrollingUntil = 0;

        if (this._openScrollTimer) {
            clearTimeout(this._openScrollTimer);
            this._openScrollTimer = null;
        }

        const scrollNow = () => {
            if (this.state.showRecorderPanel || !this._isSidebarOpen()) return;
            if (performance.now() < (this._userScrollingUntil || 0)) return;
            this._scrollConversationToBottom({ smooth: false });
        };

        scrollNow();
        requestAnimationFrame(() => {
            requestAnimationFrame(() => {
                scrollNow();
            });
        });
        this._openScrollTimer = setTimeout(() => {
            this._openScrollTimer = null;
            scrollNow();
        }, 160);
    }

    _disconnectContainerFinder() {
        if (this._containerFinderObs) {
            this._containerFinderObs.disconnect();
            this._containerFinderObs = null;
        }
        if (this._containerFinderTimer) {
            clearTimeout(this._containerFinderTimer);
            this._containerFinderTimer = null;
        }
    }

    _initAntiAutoScroll(conv, segments) {
        this._conv = conv;
        this._segments = segments;

        this._conv.style.overflowY = "auto";
        this._conv.style.maxHeight = "100%";
        this._conv.style.overflowAnchor = "none";
        this._conv.style.scrollBehavior = "auto";

        this._onManualConversationScroll = () => {
            this._userScrollingUntil = performance.now() + 1200;
            if (this._lockActive) {
                this._stopLock();
            }
        };

        this._conv.addEventListener("wheel", this._onManualConversationScroll, { passive: true });
        this._conv.addEventListener("touchstart", this._onManualConversationScroll, { passive: true });
        this._conv.addEventListener("pointerdown", this._onManualConversationScroll, { passive: true });

        this._onConversationReadScroll = () => {
            this._syncConversationReadState();
        };
        this._conv.addEventListener("scroll", this._onConversationReadScroll, { passive: true });
        this._syncConversationReadState();

        this._observerAA = new MutationObserver((mutations) => {
            let addedBotMsg = null;

            for (const m of mutations) {
                if (m.type !== "childList") continue;
                m.addedNodes.forEach((n) => {
                    if (!(n instanceof Element)) return;
                    const directBot = n.matches?.(".nlux-comp-chatItem.nlux-comp-chatItem--received") ? n : null;
                    const nestedBot = !directBot && n.querySelector?.(".nlux-comp-chatItem.nlux-comp-chatItem--received");
                    const candidate = directBot || nestedBot;
                    if (candidate) addedBotMsg = candidate;
                });
            }

            if (this._expectingAssistant && addedBotMsg) {
                this._expectingAssistant = false;
                this._anchorEl = addedBotMsg;
                this._startLockToAnchor();
            }
            if (this._lockActive && this._anchorEl) this._stickToAnchor();
            this._scheduleConversationReadStateSync();
        });

        this._observerAA.observe(this._segments, { childList: true, subtree: true });
    }

    _teardownAntiAutoScroll() {
        if (this._conv && this._onManualConversationScroll) {
            this._conv.removeEventListener("wheel", this._onManualConversationScroll);
            this._conv.removeEventListener("touchstart", this._onManualConversationScroll);
            this._conv.removeEventListener("pointerdown", this._onManualConversationScroll);
        }
        this._onManualConversationScroll = null;
        if (this._conv && this._onConversationReadScroll) {
            this._conv.removeEventListener("scroll", this._onConversationReadScroll);
        }
        this._onConversationReadScroll = null;
        if (this._observerAA) {
            this._observerAA.disconnect();
            this._observerAA = null;
        }
        this._stopLock();
        if (this._openScrollTimer) {
            clearTimeout(this._openScrollTimer);
            this._openScrollTimer = null;
        }
        this._conv = null;
        this._segments = null;
    }

    _topWithin(el, container) {
        const r1 = el.getBoundingClientRect();
        const r2 = container.getBoundingClientRect();
        return r1.top - r2.top + container.scrollTop;
    }

    _stickToAnchor() {
        if (!this._conv || !this._anchorEl) return;
        if (performance.now() < this._userScrollingUntil) return;
        const target = Math.max(0, this._topWithin(this._anchorEl, this._conv) - 8);
        this._conv.scrollTop = target;
    }

    _startLockToAnchor() {
        if (!this._anchorEl || !this._conv) return;
        if (performance.now() < this._userScrollingUntil) return;
        this._lockActive = true;

        const lockMs = 900;
        const start = performance.now();

        const tick = () => {
            if (!this._lockActive) return;
            if (performance.now() < this._userScrollingUntil) {
                this._stopLock();
                return;
            }
            this._stickToAnchor();

            if (performance.now() - start < lockMs) {
                this._lockRaf = requestAnimationFrame(tick);
            } else {
                this._lockActive = false;
            }
        };
        this._lockRaf = requestAnimationFrame(tick);
    }

    _stopLock() {
        this._lockActive = false;
        if (this._lockRaf) cancelAnimationFrame(this._lockRaf);
        this._lockRaf = null;
        this._anchorEl = null;
    }
    // Feedback
    _initFeedbackObserver() {
        if (this._feedbackObserver) return;
        const root = this.chatUiRef?.el;
        if (!root) return;

        const attachToExisting = () => {
            root
                .querySelectorAll(".nlux-comp-chatItem.nlux-comp-chatItem--received")
                .forEach((item) => this._injectFeedbackBar(item));

            requestAnimationFrame(() => {
                this._ensureCopyButtons?.();
            });
        };

        attachToExisting();

        this._feedbackObserver = new MutationObserver(() => attachToExisting());
        this._feedbackObserver.observe(root, { childList: true, subtree: true });
    }

    _teardownFeedbackObserver() {
        if (this._feedbackObserver) {
            this._feedbackObserver.disconnect();
            this._feedbackObserver = null;
        }
        this._closeFeedbackPopover();
    }

    _setComposerAutoFocus(enabled) {
        try {
            if (this.aiChat?.updateComposerOptions) {
                this.aiChat.updateComposerOptions({ autoFocus: !!enabled });
            }
        } catch {}

        const composerInput =
            this.chatUiRef?.el?.querySelector(".nlux-composer-container textarea, .nlux-composer-container input");
        if (!enabled && composerInput) composerInput.blur();
    }

    _getNluxMessageUid(chatItemEl) {
        const msg = chatItemEl.querySelector(".nlux-markdown-container[nlux-message-id]");
        return msg?.getAttribute("nlux-message-id") || null;
    }

    _getMessageBody(chatItemEl) {
        const md = chatItemEl.querySelector(".nlux-markdown-container");
        if (!md) return { html: "", text: "" };
        return { html: md.innerHTML || "", text: (md.innerText || md.textContent || "").trim() };
    }

    _setSelectedVote(barEl, vote) {
        barEl.querySelectorAll(".ai_feedback_btn").forEach((b) => b.classList.remove("is-active"));
        const target = barEl.querySelector(`.ai_feedback_btn[data-action="${vote}"]`);
        if (target) target.classList.add("is-active");
    }

    _injectFeedbackBar(chatItemEl) {
        if (!(chatItemEl instanceof Element)) return;
        if (this._isSyntheticQuestItem(chatItemEl)) return;
        if (!chatItemEl.classList.contains("nlux-comp-chatItem--received")) return;
        if (chatItemEl.querySelector(":scope .ai_feedback_bar")) return;

        const uid = this._getNluxMessageUid(chatItemEl) || `no_uid_${Date.now()}`;
        const messageRoot = chatItemEl.querySelector(":scope .nlux-comp-message") || chatItemEl;

        const bar = document.createElement("div");
        bar.className = "ai_feedback_bar";
        bar.dataset.messageUid = uid;

        bar.innerHTML = `
            <button type="button" class="ai_feedback_btn" data-action="up" title="${_t("Helpful answer")}">
                <i class="fa fa-thumbs-up"></i>
            </button>
            <button type="button" class="ai_feedback_btn" data-action="down" title="${_t("Not helpful")}">
                <i class="fa fa-thumbs-down"></i>
            </button>
            <button type="button" class="ai_feedback_btn" data-action="comment" title="${_t("Leave a comment")}">
                <i class="fa fa-comment"></i>
            </button>
        `;

        bar.addEventListener("click", (ev) => {
            const btn = ev.target.closest("button.ai_feedback_btn");
            if (!btn) return;

            const action = btn.dataset.action;
            const messageUid = bar.dataset.messageUid;
            const { html, text } = this._getMessageBody(chatItemEl);

            if (action === "up") {
                this._setSelectedVote(bar, "up");
                this._submitAiFeedback({
                    message_uid: messageUid,
                    vote: "up",
                    comment: "",
                    message_body_html: html,
                    message_body_text: text,
                });
                return;
            }

            if (action === "down") {
                this._setSelectedVote(bar, "down");
                this._submitAiFeedback({
                    message_uid: messageUid,
                    vote: "down",
                    comment: "",
                    message_body_html: html,
                    message_body_text: text,
                });
                return;
            }

            if (action === "comment") {
                this._toggleFeedbackQuickPopover({
                    chatItemEl,
                    anchorBtn: btn,
                    messageUid,
                    messageHtml: html,
                    messageText: text,
                });
                return;
            }
        });

        messageRoot.appendChild(bar);

        requestAnimationFrame(() => {
            this._ensureCopyButtons?.();
        });
    }

    _toggleFeedbackQuickPopover({ chatItemEl, anchorBtn, messageUid, messageHtml, messageText }) {
        if (this._activeFeedbackPopover) this._closeFeedbackPopover();

        const portal = this.chatUiRef?.el || this.containerRef?.el;
        if (!portal || !anchorBtn) return;

        const pop = document.createElement("div");
        pop.className = "ai_feedback_popover ai_feedback_popover--quick";
        pop.dataset.messageUid = messageUid;

        pop.innerHTML = `
          <div class="ai_feedback_popover_title">${_t("Quick feedback")}</div>

          <div class="ai_feedback_quick_grid">
            <button type="button" class="ai_feedback_quick_btn" data-act="excellent">
              <i class="fa fa-star"></i><span>${_t("Excellent")}</span>
            </button>

            <button type="button" class="ai_feedback_quick_btn" data-act="unclear">
              <i class="fa fa-question-circle"></i><span>${_t("Unclear")}</span>
            </button>

            <button type="button" class="ai_feedback_quick_btn" data-act="technical">
              <i class="fa fa-wrench"></i><span>${_t("Technical issue")}</span>
            </button>

            <button type="button" class="ai_feedback_quick_btn" data-act="comment">
              <i class="fa fa-comment"></i><span>${_t("Comment")}</span>
            </button>
          </div>

          <div class="ai_feedback_actions">
            <button type="button" class="btn btn-secondary btn-sm" data-act="cancel">${_t("Cancel")}</button>
          </div>
        `;

        const stopOnly = (e) => e.stopPropagation();
        pop.addEventListener("pointerdown", stopOnly, true);
        pop.addEventListener("mousedown", stopOnly, true);
        pop.addEventListener("keydown", stopOnly, true);

        portal.appendChild(pop);

        pop.style.position = "fixed";
        pop.style.zIndex = "10000";
        pop.style.pointerEvents = "auto";

        this._setComposerAutoFocus(false);

        const place = () => {
            const r = anchorBtn.getBoundingClientRect();
            let left = r.left;
            let top = r.bottom + 8;

            const pr = pop.getBoundingClientRect();
            const pad = 8;

            if (left + pr.width > window.innerWidth - pad) left = window.innerWidth - pr.width - pad;
            if (left < pad) left = pad;

            if (top + pr.height > window.innerHeight - pad) top = r.top - pr.height - pad;
            if (top < pad) top = pad;

            pop.style.left = `${left}px`;
            pop.style.top = `${top}px`;
        };

        place();
        requestAnimationFrame(place);

        const onClick = (ev) => {
            const btn = ev.target.closest("button");
            if (!btn) return;

            const act = btn.dataset.act;
            if (!act) return;

            const closeAndOpenTextarea = (opts) => {
                this._closeFeedbackPopover();
                this._toggleFeedbackPopover({
                    chatItemEl,
                    anchorBtn,
                    messageUid,
                    messageHtml,
                    messageText,
                    ...opts,
                });
            };

            if (act === "cancel") {
                this._closeFeedbackPopover();
                return;
            }

            if (act === "excellent") {
                this._submitAiFeedback(
                    {
                        message_uid: messageUid,
                        vote: "up",
                        comment: "",
                        message_body_html: messageHtml,
                        message_body_text: messageText,
                    },
                    { eventName: "ai_feedback" }
                );
                this._closeFeedbackPopover();
                return;
            }

            if (act === "unclear") {
                closeAndOpenTextarea({
                    eventName: "ai_feedback_unclear",
                    title: _t("What was unclear?"),
                    placeholder: _t("Tell us what felt confusing or incomplete..."),
                    presetVote: "down",
                });
                return;
            }

            if (act === "technical") {
                closeAndOpenTextarea({
                    eventName: "ai_feedback_technical_issue",
                    title: _t("Describe the technical issue"),
                    placeholder: _t("What went wrong? (error, stuck, wrong output, etc.)"),
                    presetVote: "",
                });
                return;
            }

            if (act === "comment") {
                closeAndOpenTextarea({
                    eventName: "ai_feedback",
                    title: _t("Feedback about this answer"),
                    placeholder: _t("Tell us what we can improve..."),
                    presetVote: "",
                });
                return;
            }
        };

        pop.addEventListener("click", onClick, true);

        const onDocMouseDown = (e) => {
            if (!pop.contains(e.target) && e.target !== anchorBtn) this._closeFeedbackPopover();
        };
        const onKeyDown = (e) => {
            if (e.key === "Escape") this._closeFeedbackPopover();
        };

        document.addEventListener("mousedown", onDocMouseDown, true);
        document.addEventListener("keydown", onKeyDown, true);
        window.addEventListener("resize", place, true);
        window.addEventListener("scroll", place, true);

        this._activeFeedbackPopover = pop;
        pop._onDocMouseDown = onDocMouseDown;
        pop._onKeyDown = onKeyDown;
        pop._onReflow = place;
        pop._onQuickClick = onClick;
    }

    _forceOffcanvasCleanup() {
        if (document.querySelector(".offcanvas.show")) return;

        document.querySelectorAll(".offcanvas-backdrop").forEach((b) => b.remove());
        document.body.classList.remove("offcanvas-open");

        if (!document.querySelector(".modal.show")) {
            document.body.classList.remove("modal-open");
            document.body.style.removeProperty("overflow");
            document.body.style.removeProperty("padding-right");
        }
    }

    _toggleFeedbackPopover({
        chatItemEl,
        anchorBtn,
        messageUid,
        messageHtml,
        messageText,
        eventName = "ai_feedback",
        title = _t("Feedback about this answer"),
        placeholder = _t("Tell us what we can improve..."),
        presetVote = "",
    }) {
        if (this._activeFeedbackPopover) {
            if (this._activeFeedbackPopover.dataset.messageUid === messageUid) {
                this._closeFeedbackPopover();
                return;
            }
            this._closeFeedbackPopover();
        }

        const portal = this.chatUiRef?.el || this.containerRef?.el;
        if (!portal || !anchorBtn) return;

        const pop = document.createElement("div");
        pop.className = "ai_feedback_popover";
        pop.dataset.messageUid = messageUid;
        pop.dataset.eventName = eventName;
        pop.dataset.presetVote = presetVote;

        pop.innerHTML = `
          <div class="ai_feedback_popover_title">${title}</div>
          <textarea class="ai_feedback_text" rows="3" placeholder="${placeholder}"></textarea>
          <div class="ai_feedback_actions">
            <button type="button" class="btn btn-primary btn-sm" data-act="send">${_t("Send")}</button>
            <button type="button" class="btn btn-secondary btn-sm" data-act="cancel">${_t("Cancel")}</button>
          </div>
        `;

        const stopOnly = (e) => e.stopPropagation();
        pop.addEventListener("pointerdown", stopOnly, true);
        pop.addEventListener("mousedown", stopOnly, true);
        pop.addEventListener("keydown", stopOnly, true);

        portal.appendChild(pop);

        pop.style.position = "fixed";
        pop.style.zIndex = "10000";
        pop.style.pointerEvents = "auto";

        this._setComposerAutoFocus(false);

        const place = () => {
            const r = anchorBtn.getBoundingClientRect();
            let left = r.left;
            let top = r.bottom + 8;

            const pr = pop.getBoundingClientRect();
            const pad = 8;

            if (left + pr.width > window.innerWidth - pad) left = window.innerWidth - pr.width - pad;
            if (left < pad) left = pad;

            if (top + pr.height > window.innerHeight - pad) top = r.top - pr.height - pad;
            if (top < pad) top = pad;

            pop.style.left = `${left}px`;
            pop.style.top = `${top}px`;
        };

        place();
        requestAnimationFrame(place);

        const ta = pop.querySelector(".ai_feedback_text");
        if (ta) {
            ta.tabIndex = 0;
            ta.style.pointerEvents = "auto";
            setTimeout(() => ta.focus({ preventScroll: true }), 0);
        }

        const btnSend = pop.querySelector('button[data-act="send"]');
        const btnCancel = pop.querySelector('button[data-act="cancel"]');

        const onSend = (e) => {
            e.preventDefault();
            e.stopPropagation();

            const text = ta?.value?.trim() || "";
            const eventNameFinal = pop.dataset.eventName || "ai_feedback";
            const voteFinal = pop.dataset.presetVote || "";

            this._submitAiFeedback(
                {
                    message_uid: messageUid,
                    comment: text,
                    vote: voteFinal,
                    message_body_html: messageHtml,
                    message_body_text: messageText,
                },
                { eventName: eventNameFinal }
            );

            this._closeFeedbackPopover();
        };

        const onCancel = (e) => {
            e.preventDefault();
            e.stopPropagation();
            this._closeFeedbackPopover();
        };

        btnSend?.addEventListener("click", onSend, true);
        btnCancel?.addEventListener("click", onCancel, true);

        const onDocMouseDown = (e) => {
            if (!pop.contains(e.target) && e.target !== anchorBtn) this._closeFeedbackPopover();
        };

        const onKeyDown = (e) => {
            if (e.key === "Escape") this._closeFeedbackPopover();
        };

        document.addEventListener("mousedown", onDocMouseDown, true);
        document.addEventListener("keydown", onKeyDown, true);
        window.addEventListener("resize", place, true);
        window.addEventListener("scroll", place, true);

        this._activeFeedbackPopover = pop;
        pop._onDocMouseDown = onDocMouseDown;
        pop._onKeyDown = onKeyDown;
        pop._onReflow = place;
        pop._onSend = onSend;
        pop._onCancel = onCancel;
    }

    _closeFeedbackPopover() {
        if (!this._activeFeedbackPopover) return;
        const pop = this._activeFeedbackPopover;

        document.removeEventListener("mousedown", pop._onDocMouseDown, true);
        document.removeEventListener("keydown", pop._onKeyDown, true);
        window.removeEventListener("resize", pop._onReflow, true);
        window.removeEventListener("scroll", pop._onReflow, true);

        const btnSend = pop.querySelector('button[data-act="send"]');
        const btnCancel = pop.querySelector('button[data-act="cancel"]');
        btnSend?.removeEventListener("click", pop._onSend, true);
        btnCancel?.removeEventListener("click", pop._onCancel, true);

        if (pop._onQuickClick) pop.removeEventListener("click", pop._onQuickClick, true);

        this._setComposerAutoFocus(true);

        pop.remove();
        this._activeFeedbackPopover = null;
        this._focusComposerInput();
    }

    async _submitAiFeedback(payload, opts = {}) {
        const fullPayload = { ...payload, context: this.state.currentContext };
        const eventName = opts?.eventName || "ai_feedback";

        return this.aiWs
            .sendEvent({
                type: "feedback_event",
                event_name: eventName,
                event_data: fullPayload,
                awaitAck: true,
            })
            .then(() => {
                this.notification.add(_t("Feedback sent. Thank you for helping improve the tutor!"), {
                    type: "success",
                });
            })
            .catch((e) => {
                console.warn("[ai_sidebar] feedback send failed:", e);
                this.notification.add(_t("Could not send your feedback."), { type: "danger" });
            });
    }
    // Resize
    onMouseDown(event) {
        event.preventDefault();
        if (!this.containerRef.el || !this.handleRef.el) return;

        this.state.isResizing = true;
        const bounds = this.containerRef.el.getBoundingClientRect();
        this.refW = bounds.width;
        this.refX = event.clientX;

        document.documentElement.style.cursor = "e-resize";
        this.handleRef.el.classList.add("bg-info");
    }

    onMouseMove(event) {
        event.preventDefault();
        const width = Math.min(Math.max(this.refW + (this.refX - event.clientX), 300), 600);
        this.state.width = `${width}px`;
    }

    onMouseUp() {
        this.state.isResizing = false;
        document.documentElement.style.cursor = "default";
        this.handleRef.el.classList.remove("bg-info");
    }
}

registry.category("main_components").add("AiSidebar", { Component: AiSidebar });
