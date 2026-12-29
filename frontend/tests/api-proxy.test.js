import test from "node:test";
import assert from "node:assert/strict";
import {
  handleApiProxy,
} from "../api/proxy/[...path].js";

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
