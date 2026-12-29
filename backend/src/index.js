import {
  evaluateRisk,
  normalizeRiskSettings,
  safeSettings,
  validateTradeRequest,
} from "./lib.js";

const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      ...headers,
    },
  });

const cookieValue = (request, name) => {
  const cookie = request.headers.get("Cookie") || "";
  const part = cookie
    .split(";")
    .map(v => v.trim())
    .find(v => v.startsWith(`${name}=`));

  return part ? part.slice(name.length + 1) : null;
};
const randomToken = (bytes = 32) => {
  const data = new Uint8Array(bytes);
  crypto.getRandomValues(data);

  return Array.from(data, b =>
    b.toString(16).padStart(2, "0")
  ).join("");
};

const LOCAL_FRONTEND_URL = "http://localhost:5173";
const TOKEN_PATTERN = /^[a-f0-9]{64}$/;
const ACCOUNT_ID_PATTERN = /^[A-Za-z0-9_-]{3,64}$/;
const DERIV_API = "https://api.derivws.com";
const HANDOFF_PATTERN = /^[a-f0-9]{64}$/;

export class OauthHandoff {
  constructor(state, env) {
    this.state = state;
    this.env = env;
  }

  async fetch(request) {
    const url = new URL(request.url);
    const action = url.pathname;

    if (action === "/put") {
      const value = await request.json();
      await this.state.storage.put(
        "handoff",
        value
      );
      return json({ ok: true });
    }

    if (action === "/consume") {
      const body = await request.json();
      const bindingHash = body.bindingHash;
      if (!HANDOFF_PATTERN.test(bindingHash)) {
        return json(
          { error: "OAuth handoff expired or invalid." },
          400
        );
      }

      const value =
        await this.state.storage.transaction(
          async transaction => {
            const stored =
              await transaction.get("handoff");
            if (!stored) {
              return null;
            }

            if (
              stored.expiresAt <= Date.now() ||
              !HANDOFF_PATTERN.test(
                stored.sessionId
              )
            ) {
              await transaction.delete("handoff");
              return null;
            }

            if (
              stored.bindingHash !== bindingHash
            ) {
              return null;
            }

            await transaction.delete("handoff");
            return stored;
          }
        );

      if (!value) {
        return json(
          { error: "OAuth handoff expired or invalid." },
          400
        );
      }

      return json({
        sessionId: value.sessionId,
        expiresAt: value.sessionExpiresAt,
      });
    }

    return json({ error: "Not found" }, 404);
  }
}

async function putHandoff(env, transfer, value) {
  const id =
    env.OAUTH_HANDOFFS.idFromName(transfer);
  const stub =
    env.OAUTH_HANDOFFS.get(id);
  const response = await stub.fetch(
    "https://handoff/put",
    {
      method: "POST",
      headers: {
        "content-type": "application/json",
      },
      body: JSON.stringify(value),
    }
  );
  if (!response.ok) {
    throw new Error(
      "Could not store OAuth handoff."
    );
  }
}

async function consumeHandoff(
  env,
  transfer,
  bindingHash
) {
  const id =
    env.OAUTH_HANDOFFS.idFromName(transfer);
  const stub =
    env.OAUTH_HANDOFFS.get(id);
  const response = await stub.fetch(
    "https://handoff/consume",
    {
      method: "POST",
      headers: {
        "content-type": "application/json",
      },
      body: JSON.stringify({ bindingHash }),
    }
  );
  const data = await response.json();
  if (!response.ok) {
    return null;
  }

  return data;
}

function parseStoredJson(raw) {
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function frontendUrlForKey(env, key) {
  if (key === "local") return LOCAL_FRONTEND_URL;
  if (key === "production") return env.FRONTEND_URL;

  return null;
}

const base64url = bytes =>
  btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");

async function pkceChallenge(verifier) {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(verifier)
  );

  return base64url(digest);
}

