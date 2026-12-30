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
                    id: "s4",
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
        expect(draft.steps[1].target.label).toBe("New");

        // Step 0: menu click from ANY model matches
        const m0 = matchDryRunStepIndex(draft.steps, 0, {
            type: "menu_clicked",
            label: "Work Centers",
            meta: { model: "mrp.production", target_name: "menu.mrp.menu_view_resource_search_mrp" },
        });
        expect(m0).toEqual({ matchedIndex: 0, nextIndex: 1, skippedOptionalCount: 0 });

        // Step 1: button click matched by target.label even when target_key is null
        const m1 = matchDryRunStepIndex(draft.steps, 1, {
            type: "button_clicked",
            label: "New",
            meta: { model: "mrp.workcenter", target_name: "list.create" },
        });
        expect(m1).toEqual({ matchedIndex: 1, nextIndex: 2, skippedOptionalCount: 0 });

        // Step 2: Many2one autocomplete click (type='link_clicked', field='product_tmpl_id') advances 'change' step
        const m2 = matchDryRunStepIndex(draft.steps, 2, {
            type: "link_clicked",
            field: "product_tmpl_id",
            value: "Oak Table Pro",
            label: "Oak Table Pro",
            meta: { model: "mrp.bom", target_name: "product_tmpl_id" },
        });
        expect(m2).toEqual({ matchedIndex: 2, nextIndex: 3, skippedOptionalCount: 0 });

        // Step 3: Checkbox click (type='click', value=true, field='group_mrp_routings') advances 'change' step
        const m3 = matchDryRunStepIndex(draft.steps, 3, {
            type: "click",
            field: "group_mrp_routings",
            value: true,
            label: "Work Orders",
            meta: { model: "res.config.settings", target_name: "group_mrp_routings" },
        });
        expect(m3).toEqual({ matchedIndex: 3, nextIndex: 4, skippedOptionalCount: 0 });
    });

    it("does not falsely match unrelated clicks against a change step", () => {
        const step = {
            instruction: "Fill Name",
            target: { action: "change", model: "mrp.workcenter", field: "name", target_key: "field.name" },
        };
        expect(
            doesEventMatchDraftStep(step, {
                type: "button_clicked",
                field: null,
                label: "Save",
                meta: { model: "mrp.workcenter", target_name: "form.save" },
            })
        ).toBe(false);
    });

    it("lists recent Recorder drafts newest-first and discards individual drafts cleanly", () => {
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

    it("auto-opens Recorder tab after AI Creator run and renders recent drafts with discard X button", () => {
        expect(JS).toContain('this._saveCurrentDraftToRecent({ source: "ai_creator", verified })');
        expect(JS).toContain('this.state.recorderTab = "record";');
        expect(JS).toContain("distill_exploration: true");
        expect(XML).toContain("o_ai_rec_recent_drafts");
        expect(XML).toContain("onSelectRecentRecorderDraft(rd.id)");
        expect(XML).toContain("onDiscardRecentRecorderDraft(rd.id)");
    });
});
