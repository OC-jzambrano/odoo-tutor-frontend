/* eslint-disable */
/** @odoo-module **/

export const REINFORCE_AUTO_HINT_THRESHOLD = 1;

function clean(value) {
  return String(value ?? "").replace(/\s+/g, " ").trim();
}

function foldText(value) {
  return clean(value)
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "");
}

const UI_LABEL_EQUIVALENCE_GROUPS = [
  ["new", "nuevo", "nueva"],
  ["create", "crear"],
  ["save", "guardar", "guardar manualmente"],
  ["discard", "descartar"],
  ["confirm", "confirmar"],
  ["validate", "validar"],
  ["cancel", "cancelar"],
  ["send by email", "enviar por correo electronico", "enviar por correo"],
  ["create invoice", "crear factura"],
  ["register payment", "registrar pago"],
  ["confirm order", "confirmar pedido"],
  ["receive products", "recibir productos"],
  ["deliver", "entregar", "delivery", "entrega"],
  ["add a line", "agregar una linea", "anadir una linea"],
  ["add a section", "agregar una seccion", "anadir una seccion"],
  ["add a note", "agregar una nota", "anadir una nota"],
  ["add a product", "agregar un producto", "anadir un producto"],
  ["order lines", "lineas del pedido"],
  ["other info", "otra informacion"],
  ["optional products", "productos opcionales"],
  ["invoice lines", "lineas de factura"],
  ["journal items", "apuntes contables"],
  ["general information", "informacion general"],
  ["inventory", "inventario"],
  ["sales", "ventas"],
  ["purchase", "compras"],
  ["accounting", "contabilidad"],
  ["invoicing", "facturacion"],
  ["settings", "ajustes", "configuracion"],
  ["configuration", "configuracion"],
  ["products", "productos"],
  ["customers", "clientes"],
  ["vendors", "proveedores"],
  ["quotations", "presupuestos", "cotizaciones"],
  ["orders", "pedidos", "ordenes"],
  ["invoices", "facturas"],
  ["receipts", "recepciones"],
  ["deliveries", "entregas"],
  ["post", "publicar", "confirmar"],
  ["print", "imprimir"],
  ["action", "accion"],
  ["edit", "editar"],
  ["delete", "eliminar", "suprimir"],
  ["duplicate", "duplicar"],
  ["apply", "aplicar"],
  ["close", "cerrar"],
];

function getLabelEquivalents(label) {
  const folded = foldText(label);
  if (!folded) return [];
  const matches = new Set([folded]);
  for (const group of UI_LABEL_EQUIVALENCE_GROUPS) {
    if (group.includes(folded)) {
      for (const item of group) {
        matches.add(item);
      }
    }
  }
  return Array.from(matches);
}

