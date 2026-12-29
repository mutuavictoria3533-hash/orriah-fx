import test from "node:test";
import assert from "node:assert/strict";
import {
  selectValidAccount,
} from "./account.js";

test("keeps a valid stored account", () => {
  const id = selectValidAccount(
    [
      {
        account_id: "VRTC123",
        account_type: "demo",
      },
      {
        account_id: "CR123",
        account_type: "real",
      },
    ],
    "CR123",
    "demo"
  );
  assert.equal(id, "CR123");
});

test("replaces a stale stored account with a demo account", () => {
  const id = selectValidAccount(
    [
      {
        account_id: "VRTC123",
        account_type: "demo",
      },
      {
        account_id: "CR123",
        account_type: "real",
      },
    ],
    "STALE123",
    "demo"
  );
  assert.equal(id, "VRTC123");
});

test("returns an empty ID when no accounts exist", () => {
  assert.equal(
    selectValidAccount([], "STALE123", "demo"),
    ""
  );
});

test("does not select an inactive account", () => {
  const id = selectValidAccount(
    [
      {
        account_id: "VRTC123",
        account_type: "demo",
        status: "inactive",
      },
      {
        account_id: "CR123",
        account_type: "real",
        status: "active",
      },
    ],
    "VRTC123",
    "demo"
  );
  assert.equal(id, "CR123");
});
