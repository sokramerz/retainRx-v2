/**
 * Analytics.tsx — RetainRx Population Analytics (v2 — Feedback Implementation)
 * Production-ready, React 18 + TypeScript + D3.js + TanStack Query
 *
 * CHANGES FROM v1 (per feedback doc):
 *  §F1  Small-N warning badges (N<60 → asterisk + tooltip)
 *  §F2  CI toggle on Retention Trajectory (shaded error bands)
 *  §F3  Relative Risk in Heatmap ("1.5× cohort avg") + SD-based coloring + Sort by Disparity
 *  §F4  Dynamic SHAP chart keyed to selectedSubgroup
 *  §F5  Root-Cause hover tooltip on Divergence Alert (W10)
 *  §F6  "Review W10 Divergent Patients" shortcut under Generate Focus List
 *  §F7  Human-language Brier Score tooltip ("Excellent Calibration — …")
 *  §F8  Threshold Slider for missed-risk / false-negative rate
 */

import React, {
  useState,
  useEffect,
  useRef,
  useCallback,
  createContext,
  useContext,
  useMemo,
  ErrorInfo,
} from "react";
import * as d3 from "d3";
import { useQuery } from "@tanstack/react-query";

// ─────────────────────────────────────────────────────────────
// TYPES
// ─────────────────────────────────────────────────────────────

type TimeState = "T0" | "T14";
type TabId = "ops" | "equity" | "model";
type Sex = "M" | "F";

interface SubgroupDatum {
  id: string;
  label: string;
  race: string;
  sex: Sex;
  n: number;
  ret_t0: number;
  ret_t14: number;
  auc_t0: number;
  auc_t14: number;
  fpr_t0: number;
  fpr_t14: number;
  dep_pct: number;
  acute_pct: number;
  acute_impact: number;
  engagement_t14: number;
  phq9_composite: number;
  brier: number;
  insufficient: boolean; // N < 20
  smallN: boolean;       // §F1 N < 60 — warn but still show
}

interface OverviewData {
  global_auc: number;
  avg_retention: number;
  cohort_n: number;
  high_risk_n: number;
  missed_risk: number;
  avg_depression: number;
  brier_score: number;
  auc_delta: number;
}

interface FeatureImportance {
  feature: string;
  label: string;
  mean_drop: number;
}

interface OddsRatio {
  label: string;
  or: number;
  lo: number;
  hi: number;
  p: number;
  protective: boolean;
}

// ─────────────────────────────────────────────────────────────
// CONSTANTS & MOCK DATA
// ─────────────────────────────────────────────────────────────

const RACE_COLOR: Record<string, string> = {
  White: "#1A5FA8",
  "Black/AA": "#C0392B",
  Hispanic: "#E67E22",
  "None Ind": "#27AE60",
  Multi: "#8E44AD",
  AIAN: "#2C3E50",
  Asian: "#16A085",
  NHPI: "#D35400",
};

const ALL_RACES = ["White","Black/AA","Hispanic","None Ind","Multi","AIAN","Asian","NHPI"];
const ALL_SEXES: Sex[] = ["M", "F"];

const SUBGROUP_DATA: SubgroupDatum[] = [
  { id:"wf",    label:"White · F",       race:"White",    sex:"F", n:604, ret_t0:72.1, ret_t14:78.3, auc_t0:.650, auc_t14:.764, fpr_t0:12, fpr_t14:11, dep_pct:47.8, acute_pct:31.0, acute_impact:+9.9,  engagement_t14:92, phq9_composite:22, brier:.068, insufficient:false, smallN:false },
  { id:"wm",    label:"White · M",       race:"White",    sex:"M", n:456, ret_t0:73.0, ret_t14:78.0, auc_t0:.680, auc_t14:.799, fpr_t0:11, fpr_t14:10, dep_pct:44.1, acute_pct:41.0, acute_impact:+0.5,  engagement_t14:91, phq9_composite:19, brier:.071, insufficient:false, smallN:false },
  { id:"bam",   label:"Black/AA · M",    race:"Black/AA", sex:"M", n:246, ret_t0:64.0, ret_t14:62.0, auc_t0:.590, auc_t14:.665, fpr_t0:34, fpr_t14:32, dep_pct:28.5, acute_pct:56.9, acute_impact:-8.8,  engagement_t14:68, phq9_composite:45, brier:.091, insufficient:false, smallN:false },
  { id:"baf",   label:"Black/AA · F",    race:"Black/AA", sex:"F", n:162, ret_t0:65.0, ret_t14:68.0, auc_t0:.660, auc_t14:.747, fpr_t0:29, fpr_t14:26, dep_pct:54.9, acute_pct:48.1, acute_impact:-14.9, engagement_t14:72, phq9_composite:41, brier:.088, insufficient:false, smallN:false },
  { id:"hisp",  label:"Hispanic · M",    race:"Hispanic", sex:"M", n:134, ret_t0:68.0, ret_t14:71.0, auc_t0:.620, auc_t14:.710, fpr_t0:22, fpr_t14:20, dep_pct:38.2, acute_pct:42.0, acute_impact:+2.1,  engagement_t14:80, phq9_composite:31, brier:.079, insufficient:false, smallN:false },
  { id:"hispf", label:"Hispanic · F",    race:"Hispanic", sex:"F", n:89,  ret_t0:70.0, ret_t14:73.0, auc_t0:.640, auc_t14:.730, fpr_t0:19, fpr_t14:17, dep_pct:41.5, acute_pct:38.0, acute_impact:+4.2,  engagement_t14:83, phq9_composite:28, brier:.075, insufficient:false, smallN:false },
  { id:"nim",   label:"None Ind. · M",   race:"None Ind", sex:"M", n:108, ret_t0:65.0, ret_t14:69.0, auc_t0:.790, auc_t14:.849, fpr_t0:28, fpr_t14:25, dep_pct:45.4, acute_pct:43.5, acute_impact:+11.0, engagement_t14:72, phq9_composite:39, brier:.082, insufficient:false, smallN:false },
  { id:"nif",   label:"None Ind. · F",   race:"None Ind", sex:"F", n:62,  ret_t0:62.0, ret_t14:66.0, auc_t0:.790, auc_t14:.839, fpr_t0:31, fpr_t14:28, dep_pct:32.3, acute_pct:32.3, acute_impact:+18.1, engagement_t14:69, phq9_composite:42, brier:.086, insufficient:false, smallN:false },
  { id:"mtpm",  label:"Multi · M",       race:"Multi",    sex:"M", n:54,  ret_t0:71.0, ret_t14:74.0, auc_t0:.500, auc_t14:.697, fpr_t0:18, fpr_t14:16, dep_pct:40.7, acute_pct:33.3, acute_impact:+11.1, engagement_t14:81, phq9_composite:31, brier:.077, insufficient:false, smallN:true  },
  { id:"mtpf",  label:"Multi · F",       race:"Multi",    sex:"F", n:59,  ret_t0:68.0, ret_t14:71.0, auc_t0:.680, auc_t14:.729, fpr_t0:21, fpr_t14:18, dep_pct:42.4, acute_pct:27.1, acute_impact:+5.2,  engagement_t14:79, phq9_composite:33, brier:.080, insufficient:false, smallN:true  },
  { id:"aianm", label:"AIAN · M",        race:"AIAN",     sex:"M", n:30,  ret_t0:52.0, ret_t14:55.0, auc_t0:.620, auc_t14:.650, fpr_t0:52, fpr_t14:50, dep_pct:36.7, acute_pct:36.7, acute_impact:-33.5, engagement_t14:45, phq9_composite:58, brier:.109, insufficient:false, smallN:true  },
  { id:"aianf", label:"AIAN · F",        race:"AIAN",     sex:"F", n:27,  ret_t0:55.0, ret_t14:58.0, auc_t0:.630, auc_t14:.660, fpr_t0:48, fpr_t14:46, dep_pct:48.1, acute_pct:32.0, acute_impact:+3.1,  engagement_t14:48, phq9_composite:55, brier:.104, insufficient:false, smallN:true  },
  { id:"asm",   label:"Asian · M",       race:"Asian",    sex:"M", n:42,  ret_t0:74.0, ret_t14:77.0, auc_t0:.720, auc_t14:.810, fpr_t0:14, fpr_t14:12, dep_pct:31.2, acute_pct:22.4, acute_impact:+6.8,  engagement_t14:88, phq9_composite:25, brier:.072, insufficient:false, smallN:true  },
  { id:"asf",   label:"Asian · F",       race:"Asian",    sex:"F", n:38,  ret_t0:75.0, ret_t14:79.0, auc_t0:.730, auc_t14:.820, fpr_t0:12, fpr_t14:10, dep_pct:29.8, acute_pct:19.1, acute_impact:+8.2,  engagement_t14:90, phq9_composite:22, brier:.069, insufficient:false, smallN:true  },
  { id:"nhpim", label:"NHPI · M",        race:"NHPI",     sex:"M", n:15,  ret_t0:58.0, ret_t14:61.0, auc_t0:.600, auc_t14:.640, fpr_t0:38, fpr_t14:36, dep_pct:44.0, acute_pct:40.0, acute_impact:-5.0,  engagement_t14:55, phq9_composite:48, brier:.098, insufficient:true,  smallN:true  },
  { id:"nhpif", label:"NHPI · F",        race:"NHPI",     sex:"F", n:12,  ret_t0:60.0, ret_t14:63.0, auc_t0:.610, auc_t14:.650, fpr_t0:35, fpr_t14:33, dep_pct:46.0, acute_pct:37.0, acute_impact:-2.0,  engagement_t14:58, phq9_composite:45, brier:.095, insufficient:true,  smallN:true  },
];

const OVERVIEW_T0: OverviewData = {
  global_auc: 0.875, avg_retention: 70.2, cohort_n: 1933,
  high_risk_n: 520, missed_risk: 83, avg_depression: 41, brier_score: 0.074, auc_delta: 0.012,
};
const OVERVIEW_T14: OverviewData = {
  global_auc: 0.922, avg_retention: 76.4, cohort_n: 1933,
  high_risk_n: 312, missed_risk: 61, avg_depression: 38, brier_score: 0.058, auc_delta: 0.047,
};

const COMORBIDITY_DATA = [
  { label:"Polysubstance Use",  pct:61.4, n:1187, retention:66.2, trend:+2.2, color:"#C0392B" },
  { label:"Depression",         pct:47.2, n:912,  retention:71.8, trend:-1.4, color:"#1A5FA8" },
  { label:"Anxiety",            pct:38.6, n:745,  retention:73.1, trend:+5.0, color:"#5B8DD9" },
  { label:"Chronic Pain",       pct:29.8, n:576,  retention:68.4, trend:+1.1, color:"#7A4A00" },
  { label:"PTSD",               pct:24.1, n:466,  retention:64.9, trend:+2.7, color:"#8E44AD" },
  { label:"Housing Instability",pct:18.7, n:361,  retention:58.2, trend:+3.4, color:"#E67E22" },
  { label:"Bipolar Disorder",   pct:15.3, n:296,  retention:62.7, trend:-0.8, color:"#2C3E50" },
];

const ACUTE_WEEKS = Array.from({length:12},(_,i)=>({
  week:`W${i+1}`,
  ed:  [14,16,13,18,21,19,22,20,17,15,23,25][i],
  inp: [6, 7, 5, 8, 9, 8,10, 9, 7, 6,11,12][i],
}));

const PHARMACY_WEEKS = Array.from({length:12},(_,i)=>({
  week:`W${i+1}`,
  fillRate:[88,86,85,87,84,82,81,83,85,86,84,82][i],
  rejRate: [4, 5, 6, 5, 7, 8, 9, 7, 6, 5, 7, 9][i],
}));

const FEATURE_IMPORTANCE: FeatureImportance[] = [
  { feature:"visits_14d",     label:"Early clinic visits (≤14d)", mean_drop:0.241 },
  { feature:"no_health_ins",  label:"No health insurance",        mean_drop:0.183 },
  { feature:"prior_admit_30d",label:"Prior admit within 30d",     mean_drop:0.124 },
  { feature:"age_at_start",   label:"Age at treatment start",     mean_drop:0.098 },
  { feature:"polysubst",      label:"Polysubstance use",          mean_drop:0.087 },
  { feature:"housing_instab", label:"Housing instability",        mean_drop:0.071 },
  { feature:"phq9_baseline",  label:"PHQ-9 baseline score",       mean_drop:0.063 },
  { feature:"t14_fill",       label:"Day 14 Rx fill",             mean_drop:0.058 },
  { feature:"prior_od",       label:"Prior overdose event",       mean_drop:0.044 },
  { feature:"engagement_score",label:"Patient engagement score",  mean_drop:0.037 },
];

const ODDS_RATIOS: OddsRatio[] = [
  { label:"Early clinic visit (≤14d)", or:0.31, lo:0.22, hi:0.44, p:0.0001, protective:true },
  { label:"Day 14 Rx fill completed",  or:0.37, lo:0.28, hi:0.49, p:0.0001, protective:true },
  { label:"Case manager assigned",     or:0.52, lo:0.40, hi:0.68, p:0.0001, protective:true },
  { label:"High engagement score",     or:0.61, lo:0.48, hi:0.77, p:0.0003, protective:true },
  { label:"No health insurance",       or:2.14, lo:1.78, hi:2.57, p:0.0001, protective:false },
  { label:"Housing instability",       or:2.48, lo:1.98, hi:3.10, p:0.0001, protective:false },
  { label:"Polysubstance use",         or:1.87, lo:1.55, hi:2.26, p:0.0001, protective:false },
  { label:"Prior 30d admission",       or:1.63, lo:1.32, hi:2.02, p:0.0002, protective:false },
  { label:"AIAN race/ethnicity",       or:2.68, lo:1.94, hi:3.70, p:0.0001, protective:false },
  { label:"PHQ-9 ≥ 15 at baseline",   or:1.44, lo:1.18, hi:1.75, p:0.0004, protective:false },
];

const AUC_TREND = Array.from({length:16},(_,i)=>({
  week:`W${i+1}`,
  auc:[.891,.895,.899,.902,.905,.908,.911,.910,.913,.916,.918,.919,.920,.921,.922,.922][i],
  lo: [.871,.875,.879,.882,.885,.888,.891,.890,.893,.896,.898,.899,.900,.901,.902,.902][i],
  hi: [.911,.915,.919,.922,.925,.928,.931,.930,.933,.936,.938,.939,.940,.941,.942,.942][i],
}));

const MODEL_EVENT_MARKERS = [
  {
    week:"W5",
    label:"New claims feed added",
    short:"Claims feed",
    detail:"A new claims feed improved visibility into recent fills and acute care use.",
  },
  {
    week:"W9",
    label:"T14 dynamic model launched",
    short:"T14 update",
    detail:"Day-14 follow-up and fill behavior were added, which is where the biggest lift starts.",
  },
  {
    week:"W13",
    label:"Pharmacy QA rules deployed",
    short:"Pharmacy QA",
    detail:"Missing pharmacy records were cleaned up, improving reliability and stabilizing AUC.",
  },
];

// §F4 — Per-subgroup SHAP data
const SHAP_BY_SUBGROUP: Record<string, {label:string;shap:number;color:string}[]> = {
  _global: [
    { label:"visits_14d",      shap:+0.24, color:"#C0392B" },
    { label:"no_health_ins",   shap:+0.18, color:"#C0392B" },
    { label:"prior_admit_30d", shap:+0.12, color:"#E67E22" },
    { label:"polysubst",       shap:+0.09, color:"#E67E22" },
    { label:"housing_instab",  shap:+0.07, color:"#E67E22" },
    { label:"age_at_start",    shap:-0.05, color:"#1A5FA8" },
    { label:"engagement_score",shap:-0.08, color:"#1A5FA8" },
    { label:"t14_fill",        shap:-0.11, color:"#1A5C2E" },
  ],
  aianm: [
    { label:"pharmacy_dist",   shap:+0.31, color:"#C0392B" },
    { label:"missed_visits",   shap:+0.27, color:"#C0392B" },
    { label:"no_health_ins",   shap:+0.21, color:"#C0392B" },
    { label:"housing_instab",  shap:+0.14, color:"#E67E22" },
    { label:"polysubst",       shap:+0.10, color:"#E67E22" },
    { label:"t14_fill",        shap:-0.06, color:"#1A5FA8" },
    { label:"engagement_score",shap:-0.04, color:"#1A5FA8" },
    { label:"visits_14d",      shap:-0.03, color:"#1A5C2E" },
  ],
  aianf: [
    { label:"pharmacy_dist",   shap:+0.29, color:"#C0392B" },
    { label:"missed_visits",   shap:+0.24, color:"#C0392B" },
    { label:"no_health_ins",   shap:+0.19, color:"#C0392B" },
    { label:"housing_instab",  shap:+0.12, color:"#E67E22" },
    { label:"polysubst",       shap:+0.08, color:"#E67E22" },
    { label:"t14_fill",        shap:-0.07, color:"#1A5FA8" },
    { label:"engagement_score",shap:-0.05, color:"#1A5FA8" },
    { label:"visits_14d",      shap:-0.04, color:"#1A5C2E" },
  ],
  bam: [
    { label:"no_health_ins",   shap:+0.32, color:"#C0392B" },
    { label:"prior_admit_30d", shap:+0.21, color:"#C0392B" },
    { label:"polysubst",       shap:+0.16, color:"#E67E22" },
    { label:"housing_instab",  shap:+0.13, color:"#E67E22" },
    { label:"missed_visits",   shap:+0.09, color:"#E67E22" },
    { label:"t14_fill",        shap:-0.12, color:"#1A5FA8" },
    { label:"engagement_score",shap:-0.09, color:"#1A5FA8" },
    { label:"visits_14d",      shap:-0.07, color:"#1A5C2E" },
  ],
  baf: [
    { label:"no_health_ins",   shap:+0.28, color:"#C0392B" },
    { label:"dep_severity",    shap:+0.22, color:"#C0392B" },
    { label:"prior_admit_30d", shap:+0.17, color:"#E67E22" },
    { label:"polysubst",       shap:+0.11, color:"#E67E22" },
    { label:"housing_instab",  shap:+0.08, color:"#E67E22" },
    { label:"t14_fill",        shap:-0.14, color:"#1A5FA8" },
    { label:"engagement_score",shap:-0.10, color:"#1A5FA8" },
    { label:"visits_14d",      shap:-0.06, color:"#1A5C2E" },
  ],
};

