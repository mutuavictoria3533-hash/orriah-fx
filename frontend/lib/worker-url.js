export const DEFAULT_WORKER_URL =
  "https://orriah-fx-api.mutuavictoria3533.workers.dev";

export function workerUrl(env = process.env) {
  return (
    env.DERIV_WORKER_URL ||
    DEFAULT_WORKER_URL
  ).replace(/\/+$/, "");
}
