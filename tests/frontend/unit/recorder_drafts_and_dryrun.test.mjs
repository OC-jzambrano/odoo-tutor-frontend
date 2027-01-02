import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
    doesEventMatchDraftStep,
    hydrateDraftForEditing,
    matchDryRunStepIndex,
    removeRecentRecorderDraft,
    upsertRecentRecorderDraft,
} from "../../../odoo_mentor/static/src/core/recording_draft.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SIDEBAR_DIR = path.resolve(__dirname, "../../../odoo_mentor/static/src/webclient/sidebar");
const XML = fs.readFileSync(path.join(SIDEBAR_DIR, "ai_sidebar.xml"), "utf-8");
const JS = fs.readFileSync(path.join(SIDEBAR_DIR, "ai_sidebar.js"), "utf-8");
const CSS = fs.readFileSync(path.join(SIDEBAR_DIR, "ai_sidebar.css"), "utf-8");

describe("AI Creator Dry-Run matching & Recorder recent drafts list", () => {
    it("hydrates target.label, sanitizes bare module slugs, and prefixes menu xmlids so Dry-Run advances", () => {
        const draft = hydrateDraftForEditing({
            recording_id: "ai-draft-1",
            title: "Create Work Center",
            module: "mrp",
            steps: [
                {
                    id: "s1",
                    instruction: "Open Work Centers",
                    target: {
                        action: "click",
                        model: "mrp", // bare module slug from exploration
                        target_key: "mrp.menu_view_resource_search_mrp",
                        label: "Work Centers",
                        kind: "menu",
                    },
                },
                {
                    id: "s2",
                    instruction: "Click New",
                    target: {
                        action: "click",
                        model: "mrp.workcenter",
                        target_key: null,
                        label: "New",
                        kind: "button",
                    },
                },
                {
                    id: "s3",
                    instruction: "Open General Information tab",
                    target: {
                        action: "click",
                        model: "mrp.workcenter",
                        target_key: null,
                        label: "General Information",
                        kind: "tab",
                    },
                },
                {
                    id: "s4",
                    instruction: "Select Product",
                    target: {
                        action: "change",
                        model: "mrp.bom",
                        field: "product_tmpl_id",
                        target_key: "field.product_tmpl_id",
                        label: "Product",
                        kind: "field",
                    },
                },
                {
                    id: "s5",
                    instruction: "Enable Work Orders checkbox",
                    target: {
                        action: "change",
                        model: "res.config.settings",
                        field: "group_mrp_routings",
                        target_key: "field.group_mrp_routings",
                        label: "Work Orders",
                        kind: "field",
                    },
                },
            ],
        });

        expect(draft.steps[0].target.model).toBeNull();
        expect(draft.steps[0].target.target_key).toBe("menu.mrp.menu_view_resource_search_mrp");
        expect(draft.steps[0].target_hint?.kind).toBe("menu");
        expect(draft.steps[0].target_hint?.label).toBe("Work Centers");
        expect(draft.steps[1].target_hint?.kind).toBe("button");
        expect(draft.steps[1].target_hint?.label).toBe("New");
        expect(draft.steps[2].target_hint?.kind).toBe("tab");
        expect(draft.steps[2].target_hint?.label).toBe("General Information");

        // Step 0: menu click from ANY model matches
        const m0 = matchDryRunStepIndex(draft.steps, 0, {
            type: "menu_clicked",
            label: "Work Centers",
            meta: { model: "mrp.production", target_name: "menu.mrp.menu_view_resource_search_mrp" },
        });
        expect(m0).toEqual({ matchedIndex: 0, nextIndex: 1, skippedOptionalCount: 0 });

        // Step 1: realistic normalizeDomEvent button click where label='list.create' and visible text is in dom.text_preview
        const m1 = matchDryRunStepIndex(draft.steps, 1, {
            type: "button_clicked",
            label: "list.create",
            dom: { text_preview: "New" },
            meta: { model: "mrp.workcenter", target_name: "list.create" },
        });
        expect(m1).toEqual({ matchedIndex: 1, nextIndex: 2, skippedOptionalCount: 0 });

        // Step 2: realistic normalizeDomEvent tab_changed where label='general_information' and visible text is in dom.text_preview
        const m2 = matchDryRunStepIndex(draft.steps, 2, {
            type: "tab_changed",
            field: "general_information",
            label: "general_information",
            dom: { text_preview: "General Information" },
            meta: { model: "mrp.workcenter", target_name: "general_information" },
        });
        expect(m2).toEqual({ matchedIndex: 2, nextIndex: 3, skippedOptionalCount: 0 });

        // Step 3: Many2one autocomplete click (type='link_clicked', field='product_tmpl_id') advances 'change' step
        const m3 = matchDryRunStepIndex(draft.steps, 3, {
            type: "link_clicked",
            field: "product_tmpl_id",
            value: "Oak Table Pro",
            label: "Oak Table Pro",
            meta: { model: "mrp.bom", target_name: "product_tmpl_id" },
        });
        expect(m3).toEqual({ matchedIndex: 3, nextIndex: 4, skippedOptionalCount: 0 });

        // Step 4: Checkbox click (type='click', value=true, field='group_mrp_routings') advances 'change' step
        const m4 = matchDryRunStepIndex(draft.steps, 4, {
            type: "click",
            field: "group_mrp_routings",
            value: true,
            label: "Work Orders",
            meta: { model: "res.config.settings", target_name: "group_mrp_routings" },
        });
        expect(m4).toEqual({ matchedIndex: 4, nextIndex: 5, skippedOptionalCount: 0 });
    });

    it("canonicalizes list.create / kanban.create and rejects field mismatches or checkbox-vs-button false positives", () => {
        const createStep = {
            instruction: "Click New",
            target: { action: "click", model: "mrp.production", target_key: "list.create", kind: "button" },
        };
        expect(
            doesEventMatchDraftStep(createStep, {
                type: "button_clicked",
                label: "kanban.create",
                dom: { text_preview: "New" },
                meta: { model: "mrp.production", target_name: "kanban.create" },
            })
        ).toBe(true);

        // Checkbox change must NOT match a button click step
        expect(
            doesEventMatchDraftStep(createStep, {
                type: "field_changed",
                field: "active",
                value: true,
                label: "New",
                meta: { model: "mrp.production", target_name: "active" },
            })
        ).toBe(false);

        // Mismatched field names must NOT fall through to label matching
        const fieldStep = {
            instruction: "Select Product",
            target: {
                action: "change",
                model: "mrp.bom",
                field: "product_tmpl_id",
                target_key: "field.product_tmpl_id",
                label: "Product",
            },
        };
        expect(
            doesEventMatchDraftStep(fieldStep, {
                type: "link_clicked",
                field: "component_id",
                value: "Product",
                label: "Product",
                meta: { model: "mrp.bom", target_name: "component_id" },
            })
        ).toBe(false);
    });

    it("lists recent Recorder drafts newest-first, normalizes & slices on read, and discards cleanly", () => {
        let list = [];
        list = upsertRecentRecorderDraft(list, {
            id: "d1",
            title: "Older Draft",
            module: "mrp",
            steps: [{ id: "1", instruction: "A" }],
            updatedAt: 1000,
        });
        list = upsertRecentRecorderDraft(list, {
            id: "d2",
            title: "Newest AI Draft",
            module: "mrp",
            steps: [{ id: "1", instruction: "A" }, { id: "2", instruction: "B" }],
            source: "ai_creator",
            verified: true,
            updatedAt: 2000,
        });
        expect(list.map((d) => d.id)).toEqual(["d2", "d1"]);
        expect(list[0].stepsCount).toBe(2);
        expect(list[0].source).toBe("ai_creator");

        // Cap enforcement even when draft is null
        expect(upsertRecentRecorderDraft(list, null, 1).map((d) => d.id)).toEqual(["d2"]);

        // Updating d1 moves it to the top (newest)
        list = upsertRecentRecorderDraft(list, {
            id: "d1",
            title: "Older Draft Updated",
            module: "mrp",
            steps: [{ id: "1", instruction: "A" }],
            updatedAt: 3000,
        });
        expect(list.map((d) => d.id)).toEqual(["d1", "d2"]);

        // Discarding d1 leaves only d2
        list = removeRecentRecorderDraft(list, "d1");
        expect(list.map((d) => d.id)).toEqual(["d2"]);
    });

    it("auto-opens Recorder tab after AI Creator run, scopes storage by db+uid, and uses high-contrast AI badge ink", () => {
        expect(JS).toContain('this._saveCurrentDraftToRecent({ source: "ai_creator", verified })');
        expect(JS).toContain('this.state.recorderTab = "record";');
        expect(JS).toContain("distill_exploration: true");
        expect(JS).toContain("odoo_tutor_recent_recorder_drafts_v1:${db}:${uid}");
        expect(XML).toContain("o_ai_rec_recent_drafts");
        expect(XML).toContain("onSelectRecentRecorderDraft(rd.id)");
        expect(XML).toContain("onDiscardRecentRecorderDraft(rd.id)");
        expect(CSS).toContain("color: var(--tutor-accent-ink);");
    });
});
