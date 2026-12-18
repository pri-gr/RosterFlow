"""Roster revisions, shifts, time off, audit events and settings."""
from datetime import date, datetime, time

from sqlalchemy import JSON, Boolean, Date, DateTime, ForeignKey, Integer, String, Text, Time, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.session import Base
from app.models.phase2 import TimestampMixin, utcnow


class RosterRevision(TimestampMixin, Base):
    """One revision of one week's roster.

    status: Draft -> Validated -> Published -> Superseded.  Published and Superseded
    revisions are immutable history.  `open_flag` is 1 while a revision is Draft or
    Validated and NULL otherwise; with the unique key on (week_start, open_flag) this
    guarantees at most one open draft per week even under concurrent requests.
    """
    __tablename__ = "roster_revisions"
    __table_args__ = (UniqueConstraint("week_start", "open_flag", name="uq_revision_open_week"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    week_start: Mapped[date] = mapped_column(Date, index=True)
    version_no: Mapped[int] = mapped_column(Integer, index=True)
    status: Mapped[str] = mapped_column(String(12), default="Draft", index=True)
    open_flag: Mapped[int | None] = mapped_column(Integer, nullable=True)
    base_revision_id: Mapped[int | None] = mapped_column(ForeignKey("roster_revisions.id"), nullable=True)
    note: Mapped[str | None] = mapped_column(String(500), nullable=True)
    changes_count: Mapped[int] = mapped_column(Integer, default=0)
    created_by: Mapped[str] = mapped_column(String(120))
    last_edited_by: Mapped[str | None] = mapped_column(String(120), nullable=True)
    validated_by: Mapped[str | None] = mapped_column(String(120), nullable=True)
    validated_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    published_by: Mapped[str | None] = mapped_column(String(120), nullable=True)
    published_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    seed_key: Mapped[str | None] = mapped_column(String(40), unique=True, nullable=True)
    shifts: Mapped[list["Shift"]] = relationship(back_populates="revision", cascade="all, delete-orphan")


class Shift(TimestampMixin, Base):
    __tablename__ = "shifts"
    id: Mapped[int] = mapped_column(primary_key=True)
    revision_id: Mapped[int] = mapped_column(ForeignKey("roster_revisions.id", ondelete="CASCADE"), index=True)
    employee_id: Mapped[int | None] = mapped_column(ForeignKey("employees.id"), nullable=True, index=True)
    shift_date: Mapped[date] = mapped_column(Date, index=True)
    shift_type: Mapped[str] = mapped_column(String(10))  # Morning/General/Evening/Night/Custom
    start_time: Mapped[time] = mapped_column(Time)
    end_time: Mapped[time] = mapped_column(Time)  # end <= start means the shift ends the next day
    break_minutes: Mapped[int] = mapped_column(Integer, default=30)
    team_id: Mapped[int | None] = mapped_column(ForeignKey("teams.id"), nullable=True)
    pod_id: Mapped[int | None] = mapped_column(ForeignKey("pods.id"), nullable=True)
    brand_id: Mapped[int] = mapped_column(ForeignKey("brands.id"))
    process_id: Mapped[int] = mapped_column(ForeignKey("processes.id"))
    notes: Mapped[str | None] = mapped_column(String(500), nullable=True)
    source_shift_id: Mapped[int | None] = mapped_column(ForeignKey("shifts.id", ondelete="SET NULL"), nullable=True)
    seed_key: Mapped[str | None] = mapped_column(String(40), unique=True, nullable=True)
    revision: Mapped["RosterRevision"] = relationship(back_populates="shifts")


class TimeOffRequest(TimestampMixin, Base):
    __tablename__ = "time_off_requests"
    id: Mapped[int] = mapped_column(primary_key=True)
    employee_id: Mapped[int] = mapped_column(ForeignKey("employees.id"), index=True)
    start_date: Mapped[date] = mapped_column(Date)
    end_date: Mapped[date] = mapped_column(Date)
    leave_type: Mapped[str] = mapped_column(String(20))
    status: Mapped[str] = mapped_column(String(10), default="Pending", index=True)
    reason: Mapped[str | None] = mapped_column(String(500), nullable=True)
    requested_on: Mapped[date] = mapped_column(Date)
    decided_by: Mapped[str | None] = mapped_column(String(120), nullable=True)
    decided_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    decision_note: Mapped[str | None] = mapped_column(String(500), nullable=True)
    seed_key: Mapped[str | None] = mapped_column(String(40), unique=True, nullable=True)
    events: Mapped[list["TimeOffEvent"]] = relationship(
        back_populates="request", cascade="all, delete-orphan", order_by="TimeOffEvent.id")


class TimeOffEvent(Base):
    """Append-only decision history for a leave request."""
    __tablename__ = "time_off_events"
    id: Mapped[int] = mapped_column(primary_key=True)
    request_id: Mapped[int] = mapped_column(ForeignKey("time_off_requests.id", ondelete="CASCADE"), index=True)
    occurred_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    actor: Mapped[str] = mapped_column(String(120))
    action: Mapped[str] = mapped_column(String(200))
    note: Mapped[str | None] = mapped_column(String(500), nullable=True)
    request: Mapped["TimeOffRequest"] = relationship(back_populates="events")


class AuditEvent(Base):
    __tablename__ = "audit_events"
    id: Mapped[int] = mapped_column(primary_key=True)
    occurred_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, index=True)
    actor: Mapped[str] = mapped_column(String(120))
    kind: Mapped[str] = mapped_column(String(10), index=True)  # shift|leave|publish|people|config
    event: Mapped[str] = mapped_column(String(120))
    action: Mapped[str] = mapped_column(String(200), default="")
    target: Mapped[str] = mapped_column(String(300), default="")
    detail: Mapped[str | None] = mapped_column(Text, nullable=True)
    entity_type: Mapped[str | None] = mapped_column(String(30), nullable=True)
    entity_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    employee_id: Mapped[int | None] = mapped_column(ForeignKey("employees.id", ondelete="SET NULL"), nullable=True, index=True)
    ip: Mapped[str | None] = mapped_column(String(45), nullable=True)
    seed_key: Mapped[str | None] = mapped_column(String(40), unique=True, nullable=True)


class AppSetting(Base):
    __tablename__ = "app_settings"
    key: Mapped[str] = mapped_column(String(60), primary_key=True)
    value: Mapped[dict | list | str | int | bool | None] = mapped_column(JSON)
    updated_by: Mapped[str | None] = mapped_column(String(120), nullable=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow)
