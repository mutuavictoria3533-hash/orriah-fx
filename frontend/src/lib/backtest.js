import {
  analyzeStrategyCandles,
  normalizeCandles,
} from "./indicators.js";

export function backtestCandles(candles, config = {}) {
  const normalized = normalizeCandles(candles);
  const lookback = Math.max(
    30,
    Number(config.lookback || 30)
  );
  const threshold = Math.max(
    0,
    Math.min(100, Number(config.confidence || 40))
  );
  const stopLoss = Math.max(
    0,
    Number(config.stopLossPoints || 0)
  );
  const takeProfit = Math.max(
    0,
    Number(config.takeProfitPoints || 0)
  );
  const maxBars = Math.max(
    1,
    Number(config.maxBars || 20)
  );
  const initialBalance = Math.max(
    1,
    Number(config.initialBalance || 1000)
  );
  const stake = Math.max(
    0.01,
    Number(config.stake || 10)
  );
  const trades = [];
  let active = null;
  let balance = initialBalance;
  let peak = initialBalance;
  let maxDrawdown = 0;

  for (
    let index = lookback;
    index < normalized.length;
    index++
  ) {
    const candle = normalized[index];
    const analysis = analyzeStrategyCandles(
      normalized.slice(0, index + 1),
      config.strategyMode
    );

    if (!active) {
      if (
        analysis.confidence >= threshold &&
        ["BUY", "SELL"].includes(analysis.signal)
      ) {
        active = {
          direction: analysis.signal,
          entry: candle.close,
          entryEpoch: candle.epoch,
          entryIndex: index,
          entryConfidence: analysis.confidence,
        };
      }
      continue;
    }

    const move =
      active.direction === "BUY"
        ? candle.close - active.entry
        : active.entry - candle.close;
    const opposite =
      analysis.confidence >= threshold &&
      ((active.direction === "BUY" &&
        analysis.signal === "SELL") ||
        (active.direction === "SELL" &&
          analysis.signal === "BUY"));
    const barsHeld = index - active.entryIndex;
    const exit =
      opposite ||
      (stopLoss > 0 && move <= -stopLoss) ||
      (takeProfit > 0 && move >= takeProfit) ||
      barsHeld >= maxBars;

    if (!exit) continue;

    const profit =
      active.direction === "BUY"
        ? (candle.close - active.entry) *
          (stake / active.entry)
        : (active.entry - candle.close) *
          (stake / active.entry);
    balance += profit;
    peak = Math.max(peak, balance);
    maxDrawdown = Math.max(
      maxDrawdown,
      peak > 0 ? (peak - balance) / peak * 100 : 0
    );

    trades.push({
      direction: active.direction,
      entry: active.entry,
      exit: candle.close,
      entryEpoch: active.entryEpoch,
      exitEpoch: candle.epoch,
      profit,
      result: profit >= 0 ? "WIN" : "LOSS",
      confidence: active.entryConfidence,
      reason: opposite
        ? "Opposite indicator signal"
        : stopLoss > 0 && move <= -stopLoss
          ? "Stop loss"
          : takeProfit > 0 && move >= takeProfit
            ? "Take profit"
            : "Maximum holding period",
    });
    active = null;
  }

  if (active) {
    const candle = normalized.at(-1);
    const profit =
      active.direction === "BUY"
        ? (candle.close - active.entry) *
          (stake / active.entry)
        : (active.entry - candle.close) *
          (stake / active.entry);
    balance += profit;
    peak = Math.max(peak, balance);
    maxDrawdown = Math.max(
      maxDrawdown,
      peak > 0 ? (peak - balance) / peak * 100 : 0
    );
    trades.push({
      direction: active.direction,
      entry: active.entry,
      exit: candle.close,
      entryEpoch: active.entryEpoch,
      exitEpoch: candle.epoch,
      profit,
      result: profit >= 0 ? "WIN" : "LOSS",
      confidence: active.entryConfidence,
      reason: "End of historical sample",
    });
  }

  const wins = trades.filter(
    trade => trade.result === "WIN"
  ).length;
  const losses = trades.length - wins;
  const grossProfit = trades
    .filter(trade => trade.profit > 0)
    .reduce((sum, trade) => sum + trade.profit, 0);
  const grossLoss = Math.abs(
    trades
      .filter(trade => trade.profit < 0)
      .reduce((sum, trade) => sum + trade.profit, 0)
  );

  return {
    mode: "Historical simulation",
    sampleSize: normalized.length,
    trades,
    totalTrades: trades.length,
    wins,
    losses,
    winRate:
      trades.length ? wins / trades.length * 100 : 0,
    netProfit: balance - initialBalance,
    grossProfit,
    grossLoss,
    profitFactor:
      grossLoss > 0 ? grossProfit / grossLoss : 0,
    maxDrawdown,
    finalBalance: balance,
  };
}
