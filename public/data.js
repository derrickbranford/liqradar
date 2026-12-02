// Data layer: Pyth prices read straight from Solana accounts, plus a market cross-check from GeckoTerminal.

export const MARKETS = {
  SOL:  { feed: 'ef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d', account: '7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE', mint: 'So11111111111111111111111111111111111111112' },
  BTC:  { feed: 'e62df6c8b4a85fe1a67db44dc12de5db330f7ac66b72dc658afedf0f4a415b43', account: '4cSM2e6rvbGQUFiJbqytoVMi5GgghSMr8LwVrT9VPSPo', mint: 'cbbtcf3aa214zXHbiAZQwf4122FBYbraNdFqgw4iMij' },
  ETH:  { feed: 'ff61491a931112ddf1bd8147cd1b641375f79f5825126d665480874634fd0ace', account: '42amVS4KgzR9rA28tkVYqVXjq9Qa8dcZQMbH5EYFX6XC', mint: '7vfCXTUXx5WJV5JADk17DUJ4ksgau7utNKj4b963voxs' },
  JUP:  { feed: '0a0408d619e9380abad35060f9192039ed5042fa6f82301d0e48bb52be830996', account: '7dbob1psH1iZBS7qPsm3Kwbf5DzSXK8Jyg31CTgTnxH5', mint: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN' },
  BONK: { feed: '72b021217ca3fe68922a19aaf990109cb9d84e9ad004b4d2025ad6f529314419', account: 'DBE3N8uNjhKPRHfANdwGvCZghWXyLPdqdSbEW2XFwBiX', mint: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263' },
  WIF:  { feed: '4ca4beeca86f0d164160323817a4e42b10010a724c2217c6ee41b54cd4cc61fc', account: '6B23K3tkb51vLZA14jcEQVCA1pfHptzEHFA93V5dYwbT', mint: 'EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm' },
};

export const DEFAULT_RPC = 'https://solana-rpc.publicnode.com';
const GT = 'https://api.geckoterminal.com/api/v2';

function b64ToBytes(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
const hex = (u8) => Array.from(u8, (b) => b.toString(16).padStart(2, '0')).join('');

// Decode a Pyth Receiver PriceUpdateV2 account (Pyth push oracle on Solana).
export function decodePriceUpdateV2(bytes) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let o = 8 + 32;                       // discriminator + write_authority
  const level = bytes[o]; o += level === 0 ? 2 : 1; // Partial{num_signatures} | Full
  const feedId = hex(bytes.subarray(o, o + 32)); o += 32;
  const price = dv.getBigInt64(o, true); o += 8;
  const conf = dv.getBigUint64(o, true); o += 8;
  const expo = dv.getInt32(o, true); o += 4;
  const publishTime = Number(dv.getBigInt64(o, true)); o += 8;
  o += 8; // prev_publish_time
  const emaPrice = dv.getBigInt64(o, true); o += 8;
  const scale = 10 ** expo;
  return {
    feedId,
    price: Number(price) * scale,
    conf: Number(conf) * scale,
    emaPrice: Number(emaPrice) * scale,
    publishTime,
    verification: level === 0 ? 'partial' : 'full',
  };
}

async function rpcBatch(rpc, names) {
  // Same-origin proxy first (Cloudflare Pages Function), then the RPC directly.
  if (!rpc && typeof location !== 'undefined') {
    try { const r = await fetch('/api/pyth'); if (r.ok) return r; } catch {}
  }
  return fetch(rpc || DEFAULT_RPC, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getMultipleAccounts', params: [names.map((n) => MARKETS[n].account), { encoding: 'base64', commitment: 'confirmed' }] }),
  });
}

export async function fetchPythOnchain(rpc) {
  const names = Object.keys(MARKETS);
  const res = await rpcBatch(rpc, names);
  if (!res.ok) throw new Error(`RPC ${res.status}`);
  const j = await res.json();
  if (j.error) throw new Error(j.error.message);
  const slot = j.result.context.slot;
  const out = {};
  j.result.value.forEach((acc, i) => {
    const name = names[i];
    if (!acc) return;
    const d = decodePriceUpdateV2(b64ToBytes(acc.data[0]));
    if (d.feedId !== MARKETS[name].feed) return; // never trust a mismatched account
    out[name] = { ...d, slot };
  });
  return out;
}

export async function fetchMarketPrices() {
  const names = Object.keys(MARKETS);
  const mints = names.map((n) => MARKETS[n].mint).join(',');
  const r = await fetch(`${GT}/simple/networks/solana/token_price/${mints}`);
  if (!r.ok) throw new Error(`GeckoTerminal ${r.status}`);
  const j = await r.json();
  const prices = j.data.attributes.token_prices;
  const out = {};
  names.forEach((n) => { const p = parseFloat(prices[MARKETS[n].mint]); if (p > 0) out[n] = p; });
  return out;
}

// Hourly closes for the deepest Solana pool of the market's token (7 days).
export async function fetchHourlyCloses(name) {
  if (typeof location !== 'undefined') {
    try { const r = await fetch(`/api/ohlcv?m=${name}`); if (r.ok) { const j = await r.json(); if (j.closes?.length) return j; } } catch {}
  }
  const m = MARKETS[name];
  const p = await fetch(`${GT}/networks/solana/tokens/${m.mint}/pools?page=1`).then((r) => r.json());
  const pool = p.data?.[0];
  if (!pool) throw new Error('no pool');
  const addr = pool.attributes.address;
  const o = await fetch(`${GT}/networks/solana/pools/${addr}/ohlcv/hour?limit=168&currency=usd&token=${m.mint}`).then((r) => r.json());
  const list = o.data.attributes.ohlcv_list.slice().sort((a, b) => a[0] - b[0]);
  return { pool: addr, poolName: pool.attributes.name, closes: list.map((c) => c[4]) };
}
