import test from "node:test";
import assert from "node:assert/strict";
import {
  handleOAuthCallback,
} from "../api/oauth/callback.js";
import callbackHandler from "../api/oauth/callback.js";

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

test("OAuth callback sets a frontend-domain session cookie", async () => {
  const transfer = "a".repeat(64);
  const sessionId = "b".repeat(64);
  const bindingRaw = "c".repeat(64);
  const bindingHash =
    await hashBinding(bindingRaw);
  const response = await handleOAuthCallback(
    new Request(
      `https://orriah-fx.vercel.app/oauth/callback?transfer=${transfer}`,
      {
        headers: {
          Cookie:
            `orriah_oauth_binding=${bindingRaw}`,
        },
      }
    ),
    {
      workerUrl: "https://worker.test",
      handoffKey: "server-secret",
      fetchImpl: async (url, options) => {
        assert.match(url, /api\/oauth\/handoff/);
        assert.match(url, /transfer=/);
        assert.equal(
          options.headers["X-OAuth-Handoff-Key"],
          "server-secret"
        );
        assert.equal(
          options.headers["X-OAuth-Binding"],
          bindingHash
        );
        return new Response(
          JSON.stringify({
            sessionId,
            expiresAt: Date.now() + 3600000,
            accessToken: "fake-access-token",
          }),
          { status: 200 }
        );
      },
    }
  );

  assert.equal(response.status, 302);
  assert.equal(
    response.headers.get("Location"),
    "/?connection=success"
  );
  assert.equal(
    await response.text(),
    ""
  );
  assert.doesNotMatch(
    response.headers.get("Location"),
    /sessionId|fake-access-token/
  );
  const cookies =
    response.headers.getSetCookie();
  assert.equal(cookies.length, 2);
  assert.ok(
    cookies.some(cookie =>
      cookie.includes("orriah_session=")
    )
  );
  const sessionCookie =
    cookies.find(cookie =>
      cookie.includes("orriah_session=")
    );
  assert.match(sessionCookie, /HttpOnly/);
  assert.match(sessionCookie, /Secure/);
  assert.match(sessionCookie, /SameSite=Lax/);
  assert.match(sessionCookie, /Path=\//);
  assert.match(sessionCookie, /Max-Age=/);
  assert.match(sessionCookie, new RegExp(sessionId));
  assert.doesNotMatch(
    sessionCookie,
    /fake-access-token/
  );
});

test("OAuth callback rejects missing binding and invalid handoff", async () => {
  const missing = await handleOAuthCallback(
    new Request(
      `https://orriah-fx.vercel.app/oauth/callback?transfer=${"d".repeat(64)}`
    ),
    {
      workerUrl: "https://worker.test",
      handoffKey: "server-secret",
    }
  );
  assert.equal(missing.status, 400);

  const bindingRaw = "e".repeat(64);
  const invalid = await handleOAuthCallback(
    new Request(
      `https://orriah-fx.vercel.app/oauth/callback?transfer=${"f".repeat(64)}`,
      {
        headers: {
          Cookie:
            `orriah_oauth_binding=${bindingRaw}`,
        },
      }
    ),
    {
      workerUrl: "https://worker.test",
      handoffKey: "server-secret",
      fetchImpl: async () =>
        new Response(
          JSON.stringify({
            error: "invalid",
          }),
          { status: 400 }
        ),
    }
  );
  assert.equal(invalid.status, 400);
});

test("OAuth callback fails closed without server key", async () => {
  const bindingRaw = "a".repeat(64);
  const response = await handleOAuthCallback(
    new Request(
      `https://orriah-fx.vercel.app/oauth/callback?transfer=${"b".repeat(64)}`,
      {
        headers: {
          Cookie:
            `orriah_oauth_binding=${bindingRaw}`,
        },
      }
    ),
    {
      workerUrl: "https://worker.test",
      handoffKey: "",
    }
  );
  assert.equal(response.status, 500);
});

test("Vercel callback handler sends the session and binding cookies separately", async () => {
  const transfer = "c".repeat(64);
  const sessionId = "d".repeat(64);
  const bindingRaw = "e".repeat(64);
  const originalFetch = globalThis.fetch;
  const originalWorkerUrl =
    process.env.DERIV_WORKER_URL;
  const originalHandoffKey =
    process.env.OAUTH_HANDOFF_KEY;
  const responseHeaders = {};
  let responseBody = "";

  globalThis.fetch = async () =>
    new Response(
      JSON.stringify({
        sessionId,
        expiresAt: Date.now() + 3600000,
      }),
      { status: 200 }
    );
  process.env.DERIV_WORKER_URL =
    "https://worker.test";
  process.env.OAUTH_HANDOFF_KEY =
    "server-secret";

  try {
    const response = {
      statusCode: 0,
      setHeader(name, value) {
        responseHeaders[name.toLowerCase()] = value;
      },
      end(body) {
        responseBody = body;
      },
    };

    await callbackHandler(
      {
        headers: {
          host: "orriah-fx.vercel.app",
          "x-forwarded-proto": "https",
          cookie:
            `orriah_oauth_binding=${bindingRaw}`,
        },
        method: "GET",
        url: `/oauth/callback?transfer=${transfer}`,
      },
      response
    );

    const cookies =
      responseHeaders["set-cookie"];
    assert.equal(response.statusCode, 302);
    assert.equal(
      responseHeaders.location,
      "/?connection=success"
    );
    assert.ok(Array.isArray(cookies));
    assert.equal(cookies.length, 2);
    assert.match(cookies[0], /^orriah_session=/);
    assert.match(
      cookies[1],
      /^orriah_oauth_binding=;/
    );
    assert.equal(responseBody, "");
  } finally {
    globalThis.fetch = originalFetch;
    if (originalWorkerUrl === undefined) {
      delete process.env.DERIV_WORKER_URL;
    } else {
      process.env.DERIV_WORKER_URL =
        originalWorkerUrl;
    }
    if (originalHandoffKey === undefined) {
      delete process.env.OAUTH_HANDOFF_KEY;
    } else {
      process.env.OAUTH_HANDOFF_KEY =
        originalHandoffKey;
    }
  }
});
