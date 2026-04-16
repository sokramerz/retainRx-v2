from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, and_, or_, func
from typing import Optional
from pydantic import BaseModel
from datetime import date

from app.database import get_db
from app.models import Patient, RiskLevel, OutreachContact
from app.services.model_service import predict, score_to_risk_level
from app.services.alert_engine import evaluate_all_rules

router = APIRouter()


# ── Pydantic schemas ──────────────────────────────────────────────────────────

class PatientSummary(BaseModel):
    id: int
    mrn: str
    name: str
    treatment_day: int
    risk_score_t14: Optional[float]
    risk_score_t0:  Optional[float]
    risk_level:     Optional[str]
    score_delta:    Optional[float]
    race:           Optional[str]
    sex:            Optional[str]
    top_risk_factor:Optional[str]
    open_alerts:    int
    last_contact:   Optional[str]

    class Config:
        from_attributes = True


class PatientDetail(BaseModel):
    id: int
    mrn: str
    first_name:     str
    last_name:      str
    dob:            date
    race:           Optional[str]
    sex:            Optional[str]
    initiation_date:date
    treatment_day:  int
    risk_score_t0:  Optional[float]
    risk_score_t14: Optional[float]
    risk_level:     Optional[str]
    has_insurance:  bool
    deprivation_index: Optional[float]
    fraction_poverty:  Optional[float]
    has_depression: bool
    has_anxiety:    bool
    has_alcohol_use:bool
    has_bipolar:    bool
    has_recent_acute: Optional[bool]
    visits_14d:     Optional[int]
    shap_values:    Optional[list]

    class Config:
        from_attributes = True


class OutreachLog(BaseModel):
    contact_type: str
    outcome: str
    notes:   Optional[str] = None


# ── Routes ────────────────────────────────────────────────────────────────────

@router.get("/", response_model=list[PatientSummary])
async def list_patients(
    risk_level: Optional[str] = Query(None),
    search:     Optional[str] = Query(None),
    site_id:    Optional[int] = Query(None),
    day_min:    Optional[int] = Query(None),
    day_max:    Optional[int] = Query(None),
    db: AsyncSession = Depends(get_db),
):
    q = select(Patient)

    if risk_level:
        q = q.where(Patient.risk_level == risk_level)
    if site_id:
        q = q.where(Patient.site_id == site_id)
    if day_min is not None:
        q = q.where(Patient.treatment_day >= day_min)
    if day_max is not None:
        q = q.where(Patient.treatment_day <= day_max)
    if search:
        term = f"%{search}%"
        q = q.where(or_(
            Patient.first_name.ilike(term),
            Patient.last_name.ilike(term),
            Patient.mrn.ilike(term),
        ))

    q = q.order_by(Patient.risk_score_t14.desc().nullslast())
    result = await db.scalars(q)
    patients = result.all()

    summaries = []
    for p in patients:
        open_alerts = len([a for a in p.alerts if a.status.value == "open"])
        last_contact = None
        if p.contacts:
            last_contact = max(p.contacts, key=lambda c: c.contacted_at).contacted_at.strftime("%b %d")

        shap = p.shap_values or []
        top_factor = shap[0]["label"] if shap else None

        # Score delta
        delta = None
        if p.risk_score_t14 and p.risk_score_t0:
            delta = round(p.risk_score_t14 - p.risk_score_t0, 3)

        summaries.append(PatientSummary(
            id=p.id, mrn=p.mrn,
            name=f"{p.first_name} {p.last_name}",
            treatment_day=p.treatment_day,
            risk_score_t14=p.risk_score_t14,
            risk_score_t0=p.risk_score_t0,
            risk_level=p.risk_level.value if p.risk_level else None,
            score_delta=delta,
            race=p.race, sex=p.sex,
            top_risk_factor=top_factor,
            open_alerts=open_alerts,
            last_contact=last_contact,
        ))

    return summaries


@router.get("/stats")
async def patient_stats(db: AsyncSession = Depends(get_db)):
    """Stat cards for Command Center and Patient Panel."""
    total    = await db.scalar(select(func.count(Patient.id)))
    critical = await db.scalar(select(func.count(Patient.id)).where(Patient.risk_level == RiskLevel.critical))
    high     = await db.scalar(select(func.count(Patient.id)).where(Patient.risk_level == RiskLevel.high))
    medium   = await db.scalar(select(func.count(Patient.id)).where(Patient.risk_level == RiskLevel.medium))
    low      = await db.scalar(select(func.count(Patient.id)).where(Patient.risk_level == RiskLevel.low))
    day14_due= await db.scalar(
        select(func.count(Patient.id)).where(
            and_(Patient.treatment_day == 14, Patient.risk_score_t14.is_(None))
        )
    )
    retained = await db.scalar(
        select(func.avg(Patient.retained_90d.cast(float))).where(
            Patient.retained_90d.is_not(None)
        )
    )
    return {
        "total": total, "critical": critical, "high": high,
        "medium": medium, "low": low, "day14_due": day14_due,
        "cohort_retention_pct": round((retained or 0) * 100, 1),
    }


@router.get("/{patient_id}", response_model=PatientDetail)
async def get_patient(patient_id: int, db: AsyncSession = Depends(get_db)):
    patient = await db.get(Patient, patient_id)
    if not patient:
        raise HTTPException(404, "Patient not found")
    return patient


@router.post("/{patient_id}/rescore")
async def rescore_patient(patient_id: int, db: AsyncSession = Depends(get_db)):
    """Re-run model inference on current patient data. Used after data imports."""
    patient = await db.get(Patient, patient_id)
    if not patient:
        raise HTTPException(404, "Patient not found")

    patient_dict = {
        c.name: getattr(patient, c.name)
        for c in Patient.__table__.columns
    }

    version = "T14" if patient.treatment_day >= 14 else "T0"
    result = predict(patient_dict, version)

    prev_score = patient.risk_score_t14 or patient.risk_score_t0

    if version == "T14":
        patient.risk_score_t14 = result["score"]
    else:
        patient.risk_score_t0  = result["score"]

    patient.risk_level    = result["risk_level"]
    patient.shap_values   = result["shap_values"]
    patient.score_updated_at = __import__("datetime").datetime.utcnow()

    # Evaluate alert rules
    new_alerts = await evaluate_all_rules(patient, db, previous_score=prev_score)
    for alert in new_alerts:
        db.add(alert)

    await db.commit()
    await db.refresh(patient)
    return {"score": result["score"], "risk_level": result["risk_level"], "new_alerts": len(new_alerts)}


@router.post("/{patient_id}/outreach")
async def log_outreach(
    patient_id: int,
    log: OutreachLog,
    db: AsyncSession = Depends(get_db),
):
    patient = await db.get(Patient, patient_id)
    if not patient:
        raise HTTPException(404, "Patient not found")

    contact = OutreachContact(
        patient_id=patient_id,
        user_id=1,  # TODO: get from JWT token
        contact_type=log.contact_type,
        outcome=log.outcome,
        notes=log.notes,
    )
    db.add(contact)
    await db.commit()
    return {"status": "logged"}
