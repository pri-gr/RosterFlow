"""Add roster revisions, shifts, time off, audit events, settings and employee profile fields.

Revision ID: 0003_phase3
Revises: 0002_phase2

Non-destructive: existing rows are kept; new NOT NULL columns have server defaults.
"""
from alembic import op
import sqlalchemy as sa

revision = "0003_phase3"
down_revision = "0002_phase2"
branch_labels = None
depends_on = None


def upgrade():
    # --- processes: support turnaround-time (TAT) goals alongside "X% in Y seconds" goals
    op.add_column("processes", sa.Column("service_goal_type", sa.String(10), nullable=False, server_default="answer"))
    op.add_column("processes", sa.Column("turnaround_hours", sa.Integer(), nullable=True))
    op.alter_column("processes", "service_goal_percent", existing_type=sa.Integer(), nullable=True, existing_server_default="80")
    op.alter_column("processes", "service_goal_seconds", existing_type=sa.Integer(), nullable=True, existing_server_default="20")

    # --- employees: profile + home team
    op.add_column("employees", sa.Column("employment_status", sa.String(20), nullable=False, server_default="Active"))
    op.add_column("employees", sa.Column("location", sa.String(80), nullable=True))
    op.add_column("employees", sa.Column("joined_on", sa.Date(), nullable=True))
    op.add_column("employees", sa.Column("skills", sa.JSON(), nullable=True))
    op.add_column("employees", sa.Column("comp_off_balance", sa.Integer(), nullable=False, server_default="0"))
    op.add_column("employees", sa.Column("annual_balance", sa.Integer(), nullable=False, server_default="0"))
    op.add_column("employees", sa.Column("team_id", sa.Integer(), nullable=True))
    op.create_foreign_key("fk_employees_team_id_teams", "employees", "teams", ["team_id"], ["id"])

    # --- roster revisions
    op.create_table(
        "roster_revisions",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("week_start", sa.Date(), nullable=False),
        sa.Column("version_no", sa.Integer(), nullable=False),
        sa.Column("status", sa.String(12), nullable=False),
        sa.Column("open_flag", sa.Integer(), nullable=True),
        sa.Column("base_revision_id", sa.Integer(), sa.ForeignKey("roster_revisions.id"), nullable=True),
        sa.Column("note", sa.String(500), nullable=True),
        sa.Column("changes_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("created_by", sa.String(120), nullable=False),
        sa.Column("last_edited_by", sa.String(120), nullable=True),
        sa.Column("validated_by", sa.String(120), nullable=True),
        sa.Column("validated_at", sa.DateTime(), nullable=True),
        sa.Column("published_by", sa.String(120), nullable=True),
        sa.Column("published_at", sa.DateTime(), nullable=True),
        sa.Column("seed_key", sa.String(40), nullable=True, unique=True),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.UniqueConstraint("week_start", "open_flag", name="uq_revision_open_week"),
    )
    op.create_index("ix_roster_revisions_week_start", "roster_revisions", ["week_start"])
    op.create_index("ix_roster_revisions_version_no", "roster_revisions", ["version_no"])
    op.create_index("ix_roster_revisions_status", "roster_revisions", ["status"])

    op.create_table(
        "shifts",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("revision_id", sa.Integer(), sa.ForeignKey("roster_revisions.id", ondelete="CASCADE"), nullable=False),
        sa.Column("employee_id", sa.Integer(), sa.ForeignKey("employees.id"), nullable=True),
        sa.Column("shift_date", sa.Date(), nullable=False),
        sa.Column("shift_type", sa.String(10), nullable=False),
        sa.Column("start_time", sa.Time(), nullable=False),
        sa.Column("end_time", sa.Time(), nullable=False),
        sa.Column("break_minutes", sa.Integer(), nullable=False, server_default="30"),
        sa.Column("team_id", sa.Integer(), sa.ForeignKey("teams.id"), nullable=True),
        sa.Column("pod_id", sa.Integer(), sa.ForeignKey("pods.id"), nullable=True),
        sa.Column("brand_id", sa.Integer(), sa.ForeignKey("brands.id"), nullable=False),
        sa.Column("process_id", sa.Integer(), sa.ForeignKey("processes.id"), nullable=False),
        sa.Column("notes", sa.String(500), nullable=True),
        sa.Column("source_shift_id", sa.Integer(), sa.ForeignKey("shifts.id", ondelete="SET NULL"), nullable=True),
        sa.Column("seed_key", sa.String(40), nullable=True, unique=True),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
    )
    op.create_index("ix_shifts_revision_id", "shifts", ["revision_id"])
    op.create_index("ix_shifts_employee_id", "shifts", ["employee_id"])
    op.create_index("ix_shifts_shift_date", "shifts", ["shift_date"])

    op.create_table(
        "time_off_requests",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("employee_id", sa.Integer(), sa.ForeignKey("employees.id"), nullable=False),
        sa.Column("start_date", sa.Date(), nullable=False),
        sa.Column("end_date", sa.Date(), nullable=False),
        sa.Column("leave_type", sa.String(20), nullable=False),
        sa.Column("status", sa.String(10), nullable=False, server_default="Pending"),
        sa.Column("reason", sa.String(500), nullable=True),
        sa.Column("requested_on", sa.Date(), nullable=False),
        sa.Column("decided_by", sa.String(120), nullable=True),
        sa.Column("decided_at", sa.DateTime(), nullable=True),
        sa.Column("decision_note", sa.String(500), nullable=True),
        sa.Column("seed_key", sa.String(40), nullable=True, unique=True),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
    )
    op.create_index("ix_time_off_requests_employee_id", "time_off_requests", ["employee_id"])
    op.create_index("ix_time_off_requests_status", "time_off_requests", ["status"])

    op.create_table(
        "time_off_events",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("request_id", sa.Integer(), sa.ForeignKey("time_off_requests.id", ondelete="CASCADE"), nullable=False),
        sa.Column("occurred_at", sa.DateTime(), nullable=False),
        sa.Column("actor", sa.String(120), nullable=False),
        sa.Column("action", sa.String(200), nullable=False),
        sa.Column("note", sa.String(500), nullable=True),
    )
    op.create_index("ix_time_off_events_request_id", "time_off_events", ["request_id"])

    op.create_table(
        "audit_events",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("occurred_at", sa.DateTime(), nullable=False),
        sa.Column("actor", sa.String(120), nullable=False),
        sa.Column("kind", sa.String(10), nullable=False),
        sa.Column("event", sa.String(120), nullable=False),
        sa.Column("action", sa.String(200), nullable=False, server_default=""),
        sa.Column("target", sa.String(300), nullable=False, server_default=""),
        sa.Column("detail", sa.Text(), nullable=True),
        sa.Column("entity_type", sa.String(30), nullable=True),
        sa.Column("entity_id", sa.Integer(), nullable=True),
        sa.Column("employee_id", sa.Integer(), sa.ForeignKey("employees.id", ondelete="SET NULL"), nullable=True),
        sa.Column("ip", sa.String(45), nullable=True),
        sa.Column("seed_key", sa.String(40), nullable=True, unique=True),
    )
    op.create_index("ix_audit_events_occurred_at", "audit_events", ["occurred_at"])
    op.create_index("ix_audit_events_kind", "audit_events", ["kind"])
    op.create_index("ix_audit_events_employee_id", "audit_events", ["employee_id"])

    op.create_table(
        "app_settings",
        sa.Column("key", sa.String(60), primary_key=True),
        sa.Column("value", sa.JSON(), nullable=True),
        sa.Column("updated_by", sa.String(120), nullable=True),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
    )


def downgrade():
    for table in ["app_settings", "audit_events", "time_off_events", "time_off_requests", "shifts", "roster_revisions"]:
        op.drop_table(table)
    op.drop_constraint("fk_employees_team_id_teams", "employees", type_="foreignkey")
    for col in ["team_id", "annual_balance", "comp_off_balance", "skills", "joined_on", "location", "employment_status"]:
        op.drop_column("employees", col)
    op.alter_column("processes", "service_goal_seconds", existing_type=sa.Integer(), nullable=False, server_default="20")
    op.alter_column("processes", "service_goal_percent", existing_type=sa.Integer(), nullable=False, server_default="80")
    op.drop_column("processes", "turnaround_hours")
    op.drop_column("processes", "service_goal_type")
