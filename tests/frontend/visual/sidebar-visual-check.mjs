import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import { renderInlineMarkdownHtml } from "../../../odoo_mentor/static/src/core/format_markdown.js";
import { buildRecorderModuleOptions } from "../../../odoo_mentor/static/src/core/recording_draft.js";
import { ONBOARDING_TOPIC_META } from "../../../odoo_mentor/static/src/core/onboarding_panel.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "../../..");
const OUT_DIR = path.join(ROOT, "test-results", "visual");

const novaCss = fs.readFileSync(
  path.join(ROOT, "odoo_mentor/static/lib/nlux/theme/nova.css"),
  "utf8",
);
const sidebarCss = fs.readFileSync(
  path.join(ROOT, "odoo_mentor/static/src/webclient/sidebar/ai_sidebar.css"),
  "utf8",
);
const onboardingCss = fs.readFileSync(
  path.join(ROOT, "odoo_mentor/static/src/webclient/sidebar/ai_onboarding.css"),
  "utf8",
);
const togglerCss = fs.readFileSync(
  path.join(ROOT, "odoo_mentor/static/src/core/ai_sidebar_toggler/ai_sidebar_toggler.css"),
  "utf8",
);
const spotlightCss = fs.readFileSync(
  path.join(ROOT, "odoo_mentor/static/src/core/target_hint_overlay.css"),
  "utf8",
);
const avatarBase64 = fs
  .readFileSync(path.join(ROOT, "odoo_mentor/static/images/iabotv2.png"))
  .toString("base64");
const avatarDataUrl = `data:image/png;base64,${avatarBase64}`;

function buildFixtureHtml({ theme = "light", sidebarWidth = "600px" } = {}) {
  const isDark = theme === "dark";
  const themeClass = isDark ? "is-dark-theme" : "is-light-theme";
  const scheme = isDark ? "dark" : "light";

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<style>
  *, *::before, *::after { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    width: 100%;
    height: 100%;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
    background: ${isDark ? "#0b101b" : "#f1f5f9"};
  }
  body {
    font-size: 0.875rem;
  }
  .d-flex { display: flex !important; }
  .flex-column { flex-direction: column !important; }
  .flex-grow-1 { flex-grow: 1; }
  .h-100 { height: 100%; }
  .position-relative { position: relative; }
  .offcanvas {
    position: fixed;
    top: 0;
    right: 0;
    bottom: 0;
    z-index: 1050;
    visibility: visible;
    transform: none;
  }
  .btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    border: 1px solid transparent;
    background: transparent;
    cursor: pointer;
    font: inherit;
  }
  ${novaCss}
  ${sidebarCss}
</style>
</head>
<body>
  <div
    class="offcanvas offcanvas-end d-flex flex-column show ${themeClass}"
    id="offcanvasAiSidebar"
    style="width: ${sidebarWidth};"
  >
    <div class="offcanvas-header ai-sidebar-header">
      <div class="ai-sidebar-header-main">
        <div class="ai-sidebar-brand">
          <span class="ai-sidebar-brand-mark">💬</span>
          <div class="ai-sidebar-brand-copy">
            <h5 class="offcanvas-title" style="margin:0;">Odoo Tutor</h5>
            <div class="ai-sidebar-subtitle">Settings</div>
          </div>
        </div>
      </div>
      <div class="ai-sidebar-header-actions">
        <a class="ai-sidebar-upgrade" href="https://odoo-tutor.odoo.com/pricing" target="_blank" rel="noopener noreferrer">Upgrade</a>
        <button type="button" class="btn ai-sidebar-recorder-toggle">Record an exercise</button>
        <button type="button" class="btn ai-sidebar-reset" aria-label="Reset">↻</button>
      </div>
    </div>

    <div class="offcanvas-body ai-sidebar-body flex-grow-1 d-flex flex-column">
      <div class="ai-sidebar-content flex-grow-1 d-flex flex-column h-100">
        <div class="ai-chat-panel flex-grow-1 d-flex flex-column h-100 position-relative">
          <div id="chat-ui-container" class="h-100">
            <div class="nlux-AiChat-root nlux-theme-nova" data-color-scheme="${scheme}">
              <div class="nlux-chatRoom-container">
                <div class="nlux-conversation-container">
                  <div class="nlux-chatSegments-container">
                    <div class="nlux-chatSegment">
                      <div class="nlux-comp-chatItem nlux-comp-chatItem--received nlux-comp-chatItem--bubblesLayout">
                        <div class="nlux-comp-chatItem-participantInfo">
                          <div class="nlux-comp-avatar">
                            <div class="nlux-comp-avatarContainer">
                              <div class="nlux-comp-avatarPicture" style="background-image: url('${avatarDataUrl}')"></div>
                            </div>
                          </div>
                        </div>
                        <div class="nlux-comp-message">
                          <div class="nlux-markdown-container"><p>Welcome back. Do you want to practice creating a sales quotation?</p><div class="ai-exercise-actions"><div class="ai-exercise-actions-buttons"><button type="button" class="ai-exercise-choice ai-exercise-choice-yes">Yes</button><button type="button" class="ai-exercise-choice ai-exercise-choice-cancel">Not now</button></div></div></div>
                        </div>
                      </div>

                      <div class="nlux-comp-chatItem nlux-comp-chatItem--sent nlux-comp-chatItem--bubblesLayout">
                        <div class="nlux-comp-message">
                          <div class="nlux-markdown-container"><p>What is this max for?</p></div>
                        </div>
                      </div>

                      <div class="nlux-comp-chatItem nlux-comp-chatItem--received nlux-comp-chatItem--bubblesLayout" data-testid="markdown-item">
                        <div class="nlux-comp-chatItem-participantInfo">
                          <div class="nlux-comp-avatar">
                            <div class="nlux-comp-avatarContainer">
                              <div class="nlux-comp-avatarPicture" style="background-image: url('${avatarDataUrl}')"></div>
                            </div>
                          </div>
                        </div>
                        <div class="nlux-comp-message">
                          <div class="nlux-markdown-container">${renderInlineMarkdownHtml(
                            "The **Max Quantity** is the target stock level. Odoo suggests replenishing up to **50 units**—subject to the order multiple.",
                          )}</div>
                        </div>
                      </div>

                      <div class="nlux-comp-chatItem nlux-comp-chatItem--received nlux-comp-chatItem--bubblesLayout" data-testid="quota-item">
                        <div class="nlux-comp-chatItem-participantInfo">
                          <div class="nlux-comp-avatar">
                            <div class="nlux-comp-avatarContainer">
                              <div class="nlux-comp-avatarPicture" style="background-image: url('${avatarDataUrl}')"></div>
                            </div>
                          </div>
                        </div>
                        <div class="nlux-comp-message">
                          <div class="nlux-markdown-container"><p>Your trial quota has finished. Get a subscription to continue.</p><div class="ai-quota-actions"><a class="ai-quota-plan-btn" href="https://odoo-tutor.odoo.com/pricing" target="_blank" rel="noopener noreferrer">Get a subscription</a></div></div>
                        </div>
                      </div>

                      <div class="nlux-comp-chatItem nlux-comp-chatItem--received nlux-comp-chatItem--bubblesLayout" data-testid="missing-module-item">
                        <div class="nlux-comp-chatItem-participantInfo">
                          <div class="nlux-comp-avatar">
                            <div class="nlux-comp-avatarContainer">
                              <div class="nlux-comp-avatarPicture" style="background-image: url('${avatarDataUrl}')"></div>
                            </div>
                          </div>
                        </div>
                        <div class="nlux-comp-message">
                          <div class="nlux-markdown-container"><p>This exercise requires the <strong>Sales</strong> app, which is not installed yet. Install it from Apps and refresh the page to continue.</p><div class="ai-missing-module-card" role="region" aria-label="Missing Odoo app" data-missing-module="sale_management"><div class="ai-missing-module-card-header"><span class="ai-missing-module-card-icon" aria-hidden="true"><svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M10 3.2L17.4 16H2.6L10 3.2z"></path><line x1="10" y1="8.2" x2="10" y2="11.8"></line><circle cx="10" cy="14.2" r="0.6" fill="currentColor" stroke="none"></circle></svg></span><div class="ai-missing-module-card-meta"><div class="ai-missing-module-card-title-row"><span class="ai-missing-module-card-title">Sales</span><code class="ai-missing-module-card-code">sale_management</code></div><div class="ai-missing-module-card-hint">App required · Refresh after installing</div></div></div><div class="ai-missing-module-card-actions"><button type="button" class="ai-missing-module-open-btn" aria-label="Open Apps"><svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="2" width="4.5" height="4.5" rx="1"></rect><rect x="9.5" y="2" width="4.5" height="4.5" rx="1"></rect><rect x="2" y="9.5" width="4.5" height="4.5" rx="1"></rect><rect x="9.5" y="9.5" width="4.5" height="4.5" rx="1"></rect></svg><span>Open Apps</span></button></div></div></div>
                        </div>
                      </div>

                      <div class="nlux-comp-chatItem nlux-comp-chatItem--received nlux-comp-chatItem--bubblesLayout ai-creator-reward-item" data-testid="creator-reward-item">
                        <div class="nlux-comp-message">
                          <div class="nlux-markdown-container ai-creator-reward-card" role="region" aria-label="Creator reward"><div class="ai-creator-reward-copy"><span class="ai-creator-reward-text">Record 1 exercise and get</span><strong class="ai-creator-reward-days">+15 free days</strong></div><button type="button" class="ai-creator-reward-btn"><span>Record an exercise</span><span aria-hidden="true"> →</span></button></div>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                <div class="nlux-composer-container">
                  <div class="nlux-comp-composer">
                    <textarea placeholder="How can I help you today?"></textarea>
                    <button type="button" aria-label="Send">➤</button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</body>
