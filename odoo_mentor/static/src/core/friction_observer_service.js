/* eslint-disable */
/** @odoo-module **/

import { registry } from "@web/core/registry";
import { rpc, rpcBus } from "@web/core/network/rpc";
import {
    FRICTION_STORAGE_KEY,
    PROACTIVE_SUGGESTION_CLEAR_EVENT,
    PROACTIVE_SUGGESTION_EVENT,
    createFrictionTracker,
    resolveAppBucket,
} from "./friction_detector";
import { extractScreenSignatureFromRuntime } from "./screen_signature";
import { detectOdooUserLang } from "./user_lang";

const HESITATION_POLL_MS = 10000;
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
        const info = window.odoo?.session_info || {};
        const db = cleanText(info.db, 64);
        const uid = info.uid ?? info.user_id;
        if (db && uid) {
            return `${FRICTION_STORAGE_KEY}:${db}:${uid}`;
        }
    } catch {
        // Fallback to default key.
    }
    return FRICTION_STORAGE_KEY;
}

function isTutorBusy(env) {
    try {
        if (window.__AI_TUTOR_CHAT_OPEN__ || window.__AI_TUTOR_PROCESS_ACTIVE__) return true;
        if (document.getElementById("offcanvasAiSidebar")?.classList?.contains("show")) {
            return true;
        }
        const preview = window.__AI_TUTOR_OWL_PREVIEW__;
        if (preview?.visible && preview?.message) return true;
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

function isAbortedRpcError(err) {
    if (!err) return false;
    const name = String(err.name || "");
    const message = String(err.message || "");
    return (
        name === "ConnectionAbortedError" ||
        /ConnectionAbortedError|XmlHttpRequestError abort/i.test(message)
    );
}

function extractRpcErrorMessage(detail) {
    if (!detail || typeof detail !== "object") return "";
    if (detail.error != null) {
        const err = detail.error;
        if (isAbortedRpcError(err)) return "";
        if (typeof err === "string") return cleanText(err, 240);
        return cleanText(
            err?.data?.message || err?.message || err?.subtype || err?.exceptionName || "",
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
            controller?.props?.resId ??
            root?.resId ??
            contextService?.getContext?.()?.resId ??
            null;
        if (resId && Number(resId) > 0) {
            return false;
        }
        // Fallback: Odoo 18-20 record URLs end with /<numeric_id>
        if (/\/\d+(\?|$)/.test(window.location.pathname || "")) {
            return false;
        }
        const formEl = document.querySelector(".o_form_view");
        return Boolean(formEl && formEl.classList.contains("o_form_editable"));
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

        const readContext = () => {
            const controller = env.services.action?.currentController;
            const sig = extractScreenSignatureFromRuntime({
                controller,
                menuService: env.services.menu,
                contextService,
                router: env.services.router,
            });
            const viewType = sig.view_type || null;
            return {
                model: sig.model || contextService?.getContext?.()?.model || null,
                route: getCurrentRouteFromDom(),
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

            if (isTutorBusy(env)) return;
            const trigger = tracker.recordNavigation(ctx);
            if (trigger) dispatchTrigger(trigger);
        };
        try {
            env.bus?.addEventListener?.("ACTION_MANAGER:UI-UPDATED", onNavigate);
        } catch {}
        window.addEventListener("popstate", onNavigate, true);

        // 2. RPC error bus listener (UserError / ValidationError / danger display_notification)
        const onRpcResponse = (ev) => {
            if (isTutorBusy(env)) return;
            const detail = ev?.detail;
            if (!detail || detail.settings?.silent) return;
            const url = String(detail.url || "");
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
                        (cls.includes("modal") ||
                            cls.includes("o_dialog") ||
                            cls.includes("o_notification") ||
                            cls.includes("o_warning_dialog") ||
                            cls.includes("o_error_dialog") ||
                            cls.includes("o-main-components-container"));
                    if (!maybeRelevant) continue;

                    const errEl = node.matches?.(
                        `${ERROR_DIALOG_SELECTOR}, ${DANGER_NOTIFICATION_SELECTOR}`
                    )
                        ? node
                        : node.querySelector?.(
                              `${ERROR_DIALOG_SELECTOR}, ${DANGER_NOTIFICATION_SELECTOR}`
                          );
                    if (!errEl || seenNodes.has(errEl)) continue;
                    seenNodes.add(errEl);
                    const errorMessage = cleanText(
                        errEl.querySelector?.(
                            ".o_notification_content, .modal-body, .o_dialog_error_text"
                        )?.textContent || errEl.textContent,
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
            const btn = target.closest?.("button, .o_menu_sections a, .dropdown-item");
            if (btn) {
                tracker.recordLabel(btn.textContent || btn.getAttribute("aria-label"));
            }
        };

        const onFormEdit = (ev) => {
            const target = ev.target instanceof Element ? ev.target : null;
            if (!target || isTutorBusy(env)) return;
            if (target.closest?.(".o_form_view")) {
                tracker.recordFormAction("edit", readContext());
            }
        };

        let searchTimer = null;
        const onSearchKeydown = (ev) => {
            if (ev.key !== "Enter") return;
            const target = ev.target instanceof Element ? ev.target : null;
            if (!target?.matches?.(".o_searchview_input")) return;
            // Capture query synchronously BEFORE Odoo converts it to a facet and clears input.value.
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
        document.addEventListener("keydown", onSearchKeydown, true);

        // 5. Hesitation poll (skip when tab is hidden)
        const hesitationTimer = setInterval(() => {
            if (document.hidden || isTutorBusy(env)) return;
            const trigger = tracker.checkHesitation(readContext());
            if (trigger) dispatchTrigger(trigger);
        }, HESITATION_POLL_MS);

        return {
            tracker,
            stop() {
                try {
                    env.bus?.removeEventListener?.("ACTION_MANAGER:UI-UPDATED", onNavigate);
                } catch {}
                window.removeEventListener("popstate", onNavigate, true);
                try {
                    rpcBus?.removeEventListener?.("RPC:RESPONSE", onRpcResponse);
                } catch {}
                mutationObserver.disconnect();
                document.removeEventListener("click", onClick, true);
                document.removeEventListener("change", onFormEdit, true);
                document.removeEventListener("keydown", onSearchKeydown, true);
                clearInterval(hesitationTimer);
                if (searchTimer) clearTimeout(searchTimer);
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
