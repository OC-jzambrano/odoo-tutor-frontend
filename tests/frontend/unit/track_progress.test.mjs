import { describe, expect, it } from "vitest";

import {
    buildTeamExportUrl,
    extractProgressCard,
    getProgressStatusBadgeClass,
    isOpenProgressTabAction,
    normalizeStudentProgressSummary,
    normalizeTeamAdoptionDashboard,
} from "../../../odoo_mentor/static/src/core/track_progress.js";

describe("track_progress helpers", () => {
    it("extracts and normalizes in-chat progress_card payloads", () => {
        expect(extractProgressCard(null)).toBeNull();
        expect(extractProgressCard({ progress_card: [] })).toBeNull();

        const card = extractProgressCard({
            progress_card: {
                title: "Resumen de tu progreso",
                completion_pct: 140,
                completed_count: 8,
                total_available: 12,
                mastered_count: 5,
                avg_duration_label: "2m 15s",
                total_time_label: "18m 00s",
                streak_days: 4,
                modules: [
                    { module: "crm", label: "CRM", completed_count: 3, mastered_count: 2, total_available: 3, completion_pct: 100, status: "mastered" },
                ],
                recent_activity: [
                    {
                        exercise_id: "ex_crm_1",
                        title: "Crear oportunidad",
                        module: "crm",
                        module_label: "CRM",
                        status: "completed",
                        mastery_level: "mastered",
                        duration_label: "2m 15s",
                        hints_used: 0,
                    },
                ],
                improvement_focus: { module: "stock", module_label: "Inventario", summary: "Transferencias (2 bloqueos)" },
                next_recommended: { exercise_id: "ex_1", title: "Confirmar entrega", module: "stock", module_label: "Inventario" },
            },
        });
        expect(card.completion_pct).toBe(100);
        expect(card.mastered_count).toBe(5);
        expect(card.total_time_label).toBe("18m 00s");
        expect(card.modules).toHaveLength(1);
        expect(card.modules[0].mastered_count).toBe(2);
        expect(card.recent_activity).toHaveLength(1);
        expect(card.recent_activity[0].duration_label).toBe("2m 15s");
        expect(card.improvement_focus.summary).toContain("Transferencias");
        expect(card.next_recommended.title).toBe("Confirmar entrega");
    });

    it("normalizes student progress summary and team adoption dashboard payloads (real backend schema)", () => {
        expect(normalizeStudentProgressSummary([])).toBeNull();
        expect(normalizeStudentProgressSummary({ foo: "bar" })).toBeNull();
        expect(normalizeTeamAdoptionDashboard([])).toBeNull();
        expect(normalizeTeamAdoptionDashboard({ foo: "bar" })).toBeNull();

        const student = normalizeStudentProgressSummary({
            data: {
                odoo_version: "20",
                overall: { completed_count: 6, mastered_count: 4, total_available: 10, completion_pct: 60, streak_days: 3 },
                modules: [{ module: "sale", label: "Ventas", completed_count: 2, total_available: 4, completion_pct: 50, status: "in_progress" }],
                recent_activity: [{ exercise_id: "e1", title: "   ", module: "sale", hints_used: 0, mastery_level: "mastered" }],
            },
        });
        expect(student.overall.completion_pct).toBe(60);
        expect(student.modules[0].label).toBe("Ventas");
        expect(student.recent_activity[0].title).toBe("Exercise");
        expect(student.recent_activity[0].mastery_level).toBe("mastered");

        // Backend returns { completed, mastered, total, frictions, status } without `pct`
        const team = normalizeTeamAdoptionDashboard({
            days: 30,
            kpis: { global_adoption_pct: 72, ready_users_count: 14, total_users_count: 18, autonomous_mastery_pct: 65, frictions_resolved_count: 11 },
            modules: [{ module: "crm", label: "CRM", total_available: 4 }],
            team_matrix: [
                {
                    user_login: "ana",
                    user_name: "Ana",
                    overall_pct: 85,
                    readiness_status: "ready",
                    modules: {
                        crm: { completed: 3, mastered: 2, total: 4, frictions: 0, status: "in_progress" },
                    },
                },
            ],
            friction_bottlenecks: [{ module: "stock", module_label: "Inventario", topic: "Picking", blocks_count: 5, affected_users_count: 3 }],
            ai_recommendation: "Asignar repaso guiado de Inventario",
        });
        expect(team.kpis.global_adoption_pct).toBe(72);
        expect(team.team_matrix[0].readiness_status).toBe("ready");
        expect(team.team_matrix[0].modules.crm.pct).toBe(75);
        expect(team.team_matrix[0].modules.crm.completed).toBe(3);
        expect(team.team_matrix[0].modules.crm.total).toBe(4);
        // Null-prototype map prevents Object.prototype key collisions
        expect(team.team_matrix[0].modules.toString).toBeUndefined();
        expect(team.friction_bottlenecks[0].blocks_count).toBe(5);
    });

    it("detects open_progress_tab actions, maps status classes, and builds safe export URLs", () => {
        expect(isOpenProgressTabAction({ id: "open_progress_tab", message: "open_progress_tab" })).toBe(true);
        expect(isOpenProgressTabAction({ id: "continue", message: "Crear presupuesto" })).toBe(false);
        expect(getProgressStatusBadgeClass("mastered")).toBe("is-success");
        expect(getProgressStatusBadgeClass("needs_support")).toBe("is-danger");
        expect(buildTeamExportUrl({ days: 999, role: "sales manager" })).toBe(
            "/ai_chat/progress/team/export?days=365&role=sales+manager"
        );
    });

    it("enforces caps, malformed item filtering, and status-preserving mastery fallback", () => {
        const card = extractProgressCard({
            progress_card: {
                title: "Resumen",
                modules: [
                    null,
                    "bad",
                    ...Array.from({ length: 8 }, (_, i) => ({
                        module: `m${i}`,
                        label: `Mod ${i}`,
                        completed_count: 1,
                        total_available: 2,
                        completion_pct: 50,
                        status: "in_progress",
                    })),
                ],
                recent_activity: [
                    null,
                    {
                        exercise_id: "ex_inprog",
                        title: "   ",
                        module: "sale",
                        status: "in_progress",
                        mastery_level: "",
                        duration_label: "",
                        hints_used: -3,
                    },
                    ...Array.from({ length: 6 }, (_, i) => ({
                        exercise_id: `ex_${i}`,
                        title: `Exercise ${i}`,
                        module: "crm",
                        status: "completed",
                        mastery_level: "mastered",
                        duration_label: "1m 00s",
                        hints_used: i,
                    })),
                ],
            },
        });
        expect(card.modules).toHaveLength(6);
        expect(card.recent_activity).toHaveLength(5);
        expect(card.total_time_label).toBe("—");
        expect(card.recent_activity[0].title).toBe("Exercise");
        expect(card.recent_activity[0].status).toBe("in_progress");
        expect(card.recent_activity[0].mastery_level).toBe("in_progress");
        expect(card.recent_activity[0].duration_label).toBe("—");
        expect(card.recent_activity[0].hints_used).toBe(0);

        const summary = normalizeStudentProgressSummary({
            data: {
                overall: { completed_count: 1, total_available: 4, total_time_label: "4m 20s" },
                recent_activity: [{ exercise_id: "e2", status: "in_progress" }],
            },
        });
        expect(summary.overall.total_time_label).toBe("4m 20s");
        expect(summary.recent_activity[0].mastery_level).toBe("in_progress");
    });
});
