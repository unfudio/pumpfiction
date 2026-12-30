// Profile a comma-separated list of addresses (ARG): code, nonce, BNB/USDT, holdings in platform tokens, stored label and links.
const L = (process.env.ARG || '').toLowerCase().split(',').filter(Boolean), sleep = ms => new Promise(r => setTimeout(r, ms));
const RPCS = ['https://bsc-rpc.publicnode.com', 'https://bsc.api.pocket.network', 'https://bsc-dataseed.bnbchain.org']; let ri = 0;
async function rpc(method, params, tries = 4) { for (let i = 0; i < tries; i++) { try { const r = await (await fetch(RPCS[ri++ % RPCS.length], { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), signal: AbortSignal.timeout(20000) })).json(); if (r.error) throw 0; return r.result; } catch (e) { await sleep(500 * (i + 1)); } } return null; }
const g = f => fetch('https://pumpfiction.cc/' + f + '?' + Date.now()).then(r => r.json());
const [c, Wf] = await Promise.all([g('core.json'), g('wallets.json')]), W = Wf.wallets || {}, out = [];
const bal = async (ca, a, dec) => { const r = await rpc('eth_call', [{ to: ca, data: '0x70a08231' + a.slice(2).padStart(64, '0') }, 'latest']); return r && r !== '0x' ? Number(BigInt(r)) / 10 ** dec : 0; };
for (const a of L) {
  const code = await rpc('eth_getCode', [a, 'latest']), o = { a, contract: !!code && code.length > 2, codeLen: code ? (code.length - 2) / 2 : 0, codeHead: code ? code.slice(0, 60) : null, nonce: parseInt(await rpc('eth_getTransactionCount', [a, 'latest']) || '0x0', 16), bnb: +(Number(BigInt(await rpc('eth_getBalance', [a, 'latest']) || '0x0')) / 1e18).toFixed(3), usdt: Math.round(await bal('0x55d398326f99059ff775485246999027b3197955', a, 18)), usdc: Math.round(await bal('0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d', a, 18)), hold: {} };
  for (const [k, t] of Object.entries(c.tokens)) { if (!t.ca) continue; const v = await bal(t.ca, a, t.dec || 18) * (t.price || 0); if (v >= 500) o.hold[k] = Math.round(v); }
  o.sum = Object.values(o.hold).reduce((x, y) => x + y, 0); o.nTok = Object.keys(o.hold).length; o.w = W[a] ? JSON.stringify(W[a]).slice(0, 500) : null;
  o.edges = (Wf.edges || []).filter(e => JSON.stringify(e).toLowerCase().includes(a)).slice(0, 6).map(e => JSON.stringify(e).slice(0, 200)); out.push(o);
}
console.log('RESULT ' + JSON.stringify({ out, G: { ...(c.groupAddr || {}), ...(c.extra || {}) }, edgeShape: JSON.stringify((Wf.edges || [])[0]).slice(0, 200), hubs: JSON.stringify(Wf.hubs).slice(0, 600) }));
