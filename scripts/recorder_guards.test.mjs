import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "@playwright/test";
import { estimateUsageUsd, executeDecision, extractInteractiveDom } from "./recorder_agent_poc.mjs";
import { checkedVerdict, dismissBlockingAlertDialog, finishEdits, creationIntent, satisfiedAdvance, optionalStepAdvance } from "./lib/recorder_guards.mjs";

let browser, page;
before(async () => {
  browser = await chromium.launch();
  page = await browser.newPage();
});
after(async () => browser?.close());

test("only the foremost dialog receives badges, including footer and radio labels", async () => {
  await page.setContent(`<div class="o_control_panel"><button>Background</button></div>
    <div class="modal d-block" style="position:relative;z-index:30"><h4>Activity</h4>
    <label for="type">Call</label><input id="type" type="radio" hidden><footer><button>Save</button></footer></div>
    <div role="dialog" style="position:relative;z-index:10"><button>Behind</button></div>`);
  const dom = await extractInteractiveDom(page);
  assert.equal(dom.dialog, "Activity");
  assert.deepEqual(dom.items.map(i => i.text), ["Save", "Call"]);
  await assert.rejects(executeDecision(page, { action: "click", idx: 0 }, "Select Call in the Activity Type field."), /does not match/);
  assert.equal(await finishEdits(page), "dialog_still_open");
});

test("reject a stale background action when a modal appears after discovery", async () => {
  await page.setContent('<div class="o_control_panel"><button>Orders</button></div>');
  await extractInteractiveDom(page);
  await page.evaluate(() => document.body.insertAdjacentHTML("beforeend", '<div class="modal d-block">Create Vendor</div>'));
  await assert.rejects(executeDecision(page, { action: "click", idx: 0 }), /outside/);
});

test("creation stays strict while non-create selection falls back to visible demo record", async () => {
  await page.setContent(`<div class="o_form_view"><div class="o-autocomplete"><input>
    <ul class="o-autocomplete--dropdown-menu">
      <li class="ui-menu-item"><a onclick="document.title='demo_selected';this.parentElement.remove()">My US Company</a></li>
      <li class="o_m2o_dropdown_option_create"><a onclick="document.title='created';this.parentElement.remove()">Create "Company"</a></li>
    </ul></div></div>`);
  await extractInteractiveDom(page);
  const decision = { action: "fill", idx: 0, value: "Company" };
  // Creation intent must strictly click Create "Company", never substitute My US Company
  await executeDecision(page, decision, "Create a new customer named Company");
  assert.equal(await page.title(), "created");

  // Non-create context selection falls back to the visible demo record when exact name is absent
  await page.setContent(`<div class="o_form_view"><div class="o-autocomplete"><input>
    <ul class="o-autocomplete--dropdown-menu">
      <li class="ui-menu-item"><a onclick="document.title='demo_selected';this.parentElement.remove()">My US Company</a></li>
    </ul></div></div>`);
  await extractInteractiveDom(page);
  await executeDecision(page, decision, "Select Company");
  assert.equal(await page.title(), "demo_selected");

  // Non-create selection on a no_create Many2One clears an unmatched filter to pick a demo record
  await page.setContent(`<div class="o_form_view"><div class="o-autocomplete">
    <input oninput="document.getElementById('demo-item').style.display = this.value ? 'none' : 'list-item'">
    <ul class="o-autocomplete--dropdown-menu">
      <li id="demo-item" class="ui-menu-item"><a onclick="document.title='cleared_demo';this.parentElement.remove()">Acoustic Bloc Screens</a></li>
    </ul></div></div>`);
  await extractInteractiveDom(page);
  await executeDecision(page, { action: "fill", idx: 0, value: "Industrial Sensor X100" }, "Select Industrial Sensor X100 from the dropdown.");
  assert.equal(await page.title(), "cleared_demo");
});

test("save editable lists and flag outstanding validation errors", async () => {
  await page.setContent('<button class="o_list_button_save" onclick="this.remove()">Save</button>');
  assert.equal(await finishEdits(page), "save_not_confirmed");
  assert.equal(await page.locator("button").count(), 0);
  await page.setContent('<input class="o_field_invalid">');
  assert.equal(await finishEdits(page), "validation_or_edit_pending");
});

test("a positive replay cannot override missing source evidence", () => {
  const model = { goal_achieved: true, confidence: 0.95 };
  const result = checkedVerdict(model, ["Skipped source step 14: Select Call"]);
  assert.equal(result.goal_achieved, false);
  assert.equal(result.model_verdict, model);
  assert.equal(checkedVerdict(model, []), model);
});

