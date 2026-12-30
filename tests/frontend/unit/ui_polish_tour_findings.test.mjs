import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SIDEBAR_DIR = path.resolve(__dirname, "../../../odoo_mentor/static/src/webclient/sidebar");
const XML = fs.readFileSync(path.join(SIDEBAR_DIR, "ai_sidebar.xml"), "utf-8");
const JS = fs.readFileSync(path.join(SIDEBAR_DIR, "ai_sidebar.js"), "utf-8");
const CSS = fs.readFileSync(path.join(SIDEBAR_DIR, "ai_sidebar.css"), "utf-8");

describe("UI tour polish regressions (Tab key, noop handler, chat spacing, explorer labels & delete button)", () => {
    it("marks the <kbd>Tab</kbd> shortcut key with t-translation='off' so es.po never turns it into 'Pestaña'", () => {
        expect(XML).toContain('<kbd t-translation="off">Tab</kbd>');
        expect(XML).not.toContain("<kbd>Tab</kbd>");
    });

    it("defines noop() on AiSidebar so t-on-mousedown.prevent='this.noop' never throws OwlError", () => {
        expect(JS).toMatch(/\n\s+noop\(\)\s*\{\s*\}/);
    });

    it("adds top breathing room to chat segments when contextual card or record bar is active", () => {
        expect(CSS).toContain(
            "#offcanvasAiSidebar .ai-chat-panel.has-record-context #chat-ui-container .nlux-comp-chatSegments-container"
        );
        expect(CSS).toContain("padding-top: 10px;");
    });

    it("formats Explorer module pills and card chips with human-readable labels and styles Delete button", () => {
        expect(XML).toContain("this.formatExplorerModuleLabel(mod)");
        expect(XML).toContain("this.formatExplorerModuleLabel(ex.module)");
        expect(XML).toContain("o_ai_rec_ex_delete_btn");
        expect(JS).toContain("formatExplorerModuleLabel(mod)");
        expect(CSS).toContain("#offcanvasAiSidebar .o_ai_rec_ex_delete_btn");
    });
});
