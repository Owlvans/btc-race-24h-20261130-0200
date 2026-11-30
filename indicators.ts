// Indicators for 1-minute cbBTC bars: EMA, RSI (Wilder), realised volatility
// and lookback returns. All float64 arithmetic in a fixed order, so two runs
// over the same bars produce identical values and identical orders.

export class Ema {
  span: number;
  value: number | null = null;
  constructor(span: number) {
    this.span = span;
  }
  /** Seeded with the first close, then moves 2 / (span + 1) toward each new one. */
  push(x: number): number | null {
    if (this.value === null) {
      this.value = x;
      return this.value;
    }
    this.value += (2 / (this.span + 1)) * (x - this.value);
    return this.value;
  }
}

export class Rsi {
  period: number;
  #last: number | null = null;
  #first: number[] = [];
  #gain: number | null = null;
  #loss: number | null = null;
  constructor(period: number) {
    this.period = period;
  }
  push(close: number): number | null {
    if (this.#last !== null) {
      const change = close - this.#last;
      const up = change > 0 ? change : 0;
      const down = change < 0 ? -change : 0;
      if (this.#gain === null || this.#loss === null) {
        this.#first.push(change);
        if (this.#first.length === this.period) {
          this.#gain = this.#first.reduce((a, x) => a + (x > 0 ? x : 0), 0) / this.period;
          this.#loss = this.#first.reduce((a, x) => a + (x < 0 ? -x : 0), 0) / this.period;
        }
      } else {
        this.#gain = (this.#gain * (this.period - 1) + up) / this.period;
        this.#loss = (this.#loss * (this.period - 1) + down) / this.period;
      }
    }
    this.#last = close;
    if (this.#gain === null || this.#loss === null) return null;
    const moved = this.#gain + this.#loss;
    return moved === 0 ? 50 : (100 * this.#gain) / moved;
  }
}

/** Trailing closes with lookback return and per-bar return volatility. */
export class CloseSeries {
  closes: number[] = [];
  push(close: number): void {
    this.closes.push(close);
    if (this.closes.length > 240) this.closes.shift();
  }
  get length(): number {
    return this.closes.length;
  }
  last(): number | null {
    return this.closes.length === 0 ? null : this.closes[this.closes.length - 1]!;
  }
  /** Return over the last k bars, or null when history is too short. */
  returnOver(k: number): number | null {
    if (this.closes.length <= k) return null;
    const prev = this.closes[this.closes.length - 1 - k]!;
    const now = this.closes[this.closes.length - 1]!;
    return prev === 0 ? null : now / prev - 1;
  }
  /** Standard deviation of the last k one-bar returns. */
  volatility(k: number): number | null {
    if (this.closes.length <= k) return null;
    const rets: number[] = [];
    for (let i = this.closes.length - k; i < this.closes.length; i++) {
      const prev = this.closes[i - 1]!;
      rets.push(prev === 0 ? 0 : this.closes[i]! / prev - 1);
    }
    const mean = rets.reduce((a, b) => a + b, 0) / rets.length;
    const variance = rets.reduce((a, b) => a + (b - mean) * (b - mean), 0) / rets.length;
    return Math.sqrt(variance);
  }
}