test("an accepted web_save is required before accepting the save", async () => {
  await page.route("https://odoo.test/**", route => route.request().method() === "POST"
    ? route.fulfill({ json: { result: [{ id: 8 }] } })
    : route.fulfill({ contentType: "text/html", body: `<button class="o_list_button_save"
        onclick="fetch('/web/dataset/call_kw/stock.warehouse.orderpoint/web_save', {method:'POST'}).then(() => this.remove())">Save</button>` }));
  await page.goto("https://odoo.test/");
  assert.equal(await finishEdits(page), null);
});

test("replay restores source creation intent only for an exact name", () => {
  const steps = [{ instruction: "Create a new storable product named Product Z." }];
  assert.equal(creationIntent("Set Product", "Product Z", steps), true);
  assert.equal(creationIntent("Set Product", "Product", steps), false);
  assert.equal(creationIntent("Set Product", "Product Z", []), false);
  assert.throws(() => creationIntent(steps[0].instruction, "Product A"), /differs/);
});

test("a satisfied toggle only covers a two-step jump over Settings Save", () => {
  const steps = [{}, { target: { model: "res.config.settings", target_key: "execute" } }];
  assert.equal(satisfiedAdvance(1, 3, steps), 2);
  assert.equal(satisfiedAdvance(1, 2, steps), 1);
  assert.equal(satisfiedAdvance(1, 4, steps), 0);
  assert.equal(satisfiedAdvance(1, 3, [{}, { instruction: "Save" }]), 0);
});

test("optionalStepAdvance credits multi-step jumps across optional steps and Many2One change+click pairs", () => {
  const steps = [
    { is_optional: false },
    { is_optional: true },
    { is_optional: true },
    { is_optional: false },
  ];
  assert.equal(optionalStepAdvance(1, 2, steps), 1);
  // Starting at optional step 2, matching required step 4 lands on badge 5 -> covers steps 2, 3, 4
  assert.equal(optionalStepAdvance(2, 5, steps), 3);
  // Jumping across required step 1 must not be credited
  assert.equal(optionalStepAdvance(1, 3, steps), 0);

  // Many2One fill fires change + click on the same field in one turn -> badge advances by 2
  const m2oSteps = [
    { is_optional: false, target: { action: "change", field: "product_id", target_key: "product_id" } },
    { is_optional: false, target: { action: "click", field: "product_id", target_key: "product_id" } },
    { is_optional: false, target: { action: "change", field: "quantity", target_key: "quantity" } },
  ];
  assert.equal(optionalStepAdvance(1, 3, m2oSteps), 2);
  // Different fields must NOT be credited as a Many2One pair
  assert.equal(optionalStepAdvance(2, 4, m2oSteps), 0);
});

test("dismissBlockingAlertDialog dismisses unexpected warning modals without touching form dialogs", async () => {
  await page.setContent(`
    <div class="o_form_view"><button>Add a line</button></div>
    <div class="modal d-block o_technical_modal" style="position:relative;z-index:30">
      <div class="modal-header"><h4 class="modal-title">Warning for Vendor</h4></div>
      <div class="modal-body">This vendor has a purchase warning.</div>
      <div class="modal-footer"><button onclick="this.closest('.modal').remove()">Ok</button></div>
    </div>
  `);
  const domBefore = await extractInteractiveDom(page);
  assert.equal(domBefore.dialog, "Warning for Vendor");
  assert.equal(domBefore.dialog_body, "This vendor has a purchase warning.");

  // Should NOT dismiss when instruction explicitly mentions the warning/dialog
  assert.equal(await dismissBlockingAlertDialog(page, "Verify the warning message and click Ok"), null);
  assert.equal(await page.locator(".modal").count(), 1);

  // Should auto-dismiss when next step targets main form
  const dismissed = await dismissBlockingAlertDialog(page, "Click Add a product in order lines");
  assert.equal(dismissed?.title, "Warning for Vendor");
  assert.equal(dismissed?.button, "Ok");
  assert.equal(await page.locator(".modal").count(), 0);

  // Should NOT dismiss interactive form dialogs with inputs
  await page.setContent(`
    <div class="modal d-block" style="position:relative;z-index:30">
      <div class="modal-header"><h4 class="modal-title">Create Vendor</h4></div>
      <div class="modal-body"><input type="text" name="name" /></div>
      <div class="modal-footer"><button>Ok</button></div>
    </div>
  `);
  assert.equal(await dismissBlockingAlertDialog(page, "Click Add a product"), null);
  assert.equal(await page.locator(".modal").count(), 1);

  // Should NOT dismiss when instruction explicitly says "Click Dismiss"
  await page.setContent(`
    <div class="modal d-block" style="position:relative;z-index:30">
      <div class="modal-header"><h4 class="modal-title">Notice</h4></div>
      <div class="modal-body">Informational notice.</div>
      <div class="modal-footer"><button onclick="this.closest('.modal').remove()">Dismiss</button></div>
    </div>
  `);
  assert.equal(await dismissBlockingAlertDialog(page, "Click Dismiss"), null);
  assert.equal(await page.locator(".modal").count(), 1);
});

