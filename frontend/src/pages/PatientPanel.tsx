import { useState, useMemo } from "react";
import { PATIENTS, RISK_COLOR, type RiskLevel } from "../lib/mockData";

// ── 1. Key Driver Pills ───────────────────────────────────────────────────────
type DriverVariant = "acute" | "behavioral" | "sdoh" | "protective";

type DriverStyle = { bg: string; color: string; border: string; label: string };

const DRIVER_STYLES: Record<DriverVariant, DriverStyle> = {
  acute:      { bg: "#FEF2F2", color: "#991B1B", border: "#FECACA", label: "Acute / Clinical Alert" },
  behavioral: { bg: "#FFF7ED", color: "#9A3412", border: "#FED7AA", label: "Behavioral / Chronic Risk" },
  sdoh:       { bg: "#F5F3FF", color: "#5B21B6", border: "#DDD6FE", label: "SDoH / Environmental" },
  protective: { bg: "#ECFDF5", color: "#065F46", border: "#A7F3D0", label: "Protective / Positive" },
};

const DRIVER_TAXONOMY: Array<{ label: string; variant: DriverVariant; patterns: RegExp[] }> = [
  {
    label: "ED Visit",
    variant: "acute",
    patterns: [/\bed visit\b/i, /\bed\b/i, /emergency department/i, /er visit/i, /acute care/i],
  },
  {
    label: "Acute Event",
    variant: "acute",
    patterns: [/acute event/i, /hospitalization/i, /crisis/i],
  },
  {
    label: "Overdose Hx",
    variant: "acute",
    patterns: [/overdose/i, /od history/i, /overdose hx/i],
  },
  {
    label: "Withdrawal Sx",
    variant: "acute",
    patterns: [/withdrawal/i, /withdrawal sx/i],
  },
  {
    label: "Missed Visit",
    variant: "behavioral",
    patterns: [/missed visit/i, /1 missed visit/i, /0 visits? day 7/i, /no visit/i, /missed appointment/i, /no[- ]show/i],
  },
  {
    label: "Alcohol Use",
    variant: "behavioral",
    patterns: [/alcohol/i, /aud/i],
  },
  {
    label: "Depression",
    variant: "behavioral",
    patterns: [/depression/i, /depressive/i],
  },
  {
    label: "Anxiety",
    variant: "behavioral",
    patterns: [/anxiety/i, /anxious/i],
  },
  {
    label: "Uninsured",
    variant: "sdoh",
    patterns: [/uninsured/i, /no insurance/i, /self pay/i, /self-pay/i],
  },
  {
    label: "High Deprivation",
    variant: "sdoh",
    patterns: [/high deprivation/i, /poverty rate/i, /poverty exposure/i, /some poverty exposure/i],
  },
  {
    label: "Low SES",
    variant: "sdoh",
    patterns: [/low ses/i, /socioeconomic/i],
  },
  {
    label: "Unstable Housing",
    variant: "sdoh",
    patterns: [/unstable housing/i, /housing instability/i, /homeless/i, /transport/i, /social barrier/i],
  },
  {
    label: "Good Engagement",
    variant: "protective",
    patterns: [/good engagement/i, /engaged/i, /adherent/i, /kept visits/i],
  },
  {
    label: "Strong Early Visits",
    variant: "protective",
    patterns: [/strong early visits/i, /early visits/i, /follow[- ]?up completed/i, /visit day 7/i],
  },
  {
    label: "Insured",
    variant: "protective",
    patterns: [/^insured$/i, /private insurance/i, /medicaid/i, /medicare/i],
  },
];

function cleanDriverLabel(rawFactor: string): { label: string; variant: DriverVariant } {
  const factor = rawFactor.trim();
  const match = DRIVER_TAXONOMY.find(item => item.patterns.some(pattern => pattern.test(factor)));
  if (match) return { label: match.label, variant: match.variant };

  // Conservative fallback: leave unknown model outputs visible but mark them as context, not clinical crisis.
  return { label: factor.replace(/_/g, " ").replace(/\s+/g, " "), variant: "sdoh" };
}

function splitDriverText(value: string) {
  return value
    .split(/\s*(?:[+,;]|\band\b)\s*/i)
    .map(f => f.trim())
    .filter(Boolean);
}

