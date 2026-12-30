// When things happened: the biggest hourly steps of the group balance, OI and price per token over the last N days (ARG = tokens, HOURS = days).
const K = (process.env.ARG || '').split(',').filter(Boolean), D = +(process.env.HOURS || 14);
const g = f => fetch('https://pumpfiction.cc/' + f + '?' + Date.now()).then(r => r.json()), [h, e] = await Promise.all([g('sig/hist.json'), g('sig/events.json')]);
const T = h.t, N = T.length, now = T[N - 1], t0 = now - D * 86400, ky = t => new Date((t + 7200) * 1000).toISOString().slice(5, 16).replace('T', ' '), out = {};
for (const k of K) { const a = h.k[k]; if (!a) continue; const o = out[k] = {};
  for (const [nm, s] of [['B', a.B], ['oi', a.oi], ['p', a.p]]) { if (!s) continue; const st = []; let pi = -1; for (let i = 0; i < N; i++) { if (s[i] == null || T[i] < t0) continue; if (pi >= 0 && s[pi] > 0) st.push([ky(T[i]), +(100 * (s[i] / s[pi] - 1)).toFixed(1), +((T[i] - T[pi]) / 3600).toFixed(0)]); pi = i; } o[nm] = st.filter(x => Math.abs(x[1]) >= (nm === 'B' ? 1.5 : 8)).sort((x, y) => Math.abs(y[1]) - Math.abs(x[1])).slice(0, 7).sort((x, y) => x[0] < y[0] ? -1 : 1); }
  const day = {}; for (let i = 0; i < N; i++) { if (T[i] < t0) continue; const d = ky(T[i]).slice(0, 5); day[d] = [a.B && a.B[i] != null ? a.B[i] : (day[d] || [])[0], a.p && a.p[i] != null ? a.p[i] : (day[d] || [])[1], a.oi && a.oi[i] != null ? a.oi[i] : (day[d] || [])[2], a.F && a.F[i] != null ? a.F[i] : (day[d] || [])[3]]; }
  o.day = Object.entries(day).map(([d, v]) => [d, v[0] != null ? +(v[0] / 1e6).toPrecision(4) : null, v[1] != null ? +v[1].toPrecision(3) : null, v[2] != null ? +(v[2] / 1e6).toFixed(1) : null, v[3] != null ? +(+v[3]).toFixed(3) : null]);
  o.tr = e.list.filter(x => x.a === k && x.type === 'large_transfer' && x.ts >= t0).sort((x, y) => x.ts - y.ts).map(x => [ky(x.ts), (x.reason || '').replace('; перевод не доказывает сделку', '').slice(0, 95)]).filter(x => /\$\d{2,3}\s\d{3}\s\d{3}|\$[1-9]\d{2}\s\d{3}\b/.test(x[1])).slice(-12);
}
console.log('RESULT ' + JSON.stringify(out));
