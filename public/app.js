import * as R from './risk.js';
import { MARKETS, DEFAULT_RPC, fetchPythOnchain, fetchMarketPrices, fetchHourlyCloses } from './data.js';

const state = { pyth: {}, market: {}, vol: {}, pools: {}, watch: load(), notify: false, alerted: new Set() };
const $ = (s) => document.querySelector(s);
const form = $('#pos-form');
const rpc = new URLSearchParams(location.search).get('rpc') || null; // null = same-origin proxy, then public RPC

function load() {
  try {
    const fromHash = location.hash.startsWith('#w=') ? JSON.parse(atob(decodeURIComponent(location.hash.slice(3)))) : null;
    if (Array.isArray(fromHash)) return fromHash;
    return JSON.parse(localStorage.getItem('liqradar.watch') || '[]');
  } catch { return []; }
}
const save = () => localStorage.setItem('liqradar.watch', JSON.stringify(state.watch));

const fmtP = (p) => !isFinite(p) ? '—' : p >= 1000 ? p.toLocaleString(undefined, { maximumFractionDigits: 2 }) : p >= 1 ? p.toFixed(4) : p.toPrecision(4);
const fmtUsd = (v) => !isFinite(v) ? '—' : (v < 0 ? '-$' : '$') + Math.abs(v).toLocaleString(undefined, { maximumFractionDigits: 2 });
const pct = (v, d = 2) => !isFinite(v) ? '—' : (v * 100).toFixed(d) + '%';
const age = (s) => !isFinite(s) ? '—' : s < 120 ? `${Math.round(s)}s` : s < 7200 ? `${Math.round(s / 60)}m` : s < 172800 ? `${Math.round(s / 3600)}h` : `${Math.round(s / 86400)}d`;

// Mark price: Pyth on-chain if healthy and fresh, else the market cross-check.
function mark(name) {
  const p = state.pyth[name], m = state.market[name];
  if (p && Date.now() / 1000 - p.publishTime <= 120) return { price: p.price, src: 'Pyth' };
  if (m) return { price: m, src: 'market (Pyth stale)' };
  if (p) return { price: p.price, src: 'Pyth (stale)' };
  return { price: NaN, src: '—' };
}

function renderMarkets() {
  const tb = $('#markets tbody');
  tb.innerHTML = '';
  for (const name of Object.keys(MARKETS)) {
    const p = state.pyth[name], m = state.market[name];
    const ageSec = p ? Date.now() / 1000 - p.publishTime : NaN;
    const h = p ? R.oracleHealth({ ageSec, conf: p.conf, price: p.price, refPrice: m }) : null;
    const tr = document.createElement('tr');
    tr.innerHTML = `<td><b>${name}</b></td><td>${p ? fmtP(p.price) : '—'}</td><td>${age(ageSec)}</td>
      <td>${h ? pct(h.confPct, 3) : '—'}</td><td>${m ? fmtP(m) : '—'}</td><td>${h ? pct(h.divergence) : '—'}</td>
      <td>${pct(state.vol[name], 0)}</td>
      <td>${!h ? '<span class="pill warn">no data</span>' : h.ok ? '<span class="pill ok">healthy</span>' : h.flags.map((f) => `<span class="pill bad">${f}</span>`).join(' ')}</td>`;
    tb.appendChild(tr);
  }
}

function readForm() {
  const f = new FormData(form);
  const market = f.get('market');
  const mk = mark(market).price;
  const entry = parseFloat(f.get('entry')) || mk;
  return {
    market, side: f.get('side'), collateral: +f.get('collateral'), leverage: +f.get('leverage'),
    entry, mmr: +f.get('mmr') / 100, hours: +f.get('hours'), alertPct: +f.get('alertPct') / 100,
  };
}

function analyse(pos) {
  const { price: spot, src } = mark(pos.market);
  const liq = R.liquidationPrice(pos);
  const sigma = state.vol[pos.market];
  const dist = liq > 0 ? Math.abs(spot - liq) / spot : 1;
  const prob = liq > 0 ? R.touchProbability(spot, liq, sigma, pos.hours) : 0;
  const sig = liq > 0 ? R.sigmaDistance(spot, liq, sigma, pos.hours) : Infinity;
  const liquidated = R.isLiquidated(pos, spot);
  return { spot, src, liq, dist, prob, sig, sigma, liquidated, equity: R.equityAt(pos, spot) };
}

