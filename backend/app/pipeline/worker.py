"""
RetainRx Data Pipeline
======================
Watches a directory for incoming EHR exports (CSV, JSON, FHIR bundles).
Detects source format, normalizes to canonical schema, validates,
engineers features, runs model inference, writes to database,
and triggers alert engine.

Supported formats:
  - Epic CSV exports (appointments, medications, diagnoses, demographics)
  - Cerner CSV exports (same structure, different field names)
  - FHIR R4 JSON bundles

Directory layout:
  /data/imports/     ← hospitals drop files here
  /data/processed/   ← moved here after successful processing
  /data/failed/      ← moved here if pipeline fails (with error log)

Usage:
  python -m app.pipeline.worker          # runs file watcher loop
  python -m app.pipeline.worker --once   # process existing files and exit
"""

import asyncio
import hashlib
import json
import logging
import os
import re
import shutil
import sys
from datetime import date, datetime, timedelta
from pathlib import Path
from typing import Optional

import pandas as pd
from sqlalchemy import select

from app.config import settings
from app.database import AsyncSessionLocal
from app.models import (
    Patient, ClinicalEvent, RiskScoreHistory,
    EHRSource, RiskLevel
)
from app.services.model_service import predict, score_to_risk_level
from app.services.alert_engine import evaluate_all_rules

logger = logging.getLogger("pipeline")
logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s")


# ── Canonical patient schema ──────────────────────────────────────────────────
# All normalizers produce this dict structure before feature engineering.

CANONICAL_FIELDS = [
    "mrn", "site_code", "ehr_source",
    "first_name", "last_name", "dob",
    "race", "sex", "ethnicity",
    "initiation_date",
    # Insurance / SDOH
    "has_insurance", "deprivation_index", "fraction_poverty",
    "median_income", "vacant_housing",
    # Clinical flags
    "has_depression", "has_anxiety", "has_alcohol_use",
    "has_bipolar", "sdoh_unemployed", "sdoh_homeless",
    # Engagement signals
    "visits_14d", "inpt_visits_14d", "ed_visits_14d",
    "refill_by_14", "has_recent_acute",
    # Events list (for ClinicalEvent table)
    "_events",
]


# ── File Watcher ──────────────────────────────────────────────────────────────

class PipelineWorker:
    def __init__(self, watch_dir: str, processed_dir: str, failed_dir: str):
        self.watch_dir    = Path(watch_dir)
        self.processed_dir= Path(processed_dir)
        self.failed_dir   = Path(failed_dir)
        self._seen        = set()  # avoid reprocessing

        for d in [self.watch_dir, self.processed_dir, self.failed_dir]:
            d.mkdir(parents=True, exist_ok=True)

    async def run_forever(self):
        logger.info(f"Pipeline worker watching {self.watch_dir}")
        while True:
            await self._scan()
            await asyncio.sleep(30)  # poll every 30s

    async def run_once(self):
        logger.info("Pipeline: single-pass run")
        await self._scan()

    async def _scan(self):
        files = sorted(self.watch_dir.glob("*"))
        for fp in files:
            if fp.is_file() and str(fp) not in self._seen:
                self._seen.add(str(fp))
                await self._process_file(fp)

    async def _process_file(self, fp: Path):
        logger.info(f"Processing: {fp.name}")
        try:
            records = ingest(fp)
            if not records:
                logger.warning(f"No records extracted from {fp.name}")
                return

            async with AsyncSessionLocal() as db:
                stats = await upsert_patients(records, db)
                await db.commit()

            shutil.move(str(fp), str(self.processed_dir / fp.name))
            logger.info(
                f"✓ {fp.name}: {stats['created']} created, "
                f"{stats['updated']} updated, {stats['alerts']} alerts fired"
            )
        except Exception as e:
            logger.error(f"✗ {fp.name}: {e}", exc_info=True)
            error_file = self.failed_dir / f"{fp.name}.error.txt"
            error_file.write_text(str(e))
            shutil.move(str(fp), str(self.failed_dir / fp.name))


# ── Ingestion dispatch ────────────────────────────────────────────────────────

