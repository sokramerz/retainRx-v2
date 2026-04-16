import { useEffect, useRef } from "react";
import * as d3 from "d3";
import { PATIENTS, RISK_COLOR, RISK_BG, RISK_BORDER, type Patient } from "../lib/mockData";

const CARD: React.CSSProperties = {
  background:"#fff", border:"1px solid #d4d4d4", borderRadius:6, padding:"18px 20px", marginBottom:12,
};
const CARD_TITLE: React.CSSProperties = {
  fontSize:10, fontWeight:600, letterSpacing:".1em", textTransform:"uppercase",
  color:"#909090", marginBottom:12, paddingBottom:10, borderBottom:"1px solid #ebebeb",
};
const FIELD_LABEL: React.CSSProperties = {
  fontSize:10, fontWeight:600, letterSpacing:".08em", textTransform:"uppercase", color:"#909090", marginBottom:2,
};
const FIELD_VAL: React.CSSProperties = { fontSize:12, color:"#2e2e2e" };

function Tag({ children, color="blue" }: { children: React.ReactNode; color?: "red"|"amber"|"blue"|"green"|"gray" }) {
  const map = {
    red:   { bg:"#fdf0f0", text:"#8B1A1A", border:"#f5c0c0" },
    amber: { bg:"#fdf6ec", text:"#7A4A00", border:"#f5d9a0" },
    blue:  { bg:"#EBF3FB", text:"#1A5FA8", border:"#B8D4F0" },
    green: { bg:"#edf7f0", text:"#1A5C2E", border:"#a8d8b8" },
    gray:  { bg:"#f5f5f5", text:"#5a5a5a", border:"#d4d4d4" },
  }[color];
  return (
    <span style={{ fontSize:10, fontWeight:500, padding:"2px 8px", borderRadius:3,
      background:map.bg, color:map.text, border:`1px solid ${map.border}` }}>
      {children}
    </span>
  );
}

function RiskChart({ history }: { history: Patient["score_history"] }) {
  const ref = useRef<SVGSVGElement>(null);
  useEffect(() => {
    if (!ref.current || !history.length) return;
    const svg = d3.select(ref.current);
    svg.selectAll("*").remove();
    const W = 520, H = 130;
    const m = { top:16, right:24, bottom:28, left:36 };
    const iW = W-m.left-m.right, iH = H-m.top-m.bottom;
    const g = svg.append("g").attr("transform",`translate(${m.left},${m.top})`);

    const days   = history.map(h => h.day);
    const scores = history.map(h => h.score);
    const xSc = d3.scaleLinear().domain([0, Math.max(...days)]).range([0, iW]);
    const ySc = d3.scaleLinear().domain([0, 1]).range([iH, 0]);
    const thresh = 0.55;

    // BG
    g.append("rect").attr("x",0).attr("y",0).attr("width",iW).attr("height",iH).attr("fill","#fafafa");

    // Threshold zone
    g.append("rect").attr("x",0).attr("y",ySc(thresh)).attr("width",iW).attr("height",iH-ySc(thresh))
      .attr("fill","#fdf0f0").attr("opacity",0.5);

    // Grid lines
    [0.25,0.5,0.55,0.75,1.0].forEach(v => {
      g.append("line").attr("x1",0).attr("y1",ySc(v)).attr("x2",iW).attr("y2",ySc(v))
        .attr("stroke", v===0.55?"#ddd":"#ebebeb").attr("stroke-width",v===0.55?1:0.5)
        .attr("stroke-dasharray", v===0.55?"4,3":"none");
      g.append("text").attr("x",-4).attr("y",ySc(v)+3).attr("text-anchor","end")
        .attr("fill","#909090").attr("font-size",9).attr("font-family","JetBrains Mono, monospace")
        .text(v.toFixed(2));
    });

    // X axis ticks
    days.forEach(d => {
      g.append("text").attr("x",xSc(d)).attr("y",iH+16).attr("text-anchor","middle")
        .attr("fill","#909090").attr("font-size",9).attr("font-family","JetBrains Mono, monospace")
        .text(`D${d}`);
    });

    // Line
    const line = d3.line<{day:number;score:number}>()
      .x(d => xSc(d.day)).y(d => ySc(d.score)).curve(d3.curveMonotoneX);
    g.append("path").datum(history).attr("fill","none").attr("stroke","#8B1A1A")
      .attr("stroke-width",2).attr("d",line);

    // Dots
    history.forEach(h => {
      g.append("circle").attr("cx",xSc(h.day)).attr("cy",ySc(h.score))
        .attr("r", h.day === Math.max(...days) ? 5 : 3)
        .attr("fill", h.score > 0.55 ? "#8B1A1A" : "#1A5FA8");
    });

    // Threshold label
    g.append("text").attr("x",iW+3).attr("y",ySc(thresh)+3).attr("fill","#909090")
      .attr("font-size",8).attr("font-family","JetBrains Mono, monospace").text("0.55 ─ high risk");
  }, [history]);

  return <svg ref={ref} viewBox="0 0 560 130" width="100%" style={{ display:"block" }} />;
}