function escapeAttr(value) {
  return String(value ?? "").replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

function isVisibleElement(el) {
  if (!el || typeof el.getBoundingClientRect !== "function") return false;
  const rect = el.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

// Extract a normalized UI target descriptor from a backend tutor payload.
export function extractTargetHint(payload) {
  if (!payload || typeof payload !== "object") return null;
  const raw =
    payload.target ||
    payload.target_hint ||
    payload.ui_target ||
    payload.expected_target ||
    null;
  if (!raw || typeof raw !== "object") return null;

  const field = clean(raw.field || raw.field_name);
  const name = clean(raw.name || raw.button_name || raw.tab_name);
  const xmlid = clean(raw.xmlid || raw.menu_xmlid);
  const label = clean(raw.label || raw.field_label || raw.text);
  const selector = clean(raw.selector);
  const actionLabel = clean(raw.action_label || raw.hint_label);
  const kind =
    clean(raw.kind || raw.type).toLowerCase() ||
    (field ? "field" : xmlid ? "menu" : name ? "button" : selector ? "selector" : "");

  if (!kind && !field && !name && !xmlid && !label && !selector) {
    return null;
  }

  return {
    kind: kind || "field",
    field: field || null,
    name: name || null,
    xmlid: xmlid || null,
    label: label || null,
    selector: selector || null,
    actionLabel: actionLabel || null,
  };
}

// Return true once reinforce_push calls reach the auto-spotlight threshold.
export function shouldAutoShowTargetHint({ reinforceCount = 0, threshold = REINFORCE_AUTO_HINT_THRESHOLD } = {}) {
  return Number(reinforceCount) >= Number(threshold);
}

// Build a short action caption for the floating target pointer bubble.
function cleanDomCaption(raw, maxLength = 96) {
  const cleaned = String(raw || "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\s*[?:*]+$/g, "")
    .trim();
  if (!cleaned || cleaned.length > maxLength) return "";
  if (!/[\p{L}\p{N}]/u.test(cleaned)) return "";
  return cleaned;
}

function isIgnoredCaptionNode(node) {
  if (!node || node.nodeType !== 1) return false;
  const tag = String(node.tagName || "").toUpperCase();
  if (tag === "SUP" || tag === "SCRIPT" || tag === "STYLE") return true;
  if (typeof node.getAttribute === "function" && node.getAttribute("aria-hidden") === "true") {
    return true;
  }
  const cls = node.classList;
  if (cls && typeof cls.contains === "function") {
    if (
      cls.contains("visually-hidden") ||
      cls.contains("sr-only") ||
      cls.contains("d-none") ||
      cls.contains("o_invisible_modifier") ||
      cls.contains("dropdown-menu")
    ) {
      return true;
    }
  }
  return false;
}

function extractVisibleText(node) {
  if (!node) return "";
  if (node.childNodes && typeof node.childNodes.length === "number" && node.childNodes.length > 0) {
    const parts = [];
    for (const child of Array.from(node.childNodes)) {
      if (!child) continue;
      if (child.nodeType === 3) {
        parts.push(child.nodeValue ?? child.textContent ?? "");
      } else if (child.nodeType === 1 && !isIgnoredCaptionNode(child)) {
        parts.push(extractVisibleText(child));
      }
    }
    return parts.join(" ");
  }
  return node.innerText || node.textContent || "";
}

function escapeCssId(id) {
  if (typeof CSS !== "undefined" && typeof CSS.escape === "function") {
    return CSS.escape(id);
  }
  return escapeAttr(id).replace(/[\r\n]/g, " ");
}

function findScopedForLabel(el, inputId, doc) {
  if (!inputId) return null;
  const escaped = escapeCssId(inputId);
  const selector = `label[for="${escaped}"]`;
  const scope = el.closest?.(".modal, .o_dialog, .o_form_view, form") || doc;
  const roots = scope && scope !== doc ? [scope, doc] : [doc];
  for (const root of roots) {
    if (!root || typeof root.querySelectorAll !== "function") continue;
    let matches = [];
    try {
      matches = Array.from(root.querySelectorAll(selector));
    } catch {
      matches = [];
    }
    const filtered = matches.filter((lbl) => !lbl?.closest?.(".o_radio_item"));
    if (filtered.length) {
      return filtered.find(isVisibleElement) || filtered[0];
    }
  }
  return null;
}

export function extractLocalizedDomLabel(el) {
  if (!el || typeof el.getAttribute !== "function") return "";
  const doc = el.ownerDocument || (typeof document !== "undefined" ? document : null);
  const tag = String(el.tagName || "").toUpperCase();
  const role = String(el.getAttribute("role") || "").toLowerCase();

  // 1. Action/navigation controls (even when nested inside .o_field_widget like One2Many or statusbar)
  const isActionControl =
    tag === "BUTTON" ||
    tag === "A" ||
    role === "button" ||
    role === "tab" ||
    role === "menuitem" ||
    Boolean(
      el.classList?.contains?.("nav-link") ||
        el.classList?.contains?.("dropdown-item") ||
        el.classList?.contains?.("o-dropdown-item")
    );
  if (isActionControl) {
    const directText = cleanDomCaption(extractVisibleText(el), 72);
    if (directText) return directText;
    return cleanDomCaption(
      el.getAttribute("aria-label") ||
        el.getAttribute("data-tooltip") ||
        el.getAttribute("title"),
      96
    );
  }

  // 2. Form field inputs / widgets -> prefer the rendered Odoo <label> (already in user's UI language)
  const fieldWidget = el.closest?.(".o_field_widget, [data-odoo-field-label]");
  const isNativeInput = /^(INPUT|SELECT|TEXTAREA)$/.test(tag);
  const isFieldLike =
    Boolean(fieldWidget) ||
    isNativeInput ||
    el.getAttribute("contenteditable") === "true";

  if (isFieldLike) {
    const inputEl = isNativeInput ? el : el.querySelector?.("input, select, textarea");
    const isRadio = String(inputEl?.getAttribute?.("type") || "").toLowerCase() === "radio";
    const inputId = inputEl?.getAttribute?.("id");

    // 2a. Scoped visible <label for="..."> (reflects XML view string overrides)
    if (inputId && !isRadio) {
      const forLabel = findScopedForLabel(el, inputId, doc);
      const text = cleanDomCaption(extractVisibleText(forLabel), 96);
      if (text) return text;
    }

    // 2b. Explicit data-odoo-field-label (prefer non-technical localized label; keep technical as last fallback)
    const rawDataLabel = cleanDomCaption(
      el.getAttribute("data-odoo-field-label") ||
        fieldWidget?.getAttribute?.("data-odoo-field-label"),
      96
    );
    const techFieldName = clean(
      el.getAttribute("data-odoo-field") || fieldWidget?.getAttribute?.("data-odoo-field")
    );
    const isTechnicalFallback = Boolean(rawDataLabel && techFieldName && rawDataLabel === techFieldName);
    if (rawDataLabel && !isTechnicalFallback) return rawDataLabel;

    // 2c. Enclosing .o_wrap_field or .o_setting_box label (skip inside One2Many table cells)
    const inTableCell = Boolean(el.closest?.("td.o_data_cell, tr.o_data_row"));
    if (!inTableCell) {
      const wrapField = el.closest?.(".o_wrap_field");
      if (wrapField) {
        const wrapLabel = wrapField.querySelector?.(".o_wrap_label label, label.o_form_label");
        const text = cleanDomCaption(extractVisibleText(wrapLabel), 96);
        if (text) return text;
      }
      const settingBox = el.closest?.(".o_setting_box");
      if (settingBox) {
        const settingLabel = settingBox.querySelector?.(
          ".o_setting_right_pane label.o_form_label, .o_setting_right_pane label"
        );
        const text = cleanDomCaption(extractVisibleText(settingLabel), 96);
        if (text) return text;
      }
    }

    // 2d. Accessible label / tooltip / title
    const ariaOrTitle = cleanDomCaption(
      inputEl?.getAttribute?.("aria-label") ||
        el.getAttribute("aria-label") ||
        inputEl?.getAttribute?.("data-tooltip") ||
        el.getAttribute("data-tooltip") ||
        inputEl?.getAttribute?.("title") ||
        el.getAttribute("title"),
      96
    );
    if (ariaOrTitle) return ariaOrTitle;

    return isTechnicalFallback ? rawDataLabel : "";
  }

  // 3. Fallback for generic non-field elements
  const directText = cleanDomCaption(extractVisibleText(el), 72);
  if (directText) return directText;
  return cleanDomCaption(
    el.getAttribute("aria-label") ||
      el.getAttribute("data-tooltip") ||
      el.getAttribute("title"),
    96
  );
}

export function buildTargetHintCaption(target, el = null, translate = (s) => s) {
  const _t = typeof translate === "function" ? translate : (s) => s;
  const actionLabel = String(target?.actionLabel ?? "").trim();
  if (actionLabel) return actionLabel;
  const domLabel = extractLocalizedDomLabel(el);
  if (domLabel) return domLabel;
  if (!target) return _t("Look here");
  if (target.label) return target.label;
  if (target.kind === "button") return _t("Click here");
  if (target.kind === "tab") return _t("Open this tab");
  if (target.kind === "menu") return _t("Open this menu");
  if (target.field) return target.field;
  return _t("Look here");
}

function findFirstVisible(root, selectors) {
  for (const selector of selectors) {
    if (!selector) continue;
    let matches = [];
    try {
      matches = Array.from(root.querySelectorAll(selector));
    } catch {
      matches = [];
    }
    const visible = matches.find(isVisibleElement);
    if (visible) return visible;
  }
  return null;
}

function findByLabel(root, selector, label) {
  const equivalents = getLabelEquivalents(label);
  if (!equivalents.length) return null;
  let matches = [];
  try {
    matches = Array.from(root.querySelectorAll(selector));
  } catch {
    matches = [];
  }
  const visible = matches.filter(isVisibleElement);
  const elText = (el) => foldText(el.textContent || el.getAttribute?.("title"));
  return (
    visible.find((el) => equivalents.includes(elText(el))) ||
    visible.find((el) => {
      const txt = elText(el);
      return txt && equivalents.some((needle) => txt.includes(needle));
    }) ||
    null
  );
}

// Resolve a normalized target descriptor to a visible Odoo DOM element.
export function resolveTargetElement(target, root = typeof document !== "undefined" ? document : null) {
  if (!target || !root) return null;

  if (target.kind === "field" && target.field) {
    const loweredField = foldText(target.field);
    if (loweredField === "chatter.composer_input" || loweredField.includes("o-mail-composer-input")) {
      const composer = findFirstVisible(root, ["textarea.o-mail-Composer-input", ".o-mail-Composer-input"]);
      if (composer) return composer;
    }
    const f = escapeAttr(target.field);
    const wrapper = findFirstVisible(root, [
      `[data-odoo-field="${f}"]`,
      `.o_field_widget[name="${f}"]`,
      `[name="${f}"]`,
    ]);
    if (wrapper) {
      const control = findFirstVisible(wrapper, [
        "input:not([type='hidden'])",
        "textarea",
        "select",
        ".form-check-input",
      ]);
      return control || wrapper;
    }
  }

  if (target.kind === "tab") {
    const tabName = target.name || target.field;
    if (tabName) {
      const n = escapeAttr(tabName);
      const tab = findFirstVisible(root, [
        `.o_notebook_headers a[name="${n}"]`,
        `.o_notebook_headers [name="${n}"]`,
        `.o_notebook_headers [data-page-id="${n}"]`,
      ]);
      if (tab) return tab;
    }
    if (target.label) {
      const tab = findByLabel(root, ".o_notebook_headers .nav-link, [role='tab']", target.label);
      if (tab) return tab;
    }
  }

  if (target.kind === "button") {
    const btnName = target.name || target.field;
    const lowered = foldText(btnName);
    if (lowered === "form.save" || lowered === "save" || lowered === "guardar") {
      const saveBtn = findFirstVisible(root, ["button.o_form_button_save", 'button[name="execute"]']);
      if (saveBtn) return saveBtn;
    } else if (
      lowered === "list.create" ||
      lowered === "form.create" ||
      lowered === "kanban.create" ||
      lowered === "create" ||
      lowered === "new" ||
      lowered === "nuevo" ||
      lowered === "nueva" ||
      lowered === "crear"
    ) {
      const createBtn = findFirstVisible(root, [
        "button.o_list_button_add",
        "button.o-kanban-button-new",
        "button.o_form_button_create",
      ]);
      if (createBtn) return createBtn;
    } else if (lowered === "form.discard" || lowered === "discard" || lowered === "descartar") {
      const discardBtn = findFirstVisible(root, ["button.o_form_button_cancel"]);
      if (discardBtn) return discardBtn;
    } else if (lowered === "chatter.log_note" || lowered.includes("o-mail-chatter-lognote")) {
      const logNoteBtn = findFirstVisible(root, ["button.o-mail-Chatter-logNote"]);
      if (logNoteBtn) return logNoteBtn;
    } else if (lowered === "chatter.send_message" || lowered.includes("o-mail-chatter-sendmessage")) {
      const sendMsgBtn = findFirstVisible(root, ["button.o-mail-Chatter-sendMessage"]);
      if (sendMsgBtn) return sendMsgBtn;
    } else if (lowered === "chatter.activity" || lowered.includes("o-mail-chatter-activity")) {
      const actBtn = findFirstVisible(root, ["button.o-mail-Chatter-activity"]);
      if (actBtn) return actBtn;
    } else if (lowered === "chatter.composer_send" || lowered.includes("o-mail-composer-send")) {
      const sendBtn = findFirstVisible(root, ["button.o-mail-Composer-send"]);
      if (sendBtn) return sendBtn;
    } else if (
      lowered === "chatter.mention_item" ||
      lowered.includes("o-mail-navigablelist-item") ||
      lowered.includes("o-mail-composer-suggestion")
    ) {
      const mentionItem = findFirstVisible(root, [
        ".o-mail-NavigableList-item",
        ".o-mail-Composer-suggestion",
      ]);
      if (mentionItem) return mentionItem;
    } else if (lowered === "kanban.quick_create_add" || lowered.includes("o_kanban_add")) {
      const addBtn = findFirstVisible(root, ["button.o_kanban_add"]);
      if (addBtn) return addBtn;
    } else if (lowered === "kanban.quick_create_edit" || lowered.includes("o_kanban_edit")) {
      const editBtn = findFirstVisible(root, ["button.o_kanban_edit"]);
      if (editBtn) return editBtn;
    } else if (lowered === "kanban.add_column" || lowered.includes("o_column_quick_create")) {
      const colBtn = findFirstVisible(root, [
        ".o_column_quick_create button",
        ".o_column_quick_create",
        "button.o_kanban_add_column",
      ]);
      if (colBtn) return colBtn;
    } else if (btnName) {
      const n = escapeAttr(btnName);
      const btn = findFirstVisible(root, [
        `button[name="${n}"]`,
        `button[data-name="${n}"]`,
        `a[name="${n}"]`,
        `[role="button"][name="${n}"]`,
      ]);
      if (btn) return btn;
    }
    if (target.label) {
      const btn = findByLabel(root, "button, [role='button'], a.btn", target.label);
      if (btn) return btn;
    }
  }

  if (target.kind === "menu") {
    if (target.xmlid) {
      const x = escapeAttr(target.xmlid);
      const menu = findFirstVisible(root, [
        `[data-menu-xmlid="${x}"]`,
        `[data-menu-xml-id="${x}"]`,
      ]);
      if (menu) return menu;
    }
    if (target.label) {
      const menu = findByLabel(
        root,
        ".o_menu_sections button, .o_menu_sections a, .o_app, [role='menuitem'], .o-dropdown-item",
        target.label
      );
      if (menu) return menu;
    }
  }

  if (target.selector) {
    const direct = findFirstVisible(root, [target.selector]);
    if (direct) return direct;
  }

  if (target.label) {
    return findByLabel(
      root,
      "[data-odoo-field-label], button, .nav-link, [role='menuitem'], label",
      target.label
    );
  }

  return null;
}
