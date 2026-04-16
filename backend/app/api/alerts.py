"""
Alerts API router.
Handles alert queue, status updates, and alert rule CRUD.
"""
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, and_, func
from typing import Optional
from datetime import datetime
from pydantic import BaseModel

from app.database import get_db
from app.models import Alert, AlertRule, AlertStatus, RiskLevel, AlertType

router = APIRouter()


class AlertActionRequest(BaseModel):
    notes: Optional[str] = None


class AlertRuleUpdate(BaseModel):
    is_active: bool


# ── Alert queue ───────────────────────────────────────────────────────────────

@router.get("/")
async def list_alerts(
    status:   Optional[str] = Query(None),
    priority: Optional[str] = Query(None),
    limit:    int            = Query(50),
    db: AsyncSession = Depends(get_db),
):
    q = select(Alert).order_by(Alert.triggered_at.desc()).limit(limit)
    if status:
        q = q.where(Alert.status == status)
    if priority:
        q = q.where(Alert.priority == priority)
    result = await db.scalars(q)
    alerts = result.all()
    return [
        {
            "id":           a.id,
            "patient_id":   a.patient_id,
            "alert_type":   a.alert_type.value,
            "priority":     a.priority.value,
            "status":       a.status.value,
            "title":        a.title,
            "detail":       a.detail,
            "context_json": a.context_json,
            "triggered_at": a.triggered_at.isoformat(),
            "actioned_at":  a.actioned_at.isoformat() if a.actioned_at else None,
        }
        for a in alerts
    ]


@router.get("/stats")
async def alert_stats(db: AsyncSession = Depends(get_db)):
    open_critical = await db.scalar(
        select(func.count(Alert.id)).where(
            and_(Alert.status == AlertStatus.open, Alert.priority == RiskLevel.critical)
        )
    )
    open_high = await db.scalar(
        select(func.count(Alert.id)).where(
            and_(Alert.status == AlertStatus.open, Alert.priority == RiskLevel.high)
        )
    )
    total_open = await db.scalar(
        select(func.count(Alert.id)).where(Alert.status == AlertStatus.open)
    )
    return {
        "open_critical": open_critical,
        "open_high":     open_high,
        "total_open":    total_open,
    }


@router.patch("/{alert_id}/action")
async def action_alert(
    alert_id: int,
    body: AlertActionRequest,
    db: AsyncSession = Depends(get_db),
):
    alert = await db.get(Alert, alert_id)
    if not alert:
        raise HTTPException(404, "Alert not found")
    alert.status      = AlertStatus.actioned
    alert.actioned_at = datetime.utcnow()
    if body.notes:
        alert.notes = body.notes
    await db.commit()
    return {"status": "actioned"}


@router.patch("/{alert_id}/resolve")
async def resolve_alert(alert_id: int, db: AsyncSession = Depends(get_db)):
    alert = await db.get(Alert, alert_id)
    if not alert:
        raise HTTPException(404, "Alert not found")
    alert.status     = AlertStatus.resolved
    alert.resolved_at= datetime.utcnow()
    await db.commit()
    return {"status": "resolved"}


# ── Alert rules ───────────────────────────────────────────────────────────────

@router.get("/rules")
async def list_rules(db: AsyncSession = Depends(get_db)):
    result = await db.scalars(select(AlertRule).order_by(AlertRule.id))
    rules = result.all()
    return [
        {
            "id":          r.id,
            "name":        r.name,
            "description": r.description,
            "alert_type":  r.alert_type.value,
            "priority":    r.priority.value,
            "is_active":   r.is_active,
            "conditions":  r.conditions,
        }
        for r in rules
    ]


@router.patch("/rules/{rule_id}")
async def update_rule(
    rule_id: int,
    body: AlertRuleUpdate,
    db: AsyncSession = Depends(get_db),
):
    rule = await db.get(AlertRule, rule_id)
    if not rule:
        raise HTTPException(404, "Rule not found")
    rule.is_active = body.is_active
    await db.commit()
    return {"status": "updated", "is_active": rule.is_active}
