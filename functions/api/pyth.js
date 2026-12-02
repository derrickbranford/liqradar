// Cloudflare Pages Function: server-side Solana RPC read of the Pyth PriceUpdateV2 accounts.
// Public RPCs rate-limit or block browsers unevenly, so the demo proxies one cached, batched call.
// Override with an RPC_URL environment variable (e.g. a Helius key) for production.
const ACCOUNTS = [
  '7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE', '4cSM2e6rvbGQUFiJbqytoVMi5GgghSMr8LwVrT9VPSPo',
  '42amVS4KgzR9rA28tkVYqVXjq9Qa8dcZQMbH5EYFX6XC', '7dbob1psH1iZBS7qPsm3Kwbf5DzSXK8Jyg31CTgTnxH5',
  'DBE3N8uNjhKPRHfANdwGvCZghWXyLPdqdSbEW2XFwBiX', '6B23K3tkb51vLZA14jcEQVCA1pfHptzEHFA93V5dYwbT',
];
const RPCS = ['https://solana-rpc.publicnode.com', 'https://api.mainnet-beta.solana.com'];
export async function onRequestGet({ env }) {
  const cache = caches.default;
  const key = new Request('https://cache.local/pyth');
  const hit = await cache.match(key);
  if (hit) return hit;
  const body = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getMultipleAccounts', params: [ACCOUNTS, { encoding: 'base64', commitment: 'confirmed' }] });
  for (const rpc of env.RPC_URL ? [env.RPC_URL, ...RPCS] : RPCS) {
    try {
      const r = await fetch(rpc, { method: 'POST', headers: { 'content-type': 'application/json' }, body });
      const text = await r.text();
      if (r.ok && text.includes('"result"')) {
        const res = new Response(text, { headers: { 'content-type': 'application/json', 'cache-control': 'public, max-age=3' } });
        await cache.put(key, res.clone());
        return res;
      }
    } catch {}
  }
  return new Response('{"error":"all RPCs failed"}', { status: 502, headers: { 'content-type': 'application/json' } });
}
