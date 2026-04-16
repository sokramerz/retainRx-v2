"""
Development seed script.
Creates default users, alert rules, and sample patients.
Run: docker-compose exec backend python seed.py
"""
import asyncio
from datetime import date, timedelta
from app.database import AsyncSessionLocal, engine, Base
from app.models import User, UserRole, AlertRule, AlertType, RiskLevel, Patient, Site, EHRSource
from app.services.model_service import predict, score_to_risk_level
from app.api.auth import hash_password


SAMPLE_PATIENTS = [
    {"mrn":"MR-0412","first":"D.","last":"Washington","race":"Black/AA","sex":"Male","day":18,"has_insurance":False,"deprivation_index":0.41,"has_depression":True,"has_alcohol_use":True,"has_recent_acute":True,"visits_14d":1,"refill_by_14":False,"fraction_poverty":0.34},
    {"mrn":"MR-0891","first":"T.","last":"Johnson",   "race":"Black/AA","sex":"Female","day":9, "has_insurance":False,"deprivation_index":0.38,"has_depression":True,"has_recent_acute":True,"visits_14d":2,"refill_by_14":True, "fraction_poverty":0.28},
    {"mrn":"MR-1204","first":"M.","last":"Rivera",    "race":"Hispanic","sex":"Male","day":12,"has_insurance":False,"deprivation_index":0.29,"has_alcohol_use":True,"has_recent_acute":False,"visits_14d":0,"refill_by_14":False,"fraction_poverty":0.31},
    {"mrn":"MR-0334","first":"R.","last":"Thompson",  "race":"Black/AA","sex":"Male","day":22,"has_insurance":False,"deprivation_index":0.44,"has_recent_acute":True, "visits_14d":1,"refill_by_14":True, "fraction_poverty":0.38},
    {"mrn":"MR-0560","first":"C.","last":"Davis",     "race":"White",   "sex":"Female","day":14,"has_insurance":False,"deprivation_index":0.18,"has_depression":True,"visits_14d":3,"refill_by_14":True, "fraction_poverty":0.22},
    {"mrn":"MR-0723","first":"A.","last":"Martinez",  "race":"Hispanic","sex":"Male","day":11,"has_insurance":True, "deprivation_index":0.35,"has_depression":False,"visits_14d":2,"refill_by_14":True, "fraction_poverty":0.27},
    {"mrn":"MR-0199","first":"L.","last":"Brown",     "race":"Black/AA","sex":"Female","day":9, "has_insurance":True, "deprivation_index":0.22,"has_depression":True,"visits_14d":4,"refill_by_14":True, "fraction_poverty":0.19},
    {"mrn":"MR-0881","first":"K.","last":"Williams",  "race":"White",   "sex":"Male","day":7, "has_insurance":False,"deprivation_index":0.31,"visits_14d":1,"refill_by_14":False,"fraction_poverty":0.25},
    {"mrn":"MR-0440","first":"J.","last":"Garcia",    "race":"Hispanic","sex":"Female","day":30,"has_insurance":True, "deprivation_index":0.15,"visits_14d":6,"refill_by_14":True, "fraction_poverty":0.14},
    {"mrn":"MR-0320","first":"P.","last":"Lee",       "race":"Asian",   "sex":"Female","day":45,"has_insurance":True, "deprivation_index":0.08,"visits_14d":8,"refill_by_14":True, "fraction_poverty":0.09},
    {"mrn":"MR-0660","first":"S.","last":"Anderson",  "race":"White",   "sex":"Male","day":60,"has_insurance":True, "deprivation_index":0.06,"visits_14d":10,"refill_by_14":True,"fraction_poverty":0.07},
    {"mrn":"MR-0712","first":"H.","last":"Carter",    "race":"White",   "sex":"Female","day":75,"has_insurance":True, "deprivation_index":0.04,"visits_14d":14,"refill_by_14":True,"fraction_poverty":0.05},
]