function renderAnalysis() {
  const pos = readForm();
  if (!isFinite(pos.entry)) return;
  const a = analyse(pos);
  const level = a.liquidated ? 'bad' : a.prob > 0.25 ? 'bad' : a.prob > 0.05 ? 'warn' : 'ok';
  $('#kpis').innerHTML = `
    <div class="kpi"><span>Mark (${a.src})</span><b>${fmtP(a.spot)}</b></div>
    <div class="kpi"><span>Liquidation price</span><b>${a.liq > 0 ? fmtP(a.liq) : 'none'}</b></div>
    <div class="kpi"><span>Distance</span><b>${a.liq > 0 ? pct(a.dist) : '—'}</b></div>
    <div class="kpi ${level}"><span>P(touch in ${pos.hours}h)</span><b>${a.liquidated ? 'LIQUIDATED' : pct(a.prob, 1)}</b></div>
    <div class="kpi"><span>σ-distance</span><b>${isFinite(a.sig) ? a.sig.toFixed(2) + 'σ' : '∞'}</b></div>
    <div class="kpi"><span>Equity now</span><b>${fmtUsd(a.equity)}</b></div>`;
  const tb = $('#stress tbody');
  tb.innerHTML = '';
  for (const r of R.stressTable(pos, a.spot)) {
    const tr = document.createElement('tr');
    tr.className = r.liquidated ? 'liq' : '';
    tr.innerHTML = `<td>${r.shock > 0 ? '+' : ''}${(r.shock * 100).toFixed(0)}%</td><td>${fmtP(r.price)}</td><td>${fmtUsd(r.pnl)}</td><td>${fmtUsd(Math.max(r.equity, 0))}</td><td>${r.liquidated ? 'liquidated' : 'open'}</td>`;
    tb.appendChild(tr);
  }
  if (isFinite(a.sigma)) {
    const rows = [0.01, 0.05, 0.1].map((t) => `<tr><td>≤ ${t * 100}% chance in ${pos.hours}h</td><td><b>${R.safeLeverage({ side: pos.side, spot: a.spot, mmr: pos.mmr, sigmaAnnual: a.sigma, hours: pos.hours, target: t })}×</b></td></tr>`).join('');
    $('#safe').innerHTML = `<table>${rows}</table><p class="hint">Based on ${pos.market} 7-day realised vol of ${pct(a.sigma, 0)} (annualised).</p>`;
  } else $('#safe').textContent = 'Loading volatility…';
}

function renderWatch() {
  const tb = $('#watch tbody');
  tb.innerHTML = '';
  state.watch.forEach((pos, i) => {
    const a = analyse(pos);
    const near = a.liquidated || (a.liq > 0 && a.dist <= pos.alertPct);
    const tr = document.createElement('tr');
    tr.className = near ? 'liq' : '';
    tr.innerHTML = `<td>${pos.market}</td><td>${pos.side}</td><td>${pos.leverage}×</td><td>${fmtP(pos.entry)}</td><td>${a.liq > 0 ? fmtP(a.liq) : '—'}</td>
      <td>${fmtP(a.spot)}</td><td>${a.liq > 0 ? pct(a.dist) : '—'}</td><td>${a.liquidated ? 'LIQUIDATED' : pct(a.prob, 1)} <small>(${pos.hours}h)</small></td><td>${fmtUsd(a.equity)}</td>
      <td><button data-i="${i}" class="del">✕</button></td>`;
    tb.appendChild(tr);
    const key = `${i}:${pos.market}:${pos.entry}`;
    if (near && !state.alerted.has(key)) {
      state.alerted.add(key);
      if (state.notify && 'Notification' in window && Notification.permission === 'granted') {
        new Notification(`LiqRadar: ${pos.market} ${pos.side} ${pos.leverage}× near liquidation`, { body: `Mark ${fmtP(a.spot)} vs liq ${fmtP(a.liq)} (${pct(a.dist)})` });
      }
    } else if (!near) state.alerted.delete(key);
  });
  tb.querySelectorAll('.del').forEach((b) => b.onclick = () => { state.watch.splice(+b.dataset.i, 1); save(); renderWatch(); });
}

function renderAll() { renderMarkets(); renderAnalysis(); renderWatch(); }

async function tick() {
  const [p, m] = await Promise.allSettled([fetchPythOnchain(rpc), fetchMarketPrices()]);
  if (p.status === 'fulfilled') state.pyth = p.value;
  if (m.status === 'fulfilled') state.market = m.value;
  const slot = Object.values(state.pyth)[0]?.slot;
  $('#status').textContent = p.status === 'fulfilled'
    ? `Live · Solana slot ${slot?.toLocaleString()} · ${new Date().toLocaleTimeString()}`
    : `Solana RPC unavailable (${p.reason?.message}); using market prices`;
  renderAll();
}

async function loadVol() {
  for (const name of Object.keys(MARKETS)) {
    for (let attempt = 0; attempt < 4 && !isFinite(state.vol[name]); attempt++) {
      try {
        const { closes, poolName } = await fetchHourlyCloses(name);
        state.vol[name] = R.realizedVol(closes, 1);
        state.pools[name] = poolName;
        renderAll();
      } catch (e) { console.warn('vol', name, e); await new Promise((r) => setTimeout(r, 4000 * (attempt + 1))); }
    }
  }
}

// Wire up
const sel = form.querySelector('[name=market]');
Object.keys(MARKETS).forEach((n) => sel.add(new Option(n, n)));
form.addEventListener('input', renderAnalysis);
form.addEventListener('submit', (e) => {
  e.preventDefault();
  const pos = readForm();
  if (!isFinite(pos.entry)) return;
  state.watch.push(pos); save(); renderWatch();
});
$('#share').onclick = async () => {
  const url = `${location.origin}${location.pathname}#w=${encodeURIComponent(btoa(JSON.stringify(state.watch)))}`;
  try { await navigator.clipboard.writeText(url); $('#share').textContent = 'Copied'; } catch { prompt('Share link', url); }
  setTimeout(() => ($('#share').textContent = 'Copy share link'), 1500);
};
$('#notify').onclick = async () => {
  if (!('Notification' in window)) return alert('This browser has no notifications.');
  state.notify = (await Notification.requestPermission()) === 'granted';
  $('#notify').textContent = state.notify ? 'Alerts on' : 'Alerts blocked';
};

tick();
setInterval(tick, 5000);
loadVol();
