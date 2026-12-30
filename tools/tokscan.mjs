// Transfer history of one BEP-20 token (ARG) on free nodes: walks back from the tip, then reads current balances of every address seen.
const A = (process.env.ARG || '').toLowerCase(), T = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef', sleep = ms => new Promise(r => setTimeout(r, ms));
const RPCS = ['https://bsc-rpc.publicnode.com', 'https://bsc.api.pocket.network']; let ri = 0;
async function rpc(method, params, tries = 4) { let err; for (let i = 0; i < tries; i++) { try { const r = await (await fetch(RPCS[ri++ % RPCS.length], { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), signal: AbortSignal.timeout(25000) })).json(); if (r.error) throw new Error(JSON.stringify(r.error).slice(0, 160)); return r.result; } catch (e) { err = e; await sleep(600 * (i + 1)); } } throw err; }
const t0 = Date.now(), tip = parseInt(await rpc('eth_blockNumber', []), 16), dec = 18;
let step = 50000, to = tip, logs = [], stopWhy = 'budget', errs = [];
while (to > 0 && Date.now() - t0 < 14 * 60000) {
  const from = Math.max(0, to - step + 1);
  try { const l = await rpc('eth_getLogs', [{ address: A, topics: [T], fromBlock: '0x' + from.toString(16), toBlock: '0x' + to.toString(16) }], 2); for (const x of l) logs.push([parseInt(x.blockNumber, 16), '0x' + x.topics[1].slice(26), '0x' + x.topics[2].slice(26), Number(BigInt(x.data === '0x' ? '0x0' : x.data)) / 10 ** dec, x.transactionHash]); to = from - 1; }
  catch (e) { errs.push(step + ': ' + String(e.message).slice(0, 120)); if (step > 500) step = Math.max(500, Math.floor(step / 5)); else { stopWhy = 'node refused: ' + String(e.message).slice(0, 120); break; } }
  if (tip - to > 14e6) { stopWhy = 'reached 14M blocks'; break; }
}
const Wf = await (await fetch('https://pumpfiction.cc/wallets.json?' + Date.now())).json().catch(() => ({})), W = Wf.wallets || {};
const addrs = new Set(); for (const l of logs) { addrs.add(l[1]); addrs.add(l[2]); } addrs.delete('0x0000000000000000000000000000000000000000');
const bal = []; for (const a of [...addrs].slice(0, 600)) { try { const r = await rpc('eth_call', [{ to: A, data: '0x70a08231' + a.slice(2).padStart(64, '0') }, 'latest'], 2); const v = r && r !== '0x' ? Number(BigInt(r)) / 10 ** dec : 0; if (v > 0) bal.push([a, v]); } catch (e) { } }
bal.sort((a, b) => b[1] - a[1]); const top = [];
for (const [a, v] of bal.slice(0, 25)) { let c = null, n = null; try { c = await rpc('eth_getCode', [a, 'latest'], 2); n = parseInt(await rpc('eth_getTransactionCount', [a, 'latest'], 2), 16); } catch (e) { } top.push({ a, v: Math.round(v), contract: !!c && c.length > 2, nonce: n, label: W[a] ? W[a].l : null }); }
const day = 192000, win = d => logs.filter(l => l[0] > tip - d * day), agg = L => { const m = {}; for (const l of L) { (m[l[1]] ||= [0, 0, 0])[1] += l[3]; (m[l[2]] ||= [0, 0, 0])[0] += l[3]; m[l[1]][2]++; m[l[2]][2]++; } return Object.entries(m).sort((a, b) => (b[1][0] + b[1][1]) - (a[1][0] + a[1][1])).slice(0, 15).map(([a, x]) => [a, Math.round(x[0]), Math.round(x[1]), x[2]]); };
const big = logs.slice().sort((a, b) => b[3] - a[3]).slice(0, 25).map(l => [l[0], l[1], l[2], Math.round(l[3]), l[4]]);
console.log('RESULT ' + JSON.stringify({ tip, oldest: to + 1, daysCovered: +((tip - to) / day).toFixed(1), stopWhy, errs: errs.slice(0, 4), transfers: logs.length, addrs: addrs.size, holdersSeen: bal.length, sumSeen: Math.round(bal.reduce((s, x) => s + x[1], 0)), top, d1: { n: win(1).length, vol: Math.round(win(1).reduce((s, l) => s + l[3], 0)), agg: agg(win(1)) }, d7: { n: win(7).length, vol: Math.round(win(7).reduce((s, l) => s + l[3], 0)), agg: agg(win(7)) }, big, firstLogs: logs.slice(-8).map(l => [l[0], l[1], l[2], Math.round(l[3])]) }));
