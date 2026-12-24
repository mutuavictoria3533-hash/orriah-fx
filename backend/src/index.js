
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
  const allowed = env.FRONTEND_URL;

  return {
    "Access-Control-Allow-Origin":
      origin === allowed ? allowed : "null",
    "Access-Control-Allow-Credentials": "true",
    "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Vary": "Origin",
  };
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
      const state = randomToken(24);
      const verifier = randomToken(48);
      const challenge = await pkceChallenge(verifier);

      await env.SESSIONS.put(
        `oauth:${state}`,
        JSON.stringify({
          verifier,
          createdAt: Date.now(),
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

      await env.SESSIONS.delete(`oauth:${state}`);

      if (error) {
        return Response.redirect(
          `${env.FRONTEND_URL}/?connection=denied`,
          302
        );
      }

      if (!code) {
        return new Response(
          "Missing OAuth code.",
          { status: 400 }
        );
      }

      const pending = JSON.parse(pendingRaw);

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

      await env.SESSIONS.put(
        `session:${sessionId}`,
        JSON.stringify({
          accessToken: tokenData.access_token,
          expiresAt: Date.now() + expiresIn * 1000,
          connectedAt: Date.now(),
        }),
        { expirationTtl: Math.max(60, expiresIn) }
      );

      return new Response(null, {
        status: 302,
        headers: {
          Location: `${env.FRONTEND_URL}/?connection=success`,
          "Set-Cookie":
            `orriah_session=${sessionId}; HttpOnly; Secure; SameSite=None; Path=/; Max-Age=${expiresIn}`,
        },
      });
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

      const session = JSON.parse(raw);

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
