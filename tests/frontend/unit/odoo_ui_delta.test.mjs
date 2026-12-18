import { describe, expect, it, vi } from "vitest";

import {
    computeXmlUiDelta,
    extractXmlUiTokens,
    fetchModuleUiDeltaFromGitHub,
    formatUiDeltaContext,
    normalizeBranchVersion,
} from "../../../scripts/lib/odoo_ui_delta.mjs";

describe("odoo_ui_delta", () => {
    it("normalizes Odoo version strings to branch names", () => {
        expect(normalizeBranchVersion("19")).toBe("19.0");
        expect(normalizeBranchVersion("20.0+e")).toBe("20.0");
        expect(normalizeBranchVersion("")).toBe("");
    });

    it("extracts UI tokens from XML views while ignoring comments", () => {
        const xml = `
            <form>
                <!-- <button name="ignored_btn" string="Ignored"/> -->
                <button name="action_convert" string="Convert to Opportunity"/>
                <page name="stock" string="Logistics">
                    <field name="store_by"/>
                </page>
            </form>
        `;
        const tokens = extractXmlUiTokens(xml);
        expect(tokens).toEqual([
            { tag: "button", id: "", name: "action_convert", string: "Convert to Opportunity" },
            { tag: "page", id: "", name: "stock", string: "Logistics" },
            { tag: "field", id: "", name: "store_by", string: "" },
        ]);
    });

    it("detects renamed buttons, added/removed tabs, menus, and fields", () => {
        const src = {
            "crm_lead_views.xml": `
                <form>
                    <button name="%(crm.action_crm_lead2opportunity_partner)d" string="Convert to Opportunity"/>
                    <page name="old_tab" string="Old Tab"/>
                    <field name="sale_delay"/>
                </form>
            `,
        };
        const dst = {
            "crm_lead_views.xml": `
                <form>
                    <button name="action_convert_to_opportunity" string="Convert to Opportunity"/>
                    <page name="stock" string="Logistics"/>
                    <field name="store_by"/>
                </form>
            `,
        };

        const delta = computeXmlUiDelta(src, dst);
        expect(delta.changed_buttons).toEqual([
            {
                label: "Convert to Opportunity",
                from_name: "%(crm.action_crm_lead2opportunity_partner)d",
                to_name: "action_convert_to_opportunity",
            },
        ]);
        expect(delta.added_pages).toEqual(["Logistics (stock)"]);
        expect(delta.removed_pages).toEqual(["Old Tab (old_tab)"]);
        expect(delta.added_fields).toEqual(["store_by"]);
        expect(delta.removed_fields).toEqual(["sale_delay"]);

        const text = formatUiDeltaContext(delta, {
            moduleName: "crm",
            sourceVersion: "19.0",
            targetVersion: "20.0",
            maxChars: 1200,
        });
        expect(text).toContain("Odoo 19.0 -> 20.0 XML UI Delta (crm):");
        expect(text).toContain("Convert to Opportunity");
        expect(text).toContain("Logistics (stock)");
    });

    it("fetches XML views from GitHub and skips when source == target", async () => {
        const skipped = await fetchModuleUiDeltaFromGitHub({
            moduleName: "stock",
            sourceVersion: "20",
            targetVersion: "20.0",
        });
        expect(skipped.ok).toBe(false);
        expect(skipped.skipped).toBe(true);

        const mockFetch = vi.fn(async (url) => {
            if (url.includes("ref=19.0")) {
                return {
                    ok: true,
                    json: async () => [{ type: "file", name: "product.xml", download_url: "https://raw.example/19/product.xml" }],
                };
            }
            if (url.includes("ref=20.0")) {
                return {
                    ok: true,
                    json: async () => [{ type: "file", name: "product.xml", download_url: "https://raw.example/20/product.xml" }],
                };
            }
            if (url.includes("/19/product.xml")) {
                return { ok: true, text: async () => '<form><field name="sale_delay"/></form>' };
            }
            return { ok: true, text: async () => '<form><page name="stock" string="Logistics"/></form>' };
        });

        const res = await fetchModuleUiDeltaFromGitHub({
            moduleName: "inventory",
            sourceVersion: "19",
            targetVersion: "20.0",
            fetchImpl: mockFetch,
        });
        expect(res.ok).toBe(true);
        expect(res.addon).toBe("stock");
        expect(res.formattedContext).toContain("Logistics (stock)");
        expect(res.formattedContext).toContain("sale_delay");
    });
});
