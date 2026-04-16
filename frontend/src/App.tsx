import { useState } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import CommandCenter  from "./pages/CommandCenter";
import PatientPanel   from "./pages/PatientPanel";
import PatientProfile from "./pages/PatientProfile";
import AlertsInbox    from "./pages/AlertsInbox";
import Analytics      from "./pages/Analytics";
import AlertRules     from "./pages/AlertRules";
import { ALERTS }     from "./lib/mockData";

const qc = new QueryClient();

type PageId = "command" | "patients" | "profile" | "notifications" | "analytics" | "rules";

const PAGE_META: Record<PageId, { title: string; sub: string }> = {
  command:       { title:"Command Center",       sub:"Today's Alerts & Risk Queue" },
  patients:      { title:"Patient Panel",         sub:"Active Buprenorphine Cohort" },
  profile:       { title:"Patient Profile",       sub:"Individual Risk & Clinical History" },
  notifications: { title:"Alerts",               sub:"Notification Inbox & History" },
  analytics:     { title:"Population Analytics", sub:"Cohort Outcomes & Disparity Audit" },
  rules:         { title:"Alert Rules",           sub:"Notification Configuration" },
};

const NAV: { id: PageId; label: string; badgeKey?: string }[] = [
  { id:"command",       label:"Command Center",       badgeKey:"critical" },
  { id:"patients",      label:"Patient Panel" },
  { id:"notifications", label:"Alerts",               badgeKey:"open" },
  { id:"analytics",     label:"Population Analytics" },
  { id:"rules",         label:"Alert Rules" },
];

