from odoo import fields, models


class AiExerciseCompletion(models.Model):
    _name = "ai.exercise.completion"
    _description = "AI Tutor Exercise Completion"
    _order = "completed_at desc, id desc"

    user_id = fields.Many2one(
        "res.users",
        string="Learner",
        required=True,
        default=lambda self: self.env.user,
        index=True,
        ondelete="cascade",
    )
    user_login = fields.Char(
        string="Login",
        related="user_id.login",
        store=True,
        readonly=True,
        index=True,
    )
    exercise_id = fields.Char(
        string="Exercise ID",
        required=True,
        index=True,
    )
    exercise_title = fields.Char(
        string="Exercise",
        index=True,
    )
    module = fields.Char(
        string="App / Module",
        index=True,
    )
    duration_seconds = fields.Integer(
        string="Duration (s)",
    )
    completed_at = fields.Datetime(
        string="Completed At",
        required=True,
        default=fields.Datetime.now,
        index=True,
    )
