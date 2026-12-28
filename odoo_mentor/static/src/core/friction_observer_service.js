/* eslint-disable */
/** @odoo-module **/

import { registry } from "@web/core/registry";
import { rpc, rpcBus } from "@web/core/network/rpc";
import { user } from "@web/core/user";
import { session } from "@web/session";
import {
    CONTEXTUAL_SUGGESTION_CLEAR_EVENT,
    CONTEXTUAL_SUGGESTION_EVENT,
    CONTEXTUAL_SUGGESTION_STATE_KEY,
    FRICTION_STORAGE_KEY,
    PROACTIVE_SUGGESTION_CLEAR_EVENT,
    PROACTIVE_SUGGESTION_EVENT,
    buildContextualScreenKey,
    createFrictionTracker,
    resolveAppBucket,
    sanitizeContextualRoute,
} from "./friction_detector";
import { extractScreenSignatureFromRuntime } from "./screen_signature";
import { EXERCISE_COMPLETED_RECORDED_EVENT } from "./tutor_analytics";
import { detectOdooUserLang } from "./user_lang";

const HESITATION_POLL_MS = 10000;
const CONTEXTUAL_DEBOUNCE_MS = 1200;
const CONTEXTUAL_CACHE_TTL_MS = 5 * 60 * 1000;
const CONTEXTUAL_CACHE_MAX_ENTRIES = 40;
const MAX_PENDING_RPC_URLS = 200;
const ERROR_DIALOG_SELECTOR =
    ".o_dialog .o_error_dialog, .modal .o_error_dialog, .o_warning_dialog, .modal-dialog .o_dialog_warning";
const DANGER_NOTIFICATION_SELECTOR =
    ".o_notification.bg-danger, .o_notification.border-danger, .o_notification .o_notification_bar.bg-danger";
const IGNORED_RPC_PREFIXES = [
    "/ai_chat/",
    "/bus/",
    "/mail/",
    "/longpolling/",
    "/websocket/",
    "/odoo_mentor/",
];

function cleanText(value, maxLen = 240) {
    return String(value || "")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, maxLen);
}

function getActiveSettingsSection() {
    try {
        const selectedTab = document.querySelector(
            ".settings_tab .tab.selected, .o_setting_container .settings_tab .selected"
        );
        const tabText = cleanText(selectedTab?.textContent, 80);
        if (tabText) return tabText;
        const visibleBlock = document.querySelector(
            ".o_settings_container .app_settings_block:not(.d-none)"
        );
        return cleanText(
            visibleBlock?.getAttribute("data-string") || visibleBlock?.getAttribute("data-key"),
            80
        );
    } catch {
        return "";
    }
}

function resolveFieldLabel(target) {
    try {
        const widget = target?.closest?.(".o_field_widget");
        if (!widget) return "";
        const input = widget.querySelector("input, textarea, select");
        const inputId = input?.getAttribute("id");
        if (inputId) {
            const label = document.querySelector(`label[for="${CSS.escape(inputId)}"]`);
            const labelText = cleanText(label?.textContent, 60);
            if (labelText) return labelText;
        }
        const wrap = widget.closest(".o_wrap_field, .o_inner_group tr, .d-flex");
        const wrapLabel = wrap?.querySelector(".o_form_label, label");
        const wrapText = cleanText(wrapLabel?.textContent, 60);
        if (wrapText) return wrapText;
        const fieldName = cleanText(widget.getAttribute("name"), 60);
        if (fieldName && fieldName !== "name" && fieldName !== "id") {
            return fieldName.replace(/_/g, " ");
        }
    } catch {
        // Ignore DOM label lookup errors.
    }
    return "";
}

function getCurrentRouteFromDom() {
    try {
        const roots = Array.from(
            document.querySelectorAll(
                ".o_control_panel_breadcrumbs .o_breadcrumb, .o_navbar_breadcrumbs .o_breadcrumb, .o_fallback_breadcrumbs .o_breadcrumb"
            )
        );
        const root = roots.find((el) => el?.getClientRects?.().length) || roots[0];
        if (!root) return "";
        const parts = Array.from(root.querySelectorAll(".breadcrumb .breadcrumb-item a"), (el) =>
            cleanText(el.textContent, 80)
        );
        const currentLabel = cleanText(
            root.querySelector(".o_last_breadcrumb_item")?.textContent,
            80
        );
        if (currentLabel) parts.push(currentLabel);
        return parts
            .filter((part, idx, arr) => part && part !== "..." && arr[idx - 1] !== part)
            .join(" / ");
    } catch {
        return "";
    }
}

