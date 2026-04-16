"""
Model inference service.
Loads serialized XGBoost models and runs T0/T14 predictions.
Also computes SHAP explanations for each patient.
"""
import joblib
import numpy as np
import pandas as pd
import shap
from pathlib import Path
from functools import lru_cache
from typing import Optional

from app.config import settings
from app.models import RiskLevel


# Feature names — must match training feature order exactly
T0_FEATURES = [
    "has_insurance_flag",   # 0/1 inversion of fraction_no_health_ins
    "deprivation_index",
    "fraction_poverty",
    "median_income",
    "vacant_housing",
    "race_Black_or_African_American",
    "race_White",
    "race_None_Indicated",
    "race_More_than_one_population",
    "race_PMI_Skip",
    "race_None_of_these",
    "race_Asian",
    "race_AIAN",
    "sex_Male",
    "sex_Intersex",
    "has_depression",
    "has_anxiety",
    "has_alcohol_use",
    "has_bipolar",
    "sdoh_unemployed",
    "sdoh_homeless",
]

T14_FEATURES = T0_FEATURES + [
    "visits_14d",
    "inpt_visits_14d",
    "ed_visits_14d",
    "refill_by14",
    "has_recent_acute",
]

FEATURE_LABELS = {
    "visits_14d":                      "Early clinic visits (Day 14)",
    "has_insurance_flag":              "Has health insurance",
    "deprivation_index":               "Neighborhood deprivation index",
    "fraction_poverty":                "Neighborhood poverty rate",
    "has_depression":                  "Depression diagnosis",
    "has_recent_acute":                "Recent acute event (ED/inpatient)",
    "has_alcohol_use":                 "Alcohol use disorder",
    "median_income":                   "Neighborhood median income",
    "vacant_housing":                  "Vacant housing rate",
    "race_Black_or_African_American":  "Race: Black / African American",
    "sex_Male":                        "Sex: Male",
    "inpt_visits_14d":                 "Inpatient visits (Day 14)",
    "ed_visits_14d":                   "ED visits (Day 14)",
    "refill_by14":                     "Prescription refilled by Day 14",
    "sdoh_unemployed":                 "Unemployed (SDOH)",
    "sdoh_homeless":                   "Homeless (SDOH)",
}


@lru_cache(maxsize=1)
def _load_model(path: str):
    p = Path(path)
    if not p.exists():
        raise FileNotFoundError(f"Model not found: {path}")
    return joblib.load(p)


@lru_cache(maxsize=1)
def _load_explainer(path: str):
    model = _load_model(path)
    return shap.TreeExplainer(model)


def score_to_risk_level(score: float) -> RiskLevel:
    if score > 0.75:   return RiskLevel.critical
    if score > 0.55:   return RiskLevel.high
    if score > 0.25:   return RiskLevel.medium
    return RiskLevel.low


def build_feature_vector(patient_data: dict, model_version: str) -> pd.DataFrame:
    """
    Build a feature vector from patient dict.
    patient_data should be the canonical patient schema dict.
    """
    race = patient_data.get("race", "")
    row = {
        "has_insurance_flag":               1.0 if patient_data.get("has_insurance") else 0.0,
        "deprivation_index":                float(patient_data.get("deprivation_index") or 0),
        "fraction_poverty":                 float(patient_data.get("fraction_poverty") or 0),
        "median_income":                    float(patient_data.get("median_income") or 50000) / 100000,
        "vacant_housing":                   float(patient_data.get("vacant_housing") or 0),
        "race_Black_or_African_American":   1.0 if "Black" in race else 0.0,
        "race_White":                       1.0 if race == "White" else 0.0,
        "race_None_Indicated":              1.0 if race == "None Indicated" else 0.0,
        "race_More_than_one_population":    1.0 if "Multi" in race or "more than one" in race.lower() else 0.0,
        "race_PMI_Skip":                    1.0 if race == "PMI: Skip" else 0.0,
        "race_None_of_these":               1.0 if race == "None of these" else 0.0,
        "race_Asian":                       1.0 if race == "Asian" else 0.0,
        "race_AIAN":                        1.0 if "Indian" in race or "Alaska" in race else 0.0,
        "sex_Male":                         1.0 if patient_data.get("sex") == "Male" else 0.0,
        "sex_Intersex":                     1.0 if patient_data.get("sex") == "Intersex" else 0.0,
        "has_depression":                   1.0 if patient_data.get("has_depression") else 0.0,
        "has_anxiety":                      1.0 if patient_data.get("has_anxiety") else 0.0,
        "has_alcohol_use":                  1.0 if patient_data.get("has_alcohol_use") else 0.0,
        "has_bipolar":                      1.0 if patient_data.get("has_bipolar") else 0.0,
        "sdoh_unemployed":                  1.0 if patient_data.get("sdoh_unemployed") else 0.0,
        "sdoh_homeless":                    1.0 if patient_data.get("sdoh_homeless") else 0.0,
    }

    if model_version == "T14":
        row.update({
            "visits_14d":      float(patient_data.get("visits_14d") or 0),
            "inpt_visits_14d": float(patient_data.get("inpt_visits_14d") or 0),
            "ed_visits_14d":   float(patient_data.get("ed_visits_14d") or 0),
            "refill_by14":     1.0 if patient_data.get("refill_by_14") else 0.0,
            "has_recent_acute":1.0 if patient_data.get("has_recent_acute") else 0.0,
        })
        return pd.DataFrame([row])[T14_FEATURES]

    return pd.DataFrame([row])[T0_FEATURES]


