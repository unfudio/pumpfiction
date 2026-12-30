// Who trades with the cluster: full counterparty addresses from stored large-transfer events (receipts), their profile and next/previous hop.
const sleep = ms => new Promise(r => setTimeout(r, ms)), T = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
const RPCS = ['https://bsc-rpc.publicnode.com', 'https://bsc.api.pocket.network']; let ri = 0;
async function rpc(method, params, tries = 4) { let err; for (let i = 0; i < tries; i++) { try { const r = await (await fetch(RPCS[ri++ % RPCS.length], { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), signal: AbortSignal.timeout(20000) })).json(); if (r.error) throw new Error(JSON.stringify(r.error).slice(0, 120)); return r.result; } catch (e) { err = e; await sleep(400 * (i + 1)); } } throw err; }
async function pool(items, n, fn) { let i = 0; await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const k = i++; try { await fn(items[k], k); } catch (e) { } } })); }
const g = f => fetch('https://pumpfiction.cc/' + f + '?' + Date.now()).then(r => r.json());
const [c, e, Wf] = await Promise.all([g('core.json'), g('sig/events.json'), g('wallets.json')]), W = Wf.wallets || {};
const G = {}; for (const [a, n] of Object.entries({ ...(c.groupAddr || {}), ...(c.extra || {}) })) G[a.toLowerCase()] = n;
const CA = {}; for (const [k, t] of Object.entries(c.tokens)) if (t.ca) CA[t.ca.toLowerCase()] = { k, dec: t.dec || 18, p: t.price || 0 };
const evs = e.list.filter(x => x.type === 'large_transfer' && x.tx), t0 = Date.now(), CP = {}; let got = 0, miss = 0;
await pool(evs, 4, async ev => {
  if (Date.now() - t0 > 9 * 60000) return; let rc; try { rc = await rpc('eth_getTransactionReceipt', [ev.tx], 2); } catch (x) { } if (!rc) { miss++; return; } got++;
  for (const l of rc.logs || []) { const tk = CA[(l.address || '').toLowerCase()]; if (!tk || tk.k !== ev.a || l.topics[0] !== T || l.topics.length < 3) continue; const f = '0x' + l.topics[1].slice(26), to = '0x' + l.topics[2].slice(26), v = Number(BigInt(l.data === '0x' ? '0x0' : l.data)) / 10 ** tk.dec, gf = G[f], gt = G[to]; if (!!gf === !!gt) continue;
    const cp = gf ? to : f, dir = gf ? 'out' : 'in', o = CP[cp] ||= { n: 0, usd: 0, in: 0, out: 0, tok: {}, gw: {}, first: ev.ts, last: ev.ts, lastTx: null }; o.n++; o.usd += v * tk.p; o[dir] += v * tk.p; o.tok[tk.k] = (o.tok[tk.k] || 0) + v * tk.p; o.gw[gf || gt] = (o.gw[gf || gt] || 0) + 1; o.first = Math.min(o.first, ev.ts); if (ev.ts >= o.last) { o.last = ev.ts; o.lastTx = { blk: parseInt(l.blockNumber, 16), ca: l.address.toLowerCase(), dir, k: tk.k }; } }
});
const all = Object.entries(CP).map(([a, o]) => ({ a, ...o, label: W[a] ? (W[a].l || '') : null })).sort((x, y) => y.usd - x.usd);
const unk = all.filter(x => !x.label).slice(0, 45), TOK = Object.entries(CA);
await pool(unk, 3, async x => {
  const code = await rpc('eth_getCode', [x.a, 'latest'], 2).catch(() => null); x.contract = !!code && code.length > 2; x.nonce = parseInt(await rpc('eth_getTransactionCount', [x.a, 'latest'], 2).catch(() => '0x0'), 16);
  x.hold = {}; for (const [ca, tk] of TOK) { if (!x.tok[tk.k]) continue; try { const r = await rpc('eth_call', [{ to: ca, data: '0x70a08231' + x.a.slice(2).padStart(64, '0') }, 'latest'], 2); const v = r && r !== '0x' ? Number(BigInt(r)) / 10 ** tk.dec * tk.p : 0; if (v >= 300) x.hold[tk.k] = Math.round(v); } catch (z) { } }
  const L = x.lastTx, pad = '0x' + x.a.slice(2).padStart(64, '0'), hx = n => '0x' + n.toString(16); x.hop = null;
  for (const span of [5000, 499]) { try { const f = L.dir === 'out' ? { address: L.ca, topics: [T, pad], fromBlock: hx(L.blk), toBlock: hx(L.blk + span) } : { address: L.ca, topics: [T, null, pad], fromBlock: hx(Math.max(0, L.blk - span)), toBlock: hx(L.blk) }; const lg = await rpc('eth_getLogs', [f], 1); const m = {}; for (const l of lg) { const o = '0x' + l.topics[L.dir === 'out' ? 2 : 1].slice(26); if (G[o]) continue; m[o] = (m[o] || 0) + Number(BigInt(l.data === '0x' ? '0x0' : l.data)) / 1e18; } x.hop = { span, dir: L.dir === 'out' ? 'to' : 'from', k: L.k, list: Object.entries(m).sort((p, q) => q[1] - p[1]).slice(0, 4).map(([o, v]) => [o, Math.round(v), W[o] ? W[o].l : null]) }; break; } catch (z) { x.hopErr = String(z.message).slice(0, 90); } }
});
const fmt = x => ({ a: x.a, n: x.n, usd: Math.round(x.usd), in: Math.round(x.in), out: Math.round(x.out), tok: Object.fromEntries(Object.entries(x.tok).map(([k, v]) => [k, Math.round(v)])), gw: x.gw, first: x.first, last: x.last, label: x.label, contract: x.contract, nonce: x.nonce, hold: x.hold, hop: x.hop, hopErr: x.hop ? undefined : x.hopErr });
console.log('RESULT ' + JSON.stringify({ events: evs.length, got, miss, cps: all.length, nG: Object.keys(G).length, labeled: all.filter(x => x.label).slice(0, 30).map(fmt), unk: unk.map(fmt) }));
