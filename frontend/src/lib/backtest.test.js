import test from "node:test";
import assert from "node:assert/strict";
import { backtestCandles } from "./backtest.js";

test("runs a historical simulation and reports metrics", () => {
  const candles = Array.from(
    { length: 120 },
    (_, index) => {
      const close = 100 + index * 0.2;
      return {
        epoch: index * 60,
        open: close - 0.1,
        high: close + 0.2,
        low: close - 0.2,
        close,
      };
    }
  );

  const result = backtestCandles(candles, {
    lookback: 30,
    confidence: 40,
    stopLossPoints: 10,
    takeProfitPoints: 20,
    maxBars: 20,
    stake: 10,
  });

  assert.equal(result.mode, "Historical simulation");
  assert.equal(result.sampleSize, 120);
  assert.equal(result.totalTrades, result.trades.length);
  assert.ok(result.finalBalance > 0);
});
