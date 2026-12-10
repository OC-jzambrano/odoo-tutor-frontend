import { describe, it, expect } from "vitest";
import {
  DEFAULT_HINT_BADGE_AUTO_HIDE_MS,
  OPEN_TUTOR_HINT_EVENT,
  cleanHintPreviewText,
  extractTutorHintPayload,
  resolveHintBadgeAutoHideMs,
  resolveHintCardPlacement,
} from "../../../odoo_mentor/static/src/core/hint_hover.js";

describe("hint_hover helpers", () => {
  it("exports a stable custom event name", () => {
    expect(OPEN_TUTOR_HINT_EVENT).toBe("ai:open_tutor_hint");
  });

  it("cleans markdown emphasis, backticks, and extra whitespace from hint text", () => {
    expect(
      cleanHintPreviewText("  Click **Confirm**\n\nnear `Customer`   bar  "),
    ).toBe("Click Confirm near Customer bar");
  });

  it("extracts text, timestamp, and target from tutor_hint messages", () => {
    const payload = extractTutorHintPayload({
      type: "tutor_hint",
      message: "Look at the **Confirm** button.",
      timestamp: "2026-12-03T16:00:00Z",
      target: { selector: 'button[name="action_confirm"]' },
    });

    expect(payload).toEqual({
      text: "Look at the Confirm button.",
      timestamp: "2026-12-03T16:00:00Z",
      target: { selector: 'button[name="action_confirm"]' },
    });
  });

  it("falls back across response/content/text and target_hint fields", () => {
    const payload = extractTutorHintPayload({
      response: "Try the top-left toolbar.",
      created_at: 1733241600,
      target_hint: { field: "partner_id" },
    });

    expect(payload).toEqual({
      text: "Try the top-left toolbar.",
      timestamp: 1733241600,
      target: { field: "partner_id" },
    });
  });

  it("returns null for invalid payloads", () => {
    expect(extractTutorHintPayload(null)).toBeNull();
    expect(extractTutorHintPayload("hint")).toBeNull();
  });

  it("returns shift-left when docked near the right viewport edge", () => {
    expect(
      resolveHintCardPlacement({
        dragX: 1164,
        launcherWidth: 96,
        viewportWidth: 1280,
      }),
    ).toBe("shift-left");
  });

  it("returns right when there is enough room to the right of the launcher", () => {
    expect(
      resolveHintCardPlacement({
        dragX: 500,
        launcherWidth: 96,
        viewportWidth: 1280,
      }),
    ).toBe("right");
  });

  it("resolves hint badge auto-hide duration with a 30s fallback", () => {
    expect(DEFAULT_HINT_BADGE_AUTO_HIDE_MS).toBe(30000);
    expect(resolveHintBadgeAutoHideMs(45000)).toBe(45000);
    expect(resolveHintBadgeAutoHideMs(0)).toBe(30000);
    expect(resolveHintBadgeAutoHideMs(-500)).toBe(30000);
    expect(resolveHintBadgeAutoHideMs("invalid")).toBe(30000);
    expect(resolveHintBadgeAutoHideMs(undefined)).toBe(30000);
  });
});
