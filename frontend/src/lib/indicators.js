export function normalizeCandles(candles = []) {
  return candles
    .map(candle => ({
      epoch: Number(candle.epoch),
      open: Number(candle.open),
      high: Number(candle.high),
      low: Number(candle.low),
      close: Number(candle.close),
    }))
    .filter(candle =>
      [candle.epoch, candle.open, candle.high,
        candle.low, candle.close].every(Number.isFinite)
    )
    .sort((a, b) => a.epoch - b.epoch);
}

export function ema(values, period) {
  if (!values.length) return [];
  const multiplier = 2 / (period + 1);
  const result = [];
  let previous =
    values.slice(0, period).reduce((sum, value) =>
      sum + value, 0
    ) / Math.min(period, values.length);

  values.forEach((value, index) => {
    previous =
      index === 0
        ? value
        : (value - previous) * multiplier + previous;
    result.push(previous);
  });

  return result;
}

export function rsi(values, period = 14) {
  if (values.length < period + 1) return [];
  let gains = 0;
  let losses = 0;

  for (let i = 1; i <= period; i++) {
    const change = values[i] - values[i - 1];
    gains += Math.max(change, 0);
    losses += Math.max(-change, 0);
  }

  const result = [];
  let averageGain = gains / period;
  let averageLoss = losses / period;

  for (let i = period; i < values.length; i++) {
    if (i > period) {
      const change = values[i] - values[i - 1];
      averageGain =
        (averageGain * (period - 1) +
          Math.max(change, 0)) / period;
      averageLoss =
        (averageLoss * (period - 1) +
          Math.max(-change, 0)) / period;
    }

    const relative =
      averageLoss === 0 ? 100 :
        100 - 100 / (1 + averageGain / averageLoss);
    result.push(relative);
  }

  return result;
}

export function macd(values) {
  const fast = ema(values, 12);
  const slow = ema(values, 26);
  const line = values.map((_, index) =>
    fast[index] - slow[index]
  );
  const signal = ema(line, 9);

  return {
    line,
    signal,
    histogram: line.map((value, index) =>
      value - signal[index]
    ),
  };
}

export function atr(candles, period = 14) {
  if (candles.length < 2) return [];
  const ranges = [];

  for (let i = 1; i < candles.length; i++) {
    const current = candles[i];
    const previous = candles[i - 1];
    ranges.push(Math.max(
      current.high - current.low,
      Math.abs(current.high - previous.close),
      Math.abs(current.low - previous.close)
    ));
  }

  const result = [];
  let average =
    ranges.slice(0, period).reduce((sum, value) =>
      sum + value, 0
    ) / Math.min(period, ranges.length);

  ranges.forEach((range, index) => {
    average =
      index === 0
        ? range
        : (average * (period - 1) + range) / period;
    result.push(average);
  });

  return result;
}

export function supportResistance(candles, lookback = 20) {
  const recent = candles.slice(-lookback);
  if (!recent.length) {
    return { support: null, resistance: null };
  }

  return {
    support: Math.min(...recent.map(c => c.low)),
    resistance: Math.max(...recent.map(c => c.high)),
  };
}

export function analyzeCandles(candles) {
  const normalized = normalizeCandles(candles);
  const closes = normalized.map(c => c.close);

  if (normalized.length < 30) {
    return {
      signal: "WAIT",
      confidence: 0,
      score: 50,
      reasons: [
        "At least 30 candles are required for indicator analysis.",
      ],
      ema9: null,
      ema21: null,
      rsi: null,
      macd: null,
      atr: null,
      support: null,
      resistance: null,
    };
  }

  const ema9 = ema(closes, 9);
  const ema21 = ema(closes, 21);
  const rsiValues = rsi(closes, 14);
  const macdValues = macd(closes);
  const atrValues = atr(normalized, 14);
  const levels = supportResistance(normalized);
  const last = closes.at(-1);
  const previous = closes.at(-2);
  const currentRsi = rsiValues.at(-1);
  const currentMacd =
    macdValues.histogram.at(-1);
  const fast = ema9.at(-1);
  const slow = ema21.at(-1);
  let score = 50;
  const reasons = [];

  if (fast > slow) {
    score += 15;
    reasons.push("EMA 9 is above EMA 21.");
  } else if (fast < slow) {
    score -= 15;
    reasons.push("EMA 9 is below EMA 21.");
  }

  if (currentRsi > 70) {
    score -= 10;
    reasons.push("RSI indicates overbought conditions.");
  } else if (currentRsi < 30) {
    score += 10;
    reasons.push("RSI indicates oversold conditions.");
  }

  if (currentMacd > 0) {
    score += 10;
    reasons.push("MACD histogram is positive.");
  } else if (currentMacd < 0) {
    score -= 10;
    reasons.push("MACD histogram is negative.");
  }

  if (last > previous) {
    score += 5;
    reasons.push("The latest candle closed higher.");
  } else if (last < previous) {
    score -= 5;
    reasons.push("The latest candle closed lower.");
  }

  score = Math.max(0, Math.min(100, score));
  const signal =
    score >= 65 ? "BUY" :
      score <= 35 ? "SELL" : "WAIT";

  return {
    signal,
    confidence: Math.round(
      Math.abs(score - 50) * 2
    ),
    score: Math.round(score),
    reasons,
    ema9: fast,
    ema21: slow,
    rsi: currentRsi,
    macd: currentMacd,
    atr: atrValues.at(-1),
    support: levels.support,
    resistance: levels.resistance,
  };
}

export function analyzeStrategyCandles(candles, mode = "technical") {
  const analysis = analyzeCandles(candles);
  if (mode !== "hybrid") return analysis;

  const normalized = normalizeCandles(candles);
  const recent = normalized.slice(-5);
  const average =
    recent.reduce((sum, candle) => sum + candle.close, 0) /
    Math.max(recent.length, 1);
  const latest = normalized.at(-1)?.close;
  const momentum =
    Number.isFinite(latest) && average !== 0
      ? (latest - average) / average * 100
      : 0;
  const aligned =
    (analysis.signal === "BUY" && momentum > 0) ||
    (analysis.signal === "SELL" && momentum < 0);
  const confidence = Math.max(
    0,
    Math.min(
      100,
      analysis.confidence +
        (aligned ? 10 : analysis.signal === "WAIT" ? 0 : -10)
    )
  );

  return {
    ...analysis,
    confidence,
    reasons: [
      ...analysis.reasons,
      aligned
        ? "Momentum confirms the technical signal."
        : analysis.signal === "WAIT"
          ? "Momentum is neutral."
          : "Momentum conflicts with the technical signal.",
    ],
  };
}
