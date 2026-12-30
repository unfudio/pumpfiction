// For given counterparties (ARG, comma-separated): where tokens received from the cluster go next / where tokens sent to the cluster came from.
const L = (process.env.ARG || '').toLowerCase().split(',').filter(Boolean), sleep = ms => new Promise(r => setTimeout(r, ms)), T = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
async function rpc(method, params, tries = 6) { let err; for (let i = 0; i < tries; i++) { try { const r = await (await fetch('https://bsc.api.pocket.network', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), signal: AbortSignal.timeout(25000) })).json(); if (r.error) throw new Error(JSON.stringify(r.error).slice(0, 100)); return r.result; } catch (e) { err = e; await sleep(2500 * (i + 1)); } } throw err; }
const g = f => fetch('https://pumpfiction.cc/' + f + '?' + Date.now()).then(r => r.json());
const [c, e, Wf] = await Promise.all([g('core.json'), g('sig/events.json'), g('wallets.json')]), W = Wf.wallets || {};
const G = {}; for (const [a, n] of Object.entries({ ...(c.groupAddr || {}), ...(c.extra || {}) })) G[a.toLowerCase()] = n;
const CA = {}; for (const [k, t] of Object.entries(c.tokens)) if (t.ca) CA[t.ca.toLowerCase()] = { k, dec: t.dec || 18, p: t.price || 0 };
const hx = n => '0x' + n.toString(16), out = {};
for (const a of L) {
  const lab = a.slice(0, 8) + '…' + a.slice(-4), evs = e.list.filter(x => x.type === 'large_transfer' && (x.reason || '').includes(lab)).sort((p, q) => q.ts - p.ts).slice(0, 4), o = out[a] = { ev: evs.length, hops: [] }, pad = '0x' + a.slice(2).padStart(64, '0');
  for (const ev of evs.slice(0, 3)) { try {
    const rc = await rpc('eth_getTransactionReceipt', [ev.tx]); await sleep(1200); if (!rc) continue;
    for (const l of rc.logs || []) { const tk = CA[(l.address || '').toLowerCase()]; if (!tk || l.topics[0] !== T || l.topics.length < 3) continue; const f = '0x' + l.topics[1].slice(26), to = '0x' + l.topics[2].slice(26); if (!((f === a && G[to]) || (to === a && G[f]))) continue;
      const dir = to === a ? 'out' : 'in', blk = parseInt(l.blockNumber, 16), flt = dir === 'out' ? { address: l.address, topics: [T, pad], fromBlock: hx(blk), toBlock: hx(blk + 499) } : { address: l.address, topics: [T, null, pad], fromBlock: hx(blk - 499), toBlock: hx(blk) };
      const lg = await rpc('eth_getLogs', [flt]); await sleep(1200); const m = {}; for (const x of lg) { const cp = '0x' + x.topics[dir === 'out' ? 2 : 1].slice(26); if (G[cp]) continue; m[cp] = (m[cp] || 0) + Number(BigInt(x.data === '0x' ? '0x0' : x.data)) / 10 ** tk.dec * tk.p; }
      o.hops.push({ d: new Date(ev.ts * 1000).toISOString().slice(5, 10), k: tk.k, dir: dir === 'out' ? 'дальше ушло на' : 'пришло с', list: Object.entries(m).sort((p, q) => q[1] - p[1]).slice(0, 3).map(([cp, v]) => [cp, Math.round(v), W[cp] ? W[cp].l : null]) }); break; }
  } catch (z) { o.hops.push({ err: String(z.message).slice(0, 80) }); } }
}
console.log('RESULT ' + JSON.stringify(out));