function corsHeaders(env, request) {
  const origin = request.headers.get("Origin");
  const allowedOrigins = new Set([
    env.FRONTEND_URL,
    LOCAL_FRONTEND_URL,
  ]);

  return {
    "Access-Control-Allow-Origin":
      allowedOrigins.has(origin) ? origin : "null",
    "Access-Control-Allow-Credentials": "true",
    "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Vary": "Origin",
  };
}

async function sessionForRequest(request, env) {
  const sessionId = cookieValue(
    request,
    "orriah_session"
  );

  if (!sessionId || !TOKEN_PATTERN.test(sessionId)) {
    return null;
  }

  const raw = await env.SESSIONS.get(
    `session:${sessionId}`
  );

  if (!raw) return null;

  const session = parseStoredJson(raw);

  if (
    !session ||
    !session.accessToken ||
    typeof session.accessToken !== "string" ||
    session.accessToken.length < 16 ||
    !Number.isFinite(session.expiresAt) ||
    session.expiresAt <= Date.now()
  ) {
    await env.SESSIONS.delete(
      `session:${sessionId}`
    );
    return null;
  }

  return { sessionId, session };
}

async function derivFetch(session, path, options = {}) {
  const response = await fetch(
    `${DERIV_API}${path}`,
    {
      ...options,
      headers: {
        Authorization: `Bearer ${session.accessToken}`,
        "content-type": "application/json",
        ...options.headers,
      },
    }
  );

  let data;

  try {
    data = await response.json();
  } catch {
    return {
      ok: false,
      status: 502,
      data: {
        error: "Deriv returned an invalid response.",
      },
    };
  }

  return {
    ok: response.ok,
    status: response.status,
    data,
  };
}

class DerivWorkerSocket {
  constructor(socket) {
    this.socket = socket;
    this.pending = new Map();
    this.nextId = 1;
    this.closed = false;

    socket.addEventListener("message", event => {
      let message;
      try {
        message = JSON.parse(event.data);
      } catch {
        return;
      }

      const pending = this.pending.get(message.req_id);
      if (!pending) return;
      this.pending.delete(message.req_id);

      if (message.error) {
        pending.reject(
          new Error(
            message.error.message ||
              "Deriv WebSocket request failed."
          )
        );
        return;
      }

      pending.resolve(message);
    });

    socket.addEventListener("close", () => {
      this.closed = true;
      for (const pending of this.pending.values()) {
        pending.reject(
          new Error("Deriv WebSocket closed.")
        );
      }
      this.pending.clear();
    });
  }

  request(payload, timeoutMs = 15000) {
    const req_id = this.nextId++;

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(req_id);
        reject(new Error("Deriv request timed out."));
      }, timeoutMs);

      this.pending.set(req_id, {
        resolve: value => {
          clearTimeout(timer);
          resolve(value);
        },
        reject: error => {
          clearTimeout(timer);
          reject(error);
        },
      });

      this.socket.send(
        JSON.stringify({ ...payload, req_id })
      );
    });
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    this.socket.close();
  }
}

async function openDerivSocket(url) {
  const response = await fetch(url, {
    headers: {
      Upgrade: "websocket",
    },
  });

  if (!response.webSocket) {
    throw new Error(
      "Deriv did not accept the WebSocket connection."
    );
  }

  response.webSocket.accept();
  return new DerivWorkerSocket(response.webSocket);
}

function accountList(payload) {
  if (Array.isArray(payload?.data)) return payload.data;
  if (Array.isArray(payload)) return payload;
  return [];
}

function portfolioContracts(payload) {
  return (
    payload?.portfolio?.contracts ||
    payload?.data?.portfolio?.contracts ||
    []
  );
}

function statementTransactions(payload) {
  return (
    payload?.statement?.transactions ||
    payload?.data?.statement?.transactions ||
    []
  );
}