interface Props { patientId: number; onBack: () => void; }

export default function PatientProfile({ patientId, onBack }: Props) {
  const p = PATIENTS.find(pt => pt.id === patientId);
  if (!p) return <div style={{ padding:24, color:"#909090" }}>Patient not found.</div>;

  const sevColor = { critical:"#8B1A1A", warning:"#7A4A00", info:"#1A5FA8", neutral:"#909090" };
  const sevBg    = { critical:"#8B1A1A", warning:"#E07B00", info:"#1A5FA8", neutral:"#d4d4d4" };

  return (
    <div>
      {/* Back + actions */}
      <div style={{ display:"flex", alignItems:"center", gap:10, marginBottom:16 }}>
        <button onClick={onBack} style={{ padding:"4px 10px", border:"1px solid #d4d4d4", borderRadius:4, background:"#fff", fontSize:12, cursor:"pointer", color:"#555" }}>← Back</button>
        <span style={{ fontSize:11, color:"#909090" }}>Patient Profile</span>
        <div style={{ marginLeft:"auto", display:"flex", gap:8 }}>
          <button style={{ padding:"4px 10px", border:"1px solid #d4d4d4", borderRadius:4, background:"#fff", fontSize:12, cursor:"pointer", color:"#555" }}>📋 Add Note</button>
          <button style={{ padding:"4px 10px", border:"1px solid #1A5FA8", borderRadius:4, background:"#1A5FA8", fontSize:12, cursor:"pointer", color:"#fff", fontWeight:500 }}>📞 Log Outreach</button>
        </div>
      </div>

      <div style={{ display:"grid", gridTemplateColumns:"290px 1fr", gap:16 }}>

        {/* ── Left column ── */}
        <div>
          {/* Identity */}
          <div style={CARD}>
            <div style={{ display:"flex", gap:14, alignItems:"flex-start", marginBottom:16 }}>
              <div style={{ width:44, height:44, borderRadius:"50%", background:"#EBF3FB", border:"1px solid #B8D4F0", flexShrink:0, display:"flex", alignItems:"center", justifyContent:"center", fontSize:14, fontWeight:600, color:"#1A5FA8" }}>{p.initials}</div>
              <div>
                <div style={{ fontSize:16, fontWeight:600, color:"#0d0d0d", marginBottom:2 }}>{p.first} {p.last}</div>
                <div style={{ fontSize:11, color:"#909090", lineHeight:1.7 }}>
                  MRN: {p.mrn} &nbsp;·&nbsp; DOB: {p.dob}<br/>
                  {p.site} &nbsp;·&nbsp; <strong>Day {p.treatment_day}</strong><br/>
                  Initiated: {p.initiation_date}
                </div>
              </div>
            </div>
            <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:"8px 16px" }}>
              {[
                ["Race", p.race], ["Sex", p.sex],
                ["Insurance", p.has_insurance ? p.insurance_type : "Uninsured"],
                ["Site", p.site.replace("UF Health ","")],
                ["Deprivation Idx", p.deprivation_index.toFixed(2)],
                ["Poverty Rate", (p.fraction_poverty*100).toFixed(1)+"%"],
              ].map(([l,v]) => (
                <div key={l}>
                  <div style={FIELD_LABEL}>{l}</div>
                  <div style={{ ...FIELD_VAL, color: l==="Insurance" && !p.has_insurance ? "#8B1A1A" : "#2e2e2e" }}>{v}</div>
                </div>
              ))}
            </div>
          </div>

          {/* Clinical flags */}
          <div style={CARD}>
            <div style={CARD_TITLE}>Clinical Flags</div>
            <div style={{ display:"flex", flexWrap:"wrap", gap:6 }}>
              {p.has_depression  && <Tag color="red">Depression</Tag>}
              {p.has_alcohol_use && <Tag color="red">Alcohol Use Disorder</Tag>}
              {p.has_anxiety     && <Tag color="amber">Anxiety</Tag>}
              {p.has_bipolar     && <Tag color="amber">Bipolar</Tag>}
              {p.has_recent_acute&& <Tag color="red">Recent Acute Event</Tag>}
              {p.sdoh_homeless   && <Tag color="red">Homeless (SDOH)</Tag>}
              {p.sdoh_unemployed && <Tag color="amber">Unemployed (SDOH)</Tag>}
              {!p.has_insurance  && <Tag color="red">Uninsured</Tag>}
              {!p.has_depression && !p.has_alcohol_use && !p.has_anxiety && !p.has_bipolar && !p.has_recent_acute && !p.sdoh_homeless && !p.sdoh_unemployed && p.has_insurance &&
                <Tag color="green">No major clinical flags</Tag>}
            </div>
          </div>

          {/* Risk scores */}
          <div style={CARD}>
            <div style={CARD_TITLE}>Risk Scores</div>
            <div style={{ display:"flex", gap:10, marginBottom:14, paddingBottom:14, borderBottom:"1px solid #ebebeb" }}>
              {[
                { label:"T0 Score", val:p.risk_score_t0, sub:"At initiation" },
                { label:"T14 Score", val:p.risk_score_t14, sub:"Day 14 update" },
              ].map(s => (
                <div key={s.label} style={{ flex:1, textAlign:"center", padding:10, borderRadius:4, border:`1px solid ${RISK_BORDER[p.risk_level]}`, background:RISK_BG[p.risk_level] }}>
                  <div style={{ fontSize:9, fontWeight:600, letterSpacing:".1em", textTransform:"uppercase", color:RISK_COLOR[p.risk_level], marginBottom:4 }}>{s.label}</div>
                  <div style={{ fontSize:28, fontWeight:600, fontFamily:"JetBrains Mono, monospace", color:RISK_COLOR[p.risk_level], lineHeight:1 }}>{s.val.toFixed(2)}</div>
                  <div style={{ fontSize:9, color:RISK_COLOR[p.risk_level], marginTop:3 }}>{s.sub}</div>
                </div>
              ))}
            </div>

            {/* Delta */}
            {p.score_delta !== 0 && (
              <div style={{ fontSize:11, color:"#5a5a5a", marginBottom:12 }}>
                Risk <strong style={{ color: p.score_delta > 0 ? "#8B1A1A" : "#1A5C2E" }}>
                  {p.score_delta > 0 ? `+${p.score_delta.toFixed(2)} increased` : `${p.score_delta.toFixed(2)} decreased`}
                </strong> from T0 to T14.
              </div>
            )}

            {/* SHAP */}
            <div style={CARD_TITLE}>Top Contributing Factors</div>
            {p.shap_values.map((sv, i) => (
              <div key={i} style={{ display:"flex", alignItems:"center", gap:8, padding:"5px 0", borderBottom:"1px solid #f0f0f0" }}>
                <div style={{ width:14, fontSize:13, color: sv.direction==="increases_risk" ? "#8B1A1A" : "#1A5C2E", textAlign:"center", flexShrink:0 }}>
                  {sv.direction==="increases_risk" ? "↑" : "↓"}
                </div>
                <div style={{ flex:1, fontSize:11, color:"#2e2e2e" }}>{sv.label}</div>
                <div style={{ width:80, height:6, background:"#ebebeb", borderRadius:2, overflow:"hidden", flexShrink:0 }}>
                  <div style={{ height:"100%", width:`${Math.min(Math.abs(sv.shap_value)/0.45*100,100)}%`, borderRadius:2, background: sv.direction==="increases_risk" ? "#8B1A1A" : "#1A5C2E" }} />
                </div>
                <div style={{ fontSize:10, fontFamily:"JetBrains Mono, monospace", color:"#909090", width:36, textAlign:"right" }}>
                  {sv.shap_value > 0 ? "+" : ""}{sv.shap_value.toFixed(2)}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* ── Right column ── */}
        <div>
          {/* Risk trajectory chart */}
          <div style={CARD}>
            <div style={CARD_TITLE}>Risk Trajectory (T0 → Day {p.treatment_day})</div>
            <RiskChart history={p.score_history} />
            <div style={{ fontSize:10, color:"#909090", fontFamily:"JetBrains Mono, monospace", textAlign:"center", marginTop:8 }}>
              Dashed = 0.55 high-risk threshold · Red dots = above threshold · Blue dots = below
            </div>
          </div>

          {/* Timeline */}
          <div style={CARD}>
            <div style={CARD_TITLE}>Clinical Timeline</div>
            <div style={{ position:"relative", paddingLeft:20 }}>
              <div style={{ position:"absolute", left:6, top:6, bottom:0, width:1, background:"#ebebeb" }} />
              {p.events.map((ev, i) => (
                <div key={i} style={{ position:"relative", marginBottom:16, paddingLeft:16 }}>
                  <div style={{ position:"absolute", left:-14, top:3, width:8, height:8, borderRadius:"50%", background:sevBg[ev.severity] }} />
                  <div style={{ fontSize:12, fontWeight:500, color:"#0d0d0d", marginBottom:2 }}>{ev.title}</div>
                  <div style={{ fontSize:10, fontFamily:"JetBrains Mono, monospace", color:"#909090", marginBottom:4 }}>{ev.date}</div>
                  <div style={{ fontSize:11, color:"#5a5a5a", lineHeight:1.5 }}>{ev.body}</div>
                </div>
              ))}
            </div>
          </div>

          {/* Recommended interventions */}
          <div style={CARD}>
            <div style={CARD_TITLE}>Recommended Interventions — Risk Score {p.risk_score_t14.toFixed(2)}</div>
            <div style={{ display:"grid", gridTemplateColumns:"repeat(3,1fr)", gap:12 }}>
              {p.risk_level === "critical" || p.risk_level === "high" ? (
                <>
                  <div style={{ border:"1px solid #f5c0c0", borderRadius:4, padding:12, background:"#fdf0f0" }}>
                    <div style={{ fontSize:9, fontWeight:600, letterSpacing:".08em", textTransform:"uppercase", color:"#8B1A1A", marginBottom:6 }}>Priority 1 — Today</div>
                    <div style={{ fontSize:12, fontWeight:500, color:"#0d0d0d", marginBottom:6 }}>Direct Phone Outreach</div>
                    <div style={{ fontSize:11, color:"#5a5a5a", lineHeight:1.5 }}>Call patient within 24 hours. Confirm appointment status. Assess barriers to attendance.</div>
                  </div>
                  <div style={{ border:"1px solid #f5d9a0", borderRadius:4, padding:12, background:"#fdf6ec" }}>
                    <div style={{ fontSize:9, fontWeight:600, letterSpacing:".08em", textTransform:"uppercase", color:"#7A4A00", marginBottom:6 }}>Priority 2 — This Week</div>
                    <div style={{ fontSize:12, fontWeight:500, color:"#0d0d0d", marginBottom:6 }}>Transportation Referral</div>
                    <div style={{ fontSize:11, color:"#5a5a5a", lineHeight:1.5 }}>{!p.has_insurance ? "Uninsured patient" : "High deprivation"} — connect to Medicaid transport or rideshare program.</div>
                  </div>
                  {p.has_depression ? (
                    <div style={{ border:"1px solid #B8D4F0", borderRadius:4, padding:12, background:"#EBF3FB" }}>
                      <div style={{ fontSize:9, fontWeight:600, letterSpacing:".08em", textTransform:"uppercase", color:"#1A5FA8", marginBottom:6 }}>Priority 3 — This Week</div>
                      <div style={{ fontSize:12, fontWeight:500, color:"#0d0d0d", marginBottom:6 }}>Behavioral Health Referral</div>
                      <div style={{ fontSize:11, color:"#5a5a5a", lineHeight:1.5 }}>Depression present. Model shows 3× greater dropout risk when depression + missed visits interact. Expedite BH referral.</div>
                    </div>
                  ) : (
                    <div style={{ border:"1px solid #B8D4F0", borderRadius:4, padding:12, background:"#EBF3FB" }}>
                      <div style={{ fontSize:9, fontWeight:600, letterSpacing:".08em", textTransform:"uppercase", color:"#1A5FA8", marginBottom:6 }}>Priority 3 — This Week</div>
                      <div style={{ fontSize:12, fontWeight:500, color:"#0d0d0d", marginBottom:6 }}>Telehealth Appointment</div>
                      <div style={{ fontSize:11, color:"#5a5a5a", lineHeight:1.5 }}>Offer telehealth visit to reduce attendance barrier. Schedule within 5 days.</div>
                    </div>
                  )}
                </>
              ) : (
                <div style={{ gridColumn:"1 / -1", padding:16, background:"#edf7f0", borderRadius:4, border:"1px solid #a8d8b8" }}>
                  <div style={{ fontSize:12, fontWeight:500, color:"#1A5C2E" }}>✓ Standard Care Protocol</div>
                  <div style={{ fontSize:11, color:"#5a5a5a", marginTop:4 }}>Patient is at {p.risk_level} risk. Continue standard 30-day follow-up schedule. No immediate intervention required.</div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
