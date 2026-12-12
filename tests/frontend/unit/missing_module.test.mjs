import { describe, expect, it, vi } from "vitest";
import {
    ODOO_APPS_ACTION,
    buildOpenAppsActionOptions,
    extractMissingModule,
    humanizeModuleName,
    normalizeTechnicalModuleName,
    openAppsForModule,
} from "../../../odoo_mentor/static/src/core/missing_module.js";

describe("missing_module helper", () => {
    it("normalizes valid technical module names and rejects unsafe values", () => {
        expect(normalizeTechnicalModuleName(" Sale_Management ")).toBe("sale_management");
        expect(normalizeTechnicalModuleName("crm")).toBe("crm");
        expect(normalizeTechnicalModuleName("123invalid")).toBe("");
        expect(normalizeTechnicalModuleName("sale; DROP TABLE")).toBe("");
        expect(normalizeTechnicalModuleName("")).toBe("");
    });

    it("humanizes technical module names with acronym handling", () => {
        expect(humanizeModuleName("sale_management")).toBe("Sale Management");
        expect(humanizeModuleName("crm")).toBe("CRM");
        expect(humanizeModuleName("point_of_sale")).toBe("Point Of Sale");
        expect(humanizeModuleName("hr_holidays")).toBe("HR Holidays");
    });

    it("extracts missing_module from string payloads", () => {
        expect(extractMissingModule({ missing_module: "sale_management" })).toEqual({
            technicalName: "sale_management",
            displayName: "Sale Management",
            actionLabel: null,
        });
    });

    it("extracts missing_module from nested structured payloads", () => {
        expect(
            extractMissingModule({
                raw: {
                    missing_module: {
                        technical_name: "stock",
                        display_name: "Inventory",
                        action_label: "Open Apps",
                    },
                },
            })
        ).toEqual({
            technicalName: "stock",
            displayName: "Inventory",
            actionLabel: "Open Apps",
        });

        expect(
            extractMissingModule({
                result: {
                    missing_module: {
                        module: "crm",
                        name: "CRM",
                    },
                },
            })
        ).toEqual({
            technicalName: "crm",
            displayName: "CRM",
            actionLabel: null,
        });
    });

    it("returns null when missing_module is absent or invalid", () => {
        expect(extractMissingModule(null)).toBeNull();
        expect(extractMissingModule({})).toBeNull();
        expect(extractMissingModule({ missing_module: "" })).toBeNull();
        expect(extractMissingModule({ missing_module: [] })).toBeNull();
        expect(extractMissingModule({ missing_module: { technical_name: "!!!" } })).toBeNull();
    });

    it("builds Open Apps action options filtered by technical module name", () => {
        expect(buildOpenAppsActionOptions({ technicalName: "sale_management" })).toEqual({
            additionalContext: {
                search_default_app: 0,
                search_default_name: "sale_management",
            },
        });
        expect(buildOpenAppsActionOptions("crm")).toEqual({
            additionalContext: {
                search_default_app: 0,
                search_default_name: "crm",
            },
        });
        expect(buildOpenAppsActionOptions(null)).toEqual({});
    });

    it("opens Odoo Apps via actionService.doAction", async () => {
        const doAction = vi.fn().mockResolvedValue(true);
        await openAppsForModule({ doAction }, { technicalName: "purchase", displayName: "Purchase" });

        expect(doAction).toHaveBeenCalledWith(ODOO_APPS_ACTION, {
            additionalContext: {
                search_default_app: 0,
                search_default_name: "purchase",
            },
        });
    });

    it("gracefully resolves false when actionService is unavailable", async () => {
        await expect(openAppsForModule(null, { technicalName: "crm" })).resolves.toBe(false);
    });

    it("falls back to inferring missing module from plain-text EN and ES warnings", () => {
        expect(
            extractMissingModule({
                response:
                    "I have a guided exercise for this, but the Inventory app is not installed in your Odoo database yet. Please install Inventory from Apps, refresh, and ask me again to start it step by step.",
            })
        ).toEqual({
            technicalName: "stock",
            displayName: "Inventory",
            actionLabel: null,
        });

        expect(
            extractMissingModule({
                raw: {
                    response:
                        "Tengo un ejercicio guiado para esto, pero la app de Ventas aún no está instalada en tu base de datos de Odoo. Instálala desde Aplicaciones y recarga.",
                },
            })
        ).toEqual({
            technicalName: "sale_management",
            displayName: "Ventas",
            actionLabel: null,
        });

        expect(
            extractMissingModule({
                response: "You can configure products inside the Inventory menu.",
            })
        ).toBeNull();
    });

    it("falls back to displayName filter when technicalName is unknown", () => {
        expect(
            buildOpenAppsActionOptions({ technicalName: "", displayName: "Custom App" })
        ).toEqual({
            additionalContext: {
                search_default_name: "Custom App",
            },
        });
    });
});