// ─────────────────────────────────────────────────────────────
// GLOBAL CONTEXT
// ─────────────────────────────────────────────────────────────

interface AnalyticsCtx {
  timeState: TimeState;
  setTimeState: (t: TimeState) => void;
  selectedSubgroup: string | null;
  setSelectedSubgroup: (id: string | null) => void;
  hiddenRaces: Set<string>;
  hiddenSexes: Set<string>;
  toggleRace: (r: string) => void;
  toggleSex: (s: Sex) => void;
  activeTab: TabId;
  setActiveTab: (t: TabId) => void;
  riskThreshold: number;        // §F8
  setRiskThreshold: (v: number) => void;
  plainEnglish: boolean;
  setPlainEnglish: (v: boolean) => void;
}

const Ctx = createContext<AnalyticsCtx>({} as AnalyticsCtx);
const useCtx = () => useContext(Ctx);

// ─────────────────────────────────────────────────────────────
// MOCK API FETCHERS
// ─────────────────────────────────────────────────────────────

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
async function fetchOverview(timeState: TimeState): Promise<OverviewData> {
  await sleep(400);
  return timeState === "T0" ? OVERVIEW_T0 : OVERVIEW_T14;
}
async function fetchSubgroups(_timeState: TimeState): Promise<SubgroupDatum[]> {
  await sleep(500);
  return SUBGROUP_DATA;
}
async function fetchFeatureImportance(): Promise<FeatureImportance[]> {
  await sleep(350);
  return FEATURE_IMPORTANCE;
}
async function fetchOddsRatios(): Promise<OddsRatio[]> {
  await sleep(350);
  return ODDS_RATIOS;
}

// ─────────────────────────────────────────────────────────────
// UTILITIES
// ─────────────────────────────────────────────────────────────

const FONT_MONO = "'JetBrains Mono','Cascadia Code',monospace";
const FONT_BODY = "'DM Sans','IBM Plex Sans',system-ui,sans-serif";

function useResizeObserver(ref: React.RefObject<Element>) {
  const [dims, setDims] = useState({ width: 0, height: 0 });
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(entries => {
      const e = entries[0];
      setDims({ width: e.contentRect.width, height: e.contentRect.height });
    });
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, [ref]);
  return dims;
}

// ─────────────────────────────────────────────────────────────
// ERROR BOUNDARY
// ─────────────────────────────────────────────────────────────

interface EBState { hasError: boolean; }
class ChartErrorBoundary extends React.Component<
  { children: React.ReactNode; label: string },
  EBState
> {
  state: EBState = { hasError: false };
  static getDerivedStateFromError(): EBState { return { hasError: true }; }
  componentDidCatch(e: Error, info: ErrorInfo) { console.error("Chart error:", e, info); }
  render() {
    if (this.state.hasError) return (
      <div style={{ border:"1px solid #f5c0c0", borderRadius:6, padding:"20px 16px",
        background:"#fdf0f0", textAlign:"center" }}>
        <div style={{ fontSize:12, color:"#8B1A1A", fontWeight:600, marginBottom:8 }}>
          ⚠ {this.props.label} failed to load
        </div>
        <button onClick={() => this.setState({ hasError: false })}
          style={{ padding:"5px 14px", border:"1px solid #f5c0c0", borderRadius:4,
            background:"#fff", fontSize:11, cursor:"pointer", color:"#8B1A1A" }}>
          Retry Connection
        </button>
      </div>
    );
    return this.props.children;
  }
}

// ─────────────────────────────────────────────────────────────
// SVG SKELETON
// ─────────────────────────────────────────────────────────────

