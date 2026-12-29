import test from "node:test";
import assert from "node:assert/strict";
import {
  derivApi,
} from "../src/services/deriv.js";

test("session request uses same-origin credentials without caching", async () => {
  const originalFetch = globalThis.fetch;
  let requestedUrl;
  let requestedOptions;

  globalThis.fetch = async (url, options) => {
    requestedUrl = url;
    requestedOptions = options;
    return new Response(
      JSON.stringify({
        connected: true,
        expiresAt:
          Date.now() + 60000,
      }),
      {
        status: 200,
        headers: {
          "content-type":
            "application/json",
        },
      }
    );
  };

  try {
    await derivApi.session();
  } finally {
    globalThis.fetch = originalFetch;
  }

  assert.equal(
    requestedUrl,
    "/api/session"
  );
  assert.equal(
    requestedOptions.credentials,
    "include"
  );
  assert.equal(
    requestedOptions.cache,
    "no-store"
  );
});

test("account and settings routes remain same-origin", async () => {
  const originalFetch = globalThis.fetch;
  const requestedUrls = [];

  globalThis.fetch = async url => {
    requestedUrls.push(url);
    return new Response(
      JSON.stringify({ ok: true }),
      {
        status: 200,
        headers: {
          "content-type":
            "application/json",
        },
      }
    );
  };

  try {
    await derivApi.accounts();
    await derivApi.settings();
  } finally {
    globalThis.fetch = originalFetch;
  }

  assert.deepEqual(requestedUrls, [
    "/api/deriv/accounts",
    "/api/settings",
  ]);
});