def ingest(fp: Path) -> list[dict]:
    """Detect format and dispatch to appropriate normalizer."""
    suffix = fp.suffix.lower()
    name   = fp.name.lower()

    if suffix == ".json":
        data = json.loads(fp.read_text())
        if data.get("resourceType") == "Bundle":
            return FHIRNormalizer().process(data)
        raise ValueError(f"Unknown JSON format in {fp.name}")

    if suffix == ".csv":
        df = pd.read_csv(fp, dtype=str)
        cols = set(df.columns.str.lower())

        if any(c in cols for c in ["epic_mrn", "mychartmrn", "epic_pat_mrn"]):
            return EpicNormalizer().process(df)
        if any(c in cols for c in ["cerner_encounter_id", "millennium_mrn"]):
            return CernerNormalizer().process(df)
        # Heuristic fallback: try Epic first, then Cerner
        try:
            return EpicNormalizer().process(df)
        except Exception:
            return CernerNormalizer().process(df)

    raise ValueError(f"Unsupported file format: {suffix}")


# ── Epic Normalizer ───────────────────────────────────────────────────────────

class EpicNormalizer:
    """
    Normalize Epic CSV export to canonical schema.

    Expected Epic export columns (one row per patient encounter):
      EPIC_MRN, PATIENT_FIRST, PATIENT_LAST, BIRTH_DT,
      RACE_CD, SEX_CD, ETHNICITY_CD,
      BUPRENORPHINE_START_DT,
      INSURANCE_TYPE (None/Medicaid/Medicare/Private/etc.),
      ENCOUNTER_DT, ENCOUNTER_TYPE (Office/ED/Inpatient),
      PHARMACY_FILL_DT, PHARMACY_DRUG_NM,
      DIAGNOSIS_CD (ICD-10), DIAGNOSIS_NM,
      ZIP_CD (for SDOH lookup)
    """

    RACE_MAP = {
        "W":   "White",
        "B":   "Black/AA",
        "H":   "Hispanic",
        "A":   "Asian",
        "I":   "AIAN",
        "M":   "Multi",
        "U":   "None Indicated",
        "*":   "PMI: Skip",
    }

    SEX_MAP = {
        "M": "Male",
        "F": "Female",
        "I": "Intersex",
        "U": "PMI: Skip",
    }

    DEPRESSION_CODES = {"F32", "F33", "F34", "296.2", "296.3"}
    ANXIETY_CODES    = {"F40", "F41", "F42", "300.0", "300.3"}
    ALCOHOL_CODES    = {"F10", "303", "305.0"}
    BIPOLAR_CODES    = {"F31", "296.0", "296.1", "296.4", "296.5", "296.6", "296.7"}
    BUP_DRUGS        = {"buprenorphine", "suboxone", "subutex", "belbuca", "zubsolv"}

    def process(self, df: pd.DataFrame) -> list[dict]:
        df.columns = df.columns.str.upper().str.strip()
        mrn_col = next((c for c in df.columns if "MRN" in c), None)
        if not mrn_col:
            raise ValueError("No MRN column found in Epic export")

        patients_out = []
        for mrn, group in df.groupby(mrn_col):
            row = group.iloc[0]
            record = self._build_record(mrn, row, group)
            patients_out.append(record)

        return patients_out

    def _build_record(self, mrn: str, row: pd.Series, group: pd.DataFrame) -> dict:
        # Parse initiation date
        init_date = self._parse_date(row.get("BUPRENORPHINE_START_DT") or row.get("MEDICATION_START_DT"))
        if not init_date:
            # Fallback: find first buprenorphine encounter
            bup_rows = group[group.get("PHARMACY_DRUG_NM", pd.Series()).str.lower().str.contains(
                "|".join(self.BUP_DRUGS), na=False
            )]
            if not bup_rows.empty:
                init_date = self._parse_date(bup_rows["PHARMACY_FILL_DT"].min())

        # Build events list
        events = []
        today = date.today()
        init = init_date or today

        for _, enc in group.iterrows():
            enc_date = self._parse_date(enc.get("ENCOUNTER_DT"))
            if not enc_date:
                continue
            enc_type = str(enc.get("ENCOUNTER_TYPE", "")).upper()
            if "ED" in enc_type or "EMERGENCY" in enc_type:
                events.append({"type": "ed_visit", "date": enc_date, "source": "epic"})
            elif "INPATIENT" in enc_type or "HOSPITAL" in enc_type:
                events.append({"type": "inpatient", "date": enc_date, "source": "epic"})
            elif "OFFICE" in enc_type or "OUTPATIENT" in enc_type:
                events.append({"type": "office_visit", "date": enc_date, "source": "epic"})

        # Pharmacy
        if "PHARMACY_FILL_DT" in group.columns:
            for _, rx in group.dropna(subset=["PHARMACY_FILL_DT"]).iterrows():
                fill_date = self._parse_date(rx["PHARMACY_FILL_DT"])
                if fill_date:
                    events.append({"type": "pharmacy_fill", "date": fill_date, "source": "epic"})

        # Diagnoses
        diag_codes = set()
        if "DIAGNOSIS_CD" in group.columns:
            diag_codes = set(group["DIAGNOSIS_CD"].dropna().str.upper().str[:3])

        # Engagement signals (14-day window)
        cutoff_14 = init + timedelta(days=14) if init else None
        visits_in_14  = [e for e in events if e["type"] == "office_visit"
                         and init and init <= e["date"] <= (init + timedelta(days=14))]
        inpt_in_14    = [e for e in events if e["type"] == "inpatient"
                         and init and init <= e["date"] <= (init + timedelta(days=14))]
        ed_in_14      = [e for e in events if e["type"] == "ed_visit"
                         and init and init <= e["date"] <= (init + timedelta(days=14))]
        fills_in_14   = [e for e in events if e["type"] == "pharmacy_fill"
                         and init and init <= e["date"] <= (init + timedelta(days=14))]
        recent_acute  = any(
            e for e in events
            if e["type"] in ("ed_visit", "inpatient")
            and init and (today - e["date"]).days <= 30
        )

        insurance_val = str(row.get("INSURANCE_TYPE", "")).upper()
        has_insurance = insurance_val not in ("", "NONE", "SELF PAY", "UNINSURED", "NAN")

        return {
            "mrn":             str(mrn).strip(),
            "site_code":       str(row.get("SITE_CD", "UNK")),
            "ehr_source":      EHRSource.epic.value,
            "first_name":      str(row.get("PATIENT_FIRST", "")).strip(),
            "last_name":       str(row.get("PATIENT_LAST", "")).strip(),
            "dob":             self._parse_date(row.get("BIRTH_DT")),
            "race":            self.RACE_MAP.get(str(row.get("RACE_CD","")).upper(), str(row.get("RACE_CD",""))),
            "sex":             self.SEX_MAP.get(str(row.get("SEX_CD","")).upper(), str(row.get("SEX_CD",""))),
            "ethnicity":       str(row.get("ETHNICITY_CD", "")),
            "initiation_date": init_date,
            "has_insurance":   has_insurance,
            "deprivation_index": None,  # filled by SDOH enrichment (ZIP linkage)
            "fraction_poverty":  None,
            "median_income":     None,
            "vacant_housing":    None,
            "has_depression":    bool(diag_codes & self.DEPRESSION_CODES),
            "has_anxiety":       bool(diag_codes & self.ANXIETY_CODES),
            "has_alcohol_use":   bool(diag_codes & self.ALCOHOL_CODES),
            "has_bipolar":       bool(diag_codes & self.BIPOLAR_CODES),
            "sdoh_unemployed":   False,  # from SDOH screener if available
            "sdoh_homeless":     False,
            "visits_14d":        len(visits_in_14),
            "inpt_visits_14d":   len(inpt_in_14),
            "ed_visits_14d":     len(ed_in_14),
            "refill_by_14":      len(fills_in_14) > 0,
            "has_recent_acute":  recent_acute,
            "_events":           events,
            "_zip":              str(row.get("ZIP_CD", "")).strip()[:5],
        }

    def _parse_date(self, val) -> Optional[date]:
        if not val or str(val).upper() in ("NAN", "NAT", "NONE", ""):
            return None
        for fmt in ("%Y-%m-%d", "%m/%d/%Y", "%m/%d/%y", "%Y%m%d"):
            try:
                return datetime.strptime(str(val).strip(), fmt).date()
            except ValueError:
                continue
        return None


