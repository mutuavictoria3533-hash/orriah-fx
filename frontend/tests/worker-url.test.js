import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_WORKER_URL,
  workerUrl,
} from "../lib/worker-url.js";

test("uses the production Worker fallback", () => {
  assert.equal(
    workerUrl({}),
    "https://orriah-fx-api.mutuavictoria3533.workers.dev"
  );
  assert.equal(
    DEFAULT_WORKER_URL,
    "https://orriah-fx-api.mutuavictoria3533.workers.dev"
  );
});

test("uses and normalizes DERIV_WORKER_URL", () => {
  assert.equal(
    workerUrl({
      DERIV_WORKER_URL:
        "https://worker.test/",
    }),
    "https://worker.test"
  );
});
