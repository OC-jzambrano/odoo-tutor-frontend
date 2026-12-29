import { describe, expect, it } from "vitest";

import {
    createRecordSnapshotFetcher,
    extractOpenRecordRef,
    isAdhocRecordModelAllowed,
} from "../../../odoo_mentor/static/src/core/record_snapshot_client.js";

describe("record_snapshot_client", () => {
    it("extracts open form record from context or Odoo 19/20 URLs and filters by allowlist", () => {
        expect(isAdhocRecordModelAllowed("sale.order")).toBe(true);
        expect(isAdhocRecordModelAllowed("res.users")).toBe(false);

        expect(
            extractOpenRecordRef({ model: "sale.order", resId: 14, viewType: "form" }, "")
        ).toEqual({ model: "sale.order", resId: 14 });

        // List views never trigger open-record snapshot
        expect(
            extractOpenRecordRef({ model: "sale.order", resId: 14, viewType: "list" }, "")
        ).toBeNull();

        // Clean Odoo 19/20 URL fallback
        expect(
            extractOpenRecordRef({ model: "purchase.order", viewType: "form" }, "https://demo/odoo/purchase/42")
        ).toEqual({ model: "purchase.order", resId: 42 });

        // Denied model blocked
        expect(
            extractOpenRecordRef({ model: "res.users", resId: 2, viewType: "form" }, "")
        ).toBeNull();
    });

    it("caches successful snapshots for TTL and fails open on errors", async () => {
        let nowMs = 1000;
        let calls = 0;
        const fetcher = createRecordSnapshotFetcher({
            ttlMs: 5000,
            now: () => nowMs,
            rpcFn: async (route, params) => {
                calls += 1;
                if (params.res_id === 999) {
                    throw new Error("network error");
                }
                return { ok: true, model: params.model, res_id: params.res_id, display_name: "S00014" };
            },
        });

        const s1 = await fetcher.fetch("sale.order", 14);
        const s2 = await fetcher.fetch("sale.order", 14);
        expect(s1.display_name).toBe("S00014");
        expect(s2).toEqual(s1);
        expect(calls).toBe(1);

        nowMs += 6000;
        await fetcher.fetch("sale.order", 14);
        expect(calls).toBe(2);

        // Fails open silently on network error or disallowed model
        expect(await fetcher.fetch("sale.order", 999)).toBeNull();
        expect(await fetcher.fetch("res.users", 2)).toBeNull();
    });
});
