// Cloudflare Pages Function: cached 7-day hourly closes for a token's deepest Solana pool (GeckoTerminal).
const MINTS = {
  SOL: 'So11111111111111111111111111111111111111112', BTC: 'cbbtcf3aa214zXHbiAZQwf4122FBYbraNdFqgw4iMij',
  ETH: '7vfCXTUXx5WJV5JADk17DUJ4ksgau7utNKj4b963voxs', JUP: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN',
  BONK: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263', WIF: 'EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm',
};
const GT = 'https://api.geckoterminal.com/api/v2';
const H = { accept: 'application/json', 'user-agent': 'LiqRadar/1.0 (+https://github.com/derrickbranford/liqradar)' };
export async function onRequestGet({ request }) {
  const m = new URL(request.url).searchParams.get('m');
  const mint = MINTS[m];
  if (!mint) return new Response('{"error":"unknown market"}', { status: 400 });
  const cache = caches.default;
  const key = new Request(`https://cache.local/ohlcv/${m}`);
  const hit = await cache.match(key);
  if (hit) return hit;
  const pools = await fetch(`${GT}/networks/solana/tokens/${mint}/pools?page=1`, { headers: H }).then((r) => r.json());
  const pool = pools.data?.[0];
  if (!pool) return new Response('{"error":"no pool"}', { status: 502 });
  const o = await fetch(`${GT}/networks/solana/pools/${pool.attributes.address}/ohlcv/hour?limit=168&currency=usd&token=${mint}`, { headers: H }).then((r) => r.json());
  const list = (o.data?.attributes?.ohlcv_list || []).slice().sort((a, b) => a[0] - b[0]);
  const res = new Response(JSON.stringify({ pool: pool.attributes.address, poolName: pool.attributes.name, closes: list.map((c) => c[4]) }), {
    headers: { 'content-type': 'application/json', 'cache-control': 'public, max-age=600' },
  });
  await cache.put(key, res.clone());
  return res;
}