function KeyDriverPills({ value }: { value: string }) {
  const drivers = Array.from(
    splitDriverText(value).reduce((map, factor) => {
      const cleaned = cleanDriverLabel(factor);
      if (!map.has(cleaned.label)) map.set(cleaned.label, cleaned);
      return map;
    }, new Map<string, { label: string; variant: DriverVariant }>()).values()
  );

  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
      {drivers.map(driver => {
        const s = DRIVER_STYLES[driver.variant];
        return (
          <span
            key={`${driver.variant}-${driver.label}`}
            title={s.label}
            style={{
              fontSize: 10,
              fontWeight: 600,
              padding: "2px 7px",
              borderRadius: 99,
              background: s.bg,
              color: s.color,
              border: `1px solid ${s.border}`,
              letterSpacing: ".02em",
              whiteSpace: "nowrap",
            }}
          >
            {driver.label}
          </span>
        );
      })}
    </div>
  );
}

// ── 3. Risk Score Bar (upgrade 6: visible grey track) ─────────────────────────
function RiskBar({ score, level }: { score: number; level: RiskLevel }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 7 }}>
      <span style={{
        fontSize: 11, fontWeight: 600,
        fontFamily: "JetBrains Mono, monospace",
        color: RISK_COLOR[level], width: 32,
      }}>
        {score.toFixed(2)}
      </span>
      {/* upgrade 6: track is now clearly visible #E5E7EB */}
      <div style={{ width: 64, height: 5, borderRadius: 2, background: "#E5E7EB", overflow: "hidden", flexShrink: 0 }}>
        <div style={{ height: "100%", width: `${score * 100}%`, borderRadius: 2, background: RISK_COLOR[level] }} />
      </div>
    </div>
  );
}

// ── 3. Trend Arrow (semantic color) ──────────────────────────────────────────
function TrendArrow({ delta }: { delta: number }) {
  if (delta > 0.05)
    return (
      <span style={{ fontSize: 11, color: "#C0392B", fontWeight: 600, fontFamily: "JetBrains Mono, monospace" }}>
        ↑ +{delta.toFixed(2)}
      </span>
    );
  if (delta < -0.05)
    return (
      <span style={{ fontSize: 11, color: "#1A5C2E", fontWeight: 600, fontFamily: "JetBrains Mono, monospace" }}>
        ↓ {delta.toFixed(2)}
      </span>
    );
  return (
    <span style={{ fontSize: 11, color: "#909090", fontFamily: "JetBrains Mono, monospace" }}>
      → {delta >= 0 ? "+" : ""}{delta.toFixed(2)}
    </span>
  );
}

// ── 4. Alert Badge ────────────────────────────────────────────────────────────
function AlertBadge({ count }: { count: number }) {
  if (count === 0)
    return <span style={{ fontSize: 11, color: "#C7C7C7" }}>—</span>;
  return (
    <span style={{
      background: "#FEF2F2",
      color: "#991B1B",
      fontSize: 10,
      fontWeight: 700,
      padding: "2px 7px",
      borderRadius: 99,
      fontFamily: "JetBrains Mono, monospace",
    }}>
      {count}
    </span>
  );
}

// ── 5. Last Contact with "Never" warning ─────────────────────────────────────
function LastContact({ value, riskLevel }: { value: string; riskLevel: RiskLevel }) {
  const isNever = value.toLowerCase() === "never";
  const isCriticalOrHigh = riskLevel === "critical" || riskLevel === "high";
  const flagIt = isNever && isCriticalOrHigh;

  return (
    <span style={{
      fontSize: 11,
      color:      flagIt ? "#991B1B" : "#909090",
      fontWeight: flagIt ? 700 : 400,
    }}>
      {flagIt && <span style={{ marginRight: 3 }}>⚠</span>}
      {value}
    </span>
  );
}

// ── Main Component ────────────────────────────────────────────────────────────
interface Props { onSelectPatient: (id: number) => void; }
type SortKey = "name" | "day" | "score" | "delta" | "alerts";

