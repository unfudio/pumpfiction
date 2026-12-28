// Which tokens outside the platform did the group cluster receive during the last HOURS days (default 20)?
// Scans Transfer logs with the cluster as receiver (no contract filter), then reads symbol, the cluster's current balance and a DexScreener price.
const DAYS = +(process.env.HOURS) > 0 && +(process.env.HOURS) < 90 ? +process.env.HOURS : 20;
const RPCS = ['https://bsc-rpc.publicnode.com', 'https://bsc.api.pocket.network'], T = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
const sleep = ms => new Promise(r => setTimeout(r, ms)); let ri = 0;
async function rpc(method, params, tries = 6) { let err; for (let i = 0; i < tries; i++) { const u = RPCS[ri++ % RPCS.length]; try { const r = await (await fetch(u, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), signal: AbortSignal.timeout(30000) })).json(); if (r.error) throw new Error(JSON.stringify(r.error).slice(0, 120)); return r.result; } catch (e) { err = e; await sleep(400 * (i + 1)); } } throw err; }
const core = await (await fetch('https://pumpfiction.cc/core.json?' + Date.now())).json();
const GN = { ...core.groupAddr, ...(core.extra || {}) }, G = Object.keys(GN).map(a => a.toLowerCase());
const known = new Set(Object.values(core.tokens).map(t => (t.ca || '').toLowerCase()));
const head = parseInt(await rpc('eth_blockNumber', []), 16), b0 = await rpc('eth_getBlockByNumber', ['0x' + (head - 100000).toString(16), false]), b1 = await rpc('eth_getBlockByNumber', ['0x' + head.toString(16), false]);
const spb = (parseInt(b1.timestamp, 16) - parseInt(b0.timestamp, 16)) / 100000, from = head - Math.ceil(DAYS * 86400 / spb);
// main holding wallets only: the original group addresses (custody, vaults, bot, operator, fee wallet)
const MAIN = Object.keys(core.groupAddr).map(a => a.toLowerCase());
const topicTo = MAIN.map(a => '0x' + a.slice(2).padStart(64, '0'));
const T0 = Date.now(), BUDGET = 15 * 60000; let lastErr = '';
const tok = new Map(); let span = 5000, fails = 0, chunks = 0; const ranges = []; for (let a = from; a <= head; a += span) ranges.push([a, Math.min(head, a + span - 1)]);
async function scan(a, b) { if (Date.now() - T0 > BUDGET) { fails++; return; } try { const L = await rpc('eth_getLogs', [{ fromBlock: '0x' + a.toString(16), toBlock: '0x' + b.toString(16), topics: [T, null, topicTo] }], 3); chunks++; for (const l of L) { if (l.topics.length < 3) continue; const c = l.address.toLowerCase(), f = '0x' + l.topics[1].slice(26), to = '0x' + l.topics[2].slice(26); let o = tok.get(c); if (!o) tok.set(c, o = { n: 0, ext: 0, raw: 0n, from: new Set(), to: new Set(), last: 0 }); o.n++; if (!G.includes(f)) { o.ext++; o.raw += BigInt(l.data === '0x' ? 0 : l.data.slice(0, 66)); o.from.add(f); } o.to.add(GN[Object.keys(GN).find(k => k.toLowerCase() === to)] || to); o.last = Math.max(o.last, parseInt(l.blockNumber, 16)); } if (chunks % 50 === 0) console.log('chunks', chunks, 'of', ranges.length, 'tokens', tok.size, 'fails', fails, lastErr); } catch (e) { lastErr = String(e.message || e).slice(0, 100); if (b - a > 300) { const m = (a + b) >> 1; await scan(a, m); await scan(m + 1, b); } else fails++; } }
let qi = 0; await Promise.all([0, 1, 2, 3, 4, 5].map(async () => { while (qi < ranges.length) { const [a, b] = ranges[qi++]; await scan(a, b); } }));
const call = async (to, data) => { try { return await rpc('eth_call', [{ to, data }, 'latest'], 3); } catch (e) { return null; } };
const str = h => { try { if (!h || h.length < 130) return h && h.length === 66 ? Buffer.from(h.slice(2), 'hex').toString('utf8').replace(/\0/g, '') : null; const b = Buffer.from(h.slice(2), 'hex'), len = Number(BigInt('0x' + b.subarray(32, 64).toString('hex'))); return b.subarray(64, 64 + len).toString('utf8'); } catch (e) { return null; } };
const cand = [...tok.entries()].filter(([c, o]) => !known.has(c) && o.ext > 0).sort((x, y) => y[1].ext - x[1].ext).slice(0, 120), out = [];
for (const [c, o] of cand) {
  const dec = parseInt((await call(c, '0x313ce567')) || '0x12', 16) || 18, sym = (str(await call(c, '0x95d89b41')) || '?').slice(0, 16); let bal = 0; const by = {};
  for (const g of G) { const r = await call(c, '0x70a08231' + g.slice(2).padStart(64, '0')); const v = r && r !== '0x' ? Number(BigInt(r)) / 10 ** dec : 0; if (v > 0) { bal += v; by[GN[Object.keys(GN).find(k => k.toLowerCase() === g)]] = v; } }
  out.push({ c, sym, n: o.n, ext: o.ext, got: Number(o.raw) / 10 ** dec, bal, by, nFrom: o.from.size, days: +((head - o.last) * spb / 86400).toFixed(1) });
}
// prices: DexScreener, 30 addresses per call
for (let i = 0; i < out.length; i += 30) { try { const j = await (await fetch('https://api.dexscreener.com/latest/dex/tokens/' + out.slice(i, i + 30).map(x => x.c).join(','), { signal: AbortSignal.timeout(30000) })).json(); const best = {}; for (const p of j.pairs || []) { if (p.chainId !== 'bsc') continue; const a = p.baseToken.address.toLowerCase(), liq = (p.liquidity && p.liquidity.usd) || 0; if (!best[a] || liq > best[a].liq) best[a] = { liq, px: +p.priceUsd || 0, mc: p.marketCap || p.fdv || null, name: p.baseToken.name }; } for (const x of out.slice(i, i + 30)) if (best[x.c]) Object.assign(x, { px: best[x.c].px, liq: Math.round(best[x.c].liq), mc: best[x.c].mc, name: best[x.c].name, usd: Math.round(x.bal * best[x.c].px), gotUsd: Math.round(x.got * best[x.c].px) }); } catch (e) { } await sleep(400); }
out.sort((a, b) => (b.usd || 0) - (a.usd || 0));
const top = out.filter(x => (x.usd || 0) >= 20000 || (x.gotUsd || 0) >= 50000).slice(0, 40).map(x => ({ ...x, by: Object.fromEntries(Object.entries(x.by).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, v]) => [k, Math.round(v)])), got: Math.round(x.got), bal: Math.round(x.bal) }));
console.log('RESULT ' + JSON.stringify({ days: DAYS, cluster: G.length, chunks, of: ranges.length, fails, lastErr, tokensSeen: tok.size, unknown: cand.length, noPrice: out.filter(x => x.px == null && x.bal > 0).length, top }));
