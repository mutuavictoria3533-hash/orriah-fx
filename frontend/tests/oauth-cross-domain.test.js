import test from "node:test";
import assert from "node:assert/strict";
import worker from "../../backend/src/index.js";
import {
  handleOAuthStart,
} from "../api/oauth/start.js";
import {
  handleOAuthCallback,
} from "../api/oauth/callback.js";

function createEnv() {
  const kv = new Map();
  const handoffs = new Map();
  const stub = {
    fetch: async (url, options) => {
      const path = new URL(url).pathname;
      if (path === "/put") {
        handoffs.set(
          "handoff",
          JSON.parse(options.body)
        );
        return new Response(
          JSON.stringify({ ok: true }),
          { status: 200 }
        );
      }

      const value =
        handoffs.get("handoff");
      const bindingHash =
        JSON.parse(options.body).bindingHash;
      if (
        !value ||
        value.bindingHash !== bindingHash ||
        value.expiresAt <= Date.now()
      ) {
        return new Response(
          JSON.stringify({ error: "invalid" }),
          { status: 400 }
        );
      }

      handoffs.delete("handoff");
      return new Response(
        JSON.stringify({
          sessionId: value.sessionId,
          expiresAt: value.sessionExpiresAt,
        }),
        { status: 200 }
      );
    },
  };

  return {
    SESSIONS: {
      get: async key => kv.get(key) || null,
      put: async (key, value) => {
        kv.set(key, value);
      },
      delete: async key => {
        kv.delete(key);
      },
    },
    OAUTH_HANDOFFS: {
      idFromName: () => "id",
      get: () => stub,
    },
    OAUTH_HANDOFF_KEY: "server-secret",
    DERIV_CLIENT_ID: "test-client",
    DERIV_REDIRECT_URI:
      "https://worker.test/oauth/callback",
    FRONTEND_URL:
      "https://orriah-fx.vercel.app",
    kv,
    handoffs,
  };
}

async function startCrossDomainFlow(env) {
  const start = await handleOAuthStart(
    new Request(
      "https://orriah-fx.vercel.app/oauth/start?frontend=production"
    ),
    {
      workerUrl: "https://worker.test",
    }
  );
  assert.equal(start.status, 302);

  const cookie =
    start.headers.get("Set-Cookie");
  const bindingRaw =
    cookie.match(
      /orriah_oauth_binding=([a-f0-9]{64})/
    )?.[1];
  assert.ok(bindingRaw);

  const workerStart =
    await worker.fetch(
      new Request(start.headers.get("Location")),
      env
    );
  assert.equal(workerStart.status, 302);

  const authUrl =
    workerStart.headers.get("Location");
  const state =
    new URL(authUrl).searchParams.get("state");
  assert.ok(state);

  return {
    bindingRaw,
    state,
  };
}

async function completeWorkerCallback(
  env,
  state
) {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async url => {
    assert.equal(
      url,
      "https://auth.deriv.com/oauth2/token"
    );
    return new Response(
      JSON.stringify({
        access_token: "fake-access-token",
        expires_in: 3600,
      }),
      { status: 200 }
    );
  };

  try {
    const response = await worker.fetch(
      new Request(
        `https://worker.test/oauth/callback?state=${state}&code=fake-code`
      ),
      env
    );
    assert.equal(
      response.status,
      302,
      await response.text()
    );
    return new URL(
      response.headers.get("Location")
    ).searchParams.get("transfer");
  } finally {
    globalThis.fetch = originalFetch;
  }
}

async function consumeFromVercel(
  env,
  transfer,
  bindingRaw
) {
  return handleOAuthCallback(
    new Request(
      `https://orriah-fx.vercel.app/oauth/callback?transfer=${transfer}`,
      {
        headers: bindingRaw
          ? {
              Cookie:
                `orriah_oauth_binding=${bindingRaw}`,
            }
          : {},
      }
    ),
    {
      workerUrl: "https://worker.test",
      handoffKey: "server-secret",
      fetchImpl: async (url, options) =>
        worker.fetch(
          new Request(url, {
            headers: options.headers,
          }),
          env
        ),
    }
  );
}

test("same browser completes Vercel-to-Worker OAuth flow", async () => {
  const env = createEnv();
  const flow =
    await startCrossDomainFlow(env);
  const transfer =
    await completeWorkerCallback(
      env,
      flow.state
    );

  const wrongBinding =
    await consumeFromVercel(
      env,
      transfer,
      "d".repeat(64)
    );
  assert.equal(wrongBinding.status, 400);

  const response =
    await consumeFromVercel(
      env,
      transfer,
      flow.bindingRaw
    );
  assert.equal(response.status, 302);
  assert.equal(
    response.headers.get("Location"),
    "/?connection=success"
  );
  assert.doesNotMatch(
    response.headers.get("Location"),
    /fake-access-token/
  );
  assert.doesNotMatch(
    response.headers.get("Set-Cookie"),
    /fake-access-token/
  );

  const replay =
    await consumeFromVercel(
      env,
      transfer,
      flow.bindingRaw
    );
  assert.equal(replay.status, 400);
});

test("cross-domain callback rejects missing binding", async () => {
  const env = createEnv();
  const flow =
    await startCrossDomainFlow(env);
  const transfer =
    await completeWorkerCallback(
      env,
      flow.state
    );
  const response =
    await consumeFromVercel(
      env,
      transfer,
      null
    );
  assert.equal(response.status, 400);
});

test("cross-domain callback rejects expired handoff", async () => {
  const env = createEnv();
  const flow =
    await startCrossDomainFlow(env);
  const transfer =
    await completeWorkerCallback(
      env,
      flow.state
    );

  const value =
    env.handoffs.get("handoff");
  value.expiresAt = Date.now() - 1;
  env.handoffs.set("handoff", value);

  const response =
    await consumeFromVercel(
      env,
      transfer,
      flow.bindingRaw
    );
  assert.equal(response.status, 400);
});
