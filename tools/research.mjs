// One compact snapshot of every token for a research pass: price, group balance dynamics, OI, funding, scores, recent events.
const g = f => fetch('https://pumpfiction.cc/' + f + '?' + Date.now()).then(r => r.json());
const [c, s, e, h] = await Promise.all([g('core.json'), g('sig/scores.json'), g('sig/events.json'), g('sig/hist.json')]);
const T = h.t, N = T.length, now = T[N - 1], r1 = (x, d = 1) => x == null || !isFinite(x) ? null : +x.toFixed(d);
const at = (a, hrs, tol = 6) => { if (!a) return null; const t0 = now - hrs * 3600; let best = null, bd = 1e18; for (let i = 0; i < N; i++) if (a[i] != null) { const d = Math.abs(T[i] - t0); if (d < bd) { bd = d; best = a[i]; } } return bd <= tol * 3600 ? best : null; };
const last = a => { if (!a) return null; for (let i = N - 1; i >= 0; i--) if (a[i] != null) return a[i]; return null; };
const avg = (a, hrs) => { if (!a) return null; let s = 0, n = 0; for (let i = 0; i < N; i++) if (a[i] != null && T[i] >= now - hrs * 3600) { s += a[i]; n++; } return n ? s / n : null; };
const pc = (a, b) => a != null && b ? 100 * (a / b - 1) : null;
const rows = {}, usdOf = r => { const m = /\$([\d\s\u00a0\u202f]+)/.exec(r || ''); return m ? +m[1].replace(/[^\d]/g, '') : 0; };
for (const [k, t] of Object.entries(c.tokens)) {
  const a = h.k[k] || {}, A = s.assets[k] || {}, oiAll = t.oi ? Object.values(t.oi).reduce((x, y) => x + (y || 0), 0) : null, B = last(a.B), p = t.price;
  const tr = e.list.filter(x => x.a === k && x.type === 'large_transfer' && x.ts >= now - 7 * 86400), tin = tr.filter(x => /пришло/.test(x.reason)).reduce((q, x) => q + usdOf(x.reason), 0), tout = tr.filter(x => /ушло/.test(x.reason)).reduce((q, x) => q + usdOf(x.reason), 0);
  rows[k] = { p, mc: Math.round(t.mcap || 0), fdv: Math.round(t.fdv || 0), d1: r1(t.chg && t.chg.d1), d7: r1(t.chg && t.chg.d7), d30: r1(t.chg && t.chg.d30), Busd: B && p ? Math.round(B * p) : null, grpPct: r1(t.cats && t.cats.group), dB1: r1(pc(B, at(a.B, 24)), 2), dB3: r1(pc(B, at(a.B, 72)), 2), dB7: r1(pc(B, at(a.B, 168, 12))), dB14: r1(pc(B, at(a.B, 336, 24))), dB30: r1(pc(B, at(a.B, 720, 48))),
    oiBin: t.oi && t.oi.Binance ? Math.round(t.oi.Binance) : null, oiAll: oiAll ? Math.round(oiAll) : null, oiEx: t.oi ? Object.keys(t.oi).join('/') : null, oiMc: oiAll && t.mcap ? r1(100 * oiAll / t.mcap) : null, dOI1: r1(pc(last(a.oi), at(a.oi, 24))), dOI3: r1(pc(last(a.oi), at(a.oi, 72))), dOI7: r1(pc(last(a.oi), at(a.oi, 168, 12))),
    F: A.F != null ? A.F : t.fund, Fi: A.Fi, F3d: r1(avg(a.F, 72), 4), F7d: r1(avg(a.F, 168), 4), Fmin7: (() => { let m = null; for (let i = 0; i < N; i++) if (a.F && a.F[i] != null && T[i] >= now - 168 * 3600) m = m == null ? a.F[i] : Math.min(m, a.F[i]); return m; })(), R: A.R, acc: A.acc, dist: A.dist, oip: A.oip, sq: A.sq, sqDir: A.sqDir, stale: A.stale, lite: !!t.lite, tin7: tin, tout7: tout, ntr7: tr.length, drv: t.drv ? JSON.stringify(t.drv).slice(0, 260) : null };
}
const ev = e.list.filter(x => x.type !== 'large_transfer' && x.ts >= now - 7 * 86400).sort((a, b) => a.ts - b.ts).map(x => [new Date(x.ts * 1000).toISOString().slice(5, 16), x.a, x.type, x.dir, Math.round(x.score || 0), x.entry && x.entry.p, x.call ? [x.call.tp1, x.call.tp2, x.call.sl, x.call.res] : (x.nocall || null), [24, 72].map(H => x.out && x.out[H] ? (x.out[H].na ? 'na' : r1(x.out[H].r)) : null)]);
console.log('RESULT ' + JSON.stringify({ gen: c.generated, sts: s.ts, onchainTs: s.onchainTs, stale: s.onchainStale, now, hist0: T[0], n: Object.keys(rows).length, rows, ev, stats: s.stats }));
