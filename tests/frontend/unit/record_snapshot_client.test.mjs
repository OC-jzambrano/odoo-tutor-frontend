import { describe, expect, it } from "vitest";

import {
    createRecordSnapshotFetcher,
    extractOpenRecordRef,
    isAdhocRecordModelAllowed,
} from "../../../odoo_mentor/static/src/core/record_snapshot_client.js";

describe("record_snapshot_client", () => {
    it("extracts open form record, prefers live URL on pager navigation, ignores /new and list views", () => {
        expect(isAdhocRecordModelAllowed("sale.order")).toBe(true);
        expect(isAdhocRecordModelAllowed("res.users")).toBe(false);

        expect(
            extractOpenRecordRef({ model: "sale.order", resId: 14, viewType: "form" }, "")
        ).toEqual({ model: "sale.order", resId: 14 });

        // Live URL overrides stale ctx.resId (Form pager 14 -> 15)
        expect(
            extractOpenRecordRef(
                { model: "sale.order", resId: 14, viewType: "form" },
                "https://demo/odoo/sales/15"
            )
        ).toEqual({ model: "sale.order", resId: 15 });

        // Unsaved /new form returns null even if ctx.resId is stale
        expect(
            extractOpenRecordRef(
                { model: "purchase.order", resId: 14, viewType: "form" },
                "https://demo/odoo/purchase/new"
            )
        ).toBeNull();

        // List views (context or hash) never trigger open-record snapshot
        expect(
            extractOpenRecordRef({ model: "sale.order", resId: 14, viewType: "list" }, "")
        ).toBeNull();
        expect(
            extractOpenRecordRef({}, "https://demo/web#id=42&model=sale.order&view_type=list")
        ).toBeNull();

        // Denied model blocked
        expect(
            extractOpenRecordRef({ model: "res.users", resId: 2, viewType: "form" }, "")
        ).toBeNull();
    });

    it("caches by company scope, supports timeout fail-open, server-disabled callback, and clear()", async () => {
        let nowMs = 1000;
        let calls = 0;
        let scope = "1";
        let serverDisabled = false;
        const fetcher = createRecordSnapshotFetcher({
            ttlMs: 5000,
            timeoutMs: 50,
            now: () => nowMs,
            getScopeKey: () => scope,
            onServerDisabled: () => {
                serverDisabled = true;
            },
            rpcFn: async (route, params) => {
                calls += 1;
                if (params.res_id === 999) {
                    throw new Error("network error");
                }
                if (params.res_id === 888) {
                    return new Promise(() => {}); // hangs -> timeout fail-open
                }
                if (params.res_id === 777) {
                    return { ok: false, reason: "disabled" };
                }
                return { ok: true, model: params.model, res_id: params.res_id, display_name: "S00014" };
            },
        });

        const s1 = await fetcher.fetch("sale.order", 14);
        const s2 = await fetcher.fetch("sale.order", 14);
        expect(s1.display_name).toBe("S00014");
        expect(s2).toEqual(s1);
        expect(calls).toBe(1);

        // Switching company scope invalidates cache immediately
        scope = "2";
        await fetcher.fetch("sale.order", 14);
        expect(calls).toBe(2);

        // clear() invalidates cache
        fetcher.clear();
        await fetcher.fetch("sale.order", 14);
        expect(calls).toBe(3);

        // Timeout, error, and disabled fail open cleanly
        expect(await fetcher.fetch("sale.order", 888)).toBeNull();
        expect(await fetcher.fetch("sale.order", 999)).toBeNull();
        expect(await fetcher.fetch("sale.order", 777)).toBeNull();
        expect(serverDisabled).toBe(true);
    });
});