# ── Cerner Normalizer ─────────────────────────────────────────────────────────

class CernerNormalizer(EpicNormalizer):
    """
    Normalize Cerner Millennium CSV export.
    Cerner uses different column names but same logical structure.
    We remap to Epic column names and reuse the Epic normalizer.
    """

    CERNER_TO_EPIC = {
        "MILLENNIUM_MRN":        "EPIC_MRN",
        "PT_FIRST_NM":           "PATIENT_FIRST",
        "PT_LAST_NM":            "PATIENT_LAST",
        "BIRTH_DATE":            "BIRTH_DT",
        "RACE_DESC":             "RACE_CD",
        "SEX_CD":                "SEX_CD",
        "ETHNIC_GRP_DESC":       "ETHNICITY_CD",
        "MED_START_DT":          "BUPRENORPHINE_START_DT",
        "ENCNTR_TYPE_DESC":      "ENCOUNTER_TYPE",
        "ENCNTR_DT":             "ENCOUNTER_DT",
        "RX_DISPENSE_DT":        "PHARMACY_FILL_DT",
        "MED_PRODUCT_DESC":      "PHARMACY_DRUG_NM",
        "DIAG_CODE_TXT":         "DIAGNOSIS_CD",
        "FINL_INSUR_TYPE_DESC":  "INSURANCE_TYPE",
        "ZIP_CODE":              "ZIP_CD",
        "FACILITY_CD":           "SITE_CD",
    }

    CERNER_RACE_MAP = {
        "WHITE":                           "White",
        "BLACK OR AFRICAN AMERICAN":       "Black/AA",
        "HISPANIC":                        "Hispanic",
        "ASIAN":                           "Asian",
        "AMERICAN INDIAN OR ALASKA NATIVE":"AIAN",
        "MULTIRACIAL":                     "Multi",
        "UNKNOWN":                         "None Indicated",
        "PATIENT DECLINED":                "PMI: Skip",
    }

    def process(self, df: pd.DataFrame) -> list[dict]:
        df.columns = df.columns.str.upper().str.strip()
        df = df.rename(columns=self.CERNER_TO_EPIC)
        # Normalize race values
        if "RACE_CD" in df.columns:
            df["RACE_CD"] = df["RACE_CD"].str.upper().map(
                lambda x: self.CERNER_RACE_MAP.get(x, x)
            )
        mrn_col = "EPIC_MRN"
        if mrn_col not in df.columns:
            raise ValueError("Could not find MRN column in Cerner export after remapping")
        return super().process(df)


