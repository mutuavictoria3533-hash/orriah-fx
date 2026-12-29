import {
  workerUrl,
} from "../../lib/worker-url.js";

const SESSION_PATTERN = /^[a-f0-9]{64}$/;
const BINDING_COOKIE = "orriah_oauth_binding";

function cookieValue(request, name) {
  const cookie =
    request.headers.get("cookie") || "";
  const part = cookie
    .split(";")
    .map(value => value.trim())
    .find(value => value.startsWith(`${name}=`));
  return part
    ? part.slice(name.length + 1)
    : "";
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

export async function handleOAuthCallback(
  request,
  options = {}
) {
  const url = new URL(request.url);
  const transfer = url.searchParams.get("transfer");
  const bindingRaw =
    cookieValue(request, BINDING_COOKIE);
  const bindingHash =
    bindingRaw
      ? await hashBinding(bindingRaw)
      : "";

  if (
    !transfer ||
    !SESSION_PATTERN.test(transfer) ||
    !SESSION_PATTERN.test(bindingHash)
  ) {
    return new Response(
      "Invalid OAuth handoff.",
      {
        status: 400,
        headers: {
          "Set-Cookie":
            `${BINDING_COOKIE}=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0`,
          "Cache-Control": "no-store",
        },
      }
    );
  }

  const fetchImpl = options.fetchImpl || fetch;
  const baseUrl = options.workerUrl || workerUrl();
  const handoffKey =
    options.handoffKey !== undefined
      ? options.handoffKey
      : process.env.OAUTH_HANDOFF_KEY;

  if (!handoffKey) {
    return new Response(
      "OAuth handoff service is unavailable.",
      {
        status: 500,
        headers: {
          "Cache-Control": "no-store",
        },
      }
    );
  }

  let handoffResponse;
  try {
    handoffResponse = await fetchImpl(
      `${baseUrl.replace(/\/+$/, "")}/api/oauth/handoff?transfer=${encodeURIComponent(transfer)}`,
      {
        headers: {
          "X-OAuth-Handoff-Key": handoffKey,
          "X-OAuth-Binding": bindingHash,
        },
      }
    );
  } catch {
    return new Response(
      "Could not complete OAuth handoff.",
      { status: 502 }
    );
  }

  if (!handoffResponse.ok) {
    return new Response(
      "OAuth handoff expired or invalid.",
      {
        status: 400,
        headers: {
          "Set-Cookie":
            `${BINDING_COOKIE}=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0`,
          "Cache-Control": "no-store",
        },
      }
    );
  }

  let handoff;
  try {
    handoff = await handoffResponse.json();
  } catch {
    return new Response(
      "OAuth handoff returned invalid data.",
      { status: 502 }
    );
  }

  if (
    !SESSION_PATTERN.test(handoff?.sessionId) ||
    !Number.isFinite(handoff?.expiresAt)
  ) {
    return new Response(
      "OAuth handoff returned invalid data.",
      { status: 502 }
    );
  }

  const maxAge = Math.max(
    1,
    Math.floor(
      (handoff.expiresAt - Date.now()) / 1000
    )
  );

  return new Response(null, {
    status: 302,
    headers: [
      ["Location", "/?connection=success"],
      [
        "Set-Cookie",
        `orriah_session=${handoff.sessionId}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${maxAge}`,
      ],
      [
        "Set-Cookie",
        `${BINDING_COOKIE}=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0`,
      ],
      ["Cache-Control", "no-store"],
    ],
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
  const outgoing = await handleOAuthCallback(incoming);

  response.statusCode = outgoing.status;
  const cookies =
    outgoing.headers.getSetCookie?.();
  outgoing.headers.forEach((value, key) => {
    if (key !== "set-cookie") {
      response.setHeader(key, value);
    }
  });
  if (cookies?.length) {
    response.setHeader("Set-Cookie", cookies);
  }
  response.end(await outgoing.text());
}
