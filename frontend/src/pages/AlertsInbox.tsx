import { useState } from "react";
import { ALERTS, RISK_COLOR, RISK_BG, RISK_BORDER, type Alert, type RiskLevel } from "../lib/mockData";

function PriorityTag({ priority }: { priority: RiskLevel }) {
  return (
    <span style={{ fontSize:10, padding:"1px 7px", borderRadius:3, fontWeight:600,
      background:RISK_BG[priority], color:RISK_COLOR[priority], border:`1px solid ${RISK_BORDER[priority]}` }}>
      {priority.charAt(0).toUpperCase()+priority.slice(1)}
    </span>
  );
}

interface Props { onSelectPatient?: (id: number) => void; }

export default function AlertsInbox({ onSelectPatient }: Props) {
  const [alerts, setAlerts]     = useState<Alert[]>(ALERTS);
  const [filter, setFilter]     = useState<"all"|"open"|"critical"|"model">("all");
  const [selected, setSelected] = useState<number | null>(null);

  const visible = alerts.filter(a => {
    if (filter === "open")     return a.status === "open";
    if (filter === "critical") return a.priority === "critical";
    if (filter === "model")    return a.alert_type === "model_update" || a.alert_type === "weekly_summary";
    return true;
  });

  function markRead(id: number) {
    setAlerts(prev => prev.map(a =>
      a.id === id ? { ...a, status:"actioned" as const, actioned_at: "Just now" } : a
    ));
  }

  function markAllRead() {
    setAlerts(prev => prev.map(a =>
      a.status === "open" ? { ...a, status:"actioned" as const, actioned_at:"Just now" } : a
    ));
  }

  const openCount = alerts.filter(a => a.status === "open").length;
  const sel = selected !== null ? alerts.find(a => a.id === selected) : null;

  const summaryStats = [
    ["Critical alerts",       alerts.filter(a=>a.priority==="critical").length,  "#8B1A1A"],
    ["High risk escalations", alerts.filter(a=>a.priority==="high").length,       "#7A4A00"],
    ["Acute events flagged",  alerts.filter(a=>a.alert_type==="acute_event").length, "#8B1A1A"],
    ["Missed appointments",   alerts.filter(a=>a.alert_type==="missed_appointment").length, "#7A4A00"],
    ["Refills missed",        alerts.filter(a=>a.alert_type==="refill_missed").length, "#7A4A00"],
    ["Model updates",         alerts.filter(a=>a.alert_type==="model_update").length,  "#1A5FA8"],
  ];

  return (
    <div style={{ display:"grid", gridTemplateColumns:"1fr 290px", gap:16 }}>

      {/* ── Inbox ── */}
      <div>
        <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", marginBottom:12 }}>
          <div style={{ fontSize:11, fontWeight:600, letterSpacing:".08em", textTransform:"uppercase", color:"#5a5a5a" }}>
            Notification Inbox
            {openCount > 0 && <span style={{ marginLeft:8, background:"#8B1A1A", color:"#fff", fontSize:10, padding:"1px 5px", borderRadius:10, fontFamily:"JetBrains Mono, monospace" }}>{openCount}</span>}
          </div>
          <div style={{ display:"flex", gap:8, alignItems:"center" }}>
            <select value={filter} onChange={e => setFilter(e.target.value as any)}
              style={{ padding:"4px 8px", border:"1px solid #d4d4d4", borderRadius:4, fontSize:11, background:"#fff", cursor:"pointer" }}>
              <option value="all">All alerts</option>
              <option value="open">Unread</option>
              <option value="critical">Critical only</option>
              <option value="model">Model updates</option>
            </select>
            <button onClick={markAllRead}
              style={{ padding:"4px 10px", border:"1px solid #d4d4d4", borderRadius:4, background:"#fff", fontSize:11, cursor:"pointer", color:"#555" }}>
              Mark all read
            </button>
          </div>
        </div>

        <div style={{ background:"#fff", border:"1px solid #d4d4d4", borderRadius:6, overflow:"hidden" }}>
          {visible.length === 0 && (
            <div style={{ padding:"32px 24px", textAlign:"center", color:"#909090", fontSize:12 }}>
              No alerts matching this filter.
            </div>
          )}
          {visible.map(a => (
            <div key={a.id}
              style={{
                display:"flex", gap:14, alignItems:"flex-start",
                padding:"12px 18px", borderBottom:"1px solid #f0f0f0",
                cursor:"pointer",
                background: selected===a.id ? "#f0f7ff" : a.status==="open" ? "#EBF3FB" : "#fff",
                transition:"background .1s",
              }}
              onClick={() => setSelected(selected===a.id ? null : a.id)}
              onMouseEnter={e => { if(selected!==a.id) (e.currentTarget as HTMLDivElement).style.background="#f7f7f7"; }}
              onMouseLeave={e => { (e.currentTarget as HTMLDivElement).style.background = selected===a.id ? "#f0f7ff" : a.status==="open" ? "#EBF3FB" : "#fff"; }}
            >
              <div style={{ width:7, height:7, borderRadius:"50%", flexShrink:0, marginTop:4, background: a.status==="open" ? "#1A5FA8" : "transparent", border: a.status!=="open" ? "1px solid #d4d4d4" : "none" }} />

              <div style={{ flex:1, minWidth:0 }}>
                <div style={{ fontSize:12, fontWeight: a.status==="open" ? 600 : 500, color:"#0d0d0d", marginBottom:3 }}>{a.title}</div>
                <div style={{ fontSize:11, color:"#5a5a5a", lineHeight:1.5, marginBottom:5 }}>{a.detail}</div>
                <div style={{ display:"flex", gap:5, flexWrap:"wrap", alignItems:"center" }}>
                  <PriorityTag priority={a.priority} />
                  {a.tags.map(t => (
                    <span key={t} style={{ fontSize:10, padding:"1px 7px", borderRadius:3, background:"#f5f5f5", color:"#5a5a5a", border:"1px solid #d4d4d4" }}>{t}</span>
                  ))}
                  {a.status==="open" && a.patient_id > 0 && onSelectPatient && (
                    <button style={{ marginLeft:"auto", background:"none", border:"none", fontSize:11, color:"#1A5FA8", fontWeight:500, cursor:"pointer" }}
                      onClick={e=>{e.stopPropagation();onSelectPatient(a.patient_id);}}>
                      View patient ›
                    </button>
                  )}
                  {a.status==="open" && (
                    <button style={{ background:"none", border:"1px solid #d4d4d4", borderRadius:3, fontSize:10, padding:"1px 8px", cursor:"pointer", color:"#555" }}
                      onClick={e=>{e.stopPropagation();markRead(a.id);}}>
                      Mark read
                    </button>
                  )}
                </div>
              </div>

              <div style={{ fontSize:10, fontFamily:"JetBrains Mono, monospace", color:"#909090", whiteSpace:"nowrap", flexShrink:0 }}>{a.triggered_at}</div>
            </div>
          ))}
        </div>
      </div>

      {/* ── Right panel ── */}
      <div style={{ display:"flex", flexDirection:"column", gap:12 }}>

        {/* Summary */}
        <div style={{ background:"#fff", border:"1px solid #d4d4d4", borderRadius:6, padding:"16px 18px" }}>
          <div style={{ fontSize:10, fontWeight:600, letterSpacing:".1em", textTransform:"uppercase", color:"#909090", marginBottom:14, paddingBottom:10, borderBottom:"1px solid #ebebeb" }}>
            Alert Summary — Last 7 Days
          </div>
          {summaryStats.map(([lbl, val, color]) => (
            <div key={lbl as string} style={{ display:"flex", justifyContent:"space-between", alignItems:"center", padding:"5px 0", borderBottom:"1px solid #f5f5f5" }}>
              <span style={{ fontSize:12, color:"#5a5a5a" }}>{lbl}</span>
              <span style={{ fontFamily:"JetBrains Mono, monospace", fontSize:14, fontWeight:600, color: color as string }}>{val}</span>
            </div>
          ))}
        </div>

        {/* Response rate */}
        <div style={{ background:"#fff", border:"1px solid #d4d4d4", borderRadius:6, padding:"16px 18px" }}>
          <div style={{ fontSize:10, fontWeight:600, letterSpacing:".1em", textTransform:"uppercase", color:"#909090", marginBottom:12, paddingBottom:10, borderBottom:"1px solid #ebebeb" }}>
            Response Rate
          </div>
          <div style={{ fontSize:28, fontWeight:600, fontFamily:"JetBrains Mono, monospace", color:"#1A5C2E", marginBottom:4 }}>84%</div>
          <div style={{ fontSize:11, color:"#909090", marginBottom:12 }}>Alerts actioned within 48h</div>
          <div style={{ height:6, borderRadius:3, background:"#ebebeb", overflow:"hidden" }}>
            <div style={{ height:"100%", width:"84%", borderRadius:3, background:"#1A5C2E" }} />
          </div>
          <div style={{ marginTop:12, fontSize:11, color:"#5a5a5a" }}>
            Avg. time to outreach: <strong>6.2h</strong>
          </div>
        </div>

        {/* Alert type breakdown */}
        <div style={{ background:"#fff", border:"1px solid #d4d4d4", borderRadius:6, padding:"16px 18px" }}>
          <div style={{ fontSize:10, fontWeight:600, letterSpacing:".1em", textTransform:"uppercase", color:"#909090", marginBottom:12, paddingBottom:10, borderBottom:"1px solid #ebebeb" }}>
            By Type
          </div>
          {[
            ["Critical Score",     "#8B1A1A", 28],
            ["Acute Event",        "#8B1A1A", 18],
            ["Missed Appointment", "#7A4A00", 22],
            ["Refill Missed",      "#7A4A00", 12],
            ["Score Increase",     "#1A5FA8", 10],
            ["T14 Due",            "#1A5FA8", 10],
          ].map(([lbl, col, pct]) => (
            <div key={lbl as string} style={{ marginBottom:8 }}>
              <div style={{ display:"flex", justifyContent:"space-between", marginBottom:3 }}>
                <span style={{ fontSize:11, color:"#5a5a5a" }}>{lbl}</span>
                <span style={{ fontSize:10, fontFamily:"JetBrains Mono, monospace", color:col as string }}>{pct}%</span>
              </div>
              <div style={{ height:4, borderRadius:2, background:"#ebebeb", overflow:"hidden" }}>
                <div style={{ height:"100%", width:`${pct}%`, borderRadius:2, background:col as string, opacity:0.75 }} />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