# ── FHIR R4 Normalizer ────────────────────────────────────────────────────────

class FHIRNormalizer:
    """
    Parse a FHIR R4 Bundle (JSON) containing Patient, MedicationRequest,
    Encounter, Condition, and Coverage resources.
    """

    def process(self, bundle: dict) -> list[dict]:
        entries = bundle.get("entry", [])
        resources = [e.get("resource", {}) for e in entries]

        patients    = {r["id"]: r for r in resources if r.get("resourceType") == "Patient"}
        medications = [r for r in resources if r.get("resourceType") == "MedicationRequest"]
        encounters  = [r for r in resources if r.get("resourceType") == "Encounter"]
        conditions  = [r for r in resources if r.get("resourceType") == "Condition"]
        coverages   = [r for r in resources if r.get("resourceType") == "Coverage"]

        records = []
        for pt_id, pt in patients.items():
            record = self._build_record(pt_id, pt, medications, encounters, conditions, coverages)
            if record:
                records.append(record)
        return records

    def _get_mrn(self, pt: dict) -> Optional[str]:
        for ident in pt.get("identifier", []):
            if "MR" in str(ident.get("type", {}).get("coding", [{}])[0].get("code", "")).upper():
                return ident.get("value")
        return pt.get("id")

    def _build_record(self, pt_id, pt, medications, encounters, conditions, coverages) -> Optional[dict]:
        mrn = self._get_mrn(pt)
        if not mrn:
            return None

        name_list = pt.get("name", [{}])
        name = name_list[0] if name_list else {}
        first = " ".join(name.get("given", [""])) or ""
        last  = name.get("family", "") or ""

        gender = pt.get("gender", "unknown").title()
        dob    = pt.get("birthDate")

        race_ext = next(
            (e for e in pt.get("extension", []) if "race" in e.get("url","").lower()), {}
        )
        race_text = ""
        for sub in race_ext.get("extension", []):
            if sub.get("url") == "text":
                race_text = sub.get("valueString", "")

        # Buprenorphine initiation
        bup_meds = [
            m for m in medications
            if pt_id in str(m.get("subject", {}).get("reference", ""))
            and any(
                "buprenorphine" in str(code).lower()
                for coding in m.get("medicationCodeableConcept", {}).get("coding", [])
                for code in [coding.get("display", ""), coding.get("code", "")]
            )
        ]
        init_date = None
        if bup_meds:
            dates = [m.get("authoredOn") for m in bup_meds if m.get("authoredOn")]
            if dates:
                init_date = datetime.fromisoformat(min(dates)[:10]).date()

        # Encounters
        pt_encounters = [
            e for e in encounters
            if pt_id in str(e.get("subject", {}).get("reference", ""))
        ]
        events = []
        for enc in pt_encounters:
            enc_date_str = enc.get("period", {}).get("start")
            if not enc_date_str:
                continue
            enc_date = datetime.fromisoformat(enc_date_str[:10]).date()
            enc_class = enc.get("class", {}).get("code", "").upper()
            if enc_class in ("EMER", "ED"):
                events.append({"type": "ed_visit", "date": enc_date, "source": "fhir"})
            elif enc_class in ("IMP", "INPATIENT"):
                events.append({"type": "inpatient", "date": enc_date, "source": "fhir"})
            else:
                events.append({"type": "office_visit", "date": enc_date, "source": "fhir"})

        # Conditions → diagnosis flags
        pt_conditions = [
            c for c in conditions
            if pt_id in str(c.get("subject", {}).get("reference", ""))
        ]
        icd_codes = set()
        for cond in pt_conditions:
            for coding in cond.get("code", {}).get("coding", []):
                code = coding.get("code", "")[:3].upper()
                icd_codes.add(code)

        # Coverage → insurance
        pt_coverage = [
            c for c in coverages
            if pt_id in str(c.get("beneficiary", {}).get("reference", ""))
            and c.get("status") == "active"
        ]
        has_insurance = len(pt_coverage) > 0

        init = init_date or date.today()
        visits_14d = len([
            e for e in events if e["type"] == "office_visit"
            and init <= e["date"] <= init + timedelta(days=14)
        ])

        return {
            "mrn":             mrn,
            "site_code":       "FHIR",
            "ehr_source":      EHRSource.fhir.value,
            "first_name":      first.strip(),
            "last_name":       last.strip(),
            "dob":             datetime.fromisoformat(dob).date() if dob else None,
            "race":            race_text or "None Indicated",
            "sex":             gender,
            "ethnicity":       "",
            "initiation_date": init_date,
            "has_insurance":   has_insurance,
            "deprivation_index": None,
            "fraction_poverty":  None,
            "median_income":     None,
            "vacant_housing":    None,
            "has_depression":    "F32" in icd_codes or "F33" in icd_codes,
            "has_anxiety":       "F40" in icd_codes or "F41" in icd_codes,
            "has_alcohol_use":   "F10" in icd_codes,
            "has_bipolar":       "F31" in icd_codes,
            "sdoh_unemployed":   False,
            "sdoh_homeless":     False,
            "visits_14d":        visits_14d,
            "inpt_visits_14d":   0,
            "ed_visits_14d":     0,
            "refill_by_14":      False,
            "has_recent_acute":  any(
                e for e in events
                if e["type"] in ("ed_visit","inpatient")
                and (date.today() - e["date"]).days <= 30
            ),
            "_events": events,
            "_zip":    "",
        }


