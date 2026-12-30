import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
    filterExercisesForExplorer,
    formatExplorerModuleLabel,
} from "../../../odoo_mentor/static/src/core/recording_draft.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ODOO_MENTOR_DIR = path.resolve(__dirname, "../../../odoo_mentor");
const SIDEBAR_DIR = path.join(ODOO_MENTOR_DIR, "static/src/webclient/sidebar");
const XML = fs.readFileSync(path.join(SIDEBAR_DIR, "ai_sidebar.xml"), "utf-8");
const JS = fs.readFileSync(path.join(SIDEBAR_DIR, "ai_sidebar.js"), "utf-8");
const CSS = fs.readFileSync(path.join(SIDEBAR_DIR, "ai_sidebar.css"), "utf-8");
const NLUX_CORE = fs.readFileSync(
    path.join(ODOO_MENTOR_DIR, "static/lib/nlux/umd/nlux-core.js"),
    "utf-8"
);
const ES_PO = fs.readFileSync(path.join(ODOO_MENTOR_DIR, "i18n/es.po"), "utf-8");

describe("UI tour polish regressions (Tab key, noop handler, chat spacing, explorer labels & delete button)", () => {
    it("marks the <kbd>Tab</kbd> shortcut key with t-translation='off' so es.po never turns it into 'Pestaña'", () => {
        expect(XML).toContain('<kbd t-translation="off">Tab</kbd>');
        expect(XML).not.toContain("<kbd>Tab</kbd>");
    });

    it("defines noop() on AiSidebar so t-on-mousedown.prevent='this.noop' never throws OwlError", () => {
        expect(JS).toMatch(/\n\s+noop\(\)\s*\{\s*\}/);
    });

    it("targets the real nlux-chatSegments-container class present in bundled nlux-core.js", () => {
        expect(NLUX_CORE).toContain("nlux-chatSegments-container");
        expect(CSS).not.toContain("nlux-comp-chatSegments-container");
        expect(CSS).toContain(
            "#offcanvasAiSidebar .ai-chat-panel.has-record-context #chat-ui-container .nlux-chatSegments-container"
        );
        expect(CSS).toContain(
            "#offcanvasAiSidebar .ai-chat-panel.has-contextual-card #chat-ui-container .nlux-chatSegments-container"
        );
        expect(CSS).toContain("padding-top: 10px;");
    });

    it("places high-specificity Explorer Delete button styling after generic .btn-outline-danger overrides", () => {
        const genericIdx = CSS.lastIndexOf(
            "#offcanvasAiSidebar .o_ai_rec_ex_actions .btn-outline-danger"
        );
        const deleteIdx = CSS.indexOf(
            "#offcanvasAiSidebar .o_ai_rec_ex_actions .btn.o_ai_rec_ex_delete_btn"
        );
        const darkDeleteIdx = CSS.indexOf(
            "#offcanvasAiSidebar.is-dark-theme .o_ai_rec_ex_actions .btn.o_ai_rec_ex_delete_btn"
        );
        expect(genericIdx).toBeGreaterThan(-1);
        expect(deleteIdx).toBeGreaterThan(genericIdx);
        expect(darkDeleteIdx).toBeGreaterThan(genericIdx);
        expect(XML).toContain("o_ai_rec_ex_delete_btn");
    });

    it("formats Explorer module labels from installed options or translated fallbacks", () => {
        const esMap = {
            Contacts: "Contactos",
            Sales: "Ventas",
            Invoicing: "Facturación",
            "Point of Sale": "Punto de venta",
            Website: "Sitio web",
            Settings: "Ajustes",
        };
        const tr = (s) => esMap[s] || s;

        expect(
            formatExplorerModuleLabel(
                "contacts",
                [{ value: "contacts", label: "Contactos (contacts)" }],
                tr
            )
        ).toBe("Contactos");
        expect(formatExplorerModuleLabel("contacts", [], tr)).toBe("Contactos");
        expect(formatExplorerModuleLabel("sale_management", [], tr)).toBe("Ventas");
        expect(formatExplorerModuleLabel("pos", [], tr)).toBe("Punto de venta");
        expect(formatExplorerModuleLabel("website", [], tr)).toBe("Sitio web");
        expect(formatExplorerModuleLabel("base", [], tr)).toBe("Ajustes");
        expect(formatExplorerModuleLabel("crm", [], tr)).toBe("CRM");
        expect(formatExplorerModuleLabel("custom_addon", [], tr)).toBe("custom_addon");
        expect(formatExplorerModuleLabel("", [], tr)).toBe("");

        expect(XML).toContain("this.formatExplorerModuleLabel(mod)");
        expect(XML).toContain('t-att-title="mod"');
        expect(XML).toContain("this.formatExplorerModuleLabel(ex.module)");
        expect(ES_PO).toContain('msgid "Contacts"');
        expect(ES_PO).toContain('msgstr "Contactos"');
    });

    it("matches both technical and formatted/translated module names in Explorer search", () => {
        const items = [
            { id: "1", title: "Create partner", module: "contacts", status: "published", scope: "tenant" },
            { id: "2", title: "Create quote", module: "sale", status: "published", scope: "tenant" },
        ];
        const esTr = (s) => ({ Contacts: "Contactos", Sales: "Ventas" }[s] || s);
        const fmt = (mod) => formatExplorerModuleLabel(mod, [], esTr);

        const byTranslated = filterExercisesForExplorer(items, {
            query: "contactos",
            formatModuleLabel: fmt,
        });
        expect(byTranslated.map((i) => i.id)).toEqual(["1"]);

        const byRaw = filterExercisesForExplorer(items, {
            query: "sale",
            formatModuleLabel: fmt,
        });
        expect(byRaw.map((i) => i.id)).toEqual(["2"]);
    });
});