function SvgSkeleton({ h = 240 }: { h?: number }) {
  return (
    <div style={{ height: h, borderRadius: 6, overflow: "hidden",
      background: "linear-gradient(90deg,#f0f0f0 25%,#fafafa 50%,#f0f0f0 75%)",
      backgroundSize: "200% 100%", animation: "shimmer 1.4s infinite" }}>
      <style>{`@keyframes shimmer{0%{background-position:200% 0}100%{background-position:-200% 0}}`}</style>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────
// §F1 — SMALL-N BADGE COMPONENT
// ─────────────────────────────────────────────────────────────

function SmallNBadge({ n, style }: { n: number; style?: React.CSSProperties }) {
  const [showTip, setShowTip] = useState(false);
  return (
    <span
      style={{ position:"relative", display:"inline-flex", alignItems:"center",
        cursor:"help", ...style }}
      onMouseEnter={() => setShowTip(true)}
      onMouseLeave={() => setShowTip(false)}
    >
      <span style={{
        display:"inline-flex", alignItems:"center", justifyContent:"center",
        width:14, height:14, borderRadius:"50%", background:"#F59E0B",
        color:"#fff", fontSize:9, fontWeight:800, fontFamily:FONT_MONO,
        lineHeight:1, flexShrink:0,
      }}>*</span>
      {showTip && (
        <div style={{
          position:"absolute", bottom:"calc(100% + 6px)", left:"50%",
          transform:"translateX(-50%)", background:"rgba(15,23,42,0.93)",
          color:"#fff", borderRadius:5, padding:"7px 10px", fontSize:10,
          fontFamily:FONT_BODY, pointerEvents:"none", zIndex:200,
          whiteSpace:"nowrap", boxShadow:"0 4px 12px rgba(0,0,0,0.3)",
          lineHeight:1.5,
        }}>
          <div style={{ fontWeight:700, color:"#FCD34D", marginBottom:2 }}>⚠ Small Sample (N={n})</div>
          <div>Results may be statistically unstable.</div>
          <div>Interpret with caution.</div>
        </div>
      )}
    </span>
  );
}

// ─────────────────────────────────────────────────────────────
// STAT CARDS  (§F7: Brier Score human-language tooltip)
// ─────────────────────────────────────────────────────────────

function BrierTooltip({ score }: { score: number }) {
  const [show, setShow] = useState(false);
  const quality = score < 0.07 ? "Excellent" : score < 0.10 ? "Good" : score < 0.15 ? "Fair" : "Poor";
  const desc = score < 0.07
    ? "The model's predicted probabilities closely match actual outcomes."
    : score < 0.10
    ? "Predictions are generally well-calibrated with minor drift."
    : "Calibration needs attention — predictions diverge from outcomes.";

  return (
    <span
      style={{ position:"relative", display:"inline-block", cursor:"help" }}
      onMouseEnter={() => setShow(true)}
      onMouseLeave={() => setShow(false)}
    >
      <span style={{
        display:"inline-flex", alignItems:"center", justifyContent:"center",
        width:14, height:14, borderRadius:"50%", border:"1.5px solid #6B7280",
        color:"#6B7280", fontSize:9, fontWeight:800, fontFamily:FONT_MONO,
        lineHeight:1, marginLeft:4,
      }}>?</span>
      {show && (
        <div style={{
          position:"absolute", bottom:"calc(100% + 6px)", left:"50%",
          transform:"translateX(-50%)", background:"rgba(15,23,42,0.93)",
          color:"#fff", borderRadius:5, padding:"9px 12px", fontSize:10,
          fontFamily:FONT_BODY, pointerEvents:"none", zIndex:200,
          whiteSpace:"nowrap", boxShadow:"0 4px 12px rgba(0,0,0,0.3)",
          lineHeight:1.6, minWidth:260,
        }}>
          <div style={{ fontWeight:700, color:"#34D399", marginBottom:3 }}>
            Brier Score: {score.toFixed(3)} ({quality} Calibration)
          </div>
          <div style={{ color:"#D1FAE5" }}>{desc}</div>
          <div style={{ color:"#9CA3AF", marginTop:3, fontSize:9 }}>
            Scale: 0.00 (perfect) → 1.00 (worst possible)
          </div>
        </div>
      )}
    </span>
  );
}

function StatCards() {
  const { timeState, plainEnglish } = useCtx();
  const { data: ov, isLoading } = useQuery({
    queryKey: ["analytics","overview", timeState],
    queryFn: () => fetchOverview(timeState),
  });

  if (isLoading) return (
    <div style={{ display:"grid", gridTemplateColumns:"repeat(6,1fr)", gap:10, marginBottom:18 }}>
      {Array.from({length:6}).map((_,i)=>(
        <div key={i} style={{ borderRadius:6, height:88,
          background:"linear-gradient(90deg,#f0f0f0 25%,#fafafa 50%,#f0f0f0 75%)",
          backgroundSize:"200% 100%", animation:"shimmer 1.4s infinite" }}/>
      ))}
    </div>
  );

  if (!ov) return null;

  const cards = [
    { label: plainEnglish ? "ACCURACY SCORE" : "GLOBAL AUC", val: ov.global_auc.toFixed(3), sub:`↑ +${ov.auc_delta.toFixed(3)} vs prev`,
      subColor:"#1A5C2E", color:"#0d0d0d", border:"#1A5FA8", extra: null },
    { label: plainEnglish ? "AVERAGE RETENTION" : "AVG RETENTION", val:`${ov.avg_retention}%`, sub:`of N=${ov.cohort_n.toLocaleString()}`,
      subColor:"#909090", color:"#0d0d0d", border:"#1A5FA8", extra: null },
    { label: plainEnglish ? "HIGH-RISK PATIENTS" : "HIGH-RISK N", val: ov.high_risk_n.toLocaleString(), sub:`${(ov.high_risk_n/ov.cohort_n*100).toFixed(1)}% of Population`,
      subColor:"#909090", color:"#C0392B", border:"#C0392B", extra: null },
    { label: plainEnglish ? "MISSED AT-RISK PATIENTS" : "MISSED RISK", val:`${ov.missed_risk}%`, sub: plainEnglish ? "Patients the model may fail to flag" : "False Negative Rate",
      subColor:"#909090", color:"#C0392B", border:"#C0392B", extra: null },
    { label: plainEnglish ? "DEPRESSION BURDEN" : "AVG DEPRESSION", val:`${ov.avg_depression}%`, sub:"PHQ-9 Composite",
      subColor:"#909090", color:"#0d0d0d", border:"#d4d4d4", extra: null },
    { label: plainEnglish ? "PREDICTION RELIABILITY" : "BRIER SCORE", val: ov.brier_score.toFixed(3), sub:"Excellent Calibration",
      subColor:"#1A5C2E", color:"#0d0d0d", border:"#d4d4d4",
      extra: <BrierTooltip score={ov.brier_score} /> },
  ];

  return (
    <div style={{ display:"grid", gridTemplateColumns:"repeat(6,1fr)", gap:10, marginBottom:18 }}>
      {cards.map(c => (
        <div key={c.label} style={{
          background:"#fff", border:`1px solid ${c.border}22`,
          borderTop:`3px solid ${c.border}`, borderRadius:6, padding:"12px 14px",
          boxShadow:"0 1px 4px rgba(0,0,0,0.06), 0 2px 8px rgba(0,0,0,0.04)",
        }}>
          <div style={{ fontSize:9, fontWeight:700, letterSpacing:".1em", textTransform:"uppercase",
            color:"#909090", marginBottom:6, fontFamily:FONT_BODY }}>{c.label}</div>
          <div style={{ display:"flex", alignItems:"center", gap:2 }}>
            <div style={{ fontSize:24, fontWeight:700, fontFamily:FONT_MONO, color:c.color,
              lineHeight:1, marginBottom:4 }}>{c.val}</div>
            {c.extra}
          </div>
          <div style={{ fontSize:10, color:c.subColor, fontFamily:FONT_BODY }}>{c.sub}</div>
        </div>
      ))}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────
// FILTER CHIPS
// ─────────────────────────────────────────────────────────────

function FilterChips() {
  const { hiddenRaces, hiddenSexes, toggleRace, toggleSex } = useCtx();
  return (
    <div style={{ display:"flex", alignItems:"center", gap:8, flexWrap:"wrap",
      padding:"10px 16px", background:"#f8f9fb", border:"1px solid #e5e7eb",
      borderRadius:6, marginBottom:14 }}>
      <span style={{ fontSize:10, fontWeight:700, letterSpacing:".08em",
        textTransform:"uppercase", color:"#6b7280", fontFamily:FONT_BODY, flexShrink:0 }}>
        RACE/ETHNICITY
      </span>
      {ALL_RACES.map(race => {
        const active = !hiddenRaces.has(race);
        const color = RACE_COLOR[race] || "#555";
        return (
          <button key={race} onClick={() => toggleRace(race)} style={{
            display:"inline-flex", alignItems:"center", gap:5, padding:"3px 10px",
            borderRadius:12, border:`1px solid ${active ? color : "#d4d4d4"}`,
            cursor:"pointer", fontSize:11, fontFamily:FONT_BODY, fontWeight:500,
            background: active ? color + "18" : "#f0f0f0",
            color: active ? color : "#aaa", transition:"all .15s",
          }}>
            <div style={{ width:6, height:6, borderRadius:"50%",
              background: active ? color : "#ccc" }}/>
            {race}
          </button>
        );
      })}
      <div style={{ width:1, height:20, background:"#e0e0e0", margin:"0 4px" }}/>
      <span style={{ fontSize:10, fontWeight:700, letterSpacing:".08em",
        textTransform:"uppercase", color:"#6b7280", fontFamily:FONT_BODY, flexShrink:0 }}>
        SEX
      </span>
      {ALL_SEXES.map(sex => {
        const active = !hiddenSexes.has(sex);
        return (
          <button key={sex} onClick={() => toggleSex(sex)} style={{
            padding:"3px 12px", borderRadius:12, border:"1px solid",
            cursor:"pointer", fontSize:11, fontWeight:600, fontFamily:FONT_BODY,
            background: active ? "#1A5FA8" : "#f0f0f0",
            borderColor: active ? "#1A5FA8" : "#d4d4d4",
            color: active ? "#fff" : "#aaa", transition:"all .15s",
          }}>
            {sex === "F" ? "Female" : "Male"}
          </button>
        );
      })}
      <button style={{ marginLeft:"auto", display:"flex", alignItems:"center", gap:5,
        padding:"4px 12px", border:"1px solid #d4d4d4", borderRadius:12, background:"#fff",
        cursor:"pointer", fontSize:11, color:"#555", fontFamily:FONT_BODY }}>
        ⊞ Advanced Filters
      </button>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────
// SCATTER PLOT — Retention vs. Model AUC  (§F1 small-N indicators)
// ─────────────────────────────────────────────────────────────

function ScatterPlot({ data }: { data: SubgroupDatum[] }) {
  const { selectedSubgroup, setSelectedSubgroup, timeState, plainEnglish } = useCtx();
  const svgRef = useRef<SVGSVGElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const dims = useResizeObserver(wrapRef);
  const W = dims.width || 460;
  const H = 300;
  const [hovered, setHovered] = useState<{ x: number; y: number; d: SubgroupDatum } | null>(null);
  const retKey = useCallback((d: SubgroupDatum) => timeState === "T0" ? d.ret_t0 : d.ret_t14, [timeState]);
  const aucKey = useCallback((d: SubgroupDatum) => timeState === "T0" ? d.auc_t0 : d.auc_t14, [timeState]);

  useEffect(() => {
    const svg = d3.select(svgRef.current!);
    svg.selectAll("*").remove();
    if (!data.length) return;

    const m = { top:24, right:24, bottom:52, left:60 };
    const iW = W - m.left - m.right;
    const iH = H - m.top - m.bottom;
    svg.attr("viewBox", `0 0 ${W} ${H}`);

    const g = svg.append("g").attr("transform", `translate(${m.left},${m.top})`);

    const xSc = d3.scaleLinear().domain([48, 85]).range([0, iW]);
    const ySc = d3.scaleLinear().domain([0.45, 0.92]).range([iH, 0]);
    const rSc = d3.scaleSqrt().domain([0, 650]).range([0, 26]);

    svg.append("defs")
      .append("clipPath")
      .attr("id", "scatter-clip")
      .append("rect")
      .attr("x", m.left)
      .attr("y", m.top)
      .attr("width", iW)
      .attr("height", iH);

    g.append("g").selectAll("line").data(xSc.ticks(7)).join("line")
      .attr("x1",d=>xSc(d)).attr("x2",d=>xSc(d)).attr("y1",0).attr("y2",iH)
      .style("stroke","#E5E7EB").style("stroke-dasharray","3,3");
    g.append("g").selectAll("line").data(ySc.ticks(6)).join("line")
      .attr("x1",0).attr("x2",iW).attr("y1",d=>ySc(d as number)).attr("y2",d=>ySc(d as number))
      .style("stroke","#E5E7EB").style("stroke-dasharray","3,3");

    g.append("g").attr("transform",`translate(0,${iH})`)
      .call(d3.axisBottom(xSc).ticks(7).tickFormat(d => d + "%"))
      .call(g => g.selectAll("text").style("font-size","10px").style("font-family",FONT_MONO))
      .call(g => g.select(".domain").style("stroke","#d4d4d4"));
    g.append("g")
      .call(d3.axisLeft(ySc).ticks(5).tickFormat(d => (d as number).toFixed(2)))
      .call(g => g.selectAll("text").style("font-size","10px").style("font-family",FONT_MONO))
      .call(g => g.select(".domain").style("stroke","#d4d4d4"));

    g.append("text").attr("x",iW/2).attr("y",iH+40).attr("text-anchor","middle")
      .style("font-size","10px").style("fill","#6b7280").style("font-family",FONT_MONO)
      .text(plainEnglish ? "RETENTION RATE" : "RETENTION RATE (%)");
    g.append("text").attr("transform","rotate(-90)").attr("x",-iH/2).attr("y",-46)
      .attr("text-anchor","middle").style("font-size","10px").style("fill","#6b7280")
      .style("font-family",FONT_MONO).text(plainEnglish ? "ACCURACY SCORE" : "MODEL AUC (ACCURACY)");

    const plot = g.append("g").attr("clip-path", "url(#scatter-clip)");

    data.forEach(d => {
      plot.append("line")
        .attr("x1", xSc(d.ret_t0)).attr("y1", ySc(d.auc_t0))
        .attr("x2", xSc(retKey(d))).attr("y2", ySc(aucKey(d)))
        .style("stroke", RACE_COLOR[d.race] || "#888")
        .style("stroke-width", 1)
        .style("stroke-dasharray","3,2")
        .style("opacity", d.id === selectedSubgroup ? 0.6 : 0.15);
    });

    const bubbles = plot.selectAll(".bubble").data(data).join("g").attr("class","bubble")
      .attr("transform", d => `translate(${xSc(retKey(d))},${ySc(aucKey(d))})`)
      .style("cursor", d => d.insufficient ? "not-allowed" : "pointer")
      .on("click", (_, d) => {
        if (d.insufficient) return;
        setSelectedSubgroup(selectedSubgroup === d.id ? null : d.id);
      })
      .on("mousemove", function(event, d) {
        const [ex, ey] = d3.pointer(event, svgRef.current!);
        setHovered({ x: ex + 12, y: ey - 12, d });
      })
      .on("mouseleave", () => setHovered(null));

    bubbles.each(function(d) {
      const el = d3.select(this);
      const r = rSc(d.n);
      const isSelected = d.id === selectedSubgroup;
      const fill = d.insufficient ? "#ccc" : RACE_COLOR[d.race] || "#888";
      const opacity = d.insufficient ? 0.4 : selectedSubgroup && !isSelected ? 0.25 : 0.82;

      if (d.sex === "F") {
        el.append("circle").attr("r", r)
          .style("fill", fill).style("opacity", opacity)
          .style("stroke", isSelected ? "#0d0d0d" : fill)
          .style("stroke-width", isSelected ? 2.5 : 1.5);
      } else {
        el.append("rect")
          .attr("x", -r * 0.9).attr("y", -r * 0.9)
          .attr("width", r * 1.8).attr("height", r * 1.8).attr("rx", 3)
          .style("fill", fill).style("opacity", opacity)
          .style("stroke", isSelected ? "#0d0d0d" : fill)
          .style("stroke-width", isSelected ? 2.5 : 1.5);
      }

      if (d.smallN && !d.insufficient) {
        el.append("circle").attr("cx", r * 0.7).attr("cy", -r * 0.7).attr("r", 5)
          .style("fill","#F59E0B").style("stroke","#fff").style("stroke-width",1.2);
        el.append("text").attr("x", r * 0.7).attr("y", -r * 0.7 + 3.5)
          .attr("text-anchor","middle")
          .style("font-size","7px").style("font-family",FONT_MONO).style("fill","#fff")
          .style("font-weight","800").text("*");
      }

      if (isSelected) {
        el.append("text")
          .text(d.race === "None Ind" ? "N.Ind" : d.race)
          .attr("dy", r + 11)
          .attr("text-anchor","middle")
          .style("font-size","9px")
          .style("font-family",FONT_MONO)
          .style("fill", fill)
          .style("font-weight","700");
      }

      el.append("title").text(
        d.insufficient
          ? "Insufficient data (N<20) for statistical significance"
          : d.smallN
          ? `${d.label} · N=${d.n} · ⚠ Small sample — results may be statistically unstable`
          : `${d.label} · N=${d.n}`
      );
    });

    return () => { svg.selectAll("*").remove(); };
  }, [data, selectedSubgroup, timeState, W, plainEnglish]);

  return (
    <div ref={wrapRef} style={{ width:"100%", position:"relative" }}>
      <div style={{ display:"flex", alignItems:"center", gap:6, marginBottom:4 }}>
        <span style={{ display:"inline-flex", alignItems:"center", justifyContent:"center",
          width:13, height:13, borderRadius:"50%", background:"#F59E0B",
          color:"#fff", fontSize:8, fontWeight:800, fontFamily:FONT_MONO }}>*</span>
        <span style={{ fontSize:9.5, color:"#92400E", fontFamily:FONT_BODY }}>
          Small sample size (N&lt;60) — interpret with caution
        </span>
      </div>
      <svg ref={svgRef} width="100%" height={H} style={{ display:"block", overflow:"visible" }}/>
      {hovered && (
        <div style={{
          position:"absolute", top: hovered.y, left: hovered.x,
          background:"rgba(15,23,42,0.94)", color:"#fff", borderRadius:6,
          padding:"8px 12px", fontSize:10, fontFamily:FONT_BODY, pointerEvents:"none",
          zIndex:50, boxShadow:"0 6px 20px rgba(0,0,0,0.35)", lineHeight:1.55,
        }}>
          <div style={{ fontWeight:700, marginBottom:3 }}>{hovered.d.label}</div>
          <div>Retention: {retKey(hovered.d).toFixed(1)}%</div>
          <div>{plainEnglish ? "Accuracy score" : "AUC"}: {aucKey(hovered.d).toFixed(3)}</div>
          <div>N = {hovered.d.n}</div>
          {hovered.d.smallN && !hovered.d.insufficient && (
            <div style={{ color:"#FCD34D" }}>Small sample, interpret with caution</div>
          )}
        </div>
      )}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────
// TRAJECTORY CHART  (§F2: CI toggle, §F5: Root-Cause W10 tooltip)
// ─────────────────────────────────────────────────────────────

function TrajectoryChart({ data }: { data: SubgroupDatum[] }) {
  const { selectedSubgroup, setSelectedSubgroup } = useCtx();
  const svgRef = useRef<SVGSVGElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const dims = useResizeObserver(wrapRef);
  const W = dims.width || 460;
  const H = 280;
  const [tooltip, setTooltip] = useState<{x:number;y:number;items:{label:string;ret:number;color:string}[]}|null>(null);
  const [showCI, setShowCI] = useState(false); // §F2
  const [showW10Tip, setShowW10Tip] = useState(false); // §F5
  const [w10TipPos, setW10TipPos] = useState({ x: 0, y: 0 });

  useEffect(() => {
    const svg = d3.select(svgRef.current!);
    svg.selectAll("*").remove();
    if (!data.length) return;

    const m = { top:20, right:20, bottom:52, left:52 };
    const iW = W - m.left - m.right;
    const iH = H - m.top - m.bottom;
    svg.attr("viewBox", `0 0 ${W} ${H}`);

    const g = svg.append("g").attr("transform", `translate(${m.left},${m.top})`);
    const xSc = d3.scaleLinear().domain([0, 1]).range([0, iW]);
    const ySc = d3.scaleLinear().domain([45, 90]).range([iH, 0]);

    g.append("g").call(d3.axisLeft(ySc).tickSize(-iW).tickFormat("" as any))
      .call(g => g.selectAll("line").style("stroke","#E5E7EB").style("stroke-dasharray","3,3"))
      .call(g => g.select(".domain").remove());

    g.append("g").attr("transform",`translate(0,${iH})`)
      .call(d3.axisBottom(xSc).tickValues([0,1]).tickFormat((_,i)=>["T0 (Intake)","T14 (Maintenance)"][i]))
      .call(g => g.selectAll("text").style("font-size","11px").style("font-family",FONT_MONO));
    g.append("g")
      .call(d3.axisLeft(ySc).ticks(5).tickFormat(d => d + "%"))
      .call(g => g.selectAll("text").style("font-size","10px").style("font-family",FONT_MONO))
      .call(g => g.select(".domain").remove());

    // §F2 — CI bands when toggle is on
    if (showCI) {
      data.forEach(d => {
        const ci = d.n > 100 ? 2.5 : d.n > 50 ? 4.5 : 7.0;
        const color = RACE_COLOR[d.race] || "#888";
        const opacity = selectedSubgroup ? (d.id === selectedSubgroup ? 0.12 : 0.03) : 0.08;

        // polygon connecting the CI band from T0 to T14
        const pts = [
          [xSc(0), ySc(d.ret_t0 + ci)],
          [xSc(1), ySc(d.ret_t14 + ci)],
          [xSc(1), ySc(d.ret_t14 - ci)],
          [xSc(0), ySc(d.ret_t0 - ci)],
        ].map(p => p.join(",")).join(" ");

        g.append("polygon").attr("points", pts)
          .style("fill", color).style("opacity", opacity);
      });
    }

    data.forEach(d => {
      const isSelected = d.id === selectedSubgroup;
      const opacity = selectedSubgroup ? (isSelected ? 1 : 0.15) : 0.78;
      const strokeW = isSelected ? 3.5 : 1.8;

      g.append("line")
        .attr("x1", xSc(0)).attr("y1", ySc(d.ret_t0))
        .attr("x2", xSc(1)).attr("y2", ySc(d.ret_t14))
        .style("stroke", RACE_COLOR[d.race] || "#888")
        .style("stroke-width", strokeW)
        .style("opacity", d.insufficient ? opacity * 0.3 : opacity)
        .style("stroke-dasharray", d.sex === "M" ? "5,3" : "none")
        .style("cursor","pointer")
        .on("click", () => setSelectedSubgroup(selectedSubgroup === d.id ? null : d.id));

      [0,1].forEach(tp => {
        g.append("circle")
          .attr("cx", xSc(tp)).attr("cy", ySc(tp === 0 ? d.ret_t0 : d.ret_t14))
          .attr("r", isSelected ? 5 : 3.5)
          .style("fill", RACE_COLOR[d.race] || "#888")
          .style("opacity", opacity)
          .style("cursor","pointer")
          .on("click", () => setSelectedSubgroup(selectedSubgroup === d.id ? null : d.id));
      });
    });

    // §F5 — Divergence Alert with interactive hover zone
    const alertX = xSc(0.7);
    g.append("line")
      .attr("x1", alertX).attr("x2", alertX).attr("y1", 0).attr("y2", iH)
      .style("stroke","#E67E22").style("stroke-width",1.5).style("stroke-dasharray","4,3").style("opacity",.7);

    const alertRect = g.append("rect")
      .attr("x", alertX + 4).attr("y", 4).attr("width", 92).attr("height", 18).attr("rx",3)
      .style("fill","#FFF3CD").style("stroke","#E67E22").style("stroke-width",.8)
      .style("cursor","help");
    g.append("text").attr("x", alertX + 8).attr("y", 17)
      .style("font-size","8.5px").style("font-family",FONT_BODY).style("fill","#78350f")
      .style("cursor","help").style("pointer-events","none")
      .text("⚠ Divergence Alert: W10");

    // Invisible wider hit target for W10
    g.append("rect")
      .attr("x", alertX).attr("y", 0).attr("width", 100).attr("height", 24).attr("rx", 3)
      .style("fill","transparent").style("cursor","help")
      .on("mousemove", function(event) {
        const [ex, ey] = d3.pointer(event, svgRef.current!);
        setW10TipPos({ x: ex + m.left + 4, y: ey + m.top });
        setShowW10Tip(true);
      })
      .on("mouseleave", () => setShowW10Tip(false));

    // Crosshair overlay
    const crosshair = g.append("line").attr("y1",0).attr("y2",iH)
      .style("stroke","#9CA3AF").style("stroke-width",1).style("stroke-dasharray","4,3")
      .style("opacity",0).style("pointer-events","none");

    const overlay = g.append("rect").attr("width",iW).attr("height",iH)
      .style("fill","transparent").style("cursor","crosshair");

    overlay.on("mousemove", function(event) {
      const [mx] = d3.pointer(event);
      const tp = xSc.invert(mx);
      const snapped = tp < 0.5 ? 0 : 1;
      const sx = xSc(snapped);
      crosshair.attr("x1",sx).attr("x2",sx).style("opacity",1);
      const items = data.filter(d => !d.insufficient).map(d => ({
        label: d.label,
        ret: snapped === 0 ? d.ret_t0 : d.ret_t14,
        color: RACE_COLOR[d.race] || "#888",
      }));
      const [ex, ey] = d3.pointer(event, svgRef.current!);
      setTooltip({ x: ex + m.left + 10, y: ey, items });
    }).on("mouseleave", () => {
      crosshair.style("opacity",0);
      setTooltip(null);
    });

    // Legend
    const legData = Array.from(new Set(data.map(d => d.race)));
    legData.forEach((race, i) => {
      const lx = (i % 4) * 98;
      const ly = iH + 32 + Math.floor(i/4)*14;
      g.append("line").attr("x1",lx).attr("x2",lx+14).attr("y1",ly+4).attr("y2",ly+4)
        .style("stroke", RACE_COLOR[race] || "#888").style("stroke-width",2);
      g.append("text").attr("x",lx+18).attr("y",ly+8)
        .style("font-size","9px").style("font-family",FONT_MONO).style("fill", RACE_COLOR[race] || "#888")
        .text(race);
    });

    return () => { svg.selectAll("*").remove(); };
  }, [data, selectedSubgroup, W, showCI]);

  return (
    <div ref={wrapRef} style={{ width:"100%", position:"relative" }}>
      {/* §F2 — CI toggle */}
      <div style={{ display:"flex", alignItems:"center", justifyContent:"flex-end", marginBottom:6, gap:8 }}>
        <span style={{ fontSize:10, color:"#6B7280", fontFamily:FONT_BODY }}>
          Confidence Intervals
        </span>
        <button
          onClick={() => setShowCI(v => !v)}
          style={{
            display:"flex", alignItems:"center", gap:4,
            padding:"3px 10px", borderRadius:12, border:`1px solid ${showCI ? "#1A5FA8" : "#d4d4d4"}`,
            background: showCI ? "#EFF6FF" : "#f0f0f0",
            color: showCI ? "#1A5FA8" : "#9CA3AF",
            fontSize:10, fontFamily:FONT_BODY, fontWeight:600, cursor:"pointer", transition:"all .15s",
          }}>
          <span style={{
            width:10, height:10, borderRadius:2, background: showCI ? "#1A5FA8" : "#d4d4d4",
            display:"inline-flex", alignItems:"center", justifyContent:"center", flexShrink:0,
          }}>
            {showCI && <span style={{ color:"#fff", fontSize:8, lineHeight:1, fontWeight:800 }}>✓</span>}
          </span>
          Show CI bands
        </button>
      </div>

      <svg ref={svgRef} width="100%" height={H} style={{ display:"block", overflow:"visible" }}/>

      {/* Crosshair tooltip */}
      {tooltip && (
        <div style={{ position:"absolute", top: tooltip.y - 10, left: tooltip.x,
          background:"rgba(15,23,42,0.92)", color:"#fff", borderRadius:5,
          padding:"8px 12px", fontSize:11, fontFamily:FONT_MONO, pointerEvents:"none",
          zIndex:50, boxShadow:"0 4px 12px rgba(0,0,0,0.3)", minWidth:160 }}>
          {tooltip.items.map(it => (
            <div key={it.label} style={{ display:"flex", justifyContent:"space-between",
              gap:16, padding:"1px 0", color:it.color }}>
              <span>{it.label}</span>
              <span style={{ fontWeight:700 }}>{it.ret.toFixed(1)}%</span>
            </div>
          ))}
        </div>
      )}

      {/* §F5 — Root-Cause W10 hover tooltip */}
      {showW10Tip && (
        <div style={{
          position:"absolute", top: w10TipPos.y - 10, left: w10TipPos.x,
          background:"rgba(15,23,42,0.95)", color:"#fff", borderRadius:6,
          padding:"10px 14px", fontSize:10, fontFamily:FONT_BODY, pointerEvents:"none",
          zIndex:100, boxShadow:"0 6px 20px rgba(0,0,0,0.4)", maxWidth:260, lineHeight:1.6,
          border:"1px solid rgba(230,126,34,0.4)",
        }}>
          <div style={{ fontWeight:700, color:"#FCD34D", marginBottom:4, fontSize:11 }}>
            ⚠ Divergence Root Cause — W10
          </div>
          <div style={{ color:"#FED7AA", marginBottom:6 }}>
            <b>+40%</b> increase in "Missed Visits" in AIAN subgroup starting <b>Day 7</b>.
          </div>
          <div style={{ color:"#D1D5DB", fontSize:9.5, borderTop:"1px solid rgba(255,255,255,0.1)", paddingTop:6 }}>
            <div>• Pharmacy distance barrier detected</div>
            <div>• Insurance coverage gap flagged (W9–W11)</div>
            <div>• Case manager contact rate dropped 38%</div>
          </div>
        </div>
      )}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────
// HEATMAP  (§F3: Relative Risk, SD-based coloring, Sort toggle)
// ─────────────────────────────────────────────────────────────

function DisparityHeatmap({ data }: { data: SubgroupDatum[] }) {
  const { selectedSubgroup, setSelectedSubgroup, timeState } = useCtx();
  const svgRef = useRef<SVGSVGElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [tipState, setTipState] = useState<{x:number;y:number;text:string;rrText:string}|null>(null);
  const [sortByDisparity, setSortByDisparity] = useState(false); // §F3

  const COLS = ["RETENTION RATE","AUC ACC.","MISSED RISK","ENGAGEMENT","PHQ-9 D."];
  const allRaces = ALL_RACES.filter(r => data.some(d => d.race === r));

  // §F3 — Compute global stats per column for sorting
  const getVal = useCallback((d: SubgroupDatum, col: string, ts: TimeState) => {
    const isT14 = ts === "T14";
    switch(col) {
      case "RETENTION RATE": return isT14 ? d.ret_t14 : d.ret_t0;
      case "AUC ACC.":       return (isT14 ? d.auc_t14 : d.auc_t0) * 100;
      case "MISSED RISK":    return isT14 ? d.fpr_t14 : d.fpr_t0;
      case "ENGAGEMENT":     return d.engagement_t14;
      case "PHQ-9 D.":       return d.phq9_composite;
      default: return 0;
    }
  }, []);

  const raceAvg = useCallback((race: string, col: string) => {
    const rows = data.filter(d => d.race === race);
    return rows.length ? (d3.mean(rows, d => getVal(d, col, timeState)) || 0) : 0;
  }, [data, getVal, timeState]);

  const globalAvg = useCallback((col: string) => {
    return d3.mean(data, d => getVal(d, col, timeState)) || 0;
  }, [data, getVal, timeState]);

  const globalSD = useCallback((col: string) => {
    return d3.deviation(data, d => getVal(d, col, timeState)) || 1;
  }, [data, getVal, timeState]);

  // §F3 — Compute total disparity score per race (sum of absolute z-scores)
  const disparityScore = useCallback((race: string) => {
    return COLS.reduce((sum, col) => {
      const avg = raceAvg(race, col);
      const mean = globalAvg(col);
      const sd = globalSD(col);
      return sum + Math.abs((avg - mean) / sd);
    }, 0);
  }, [raceAvg, globalAvg, globalSD]);

  const races = useMemo(() => {
    if (!sortByDisparity) return allRaces;
    return [...allRaces].sort((a, b) => disparityScore(b) - disparityScore(a));
  }, [allRaces, sortByDisparity, disparityScore]);

  // §F3 — SD-based cell color
  const sdColor = useCallback((z: number, col: string) => {
    const isGood = ["RETENTION RATE","AUC ACC.","ENGAGEMENT"].includes(col);
    // For "good" cols, positive z = green; negative z = red
    // For "bad" cols (MISSED RISK, PHQ-9), positive z = red; negative z = green
    const signedZ = isGood ? z : -z;
    if (Math.abs(z) < 1)   return signedZ >= 0 ? "#D1FAE5" : "#FEE2E2"; // within 1 SD
    if (Math.abs(z) < 2)   return signedZ >= 0 ? "#6EE7B7" : "#FCA5A5"; // 1–2 SD
    return                          signedZ >= 0 ? "#10B981" : "#EF4444"; // >2 SD (critical)
  }, []);

  const sdTextColor = useCallback((fillColor: string) => {
    const lightColors = ["#D1FAE5","#FEE2E2","#6EE7B7","#FCA5A5"];
    return lightColors.includes(fillColor) ? "#1a1a1a" : "#fff";
  }, []);

  useEffect(() => {
    const svg = d3.select(svgRef.current!);
    svg.selectAll("*").remove();

    const CW = 80, CH = 38, PL = 82, PT = 32, PR = 16, PB = 24;
    const W = PL + COLS.length * CW + PR;
    const H = PT + races.length * CH + PB;
    svg.attr("viewBox", `0 0 ${W} ${H}`).attr("width","100%");

    // Column headers
    COLS.forEach((col, ci) => {
      svg.append("text").attr("x", PL + ci * CW + CW/2).attr("y", PT - 8)
        .attr("text-anchor","middle")
        .style("font-size","8.5px").style("font-family",FONT_MONO).style("fill","#6b7280")
        .style("font-weight","600").text(col);
    });

    races.forEach((race, ri) => {
      const raceRows = data.filter(d => d.race === race);
      if (!raceRows.length) return;
      const hasSmallN = raceRows.some(d => d.smallN);

      // Row label
      const labelGroup = svg.append("g");
      labelGroup.append("text").attr("x", PL - 10).attr("y", PT + ri * CH + CH/2 + 4)
        .attr("text-anchor","end")
        .style("font-size","10px").style("font-family",FONT_BODY).style("font-weight","500")
        .style("fill", selectedSubgroup && raceRows.every(d => d.id !== selectedSubgroup)
          ? "#ccc" : RACE_COLOR[race] || "#555")
        .text(race);

      // §F1 — Small-N asterisk on row label
      if (hasSmallN) {
        labelGroup.append("circle")
          .attr("cx", PL - 4).attr("cy", PT + ri * CH + CH/2)
          .attr("r", 5).style("fill","#F59E0B").style("stroke","#fff").style("stroke-width",1);
        labelGroup.append("text")
          .attr("x", PL - 4).attr("y", PT + ri * CH + CH/2 + 3.5)
          .attr("text-anchor","middle")
          .style("font-size","7px").style("font-family",FONT_MONO).style("fill","#fff")
          .style("font-weight","800").text("*");
      }

      COLS.forEach((col, ci) => {
        const avg = raceAvg(race, col);
        const mean = globalAvg(col);
        const sd = globalSD(col);
        const z = (avg - mean) / sd;

        // §F3 — SD-based coloring
        const fillColor = sdColor(z, col);
        const textColor = sdTextColor(fillColor);
        const isSelected = raceRows.some(d => d.id === selectedSubgroup);
        const cellOpacity = selectedSubgroup ? (isSelected ? 1 : 0.45) : 1;

        // §F3 — Relative Risk
        const relRisk = avg / mean;
        const pctDiff = ((avg - mean) / mean * 100);
        const rrLabel = relRisk >= 1
          ? `${relRisk.toFixed(2)}× cohort avg`
          : `${relRisk.toFixed(2)}× cohort avg`;

        const cell = svg.append("g").style("cursor","pointer")
          .on("click", () => {
            const first = raceRows[0];
            setSelectedSubgroup(selectedSubgroup === first.id ? null : first.id);
          })
          .on("mousemove", (event) => {
            const [ex, ey] = d3.pointer(event, svgRef.current!);
            const direction = pctDiff > 0 ? "above" : "below";
            const isGoodCol = ["RETENTION RATE","AUC ACC.","ENGAGEMENT"].includes(col);
            const implication = isGoodCol
              ? (pctDiff > 0 ? "↑ better" : "↓ worse")
              : (pctDiff > 0 ? "↑ worse" : "↓ better");
            setTipState({
              x: ex, y: ey,
              rrText: `${relRisk.toFixed(2)}× the cohort average of ${mean.toFixed(1)}${col==="AUC ACC."||(col==="AUC ACC.") ? "" : "%"}`,
              text: `${Math.abs(pctDiff).toFixed(0)}% ${direction} cohort avg · ${Math.abs(z).toFixed(1)} SD · ${implication}`,
            });
          })
          .on("mouseleave", () => setTipState(null));

        cell.append("rect")
          .attr("x", PL + ci * CW + 2).attr("y", PT + ri * CH + 2)
          .attr("width", CW - 4).attr("height", CH - 4).attr("rx", 3)
          .style("fill", fillColor).style("opacity", cellOpacity)
          .style("stroke", isSelected ? "#0d0d0d" : "none")
          .style("stroke-width", isSelected ? 1.5 : 0);

        // Main value
        cell.append("text")
          .attr("x", PL + ci * CW + CW/2).attr("y", PT + ri * CH + CH/2)
          .attr("text-anchor","middle")
          .style("font-size","10px").style("font-family",FONT_MONO)
          .style("fill", textColor).style("font-weight","600")
          .text(col === "AUC ACC." ? (avg/100).toFixed(2) : avg.toFixed(0) + "%");

        // §F3 — Relative Risk sub-label
        cell.append("text")
          .attr("x", PL + ci * CW + CW/2).attr("y", PT + ri * CH + CH/2 + 11)
          .attr("text-anchor","middle")
          .style("font-size","7px").style("font-family",FONT_MONO)
          .style("fill", textColor).style("opacity", 0.75)
          .text(rrLabel);
      });
    });

    // SD legend
    const legY = PT + races.length * CH + 8;
    const legItems = [
      { color:"#D1FAE5", label:"Within 1 SD (avg)" },
      { color:"#6EE7B7", label:"1–2 SD" },
      { color:"#10B981", label:">2 SD (better)" },
      { color:"#FEE2E2", label:"Within 1 SD (avg)" },
      { color:"#FCA5A5", label:"1–2 SD" },
      { color:"#EF4444", label:">2 SD (worse)" },
    ];
    legItems.forEach((item, i) => {
      const lx = PL + i * 70;
      svg.append("rect").attr("x",lx).attr("y",legY).attr("width",10).attr("height",10).attr("rx",2)
        .style("fill",item.color).style("stroke","#d4d4d4").style("stroke-width",.5);
      svg.append("text").attr("x",lx+13).attr("y",legY+8)
        .style("font-size","7.5px").style("font-family",FONT_BODY).style("fill","#6b7280")
        .text(item.label);
    });

    return () => { svg.selectAll("*").remove(); };
  }, [data, selectedSubgroup, timeState, races, sortByDisparity, raceAvg, globalAvg, globalSD, sdColor, sdTextColor]);

  return (
    <div ref={wrapRef} style={{ width:"100%", position:"relative" }}>
      {/* §F3 — Sort toggle */}
      <div style={{ display:"flex", alignItems:"center", justifyContent:"flex-end", marginBottom:8, gap:8 }}>
        <span style={{ fontSize:10, color:"#6B7280", fontFamily:FONT_BODY }}>Sort rows by disparity</span>
        <button
          onClick={() => setSortByDisparity(v => !v)}
          style={{
            display:"flex", alignItems:"center", gap:4,
            padding:"3px 10px", borderRadius:12,
            border:`1px solid ${sortByDisparity ? "#C0392B" : "#d4d4d4"}`,
            background: sortByDisparity ? "#FEF2F2" : "#f0f0f0",
            color: sortByDisparity ? "#C0392B" : "#9CA3AF",
            fontSize:10, fontFamily:FONT_BODY, fontWeight:600, cursor:"pointer", transition:"all .15s",
          }}>
          <span style={{
            width:10, height:10, borderRadius:2,
            background: sortByDisparity ? "#C0392B" : "#d4d4d4",
            display:"inline-flex", alignItems:"center", justifyContent:"center", flexShrink:0,
          }}>
            {sortByDisparity && <span style={{ color:"#fff", fontSize:8, lineHeight:1, fontWeight:800 }}>↓</span>}
          </span>
          Highest disparity first
        </button>
      </div>

      <svg ref={svgRef} style={{ display:"block", width:"100%" }}/>

      {tipState && (
        <div style={{ position:"absolute", top: tipState.y - 50, left: tipState.x + 10,
          background:"rgba(15,23,42,0.92)", color:"#fff", borderRadius:5,
          padding:"8px 12px", fontSize:10, fontFamily:FONT_BODY, pointerEvents:"none",
          zIndex:50, maxWidth:240, lineHeight:1.6 }}>
          {/* §F3 — Relative Risk prominent display */}
          <div style={{ fontWeight:700, color:"#FCD34D", marginBottom:3, fontSize:11 }}>
            {tipState.rrText}
          </div>
          <div style={{ color:"#D1D5DB" }}>{tipState.text}</div>
        </div>
      )}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────
// §F4 — SHAP Chart: dynamic per selected subgroup
// ─────────────────────────────────────────────────────────────

function ShapChart() {
  const { selectedSubgroup } = useCtx();
  const svgRef = useRef<SVGSVGElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const dims = useResizeObserver(wrapRef);
  const W = dims.width || 460;

  // §F4 — derive subgroup-specific SHAP if available
  const shapKey = selectedSubgroup && SHAP_BY_SUBGROUP[selectedSubgroup]
    ? selectedSubgroup
    : "_global";
  const featData = SHAP_BY_SUBGROUP[shapKey];
  const isSubgroupView = shapKey !== "_global";
  const selectedDatum = SUBGROUP_DATA.find(d => d.id === selectedSubgroup);

  const H = Math.max(220, featData.length * 28 + 60);

  useEffect(() => {
    const svg = d3.select(svgRef.current!);
    svg.selectAll("*").remove();

    const m = { top:10, right:56, bottom:30, left:130 };
    const iW = W - m.left - m.right;
    const iH = H - m.top - m.bottom;
    svg.attr("viewBox", `0 0 ${W} ${H}`);
    const g = svg.append("g").attr("transform",`translate(${m.left},${m.top})`);

    const xExt = Math.max(...featData.map(d => Math.abs(d.shap))) * 1.15;
    const xSc = d3.scaleLinear().domain([-xExt, xExt]).range([0, iW]);
    const ySc = d3.scaleBand().domain(featData.map(d=>d.label)).range([0,iH]).padding(.28);
    const zero = xSc(0);

    [-xExt * 0.67, -xExt * 0.33, 0, xExt * 0.33, xExt * 0.67].forEach(v => {
      g.append("line").attr("x1",xSc(v)).attr("x2",xSc(v)).attr("y1",0).attr("y2",iH)
        .style("stroke",v===0?"#9CA3AF":"#E5E7EB").style("stroke-width",v===0?1.5:1)
        .style("stroke-dasharray",v===0?"none":"3,3");
    });

    g.append("g").attr("transform",`translate(0,${iH})`)
      .call(d3.axisBottom(xSc).ticks(5).tickFormat(d => (+(d as number) > 0 ? "+" : "") + (d as number).toFixed(2)))
      .call(g => g.selectAll("text").style("font-size","9px").style("font-family",FONT_MONO))
      .call(g => g.select(".domain").style("stroke","#d4d4d4"));
    g.append("g").call(d3.axisLeft(ySc).tickSize(0))
      .call(g => g.select(".domain").remove())
      .call(g => g.selectAll("text").style("font-size","11px").style("font-family",FONT_BODY).style("fill","#374151"));

    g.append("text").attr("x",zero - 8).attr("y",-4).attr("text-anchor","end")
      .style("font-size","9px").style("font-family",FONT_BODY).style("fill","#1A5FA8").style("font-weight","600")
      .text("← PROTECTIVE");
    g.append("text").attr("x",zero + 8).attr("y",-4).attr("text-anchor","start")
      .style("font-size","9px").style("font-family",FONT_BODY).style("fill","#C0392B").style("font-weight","600")
      .text("RISK-INCREASING →");

    const t = d3.transition().duration(500).ease(d3.easeCubicOut);

    featData.forEach(d => {
      const y = ySc(d.label)!;
      const barW = Math.abs(xSc(d.shap) - zero);
      const x = d.shap >= 0 ? zero : xSc(d.shap);

      g.append("rect").attr("y", y).attr("height", ySc.bandwidth()).attr("rx",2)
        .attr("x", d.shap >= 0 ? zero : zero)
        .attr("width", 0)
        .style("fill", d.color)
        .transition(t as any)
        .attr("x", x)
        .attr("width", barW);

      g.append("text").attr("y", y + ySc.bandwidth()/2 + 4)
        .attr("text-anchor", d.shap >= 0 ? "start" : "end")
        .style("font-size","10px").style("font-family",FONT_MONO).style("fill",d.color)
        .style("font-weight","600")
        .attr("x", d.shap >= 0 ? zero + barW + 5 : zero - barW - 5)
        .text((d.shap > 0 ? "+" : "") + d.shap.toFixed(2));
    });

    return () => { svg.selectAll("*").remove(); };
  }, [W, H, featData]);

  return (
    <div ref={wrapRef} style={{ width:"100%" }}>
      {/* §F4 — subgroup context banner */}
      {isSubgroupView && selectedDatum ? (
        <div style={{
          background:"#EFF6FF", border:"1px solid #BFDBFE", borderRadius:5,
          padding:"6px 12px", marginBottom:8, display:"flex", alignItems:"center",
          justifyContent:"space-between",
        }}>
          <div>
            <span style={{ fontSize:10, fontWeight:700, color:"#1D4ED8", fontFamily:FONT_MONO }}>
              SHAP DRIVERS — {selectedDatum.label.toUpperCase()}
            </span>
            <span style={{ fontSize:9.5, color:"#3B82F6", marginLeft:8, fontFamily:FONT_BODY }}>
              Subgroup-specific drivers may differ from global average
            </span>
          </div>
          <span style={{ fontSize:9.5, color:"#6B7280", fontFamily:FONT_MONO }}>
            N={selectedDatum.n}
            {selectedDatum.smallN && <SmallNBadge n={selectedDatum.n} style={{ marginLeft:4 }}/>}
          </span>
        </div>
      ) : (
        <div style={{
          background:"#F9FAFB", border:"1px solid #e5e7eb", borderRadius:5,
          padding:"5px 12px", marginBottom:8,
        }}>
          <span style={{ fontSize:9.5, color:"#6B7280", fontFamily:FONT_BODY }}>
            Global SHAP — select a subgroup above to see subgroup-specific risk drivers
          </span>
        </div>
      )}
      <svg ref={svgRef} width="100%" height={H} style={{ display:"block" }}/>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────
// FOCUS PANEL  (§F6: W10 divergent patients shortcut, §F1 small-N badge)
// ─────────────────────────────────────────────────────────────

function FocusPanel({ data }: { data: SubgroupDatum[] }) {
  const { selectedSubgroup, setSelectedSubgroup } = useCtx();
  const selected = data.find(d => d.id === selectedSubgroup) || null;

  const comparisons = useMemo(() => {
    if (!selected) return [];
    return data
      .filter(d => d.id !== selected.id && !d.insufficient)
      .sort((a,b) => b.ret_t14 - a.ret_t14)
      .slice(0,3);
  }, [selected, data]);

  const retMax = Math.max(selected?.ret_t14 || 0, ...comparisons.map(d => d.ret_t14));
  const fprMax = Math.max(selected?.fpr_t14 || 0, ...comparisons.map(d => d.fpr_t14));

  if (!selected) return (
    <div style={{ background:"#1e2433", borderRadius:8, padding:"20px 16px", color:"#6b7280",
      fontSize:11, lineHeight:1.7, fontFamily:FONT_BODY, height:"100%" }}>
      <div style={{ fontSize:9, fontWeight:700, letterSpacing:".12em", textTransform:"uppercase",
        color:"#4B5563", marginBottom:12, fontFamily:FONT_MONO }}>SELECTED SUBGROUP</div>
      Click any bubble on the scatter chart, a row on the heatmap, or a line on the trajectory to inspect subgroup details.
    </div>
  );

  const delta = selected.ret_t14 - selected.ret_t0;

  return (
    <div style={{ background:"#1e2433", borderRadius:8, padding:"18px 16px", color:"#F9FAFB",
      fontFamily:FONT_BODY, height:"100%", display:"flex", flexDirection:"column", gap:0,
      overflowY:"auto" }}>
      {/* Header */}
      <div style={{ display:"flex", justifyContent:"space-between", alignItems:"flex-start", marginBottom:14 }}>
        <div>
          <div style={{ fontSize:9, fontWeight:700, letterSpacing:".12em", textTransform:"uppercase",
            color:"#9CA3AF", marginBottom:6, fontFamily:FONT_MONO }}>SELECTED SUBGROUP</div>
          <div style={{ display:"flex", alignItems:"center", gap:8 }}>
            <div style={{ fontSize:20, fontWeight:800, color:"#F9FAFB", lineHeight:1.1, letterSpacing:"-0.01em" }}>
              {selected.label.replace(" · "," - ")}
            </div>
            {/* §F1 — Small-N badge in panel header */}
            {selected.smallN && !selected.insufficient && (
              <SmallNBadge n={selected.n} style={{ marginTop:2 }} />
            )}
          </div>
          <div style={{ fontSize:10, color:"#9CA3AF", marginTop:4, fontFamily:FONT_MONO, letterSpacing:".06em" }}>
            N = {selected.n} PATIENTS
            {selected.smallN && (
              <span style={{ color:"#F59E0B", marginLeft:6 }}>· Statistical caution advised</span>
            )}
          </div>
        </div>
        <button onClick={() => setSelectedSubgroup(null)} style={{
          background:"none", border:"none", color:"#6B7280", cursor:"pointer", fontSize:18, lineHeight:1
        }}>×</button>
      </div>

      {/* Metric grid */}
      <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:10, marginBottom:14 }}>
        {[
          { label:"RETENTION (T0)", val:`${selected.ret_t0.toFixed(1)}%`, color:"#F9FAFB" },
          { label:"AUC (T0)",       val:selected.auc_t0.toFixed(3),      color:"#F9FAFB" },
          { label:"MISSED RISK",    val:`${selected.fpr_t0}%`,            color:"#F87171" },
          { label:"T0→T14 DELTA",   val:`${delta > 0 ? "+" : ""}${delta.toFixed(1)}%`,
            color: delta < 0 ? "#F87171" : "#34D399" },
        ].map(m => (
          <div key={m.label}>
            <div style={{ fontSize:8.5, fontWeight:700, letterSpacing:".1em", textTransform:"uppercase",
              color:"#6B7280", marginBottom:3, fontFamily:FONT_MONO }}>{m.label}</div>
            <div style={{ fontSize:20, fontWeight:800, color:m.color, fontFamily:FONT_MONO }}>{m.val}</div>
          </div>
        ))}
      </div>

      {/* Fragility warning */}
      {selected.acute_impact < -5 && (
        <div style={{ background:"rgba(239,68,68,0.12)", border:"1px solid rgba(239,68,68,0.3)",
          borderRadius:5, padding:"7px 10px", marginBottom:12 }}>
          <div style={{ fontSize:9, fontWeight:700, color:"#F87171", letterSpacing:".08em",
            textTransform:"uppercase", marginBottom:2, fontFamily:FONT_MONO }}>⚠ FRAGILE SUBGROUP</div>
          <div style={{ fontSize:10, color:"#FCA5A5", lineHeight:1.5 }}>
            {Math.abs(selected.acute_impact).toFixed(1)}pp retention collapse under acute events.
          </div>
        </div>
      )}

      {/* §F8 — Threshold Slider */}
      <ThresholdSliderPanel selected={selected} />

      {/* Primary CTA */}
      <button
        onClick={() => alert(`[Mock] Routing to Patient Roster filtered by: ${selected.label}, High-Risk status`)}
        style={{ width:"100%", padding:"10px 0", background:"#fff", border:"1px solid #fff",
          borderRadius:5, color:"#0d0d0d", fontWeight:700, fontSize:11, cursor:"pointer",
          letterSpacing:".08em", textTransform:"uppercase", marginBottom:8, fontFamily:FONT_BODY }}>
        GENERATE FOCUS LIST
      </button>

      {/* §F6 — W10 Divergent Patients shortcut */}
      <button
        onClick={() => alert(`[Mock] Opening Patient Roster — W10 Divergent Patients\nSubgroup: ${selected.label}\nFilter: Missed Visits spike Day 7–10, AIAN flag active`)}
        style={{ width:"100%", padding:"8px 0", background:"rgba(230,126,34,0.12)",
          border:"1px solid rgba(230,126,34,0.4)", borderRadius:5, color:"#FCD34D",
          fontWeight:600, fontSize:10, cursor:"pointer", letterSpacing:".06em",
          textTransform:"uppercase", marginBottom:16, fontFamily:FONT_BODY,
          display:"flex", alignItems:"center", justifyContent:"center", gap:6,
        }}>
        <span style={{ fontSize:11 }}>⚠</span> Review W10 Divergent Patients
      </button>

      {/* Comparison mini-bars */}
      {comparisons.length > 0 && (
        <>
          <div style={{ fontSize:9, fontWeight:700, letterSpacing:".1em", textTransform:"uppercase",
            color:"#6B7280", marginBottom:8, fontFamily:FONT_MONO }}>RETENTION BY SUBGROUP</div>
          {[selected, ...comparisons].map(d => (
            <div key={d.id} style={{ display:"flex", alignItems:"center", gap:8, marginBottom:6 }}>
              <div style={{ fontSize:10, color:"#D1D5DB", width:72, flexShrink:0, fontFamily:FONT_BODY }}>
                {d.race.toUpperCase()} - {d.sex}
              </div>
              <div style={{ flex:1, height:5, background:"#374151", borderRadius:3, overflow:"hidden" }}>
                <div style={{ height:"100%", borderRadius:3,
                  width:`${(d.ret_t14/retMax)*100}%`,
                  background: d.id === selected.id ? "#F9FAFB" : RACE_COLOR[d.race] || "#888" }}/>
              </div>
              <div style={{ fontSize:10, fontWeight:700, fontFamily:FONT_MONO, color:"#F9FAFB",
                width:30, textAlign:"right" }}>{d.ret_t14}%</div>
            </div>
          ))}

          <div style={{ fontSize:9, fontWeight:700, letterSpacing:".1em", textTransform:"uppercase",
            color:"#6B7280", marginBottom:8, marginTop:10, fontFamily:FONT_MONO }}>MISSED RISK (FPR)</div>
          {[selected, ...comparisons].map(d => (
            <div key={d.id} style={{ display:"flex", alignItems:"center", gap:8, marginBottom:6 }}>
              <div style={{ fontSize:10, color:"#D1D5DB", width:72, flexShrink:0, fontFamily:FONT_BODY }}>
                {d.race.toUpperCase()} - {d.sex}
              </div>
              <div style={{ flex:1, height:5, background:"#374151", borderRadius:3, overflow:"hidden" }}>
                <div style={{ height:"100%", borderRadius:3,
                  width:`${(d.fpr_t14/fprMax)*100}%`,
                  background: d.fpr_t14 > 30 ? "#EF4444" : "#F59E0B" }}/>
              </div>
              <div style={{ fontSize:10, fontWeight:700, fontFamily:FONT_MONO,
                color: d.fpr_t14 > 30 ? "#F87171" : "#FBBF24",
                width:30, textAlign:"right" }}>{d.fpr_t14}%</div>
            </div>
          ))}
        </>
      )}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────
// §F8 — THRESHOLD SLIDER embedded in Focus Panel
// ─────────────────────────────────────────────────────────────

function ThresholdSliderPanel({ selected }: { selected: SubgroupDatum }) {
  const { riskThreshold, setRiskThreshold } = useCtx();

  // Simulate: lowering threshold reduces missed risk but raises alert volume
  const adjustedMissedRisk = Math.max(5, selected.fpr_t14 - Math.round((50 - riskThreshold) * 0.6));
  const alertVolumePct = Math.min(95, 30 + Math.round((50 - riskThreshold) * 1.4));

  return (
    <div style={{ background:"rgba(255,255,255,0.06)", borderRadius:6,
      padding:"10px 12px", marginBottom:12, border:"1px solid rgba(255,255,255,0.1)" }}>
      <div style={{ fontSize:9, fontWeight:700, letterSpacing:".1em", textTransform:"uppercase",
        color:"#9CA3AF", marginBottom:8, fontFamily:FONT_MONO }}>
        ⚙ RISK THRESHOLD SIMULATOR
      </div>
      <div style={{ display:"flex", justifyContent:"space-between", marginBottom:4 }}>
        <span style={{ fontSize:9, color:"#9CA3AF", fontFamily:FONT_BODY }}>Threshold: {riskThreshold}%</span>
        <span style={{ fontSize:9, color:"#9CA3AF", fontFamily:FONT_BODY }}>
          Conservative ↔ Sensitive
        </span>
      </div>
      <input
        type="range" min={10} max={50} step={5} value={riskThreshold}
        onChange={e => setRiskThreshold(Number(e.target.value))}
        style={{ width:"100%", accentColor:"#1A5FA8", cursor:"pointer", marginBottom:8 }}
      />
      <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:6 }}>
        <div style={{ background:"rgba(239,68,68,0.15)", borderRadius:4, padding:"6px 8px",
          border:"1px solid rgba(239,68,68,0.25)" }}>
          <div style={{ fontSize:8, color:"#FCA5A5", fontFamily:FONT_MONO, marginBottom:2 }}>MISSED RISK</div>
          <div style={{ fontSize:16, fontWeight:800, color:adjustedMissedRisk > 30 ? "#F87171" : "#34D399",
            fontFamily:FONT_MONO }}>
            {adjustedMissedRisk}%
          </div>
          <div style={{ fontSize:8, color:"#6B7280", fontFamily:FONT_BODY }}>
            {adjustedMissedRisk < selected.fpr_t14
              ? `↓ −${selected.fpr_t14 - adjustedMissedRisk}pp`
              : "No change"}
          </div>
        </div>
        <div style={{ background:"rgba(251,191,36,0.1)", borderRadius:4, padding:"6px 8px",
          border:"1px solid rgba(251,191,36,0.2)" }}>
          <div style={{ fontSize:8, color:"#FCD34D", fontFamily:FONT_MONO, marginBottom:2 }}>ALERT VOLUME</div>
          <div style={{ fontSize:16, fontWeight:800, color:"#FBBF24", fontFamily:FONT_MONO }}>
            {alertVolumePct}%
          </div>
          <div style={{ fontSize:8, color:"#6B7280", fontFamily:FONT_BODY }}>of cohort flagged</div>
        </div>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────
// HEALTH EQUITY TAB
// ─────────────────────────────────────────────────────────────

function HealthEquityTab({ data }: { data: SubgroupDatum[] }) {
  return (
    <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr 288px", gap:14 }}>
      {/* Scatter */}
      <div style={{ background:"#fff", border:"1px solid #e5e7eb", borderRadius:8,
        padding:"16px 16px 10px", boxShadow:"0 1px 4px rgba(0,0,0,0.05)" }}>
        <div style={{ fontWeight:700, fontSize:13, color:"#111827", marginBottom:2, fontFamily:FONT_BODY }}>
          Retention vs. Model Accuracy
        </div>
        <div style={{ fontSize:10, color:"#9CA3AF", marginBottom:10, fontFamily:FONT_BODY }}>
          Mapping Bias across Demographics · bubble = subgroup N
        </div>
        <ChartErrorBoundary label="Scatter Plot">
          <ScatterPlot data={data}/>
        </ChartErrorBoundary>
      </div>

      {/* Trajectory */}
      <div style={{ background:"#fff", border:"1px solid #e5e7eb", borderRadius:8,
        padding:"16px 16px 10px", boxShadow:"0 1px 4px rgba(0,0,0,0.05)" }}>
        <div style={{ fontWeight:700, fontSize:13, color:"#111827", marginBottom:2, fontFamily:FONT_BODY }}>
          Retention Trajectory (T0 → T14)
        </div>
        <div style={{ fontSize:10, color:"#9CA3AF", marginBottom:4, fontFamily:FONT_BODY }}>
          Dashed = Male · Solid = Female · hover divergence alert for root cause
        </div>
        <ChartErrorBoundary label="Trajectory Chart">
          <TrajectoryChart data={data}/>
        </ChartErrorBoundary>
        <div style={{ marginTop:8, fontSize:10, color:"#78350f", background:"#FEF3C7",
          border:"1px solid #FDE68A", borderRadius:4, padding:"5px 10px", lineHeight:1.5 }}>
          <b>Alert:</b> Substantial divergence noted in AIAN subgroups after T7 mark.
          Intervention required at Day 10. <em>Hover the ⚠ marker for root-cause details.</em>
        </div>
      </div>

      {/* Focus panel */}
      <ChartErrorBoundary label="Focus Panel">
        <FocusPanel data={data}/>
      </ChartErrorBoundary>

      {/* §F4 — Dynamic SHAP */}
      <div style={{ background:"#fff", border:"1px solid #e5e7eb", borderRadius:8,
        padding:"16px 16px 10px", boxShadow:"0 1px 4px rgba(0,0,0,0.05)" }}>
        <div style={{ fontWeight:700, fontSize:13, color:"#111827", marginBottom:2, fontFamily:FONT_BODY }}>
          Top Risk Drivers (SHAP)
        </div>
        <div style={{ fontSize:10, color:"#9CA3AF", marginBottom:2, fontFamily:FONT_BODY }}>
          Updates dynamically with selected subgroup
        </div>
        <ChartErrorBoundary label="SHAP Chart">
          <ShapChart/>
        </ChartErrorBoundary>
      </div>

      {/* Heatmap */}
      <div style={{ background:"#fff", border:"1px solid #e5e7eb", borderRadius:8,
        padding:"16px 16px 10px", boxShadow:"0 1px 4px rgba(0,0,0,0.05)", gridColumn:"2 / span 2" }}>
        <div style={{ fontWeight:700, fontSize:13, color:"#111827", marginBottom:2, fontFamily:FONT_BODY }}>
          Disparity Heatmap
        </div>
        <div style={{ fontSize:10, color:"#9CA3AF", marginBottom:10, fontFamily:FONT_BODY }}>
          Race × Metric · color = SD from mean · hover for Relative Risk · ✱ = small N
        </div>
        <ChartErrorBoundary label="Heatmap">
          <DisparityHeatmap data={data}/>
        </ChartErrorBoundary>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────
// CLINICAL OPERATIONS TAB (unchanged from v1)
// ─────────────────────────────────────────────────────────────

function SafetyNetBanner() {
  const { timeState, plainEnglish, setActiveTab } = useCtx();
  const { data: ov } = useQuery({
    queryKey: ["analytics","overview","safety-net", timeState],
    queryFn: () => fetchOverview(timeState),
  });

  if (!ov || ov.missed_risk < 45) return null;

  const label = plainEnglish ? "Missed At-Risk Patients" : "Missed Risk";
  const mode = ov.missed_risk >= 70 ? "Broad observation" : "Broad observation for selected cohorts";
  const detail = ov.missed_risk >= 70
    ? "The model is conservative right now. Do not rely on targeted alerts alone."
    : "The model is improving, but it can still miss a meaningful share of patients who may disengage.";

  return (
    <div style={{
      background:"#FFF7ED", border:"1px solid #FDBA74", borderRadius:8,
      padding:"12px 14px", marginBottom:16, boxShadow:"0 1px 4px rgba(0,0,0,0.04)",
    }}>
      <div style={{ display:"flex", alignItems:"flex-start", justifyContent:"space-between", gap:16, flexWrap:"wrap" }}>
        <div>
          <div style={{ fontSize:10, fontWeight:800, letterSpacing:".1em", textTransform:"uppercase",
            color:"#9A3412", marginBottom:4, fontFamily:FONT_MONO }}>
            Safety Net Recommended
          </div>
          <div style={{ fontSize:14, fontWeight:700, color:"#7C2D12", fontFamily:FONT_BODY, marginBottom:3 }}>
            {label} is {ov.missed_risk}% at {timeState}. {mode} is recommended.
          </div>
          <div style={{ fontSize:11, color:"#9A3412", fontFamily:FONT_BODY, lineHeight:1.6, maxWidth:760 }}>
            {detail} Use targeted alerts for the highest-risk patients, and a broader watchlist for fragile cohorts like AIAN and recent acute-care utilizers.
          </div>
        </div>
        <div style={{ display:"flex", gap:8, flexWrap:"wrap" }}>
          <button
            onClick={() => alert("[Mock] Opening broad-observation roster for fragile cohorts and recent acute-care utilizers")}
            style={{
              padding:"8px 12px", borderRadius:6, border:"1px solid #FDBA74",
              background:"#fff", color:"#9A3412", fontSize:11, fontWeight:700,
              cursor:"pointer", fontFamily:FONT_BODY,
            }}>
            Broad Observation
          </button>
          <button
            onClick={() => setActiveTab("ops")}
            style={{
              padding:"8px 12px", borderRadius:6, border:"1px solid #C2410C",
              background:"#C2410C", color:"#fff", fontSize:11, fontWeight:700,
              cursor:"pointer", fontFamily:FONT_BODY,
            }}>
            Back to Action
          </button>
        </div>
      </div>
    </div>
  );
}

function ActionToolbar({ contextLabel }: { contextLabel: string }) {
  const { plainEnglish, setPlainEnglish } = useCtx();
  return (
    <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", gap:12, marginBottom:12, flexWrap:"wrap" }}>
      <div style={{ fontSize:11, color:"#6B7280", fontFamily:FONT_BODY }}>
        {contextLabel}
      </div>
      <div style={{ display:"flex", alignItems:"center", gap:8 }}>
        <span style={{ fontSize:10, color:"#6B7280", fontFamily:FONT_BODY }}>
          Plain English
        </span>
        <button
          onClick={() => setPlainEnglish(!plainEnglish)}
          style={{
            display:"flex", alignItems:"center", gap:4,
            padding:"4px 10px", borderRadius:12, border:`1px solid ${plainEnglish ? "#1A5FA8" : "#d4d4d4"}`,
            background: plainEnglish ? "#EFF6FF" : "#fff",
            color: plainEnglish ? "#1A5FA8" : "#6B7280",
            cursor:"pointer", fontSize:10.5, fontWeight:700, fontFamily:FONT_BODY,
          }}>
          <span style={{
            width:10, height:10, borderRadius:"50%",
            background: plainEnglish ? "#1A5FA8" : "#d1d5db",
            display:"inline-block",
          }}/>
          {plainEnglish ? "On" : "Off"}
        </button>
        <button
          onClick={() => alert("[Mock] Opening Command Center patient work queue")}
          style={{
            padding:"6px 12px", borderRadius:6, border:"1px solid #111827",
            background:"#111827", color:"#fff", fontSize:10.5, fontWeight:700,
            cursor:"pointer", fontFamily:FONT_BODY, letterSpacing:".04em",
          }}>
          Back to Action
        </button>
      </div>
    </div>
  );
}

function TopTakeawayCard({ data }: { data: OddsRatio[] }) {
  const { plainEnglish } = useCtx();
  const topRisk = [...data].filter(d => !d.protective).sort((a,b) => b.or - a.or)[0];
  const topProtective = [...data].filter(d => d.protective).sort((a,b) => a.or - b.or)[0];

  if (!topRisk || !topProtective) return null;

  return (
    <div style={{
      background:"#F8FAFC", border:"1px solid #E2E8F0", borderRadius:8,
      padding:"14px 16px", boxShadow:"0 1px 4px rgba(0,0,0,0.04)",
    }}>
      <div style={{ fontSize:10, fontWeight:800, letterSpacing:".1em", textTransform:"uppercase",
        color:"#475569", marginBottom:6, fontFamily:FONT_MONO }}>
        Top Takeaway
      </div>
      <div style={{ fontSize:15, fontWeight:700, color:"#0F172A", fontFamily:FONT_BODY, marginBottom:6 }}>
        Model alert: {topRisk.label} is the strongest dropout signal right now.
      </div>
      <div style={{ fontSize:11, color:"#475569", fontFamily:FONT_BODY, lineHeight:1.7 }}>
        {plainEnglish
          ? `${topRisk.label} shows the biggest lift in dropout risk. The strongest protective signal is ${topProtective.label}, which suggests the clearest operational lever is making sure early follow-up actually happens.`
          : `${topRisk.label} has the highest risk-increasing odds ratio in the current model. ${topProtective.label} is the strongest protective factor, which points to a concrete intervention target rather than a passive risk readout.`}
      </div>
      <div style={{ display:"grid", gridTemplateColumns:"repeat(2,minmax(0,1fr))", gap:10, marginTop:12 }}>
        <div style={{ background:"#FEF2F2", border:"1px solid #FECACA", borderRadius:6, padding:"10px 12px" }}>
          <div style={{ fontSize:9, fontWeight:800, letterSpacing:".08em", textTransform:"uppercase",
            color:"#B91C1C", marginBottom:3, fontFamily:FONT_MONO }}>
            Highest Risk Signal
          </div>
          <div style={{ fontSize:13, fontWeight:700, color:"#7F1D1D", fontFamily:FONT_BODY }}>{topRisk.label}</div>
          <div style={{ fontSize:10, color:"#991B1B", fontFamily:FONT_BODY, marginTop:2 }}>
            {plainEnglish ? `${topRisk.or.toFixed(2)}x more likely` : `OR ${topRisk.or.toFixed(2)} · 95% CI ${topRisk.lo.toFixed(2)}–${topRisk.hi.toFixed(2)}`}
          </div>
        </div>
        <div style={{ background:"#EFF6FF", border:"1px solid #BFDBFE", borderRadius:6, padding:"10px 12px" }}>
          <div style={{ fontSize:9, fontWeight:800, letterSpacing:".08em", textTransform:"uppercase",
            color:"#1D4ED8", marginBottom:3, fontFamily:FONT_MONO }}>
            Best Operational Lever
          </div>
          <div style={{ fontSize:13, fontWeight:700, color:"#1E3A8A", fontFamily:FONT_BODY }}>{topProtective.label}</div>
          <div style={{ fontSize:10, color:"#2563EB", fontFamily:FONT_BODY, marginTop:2 }}>
            {plainEnglish ? `${(1 / topProtective.or).toFixed(2)}x lower risk` : `OR ${topProtective.or.toFixed(2)} · strongest protective factor`}
          </div>
        </div>
      </div>
    </div>
  );
}

function NarrativeDriverPanel({ data }: { data: OddsRatio[] }) {
  const { plainEnglish } = useCtx();
  const risks = [...data].filter(d => !d.protective).sort((a,b) => b.or - a.or).slice(0,4);
  const protects = [...data].filter(d => d.protective).sort((a,b) => a.or - b.or).slice(0,3);

  const item = (d: OddsRatio, kind: "risk" | "protective") => (
    <div key={d.label} style={{
      display:"flex", alignItems:"flex-start", justifyContent:"space-between", gap:12,
      padding:"10px 12px", borderRadius:6,
      background: kind === "risk" ? "#FEF2F2" : "#EFF6FF",
      border: kind === "risk" ? "1px solid #FECACA" : "1px solid #BFDBFE",
    }}>
      <div>
        <div style={{ fontSize:12, fontWeight:700, color: kind === "risk" ? "#7F1D1D" : "#1E3A8A", fontFamily:FONT_BODY }}>
          {d.label}
        </div>
        <div style={{ fontSize:10, color: kind === "risk" ? "#991B1B" : "#2563EB", fontFamily:FONT_BODY, marginTop:2, lineHeight:1.5 }}>
          {plainEnglish
            ? kind === "risk"
              ? "This factor tends to push dropout risk higher."
              : "This factor tends to pull dropout risk lower."
            : kind === "risk"
              ? `Risk-increasing factor · 95% CI ${d.lo.toFixed(2)}–${d.hi.toFixed(2)}`
              : `Protective factor · 95% CI ${d.lo.toFixed(2)}–${d.hi.toFixed(2)}`}
        </div>
      </div>
      <div style={{ fontSize:18, fontWeight:800, color: kind === "risk" ? "#B91C1C" : "#1D4ED8", fontFamily:FONT_MONO, flexShrink:0 }}>
        {plainEnglish
          ? `${kind === "risk" ? d.or.toFixed(1) + "x" : (1 / d.or).toFixed(1) + "x"}`
          : d.or.toFixed(2)}
      </div>
    </div>
  );

  return (
    <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:12 }}>
      <div>
        <div style={{ fontSize:10, fontWeight:800, letterSpacing:".08em", textTransform:"uppercase",
          color:"#B91C1C", marginBottom:8, fontFamily:FONT_MONO }}>
          What is pushing risk up
        </div>
        <div style={{ display:"grid", gap:8 }}>
          {risks.map(d => item(d, "risk"))}
        </div>
      </div>
      <div>
        <div style={{ fontSize:10, fontWeight:800, letterSpacing:".08em", textTransform:"uppercase",
          color:"#1D4ED8", marginBottom:8, fontFamily:FONT_MONO }}>
          What is pulling risk down
        </div>
        <div style={{ display:"grid", gap:8 }}>
          {protects.map(d => item(d, "protective"))}
        </div>
      </div>
    </div>
  );
}

function ComorbidityBar() {
  const { plainEnglish } = useCtx();
  const svgRef = useRef<SVGSVGElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const dims = useResizeObserver(wrapRef);
  const W = dims.width || 460;
  const H = Math.max(230, COMORBIDITY_DATA.length * 34 + 60);
  const [tip, setTip] = useState<{x:number;y:number;d:typeof COMORBIDITY_DATA[0]}|null>(null);

  useEffect(() => {
    const svg = d3.select(svgRef.current!);
    svg.selectAll("*").remove();

    const m = { top:10, right:98, bottom:36, left:145 };
    const iW = W - m.left - m.right;
    const iH = H - m.top - m.bottom;
    svg.attr("viewBox",`0 0 ${W} ${H}`);
    const g = svg.append("g").attr("transform",`translate(${m.left},${m.top})`);

    const xSc = d3.scaleLinear().domain([0,100]).range([0,iW]);
    const ySc = d3.scaleBand().domain(COMORBIDITY_DATA.map(d=>d.label)).range([0,iH]).padding(.28);

    [0,25,50,75,100].forEach(v=>{
      g.append("line").attr("x1",xSc(v)).attr("x2",xSc(v)).attr("y1",0).attr("y2",iH)
        .style("stroke","#E5E7EB").style("stroke-dasharray","3,3");
    });

    g.append("g").attr("transform",`translate(0,${iH})`)
      .call(d3.axisBottom(xSc).ticks(5).tickFormat(d=>d+"%"))
      .call(g=>g.selectAll("text").style("font-size","10px").style("font-family",FONT_MONO))
      .call(g=>g.select(".domain").style("stroke","#d4d4d4"));

    g.append("g").call(d3.axisLeft(ySc).tickSize(0))
      .call(g=>g.select(".domain").remove())
      .call(g=>g.selectAll("text").style("font-size","11px").style("font-family",FONT_BODY).style("fill","#374151"));

    const t = d3.transition().duration(700).ease(d3.easeCubicOut);

    COMORBIDITY_DATA.forEach(d=>{
      const y = ySc(d.label)!;
      const trendColor = d.trend >= 0 ? "#B91C1C" : "#15803D";
      const trendBg = d.trend >= 0 ? "#FEF2F2" : "#F0FDF4";
      const trendBorder = d.trend >= 0 ? "#FECACA" : "#BBF7D0";

      g.append("rect").attr("x",0).attr("y",y).attr("width",xSc(100))
        .attr("height",ySc.bandwidth()).attr("rx",4).style("fill","#F3F4F6");

      g.append("rect").attr("x",0).attr("y",y).attr("width",0)
        .attr("height",ySc.bandwidth()).attr("rx",4).style("fill",d.color).style("cursor","pointer")
        .on("mousemove",(event)=>{
          const [ex,ey] = d3.pointer(event,svgRef.current!);
          setTip({x:ex,y:ey,d});
        })
        .on("mouseleave",()=>setTip(null))
        .transition(t as any).attr("width",xSc(d.pct));

      g.append("text")
        .attr("x", xSc(d.pct) + 6)
        .attr("y", y + ySc.bandwidth()/2 + 4)
        .style("font-size","10px").style("font-family",FONT_MONO).style("fill",d.color).style("font-weight","700")
        .text(`${d.pct.toFixed(1)}%`);

      const pillX = xSc(100) + 6;
      g.append("rect")
        .attr("x", pillX).attr("y", y + 4)
        .attr("width", 54).attr("height", ySc.bandwidth() - 8).attr("rx", 9)
        .style("fill", trendBg).style("stroke", trendBorder).style("stroke-width", 1);

      g.append("text")
        .attr("x", pillX + 27).attr("y", y + ySc.bandwidth()/2 + 3.5)
        .attr("text-anchor","middle")
        .style("font-size","9px").style("font-family",FONT_MONO).style("fill",trendColor).style("font-weight","700")
        .text(`${d.trend >= 0 ? "↑" : "↓"} ${Math.abs(d.trend).toFixed(1)}pp`);
    });

    return ()=>{svg.selectAll("*").remove();};
  },[W,H,plainEnglish]);

  return (
    <div ref={wrapRef} style={{width:"100%",position:"relative"}}>
      <svg ref={svgRef} width="100%" height={H} style={{display:"block"}}/>
      {tip&&(
        <div style={{position:"absolute",top:tip.y-46,left:tip.x+10,
          background:"rgba(15,23,42,0.95)",color:"#fff",borderRadius:6,
          padding:"8px 12px",fontSize:10,fontFamily:FONT_BODY,pointerEvents:"none",zIndex:50,maxWidth:240,lineHeight:1.6}}>
          <div style={{fontWeight:700,marginBottom:4,fontFamily:FONT_MONO}}>{tip.d.label}</div>
          <div>N = {tip.d.n.toLocaleString()} patients</div>
          <div>Baseline retention: {tip.d.retention}%</div>
          <div style={{ color: tip.d.trend >= 0 ? "#FCA5A5" : "#86EFAC" }}>
            {tip.d.trend >= 0 ? "↑" : "↓"} {Math.abs(tip.d.trend).toFixed(1)}pp vs last month
          </div>
        </div>
      )}
    </div>
  );
}

function AcuteEventChart() {
  const svgRef = useRef<SVGSVGElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const dims = useResizeObserver(wrapRef);
  const W = dims.width || 460;
  const H = 220;
  const [hiddenLines, setHiddenLines] = useState<Set<string>>(new Set());
  const [tip, setTip] = useState<{x:number;y:number;week:string;ed:number;inp:number}|null>(null);
  const [policySelected, setPolicySelected] = useState(true);

  const preEdAvg = d3.mean(ACUTE_WEEKS.slice(3,7), d => d.ed) || 0;
  const postEdAvg = d3.mean(ACUTE_WEEKS.slice(7,10), d => d.ed) || 0;
  const edDelta = ((postEdAvg - preEdAvg) / preEdAvg) * 100;

  useEffect(()=>{
    const svg=d3.select(svgRef.current!);
    svg.selectAll("*").remove();

    const m={top:20,right:24,bottom:38,left:40};
    const iW=W-m.left-m.right,iH=H-m.top-m.bottom;
    svg.attr("viewBox",`0 0 ${W} ${H}`);
    const g=svg.append("g").attr("transform",`translate(${m.left},${m.top})`);

    const xSc=d3.scalePoint().domain(ACUTE_WEEKS.map(d=>d.week)).range([0,iW]);
    const ySc=d3.scaleLinear().domain([0,30]).range([iH,0]);

    g.append("g").call(d3.axisLeft(ySc).tickSize(-iW).tickFormat("" as any))
      .call(g=>g.selectAll("line").style("stroke","#E5E7EB").style("stroke-dasharray","3,3"))
      .call(g=>g.select(".domain").remove());

    g.append("g").attr("transform",`translate(0,${iH})`)
      .call(d3.axisBottom(xSc).tickValues(["W1","W4","W7","W10","W12"]))
      .call(g=>g.selectAll("text").style("font-size","10px").style("font-family",FONT_MONO))
      .call(g=>g.select(".domain").style("stroke","#d4d4d4"));

    g.append("g").call(d3.axisLeft(ySc).ticks(5))
      .call(g=>g.selectAll("text").style("font-size","10px").style("font-family",FONT_MONO))
      .call(g=>g.select(".domain").remove());

    if (policySelected) {
      const x1 = xSc("W8")! - 12;
      const x2 = xSc("W10")! + 12;
      g.append("rect")
        .attr("x", x1).attr("y", 0)
        .attr("width", x2 - x1).attr("height", iH)
        .style("fill", "#DDD6FE").style("opacity", 0.22);
    }

    const policyGroup = g.append("g").style("cursor","pointer")
      .on("click", () => setPolicySelected(v => !v));

    policyGroup.append("line").attr("x1",xSc("W8")!).attr("x2",xSc("W8")!).attr("y1",0).attr("y2",iH)
      .style("stroke","#8B5CF6").style("stroke-width",1.6).style("stroke-dasharray","5,3").style("opacity",.8);

    policyGroup.append("rect").attr("x",xSc("W8")!+4).attr("y",2).attr("width",112).attr("height",16).attr("rx",3)
      .style("fill", policySelected ? "#DDD6FE" : "#EDE9FE").style("stroke","#8B5CF6").style("stroke-width",.8);

    policyGroup.append("text").attr("x",xSc("W8")!+8).attr("y",14)
      .style("font-size","8.5px").style("font-family",FONT_BODY).style("fill","#5B21B6")
      .text("Policy Change Event");

    const configs=[{key:"ed" as const,color:"#C0392B",label:"ED Visits"},{key:"inp" as const,color:"#1A5FA8",label:"Inpatient"}];
    configs.forEach(({key,color,label})=>{
      if(hiddenLines.has(label))return;
      const lineGen=d3.line<typeof ACUTE_WEEKS[0]>().x(d=>xSc(d.week)!).y(d=>ySc(d[key])).curve(d3.curveMonotoneX);
      const areaGen=d3.area<typeof ACUTE_WEEKS[0]>().x(d=>xSc(d.week)!).y0(iH).y1(d=>ySc(d[key])).curve(d3.curveMonotoneX);
      g.append("path").datum(ACUTE_WEEKS).attr("d",areaGen).style("fill",color).style("opacity",.07);
      const path=g.append("path").datum(ACUTE_WEEKS).attr("fill","none").attr("stroke",color).attr("stroke-width",2.5).attr("d",lineGen);
      const len=(path.node() as SVGPathElement).getTotalLength();
      path.attr("stroke-dasharray",len).attr("stroke-dashoffset",len)
        .transition().duration(900).ease(d3.easeCubicOut).attr("stroke-dashoffset",0);
      g.selectAll(`.dot-${key}`).data(ACUTE_WEEKS).join("circle").attr("class",`dot-${key}`)
        .attr("cx",d=>xSc(d.week)!).attr("cy",d=>ySc(d[key])).attr("r",3).style("fill",color).style("opacity",.85);
    });

    const ch=g.append("line").attr("y1",0).attr("y2",iH)
      .style("stroke","#9CA3AF").style("stroke-dasharray","4,3").style("opacity",0);

    g.append("rect").attr("width",iW).attr("height",iH).style("fill","transparent").style("cursor","crosshair")
      .on("mousemove",function(event){
        const[mx]=d3.pointer(event);
        const domain=ACUTE_WEEKS.map(d=>d.week);
        const step=iW/(domain.length-1);
        const idx=Math.round(mx/step);
        const clamped=Math.max(0,Math.min(domain.length-1,idx));
        const week=domain[clamped];
        ch.attr("x1",xSc(week)!).attr("x2",xSc(week)!).style("opacity",1);
        const[ex,ey]=d3.pointer(event,svgRef.current!);
        const row=ACUTE_WEEKS[clamped];
        setTip({x:ex+m.left,y:ey+m.top,week,ed:row.ed,inp:row.inp});
      })
      .on("mouseleave",()=>{ch.style("opacity",0);setTip(null);});

    return()=>{svg.selectAll("*").remove();};
  },[W,hiddenLines,policySelected]);

  return (
    <div ref={wrapRef} style={{width:"100%",position:"relative"}}>
      <div style={{display:"flex",gap:12,marginBottom:8,flexWrap:"wrap"}}>
        {[{label:"ED Visits",color:"#C0392B"},{label:"Inpatient",color:"#1A5FA8"}].map(({label,color})=>(
          <button key={label} onClick={()=>setHiddenLines(prev=>{const n=new Set(prev);n.has(label)?n.delete(label):n.add(label);return n;})} style={{
            display:"flex",alignItems:"center",gap:5,padding:"3px 10px",borderRadius:12,
            border:`1px solid ${hiddenLines.has(label)?"#d4d4d4":color}`,
            background:hiddenLines.has(label)?"#f0f0f0":color+"15",
            color:hiddenLines.has(label)?"#aaa":color,cursor:"pointer",fontSize:10,fontFamily:FONT_BODY,fontWeight:500,
          }}>
            <div style={{width:12,height:2,background:hiddenLines.has(label)?"#ccc":color,borderRadius:1}}/>
            {label}
          </button>
        ))}
      </div>
      <svg ref={svgRef} width="100%" height={H} style={{display:"block"}}/>
      {policySelected && (
        <div style={{
          marginTop:8, background:"#F5F3FF", border:"1px solid #C4B5FD", borderRadius:6,
          padding:"8px 12px", display:"flex", alignItems:"center", justifyContent:"space-between", gap:12, flexWrap:"wrap",
        }}>
          <div>
            <div style={{ fontSize:10, fontWeight:800, letterSpacing:".08em", textTransform:"uppercase",
              color:"#6D28D9", marginBottom:2, fontFamily:FONT_MONO }}>
              Policy change effect
            </div>
            <div style={{ fontSize:11, color:"#5B21B6", fontFamily:FONT_BODY }}>
              ED visits moved {edDelta < 0 ? "down" : "up"} {Math.abs(edDelta).toFixed(0)}% during W8–W10 compared with W4–W7.
            </div>
          </div>
          <button
            onClick={() => alert("[Mock] Opening the 15 patients linked to the W8-W10 acute-event shift")}
            style={{
              padding:"7px 11px", borderRadius:6, border:"1px solid #8B5CF6",
              background:"#8B5CF6", color:"#fff", fontSize:10.5, fontWeight:700,
              cursor:"pointer", fontFamily:FONT_BODY,
            }}>
            Review Patients
          </button>
        </div>
      )}
      {tip&&(<div style={{position:"absolute",top:tip.y-10,left:tip.x+10,background:"rgba(15,23,42,0.92)",color:"#fff",borderRadius:5,padding:"8px 12px",fontSize:10,fontFamily:FONT_MONO,pointerEvents:"none",zIndex:50}}>
        <div style={{fontWeight:700,marginBottom:4}}>{tip.week}</div>
        <div style={{color:"#F87171"}}>ED Visits: {tip.ed}</div>
        <div style={{color:"#60A5FA"}}>Inpatient: {tip.inp}</div>
      </div>)}
    </div>
  );
}

function PharmacyChart() {
  const svgRef = useRef<SVGSVGElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const dims = useResizeObserver(wrapRef);
  const W = dims.width || 460;
  const H = 220;
  const [tip, setTip] = useState<{x:number;y:number;week:string;fill:number;gap:number;rej:number}|null>(null);

  useEffect(()=>{
    const svg=d3.select(svgRef.current!);
    svg.selectAll("*").remove();

    const m={top:16,right:24,bottom:38,left:46};
    const iW=W-m.left-m.right,iH=H-m.top-m.bottom;
    svg.attr("viewBox",`0 0 ${W} ${H}`);
    const g=svg.append("g").attr("transform",`translate(${m.left},${m.top})`);

    const rows = PHARMACY_WEEKS.map(d => ({ ...d, gapRate: 100 - d.fillRate }));
    const xSc=d3.scalePoint().domain(rows.map(d=>d.week)).range([0,iW]);
    const ySc=d3.scaleLinear().domain([0,100]).range([iH,0]);

    g.append("g").call(d3.axisLeft(ySc).tickSize(-iW).tickFormat("" as any))
      .call(g=>g.selectAll("line").style("stroke","#E5E7EB").style("stroke-dasharray","3,3"))
      .call(g=>g.select(".domain").remove());

    g.append("g").attr("transform",`translate(0,${iH})`)
      .call(d3.axisBottom(xSc).tickValues(["W1","W4","W7","W10","W12"]))
      .call(g=>g.selectAll("text").style("font-size","10px").style("font-family",FONT_MONO))
      .call(g=>g.select(".domain").style("stroke","#d4d4d4"));

    g.append("g").call(d3.axisLeft(ySc).ticks(5).tickFormat(d=>d+"%"))
      .call(g=>g.selectAll("text").style("font-size","10px").style("font-family",FONT_MONO))
      .call(g=>g.select(".domain").remove());

    const fillArea = d3.area<typeof rows[0]>()
      .x(d=>xSc(d.week)!)
      .y0(iH)
      .y1(d=>ySc(d.fillRate))
      .curve(d3.curveMonotoneX);

    const gapArea = d3.area<typeof rows[0]>()
      .x(d=>xSc(d.week)!)
      .y0(d=>ySc(d.fillRate))
      .y1(d=>ySc(100))
      .curve(d3.curveMonotoneX);

    g.append("path").datum(rows).attr("d",gapArea).style("fill","#FEE2E2").style("opacity",0.9);
    g.append("path").datum(rows).attr("d",fillArea).style("fill","#DCFCE7").style("opacity",0.95);

    const lineFill=d3.line<typeof rows[0]>().x(d=>xSc(d.week)!).y(d=>ySc(d.fillRate)).curve(d3.curveMonotoneX);
    const pFill=g.append("path").datum(rows).attr("fill","none").attr("stroke","#15803D").attr("stroke-width",2.5).attr("d",lineFill);
    const lFill=(pFill.node() as SVGPathElement).getTotalLength();
    pFill.attr("stroke-dasharray",lFill).attr("stroke-dashoffset",lFill).transition().duration(900).ease(d3.easeCubicOut).attr("stroke-dashoffset",0);

    g.selectAll(".fill-dot").data(rows).join("circle")
      .attr("class","fill-dot")
      .attr("cx",d=>xSc(d.week)!).attr("cy",d=>ySc(d.fillRate))
      .attr("r",3.2).style("fill","#15803D").style("opacity",.9);

    const ch=g.append("line").attr("y1",0).attr("y2",iH).style("stroke","#9CA3AF").style("stroke-dasharray","4,3").style("opacity",0);

    g.append("rect").attr("width",iW).attr("height",iH).style("fill","transparent").style("cursor","crosshair")
      .on("mousemove",function(event){
        const[mx]=d3.pointer(event);
        const domain=rows.map(d=>d.week);
        const step=iW/(domain.length-1);
        const idx=Math.max(0,Math.min(domain.length-1,Math.round(mx/step)));
        ch.attr("x1",xSc(domain[idx])!).attr("x2",xSc(domain[idx])!).style("opacity",1);
        const[ex,ey]=d3.pointer(event,svgRef.current!);
        const row=rows[idx];
        setTip({x:ex+m.left,y:ey+m.top,week:row.week,fill:row.fillRate,gap:row.gapRate,rej:row.rejRate});
      }).on("mouseleave",()=>{ch.style("opacity",0);setTip(null);});

    return()=>{svg.selectAll("*").remove();};
  },[W]);

  return (
    <div ref={wrapRef} style={{width:"100%",position:"relative"}}>
      <div style={{ display:"flex", gap:14, marginBottom:8, flexWrap:"wrap" }}>
        {[
          { label:"Filled", color:"#15803D", bg:"#DCFCE7" },
          { label:"Unfilled gap", color:"#B91C1C", bg:"#FEE2E2" },
        ].map(item => (
          <div key={item.label} style={{ display:"flex", alignItems:"center", gap:6, fontSize:10, color:"#6B7280", fontFamily:FONT_BODY }}>
            <div style={{ width:12, height:12, borderRadius:3, background:item.bg, border:`1px solid ${item.color}33` }}/>
            {item.label}
          </div>
        ))}
      </div>
      <svg ref={svgRef} width="100%" height={H} style={{display:"block"}}/>
      {tip&&(<div style={{position:"absolute",top:tip.y-10,left:tip.x+10,background:"rgba(15,23,42,0.95)",color:"#fff",borderRadius:6,padding:"8px 12px",fontSize:10,fontFamily:FONT_BODY,pointerEvents:"none",zIndex:50,lineHeight:1.6}}>
        <div style={{fontWeight:700,marginBottom:4,fontFamily:FONT_MONO}}>{tip.week}</div>
        <div style={{color:"#86EFAC"}}>Filled: {tip.fill}%</div>
        <div style={{color:"#FCA5A5"}}>Unfilled gap: {tip.gap}%</div>
        <div style={{color:"#D1D5DB"}}>Prior-auth rejection: {tip.rej}%</div>
      </div>)}
    </div>
  );
}

function ClinicalOpsTab() {
  const { plainEnglish } = useCtx();
  const card = (title: string, sub: string, children: React.ReactNode) => (
    <div style={{ background:"#fff", border:"1px solid #e5e7eb", borderRadius:8,
      padding:"16px 16px 12px", boxShadow:"0 1px 4px rgba(0,0,0,0.05)" }}>
      <div style={{ fontWeight:700, fontSize:13, color:"#111827", marginBottom:2, fontFamily:FONT_BODY }}>{title}</div>
      <div style={{ fontSize:10, color:"#9CA3AF", marginBottom:12, fontFamily:FONT_BODY }}>{sub}</div>
      {children}
    </div>
  );

  return (
    <div>
      <ActionToolbar contextLabel="Clinical operations should answer what changed, why it changed, and which patients need attention next." />
      <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:14 }}>
        {card(
          plainEnglish ? "Population Conditions and Trend" : "Comorbidity Distribution",
          plainEnglish ? "Current prevalence plus month-over-month movement" : "% of cohort with trend indicators added",
          <ChartErrorBoundary label="Comorbidity"><ComorbidityBar/></ChartErrorBoundary>
        )}
        {card(
          plainEnglish ? "Acute Events and Policy Effect" : "Acute Event Volume (12-Week Rolling Trend)",
          plainEnglish ? "Click the policy marker to highlight the before/after change and review the linked patients" : "ED admissions vs. inpatient trend with clickable policy annotation",
          <ChartErrorBoundary label="Acute Events"><AcuteEventChart/></ChartErrorBoundary>
        )}
        <div style={{gridColumn:"1 / span 2"}}>
          {card(
            plainEnglish ? "Prescription-to-Fill Gap" : "Pharmacy Adherence (Gap View)",
            plainEnglish ? "The gap is the operational metric. Smaller is better." : "Stacked fill vs. unfilled gap · rejection rate kept in the tooltip for context",
            <ChartErrorBoundary label="Pharmacy"><PharmacyChart/></ChartErrorBoundary>
          )}
        </div>
      </div>
    </div>
  );
}

function FeatureImportanceChart({ data }: { data: FeatureImportance[] }) {
  const { plainEnglish } = useCtx();
  const svgRef = useRef<SVGSVGElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const dims = useResizeObserver(wrapRef);
  const W = dims.width || 460;
  const H = Math.max(200, data.length * 28 + 56);

  useEffect(()=>{
    const svg=d3.select(svgRef.current!);
    svg.selectAll("*").remove();

    const sorted=[...data].sort((a,b)=>b.mean_drop-a.mean_drop);
    const m={top:10,right:60,bottom:32,left:190};
    const iW=W-m.left-m.right,iH=H-m.top-m.bottom;
    svg.attr("viewBox",`0 0 ${W} ${H}`);
    const g=svg.append("g").attr("transform",`translate(${m.left},${m.top})`);

    const xSc=d3.scaleLinear().domain([0,Math.max(...sorted.map(d=>d.mean_drop))*1.1]).range([0,iW]);
    const ySc=d3.scaleBand().domain(sorted.map(d=>d.feature)).range([0,iH]).padding(.28);

    [0,.1,.2].forEach(v=>{
      g.append("line").attr("x1",xSc(v)).attr("x2",xSc(v)).attr("y1",0).attr("y2",iH)
        .style("stroke","#E5E7EB").style("stroke-dasharray","3,3");
    });

    g.append("g").attr("transform",`translate(0,${iH})`)
      .call(d3.axisBottom(xSc).ticks(5).tickFormat(d=>(d as number).toFixed(2)))
      .call(g=>g.selectAll("text").style("font-size","10px").style("font-family",FONT_MONO))
      .call(g=>g.select(".domain").style("stroke","#d4d4d4"));

    g.append("g").call(d3.axisLeft(ySc).tickSize(0))
      .call(g=>g.select(".domain").remove())
      .call(g=>g.selectAll("text").text((_,i)=>sorted[i]?.label||"").style("font-size","10.5px").style("font-family",FONT_BODY).style("fill","#374151").attr("dx","-4"));

    const t=d3.transition().duration(700).ease(d3.easeCubicOut);
    sorted.forEach((d,i)=>{
      const op=0.55+(sorted.length-i)/sorted.length*0.45;
      g.append("rect").attr("y",ySc(d.feature)!).attr("x",0).attr("width",0)
        .attr("height",ySc.bandwidth()).attr("rx",3).style("fill","#1A5FA8").style("opacity",op)
        .transition(t as any).attr("width",xSc(d.mean_drop));
      g.append("text").attr("y",ySc(d.feature)!+ySc.bandwidth()/2+4)
        .attr("text-anchor","start").style("font-size","10px").style("font-family",FONT_MONO).style("fill","#1A5FA8").style("font-weight","700")
        .transition(t as any).attr("x",xSc(d.mean_drop)+5)
        .tween("text",function(){
          const interp=d3.interpolateNumber(0,d.mean_drop);
          return (t: number)=>{this.textContent = plainEnglish ? `${(interp(t)*100).toFixed(0)} pts` : "+"+interp(t).toFixed(3);};
        });
    });

    return()=>{svg.selectAll("*").remove();};
  },[data,W,H,plainEnglish]);

  return <div ref={wrapRef} style={{width:"100%"}}><svg ref={svgRef} width="100%" height={H} style={{display:"block"}}/></div>;
}

function AucTrendMiniChart() {
  const { plainEnglish } = useCtx();
  const svgRef = useRef<SVGSVGElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const dims = useResizeObserver(wrapRef);
  const W = dims.width || 460;
  const H = 206;
  const [activeMarker, setActiveMarker] = useState(MODEL_EVENT_MARKERS[1].week);
  const markerDetail = MODEL_EVENT_MARKERS.find(m => m.week === activeMarker) || MODEL_EVENT_MARKERS[1];

  useEffect(()=>{
    const svg=d3.select(svgRef.current!);
    svg.selectAll("*").remove();

    const m={top:16,right:20,bottom:40,left:46};
    const iW=W-m.left-m.right,iH=H-m.top-m.bottom;
    svg.attr("viewBox",`0 0 ${W} ${H}`);

    const g=svg.append("g").attr("transform",`translate(${m.left},${m.top})`);
    const xSc=d3.scalePoint().domain(AUC_TREND.map(d=>d.week)).range([0,iW]);
    const ySc=d3.scaleLinear().domain([0.86,0.95]).range([iH,0]);

    g.append("g").call(d3.axisLeft(ySc).tickSize(-iW).tickFormat("" as any))
      .call(g=>g.selectAll("line").style("stroke","#E5E7EB").style("stroke-dasharray","3,3"))
      .call(g=>g.select(".domain").remove());

    g.append("g").attr("transform",`translate(0,${iH})`)
      .call(d3.axisBottom(xSc).tickValues(AUC_TREND.filter((_,i)=>i%4===0).map(d=>d.week)))
      .call(g=>g.selectAll("text").style("font-size","10px").style("font-family",FONT_MONO))
      .call(g=>g.select(".domain").style("stroke","#d4d4d4"));

    g.append("g").call(d3.axisLeft(ySc).ticks(4).tickFormat(d=>(d as number).toFixed(3)))
      .call(g=>g.selectAll("text").style("font-size","10px").style("font-family",FONT_MONO))
      .call(g=>g.select(".domain").remove());

    const area=d3.area<typeof AUC_TREND[0]>().x(d=>xSc(d.week)!).y0(d=>ySc(d.lo)).y1(d=>ySc(d.hi)).curve(d3.curveMonotoneX);
    g.append("path").datum(AUC_TREND).attr("d",area).style("fill","#1A5FA8").style("opacity",.12);

    const line=d3.line<typeof AUC_TREND[0]>().x(d=>xSc(d.week)!).y(d=>ySc(d.auc)).curve(d3.curveMonotoneX);
    const path=g.append("path").datum(AUC_TREND).attr("fill","none").attr("stroke","#1A5FA8").attr("stroke-width",2.5).attr("d",line);
    const len=(path.node() as SVGPathElement).getTotalLength();
    path.attr("stroke-dasharray",len).attr("stroke-dashoffset",len)
      .transition().duration(1000).ease(d3.easeCubicOut).attr("stroke-dashoffset",0);

    MODEL_EVENT_MARKERS.forEach(marker => {
      const active = marker.week === activeMarker;
      const x = xSc(marker.week)!;
      g.append("line")
        .attr("x1",x).attr("x2",x).attr("y1",0).attr("y2",iH)
        .style("stroke", active ? "#7C3AED" : "#C4B5FD")
        .style("stroke-width", active ? 1.8 : 1.2)
        .style("stroke-dasharray","4,3");

      const row = AUC_TREND.find(d => d.week === marker.week);
      if (row) {
        g.append("circle")
          .attr("cx",x).attr("cy",ySc(row.auc)).attr("r", active ? 5 : 4)
          .style("fill", active ? "#7C3AED" : "#A78BFA")
          .style("stroke","#fff").style("stroke-width",2)
          .style("cursor","pointer")
          .on("click",() => setActiveMarker(marker.week));
      }

      g.append("rect")
        .attr("x", x - 24).attr("y", iH + 8).attr("width", 48).attr("height", 18).attr("rx", 9)
        .style("fill", active ? "#EDE9FE" : "#F5F3FF")
        .style("stroke", active ? "#8B5CF6" : "#DDD6FE")
        .style("cursor","pointer")
        .on("click",() => setActiveMarker(marker.week));

      g.append("text")
        .attr("x",x).attr("y",iH + 20).attr("text-anchor","middle")
        .style("font-size","8.5px").style("font-family",FONT_BODY)
        .style("fill", active ? "#6D28D9" : "#7C3AED").style("font-weight","700")
        .style("cursor","pointer")
        .text(marker.short)
        .on("click",() => setActiveMarker(marker.week));
    });

    const last=AUC_TREND[AUC_TREND.length-1];
    g.append("circle").attr("cx",xSc(last.week)!).attr("cy",ySc(last.auc)).attr("r",5)
      .style("fill","#1A5FA8").style("stroke","#fff").style("stroke-width",2);

    g.append("text").attr("x",xSc(last.week)!+8).attr("y",ySc(last.auc)+4)
      .style("font-size","11px").style("font-family",FONT_MONO).style("fill","#1A5FA8").style("font-weight","700")
      .text(last.auc.toFixed(3));

    return()=>{svg.selectAll("*").remove();};
  },[W,activeMarker,plainEnglish]);

  return (
    <div ref={wrapRef} style={{width:"100%"}}>
      <svg ref={svgRef} width="100%" height={H} style={{display:"block"}}/>
      <div style={{
        marginTop:8, background:"#F8FAFC", border:"1px solid #E2E8F0", borderRadius:6,
        padding:"8px 12px",
      }}>
        <div style={{ fontSize:10, fontWeight:800, letterSpacing:".08em", textTransform:"uppercase",
          color:"#475569", marginBottom:3, fontFamily:FONT_MONO }}>
          Why the line moved here
        </div>
        <div style={{ fontSize:11, color:"#334155", fontFamily:FONT_BODY, lineHeight:1.6 }}>
          <b>{markerDetail.label}.</b> {markerDetail.detail}
          {plainEnglish && " This is the likely reason the model got better around that point."}
        </div>
      </div>
    </div>
  );
}

function ModelPerformanceTab() {
  const { plainEnglish } = useCtx();
  const { data: fiData, isLoading: fiLoading } = useQuery({
    queryKey: ["analytics","feature-importance"],
    queryFn: fetchFeatureImportance,
  });
  const { data: orData, isLoading: orLoading } = useQuery({
    queryKey: ["analytics","odds-ratios"],
    queryFn: fetchOddsRatios,
  });

  const card = (title: string, sub: string, children: React.ReactNode) => (
    <div style={{ background:"#fff", border:"1px solid #e5e7eb", borderRadius:8,
      padding:"16px 16px 12px", boxShadow:"0 1px 4px rgba(0,0,0,0.05)" }}>
      <div style={{ fontWeight:700, fontSize:13, color:"#111827", marginBottom:2, fontFamily:FONT_BODY }}>{title}</div>
      <div style={{ fontSize:10, color:"#9CA3AF", marginBottom:12, fontFamily:FONT_BODY }}>{sub}</div>
      {children}
    </div>
  );

  return (
    <div>
      <ActionToolbar contextLabel="Model performance should explain what changed, why the model thinks it changed, and how much trust a clinician should place in it." />
      <div style={{ display:"grid", gap:14 }}>
        {!orLoading && orData && <TopTakeawayCard data={orData} />}
        <div style={{ display:"grid", gridTemplateColumns:"1.2fr .8fr", gap:14 }}>
          {card(
            plainEnglish ? "Accuracy Over Time" : "Rolling AUC with Event Markers",
            plainEnglish ? "The model gets better after new signals are added. Click a marker to see why." : "Live model performance with deployment markers and confidence band",
            <ChartErrorBoundary label="AUC Trend"><AucTrendMiniChart/></ChartErrorBoundary>
          )}
          {card(
            plainEnglish ? "What the model leans on most" : "Model Signal Strength",
            plainEnglish ? "Higher bars mean the model relies more on that information." : "Permutation importance, reframed as model reliance rather than another fairness chart",
            fiLoading ? <SvgSkeleton h={260}/> :
            <ChartErrorBoundary label="Feature Importance"><FeatureImportanceChart data={fiData||[]}/></ChartErrorBoundary>
          )}
        </div>
        {card(
          plainEnglish ? "Clinician Summary of Risk Drivers" : "Explainability Summary",
          plainEnglish ? "Narrative risk and protective factors, without the journal-style forest plot." : "Top risk-increasing and protective factors, translated into operational language",
          orLoading ? <SvgSkeleton h={260}/> :
          <ChartErrorBoundary label="Explainability Summary"><NarrativeDriverPanel data={orData||[]}/></ChartErrorBoundary>
        )}
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────
// ROOT EXPORT
// ─────────────────────────────────────────────────────────────

export default function Analytics() {
  const [timeState, setTimeState] = useState<TimeState>("T0");
  const [selectedSubgroup, setSelectedSubgroup] = useState<string | null>(null);
  const [hiddenRaces, setHiddenRaces] = useState<Set<string>>(new Set());
  const [hiddenSexes, setHiddenSexes] = useState<Set<string>>(new Set());
  const [activeTab, setActiveTab] = useState<TabId>("equity");
  const [riskThreshold, setRiskThreshold] = useState(50); // §F8
  const [plainEnglish, setPlainEnglish] = useState(true);

  const toggleRace = useCallback((r: string) =>
    setHiddenRaces(p => { const n=new Set(p); n.has(r)?n.delete(r):n.add(r); return n; }), []);
  const toggleSex = useCallback((s: Sex) =>
    setHiddenSexes(p => { const n=new Set(p); n.has(s)?n.delete(s):n.add(s); return n; }), []);

  const { data: subgroups, isLoading: sgLoading } = useQuery({
    queryKey: ["analytics","by-subgroup", timeState],
    queryFn: () => fetchSubgroups(timeState),
  });

  const visibleData = useMemo(() =>
    (subgroups || []).filter(d => !hiddenRaces.has(d.race) && !hiddenSexes.has(d.sex)),
    [subgroups, hiddenRaces, hiddenSexes]
  );

  const TABS: { id:TabId; label:string }[] = [
    { id:"ops",    label:"Clinical Operations" },
    { id:"equity", label:"Health Equity" },
    { id:"model",  label:"Model Performance" },
  ];

  const ctx: AnalyticsCtx = {
    timeState, setTimeState,
    selectedSubgroup, setSelectedSubgroup,
    hiddenRaces, hiddenSexes, toggleRace, toggleSex,
    activeTab, setActiveTab,
    riskThreshold, setRiskThreshold,
    plainEnglish, setPlainEnglish,
  };

  return (
    <Ctx.Provider value={ctx}>
      <div style={{ fontFamily:FONT_BODY, fontSize:13, background:"#F9FAFB",
        minHeight:"100vh", padding:"0 0 32px" }}>

        {/* Top nav */}
        <div style={{ background:"#111827", padding:"0 24px", display:"flex",
          alignItems:"center", gap:24, height:50, position:"sticky", top:0, zIndex:100,
          boxShadow:"0 1px 4px rgba(0,0,0,0.3)" }}>
          <span style={{ fontWeight:800, fontSize:15, color:"#F9FAFB", letterSpacing:"-0.01em",
            fontFamily:FONT_BODY }}>RetainRx</span>
          <div style={{ display:"flex", background:"#1F2937", borderRadius:6,
            border:"1px solid #374151", overflow:"hidden" }}>
            {(["T0","T14"] as TimeState[]).map(t => (
              <button key={t} onClick={() => setTimeState(t)} style={{
                padding:"5px 14px", border:"none", cursor:"pointer",
                background: timeState===t ? "#1A5FA8" : "transparent",
                color: timeState===t ? "#fff" : "#9CA3AF",
                fontSize:12, fontWeight:600, fontFamily:FONT_BODY, transition:"all .15s",
              }}>
                {t === "T0" ? "T0 Baseline" : "T14 Dynamic"}
              </button>
            ))}
          </div>
          <div style={{ marginLeft:"auto", display:"flex", alignItems:"center", gap:16 }}>
            <span style={{ fontSize:10, fontWeight:600, letterSpacing:".1em",
              textTransform:"uppercase", color:"#6B7280", fontFamily:FONT_MONO }}>
              BUPRENORPHINE RETENTION RISK INTELLIGENCE
            </span>
            <button style={{ padding:"5px 16px", background:"#1A5FA8", border:"none",
              borderRadius:5, color:"#fff", fontSize:11, fontWeight:700, cursor:"pointer",
              fontFamily:FONT_BODY, letterSpacing:".06em" }}>
              ▶ PLAY
            </button>
          </div>
        </div>

        {/* Page content */}
        <div style={{ padding:"20px 24px 0" }}>
          <FilterChips/>
          <ChartErrorBoundary label="Stat Cards"><StatCards/></ChartErrorBoundary>
          <SafetyNetBanner/>

          {/* Tab bar */}
          <div style={{ display:"flex", gap:0, borderBottom:"2px solid #e5e7eb", marginBottom:16 }}>
            {TABS.map(t => (
              <button key={t.id} onClick={() => setActiveTab(t.id)} style={{
                padding:"9px 20px", border:"none", cursor:"pointer", background:"none",
                borderBottom: activeTab===t.id ? "2px solid #111827" : "2px solid transparent",
                marginBottom:-2, color: activeTab===t.id ? "#111827" : "#9CA3AF",
                fontSize:13, fontWeight: activeTab===t.id ? 700 : 500,
                fontFamily:FONT_BODY, transition:"color .15s",
              }}>
                {t.label}
              </button>
            ))}
          </div>

          {activeTab === "equity" && (
            sgLoading
              ? <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr 288px", gap:14 }}>
                  <SvgSkeleton h={320}/><SvgSkeleton h={320}/><SvgSkeleton h={320}/>
                  <SvgSkeleton h={260}/><SvgSkeleton h={260}/>
                </div>
              : <HealthEquityTab data={visibleData}/>
          )}
          {activeTab === "ops" && <ClinicalOpsTab/>}
          {activeTab === "model" && <ModelPerformanceTab/>}

          {/* Footer */}
          <div style={{ marginTop:24, paddingTop:14, borderTop:"1px solid #e5e7eb",
            display:"flex", justifyContent:"space-between", alignItems:"center" }}>
            <span style={{ fontSize:10, color:"#9CA3AF", fontFamily:FONT_MONO }}>
              MODEL VERSION: 2.4.12-ALPHA &nbsp;|&nbsp; LAST SYNC: 4 MINS AGO
            </span>
            <div style={{ display:"flex", gap:16 }}>
              {["DATA INTEGRITY REPORT","HIPAA AUDIT LOG"].map(l => (
                <button key={l} style={{ background:"none", border:"none", cursor:"pointer",
                  fontSize:10, color:"#9CA3AF", fontFamily:FONT_MONO, textDecoration:"underline" }}>
                  {l}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </Ctx.Provider>
  );
}