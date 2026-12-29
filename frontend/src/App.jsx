import React, { useEffect, useRef, useState } from "react";
import {
  Activity,
  BarChart3,
  Bot,
  CandlestickChart,
  CircleHelp,
  Gauge,
  LayoutDashboard,
  Menu,
  Radar,
  Settings,
  ShieldCheck,
  Wallet,
} from "lucide-react";
import {
  AccountPage,
  BotBuilderPage,
  ChartsPage,
  DashboardPage,
  HelpPage,
  ManualTradingPage,
  RiskManagerPage,
  ScannerPage,
  SettingsPage,
  TradeMonitorPage,
  extractAccountBalance,
  extractAccountList,
  extractOpenContracts,
  extractTransactions,
} from "./components/PlatformPages";
import {
  DerivSocket,
  derivApi,
} from "./services/deriv";
import {
  accountId,
  accountType,
  selectValidAccount,
} from "./lib/account";
import {
  isAuthenticatedSession,
} from "./lib/session";

const API = "";
const OAUTH_FRONTEND =
  window.location.origin === "http://localhost:5173"
    ? "local"
    : "production";
const PUBLIC_WS =
  "wss://api.derivws.com/trading/v1/options/ws/public";

const nav = [
  ["Dashboard", LayoutDashboard],
  ["Pro Scanner", Radar],
  ["Charts", CandlestickChart],
  ["Manual Trading", Activity],
  ["Bot Builder", Bot],
  ["Trade Monitor", BarChart3],
  ["Risk Manager", ShieldCheck],
  ["Deriv Account", Wallet],
];

