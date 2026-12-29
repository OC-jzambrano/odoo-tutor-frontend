/** @odoo-module **/

/**
 * Pure helpers for Track Progress UI (Student Summary, In-Chat Progress Card,
 * and Admin / Partner Team Adoption Dashboard).
 */

function asSafeInt(val, fallback = 0) {
    const n = Number(val);
    return Number.isFinite(n) ? Math.max(0, Math.round(n)) : fallback;
}

function asSafePct(val) {
    return Math.min(100, asSafeInt(val, 0));
}

function asSafeStr(val, fallback = "") {
    if (typeof val !== "string") return fallback;
    const trimmed = val.trim();
    return trimmed || fallback;
}

function isPlainObject(val) {
    return Boolean(val && typeof val === "object" && !Array.isArray(val));
}

export function extractProgressCard(payload) {
    const raw =
        payload?.progress_card ||
        payload?.data?.progress_card ||
        payload?.raw?.progress_card ||
        null;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
        return null;
    }
    const modules = Array.isArray(raw.modules)
        ? raw.modules
              .filter((m) => m && typeof m === "object")
              .slice(0, 6)
              .map((m) => ({
                  module: asSafeStr(m.module, "general"),
                  label: asSafeStr(m.label || m.module, "General"),
                  completed_count: asSafeInt(m.completed_count),
                  mastered_count: asSafeInt(m.mastered_count),
                  total_available: asSafeInt(m.total_available),
                  completion_pct: asSafePct(m.completion_pct),
                  status: asSafeStr(m.status, "not_started"),
              }))
        : [];
    const recent_activity = Array.isArray(raw.recent_activity)
        ? raw.recent_activity
              .filter((r) => r && typeof r === "object")
              .slice(0, 5)
              .map((r) => {
                  const status = asSafeStr(r.status, "completed");
                  return {
                      exercise_id: asSafeStr(r.exercise_id),
                      title: asSafeStr(r.title, "Exercise"),
                      module: asSafeStr(r.module, "general"),
                      module_label: asSafeStr(r.module_label || r.module, "General"),
                      status,
                      mastery_level: asSafeStr(r.mastery_level, status),
                      duration_label: asSafeStr(r.duration_label, "—") || "—",
                      hints_used: asSafeInt(r.hints_used),
                  };
              })
        : [];
    const imp =
        raw.improvement_focus && typeof raw.improvement_focus === "object"
            ? {
                  module: asSafeStr(raw.improvement_focus.module),
                  module_label: asSafeStr(raw.improvement_focus.module_label),
                  topic: asSafeStr(raw.improvement_focus.topic),
                  friction_count: asSafeInt(raw.improvement_focus.friction_count),
                  summary: asSafeStr(raw.improvement_focus.summary),
              }
            : null;
    const nxt =
        raw.next_recommended && typeof raw.next_recommended === "object"
            ? {
                  exercise_id: asSafeStr(raw.next_recommended.exercise_id),
                  title: asSafeStr(raw.next_recommended.title),
                  module: asSafeStr(raw.next_recommended.module),
                  module_label: asSafeStr(raw.next_recommended.module_label),
                  reason: asSafeStr(raw.next_recommended.reason),
              }
            : null;

    return {
        title: asSafeStr(raw.title, "Your Progress Summary"),
        completion_pct: asSafePct(raw.completion_pct),
        completed_count: asSafeInt(raw.completed_count),
        total_available: asSafeInt(raw.total_available),
        mastered_count: asSafeInt(raw.mastered_count),
        in_progress_count: asSafeInt(raw.in_progress_count),
        avg_duration_label: asSafeStr(raw.avg_duration_label, "—") || "—",
        total_time_label: asSafeStr(raw.total_time_label, "—") || "—",
        streak_days: asSafeInt(raw.streak_days),
        modules,
        recent_activity,
        improvement_focus: imp && imp.summary ? imp : null,
        next_recommended: nxt && nxt.title ? nxt : null,
    };
}