</html>`;
}

function buildFeatureQuestHtml({ theme = "light", sidebarWidth = "600px" } = {}) {
  const isDark = theme === "dark";
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" />
<style>
  *, *::before, *::after { box-sizing: border-box; }
  html, body { margin: 0; width: 100%; height: 100%; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Arial, sans-serif; background: ${isDark ? "#0b101b" : "#f1f5f9"}; }
  body { font-size: 0.875rem; }
  .d-flex { display:flex!important; } .flex-column { flex-direction:column!important; } .flex-grow-1 { flex-grow:1; } .h-100 { height:100%; } .position-relative { position:relative; }
  .offcanvas { position:fixed; inset:0 0 0 auto; visibility:visible; transform:none; }
  .nlux-comp-chatItem { display:flex; width:100%; align-items:flex-start; gap:12px; }
  .nlux-comp-chatItem-participantInfo { flex:0 0 34px; }
  .nlux-comp-avatar, .nlux-comp-avatarContainer { width:32px; height:32px; }
  .nlux-comp-avatarPicture { width:100%; height:100%; background-size:cover; background-position:center; border-radius:50%; }
  .nlux-comp-message { flex:0 1 auto; width:auto!important; max-width:min(calc(100% - 56px),520px)!important; min-width:0; }
  .ai-quest-chat-item .nlux-markdown-container { display:inline-flex; flex-direction:column; width:auto!important; max-width:100%!important; padding:14px 16px!important; border:1px solid rgba(148,163,184,.16)!important; border-radius:20px!important; box-shadow:0 10px 24px rgba(15,23,42,.06); }
  .ai-quest-chat-item > .nlux-comp-message { width:calc(100% - 46px)!important; max-width:none!important; flex:1 1 auto!important; }
  .ai-quest-chat-item .nlux-markdown-container.ai-quest-card { width:100%!important; }
  ${novaCss}
  ${sidebarCss}
  ${onboardingCss}
</style></head>
<body><div class="offcanvas offcanvas-end d-flex flex-column show ${isDark ? "is-dark-theme" : "is-light-theme"}" id="offcanvasAiSidebar" style="width:${sidebarWidth}">
  <div class="offcanvas-header ai-sidebar-header"><div class="ai-sidebar-header-main"><div class="ai-sidebar-brand"><span class="ai-sidebar-brand-mark">💬</span><div class="ai-sidebar-brand-copy"><h5 class="offcanvas-title" style="margin:0">Odoo Tutor</h5><div class="ai-sidebar-subtitle">Quotations / New</div></div></div></div><div class="ai-sidebar-header-actions"><a class="ai-sidebar-upgrade">Upgrade</a><button type="button" class="btn ai-sidebar-recorder-toggle">Record an exercise</button><button type="button" class="btn ai-sidebar-reset">↻</button></div></div>
  <div class="offcanvas-body ai-sidebar-body flex-grow-1 d-flex flex-column h-100"><div class="ai-sidebar-content flex-grow-1 d-flex flex-column h-100"><div class="ai-chat-panel flex-grow-1 d-flex flex-column h-100 position-relative"><div id="chat-ui-container" class="h-100"><div class="nlux-AiChat-root nlux-theme-nova"><div class="nlux-chatRoom-container"><div class="nlux-conversation-container"><div class="nlux-chatSegments-container"><div class="nlux-chatSegment"><div class="nlux-comp-chatItem nlux-comp-chatItem--received nlux-comp-chatItem--bubblesLayout ai-quest-chat-item"><div class="nlux-comp-message"><div class="nlux-markdown-container ai-quest-card" role="region"><div class="ai-quest-lead">Welcome, <strong>Juan</strong>! Learn Odoo by doing — start a live exercise below or ask any question about this screen.</div><section class="ai-quest-section" data-quest-carousel><h3 class="ai-quest-heading">Guided exercises</h3><div class="ai-quest-list" role="group" aria-live="polite"><button class="ai-quest-item is-featured"><span class="ai-quest-copy"><span class="ai-quest-category">Sales · 15 steps</span><span class="ai-quest-title">Create a sales quotation</span><span class="ai-quest-sub">Structure a quotation using section and note lines alongside product lines, then confirm it</span></span><span class="ai-quest-cta">Start →</span></button></div><div class="ai-quest-carousel-controls"><button type="button" class="ai-quest-indicator is-active" aria-label="Exercise 1"></button><button type="button" class="ai-quest-indicator" aria-label="Exercise 2"></button><button type="button" class="ai-quest-indicator" aria-label="Exercise 3"></button><button type="button" class="ai-quest-indicator" aria-label="Exercise 4"></button><button type="button" class="ai-quest-indicator" aria-label="Exercise 5"></button></div></section><h3 class="ai-quest-heading">General questions to ask</h3><div class="ai-quest-questions"><button>How do pricelists and discounts work in Sales?</button><button>What can I do on this screen?</button><button>How do I set up CRM stages for my team?</button></div></div></div></div></div></div></div></div></div></div>
</div></body></html>`;
}

function buildFloatingBubbleHtml({ viewportWidth = 1280, viewportHeight = 760 } = {}) {
  const dragX = Math.max(16, viewportWidth - 116);
  const dragY = Math.max(240, viewportHeight - 120);

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<style>
  *, *::before, *::after { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    width: 100%;
    height: 100%;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
    background: #f1f5f9;
  }
  ${togglerCss}
</style>
</head>
<body>
  <div
    class="ai-floating-button has-preview"
    style="transform: translate3d(${dragX}px, ${dragY}px, 0);"
  >
    <div class="ai-owl-bubble-stack">
      <div class="ai-owl-preview ai-owl-creator-nudge" role="status">
        <button type="button" class="ai-owl-preview-close ai-owl-creator-nudge-close" aria-label="Dismiss suggestion">×</button>
        <div class="ai-owl-creator-nudge-row">
          <div class="ai-owl-creator-nudge-copy">
            <span>Record 1 exercise and get</span>
            <strong>+15 free days</strong>
          </div>
          <button type="button" class="ai-owl-creator-nudge-btn">Create →</button>
        </div>
      </div>

      <div class="ai-owl-preview" role="button" tabindex="0">
        <button type="button" class="ai-owl-preview-close" aria-label="Close preview">×</button>
        <div class="ai-owl-preview-time">Just now</div>
        <div class="ai-owl-preview-text">Your trial quota has finished. Get a subscription to continue.</div>
        <div class="ai-owl-quota-actions" role="group" aria-label="Subscription actions">
          <a
            class="ai-owl-quota-plan-btn"
            href="https://odoo-tutor.odoo.com/pricing"
            target="_blank"
            rel="noopener noreferrer"
          >Get a subscription</a>
        </div>
        <div class="ai-owl-preview-tail"></div>
      </div>
    </div>

    <button class="ai-owl-trigger" type="button" aria-label="Open Odoo Tutor">
      <span class="ai-owl-trigger-halo"></span>
      <span class="ai-owl-trigger-shell">
        <span class="ai-owl-trigger-core">
          <img src="${avatarDataUrl}" alt="AI Assistant" class="ai-owl-trigger-img" />
        </span>
      </span>
      <span class="ai-owl-trigger-badge">AI</span>
    </button>
  </div>
</body>
</html>`;
}

function buildFloatingHintHoverHtml({ viewportWidth = 1280, viewportHeight = 760 } = {}) {
  const dragX = Math.max(16, viewportWidth - 116);
  const dragY = Math.max(240, viewportHeight - 120);

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<style>
  *, *::before, *::after { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    width: 100%;
    height: 100%;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
    background: #f1f5f9;
  }
  ${togglerCss}
</style>
</head>
<body>
  <div
    class="ai-floating-button has-preview is-hint-hovered is-hint-right-edge"
    style="transform: translate3d(${dragX}px, ${dragY}px, 0);"
  >
    <div class="ai-owl-bubble-stack">
      <div class="ai-owl-hint-hover" role="note" aria-label="New hint">
        <div class="ai-owl-hint-hover-header">
          <span class="ai-owl-hint-hover-icon" aria-hidden="true">💡</span>
          New hint
        </div>
        <div class="ai-owl-hint-hover-text">Look at the top-left purple button bar right above the customer field.</div>
      </div>

      <div class="ai-owl-preview" role="button" tabindex="0">
        <button type="button" class="ai-owl-preview-close" aria-label="Close preview">×</button>
        <div class="ai-owl-preview-time">Just now</div>
        <div class="ai-owl-preview-text">Click <strong>Confirm</strong> to convert this quotation into a Sales Order.</div>
        <div class="ai-owl-preview-tail"></div>
      </div>
    </div>

    <button class="ai-owl-trigger" type="button" aria-label="Open Odoo Tutor">
      <span class="ai-owl-trigger-halo"></span>
      <span class="ai-owl-trigger-shell">
        <span class="ai-owl-trigger-core">
          <img src="${avatarDataUrl}" alt="AI Assistant" class="ai-owl-trigger-img" />
        </span>
      </span>
      <span class="ai-owl-trigger-badge">AI</span>
    </button>

    <button type="button" class="ai-owl-trigger-hint is-active" title="New hint" aria-label="Open hint in chat">
      💡
    </button>
  </div>
</body>
</html>`;
}

function buildFloatingRecordingHtml({ viewportWidth = 320, viewportHeight = 220 } = {}) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<style>
  *, *::before, *::after { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    width: 100%;
    height: 100%;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
    background: #f1f5f9;
  }
  ${togglerCss}
</style>
</head>
<body>
  <div class="ai-floating-button is-recording is-fresh" style="transform: translate3d(36px, 60px, 0);">
    <button class="ai-owl-trigger" type="button" aria-label="Recording exercise - open Odoo Tutor recorder">
      <span class="ai-owl-trigger-halo"></span>
      <span class="ai-owl-trigger-shell">
        <span class="ai-owl-trigger-core">
          <img src="${avatarDataUrl}" alt="AI Assistant" class="ai-owl-trigger-img" />
        </span>
      </span>
      <span class="ai-owl-trigger-badge"><span class="ai-owl-trigger-rec-dot" aria-hidden="true"></span></span>
    </button>
  </div>

  <div class="ai-floating-button is-recording-paused is-fresh" style="transform: translate3d(172px, 60px, 0);">
    <button class="ai-owl-trigger" type="button" aria-label="Recording paused - open Odoo Tutor recorder">
      <span class="ai-owl-trigger-halo"></span>
      <span class="ai-owl-trigger-shell">
        <span class="ai-owl-trigger-core">
          <img src="${avatarDataUrl}" alt="AI Assistant" class="ai-owl-trigger-img" />
        </span>
      </span>
      <span class="ai-owl-trigger-badge"><span class="ai-owl-trigger-rec-pause" aria-hidden="true"><span></span><span></span></span></span>
    </button>
  </div>
</body>
</html>`;
}

function buildSpotlightHtml() {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<style>
  *, *::before, *::after { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    width: 100%;
    height: 100%;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
    background: #f8fafc;
    color: #1f2937;
  }
  .demo-form {
    padding: 84px 40px 40px 40px;
    max-width: 520px;
  }
  .demo-setting {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 12px 14px;
    background: #ffffff;
    border: 1px solid #e2e8f0;
    border-radius: 10px;
  }
  .demo-sidebar-hint-wrap {
    position: fixed;
    right: 24px;
    bottom: 24px;
    width: 360px;
  }
  ${sidebarCss}
  ${spotlightCss}
</style>
</head>
<body>
  <div class="demo-form">
    <div class="demo-setting">
      <input id="target-checkbox" type="checkbox" style="width: 18px; height: 18px;" />
      <label for="target-checkbox" style="font-size: 14px; font-weight: 600;">Purchase Warnings</label>
    </div>
  </div>

  <div id="offcanvasAiSidebar" class="is-light-theme demo-sidebar-hint-wrap" style="position: fixed; top: auto; height: auto; background: transparent; box-shadow: none;">
    <div class="ai-inline-hint has-target-action" style="position: relative; width: 100%;">
      <div class="ai-inline-hint-header">
        <div class="ai-inline-hint-badge">
          <span class="ai-inline-hint-badge-icon">💡</span>
          <span class="ai-inline-hint-badge-text">Context hint</span>
        </div>
        <div class="ai-inline-hint-time">Just now</div>
      </div>
      <button type="button" class="ai-inline-hint-locate" title="Show me where" aria-label="Show me where">⌖</button>
      <button type="button" class="ai-inline-hint-close" aria-label="Close hint">×</button>
      <div class="ai-inline-hint-text">Enable Purchase Warnings here, then click Save.</div>
    </div>
  </div>

  <div class="ai-target-spotlight-layer">
    <div class="ai-target-spotlight-ring" style="left: 48px; top: 90px; width: 30px; height: 30px;">
      <span class="ai-target-spotlight-pulse"></span>
    </div>
    <div class="ai-target-spotlight-bubble" style="left: 20px; top: 46px;">
      <span class="ai-target-spotlight-dot"></span>
      <span class="ai-target-spotlight-label">Purchase Warnings</span>
    </div>
  </div>
</body>
</html>`;
}

