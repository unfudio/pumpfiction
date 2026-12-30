// Every call with levels: what happened after it, replayed on the hourly price history (stop moves to tp1 once tp1 is reached).
const g = f => fetch('https://pumpfiction.cc/' + f + '?' + Date.now()).then(r => r.json()), [h, e] = await Promise.all([g('sig/hist.json'), g('sig/events.json')]);
const T = h.t, N = T.length, ky = t => new Date((t + 7200) * 1000).toISOString().slice(5, 16).replace('T', ' '), r1 = x => +x.toFixed(1);
const from = Date.UTC(2026, 11, 1) / 1000 - 7200, rows = [];
for (const x of e.list.filter(x => x.call && x.ts >= from && (x.dir === 'long' || x.dir === 'short')).sort((a, b) => a.ts - b.ts)) {
  const p = (h.k[x.a] || {}).p || [], c = x.call, E = x.entry && x.entry.p, s = x.dir === 'long' ? 1 : -1, pct = v => r1(100 * s * (v / E - 1));
  let st = 'open', when = null, mfe = 0, mae = 0, mfeT = null, got1 = false, t1T = null, last = null;
  for (let i = 0; i < N; i++) { if (T[i] <= x.ts || p[i] == null) continue; const v = p[i], m = s * (v / E - 1) * 100; last = v;
    if (st === 'open' || st === 'tp1+') { if (m > mfe) { mfe = m; mfeT = T[i]; } if (m < mae) mae = m; }
    if (st === 'open') { if (s * (v - c.sl) <= 0) { st = 'sl'; when = T[i]; } else if (s * (v - c.tp1) >= 0) { st = 'tp1+'; got1 = true; t1T = T[i]; if (s * (v - c.tp2) >= 0) { st = 'tp2'; when = T[i]; } } }
    else if (st === 'tp1+') { if (s * (v - c.tp2) >= 0) { st = 'tp2'; when = T[i]; } else if (s * (v - c.tp1) < 0) { st = 'tp1'; when = T[i]; } } }
  const res = st === 'sl' ? pct(c.sl) : st === 'tp1' ? pct(c.tp1) : st === 'tp2' ? pct(c.tp2) : last != null ? pct(last) : null;
  rows.push({ d: ky(x.ts), a: x.a, type: x.type, dir: x.dir, sc: Math.round(x.score || 0), E, tp1: c.tp1, tp2: c.tp2, sl: c.sl, st, when: when ? ky(when) : null, t1: t1T ? ky(t1T) : null, res, mfe: r1(mfe), mfeT: mfeT ? ky(mfeT) : null, mae: r1(mae), now: last != null ? pct(last) : null, rec: c.res || null, why: (x.reason || '').slice(0, 150), m: x.m ? { dB24: x.m.dB24, dB7d: x.m.dB7d, dOI24: x.m.dOI24, F: x.m.F } : null });
}
const noc = e.list.filter(x => x.nocall && x.ts >= from).length, sample = e.list.find(x => x.call);
console.log('RESULT ' + JSON.stringify({ rows, noc, first: ky(Math.min(...e.list.map(x => x.ts))), histFrom: ky(T[0]), histTo: ky(T[N - 1]), sample: JSON.stringify(sample).slice(0, 900) }));
