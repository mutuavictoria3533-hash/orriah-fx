import test from "node:test";
import assert from "node:assert/strict";
import {
  handleApiProxy,
} from "../api/proxy/[...path].js";
import proxyHandler from "../api/proxy.js";

test("API proxy forwards same-origin requests to the Worker", async () => {
  const response = await handleApiProxy(
    new Request(
      "https://orriah-fx.vercel.app/api/session",
      {
        headers: {
          Cookie: "orriah_session=fake",
          Origin:
            "https://orriah-fx.vercel.app",
        },
      }
    ),
    {
      workerUrl: "https://worker.test",
      fetchImpl: async (url, options) => {
        assert.equal(
          url,
          "https://worker.test/api/session"
        );
        assert.equal(
          options.headers.get("cookie"),
          "orriah_session=fake"
        );
        assert.equal(
          options.headers.get("origin"),
          "https://orriah-fx.vercel.app"
        );
        return new Response(
          JSON.stringify({
            connected: false,
          }),
          {
            status: 200,
            headers: {
              "content-type":
                "application/json",
            },
          }
        );
      },
    }
  );

  assert.equal(response.status, 200);
  assert.equal(
    response.headers.get("cache-control"),
    "no-store"
  );
  assert.deepEqual(
    await response.json(),
    { connected: false }
  );
});

test("API proxy preserves existing dashboard and trading paths", async () => {
  const paths = [
    "/api/session",
    "/api/settings",
    "/api/deriv/accounts",
    "/api/deriv/accounts/VRTC123/otp",
    "/api/risk/check",
    "/api/deriv/trade",
  ];

  for (const path of paths) {
    const response = await handleApiProxy(
      new Request(
        `https://orriah-fx.vercel.app${path}`,
        { method: "GET" }
      ),
      {
        workerUrl: "https://worker.test",
        fetchImpl: async url => {
          assert.equal(
            url,
            `https://worker.test${path}`
          );
          return new Response(
            JSON.stringify({ ok: true }),
            { status: 200 }
          );
        },
      }
    );
    assert.equal(response.status, 200);
  }
});

test("rewritten API routes proxy through the concrete function endpoint", async () => {
  const response = await handleApiProxy(
    new Request(
      "https://orriah-fx.vercel.app/api/proxy?path=session"
    ),
    {
      path: "session",
      workerUrl: "https://worker.test",
      fetchImpl: async (url, options) => {
        assert.equal(
          url,
          "https://worker.test/api/session"
        );
        assert.equal(
          options.headers.get("cookie"),
          null
        );
        return new Response(
          JSON.stringify({ connected: false }),
          {
            headers: {
              "content-type": "application/json",
            },
          }
        );
      },
    }
  );

  assert.equal(response.status, 200);
  assert.equal(
    response.headers.get("cache-control"),
    "no-store"
  );
  assert.deepEqual(await response.json(), {
    connected: false,
  });
});

test("concrete Vercel proxy function forwards the rewritten session route", async () => {
  const originalFetch = globalThis.fetch;
  const headers = {};
  let responseBody = "";
  globalThis.fetch = async (url, options) => {
    assert.equal(
      url,
      "https://orriah-fx-api.mutuavictoria3533.workers.dev/api/session"
    );
    assert.equal(options.headers.get("cookie"), null);
    return new Response(
      JSON.stringify({ connected: false }),
      {
        headers: {
          "content-type": "application/json",
        },
      }
    );
  };

  try {
    const response = {
      statusCode: 0,
      setHeader(name, value) {
        headers[name.toLowerCase()] = value;
      },
      end(body) {
        responseBody = body;
      },
    };

    await proxyHandler(
      {
        headers: {
          host: "orriah-fx.vercel.app",
          "x-forwarded-proto": "https",
        },
        method: "GET",
        url: "/api/proxy?path=session",
        query: { path: "session" },
      },
      response
    );

    assert.equal(response.statusCode, 200);
    assert.equal(headers["cache-control"], "no-store");
    assert.deepEqual(JSON.parse(responseBody), {
      connected: false,
    });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("concrete Vercel proxy removes stale encoding metadata", async () => {
  const originalFetch = globalThis.fetch;
  const headers = {};
  let responseBody = "";
  globalThis.fetch = async () =>
    new Response(
      JSON.stringify({ accounts: [] }),
      {
        headers: {
          "content-type": "application/json",
          "content-encoding": "gzip",
          "content-length": "128",
        },
      }
    );

  try {
    const response = {
      statusCode: 0,
      setHeader(name, value) {
        headers[name.toLowerCase()] = value;
      },
      end(body) {
        responseBody = body;
      },
    };

    await proxyHandler(
      {
        headers: {
          host: "orriah-fx.vercel.app",
          "x-forwarded-proto": "https",
        },
        method: "GET",
        url: "/api/proxy?path=deriv%2Faccounts",
        query: { path: "deriv/accounts" },
      },
      response
    );

    assert.equal(response.statusCode, 200);
    assert.equal(headers["content-encoding"], undefined);
    assert.equal(headers["content-length"], undefined);
    assert.deepEqual(JSON.parse(responseBody), {
      accounts: [],
    });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("API proxy buffers POST bodies for Worker requests", async () => {
  const response = await handleApiProxy(
    new Request(
      "https://orriah-fx.vercel.app/api/proxy?path=logout",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: "{}",
      }
    ),
    {
      path: "logout",
      workerUrl: "https://worker.test",
      fetchImpl: async (url, options) => {
        assert.equal(
          url,
          "https://worker.test/api/logout"
        );
        assert.equal(options.method, "POST");
        assert.equal(options.body, "{}");
        return new Response(
          JSON.stringify({ connected: false }),
          {
            headers: {
              "content-type": "application/json",
            },
          }
        );
      },
    }
  );

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    connected: false,
  });
});
