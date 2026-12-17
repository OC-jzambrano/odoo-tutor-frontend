import { describe, expect, it, vi } from "vitest";

import {
    applyOptionalFlagsToDraftSteps,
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
                    {
                        step_number: 2,
                        instruction: "Select a Customer.",
                        hints: ["Pick any partner."],
                        is_optional: true,
                    },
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
                { index: 1, instruction: "Click New.", hints: ["Top left button."], is_optional: false },
                { index: 2, instruction: "Select a Customer.", hints: ["Pick any partner."], is_optional: true },
            ],
        });
    });

    it("copies is_optional onto captured draft steps and recomputes optional_group runs", () => {
        const captured = [
            { id: "s1", instruction: "Open Sales", is_optional: false, optional_group: null },
            { id: "s2", instruction: "Set Payment Terms", is_optional: false, optional_group: null },
            { id: "s3", instruction: "Set Expiration", is_optional: false, optional_group: null },
            { id: "s4", instruction: "Confirm", is_optional: false, optional_group: null },
            { id: "s5", instruction: "Log Note", is_optional: true, optional_group: null },
        ];

        const updated = applyOptionalFlagsToDraftSteps(captured, new Set(["s2", "s3"]));

        expect(updated.map((s) => ({ id: s.id, is_optional: s.is_optional, optional_group: s.optional_group }))).toEqual([
            { id: "s1", is_optional: false, optional_group: null },
            { id: "s2", is_optional: true, optional_group: "opt_group_1" },
            { id: "s3", is_optional: true, optional_group: "opt_group_1" },
            { id: "s4", is_optional: false, optional_group: null },
            { id: "s5", is_optional: true, optional_group: null },
        ]);
        // Non-mutating
        expect(captured[1].is_optional).toBe(false);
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
