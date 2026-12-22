import React, { useEffect, useState } from "react";
import { Activity, BarChart3, Bot, CandlestickChart, CircleHelp, Gauge, LayoutDashboard, LogOut, Menu, Radar, Settings, ShieldCheck, Wallet, Zap } from "lucide-react";

const API = import.meta.env.VITE_API_BASE || "https://orriah-fx-api.mutuavictoria3533.workers.dev";
const nav = [
  ["Dashboard", LayoutDashboard], ["Pro Scanner", Radar], ["Charts", CandlestickChart],
  ["Manual Trading", Activity], ["Bot Builder", Bot], ["Trade Monitor", BarChart3],
  ["Risk Manager", ShieldCheck], ["Deriv Account", Wallet],
];

export default function App() {
  const [page, setPage] = useState("Dashboard");
  const [connected, setConnected] = useState(false);
  const [loading, setLoading] = useState(true);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [notice, setNotice] = useState("");

  async function refreshSession() {
    try {
      const response = await fetch(`${API}/api/session`, { credentials: "include" });
      const data = await response.json();
      setConnected(Boolean(data.connected));
    } catch { setConnected(false); }
    finally { setLoading(false); }
  }

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("connection") === "success") setNotice("Deriv authorization completed. Checking your session…");
    if (params.get("connection") === "denied") setNotice("Deriv authorization was cancelled.");
    if (params.has("connection")) {
      window.history.replaceState({}, "", window.location.pathname);
    }
    refreshSession();
  }, []);

  function connect() { window.location.href = `${API}/oauth/start`; }

  async function disconnect() {
    await fetch(`${API}/api/logout`, { method: "POST", credentials: "include" });
    setConnected(false);
    setNotice("Deriv session disconnected.");
  }

  const PageIcon = nav.find(([name]) => name === page)?.[1] || LayoutDashboard;

  return <div className="app-shell">
    <aside className={`sidebar ${mobileOpen ? "open" : ""}`}>
      <div className="brand"><div className="brand-mark">O<span>FX</span></div><div><strong>Orriah FX</strong><small>MARKET ANALYSER</small></div></div>
      <div className="nav-label">WORKSPACE</div>
      <nav>{nav.map(([name, Icon]) => <button key={name} className={`nav-item ${page === name ? "active" : ""}`} onClick={() => {setPage(name);setMobileOpen(false);}}><Icon size={18}/><span>{name}</span>{name === "Pro Scanner" && <i className="live-dot"/>}</button>)}</nav>
      <div className="sidebar-bottom"><div className="secure-note"><ShieldCheck size={17}/><span>Secure Deriv connection</span></div><button className="nav-item"><Settings size={18}/>Settings</button><button className="nav-item"><CircleHelp size={18}/>Help centre</button></div>
    </aside>

    <main className="main">
      <header className="topbar">
        <button className="mobile-menu" onClick={() => setMobileOpen(!mobileOpen)}><Menu/></button>
        <div className="crumb">Workspace <span>/</span> <b>{page}</b></div>
        <div className="top-actions"><div className="connection"><i className={connected ? "live-dot" : "offline-dot"}/>{loading ? "Checking…" : connected ? "Deriv connected" : "Not connected"}</div><div className="avatar">V</div></div>
      </header>

      <section className="content">
        <div className="welcome-row"><div><div className="eyebrow">YOUR TRADING WORKSPACE</div><h1>{page === "Dashboard" ? "Market overview" : page}</h1><p>{page === "Dashboard" ? "Analyse the markets. Trade with clarity." : `Your ${page.toLowerCase()} workspace is being prepared.`}</p></div><button className="primary-btn" onClick={connected ? disconnect : connect}>{connected ? <><LogOut size={17}/> Disconnect</> : <><Zap size={17}/> Connect Deriv</>}</button></div>
        {notice && <div className="notice">{notice}</div>}

        <div className="stats-grid">
          <Stat icon={Wallet} label="ACCOUNT BALANCE" value={connected ? "Connected" : "—"} sub={connected ? "Account session active" : "Connect Deriv to load"} />
          <Stat icon={Activity} label="MARKET STATUS" value="Live-ready" sub="Awaiting market data feed" />
          <Stat icon={Gauge} label="ACTIVE TRADES" value="0" sub="No trades running" />
          <Stat icon={ShieldCheck} label="RISK STATUS" value="Protected" sub="Automation disabled by default" />
        </div>

        <div className="dashboard-grid">
          <div className="panel market-panel"><div className="panel-head"><div><h2>Market intelligence</h2><p>Live scanner workspace</p></div><span className="pill"><i className="live-dot"/> READY FOR FEED</span></div><div className="empty-chart"><div className="chart-grid"/><div className="chart-center"><div className="chart-icon"><CandlestickChart size={27}/></div><b>Market data will appear here</b><span>Connect and enable the Deriv market feed in the next build stage.</span></div></div><div className="chart-foot"><span>SYMBOL: —</span><span>TIMEFRAME: 1 MIN</span><span>FEED: NOT STARTED</span></div></div>
          <div className="panel strategy-panel"><div className="panel-head"><div><h2>Strategy engine</h2><p>Hybrid AI + technical indicators</p></div><div className="engine-icon"><Bot size={20}/></div></div><div className="engine-status"><span className="status-ring"><Zap size={23}/></span><div><b>Engine standby</b><small>Waiting for market data</small></div></div><div className="indicator-list">{["EMA 9 / EMA 21","RSI 14","MACD","ATR volatility","Support & resistance"].map(x=><div key={x}><span>{x}</span><span className="muted">NOT ACTIVE</span></div>)}</div><button className="secondary-btn" onClick={() => setPage("Bot Builder")}>Open strategy builder</button></div>
        </div>

        <div className="panel build-panel"><div className="build-icon"><Activity size={20}/></div><div><b>Orriah FX is being built in stages</b><p>OAuth foundation first. Live market data, scanner, charts and trading modules will be connected and tested next.</p></div><span className="build-tag">STAGE 1 · FOUNDATION</span></div>
        <footer>ORRIAH FX <span>•</span> MARKET ANALYSER <span>•</span> DERIV CONNECTION FOUNDATION</footer>
      </section>
    </main>
  </div>;
}

function Stat({icon: Icon,label,value,sub}) { return <div className="panel stat"><div className="stat-top"><span>{label}</span><Icon size={18}/></div><strong>{value}</strong><small>{sub}</small></div>; }
