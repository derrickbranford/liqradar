// LiqRadar risk engine. Pure functions, no DOM. Used by the app and by tests.
// All prices in USD. mmr = maintenance margin ratio (e.g. 0.05 = 5%).

export function liquidationPrice({ side, entry, leverage, mmr }) {
  if (!(entry > 0) || !(leverage >= 1) || !(mmr >= 0 && mmr < 1)) return NaN;
  // Equity(P) = C + q(P-E) (long) ; liquidated when Equity <= mmr*q*P ; C = qE/L
  if (side === 'long') {
    const p = (entry * (1 - 1 / leverage)) / (1 - mmr);
    return Math.max(p, 0);
  }
  return (entry * (1 + 1 / leverage)) / (1 + mmr);
}

export function pnl({ side, entry, collateral, leverage }, price) {
  const qty = (collateral * leverage) / entry;
  const dir = side === 'long' ? 1 : -1;
  return dir * qty * (price - entry);
}

export function equityAt(pos, price) {
  return pos.collateral + pnl(pos, price);
}

export function isLiquidated(pos, price) {
  const qty = (pos.collateral * pos.leverage) / pos.entry;
  return equityAt(pos, price) <= pos.mmr * qty * price;
}

// Standard normal CDF (Abramowitz-Stegun 7.1.26 via erf)
export function normCdf(x) {
  const t = 1 / (1 + 0.3275911 * Math.abs(x) / Math.SQRT2);
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-(x * x) / 2);
  return x >= 0 ? 0.5 * (1 + y) : 0.5 * (1 - y);
}

// Annualised realised volatility from close prices sampled every `stepHours` hours.
export function realizedVol(closes, stepHours = 1) {
  const r = [];
  for (let i = 1; i < closes.length; i++) {
    if (closes[i] > 0 && closes[i - 1] > 0) r.push(Math.log(closes[i] / closes[i - 1]));
  }
  if (r.length < 2) return NaN;
  const mean = r.reduce((a, b) => a + b, 0) / r.length;
  const v = r.reduce((a, b) => a + (b - mean) ** 2, 0) / (r.length - 1);
  return Math.sqrt(v * (24 * 365) / stepHours);
}

// Probability that a driftless GBM touches `barrier` from `spot` within `hours`,
// given annualised vol. Reflection principle: P = 2 * (1 - N(|ln(B/S)| / (sigma*sqrt(T)))).
export function touchProbability(spot, barrier, sigmaAnnual, hours) {
  if (!(spot > 0) || !(barrier > 0) || !(sigmaAnnual > 0) || !(hours > 0)) return NaN;
  const s = sigmaAnnual * Math.sqrt(hours / (24 * 365));
  const d = Math.abs(Math.log(barrier / spot)) / s;
  return Math.min(1, 2 * (1 - normCdf(d)));
}

export function sigmaDistance(spot, barrier, sigmaAnnual, hours) {
  const s = sigmaAnnual * Math.sqrt(hours / (24 * 365));
  return Math.abs(Math.log(barrier / spot)) / s;
}

// Highest leverage (step 0.1x, capped) whose liquidation touch probability over the horizon stays <= target.
export function safeLeverage({ side, spot, mmr, sigmaAnnual, hours, target, maxLev = 100 }) {
  let best = 1;
  for (let L = 1; L <= maxLev + 1e-9; L = Math.round((L + 0.1) * 10) / 10) {
    const liq = liquidationPrice({ side, entry: spot, leverage: L, mmr });
    if (!(liq > 0)) { best = L; continue; }
    const p = touchProbability(spot, liq, sigmaAnnual, hours);
    if (p <= target) best = L; else break;
  }
  return best;
}

export function stressTable(pos, spot, shocks = [-0.3, -0.2, -0.1, -0.05, 0, 0.05, 0.1, 0.2, 0.3]) {
  return shocks.map((s) => {
    const p = spot * (1 + s);
    const eq = equityAt(pos, p);
    return { shock: s, price: p, pnl: pnl(pos, p), equity: eq, liquidated: isLiquidated(pos, p) };
  });
}

// Oracle health: staleness and confidence width, plus divergence vs a second market source.
export function oracleHealth({ ageSec, conf, price, refPrice, maxAgeSec = 60 }) {
  const confPct = price > 0 ? conf / price : NaN;
  const divergence = refPrice > 0 && price > 0 ? (price - refPrice) / refPrice : NaN;
  const flags = [];
  if (ageSec > maxAgeSec) flags.push('stale');
  if (confPct > 0.005) flags.push('wide-confidence');
  if (Math.abs(divergence) > 0.01) flags.push('diverges');
  return { confPct, divergence, flags, ok: flags.length === 0 };
}
