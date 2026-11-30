// Strategy configuration for the cbBTC 1-minute race bot.
//
// Direction: buy pullbacks inside an uptrend. The bot waits for a sharp
// short-term drop (a fall over the last momentumBars closes) while the
// price still sits above its long EMA, so it buys a dip in a rising market
// rather than catching a falling knife. A round trip costs roughly 26 bps
// at full size and less at the partial sizes used here, so exits are staged
// in thirds at gains well above that cost. Risk is bounded by a stop-loss,
// a scale-in only on a further dip (never after a rise), a trailing exit
// once the first third is banked, a maximum hold, and a flatten near the
// end of the window. A cooldown after each exit avoids churn on flat bars.

export const CONFIG = {
  symbol: 'CBBTC',
  trendSpan: 200,
  momentumBars: 10,
  pullbackThreshold: 0.0035,
  firstSizeBps: 7500n,
  addSizeBps: 2500n,
  addDrop: 0.0025,
  takeProfit1: 0.004,
  takeProfit2: 0.007,
  takeProfit3: 0.01,
  stopLoss: 0.007,
  trailingGap: 0.003,
  maxHoldBars: 90,
  cooldownBars: 3,
  maxSlippageBps: 120,
  noNewBuysAfterSeq: 1400,
  flattenAfterSeq: 1425,
} as const;

/** True when a pullback entry is signalled on the latest bar. */
export function pullbackSignal(
  momentum: number | null,
  close: number | null,
  trend: number | null,
  barsSeen: number,
): boolean {
  if (momentum === null || close === null || trend === null) return false;
  if (barsSeen <= CONFIG.trendSpan) return false;
  if (momentum >= -CONFIG.pullbackThreshold) return false;
  return close > trend;
}
