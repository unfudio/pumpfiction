// Is a keyed BSC RPC configured, and what does it allow? Never prints the URL. Also dumps data shapes of the live state.
const U = process.env.BSC_RPC_URL || '', sleep = ms => new Promise(r => setTimeout(r, ms));
const out = { hasKey: !!U, host: U ? (() => { try { return new URL(U).host.split('.').slice(-2).join('.'); } catch (e) { return 'bad url'; } })() : null };
async function rpc(url, method, params) { try { const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), signal: AbortSignal.timeout(30000) }); const t = await r.text(); let j; try { j = JSON.parse(t); } catch (e) { return { err: 'http ' + r.status + ' ' + t.slice(0, 80) }; } return j.error ? { err: JSON.stringify(j.error).slice(0, 140) } : { ok: j.result }; } catch (e) { return { err: String(e.message).slice(0, 80) }; } }
const T = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef', USDT = '0x55d398326f99059ff775485246999027b3197955', EVAA = null;
if (U) {
  const tip = parseInt((await rpc(U, 'eth_blockNumber', [])).ok || '0x0', 16); out.tip = tip; out.tests = {};
  const hx = n => '0x' + n.toString(16), q = async (name, f) => { const t0 = Date.now(), r = await rpc(U, 'eth_getLogs', [f]); out.tests[name] = r.ok ? { n: r.ok.length, ms: Date.now() - t0 } : r; await sleep(400); };
  const who = '0x' + '4a4915a02ebfd6e05132ff9f622646d157b719bb'.padStart(64, '0');
  for (const span of [500, 5000, 50000, 500000]) await q('to=wallet, no address, ' + span, { topics: [T, null, who], fromBlock: hx(tip - span), toBlock: hx(tip) });
  for (const span of [5000, 50000]) await q('old(60d) to=wallet ' + span, { topics: [T, null, who], fromBlock: hx(tip - 11500000 - span), toBlock: hx(tip - 11500000) });
  await q('usdt 20 blocks', { address: USDT, topics: [T], fromBlock: hx(tip - 20), toBlock: hx(tip) });
  const b = await rpc(U, 'eth_getBalance', ['0x4a4915a02ebfd6e05132ff9f622646d157b719bb', hx(tip - 11500000)]); out.archiveState = b.ok ? 'ok' : b.err;
}
const g = f => fetch('https://pumpfiction.cc/' + f + '?' + Date.now()).then(r => r.json()).catch(e => null);
const [c, s, e, w, h] = await Promise.all([g('core.json'), g('sig/scores.json'), g('sig/events.json'), g('wallets.json'), g('sig/hist.json')]);
const k0 = 'EVAA', d = await g('d/' + k0 + '.json'), sh = (o, n = 40) => o && typeof o === 'object' ? (Array.isArray(o) ? 'arr[' + o.length + '] ' + JSON.stringify(o[0]).slice(0, 200) : Object.keys(o).slice(0, n).join(',')) : JSON.stringify(o);
out.shape = { core: sh(c), tok: sh(c.tokens[k0]), tokJson: JSON.stringify(c.tokens[k0]).slice(0, 1500), d: sh(d), dParts: d && Object.fromEntries(Object.entries(d).map(([k, v]) => [k, sh(v, 12).slice(0, 260)])), scores: sh(s), asset: JSON.stringify(s.assets[k0]).slice(0, 900), ev: sh(e), ev0: JSON.stringify(e.list.find(x => x.type === 'large_transfer')).slice(0, 400), w: sh(w), nW: Object.keys(w.wallets).length, w0: JSON.stringify(Object.entries(w.wallets).slice(0, 3)).slice(0, 500), hist: sh(h), hk: sh(h.k[k0]), hn: h.t.length, h0: new Date(h.t[0] * 1000).toISOString() };
console.log('RESULT ' + JSON.stringify(out));
