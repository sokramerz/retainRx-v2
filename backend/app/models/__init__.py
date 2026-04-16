"""
SQLAlchemy ORM models for RetainRx.
All PHI stored here — enforce row-level security at DB level in production.
"""
from __future__ import annotations
from datetime import datetime, date
from typing import Optional, List
import enum

from sqlalchemy import (
    String, Float, Integer, Boolean, DateTime, Date, Text,
    ForeignKey, Enum as SAEnum, JSON, func,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship
from app.database import Base


# ── Enums ─────────────────────────────────────────────────────────────────────

class RiskLevel(str, enum.Enum):
    critical = "critical"   # score > 0.75
    high     = "high"       # score 0.55–0.75
    medium   = "medium"     # score 0.25–0.55
    low      = "low"        # score < 0.25

class AlertStatus(str, enum.Enum):
    open     = "open"
    actioned = "actioned"
    resolved = "resolved"
    snoozed  = "snoozed"

class AlertType(str, enum.Enum):
    critical_score    = "critical_score"
    acute_event       = "acute_event"
    missed_appointment= "missed_appointment"
    refill_missed     = "refill_missed"
    score_increase    = "score_increase"
    day14_due         = "day14_due"
    depression_missed = "depression_missed"
    model_update      = "model_update"
    weekly_summary    = "weekly_summary"

class UserRole(str, enum.Enum):
    physician   = "physician"
    coordinator = "coordinator"
    nurse       = "nurse"
    admin       = "admin"

class EHRSource(str, enum.Enum):
    epic   = "epic"
    cerner = "cerner"
    fhir   = "fhir"
    manual = "manual"


# ── User ──────────────────────────────────────────────────────────────────────

class User(Base):
    __tablename__ = "users"

    id:           Mapped[int]            = mapped_column(Integer, primary_key=True)
    email:        Mapped[str]            = mapped_column(String(255), unique=True, index=True)
    name:         Mapped[str]            = mapped_column(String(255))
    role:         Mapped[UserRole]       = mapped_column(SAEnum(UserRole))
    site_id:      Mapped[Optional[int]]  = mapped_column(Integer, ForeignKey("sites.id"))
    hashed_pw:    Mapped[str]            = mapped_column(String(255))
    is_active:    Mapped[bool]           = mapped_column(Boolean, default=True)
    created_at:   Mapped[datetime]       = mapped_column(DateTime, server_default=func.now())

    patients:     Mapped[List["Patient"]] = relationship("Patient", back_populates="provider")
    alerts:       Mapped[List["Alert"]]   = relationship("Alert", back_populates="assigned_to")


# ── Site ──────────────────────────────────────────────────────────────────────

class Site(Base):
    __tablename__ = "sites"

    id:       Mapped[int] = mapped_column(Integer, primary_key=True)
    name:     Mapped[str] = mapped_column(String(255))
    system:   Mapped[str] = mapped_column(String(100))  # "UF Health", "Shands"
    ehr_type: Mapped[EHRSource] = mapped_column(SAEnum(EHRSource))


# ── Patient ───────────────────────────────────────────────────────────────────

class Patient(Base):
    __tablename__ = "patients"

    id:             Mapped[int]           = mapped_column(Integer, primary_key=True)
    mrn:            Mapped[str]           = mapped_column(String(50), unique=True, index=True)
    site_id:        Mapped[int]           = mapped_column(Integer, ForeignKey("sites.id"))
    provider_id:    Mapped[Optional[int]] = mapped_column(Integer, ForeignKey("users.id"))

    # Demographics (PHI — encrypted at rest in production)
    first_name:     Mapped[str]           = mapped_column(String(100))
    last_name:      Mapped[str]           = mapped_column(String(100))
    dob:            Mapped[date]          = mapped_column(Date)
    race:           Mapped[Optional[str]] = mapped_column(String(100))
    sex:            Mapped[Optional[str]] = mapped_column(String(50))
    ethnicity:      Mapped[Optional[str]] = mapped_column(String(100))

    # Treatment
    initiation_date:    Mapped[date]           = mapped_column(Date)
    treatment_day:      Mapped[int]            = mapped_column(Integer, default=0)
    retained_90d:       Mapped[Optional[bool]] = mapped_column(Boolean)
    dropout_date:       Mapped[Optional[date]] = mapped_column(Date)

    # Latest model scores
    risk_score_t0:   Mapped[Optional[float]] = mapped_column(Float)
    risk_score_t14:  Mapped[Optional[float]] = mapped_column(Float)
    risk_level:      Mapped[Optional[RiskLevel]] = mapped_column(SAEnum(RiskLevel))
    score_updated_at: Mapped[Optional[datetime]] = mapped_column(DateTime)

    # SDOH features (from EHR + census linkage)
    has_insurance:      Mapped[bool]          = mapped_column(Boolean, default=True)
    deprivation_index:  Mapped[Optional[float]] = mapped_column(Float)
    fraction_poverty:   Mapped[Optional[float]] = mapped_column(Float)
    median_income:      Mapped[Optional[float]] = mapped_column(Float)
    vacant_housing:     Mapped[Optional[float]] = mapped_column(Float)

    # Clinical flags
    has_depression:     Mapped[bool] = mapped_column(Boolean, default=False)
    has_anxiety:        Mapped[bool] = mapped_column(Boolean, default=False)
    has_alcohol_use:    Mapped[bool] = mapped_column(Boolean, default=False)
    has_bipolar:        Mapped[bool] = mapped_column(Boolean, default=False)
    sdoh_homeless:      Mapped[bool] = mapped_column(Boolean, default=False)
    sdoh_unemployed:    Mapped[bool] = mapped_column(Boolean, default=False)

    # Early engagement signals (populated at T14)
    visits_14d:         Mapped[Optional[int]]   = mapped_column(Integer)
    inpt_visits_14d:    Mapped[Optional[int]]   = mapped_column(Integer)
    ed_visits_14d:      Mapped[Optional[int]]   = mapped_column(Integer)
    refill_by_14:       Mapped[Optional[bool]]  = mapped_column(Boolean)
    has_recent_acute:   Mapped[Optional[bool]]  = mapped_column(Boolean)

    # SHAP explanation (stored as JSON for display)
    shap_values:        Mapped[Optional[dict]]  = mapped_column(JSON)

    created_at:  Mapped[datetime] = mapped_column(DateTime, server_default=func.now())
    updated_at:  Mapped[datetime] = mapped_column(DateTime, server_default=func.now(), onupdate=func.now())

    provider:    Mapped[Optional["User"]]       = relationship("User", back_populates="patients")
    alerts:      Mapped[List["Alert"]]          = relationship("Alert", back_populates="patient", cascade="all, delete-orphan")
    events:      Mapped[List["ClinicalEvent"]]  = relationship("ClinicalEvent", back_populates="patient", cascade="all, delete-orphan")
    scores:      Mapped[List["RiskScoreHistory"]] = relationship("RiskScoreHistory", back_populates="patient", cascade="all, delete-orphan")
    contacts:    Mapped[List["OutreachContact"]] = relationship("OutreachContact", back_populates="patient", cascade="all, delete-orphan")


# ── Risk Score History ─────────────────────────────────────────────────────────

class RiskScoreHistory(Base):
    __tablename__ = "risk_score_history"

    id:           Mapped[int]   = mapped_column(Integer, primary_key=True)
    patient_id:   Mapped[int]   = mapped_column(Integer, ForeignKey("patients.id"), index=True)
    treatment_day:Mapped[int]   = mapped_column(Integer)
    model_version:Mapped[str]   = mapped_column(String(20))  # "T0" or "T14"
    score:        Mapped[float] = mapped_column(Float)
    risk_level:   Mapped[RiskLevel] = mapped_column(SAEnum(RiskLevel))
    shap_values:  Mapped[Optional[dict]] = mapped_column(JSON)
    created_at:   Mapped[datetime] = mapped_column(DateTime, server_default=func.now())

    patient: Mapped["Patient"] = relationship("Patient", back_populates="scores")


# ── Clinical Event ─────────────────────────────────────────────────────────────

class ClinicalEvent(Base):
    __tablename__ = "clinical_events"

    id:           Mapped[int]  = mapped_column(Integer, primary_key=True)
    patient_id:   Mapped[int]  = mapped_column(Integer, ForeignKey("patients.id"), index=True)
    event_type:   Mapped[str]  = mapped_column(String(100))  # missed_appt, ed_visit, refill_miss, etc.
    event_date:   Mapped[date] = mapped_column(Date)
    description:  Mapped[Optional[str]] = mapped_column(Text)
    source:       Mapped[EHRSource]     = mapped_column(SAEnum(EHRSource))
    created_at:   Mapped[datetime]      = mapped_column(DateTime, server_default=func.now())

    patient: Mapped["Patient"] = relationship("Patient", back_populates="events")


# ── Alert ─────────────────────────────────────────────────────────────────────

class Alert(Base):
    __tablename__ = "alerts"

    id:             Mapped[int]         = mapped_column(Integer, primary_key=True)
    patient_id:     Mapped[int]         = mapped_column(Integer, ForeignKey("patients.id"), index=True)
    assigned_to_id: Mapped[Optional[int]] = mapped_column(Integer, ForeignKey("users.id"))
    alert_type:     Mapped[AlertType]   = mapped_column(SAEnum(AlertType))
    priority:       Mapped[RiskLevel]   = mapped_column(SAEnum(RiskLevel))
    status:         Mapped[AlertStatus] = mapped_column(SAEnum(AlertStatus), default=AlertStatus.open)
    title:          Mapped[str]         = mapped_column(String(500))
    detail:         Mapped[Optional[str]] = mapped_column(Text)
    context_json:   Mapped[Optional[dict]] = mapped_column(JSON)  # subgroup fragility data etc.
    triggered_at:   Mapped[datetime]    = mapped_column(DateTime, server_default=func.now())
    actioned_at:    Mapped[Optional[datetime]] = mapped_column(DateTime)
    resolved_at:    Mapped[Optional[datetime]] = mapped_column(DateTime)
    notes:          Mapped[Optional[str]] = mapped_column(Text)

    patient:     Mapped["Patient"] = relationship("Patient", back_populates="alerts")
    assigned_to: Mapped[Optional["User"]] = relationship("User", back_populates="alerts")


# ── Alert Rule ────────────────────────────────────────────────────────────────

class AlertRule(Base):
    __tablename__ = "alert_rules"

    id:          Mapped[int]  = mapped_column(Integer, primary_key=True)
    name:        Mapped[str]  = mapped_column(String(255))
    description: Mapped[str]  = mapped_column(Text)
    alert_type:  Mapped[AlertType] = mapped_column(SAEnum(AlertType))
    priority:    Mapped[RiskLevel] = mapped_column(SAEnum(RiskLevel))
    is_active:   Mapped[bool] = mapped_column(Boolean, default=True)
    conditions:  Mapped[dict] = mapped_column(JSON)   # rule logic as JSON
    created_at:  Mapped[datetime] = mapped_column(DateTime, server_default=func.now())


# ── Outreach Contact Log ──────────────────────────────────────────────────────

class OutreachContact(Base):
    __tablename__ = "outreach_contacts"

    id:           Mapped[int]  = mapped_column(Integer, primary_key=True)
    patient_id:   Mapped[int]  = mapped_column(Integer, ForeignKey("patients.id"), index=True)
    user_id:      Mapped[int]  = mapped_column(Integer, ForeignKey("users.id"))
    contact_type: Mapped[str]  = mapped_column(String(50))  # phone, in_person, telehealth
    outcome:      Mapped[str]  = mapped_column(String(100)) # reached, no_answer, left_voicemail
    notes:        Mapped[Optional[str]] = mapped_column(Text)
    contacted_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())

    patient: Mapped["Patient"] = relationship("Patient", back_populates="contacts")


# ── Audit Log (HIPAA) ─────────────────────────────────────────────────────────

class AuditLog(Base):
    __tablename__ = "audit_log"

    id:          Mapped[int]  = mapped_column(Integer, primary_key=True)
    user_id:     Mapped[Optional[int]] = mapped_column(Integer, ForeignKey("users.id"))
    action:      Mapped[str]  = mapped_column(String(100))  # read, write, delete, login
    resource:    Mapped[str]  = mapped_column(String(100))  # patients, alerts, etc.
    resource_id: Mapped[Optional[int]] = mapped_column(Integer)
    ip_address:  Mapped[Optional[str]] = mapped_column(String(45))
    user_agent:  Mapped[Optional[str]] = mapped_column(String(500))
    detail:      Mapped[Optional[dict]] = mapped_column(JSON)
    created_at:  Mapped[datetime] = mapped_column(DateTime, server_default=func.now())
