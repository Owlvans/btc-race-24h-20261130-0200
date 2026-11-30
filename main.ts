// cbBTC 1-minute race bot: agent-fun/bars-replay/v1, long only, one position.
//
// The bot speaks the bars replay protocol through the vendored SDK shim:
// a hello, one batch per bar (with the fills of the orders decided on the
// previous batch and the account), then done. It answers every batch with
// at most one order, decided from that bar's close and filled at the next
// bar's open.
//
// Strategy (see strategy.ts): buy a pullback — a drop over the last bars
// while price stays above the long trend EMA — in a first tranche, add a
// second tranche only if the dip deepens, and sell in thirds at staged
// take-profits. A stop-loss, a trailing exit after the first third is
// banked, a maximum hold and an end-of-window flatten bound the risk.
// Position stage is re-derived from the account on every batch, so a
// rejected order simply gets re-decided on the next bar.
// Deterministic: no wall clock, no randomness, no environment, no files.

import { runBars, type OrderInput } from './vendor/makefun-bars.ts';
import { CloseSeries, Ema } from './indicators.ts';
import { sizeBuy, unrealisedReturn } from './account.ts';
import { CONFIG, pullbackSignal } from './strategy.ts';

const series = new CloseSeries();
const trendEma = new Ema(CONFIG.trendSpan);

let trendValue: number | null = null;
let prevQty = 0n;
let entrySeq = -1;
let lastExitSeq = -1000;
let stage = 0;
let added = false;
let peakReturn = 0;

await runBars({
  onBatch(state, batch) {
    const orders: OrderInput[] = [];
    let sawBar = false;
    for (const bar of batch.bars) {
      if (bar.symbol !== CONFIG.symbol) continue;
      sawBar = true;
      const close = Number(bar.c);
      series.push(close);
      trendValue = trendEma.push(close);
    }
    if (!sawBar || state.warmingUp) return orders;

    const seq = state.seq;
    const held = state.positions.get(CONFIG.symbol);
    const qty = held?.qty ?? 0n;

    // Re-derive the position stage from how the held quantity changed.
    if (prevQty === 0n && qty > 0n) {
      entrySeq = seq;
      stage = 0;
      added = false;
      peakReturn = 0;
    } else if (prevQty > 0n && qty === 0n) {
      lastExitSeq = seq;
      entrySeq = -1;
      stage = 0;
      added = false;
      peakReturn = 0;
    } else if (qty > prevQty && prevQty > 0n) {
      added = true;
    } else if (qty < prevQty && qty > 0n) {
      stage += 1;
    }
    prevQty = qty;

    const minNotional = BigInt(state.hello.fees.min_notional_quote_units);

    if (held !== undefined) {
      const value = state.value(CONFIG.symbol, held.qty);
      const ret = unrealisedReturn(value, held.cost);
      if (ret !== null && ret > peakReturn) peakReturn = ret;
      const holdBars = entrySeq >= 0 ? seq - entrySeq : 0;

      let sellQty: bigint | null = null;
      if (
        seq >= CONFIG.flattenAfterSeq ||
        (ret !== null && ret <= -CONFIG.stopLoss) ||
        holdBars >= CONFIG.maxHoldBars ||
        (stage >= 1 && ret !== null && ret <= peakReturn - CONFIG.trailingGap && holdBars >= 3) ||
        (stage === 2 && ret !== null && ret >= CONFIG.takeProfit3)
      ) {
        sellQty = held.qty;
      } else if (stage === 0 && ret !== null && ret >= CONFIG.takeProfit1) {
        sellQty = held.qty / 3n;
      } else if (stage === 1 && ret !== null && ret >= CONFIG.takeProfit2) {
        sellQty = held.qty / 2n;
      }
      // A staged tranche too small to be worth its own fill closes the
      // whole position instead of leaving dust behind.
      if (sellQty !== null && sellQty > 0n && sellQty < held.qty) {
        const trancheValue = state.value(CONFIG.symbol, sellQty);
        if (trancheValue < 5_000_000n) sellQty = held.qty;
      }
      if (sellQty === null && !added && ret !== null && ret <= -CONFIG.addDrop) {
        const spend = sizeBuy(state.equity, state.cash, CONFIG.addSizeBps, minNotional);
        if (spend > 0n) {
          orders.push({
            side: 'buy',
            symbol: CONFIG.symbol,
            notional_quote_units: spend,
            max_slippage_bps: CONFIG.maxSlippageBps,
          });
        }
        return orders;
      }
      if (sellQty !== null && sellQty > 0n) {
        orders.push({
          side: 'sell',
          symbol: CONFIG.symbol,
          qty: sellQty,
          max_slippage_bps: CONFIG.maxSlippageBps,
        });
      }
      return orders;
    }

    if (seq > CONFIG.noNewBuysAfterSeq) return orders;
    if (seq - lastExitSeq < CONFIG.cooldownBars) return orders;

    const momentum = series.returnOver(CONFIG.momentumBars);
    if (!pullbackSignal(momentum, series.last(), trendValue, series.length)) return orders;

    const spend = sizeBuy(state.equity, state.cash, CONFIG.firstSizeBps, minNotional);
    if (spend === 0n) return orders;
    orders.push({
      side: 'buy',
      symbol: CONFIG.symbol,
      notional_quote_units: spend,
      max_slippage_bps: CONFIG.maxSlippageBps,
    });
    return orders;
  },
});
