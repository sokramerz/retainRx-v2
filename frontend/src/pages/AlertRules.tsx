import { useState } from "react";

interface Rule {
  id: number;
  name: string;
  description: string;
  triggers: string[];
  priority: string;
  priority_color: string;
  active: boolean;
  fires_last_7d: number;
}

const DEFAULT_RULES: Rule[] = [
  {
    id:1, active:true, fires_last_7d:6,
    priority:"Critical", priority_color:"#8B1A1A",
    name:"Critical Risk Score Threshold",
    description:"Trigger immediate alert when T14 model score exceeds 0.75. Assigned to prescribing physician and care coordinator. Patient must be contacted within 24 hours.",
    triggers:["T14 score > 0.75","Alert: Critical","Assigned: Physician + Coordinator"],
  },
  {
    id:2, active:true, fires_last_7d:4,
    priority:"Critical", priority_color:"#8B1A1A",
    name:"Acute Event — High Fragility Subgroup",
    description:"When an acute event (ED visit, hospitalization) is detected for a patient in a high-fragility subgroup (Black/AA, AIAN), escalate immediately. Research data: −8.8% to −33.5% retention impact for these groups under acute events.",
    triggers:["Acute event flagged","Race: Black/AA OR AIAN","Alert: Critical","Subgroup fragility context shown"],
  },
  {
    id:3, active:true, fires_last_7d:3,
    priority:"Critical", priority_color:"#8B1A1A",
    name:"Depression + Missed Visit Interaction",
    description:"Research SHAP analysis shows missed visits cause 3× greater dropout risk when depression is present. Alert when a patient with depression diagnosis misses any appointment — escalate directly to critical, not high.",
    triggers:["Diagnosis: Depression (F32/F33)","+ Missed appointment (7-day lookback)","Alert: Critical — not High","BH referral recommended in context"],
  },
  {
    id:4, active:true, fires_last_7d:7,
    priority:"High", priority_color:"#7A4A00",
    name:"Missed Appointment",
    description:"Alert when a scheduled appointment is not attended. Escalate to critical if patient is already high-risk or if this is a second missed appointment within 14 days.",
    triggers:["No-show recorded in EHR","Alert: High (standard)","Escalate to Critical: 2nd miss OR high risk","Outreach target: 24h"],
  },
  {
    id:5, active:true, fires_last_7d:3,
    priority:"High", priority_color:"#7A4A00",
    name:"Pharmacy Refill Not Collected",
    description:"Alert when a buprenorphine refill has not been collected within 48 hours of due date. Strong predictor of imminent dropout — refill adherence is a key behavioral engagement signal.",
    triggers:["Refill overdue > 48h","Alert: High","Pharmacy dispensing data required"],
  },
  {
    id:6, active:true, fires_last_7d:5,
    priority:"High", priority_color:"#7A4A00",
    name:"Risk Score Significant Increase",
    description:"Alert when a patient's risk score increases by more than 0.10 between assessments, indicating a worsening trajectory even if still below the high-risk threshold.",
    triggers:["Score delta > +0.10","Alert: High","Trajectory flag shown in patient profile"],
  },
  {
    id:7, active:true, fires_last_7d:11,
    priority:"Medium", priority_color:"#5a5a5a",
    name:"T14 Landmark Assessment Due",
    description:"Remind care team when a patient reaches Day 14 and T14 model re-assessment is pending. T14 model achieves AUC 0.922 vs 0.875 at T0 — this update is clinically significant and should not be delayed.",
    triggers:["Patient treatment_day = 14","T14 score not yet computed","Alert: Informational","Model runs automatically on next data import"],
  },
  {
    id:8, active:true, fires_last_7d:1,
    priority:"Low", priority_color:"#1A5FA8",
    name:"Weekly Cohort Summary",
    description:"Automated weekly summary of cohort retention rate, alert volume by type, new high-risk patients, and response rate metrics. Delivered to all active users every Monday at 08:00.",
    triggers:["Schedule: Every Monday 08:00","Alert: Summary","All users"],
  },
];

const PRIORITY_COLORS: Record<string, { bg: string; border: string; text: string }> = {
  Critical: { bg:"#fdf0f0", border:"#f5c0c0", text:"#8B1A1A" },
  High:     { bg:"#fdf6ec", border:"#f5d9a0", text:"#7A4A00" },
  Medium:   { bg:"#f5f5f5", border:"#d4d4d4", text:"#5a5a5a" },
  Low:      { bg:"#EBF3FB", border:"#B8D4F0", text:"#1A5FA8" },
};

