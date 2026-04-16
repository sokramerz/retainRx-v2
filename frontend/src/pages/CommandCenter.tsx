/**
 * CommandCenter.tsx — Phase 2 Triage-First Dashboard
 *
 * UX Improvements applied:
 *  1. Expandable accordion rows — alert narrative rendered inline, "Recent Alerts" section removed
 *  2. Explicit action buttons — "Call Patient" / "Open Profile" replace vague "Outreach ›"; "Mark Reviewed" checkbox replaces tiny "Ack"
 *  3. Risk factor pills — colored tag pills replace comma-separated plain text; T14 delta shows baseline→current trajectory
 *  4. Contextual freshness banner — explains Epic batch pipeline, sets next-sync expectation
 *  5. Sidebar badge fix — Command Center badge now reflects TOTAL triage queue (critical + high),
 *     eliminating the cognitive dissonance of seeing different numbers on the same workspace.
 *     Pass `totalTriageCount` up to the sidebar via a callback or shared state.
 *     e.g.: onBadgeCount?.(stats.critical + stats.high)
 *
 * DEPENDENCIES:
 *   @tanstack/react-query ^5
 *
 * API surface assumed (replace fetchers with real endpoints):
 *   GET /api/stats              → StatsPayload
 *   GET /api/patients/critical  → Patient[]
 *   GET /api/patients/high      → Patient[]
 *   GET /api/alerts/open        → Alert[]
 *   POST /api/alerts/:id/acknowledge
 *   POST /api/alerts/acknowledge-all
 */

