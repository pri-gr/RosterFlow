"""Plain-dict serializers shared by routes."""
from app.models import Brand, Employee, Pod, Process, Team


def sla_label(p: Process) -> str:
    if p.service_goal_type == "tat":
        return f"{p.turnaround_hours}h TAT"
    return f"{p.service_goal_percent}/{p.service_goal_seconds}"


def sla_text(p: Process) -> str:
    if p.service_goal_type == "tat":
        return f"Resolved within {p.turnaround_hours} hours"
    return f"{p.service_goal_percent}% within {p.service_goal_seconds} sec"


def team_out(t: Team, employee_count: int = 0) -> dict:
    return {"id": t.id, "name": t.name, "description": t.description, "is_active": t.is_active,
            "pod_count": len(t.pods), "employee_count": employee_count}


def pod_out(p: Pod, employee_count: int = 0) -> dict:
    return {"id": p.id, "name": p.name, "team_id": p.team_id, "team_name": p.team.name if p.team else None,
            "is_active": p.is_active, "employee_count": employee_count}


def brand_out(b: Brand, authorised_count: int = 0) -> dict:
    return {"id": b.id, "name": b.name, "code": b.code, "description": b.description, "region": b.region,
            "color": b.color, "is_active": b.is_active, "process_count": len(b.processes),
            "authorized_employee_count": authorised_count}


def process_out(p: Process, qualified_count: int = 0) -> dict:
    return {"id": p.id, "name": p.name, "brand_id": p.brand_id, "description": p.description,
            "required_staff": p.required_staff, "service_goal_type": p.service_goal_type,
            "service_goal_percent": p.service_goal_percent, "service_goal_seconds": p.service_goal_seconds,
            "turnaround_hours": p.turnaround_hours, "sla": sla_label(p), "sla_text": sla_text(p),
            "is_active": p.is_active, "qualified_employee_count": qualified_count}


def employee_out(e: Employee) -> dict:
    return {
        "id": e.id, "employee_code": e.employee_code, "full_name": e.full_name, "email": e.email, "phone": e.phone,
        "designation": e.designation, "employment_status": e.employment_status, "contract_hours": e.contract_hours,
        "availability": e.availability, "location": e.location,
        "joined_on": e.joined_on.isoformat() if e.joined_on else None, "skills": e.skills or [],
        "comp_off_balance": e.comp_off_balance, "annual_balance": e.annual_balance,
        "team_id": e.team_id, "pod_id": e.pod_id, "home_brand_id": e.home_brand_id,
        "authorized_brand_ids": sorted(b.id for b in e.authorized_brands),
        "qualified_process_ids": sorted(p.id for p in e.qualified_processes), "is_active": e.is_active,
    }
