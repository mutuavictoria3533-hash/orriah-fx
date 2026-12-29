import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import {
  createHash,
  randomBytes,
} from "node:crypto";

const WORKER_URL = "http://localhost:8787";
const LOCAL_FRONTEND_URL = "http://localhost:5173";
const LOCAL_CALLBACK_PATH = "/oauth/local/callback";
const TOKEN_PATTERN = /^[a-f0-9]{64}$/;
const BINDING_COOKIE = "orriah_oauth_binding";
const OAUTH_HANDOFF_KEY =
  process.env.OAUTH_HANDOFF_KEY || "";

function hashBinding(value) {
  return createHash("sha256")
    .update(value)
    .digest("hex");
}

function cookieValue(request, name) {
  const cookie =
    request.headers.cookie || "";
  const part = cookie
    .split(";")
    .map(value => value.trim())
    .find(value => value.startsWith(`${name}=`));
  return part
    ? part.slice(name.length + 1)
    : "";
}

function localOauthHandoff() {
  return {
    name: "orriah-local-oauth-handoff",
    configureServer(server) {
      server.middlewares.use(async (request, response, next) => {
        const url = new URL(
          request.url || "/",
          LOCAL_FRONTEND_URL
        );

        if (url.pathname === "/oauth/start") {
          if (
            request.method !== "GET" ||
            url.searchParams.get("frontend") !== "local"
          ) {
            response.statusCode = 400;
            response.end("Invalid local OAuth start.");
            return;
          }

          const bindingRaw =
            randomBytes(32).toString("hex");
          const bindingHash =
            hashBinding(bindingRaw);
          response.statusCode = 302;
          response.setHeader(
            "Set-Cookie",
            `${BINDING_COOKIE}=${bindingRaw}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=600`
          );
          response.setHeader(
            "Location",
            `${WORKER_URL}/oauth/start?frontend=local&binding_hash=${bindingHash}`
          );
          response.end();
          return;
        }

        if (url.pathname !== LOCAL_CALLBACK_PATH) {
          next();
          return;
        }

        if (request.method !== "GET") {
          response.statusCode = 405;
          response.end("Method not allowed.");
          return;
        }

        const transfer = url.searchParams.get("transfer");
        const bindingRaw =
          cookieValue(request, BINDING_COOKIE);
        const bindingHash =
          hashBinding(bindingRaw);

        if (
          !transfer ||
          !TOKEN_PATTERN.test(transfer) ||
          !TOKEN_PATTERN.test(bindingRaw) ||
          !TOKEN_PATTERN.test(bindingHash) ||
          !OAUTH_HANDOFF_KEY
        ) {
          response.statusCode = 400;
          response.end("Invalid local OAuth transfer.");
          return;
        }

        try {
          const handoffResponse = await fetch(
            `${WORKER_URL}/api/oauth/handoff?transfer=${encodeURIComponent(transfer)}`,
            {
              headers: {
                "X-OAuth-Handoff-Key":
                  OAUTH_HANDOFF_KEY,
                "X-OAuth-Binding":
                  bindingHash,
              },
            }
          );

          if (!handoffResponse.ok) {
            response.statusCode = 400;
            response.end(
              "Local OAuth transfer expired or invalid."
            );
            return;
          }

          const handoff = await handoffResponse.json();

          if (
            !TOKEN_PATTERN.test(handoff.sessionId) ||
            !Number.isFinite(handoff.expiresAt)
          ) {
            response.statusCode = 502;
            response.end(
              "Local OAuth handoff returned invalid data."
            );
            return;
          }

          const maxAge = Math.max(
            1,
            Math.floor(
              (handoff.expiresAt - Date.now()) / 1000
            )
          );

          response.statusCode = 302;
          response.setHeader("Set-Cookie", [
            `orriah_session=${handoff.sessionId}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${maxAge}`,
            `${BINDING_COOKIE}=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0`,
          ]);
          response.setHeader(
            "Location",
            `${LOCAL_FRONTEND_URL}/?connection=success`
          );
          response.end();
        } catch {
          server.config.logger.error(
            "Local OAuth handoff failed."
          );
          response.statusCode = 502;
          response.end(
            "Could not complete local OAuth handoff."
          );
        }
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), localOauthHandoff()],
  server: {
    proxy: {
      "/oauth/start": {
        target: WORKER_URL,
        changeOrigin: true,
        secure: true,
      },
      "/api": {
        target: WORKER_URL,
        changeOrigin: true,
        secure: true,
      },
    },
  },
});
