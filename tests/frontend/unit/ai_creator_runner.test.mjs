import { describe, expect, it } from "vitest";

import {
    AI_CREATOR_RELOAD_CHECKPOINT_TTL_MS,
    assignUniqueReplayStepIds,
    buildMissionSpecsFromBlueprint,
    clearAiCreatorReloadCheckpoint,
    dismissOpenOdooModals,
    executeCompiledStepInBrowser,
    executeCreatorDomAction,
    inferStartingModuleForDryRun,
    isPotentialReloadAction,
    loadAiCreatorReloadCheckpoint,
    observeOdooScreenForCreator,
    reconcileHydratedMissionSplits,
    removeBlueCursor,
    saveAiCreatorReloadCheckpoint,
} from "../../../odoo_mentor/static/src/core/ai_creator_runner.js";

describe("ai_creator_runner", () => {
    it("observes visible Odoo controls, ignores #offcanvasAiSidebar, redacts sensitive modal inputs, and detects .o_error_dialog", async () => {
        const makeEl = ({
            tagName = "BUTTON",
            type = "text",
            value = "",
            textContent = "",
            attrs = {},
            classes = [],
            inTutor = false,
            errorAncestor = false,
            children = {},
        } = {}) => ({
            tagName,
            type,
            value,
            textContent,
            isConnected: true,
            classList: { contains: (c) => classes.includes(c) },
            getAttribute: (k) => (k in attrs ? attrs[k] : null),
            setAttribute: (k, v) => {
                attrs[k] = v;
            },
            removeAttribute: (k) => {
                delete attrs[k];
            },
            getBoundingClientRect: () => ({ width: 80, height: 32, left: 10, top: 10 }),
            closest: (sel) => {
                if (sel.includes("#offcanvasAiSidebar") && inTutor) return {};
                if (sel.includes(".o_error_dialog") && errorAncestor) return {};
                return null;
            },
            querySelector: (sel) => children[sel] || null,
            querySelectorAll: (sel) => children[sel] || [],
        });

        const modalBtn = makeEl({
            textContent: "Ok",
            classes: ["btn-primary"],
        });
        const secretInp = makeEl({
            tagName: "INPUT",
            type: "password",
            value: "super-secret-123",
            attrs: { name: "api_key" },
        });
        const secretWidget = makeEl({
            tagName: "DIV",
            attrs: { name: "api_key" },
            children: { "input, textarea, select": secretInp },
        });
        const tutorModal = makeEl({
            inTutor: true,
            textContent: "Tutor modal",
        });
        const errorModal = makeEl({
            errorAncestor: true,
            textContent: "Validation Error: super-secret-123",
            children: {
                ".modal-title": makeEl({ textContent: "Invalid Operation" }),
                ".modal-body": makeEl({ textContent: "Validation Error: super-secret-123" }),
                ".modal-footer button, .o_form_button_save": [modalBtn],
                ".o_field_widget[name]": [secretWidget],
                "input, textarea, select": [secretInp],
            },
        });

        const fakeDoc = {
            body: makeEl(),
            querySelector: () => null,
            querySelectorAll: (sel) => {
                if (sel === "[data-ai-creator-idx]") return [];
                if (sel.includes(".modal-content")) return [tutorModal, errorModal];
                return [];
            },
        };

        const obs = await observeOdooScreenForCreator({
            includeScreenshot: false,
            currentModel: "hr.department",
            doc: fakeDoc,
        });

        expect(obs.model).toBe("hr.department");
        expect(obs.active_modal_title).toBe("Invalid Operation");
        // Sensitive modal must NOT leak modal.textContent
        expect(obs.error_dialog_text).toBe("Invalid Operation");
        // Only the modal button is emitted; password/api_key input is completely excluded
        expect(obs.elements).toHaveLength(1);
        expect(obs.elements[0].label).toBe("Ok");
        expect(obs.elements[0].kind).toBe("modal_button");
    });

    it("rejects non-integer element_index and cleans up cursor + ripple rings", async () => {
        const res = await executeCreatorDomAction({ elements: [{ index: 0 }] }, { element_index: "toString" });
        expect(res.succeeded).toBe(false);

        let removed = 0;
        const fakeNode = { remove: () => { removed += 1; } };
        removeBlueCursor({
            getElementById: () => fakeNode,
            querySelectorAll: () => [fakeNode, fakeNode],
        });
        expect(removed).toBe(3);
    });

    it("expands multi-mission blueprints, deduplicates cross-mission step IDs, and reconciles post-heal hydrated splits", () => {
        const bp = {
            title: "Procure to Pay",
            goal: "Create vendor and PO",
            module: "general",
            missions: [
                {
                    mission_index: 1,
                    title: "Create Vendor",
                    goal: "Create vendor Acme",
                    module: "Contacts",
                    planned_outline: ["Open Contacts", "Create vendor"],
                },
                {
                    mission_index: 2,
                    title: "Create Purchase Order",
                    goal: "Create PO for Acme",
                    module: "purchase",
                    planned_outline: ["Open Purchase", "Create PO"],
                },
            ],
        };

        const specs = buildMissionSpecsFromBlueprint(bp, "general");
        expect(specs).toHaveLength(2);
        expect(specs[0].module).toBe("contacts");
        expect(specs[1].module).toBe("purchase");
        expect(specs[0].missions).toEqual([]);

        // Both missions compiled with overlapping IDs + Stage 4 inserted a prerequisite step without an ID
        const rawEntries = [
            { missionIdx: 0, step: { id: "step_1", instruction: "Open Contacts" } },
            { missionIdx: 0, step: { instruction: "Inserted prerequisite" } },
            { missionIdx: 0, step: { id: "step_2", instruction: "Save vendor" } },
            { missionIdx: 1, step: { id: "step_1", instruction: "Open Purchase" } },
            { missionIdx: 1, step: { id: "step_2", instruction: "Confirm PO" } },
        ];
        const normalized = assignUniqueReplayStepIds(rawEntries);
        const ids = normalized.map((e) => e.step.id);
        expect(new Set(ids).size).toBe(5);
        expect(ids.every((id) => typeof id === "string" && id.length > 0)).toBe(true);

        const hydratedSteps = normalized.map((e) => ({ id: e.step.id, instruction: e.step.instruction }));
        const split = reconcileHydratedMissionSplits(specs, normalized, hydratedSteps, "contacts");
        expect(split).not.toBeNull();
        expect(split.required).toBe(false);
        expect(split.missions).toHaveLength(2);
        expect(split.missions[0]).toEqual({
            title: "Create Vendor",
            module: "contacts",
            step_ids: ids.slice(0, 3),
        });
        expect(split.missions[1]).toEqual({
            title: "Create Purchase Order",
            module: "purchase",
            step_ids: ids.slice(3, 5),
        });

        // >20 total hydrated steps marks split as required
        const manyEntries = Array.from({ length: 22 }, (_, i) => ({
            missionIdx: i < 11 ? 0 : 1,
            step: { id: `s_${i + 1}` },
        }));
        const manySplit = reconcileHydratedMissionSplits(
            specs,
            manyEntries,
            manyEntries.map((e) => e.step),
            "contacts"
        );
        expect(manySplit.required).toBe(true);
    });

    it("refuses to interact with sensitive fields during Stage 4 compiled step replay", async () => {
        const origDoc = globalThis.document;
        const secretInput = {
            tagName: "INPUT",
            type: "password",
            isConnected: true,
            classList: { contains: () => false },
            getAttribute: (k) => (k === "name" ? "api_key" : null),
            getBoundingClientRect: () => ({ width: 100, height: 30, left: 0, top: 0 }),
            closest: () => null,
        };
        const secretWidget = {
            isConnected: true,
            classList: { contains: () => false },
            getAttribute: (k) => (k === "name" ? "api_key" : null),
            getBoundingClientRect: () => ({ width: 100, height: 30, left: 0, top: 0 }),
            closest: () => null,
            querySelector: () => secretInput,
        };
        globalThis.document = {
            querySelectorAll: (sel) => (sel.includes(".o_field_widget[name]") ? [secretWidget] : []),
        };
        try {
            await expect(
                executeCompiledStepInBrowser(
                    { target: { action: "change", field: "api_key" } },
                    "leaked-value"
                )
            ).rejects.toThrow(/sensitive field/i);
        } finally {
            globalThis.document = origDoc;
        }
    });

    it("handles fill on non-input elements without throwing Illegal invocation and falls back to inline activeElement", async () => {
        const origDoc = globalThis.document;
        const origWin = globalThis.window;

        class FakeHTMLInputElement {}
        Object.defineProperty(FakeHTMLInputElement.prototype, "value", {
            set(v) {
                if (!(this instanceof FakeHTMLInputElement)) {
                    throw new TypeError("Illegal invocation");
                }
                this._val = v;
            },
            get() {
                return this._val || "";
            },
            configurable: true,
        });

        let btnClicked = false;
        const confirmBtn = {
            tagName: "BUTTON",
            isConnected: true,
            classList: { contains: () => false },
            getAttribute: (k) => (k === "data-ai-creator-idx" ? "0" : null),
            getBoundingClientRect: () => ({ width: 100, height: 24, left: 0, top: 0 }),
            closest: () => null,
            querySelectorAll: () => [],
            focus: () => {},
            click: () => {
                btnClicked = true;
            },
        };

        const anchorEl = {
            tagName: "A",
            isConnected: true,
            classList: { contains: () => false },
            getAttribute: (k) => (k === "data-ai-creator-idx" ? "0" : null),
            getBoundingClientRect: () => ({ width: 100, height: 24, left: 0, top: 0 }),
            closest: (sel) => (sel.includes(".o_field_x2many_list_row_add") ? {} : null),
            querySelectorAll: () => [],
            focus: () => {},
            click: () => {},
        };

        globalThis.window = { HTMLInputElement: FakeHTMLInputElement };
        globalThis.document = {
            activeElement: null,
            querySelectorAll: (sel) => (sel === "[data-ai-creator-idx]" ? [confirmBtn] : []),
        };

        try {
            // Non-inline button fails fast WITHOUT clicking it
            const resBtn = await executeCreatorDomAction(
                { elements: [{ index: 0, label: "Confirm", kind: "button" }] },
                { action_type: "fill", element_index: 0, value: "Test" },
                { showCursor: false }
            );
            expect(resBtn.succeeded).toBe(false);
            expect(btnClicked).toBe(false);

            // Stale activeElement is NOT overwritten if inline click does not move focus
            const prevInput = new FakeHTMLInputElement();
            prevInput.tagName = "INPUT";
            prevInput.type = "text";
            prevInput.isConnected = true;
            prevInput.classList = { contains: () => false };
            prevInput.getAttribute = () => null;
            prevInput.getBoundingClientRect = () => ({ width: 120, height: 28, left: 0, top: 0 });
            prevInput.closest = () => null;
            prevInput.value = "Existing Customer";

            globalThis.document = {
                activeElement: prevInput,
                querySelectorAll: (sel) => (sel === "[data-ai-creator-idx]" ? [anchorEl] : []),
            };
            const resStale = await executeCreatorDomAction(
                { elements: [{ index: 0, label: "Add a product", kind: "button" }] },
                { action_type: "fill", element_index: 0, value: "Acoustic Bloc Screens" },
                { showCursor: false }
            );
            expect(resStale.succeeded).toBe(false);
            expect(prevInput.value).toBe("Existing Customer");

            // Clicking an inline One2Many trigger that moves focus to a new <input> succeeds
            const inlineInput = new FakeHTMLInputElement();
            inlineInput.tagName = "INPUT";
            inlineInput.type = "text";
            inlineInput.isConnected = true;
            inlineInput.classList = { contains: () => false };
            inlineInput.getAttribute = () => null;
            inlineInput.getBoundingClientRect = () => ({ width: 120, height: 28, left: 0, top: 0 });
            inlineInput.closest = () => null;
            inlineInput.dispatchEvent = () => {};
            inlineInput.blur = () => {};
            anchorEl.click = () => {
                globalThis.document.activeElement = inlineInput;
            };

            const resWithInline = await executeCreatorDomAction(
                { elements: [{ index: 0, label: "Add a product", kind: "button" }] },
                { action_type: "fill", element_index: 0, value: "Acoustic Bloc Screens" },
                { showCursor: false }
            );
            expect(resWithInline.succeeded).toBe(true);
            expect(inlineInput.value).toBe("Acoustic Bloc Screens");

            // press_enter refuses to interact with sensitive nested input
            const secretInp = new FakeHTMLInputElement();
            secretInp.tagName = "INPUT";
            secretInp.type = "password";
            secretInp.isConnected = true;
            secretInp.classList = { contains: () => false };
            secretInp.getAttribute = (k) => (k === "name" ? "api_key" : null);
            secretInp.getBoundingClientRect = () => ({ width: 120, height: 28, left: 0, top: 0 });
            secretInp.closest = () => null;
            const wrapper = {
                tagName: "DIV",
                isConnected: true,
                classList: { contains: () => false },
                getAttribute: (k) => (k === "data-ai-creator-idx" ? "0" : null),
                getBoundingClientRect: () => ({ width: 120, height: 28, left: 0, top: 0 }),
                closest: () => null,
                querySelectorAll: () => [secretInp],
            };
            globalThis.document = {
                activeElement: null,
                querySelectorAll: (sel) => (sel === "[data-ai-creator-idx]" ? [wrapper] : []),
            };
            const resSecret = await executeCreatorDomAction(
                { elements: [{ index: 0, label: "Key", kind: "field" }] },
                { action_type: "press_enter", element_index: 0, value: "secret" },
                { showCursor: false }
            );
            expect(resSecret.succeeded).toBe(false);
            expect(resSecret.error).toMatch(/sensitive/i);
        } finally {
            globalThis.document = origDoc;
            globalThis.window = origWin;
        }
    });

    it("saves, loads, expires, and strips screenshots from reload checkpoints (res.config.settings Save)", () => {
        const mem = new Map();
        const storage = {
            getItem: (k) => (mem.has(k) ? mem.get(k) : null),
            setItem: (k, v) => mem.set(k, String(v)),
            removeItem: (k) => mem.delete(k),
        };

        expect(
            isPotentialReloadAction(
                { model: "res.config.settings" },
                { kind: "button", name: "execute", label: "Save" }
            )
        ).toBe(true);
        expect(
            isPotentialReloadAction(
                { model: "res.config.settings" },
                { kind: "button", name: null, label: "Save manually" }
            )
        ).toBe(true);
        expect(
            isPotentialReloadAction(
                { model: "sale.order" },
                { kind: "button", name: "form.save", label: "Save" }
            )
        ).toBe(false);

        const saved = saveAiCreatorReloadCheckpoint(
            {
                phase: "stage2",
                prompt: "Enable Purchase Warnings",
                moduleName: "purchase",
                bp: { title: "Warnings", module: "purchase" },
                missionSpecs: [{ title: "M1", module: "purchase" }],
                missionIdx: 0,
                stepIdx: 4,
                rawSteps: [
                    { action: "click", label: "Save", reference_screenshot: "data:image/png;base64,HUGE" },
                ],
                replayEntries: [
                    { missionIdx: 0, step: { id: "s1", reference_screenshot: "data:image/png;base64,HUGE" } },
                ],
            },
            { storage, scopeKey: "db1:2" }
        );
        expect(saved).toBe(true);

        // Cross-user/db isolation: another user in the same tab cannot load db1:2's checkpoint
        expect(loadAiCreatorReloadCheckpoint({ storage, scopeKey: "db1:99" })).toBeNull();

        const loaded = loadAiCreatorReloadCheckpoint({ storage, scopeKey: "db1:2" });
        expect(loaded).not.toBeNull();
        expect(loaded.stepIdx).toBe(4);
        expect(loaded.rawSteps[0].reference_screenshot).toBeNull();
        expect(loaded.replayEntries[0].step.reference_screenshot).toBeNull();

        // Expired checkpoint is automatically dropped
        const expired = loadAiCreatorReloadCheckpoint({
            storage,
            scopeKey: "db1:2",
            nowMs: loaded.savedAt + AI_CREATOR_RELOAD_CHECKPOINT_TTL_MS + 1000,
        });
        expect(expired).toBeNull();
        expect(mem.size).toBe(0);

        saveAiCreatorReloadCheckpoint(
            { phase: "stage4", bp: { title: "X" }, missionSpecs: [{ title: "M1" }] },
            { storage, scopeKey: "db1:2" }
        );
        clearAiCreatorReloadCheckpoint({ storage, scopeKey: "db1:2" });
        expect(loadAiCreatorReloadCheckpoint({ storage, scopeKey: "db1:2" })).toBeNull();
    });

    it("infers starting module for Dry-Run from step 1 model or menu xmlid without overriding product module", () => {
        expect(
            inferStartingModuleForDryRun("sale", {
                target: { model: "crm.lead", target_key: "list.create" },
            })
        ).toBe("crm");
        expect(
            inferStartingModuleForDryRun("general", {
                target: { model: null, target_key: "menu.mrp.menu_mrp_bom" },
            })
        ).toBe("mrp");
        expect(
            inferStartingModuleForDryRun("purchase", {
                target: { model: "res.config.settings", target_key: "form.save" },
            })
        ).toBe("purchase");
        expect(
            inferStartingModuleForDryRun("purchase", {
                target: { model: "product.template", target_key: "list.create" },
            })
        ).toBe("purchase");
    });

    it("dismisses topmost stacked non-tutor Odoo modal first while leaving tutor elements untouched", async () => {
        let bottomVisible = true;
        let topVisible = true;
        const clickOrder = [];
        const makeBtn = (label, onClick) => ({
            textContent: label,
            isConnected: true,
            classList: { contains: () => false },
            getAttribute: () => null,
            closest: () => null,
            getBoundingClientRect: () => ({ width: 80, height: 32 }),
            click: onClick,
        });
        const bottomModal = {
            isConnected: true,
            closest: () => null,
            getBoundingClientRect: () => (bottomVisible ? { width: 600, height: 400 } : { width: 0, height: 0 }),
            querySelectorAll: () => [
                makeBtn("Descartar", () => {
                    clickOrder.push("bottom");
                    bottomVisible = false;
                }),
            ],
            querySelector: () => null,
        };
        const topModal = {
            isConnected: true,
            closest: () => null,
            getBoundingClientRect: () => (topVisible ? { width: 400, height: 220 } : { width: 0, height: 0 }),
            querySelectorAll: () => [
                makeBtn("Cancel", () => {
                    clickOrder.push("top");
                    topVisible = false;
                }),
            ],
            querySelector: () => null,
        };
        const fakeDoc = {
            querySelectorAll: (sel) => (sel.includes(".modal-content") ? [bottomModal, topModal] : []),
        };
        const prevWin = globalThis.window;
        globalThis.window = {
            getComputedStyle: () => ({ display: "block", visibility: "visible", opacity: "1" }),
        };
        try {
            const count = await dismissOpenOdooModals({ doc: fakeDoc });
            expect(count).toBe(2);
            expect(clickOrder).toEqual(["top", "bottom"]);
        } finally {
            if (prevWin === undefined) delete globalThis.window;
            else globalThis.window = prevWin;
        }
    });
});
