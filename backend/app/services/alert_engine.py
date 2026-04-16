"""
Alert engine.
Evaluates all active alert rules against patient state
and creates Alert records when rules fire.
Called by the pipeline after each model update.
"""
from datetime import datetime, date, timedelta
from typing import Optional
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, and_

from app.models import (
    Patient, Alert, AlertRule, AlertType, AlertStatus, RiskLevel
)


# ── Built-in rule definitions ─────────────────────────────────────────────────
# These are the default rules seeded into alert_rules table.
# Each rule has a check function that returns (should_fire, title, detail, context)

async def evaluate_all_rules(
    patient: Patient,
    db: AsyncSession,
    previous_score: Optional[float] = None,
) -> list[Alert]:
    """
    Evaluate all active rules against a patient.
    Returns list of new Alert objects to be committed.
    """
    rules = await db.scalars(
        select(AlertRule).where(AlertRule.is_active == True)
    )
    rules = rules.all()

    new_alerts = []
    for rule in rules:
        alert = await _evaluate_rule(rule, patient, db, previous_score)
        if alert:
            new_alerts.append(alert)

    return new_alerts


async def _evaluate_rule(
    rule: AlertRule,
    patient: Patient,
    db: AsyncSession,
    previous_score: Optional[float],
) -> Optional[Alert]:
    """Returns an Alert if the rule fires, else None."""

    # Deduplicate: don't re-fire same rule if open alert exists
    existing = await db.scalar(
        select(Alert).where(
            and_(
                Alert.patient_id == patient.id,
                Alert.alert_type == rule.alert_type,
                Alert.status == AlertStatus.open,
            )
        )
    )
    if existing:
        return None

    score = patient.risk_score_t14 or patient.risk_score_t0 or 0.0

    if rule.alert_type == AlertType.critical_score:
        if score >= 0.75:
            return Alert(
                patient_id=patient.id,
                alert_type=rule.alert_type,
                priority=RiskLevel.critical,
                title=f"Critical Risk — {patient.first_name} {patient.last_name}",
                detail=(
                    f"T14 model score {score:.2f} exceeds critical threshold (0.75). "
                    f"Immediate outreach required within 24 hours."
                ),
                context_json={"score": score, "threshold": 0.75},
            )

    elif rule.alert_type == AlertType.score_increase:
        threshold = rule.conditions.get("delta_threshold", 0.10)
        if previous_score and (score - previous_score) >= threshold:
            delta = score - previous_score
            return Alert(
                patient_id=patient.id,
                alert_type=rule.alert_type,
                priority=RiskLevel.high,
                title=f"Risk Score Increase — {patient.first_name} {patient.last_name}",
                detail=(
                    f"Score increased +{delta:.2f} (from {previous_score:.2f} to {score:.2f}). "
                    f"Worsening trajectory — review within 48 hours."
                ),
                context_json={"previous": previous_score, "current": score, "delta": delta},
            )

    elif rule.alert_type == AlertType.acute_event:
        # Check if recent acute event exists AND patient is in fragile subgroup
        if patient.has_recent_acute:
            race = patient.race or ""
            is_fragile = any(x in race for x in ["Black", "African American", "Indian", "Alaska"])
            fragility_pct = -14.9 if "Female" in (patient.sex or "") else -8.8
            context = {
                "fragile_subgroup": is_fragile,
                "expected_retention_impact": fragility_pct if is_fragile else None,
                "race": race,
                "sex": patient.sex,
            }
            priority = RiskLevel.critical if is_fragile else RiskLevel.high
            detail = (
                f"Acute event (ED visit / hospitalization) flagged for "
                f"{patient.race} {patient.sex} patient. "
            )
            if is_fragile:
                detail += (
                    f"Research data shows {abs(fragility_pct):.1f}% average retention decline "
                    f"for this subgroup under acute events. Immediate review required."
                )
            return Alert(
                patient_id=patient.id,
                alert_type=rule.alert_type,
                priority=priority,
                title=f"Acute Event — {patient.first_name} {patient.last_name}",
                detail=detail,
                context_json=context,
            )

    elif rule.alert_type == AlertType.day14_due:
        if patient.treatment_day == 14 and patient.risk_score_t14 is None:
            return Alert(
                patient_id=patient.id,
                alert_type=rule.alert_type,
                priority=RiskLevel.medium,
                title=f"T14 Assessment Due — {patient.first_name} {patient.last_name}",
                detail=(
                    "Patient reached Day 14. T14 landmark model re-assessment is pending. "
                    "T14 model achieves AUC 0.922 vs 0.875 at T0 — this update is clinically significant."
                ),
                context_json={"treatment_day": 14, "t0_score": patient.risk_score_t0},
            )

    elif rule.alert_type == AlertType.depression_missed:
        # Patients with depression who have a missed appointment need critical alert
        # (3x interaction effect from SHAP analysis)
        if patient.has_depression:
            recent_missed = await _has_recent_missed_appointment(patient.id, db, days=7)
            if recent_missed:
                return Alert(
                    patient_id=patient.id,
                    alert_type=rule.alert_type,
                    priority=RiskLevel.critical,
                    title=f"Depression + Missed Visit — {patient.first_name} {patient.last_name}",
                    detail=(
                        "Patient has depression diagnosis AND a recent missed appointment. "
                        "Model shows 3× greater dropout risk from this interaction. "
                        "Expedite behavioral health referral and phone outreach today."
                    ),
                    context_json={"interaction": "depression_x_missed_visit", "multiplier": 3.0},
                )

    return None


async def _has_recent_missed_appointment(
    patient_id: int,
    db: AsyncSession,
    days: int = 7,
) -> bool:
    from app.models import ClinicalEvent
    cutoff = date.today() - timedelta(days=days)
    event = await db.scalar(
        select(ClinicalEvent).where(
            and_(
                ClinicalEvent.patient_id == patient_id,
                ClinicalEvent.event_type == "missed_appointment",
                ClinicalEvent.event_date >= cutoff,
            )
        )
    )
    return event is not None


# ── Default rules to seed ─────────────────────────────────────────────────────

DEFAULT_RULES = [
    {
        "name":        "Critical Risk Score Threshold",
        "description": "Alert when T14 score exceeds 0.75. Immediate outreach required.",
        "alert_type":  AlertType.critical_score,
        "priority":    RiskLevel.critical,
        "conditions":  {"threshold": 0.75},
    },
    {
        "name":        "Acute Event — Fragile Subgroup",
        "description": "Escalate immediately for Black/AA and AIAN patients with acute events.",
        "alert_type":  AlertType.acute_event,
        "priority":    RiskLevel.critical,
        "conditions":  {"fragile_races": ["Black/AA", "AIAN"]},
    },
    {
        "name":        "Risk Score Significant Increase",
        "description": "Alert when score increases by more than 0.10 between assessments.",
        "alert_type":  AlertType.score_increase,
        "priority":    RiskLevel.high,
        "conditions":  {"delta_threshold": 0.10},
    },
    {
        "name":        "T14 Landmark Assessment Due",
        "description": "Remind team when patient reaches Day 14 and T14 model pending.",
        "alert_type":  AlertType.day14_due,
        "priority":    RiskLevel.medium,
        "conditions":  {},
    },
    {
        "name":        "Depression + Missed Visit Interaction",
        "description": "3× dropout risk when depression present + missed visit. Escalate to critical.",
        "alert_type":  AlertType.depression_missed,
        "priority":    RiskLevel.critical,
        "conditions":  {"lookback_days": 7},
    },
]
