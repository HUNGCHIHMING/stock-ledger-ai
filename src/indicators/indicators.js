export function calcSMA(values, period) {
  const out = new Array(values.length).fill(null);
  if (!Array.isArray(values) || period <= 0) return out;
  let sum = 0;
  let valid = 0;
  for (let i = 0; i < values.length; i++) {
    const v = Number(values[i]);
    if (Number.isFinite(v)) {
      sum += v;
      valid++;
    }
    if (i >= period) {
      const old = Number(values[i - period]);
      if (Number.isFinite(old)) {
        sum -= old;
        valid--;
      }
    }
    if (i >= period - 1 && valid === period) {
      out[i] = Math.round((sum / period) * 10000) / 10000;
    }
  }
  return out;
}

export function calcEMA(values, period) {
  const out = new Array(values.length).fill(null);
  if (!Array.isArray(values) || values.length < period || period <= 0) return out;
  const k = 2 / (period + 1);
  let seedSum = 0;
  for (let i = 0; i < period; i++) {
    const v = Number(values[i]);
    if (!Number.isFinite(v)) return out;
    seedSum += v;
  }
  let ema = seedSum / period;
  out[period - 1] = ema;
  for (let i = period; i < values.length; i++) {
    const v = Number(values[i]);
    if (Number.isFinite(v)) {
      ema = v * k + ema * (1 - k);
    }
    out[i] = Math.round(ema * 10000) / 10000;
  }
  return out;
}

export function calcBollinger(closes, period = 20, mult = 2) {
  const n = closes.length;
  const upper = new Array(n).fill(null);
  const middle = calcSMA(closes, period);
  const lower = new Array(n).fill(null);
  for (let i = period - 1; i < n; i++) {
    const mid = middle[i];
    if (mid === null) continue;
    let variance = 0;
    for (let j = i - period + 1; j <= i; j++) {
      const d = closes[j] - mid;
      variance += d * d;
    }
    const std = Math.sqrt(variance / period);
    upper[i] = Math.round((mid + mult * std) * 10000) / 10000;
    lower[i] = Math.round((mid - mult * std) * 10000) / 10000;
  }
  return { upper, middle, lower };
}

export function calcMACD(closes, fast = 12, slow = 26, signal = 9) {
  const n = closes.length;
  const emaFast = calcEMA(closes, fast);
  const emaSlow = calcEMA(closes, slow);
  const dif = new Array(n).fill(null);
  for (let i = 0; i < n; i++) {
    if (emaFast[i] !== null && emaSlow[i] !== null) {
      dif[i] = Math.round((emaFast[i] - emaSlow[i]) * 10000) / 10000;
    }
  }
  const firstDifIdx = dif.findIndex((v) => v !== null);
  const dea = new Array(n).fill(null);
  const hist = new Array(n).fill(null);
  if (firstDifIdx !== -1) {
    const validDif = dif.slice(firstDifIdx);
    const sigSub = calcEMA(validDif, signal);
    for (let j = 0; j < sigSub.length; j++) {
      const idx = firstDifIdx + j;
      if (sigSub[j] !== null) {
        dea[idx] = sigSub[j];
        hist[idx] = Math.round((dif[idx] - sigSub[j]) * 10000) / 10000;
      }
    }
  }
  return { dif, dea, hist };
}

export function calcKD(candles, period = 9) {
  const n = candles.length;
  const k = new Array(n).fill(null);
  const d = new Array(n).fill(null);
  let prevK = 50;
  let prevD = 50;
  for (let i = 0; i < n; i++) {
    if (i < period - 1) continue;
    let hh = -Infinity;
    let ll = Infinity;
    for (let j = i - period + 1; j <= i; j++) {
      if (candles[j].high > hh) hh = candles[j].high;
      if (candles[j].low < ll) ll = candles[j].low;
    }
    const rsv = hh > ll ? ((candles[i].close - ll) / (hh - ll)) * 100 : 50;
    const curK = (2 / 3) * prevK + (1 / 3) * rsv;
    const curD = (2 / 3) * prevD + (1 / 3) * curK;
    k[i] = Math.round(curK * 100) / 100;
    d[i] = Math.round(curD * 100) / 100;
    prevK = curK;
    prevD = curD;
  }
  return { k, d };
}

export function calcRSI(closes, period = 14) {
  const n = closes.length;
  const out = new Array(n).fill(null);
  if (n <= period || period <= 0) return out;
  let avgGain = 0;
  let avgLoss = 0;
  for (let i = 1; i <= period; i++) {
    const diff = closes[i] - closes[i - 1];
    if (diff >= 0) avgGain += diff;
    else avgLoss += Math.abs(diff);
  }
  const toRsi = (gain, loss) => {
    if (gain === 0 && loss === 0) return 50;
    if (loss === 0) return 100;
    return Math.round((100 - 100 / (1 + gain / loss)) * 100) / 100;
  };
  avgGain /= period;
  avgLoss /= period;
  out[period] = toRsi(avgGain, avgLoss);
  for (let i = period + 1; i < n; i++) {
    const diff = closes[i] - closes[i - 1];
    const gain = diff > 0 ? diff : 0;
    const loss = diff < 0 ? Math.abs(diff) : 0;
    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;
    out[i] = toRsi(avgGain, avgLoss);
  }
  return out;
}

export function calcAll(candles) {
  const list = Array.isArray(candles) ? candles : [];
  const closes = list.map((c) => Number(c.close) || 0);
  const volumes = list.map((c) => Number(c.volume) || 0);
  return {
    closes,
    volumes,
    ma5: calcSMA(closes, 5),
    ma10: calcSMA(closes, 10),
    ma20: calcSMA(closes, 20),
    ma60: calcSMA(closes, 60),
    ma120: calcSMA(closes, 120),
    ma240: calcSMA(closes, 240),
    boll: calcBollinger(closes, 20, 2),
    macd: calcMACD(closes, 12, 26, 9),
    kd: calcKD(list, 9),
    rsi6: calcRSI(closes, 6),
    rsi14: calcRSI(closes, 14),
    volMa5: calcSMA(volumes, 5),
    volMa20: calcSMA(volumes, 20),
  };
}
