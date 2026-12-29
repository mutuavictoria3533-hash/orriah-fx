import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Bot,
  CheckCircle2,
  CircleHelp,
  Gauge,
  LayoutDashboard,
  LifeBuoy,
  Lock,
  LogOut,
  Radar,
  Settings,
  ShieldCheck,
  Wallet,
  Zap,
} from "lucide-react";
import {
  analyzeCandles,
  analyzeStrategyCandles,
  ema,
  normalizeCandles,
} from "../lib/indicators";
import { backtestCandles } from "../lib/backtest";
import {
  TIMEFRAMES,
  historyToTicks,
  mergeCandleUpdate,
  mergeTickUpdate,
  ticksToCandles,
} from "../lib/market";

export function PageHeader({ eyebrow, title, description, action }) {
  return (
    <div className="welcome-row">
      <div>
        <div className="eyebrow">{eyebrow}</div>
        <h1>{title}</h1>
        <p>{description}</p>
      </div>
      {action}
    </div>
  );
}

export function Panel({ children, className = "" }) {
  return (
    <section className={`panel ${className}`}>
      {children}
    </section>
  );
}

export function StatusBadge({ status }) {
  const connected =
    status === "Connected" || status === "Live";
  return (
    <span className={`status-badge ${connected ? "ok" : ""}`}>
      <i className={connected ? "live-dot" : "offline-dot"} />
      {status}
    </span>
  );
}

function formatNumber(value, digits = 2) {
  const number = Number(value);
  return Number.isFinite(number)
    ? number.toLocaleString(undefined, {
        minimumFractionDigits: digits,
        maximumFractionDigits: digits,
      })
    : "—";
}

function formatDate(value) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "—"
    : date.toLocaleString();
}

function accountLabel(account) {
  return (
    account?.display_name ||
    account?.account_id ||
    account?.id ||
    "Account"
  );
}

function accountType(account) {
  const value =
    account?.account_type ||
    account?.type ||
    account?.mode ||
    "";
  return String(value).toLowerCase().includes("real")
    ? "real"
    : "demo";
}

function accountId(account) {
  return (
    account?.account_id ||
    account?.id ||
    account?.accountId ||
    ""
  );
}

function extractAccounts(payload) {
  if (Array.isArray(payload)) return payload;
  if (Array.isArray(payload?.data)) return payload.data;
  if (Array.isArray(payload?.data?.accounts)) {
    return payload.data.accounts;
  }
  if (Array.isArray(payload?.accounts)) {
    return payload.accounts;
  }
  return [];
}

function extractPortfolio(payload) {
  return (
    payload?.portfolio?.open_contracts ||
    payload?.portfolio?.contracts ||
    payload?.data?.portfolio?.open_contracts ||
    payload?.data?.portfolio?.contracts ||
    payload?.open_contracts ||
    payload?.contracts ||
    []
  );
}

function extractHistory(payload) {
  return (
    payload?.statement?.transactions ||
    payload?.data?.statement?.transactions ||
    payload?.transactions ||
    []
  );
}

function extractBalance(payload) {
  const source =
    payload?.balance ||
    payload?.data?.balance ||
    payload?.data ||
    payload;
  return {
    amount:
      source?.balance ??
      source?.amount ??
      source?.available ??
      null,
    currency:
      source?.currency ||
      source?.currency_code ||
      "",
  };
}

function marketCategory(symbol) {
  return (
    symbol?.market_display_name ||
    symbol?.market ||
    symbol?.submarket_display_name ||
    "Other"
  );
}

function symbolName(symbol) {
  return (
    symbol?.display_name ||
    symbol?.symbol ||
    symbol?.underlying_symbol ||
    "Unknown market"
  );
}

function symbolCode(symbol) {
  return (
    symbol?.symbol ||
    symbol?.underlying_symbol ||
    ""
  );
}

export function DashboardPage({
  connected,
  authState,
  accounts,
  selectedAccountId,
  onSelectAccount,
  balance,
  portfolio,
  history,
  marketStatus,
  marketQuote,
  marketTime,
  onConnect,
  onDisconnect,
}) {
  const selected = accounts.find(
    account => accountId(account) === selectedAccountId
  );
  const openProfit = portfolio.reduce(
    (sum, contract) =>
      sum + Number(contract.profit || contract.pnl || 0),
    0
  );

  return (
    <>
      <PageHeader
        eyebrow="YOUR TRADING WORKSPACE"
        title="Market overview"
        description="Real account data, live market data and actual trading activity."
        action={
          <button
            className="primary-btn"
            onClick={connected ? onDisconnect : onConnect}
          >
            {connected ? <LogOut size={17} /> : <Zap size={17} />}
            {connected ? "Disconnect" : "Connect Deriv"}
          </button>
        }
      />

      <div className="stats-grid">
        <Stat
          icon={Wallet}
          label="ACCOUNT BALANCE"
          value={
            balance.amount === null
              ? "—"
              : `${formatNumber(balance.amount)} ${balance.currency}`
          }
          sub={
            selected
              ? `${accountType(selected)} account`
              : "Select an account"
          }
        />
        <Stat
          icon={Activity}
          label="MARKET STATUS"
          value={marketStatus}
          sub={
            marketQuote === null
              ? "Waiting for R_100"
              : `R_100 ${formatNumber(marketQuote, 4)}`
          }
        />
        <Stat
          icon={Gauge}
          label="OPEN POSITIONS"
          value={String(portfolio.length)}
          sub={
            portfolio.length
              ? `${formatNumber(openProfit)} profit/loss`
              : "No open contracts"
          }
        />
        <Stat
          icon={ShieldCheck}
          label="ACCOUNT CONNECTION"
          value={authState}
          sub={
            connected
              ? "OAuth session verified"
              : "Deriv session required"
          }
        />
      </div>

      {connected && accounts.length > 0 && (
        <Panel className="account-selector-panel">
          <label htmlFor="dashboard-account">
            Active Deriv account
          </label>
          <select
            id="dashboard-account"
            value={selectedAccountId}
            onChange={event =>
              onSelectAccount(event.target.value)
            }
          >
            {accounts.map(account => (
              <option
                key={accountId(account)}
                value={accountId(account)}
              >
                {accountLabel(account)} — {accountType(account)} — {account?.currency || ""}
              </option>
            ))}
          </select>
        </Panel>
      )}

      <div className="dashboard-grid">
        <Panel className="market-panel">
          <div className="panel-head">
            <div>
              <h2>R_100 live market</h2>
              <p>Public Deriv tick stream</p>
            </div>
            <StatusBadge status={marketStatus} />
          </div>
          <div className="live-quote">
            <b>{marketQuote === null ? "Waiting..." : formatNumber(marketQuote, 4)}</b>
            <span>{marketTime}</span>
          </div>
        </Panel>

        <Panel className="activity-panel">
          <div className="panel-head">
            <div>
              <h2>Recent activity</h2>
              <p>Actual account history</p>
            </div>
            <BarChart3 size={20} />
          </div>
          {history.length === 0 ? (
            <div className="empty-state">
              No account history has been returned yet.
            </div>
          ) : (
            <div className="activity-list">
              {history.slice(0, 8).map((item, index) => (
                <div key={item.transaction_id || index}>
                  <span>{item.action || item.type || "Transaction"}</span>
                  <b>{formatNumber(item.amount)}</b>
                  <small>{formatDate(item.transaction_time || item.date)}</small>
                </div>
              ))}
            </div>
          )}
        </Panel>
      </div>
    </>
  );
}

