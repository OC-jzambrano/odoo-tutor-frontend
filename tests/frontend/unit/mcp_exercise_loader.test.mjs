import { describe, expect, it, vi } from "vitest";

import {
    fetchExerciseViaMcp,
    normalizeMcpExerciseDoc,
    resolveModuleAppMeta,
} from "../../../scripts/lib/mcp_exercise_loader.mjs";

describe("mcp_exercise_loader", () => {
    it("maps module aliases to canonical Odoo app metadata", () => {
        expect(resolveModuleAppMeta("inventory")).toEqual({
            required_module: "stock",
            app_menu_xmlid: "stock.menu_stock_root",
            app_name: "Inventory",
        });
        expect(resolveModuleAppMeta("sales")).toEqual({
            required_module: "sale_management",
            app_menu_xmlid: "sale.sale_menu_root",
            app_name: "Sales",
        });
    });

    it("normalizes an MCP exercise document into the recorder runner spec", () => {
        const spec = normalizeMcpExerciseDoc(
            {
                exercise_id: "ex-sales-create-quotation",
                module: "sales",
                goal: "Create a sales quotation",
                steps: [
                    { step_number: 1, instruction: "Click New.", hint: "Top left button." },
                    { step_number: 2, instruction: "Select a Customer.", hints: ["Pick any partner."] },
                ],
            },
            { sourceOdooVersion: "19" }
        );

        expect(spec).toEqual({
            exercise_id: "ex-sales-create-quotation",
            source_odoo_version: "19",
            required_module: "sale_management",
            app_menu_xmlid: "sale.sale_menu_root",
            app_name: "Sales",
            goal: "Create a sales quotation",
            steps: [
                { index: 1, instruction: "Click New.", hints: ["Top left button."] },
                { index: 2, instruction: "Select a Customer.", hints: ["Pick any partner."] },
            ],
        });
    });

    it("fetches an exercise via JSON-RPC 2.0 POST /mcp", async () => {
        const mockFetch = vi.fn().mockResolvedValue({
            ok: true,
            json: async () => ({
                jsonrpc: "2.0",
                id: "get-exercise-ex-purchase-rfq",
                result: {
                    isError: false,
                    structuredContent: {
                        found: true,
                        exercise: {
                            exercise_id: "ex-purchase-rfq",
                            module: "purchase",
                            odoo_version: "20",
                            goal: "Create a Request for Quotation",
                            steps: [{ index: 1, instruction: "Click New." }],
                        },
                    },
                },
            }),
        });

        const spec = await fetchExerciseViaMcp({
            backendUrl: "https://tutor-backend.example.com/",
            backendApiKey: "secret-key",
            exerciseId: "ex-purchase-rfq",
            sourceOdooVersion: "20",
            fetchImpl: mockFetch,
        });

        expect(mockFetch).toHaveBeenCalledTimes(1);
        const [url, init] = mockFetch.mock.calls[0];
        expect(url).toBe("https://tutor-backend.example.com/mcp");
        expect(init.headers["x-api-key"]).toBe("secret-key");
        expect(JSON.parse(init.body)).toMatchObject({
            jsonrpc: "2.0",
            method: "tools/call",
            params: {
                name: "get_exercise",
                arguments: {
                    exercise_id: "ex-purchase-rfq",
                    lang: "en",
                    odoo_version: "20",
                },
            },
        });
        expect(spec.required_module).toBe("purchase");
        expect(spec.app_menu_xmlid).toBe("purchase.menu_purchase_root");
        expect(spec.source_odoo_version).toBe("20");
    });

    it("throws a descriptive error when MCP reports exercise not found", async () => {
        const mockFetch = vi.fn().mockResolvedValue({
            ok: true,
            json: async () => ({
                jsonrpc: "2.0",
                id: "1",
                result: {
                    isError: true,
                    structuredContent: { found: false },
                },
            }),
        });

        await expect(
            fetchExerciseViaMcp({
                backendUrl: "https://tutor-backend.example.com",
                backendApiKey: "secret-key",
                exerciseId: "ex-missing",
                sourceOdooVersion: "19",
                fetchImpl: mockFetch,
            })
        ).rejects.toThrow("not found via MCP");
    });
});
