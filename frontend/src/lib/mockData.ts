// ── Shared mock data and types used by all pages ─────────────────────────────
// In production these are replaced by API calls via api.ts + react-query.
// Kept here so every page can import the same consistent dataset.

export type RiskLevel = "critical" | "high" | "medium" | "low";

export interface Patient {
  id: number;
  mrn: string;
  name: string;
  first: string;
  last: string;
  initials: string;
  treatment_day: number;
  risk_score_t0: number;
  risk_score_t14: number;
  risk_level: RiskLevel;
  score_delta: number;
  race: string;
  sex: string;
  top_risk_factor: string;
  open_alerts: number;
  last_contact: string;
  site: string;
  // Clinical flags
  has_insurance: boolean;
  insurance_type: string;
  deprivation_index: number;
  fraction_poverty: number;
  has_depression: boolean;
  has_anxiety: boolean;
  has_alcohol_use: boolean;
  has_bipolar: boolean;
  has_recent_acute: boolean;
  visits_14d: number;
  refill_by_14: boolean;
  sdoh_unemployed: boolean;
  sdoh_homeless: boolean;
  dob: string;
  initiation_date: string;
  shap_values: ShapValue[];
  score_history: { day: number; score: number }[];
  events: ClinicalEvent[];
}

export interface ShapValue {
  label: string;
  shap_value: number;
  direction: "increases_risk" | "decreases_risk";
}

export interface ClinicalEvent {
  type: string;
  date: string;
  title: string;
  body: string;
  severity: "critical" | "warning" | "info" | "neutral";
}

export interface Alert {
  id: number;
  patient_id: number;
  patient_name: string;
  mrn: string;
  alert_type: string;
  priority: RiskLevel;
  status: "open" | "actioned" | "resolved";
  title: string;
  detail: string;
  tags: string[];
  triggered_at: string;
  actioned_at: string | null;
}

// ── Colours ───────────────────────────────────────────────────────────────────

export const RISK_COLOR: Record<RiskLevel, string> = {
  critical: "#8B1A1A",
  high:     "#7A4A00",
  medium:   "#5a5a5a",
  low:      "#1A5C2E",
};

export const RISK_BG: Record<RiskLevel, string> = {
  critical: "#fdf0f0",
  high:     "#fdf6ec",
  medium:   "#f5f5f5",
  low:      "#edf7f0",
};

export const RISK_BORDER: Record<RiskLevel, string> = {
  critical: "#f5c0c0",
  high:     "#f5d9a0",
  medium:   "#d4d4d4",
  low:      "#a8d8b8",
};

// ── Mock patients ─────────────────────────────────────────────────────────────

