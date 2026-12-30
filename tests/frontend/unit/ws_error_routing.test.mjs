import { describe, expect, it } from "vitest";

import {
    buildChatWsError,
    resolveChatErrorTarget,
} from "../../../odoo_mentor/static/src/core/ws_error_routing.js";

describe("ws_error_routing helpers", () => {
    it("matches pendingChats strictly by request_id when present and ignores stale event request_ids", () => {
        const pending = [{ requestId: "chat-1" }, { requestId: "chat-2" }];
        expect(resolveChatErrorTarget({ type: "error", request_id: "chat-2", message: "Oops" }, pending)).toBe(1);
        expect(resolveChatErrorTarget({ type: "error", request_id: "event-stale-99", message: "Late ack" }, pending)).toBeNull();
        expect(resolveChatErrorTarget({ type: "chat_response", request_id: "chat-1" }, pending)).toBeNull();
    });

    it("routes known chat/BYOK error codes without request_id to the head pending chat", () => {
        const pending = [{ requestId: "chat-1" }];
        expect(
            resolveChatErrorTarget({ type: "error", code: "TRIAL_QUOTA_EXHAUSTED" }, pending)
        ).toBe(0);
        expect(
            resolveChatErrorTarget(
                { type: "error", code: "UPSTREAM_UNAVAILABLE", message: "Provider busy" },
                pending
            )
        ).toBe(0);
    });

    it("ignores background UI/feedback/protocol errors without request_id", () => {
        const pending = [{ requestId: "chat-1" }];
        expect(
            resolveChatErrorTarget({ type: "error", message: "Failed to process UI event" }, pending)
        ).toBeNull();
        expect(
            resolveChatErrorTarget({ type: "error", message: "Failed to save feedback" }, pending)
        ).toBeNull();
        expect(
            resolveChatErrorTarget({ type: "error", message: "Invalid JSON format" }, pending)
        ).toBeNull();
        expect(
            resolveChatErrorTarget(
                { type: "error", interaction_id: "int-1", message: "Modification failed" },
                pending
            )
        ).toBeNull();
    });

    it("builds sanitized errors without leaking raw data.error internals", () => {
        const quotaErr = buildChatWsError(
            { type: "error", code: "TRIAL_QUOTA_EXHAUSTED", message: "Raw" },
            { quotaMessage: "Quota exhausted" }
        );
        expect(quotaErr.message).toBe("Quota exhausted");
        expect(quotaErr.code).toBe("TRIAL_QUOTA_EXHAUSTED");

        const internalErr = buildChatWsError(
            { type: "error", code: "INTERNAL_ERROR", error: "Traceback: secret stack" },
            { quotaMessage: "Quota", fallbackMessage: "Error inesperado del servidor" }
        );
        expect(internalErr.message).toBe("Error inesperado del servidor");
        expect(internalErr.code).toBe("INTERNAL_ERROR");

        const cleanErr = buildChatWsError(
            { type: "error", code: "RATE_LIMITED", message: "Please retry in a moment." },
            { quotaMessage: "Quota" }
        );
        expect(cleanErr.message).toBe("Please retry in a moment.");
        expect(cleanErr.code).toBe("RATE_LIMITED");
    });
});
