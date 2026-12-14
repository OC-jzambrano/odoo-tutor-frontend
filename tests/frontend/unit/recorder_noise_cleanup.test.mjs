import { describe, expect, it } from "vitest";

import { insertOrMergeRecordedStep } from "../../../odoo_mentor/static/src/core/recording_draft.js";

function makeStep({
    id,
    action = "click",
    model = "product.template",
    field = null,
    target_key = null,
    instruction = "Do step",
    radio_value = null,
    expected_checked = undefined,
}) {
    const step = {
        id,
        instruction,
        target: {
            action,
            model,
            field,
            target_key: target_key || field,
            ...(radio_value ? { radio_value } : {}),
        },
        is_optional: false,
        optional_group: null,
    };
    if (typeof expected_checked === "boolean") {
        step.expected_checked = expected_checked;
    }
    return step;
}

describe("insertOrMergeRecordedStep noise cleanup (humans & migration agent)", () => {
    it("collapses a focus click immediately followed by a change on the same field", () => {
        const focusClick = makeStep({
            id: "s1",
            action: "click",
            field: "name",
            instruction: "Click Name",
        });
        const fieldChange = makeStep({
            id: "s2",
            action: "change",
            field: "name",
            instruction: "Update Name",
        });

        const first = insertOrMergeRecordedStep([], focusClick);
        const second = insertOrMergeRecordedStep(first.steps, fieldChange);

        expect(second.merged).toBe(true);
        expect(second.steps).toHaveLength(1);
        expect(second.steps[0].id).toBe("s1");
        expect(second.steps[0].target.action).toBe("change");
        expect(second.steps[0].instruction).toBe("Update Name");
    });

    it("collapses consecutive typo-correction changes on the same field", () => {
        const edit1 = makeStep({
            id: "s1",
            action: "change",
            field: "list_price",
            instruction: "Update Sales Price to 25",
        });
        const edit2 = makeStep({
            id: "s2",
            action: "change",
            field: "list_price",
            instruction: "Update Sales Price to 250",
        });

        const first = insertOrMergeRecordedStep([], edit1);
        const second = insertOrMergeRecordedStep(first.steps, edit2);

        expect(second.merged).toBe(true);
        expect(second.steps).toHaveLength(1);
        expect(second.steps[0].instruction).toBe("Update Sales Price to 250");
    });

    it("collapses accidental duplicate consecutive clicks on the same non-repeatable button", () => {
        const click1 = makeStep({
            id: "s1",
            action: "click",
            model: null,
            target_key: "btn.search",
            instruction: "Click Search...",
        });
        const click2 = makeStep({
            id: "s2",
            action: "click",
            model: null,
            target_key: "btn.search",
            instruction: "Click Search...",
        });

        const first = insertOrMergeRecordedStep([], click1);
        const second = insertOrMergeRecordedStep(first.steps, click2);

        expect(second.merged).toBe(true);
        expect(second.steps).toHaveLength(1);
    });

    it("preserves intentional repeatable clicks (Add a line, toggles, distinct radio options)", () => {
        const add1 = makeStep({
            id: "a1",
            action: "click",
            model: "sale.order",
            target_key: "btn.add_line",
            instruction: "Click Add a line",
        });
        const add2 = makeStep({
            id: "a2",
            action: "click",
            model: "sale.order",
            target_key: "btn.add_line",
            instruction: "Click Add a line",
        });
        const afterAdd = insertOrMergeRecordedStep(insertOrMergeRecordedStep([], add1).steps, add2);
        expect(afterAdd.merged).toBe(false);
        expect(afterAdd.steps).toHaveLength(2);

        const radioGoods = makeStep({
            id: "r1",
            action: "click",
            field: "type",
            radio_value: "consu",
            instruction: "Select Goods",
        });
        const radioService = makeStep({
            id: "r2",
            action: "click",
            field: "type",
            radio_value: "service",
            instruction: "Select Service",
        });
        const afterRadio = insertOrMergeRecordedStep(
            insertOrMergeRecordedStep([], radioGoods).steps,
            radioService
        );
        expect(afterRadio.merged).toBe(false);
        expect(afterRadio.steps).toHaveLength(2);

        const toggleOn = makeStep({
            id: "t1",
            action: "click",
            field: "is_storable",
            expected_checked: true,
            instruction: "Enable Track Inventory",
        });
        const toggleOff = makeStep({
            id: "t2",
            action: "click",
            field: "is_storable",
            expected_checked: false,
            instruction: "Disable Track Inventory",
        });
        const afterToggle = insertOrMergeRecordedStep(
            insertOrMergeRecordedStep([], toggleOn).steps,
            toggleOff
        );
        expect(afterToggle.merged).toBe(false);
        expect(afterToggle.steps).toHaveLength(2);
    });

    it("does not collapse edits to the same field across different rows/records", () => {
        const row1 = {
            ...makeStep({
                id: "q1",
                action: "change",
                model: "sale.order.line",
                field: "product_uom_qty",
                instruction: "Update Quantity to 2",
            }),
            record_key: "row:101",
        };
        const row2 = {
            ...makeStep({
                id: "q2",
                action: "change",
                model: "sale.order.line",
                field: "product_uom_qty",
                instruction: "Update Quantity to 5",
            }),
            record_key: "row:102",
        };
        const afterRow2 = insertOrMergeRecordedStep(insertOrMergeRecordedStep([], row1).steps, row2);
        expect(afterRow2.merged).toBe(false);
        expect(afterRow2.steps).toHaveLength(2);

        const row2Fix = {
            ...makeStep({
                id: "q3",
                action: "change",
                model: "sale.order.line",
                field: "product_uom_qty",
                instruction: "Update Quantity to 6",
            }),
            record_key: "row:102",
        };
        const afterRow2Fix = insertOrMergeRecordedStep(afterRow2.steps, row2Fix);
        expect(afterRow2Fix.merged).toBe(true);
        expect(afterRow2Fix.steps).toHaveLength(2);
        expect(afterRow2Fix.steps[1].instruction).toBe("Update Quantity to 6");
    });
});