# ── SDOH Enrichment ───────────────────────────────────────────────────────────

def enrich_with_sdoh(record: dict, sdoh_lookup: dict) -> dict:
    """
    Look up ZIP-code-level SDOH variables from preloaded ACS data.
    sdoh_lookup: dict of {zip: {deprivation_index, fraction_poverty, median_income, vacant_housing}}
    """
    zip_code = record.get("_zip", "")
    sdoh = sdoh_lookup.get(zip_code, {})
    record["deprivation_index"] = sdoh.get("deprivation_index")
    record["fraction_poverty"]  = sdoh.get("fraction_poverty")
    record["median_income"]     = sdoh.get("median_income")
    record["vacant_housing"]    = sdoh.get("vacant_housing")
    return record


# ── Database upsert + inference ───────────────────────────────────────────────

async def upsert_patients(records: list[dict], db) -> dict:
    """
    For each canonical record:
    1. Upsert Patient row
    2. Insert new ClinicalEvents
    3. Run model inference
    4. Update risk scores
    5. Evaluate alert rules
    6. Save RiskScoreHistory entry
    """
    created = updated = alert_count = 0

    for rec in records:
        mrn = rec.get("mrn")
        if not mrn:
            continue

        # Upsert patient
        existing = await db.scalar(select(Patient).where(Patient.mrn == mrn))
        if existing:
            patient = existing
            updated += 1
        else:
            patient = Patient(mrn=mrn)
            db.add(patient)
            created += 1

        # Map canonical fields → Patient columns
        init_date = rec.get("initiation_date")
        patient.first_name      = rec.get("first_name", "")
        patient.last_name       = rec.get("last_name", "")
        patient.dob             = rec.get("dob")
        patient.race            = rec.get("race")
        patient.sex             = rec.get("sex")
        patient.ethnicity       = rec.get("ethnicity")
        patient.initiation_date = init_date
        patient.treatment_day   = (date.today() - init_date).days if init_date else 0
        patient.has_insurance   = rec.get("has_insurance", True)
        patient.deprivation_index = rec.get("deprivation_index")
        patient.fraction_poverty  = rec.get("fraction_poverty")
        patient.median_income     = rec.get("median_income")
        patient.vacant_housing    = rec.get("vacant_housing")
        patient.has_depression    = rec.get("has_depression", False)
        patient.has_anxiety       = rec.get("has_anxiety", False)
        patient.has_alcohol_use   = rec.get("has_alcohol_use", False)
        patient.has_bipolar       = rec.get("has_bipolar", False)
        patient.sdoh_unemployed   = rec.get("sdoh_unemployed", False)
        patient.sdoh_homeless     = rec.get("sdoh_homeless", False)
        patient.visits_14d        = rec.get("visits_14d")
        patient.inpt_visits_14d   = rec.get("inpt_visits_14d")
        patient.ed_visits_14d     = rec.get("ed_visits_14d")
        patient.refill_by_14      = rec.get("refill_by_14")
        patient.has_recent_acute  = rec.get("has_recent_acute")

        # Insert clinical events
        for ev in rec.get("_events", []):
            event = ClinicalEvent(
                patient=patient,
                event_type=ev["type"],
                event_date=ev["date"],
                source=EHRSource(ev.get("source", "epic")),
            )
            db.add(event)

        # Flush to get patient.id
        await db.flush()

        # Run model inference
        prev_score = patient.risk_score_t14 or patient.risk_score_t0
        model_version = "T14" if patient.treatment_day >= 14 else "T0"
        result = predict(rec, model_version)

        if model_version == "T14":
            patient.risk_score_t14 = result["score"]
        else:
            patient.risk_score_t0  = result["score"]

        patient.risk_level       = result["risk_level"]
        patient.shap_values      = result["shap_values"]
        patient.score_updated_at = datetime.utcnow()

        # Save score history
        db.add(RiskScoreHistory(
            patient=patient,
            treatment_day=patient.treatment_day,
            model_version=model_version,
            score=result["score"],
            risk_level=RiskLevel(result["risk_level"]),
            shap_values=result["shap_values"],
        ))

        # Evaluate alert rules
        new_alerts = await evaluate_all_rules(patient, db, previous_score=prev_score)
        for alert in new_alerts:
            db.add(alert)
        alert_count += len(new_alerts)

    return {"created": created, "updated": updated, "alerts": alert_count}


# ── Entry point ───────────────────────────────────────────────────────────────

if __name__ == "__main__":
    once = "--once" in sys.argv
    worker = PipelineWorker(
        watch_dir=settings.WATCH_DIR,
        processed_dir=os.path.join(os.path.dirname(settings.WATCH_DIR), "processed"),
        failed_dir=os.path.join(os.path.dirname(settings.WATCH_DIR), "failed"),
    )
    if once:
        asyncio.run(worker.run_once())
    else:
        asyncio.run(worker.run_forever())
