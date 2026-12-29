import test from "node:test";
import assert from "node:assert/strict";
import {
  analyzeCandles,
  normalizeCandles,
} from "./indicators.js";

test("normalizes and sorts candle data", () => {
  const normalized = normalizeCandles([
    { epoch: 2, open: 2, high: 3, low: 1, close: 2 },
    { epoch: 1, open: 1, high: 2, low: 0, close: 1 },
  ]);

  assert.deepEqual(
    normalized.map(candle => candle.epoch),
    [1, 2]
  );
});

test("returns WAIT with no confidence for insufficient candles", () => {
  const analysis = analyzeCandles([
    { epoch: 1, open: 1, high: 2, low: 0, close: 1 },
  ]);

  assert.equal(analysis.signal, "WAIT");
  assert.equal(analysis.confidence, 0);
  assert.equal(analysis.ema9, null);
});

test("calculates a deterministic technical signal", () => {
  const candles = Array.from({ length: 80 }, (_, index) => {
    const close = 100 + index * 0.5;
    return {
      epoch: index,
      open: close - 0.2,
      high: close + 0.3,
      low: close - 0.3,
      close,
    };
  });
  const analysis = analyzeCandles(candles);

  assert.equal(analysis.signal, "BUY");
  assert.ok(analysis.confidence > 0);
  assert.ok(analysis.reasons.length > 0);
});
