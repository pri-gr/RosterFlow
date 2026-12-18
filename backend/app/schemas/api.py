"""Request schemas (server-side validation).  Response bodies are plain JSON documented in docs/API.md."""
from __future__ import annotations

import datetime as dt
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

ShiftType = Literal["Morning", "General", "Evening", "Night", "Custom"]
LeaveType = Literal["Annual", "Sick", "Casual", "Comp-off", "Unavailable"]
Availability = Literal["Full-time", "Part-time", "Weekdays only", "No nights"]
EmploymentStatus = Literal["Active", "Probation", "On leave", "Inactive"]


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


def _blank_to_none(v):
    return None if isinstance(v, str) and not v.strip() else v


# ---------------------------------------------------------------- organisation
class TeamIn(Strict):
    name: str = Field(min_length=2, max_length=100)
    description: str | None = Field(default=None, max_length=500)


class TeamUpdate(Strict):
    name: str | None = Field(default=None, min_length=2, max_length=100)
    description: str | None = Field(default=None, max_length=500)
    is_active: bool | None = None


class PodIn(Strict):
    name: str = Field(min_length=2, max_length=100)
    team_id: int = Field(description="Parent team (required)")


class PodUpdate(Strict):
    name: str | None = Field(default=None, min_length=2, max_length=100)
    team_id: int | None = None
    is_active: bool | None = None


class BrandIn(Strict):
    name: str = Field(min_length=2, max_length=120)
    code: str = Field(min_length=2, max_length=20)
    description: str | None = Field(default=None, max_length=500)
    region: str = Field(default="Not set", max_length=80)
    color: str = Field(default="chart-1", max_length=30)

    @field_validator("code")
    @classmethod
    def upper(cls, v):
        return v.upper()


class BrandUpdate(Strict):
    name: str | None = Field(default=None, min_length=2, max_length=120)
    code: str | None = Field(default=None, min_length=2, max_length=20)
    description: str | None = Field(default=None, max_length=500)
    region: str | None = Field(default=None, max_length=80)
    color: str | None = Field(default=None, max_length=30)
    is_active: bool | None = None

    @field_validator("code")
    @classmethod
    def upper(cls, v):
        return v.upper() if v else v


class _Goal(Strict):
    service_goal_type: Literal["answer", "tat"] = "answer"
    service_goal_percent: int | None = Field(default=80, ge=1, le=100)
    service_goal_seconds: int | None = Field(default=20, ge=1, le=36000)
    turnaround_hours: int | None = Field(default=None, ge=1, le=720)


class ProcessIn(_Goal):
    name: str = Field(min_length=2, max_length=120)
    brand_id: int = Field(description="Parent brand (required)")
    description: str | None = Field(default=None, max_length=500)
    required_staff: int = Field(default=1, ge=0, le=500)

    @model_validator(mode="after")
    def goal_fields(self):
        if self.service_goal_type == "tat":
            if not self.turnaround_hours:
                raise ValueError("turnaround_hours is required for a turnaround-time goal")
            self.service_goal_percent = self.service_goal_seconds = None
        else:
            self.turnaround_hours = None
            if self.service_goal_percent is None or self.service_goal_seconds is None:
                raise ValueError("service_goal_percent and service_goal_seconds are required")
        return self


class ProcessUpdate(Strict):
    name: str | None = Field(default=None, min_length=2, max_length=120)
    brand_id: int | None = None
    description: str | None = Field(default=None, max_length=500)
    required_staff: int | None = Field(default=None, ge=0, le=500)
    service_goal_type: Literal["answer", "tat"] | None = None
    service_goal_percent: int | None = Field(default=None, ge=1, le=100)
    service_goal_seconds: int | None = Field(default=None, ge=1, le=36000)
    turnaround_hours: int | None = Field(default=None, ge=1, le=720)
    is_active: bool | None = None


