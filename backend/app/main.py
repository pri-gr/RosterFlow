from fastapi import Depends, FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.routes import auth, coverage, employees, health, organisation, reports, schedule, system, timeoff
from app.api.deps import get_current_admin
from app.core.config import settings

app = FastAPI(
    title=settings.app_name,
    version="0.4.0",
    description="RosterFlow workforce management API with administrator authentication, organisation, people, schedules, time off, coverage and reports.",
)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["Content-Disposition"],
)
app.include_router(health.router, tags=["Health"])
app.include_router(auth.router)
for module in (organisation, employees, schedule, timeoff, coverage, reports, system):
    app.include_router(module.router, dependencies=[Depends(get_current_admin)])


@app.get("/", tags=["Root"])
def root():
    return {"application": "RosterFlow", "status": "running", "version": "0.4.0", "docs": "/docs"}