DEFAULT_RULES = [
    {"name":"Critical Risk Score Threshold","description":"Alert when T14 score exceeds 0.75. Immediate outreach required.","alert_type":AlertType.critical_score,"priority":RiskLevel.critical,"conditions":{"threshold":0.75}},
    {"name":"Acute Event — Fragile Subgroup","description":"Escalate immediately for Black/AA and AIAN patients with acute events. Research data: −8.8% to −33.5% retention impact.","alert_type":AlertType.acute_event,"priority":RiskLevel.critical,"conditions":{"fragile_races":["Black/AA","AIAN"]}},
    {"name":"Risk Score Significant Increase","description":"Alert when score increases by more than 0.10 between assessments.","alert_type":AlertType.score_increase,"priority":RiskLevel.high,"conditions":{"delta_threshold":0.10}},
    {"name":"T14 Landmark Assessment Due","description":"Remind team when patient reaches Day 14 and T14 model pending.","alert_type":AlertType.day14_due,"priority":RiskLevel.medium,"conditions":{}},
    {"name":"Depression + Missed Visit Interaction","description":"3× dropout risk when depression present + missed visit. Escalate to critical.","alert_type":AlertType.depression_missed,"priority":RiskLevel.critical,"conditions":{"lookback_days":7}},
    {"name":"Weekly Cohort Summary","description":"Automated weekly summary of cohort metrics.","alert_type":AlertType.weekly_summary,"priority":RiskLevel.low,"conditions":{"schedule":"monday_08:00"}},
]


async def seed():
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)

    async with AsyncSessionLocal() as db:
        # Site
        site = Site(name="UF Health Gainesville", system="UF Health", ehr_type=EHRSource.epic)
        db.add(site)
        await db.flush()

        # Users
        users = [
            User(email="kramer@ufl.edu",    name="Dr. S. Kramer",  role=UserRole.physician,   site_id=site.id, hashed_pw=hash_password("dev123")),
            User(email="coord@ufl.edu",     name="M. Reyes",       role=UserRole.coordinator, site_id=site.id, hashed_pw=hash_password("dev123")),
            User(email="admin@retainrx.io", name="Admin",          role=UserRole.admin,                        hashed_pw=hash_password("admin123")),
        ]
        for u in users:
            db.add(u)

        # Alert rules
        for r in DEFAULT_RULES:
            db.add(AlertRule(**r))

        await db.flush()

        # Sample patients
        today = date.today()
        for p_data in SAMPLE_PATIENTS:
            init_date = today - timedelta(days=p_data["day"])
            patient = Patient(
                mrn=p_data["mrn"],
                site_id=site.id,
                provider_id=1,
                first_name=p_data["first"],
                last_name=p_data["last"],
                dob=date(1985, 6, 15),
                race=p_data.get("race"),
                sex=p_data.get("sex"),
                initiation_date=init_date,
                treatment_day=p_data["day"],
                has_insurance=p_data.get("has_insurance", True),
                deprivation_index=p_data.get("deprivation_index"),
                fraction_poverty=p_data.get("fraction_poverty"),
                has_depression=p_data.get("has_depression", False),
                has_anxiety=p_data.get("has_anxiety", False),
                has_alcohol_use=p_data.get("has_alcohol_use", False),
                has_bipolar=p_data.get("has_bipolar", False),
                sdoh_unemployed=p_data.get("sdoh_unemployed", False),
                sdoh_homeless=p_data.get("sdoh_homeless", False),
                visits_14d=p_data.get("visits_14d"),
                refill_by_14=p_data.get("refill_by_14"),
                has_recent_acute=p_data.get("has_recent_acute", False),
            )

            # Run synthetic model inference
            result = predict(p_data.__class__(p_data), "T14" if p_data["day"] >= 14 else "T0")
            if p_data["day"] >= 14:
                patient.risk_score_t14 = result["score"]
            else:
                patient.risk_score_t0 = result["score"]
            patient.risk_level  = result["risk_level"]
            patient.shap_values = result["shap_values"]

            db.add(patient)

        await db.commit()
        print("✓ Seed complete: 1 site, 3 users, 6 alert rules, 12 patients")


if __name__ == "__main__":
    asyncio.run(seed())