# ---------------------------------------------------------------- employees
class EmployeeIn(Strict):
    employee_code: str = Field(min_length=2, max_length=40)
    full_name: str = Field(min_length=2, max_length=120)
    email: str = Field(max_length=255, pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
    phone: str | None = Field(default=None, max_length=40)
    designation: str = Field(default="Associate", min_length=2, max_length=100)
    employment_status: EmploymentStatus = "Active"
    contract_hours: int = Field(default=40, ge=1, le=80)
    availability: Availability = "Full-time"
    location: str | None = Field(default=None, max_length=80)
    joined_on: dt.date | None = None
    skills: list[str] = Field(default_factory=list, max_length=30)
    team_id: int | None = None
    pod_id: int | None = None
    home_brand_id: int | None = None
    authorized_brand_ids: list[int] = Field(default_factory=list)
    qualified_process_ids: list[int] = Field(default_factory=list)

    _blank = field_validator("phone", "location", mode="before")(_blank_to_none)


class EmployeeUpdate(Strict):
    employee_code: str | None = Field(default=None, min_length=2, max_length=40)
    full_name: str | None = Field(default=None, min_length=2, max_length=120)
    email: str | None = Field(default=None, max_length=255, pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
    phone: str | None = Field(default=None, max_length=40)
    designation: str | None = Field(default=None, min_length=2, max_length=100)
    employment_status: EmploymentStatus | None = None
    contract_hours: int | None = Field(default=None, ge=1, le=80)
    availability: Availability | None = None
    location: str | None = Field(default=None, max_length=80)
    joined_on: dt.date | None = None
    skills: list[str] | None = Field(default=None, max_length=30)
    team_id: int | None = None
    pod_id: int | None = None
    home_brand_id: int | None = None


class AccessIn(Strict):
    authorized_brand_ids: list[int] = Field(default_factory=list)
    qualified_process_ids: list[int] = Field(default_factory=list)


# ---------------------------------------------------------------- shifts
class _ShiftTimes(Strict):
    @staticmethod
    def check_times(start, end):
        if start is not None and end is not None and start == end:
            raise ValueError("Start and end time cannot be the same")


class ShiftIn(_ShiftTimes):
    employee_id: int | None = Field(default=None, description="Null creates an open (unassigned) shift")
    date: dt.date
    shift_type: ShiftType = "General"
    start_time: dt.time
    end_time: dt.time = Field(description="If not after start_time the shift ends the next day (overnight)")
    break_minutes: int = Field(default=30, ge=0, le=240)
    team_id: int | None = None
    pod_id: int | None = None
    brand_id: int
    process_id: int
    notes: str | None = Field(default=None, max_length=500)

    _blank = field_validator("notes", mode="before")(_blank_to_none)

    @model_validator(mode="after")
    def times(self):
        self.check_times(self.start_time, self.end_time)
        return self


class ShiftUpdate(_ShiftTimes):
    employee_id: int | None = None
    unassign: bool = Field(default=False, description="Set true to make the shift open (employee_id null)")
    date: dt.date | None = None
    shift_type: ShiftType | None = None
    start_time: dt.time | None = None
    end_time: dt.time | None = None
    break_minutes: int | None = Field(default=None, ge=0, le=240)
    team_id: int | None = None
    pod_id: int | None = None
    clear_pod: bool = False
    brand_id: int | None = None
    process_id: int | None = None
    notes: str | None = Field(default=None, max_length=500)


class ShiftProposal(Strict):
    """A drag-and-drop proposal: where the shift would land.  Nothing is saved."""
    employee_id: int | None = None
    unassign: bool = False
    date: dt.date | None = None
    start_time: dt.time | None = None
    end_time: dt.time | None = None


class RosterAction(Strict):
    note: str | None = Field(default=None, max_length=500)
    confirm: bool = Field(default=False, description="Must be true to publish")


# ---------------------------------------------------------------- time off
class LeaveIn(Strict):
    employee_id: int
    start_date: dt.date
    end_date: dt.date
    leave_type: LeaveType
    reason: str | None = Field(default=None, max_length=500)

    @model_validator(mode="after")
    def order(self):
        if self.end_date < self.start_date:
            raise ValueError("end_date cannot be before start_date")
        return self


class LeaveDecision(Strict):
    decision: Literal["Approved", "Rejected"]
    note: str | None = Field(default=None, max_length=500)


class LeaveReschedule(Strict):
    start_date: dt.date
    end_date: dt.date
    note: str | None = Field(default=None, max_length=500)

    @model_validator(mode="after")
    def order(self):
        if self.end_date < self.start_date:
            raise ValueError("end_date cannot be before start_date")
        return self


# ---------------------------------------------------------------- settings
class RulesUpdate(Strict):
    rules: dict[str, bool] | None = None
    min_rest_hours: int | None = Field(default=None, ge=0, le=24)
    max_daily_hours: int | None = Field(default=None, ge=1, le=24)
    max_weekly_hours: int | None = Field(default=None, ge=1, le=120)
    coverage_target: int | None = Field(default=None, ge=1, le=100)
