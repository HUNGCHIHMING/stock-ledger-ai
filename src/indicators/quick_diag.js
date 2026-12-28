export function calcQuickDiagnosis(candles, ind, instRows) {
  if (!Array.isArray(candles) || candles.length === 0) {
    return { available: false };
  }
  const n = candles.length;
  const last = candles[n - 1];
  const prev = n >= 2 ? candles[n - 2] : null;
  const close = Number(last.close) || 0;
  const prevClose = prev ? Number(prev.close) || 0 : close;
  const change = close - prevClose;
  const changePct = prevClose > 0 ? (change / prevClose) * 100 : 0;

  // 52週高低點（約近 250 個交易日）
  const w52Slice = candles.slice(Math.max(0, n - 250));
  let high52 = -Infinity;
  let low52 = Infinity;
  for (const c of w52Slice) {
    if (c.high > high52) high52 = c.high;
    if (c.low < low52) low52 = c.low;
  }
  const pos52Pct = high52 > low52 ? Math.max(0, Math.min(100, ((close - low52) / (high52 - low52)) * 100)) : 50;

  const ma20 = ind && ind.ma20 ? ind.ma20[n - 1] : null;
  const ma60 = ind && ind.ma60 ? ind.ma60[n - 1] : null;
  const ma240 = ind && ind.ma240 ? ind.ma240[n - 1] : null;
  const bias20Pct = ma20 && ma20 > 0 ? ((close - ma20) / ma20) * 100 : null;
  const bias60Pct = ma60 && ma60 > 0 ? ((close - ma60) / ma60) * 100 : null;

  const volMa5 = ind && ind.volMa5 ? ind.volMa5[n - 1] : null;
  const volRatio = volMa5 && volMa5 > 0 ? last.volume / volMa5 : null;

  // 三大法人近 5 日分項買進／賣出／淨額（張數）
  let inst5d = null;
  if (Array.isArray(instRows) && instRows.length > 0) {
    const recent5 = instRows.slice(-5);
    const sumField = (key) => Math.round(recent5.reduce((s, r) => s + (Number(r[key]) || 0), 0));
    inst5d = {
      days: recent5.length,
      foreignBuyLots: sumField('foreignBuy'),
      foreignSellLots: sumField('foreignSell'),
      foreignLots: sumField('foreign'),
      trustBuyLots: sumField('trustBuy'),
      trustSellLots: sumField('trustSell'),
      trustLots: sumField('trust'),
      dealerBuyLots: sumField('dealerBuy'),
      dealerSellLots: sumField('dealerSell'),
      dealerLots: sumField('dealer'),
      totalBuyLots: sumField('totalBuy'),
      totalSellLots: sumField('totalSell'),
      totalLots: sumField('total'),
      latest: recent5[recent5.length - 1],
    };
  }

  return {
    available: true,
    date: last.time,
    close,
    prevClose,
    change,
    changePct,
    volumeLots: Math.round((last.volume || 0) / 1000),
    high52,
    low52,
    pos52Pct,
    ma20,
    ma60,
    ma240,
    bias20Pct,
    bias60Pct,
    volRatio,
    kdK: ind && ind.kd ? ind.kd.k[n - 1] : null,
    kdD: ind && ind.kd ? ind.kd.d[n - 1] : null,
    rsi6: ind && ind.rsi6 ? ind.rsi6[n - 1] : null,
    rsi14: ind && ind.rsi14 ? ind.rsi14[n - 1] : null,
    macdHist: ind && ind.macd ? ind.macd.hist[n - 1] : null,
    inst5d,
  };
}