function getScopedStorageKey() {
    try {
        const db = cleanText(session?.db || window.odoo?.session_info?.db, 64);
        const rawUid =
            user?.userId ??
            session?.uid ??
            session?.user_id ??
            window.odoo?.session_info?.uid;
        const uid = Array.isArray(rawUid) ? rawUid[0] : rawUid;
        if (db && uid) {
            return `${FRICTION_STORAGE_KEY}:${db}:${uid}`;
        }
    } catch {
        // Fallback to default key.
    }
    return FRICTION_STORAGE_KEY;
}

function isExerciseOrRecorderBusy(env) {
    try {
        if (window.__AI_TUTOR_PROCESS_ACTIVE__) return true;
        const cta = window.__AI_TUTOR_EXERCISE_CTA__;
        if (cta?.visible) return true;
        const dryRun = window.__AI_TUTOR_DRY_RUN_STATE__;
        if (dryRun?.active) return true;
        const recStatus = env?.services?.ai_recorder?.status || window.aiRecorder?.status;
        if (recStatus === "recording" || recStatus === "paused") return true;
    } catch {
        // Ignore guard read errors.
    }
    return false;
}

function isTutorBusy(env) {
    try {
        if (window.__AI_TUTOR_CHAT_OPEN__ || isExerciseOrRecorderBusy(env)) return true;
        if (document.getElementById("offcanvasAiSidebar")?.classList?.contains("show")) {
            return true;
        }
        if (window.__AI_TUTOR_OWL_PREVIEW__?.quotaCtaVisible) return true;
    } catch {
        // Ignore guard read errors.
    }
    return false;
}

function isAbortedOrLostRpcError(err) {
    if (!err) return false;
    const ctorName = String(err.constructor?.name || "");
    const name = String(err.name || "");
    const message = String(err.message || "");
    return (
        ctorName === "ConnectionAbortedError" ||
        ctorName === "ConnectionLostError" ||
        name === "ConnectionAbortedError" ||
        name === "ConnectionLostError" ||
        /ConnectionAbortedError|ConnectionLostError|XmlHttpRequestError abort|couldn't be established or was interrupted/i.test(
            message
        )
    );
}

function extractRpcErrorMessage(detail) {
    if (!detail || typeof detail !== "object") return "";
    const err = detail.error ?? detail.result?.error ?? null;
    if (err != null) {
        if (isAbortedOrLostRpcError(err)) return "";
        if (typeof err === "string") return cleanText(err, 240);
        return cleanText(
            err?.data?.message ||
                err?.message ||
                err?.subType ||
                err?.subtype ||
                err?.exceptionName ||
                "",
            240
        );
    }
    // Detect Odoo display_notification client actions with type === "danger"
    const res = detail.result;
    if (
        res &&
        res.type === "ir.actions.client" &&
        res.tag === "display_notification" &&
        res.params?.type === "danger"
    ) {
        return cleanText(res.params?.message || res.params?.title || "", 240);
    }
    return "";
}

function resolveFormIsNew(controller, contextService, viewType) {
    if (viewType !== "form") return false;
    try {
        const root = controller?.model?.root;
        if (typeof root?.isNew === "boolean") {
            return root.isNew;
        }
        const resId =
            controller?.currentState?.resId ??
            controller?.state?.resId ??
            controller?.props?.resId ??
            root?.resId ??
            contextService?.getContext?.()?.resId ??
            null;
        if (resId && Number(resId) > 0) {
            return false;
        }
        const pathname = window.location.pathname || "";
        if (/\/\d+(\?|$)/.test(pathname)) {
            return false;
        }
        if (/\/new(\?|$)/.test(pathname)) {
            return true;
        }
        if (document.querySelector(".o_form_status_indicator_new_record")) {
            return true;
        }
        return Boolean(
            document.querySelector(".o_form_view .o_form_renderer.o_form_editable:not(.o_form_saved)")
        );
    } catch {
        return false;
    }
}

