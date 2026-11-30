// Position bookkeeping: entry price from the harness account, bars held,
// and position sizing against cash and the latest pool depth.

export interface HeldInfo {
  qty: bigint;
  cost: bigint;
  /** Average entry price in raw price units, cost / qty scaled to USDC. */
  entryValueQuote: bigint;
}

/** Unrealised return of a held position at the latest close, as a fraction. */
export function unrealisedReturn(
  valueQuote: bigint,
  costQuote: bigint,
): number | null {
  if (costQuote === 0n) return null;
  return Number(valueQuote - costQuote) / Number(costQuote);
}

/** Spend for the next buy: a fixed fraction of equity, capped by cash. */
export function sizeBuy(
  equity: bigint,
  cash: bigint,
  fractionBps: bigint,
  minNotional: bigint,
): bigint {
  let spend = (equity * fractionBps) / 10000n;
  if (spend > cash) spend = cash;
  if (spend < minNotional) return 0n;
  return spend;
}