export default function PatientPanel({ onSelectPatient }: Props) {
  const [search,      setSearch]      = useState("");
  const [riskFilter,  setRiskFilter]  = useState("");
  const [sortKey,     setSortKey]     = useState<SortKey>("score");
  const [sortAsc,     setSortAsc]     = useState(false);

  const filtered = useMemo(() => {
    let pts = [...PATIENTS];
    if (search)     pts = pts.filter(p => p.name.toLowerCase().includes(search.toLowerCase()) || p.mrn.toLowerCase().includes(search.toLowerCase()));
    if (riskFilter) pts = pts.filter(p => p.risk_level === riskFilter);
    pts.sort((a, b) => {
      let va: number | string, vb: number | string;
      switch (sortKey) {
        case "name":   va = a.name;           vb = b.name;           break;
        case "day":    va = a.treatment_day;  vb = b.treatment_day;  break;
        case "score":  va = a.risk_score_t14; vb = b.risk_score_t14; break;
        case "delta":  va = a.score_delta;    vb = b.score_delta;    break;
        case "alerts": va = a.open_alerts;    vb = b.open_alerts;    break;
        default:       va = a.risk_score_t14; vb = b.risk_score_t14;
      }
      return sortAsc ? (va > vb ? 1 : -1) : (va < vb ? 1 : -1);
    });
    return pts;
  }, [search, riskFilter, sortKey, sortAsc]);

  const counts = {
    critical: PATIENTS.filter(p => p.risk_level === "critical").length,
    high:     PATIENTS.filter(p => p.risk_level === "high").length,
    medium:   PATIENTS.filter(p => p.risk_level === "medium").length,
    low:      PATIENTS.filter(p => p.risk_level === "low").length,
  };

  function SortTh({ label, k }: { label: string; k: SortKey }) {
    const active = sortKey === k;
    return (
      <th
        style={{
          background: "#f0f0f0", padding: "8px 14px", textAlign: "left",
          fontSize: 10, fontWeight: 600, letterSpacing: ".08em",
          textTransform: "uppercase" as const,
          color: active ? "#1A5FA8" : "#909090",
          borderBottom: "1px solid #d4d4d4", cursor: "pointer", whiteSpace: "nowrap" as const,
        }}
        onClick={() => { if (active) setSortAsc(v => !v); else { setSortKey(k); setSortAsc(false); } }}
      >
        {label} {active ? (sortAsc ? "↑" : "↓") : ""}
      </th>
    );
  }

  const thBase: React.CSSProperties = {
    background: "#f0f0f0", padding: "8px 14px", textAlign: "left",
    fontSize: 10, fontWeight: 600, letterSpacing: ".08em",
    textTransform: "uppercase", color: "#909090",
    borderBottom: "1px solid #d4d4d4", whiteSpace: "nowrap",
  };

  return (
    <div>
      {/* Stat bar */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(5,1fr)", gap: 12, marginBottom: 20 }}>
        {([
          ["Critical",    counts.critical, "Score > 0.75",    "#8B1A1A", "critical"],
          ["High Risk",   counts.high,     "Score 0.55–0.75", "#7A4A00", "high"],
          ["Medium",      counts.medium,   "Score 0.25–0.55", "#5a5a5a", "medium"],
          ["Low Risk",    counts.low,      "Score < 0.25",    "#1A5C2E", "low"],
          ["Total Panel", PATIENTS.length, "Active patients", "#1A5FA8", ""],
        ] as const).map(([label, val, sub, color, lvl]) => (
          <div
            key={label}
            style={{
              background: "#fff",
              border: riskFilter === lvl ? `1.5px solid ${color}` : "1px solid #d4d4d4",
              borderRadius: 6, padding: "12px 16px",
              cursor: lvl ? "pointer" : "default",
            }}
            onClick={() => lvl && setRiskFilter(riskFilter === lvl ? "" : lvl)}
          >
            <div style={{ fontSize: 10, fontWeight: 600, letterSpacing: ".06em", textTransform: "uppercase", color: "#909090", marginBottom: 4 }}>{label}</div>
            <div style={{ fontSize: 26, fontWeight: 600, fontFamily: "JetBrains Mono, monospace", color, lineHeight: 1, marginBottom: 2 }}>{val}</div>
            <div style={{ fontSize: 11, color: "#909090" }}>{sub}</div>
          </div>
        ))}
      </div>

      {/* Table */}
      <div style={{ background: "#fff", border: "1px solid #d4d4d4", borderRadius: 6, overflow: "hidden" }}>
        {/* Filter bar */}
        <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 14px", background: "#f7f7f7", borderBottom: "1px solid #d4d4d4", flexWrap: "wrap" as const }}>
          <input
            value={search} onChange={e => setSearch(e.target.value)}
            placeholder="Search name or MRN…"
            style={{ padding: "5px 10px", border: "1px solid #d4d4d4", borderRadius: 4, fontSize: 12, background: "#fff", outline: "none", width: 200 }}
          />
          <select
            value={riskFilter} onChange={e => setRiskFilter(e.target.value)}
            style={{ padding: "5px 10px", border: "1px solid #d4d4d4", borderRadius: 4, fontSize: 12, background: "#fff", cursor: "pointer" }}
          >
            <option value="">All Risk Levels</option>
            <option value="critical">Critical</option>
            <option value="high">High</option>
            <option value="medium">Medium</option>
            <option value="low">Low</option>
          </select>
          <select style={{ padding: "5px 10px", border: "1px solid #d4d4d4", borderRadius: 4, fontSize: 12, background: "#fff", cursor: "pointer" }}>
            <option>All Sites</option>
            <option>UF Health Gainesville</option>
            <option>UF Health Jacksonville</option>
          </select>
          <div style={{ marginLeft: "auto", fontSize: 11, color: "#909090" }}>
            <b style={{ color: "#0d0d0d" }}>{filtered.length}</b> of {PATIENTS.length} patients
            {riskFilter && (
              <> · <button style={{ background: "none", border: "none", color: "#1A5FA8", cursor: "pointer", fontSize: 11 }} onClick={() => setRiskFilter("")}>Clear filter ×</button></>
            )}
          </div>
        </div>

        <div style={{ overflowX: "auto" as const }}>
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead>
              <tr>
                {/* upgrade 2: Patient name column header; no "View" column */}
                <SortTh label="Patient"          k="name" />
                <th style={thBase}>MRN</th>
                <SortTh label="Day"              k="day" />
                <SortTh label="Risk Score (T14)" k="score" />
                <SortTh label="Trend"            k="delta" />
                <th style={thBase}>Key Drivers</th>
                <th style={thBase}>Race / Sex</th>
                <SortTh label="Alerts"           k="alerts" />
                <th style={thBase}>Last Contact</th>
                {/* upgrade 2: "View >" column removed */}
              </tr>
            </thead>
            <tbody>
              {filtered.map(p => (
                <tr
                  key={p.id}
                  style={{ cursor: "pointer" }}
                  onMouseEnter={e => { (e.currentTarget as HTMLTableRowElement).style.background = "#f7f7f7"; }}
                  onMouseLeave={e => { (e.currentTarget as HTMLTableRowElement).style.background = "transparent"; }}
                  onClick={() => onSelectPatient(p.id)}
                >
                  {/* upgrade 2: name as primary blue clickable link */}
                  <td style={{ padding: "9px 14px", borderBottom: "1px solid #f0f0f0" }}>
                    <span
                      role="button"
                      tabIndex={0}
                      onClick={e => { e.stopPropagation(); onSelectPatient(p.id); }}
                      onKeyDown={e => { if (e.key === "Enter") { e.stopPropagation(); onSelectPatient(p.id); } }}
                      onMouseEnter={e => { (e.currentTarget as HTMLElement).style.textDecoration = "underline"; }}
                      onMouseLeave={e => { (e.currentTarget as HTMLElement).style.textDecoration = "none"; }}
                      style={{
                        fontSize: 12, fontWeight: 700,
                        color: "#1A5FA8",
                        textDecoration: "none",
                        cursor: "pointer",
                        outline: "none",
                      }}
                    >
                      {p.name}
                    </span>
                  </td>

                  <td style={{ padding: "9px 14px", borderBottom: "1px solid #f0f0f0" }}>
                    <span style={{ fontSize: 10, color: "#909090", fontFamily: "JetBrains Mono, monospace" }}>{p.mrn}</span>
                  </td>

                  <td style={{ padding: "9px 14px", borderBottom: "1px solid #f0f0f0" }}>
                    <span style={{ fontSize: 11, fontFamily: "JetBrains Mono, monospace" }}>D{p.treatment_day}</span>
                  </td>

                  {/* upgrade 6: RiskBar uses #E5E7EB track */}
                  <td style={{ padding: "9px 14px", borderBottom: "1px solid #f0f0f0" }}>
                    <RiskBar score={p.risk_score_t14} level={p.risk_level} />
                  </td>

                  {/* upgrade 3: semantic trend colors */}
                  <td style={{ padding: "9px 14px", borderBottom: "1px solid #f0f0f0" }}>
                    <TrendArrow delta={p.score_delta} />
                  </td>

                  {/* upgrade 1: normalized key driver pills */}
                  <td style={{ padding: "9px 14px", borderBottom: "1px solid #f0f0f0", maxWidth: 240 }}>
                    <KeyDriverPills value={p.top_risk_factor} />
                  </td>

                  <td style={{ padding: "9px 14px", borderBottom: "1px solid #f0f0f0", fontSize: 11, color: "#5a5a5a", whiteSpace: "nowrap" }}>
                    {p.race} / {p.sex}
                  </td>

                  {/* upgrade 4: softer alert badge */}
                  <td style={{ padding: "9px 14px", borderBottom: "1px solid #f0f0f0" }}>
                    <AlertBadge count={p.open_alerts} />
                  </td>

                  {/* upgrade 5: last contact with Never warning */}
                  <td style={{ padding: "9px 14px", borderBottom: "1px solid #f0f0f0" }}>
                    <LastContact value={p.last_contact} riskLevel={p.risk_level} />
                  </td>

                  {/* upgrade 2: "View >" column removed */}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}