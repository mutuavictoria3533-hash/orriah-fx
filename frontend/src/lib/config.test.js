import test from "node:test";
import assert from "node:assert/strict";
import {
  readFile,
} from "node:fs/promises";
import {
  fileURLToPath,
} from "node:url";

test("Vercel routes OAuth callback and API through same origin", async () => {
  const configPath = fileURLToPath(
    new URL("../../vercel.json", import.meta.url)
  );
  const config = JSON.parse(
    await readFile(configPath, "utf8")
  );
  const routes = config.routes;

  assert.deepEqual(
    routes.find(
      route => route.src === "/oauth/callback"
    ),
    {
      src: "/oauth/callback",
      dest: "/api/oauth/callback",
    }
  );
  assert.equal(
    routes.find(
      route => route.src === "/oauth/start"
    ).dest,
    "/api/oauth/start"
  );
  assert.equal(
    routes.find(
      route => route.src === "/api/(.*)"
    ).dest,
    "/api/proxy?path=$1"
  );
});
