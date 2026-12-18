"""Organisation and workforce models (teams, pods, brands, processes, employees)."""
from datetime import date, datetime

from sqlalchemy import JSON, Boolean, Column, Date, DateTime, ForeignKey, Integer, String, Table, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.session import Base


def utcnow() -> datetime:
    return datetime.utcnow().replace(microsecond=0)


class TimestampMixin:
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow)


employee_brands = Table(
    "employee_brand_authorizations", Base.metadata,
    Column("employee_id", ForeignKey("employees.id", ondelete="CASCADE"), primary_key=True),
    Column("brand_id", ForeignKey("brands.id", ondelete="CASCADE"), primary_key=True),
)
employee_processes = Table(
    "employee_process_qualifications", Base.metadata,
    Column("employee_id", ForeignKey("employees.id", ondelete="CASCADE"), primary_key=True),
    Column("process_id", ForeignKey("processes.id", ondelete="CASCADE"), primary_key=True),
)


class Team(TimestampMixin, Base):
    __tablename__ = "teams"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(100), unique=True)
    description: Mapped[str | None] = mapped_column(String(500), nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    pods: Mapped[list["Pod"]] = relationship(back_populates="team")


class Pod(TimestampMixin, Base):
    __tablename__ = "pods"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(100), unique=True)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    # Nullable only so legacy Phase 1/2 rows survive migration; the API requires a team.
    team_id: Mapped[int | None] = mapped_column(ForeignKey("teams.id"), nullable=True)
    team: Mapped["Team | None"] = relationship(back_populates="pods")
    employees: Mapped[list["Employee"]] = relationship(back_populates="pod")


class Brand(TimestampMixin, Base):
    __tablename__ = "brands"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(120), unique=True)
    code: Mapped[str] = mapped_column(String(20), unique=True)
    description: Mapped[str | None] = mapped_column(String(500), nullable=True)
    region: Mapped[str] = mapped_column(String(80), default="Not set")
    color: Mapped[str] = mapped_column(String(30), default="chart-1")
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    processes: Mapped[list["Process"]] = relationship(back_populates="brand")


class Process(TimestampMixin, Base):
    __tablename__ = "processes"
    __table_args__ = (UniqueConstraint("brand_id", "name", name="uq_process_brand_name"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(120))
    description: Mapped[str | None] = mapped_column(String(500), nullable=True)
    brand_id: Mapped[int | None] = mapped_column(ForeignKey("brands.id"), nullable=True)
    required_staff: Mapped[int] = mapped_column(Integer, default=1)
    # 'answer' = "X% within Y seconds"; 'tat' = turnaround time in hours.
    service_goal_type: Mapped[str] = mapped_column(String(10), default="answer")
    service_goal_percent: Mapped[int | None] = mapped_column(Integer, nullable=True)
    service_goal_seconds: Mapped[int | None] = mapped_column(Integer, nullable=True)
    turnaround_hours: Mapped[int | None] = mapped_column(Integer, nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    brand: Mapped["Brand | None"] = relationship(back_populates="processes")


class Employee(TimestampMixin, Base):
    __tablename__ = "employees"
    id: Mapped[int] = mapped_column(primary_key=True)
    employee_code: Mapped[str] = mapped_column(String(40), unique=True, index=True)
    full_name: Mapped[str] = mapped_column(String(120))
    email: Mapped[str] = mapped_column(String(255), unique=True, index=True)
    phone: Mapped[str | None] = mapped_column(String(40), nullable=True)
    designation: Mapped[str] = mapped_column(String(100), default="Associate")
    employment_status: Mapped[str] = mapped_column(String(20), default="Active")
    contract_hours: Mapped[int] = mapped_column(Integer, default=40)
    availability: Mapped[str] = mapped_column(String(40), default="Full-time")
    location: Mapped[str | None] = mapped_column(String(80), nullable=True)
    joined_on: Mapped[date | None] = mapped_column(Date, nullable=True)
    skills: Mapped[list | None] = mapped_column(JSON, nullable=True)
    comp_off_balance: Mapped[int] = mapped_column(Integer, default=0)
    annual_balance: Mapped[int] = mapped_column(Integer, default=0)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    team_id: Mapped[int | None] = mapped_column(ForeignKey("teams.id"), nullable=True)
    pod_id: Mapped[int | None] = mapped_column(ForeignKey("pods.id"), nullable=True)
    home_brand_id: Mapped[int | None] = mapped_column(ForeignKey("brands.id"), nullable=True)
    team: Mapped["Team | None"] = relationship(foreign_keys=[team_id])
    pod: Mapped["Pod | None"] = relationship(back_populates="employees")
    home_brand: Mapped["Brand | None"] = relationship(foreign_keys=[home_brand_id])
    authorized_brands: Mapped[list["Brand"]] = relationship(secondary=employee_brands)
    qualified_processes: Mapped[list["Process"]] = relationship(secondary=employee_processes)
