import test from "node:test";
import assert from "node:assert/strict";
import {
  historyToTicks,
  mergeTickUpdate,
  ticksToCandles,
} from "./market.js";

test("aggregates tick history into one-second candles", () => {
  const candles = ticksToCandles([
    { epoch: 1, quote: 10 },
    { epoch: 1.5, quote: 12 },
    { epoch: 2, quote: 11 },
  ], 1);

  assert.equal(candles.length, 2);
  assert.deepEqual(candles[0], {
    epoch: 1,
    open: 10,
    high: 12,
    low: 10,
    close: 12,
  });
});

test("converts history arrays and merges live ticks", () => {
  const ticks = historyToTicks({
    prices: [10, 11],
    times: [1, 2],
  });
  assert.equal(ticks.length, 2);

  const merged = mergeTickUpdate(
    ticksToCandles(ticks, 1),
    { epoch: 2, quote: 12 },
    1
  );
  assert.equal(merged.at(-1).close, 12);
});