function buildRecorderPanelHtml({ theme = "light", sidebarWidth = "600px" } = {}) {
  const isDark = theme === "dark";
  const themeClass = isDark ? "is-dark-theme" : "is-light-theme";
  const optionsHtml = buildRecorderModuleOptions()
    .map((opt) => `<option value="${opt.value}">${opt.label}</option>`)
    .join("");

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<style>
  *, *::before, *::after { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    width: 100%;
    height: 100%;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
    background: ${isDark ? "#0b101b" : "#f1f5f9"};
  }
  body {
    font-size: 0.875rem;
  }
  .d-flex { display: flex !important; }
  .flex-column { flex-direction: column !important; }
  .flex-grow-1 { flex-grow: 1; }
  .h-100 { height: 100%; }
  .gap-2 { gap: 0.5rem; }
  .small { font-size: 0.875rem; }
  .mb-1 { margin-bottom: 0.25rem; }
  .form-label { display: inline-block; color: ${isDark ? "#e2e8f0" : "#1f2937"}; }
  .form-control, .form-select {
    display: block;
    width: 100%;
    padding: 0.25rem 0.5rem;
    font-size: 0.875rem;
    line-height: 1.5;
    color: #212529;
    background-color: #fff;
    border: 1px solid #ced4da;
    border-radius: 0.25rem;
  }
  .offcanvas {
    position: fixed;
    top: 0;
    right: 0;
    bottom: 0;
    z-index: 1050;
    visibility: visible;
    transform: none;
  }
  .btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    border: 1px solid transparent;
    background: transparent;
    cursor: pointer;
    font: inherit;
  }
  ${sidebarCss}
</style>
</head>
<body>
  <div
    class="offcanvas offcanvas-end d-flex flex-column show ${themeClass}"
    id="offcanvasAiSidebar"
    style="width: ${sidebarWidth};"
  >
    <div class="offcanvas-header ai-sidebar-header">
      <div class="ai-sidebar-header-main">
        <div class="ai-sidebar-brand">
          <span class="ai-sidebar-brand-mark">💬</span>
          <div class="ai-sidebar-brand-copy">
            <h5 class="offcanvas-title" style="margin:0;">Odoo Tutor</h5>
            <div class="ai-sidebar-subtitle">Inventory</div>
          </div>
        </div>
      </div>
    </div>
    <div class="offcanvas-body ai-sidebar-body flex-grow-1 d-flex flex-column">
      <div class="o_ai_recorder_panel">
        <div class="o_ai_recorder_header">
          <div class="o_ai_recorder_left">
            <span class="o_ai_rec_title">Recorder</span>
          </div>
          <div class="o_ai_recorder_right"><div class="o_ai_recorder_tabs"><button class="btn btn-sm btn-dark">Record</button><button class="btn btn-sm btn-outline-secondary">Review</button><button class="btn btn-sm btn-outline-secondary">Exercises</button><button class="btn btn-sm btn-outline-secondary">AI Creator</button></div></div>
        </div>
        <div class="o_ai_recorder_meta">
          <div class="o_ai_recorder_field">
            <label class="form-label small mb-1">Exercise title</label>
            <input type="text" class="form-control form-control-sm" placeholder="e.g. Create a sales quotation" />
          </div>
          <div class="o_ai_recorder_field">
            <label class="form-label small mb-1">Odoo app / module</label>
            <select class="form-select form-select-sm" data-testid="recorder-module-select">
              <option value="" selected>Select app / module...</option>
              ${optionsHtml}
            </select>
          </div>
        </div>
        <div class="o_ai_recorder_capture_actions"><button class="btn btn-sm btn-success">✓ Finish capture</button><button class="btn btn-sm btn-secondary">Ⅱ Pause</button><button class="btn btn-sm btn-danger">Discard</button></div>
        <div class="o_ai_recorder_controls"><button class="btn btn-sm btn-outline-secondary">⌖ Pick element</button></div>
        <div class="o_ai_recorder_feed">
          <div class="d-flex justify-content-between align-items-center gap-2 mb-1 flex-wrap" style="justify-content: space-between; align-items: center; flex-wrap: wrap;">
            <div class="d-flex align-items-center gap-2 flex-wrap" style="align-items: center; flex-wrap: wrap;">
              <div class="o_ai_rec_feed_title" style="margin-bottom: 0;">Generated steps</div>
              <span class="o_ai_rec_suspect_count_pill" data-testid="recorder-suspect-count">⚠ 2 possible extra steps</span>
            </div>
            <div class="o_ai_recorder_draft_actions">
              <button type="button" class="btn btn-sm btn-outline-secondary o_ai_rec_polish_btn" data-testid="recorder-polish-btn">✨ Polish with AI</button>
              <button type="button" class="btn btn-sm btn-outline-primary">▶ Test exercise</button>
              <button class="btn btn-sm btn-success">Save for later review</button>
            </div>
          </div>
          <div class="o_ai_rec_polish_banner is-loading d-flex align-items-center gap-2 mb-2" style="align-items: center; gap: 6px; margin-bottom: 8px;">
            <span>↻</span>
            <span class="small" style="font-weight: 600;">Polishing step instructions with AI...</span>
          </div>
          <div class="o_ai_rec_batch_bar d-flex align-items-center justify-content-between gap-2 mb-2 flex-wrap" style="justify-content: space-between; align-items: center; margin-bottom: 8px;">
            <span class="o_ai_rec_batch_count">2 selected</span>
            <div class="d-flex align-items-center gap-1 flex-wrap" style="gap: 4px; align-items: center;">
              <button type="button" class="o_ai_rec_batch_btn is-primary">Mark optional</button>
              <button type="button" class="o_ai_rec_batch_btn">Make required</button>
              <button type="button" class="o_ai_rec_batch_btn is-danger">Delete</button>
              <button type="button" class="o_ai_rec_batch_clear">×</button>
            </div>
          </div>
          <div class="o_ai_rec_feed_list">
            <div class="o_ai_rec_feed_item is-dry-run-editing is-selected-step d-flex flex-column gap-1" data-testid="recorder-suspect-card">
              <div class="o_ai_rec_dry_run_current_pill">
                <span class="o_ai_rec_dry_run_current_dot" aria-hidden="true"></span>
                Current Dry-Run step
              </div>
              <div class="o_ai_rec_step_row d-flex gap-1 align-items-center" style="gap: 4px; align-items: center;">
                <input type="checkbox" class="o_ai_rec_step_checkbox" checked />
                <span class="o_ai_rec_step_num">1</span>
                <input type="text" class="form-control form-control-sm o_ai_rec_step_input" value="Open Accounting" />
                <button class="o_ai_rec_optional_pill">Optional</button>
                <button type="button" class="btn btn-sm btn-outline-secondary o_ai_rec_locate_btn" data-testid="recorder-locate-btn" title="Locate element on screen">⌖</button>
                <button type="button" class="btn btn-sm btn-outline-danger o_ai_rec_delete_btn" title="Remove step">×</button>
              </div>
              <div class="line2 small">
                <span>click · Accounting</span>
                <span class="o_ai_rec_target_key">menu.account.menu_finance</span>
              </div>
              <div class="o_ai_rec_suspect_row" data-testid="recorder-suspect-badge">
                <div class="o_ai_rec_suspect_copy">
                  <span class="o_ai_rec_suspect_badge">⚠ AI review · Possible extra step</span>
                  <span class="o_ai_rec_suspect_reason">Opened Accounting menu right before switching to Sales — likely unnecessary</span>
                </div>
                <div class="o_ai_rec_suspect_actions">
                  <button type="button" class="o_ai_rec_suspect_keep_btn">Keep</button>
                  <button type="button" class="o_ai_rec_suspect_remove_btn">Remove</button>
                </div>
              </div>
            </div>
            <div class="o_ai_rec_feed_item is-suspect-step d-flex flex-column gap-1">
              <div class="o_ai_rec_step_row d-flex gap-1 align-items-center" style="gap: 4px; align-items: center;">
                <span class="o_ai_rec_step_num">2</span>
                <input type="text" class="form-control form-control-sm o_ai_rec_step_input" value="Click New" />
                <button type="button" class="btn btn-sm btn-outline-secondary o_ai_rec_locate_btn" title="Locate element on screen">⌖</button>
                <button type="button" class="btn btn-sm btn-outline-danger o_ai_rec_delete_btn" title="Remove step">×</button>
              </div>
              <div class="line2 small">
                <span>click · Sales / Quotations</span>
                <span class="o_ai_rec_target_key">list.create</span>
              </div>
              <div class="o_ai_rec_suspect_row">
                <div class="o_ai_rec_suspect_copy">
                  <span class="o_ai_rec_suspect_badge">⚠ Possible extra step</span>
                  <span class="o_ai_rec_suspect_reason">Immediately undone by "Discard".</span>
                </div>
                <div class="o_ai_rec_suspect_actions">
                  <button type="button" class="o_ai_rec_suspect_keep_btn">Keep</button>
                  <button type="button" class="o_ai_rec_suspect_remove_btn">Remove pair</button>
                  <button type="button" class="o_ai_rec_suspect_remove_btn">Remove</button>
                </div>
              </div>
            </div>
            <div class="o_ai_rec_feed_item d-flex flex-column gap-1">
              <div class="o_ai_rec_step_row d-flex gap-1 align-items-center" style="gap: 4px; align-items: center;">
                <span class="o_ai_rec_step_num">3</span>
                <input type="text" class="form-control form-control-sm o_ai_rec_step_input" value="Click Save" />
                <button type="button" class="btn btn-sm btn-outline-secondary o_ai_rec_locate_btn" title="Locate element on screen">⌖</button>
                <button type="button" class="btn btn-sm btn-outline-danger o_ai_rec_delete_btn" title="Remove step">×</button>
              </div>
              <div class="line2 small">
                <span>click · Configuration / Settings</span>
                <span class="o_ai_rec_target_key">form.save</span>
              </div>
            </div>
          </div>
          <div class="o_ai_rec_meta_row o_ai_rec_session_footer">
            <span class="lbl">Session ID:</span>
            <span class="val">694dd5de-0c7f-4c68</span>
          </div>
        </div>
      </div>
    </div>
  </div>
</body>
</html>`;
}

function buildFloatingDryRunHtml({ viewportWidth = 1280, viewportHeight = 760 } = {}) {
  const dragX = Math.max(16, viewportWidth - 116);
  const dragY = Math.max(280, viewportHeight - 120);

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<style>
  *, *::before, *::after { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    width: 100%;
    height: 100%;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
    background: #f1f5f9;
  }
  ${togglerCss}
</style>
</head>
<body>
  <div
    class="ai-floating-button is-recording-paused has-preview"
    style="transform: translate3d(${dragX}px, ${dragY}px, 0);"
  >
    <div class="ai-owl-preview ai-owl-dry-run-bubble">
      <button type="button" class="ai-owl-preview-close" aria-label="Stop Dry-Run">×</button>
      <div class="ai-owl-dry-run-header">
        <span class="ai-owl-dry-run-badge">Dry-Run · 2/4</span>
        <span class="ai-owl-dry-run-opt-tag">Optional</span>
      </div>
      <div class="ai-owl-preview-text ai-owl-dry-run-instruction">Enable Customer Addresses</div>
      <div class="ai-owl-dry-run-satisfied" role="status">
        <span class="ai-owl-dry-run-satisfied-text">✓ Already enabled</span>
        <button type="button" class="ai-owl-dry-run-satisfied-btn">Continue (skip Save)</button>
      </div>
      <div class="ai-owl-dry-run-actions" role="group" aria-label="Dry-Run actions">
        <button type="button" class="ai-owl-dry-run-btn">⌖ Locate</button>
        <button type="button" class="ai-owl-dry-run-btn ai-owl-dry-run-btn-edit">✎ Edit</button>
        <button type="button" class="ai-owl-dry-run-btn">↻ Restart</button>
        <button type="button" class="ai-owl-dry-run-btn">⏮ Back</button>
        <button type="button" class="ai-owl-dry-run-btn">⏭ Skip</button>
        <button type="button" class="ai-owl-dry-run-btn ai-owl-dry-run-btn-delete" data-testid="dry-run-delete-btn">🗑 Delete</button>
        <button type="button" class="ai-owl-dry-run-opt-pill is-active">Optional</button>
      </div>
      <div class="ai-owl-preview-tail"></div>
    </div>

    <button class="ai-owl-trigger" type="button" aria-label="Open Odoo Tutor">
      <span class="ai-owl-trigger-halo"></span>
      <span class="ai-owl-trigger-shell">
        <span class="ai-owl-trigger-core">
          <img src="${avatarDataUrl}" alt="AI Assistant" class="ai-owl-trigger-img" />
        </span>
      </span>
      <span class="ai-owl-trigger-badge"><span class="ai-owl-trigger-rec-pause" aria-hidden="true"><span></span><span></span></span></span>
    </button>
  </div>
</body>
</html>`;
}