export default function App() {
  const [page,       setPage]       = useState<PageId>("command");
  const [profileId,  setProfileId]  = useState<number | null>(null);
  const [prevPage,   setPrevPage]   = useState<PageId>("patients");

  const openAlerts   = ALERTS.filter(a => a.status === "open").length;
  const criticalAlerts = ALERTS.filter(a => a.priority === "critical" && a.status === "open").length;

  function navBadge(key?: string) {
    if (key === "critical") return criticalAlerts;
    if (key === "open")     return openAlerts;
    return 0;
  }

  function goToProfile(id: number) {
    setPrevPage(page);
    setProfileId(id);
    setPage("profile");
  }

  function goBack() {
    setPage(prevPage);
    setProfileId(null);
  }

  function navigate(id: PageId) {
    if (id !== "profile") setProfileId(null);
    setPage(id);
  }

  return (
    <QueryClientProvider client={qc}>
      <div style={{ display:"flex", height:"100vh", overflow:"hidden", fontFamily:"Inter, sans-serif", fontSize:13 }}>

        {/* ── Nav ── */}
        <nav style={{ width:220, flexShrink:0, background:"#fff", borderRight:"1px solid #d4d4d4", display:"flex", flexDirection:"column" }}>
          {/* Logo */}
          <div style={{ padding:"0 18px", height:52, display:"flex", alignItems:"center", gap:10, borderBottom:"1px solid #d4d4d4" }}>
            <div style={{ width:28, height:28, background:"#1A5FA8", borderRadius:5, display:"flex", alignItems:"center", justifyContent:"center", color:"#fff", fontSize:12, fontWeight:600 }}>Rx</div>
            <div>
              <div style={{ fontSize:14, fontWeight:600, color:"#0d0d0d", letterSpacing:"-.3px" }}>RetainRx</div>
              <div style={{ fontSize:10, color:"#909090", letterSpacing:".04em", textTransform:"uppercase" }}>Clinical Support</div>
            </div>
          </div>

          {/* Nav items */}
          <div style={{ padding:"12px 0", flex:1 }}>
            <div style={{ fontSize:10, fontWeight:600, letterSpacing:".1em", textTransform:"uppercase", color:"#909090", padding:"0 18px 8px" }}>Clinical</div>
            {NAV.map(item => {
              const active = page === item.id || (item.id === "patients" && page === "profile");
              const badge  = navBadge(item.badgeKey);
              return (
                <div key={item.id} onClick={() => navigate(item.id)} style={{
                  display:"flex", alignItems:"center", gap:10,
                  padding:"7px 18px", cursor:"pointer",
                  borderLeft: active ? "2px solid #1A5FA8" : "2px solid transparent",
                  background: active ? "#EBF3FB" : "transparent",
                  color:      active ? "#1A5FA8" : "#5a5a5a",
                  fontWeight: active ? 500 : 400,
                  fontSize:12, transition:"all .1s",
                }}>
                  <span style={{ flex:1 }}>{item.label}</span>
                  {badge > 0 && (
                    <span style={{ background:"#8B1A1A", color:"#fff", fontSize:10, fontWeight:600, padding:"1px 5px", borderRadius:10, fontFamily:"JetBrains Mono, monospace" }}>
                      {badge}
                    </span>
                  )}
                </div>
              );
            })}
          </div>

          {/* User footer */}
          <div style={{ padding:"14px 18px", borderTop:"1px solid #ebebeb" }}>
            <div style={{ display:"flex", alignItems:"center", gap:10 }}>
              <div style={{ width:30, height:30, borderRadius:"50%", background:"#EBF3FB", border:"1px solid #B8D4F0", display:"flex", alignItems:"center", justifyContent:"center", fontSize:11, fontWeight:600, color:"#1A5FA8" }}>SK</div>
              <div>
                <div style={{ fontSize:12, fontWeight:500, color:"#2e2e2e" }}>Dr. S. Kramer</div>
                <div style={{ fontSize:11, color:"#909090" }}>Prescribing Physician</div>
              </div>
            </div>
          </div>
        </nav>

        {/* ── Main ── */}
        <div style={{ flex:1, display:"flex", flexDirection:"column", overflow:"hidden" }}>
          {/* Topbar */}
          <div style={{ height:52, flexShrink:0, background:"#fff", borderBottom:"1px solid #d4d4d4", display:"flex", alignItems:"center", gap:12, padding:"0 24px" }}>
            <span style={{ fontSize:14, fontWeight:600, color:"#0d0d0d" }}>{PAGE_META[page].title}</span>
            <span style={{ color:"#d4d4d4" }}>›</span>
            <span style={{ fontSize:12, color:"#909090" }}>{PAGE_META[page].sub}</span>
            <div style={{ marginLeft:"auto", display:"flex", alignItems:"center", gap:12 }}>
              <span style={{ fontFamily:"JetBrains Mono, monospace", fontSize:11, color:"#909090" }}>
                {new Date().toLocaleDateString("en-US",{weekday:"short",year:"numeric",month:"short",day:"numeric"})}
              </span>
              <button onClick={() => navigate("rules")} style={{ padding:"4px 10px", border:"1px solid #d4d4d4", borderRadius:4, background:"#fff", fontSize:12, cursor:"pointer", color:"#555" }}>
                ⚙ Rules
              </button>
              <button style={{ padding:"4px 10px", border:"1px solid #1A5FA8", borderRadius:4, background:"#1A5FA8", fontSize:12, cursor:"pointer", color:"#fff", fontWeight:500 }}>
                ↑ Import Data
              </button>
            </div>
          </div>

          {/* Page content */}
          <div style={{ flex:1, overflowY:"auto", padding:24, background:"#f7f7f7" }}>
            {page === "command"       && <CommandCenter  onSelectPatient={goToProfile} />}
            {page === "patients"      && <PatientPanel   onSelectPatient={goToProfile} />}
            {page === "profile"       && profileId !== null && <PatientProfile patientId={profileId} onBack={goBack} />}
            {page === "notifications" && <AlertsInbox    onSelectPatient={goToProfile} />}
            {page === "analytics"     && <Analytics />}
            {page === "rules"         && <AlertRules />}
          </div>
        </div>

      </div>
    </QueryClientProvider>
  );
}