export default function App() {
  const [page, setPage] = useState("Dashboard");
  const [connected, setConnected] = useState(false);
  const [sessionVerified, setSessionVerified] =
    useState(false);
  const [loading, setLoading] = useState(true);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [notice, setNotice] = useState("");
  const [accounts, setAccounts] = useState([]);
  const [selectedAccountId, setSelectedAccountId] =
    useState(
      localStorage.getItem("orriah_account") || ""
    );
  const [balance, setBalance] = useState({
    amount: null,
    currency: "",
  });
  const [portfolio, setPortfolio] = useState([]);
  const [history, setHistory] = useState([]);
  const [authState, setAuthState] =
    useState("Disconnected");
  const [settings, setSettings] = useState({});
  const [accountDiscoveryDone, setAccountDiscoveryDone] =
    useState(false);
  const [publicSocket, setPublicSocket] =
    useState(null);
  const [publicStatus, setPublicStatus] =
    useState("Connecting");
  const [symbols, setSymbols] = useState([]);
  const [marketStatus, setMarketStatus] =
    useState("Connecting");
  const [marketQuote, setMarketQuote] =
    useState(null);
  const [marketTime, setMarketTime] =
    useState("Waiting for first quote...");

  const authSocketRef = useRef(null);
  const publicSocketRef = useRef(null);
  const selectedAccountRef = useRef("");

  useEffect(() => {
    selectedAccountRef.current = selectedAccountId;
  }, [selectedAccountId]);

  function handleAuthMessage(message) {
    if (message.balance) {
      setBalance(extractAccountBalance(message));
    }
    if (message.portfolio) {
      setPortfolio(
        extractOpenContracts(message)
      );
    }
    if (message.proposal_open_contract) {
      const contract =
        message.proposal_open_contract;
      const contractId =
        contract.contract_id ||
        contract.contractId;
      setPortfolio(current =>
        current.some(
          item =>
            (item.contract_id ||
              item.contractId) === contractId
        )
          ? current.map(item =>
              (item.contract_id ||
                item.contractId) === contractId
                ? { ...item, ...contract }
                : item
            )
          : [...current, contract]
      );
    }
    if (message.statement) {
      setHistory(
        extractTransactions(message)
      );
    }
    if (message.transaction) {
      setHistory(current => [
        message.transaction,
        ...current,
      ].slice(0, 100));
    }
    if (message.buy) {
      setNotice(
        "Deriv purchase response received."
      );
    }
    if (message.sell) {
      setNotice(
        "Deriv sell/close response received."
      );
    }
  }

  async function refreshSession() {
    try {
      const data = await derivApi.session();
      const authenticated =
        isAuthenticatedSession(data);
      setSessionVerified(authenticated);
      setConnected(false);
      if (!authenticated) {
        setAccounts([]);
        setSessionVerified(false);
        setSelectedAccountId("");
        setBalance({
          amount: null,
          currency: "",
        });
        setPortfolio([]);
        setHistory([]);
        setAuthState("Disconnected");
        setAccountDiscoveryDone(false);
        localStorage.removeItem(
          "orriah_account"
        );
        setNotice(
          data.connected === true
            ? "Deriv session has expired."
            : "Deriv session is not connected."
        );
      }
    } catch (error) {
      setConnected(false);
      setSessionVerified(false);
      setAccounts([]);
      setSelectedAccountId("");
      setBalance({
        amount: null,
        currency: "",
      });
      setPortfolio([]);
      setHistory([]);
      setAuthState("Disconnected");
      setAccountDiscoveryDone(false);
      localStorage.removeItem(
        "orriah_account"
      );
      setNotice(error.message);
    } finally {
      setLoading(false);
    }
  }

  async function loadAccounts(preferredSettings = {}) {
    try {
      const data = await derivApi.accounts();
      const next = extractAccountList(data);
      setAccounts(next);
      const preferredType =
        preferredSettings.accountPreferences
          ?.preferredType || "demo";
      const validId = selectValidAccount(
        next,
        selectedAccountRef.current,
        preferredType
      );
      setSelectedAccountId(validId);
      if (
        validId &&
        preferredSettings.accountPreferences
          ?.rememberAccount !== "no"
      ) {
        localStorage.setItem(
          "orriah_account",
          validId
        );
      } else {
        localStorage.removeItem(
          "orriah_account"
        );
      }
    } catch (error) {
      setNotice(error.message);
      setAccounts([]);
      setSelectedAccountId("");
      setBalance({
        amount: null,
        currency: "",
      });
      setPortfolio([]);
      setHistory([]);
      setAuthState("Error");
      localStorage.removeItem(
        "orriah_account"
      );
    } finally {
      setAccountDiscoveryDone(true);
    }
  }

  async function loadSettings() {
    try {
      const data = await derivApi.settings();
      setSettings(data);
      return data;
    } catch (error) {
      setNotice(error.message);
    }
  }

  async function connectAccount(id) {
    if (!id) return;
    authSocketRef.current?.close();
    setAuthState("Connecting");
    setConnected(false);
    setBalance({ amount: null, currency: "" });
    setPortfolio([]);
    setHistory([]);

    try {
      const otp = await derivApi.otp(id);
      const socket = new DerivSocket(
        otp.url,
        state => {
          setAuthState(state);
          if (
            state === "Reconnecting" &&
            selectedAccountRef.current
          ) {
            setTimeout(
              () =>
                connectAccount(
                  selectedAccountRef.current
                ),
              1000
            );
            socket.accountId = selectedAccountRef.current;
          }
        },
        handleAuthMessage
      );
      authSocketRef.current = socket;
      await socket.connect();

      const balanceResponse =
        await socket.request({
          balance: 1,
          subscribe: 1,
        });
      const accountBalance =
        extractAccountBalance(balanceResponse);
      const verifiedBalance =
        Number.isFinite(Number(accountBalance.amount)) &&
        accountBalance.currency;
      if (!verifiedBalance) {
        throw new Error(
          "Deriv did not return a valid account balance."
        );
      }
      setBalance(accountBalance);
      setConnected(true);

      try {
        const portfolioResponse =
          await socket.request({
            portfolio: 1,
          });
        setPortfolio(
          extractOpenContracts(portfolioResponse)
        );

        const openContracts =
          extractOpenContracts(portfolioResponse);
        await Promise.all(
          openContracts
            .filter(contract =>
              contract.contract_id ||
              contract.contractId
            )
            .map(contract =>
            socket.subscribe(
              {
                proposal_open_contract: 1,
                contract_id:
                  contract.contract_id ||
                  contract.contractId,
                subscribe: 1,
              },
              handleAuthMessage
            )
            )
        );
      } catch (error) {
        setNotice(error.message);
      }

      try {
        const historyResponse =
          await socket.request({
            statement: 1,
            limit: 50,
          });
        setHistory(
          extractTransactions(historyResponse)
        );
      } catch (error) {
        setNotice(error.message);
      }
    } catch (error) {
      setConnected(false);
      setAuthState("Error");
      setNotice(error.message);
    }
  }

  useEffect(() => {
    const params = new URLSearchParams(
      window.location.search
    );
    if (
      params.get("connection") === "success"
    ) {
      setNotice(
        "Deriv authorization completed. Checking your session…"
      );
    }
    if (
      params.get("connection") === "denied"
    ) {
      setNotice(
        "Deriv authorization was cancelled."
      );
    }
    if (params.has("connection")) {
      window.history.replaceState(
        {},
        "",
        window.location.pathname
      );
    }
    refreshSession();
  }, []);

  useEffect(() => {
    if (sessionVerified) {
      setAccountDiscoveryDone(false);
      loadSettings().then(data =>
        loadAccounts(data)
      );
    }
  }, [sessionVerified]);

  useEffect(() => {
    if (
      sessionVerified &&
      accountDiscoveryDone &&
      selectedAccountId
    ) {
      connectAccount(selectedAccountId);
    }
  }, [
    sessionVerified,
    accountDiscoveryDone,
    selectedAccountId,
  ]);

  useEffect(() => {
    let active = true;
    let reconnectTimer;

    function connectPublic() {
      if (!active) return;
      const socket = new DerivSocket(
        PUBLIC_WS,
        state => {
          setPublicStatus(state);
          if (
            state === "Reconnecting" &&
            active
          ) {
            reconnectTimer = setTimeout(
              connectPublic,
              1000
            );
          }
        },
        message => {
          if (message.active_symbols) {
            setSymbols(message.active_symbols);
          }
        }
      );
      publicSocketRef.current = socket;
      setPublicSocket(socket);
      socket.connect()
        .then(() =>
          socket.request({
            active_symbols: "brief",
          })
        )
        .catch(error => {
          if (active) {
            setNotice(error.message);
          }
        });
    }

    connectPublic();

    return () => {
      active = false;
      clearTimeout(reconnectTimer);
      publicSocketRef.current?.close();
    };
  }, []);

  useEffect(() => {
    let socket;
    let reconnectTimer;
    let retryDelay = 1000;
    let active = true;

    function connectMarket() {
      if (!active) return;
      setMarketStatus("Connecting");
      socket = new WebSocket(PUBLIC_WS);

      socket.onopen = () => {
        retryDelay = 1000;
        socket.send(JSON.stringify({
          ticks: "R_100",
          subscribe: 1,
        }));
      };

      socket.onmessage = event => {
        try {
          const data = JSON.parse(event.data);
          if (data.error) {
            setMarketStatus("Error");
            return;
          }
          if (data.tick) {
            setMarketQuote(data.tick.quote);
            setMarketTime(
              new Date(
                data.tick.epoch * 1000
              ).toLocaleString()
            );
            setMarketStatus("Live");
          }
        } catch {
          setMarketStatus("Error");
        }
      };

      socket.onerror = () => {
        setMarketStatus("Error");
      };

      socket.onclose = () => {
        if (!active) return;
        setMarketStatus("Reconnecting");
        reconnectTimer = setTimeout(
          connectMarket,
          retryDelay
        );
        retryDelay = Math.min(
          retryDelay * 2,
          15000
        );
      };
    }

    connectMarket();

    return () => {
      active = false;
      clearTimeout(reconnectTimer);
      socket?.close();
    };
  }, []);

  function connect() {
    window.location.href =
      `${API}/oauth/start?frontend=${OAUTH_FRONTEND}`;
  }

  async function disconnect() {
    authSocketRef.current?.close();
    try {
      await derivApi.logout();
      setSessionVerified(false);
      setConnected(false);
      setAccounts([]);
      setSelectedAccountId("");
      setBalance({
        amount: null,
        currency: "",
      });
      setPortfolio([]);
      setHistory([]);
      setAuthState("Disconnected");
      setAccountDiscoveryDone(false);
      setNotice(
        "Deriv session disconnected."
      );
      localStorage.removeItem(
        "orriah_account"
      );
    } catch (error) {
      setNotice(error.message);
    }
  }

  function selectAccount(id) {
    setSelectedAccountId(id);
    if (
      settings.accountPreferences
        ?.rememberAccount === "no"
    ) {
      localStorage.removeItem(
        "orriah_account"
      );
    } else {
      localStorage.setItem(
        "orriah_account",
        id
      );
    }
  }

  async function saveSettings(patch) {
    const next = {
      ...settings,
      ...patch,
    };
    try {
      const saved = await derivApi.saveSettings(next);
      setSettings(saved);
      if (
        saved.accountPreferences
          ?.rememberAccount === "no"
      ) {
        localStorage.removeItem(
          "orriah_account"
        );
      }
      setNotice("Settings saved.");
    } catch (error) {
      setNotice(error.message);
    }
  }

  async function saveBotState(botState) {
    await saveSettings({ botState });
  }

  async function executeTrade(trade) {
    return derivApi.trade(trade);
  }

  function notify(message) {
    if (
      "Notification" in window &&
      Notification.permission === "granted"
    ) {
      new Notification("Orriah FX", {
        body: message,
      });
    }
  }

  const selectedAccount =
    accounts.find(
      account =>
        accountId(account) === selectedAccountId
    );
  const currentAccountType =
    selectedAccount
      ? accountType(selectedAccount)
      : "demo";

  function renderPage() {
    switch (page) {
      case "Dashboard":
        return (
          <DashboardPage
            connected={connected}
            authState={authState}
            accounts={accounts}
            selectedAccountId={selectedAccountId}
            onSelectAccount={selectAccount}
            balance={balance}
            portfolio={portfolio}
            history={history}
            marketStatus={marketStatus}
            marketQuote={marketQuote}
            marketTime={marketTime}
            onConnect={connect}
            onDisconnect={disconnect}
          />
        );
      case "Pro Scanner":
        return (
          <ScannerPage
            publicSocket={publicSocket}
            symbols={symbols}
            onNotify={notify}
          />
        );
      case "Charts":
        return (
          <ChartsPage
            publicSocket={publicSocket}
            symbols={symbols}
          />
        );
      case "Manual Trading":
        return (
          <ManualTradingPage
            symbols={symbols}
            authSocket={authSocketRef.current}
            balance={balance}
            accountType={currentAccountType}
            selectedAccountId={selectedAccountId}
            onTrade={executeTrade}
            onResult={() =>
              setNotice(
                "Actual Deriv purchase response received."
              )
            }
          />
        );
      case "Bot Builder":
        return (
          <BotBuilderPage
            symbols={symbols}
            publicSocket={publicSocket}
            authSocket={authSocketRef.current}
            balance={balance}
            accountType={currentAccountType}
            selectedAccountId={selectedAccountId}
            settings={settings}
            onSaveState={saveBotState}
            onTrade={executeTrade}
          />
        );
      case "Trade Monitor":
        return (
          <TradeMonitorPage
            portfolio={portfolio}
            history={history}
            authSocket={authSocketRef.current}
            onClose={() =>
              setNotice(
                "Actual Deriv close response received."
              )
            }
          />
        );
      case "Risk Manager":
        return (
          <RiskManagerPage
            balance={balance}
            settings={settings}
            onSave={saveSettings}
          />
        );
      case "Deriv Account":
        return (
          <AccountPage
            accounts={accounts}
            selectedAccountId={selectedAccountId}
            onSelectAccount={selectAccount}
            balance={balance}
            authState={authState}
            onDisconnect={disconnect}
          />
        );
      case "Settings":
        return (
          <SettingsPage
            settings={settings}
            onSave={saveSettings}
            onDisconnect={disconnect}
          />
        );
      case "Help Center":
        return <HelpPage />;
      default:
        return null;
    }
  }

  return (
    <div className="app-shell">
      <aside className={`sidebar ${mobileOpen ? "open" : ""}`}>
        <div className="brand">
          <div className="brand-mark">O<span>FX</span></div>
          <div>
            <strong>Orriah FX</strong>
            <small>Market analyser</small>
          </div>
        </div>
        <div className="nav-label">WORKSPACE</div>
        <nav>
          {nav.map(([name, Icon]) => (
            <button
              key={name}
              className={`nav-item ${page === name ? "active" : ""}`}
              onClick={() => {
                setPage(name);
                setMobileOpen(false);
              }}
            >
              <Icon size={18} />
              <span>{name}</span>
              {name === "Pro Scanner" && <i className="live-dot" />}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="secure-note">
            <ShieldCheck size={17} />
            <span>Secure Deriv connection</span>
          </div>
          <button
            className="nav-item"
            onClick={() => setPage("Settings")}
          >
            <Settings size={18} />
            Settings
          </button>
          <button
            className="nav-item"
            onClick={() => setPage("Help Center")}
          >
            <CircleHelp size={18} />
            Help centre
          </button>
        </div>
      </aside>

      <main className="main">
        <header className="topbar">
          <button
            className="mobile-menu"
            onClick={() =>
              setMobileOpen(!mobileOpen)
            }
          >
            <Menu />
          </button>
          <div className="crumb">
            Workspace <span>/</span> <b>{page}</b>
          </div>
          <div className="top-actions">
            <div className="connection">
              <i
                className={
                  connected
                    ? "live-dot"
                    : "offline-dot"
                }
              />
              {loading
                ? "Checking…"
                : connected
                  ? "Deriv connected"
                  : "Not connected"}
            </div>
            <div className="avatar">V</div>
          </div>
        </header>

        <section className="content">
          {notice && (
            <div className="notice">{notice}</div>
          )}
          {renderPage()}
          <footer>
            Orriah FX <span>•</span> Market analyser.
            <span>•</span> DERIV CONNECTION FOUNDATION
          </footer>
        </section>
      </main>
    </div>
  );
}