export function normalizeStudentProgressSummary(raw) {
    const data = isPlainObject(raw?.data) ? raw.data : raw;
    if (!isPlainObject(data) || !isPlainObject(data.overall)) {
        return null;
    }
    const overallRaw = data.overall;
    const overall = {
        completed_count: asSafeInt(overallRaw.completed_count),
        mastered_count: asSafeInt(overallRaw.mastered_count),
        in_progress_count: asSafeInt(overallRaw.in_progress_count),
        total_available: asSafeInt(overallRaw.total_available),
        completion_pct: asSafePct(overallRaw.completion_pct),
        avg_duration_label: asSafeStr(overallRaw.avg_duration_label, "—") || "—",
        total_time_label: asSafeStr(overallRaw.total_time_label, "—") || "—",
        streak_days: asSafeInt(overallRaw.streak_days),
    };
    const modules = Array.isArray(data.modules)
        ? data.modules
              .filter((m) => m && typeof m === "object")
              .map((m) => ({
                  module: asSafeStr(m.module, "general"),
                  label: asSafeStr(m.label || m.module, "General"),
                  completed_count: asSafeInt(m.completed_count),
                  mastered_count: asSafeInt(m.mastered_count),
                  in_progress_count: asSafeInt(m.in_progress_count),
                  total_available: asSafeInt(m.total_available),
                  completion_pct: asSafePct(m.completion_pct),
                  status: asSafeStr(m.status, "not_started"),
              }))
        : [];
    const nextRaw =
        data.next_recommended && typeof data.next_recommended === "object"
            ? data.next_recommended
            : null;
    const next_recommended =
        nextRaw && asSafeStr(nextRaw.title)
            ? {
                  exercise_id: asSafeStr(nextRaw.exercise_id),
                  title: asSafeStr(nextRaw.title),
                  module: asSafeStr(nextRaw.module),
                  module_label: asSafeStr(nextRaw.module_label || nextRaw.module),
                  reason: asSafeStr(nextRaw.reason),
              }
            : null;
    const impRaw =
        data.improvement_focus && typeof data.improvement_focus === "object"
            ? data.improvement_focus
            : null;
    const improvement_focus =
        impRaw && asSafeStr(impRaw.summary)
            ? {
                  module: asSafeStr(impRaw.module),
                  module_label: asSafeStr(impRaw.module_label || impRaw.module),
                  topic: asSafeStr(impRaw.topic),
                  friction_count: asSafeInt(impRaw.friction_count),
                  summary: asSafeStr(impRaw.summary),
              }
            : null;
    const recent_activity = Array.isArray(data.recent_activity)
        ? data.recent_activity
              .filter((r) => r && typeof r === "object")
              .slice(0, 8)
              .map((r) => {
                  const status = asSafeStr(r.status, "completed");
                  return {
                      exercise_id: asSafeStr(r.exercise_id),
                      title: asSafeStr(r.title, "Exercise"),
                      module: asSafeStr(r.module, "general"),
                      module_label: asSafeStr(r.module_label || r.module, "General"),
                      status,
                      mastery_level: asSafeStr(r.mastery_level, status),
                      duration_label: asSafeStr(r.duration_label, "—") || "—",
                      hints_used: asSafeInt(r.hints_used),
                  };
              })
        : [];

    return {
        odoo_version: asSafeStr(data.odoo_version),
        lang: asSafeStr(data.lang, "en"),
        overall,
        modules,
        next_recommended,
        improvement_focus,
        recent_activity,
    };
}

