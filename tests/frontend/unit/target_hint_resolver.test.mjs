import { describe, expect, it } from "vitest";
import {
  buildTargetHintCaption,
  extractLocalizedDomLabel,
  extractTargetHint,
  REINFORCE_AUTO_HINT_THRESHOLD,
  resolveTargetElement,
  shouldAutoShowTargetHint,
} from "../../../odoo_mentor/static/src/core/target_hint_resolver.js";

function makeEl({ attrs = {}, text = "", rect = { width: 120, height: 32 }, children = {} } = {}) {
  return {
    textContent: text,
    getAttribute: (k) => attrs[k] ?? null,
    getBoundingClientRect: () => rect,
    querySelectorAll: (sel) => children[sel] || [],
  };
}

describe("target_hint_resolver", () => {
  it("extracts normalized target descriptors from backend payloads", () => {
    expect(
      extractTargetHint({
        type: "tutor_hint",
        target: { kind: "field", field: "group_warning_purchase", label: "Warnings" },
      }),
    ).toEqual({
      kind: "field",
      field: "group_warning_purchase",
      name: null,
      xmlid: null,
      label: "Warnings",
      selector: null,
      actionLabel: null,
    });

    expect(
      extractTargetHint({
        type: "reinforce_push",
        target: {
          kind: "button",
          name: "execute",
          label: "Save",
          action_label: "Click Save",
        },
      }),
    ).toEqual({
      kind: "button",
      field: null,
      name: "execute",
      xmlid: null,
      label: "Save",
      selector: null,
      actionLabel: "Click Save",
    });

    expect(extractTargetHint({ type: "tutor_hint", message: "No target" })).toBeNull();
  });

  it("triggers auto-spotlight on the first reinforce_push call", () => {
    expect(REINFORCE_AUTO_HINT_THRESHOLD).toBe(1);
    expect(shouldAutoShowTargetHint({ reinforceCount: 0 })).toBe(false);
    expect(shouldAutoShowTargetHint({ reinforceCount: 1 })).toBe(true);
    expect(shouldAutoShowTargetHint({ reinforceCount: 2 })).toBe(true);
    expect(shouldAutoShowTargetHint({ reinforceCount: 3 })).toBe(true);
  });

  it("builds concise captions for target pointer bubbles", () => {
    expect(
      buildTargetHintCaption({
        kind: "button",
        name: "execute",
        label: "Save",
        actionLabel: "Click Save",
      }),
    ).toBe("Click Save");
    expect(buildTargetHintCaption({ kind: "field", field: "purchase_line_warn_msg", label: "Warning on Purchase Orders" })).toBe(
      "Warning on Purchase Orders",
    );
    expect(buildTargetHintCaption({ kind: "button", name: "execute" })).toBe("Click here");
    expect(buildTargetHintCaption({ kind: "tab", name: "purchase" })).toBe("Open this tab");
  });

  it("resolves visible field inputs, tabs, buttons, and menus", () => {
    const checkbox = makeEl({ attrs: { type: "checkbox" }, rect: { width: 16, height: 16 } });
    const fieldWrapper = makeEl({
      children: { "input:not([type='hidden'])": [checkbox] },
    });
    const tabEl = makeEl({ text: "Purchase" });
    const saveBtn = makeEl({ text: "Save" });
    const createBtn = makeEl({ text: "New" });
    const menuEl = makeEl({ text: "Products" });

    const fakeDoc = {
      querySelectorAll: (sel) => {
        if (sel === '[data-odoo-field="group_warning_purchase"]') return [fieldWrapper];
        if (sel === '.o_notebook_headers [name="purchase"]') return [tabEl];
        if (sel === "button.o_form_button_save") return [saveBtn];
        if (sel === "button.o_list_button_add") return [createBtn];
        if (sel === '[data-menu-xmlid="purchase.menu_purchase_products"]') return [menuEl];
        return [];
      },
    };

    expect(resolveTargetElement({ kind: "field", field: "group_warning_purchase" }, fakeDoc)).toBe(checkbox);
    expect(resolveTargetElement({ kind: "tab", name: "purchase" }, fakeDoc)).toBe(tabEl);
    expect(resolveTargetElement({ kind: "button", name: "form.save" }, fakeDoc)).toBe(saveBtn);
    expect(resolveTargetElement({ kind: "button", name: "save" }, fakeDoc)).toBe(saveBtn);
    expect(resolveTargetElement({ kind: "button", name: "create" }, fakeDoc)).toBe(createBtn);
    expect(resolveTargetElement({ kind: "menu", xmlid: "purchase.menu_purchase_products" }, fakeDoc)).toBe(menuEl);
  });

  it("resolves Spanish Odoo UI buttons, tabs, and menus from English target labels", () => {
    const confirmBtn = makeEl({ text: "Confirmar" });
    const cancelBtn = makeEl({ text: "Cancelar" });
    const invoiceBtn = makeEl({ text: "Crear factura" });
    const orderLinesTab = makeEl({ text: "Líneas del pedido" });
    const quotationsMenu = makeEl({ text: "Presupuestos" });
    const addProductLink = makeEl({ text: "Añadir un producto" });
    const createBtn = makeEl({ text: "Nuevo" });

    const fakeDoc = {
      querySelectorAll: (sel) => {
        if (sel === "button, [role='button'], a.btn") {
          return [cancelBtn, confirmBtn, invoiceBtn, addProductLink];
        }
        if (sel === ".o_notebook_headers .nav-link, [role='tab']") {
          return [orderLinesTab];
        }
        if (sel === ".o_menu_sections button, .o_menu_sections a, .o_app, [role='menuitem'], .o-dropdown-item") {
          return [quotationsMenu];
        }
        if (sel === "button.o_list_button_add") {
          return [createBtn];
        }
        return [];
      },
    };

    expect(resolveTargetElement({ kind: "button", label: "Confirm" }, fakeDoc)).toBe(confirmBtn);
    expect(resolveTargetElement({ kind: "button", label: "Create Invoice" }, fakeDoc)).toBe(invoiceBtn);
    expect(resolveTargetElement({ kind: "button", label: "Add a product" }, fakeDoc)).toBe(addProductLink);
    expect(resolveTargetElement({ kind: "tab", label: "Order Lines" }, fakeDoc)).toBe(orderLinesTab);
    expect(resolveTargetElement({ kind: "menu", label: "Quotations" }, fakeDoc)).toBe(quotationsMenu);
    expect(resolveTargetElement({ kind: "button", name: "nuevo" }, fakeDoc)).toBe(createBtn);
    expect(resolveTargetElement({ kind: "button", label: "Validate" }, fakeDoc)).toBeNull();
  });

  it("extracts localized DOM labels for fields, actions inside field widgets, modals, and tooltips", () => {
    const makeDomNode = ({
      tagName = "DIV",
      attrs = {},
      classes = [],
      text = "",
      rect = { width: 120, height: 32 },
      childNodes = [],
      closestMap = {},
      queryMap = {},
      queryAllMap = {},
      ownerDocument = null,
    } = {}) => ({
      nodeType: 1,
      tagName,
      textContent: text,
      innerText: text,
      childNodes,
      classList: { contains: (c) => classes.includes(c) },
      getAttribute: (k) => (k in attrs ? attrs[k] : null),
      getBoundingClientRect: () => rect,
      closest: (sel) => closestMap[sel] ?? null,
      querySelector: (sel) => queryMap[sel] ?? null,
      querySelectorAll: (sel) => queryAllMap[sel] || [],
      ownerDocument,
    });

    const textNode = (value) => ({ nodeType: 3, nodeValue: value, textContent: value });

    // P1-1: Button/link inside .o_field_widget (e.g. One2Many "Añadir un producto" or statusbar button)
    const o2mWrapper = makeDomNode({
      classes: ["o_field_widget"],
      attrs: { "data-odoo-field-label": "Líneas del pedido", "data-odoo-field": "order_line" },
    });
    const addProductLink = makeDomNode({
      tagName: "A",
      attrs: { role: "button" },
      text: "Añadir un producto",
      closestMap: { ".o_field_widget, [data-odoo-field-label]": o2mWrapper },
    });
    expect(extractLocalizedDomLabel(addProductLink)).toBe("Añadir un producto");

    const statusBtn = makeDomNode({
      tagName: "BUTTON",
      attrs: { role: "radio" },
      text: "Confirmado",
      closestMap: { ".o_field_widget, [data-odoo-field-label]": o2mWrapper },
    });
    expect(extractLocalizedDomLabel(statusBtn)).toBe("Confirmado");

    // P1-2: Odoo <label> with trailing <sup>?</sup> and whitespace
    const helpSup = makeDomNode({ tagName: "SUP", text: "?" });
    const customerLabel = makeDomNode({
      tagName: "LABEL",
      text: "\n  Cliente\n  ?\n",
      childNodes: [textNode("\n  Cliente\n  "), helpSup, textNode("\n")],
    });
    const formDoc = {
      querySelectorAll: (sel) => (sel === 'label[for="partner_id_0"]' ? [customerLabel] : []),
    };
    const partnerInput = makeDomNode({
      tagName: "input", // P3-1: lowercase tagName
      attrs: { id: "partner_id_0" },
      ownerDocument: formDoc,
    });
    expect(extractLocalizedDomLabel(partnerInput)).toBe("Cliente");

    // P1-3: Unsafe ID with backslash/quote/newline without CSS.escape and no doc.querySelector
    const weirdInput = makeDomNode({
      tagName: "INPUT",
      attrs: { id: 'weird\\"id\n0' },
      ownerDocument: {
        querySelectorAll: () => {
          throw new Error("SyntaxError");
        },
      },
    });
    expect(extractLocalizedDomLabel(weirdInput)).toBe("");

    // P1-4: Modal duplicate IDs & hidden conditional <label>
    const bgLabel = makeDomNode({ tagName: "LABEL", text: "Cliente fondo" });
    const hiddenModalLabel = makeDomNode({
      tagName: "LABEL",
      text: "Fecha oculta",
      rect: { width: 0, height: 0 },
    });
    const visibleModalLabel = makeDomNode({
      tagName: "LABEL",
      text: "Nombre del contacto",
      rect: { width: 140, height: 20 },
    });
    const modalEl = makeDomNode({
      classes: ["modal"],
      queryAllMap: {
        'label[for="name_0"]': [hiddenModalLabel, visibleModalLabel],
      },
    });
    const modalInput = makeDomNode({
      tagName: "INPUT",
      attrs: { id: "name_0" },
      closestMap: { ".modal, .o_dialog, .o_form_view, form": modalEl },
      ownerDocument: {
        querySelectorAll: (sel) => (sel === 'label[for="name_0"]' ? [bgLabel] : []),
      },
    });
    expect(extractLocalizedDomLabel(modalInput)).toBe("Nombre del contacto");

    // P2-1: Long Spanish Odoo label (>48 chars) preserved instead of reverting to English
    const longSpanish = "Direcciones de entrega y facturación independientes";
    const settingLabel = makeDomNode({ tagName: "LABEL", text: longSpanish });
    const settingBox = makeDomNode({
      classes: ["o_setting_box"],
      queryMap: { ".o_setting_right_pane label.o_form_label, .o_setting_right_pane label": settingLabel },
    });
    const settingCheckbox = makeDomNode({
      tagName: "INPUT",
      attrs: { type: "checkbox" },
      closestMap: { ".o_setting_box": settingBox },
    });
    expect(extractLocalizedDomLabel(settingCheckbox)).toBe(longSpanish);

    // P2-2: Icon-only button with data-tooltip, close glyph '×' with aria-label, and .visually-hidden
    const saveIconBtn = makeDomNode({
      tagName: "BUTTON",
      attrs: { "data-tooltip": "Guardar manualmente" },
      text: "",
    });
    expect(extractLocalizedDomLabel(saveIconBtn)).toBe("Guardar manualmente");

    const closeBtn = makeDomNode({
      tagName: "BUTTON",
      attrs: { "aria-label": "Cerrar" },
      text: "×",
    });
    expect(extractLocalizedDomLabel(closeBtn)).toBe("Cerrar");

    const dropdownBtn = makeDomNode({
      tagName: "BUTTON",
      childNodes: [
        textNode("Acciones"),
        makeDomNode({ tagName: "SPAN", classes: ["visually-hidden"], text: "Toggle Dropdown" }),
      ],
    });
    expect(extractLocalizedDomLabel(dropdownBtn)).toBe("Acciones");

    // P2-3: Technical snake_case data-odoo-field-label falls through to visible .o_wrap_field label
    const wrapLabel = makeDomNode({ tagName: "LABEL", text: "Proveedor" });
    const wrapField = makeDomNode({
      classes: ["o_wrap_field"],
      queryMap: { ".o_wrap_label label, label.o_form_label": wrapLabel },
    });
    const techWrapper = makeDomNode({
      classes: ["o_field_widget"],
      attrs: { "data-odoo-field": "partner_id", "data-odoo-field-label": "partner_id" },
    });
    const vendorInput = makeDomNode({
      tagName: "INPUT",
      closestMap: {
        ".o_field_widget, [data-odoo-field-label]": techWrapper,
        ".o_wrap_field": wrapField,
      },
    });
    expect(extractLocalizedDomLabel(vendorInput)).toBe("Proveedor");

    // P2-3: Radio input skips option label[for] and uses .o_wrap_field label
    const radioOptionLabel = makeDomNode({ tagName: "LABEL", text: "Individual" });
    const radioFieldLabel = makeDomNode({ tagName: "LABEL", text: "Tipo de empresa" });
    const radioWrap = makeDomNode({
      classes: ["o_wrap_field"],
      queryMap: { ".o_wrap_label label, label.o_form_label": radioFieldLabel },
    });
    const radioInput = makeDomNode({
      tagName: "INPUT",
      attrs: { type: "radio", id: "company_type_0_person" },
      closestMap: { ".o_wrap_field": radioWrap },
      ownerDocument: {
        querySelectorAll: (sel) => (sel === 'label[for="company_type_0_person"]' ? [radioOptionLabel] : []),
      },
    });
    expect(extractLocalizedDomLabel(radioInput)).toBe("Tipo de empresa");

    // P3-1: Standalone contenteditable does not leak user-typed text into badge
    const editableDiv = makeDomNode({
      tagName: "DIV",
      attrs: { contenteditable: "true" },
      text: "Texto escrito por el usuario",
    });
    expect(extractLocalizedDomLabel(editableDiv)).toBe("");

    // P2-4 & P3-2: buildTargetHintCaption precedence, whitespace actionLabel, and translator
    const esDict = {
      "Look here": "Mira aquí",
      "Click here": "Haz clic aquí",
      "Open this tab": "Abre esta pestaña",
      "Open this menu": "Abre este menú",
    };
    const fakeT = (s) => esDict[s] || s;
    expect(
      buildTargetHintCaption({ kind: "field", field: "partner_id", label: "Customer", actionLabel: "   " }, partnerInput, fakeT),
    ).toBe("Cliente");
    expect(buildTargetHintCaption({ kind: "button" }, null, fakeT)).toBe("Haz clic aquí");
    expect(buildTargetHintCaption({ kind: "tab" }, null, fakeT)).toBe("Abre esta pestaña");
    expect(buildTargetHintCaption({ kind: "menu" }, null, fakeT)).toBe("Abre este menú");
    expect(buildTargetHintCaption(null, null, fakeT)).toBe("Mira aquí");
    expect(buildTargetHintCaption({ kind: "button" }, null, null)).toBe("Click here");
  });
});