test("estimateUsageUsd calculates per-model costs with cached token discounts", () => {
  const lunaUsd = estimateUsageUsd("gpt-6-luna", {
    prompt_tokens: 1_000_000,
    prompt_tokens_details: { cached_tokens: 500_000 },
    completion_tokens: 1_000_000,
  });
  // 0.5M * $0.10 + 0.5M * $0.01 + 1M * $0.50 = $0.05 + $0.005 + $0.50 = $0.555
  assert.ok(Math.abs(lunaUsd - 0.555) < 1e-9);

  const astraUsd = estimateUsageUsd("gpt-6.3-astra", {
    prompt_tokens: 100_000,
    prompt_tokens_details: { cached_tokens: 0 },
    completion_tokens: 10_000,
  });
  // 0.1M * $8.00 + 0.01M * $40.00 = $0.80 + $0.40 = $1.20
  assert.ok(Math.abs(astraUsd - 1.2) < 1e-9);
});

test("extractInteractiveDom indexes Kanban column quick-create and dialog selection badges", async () => {
  await page.setContent(`
    <div class="o_kanban_renderer">
      <div class="o_column_quick_create"><input type="text" placeholder="Stage title" /><button>Add</button></div>
    </div>
  `);
  const kanbanDom = await extractInteractiveDom(page);
  assert.ok(kanbanDom.items.some((i) => i.tag === "input" && i.text === "Stage title"));
  assert.ok(kanbanDom.items.some((i) => i.tag === "button" && i.text === "Add"));

  await page.setContent(`
    <div class="modal d-block" style="position:relative;z-index:30">
      <h4>Schedule Activity</h4>
      <span class="o_selection_badge">Call</span>
      <footer><button>Schedule</button></footer>
    </div>
  `);
  const dialogDom = await extractInteractiveDom(page);
  assert.ok(dialogDom.items.some((i) => i.text === "Call"));
});

test("extractInteractiveDom indexes arbitrary visible buttons and skips occluded controls", async () => {
  await page.setContent(`
    <div class="o_form_view">
      <div class="o_tax_totals_footer"><button type="button">Discount</button></div>
      <div style="position:relative;width:120px;height:40px">
        <button id="covered" style="position:absolute;inset:0;z-index:1">Covered</button>
        <div style="position:absolute;inset:0;z-index:5;background:#fff">Overlay</div>
      </div>
    </div>
  `);
  const dom = await extractInteractiveDom(page);
  assert.ok(dom.items.some((i) => i.text === "Discount"));
  assert.ok(!dom.items.some((i) => i.text === "Covered"));
});

test("executeDecision verifies non-autocomplete fill values stick", async () => {
  await page.setContent(`
    <div class="o_form_view">
      <input id="qty" type="text" value="0.00" oninput="this.value='0.00'" />
    </div>
  `);
  await extractInteractiveDom(page);
  await assert.rejects(
    executeDecision(page, { action: "fill", idx: 0, value: "10" }, "Enter 10 in Min Quantity"),
    /did not stick/
  );

  await page.setContent(`
    <div class="o_form_view">
      <input id="qty2" type="text" value="0.00" onchange="this.value='10.00'" />
    </div>
  `);
  await extractInteractiveDom(page);
  await executeDecision(page, { action: "fill", idx: 0, value: "10" }, "Enter 10 in Min Quantity");
});

test("executeDecision clicks Kanban card title instead of card footer", async () => {
  await page.setContent(`
    <div class="o_kanban_renderer">
      <div class="o_kanban_record" style="width:240px;height:120px" onclick="document.title='card_bg'">
        <div class="o_kanban_record_title" onclick="event.stopPropagation();document.title='opened_title'">Chatter Validation Opportunity</div>
        <footer class="pt-1" style="height:80px" onclick="event.stopPropagation();document.title='footer_only'">Sales</footer>
      </div>
    </div>
  `);
  await extractInteractiveDom(page);
  await executeDecision(page, { action: "click", idx: 0 }, "Open Chatter Validation Opportunity");
  assert.equal(await page.title(), "opened_title");
});
