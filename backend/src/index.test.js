import test from "node:test";
import assert from "node:assert/strict";
import worker, {
  OauthHandoff,
} from "./index.js";

const env = {
  SESSIONS: {
    get: async () => null,
    put: async () => {},
    delete: async () => {},
  },
  DERIV_CLIENT_ID: "test-client",
  DERIV_REDIRECT_URI:
    "https://example.com/oauth/callback",
  FRONTEND_URL: "https://example.com",
};

function kvEnv(initial = {}) {
  const values = new Map(
    Object.entries(initial)
  );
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
        value.bindingHash !== bindingHash
      ) {
        return new Response(
          JSON.stringify({ error: "expired" }),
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
      get: async key => values.get(key) || null,
      put: async (key, value) => {
        values.set(key, value);
      },
      delete: async key => {
        values.delete(key);
      },
    },
    DERIV_CLIENT_ID: "test-client",
    DERIV_REDIRECT_URI:
      "https://example.com/oauth/callback",
    FRONTEND_URL: "https://example.com",
    OAUTH_HANDOFF_KEY: "server-secret",
    DERIV_CLIENT_ID: "test-client",
    DERIV_REDIRECT_URI:
      "https://example.com/oauth/callback",
    FRONTEND_URL: "https://example.com",
    OAUTH_HANDOFFS: {
      idFromName: () => "id",
      get: () => stub,
    },
    values,
    handoffs,
  };
}

function durableHandoffEnv() {
  const values = new Map();
  const stub = {
    fetch: async (url, options) => {
      const path = new URL(url).pathname;
      if (path === "/put") {
        const value = JSON.parse(options.body);
        values.set("handoff", value);
        return new Response(
          JSON.stringify({ ok: true }),
          { status: 200 }
        );
      }
      const value = values.get("handoff");
      const bindingHash =
        JSON.parse(options.body).bindingHash;
      if (!value) {
        return new Response(
          JSON.stringify({ error: "expired" }),
          { status: 400 }
        );
      }
      if (value.bindingHash !== bindingHash) {
        return new Response(
          JSON.stringify({ error: "binding" }),
          { status: 400 }
        );
      }
      values.delete("handoff");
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
      get: async () => null,
      put: async () => {},
      delete: async () => {},
    },
    OAUTH_HANDOFFS: {
      idFromName: () => "id",
      get: () => stub,
    },
    OAUTH_HANDOFF_KEY: "server-secret",
    DERIV_CLIENT_ID: "test-client",
    DERIV_REDIRECT_URI:
      "https://example.com/oauth/callback",
    FRONTEND_URL: "https://example.com",
  };
}

async function hashBinding(value) {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(value)
  );
  return Array.from(
    new Uint8Array(digest),
    byte => byte.toString(16).padStart(2, "0")
  ).join("");
}

test("health route returns Orriah FX status", async () => {
  const response = await worker.fetch(
    new Request("https://worker.test/health"),
    env
  );
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    status: "online",
    app: "Orriah FX",
  });
});

test("session route reports disconnected without a cookie", async () => {
  const response = await worker.fetch(
    new Request("https://worker.test/api/session"),
    env
  );
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    connected: false,
  });
});

test("session route validates valid and expired session cookies", async () => {
    const validId = "f".repeat(64);
    const expiredId = "1".repeat(64);
    const testEnv = kvEnv({
      [`session:${validId}`]: JSON.stringify({
        accessToken: "fake-access-token",
        expiresAt: Date.now() + 3600000,
      }),
      [`session:${expiredId}`]: JSON.stringify({
        accessToken: "fake-access-token",
        expiresAt: Date.now() - 1,
      }),
    });

    const valid = await worker.fetch(
      new Request("https://worker.test/api/session", {
        headers: {
          Cookie: `orriah_session=${validId}`,
        },
      }),
      testEnv
    );
    assert.equal(valid.status, 200);
    const validData = await valid.json();
    assert.equal(validData.connected, true);
    assert.doesNotMatch(
      JSON.stringify(validData),
      /fake-access-token/
    );

    const expired = await worker.fetch(
      new Request("https://worker.test/api/session", {
        headers: {
          Cookie: `orriah_session=${expiredId}`,
        },
      }),
      testEnv
    );
    assert.equal(expired.status, 200);
    assert.deepEqual(await expired.json(), {
      connected: false,
      expired: true,
  });

});