export const PATIENTS: Patient[] = [
  {
    id:1, mrn:"MR-0412", name:"D. Washington", first:"D.", last:"Washington", initials:"DW",
    treatment_day:18, risk_score_t0:0.64, risk_score_t14:0.87, risk_level:"critical", score_delta:+0.23,
    race:"Black/AA", sex:"Male", top_risk_factor:"Missed visits + depression + uninsured",
    open_alerts:2, last_contact:"Never", site:"UF Health Gainesville",
    has_insurance:false, insurance_type:"None", deprivation_index:0.41, fraction_poverty:0.34,
    has_depression:true, has_anxiety:false, has_alcohol_use:true, has_bipolar:false,
    has_recent_acute:true, visits_14d:1, refill_by_14:false, sdoh_unemployed:true, sdoh_homeless:false,
    dob:"1983-04-12", initiation_date:"2025-11-14",
    shap_values:[
      {label:"Early clinic visits (Day 14)", shap_value:0.38, direction:"increases_risk"},
      {label:"Recent missed appointment",    shap_value:0.31, direction:"increases_risk"},
      {label:"Uninsured status",             shap_value:0.28, direction:"increases_risk"},
      {label:"Acute event (ED visit)",       shap_value:0.24, direction:"increases_risk"},
      {label:"Depression diagnosis",         shap_value:0.22, direction:"increases_risk"},
      {label:"Deprivation index 0.41",       shap_value:0.19, direction:"increases_risk"},
      {label:"No alcohol use",               shap_value:0.06, direction:"decreases_risk"},
    ],
    score_history:[
      {day:0,score:0.64},{day:3,score:0.66},{day:7,score:0.68},
      {day:10,score:0.72},{day:14,score:0.76},{day:16,score:0.82},{day:18,score:0.87},
    ],
    events:[
      {type:"alert",     date:"Dec 2, 2025 · 07:14", title:"Alert Generated — Immediate Outreach", body:"T14 model re-scored after missed appointment. Score 0.87 exceeds critical threshold.", severity:"critical"},
      {type:"missed",    date:"Dec 1, 2025",           title:"Missed Appointment — Day 16",         body:"Scheduled follow-up not attended. No contact. Pharmacy refill not collected.", severity:"warning"},
      {type:"acute",     date:"Nov 28, 2025",          title:"Acute Event — ED Visit",              body:"Emergency department visit flagged from EHR export. This subgroup (Black/AA male) shows −8.8% retention impact under acute events.", severity:"critical"},
      {type:"model",     date:"Nov 28, 2025",          title:"T14 Landmark Assessment",             body:"Model updated with early behavioral data. visits_14d = 1 (below threshold). Score updated to 0.87.", severity:"info"},
      {type:"initiation",date:"Nov 14, 2025",          title:"T0 Assessment — Treatment Initiated", body:"Buprenorphine initiated. T0 model score: 0.64 (high risk). Transportation referral placed.", severity:"neutral"},
    ],
  },
  {
    id:2, mrn:"MR-0891", name:"T. Johnson", first:"T.", last:"Johnson", initials:"TJ",
    treatment_day:9, risk_score_t0:0.58, risk_score_t14:0.82, risk_level:"critical", score_delta:+0.24,
    race:"Black/AA", sex:"Female", top_risk_factor:"ED visit + high deprivation",
    open_alerts:1, last_contact:"Nov 28", site:"UF Health Gainesville",
    has_insurance:false, insurance_type:"None", deprivation_index:0.38, fraction_poverty:0.28,
    has_depression:true, has_anxiety:true, has_alcohol_use:false, has_bipolar:false,
    has_recent_acute:true, visits_14d:2, refill_by_14:true, sdoh_unemployed:false, sdoh_homeless:false,
    dob:"1991-07-22", initiation_date:"2025-12-01",
    shap_values:[
      {label:"Acute event (ED visit)",   shap_value:0.34, direction:"increases_risk"},
      {label:"Uninsured status",         shap_value:0.29, direction:"increases_risk"},
      {label:"Deprivation index 0.38",   shap_value:0.22, direction:"increases_risk"},
      {label:"Depression diagnosis",     shap_value:0.18, direction:"increases_risk"},
      {label:"Early clinic visits (2)",  shap_value:0.12, direction:"decreases_risk"},
    ],
    score_history:[{day:0,score:0.58},{day:5,score:0.62},{day:9,score:0.82}],
    events:[
      {type:"alert", date:"Dec 2, 2025", title:"Acute Event Alert — High Fragility Subgroup", body:"ED visit detected. Black/AA Female subgroup shows −14.9% retention impact under acute events.", severity:"critical"},
      {type:"acute", date:"Dec 1, 2025", title:"Acute Event — ED Visit", body:"Emergency department visit flagged from EHR export.", severity:"critical"},
      {type:"model", date:"Dec 1, 2025", title:"T0 Assessment — Treatment Initiated", body:"Buprenorphine initiated. T0 model score: 0.58.", severity:"neutral"},
    ],
  },
  {
    id:3, mrn:"MR-1204", name:"M. Rivera", first:"M.", last:"Rivera", initials:"MR",
    treatment_day:12, risk_score_t0:0.55, risk_score_t14:0.79, risk_level:"critical", score_delta:+0.24,
    race:"Hispanic", sex:"Male", top_risk_factor:"Alcohol use + 0 visits day 7",
    open_alerts:2, last_contact:"Nov 29", site:"UF Health Jacksonville",
    has_insurance:false, insurance_type:"None", deprivation_index:0.29, fraction_poverty:0.31,
    has_depression:false, has_anxiety:true, has_alcohol_use:true, has_bipolar:false,
    has_recent_acute:false, visits_14d:0, refill_by_14:false, sdoh_unemployed:true, sdoh_homeless:false,
    dob:"1979-11-03", initiation_date:"2025-11-26",
    shap_values:[
      {label:"Zero clinic visits (Day 12)",  shap_value:0.42, direction:"increases_risk"},
      {label:"Refill not collected",         shap_value:0.31, direction:"increases_risk"},
      {label:"Alcohol use disorder",         shap_value:0.24, direction:"increases_risk"},
      {label:"Uninsured status",             shap_value:0.21, direction:"increases_risk"},
      {label:"Unemployed (SDOH)",            shap_value:0.14, direction:"increases_risk"},
    ],
    score_history:[{day:0,score:0.55},{day:7,score:0.63},{day:12,score:0.79}],
    events:[
      {type:"alert",  date:"Dec 2, 2025", title:"Refill Not Collected", body:"Pharmacy refill due Nov 30. Not collected as of Dec 2.", severity:"critical"},
      {type:"missed", date:"Nov 30, 2025", title:"Refill Overdue", body:"Buprenorphine refill overdue 48h+.", severity:"warning"},
      {type:"model",  date:"Nov 26, 2025", title:"T0 Assessment", body:"Initiated. Score 0.55.", severity:"neutral"},
    ],
  },
  {
    id:4, mrn:"MR-0334", name:"R. Thompson", first:"R.", last:"Thompson", initials:"RT",
    treatment_day:22, risk_score_t0:0.61, risk_score_t14:0.76, risk_level:"critical", score_delta:+0.15,
    race:"Black/AA", sex:"Male", top_risk_factor:"Acute event + low SES",
    open_alerts:1, last_contact:"Nov 27", site:"UF Health Gainesville",
    has_insurance:false, insurance_type:"None", deprivation_index:0.44, fraction_poverty:0.38,
    has_depression:false, has_anxiety:false, has_alcohol_use:false, has_bipolar:false,
    has_recent_acute:true, visits_14d:1, refill_by_14:true, sdoh_unemployed:true, sdoh_homeless:true,
    dob:"1985-09-17", initiation_date:"2025-11-10",
    shap_values:[
      {label:"Deprivation index 0.44",  shap_value:0.31, direction:"increases_risk"},
      {label:"Homeless (SDOH)",         shap_value:0.28, direction:"increases_risk"},
      {label:"Acute event",             shap_value:0.22, direction:"increases_risk"},
      {label:"Uninsured",               shap_value:0.18, direction:"increases_risk"},
      {label:"Refill collected",        shap_value:0.09, direction:"decreases_risk"},
    ],
    score_history:[{day:0,score:0.61},{day:7,score:0.64},{day:14,score:0.68},{day:22,score:0.76}],
    events:[
      {type:"alert",  date:"Dec 2, 2025", title:"Critical Score — Acute Event", body:"Score 0.76. Acute event flagged. Homeless + uninsured compound fragility.", severity:"critical"},
      {type:"acute",  date:"Nov 28, 2025", title:"Acute Event — Inpatient Stay", body:"Inpatient hospitalization flagged from EHR export.", severity:"critical"},
      {type:"model",  date:"Nov 24, 2025", title:"T14 Assessment", body:"Score updated to 0.68.", severity:"info"},
      {type:"model",  date:"Nov 10, 2025", title:"T0 Assessment", body:"Initiated. Score 0.61.", severity:"neutral"},
    ],
  },
  {
    id:5, mrn:"MR-0560", name:"C. Davis", first:"C.", last:"Davis", initials:"CD",
    treatment_day:14, risk_score_t0:0.48, risk_score_t14:0.68, risk_level:"high", score_delta:+0.20,
    race:"White", sex:"Female", top_risk_factor:"Depression, no insurance",
    open_alerts:1, last_contact:"Dec 1", site:"UF Health Gainesville",
    has_insurance:false, insurance_type:"None", deprivation_index:0.18, fraction_poverty:0.22,
    has_depression:true, has_anxiety:true, has_alcohol_use:false, has_bipolar:false,
    has_recent_acute:false, visits_14d:3, refill_by_14:true, sdoh_unemployed:false, sdoh_homeless:false,
    dob:"1995-02-14", initiation_date:"2025-11-18",
    shap_values:[
      {label:"Depression diagnosis",        shap_value:0.28, direction:"increases_risk"},
      {label:"Uninsured status",            shap_value:0.22, direction:"increases_risk"},
      {label:"Anxiety disorder",            shap_value:0.14, direction:"increases_risk"},
      {label:"3 clinic visits (Day 14)",    shap_value:0.18, direction:"decreases_risk"},
      {label:"Refill collected",            shap_value:0.11, direction:"decreases_risk"},
    ],
    score_history:[{day:0,score:0.48},{day:7,score:0.52},{day:14,score:0.68}],
    events:[
      {type:"alert", date:"Dec 2, 2025", title:"T14 Model Update — Score Increased", body:"Score rose from 0.48 to 0.68 at Day 14. Depression + uninsured interaction driving risk.", severity:"warning"},
      {type:"model", date:"Dec 2, 2025", title:"T14 Landmark Assessment", body:"Model updated. 3 office visits detected. Refill collected.", severity:"info"},
      {type:"model", date:"Nov 18, 2025", title:"T0 Assessment", body:"Initiated. Score 0.48.", severity:"neutral"},
    ],
  },
  {
    id:6, mrn:"MR-0723", name:"A. Martinez", first:"A.", last:"Martinez", initials:"AM",
    treatment_day:11, risk_score_t0:0.52, risk_score_t14:0.63, risk_level:"high", score_delta:+0.11,
    race:"Hispanic", sex:"Male", top_risk_factor:"High deprivation, unemployed",
    open_alerts:1, last_contact:"Nov 30", site:"UF Health Jacksonville",
    has_insurance:true, insurance_type:"Medicaid", deprivation_index:0.35, fraction_poverty:0.27,
    has_depression:false, has_anxiety:false, has_alcohol_use:false, has_bipolar:false,
    has_recent_acute:false, visits_14d:2, refill_by_14:true, sdoh_unemployed:true, sdoh_homeless:false,
    dob:"1988-06-30", initiation_date:"2025-11-27",
    shap_values:[
      {label:"Deprivation index 0.35",  shap_value:0.26, direction:"increases_risk"},
      {label:"Unemployed (SDOH)",       shap_value:0.22, direction:"increases_risk"},
      {label:"Poverty rate 0.27",       shap_value:0.18, direction:"increases_risk"},
      {label:"2 clinic visits",         shap_value:0.14, direction:"decreases_risk"},
      {label:"Insured (Medicaid)",      shap_value:0.10, direction:"decreases_risk"},
    ],
    score_history:[{day:0,score:0.52},{day:11,score:0.63}],
    events:[
      {type:"alert", date:"Dec 1, 2025", title:"High Risk — Score Increase +0.11", body:"Score increased significantly. Deprivation + unemployment driving risk.", severity:"warning"},
      {type:"model", date:"Nov 27, 2025", title:"T0 Assessment", body:"Initiated. Score 0.52.", severity:"neutral"},
    ],
  },
  {
    id:7, mrn:"MR-0199", name:"L. Brown", first:"L.", last:"Brown", initials:"LB",
    treatment_day:9, risk_score_t0:0.44, risk_score_t14:0.61, risk_level:"high", score_delta:+0.17,
    race:"Black/AA", sex:"Female", top_risk_factor:"Poverty rate 0.38, 1 missed visit",
    open_alerts:1, last_contact:"Nov 29", site:"UF Health Gainesville",
    has_insurance:true, insurance_type:"Medicaid", deprivation_index:0.22, fraction_poverty:0.38,
    has_depression:true, has_anxiety:false, has_alcohol_use:false, has_bipolar:false,
    has_recent_acute:false, visits_14d:4, refill_by_14:true, sdoh_unemployed:false, sdoh_homeless:false,
    dob:"1993-12-08", initiation_date:"2025-11-29",
    shap_values:[
      {label:"Poverty rate 0.38",       shap_value:0.24, direction:"increases_risk"},
      {label:"Depression diagnosis",    shap_value:0.18, direction:"increases_risk"},
      {label:"4 clinic visits",         shap_value:0.20, direction:"decreases_risk"},
      {label:"Refill collected",        shap_value:0.10, direction:"decreases_risk"},
    ],
    score_history:[{day:0,score:0.44},{day:9,score:0.61}],
    events:[
      {type:"alert", date:"Nov 30, 2025", title:"Score Increase +0.17", body:"Poverty rate and depression elevating score despite good visit attendance.", severity:"warning"},
      {type:"model", date:"Nov 29, 2025", title:"T0 Assessment", body:"Initiated. Score 0.44.", severity:"neutral"},
    ],
  },
  {
    id:8, mrn:"MR-0440", name:"J. Garcia", first:"J.", last:"Garcia", initials:"JG",
    treatment_day:30, risk_score_t0:0.35, risk_score_t14:0.42, risk_level:"medium", score_delta:+0.07,
    race:"Hispanic", sex:"Female", top_risk_factor:"Moderate deprivation",
    open_alerts:0, last_contact:"Nov 28", site:"UF Health Jacksonville",
    has_insurance:true, insurance_type:"Marketplace", deprivation_index:0.15, fraction_poverty:0.14,
    has_depression:false, has_anxiety:true, has_alcohol_use:false, has_bipolar:false,
    has_recent_acute:false, visits_14d:5, refill_by_14:true, sdoh_unemployed:false, sdoh_homeless:false,
    dob:"1997-03-22", initiation_date:"2025-11-02",
    shap_values:[
      {label:"Anxiety disorder",        shap_value:0.12, direction:"increases_risk"},
      {label:"5 clinic visits",         shap_value:0.22, direction:"decreases_risk"},
      {label:"Insured (Marketplace)",   shap_value:0.08, direction:"decreases_risk"},
    ],
    score_history:[{day:0,score:0.35},{day:14,score:0.38},{day:30,score:0.42}],
    events:[
      {type:"model",  date:"Nov 16, 2025", title:"T14 Assessment", body:"Score 0.38. Good engagement. 5 visits in first 14 days.", severity:"info"},
      {type:"model",  date:"Nov 2, 2025",  title:"T0 Assessment",  body:"Initiated. Score 0.35.", severity:"neutral"},
    ],
  },
  {
    id:9, mrn:"MR-0320", name:"P. Lee", first:"P.", last:"Lee", initials:"PL",
    treatment_day:45, risk_score_t0:0.28, risk_score_t14:0.31, risk_level:"medium", score_delta:+0.03,
    race:"Asian", sex:"Female", top_risk_factor:"Some poverty exposure",
    open_alerts:0, last_contact:"Dec 1", site:"UF Health Gainesville",
    has_insurance:true, insurance_type:"Private", deprivation_index:0.08, fraction_poverty:0.09,
    has_depression:false, has_anxiety:false, has_alcohol_use:false, has_bipolar:false,
    has_recent_acute:false, visits_14d:7, refill_by_14:true, sdoh_unemployed:false, sdoh_homeless:false,
    dob:"2000-08-15", initiation_date:"2025-10-18",
    shap_values:[
      {label:"7 clinic visits",     shap_value:0.30, direction:"decreases_risk"},
      {label:"Private insurance",   shap_value:0.12, direction:"decreases_risk"},
      {label:"Low deprivation",     shap_value:0.08, direction:"decreases_risk"},
    ],
    score_history:[{day:0,score:0.28},{day:14,score:0.30},{day:30,score:0.31},{day:45,score:0.31}],
    events:[
      {type:"model", date:"Nov 1, 2025",  title:"T14 Assessment", body:"Score 0.30. Strong engagement.", severity:"info"},
      {type:"model", date:"Oct 18, 2025", title:"T0 Assessment",  body:"Initiated. Score 0.28.", severity:"neutral"},
    ],
  },
  {
    id:10, mrn:"MR-0660", name:"S. Anderson", first:"S.", last:"Anderson", initials:"SA",
    treatment_day:60, risk_score_t0:0.18, risk_score_t14:0.19, risk_level:"low", score_delta:+0.01,
    race:"White", sex:"Male", top_risk_factor:"Good engagement, insured",
    open_alerts:0, last_contact:"Dec 1", site:"UF Health Gainesville",
    has_insurance:true, insurance_type:"Private", deprivation_index:0.06, fraction_poverty:0.07,
    has_depression:false, has_anxiety:false, has_alcohol_use:false, has_bipolar:false,
    has_recent_acute:false, visits_14d:10, refill_by_14:true, sdoh_unemployed:false, sdoh_homeless:false,
    dob:"1978-05-04", initiation_date:"2025-10-03",
    shap_values:[
      {label:"10 clinic visits",    shap_value:0.38, direction:"decreases_risk"},
      {label:"Private insurance",   shap_value:0.14, direction:"decreases_risk"},
      {label:"Low poverty rate",    shap_value:0.10, direction:"decreases_risk"},
    ],
    score_history:[{day:0,score:0.18},{day:14,score:0.18},{day:30,score:0.19},{day:60,score:0.19}],
    events:[
      {type:"model", date:"Oct 17, 2025", title:"T14 Assessment", body:"Score 0.18. Excellent engagement.", severity:"info"},
      {type:"model", date:"Oct 3, 2025",  title:"T0 Assessment",  body:"Initiated. Score 0.18.", severity:"neutral"},
    ],
  },
  {
    id:11, mrn:"MR-0712", name:"H. Carter", first:"H.", last:"Carter", initials:"HC",
    treatment_day:75, risk_score_t0:0.14, risk_score_t14:0.12, risk_level:"low", score_delta:-0.02,
    race:"White", sex:"Female", top_risk_factor:"Strong early visits",
    open_alerts:0, last_contact:"Dec 2", site:"UF Health Gainesville",
    has_insurance:true, insurance_type:"Medicare", deprivation_index:0.04, fraction_poverty:0.05,
    has_depression:false, has_anxiety:false, has_alcohol_use:false, has_bipolar:false,
    has_recent_acute:false, visits_14d:14, refill_by_14:true, sdoh_unemployed:false, sdoh_homeless:false,
    dob:"1962-11-19", initiation_date:"2025-09-18",
    shap_values:[
      {label:"14 clinic visits",    shap_value:0.45, direction:"decreases_risk"},
      {label:"Medicare insurance",  shap_value:0.12, direction:"decreases_risk"},
    ],
    score_history:[{day:0,score:0.14},{day:14,score:0.13},{day:30,score:0.12},{day:75,score:0.12}],
    events:[
      {type:"model", date:"Oct 2, 2025",  title:"T14 Assessment", body:"Score 0.13. Improving trajectory.", severity:"info"},
      {type:"model", date:"Sep 18, 2025", title:"T0 Assessment",  body:"Initiated. Score 0.14.", severity:"neutral"},
    ],
  },
];