export function normalizeTeamAdoptionDashboard(raw) {
    const data = isPlainObject(raw?.data) ? raw.data : raw;
    if (!isPlainObject(data) || !isPlainObject(data.kpis)) {
        return null;
    }
    const kpisRaw = data.kpis;
    const kpis = {
        global_adoption_pct: asSafePct(kpisRaw.global_adoption_pct),
        weekly_delta_pct: asSafeInt(kpisRaw.weekly_delta_pct),
        ready_users_count: asSafeInt(kpisRaw.ready_users_count),
        total_users_count: asSafeInt(kpisRaw.total_users_count),
        ready_pct: asSafePct(kpisRaw.ready_pct),
        autonomous_mastery_pct: asSafePct(kpisRaw.autonomous_mastery_pct),
        frictions_resolved_count: asSafeInt(kpisRaw.frictions_resolved_count),
        top_friction_module_label: asSafeStr(kpisRaw.top_friction_module_label),
    };
    const modules = Array.isArray(data.modules)
        ? data.modules
              .filter((m) => m && typeof m === "object")
              .map((m) => ({
                  module: asSafeStr(m.module, "general"),
                  label: asSafeStr(m.label || m.module, "General"),
                  total_available: asSafeInt(m.total_available),
              }))
        : [];
    const team_matrix = Array.isArray(data.team_matrix)
        ? data.team_matrix
              .filter((row) => isPlainObject(row))
              .map((row) => {
                  const normalizedModules = Object.create(null);
                  if (isPlainObject(row.modules)) {
                      for (const [modKey, rawCell] of Object.entries(row.modules)) {
                          if (!isPlainObject(rawCell)) continue;
                          const completed = asSafeInt(rawCell.completed);
                          const mastered = asSafeInt(rawCell.mastered);
                          const total = asSafeInt(rawCell.total);
                          const frictions = asSafeInt(rawCell.frictions);
                          const hasExplicitPct =
                              rawCell.pct !== undefined &&
                              rawCell.pct !== null &&
                              rawCell.pct !== "" &&
                              Number.isFinite(Number(rawCell.pct));
                          const pct = hasExplicitPct
                              ? asSafePct(rawCell.pct)
                              : total > 0
                                ? asSafePct(Math.round((completed / total) * 100))
                                : 0;
                          normalizedModules[modKey] = {
                              completed,
                              mastered,
                              total,
                              frictions,
                              pct,
                              status: asSafeStr(rawCell.status, "not_started"),
                          };
                      }
                  }
                  return {
                      user_login: asSafeStr(row.user_login),
                      user_name: asSafeStr(row.user_name || row.user_login, "User"),
                      role: asSafeStr(row.role),
                      modules: normalizedModules,
                      completed_count: asSafeInt(row.completed_count),
                      mastered_count: asSafeInt(row.mastered_count),
                      total_available: asSafeInt(row.total_available),
                      overall_pct: asSafePct(row.overall_pct),
                      frictions_count: asSafeInt(row.frictions_count),
                      readiness_status: asSafeStr(row.readiness_status, "in_progress"),
                  };
              })
        : [];
    const friction_bottlenecks = Array.isArray(data.friction_bottlenecks)
        ? data.friction_bottlenecks
              .filter((b) => b && typeof b === "object")
              .slice(0, 5)
              .map((b) => ({
                  module: asSafeStr(b.module, "general"),
                  module_label: asSafeStr(b.module_label || b.module, "General"),
                  topic: asSafeStr(b.topic, "Workflow"),
                  exercise_id: asSafeStr(b.exercise_id),
                  blocks_count: asSafeInt(b.blocks_count),
                  affected_users_count: asSafeInt(b.affected_users_count),
              }))
        : [];

    return {
        days: asSafeInt(data.days, 30) || 30,
        role_filter: asSafeStr(data.role_filter),
        odoo_version: asSafeStr(data.odoo_version),
        kpis,
        modules,
        team_matrix,
        friction_bottlenecks,
        ai_recommendation: asSafeStr(data.ai_recommendation),
    };
}

export function isOpenProgressTabAction(reply) {
    if (!reply || typeof reply !== "object") return false;
    const id = asSafeStr(reply.id).toLowerCase();
    const msg = asSafeStr(reply.message).toLowerCase();
    return id === "open_progress_tab" || msg === "open_progress_tab";
}

export function getProgressStatusBadgeClass(status) {
    switch (asSafeStr(status).toLowerCase()) {
        case "mastered":
        case "ready":
            return "is-success";
        case "completed":
            return "is-completed";
        case "needs_support":
            return "is-danger";
        case "in_progress":
            return "is-warning";
        default:
            return "is-muted";
    }
}

export function buildTeamExportUrl({ days = 30, role = "" } = {}) {
    const clampedDays = Math.min(365, Math.max(1, asSafeInt(days, 30) || 30));
    const params = new URLSearchParams({ days: String(clampedDays) });
    const cleanRole = asSafeStr(role).slice(0, 64);
    if (cleanRole) {
        params.set("role", cleanRole);
    }
    return `/ai_chat/progress/team/export?${params.toString()}`;
}
