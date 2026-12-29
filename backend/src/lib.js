export const RISK_DEFAULTS = {
  riskPercent: 1,
  maxExposurePercent: 20,
  maxStake: 0,
  dailyLossLimit: 0,
  maxDrawdownPercent: 0,
  emergencyStop: false,
};

export function safeSettings(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return null;
  }

  const copy = {};
  const allowed = [
    "accountPreferences",
    "tradingPreferences",
    "scannerSettings",
    "notificationSettings",
    "riskSettings",
    "botState",
  ];

  for (const key of allowed) {
    if (key in value) copy[key] = value[key];
  }

  return copy;
}

export function normalizeRiskSettings(value = {}) {
  const source =
    value && typeof value === "object" && !Array.isArray(value)
      ? value
      : {};

  return {
    riskPercent: finiteOr(
      source.riskPercent,
      RISK_DEFAULTS.riskPercent
    ),
    maxExposurePercent: finiteOr(
      source.maxExposurePercent,
      RISK_DEFAULTS.maxExposurePercent
    ),
    maxStake: finiteOr(source.maxStake, RISK_DEFAULTS.maxStake),
    dailyLossLimit: finiteOr(
      source.dailyLossLimit,
      RISK_DEFAULTS.dailyLossLimit
    ),
    maxDrawdownPercent: finiteOr(
      source.maxDrawdownPercent,
      RISK_DEFAULTS.maxDrawdownPercent
    ),
    emergencyStop:
      source.emergencyStop === true,
  };
}

function finiteOr(value, fallback) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

export function evaluateRisk({
  stake,
  balance,
  currentExposure = 0,
  dailyLoss = 0,
  drawdownPercent = 0,
  riskSettings = {},
}) {
  const normalizedStake = Number(stake);
  const normalizedBalance = Number(balance);
  const normalizedExposure = Number(currentExposure);
  const normalizedDailyLoss = Number(dailyLoss);
  const normalizedDrawdown = Number(drawdownPercent);

  if (
    !Number.isFinite(normalizedStake) ||
    normalizedStake <= 0 ||
    !Number.isFinite(normalizedBalance) ||
    normalizedBalance <= 0 ||
    !Number.isFinite(normalizedExposure) ||
    normalizedExposure < 0 ||
    !Number.isFinite(normalizedDailyLoss) ||
    normalizedDailyLoss < 0 ||
    !Number.isFinite(normalizedDrawdown) ||
    normalizedDrawdown < 0
  ) {
    return {
      allowed: false,
      reason: "Invalid risk values.",
    };
  }

  const risk = normalizeRiskSettings(riskSettings);

  if (risk.emergencyStop) {
    return {
      allowed: false,
      reason: "Emergency stop is active.",
    };
  }

  const riskAmount =
    normalizedBalance * risk.riskPercent / 100;
  const exposureLimit =
    normalizedBalance * risk.maxExposurePercent / 100;

  if (risk.riskPercent <= 0 || risk.riskPercent > 100) {
    return {
      allowed: false,
      reason: "Risk percentage is outside the allowed range.",
    };
  }

  if (
    risk.maxExposurePercent <= 0 ||
    risk.maxExposurePercent > 100
  ) {
    return {
      allowed: false,
      reason: "Exposure percentage is outside the allowed range.",
    };
  }

  if (normalizedStake > riskAmount) {
    return {
      allowed: false,
      reason:
        `Stake exceeds the configured ${risk.riskPercent}% risk limit.`,
    };
  }

  if (
    risk.maxStake > 0 &&
    normalizedStake > risk.maxStake
  ) {
    return {
      allowed: false,
      reason:
        `Stake exceeds the configured maximum stake of ${risk.maxStake}.`,
    };
  }

  if (
    normalizedExposure + normalizedStake >
    exposureLimit
  ) {
    return {
      allowed: false,
      reason: "Trade exceeds the maximum exposure limit.",
    };
  }

  if (
    risk.dailyLossLimit > 0 &&
    normalizedDailyLoss >= risk.dailyLossLimit
  ) {
    return {
      allowed: false,
      reason: "Daily loss limit has been reached.",
    };
  }

  if (
    risk.maxDrawdownPercent > 0 &&
    normalizedDrawdown >= risk.maxDrawdownPercent
  ) {
    return {
      allowed: false,
      reason: "Maximum drawdown limit has been reached.",
    };
  }

  return {
    allowed: true,
    riskAmount,
    exposureLimit,
  };
}

export function validateTradeRequest(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { error: "Invalid trade request." };
  }

  const accountId = String(value.accountId || "");
  const symbol = String(value.symbol || "");
  const contractType = String(value.contractType || "");
  const duration = Number(value.duration);
  const stake = Number(value.stake);
  const currency = String(value.currency || "");
  const durationUnit = String(value.durationUnit || "s");

  if (!/^[A-Za-z0-9_-]{3,64}$/.test(accountId)) {
    return { error: "Invalid Deriv account ID." };
  }
  if (!/^[A-Za-z0-9_]{2,30}$/.test(symbol)) {
    return { error: "Invalid Deriv market symbol." };
  }
  if (
    ![
      "HIGHER",
      "LOWER",
      "MULTUP",
      "MULTDOWN",
      "CALL",
      "PUT",
    ].includes(contractType)
  ) {
    return { error: "Unsupported contract type." };
  }
  if (
    !Number.isInteger(duration) ||
    duration <= 0 ||
    duration > 99999999
  ) {
    return { error: "Invalid contract duration." };
  }
  if (
    !Number.isFinite(stake) ||
    stake <= 0 ||
    stake > 1000000
  ) {
    return { error: "Invalid trade stake." };
  }
  if (!/^[A-Za-z0-9]{2,20}$/.test(currency)) {
    return { error: "Invalid account currency." };
  }
  if (!["d", "m", "s", "h", "t"].includes(durationUnit)) {
    return { error: "Invalid duration unit." };
  }
  if (value.confirmed !== true) {
    return { error: "Explicit trade confirmation is required." };
  }

  return {
    accountId,
    symbol,
    contractType,
    duration,
    stake,
    currency,
    durationUnit,
    realMoneyConfirmed: value.realMoneyConfirmed === true,
    limitOrder:
      value.limitOrder &&
      typeof value.limitOrder === "object"
        ? value.limitOrder
        : null,
    idempotencyKey:
      typeof value.idempotencyKey === "string"
        ? value.idempotencyKey
        : "",
  };
}