// ── Mock alerts ───────────────────────────────────────────────────────────────

export const ALERTS: Alert[] = [
  {id:1,  patient_id:3,  patient_name:"M. Rivera",    mrn:"MR-1204", alert_type:"refill_missed",     priority:"critical", status:"open",     title:"Refill Not Collected — M. Rivera (MR-1204)",          detail:"Patient had pharmacy refill due Nov 30. Not collected as of Dec 2. Day 12 of treatment. T14 score 0.79. Recommend outreach today.", tags:["Critical","Day 12","Refill Miss"],      triggered_at:"2h ago",  actioned_at:null},
  {id:2,  patient_id:2,  patient_name:"T. Johnson",   mrn:"MR-0891", alert_type:"acute_event",       priority:"critical", status:"open",     title:"Acute Event Detected — T. Johnson (MR-0891)",          detail:"EHR export flagged ED visit on Dec 1. Patient is Black/AA Female, Day 9. Historical data shows −14.9% retention impact for this subgroup under acute events.", tags:["Critical","Acute Event","High Fragility Group"], triggered_at:"6h ago",  actioned_at:null},
  {id:3,  patient_id:0,  patient_name:"All patients", mrn:"—",       alert_type:"model_update",      priority:"medium",   status:"open",     title:"Model Update — 11 Patients Reassessed at Day 14",      detail:"T14 landmark model ran on 11 patients reaching Day 14 today. 3 scores increased above 0.55 threshold. 2 existing high-risk patients showed improvement.", tags:["Model Update","3 Escalated","2 Improved"],      triggered_at:"8h ago",  actioned_at:null},
  {id:4,  patient_id:1,  patient_name:"D. Washington",mrn:"MR-0412", alert_type:"missed_appointment",priority:"critical", status:"open",     title:"Missed Appointment — D. Washington (MR-0412)",         detail:"Scheduled Day 16 follow-up not attended. No-show recorded. Combined with prior ED visit, T14 score updated to 0.87. Escalated to critical.", tags:["Escalated","Missed Visit"],                     triggered_at:"18h ago", actioned_at:null},
  {id:5,  patient_id:5,  patient_name:"C. Davis",     mrn:"MR-0560", alert_type:"day14_due",         priority:"medium",   status:"open",     title:"T14 Assessment Due — C. Davis (MR-0560)",              detail:"Patient reached Day 14. T14 landmark model re-assessment pending. T14 model achieves AUC 0.922 vs 0.875 at T0.", tags:["Day 14 Due","Model Update"],                    triggered_at:"1d ago",  actioned_at:null},
  {id:6,  patient_id:4,  patient_name:"R. Thompson",  mrn:"MR-0334", alert_type:"critical_score",    priority:"critical", status:"open",     title:"Critical Risk Score — R. Thompson (MR-0334)",          detail:"T14 score 0.76 exceeds critical threshold. Acute event + homeless + uninsured. Immediate outreach required.", tags:["Critical","Acute Event","Homeless"],             triggered_at:"31h ago", actioned_at:null},
  {id:7,  patient_id:6,  patient_name:"A. Martinez",  mrn:"MR-0723", alert_type:"score_increase",    priority:"high",     status:"open",     title:"Score Increase +0.11 — A. Martinez (MR-0723)",         detail:"Risk score increased from 0.52 to 0.63. Deprivation + unemployment driving trajectory. Review within 48h.", tags:["High","Score Increase"],                        triggered_at:"2d ago",  actioned_at:null},
  {id:8,  patient_id:0,  patient_name:"Cohort",       mrn:"—",       alert_type:"weekly_summary",    priority:"low",      status:"resolved", title:"Weekly Cohort Summary — Nov 25–Dec 1",                 detail:"158 active patients. 7 critical, 23 high risk. 3 patients discharged retention complete. Cohort 90-day retention tracking at 76.4%.", tags:["Weekly Report"],                                triggered_at:"Dec 1",   actioned_at:"Dec 1"},
  {id:9,  patient_id:0,  patient_name:"System",       mrn:"—",       alert_type:"model_update",      priority:"low",      status:"resolved", title:"Data Import Complete — UF Health Export Nov 28",       detail:"EHR export processed. 34 new visit records, 12 pharmacy records, 4 ED visits integrated. Model scores updated for 47 patients.", tags:["System","Import OK"],                            triggered_at:"Nov 28",  actioned_at:"Nov 28"},
];