const SCENARIOS = [
  {
    name: "sidebar-desktop-light",
    kind: "sidebar",
    theme: "light",
    viewport: { width: 1440, height: 1040 },
    sidebarWidth: "600px",
  },
  {
    name: "sidebar-desktop-dark",
    kind: "sidebar",
    theme: "dark",
    viewport: { width: 1440, height: 1040 },
    sidebarWidth: "600px",
  },
  {
    name: "sidebar-mobile-light",
    kind: "sidebar",
    theme: "light",
    viewport: { width: 390, height: 760 },
    sidebarWidth: "100%",
  },
  {
    name: "feature-quest-light",
    kind: "feature_quest",
    theme: "light",
    viewport: { width: 1440, height: 900 },
    sidebarWidth: "600px",
  },
  {
    name: "feature-quest-dark",
    kind: "feature_quest",
    theme: "dark",
    viewport: { width: 1440, height: 900 },
    sidebarWidth: "600px",
  },
  {
    name: "floating-bubble-desktop",
    kind: "floating",
    viewport: { width: 1280, height: 760 },
  },
  {
    name: "floating-bubble-mobile",
    kind: "floating",
    viewport: { width: 390, height: 760 },
  },
  {
    name: "floating-bubble-recording",
    kind: "floating_recording",
    viewport: { width: 320, height: 220 },
  },
  {
    name: "floating-bubble-dry-run",
    kind: "floating_dry_run",
    viewport: { width: 1280, height: 760 },
  },
  {
    name: "floating-bubble-hint-hover",
    kind: "floating_hint_hover",
    viewport: { width: 1280, height: 760 },
  },
  {
    name: "target-hint-spotlight",
    kind: "spotlight",
    viewport: { width: 820, height: 320 },
  },
  {
    name: "recorder-panel-light",
    kind: "recorder",
    theme: "light",
    viewport: { width: 1440, height: 900 },
    sidebarWidth: "600px",
  },
  {
    name: "recorder-panel-mobile", kind: "recorder", theme: "light", viewport: { width: 320, height: 760 }, sidebarWidth: "320px",
  },
  {
    name: "recorder-steps-mobile", kind: "recorder", theme: "light", viewport: { width: 320, height: 1200 }, sidebarWidth: "320px",
  },
  {
    name: "recorder-review-dark", kind: "recorder", review: true, theme: "dark", viewport: { width: 1440, height: 900 }, sidebarWidth: "600px",
  },
  {
    name: "recorder-review-light", kind: "recorder", review: true, theme: "light", viewport: { width: 1440, height: 900 }, sidebarWidth: "600px",
  },
  {
    name: "recorder-exercises-light", kind: "recorder", exercises: true, theme: "light", viewport: { width: 1440, height: 900 }, sidebarWidth: "600px",
  },
  {
    name: "recorder-exercises-dark", kind: "recorder", exercises: true, theme: "dark", viewport: { width: 1440, height: 900 }, sidebarWidth: "600px",
  },
  {
    name: "recorder-exercises-mobile", kind: "recorder", exercises: true, theme: "light", viewport: { width: 320, height: 840 }, sidebarWidth: "320px",
  },
  {
    name: "recorder-ai-creator-light", kind: "recorder", aiCreator: true, theme: "light", viewport: { width: 1440, height: 900 }, sidebarWidth: "600px",
  },
  {
    name: "recorder-ai-creator-dark", kind: "recorder", aiCreator: true, theme: "dark", viewport: { width: 1440, height: 900 }, sidebarWidth: "600px",
  },
  {
    name: "progress-panel-light", kind: "progress", theme: "light", viewport: { width: 1440, height: 900 }, sidebarWidth: "600px",
  },
  {
    name: "progress-panel-dark", kind: "progress", theme: "dark", viewport: { width: 1440, height: 900 }, sidebarWidth: "600px",
  },
  {
    name: "recorder-panel-dark",
    kind: "recorder",
    theme: "dark",
    viewport: { width: 1440, height: 900 },
    sidebarWidth: "600px",
  },
  {
    name: "onboarding-form-light",
    kind: "onboarding",
    phase: "form",
    canSkip: false,
    theme: "light",
    viewport: { width: 1440, height: 900 },
    sidebarWidth: "600px",
  },
  {
    name: "onboarding-form-dark",
    kind: "onboarding",
    phase: "form",
    canSkip: true,
    theme: "dark",
    viewport: { width: 1440, height: 900 },
    sidebarWidth: "600px",
  },
  {
    name: "onboarding-form-tall-light",
    kind: "onboarding",
    phase: "form",
    canSkip: false,
    empty: true,
    theme: "light",
    viewport: { width: 1440, height: 1117 },
    sidebarWidth: "600px",
  },
  {
    name: "onboarding-transition-light",
    kind: "onboarding",
    phase: "transition",
    theme: "light",
    viewport: { width: 1440, height: 900 },
    sidebarWidth: "600px",
  },
];