export default function AlertRules() {
  const [rules, setRules] = useState<Rule[]>(DEFAULT_RULES);
  const [expanded, setExpanded] = useState<number | null>(null);

  function toggle(id: number) {
    setRules(prev => prev.map(r => r.id === id ? { ...r, active: !r.active } : r));
  }

  const activeCount   = rules.filter(r => r.active).length;
  const totalFires    = rules.reduce((s,r) => s + (r.active ? r.fires_last_7d : 0), 0);

  return (
    <div>
      {/* Header stats */}
      <div style={{ display:"grid", gridTemplateColumns:"repeat(4,1fr)", gap:12, marginBottom:20 }}>
        {[
          { label:"Active Rules",      val:activeCount,    color:"#1A5C2E" },
          { label:"Inactive Rules",    val:rules.length-activeCount, color:"#909090" },
          { label:"Alerts Fired (7d)", val:totalFires,     color:"#1A5FA8" },
          { label:"Total Rules",       val:rules.length,   color:"#0d0d0d" },
        ].map(c => (
          <div key={c.label} style={{ background:"#fff", border:"1px solid #d4d4d4", borderRadius:6, padding:"12px 16px" }}>
            <div style={{ fontSize:10, fontWeight:600, letterSpacing:".06em", textTransform:"uppercase", color:"#909090", marginBottom:4 }}>{c.label}</div>
            <div style={{ fontSize:26, fontWeight:600, fontFamily:"JetBrains Mono, monospace", color:c.color, lineHeight:1 }}>{c.val}</div>
          </div>
        ))}
      </div>

      {/* Rules header */}
      <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", marginBottom:14 }}>
        <div style={{ fontSize:11, fontWeight:600, letterSpacing:".08em", textTransform:"uppercase", color:"#5a5a5a" }}>Alert Rules Configuration</div>
        <button style={{ padding:"5px 12px", border:"1px solid #1A5FA8", borderRadius:4, background:"#1A5FA8", fontSize:12, cursor:"pointer", color:"#fff", fontWeight:500 }}>
          + New Rule
        </button>
      </div>

      {/* Rules list */}
      <div style={{ display:"flex", flexDirection:"column", gap:10 }}>
        {rules.map(rule => {
          const pStyle = PRIORITY_COLORS[rule.priority] || PRIORITY_COLORS.Low;
          const isExpanded = expanded === rule.id;
          return (
            <div key={rule.id} style={{
              background:"#fff", border:"1px solid #d4d4d4", borderRadius:6,
              borderLeft:`3px solid ${rule.priority_color}`,
              opacity: rule.active ? 1 : 0.55,
              transition:"all .15s",
            }}>
              <div style={{ display:"grid", gridTemplateColumns:"1fr auto", alignItems:"center", gap:16, padding:"14px 18px", cursor:"pointer" }}
                onClick={() => setExpanded(isExpanded ? null : rule.id)}>

                <div>
                  <div style={{ display:"flex", alignItems:"center", gap:10, marginBottom:4 }}>
                    <div style={{ fontSize:13, fontWeight:600, color: rule.active ? "#0d0d0d" : "#909090" }}>{rule.name}</div>
                    <span style={{ fontSize:10, padding:"1px 7px", borderRadius:3, fontWeight:600,
                      background:pStyle.bg, color:pStyle.text, border:`1px solid ${pStyle.border}` }}>
                      {rule.priority}
                    </span>
                    {!rule.active && <span style={{ fontSize:10, color:"#909090", fontStyle:"italic" }}>Disabled</span>}
                  </div>
                  <div style={{ fontSize:11, color:"#5a5a5a", lineHeight:1.5 }}>
                    {rule.description.slice(0, isExpanded ? 9999 : 120)}{!isExpanded && rule.description.length > 120 ? "…" : ""}
                  </div>

                  {isExpanded && (
                    <div style={{ marginTop:12 }}>
                      <div style={{ fontSize:10, fontWeight:600, letterSpacing:".08em", textTransform:"uppercase", color:"#909090", marginBottom:6 }}>Trigger Conditions</div>
                      <div style={{ display:"flex", gap:6, flexWrap:"wrap" }}>
                        {rule.triggers.map(t => (
                          <span key={t} style={{ fontSize:10, padding:"2px 8px", borderRadius:3,
                            background:"#EBF3FB", color:"#1A5FA8", border:"1px solid #B8D4F0",
                            fontFamily:"JetBrains Mono, monospace" }}>{t}</span>
                        ))}
                      </div>
                      <div style={{ marginTop:10, fontSize:11, color:"#5a5a5a" }}>
                        Fired <strong style={{ color:"#0d0d0d" }}>{rule.fires_last_7d}</strong> times in the last 7 days.
                      </div>
                    </div>
                  )}
                </div>

                <div style={{ display:"flex", alignItems:"center", gap:16 }}>
                  {/* Fires badge */}
                  <div style={{ textAlign:"center" }}>
                    <div style={{ fontSize:16, fontWeight:600, fontFamily:"JetBrains Mono, monospace", color: rule.fires_last_7d > 5 ? rule.priority_color : "#909090" }}>{rule.fires_last_7d}</div>
                    <div style={{ fontSize:9, color:"#909090", whiteSpace:"nowrap" }}>fires / 7d</div>
                  </div>

                  {/* Toggle */}
                  <div style={{ display:"flex", flexDirection:"column", alignItems:"center", gap:2 }}>
                    <button
                      onClick={e => { e.stopPropagation(); toggle(rule.id); }}
                      style={{
                        position:"relative", width:36, height:20, borderRadius:10, border:"none",
                        background: rule.active ? "#1A5FA8" : "#d4d4d4",
                        cursor:"pointer", transition:"background .2s", flexShrink:0,
                      }}>
                      <span style={{
                        position:"absolute", top:3, left: rule.active ? 18 : 3,
                        width:14, height:14, borderRadius:"50%", background:"#fff",
                        transition:"left .2s",
                      }} />
                    </button>
                    <span style={{ fontSize:9, color:"#909090" }}>{rule.active ? "On" : "Off"}</span>
                  </div>

                  {/* Expand chevron */}
                  <span style={{ fontSize:12, color:"#909090", transform: isExpanded ? "rotate(180deg)":"rotate(0)", transition:"transform .2s", userSelect:"none" }}>▾</span>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Footer note */}
      <div style={{ marginTop:20, padding:"12px 16px", background:"#f7f7f7", border:"1px solid #ebebeb", borderRadius:4, fontSize:11, color:"#5a5a5a", lineHeight:1.7 }}>
        <strong>Note:</strong> Rules are evaluated after each EHR data import and model scoring run. Changes take effect immediately for the next import cycle.
        Alert deduplication is active — the same rule will not re-fire for a patient if an open alert of that type already exists.
        All rule changes are logged in the audit trail.
      </div>
    </div>
  );
}