test("session route rejects malformed session structure", async () => {
  const malformedId = "0".repeat(64);
  const testEnv = kvEnv({
    [`session:${malformedId}`]: JSON.stringify({
      expiresAt: Date.now() + 3600000,
    }),
  });
  const response = await worker.fetch(
    new Request("https://worker.test/api/session", {
      headers: {
        Cookie:
          `orriah_session=${malformedId}`,
      },
    }),
    testEnv
  );
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    connected: false,
  });
});

test("authenticated routes reject missing sessions", async () => {
  const response = await worker.fetch(
    new Request("https://worker.test/api/settings"),
    env
  );
  assert.equal(response.status, 401);
  assert.match(
    (await response.json()).error,
    /not connected/
  );
});

test("OAuth start preserves Deriv configuration and binding", async () => {
  const testEnv = kvEnv();
  const bindingHash = "1".repeat(64);
  const response = await worker.fetch(
    new Request(
      `https://worker.test/oauth/start?frontend=production&binding_hash=${bindingHash}`
    ),
    testEnv
  );
  assert.equal(
    response.status,
    302,
    await response.text()
  );
  const location =
    response.headers.get("Location");
  assert.match(
    location,
    /client_id=test-client/
  );
  assert.match(
    location,
    /redirect_uri=https%3A%2F%2Fexample\.com%2Foauth%2Fcallback/
  );
  assert.match(location, /scope=trade/);
  assert.match(location, /code_challenge_method=S256/);
  assert.equal(
    response.headers.has("Set-Cookie"),
    false
  );

  const state =
    new URL(location).searchParams.get("state");
  const stored =
    JSON.parse(
      testEnv.values.get(`oauth:${state}`)
    );
  assert.equal(
    stored.bindingHash,
    bindingHash
  );
});

