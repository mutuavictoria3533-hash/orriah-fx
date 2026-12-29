import test from "node:test";
import assert from "node:assert/strict";
import {
  isAuthenticatedSession,
} from "./session.js";

test("requires a live authenticated session", () => {
  const now = 1000;

  assert.equal(
    isAuthenticatedSession(
      {
        connected: true,
        expiresAt: now + 1,
      },
      now
    ),
    true
  );
  assert.equal(
    isAuthenticatedSession(
      {
        connected: true,
        expiresAt: now,
      },
      now
    ),
    false
  );
  assert.equal(
    isAuthenticatedSession(
      {
        connected: "true",
        expiresAt: now + 1,
      },
      now
    ),
    false
  );
  assert.equal(
    isAuthenticatedSession(
      {
        connected: true,
      },
      now
    ),
    false
  );
});