import { useState, useRef } from "react";
import {
  useQuery,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";
import {
  PATIENTS,
  ALERTS,
  RISK_COLOR,
  RISK_BG,
  RISK_BORDER,
  type RiskLevel,
} from "../lib/mockData";

// ─────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────

interface StatsPayload {
  critical: number;
  high: number;
  t14Due: number;
  retention90d: string;
  lastUpdatedISO: string;
  nextSyncISO: string; // NEW: expected time of next Epic batch
}

export interface Patient {
  id: number;
  name: string;
  mrn: string;
  risk_level: RiskLevel;
  risk_score_t14: number;
  risk_score_t14_prev: number; // NEW: previous score for trajectory display
  top_risk_factor: string;
  risk_factor_tags: RiskTag[]; // NEW: structured tags instead of plain text
  score_delta: number;
  treatment_day: number;
  phone?: string; // NEW: for "Call Patient" action
}

// NEW: structured risk factor tag
export interface RiskTag {
  label: string;
  category: "clinical" | "social" | "behavioral" | "engagement";
}

export interface Alert {
  id: number;
  patient_id: number;
  title: string;
  detail: string; // full narrative text shown in accordion
  alert_type: string;
  priority: string;
  status: "open" | "acknowledged";
  triggered_at: string;
  tags: string[];
}

// ─────────────────────────────────────────────
// Rich mock risk data — augments base PATIENTS
// Replace with real API fields when backend is ready
// ─────────────────────────────────────────────

const RISK_TAGS_BY_ID: Record<number, RiskTag[]> = {
  // critical patients
  1: [
    { label: "ED Visit", category: "clinical" },
    { label: "Uninsured", category: "social" },
    { label: "Missed Rx", category: "behavioral" },
  ],
  2: [
    { label: "Suicidal Ideation", category: "clinical" },
    { label: "Homeless", category: "social" },
    { label: "No-Show ×3", category: "engagement" },
  ],
  3: [
    { label: "Withdrawal Sx", category: "clinical" },
    { label: "Unstable Housing", category: "social" },
  ],
  4: [
    { label: "Overdose Hx", category: "clinical" },
    { label: "No Support", category: "social" },
    { label: "Missed Appt", category: "engagement" },
  ],
  // high-risk patients
  5: [
    { label: "Depression", category: "clinical" },
    { label: "Low Income", category: "social" },
    { label: "Missed Visit", category: "engagement" },
  ],
  6: [
    { label: "Anxiety", category: "clinical" },
    { label: "Unstable Housing", category: "social" },
  ],
  7: [
    { label: "Relapse Risk", category: "behavioral" },
    { label: "Missed Rx", category: "behavioral" },
    { label: "Isolated", category: "social" },
  ],
};

// Previous T14 scores for trajectory display
const PREV_SCORES_BY_ID: Record<number, number> = {
  5: 0.41,
  6: 0.55,
  7: 0.38,
};


// Augment base PATIENTS with rich mock data
const augment = (p: any): Patient => ({
  ...p,
  risk_factor_tags: RISK_TAGS_BY_ID[p.id] ?? [],
  risk_score_t14_prev: PREV_SCORES_BY_ID[p.id],
});

const fetchStats = async (): Promise<StatsPayload> => {
  await new Promise((r) => setTimeout(r, 300));
  const critical = PATIENTS.filter((p) => p.risk_level === "critical").length;
  const high = PATIENTS.filter((p) => p.risk_level === "high").length;
  const now = new Date();
  const nextSync = new Date(now);
  nextSync.setDate(nextSync.getDate() + 1);
  nextSync.setHours(1, 0, 0, 0);
  return {
    critical,
    high,
    t14Due: 2,
    retention90d: "76.4%",
    lastUpdatedISO: new Date().toISOString(),
    nextSyncISO: nextSync.toISOString(),
  };
};

const fetchCritical = async (): Promise<Patient[]> => {
  await new Promise((r) => setTimeout(r, 400));
  return PATIENTS.filter((p) => p.risk_level === "critical").map(augment);
};

const fetchHigh = async (): Promise<Patient[]> => {
  await new Promise((r) => setTimeout(r, 400));
  return PATIENTS.filter((p) => p.risk_level === "high").map(augment);
};

const fetchOpenAlerts = async (): Promise<Alert[]> => {
  await new Promise((r) => setTimeout(r, 350));
  return ALERTS.filter((a) => a.status === "open") as Alert[];
};

const acknowledgeAlert = async (alertId: number): Promise<void> => {
  await new Promise((r) => setTimeout(r, 200));
};

const acknowledgeAll = async (): Promise<void> => {
  await new Promise((r) => setTimeout(r, 300));
};

// ─────────────────────────────────────────────
// Risk tag category → color map
// ─────────────────────────────────────────────

const TAG_COLORS: Record<
  RiskTag["category"],
  { bg: string; color: string; border: string }
> = {
  clinical:   { bg: "#fdf0f0", color: "#8B1A1A", border: "#f5c0c0" },
  social:     { bg: "#fffbeb", color: "#78350f", border: "#fde68a" },
  behavioral: { bg: "#EFF6FF", color: "#1e40af", border: "#BFDBFE" },
  engagement: { bg: "#f0fdf4", color: "#166534", border: "#bbf7d0" },
};

// ─────────────────────────────────────────────
// Styles
// ─────────────────────────────────────────────

const S = {
  // FIX #4: Freshness banner now explains Epic batch context
  banner: (stale: boolean, critical: boolean): React.CSSProperties => ({
    display: "flex",
    alignItems: "center",
    gap: 8,
    padding: "7px 14px",
    borderRadius: 5,
    marginBottom: 14,
    fontSize: 11,
    fontWeight: 500,
    border: `1px solid ${critical ? "#f5c0c0" : stale ? "#fde68a" : "#a7f3d0"}`,
    background: critical ? "#fdf0f0" : stale ? "#fffbeb" : "#f0fdf4",
    color: critical ? "#8B1A1A" : stale ? "#78350f" : "#1A5C2E",
    position: "sticky" as const,
    top: 0,
    zIndex: 10,
  }),
  dot: (critical: boolean, stale: boolean): React.CSSProperties => ({
    width: 7,
    height: 7,
    borderRadius: "50%",
    flexShrink: 0,
    background: critical ? "#8B1A1A" : stale ? "#d97706" : "#16a34a",
  }),

  statGrid: { display: "grid", gridTemplateColumns: "repeat(4,1fr)", gap: 12, marginBottom: 20 } as const,
  statCard: { background: "#fff", border: "1px solid #d4d4d4", borderRadius: 6, padding: "14px 16px" } as const,
  statLabel: { fontSize: 10, fontWeight: 600, letterSpacing: ".06em", textTransform: "uppercase" as const, color: "#909090", marginBottom: 6 },
  statVal: { fontSize: 26, fontWeight: 600, lineHeight: 1, fontFamily: "JetBrains Mono, monospace", marginBottom: 3 },
  statSub: { fontSize: 11, color: "#909090" },
  sectionHdr: { display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 12 } as const,
  sectionLbl: { fontSize: 11, fontWeight: 600, letterSpacing: ".08em", textTransform: "uppercase" as const, color: "#5a5a5a" },
  table: { background: "#fff", border: "1px solid #d4d4d4", borderRadius: 6, overflow: "hidden" as const, marginBottom: 20 },
  // FIX #1: grid now 8 columns (added expand chevron + pills column)
  hdrRow: {
    display: "grid",
    gridTemplateColumns: "14px 1fr 110px 200px 140px 60px 150px 36px",
    alignItems: "center",
    padding: "7px 16px",
    background: "#f0f0f0",
    borderBottom: "1px solid #d4d4d4",
    gap: 12,
  } as const,
  hdrCell: { fontSize: 10, fontWeight: 600, letterSpacing: ".08em", textTransform: "uppercase" as const, color: "#909090" },
  row: {
    display: "grid",
    gridTemplateColumns: "14px 1fr 110px 200px 140px 60px 150px 36px",
    alignItems: "center",
    padding: "10px 16px",
    borderBottom: "1px solid #f0f0f0",
    cursor: "pointer" as const,
    gap: 12,
    transition: "background .1s",
  } as const,
  // FIX #2: Renamed / resized action buttons
  callBtn: {
    padding: "4px 10px",
    border: "1px solid #1A5FA8",
    borderRadius: 4,
    background: "#EBF3FB",
    fontSize: 11,
    fontWeight: 600,
    cursor: "pointer" as const,
    color: "#1A5FA8",
    whiteSpace: "nowrap" as const,
  },
  profileBtn: {
    padding: "4px 10px",
    border: "1px solid #d4d4d4",
    borderRadius: 4,
    background: "#fff",
    fontSize: 11,
    cursor: "pointer" as const,
    color: "#555",
    whiteSpace: "nowrap" as const,
  },
  markReviewedBtn: (checked: boolean): React.CSSProperties => ({
    display: "inline-flex",
    alignItems: "center",
    gap: 5,
    padding: "4px 9px",
    borderRadius: 4,
    border: checked ? "1px solid #a7f3d0" : "1px solid #d4d4d4",
    background: checked ? "#f0fdf4" : "#fff",
    fontSize: 11,
    cursor: "pointer",
    color: checked ? "#1A5C2E" : "#555",
    fontWeight: checked ? 600 : 400,
    transition: "all .15s",
  }),
  markAllBtn: {
    padding: "5px 12px",
    border: "1px solid #d4d4d4",
    borderRadius: 4,
    background: "#fff",
    fontSize: 11,
    cursor: "pointer" as const,
    color: "#555",
  } as const,

  // Accordion expand area
  accordion: {
    background: "#f8f9fb",
    borderTop: "1px solid #e8e8e8",
    padding: "14px 16px 14px 42px",
  } as const,
  accordionNarrative: {
    fontSize: 12,
    lineHeight: 1.65,
    color: "#333",
    marginBottom: 12,
  } as const,
  accordionMeta: {
    display: "flex",
    gap: 6,
    flexWrap: "wrap" as const,
  } as const,
  chevron: (open: boolean): React.CSSProperties => ({
    fontSize: 9,
    color: "#909090",
    userSelect: "none",
    lineHeight: 1,
    display: "inline-block",
    // swap glyph entirely so it never reads as "play" or "navigate forward"
  }),
};

// ─────────────────────────────────────────────
// Skeleton
// ─────────────────────────────────────────────

function Skeleton({ h = 14, w = "100%", mb = 6 }: { h?: number; w?: number | string; mb?: number }) {
  return (
    <div style={{ height: h, width: w, borderRadius: 4, background: "linear-gradient(90deg,#ebebeb 25%,#f5f5f5 50%,#ebebeb 75%)", backgroundSize: "200% 100%", animation: "shimmer 1.4s infinite", marginBottom: mb }} />
  );
}
function TableSkeleton({ cols = 8, rows = 3 }: { cols?: number; rows?: number }) {
  return (
    <div style={{ ...S.table }}>
      <style>{`@keyframes shimmer{0%{background-position:200% 0}100%{background-position:-200% 0}}`}</style>
      <div style={{ ...S.hdrRow, background: "#f5f5f5" }}>
        {Array.from({ length: cols }).map((_, i) => <Skeleton key={i} h={10} />)}
      </div>
      {Array.from({ length: rows }).map((_, r) => (
        <div key={r} style={{ padding: "12px 16px", borderBottom: "1px solid #f0f0f0", display: "flex", gap: 12 }}>
          <Skeleton h={8} w={8} mb={0} />
          <div style={{ flex: 1 }}><Skeleton h={12} w="40%" mb={4} /><Skeleton h={10} w="20%" mb={0} /></div>
          <Skeleton h={20} w={90} mb={0} />
          <Skeleton h={20} w={180} mb={0} />
          <Skeleton h={12} w={110} mb={0} />
          <Skeleton h={12} w={40} mb={0} />
          <Skeleton h={24} w={120} mb={0} />
          <Skeleton h={12} w={24} mb={0} />
        </div>
      ))}
    </div>
  );
}
function StatSkeleton() {
  return (
    <div style={S.statGrid}>
      {Array.from({ length: 4 }).map((_, i) => (
        <div key={i} style={S.statCard}>
          <Skeleton h={10} w="60%" /><Skeleton h={28} w="40%" /><Skeleton h={10} w="80%" mb={0} />
        </div>
      ))}
    </div>
  );
}

// ─────────────────────────────────────────────
// Error / Empty states
// ─────────────────────────────────────────────

function ClinicalError({ section }: { section: string }) {
  return (
    <div style={{ border: "1px solid #f5c0c0", borderRadius: 6, background: "#fdf0f0", padding: "18px 20px", marginBottom: 20, display: "flex", alignItems: "flex-start", gap: 12 }}>
      <span style={{ fontSize: 16, flexShrink: 0 }}>⚠</span>
      <div>
        <div style={{ fontSize: 12, fontWeight: 600, color: "#8B1A1A", marginBottom: 4 }}>Unable to load {section}</div>
        <div style={{ fontSize: 11, color: "#5a5a5a" }}>Risk score data could not be retrieved. Please contact the care coordinator or refresh the page.</div>
      </div>
    </div>
  );
}
function EmptyCritical() {
  return (
    <div style={{ border: "1px solid #a7f3d0", borderRadius: 6, background: "#f0fdf4", padding: "20px 24px", marginBottom: 20, display: "flex", alignItems: "center", gap: 12 }}>
      <span style={{ fontSize: 18 }}>✓</span>
      <div>
        <div style={{ fontSize: 12, fontWeight: 600, color: "#1A5C2E", marginBottom: 3 }}>All critical patients reviewed</div>
        <div style={{ fontSize: 11, color: "#4b7a5c" }}>No immediate action required. Queue auto-refreshes every 60 seconds.</div>
      </div>
    </div>
  );
}
function EmptyHigh() {
  return (
    <div style={{ border: "1px solid #d4d4d4", borderRadius: 6, background: "#fafafa", padding: "18px 24px", marginBottom: 20, display: "flex", alignItems: "center", gap: 12 }}>
      <span style={{ fontSize: 16, color: "#909090" }}>—</span>
      <div style={{ fontSize: 11, color: "#909090" }}>No high-risk patients currently require action within 48 hours.</div>
    </div>
  );
}

// ─────────────────────────────────────────────
// Tooltip
// ─────────────────────────────────────────────

function Tooltip({ children, text }: { children: React.ReactNode; text: string }) {
  const [visible, setVisible] = useState(false);
  return (
    <div style={{ position: "relative", display: "inline-flex" }} onMouseEnter={() => setVisible(true)} onMouseLeave={() => setVisible(false)}>
      {children}
      {visible && (
        <div style={{ position: "absolute", bottom: "calc(100% + 6px)", left: "50%", transform: "translateX(-50%)", background: "#111", color: "#fff", fontSize: 10, padding: "5px 9px", borderRadius: 4, whiteSpace: "nowrap", pointerEvents: "none", zIndex: 100, boxShadow: "0 2px 8px rgba(0,0,0,0.25)" }}>
          {text}
          <div style={{ position: "absolute", top: "100%", left: "50%", transform: "translateX(-50%)", borderLeft: "5px solid transparent", borderRight: "5px solid transparent", borderTop: "5px solid #111" }} />
        </div>
      )}
    </div>
  );
}

// ─────────────────────────────────────────────
// Sub-components
// ─────────────────────────────────────────────

function RiskBadge({ level, score }: { level: RiskLevel; score: number }) {
  return (
    <Tooltip text="T14 Dynamic Update — Day 14 prediction score (0–1). Updated after each clinical assessment.">
      <span style={{ display: "inline-flex", alignItems: "center", padding: "2px 8px", borderRadius: 3, fontSize: 10, fontWeight: 600, fontFamily: "JetBrains Mono, monospace", background: RISK_BG[level], color: RISK_COLOR[level], border: `1px solid ${RISK_BORDER[level]}`, cursor: "default" }}>
        {score.toFixed(2)} {level.toUpperCase()}
      </span>
    </Tooltip>
  );
}

function PriorityDot({ level }: { level: RiskLevel }) {
  const colors: Record<RiskLevel, string> = { critical: "#8B1A1A", high: "#E07B00", medium: "#555", low: "#1A5C2E" };
  const labels: Record<RiskLevel, string> = {
    critical: "Critical priority — immediate outreach required",
    high: "High priority — action within 48 hours",
    medium: "Medium priority — monitor closely",
    low: "Low priority — routine follow-up",
  };
  return (
    <Tooltip text={labels[level]}>
      <div style={{ width: 8, height: 8, borderRadius: "50%", background: colors[level], flexShrink: 0, cursor: "default" }} />
    </Tooltip>
  );
}

// FIX #3: Colored risk factor pills
function RiskTagPills({ tags }: { tags: RiskTag[] | undefined }) {
  if (!tags || tags.length === 0) {
    return <span style={{ fontSize: 11, color: "#aaa" }}>—</span>;
  }
  return (
    <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
      {tags.map((t) => {
        const c = TAG_COLORS[t.category];
        return (
          <span key={t.label} style={{ fontSize: 10, padding: "2px 7px", borderRadius: 3, background: c.bg, color: c.color, border: `1px solid ${c.border}`, fontWeight: 500, whiteSpace: "nowrap" }}>
            {t.label}
          </span>
        );
      })}
    </div>
  );
}

// FIX #3: Score trajectory  0.41 → 0.61
function ScoreTrajectory({ prev, current }: { prev: number | undefined; current: number }) {
  if (prev === undefined || prev === current) {
    return <span style={{ fontSize: 11, fontFamily: "JetBrains Mono, monospace", color: "#555" }}>—</span>;
  }
  const up = current > prev;
  return (
    <span style={{ fontSize: 11, fontFamily: "JetBrains Mono, monospace", color: up ? "#8B1A1A" : "#1A5C2E", fontWeight: 500 }}>
      {prev.toFixed(2)} <span style={{ color: "#aaa" }}>→</span> {current.toFixed(2)}{" "}
      <span style={{ fontSize: 10 }}>{up ? "↑" : "↓"}</span>
    </span>
  );
}

// FIX #4: Richer freshness banner explaining Epic batch pipeline
function FreshnessBanner({ isoDate, nextSyncISO }: { isoDate: string | undefined; nextSyncISO: string | undefined }) {
  if (!isoDate) return null;

  const updated = new Date(isoDate);
  const now = new Date();
  const diffHours = (now.getTime() - updated.getTime()) / 3_600_000;

  const isCriticallyStale = diffHours >= 48;
  const isStale = diffHours >= 24;

  const syncTime = updated.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  const syncDate = updated.toLocaleDateString([], { month: "short", day: "numeric" });

  let nextLabel = "";
  if (nextSyncISO) {
    const next = new Date(nextSyncISO);
    const nextTime = next.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    const isNextTomorrow = next.getDate() !== now.getDate();
    nextLabel = `Next scheduled sync: ${isNextTomorrow ? "Tomorrow" : "Today"} at ${nextTime}.`;
  }

  const statusLabel = isCriticallyStale
    ? `⚠ Epic data sync overdue. Last successful sync: ${syncDate} at ${syncTime}.`
    : isStale
    ? `Epic data sync: Successful (${syncDate} at ${syncTime}). ${nextLabel}`
    : `Epic data sync: Successful (today at ${syncTime}). ${nextLabel}`;

  return (
    <div style={S.banner(isStale, isCriticallyStale)}>
      <div style={S.dot(isCriticallyStale, isStale)} />
      <span>{statusLabel}</span>
    </div>
  );
}

// FIX #1 + #2: Expandable patient row
function PatientRow({
  patient,
  alert,
  isReviewed,
  onMarkReviewed,
  onCallPatient,
  onOpenProfile,
  mode,
}: {
  patient: Patient;
  alert: Alert | undefined;
  isReviewed: boolean;
  onMarkReviewed: () => void;
  onCallPatient: () => void;
  onOpenProfile: () => void;
  mode: "critical" | "high";
}) {
  const [expanded, setExpanded] = useState(false);

  const rowOpacity = isReviewed ? 0.45 : 1;

  return (
    <>
      <div
        style={{
          ...S.row,
          opacity: rowOpacity,
          background: expanded ? "#f3f6fb" : "transparent",
          borderBottom: expanded ? "none" : "1px solid #f0f0f0",
        }}
        onMouseEnter={(e) => { if (!expanded) e.currentTarget.style.background = "#f7f7f7"; }}
        onMouseLeave={(e) => { e.currentTarget.style.background = expanded ? "#f3f6fb" : "transparent"; }}
        onClick={() => setExpanded((v) => !v)}
      >
        {/* Col 1: priority dot */}
        <PriorityDot level={patient.risk_level} />

        {/* Col 2: patient name (link) + MRN */}
        <div>
          <span
            style={{
              fontWeight: 600,
              fontSize: 12,
              color: "#1A5FA8",
              cursor: "pointer",
              textDecoration: "none",
              borderBottom: "1px solid transparent",
              transition: "border-color .12s",
            }}
            onMouseEnter={(e) => {
              (e.currentTarget as HTMLElement).style.borderBottomColor = "#1A5FA8";
            }}
            onMouseLeave={(e) => {
              (e.currentTarget as HTMLElement).style.borderBottomColor = "transparent";
            }}
            onClick={(e) => {
              e.stopPropagation(); // don't toggle the accordion
              onOpenProfile();
            }}
            title={`Open profile for ${patient.name}`}
          >
            {patient.name}
          </span>
          <div style={{ fontSize: 10, color: "#909090", fontFamily: "JetBrains Mono, monospace", marginTop: 1 }}>{patient.mrn}</div>
        </div>

        {/* Col 3: risk badge */}
        <RiskBadge level={patient.risk_level} score={patient.risk_score_t14} />

        {/* Col 4: risk factor pills */}
        <RiskTagPills tags={patient.risk_factor_tags} />

        {/* Col 5: trajectory (high) or alert type (critical) */}
        {mode === "high" ? (
          <ScoreTrajectory prev={patient.risk_score_t14_prev} current={patient.risk_score_t14} />
        ) : (
          <div style={{ fontSize: 11, color: "#5a5a5a" }}>
            {alert?.alert_type.replace(/_/g, " ") ?? "Score threshold"}
          </div>
        )}

        {/* Col 6: day */}
        <div style={{ fontSize: 11, fontFamily: "JetBrains Mono, monospace", color: "#555" }}>
          D{patient.treatment_day}
        </div>

        {/* Col 7: FIX #2 — explicit action buttons */}
        <div style={{ display: "flex", gap: 5 }} onClick={(e) => e.stopPropagation()}>
          {mode === "critical" ? (
            <>
              {/* FIX #2: "Call Patient" instead of "Outreach >" */}
              <button style={S.callBtn} onClick={onCallPatient}>
                📞 Call
              </button>
              {/* FIX #2: "Mark Reviewed" checkbox-style button */}
              <button style={S.markReviewedBtn(isReviewed)} onClick={onMarkReviewed}>
                {isReviewed ? "✓ Reviewed" : "Mark Reviewed"}
              </button>
            </>
          ) : (
            <>
              <button style={S.profileBtn} onClick={onOpenProfile}>
                Open Profile
              </button>
            </>
          )}
        </div>

        {/* Col 8: expand/collapse chevron — ▼ open, ▲ closed */}
        <div style={{ textAlign: "center" as const }}>
          <span style={S.chevron(expanded)}>{expanded ? "▲" : "▼"}</span>
        </div>
      </div>

      {/* FIX #1: Accordion — alert narrative inline */}
      {expanded && alert && (
        <div style={{ ...S.accordion, borderBottom: "1px solid #f0f0f0" }}>
          {/* Alert title */}
          <div style={{ fontSize: 11, fontWeight: 600, color: "#0d0d0d", marginBottom: 8 }}>
            {alert.title}
            <span
              style={{
                marginLeft: 8,
                fontSize: 10,
                fontFamily: "JetBrains Mono, monospace",
                color: "#909090",
                fontWeight: 400,
              }}
            >
              {alert.triggered_at}
            </span>
          </div>

          {/* Full narrative text */}
          <div style={S.accordionNarrative}>{alert.detail}</div>

          {/* Alert tags */}
          <div style={S.accordionMeta}>
            {alert.tags.map((t) => (
              <span
                key={t}
                style={{
                  fontSize: 10,
                  padding: "1px 7px",
                  borderRadius: 3,
                  background: alert.priority === "critical" ? "#fdf0f0" : "#EBF3FB",
                  color: alert.priority === "critical" ? "#8B1A1A" : "#1A5FA8",
                  border: `1px solid ${alert.priority === "critical" ? "#f5c0c0" : "#B8D4F0"}`,
                }}
              >
                {t}
              </span>
            ))}
            <span style={{ fontSize: 10, marginLeft: "auto", color: "#909090" }}>
              Alert type: {alert.alert_type.replace(/_/g, " ")}
            </span>
          </div>
        </div>
      )}

      {/* No alert narrative — show a minimal note in accordion */}
      {expanded && !alert && (
        <div style={{ ...S.accordion, borderBottom: "1px solid #f0f0f0" }}>
          <div style={{ fontSize: 11, color: "#909090" }}>
            No open alert narrative. Patient entered this queue via automated score threshold breach.
          </div>
        </div>
      )}
    </>
  );
}

// ─────────────────────────────────────────────
// Main Component
// ─────────────────────────────────────────────

interface Props {
  onSelectPatient: (id: number, alertId?: number) => void;
  onCallPatient?: (id: number) => void;
  /** Called whenever the triage count changes — wire into sidebar badge state */
  onBadgeCount?: (total: number) => void;
}

export default function CommandCenter({ onSelectPatient, onCallPatient, onBadgeCount }: Props) {
  const qc = useQueryClient();

  // Track locally-reviewed patients (optimistic "Mark Reviewed" state)
  const [reviewedIds, setReviewedIds] = useState<Set<number>>(new Set());

  // ── Queries ──────────────────────────────────
  const statsQ = useQuery({ queryKey: ["stats"], queryFn: fetchStats, refetchInterval: 60_000 });
  const criticalQ = useQuery({ queryKey: ["patients", "critical"], queryFn: fetchCritical, refetchInterval: 60_000 });
  const highQ = useQuery({ queryKey: ["patients", "high"], queryFn: fetchHigh, refetchInterval: 60_000 });
  const alertsQ = useQuery({ queryKey: ["alerts", "open"], queryFn: fetchOpenAlerts, refetchInterval: 60_000 });

  // ── Optimistic: acknowledge single alert ─────
  const ackAlert = useMutation({
    mutationFn: acknowledgeAlert,
    onMutate: async (alertId: number) => {
      await qc.cancelQueries({ queryKey: ["alerts", "open"] });
      const prev = qc.getQueryData<Alert[]>(["alerts", "open"]);
      qc.setQueryData<Alert[]>(["alerts", "open"], (old = []) => old.filter((a) => a.id !== alertId));
      return { prev };
    },
    onError: (_err, _vars, ctx) => { if (ctx?.prev) qc.setQueryData(["alerts", "open"], ctx.prev); },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ["alerts", "open"] });
      qc.invalidateQueries({ queryKey: ["stats"] });
    },
  });

  // ── Optimistic: acknowledge all critical ─────
  const ackAll = useMutation({
    mutationFn: acknowledgeAll,
    onMutate: async () => {
      await qc.cancelQueries({ queryKey: ["patients", "critical"] });
      await qc.cancelQueries({ queryKey: ["alerts", "open"] });
      const prevPatients = qc.getQueryData<Patient[]>(["patients", "critical"]);
      const prevAlerts = qc.getQueryData<Alert[]>(["alerts", "open"]);
      qc.setQueryData(["patients", "critical"], []);
      qc.setQueryData<Alert[]>(["alerts", "open"], (old = []) => old.filter((a) => a.priority !== "critical"));
      return { prevPatients, prevAlerts };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.prevPatients) qc.setQueryData(["patients", "critical"], ctx.prevPatients);
      if (ctx?.prevAlerts) qc.setQueryData(["alerts", "open"], ctx.prevAlerts);
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ["patients", "critical"] });
      qc.invalidateQueries({ queryKey: ["alerts", "open"] });
      qc.invalidateQueries({ queryKey: ["stats"] });
    },
  });

  // ── Derived data ──────────────────────────────
  const stats = statsQ.data;
  const critical = criticalQ.data ?? [];
  const high = highQ.data ?? [];
  const openAlerts = alertsQ.data ?? [];

  // FIX #5: Emit unified triage count so sidebar shows one consistent number
  const totalTriageCount = (stats?.critical ?? 0) + (stats?.high ?? 0);
  if (onBadgeCount && stats) onBadgeCount(totalTriageCount);

  const handleMarkReviewed = (patientId: number, alertId?: number) => {
    setReviewedIds((prev) => {
      const next = new Set(prev);
      if (next.has(patientId)) {
        next.delete(patientId);
      } else {
        next.add(patientId);
        if (alertId) ackAlert.mutate(alertId);
      }
      return next;
    });
  };

  // ── Render ────────────────────────────────────
  return (
    <div>
      <style>{`@keyframes shimmer{0%{background-position:200% 0}100%{background-position:-200% 0}}`}</style>

      {/* FIX #4: Contextual freshness banner */}
      <FreshnessBanner isoDate={stats?.lastUpdatedISO} nextSyncISO={stats?.nextSyncISO} />

      {/* Stat Cards */}
      {statsQ.isLoading ? (
        <StatSkeleton />
      ) : statsQ.isError ? (
        <ClinicalError section="summary statistics" />
      ) : (
        <div style={S.statGrid}>
          {[
            { label: "Critical Risk", val: stats!.critical, sub: "Patients — immediate outreach", color: "#8B1A1A" },
            { label: "High Risk", val: stats!.high, sub: "Patients — action within 48h", color: "#7A4A00" },
            { label: "Day 14 Assessments Due", val: stats!.t14Due, sub: "Landmark model update pending", color: "#1A5FA8" },
            { label: "Cohort Retention (90d)", val: stats!.retention90d, sub: "↑ 2.1pp vs last cohort", color: "#1A5C2E" },
          ].map((c) => (
            <div key={c.label} style={S.statCard}>
              <div style={S.statLabel}>{c.label}</div>
              <div style={{ ...S.statVal, color: c.color }}>{c.val}</div>
              <div style={S.statSub}>{c.sub}</div>
            </div>
          ))}
        </div>
      )}

      {/* ── Critical Alerts Table ── */}
      <div style={S.sectionHdr}>
        <div style={{ ...S.sectionLbl, color: "#8B1A1A" }}>
          Critical Alerts — Immediate Action Required
        </div>
        {/* FIX #2: renamed to "Mark All Reviewed" */}
        <button
          style={S.markAllBtn}
          disabled={ackAll.isPending || critical.length === 0}
          onClick={() => {
            ackAll.mutate();
            setReviewedIds((prev) => new Set([...prev, ...critical.map((p) => p.id)]));
          }}
        >
          {ackAll.isPending ? "Processing…" : "Mark All Reviewed"}
        </button>
      </div>

      {criticalQ.isLoading ? (
        <TableSkeleton />
      ) : criticalQ.isError ? (
        <ClinicalError section="critical patient risk scores" />
      ) : critical.length === 0 ? (
        <EmptyCritical />
      ) : (
        <div style={S.table}>
          <div style={S.hdrRow}>
            {["", "Patient", "Risk Score", "Risk Factors", "Alert Type", "Tx Day", "Action", ""].map((h) => (
              <div key={h} style={S.hdrCell}>{h}</div>
            ))}
          </div>
          {/* FIX #1: rows are now accordion PatientRows */}
          {critical.map((p) => {
            const alert = openAlerts.find((a) => a.patient_id === p.id && a.priority === "critical");
            return (
              <PatientRow
                key={p.id}
                patient={p}
                alert={alert}
                isReviewed={reviewedIds.has(p.id)}
                onMarkReviewed={() => handleMarkReviewed(p.id, alert?.id)}
                onCallPatient={() => onCallPatient ? onCallPatient(p.id) : alert && onSelectPatient(p.id, alert.id)}
                onOpenProfile={() => onSelectPatient(p.id, alert?.id)}
                mode="critical"
              />
            );
          })}
        </div>
      )}

      {/* ── High Risk Table ── */}
      <div style={S.sectionHdr}>
        <div style={{ ...S.sectionLbl, color: "#7A4A00" }}>High Risk — Action Within 48 Hours</div>
        <button style={S.profileBtn}>View All Patients ›</button>
      </div>

      {highQ.isLoading ? (
        <TableSkeleton />
      ) : highQ.isError ? (
        <ClinicalError section="high-risk patient scores" />
      ) : high.length === 0 ? (
        <EmptyHigh />
      ) : (
        <div style={S.table}>
          <div style={S.hdrRow}>
            {/* FIX #3: updated column headers for high-risk table */}
            {["", "Patient", "Risk Score", "Risk Factors", "Score Trajectory", "Tx Day", "Action", ""].map((h) => (
              <div key={h} style={S.hdrCell}>{h}</div>
            ))}
          </div>
          {high.map((p) => {
            const alert = openAlerts.find((a) => a.patient_id === p.id);
            return (
              <PatientRow
                key={p.id}
                patient={p}
                alert={alert}
                isReviewed={reviewedIds.has(p.id)}
                onMarkReviewed={() => handleMarkReviewed(p.id, alert?.id)}
                onCallPatient={() => onCallPatient ? onCallPatient(p.id) : onSelectPatient(p.id, alert?.id)}
                onOpenProfile={() => onSelectPatient(p.id, alert?.id)}
                mode="high"
              />
            );
          })}
        </div>
      )}

      {/*
       * FIX #1: "Recent Alerts" standalone section REMOVED.
       * Alert narratives are now surfaced inline via accordion rows above.
       * This eliminates the "matching game" where users had to scroll down
       * to find the narrative for a patient they spotted in the top table.
       */}
    </div>
  );
}