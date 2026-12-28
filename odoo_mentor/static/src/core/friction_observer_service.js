/* eslint-disable */
/** @odoo-module **/

import { registry } from "@web/core/registry";
import { rpc, rpcBus } from "@web/core/network/rpc";
import {
    PROACTIVE_SUGGESTION_EVENT,
    createFrictionTracker,
} from "./friction_detector";
import { extractScreenSignatureFromRuntime } from "./screen_signature";
import { detectOdooUserLang } from "./user_lang";

const HESITATION_POLL_MS = 10000;
const ERROR_DIALOG_SELECTOR = ".o_dialog .o_error_dialog, .modal .o_error_dialog";
const DANGER_NOTIFICATION_SELECTOR = ".o_notification.bg-danger, .o_notification.border-danger";
const FORM_DANGER_ALERT_SELECTOR = ".o_form_view .alert.alert-danger";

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

function isTutorBusy() {
    try {
        if (window.__AI_TUTOR_CHAT_OPEN__) return true;
        const preview = window.__AI_TUTOR_OWL_PREVIEW__;
        if (preview?.visible && preview?.message) return true;
        const cta = window.__AI_TUTOR_EXERCISE_CTA__;
        if (cta?.visible) return true;
        const dryRun = window.__AI_TUTOR_DRY_RUN_STATE__;
        if (dryRun?.active) return true;
        const recorder = window.__AI_TUTOR_RECORDER_STATE__;
        if (recorder?.status === "recording" || recorder?.status === "paused") return true;
    } catch {
        // Ignore guard read errors.
    }
    return false;
}

function extractRpcErrorMessage(detail) {
    const err = detail?.error || detail?.result?.error || detail?.data;
    if (!err) return "";
    if (typeof err === "string") return cleanText(err, 240);
    return cleanText(
        err?.data?.message || err?.message || err?.subType || err?.exceptionName || "",
        240
    );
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

        const tracker = createFrictionTracker({ storage });
        window.__AI_TUTOR_FRICTION_TRACKER__ = tracker;

        const readContext = () => {
            const sig = extractScreenSignatureFromRuntime({
                controller: env.services.action?.currentController,
                menuService: env.services.menu,
                contextService,
                router: env.services.router,
            });
            const formEl = document.querySelector(".o_form_view");
            const isNew = Boolean(
                sig.view_type === "form" &&
                    formEl &&
                    !sig.res_id &&
                    (formEl.classList.contains("o_form_editable") ||
                        formEl.querySelector(".o_form_button_save"))
            );
            return {
                model: sig.model || contextService?.getContext?.()?.model || null,
                route: getCurrentRouteFromDom(),
                viewType: sig.view_type || null,
                actionXmlId: sig.action_xml_id || null,
                menuXmlId: sig.menu_xml_id || null,
                isNew,
            };
        };

        const dispatchTrigger = async (trigger) => {
            if (!trigger || isTutorBusy() || !tracker.canSuggest()) return;
            tracker.setInFlight(true);
            try {
                const lang = detectOdooUserLang?.() || "en";
                const response = await rpc("/ai_chat/proactive/suggestion", {
                    ...trigger,
                    lang,
                });
                const suggestion = response?.suggestion || null;
                if (suggestion && !isTutorBusy()) {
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

        // 1. Navigation observer (thrashing + form entry)
        const onNavigate = () => {
            if (isTutorBusy()) return;
            const trigger = tracker.recordNavigation(readContext());
            if (trigger) dispatchTrigger(trigger);
        };
        let removeRouterListener = null;
        try {
            removeRouterListener = env.services.router?.addListener?.(onNavigate) || null;
        } catch {
            removeRouterListener = null;
        }
        window.addEventListener("hashchange", onNavigate, true);

        // 2. RPC error bus listener (UserError / ValidationError / AccessError)
        const onRpcResponse = (ev) => {
            if (isTutorBusy()) return;
            const detail = ev?.detail;
            if (!detail || detail.error == null) return;
            const url = String(detail.url || "");
            if (url.includes("/ai_chat/")) return;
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
        } catch {
            // rpcBus may not be available in all test environments.
        }

        // 3. DOM observer for error dialogs & danger notifications
        const seenNodes = new WeakSet();
        const mutationObserver = new MutationObserver((mutations) => {
            if (isTutorBusy()) return;
            for (const mutation of mutations) {
                for (const node of mutation.addedNodes) {
                    if (!(node instanceof Element)) continue;
                    const errEl = node.matches?.(
                        `${ERROR_DIALOG_SELECTOR}, ${DANGER_NOTIFICATION_SELECTOR}, ${FORM_DANGER_ALERT_SELECTOR}`
                    )
                        ? node
                        : node.querySelector?.(
                              `${ERROR_DIALOG_SELECTOR}, ${DANGER_NOTIFICATION_SELECTOR}, ${FORM_DANGER_ALERT_SELECTOR}`
                          );
                    if (!errEl || seenNodes.has(errEl)) continue;
                    seenNodes.add(errEl);
                    const errorMessage = cleanText(
                        errEl.querySelector?.(".o_notification_content, .modal-body, .o_dialog_error_text")
                            ?.textContent || errEl.textContent,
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
            if (isTutorBusy()) return;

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
            if (!target || isTutorBusy()) return;
            if (target.closest?.(".o_form_view")) {
                tracker.recordFormAction("edit", readContext());
            }
        };

        let searchTimer = null;
        const emitSearchCheck = (inputEl) => {
            if (isTutorBusy()) return;
            const query = cleanText(inputEl?.value, 80);
            if (!query || query.length < 2) return;
            const rows = document.querySelectorAll(".o_data_row, .o_kanban_record").length;
            const trigger = tracker.recordSearch({
                ...readContext(),
                query,
                resultCount: rows,
            });
            if (trigger) dispatchTrigger(trigger);
        };

        const onSearchKeydown = (ev) => {
            if (ev.key !== "Enter") return;
            const target = ev.target instanceof Element ? ev.target : null;
            if (!target?.matches?.(".o_searchview_input")) return;
            if (searchTimer) clearTimeout(searchTimer);
            searchTimer = setTimeout(() => emitSearchCheck(target), 350);
        };

        document.addEventListener("click", onClick, true);
        document.addEventListener("change", onFormEdit, true);
        document.addEventListener("keydown", onSearchKeydown, true);

        // 5. Hesitation poll (stuck on dirty/new form >35s)
        const hesitationTimer = setInterval(() => {
            if (isTutorBusy()) return;
            const trigger = tracker.checkHesitation(readContext());
            if (trigger) dispatchTrigger(trigger);
        }, HESITATION_POLL_MS);

        return {
            tracker,
            stop() {
                try {
                    removeRouterListener?.();
                } catch {}
                window.removeEventListener("hashchange", onNavigate, true);
                try {
                    rpcBus?.removeEventListener?.("RPC:RESPONSE", onRpcResponse);
                } catch {}
                mutationObserver.disconnect();
                document.removeEventListener("click", onClick, true);
                document.removeEventListener("change", onFormEdit, true);
                document.removeEventListener("keydown", onSearchKeydown, true);
                clearInterval(hesitationTimer);
                if (searchTimer) clearTimeout(searchTimer);
            },
        };
    },
};

if (!window.__AI_TUTOR_FRICTION_OBSERVER_SERVICE_REGISTERED) {
    window.__AI_TUTOR_FRICTION_OBSERVER_SERVICE_REGISTERED = true;
    registry.category("services").add("friction_observer", frictionObserverService);
}