def predict(patient_data: dict, model_version: str = "T14") -> dict:
    """
    Run model inference for a single patient.
    Returns score, risk_level, and SHAP explanation.
    """
    model_path = settings.MODEL_PATH if model_version == "T14" else settings.MODEL_T0_PATH

    try:
        model     = _load_model(model_path)
        explainer = _load_explainer(model_path)
    except FileNotFoundError:
        # Development fallback — return a synthetic score based on risk factors
        return _synthetic_predict(patient_data, model_version)

    X = build_feature_vector(patient_data, model_version)
    score = float(model.predict_proba(X)[0, 1])

    # SHAP values
    shap_vals = explainer.shap_values(X)
    if isinstance(shap_vals, list):
        shap_vals = shap_vals[1]  # class 1 for binary

    features = T14_FEATURES if model_version == "T14" else T0_FEATURES
    shap_explanation = []
    for feat, val in zip(features, shap_vals[0]):
        if abs(val) > 0.01:  # only meaningful contributions
            shap_explanation.append({
                "feature":    feat,
                "label":      FEATURE_LABELS.get(feat, feat),
                "shap_value": round(float(val), 4),
                "direction":  "increases_risk" if val > 0 else "decreases_risk",
                "feature_value": float(X[feat].iloc[0]),
            })

    shap_explanation.sort(key=lambda x: abs(x["shap_value"]), reverse=True)

    return {
        "score":       round(score, 4),
        "risk_level":  score_to_risk_level(score).value,
        "model":       model_version,
        "shap_values": shap_explanation[:10],  # top 10
    }


def predict_batch(patients: list[dict], model_version: str = "T14") -> list[dict]:
    """Batch inference for pipeline processing."""
    return [predict(p, model_version) for p in patients]


def _synthetic_predict(patient_data: dict, model_version: str) -> dict:
    """
    Development fallback when model file not present.
    Approximates score from known risk factors.
    """
    score = 0.3  # base
    if not patient_data.get("has_insurance"):            score += 0.15
    if patient_data.get("deprivation_index", 0) > 0.3:  score += 0.10
    if patient_data.get("has_depression"):               score += 0.08
    if patient_data.get("has_recent_acute"):             score += 0.08
    if patient_data.get("has_alcohol_use"):              score += 0.06
    if patient_data.get("sdoh_homeless"):                score += 0.12
    if model_version == "T14":
        visits = patient_data.get("visits_14d", 0) or 0
        if visits == 0:   score += 0.20
        elif visits == 1: score += 0.05
        else:             score -= 0.15
        if not patient_data.get("refill_by_14"): score += 0.10

    score = min(max(score, 0.0), 0.99)
    return {
        "score":       round(score, 4),
        "risk_level":  score_to_risk_level(score).value,
        "model":       model_version,
        "shap_values": [],
        "synthetic":   True,
    }
