import os
from pathlib import Path

from fastapi import FastAPI, HTTPException, Query
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from app.database import init_database
from app.models import BulkUpdate, ServiceUpdate
from app.repositories import SQLiteServiceRepository


BASE_DIR = Path(__file__).resolve().parent.parent
STATIC_DIR = BASE_DIR / "static"

app = FastAPI(title="Routine Automation", version="0.1.0")
repository = SQLiteServiceRepository()


@app.on_event("startup")
def startup() -> None:
    init_database()


@app.get("/api/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@app.get("/api/productions")
def productions() -> list[dict]:
    return repository.list_productions()


@app.get("/api/services")
def services(
    status: str | None = Query(default=None),
    search: str | None = Query(default=None),
) -> list[dict]:
    return repository.list_services(status=status, search=search)


@app.patch("/api/services/{service_id}")
def update_service(service_id: int, update: ServiceUpdate) -> dict:
    try:
        return repository.update_service(
            service_id=service_id,
            status=update.status,
            target_date=update.target_date,
        )
    except LookupError as error:
        raise HTTPException(status_code=404, detail=str(error)) from error


@app.post("/api/services/bulk")
def bulk_update(update: BulkUpdate) -> dict[str, int]:
    count = repository.bulk_update(
        ids=update.ids,
        status=update.status,
        target_date=update.target_date,
    )
    return {"updated": count}


@app.get("/api/changelog")
def changelog() -> list[dict]:
    return repository.list_changes()


app.mount("/static", StaticFiles(directory=STATIC_DIR), name="static")


@app.get("/")
def index() -> FileResponse:
    return FileResponse(STATIC_DIR / "index.html")
