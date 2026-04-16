"""
Pipeline API.
Accepts EHR file uploads and triggers the ETL pipeline.
Also exposes pipeline status and processing history.
"""
import shutil
import uuid
from pathlib import Path
from fastapi import APIRouter, Depends, UploadFile, File, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, func
import asyncio

from app.database import get_db
from app.config import settings
from app.models import Patient, AuditLog

router = APIRouter()


@router.post("/upload")
async def upload_ehr_file(
    file: UploadFile = File(...),
    db: AsyncSession = Depends(get_db),
):
    """
    Accept an EHR export file (CSV or FHIR JSON).
    Saves to the watch directory and triggers the pipeline worker.
    """
    allowed = {".csv", ".json"}
    suffix  = Path(file.filename or "").suffix.lower()
    if suffix not in allowed:
        raise HTTPException(400, f"Unsupported file type: {suffix}. Allowed: {allowed}")

    # Save to watch dir with unique prefix to avoid collisions
    unique_name = f"{uuid.uuid4().hex[:8]}_{file.filename}"
    dest = Path(settings.WATCH_DIR) / unique_name
    dest.parent.mkdir(parents=True, exist_ok=True)

    with dest.open("wb") as f:
        shutil.copyfileobj(file.file, f)

    # Log the upload
    db.add(AuditLog(
        action="pipeline_upload",
        resource="file",
        detail={"filename": file.filename, "saved_as": unique_name, "size": dest.stat().st_size},
    ))
    await db.commit()

    # Trigger pipeline async (don't block the response)
    asyncio.create_task(_run_pipeline(unique_name))

    return {
        "status":   "queued",
        "filename": unique_name,
        "message":  "File queued for processing. Results will appear in the dashboard within minutes.",
    }


@router.get("/status")
async def pipeline_status(db: AsyncSession = Depends(get_db)):
    """Current pipeline and data freshness stats."""
    watch_dir     = Path(settings.WATCH_DIR)
    processed_dir = watch_dir.parent / "processed"
    failed_dir    = watch_dir.parent / "failed"

    queued    = len(list(watch_dir.glob("*")))     if watch_dir.exists()     else 0
    processed = len(list(processed_dir.glob("*"))) if processed_dir.exists() else 0
    failed    = len(list(failed_dir.glob("*")))    if failed_dir.exists()    else 0

    total_patients = await db.scalar(select(func.count(Patient.id)))
    last_scored    = await db.scalar(
        select(func.max(Patient.score_updated_at))
    )

    return {
        "queue_depth":    queued,
        "processed_total":processed,
        "failed_total":   failed,
        "total_patients": total_patients,
        "last_scored_at": last_scored.isoformat() if last_scored else None,
    }


async def _run_pipeline(filename: str):
    """Run pipeline worker on a single file asynchronously."""
    from app.pipeline.worker import PipelineWorker
    import os
    worker = PipelineWorker(
        watch_dir=settings.WATCH_DIR,
        processed_dir=str(Path(settings.WATCH_DIR).parent / "processed"),
        failed_dir=str(Path(settings.WATCH_DIR).parent / "failed"),
    )
    fp = Path(settings.WATCH_DIR) / filename
    if fp.exists():
        await worker._process_file(fp)
