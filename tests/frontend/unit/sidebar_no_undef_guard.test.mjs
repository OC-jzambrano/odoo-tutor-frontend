import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Linter } from "eslint";
import { describe, expect, it } from "vitest";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SIDEBAR_PATH = path.resolve(
    __dirname,
    "../../../odoo_mentor/static/src/webclient/sidebar/ai_sidebar.js"
);

const BROWSER_AND_ODOO_GLOBALS = {
    // Browser / Web APIs
    AbortController: "readonly",
    Blob: "readonly",
    CSS: "readonly",
    CustomEvent: "readonly",
    DOMParser: "readonly",
    Element: "readonly",
    Event: "readonly",
    File: "readonly",
    FileReader: "readonly",
    FormData: "readonly",
    HTMLElement: "readonly",
    HTMLInputElement: "readonly",
    HTMLSelectElement: "readonly",
    HTMLTextAreaElement: "readonly",
    Headers: "readonly",
    Image: "readonly",
    KeyboardEvent: "readonly",
    MouseEvent: "readonly",
    MutationObserver: "readonly",
    Node: "readonly",
    NodeFilter: "readonly",
    PointerEvent: "readonly",
    Request: "readonly",
    ResizeObserver: "readonly",
    Response: "readonly",
    SVGElement: "readonly",
    TextDecoder: "readonly",
    TextEncoder: "readonly",
    URL: "readonly",
    URLSearchParams: "readonly",
    WebSocket: "readonly",
    WritableStream: "readonly",
    atob: "readonly",
    btoa: "readonly",
    cancelAnimationFrame: "readonly",
    clearInterval: "readonly",
    clearTimeout: "readonly",
    console: "readonly",
    crypto: "readonly",
    document: "readonly",
    fetch: "readonly",
    getComputedStyle: "readonly",
    history: "readonly",
    localStorage: "readonly",
    location: "readonly",
    matchMedia: "readonly",
    navigator: "readonly",
    performance: "readonly",
    queueMicrotask: "readonly",
    requestAnimationFrame: "readonly",
    self: "readonly",
    sessionStorage: "readonly",
    setInterval: "readonly",
    setTimeout: "readonly",
    structuredClone: "readonly",
    window: "readonly",
    // Odoo / Owl globals
    $: "readonly",
    _: "readonly",
    bootstrap: "readonly",
    fuzzy: "readonly",
    jQuery: "readonly",
    luxon: "readonly",
    moment: "readonly",
    nlux: "readonly",
    odoo: "readonly",
    openerp: "readonly",
    owl: "readonly",
};

describe("ai_sidebar.js static no-undef & review/delete regression guard", () => {
    const source = fs.readFileSync(SIDEBAR_PATH, "utf-8");

    it("has zero undeclared identifier (no-undef) errors even ignoring eslint-disable", () => {
        const linter = new Linter({ configType: "flat" });
        const messages = linter.verify(source, [
            {
                linterOptions: { noInlineConfig: true },
                languageOptions: {
                    ecmaVersion: 2024,
                    sourceType: "module",
                    globals: BROWSER_AND_ODOO_GLOBALS,
                },
                rules: {
                    "no-undef": "error",
                },
            },
        ]);

        const undefErrors = messages.filter((m) => m.ruleId === "no-undef");
        expect(undefErrors).toEqual([]);
    });

    it("never emits exercise_recording_saved inside Review or Delete methods", () => {
        const guardedMethods = [
            "async onExplorerConfirmDelete(",
            "async loadReviewQueue(",
            "async inspectReviewDraft(",
            "async submitReviewDecision(",
            "async retryReviewPublish(",
        ];

        for (const signature of guardedMethods) {
            const start = source.indexOf(signature);
            expect(start, `Missing method ${signature}`).toBeGreaterThan(-1);
            const nextMethodMatch = source.slice(start + signature.length).search(/\n    (?:async )?[a-zA-Z_][a-zA-Z0-9_]*\(/);
            const body =
                nextMethodMatch > -1
                    ? source.slice(start, start + signature.length + nextMethodMatch)
                    : source.slice(start);
            expect(body, `${signature} must not emit exercise_recording_saved`).not.toContain(
                "exercise_recording_saved"
            );
            expect(body, `${signature} must not call markFeatureQuestCompleted("record")`).not.toContain(
                'markFeatureQuestCompleted("record")'
            );
        }
    });
});