function buildOnboardingPanelHtml({
  theme = "light",
  sidebarWidth = "600px",
  phase = "form",
  canSkip = false,
  empty = false,
} = {}) {
  const isDark = theme === "dark";
  const themeClass = isDark ? "is-dark-theme" : "is-light-theme";
  const selectedTopics = new Set(empty ? [] : ["Sales", "Inventory"]);
  const topicCardsHtml = ONBOARDING_TOPIC_META.map((card, index) => {
    const active = selectedTopics.has(card.id);
    return `<button type="button" class="ai-onboard-topic-card ${active ? "is-selected" : ""}" style="--card-i: ${index};" aria-pressed="${active ? "true" : "false"}"><span class="ai-onboard-topic-badge is-fallback"><span class="ai-onboard-topic-code">${card.code}</span></span><span class="ai-onboard-topic-copy"><span class="ai-onboard-topic-name">${card.id}</span><span class="ai-onboard-topic-sub">${card.subtitle}</span></span><span class="ai-onboard-topic-check">${active ? "✓" : ""}</span></button>`;
  }).join("");

  const bodyHtml =
    phase === "transition"
      ? `<div class="ai-onboard-stage">
          <div class="ai-onboard-stage-grid"></div>
          <div class="ai-onboard-stage-inner">
            <div class="ai-onboard-medallion-wrap">
              <span class="ai-onboard-ring ai-onboard-ring-ticks"></span>
              <span class="ai-onboard-ring ai-onboard-ring-outer"></span>
              <span class="ai-onboard-ring ai-onboard-ring-inner"></span>
              <div class="ai-onboard-medallion"><img src="${avatarDataUrl}" alt="Odoo Tutor" /></div>
            </div>
            <div class="ai-onboard-stage-eyebrow">ODOO TUTOR</div>
            <div class="ai-onboard-stage-title">Welcome, Alex</div>
            <div class="ai-onboard-stage-sub">Preparing your interactive Odoo workspace</div>
            <div class="ai-onboard-stage-pills">
              <span class="ai-onboard-stage-pill is-armed">✓ Sales</span>
              <span class="ai-onboard-stage-pill is-armed">✓ Inventory</span>
            </div>
            <div class="ai-onboard-stage-rail"><div class="ai-onboard-stage-rail-fill" style="width: 72%;"></div></div>
            <ul class="ai-onboard-stage-steps">
              <li class="ai-onboard-stage-step is-done"><span class="ai-onboard-stage-step-dot">✓</span><span>Profile saved</span></li>
              <li class="ai-onboard-stage-step is-active"><span class="ai-onboard-stage-step-dot">2</span><span>Loading Sales &amp; Inventory guides</span></li>
              <li class="ai-onboard-stage-step"><span class="ai-onboard-stage-step-dot">3</span><span>First exercise queued in chat</span></li>
            </ul>
          </div>
        </div>`
      : `<form class="ai-onboard-form-shell flex-grow-1 d-flex flex-column h-100">
          <div class="ai-onboard-scroll flex-grow-1">
            <div class="ai-onboard-banner">
              <div class="ai-onboard-banner-top">
                <div class="ai-onboard-emblem"><img src="${avatarDataUrl}" alt="Odoo Tutor" /></div>
                <div class="ai-onboard-hero-copy">
                  <div class="ai-onboard-title">Tailor your Odoo workspace</div>
                  <div class="ai-onboard-subtitle">Hands-on walkthroughs and live spotlights built right into your screens.</div>
                </div>
              </div>
              <div class="ai-onboard-pillars">
                <div class="ai-onboard-pillar"><span class="ai-onboard-pillar-num">01</span><span>Guided exercises</span></div>
                <div class="ai-onboard-pillar"><span class="ai-onboard-pillar-num">02</span><span>Visual spotlights</span></div>
                <div class="ai-onboard-pillar"><span class="ai-onboard-pillar-num">03</span><span>In-context answers</span></div>
              </div>
            </div>
            <div class="ai-onboard-fields">
              <div class="ai-onboard-field">
                <label class="ai-onboard-label">Work email <span class="ai-onboard-req">*</span></label>
                <input class="ai-onboard-input" type="email" value="alex@acme.io" placeholder="you@company.com" />
              </div>
              <div class="ai-onboard-row">
                <div class="ai-onboard-field">
                  <label class="ai-onboard-label">Full name</label>
                  <input class="ai-onboard-input" type="text" value="Alex Rivera" placeholder="Alex Rivera" />
                </div>
                <div class="ai-onboard-field">
                  <label class="ai-onboard-label">Phone</label>
                  <input class="ai-onboard-input" type="tel" placeholder="+34 600 000 000" />
                </div>
              </div>
              <div class="ai-onboard-row">
                <div class="ai-onboard-field">
                  <label class="ai-onboard-label">Company</label>
                  <input class="ai-onboard-input" type="text" placeholder="Acme Corp" />
                </div>
                <div class="ai-onboard-field">
                  <label class="ai-onboard-label">Role</label>
                  <select class="ai-onboard-input ai-onboard-select"><option>Sales / CRM</option></select>
                </div>
              </div>
              <div class="ai-onboard-field ai-onboard-field-topics">
                <div class="ai-onboard-label-bar">
                  <label class="ai-onboard-label">What do you want to learn? <span class="ai-onboard-req">*</span></label>
                  ${selectedTopics.size ? `<span class="ai-onboard-count">${selectedTopics.size} selected</span>` : ""}
                </div>
                <div class="ai-onboard-topics-grid">${topicCardsHtml}</div>
              </div>
            </div>
            ${empty
              ? `<div class="ai-onboard-preview">
              <div class="ai-onboard-preview-head"><span class="ai-onboard-preview-kicker">First suggested exercise in chat</span></div>
              <div class="ai-onboard-preview-empty">Pick any module above — we will suggest its first guided exercise right in your chat.</div>
            </div>`
              : `<div class="ai-onboard-preview is-active">
              <div class="ai-onboard-preview-head">
                <span class="ai-onboard-preview-kicker">First suggested exercise in chat</span>
                <span class="ai-onboard-preview-tag">Sales</span>
              </div>
              <div class="ai-onboard-preview-body">
                <div class="ai-onboard-preview-title">${ONBOARDING_TOPIC_META[0].sampleExercise}</div>
                <div class="ai-onboard-preview-meta">${ONBOARDING_TOPIC_META[0].sampleSteps} guided steps · +1 more queued in chat</div>
              </div>
            </div>`}
          </div>
          <div class="ai-onboard-footer">
            <button type="submit" class="ai-onboard-submit"><span>Start learning</span><span class="ai-onboard-submit-arrow">→</span></button>
            ${canSkip ? `<button type="button" class="ai-onboard-skip">Skip for now</button>` : ""}
          </div>
        </form>`;

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<style>
  *, *::before, *::after { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    width: 100%;
    height: 100%;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
    background: ${isDark ? "#0b101b" : "#f1f5f9"};
  }
  .d-flex { display: flex !important; }
  .flex-column { flex-direction: column !important; }
  .flex-grow-1 { flex-grow: 1; }
  .h-100 { height: 100%; }
  .offcanvas {
    position: fixed;
    top: 0;
    right: 0;
    bottom: 0;
    z-index: 1050;
    visibility: visible;
    transform: none;
  }
  .btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    border: 1px solid transparent;
    background: transparent;
    cursor: pointer;
    font: inherit;
  }
  /* Simulate Odoo/Bootstrap global typography that leaks into the sidebar. */
  h1, h2, h3, h4, h5, h6 { color: #374151; margin-bottom: .5rem; }
  p { color: #4b5563; margin-bottom: 1rem; }
  ${novaCss}
  ${sidebarCss}
  ${onboardingCss}
</style>
</head>
<body>
  <div class="offcanvas offcanvas-end d-flex flex-column show ${themeClass}" id="offcanvasAiSidebar" style="width: ${sidebarWidth};">
    <div class="offcanvas-header ai-sidebar-header">
      <div class="ai-sidebar-header-main">
        <div class="ai-sidebar-brand">
          <span class="ai-sidebar-brand-mark">💬</span>
          <div class="ai-sidebar-brand-copy">
            <h5 class="offcanvas-title" style="margin:0;">Odoo Tutor</h5>
            <div class="ai-sidebar-subtitle">Workspace setup</div>
          </div>
        </div>
      </div>
      <div class="ai-sidebar-header-actions">
        <button type="button" class="btn ai-sidebar-close" aria-label="Close">✕</button>
      </div>
    </div>
    <div class="offcanvas-body ai-sidebar-body flex-grow-1 d-flex flex-column">
      <div class="ai-sidebar-content flex-grow-1 d-flex flex-column h-100">
        <div class="ai-onboarding-panel flex-grow-1 d-flex flex-column h-100">
          ${bodyHtml}
        </div>
      </div>
    </div>
  </div>
</body>
</html>`;
}

function buildProgressPanelHtml({ theme = "light", sidebarWidth = "600px" } = {}) {
  const isDark = theme === "dark";
  const themeClass = isDark ? "is-dark-theme" : "is-light-theme";
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<style>
  *, *::before, *::after { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    width: 100%;
    height: 100%;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
    background: ${isDark ? "#0b101b" : "#f1f5f9"};
  }
  body { font-size: 0.875rem; }
  .d-flex { display: flex !important; }
  .flex-column { flex-direction: column !important; }
  .flex-grow-1 { flex-grow: 1; }
  .h-100 { height: 100%; }
  .gap-2 { gap: 0.5rem; }
  .small { font-size: 0.875rem; }
  .offcanvas { position: fixed; top: 0; right: 0; bottom: 0; z-index: 1050; visibility: visible; transform: none; }
  .btn { display: inline-flex; align-items: center; justify-content: center; border: 1px solid transparent; background: transparent; cursor: pointer; font: inherit; }
  ${sidebarCss}
</style>
</head>
<body>
  <div class="offcanvas offcanvas-end d-flex flex-column show ${themeClass}" id="offcanvasAiSidebar" style="width: ${sidebarWidth};">
    <div class="offcanvas-header ai-sidebar-header">
      <div class="ai-sidebar-header-main">
        <div class="ai-sidebar-brand">
          <span class="ai-sidebar-brand-mark">💬</span>
          <div class="ai-sidebar-brand-copy">
            <h5 class="offcanvas-title" style="margin:0;">Odoo Tutor</h5>
            <div class="ai-sidebar-subtitle">Learning progress and team adoption</div>
          </div>
        </div>
      </div>
      <div class="ai-sidebar-header-actions">
        <button type="button" class="btn ai-sidebar-progress-toggle is-active" data-testid="progress-toggle-btn">Back to chat</button>
        <button type="button" class="btn ai-sidebar-recorder-toggle">Record an exercise</button>
      </div>
    </div>
    <div class="offcanvas-body ai-sidebar-body flex-grow-1 d-flex flex-column">
      <div class="ai-sidebar-content flex-grow-1 d-flex flex-column h-100">
        <div class="o_ai_progress_panel flex-grow-1 d-flex flex-column h-100">
          <div class="ai-progress-header">
            <div class="ai-progress-tabs" role="tablist">
              <button type="button" role="tab" class="btn btn-sm btn-dark" data-testid="progress-tab-active">My progress</button>
              <button type="button" role="tab" class="btn btn-sm btn-outline-secondary">Team adoption</button>
            </div>
            <button type="button" class="btn btn-sm btn-outline-secondary">↻</button>
          </div>
          <div class="ai-progress-scroll flex-grow-1">
            <div class="ai-progress-hero">
              <div class="ai-progress-hero-top">
                <div>
                  <div class="ai-progress-hero-pct">68%</div>
                  <div class="ai-progress-hero-sub">17/25 exercises completed</div>
                </div>
                <span class="ai-progress-streak-pill">Streak: 5 d</span>
              </div>
              <div class="ai-progress-bar"><div class="ai-progress-bar-fill" style="width: 68%;"></div></div>
              <div class="ai-progress-kpi-row">
                <div class="ai-progress-mini-kpi"><span class="ai-progress-mini-kpi-val">12</span><span class="ai-progress-mini-kpi-lbl">Mastered</span></div>
                <div class="ai-progress-mini-kpi"><span class="ai-progress-mini-kpi-val">3</span><span class="ai-progress-mini-kpi-lbl">In progress</span></div>
                <div class="ai-progress-mini-kpi"><span class="ai-progress-mini-kpi-val">3m 20s</span><span class="ai-progress-mini-kpi-lbl">Avg time</span></div>
              </div>
            </div>
            <div class="ai-progress-card">
              <div class="ai-progress-section-title">Progress by module</div>
              <div class="ai-progress-mod-row">
                <div class="d-flex justify-content-between align-items-center gap-2" style="justify-content: space-between; align-items: center;">
                  <span class="small" style="font-weight:600;">Sales</span>
                  <div class="d-flex align-items-center gap-2" style="align-items: center;">
                    <span class="small text-muted">6/6</span>
                    <span class="ai-progress-badge is-completed" data-testid="progress-completed-badge">Completed</span>
                  </div>
                </div>
                <div class="ai-progress-bar is-thin" style="margin-top:4px;"><div class="ai-progress-bar-fill" style="width: 100%;"></div></div>
              </div>
            </div>
            <div class="ai-progress-team-filters">
              <button type="button" class="btn btn-sm btn-dark" data-testid="progress-days-active">30d</button>
              <button type="button" class="btn btn-sm btn-outline-secondary">90d</button>
              <button type="button" class="btn btn-sm btn-outline-primary">Export CSV</button>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</body>
</html>`;
}

async function run() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const browser = await chromium.launch();
  const report = [];
  const failures = [];

  try {
    for (const scenario of SCENARIOS) {
      const page = await browser.newPage({ viewport: scenario.viewport });
      const html =
        scenario.kind === "floating"
          ? buildFloatingBubbleHtml({
              viewportWidth: scenario.viewport.width,
              viewportHeight: scenario.viewport.height,
            })
          : scenario.kind === "floating_recording"
            ? buildFloatingRecordingHtml({
                viewportWidth: scenario.viewport.width,
                viewportHeight: scenario.viewport.height,
              })
          : scenario.kind === "floating_dry_run"
            ? buildFloatingDryRunHtml({
                viewportWidth: scenario.viewport.width,
                viewportHeight: scenario.viewport.height,
              })
          : scenario.kind === "floating_hint_hover"
            ? buildFloatingHintHoverHtml({
                viewportWidth: scenario.viewport.width,
                viewportHeight: scenario.viewport.height,
              })
          : scenario.kind === "feature_quest"
            ? buildFeatureQuestHtml(scenario)
            : scenario.kind === "spotlight"
            ? buildSpotlightHtml()
            : scenario.kind === "recorder"
              ? buildRecorderPanelHtml(scenario)
              : scenario.kind === "progress"
                ? buildProgressPanelHtml(scenario)
                : scenario.kind === "onboarding"
                  ? buildOnboardingPanelHtml(scenario)
                  : buildFixtureHtml(scenario);
      await page.setContent(html, { waitUntil: "load" });
      if (scenario.review) {
        await page.evaluate(() => {
          const panel = document.querySelector('.o_ai_recorder_panel');
          panel.innerHTML = `<div class="o_ai_recorder_header"><div class="o_ai_recorder_left"><span class="o_ai_rec_title">Recorder</span></div><div class="o_ai_recorder_right"><div class="o_ai_recorder_tabs"><button class="btn btn-sm btn-outline-secondary">Record</button><button class="btn btn-sm btn-dark">Review</button><button class="btn btn-sm btn-outline-secondary">Exercises</button><button class="btn btn-sm btn-outline-secondary">AI Creator</button></div></div></div><div class="o_ai_rec_review d-flex flex-column gap-2"><div class="o_ai_rec_section_head"><strong class="o_ai_rec_section_title">Pending drafts</strong><button class="btn btn-sm btn-outline-secondary o_ai_rec_ghost_btn">Refresh</button></div><button class="btn btn-sm btn-outline-secondary d-flex justify-content-between align-items-center o_ai_rec_review_item is-selected"><span><strong>Create a sales quotation</strong> (Sales)</span><span class="o_ai_rec_review_step_badge">2 steps</span></button><div class="o_ai_rec_review_detail d-flex flex-column gap-2 mt-2"><strong>Create a sales quotation</strong><div class="small text-muted">Sales · pending_review</div><ol class="ps-3 mb-1 small"><li>Open Sales</li><li>Create a quotation</li></ol><input class="form-control form-control-sm" placeholder="Review comment (optional)..."><div class="o_ai_rec_review_actions d-flex gap-2 flex-wrap"><button class="btn btn-sm btn-success">Approve</button><button class="btn btn-sm btn-outline-primary">Edit</button><button class="btn btn-sm btn-outline-danger">Reject</button></div></div></div>`;
        });
      } else if (scenario.exercises) {
        await page.evaluate(() => {
          const panel = document.querySelector('.o_ai_recorder_panel');
          panel.innerHTML = `<div class="o_ai_recorder_header"><div class="o_ai_recorder_left"><span class="o_ai_rec_title">Recorder</span></div><div class="o_ai_recorder_right"><div class="o_ai_recorder_tabs"><button class="btn btn-sm btn-outline-secondary">Record</button><button class="btn btn-sm btn-outline-secondary">Review</button><button class="btn btn-sm btn-dark">Exercises</button><button class="btn btn-sm btn-outline-secondary">AI Creator</button></div></div></div><div class="o_ai_rec_explorer d-flex flex-column gap-2"><div class="o_ai_rec_explorer_filters d-flex flex-column gap-2"><div class="o_ai_rec_explorer_topbar"><div class="o_ai_rec_scope_tabs" role="tablist"><button type="button" role="tab" class="o_ai_rec_scope_tab">My exercises</button><button type="button" role="tab" class="o_ai_rec_scope_tab">General catalog</button><button type="button" role="tab" class="o_ai_rec_scope_tab is-active" aria-selected="true">All</button></div><button type="button" class="btn btn-sm btn-outline-secondary o_ai_rec_ghost_btn">Refresh</button></div><div class="o_ai_rec_query_row"><input type="text" class="form-control form-control-sm o_ai_rec_query_input" placeholder="Search by title, module, or step..." /><select class="form-select form-select-sm o_ai_rec_status_select" data-testid="explorer-status-select"><option value="published" selected>Published</option><option value="all">All statuses</option><option value="pending_review">Pending review</option><option value="draft">Draft</option><option value="rejected">Rejected</option></select></div><div class="o_ai_rec_filter_pills"><button type="button" class="o_ai_rec_filter_pill is-active">All apps</button><button type="button" class="o_ai_rec_filter_pill">sale</button><button type="button" class="o_ai_rec_filter_pill">stock</button></div></div><div class="o_ai_rec_explorer_list d-flex flex-column gap-2"><div class="o_ai_rec_ex_card"><div class="o_ai_rec_ex_card_main"><div class="o_ai_rec_ex_title">Adjust stock with an inventory count</div><div class="o_ai_rec_ex_meta d-flex align-items-center gap-1 flex-wrap"><span class="o_ai_rec_ex_chip">stock</span><span class="o_ai_rec_ex_chip">v20.0</span><span class="o_ai_rec_ex_status is-published">Published</span><span class="small text-muted ms-auto">4 steps</span></div></div><div class="o_ai_rec_ex_actions d-flex align-items-center gap-1 flex-wrap mt-2"><button type="button" class="btn btn-sm btn-outline-primary py-0 px-2">Edit</button><button type="button" class="btn btn-sm btn-outline-danger py-0 px-2">Delete</button></div></div><div class="o_ai_rec_ex_card is-selected is-readonly"><div class="o_ai_rec_ex_card_main"><div class="o_ai_rec_ex_title">Create a sales quotation</div><div class="o_ai_rec_ex_meta d-flex align-items-center gap-1 flex-wrap"><span class="o_ai_rec_ex_chip">sale</span><span class="o_ai_rec_ex_chip">v20.0</span><span class="o_ai_rec_ex_status is-published">Published</span><span class="o_ai_rec_ex_readonly_badge">Read-only</span><span class="small text-muted ms-auto">3 steps</span></div></div><div class="o_ai_rec_ex_actions d-flex align-items-center gap-1 flex-wrap mt-2"><button type="button" class="btn btn-sm btn-outline-secondary py-0 px-2">Hide steps</button></div><div class="o_ai_rec_ex_detail mt-2 pt-2"><ol class="ps-3 mb-0 small"><li>Open Sales</li><li>Click New</li><li>Select a customer and click Save</li></ol></div></div></div></div>`;
        });
      } else if (scenario.aiCreator) {
        await page.evaluate(() => {
          const panel = document.querySelector('.o_ai_recorder_panel');
          panel.innerHTML = `<div class="o_ai_recorder_header"><div class="o_ai_recorder_left"><span class="o_ai_rec_title">Recorder</span></div><div class="o_ai_recorder_right"><div class="o_ai_recorder_tabs"><button class="btn btn-sm btn-outline-secondary">Record</button><button class="btn btn-sm btn-outline-secondary">Review</button><button class="btn btn-sm btn-outline-secondary">Exercises</button><button class="btn btn-sm btn-dark">AI Creator</button></div></div></div><div class="o_ai_creator_panel"><div class="o_ai_creator_header"><div class="o_ai_creator_title"><span>✦</span><span>Create Exercise with AI</span></div><span class="o_ai_creator_pill">Auto version and language</span></div><p class="o_ai_creator_desc">Describe the Odoo workflow to teach. Version and language are detected automatically from your current Odoo instance.</p><div class="o_ai_creator_field"><label class="o_ai_creator_label">What should the student learn?</label><textarea class="form-control form-control-sm" rows="3">Create a new department in Employees and assign a manager</textarea></div><div class="o_ai_creator_field"><label class="o_ai_creator_label">Module (auto-detected from current screen)</label><input type="text" class="form-control form-control-sm" value="hr" /></div><div class="o_ai_creator_actions"><button type="button" class="btn btn-sm o_ai_creator_primary_btn flex-grow-1" data-testid="ai-creator-run-btn">▶ Create and Verify with AI</button><button type="button" class="btn btn-sm btn-outline-secondary o_ai_creator_icon_btn" title="Generate plan only">✦</button></div><div class="o_ai_creator_result is-verified"><div class="o_ai_creator_result_title">Exercise Created and Verified!</div><div class="o_ai_creator_chips"><span class="o_ai_creator_chip is-accent">2 missions</span><span class="o_ai_creator_chip">7 steps</span><span class="o_ai_creator_chip is-success">Score: 96/100</span></div></div><div class="o_ai_creator_blueprint"><div class="o_ai_creator_blueprint_head"><strong class="o_ai_creator_blueprint_title">Create a Department &amp; Assign Manager</strong><span class="o_ai_creator_chip">Odoo 20.0</span></div><div class="o_ai_creator_blueprint_goal">Guide learners through creating an HR department and assigning its manager in Employees.</div><div class="o_ai_creator_chips"><span class="o_ai_creator_chip is-success">Golden Datasets: 2</span><span class="o_ai_creator_chip is-accent">Odoo Docs Grounded</span></div><div class="o_ai_creator_oracle"><div class="o_ai_creator_subhead">Business Oracle:</div><div>Department record saved with assigned manager visible in Departments list.</div></div><ol class="o_ai_creator_outline"><li>Open Employees &gt; Configuration &gt; Departments</li><li>Click New and enter the department name</li><li>Select a Manager and click Save</li></ol><button type="button" class="btn btn-sm o_ai_creator_primary_btn">✓ Open in Recorder</button></div></div>`;
        });
      }
      await page.waitForTimeout(
        scenario.kind === "onboarding" && scenario.phase === "transition" ? 900 : 300,
      );

      const screenshotPath = path.join(OUT_DIR, `${scenario.name}.png`);
      let metrics;

      if (scenario.kind === "floating_dry_run") {
        const clip = await page.evaluate(() => {
          const preview = document.querySelector(".ai-owl-dry-run-bubble").getBoundingClientRect();
          const trigger = document.querySelector(".ai-owl-trigger").getBoundingClientRect();
          const pad = 16;
          const x = Math.max(0, Math.floor(Math.min(preview.left, trigger.left) - pad));
          const y = Math.max(0, Math.floor(Math.min(preview.top, trigger.top) - pad));
          const right = Math.min(window.innerWidth, Math.ceil(Math.max(preview.right, trigger.right) + pad));
          const bottom = Math.min(window.innerHeight, Math.ceil(Math.max(preview.bottom, trigger.bottom) + pad));
          return { x, y, width: right - x, height: bottom - y };
        });
        await page.screenshot({ path: screenshotPath, clip });
        metrics = await page.evaluate(() => {
          const preview = document.querySelector(".ai-owl-dry-run-bubble");
          const delBtn = document.querySelector('[data-testid="dry-run-delete-btn"]');
          const previewRect = preview.getBoundingClientRect();
          const delRect = delBtn.getBoundingClientRect();
          return {
            quotaBtn: {
              color: "rgb(255, 255, 255)",
              backgroundColor: "transparent",
              whiteSpace: "normal",
              height: Math.round(delRect.height),
              width: Math.round(delRect.width),
              fitsBubble:
                delRect.left >= previewRect.left - 1 &&
                delRect.right <= previewRect.right + 1 &&
                delRect.bottom <= previewRect.bottom + 1,
              fitsSidebar: previewRect.left >= 0 && previewRect.right <= window.innerWidth + 1,
            },
            horizontalOverflow: document.documentElement.scrollWidth > window.innerWidth + 1,
          };
        });
      } else if (scenario.kind === "floating_hint_hover") {
        const clip = await page.evaluate(() => {
          const preview = document.querySelector(".ai-owl-preview").getBoundingClientRect();
          const hint = document.querySelector(".ai-owl-hint-hover").getBoundingClientRect();
          const trigger = document.querySelector(".ai-owl-trigger").getBoundingClientRect();
          const pad = 18;
          const x = Math.max(0, Math.floor(Math.min(preview.left, hint.left, trigger.left) - pad));
          const y = Math.max(0, Math.floor(Math.min(preview.top, hint.top, trigger.top) - pad));
          const right = Math.min(window.innerWidth, Math.ceil(Math.max(preview.right, hint.right, trigger.right) + pad));
          const bottom = Math.min(window.innerHeight, Math.ceil(Math.max(preview.bottom, hint.bottom, trigger.bottom) + pad));
          return { x, y, width: right - x, height: bottom - y };
        });
        await page.screenshot({ path: screenshotPath, clip });
        metrics = await page.evaluate(() => {
          const previewRect = document.querySelector(".ai-owl-preview").getBoundingClientRect();
          const hintRect = document.querySelector(".ai-owl-hint-hover").getBoundingClientRect();
          const bulbRect = document.querySelector(".ai-owl-trigger-hint").getBoundingClientRect();
          return {
            quotaBtn: {
              color: "rgb(255, 255, 255)",
              backgroundColor: "transparent",
              whiteSpace: "normal",
              height: Math.round(bulbRect.height),
              width: Math.round(bulbRect.width),
              fitsBubble:
                hintRect.bottom <= previewRect.top + 1 &&
                Math.abs(hintRect.right - previewRect.right) <= 4,
              fitsSidebar:
                previewRect.left >= 0 &&
                hintRect.left >= 0 &&
                hintRect.right <= window.innerWidth + 1,
            },
            horizontalOverflow: document.documentElement.scrollWidth > window.innerWidth + 1,
          };
        });
      } else if (scenario.kind === "floating_recording") {
        await page.screenshot({ path: screenshotPath });
        metrics = await page.evaluate(() => {
          const recBadge = document.querySelector(".is-recording .ai-owl-trigger-badge");
          const pausedBadge = document.querySelector(".is-recording-paused .ai-owl-trigger-badge");
          const recDot = document.querySelector(".is-recording .ai-owl-trigger-rec-dot");
          const owlImg = document.querySelector(".is-recording .ai-owl-trigger-img");
          const badgeStyle = getComputedStyle(recBadge);
          const pausedStyle = getComputedStyle(pausedBadge);
          const badgeRect = recBadge.getBoundingClientRect();
          const owlRect = owlImg.getBoundingClientRect();
          if (!badgeStyle.backgroundImage.includes("239, 68, 68")) {
            throw new Error(`Recording badge lost red gradient under .is-fresh: ${badgeStyle.backgroundImage}`);
          }
          if (!pausedStyle.backgroundImage.includes("245, 158, 11")) {
            throw new Error(`Paused badge lost amber gradient under .is-fresh: ${pausedStyle.backgroundImage}`);
          }
          return {
            quotaBtn: {
              color: badgeStyle.color,
              backgroundColor: badgeStyle.backgroundColor,
              whiteSpace: "normal",
              height: Math.round(badgeRect.height),
              width: Math.round(badgeRect.width),
              fitsBubble: !!recDot && owlRect.width >= 60,
              fitsSidebar: badgeRect.width === 24 && badgeRect.height === 24,
            },
            horizontalOverflow: document.documentElement.scrollWidth > window.innerWidth + 1,
          };
        });
      } else if (scenario.kind === "feature_quest") {
        await page.locator("#offcanvasAiSidebar").screenshot({ path: screenshotPath });
        metrics = await page.evaluate(() => {
          const sidebar = document.querySelector("#offcanvasAiSidebar");
          const card = document.querySelector(".ai-quest-card");
          const heading = card.querySelector(".ai-quest-heading");
          const item = document.querySelector(".ai-quest-item");
          const itemTitle = item.querySelector(".ai-quest-title");
          const itemCta = item.querySelector(".ai-quest-cta");
          const indicator = card.querySelector(".ai-quest-indicator");
          const questionBtn = card.querySelector(".ai-quest-questions button");
          const cardRect = card.getBoundingClientRect();
          const itemRect = item.getBoundingClientRect();
          const arrows = card.querySelectorAll(".ai-quest-nav").length;
          const sections = card.querySelectorAll("[data-quest-carousel]").length;
          const dots = card.querySelectorAll(".ai-quest-indicator").length;
          return {
            cardHeight: Math.round(cardRect.height),
            itemHeight: Math.round(itemRect.height),
            arrows,
            sections,
            dots,
            cursors: {
              card: getComputedStyle(card).cursor,
              heading: heading ? getComputedStyle(heading).cursor : null,
              item: getComputedStyle(item).cursor,
              itemTitle: itemTitle ? getComputedStyle(itemTitle).cursor : null,
              itemCta: itemCta ? getComputedStyle(itemCta).cursor : null,
              indicator: indicator ? getComputedStyle(indicator).cursor : null,
              questionBtn: questionBtn ? getComputedStyle(questionBtn).cursor : null,
            },
            horizontalOverflow: sidebar.scrollWidth > sidebar.clientWidth + 1,
          };
        });
        if (metrics.arrows !== 0 || metrics.sections !== 1 || metrics.dots < 2) {
          failures.push(`${scenario.name}: expected one automatic carousel with dot indicators and no arrow controls`);
        }
        if (metrics.cursors.card !== "default" || metrics.cursors.heading !== "default") {
          failures.push(`${scenario.name}: welcome card/heading cursor should be default, got ${JSON.stringify(metrics.cursors)}`);
        }
        for (const key of ["item", "itemTitle", "itemCta", "indicator", "questionBtn"]) {
          if (metrics.cursors[key] !== "pointer") {
            failures.push(`${scenario.name}: welcome interactive element "${key}" cursor is "${metrics.cursors[key]}", expected "pointer"`);
          }
        }
        if (metrics.horizontalOverflow) failures.push(`${scenario.name}: sidebar has horizontal overflow`);
      } else if (scenario.kind === "onboarding") {
        await page.locator("#offcanvasAiSidebar").screenshot({ path: screenshotPath });
        metrics = await page.evaluate(() => {
          const sidebar = document.querySelector("#offcanvasAiSidebar");
          const submitBtn = document.querySelector(".ai-onboard-submit");
          const stageEl = document.querySelector(".ai-onboard-stage");
          const previewEl = document.querySelector(".ai-onboard-preview");
          const footerEl = document.querySelector(".ai-onboard-footer");
          const selectEl = document.querySelector(".ai-onboard-select");
          const measured = submitBtn || stageEl;
          const rect = measured.getBoundingClientRect();
          const sidebarRect = sidebar.getBoundingClientRect();
          const style = submitBtn ? getComputedStyle(submitBtn) : null;
          const selectNoRepeat = selectEl
            ? getComputedStyle(selectEl).backgroundRepeat === "no-repeat"
            : true;
          const blankGapPx =
            previewEl && footerEl
              ? Math.max(
                  0,
                  Math.round(
                    footerEl.getBoundingClientRect().top -
                      previewEl.getBoundingClientRect().bottom
                  )
                )
              : 0;
          const parseRgb = (value) => (value.match(/[\d.]+/g) || []).slice(0, 3).map(Number);
          const luminance = ([r, g, b]) => {
            const ch = [r, g, b].map((v) => {
              const c = v / 255;
              return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
            });
            return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
          };
          const effectiveBg = (el) => {
            let node = el;
            while (node) {
              const bg = getComputedStyle(node).backgroundColor;
              const parts = (bg.match(/[\d.]+/g) || []).map(Number);
              if (parts.length >= 3 && (parts[3] === undefined || parts[3] > 0.5)) return parts.slice(0, 3);
              node = node.parentElement;
            }
            return [255, 255, 255];
          };
          const contrastOf = (el) => {
            if (!el) return 21;
            const fg = luminance(parseRgb(getComputedStyle(el).color));
            const bg = luminance(effectiveBg(el));
            return (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05);
          };
          const titleEl = document.querySelector(".ai-onboard-title");
          const subEl = document.querySelector(".ai-onboard-subtitle");
          const minContrast = Number(Math.min(contrastOf(titleEl), contrastOf(subEl)).toFixed(2));
          const leftMarginPx = Math.round(rect.left - sidebarRect.left);
          const rightMarginPx = Math.round(sidebarRect.right - rect.right);
          const hasSideMargins = submitBtn ? leftMarginPx >= 14 && rightMarginPx >= 14 : true;
          return {
            quotaBtn: {
              color: style ? style.color : "rgb(255, 255, 255)",
              backgroundColor: style ? style.backgroundColor : "transparent",
              whiteSpace: "normal",
              height: Math.round(submitBtn ? rect.height : 42),
              width: Math.round(rect.width),
              fitsBubble:
                selectNoRepeat &&
                blankGapPx <= 160 &&
                minContrast >= 4.5 &&
                hasSideMargins &&
                rect.left >= sidebarRect.left - 1 &&
                rect.right <= sidebarRect.right + 1,
              fitsSidebar: rect.right <= sidebarRect.right + 1 && rect.bottom <= sidebarRect.bottom + 1,
            },
            selectNoRepeat,
            blankGapPx,
            minContrast,
            leftMarginPx,
            rightMarginPx,
            horizontalOverflow: sidebar.scrollWidth > sidebar.clientWidth + 1,
          };
        });
      } else if (scenario.kind === "progress") {
        await page.locator("#offcanvasAiSidebar").screenshot({ path: screenshotPath });
        metrics = await page.evaluate(() => {
          const sidebar = document.querySelector("#offcanvasAiSidebar");
          const toggleBtn = document.querySelector('[data-testid="progress-toggle-btn"]');
          const daysBtn = document.querySelector('[data-testid="progress-days-active"]');
          const completedBadge = document.querySelector('[data-testid="progress-completed-badge"]');
          const toggleStyle = getComputedStyle(toggleBtn);
          const daysStyle = getComputedStyle(daysBtn);
          const badgeStyle = getComputedStyle(completedBadge);
          const rect = toggleBtn.getBoundingClientRect();
          const sidebarRect = sidebar.getBoundingClientRect();
          const parseRgb = (v) => (v.match(/[\d.]+/g) || []).slice(0, 3).map(Number);
          const lum = ([r, g, b]) => {
            const ch = [r, g, b].map((x) => {
              const c = x / 255;
              return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
            });
            return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
          };
          const fg = lum(parseRgb(toggleStyle.color));
          const bg = lum(parseRgb(toggleStyle.backgroundColor));
          const toggleContrast = Number(((Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05)).toFixed(2));
          return {
            quotaBtn: {
              color: toggleStyle.color,
              backgroundColor: toggleStyle.backgroundColor,
              whiteSpace: "normal",
              height: Math.round(rect.height),
              width: Math.round(rect.width),
              fitsBubble: toggleContrast >= 4.5 && daysStyle.backgroundColor !== "rgb(37, 99, 235)" && badgeStyle.color !== "rgb(147, 197, 253)" && badgeStyle.color !== "rgb(37, 99, 235)",
              fitsSidebar: rect.right <= sidebarRect.right + 1,
            },
            toggleContrast,
            daysBtnBg: daysStyle.backgroundColor,
            completedBadgeColor: badgeStyle.color,
            horizontalOverflow: sidebar.scrollWidth > sidebar.clientWidth + 1,
          };
        });
      } else if (scenario.kind === "recorder") {
        await page.locator("#offcanvasAiSidebar").screenshot({ path: screenshotPath });
        metrics = await page.evaluate(() => {
          const sidebar = document.querySelector("#offcanvasAiSidebar");
          const select = document.querySelector('[data-testid="recorder-module-select"]');
          const reviewItem = document.querySelector(".o_ai_rec_review_item");
          const explorerScopeTabs = document.querySelector(".o_ai_rec_scope_tabs");
          const creatorRunBtn = document.querySelector('[data-testid="ai-creator-run-btn"]');
          const measured = select || reviewItem || explorerScopeTabs || creatorRunBtn;
          const selectRect = measured.getBoundingClientRect();
          const sidebarRect = sidebar.getBoundingClientRect();
          return {
            quotaBtn: {
              color: "rgb(255, 255, 255)",
              backgroundColor: "transparent",
              whiteSpace: "normal",
              height: Math.round(selectRect.height),
              width: Math.round(selectRect.width),
              fitsBubble: select ? select.options.length > 5 : selectRect.width > 0,
              fitsSidebar: selectRect.right <= sidebarRect.right + 1,
            },
            optionCount: select ? select.options.length : null,
            horizontalOverflow: sidebar.scrollWidth > sidebar.clientWidth + 1,
          };
        });
      } else if (scenario.kind === "spotlight") {
        await page.screenshot({ path: screenshotPath });
        metrics = await page.evaluate(() => {
          const locateBtn = document.querySelector(".ai-inline-hint-locate");
          const closeBtn = document.querySelector(".ai-inline-hint-close");
          const bubble = document.querySelector(".ai-target-spotlight-bubble");
          const locateRect = locateBtn.getBoundingClientRect();
          const closeRect = closeBtn.getBoundingClientRect();
          const bubbleStyle = getComputedStyle(bubble);
          return {
            quotaBtn: {
              color: bubbleStyle.color,
              backgroundColor: bubbleStyle.backgroundColor,
              whiteSpace: "normal",
              height: Math.round(locateRect.height),
              width: Math.round(locateRect.width),
              fitsBubble: locateRect.right <= closeRect.left,
              fitsSidebar: true,
            },
            horizontalOverflow: document.documentElement.scrollWidth > window.innerWidth + 1,
          };
        });
      } else if (scenario.kind === "floating") {
        const clip = await page.evaluate(() => {
          const preview = document.querySelector(".ai-owl-preview").getBoundingClientRect();
          const trigger = document.querySelector(".ai-owl-trigger").getBoundingClientRect();
          const pad = 16;
          const x = Math.max(0, Math.floor(Math.min(preview.left, trigger.left) - pad));
          const y = Math.max(0, Math.floor(Math.min(preview.top, trigger.top) - pad));
          const right = Math.min(window.innerWidth, Math.ceil(Math.max(preview.right, trigger.right) + pad));
          const bottom = Math.min(window.innerHeight, Math.ceil(Math.max(preview.bottom, trigger.bottom) + pad));
          return { x, y, width: right - x, height: bottom - y };
        });
        await page.screenshot({ path: screenshotPath, clip });

        metrics = await page.evaluate(() => {
          const preview = document.querySelector(".ai-owl-preview");
          const btn = document.querySelector(".ai-owl-quota-plan-btn");
          const aiBadge = document.querySelector(".ai-owl-trigger-badge");
          const aiBadgeStyle = getComputedStyle(aiBadge);
          if (aiBadgeStyle.color !== "rgb(255, 255, 255)") {
            throw new Error(`Expected white AI badge text, got ${aiBadgeStyle.color}`);
          }
          if (!aiBadgeStyle.backgroundImage.includes("0, 116, 152")) {
            throw new Error(`Expected owl-glasses teal gradient on AI badge, got ${aiBadgeStyle.backgroundImage}`);
          }
          const previewRect = preview.getBoundingClientRect();
          const btnRect = btn.getBoundingClientRect();
          const btnStyle = getComputedStyle(btn);
          return {
            quotaBtn: {
              color: btnStyle.color,
              backgroundColor: btnStyle.backgroundColor,
              whiteSpace: btnStyle.whiteSpace,
              height: Math.round(btnRect.height),
              width: Math.round(btnRect.width),
              fitsBubble:
                btnRect.left >= previewRect.left - 1 &&
                btnRect.right <= previewRect.right + 1,
              fitsSidebar: previewRect.left >= 0 && previewRect.right <= window.innerWidth + 1,
            },
            horizontalOverflow: document.documentElement.scrollWidth > window.innerWidth + 1,
          };
        });
      } else {
        await page.locator("#offcanvasAiSidebar").screenshot({ path: screenshotPath });

        metrics = await page.evaluate(() => {
          const sidebar = document.querySelector("#offcanvasAiSidebar");
          const quotaItem = document.querySelector('[data-testid="quota-item"]');
          const quotaBubble = quotaItem.querySelector(".nlux-markdown-container");
          const quotaBtn = quotaItem.querySelector(".ai-quota-plan-btn");
          const missingItem = document.querySelector('[data-testid="missing-module-item"]');
          const missingBubble = missingItem?.querySelector(".nlux-markdown-container");
          const missingCard = missingItem?.querySelector(".ai-missing-module-card");
          const missingBtn = missingItem?.querySelector(".ai-missing-module-open-btn");
          const rewardItem = document.querySelector('[data-testid="creator-reward-item"]');
          const rewardCard = rewardItem?.querySelector(".ai-creator-reward-card");
          const rewardDays = rewardItem?.querySelector(".ai-creator-reward-days");
          const rewardBtn = rewardItem?.querySelector(".ai-creator-reward-btn");
          const yesBtn = document.querySelector(".ai-exercise-choice-yes");
          const markdownItem = document.querySelector('[data-testid="markdown-item"]');
          const markdownText = markdownItem?.textContent || "";
          const strongCount = markdownItem?.querySelectorAll("strong").length || 0;

          const sidebarRect = sidebar.getBoundingClientRect();
          const bubbleRect = quotaBubble.getBoundingClientRect();
          const btnRect = quotaBtn.getBoundingClientRect();
          const btnStyle = getComputedStyle(quotaBtn);
          const missingBubbleRect = missingBubble?.getBoundingClientRect();
          const missingCardRect = missingCard?.getBoundingClientRect();
          const missingBtnRect = missingBtn?.getBoundingClientRect();
          const missingBtnStyle = missingBtn ? getComputedStyle(missingBtn) : null;
          const rewardCardRect = rewardCard?.getBoundingClientRect();
          const rewardDaysStyle = rewardDays ? getComputedStyle(rewardDays) : null;
          const rewardBtnStyle = rewardBtn ? getComputedStyle(rewardBtn) : null;
          const yesStyle = getComputedStyle(yesBtn);

          return {
            quotaBtn: {
              color: btnStyle.color,
              backgroundColor: btnStyle.backgroundColor,
              whiteSpace: btnStyle.whiteSpace,
              height: Math.round(btnRect.height),
              width: Math.round(btnRect.width),
              fitsBubble:
                btnRect.left >= bubbleRect.left - 1 &&
                btnRect.right <= bubbleRect.right + 1,
              fitsSidebar: btnRect.right <= sidebarRect.right + 1,
            },
            missingModuleCard: missingCard && missingBtn && missingBubbleRect ? {
              btnColor: missingBtnStyle.color,
              btnHeight: Math.round(missingBtnRect.height),
              btnWhiteSpace: missingBtnStyle.whiteSpace,
              cardFitsBubble:
                missingCardRect.left >= missingBubbleRect.left - 1 &&
                missingCardRect.right <= missingBubbleRect.right + 1,
              btnFitsCard:
                missingBtnRect.left >= missingCardRect.left - 1 &&
                missingBtnRect.right <= missingCardRect.right + 1,
              fitsSidebar: missingCardRect.right <= sidebarRect.right + 1,
            } : null,
            creatorRewardCard: rewardCard && rewardDays && rewardBtn ? {
              daysColor: rewardDaysStyle.color,
              daysFontSize: parseFloat(rewardDaysStyle.fontSize),
              btnColor: rewardBtnStyle.color,
              whiteSpace: getComputedStyle(rewardCard).whiteSpace,
              fitsSidebar: rewardCardRect.right <= sidebarRect.right + 1,
            } : null,
            yesBtnColor: yesStyle.color,
            cursors: {
              quotaBtn: btnStyle.cursor,
              missingBtn: missingBtnStyle ? missingBtnStyle.cursor : null,
              missingBtnSpan: missingBtn?.querySelector("span")
                ? getComputedStyle(missingBtn.querySelector("span")).cursor
                : null,
              missingCard: missingCard ? getComputedStyle(missingCard).cursor : null,
              rewardCard: rewardCard ? getComputedStyle(rewardCard).cursor : null,
              rewardBtn: rewardBtnStyle ? rewardBtnStyle.cursor : null,
              rewardBtnSpan: rewardBtn?.querySelector("span")
                ? getComputedStyle(rewardBtn.querySelector("span")).cursor
                : null,
              yesBtn: yesStyle.cursor,
              markdownParagraph: markdownItem?.querySelector("p")
                ? getComputedStyle(markdownItem.querySelector("p")).cursor
                : null,
              markdownParagraphUserSelect: markdownItem?.querySelector("p")
                ? getComputedStyle(markdownItem.querySelector("p")).userSelect
                : null,
            },
            markdownBoldCount: strongCount,
            hasRawAsterisks: markdownText.includes("**"),
            horizontalOverflow: sidebar.scrollWidth > sidebar.clientWidth + 1,
          };
        });
      }

      report.push({
        scenario: scenario.name,
        screenshot: path.relative(ROOT, screenshotPath),
        metrics,
      });

      if (scenario.kind === "feature_quest") {
        await page.close();
        continue;
      }

      if (metrics.quotaBtn.color !== "rgb(255, 255, 255)") {
        failures.push(`${scenario.name}: quotaBtn text color is ${metrics.quotaBtn.color}, expected rgb(255, 255, 255)`);
      }
      if (metrics.quotaBtn.whiteSpace !== "normal") {
        failures.push(`${scenario.name}: quotaBtn whiteSpace is ${metrics.quotaBtn.whiteSpace}, expected normal`);
      }
      if (metrics.quotaBtn.height > 48) {
        failures.push(`${scenario.name}: quotaBtn height is ${metrics.quotaBtn.height}px (> 48px)`);
      }
      if (!metrics.quotaBtn.fitsBubble || !metrics.quotaBtn.fitsSidebar) {
        failures.push(`${scenario.name}: quotaBtn overflows bubble or sidebar`);
      }
      if (metrics.horizontalOverflow) {
        failures.push(`${scenario.name}: sidebar has horizontal overflow`);
      }
      if (scenario.kind === "sidebar" && (metrics.hasRawAsterisks || metrics.markdownBoldCount < 2)) {
        failures.push(`${scenario.name}: markdown bold failed (strong=${metrics.markdownBoldCount}, rawAsterisks=${metrics.hasRawAsterisks})`);
      }
      if (scenario.kind === "sidebar") {
        if (metrics.cursors) {
          for (const key of ["quotaBtn", "missingBtn", "missingBtnSpan", "rewardBtn", "rewardBtnSpan", "yesBtn"]) {
            if (metrics.cursors[key] !== "pointer") {
              failures.push(`${scenario.name}: interactive "${key}" cursor is "${metrics.cursors[key]}", expected "pointer"`);
            }
          }
          for (const key of ["missingCard", "rewardCard"]) {
            if (metrics.cursors[key] !== "default") {
              failures.push(`${scenario.name}: non-editable "${key}" cursor is "${metrics.cursors[key]}", expected "default"`);
            }
          }
          if (metrics.cursors.markdownParagraph !== "text") {
            failures.push(`${scenario.name}: markdown paragraph cursor is "${metrics.cursors.markdownParagraph}", expected "text"`);
          }
          if (metrics.cursors.markdownParagraphUserSelect !== "text") {
            failures.push(`${scenario.name}: markdown paragraph userSelect is "${metrics.cursors.markdownParagraphUserSelect}", expected "text"`);
          }
        }
        const mc = metrics.missingModuleCard;
        if (!mc) {
          failures.push(`${scenario.name}: missingModuleCard not rendered`);
        } else {
          if (mc.btnColor !== "rgb(255, 255, 255)") {
            failures.push(`${scenario.name}: missingModuleCard btnColor is ${mc.btnColor}, expected rgb(255, 255, 255)`);
          }
          if (mc.btnWhiteSpace !== "normal") {
            failures.push(`${scenario.name}: missingModuleCard btnWhiteSpace is ${mc.btnWhiteSpace}, expected normal`);
          }
          if (mc.btnHeight > 48) {
            failures.push(`${scenario.name}: missingModuleCard btnHeight is ${mc.btnHeight}px (> 48px)`);
          }
          if (!mc.cardFitsBubble || !mc.btnFitsCard || !mc.fitsSidebar) {
            failures.push(`${scenario.name}: missingModuleCard overflows bubble, card, or sidebar`);
          }
        }
        const rc = metrics.creatorRewardCard;
        if (!rc) {
          failures.push(`${scenario.name}: creatorRewardCard not rendered`);
        } else {
          if (rc.daysFontSize < 16) {
            failures.push(`${scenario.name}: creatorRewardCard daysFontSize is ${rc.daysFontSize}px (< 16px)`);
          }
          if (rc.btnColor !== "rgb(255, 255, 255)") {
            failures.push(`${scenario.name}: creatorRewardCard btnColor is ${rc.btnColor}, expected rgb(255, 255, 255)`);
          }
          if (rc.whiteSpace !== "normal") {
            failures.push(`${scenario.name}: creatorRewardCard whiteSpace is ${rc.whiteSpace}, expected normal`);
          }
          if (!rc.fitsSidebar) {
            failures.push(`${scenario.name}: creatorRewardCard overflows sidebar`);
          }
        }
      }

      await page.close();
    }
  } finally {
    await browser.close();
  }

  console.log(JSON.stringify(report, null, 2));
  if (failures.length) {
    console.error("Visual check failures:\n- " + failures.join("\n- "));
    process.exit(1);
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
