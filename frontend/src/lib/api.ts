import axios from "axios";

const BASE = import.meta.env.VITE_API_URL || "http://localhost:8000";

export const api = axios.create({
  baseURL: BASE,
  headers: { "Content-Type": "application/json" },
});

// Inject JWT on every request
api.interceptors.request.use(config => {
  const token = localStorage.getItem("token");
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

// ── Types ─────────────────────────────────────────────────────────────────────

export interface PatientSummary {
  id:              number;
  mrn:             string;
  name:            string;
  treatment_day:   number;
  risk_score_t14:  number | null;
  risk_score_t0:   number | null;
  risk_level:      "critical" | "high" | "medium" | "low" | null;
  score_delta:     number | null;
  race:            string | null;
  sex:             string | null;
  top_risk_factor: string | null;
  open_alerts:     number;
  last_contact:    string | null;
}

export interface Alert {
  id:           number;
  patient_id:   number;
  alert_type:   string;
  priority:     string;
  status:       string;
  title:        string;
  detail:       string | null;
  context_json: Record<string, any> | null;
  triggered_at: string;
  actioned_at:  string | null;
}

export interface ShapValue {
  feature:       string;
  label:         string;
  shap_value:    number;
  direction:     "increases_risk" | "decreases_risk";
  feature_value: number;
}

export interface PatientDetail {
  id:             number;
  mrn:            string;
  first_name:     string;
  last_name:      string;
  dob:            string;
  race:           string | null;
  sex:            string | null;
  initiation_date:string;
  treatment_day:  number;
  risk_score_t0:  number | null;
  risk_score_t14: number | null;
  risk_level:     string | null;
  has_insurance:  boolean;
  deprivation_index: number | null;
  has_depression: boolean;
  has_anxiety:    boolean;
  has_alcohol_use:boolean;
  has_bipolar:    boolean;
  has_recent_acute: boolean | null;
  visits_14d:     number | null;
  shap_values:    ShapValue[] | null;
}

// ── API helpers ───────────────────────────────────────────────────────────────

export const patientsApi = {
  list:    (params?: Record<string, any>) => api.get<PatientSummary[]>("/api/patients/", { params }),
  stats:   ()                             => api.get("/api/patients/stats"),
  get:     (id: number)                   => api.get<PatientDetail>(`/api/patients/${id}`),
  rescore: (id: number)                   => api.post(`/api/patients/${id}/rescore`),
  logOutreach: (id: number, data: any)    => api.post(`/api/patients/${id}/outreach`, data),
};

export const alertsApi = {
  list:   (params?: Record<string, any>) => api.get<Alert[]>("/api/alerts/", { params }),
  action: (id: number, notes?: string)   => api.patch(`/api/alerts/${id}/action`, { notes }),
  rules:  ()                             => api.get("/api/alerts/rules"),
  toggleRule: (id: number, active: boolean) => api.patch(`/api/alerts/rules/${id}`, { is_active: active }),
};

export const analyticsApi = {
  overview:     ()       => api.get("/api/analytics/overview"),
  byRiskGroup:  (p: any) => api.get("/api/analytics/by-risk-group", { params: p }),
  bySubgroup:   (p: any) => api.get("/api/analytics/by-subgroup", { params: p }),
  oddsRatios:   ()       => api.get("/api/analytics/odds-ratios"),
  importance:   ()       => api.get("/api/analytics/feature-importance"),
};

export const pipelineApi = {
  status:  ()           => api.get("/api/pipeline/status"),
  trigger: (file: File) => {
    const form = new FormData();
    form.append("file", file);
    return api.post("/api/pipeline/upload", form, {
      headers: { "Content-Type": "multipart/form-data" }
    });
  },
};
