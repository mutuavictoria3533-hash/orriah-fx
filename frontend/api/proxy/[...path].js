import {
  workerUrl,
} from "../../lib/worker-url.js";

export async function handleApiProxy(
  request,
  options = {}
) {
  const url = new URL(request.url);
  const proxyPath =
    options.path ??
    (url.pathname === "/api/proxy"
      ? url.searchParams.get("path")
      : null);
  const pathSegments =
    Array.isArray(proxyPath)
      ? proxyPath
      : typeof proxyPath === "string"
        ? proxyPath.split("/").filter(Boolean)
        : null;
  const path = pathSegments
    ? `/api/${pathSegments.join("/")}`
    : url.pathname.startsWith("/api/")
      ? url.pathname
      : `/api/${url.pathname.replace(/^\/api\/proxy\/?/, "")}`;
  const query = new URLSearchParams(url.searchParams);
  if (proxyPath !== null && proxyPath !== undefined) {
    query.delete("path");
  }
  const queryString = query.toString();
  const baseUrl = (
    options.workerUrl ||
    workerUrl()
  ).replace(/\/+$/, "");
  const fetchImpl = options.fetchImpl || fetch;
  const headers = new Headers();
  const body =
    request.method === "GET" ||
    request.method === "HEAD"
      ? undefined
      : await request.text();

  [
    "cookie",
    "origin",
    "content-type",
    "accept",
  ].forEach(name => {
    const value =
      request.headers.get(name);
    if (value) headers.set(name, value);
  });

  let response;
  try {
    response = await fetchImpl(
      `${baseUrl}${path}${queryString ? `?${queryString}` : ""}`,
      {
        method: request.method,
        headers,
        body,
        redirect: "manual",
      }
    );
  } catch {
    return new Response(
      JSON.stringify({
        error:
          "The Worker API is unavailable.",
      }),
      {
        status: 502,
        headers: {
          "content-type":
            "application/json; charset=utf-8",
        },
      }
    );
  }

  const responseHeaders = new Headers(
    response.headers
  );
  if (path === "/api/session") {
    responseHeaders.set(
      "Cache-Control",
      "no-store"
    );
  }

  return new Response(response.body, {
    status: response.status,
    headers: responseHeaders,
  });
}

export default async function handler(request, response) {
  const protocol =
    request.headers["x-forwarded-proto"] || "https";
  const host = request.headers.host || "localhost";
  const body =
    request.method === "GET" ||
    request.method === "HEAD"
      ? undefined
      : typeof request.body === "string"
        ? request.body
        : JSON.stringify(request.body || {});
  const incoming = new Request(
    `${protocol}://${host}${request.url}`,
    {
      method: request.method,
      headers: new Headers(request.headers),
      body,
    }
  );
  const outgoing = await handleApiProxy(
    incoming,
    { path: request.query?.path }
  );

  response.statusCode = outgoing.status;
  outgoing.headers.forEach((value, key) => {
    if (
      key !== "content-encoding" &&
      key !== "content-length"
    ) {
      response.setHeader(key, value);
    }
  });
  response.end(await outgoing.text());
}
