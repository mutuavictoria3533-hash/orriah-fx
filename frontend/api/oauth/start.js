import {
  workerUrl,
} from "../../lib/worker-url.js";

const BINDING_PATTERN = /^[a-f0-9]{64}$/;

function randomBinding() {
  const bytes = crypto.getRandomValues(
    new Uint8Array(32)
  );
  return Array.from(
    bytes,
    byte => byte.toString(16).padStart(2, "0")
  ).join("");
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

export async function handleOAuthStart(
  request,
  options = {}
) {
  const url = new URL(request.url);
  if (url.searchParams.get("frontend") !== "production") {
    return new Response(
      "Invalid OAuth frontend target.",
      { status: 400 }
    );
  }

  const rawBinding = randomBinding();
  const bindingHash = await hashBinding(rawBinding);
  if (!BINDING_PATTERN.test(bindingHash)) {
    return new Response(
      "Could not create OAuth browser binding.",
      { status: 500 }
    );
  }

  const baseUrl = (
    options.workerUrl ||
    workerUrl()
  ).replace(/\/+$/, "");
  const location =
    `${baseUrl}/oauth/start?frontend=production&binding_hash=${bindingHash}`;

  return new Response(null, {
    status: 302,
    headers: {
      Location: location,
      "Set-Cookie":
        `orriah_oauth_binding=${rawBinding}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=600`,
      "Cache-Control": "no-store",
    },
  });
}

export default async function handler(request, response) {
  const protocol =
    request.headers["x-forwarded-proto"] || "https";
  const host = request.headers.host || "localhost";
  const incoming = new Request(
    `${protocol}://${host}${request.url}`,
    {
      method: request.method,
      headers: new Headers(request.headers),
    }
  );
  const outgoing = await handleOAuthStart(incoming);

  response.statusCode = outgoing.status;
  outgoing.headers.forEach((value, key) =>
    response.setHeader(key, value)
  );
  response.end(await outgoing.text());
}
