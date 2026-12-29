export const TIMEFRAMES = [
  { value: "1", label: "1 second" },
  { value: "60", label: "1 minute" },
  { value: "120", label: "2 minutes" },
  { value: "300", label: "5 minutes" },
  { value: "900", label: "15 minutes" },
  { value: "3600", label: "60 minutes" },
];

export function historyToTicks(history = {}) {
  const prices = Array.isArray(history.prices)
    ? history.prices
    : [];
  const times = Array.isArray(history.times)
    ? history.times
    : [];

  return prices.map((price, index) => ({
    epoch: times[index],
    quote: price,
  }));
}

export function ticksToCandles(
  ticks = [],
  intervalSeconds = 1
) {
  const interval = Number(intervalSeconds);
  if (!Number.isFinite(interval) || interval <= 0) {
    return [];
  }

  const grouped = new Map();

  ticks.forEach(tick => {
    const epoch = Number(tick.epoch ?? tick.time);
    const price = Number(tick.quote ?? tick.price);
    if (!Number.isFinite(epoch) || !Number.isFinite(price)) {
      return;
    }

    const bucket =
      Math.floor(epoch / interval) * interval;
    const current = grouped.get(bucket);

    if (!current) {
      grouped.set(bucket, {
        epoch: bucket,
        open: price,
        high: price,
        low: price,
        close: price,
      });
      return;
    }

    current.high = Math.max(current.high, price);
    current.low = Math.min(current.low, price);
    current.close = price;
  });

  return Array.from(grouped.values()).sort(
    (a, b) => a.epoch - b.epoch
  );
}

export function mergeCandleUpdate(candles, update) {
  const epoch = Number(update.epoch);
  const open = Number(update.open);
  const high = Number(update.high);
  const low = Number(update.low);
  const close = Number(update.close);

  if (
    !Number.isFinite(epoch) ||
    ![open, high, low, close].every(Number.isFinite)
  ) {
    return candles;
  }

  const next = candles.slice();
  const index = next.findIndex(
    candle => candle.epoch === epoch
  );
  const candle = { epoch, open, high, low, close };

  if (index === -1) {
    next.push(candle);
  } else {
    next[index] = candle;
  }

  return next
    .sort((a, b) => a.epoch - b.epoch)
    .slice(-500);
}

export function mergeTickUpdate(
  candles,
  tick,
  intervalSeconds = 1
) {
  const epoch = Number(tick.epoch);
  const price = Number(tick.quote);
  const interval = Number(intervalSeconds);

  if (
    !Number.isFinite(epoch) ||
    !Number.isFinite(price) ||
    !Number.isFinite(interval) ||
    interval <= 0
  ) {
    return candles;
  }

  const bucket =
    Math.floor(epoch / interval) * interval;
  const next = candles.slice();
  const index = next.findIndex(
    candle => candle.epoch === bucket
  );

  if (index === -1) {
    next.push({
      epoch: bucket,
      open: price,
      high: price,
      low: price,
      close: price,
    });
  } else {
    const candle = next[index];
    next[index] = {
      ...candle,
      high: Math.max(candle.high, price),
      low: Math.min(candle.low, price),
      close: price,
    };
  }

  return next
    .sort((a, b) => a.epoch - b.epoch)
    .slice(-500);
}