test("OAuth callback creates a one-time production handoff", async () => {
  const state = "a".repeat(64);
  const testEnv = kvEnv({
    [`oauth:${state}`]: JSON.stringify({
      verifier: "b".repeat(96),
      createdAt: Date.now(),
      frontendKey: "production",
    }),
  });
  const bindingHash =
    "a".repeat(64);
  testEnv.values.set(
    `oauth:${state}`,
    JSON.stringify({
      verifier: "b".repeat(96),
      createdAt: Date.now(),
      frontendKey: "production",
      bindingHash,
    })
  );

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
      testEnv
    );

    assert.equal(response.status, 302);
    const location = response.headers.get("Location");
    assert.match(
      location,
      /^https:\/\/example\.com\/oauth\/callback\?transfer=[a-f0-9]{64}$/
    );
    assert.doesNotMatch(
      location,
      /fake-access-token/
    );

    const transfer =
      new URL(location).searchParams.get("transfer");
    const handoff = await worker.fetch(
      new Request(
        `https://worker.test/api/oauth/handoff?transfer=${transfer}`,
        {
          headers: {
            "X-OAuth-Handoff-Key":
              "server-secret",
            "X-OAuth-Binding":
              bindingHash,
          },
        }
      ),
      testEnv
    );
    assert.equal(handoff.status, 200);
    const handoffData = await handoff.json();
    assert.match(
      handoffData.sessionId,
      /^[a-f0-9]{64}$/
    );
    assert.doesNotMatch(
      JSON.stringify(handoffData),
      /fake-access-token/
    );

    const secondHandoff = await worker.fetch(
      new Request(
        `https://worker.test/api/oauth/handoff?transfer=${transfer}`,
        {
          headers: {
            "X-OAuth-Handoff-Key":
              "server-secret",
            "X-OAuth-Binding":
              bindingHash,
          },
        }
      ),
      testEnv
    );
    assert.equal(secondHandoff.status, 400);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("two simultaneous handoff requests allow exactly one", async () => {
  const handoffEnv = durableHandoffEnv();
  const transfer = "f".repeat(64);
  const sessionId = "9".repeat(64);
  const bindingHash = "d".repeat(64);
  const expiresAt = Date.now() + 60000;
  const sessionExpiresAt =
    Date.now() + 3600000;

  const id =
    handoffEnv.OAUTH_HANDOFFS.idFromName(transfer);
  const stub =
    handoffEnv.OAUTH_HANDOFFS.get(id);
  await stub.fetch("https://handoff/put", {
    method: "POST",
    headers: {
      "content-type": "application/json",
    },
    body: JSON.stringify({
      sessionId,
      expiresAt,
      sessionExpiresAt,
      bindingHash,
    }),
  });

  const request = () =>
    new Request(
      `https://worker.test/api/oauth/handoff?transfer=${transfer}`,
      {
        headers: {
          "X-OAuth-Handoff-Key":
            "server-secret",
          "X-OAuth-Binding":
            bindingHash,
        },
      }
    );
  const results = await Promise.all([
    worker.fetch(request(), handoffEnv),
    worker.fetch(request(), handoffEnv),
  ]);
  assert.deepEqual(
    results.map(result => result.status),
    [200, 400]
  );
});

test("Durable Object consumes a handoff atomically", async () => {
  let value;
  let tail = Promise.resolve();
  const storage = {
    put: async (_key, next, options) => {
      assert.equal(options, undefined);
      value = next;
    },
    transaction: async callback => {
      const previous = tail;
      let release;
      tail = new Promise(resolve => {
        release = resolve;
      });
      await previous;
      try {
        return await callback({
          get: async () => value,
          delete: async () => {
            value = undefined;
          },
        });
      } finally {
        release();
      }
    },
  };
  const handoff = new OauthHandoff(
    { storage },
    {}
  );
  const bindingHash = "e".repeat(64);
  await handoff.fetch(
    new Request("https://handoff/put", {
      method: "POST",
      body: JSON.stringify({
        sessionId: "8".repeat(64),
        expiresAt: Date.now() + 60000,
        sessionExpiresAt:
          Date.now() + 3600000,
        bindingHash,
      }),
    })
  );

  const consume = () =>
    handoff.fetch(
      new Request("https://handoff/consume", {
        method: "POST",
        body: JSON.stringify({
          bindingHash,
        }),
      })
    );
  const results = await Promise.all([
    consume(),
    consume(),
  ]);
  assert.deepEqual(
    results.map(result => result.status),
    [200, 400]
  );
});

test("expired and mismatched handoffs are rejected", async () => {
  let value;
  let deleted = false;
  const storage = {
    put: async (_key, next) => {
      value = next;
    },
    transaction: async callback =>
      callback({
        get: async () => value,
        delete: async () => {
          value = undefined;
          deleted = true;
        },
      }),
  };
  const handoff = new OauthHandoff(
    { storage },
    {}
  );
  const bindingHash = "a".repeat(64);
  await handoff.fetch(
    new Request("https://handoff/put", {
      method: "POST",
      body: JSON.stringify({
        sessionId: "7".repeat(64),
        expiresAt: Date.now() - 1,
        sessionExpiresAt:
          Date.now() + 3600000,
        bindingHash,
      }),
    })
  );

  const expired = await handoff.fetch(
    new Request("https://handoff/consume", {
      method: "POST",
      body: JSON.stringify({
        bindingHash,
      }),
    })
  );
  assert.equal(expired.status, 400);
  assert.equal(deleted, true);
  assert.equal(value, undefined);

  await handoff.fetch(
    new Request("https://handoff/put", {
      method: "POST",
      body: JSON.stringify({
        sessionId: "6".repeat(64),
        expiresAt: Date.now() + 60000,
        sessionExpiresAt:
          Date.now() + 3600000,
        bindingHash,
      }),
    })
  );
  const mismatch = await handoff.fetch(
    new Request("https://handoff/consume", {
      method: "POST",
      body: JSON.stringify({
        bindingHash: "b".repeat(64),
      }),
    })
  );
  assert.equal(mismatch.status, 400);
});

test("OAuth callback rejects invalid state and failed exchange", async () => {
  const testEnv = kvEnv();
  const originalFetch = globalThis.fetch;

  const invalidState = await worker.fetch(
    new Request(
      "https://worker.test/oauth/callback?state=missing&code=fake"
    ),
    testEnv
  );
  assert.equal(invalidState.status, 400);

  const state = "c".repeat(64);
  const bindingHash =
    "b".repeat(64);
  testEnv.values.set(
    `oauth:${state}`,
    JSON.stringify({
      verifier: "d".repeat(96),
      createdAt: Date.now(),
      frontendKey: "production",
      bindingHash,
    })
  );
  globalThis.fetch = async () =>
    new Response(
      JSON.stringify({ error: "invalid_grant" }),
      { status: 401 }
    );

  try {
    const failedExchange = await worker.fetch(
      new Request(
        `https://worker.test/oauth/callback?state=${state}&code=fake`
      ),
      testEnv
    );
    assert.equal(
      failedExchange.status,
      502,
      await failedExchange.text()
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("direct browser handoff access requires the server key", async () => {
  const testEnv = kvEnv();
  const transfer = "3".repeat(64);
  const bindingHash = "4".repeat(64);
  const id =
    testEnv.OAUTH_HANDOFFS.idFromName(transfer);
  const stub =
    testEnv.OAUTH_HANDOFFS.get(id);
  await stub.fetch("https://handoff/put", {
    method: "POST",
    body: JSON.stringify({
      sessionId: "5".repeat(64),
      expiresAt: Date.now() + 60000,
      sessionExpiresAt:
        Date.now() + 3600000,
      bindingHash,
    }),
  });

  const unauthorized = await worker.fetch(
    new Request(
      `https://worker.test/api/oauth/handoff?transfer=${transfer}`,
      {
        headers: {
          "X-OAuth-Binding": bindingHash,
        },
      }
    ),
    testEnv
  );
  assert.equal(unauthorized.status, 403);

  const mismatch = await worker.fetch(
    new Request(
      `https://worker.test/api/oauth/handoff?transfer=${transfer}`,
      {
        headers: {
          "X-OAuth-Handoff-Key":
            "server-secret",
          "X-OAuth-Binding":
            "2".repeat(64),
        },
      }
    ),
    testEnv
  );
  assert.equal(mismatch.status, 400);
});

test("handoff route fails closed when server key is missing", async () => {
  const testEnv = kvEnv();
  delete testEnv.OAUTH_HANDOFF_KEY;
  const response = await worker.fetch(
    new Request(
      `https://worker.test/api/oauth/handoff?transfer=${"a".repeat(64)}`
    ),
    testEnv
  );
  assert.equal(response.status, 403);
});

test("OAuth callback rejects invalid pending browser binding", async () => {
  const state = "c".repeat(64);
  const testEnv = kvEnv({
    [`oauth:${state}`]: JSON.stringify({
      verifier: "d".repeat(96),
      createdAt: Date.now(),
      frontendKey: "production",
      bindingHash: "invalid",
    }),
  });

  const response = await worker.fetch(
    new Request(
      `https://worker.test/oauth/callback?state=${state}&code=fake`
    ),
    testEnv
  );
  assert.equal(response.status, 400);
  assert.equal(
    testEnv.values.has(`oauth:${state}`),
    true
  );
});

test("account discovery uses OAuth bearer auth", async () => {
  const sessionId = "e".repeat(64);
  const testEnv = kvEnv({
    [`session:${sessionId}`]: JSON.stringify({
      accessToken: "fake-access-token",
      expiresAt: Date.now() + 3600000,
    }),
  });
  const originalFetch = globalThis.fetch;

  globalThis.fetch = async (url, options) => {
    assert.equal(
      url,
      "https://api.derivws.com/trading/v1/options/accounts"
    );
    assert.equal(
      options.headers.Authorization,
      "Bearer fake-access-token"
    );
    assert.equal(
      options.headers["Deriv-App-ID"],
      undefined
    );
    return new Response(
      JSON.stringify({
        data: [
          {
            account_id: "VRTC123",
            account_type: "demo",
            currency: "USD",
            status: "active",
            balance: 1000,
          },
        ],
      }),
      { status: 200 }
    );
  };

  try {
    const response = await worker.fetch(
      new Request(
        "https://worker.test/api/deriv/accounts",
        {
          headers: {
            Cookie: `orriah_session=${sessionId}`,
          },
        }
      ),
      testEnv
    );
    assert.equal(response.status, 200);
    const data = await response.json();
    assert.equal(data.data[0].account_type, "demo");
    assert.equal(data.data[0].balance, 1000);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
