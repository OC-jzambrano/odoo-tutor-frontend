import { describe, expect, it } from "vitest";

import {
    AI_CREATOR_RELOAD_CHECKPOINT_TTL_MS,
    assignUniqueReplayStepIds,
    buildMissionSpecsFromBlueprint,
    clearAiCreatorReloadCheckpoint,
    dismissOpenOdooModals,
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

    it("captures Odoo 20 OWL dropdown items (.o-dropdown--menu), rejects non-text/sensitive inputs, and handles Illegal invocation safely", async () => {
        const makeNode = (overrides = {}) => {
            const node = {
                tagName: "SPAN",
                type: "",
                value: "",
                textContent: "",
                isConnected: true,
                disabled: false,
                readOnly: false,
                events: [],
                attrs: {},
                classList: { contains: () => false },
                getAttribute(k) {
                    return k in this.attrs ? this.attrs[k] : null;
                },
                setAttribute(k, v) {
                    this.attrs[k] = v;
                },
                removeAttribute(k) {
                    delete this.attrs[k];
                },
                getBoundingClientRect: () => ({ width: 120, height: 28, left: 20, top: 60 }),
                closest: () => null,
                contains: () => false,
                querySelector: () => null,
                querySelectorAll: () => [],
                dispatchEvent(evt) {
                    this.events.push(evt.type);
                },
                click() {},
                ...overrides,
            };
            return node;
        };

        const dropdownItem = makeNode({ tagName: "SPAN", textContent: "Nuevo presupuesto" });
        const autocompleteItem = makeNode({
            tagName: "A",
            textContent: "Search More...",
            closest: (sel) => (sel.includes(".o-autocomplete--dropdown-menu") ? {} : null),
        });
        const disabledItem = makeNode({
            tagName: "SPAN",
            textContent: "Disabled item",
            classList: { contains: (c) => c === "disabled" },
        });
        const rowCheckbox = makeNode({ tagName: "INPUT", type: "checkbox" });
        const listRow = makeNode({
            tagName: "TR",
            textContent: "S00007",
            querySelectorAll: () => [rowCheckbox],
        });
        const textInput = makeNode({ tagName: "INPUT", type: "text", value: "" });
        const throwingBtn = makeNode({
            tagName: "BUTTON",
            textContent: "Broken",
            click() {
                throw new Error("DOM click boom");
            },
        });

        const allMarked = [dropdownItem, listRow, textInput, throwingBtn];
        const fakeDoc = {
            body: makeNode(),
            querySelector: () => null,
            querySelectorAll: (sel) => {
                if (sel.includes(".o-dropdown--menu .dropdown-item")) {
                    return [dropdownItem, autocompleteItem, disabledItem];
                }
                if (sel === "[data-ai-creator-idx]") return allMarked;
                return [];
            },
        };

        const obs = await observeOdooScreenForCreator({
            includeScreenshot: false,
            currentModel: "sale.order",
            doc: fakeDoc,
        });
        expect(obs.elements).toHaveLength(1);
        expect(obs.elements[0].kind).toBe("dropdown_item");
        expect(obs.elements[0].label).toBe("Nuevo presupuesto");

        // Add listRow, textInput, and throwingBtn markers manually to test action dispatch
        listRow.setAttribute("data-ai-creator-idx", "1");
        textInput.setAttribute("data-ai-creator-idx", "2");
        throwingBtn.setAttribute("data-ai-creator-idx", "3");
        obs.elements.push(
            { index: 1, kind: "row", label: "S00007" },
            { index: 2, kind: "field", label: "Customer" },
            { index: 3, kind: "button", label: "Broken" }
        );

        const prevDoc = globalThis.document;
        const prevWin = globalThis.window;
        globalThis.document = fakeDoc;
        // Simulate native HTMLInputElement setter throwing TypeError("Illegal invocation")
        globalThis.window = {
            HTMLInputElement: {
                prototype: Object.defineProperty({}, "value", {
                    set() {
                        throw new TypeError("Illegal invocation");
                    },
                    configurable: true,
                }),
            },
        };
        try {
            // Non-input dropdown item rejected cleanly
            const fillRes = await executeCreatorDomAction(
                obs,
                { action_type: "fill", element_index: 0, value: "Industrias Aurora S.L." },
                { showCursor: false }
            );
            expect(fillRes.succeeded).toBe(false);
            expect(fillRes.error).toContain("not an editable input");

            // List row containing only a checkbox rejected cleanly (P1-1)
            const rowFillRes = await executeCreatorDomAction(
                obs,
                { action_type: "fill", element_index: 1, value: "Industrias Aurora S.L." },
                { showCursor: false }
            );
            expect(rowFillRes.succeeded).toBe(false);

            // Real text input survives Illegal invocation setter via safe fallback + dispatches events (P2-2)
            const okFill = await executeCreatorDomAction(
                obs,
                { action_type: "fill", element_index: 2, value: "Industrias Aurora S.L." },
                { showCursor: false }
            );
            expect(okFill.succeeded).toBe(true);
            expect(textInput.value).toBe("Industrias Aurora S.L.");
            expect(textInput.events).toEqual(["input", "change"]);

            // Throwing click recovered cleanly by try/catch
            const errClick = await executeCreatorDomAction(
                obs,
                { action_type: "click", element_index: 3 },
                { showCursor: false }
            );
            expect(errClick.succeeded).toBe(false);
            expect(errClick.error).toContain("DOM click boom");

            // Unsupported action_type fails cleanly instead of returning succeeded: true (P2-1)
            const badAction = await executeCreatorDomAction(
                obs,
                { action_type: "hover", element_index: 0 },
                { showCursor: false }
            );
            expect(badAction.succeeded).toBe(false);
            expect(badAction.error).toContain("Unsupported action_type");
        } finally {
            if (prevDoc === undefined) delete globalThis.document;
            else globalThis.document = prevDoc;
            if (prevWin === undefined) delete globalThis.window;
            else globalThis.window = prevWin;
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