function Stat({ icon: Icon, label, value, sub }) {
  return (
    <div className="panel stat">
      <div className="stat-top">
        <span>{label}</span>
        <Icon size={18} />
      </div>
      <strong>{value}</strong>
      <small>{sub}</small>
    </div>
  );
}

export function ScannerPage({
  publicSocket,
  symbols,
  onNotify,
}) {
  const [category, setCategory] = useState("All");
  const [timeframe, setTimeframe] = useState("60");
  const [results, setResults] = useState([]);
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState("");
  const [live, setLive] = useState(false);
  const categories = useMemo(
    () =>
      ["All", ...new Set(symbols.map(marketCategory))],
    [symbols]
  );

  async function scan() {
    if (!publicSocket) {
      setError("Public market connection is unavailable.");
      return;
    }

    setScanning(true);
    setError("");
    const filtered = symbols.filter(
      symbol =>
        category === "All" ||
        marketCategory(symbol) === category
    );
    const next = [];
    let failed = 0;

    for (let i = 0; i < filtered.length; i += 4) {
      const batch = filtered.slice(i, i + 4);
      const analyses = await Promise.all(
        batch.map(async symbol => {
          try {
            const isTickInterval =
              Number(timeframe) === 1;
            const response = await publicSocket.request({
              ticks_history: symbolCode(symbol),
              count: isTickInterval ? 360 : 120,
              end: "latest",
              style:
                isTickInterval ? "ticks" : "candles",
              ...(isTickInterval
                ? {}
                : {
                    granularity:
                      Number(timeframe),
                  }),
            });
            const candles = isTickInterval
              ? ticksToCandles(
                  historyToTicks(
                    response.history
                  ),
                  1
                )
              : response.candles ||
                response.history?.candles ||
                [];
            const analysis = analyzeCandles(candles);
            return {
              symbol: symbolCode(symbol),
              name: symbolName(symbol),
              category: marketCategory(symbol),
              ...analysis,
            };
          } catch {
            failed += 1;
            return null;
          }
        })
      );
      next.push(...analyses.filter(Boolean));
    }

    next.sort((a, b) => b.score - a.score);
    setResults(next);
    setScanning(false);
    if (failed) {
      setError(
        `${failed} market${failed === 1 ? "" : "s"} could not be analyzed.`
      );
    }

    const strong = next.filter(
      item => item.confidence >= 40 && item.signal !== "WAIT"
    );
    if (strong.length && onNotify) {
      onNotify(
        `Orriah FX found ${strong.length} actionable market opportunities.`
      );
    }
  }

  useEffect(() => {
    if (!live) return undefined;
    scan();
    const timer = setInterval(scan, 60000);
    return () => clearInterval(timer);
  }, [live, category, timeframe, publicSocket, symbols]);

  return (
    <>
      <PageHeader
        eyebrow="MARKET INTELLIGENCE"
        title="Pro Scanner"
        description="Analyze real Deriv candles with EMA, RSI, MACD, ATR and support/resistance."
      />
      <Panel className="tool-bar">
        <label>
          Category
          <select value={category} onChange={e => setCategory(e.target.value)}>
            {categories.map(value => (
              <option key={value}>{value}</option>
            ))}
          </select>
        </label>
        <label>
          Timeframe
          <select value={timeframe} onChange={e => setTimeframe(e.target.value)}>
            {TIMEFRAMES.map(option => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
        <label className="checkbox-line">
          <input
            type="checkbox"
            checked={live}
            onChange={event => setLive(event.target.checked)}
          />
          Live refresh
        </label>
        <button className="primary-btn" disabled={scanning} onClick={scan}>
          <Radar size={17} />
          {scanning ? "Scanning..." : "Scan all markets"}
        </button>
      </Panel>
      {error && <div className="error-note">{error}</div>}
      <Panel>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Market</th>
                <th>Signal</th>
                <th>Score</th>
                <th>Confidence</th>
                <th>EMA 9 / 21</th>
                <th>RSI</th>
                <th>MACD</th>
                <th>ATR</th>
                <th>Explanation</th>
              </tr>
            </thead>
            <tbody>
              {results.map(item => (
                <tr key={item.symbol}>
                  <td>
                    <b>{item.name}</b>
                    <small>{item.category}</small>
                  </td>
                  <td>
                    <span className={`signal ${item.signal.toLowerCase()}`}>
                      {item.signal}
                    </span>
                  </td>
                  <td>{item.score}</td>
                  <td>{item.confidence}%</td>
                  <td>{formatNumber(item.ema9)} / {formatNumber(item.ema21)}</td>
                  <td>{formatNumber(item.rsi)}</td>
                  <td>{formatNumber(item.macd)}</td>
                  <td>{formatNumber(item.atr)}</td>
                  <td>
                    <small>
                      {item.reasons?.join(" ") || "No indicator reason available."}
                    </small>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!results.length && (
          <div className="empty-state">
            {scanning
              ? "Loading real candle data..."
              : "Run the scanner to analyze live historical candles."}
          </div>
        )}
      </Panel>
    </>
  );
}

function CandlestickChart({ candles }) {
  const normalized = normalizeCandles(candles);
  if (!normalized.length) return null;
  const width = 900;
  const height = 360;
  const pad = 24;
  const min = Math.min(...normalized.map(c => c.low));
  const max = Math.max(...normalized.map(c => c.high));
  const range = max - min || 1;
  const step = (width - pad * 2) / normalized.length;
  const y = value =>
    pad + (max - value) / range * (height - pad * 2);
  const closes = normalized.map(candle => candle.close);
  const ema9 = ema(closes, 9);
  const ema21 = ema(closes, 21);
  const line = values =>
    values
      .map((value, index) => {
        const x =
          pad + index * step + step / 2;
        return `${x},${y(value)}`;
      })
      .join(" ");

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      className="candle-chart"
    >
      {normalized.map((candle, index) => {
        const x = pad + index * step + step / 2;
        const rising = candle.close >= candle.open;
        const top = y(Math.max(candle.open, candle.close));
        const bottom = y(Math.min(candle.open, candle.close));
        return (
          <g key={candle.epoch}>
            <line
              x1={x}
              x2={x}
              y1={y(candle.high)}
              y2={y(candle.low)}
              className="wick"
            />
            <rect
              x={x - step * 0.32}
              y={top}
              width={step * 0.64}
              height={Math.max(bottom - top, 1)}
              className={rising ? "candle-up" : "candle-down"}
            />
          </g>
        );
      })}
      <polyline
        points={line(ema9)}
        fill="none"
        stroke="#67d9a7"
        strokeWidth="2"
      />
      <polyline
        points={line(ema21)}
        fill="none"
        stroke="#9d78e8"
        strokeWidth="2"
      />
    </svg>
  );
}

export function ChartsPage({ publicSocket, symbols }) {
  const [symbol, setSymbol] = useState("");
  const [timeframe, setTimeframe] = useState("60");
  const [candles, setCandles] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [refreshKey, setRefreshKey] =
    useState(0);
  const subscriptionRef = useRef("");
  const analysis = useMemo(
    () => analyzeCandles(candles),
    [candles]
  );

  useEffect(() => {
    if (!symbol && symbols.length) {
      setSymbol(symbolCode(symbols[0]));
    }
  }, [symbols, symbol]);

  useEffect(() => {
    if (!publicSocket || !symbol) return undefined;
    let active = true;
    const isTickInterval =
      Number(timeframe) === 1;

    function handleUpdate(message) {
      if (!active) return;
      if (message.candles) {
        setCandles(message.candles);
      }
      if (message.history) {
        setCandles(
          ticksToCandles(
            historyToTicks(message.history),
            1
          )
        );
      }
      if (message.ohlc) {
        setCandles(current =>
          mergeCandleUpdate(
            current,
            message.ohlc
          )
        );
      }
      if (message.tick) {
        setCandles(current =>
          mergeTickUpdate(
            current,
            message.tick,
            1
          )
        );
      }
    }

    async function load() {
      setLoading(true);
      setError("");
      try {
        const response = await publicSocket.subscribe(
          {
            ticks_history: symbol,
            count: 180,
            end: "latest",
            style:
              isTickInterval
                ? "ticks"
                : "candles",
            subscribe: 1,
            ...(isTickInterval
              ? {}
              : {
                  granularity:
                    Number(timeframe),
                }),
          },
          handleUpdate
        );
        if (!active) return;
        subscriptionRef.current =
          response.subscription?.id || "";
        handleUpdate(response);
      } catch (requestError) {
        if (active) {
          setError(requestError.message);
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    load();

    return () => {
      active = false;
      const subscription =
        subscriptionRef.current;
      subscriptionRef.current = "";
      if (subscription) {
        publicSocket
          .request({ forget: subscription })
          .catch(error =>
            console.warn(
              "Could not forget Deriv subscription:",
              error.message
            )
          );
      }
    };
  }, [
    symbol,
    timeframe,
    publicSocket,
    refreshKey,
  ]);

  return (
    <>
      <PageHeader
        eyebrow="MARKET CHARTS"
        title="Charts"
        description="Real historical candles with live technical analysis."
      />
      <Panel className="tool-bar">
        <label>
          Market
          <select value={symbol} onChange={e => setSymbol(e.target.value)}>
            {symbols.map(item => (
              <option key={symbolCode(item)} value={symbolCode(item)}>
                {symbolName(item)}
              </option>
            ))}
          </select>
        </label>
        <label>
          Timeframe
          <select value={timeframe} onChange={e => setTimeframe(e.target.value)}>
            {TIMEFRAMES.map(option => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
        <button
          className="secondary-btn"
          onClick={() =>
            setRefreshKey(value => value + 1)
          }
        >
          Refresh candles
        </button>
      </Panel>
      {error && <div className="error-note">{error}</div>}
      <Panel className="chart-panel">
        {loading ? (
          <div className="empty-state">Loading historical candles...</div>
        ) : candles.length ? (
          <CandlestickChart candles={candles} />
        ) : (
          <div className="empty-state">No candle data returned.</div>
        )}
      </Panel>
      <div className="analysis-grid">
        <AnalysisCard title="EMA" value={`${formatNumber(analysis.ema9)} / ${formatNumber(analysis.ema21)}`} />
        <AnalysisCard title="RSI 14" value={formatNumber(analysis.rsi)} />
        <AnalysisCard title="MACD" value={formatNumber(analysis.macd)} />
        <AnalysisCard title="ATR" value={formatNumber(analysis.atr)} />
        <AnalysisCard title="Support" value={formatNumber(analysis.support)} />
        <AnalysisCard title="Resistance" value={formatNumber(analysis.resistance)} />
      </div>
    </>
  );
}

function AnalysisCard({ title, value }) {
  return (
    <Panel className="analysis-card">
      <span>{title}</span>
      <strong>{value}</strong>
    </Panel>
  );
}

export function ManualTradingPage({
  symbols,
  authSocket,
  balance,
  accountType,
  selectedAccountId,
  onTrade,
  onResult,
}) {
  const [symbol, setSymbol] = useState("");
  const [contractType, setContractType] = useState("MULTUP");
  const [duration, setDuration] = useState("5");
  const [stake, setStake] = useState("10");
  const [proposal, setProposal] = useState(null);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [authorizeReal, setAuthorizeReal] = useState(false);
  const [purchase, setPurchase] = useState(null);

  useEffect(() => {
    if (!symbol && symbols.length) {
      setSymbol(symbolCode(symbols[0]));
    }
  }, [symbols, symbol]);

  async function getProposal() {
    if (!authSocket || !symbol) {
      setError("Connect an authenticated Deriv account first.");
      return;
    }
    setError("");
    setStatus("Requesting actual proposal...");
    try {
      const response = await authSocket.request({
        proposal: 1,
        amount: Number(stake),
        basis: "stake",
        contract_type: contractType,
        currency: balance.currency,
        duration: Number(duration),
        duration_unit: "s",
        underlying_symbol: symbol,
      });
      setProposal(
        response.proposal ||
          response.data?.proposal ||
          null
      );
      setStatus("Proposal received.");
    } catch (requestError) {
      setError(requestError.message);
      setStatus("");
    }
  }

  async function execute() {
    if (!proposal?.id) return;
    setError("");
    setStatus("Checking configured risk limits...");
    try {
      if (accountType === "real" && !authorizeReal) {
        setError("Explicit real-money authorization is required.");
        setStatus("");
        return;
      }
      setStatus("Submitting actual purchase...");
      const response = await onTrade({
        accountId:
          selectedAccountId,
        symbol,
        contractType,
        duration: Number(duration),
        durationUnit: "s",
        stake: Number(stake),
        currency: balance.currency,
        confirmed: true,
        realMoneyConfirmed:
          accountType === "real" &&
          authorizeReal,
        idempotencyKey:
          `trade-${Date.now()}-${Math.random()
            .toString(16)
            .slice(2)}`,
      });
      setPurchase(response);
      setStatus("Purchase response received.");
      setConfirming(false);
      onResult(response);
    } catch (requestError) {
      setError(requestError.message);
      setStatus("");
    }
  }

  return (
    <>
      <PageHeader
        eyebrow="EXECUTION"
        title="Manual Trading"
        description="Request real proposals and execute only after explicit confirmation."
      />
      <div className="trade-grid">
        <Panel>
          <h2>Trade setup</h2>
          <label>
            Market
            <select value={symbol} onChange={e => setSymbol(e.target.value)}>
              {symbols.map(item => (
                <option key={symbolCode(item)} value={symbolCode(item)}>
                  {symbolName(item)}
                </option>
              ))}
            </select>
          </label>
          <label>
            Contract type
            <select value={contractType} onChange={e => setContractType(e.target.value)}>
              <option value="MULTUP">MULTUP</option>
              <option value="MULTDOWN">MULTDOWN</option>
              <option value="CALL">CALL</option>
              <option value="PUT">PUT</option>
            </select>
          </label>
          <label>
            Duration (seconds)
            <input type="number" min="1" value={duration} onChange={e => setDuration(e.target.value)} />
          </label>
          <label>
            Stake
            <input type="number" min="0.01" step="0.01" value={stake} onChange={e => setStake(e.target.value)} />
          </label>
          <button className="primary-btn" onClick={getProposal}>
            <Zap size={17} />
            Request proposal
          </button>
        </Panel>
        <Panel>
          <h2>Proposal</h2>
          {proposal ? (
            <>
              <div className="proposal-value">
                <span>Potential payout</span>
                <strong>{formatNumber(proposal.payout)} {balance.currency}</strong>
              </div>
              <div className="proposal-value">
                <span>Ask price</span>
                <strong>{formatNumber(proposal.ask_price)} {balance.currency}</strong>
              </div>
              <div className="proposal-value">
                <span>Spot</span>
                <strong>{formatNumber(proposal.spot)}</strong>
              </div>
              {accountType === "real" && (
                <label className="checkbox-line">
                  <input type="checkbox" checked={authorizeReal} onChange={e => setAuthorizeReal(e.target.checked)} />
                  I explicitly authorize a real-money trade.
                </label>
              )}
              <button className="primary-btn" onClick={() => setConfirming(true)}>
                Review and confirm
              </button>
            </>
          ) : (
            <div className="empty-state">Request a proposal to see actual pricing.</div>
          )}
        </Panel>
      </div>
      {confirming && (
        <Panel className="confirmation-panel">
          <AlertTriangle size={22} />
          <div>
            <h2>Confirm actual trade</h2>
            <p>
              Purchase {contractType} on {symbol} for {stake} {balance.currency}.
            </p>
          </div>
          <button className="primary-btn" onClick={execute}>Confirm purchase</button>
          <button className="secondary-btn" onClick={() => setConfirming(false)}>Cancel</button>
        </Panel>
      )}
      {status && <div className="notice">{status}</div>}
      {error && <div className="error-note">{error}</div>}
      {purchase?.buy && (
        <Panel>
          <h2>Actual purchase response</h2>
          <div className="proposal-value">
            <span>Contract ID</span>
            <strong>{purchase.buy.contract_id}</strong>
          </div>
          <div className="proposal-value">
            <span>Actual buy price</span>
            <strong>{formatNumber(purchase.buy.buy_price)} {balance.currency}</strong>
          </div>
          <div className="proposal-value">
            <span>Payout</span>
            <strong>{formatNumber(purchase.buy.payout)} {balance.currency}</strong>
          </div>
          <div className="proposal-value">
            <span>Purchase time</span>
            <strong>{formatDate(purchase.buy.purchase_time * 1000)}</strong>
          </div>
        </Panel>
      )}
    </>
  );
}

export function BotBuilderPage({
  symbols,
  publicSocket,
  authSocket,
  balance,
  accountType,
  selectedAccountId,
  settings,
  onSaveState,
  onTrade,
}) {
  const saved = settings?.botState || {};
  const [config, setConfig] = useState({
    symbol: saved.config?.symbol || "",
    contractType: saved.config?.contractType || "MULTUP",
    stake: saved.config?.stake || "10",
    cycleSeconds: saved.config?.cycleSeconds || "30",
    strategyMode:
      saved.config?.strategyMode || "technical",
    confidence:
      saved.config?.confidence || "40",
    lookback:
      saved.config?.lookback || "30",
    stopLossPoints:
      saved.config?.stopLossPoints || "10",
    takeProfitPoints:
      saved.config?.takeProfitPoints || "20",
    maxBars:
      saved.config?.maxBars || "20",
    allowRealTrading: false,
  });
  const [status, setStatus] = useState(
    saved.status === "Running"
      ? "Stopped"
      : saved.status || "Stopped"
  );
  const [log, setLog] = useState(saved.log || []);
  const [backtest, setBacktest] = useState(null);
  const timer = useRef(null);
  const running = useRef(false);
  const logRef = useRef(log);

  useEffect(() => {
    if (!config.symbol && symbols.length) {
      setConfig(value => ({ ...value, symbol: symbolCode(symbols[0]) }));
    }
  }, [symbols, config.symbol]);

  useEffect(() => {
    if (saved.status === "Running") {
      onSaveState({
        status: "Stopped",
        config: saved.config,
        log: saved.log || [],
        updatedAt: Date.now(),
      });
    }
  }, []);

  function persist(nextStatus, nextLog = log) {
    setStatus(nextStatus);
    setLog(nextLog);
    logRef.current = nextLog;
    onSaveState({
      status: nextStatus,
      config,
      log: nextLog,
      updatedAt: Date.now(),
    });
  }

  async function runCycle() {
    if (!authSocket || !publicSocket || !config.symbol) return;
    try {
      const history = await publicSocket.request({
        ticks_history: config.symbol,
        count: 180,
        end: "latest",
        style: "candles",
        granularity: 60,
      });
      const candles =
        history.candles ||
        history.history?.candles ||
        [];
      const analysis = analyzeStrategyCandles(
        candles,
        config.strategyMode
      );
      const confidence =
        Number(config.confidence);

      if (
        analysis.signal === "WAIT" ||
        analysis.confidence < confidence
      ) {
        const nextLog = [
          {
            time: Date.now(),
            result:
              `WAIT: ${analysis.signal} confidence ${analysis.confidence}%`,
          },
          ...logRef.current,
        ].slice(0, 20);
        persist(
          running.current ? "Running" : "Stopped",
          nextLog
        );
        return;
      }

      const purchase = await onTrade({
        accountId:
          selectedAccountId,
        symbol: config.symbol,
        contractType:
          analysis.signal === "BUY"
            ? "MULTUP"
            : "MULTDOWN",
        duration: 5,
        durationUnit: "s",
        stake: Number(config.stake),
        currency: balance.currency,
        confirmed: true,
        realMoneyConfirmed:
          accountType === "real" &&
          config.allowRealTrading,
        limitOrder: {
          stopLoss: Number(config.stopLossPoints),
          takeProfit: Number(config.takeProfitPoints),
        },
        idempotencyKey:
          `bot-${Date.now()}-${Math.random()
            .toString(16)
            .slice(2)}`,
      });
      const nextLog = [
        {
          time: Date.now(),
          result: purchase.buy ? "Purchase accepted" : "Purchase response",
          contractId: purchase.buy?.contract_id || "",
        },
        ...logRef.current,
      ].slice(0, 20);
      persist(
        running.current ? "Running" : "Stopped",
        nextLog
      );
    } catch (error) {
      const nextLog = [
        { time: Date.now(), result: error.message },
        ...logRef.current,
      ].slice(0, 20);
      persist(
        running.current ? "Running" : "Stopped",
        nextLog
      );
    }
  }

  function start() {
    if (accountType === "real" && !config.allowRealTrading) {
      persist("Blocked", [
        { time: Date.now(), result: "Real-money authorization is required." },
        ...logRef.current,
      ]);
      return;
    }
    if (!authSocket) {
      persist("Blocked", [
        { time: Date.now(), result: "Authenticated account is required." },
        ...logRef.current,
      ]);
      return;
    }
    running.current = true;
    persist("Running");
    runCycle();
    timer.current = setInterval(
      runCycle,
      Number(config.cycleSeconds) * 1000
    );
  }

  function pause() {
    clearInterval(timer.current);
    running.current = false;
    persist("Paused");
  }

  function resume() {
    if (status !== "Paused") return;
    running.current = true;
    persist("Running");
    timer.current = setInterval(
      runCycle,
      Number(config.cycleSeconds) * 1000
    );
  }

  function stop() {
    clearInterval(timer.current);
    running.current = false;
    persist("Stopped");
  }

  useEffect(() => () => clearInterval(timer.current), []);

  async function backtestStrategy() {
    if (!publicSocket || !config.symbol) return;
    try {
      const response = await publicSocket.request({
        ticks_history: config.symbol,
        count: 300,
        end: "latest",
        style: "candles",
        granularity: 60,
      });
      const candles =
        response.candles ||
        response.history?.candles ||
        [];
      setBacktest(
        backtestCandles(candles, {
          lookback: Number(config.lookback),
          confidence: Number(config.confidence),
          strategyMode: config.strategyMode,
          stopLossPoints:
            Number(config.stopLossPoints),
          takeProfitPoints:
            Number(config.takeProfitPoints),
          maxBars: Number(config.maxBars),
          stake: Number(config.stake),
        })
      );
    } catch (error) {
      setBacktest({
        error: error.message,
      });
    }
  }

  return (
    <>
      <PageHeader
        eyebrow="AUTOMATION"
        title="Bot Builder"
        description="Configure and run a real demo bot. Historical backtests are simulations."
      />
      <div className="trade-grid">
        <Panel>
          <h2>Strategy configuration</h2>
          <label>
            Strategy mode
            <select value={config.strategyMode} onChange={e => setConfig({ ...config, strategyMode: e.target.value })}>
              <option value="technical">Technical indicators</option>
              <option value="hybrid">Hybrid (technical + momentum)</option>
            </select>
          </label>
          <label>
            Market
            <select value={config.symbol} onChange={e => setConfig({ ...config, symbol: e.target.value })}>
              {symbols.map(item => (
                <option key={symbolCode(item)} value={symbolCode(item)}>
                  {symbolName(item)}
                </option>
              ))}
            </select>
          </label>
          <label>
            Minimum confidence
            <input type="number" min="0" max="100" value={config.confidence} onChange={e => setConfig({ ...config, confidence: e.target.value })} />
          </label>
          <label>
            Indicator lookback
            <input type="number" min="30" value={config.lookback} onChange={e => setConfig({ ...config, lookback: e.target.value })} />
          </label>
          <label>
            Stop-loss points
            <input type="number" min="0" step="0.01" value={config.stopLossPoints} onChange={e => setConfig({ ...config, stopLossPoints: e.target.value })} />
          </label>
          <label>
            Take-profit points
            <input type="number" min="0" step="0.01" value={config.takeProfitPoints} onChange={e => setConfig({ ...config, takeProfitPoints: e.target.value })} />
          </label>
          <label>
            Maximum holding candles
            <input type="number" min="1" value={config.maxBars} onChange={e => setConfig({ ...config, maxBars: e.target.value })} />
          </label>
          <label>
            Stake
            <input type="number" min="0.01" value={config.stake} onChange={e => setConfig({ ...config, stake: e.target.value })} />
          </label>
          <label>
            Cycle seconds
            <input type="number" min="5" value={config.cycleSeconds} onChange={e => setConfig({ ...config, cycleSeconds: e.target.value })} />
          </label>
          {accountType === "real" && (
            <label className="checkbox-line">
              <input type="checkbox" checked={config.allowRealTrading} onChange={e => setConfig({ ...config, allowRealTrading: e.target.checked })} />
              Explicitly allow real-money bot execution.
            </label>
          )}
          <div className="button-row">
            <button className="primary-btn" onClick={start}>Start</button>
            <button className="secondary-btn" onClick={pause}>Pause</button>
            <button className="secondary-btn" onClick={resume}>Resume</button>
            <button className="secondary-btn" onClick={stop}>Stop</button>
          </div>
        </Panel>
        <Panel>
          <h2>Execution status</h2>
          <StatusBadge status={status} />
          <div className="empty-state">
            {status === "Running"
              ? "The browser execution engine is active."
              : "The bot is not executing trades."}
          </div>
          <button className="secondary-btn" onClick={backtestStrategy}>
            Run historical backtest
          </button>
          {backtest && (
            <div className="backtest-result">
              {backtest.error ? (
                <span>{backtest.error}</span>
              ) : (
                <>
                  <b>Historical simulation</b>
                  <span>Total trades: {backtest.totalTrades}</span>
                  <span>Win rate: {formatNumber(backtest.winRate)}%</span>
                  <span>Net profit: {formatNumber(backtest.netProfit)}</span>
                  <span>Maximum drawdown: {formatNumber(backtest.maxDrawdown)}%</span>
                  <span>Sample: {backtest.sampleSize} candles</span>
                </>
              )}
            </div>
          )}
        </Panel>
      </div>
      <Panel>
        <h2>Execution log</h2>
        {log.length ? (
          log.map((item, index) => (
            <div className="log-row" key={`${item.time}-${index}`}>
              <span>{formatDate(item.time)}</span>
              <b>{item.result}</b>
              {item.contractId && <small>Contract {item.contractId}</small>}
            </div>
          ))
        ) : (
          <div className="empty-state">No execution has occurred.</div>
        )}
      </Panel>
    </>
  );
}

export function TradeMonitorPage({
  portfolio,
  history,
  authSocket,
  onClose,
}) {
  const [error, setError] = useState("");
  async function closeContract(contract) {
    if (!authSocket) return;
    try {
      const response = await authSocket.request({
        sell: contract.contract_id,
        price: 0,
      });
      onClose(response);
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  return (
    <>
      <PageHeader
        eyebrow="POSITIONS"
        title="Trade Monitor"
        description="Actual open contracts and account history."
      />
      {error && <div className="error-note">{error}</div>}
      <Panel>
        <h2>Open positions</h2>
        {portfolio.length ? (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Contract ID</th>
                  <th>Market</th>
                  <th>Entry</th>
                  <th>Current value</th>
                  <th>Profit/loss</th>
                  <th>Status</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {portfolio.map(contract => (
                  <tr key={contract.contract_id}>
                    <td>{contract.contract_id}</td>
                    <td>{contract.underlying_symbol || contract.symbol}</td>
                    <td>{formatNumber(contract.entry_price)}</td>
                    <td>{formatNumber(contract.current_spot || contract.current_value)}</td>
                    <td>{formatNumber(contract.profit || contract.pnl)}</td>
                    <td>{contract.status || "Open"}</td>
                    <td>
                      <button className="secondary-btn" onClick={() => closeContract(contract)}>
                        Close
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="empty-state">No open contracts returned by Deriv.</div>
        )}
      </Panel>
      <Panel>
        <h2>Trade history</h2>
        {history.length ? (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Transaction</th>
                  <th>Action</th>
                  <th>Amount</th>
                  <th>Date</th>
                </tr>
              </thead>
              <tbody>
                {history.map((item, index) => (
                  <tr key={item.transaction_id || index}>
                    <td>{item.transaction_id || "—"}</td>
                    <td>{item.action || item.type || "—"}</td>
                    <td>{formatNumber(item.amount)}</td>
                    <td>{formatDate(item.transaction_time || item.date)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="empty-state">No account history returned.</div>
        )}
      </Panel>
    </>
  );
}

export function RiskManagerPage({
  balance,
  settings,
  onSave,
}) {
  const saved = settings.riskSettings || {};
  const [riskPercent, setRiskPercent] = useState(saved.riskPercent || "1");
  const [maxExposurePercent, setMaxExposurePercent] = useState(saved.maxExposurePercent || "20");
  const [maxStake, setMaxStake] = useState(saved.maxStake || "0");
  const [dailyLossLimit, setDailyLossLimit] = useState(saved.dailyLossLimit || "0");
  const [maxDrawdownPercent, setMaxDrawdownPercent] = useState(saved.maxDrawdownPercent || "0");
  const [emergencyStop, setEmergencyStop] = useState(saved.emergencyStop || false);
  const [stopLossPoints, setStopLossPoints] = useState(saved.stopLossPoints || "10");
  const [takeProfitPoints, setTakeProfitPoints] = useState(saved.takeProfitPoints || "20");
  const available = Number(balance.amount || 0);
  const riskAmount = available * Number(riskPercent) / 100;
  const exposureLimit = available * Number(maxExposurePercent) / 100;
  const positionSize =
    riskAmount / Math.max(Number(stopLossPoints), 0.01);
  const riskReward =
    Number(takeProfitPoints) /
    Math.max(Number(stopLossPoints), 0.01);

  function save() {
    onSave({
      riskSettings: {
        riskPercent: Number(riskPercent),
        maxExposurePercent: Number(maxExposurePercent),
        maxStake: Number(maxStake),
        dailyLossLimit: Number(dailyLossLimit),
        maxDrawdownPercent: Number(maxDrawdownPercent),
        emergencyStop,
        stopLossPoints: Number(stopLossPoints),
        takeProfitPoints: Number(takeProfitPoints),
      },
    });
  }

  return (
    <>
      <PageHeader
        eyebrow="CAPITAL PROTECTION"
        title="Risk Manager"
        description="Configure limits enforced by the backend before trade execution."
      />
      <div className="risk-grid">
        <Panel>
          <h2>Risk settings</h2>
          <label>
            Risk per trade (%)
            <input type="number" min="0.1" max="100" step="0.1" value={riskPercent} onChange={e => setRiskPercent(e.target.value)} />
          </label>
          <label>
            Maximum exposure (%)
            <input type="number" min="1" max="100" step="1" value={maxExposurePercent} onChange={e => setMaxExposurePercent(e.target.value)} />
          </label>
          <label>
            Maximum stake ({balance.currency})
            <input type="number" min="0" step="0.01" value={maxStake} onChange={e => setMaxStake(e.target.value)} />
          </label>
          <label>
            Daily loss limit ({balance.currency})
            <input type="number" min="0" step="0.01" value={dailyLossLimit} onChange={e => setDailyLossLimit(e.target.value)} />
          </label>
          <label>
            Maximum drawdown (%)
            <input type="number" min="0" max="100" step="0.1" value={maxDrawdownPercent} onChange={e => setMaxDrawdownPercent(e.target.value)} />
          </label>
          <label>
            Stop-loss points
            <input type="number" min="0.01" step="0.01" value={stopLossPoints} onChange={e => setStopLossPoints(e.target.value)} />
          </label>
          <label>
            Take-profit points
            <input type="number" min="0.01" step="0.01" value={takeProfitPoints} onChange={e => setTakeProfitPoints(e.target.value)} />
          </label>
          <label className="checkbox-line">
            <input type="checkbox" checked={emergencyStop} onChange={e => setEmergencyStop(e.target.checked)} />
            Activate global emergency stop.
          </label>
          <button className="primary-btn" onClick={save}>
            <ShieldCheck size={17} />
            Save risk limits
          </button>
        </Panel>
        <Panel>
          <h2>Calculated limits</h2>
          <div className="proposal-value">
            <span>Available balance</span>
            <strong>{formatNumber(available)} {balance.currency}</strong>
          </div>
          <div className="proposal-value">
            <span>Maximum risk per trade</span>
            <strong>{formatNumber(riskAmount)} {balance.currency}</strong>
          </div>
          <div className="proposal-value">
            <span>Maximum exposure</span>
            <strong>{formatNumber(exposureLimit)} {balance.currency}</strong>
          </div>
          <div className="proposal-value">
            <span>Calculated position size</span>
            <strong>{formatNumber(positionSize)}</strong>
          </div>
          <div className="proposal-value">
            <span>Risk/reward ratio</span>
            <strong>1 : {formatNumber(riskReward)}</strong>
          </div>
          <div className="proposal-value">
            <span>Emergency stop</span>
            <strong>{emergencyStop ? "ACTIVE" : "INACTIVE"}</strong>
          </div>
        </Panel>
      </div>
    </>
  );
}

export function AccountPage({
  accounts,
  selectedAccountId,
  onSelectAccount,
  balance,
  authState,
  onDisconnect,
}) {
  const selected = accounts.find(
    account => accountId(account) === selectedAccountId
  );
  return (
    <>
      <PageHeader
        eyebrow="DERIV ACCOUNT"
        title="Deriv Account"
        description="Actual account information, balance and connection status."
        action={
          <button className="primary-btn" onClick={onDisconnect}>
            <LogOut size={17} />
            Disconnect
          </button>
        }
      />
      <Panel>
        <h2>Account selection</h2>
        {accounts.length ? (
          <select value={selectedAccountId} onChange={e => onSelectAccount(e.target.value)}>
            {accounts.map(account => (
              <option key={accountId(account)} value={accountId(account)}>
                {accountLabel(account)} — {accountType(account)} — {account?.currency || ""}
              </option>
            ))}
          </select>
        ) : (
          <div className="empty-state">No accounts returned by Deriv.</div>
        )}
      </Panel>
      <div className="analysis-grid">
        <AnalysisCard title="Account ID" value={selectedAccountId || "—"} />
        <AnalysisCard title="Account type" value={selected ? accountType(selected) : "—"} />
        <AnalysisCard title="Balance" value={`${formatNumber(balance.amount)} ${balance.currency}`} />
        <AnalysisCard title="Connection" value={authState} />
      </div>
    </>
  );
}

export function SettingsPage({
  settings,
  onSave,
  onDisconnect,
}) {
  const [draft, setDraft] = useState(settings);
  const [saved, setSaved] = useState("");

  useEffect(() => setDraft(settings), [settings]);

  function update(group, key, value) {
    setDraft(current => ({
      ...current,
      [group]: {
        ...(current[group] || {}),
        [key]: value,
      },
    }));
  }

  function save() {
    onSave(draft);
    setSaved("Settings saved.");
  }

  return (
    <>
      <PageHeader
        eyebrow="PREFERENCES"
        title="Settings"
        description="Save and restore account, trading, scanner, notification and security preferences."
      />
      <div className="settings-grid">
        <Panel>
          <h2><Wallet size={18} /> Account preferences</h2>
          <label>
            Preferred account type
            <select value={draft.accountPreferences?.preferredType || "demo"} onChange={e => update("accountPreferences", "preferredType", e.target.value)}>
              <option value="demo">Demo</option>
              <option value="real">Real</option>
            </select>
          </label>
          <label>
            Remember selected account
            <select value={draft.accountPreferences?.rememberAccount || "yes"} onChange={e => update("accountPreferences", "rememberAccount", e.target.value)}>
              <option value="yes">Yes</option>
              <option value="no">No</option>
            </select>
          </label>
        </Panel>
        <Panel>
          <h2><Settings size={18} /> Trading preferences</h2>
          <label>
            Default stake
            <input type="number" min="0.01" value={draft.tradingPreferences?.defaultStake || "10"} onChange={e => update("tradingPreferences", "defaultStake", e.target.value)} />
          </label>
          <label>
            Confirmation required
            <select value={draft.tradingPreferences?.confirmation || "required"} onChange={e => update("tradingPreferences", "confirmation", e.target.value)}>
              <option value="required">Required</option>
              <option value="none">None</option>
            </select>
          </label>
        </Panel>
        <Panel>
          <h2><Radar size={18} /> Scanner preferences</h2>
          <label>
            Default timeframe
            <select value={draft.scannerSettings?.timeframe || "60"} onChange={e => update("scannerSettings", "timeframe", e.target.value)}>
              <option value="60">1 minute</option>
              <option value="300">5 minutes</option>
              <option value="900">15 minutes</option>
              <option value="3600">1 hour</option>
            </select>
          </label>
          <label>
            Minimum confidence
            <input type="number" min="0" max="100" value={draft.scannerSettings?.minConfidence || "40"} onChange={e => update("scannerSettings", "minConfidence", e.target.value)} />
          </label>
        </Panel>
        <Panel>
          <h2><LifeBuoy size={18} /> Notifications</h2>
          <label className="checkbox-line">
            <input type="checkbox" checked={draft.notificationSettings?.browserAlerts || false} onChange={e => update("notificationSettings", "browserAlerts", e.target.checked)} />
            Enable browser alerts.
          </label>
          <button className="secondary-btn" onClick={() => Notification.requestPermission()}>
            Request notification permission
          </button>
        </Panel>
        <Panel>
          <h2><Lock size={18} /> Security</h2>
          <p>Disconnect removes the server-side session and browser cookie.</p>
          <button className="primary-btn" onClick={onDisconnect}>
            <LogOut size={17} />
            Disconnect Deriv
          </button>
        </Panel>
      </div>
      <button className="primary-btn" onClick={save}>Save settings</button>
      {saved && <div className="notice">{saved}</div>}
    </>
  );
}

export function HelpPage() {
  const [copied, setCopied] = useState(false);
  const supportText =
    "Orriah FX support request\n\nDescribe the issue, page, browser and exact error message.";

  async function copyRequest() {
    await navigator.clipboard.writeText(supportText);
    setCopied(true);
  }

  return (
    <>
      <PageHeader
        eyebrow="DOCUMENTATION"
        title="Help Center"
        description="Instructions, FAQs and troubleshooting for every Orriah FX section."
      />
      <div className="help-grid">
        <Panel>
          <h2><CircleHelp size={18} /> How to use Orriah FX</h2>
          <ol>
            <li>Connect Deriv and select a demo account.</li>
            <li>Review account balance and open positions.</li>
            <li>Use Scanner or Charts to analyze actual candles.</li>
            <li>Request a proposal before manual trading.</li>
            <li>Confirm the trade and review the actual result.</li>
            <li>Use Risk Manager limits before real-money trading.</li>
          </ol>
        </Panel>
        <Panel>
          <h2>Frequently asked questions</h2>
          <details>
            <summary>Why does an account show disconnected?</summary>
            <p>Reconnect Deriv or verify that the OAuth session has not expired.</p>
          </details>
          <details>
            <summary>Why does a proposal fail?</summary>
            <p>The symbol, contract type, duration or stake may not be supported by Deriv.</p>
          </details>
          <details>
            <summary>Are backtests actual trades?</summary>
            <p>No. Backtests only analyze historical candle data and never purchase contracts.</p>
          </details>
        </Panel>
        <Panel>
          <h2><LifeBuoy size={18} /> Support</h2>
          <p>Copy a support request and send it to your configured support channel.</p>
          <button className="primary-btn" onClick={copyRequest}>
            {copied ? "Copied" : "Copy support request"}
          </button>
          <a className="secondary-btn" href="https://deriv.com/contact-us" target="_blank" rel="noreferrer">
            Deriv official support
          </a>
        </Panel>
      </div>
    </>
  );
}

export function extractAccountList(payload) {
  return extractAccounts(payload);
}

export function extractOpenContracts(payload) {
  return extractPortfolio(payload);
}

export function extractTransactions(payload) {
  return extractHistory(payload);
}

export function extractAccountBalance(payload) {
  return extractBalance(payload);
}