export const frictionObserverService = {
    dependencies: ["context_service"],

    start(env, { context_service: contextService }) {
        if (window.__AI_TUTOR_FRICTION_OBSERVER_INSTALLED) {
            return {};
        }
        window.__AI_TUTOR_FRICTION_OBSERVER_INSTALLED = true;

        const storage = (() => {
            try {
                return window.localStorage || null;
            } catch {
                return null;
            }
        })();

        const tracker = createFrictionTracker({
            storage,
            storageKey: getScopedStorageKey(),
        });
        window.__AI_TUTOR_FRICTION_TRACKER__ = tracker;

        let lastAppBucket = null;
        let lastContextualScreenKey = "";
        let contextualTimer = null;
        let contextualReqSeq = 0;
        const contextualCache = new Map();
        const pendingRpcUrls = new Map();

        const emitContextualSuggestion = (suggestion) => {
            if (suggestion && suggestion.exercise_code && suggestion.title) {
                window[CONTEXTUAL_SUGGESTION_STATE_KEY] = suggestion;
                window.dispatchEvent(
                    new CustomEvent(CONTEXTUAL_SUGGESTION_EVENT, {
                        detail: { suggestion },
                    })
                );
            } else {
                window[CONTEXTUAL_SUGGESTION_STATE_KEY] = null;
                window.dispatchEvent(new CustomEvent(CONTEXTUAL_SUGGESTION_CLEAR_EVENT));
            }
        };

        const clearContextualState = () => {
            if (contextualTimer) {
                clearTimeout(contextualTimer);
                contextualTimer = null;
            }
            contextualReqSeq += 1;
            lastContextualScreenKey = "";
            emitContextualSuggestion(null);
        };

        const scheduleContextualLookup = (ctx) => {
            const screenKey = buildContextualScreenKey(ctx);
            if (!screenKey) {
                clearContextualState();
                return;
            }
            if (screenKey === lastContextualScreenKey) return;
            lastContextualScreenKey = screenKey;
            if (contextualTimer) {
                clearTimeout(contextualTimer);
                contextualTimer = null;
            }
            const reqSeq = ++contextualReqSeq;

            const cached = contextualCache.get(screenKey);
            if (cached && Date.now() - cached.ts < CONTEXTUAL_CACHE_TTL_MS) {
                const dismissed = new Set(tracker.getDismissedExerciseIds());
                const cachedCode = cached.suggestion?.exercise_code;
                if (!cachedCode || !dismissed.has(cachedCode)) {
                    if (!isExerciseOrRecorderBusy(env)) {
                        emitContextualSuggestion(cached.suggestion);
                    }
                    return;
                }
                contextualCache.delete(screenKey);
            }

            // Clear stale suggestion from the previous screen immediately on cache miss.
            emitContextualSuggestion(null);

            contextualTimer = setTimeout(async () => {
                contextualTimer = null;
                if (reqSeq !== contextualReqSeq || isExerciseOrRecorderBusy(env)) {
                    lastContextualScreenKey = "";
                    return;
                }
                const liveCtx = readContext();
                const liveKey = buildContextualScreenKey(liveCtx);
                if (!liveKey || liveKey !== screenKey) {
                    lastContextualScreenKey = "";
                    return;
                }
                try {
                    const lang = detectOdooUserLang?.() || "en";
                    const safeRoute = sanitizeContextualRoute(
                        liveCtx.route,
                        liveCtx.viewType,
                        liveCtx.model
                    );
                    const response = await rpc("/ai_chat/proactive/suggestion", {
                        friction_type: "screen_visit",
                        model: liveCtx.model || null,
                        route: safeRoute || null,
                        view_type: liveCtx.viewType || null,
                        action_xml_id: liveCtx.actionXmlId || null,
                        menu_xml_id: liveCtx.menuXmlId || null,
                        recent_labels: [],
                        dismissed_exercise_ids: tracker.getDismissedExerciseIds(),
                        lang,
                    });
                    if (reqSeq !== contextualReqSeq || isExerciseOrRecorderBusy(env)) {
                        lastContextualScreenKey = "";
                        return;
                    }
                    const suggestion = response?.suggestion || null;
                    const enriched =
                        suggestion && suggestion.exercise_code && suggestion.title
                            ? { ...suggestion, screenKey }
                            : null;
                    if (contextualCache.size >= CONTEXTUAL_CACHE_MAX_ENTRIES) {
                        const oldestKey = contextualCache.keys().next().value;
                        contextualCache.delete(oldestKey);
                    }
                    contextualCache.set(screenKey, { ts: Date.now(), suggestion: enriched });
                    emitContextualSuggestion(enriched);
                } catch {
                    lastContextualScreenKey = "";
                    emitContextualSuggestion(null);
                }
            }, CONTEXTUAL_DEBOUNCE_MS);
        };

        const readContext = () => {
            const controller = env.services.action?.currentController;
            const sig = extractScreenSignatureFromRuntime({
                controller,
                menuService: env.services.menu,
                contextService,
                router: env.services.router,
            });
            const viewType = sig.view_type || null;
            const model = sig.model || contextService?.getContext?.()?.model || null;
            let route = getCurrentRouteFromDom();
            if (model === "res.config.settings") {
                const section = getActiveSettingsSection();
                if (section && !route.toLowerCase().includes(section.toLowerCase())) {
                    route = route ? `${route} / ${section}` : `Settings / ${section}`;
                }
            }
            return {
                model,
                route,
                viewType,
                actionXmlId: sig.action_xml_id || null,
                menuXmlId: sig.menu_xml_id || null,
                isNew: resolveFormIsNew(controller, contextService, viewType),
            };
        };

        const dispatchTrigger = async (trigger) => {
            if (!trigger || isTutorBusy(env) || !tracker.canSuggest()) return;
            tracker.setInFlight(true);
            try {
                const lang = detectOdooUserLang?.() || "en";
                const response = await rpc("/ai_chat/proactive/suggestion", {
                    ...trigger,
                    lang,
                });
                const suggestion = response?.suggestion || null;
                if (
                    suggestion &&
                    suggestion.exercise_code &&
                    suggestion.title &&
                    !isTutorBusy(env)
                ) {
                    tracker.markSuggested(suggestion.exercise_code);
                    window.dispatchEvent(
                        new CustomEvent(PROACTIVE_SUGGESTION_EVENT, {
                            detail: { suggestion },
                        })
                    );
                }
            } catch {
                // Proactive suggestions must never surface errors to the user.
            } finally {
                tracker.setInFlight(false);
            }
        };

        // 1. Navigation observer (Odoo 18-20 History API + ActionManager UI updates)
        const onNavigate = () => {
            const ctx = readContext();
            const nextBucket = resolveAppBucket(ctx.model, ctx.menuXmlId, ctx.route);
            if (lastAppBucket && nextBucket && nextBucket !== lastAppBucket) {
                window.dispatchEvent(new CustomEvent(PROACTIVE_SUGGESTION_CLEAR_EVENT));
            }
            lastAppBucket = nextBucket;

            if (isExerciseOrRecorderBusy(env)) {
                clearContextualState();
            } else {
                scheduleContextualLookup(ctx);
            }

            if (isTutorBusy(env)) return;
            const trigger = tracker.recordNavigation(ctx);
            if (trigger) dispatchTrigger(trigger);
        };
        try {
            env.bus?.addEventListener?.("ACTION_MANAGER:UI-UPDATED", onNavigate);
        } catch {}
        window.addEventListener("popstate", onNavigate, true);

        // 2. RPC error bus listener (track data.id -> url on RPC:REQUEST since RPC:RESPONSE omits url)
        const onRpcRequest = (ev) => {
            const detail = ev?.detail;
            const id = detail?.data?.id;
            const url = typeof detail?.url === "string" ? detail.url : "";
            if (id != null && url) {
                if (pendingRpcUrls.size >= MAX_PENDING_RPC_URLS) {
                    const oldestKey = pendingRpcUrls.keys().next().value;
                    pendingRpcUrls.delete(oldestKey);
                }
                pendingRpcUrls.set(id, url);
            }
        };

        const onRpcResponse = (ev) => {
            const detail = ev?.detail;
            const id = detail?.data?.id;
            let url = typeof detail?.url === "string" ? detail.url : "";
            if (id != null && pendingRpcUrls.has(id)) {
                url = url || pendingRpcUrls.get(id) || "";
                pendingRpcUrls.delete(id);
            }
            if (isTutorBusy(env)) return;
            if (!detail || detail.settings?.silent) return;
            if (IGNORED_RPC_PREFIXES.some((prefix) => url.includes(prefix))) return;
            const errorMessage = extractRpcErrorMessage(detail);
            if (!errorMessage) return;
            const trigger = tracker.recordError({
                ...readContext(),
                errorMessage,
            });
            if (trigger) dispatchTrigger(trigger);
        };
        try {
            rpcBus?.addEventListener?.("RPC:REQUEST", onRpcRequest);
            rpcBus?.addEventListener?.("RPC:RESPONSE", onRpcResponse);
        } catch {}

        // 3. DOM observer for error/warning dialogs & danger notifications (fast-filtered)
        const seenNodes = new WeakSet();
        const mutationObserver = new MutationObserver((mutations) => {
            if (isTutorBusy(env)) return;
            for (const mutation of mutations) {
                for (const node of mutation.addedNodes) {
                    if (!(node instanceof Element)) continue;
                    if (
                        node.id === "offcanvasAiSidebar" ||
                        node.closest?.('[data-ai-tutor-ignore-event="true"]')
                    ) {
                        continue;
                    }
                    const cls = node.className;
                    const maybeRelevant =
                        typeof cls === "string" &&
                        (cls.includes("o-overlay") ||
                            cls.includes("modal") ||
                            cls.includes("o_dialog") ||
                            cls.includes("o_notification") ||
                            cls.includes("o_warning_dialog") ||
                            cls.includes("o_error_dialog") ||
                            cls.includes("o-main-components-container"));
                    if (!maybeRelevant) continue;

                    const matched = node.matches?.(
                        `${ERROR_DIALOG_SELECTOR}, ${DANGER_NOTIFICATION_SELECTOR}`
                    )
                        ? node
                        : node.querySelector?.(
                              `${ERROR_DIALOG_SELECTOR}, ${DANGER_NOTIFICATION_SELECTOR}`
                          );
                    if (!matched) continue;
                    const container =
                        matched.closest?.(".o_notification, .o_dialog, .modal-dialog") || matched;
                    if (seenNodes.has(container)) continue;
                    seenNodes.add(container);
                    const errorMessage = cleanText(
                        container.querySelector?.(
                            ".o_notification_content, .modal-body, .o_dialog_error_text"
                        )?.textContent || container.textContent,
                        240
                    );
                    if (!errorMessage) continue;
                    const trigger = tracker.recordError({
                        ...readContext(),
                        errorMessage,
                    });
                    if (trigger) {
                        dispatchTrigger(trigger);
                        return;
                    }
                }
            }
        });
        if (document.body) {
            mutationObserver.observe(document.body, { childList: true, subtree: true });
        }

        // 4. Click & input listeners (Save, Discard, Edit, Record Open, Search)
        const onClick = (ev) => {
            const target = ev.target instanceof Element ? ev.target : null;
            if (!target || target.closest?.('[data-ai-tutor-ignore-event="true"]')) return;
            if (isTutorBusy(env)) return;

            if (target.closest?.(".o_form_button_save")) {
                tracker.recordFormAction("save", readContext());
                return;
            }
            if (target.closest?.(".o_form_button_cancel")) {
                const trigger = tracker.recordFormAction("discard", {
                    ...readContext(),
                    label: cleanText(target.textContent, 60),
                });
                if (trigger) dispatchTrigger(trigger);
                return;
            }
            if (target.closest?.(".o_data_row, .o_kanban_record")) {
                tracker.recordRecordOpened();
                return;
            }
            const tab = target.closest?.('.o_notebook .nav-link, [role="tab"], .settings_tab .tab');
            if (tab) {
                tracker.recordLabel(tab.textContent || tab.getAttribute("aria-label"));
                return;
            }
            const btn = target.closest?.("button, .o_menu_sections a, .dropdown-item");
            if (btn) {
                tracker.recordLabel(btn.textContent || btn.getAttribute("aria-label"));
            }
        };

        const onFormEdit = (ev) => {
            const target = ev.target instanceof Element ? ev.target : null;
            if (!target || isTutorBusy(env)) return;
            if (target.closest?.(".o_form_view")) {
                const fieldLabel = resolveFieldLabel(target);
                if (fieldLabel) tracker.recordLabel(fieldLabel);
                tracker.recordFormAction("edit", readContext());
            }
        };

        const onFormFocus = (ev) => {
            const target = ev.target instanceof Element ? ev.target : null;
            if (!target || isTutorBusy(env)) return;
            if (target.closest?.(".o_form_view")) {
                const fieldLabel = resolveFieldLabel(target);
                if (fieldLabel) tracker.recordLabel(fieldLabel);
            }
        };

        let searchTimer = null;
        const onSearchKeydown = (ev) => {
            if (ev.key !== "Enter") return;
            const target = ev.target instanceof Element ? ev.target : null;
            if (!target?.matches?.(".o_searchview_input")) return;
            const query = cleanText(target.value, 80);
            if (!query || query.length < 2) return;
            if (searchTimer) clearTimeout(searchTimer);
            searchTimer = setTimeout(() => {
                if (isTutorBusy(env)) return;
                const ctx = readContext();
                if (ctx.viewType && ctx.viewType !== "list" && ctx.viewType !== "kanban") {
                    return;
                }
                const rows = document.querySelectorAll(".o_data_row, .o_kanban_record").length;
                const trigger = tracker.recordSearch({
                    ...ctx,
                    query,
                    resultCount: rows,
                });
                if (trigger) dispatchTrigger(trigger);
            }, 600);
        };

        document.addEventListener("click", onClick, true);
        document.addEventListener("change", onFormEdit, true);
        document.addEventListener("focusin", onFormFocus, true);
        document.addEventListener("keydown", onSearchKeydown, true);

        // 5. Hesitation poll (skip when tab is hidden; sync current form without mutating navEvents)
        const hesitationTimer = setInterval(() => {
            if (document.hidden || isTutorBusy(env)) return;
            const ctx = readContext();
            tracker.syncForm(ctx);
            const trigger = tracker.checkHesitation(ctx);
            if (trigger) dispatchTrigger(trigger);
        }, HESITATION_POLL_MS);

        const onExerciseCompleted = () => {
            contextualCache.clear();
            clearContextualState();
            if (!isExerciseOrRecorderBusy(env)) {
                scheduleContextualLookup(readContext());
            }
        };
        window.addEventListener(EXERCISE_COMPLETED_RECORDED_EVENT, onExerciseCompleted);

        return {
            tracker,
            stop() {
                try {
                    env.bus?.removeEventListener?.("ACTION_MANAGER:UI-UPDATED", onNavigate);
                } catch {}
                window.removeEventListener("popstate", onNavigate, true);
                window.removeEventListener(EXERCISE_COMPLETED_RECORDED_EVENT, onExerciseCompleted);
                try {
                    rpcBus?.removeEventListener?.("RPC:REQUEST", onRpcRequest);
                    rpcBus?.removeEventListener?.("RPC:RESPONSE", onRpcResponse);
                } catch {}
                pendingRpcUrls.clear();
                mutationObserver.disconnect();
                document.removeEventListener("click", onClick, true);
                document.removeEventListener("change", onFormEdit, true);
                document.removeEventListener("focusin", onFormFocus, true);
                document.removeEventListener("keydown", onSearchKeydown, true);
                clearInterval(hesitationTimer);
                if (searchTimer) clearTimeout(searchTimer);
                clearContextualState();
                contextualCache.clear();
                window.__AI_TUTOR_FRICTION_OBSERVER_INSTALLED = false;
                window.__AI_TUTOR_FRICTION_TRACKER__ = null;
            },
        };
    },
};

if (!window.__AI_TUTOR_FRICTION_OBSERVER_SERVICE_REGISTERED) {
    window.__AI_TUTOR_FRICTION_OBSERVER_SERVICE_REGISTERED = true;
    registry.category("services").add("friction_observer", frictionObserverService);
}
