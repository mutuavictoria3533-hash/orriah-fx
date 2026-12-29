import test from "node:test";
import assert from "node:assert/strict";
import {
  handleOAuthStart,
} from "../api/oauth/start.js";

test("OAuth start sets a frontend binding cookie", async () => {
  const response = await handleOAuthStart(
    new Request(
      "https://orriah-fx.vercel.app/oauth/start?frontend=production"
    ),
    {
      workerUrl: "https://worker.test",
    }
  );

  assert.equal(response.status, 302);
  const location =
    response.headers.get("Location");
  assert.match(
    location,
    /^https:\/\/worker\.test\/oauth\/start/
  );
  assert.match(
    location,
    /frontend=production/
  );
  assert.match(
    location,
    /binding_hash=[a-f0-9]{64}/
  );
  const cookie =
    response.headers.get("Set-Cookie");
  assert.match(cookie, /orriah_oauth_binding=/);
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /Secure/);
  assert.match(cookie, /SameSite=Lax/);
  assert.doesNotMatch(
    location,
    /orriah_oauth_binding/
  );
});
