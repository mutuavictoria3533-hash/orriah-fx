import test from "node:test";
import assert from "node:assert/strict";
import {
  evaluateRisk,
  validateTradeRequest,
} from "./lib.js";

test("allows a stake within server-side risk limits", () => {
  const result = evaluateRisk({
    stake: 5,
    balance: 1000,
    currentExposure: 20,
    dailyLoss: 10,
    riskSettings: {
      riskPercent: 1,
      maxExposurePercent: 20,
      maxStake: 10,
      dailyLossLimit: 100,
    },
  });

  assert.equal(result.allowed, true);
  assert.equal(result.riskAmount, 10);
});

test("blocks emergency stop and reached loss limits", () => {
  assert.equal(
    evaluateRisk({
      stake: 5,
      balance: 1000,
      riskSettings: { emergencyStop: true },
    }).allowed,
    false
  );

  assert.equal(
    evaluateRisk({
      stake: 5,
      balance: 1000,
      dailyLoss: 100,
      riskSettings: { dailyLossLimit: 100 },
    }).allowed,
    false
  );
});

test("requires explicit confirmation and validates trade fields", () => {
  const invalid = validateTradeRequest({
    accountId: "CR123",
    symbol: "R_100",
    contractType: "MULTUP",
    duration: 5,
    stake: 10,
    currency: "USD",
    confirmed: false,
  });

  assert.match(invalid.error, /confirmation/);

  const valid = validateTradeRequest({
    accountId: "CR123",
    symbol: "R_100",
    contractType: "MULTUP",
    duration: 5,
    stake: 10,
    currency: "USD",
    confirmed: true,
  });

  assert.equal(valid.accountId, "CR123");
});