function currentExposure(contracts) {
  return contracts.reduce((sum, contract) => {
    const value =
      Number(
        contract.buy_price ??
          contract.buyPrice ??
          contract.stake ??
          0
      );
    return sum + (Number.isFinite(value) ? value : 0);
  }, 0);
}

function dailyLoss(transactions) {
  const start =
    Math.floor(Date.now() / 1000 / 86400) * 86400;
  return transactions.reduce((sum, transaction) => {
    const epoch = Number(
      transaction.transaction_time ||
        transaction.date ||
        0
    );
    const amount = Number(transaction.amount || 0);
    if (
      epoch >= start &&
      Number.isFinite(amount) &&
      amount < 0
    ) {
      return sum + Math.abs(amount);
    }
    return sum;
  }, 0);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const cors = corsHeaders(env, request);

    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: cors,
      });
    }

    if (url.pathname === "/health") {
      return json(
        { status: "online", app: "Orriah FX" },
        200,
        cors
      );
    }

    if (!env.SESSIONS) {
      return json(
        { error: "Cloudflare KV binding SESSIONS is missing." },
        500,
        cors
      );
    }

    if (
      !env.DERIV_CLIENT_ID ||
      !env.DERIV_REDIRECT_URI ||
      !env.FRONTEND_URL
    ) {
      return json(
        { error: "Worker configuration is incomplete." },
        500,
        cors
      );
    }

    // DERIV OAUTH START
    if (url.pathname === "/oauth/start") {
      const frontendKey =
        url.searchParams.get("frontend") || "production";
      const frontendUrl = frontendUrlForKey(
        env,
        frontendKey
      );
      const bindingHash =
        url.searchParams.get("binding_hash");

      if (
        !frontendUrl ||
        !HANDOFF_PATTERN.test(bindingHash)
      ) {
        return json(
          { error: "Invalid frontend target." },
          400,
          cors
        );
      }

      const state = randomToken(24);
      const verifier = randomToken(48);
      const challenge = await pkceChallenge(verifier);

      await env.SESSIONS.put(
        `oauth:${state}`,
        JSON.stringify({
          verifier,
          createdAt: Date.now(),
          frontendKey,
          bindingHash,
        }),
        { expirationTtl: 600 }
      );

      const auth = new URL(
        "https://auth.deriv.com/oauth2/auth"
      );

      auth.search = new URLSearchParams({
        response_type: "code",
        client_id: env.DERIV_CLIENT_ID,
        redirect_uri: env.DERIV_REDIRECT_URI,
        scope: "trade",
        state,
        code_challenge: challenge,
        code_challenge_method: "S256",
      }).toString();

      return Response.redirect(auth.toString(), 302);
    }

    // DERIV OAUTH CALLBACK
    if (url.pathname === "/oauth/callback") {
      const code = url.searchParams.get("code");
      const state = url.searchParams.get("state");
      const error = url.searchParams.get("error");

      if (!state) {
        return new Response(
          "Missing OAuth state.",
          { status: 400 }
        );
      }

      const pendingRaw = await env.SESSIONS.get(
        `oauth:${state}`
      );

      if (!pendingRaw) {
        return new Response(
          "OAuth state expired or invalid. Please reconnect.",
          { status: 400 }
        );
      }

      const pending = parseStoredJson(pendingRaw);
      if (!pending) {
        return new Response(
          "OAuth state is invalid.",
          { status: 400 }
        );
      }
      const frontendKey =
        pending.frontendKey || "production";
      const frontendUrl = frontendUrlForKey(
        env,
        frontendKey
      );

      if (!frontendUrl) {
        return new Response(
          "OAuth frontend target is invalid.",
          { status: 400 }
        );
      }

      if (
        !HANDOFF_PATTERN.test(
          pending.bindingHash
        )
      ) {
        return new Response(
          "OAuth browser binding is invalid.",
          { status: 400 }
        );
      }

      await env.SESSIONS.delete(`oauth:${state}`);

      if (error) {
        return Response.redirect(
          `${frontendUrl}/?connection=denied`,
          302
        );
      }

      if (!code) {
        return new Response(
          "Missing OAuth code.",
          { status: 400 }
        );
      }

      const body = new URLSearchParams({
        grant_type: "authorization_code",
        client_id: env.DERIV_CLIENT_ID,
        code,
        code_verifier: pending.verifier,
        redirect_uri: env.DERIV_REDIRECT_URI,
      });

      const tokenResponse = await fetch(
        "https://auth.deriv.com/oauth2/token",
        {
          method: "POST",
          headers: {
            "content-type": "application/x-www-form-urlencoded",
          },
          body,
        }
      );

      let tokenData;

      try {
        tokenData = await tokenResponse.json();
      } catch {
        return new Response(
          "Deriv returned an invalid token response.",
          { status: 502 }
        );
      }

      if (!tokenResponse.ok || !tokenData.access_token) {
        return new Response(
          "Deriv token exchange failed. Please reconnect and check the registered callback URL.",
          { status: 502 }
        );
      }

      const sessionId = randomToken(32);
      const expiresIn = Number(tokenData.expires_in);

      if (!Number.isFinite(expiresIn) || expiresIn <= 0) {
        return new Response(
          "Deriv token response did not include a valid expires_in value.",
          { status: 502 }
        );
      }

      const sessionExpiresAt =
        Date.now() + expiresIn * 1000;

      await env.SESSIONS.put(
        `session:${sessionId}`,
        JSON.stringify({
          accessToken: tokenData.access_token,
          expiresAt: sessionExpiresAt,
          connectedAt: Date.now(),
        }),
        { expirationTtl: Math.max(60, expiresIn) }
      );

      const transferToken = randomToken(32);
      const transferExpiresAt =
        Date.now() + 60 * 1000;

      await putHandoff(env, transferToken, {
        sessionId,
        expiresAt: transferExpiresAt,
        sessionExpiresAt,
        bindingHash:
          pending.bindingHash,
      });

      const callbackUrl =
        frontendKey === "local"
          ? `${frontendUrl}/oauth/local/callback?transfer=${transferToken}`
          : `${frontendUrl}/oauth/callback?transfer=${transferToken}`;

      return Response.redirect(callbackUrl, 302);
    }

    // COMPLETE LOCAL OAUTH HANDOFF
    if (
      (url.pathname === "/api/oauth/handoff" ||
        url.pathname === "/api/local/session") &&
      request.method === "GET"
    ) {
      const transfer = url.searchParams.get("transfer");

      if (!transfer || !TOKEN_PATTERN.test(transfer)) {
        return json(
          { error: "Missing local OAuth transfer." },
          400,
          cors
        );
      }

      if (
        !env.OAUTH_HANDOFF_KEY ||
        request.headers.get("X-OAuth-Handoff-Key") !==
        env.OAUTH_HANDOFF_KEY
      ) {
        return json(
          { error: "OAuth handoff access denied." },
          403,
          cors
        );
      }

      const transferSession =
        await consumeHandoff(
          env,
          transfer,
          request.headers.get("X-OAuth-Binding")
        );

      if (!transferSession) {
        return json(
          { error: "Local OAuth transfer expired or invalid." },
          400,
          cors
        );
      }

      return json(
        {
          sessionId: transferSession.sessionId,
          expiresAt: transferSession.expiresAt,
        },
        200,
        cors
      );
    }

    // CHECK DERIV SESSION
    if (url.pathname === "/api/session") {
      const sessionId = cookieValue(
        request,
        "orriah_session"
      );

      if (!sessionId) {
        return json({ connected: false }, 200, cors);
      }

      const raw = await env.SESSIONS.get(
        `session:${sessionId}`
      );

      if (!raw) {
        return json({ connected: false }, 200, cors);
      }

      const session = parseStoredJson(raw);

      if (
        !session ||
        typeof session.accessToken !== "string" ||
        session.accessToken.length < 16 ||
        !Number.isFinite(session.expiresAt)
      ) {
        await env.SESSIONS.delete(
          `session:${sessionId}`
        );
        return json(
          { connected: false },
          200,
          cors
        );
      }

      if (session.expiresAt <= Date.now()) {
        await env.SESSIONS.delete(
          `session:${sessionId}`
        );

        return json(
          { connected: false, expired: true },
          200,
          cors
        );
      }

      return json(
        {
          connected: true,
          expiresAt: session.expiresAt,
        },
        200,
        cors
      );
    }

    // DERIV OPTIONS ACCOUNTS
    if (
      url.pathname === "/api/deriv/accounts" &&
      request.method === "GET"
    ) {
      const auth = await sessionForRequest(request, env);

      if (!auth) {
        return json(
          { error: "Deriv session is not connected." },
          401,
          cors
        );
      }

      const upstream = await derivFetch(
        auth.session,
        "/trading/v1/options/accounts"
      );

      if (!upstream.ok) {
        return json(
          {
            error:
              upstream.data?.errors?.[0]?.message ||
              "Unable to retrieve Deriv accounts.",
          },
          upstream.status,
          cors
        );
      }

      return json(upstream.data, 200, cors);
    }

    // DERIV AUTHENTICATED WEBSOCKET OTP
    if (
      url.pathname.startsWith(
        "/api/deriv/accounts/"
      ) &&
      url.pathname.endsWith("/otp") &&
      request.method === "POST"
    ) {
      const accountId = url.pathname
        .slice("/api/deriv/accounts/".length, -"/otp".length);

      if (!ACCOUNT_ID_PATTERN.test(accountId)) {
        return json(
          { error: "Invalid Deriv account ID." },
          400,
          cors
        );
      }

      const auth = await sessionForRequest(request, env);

      if (!auth) {
        return json(
          { error: "Deriv session is not connected." },
          401,
          cors
        );
      }

      const upstream = await derivFetch(
        auth.session,
        `/trading/v1/options/accounts/${encodeURIComponent(accountId)}/otp`,
        { method: "POST" }
      );

      if (!upstream.ok) {
        return json(
          {
            error:
              upstream.data?.errors?.[0]?.message ||
              "Unable to create the Deriv WebSocket OTP.",
          },
          upstream.status,
          cors
        );
      }

      const wsUrl =
        upstream.data?.data?.url ||
        upstream.data?.url;

      if (
        typeof wsUrl !== "string" ||
        !wsUrl.startsWith("wss://api.derivws.com/")
      ) {
        return json(
          { error: "Deriv returned an invalid WebSocket URL." },
          502,
          cors
        );
      }

      return json({ url: wsUrl }, 200, cors);
    }

    // USER SETTINGS
    if (
      url.pathname === "/api/settings" &&
      (request.method === "GET" ||
        request.method === "PUT")
    ) {
      const auth = await sessionForRequest(request, env);

      if (!auth) {
        return json(
          { error: "Deriv session is not connected." },
          401,
          cors
        );
      }

      const key = `settings:${auth.sessionId}`;

      if (request.method === "GET") {
        const raw = await env.SESSIONS.get(key);
        return json(
          parseStoredJson(raw) || {},
          200,
          cors
        );
      }

      let settings;

      try {
        settings = await request.json();
      } catch {
        return json(
          { error: "Invalid settings JSON." },
          400,
          cors
        );
      }

      const cleaned = safeSettings(settings);

      if (!cleaned) {
        return json(
          { error: "Invalid settings object." },
          400,
          cors
        );
      }

      await env.SESSIONS.put(
        key,
        JSON.stringify(cleaned),
        { expirationTtl: 60 * 60 * 24 * 365 }
      );

      return json(cleaned, 200, cors);
    }

    // RISK LIMIT GATE
    if (
      url.pathname === "/api/risk/check" &&
      request.method === "POST"
    ) {
      const auth = await sessionForRequest(request, env);

      if (!auth) {
        return json(
          { error: "Deriv session is not connected." },
          401,
          cors
        );
      }

      let requestData;

      try {
        requestData = await request.json();
      } catch {
        return json(
          { error: "Invalid risk request." },
          400,
          cors
        );
      }

      const settingsRaw = await env.SESSIONS.get(
        `settings:${auth.sessionId}`
      );
      const settings =
        parseStoredJson(settingsRaw) || {};
      const risk = evaluateRisk({
        stake: requestData.stake,
        balance: requestData.balance,
        currentExposure: requestData.currentExposure,
        dailyLoss: requestData.dailyLoss,
        drawdownPercent: requestData.drawdownPercent,
        riskSettings: settings.riskSettings,
      });

      return json(
        risk,
        200,
        cors
      );
    }

    // SERVER-MEDIATED DERIV TRADE
    if (
      url.pathname === "/api/deriv/trade" &&
      request.method === "POST"
    ) {
      const auth = await sessionForRequest(request, env);

      if (!auth) {
        return json(
          { error: "Deriv session is not connected." },
          401,
          cors
        );
      }

      let requestData;
      try {
        requestData = await request.json();
      } catch {
        return json(
          { error: "Invalid trade request." },
          400,
          cors
        );
      }

      const trade = validateTradeRequest(requestData);
      if (trade.error) {
        return json({ error: trade.error }, 400, cors);
      }

      const idempotencyKey =
        trade.idempotencyKey &&
        /^[A-Za-z0-9_-]{16,128}$/.test(
          trade.idempotencyKey
        )
          ? trade.idempotencyKey
          : "";

      if (idempotencyKey) {
        const existing = await env.SESSIONS.get(
          `trade:${auth.sessionId}:${idempotencyKey}`
        );
        if (existing) {
          const parsed = parseStoredJson(existing);
          if (parsed) {
          return json(
            parsed,
            200,
            cors
          );
          }
        }
      }

      const accountsResponse = await derivFetch(
        auth.session,
        "/trading/v1/options/accounts"
      );

      if (!accountsResponse.ok) {
        return json(
          {
            error:
              accountsResponse.data?.errors?.[0]?.message ||
              "Unable to verify the Deriv account.",
          },
          accountsResponse.status,
          cors
        );
      }

      const account = accountList(
        accountsResponse.data
      ).find(
        item =>
          item.account_id === trade.accountId
      );

      if (!account) {
        return json(
          { error: "Deriv account is not owned by this session." },
          403,
          cors
        );
      }

      if (
        account.status !== "active" ||
        account.currency !== trade.currency
      ) {
        return json(
          {
            error:
              "The selected account is inactive or its currency does not match.",
          },
          403,
          cors
        );
      }

      if (
        account.account_type === "real" &&
        !trade.realMoneyConfirmed
      ) {
        return json(
          {
            error:
              "Explicit real-money confirmation is required.",
          },
          403,
          cors
        );
      }

      const settingsRaw = await env.SESSIONS.get(
        `settings:${auth.sessionId}`
      );
      const settings =
        parseStoredJson(settingsRaw) || {};
      const riskSettings = normalizeRiskSettings(
        settings.riskSettings
      );

      const otpResponse = await derivFetch(
        auth.session,
        `/trading/v1/options/accounts/${encodeURIComponent(
          trade.accountId
        )}/otp`,
        { method: "POST" }
      );

      if (!otpResponse.ok) {
        return json(
          {
            error:
              otpResponse.data?.errors?.[0]?.message ||
              "Unable to create the Deriv trading connection.",
          },
          otpResponse.status,
          cors
        );
      }

      const wsUrl =
        otpResponse.data?.data?.url ||
        otpResponse.data?.url;

      if (
        typeof wsUrl !== "string" ||
        !wsUrl.startsWith("wss://api.derivws.com/")
      ) {
        return json(
          { error: "Deriv returned an invalid WebSocket URL." },
          502,
          cors
        );
      }

      let socket;
      try {
        socket = await openDerivSocket(wsUrl);

        const [balanceResponse, portfolioResponse, statementResponse] =
          await Promise.all([
            socket.request({ balance: 1 }),
            socket.request({ portfolio: 1 }),
            socket.request({
              statement: 1,
              action_type: "buy",
              date_from:
                Math.floor(Date.now() / 1000 / 86400) * 86400,
              limit: 999,
            }),
          ]);

        const balance =
          Number(
            balanceResponse.balance?.balance ??
              balanceResponse.data?.balance?.balance
          );
        const contracts = portfolioContracts(
          portfolioResponse
        );
        const transactions = statementTransactions(
          statementResponse
        );
        const exposure = currentExposure(contracts);
        const loss = dailyLoss(transactions);
        const risk = evaluateRisk({
          stake: trade.stake,
          balance,
          currentExposure: exposure,
          dailyLoss: loss,
          riskSettings,
        });

        if (!risk.allowed) {
          return json(
            {
              error: risk.reason,
              risk,
            },
            403,
            cors
          );
        }

        const proposalPayload = {
          proposal: 1,
          amount: trade.stake,
          basis: "stake",
          contract_type: trade.contractType,
          currency: trade.currency,
          duration: trade.duration,
          duration_unit: trade.durationUnit,
          underlying_symbol: trade.symbol,
        };

        if (
          trade.limitOrder &&
          ["MULTUP", "MULTDOWN"].includes(
            trade.contractType
          )
        ) {
          const stopLoss = Number(
            trade.limitOrder.stopLoss
          );
          const takeProfit = Number(
            trade.limitOrder.takeProfit
          );
          proposalPayload.limit_order = {};
          if (
            Number.isFinite(stopLoss) &&
            stopLoss > 0
          ) {
            proposalPayload.limit_order.stop_loss =
              stopLoss;
          }
          if (
            Number.isFinite(takeProfit) &&
            takeProfit > 0
          ) {
            proposalPayload.limit_order.take_profit =
              takeProfit;
          }
        }

        const proposalResponse = await socket.request(
          proposalPayload
        );
        const proposal =
          proposalResponse.proposal ||
          proposalResponse.data?.proposal;
        const proposalId = proposal?.id;
        const askPrice = Number(proposal?.ask_price);

        if (
          !proposalId ||
          !Number.isFinite(askPrice) ||
          askPrice <= 0
        ) {
          return json(
            {
              error:
                "Deriv did not return a valid proposal.",
            },
            502,
            cors
          );
        }

        const buyResponse = await socket.request({
          buy: proposalId,
          price: askPrice,
        });
        const result = {
          proposal,
          buy: buyResponse.buy,
          risk,
          account: {
            account_id: account.account_id,
            account_type: account.account_type,
            currency: account.currency,
          },
        };

        if (idempotencyKey) {
          await env.SESSIONS.put(
            `trade:${auth.sessionId}:${idempotencyKey}`,
            JSON.stringify(result),
            { expirationTtl: 60 * 60 * 24 }
          );
        }

        return json(result, 200, cors);
      } catch (error) {
        return json(
          {
            error:
              error instanceof Error
                ? error.message
                : "Deriv trading request failed.",
          },
          502,
          cors
        );
      } finally {
        socket?.close();
      }
    }

    // LOG OUT
    if (
      url.pathname === "/api/logout" &&
      request.method === "POST"
    ) {
      const sessionId = cookieValue(
        request,
        "orriah_session"
      );

      if (sessionId) {
        await env.SESSIONS.delete(
          `session:${sessionId}`
        );
      }

      return json(
        { connected: false },
        200,
        {
          ...cors,
          "Set-Cookie":
            "orriah_session=; HttpOnly; Secure; SameSite=None; Path=/; Max-Age=0",
        }
      );
    }

    return json(
      { error: "Not found" },
      404,
      cors
    );
  },
};
