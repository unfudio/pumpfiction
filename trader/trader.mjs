#!/usr/bin/env node
// Pump Fiction trader: opens a Binance USDⓈ-M futures position for every new call published on the site
// and manages it with the call's own levels. No dependencies, Node 20+.
//   node trader.mjs check   read-only check: API reachable, key works, which tokens have a matching perp
//   node trader.mjs         run (real orders only with LIVE=1 in .env)
// Rules: market entry; stop for the whole position on the exchange at once; half is taken at target 1, the rest at target 2;
// after target 1 the stop moves to the entry price (STOP_AFTER_TP1=tp1 moves it to target 1 instead).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const sleep = ms => new Promise(r => setTimeout(r, ms));

// ---------- config ----------
export function loadEnv(file) {
  const env = {};
  if (fs.existsSync(file)) for (const line of fs.readFileSync(file, 'utf8').split('\n')) { const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line); if (m && !line.trim().startsWith('#')) env[m[1]] = m[2].replace(/^["']|["']$/g, ''); }
  return { ...env, ...Object.fromEntries(Object.entries(process.env).filter(([k]) => /^(BINANCE_|LIVE$|USD_PER_TRADE$|LEVERAGE$|MAX_|MIN_|TYPES$|STOP_AFTER_TP1$|TG_|POLL_SEC$|WORKING_TYPE$|SITE$)/.test(k))) };
}
export function config(env) {
  const n = (k, d) => env[k] != null && env[k] !== '' && isFinite(+env[k]) ? +env[k] : d;
  return {
    key: env.BINANCE_KEY || '', secret: env.BINANCE_SECRET || '', live: env.LIVE === '1',
    usd: n('USD_PER_TRADE', 0), lev: Math.max(1, Math.floor(n('LEVERAGE', 1))), maxOpen: n('MAX_OPEN', 3),
    minScore: n('MIN_SCORE', 70), maxDrift: n('MAX_ENTRY_DRIFT_PCT', 3), maxAgeMin: n('MAX_CALL_AGE_MIN', 120), maxHoldH: n('MAX_HOLD_H', 168),
    types: (env.TYPES || 'balance_growth,silent_accumulation,oi_expansion,distribution_warning,new_position').split(',').map(s => s.trim()).filter(Boolean),
    stopAfterTp1: env.STOP_AFTER_TP1 === 'tp1' ? 'tp1' : 'entry', workingType: env.WORKING_TYPE === 'CONTRACT_PRICE' ? 'CONTRACT_PRICE' : 'MARK_PRICE',
    tgToken: env.TG_TOKEN || '', tgChat: env.TG_CHAT || '', pollSec: Math.max(20, n('POLL_SEC', 60)), site: (env.SITE || 'https://pumpfiction.cc').replace(/\/$/, ''),
  };
}

// ---------- numbers ----------
export const decimals = s => { const t = String(s); return t.includes('.') ? (t.replace(/0+$/, '').split('.')[1] || '').length : 0; };
export const floorTo = (x, step) => +(Math.floor(x / +step + 1e-9) * +step).toFixed(decimals(step));
export const roundTo = (x, tick) => +(Math.round(x / +tick) * +tick).toFixed(decimals(tick));
export const fmt = (x, step) => (+x).toFixed(decimals(step));
const pct = (a, b) => 100 * (a / b - 1);
const ru = (x, d = 2) => (+x).toFixed(d).replace('.', ',');

// ---------- symbols ----------
export function parseSymbols(info) {
  const out = {};
  for (const s of info.symbols || []) {
    const f = Object.fromEntries((s.filters || []).map(x => [x.filterType, x])), lot = f.LOT_SIZE || {}, mkt = f.MARKET_LOT_SIZE || lot;
    out[s.symbol] = { symbol: s.symbol, ok: s.status === 'TRADING' && s.contractType === 'PERPETUAL' && s.quoteAsset === 'USDT', tick: (f.PRICE_FILTER || {}).tickSize || '0.0001',
      step: (+mkt.stepSize || 0) > (+lot.stepSize || 0) ? String(mkt.stepSize) : String(lot.stepSize || '1'), minQty: Math.max(+lot.minQty || 0, +mkt.minQty || 0), maxQty: Math.min(+lot.maxQty || Infinity, +mkt.maxQty || Infinity), minNotional: +((f.MIN_NOTIONAL || {}).notional || 5) };
  }
  return out;
}
export function resolveSymbol(syms, k) {
  for (const mult of [1, 1000, 1000000]) { const s = syms[(mult > 1 ? mult : '') + k.toUpperCase() + 'USDT']; if (s && s.ok) return { ...s, mult }; }
  return null;
}

// ---------- plan one trade from a call ----------
export function plan(ev, sym, mark, cfg) {
  const s = ev.dir === 'long' ? 1 : -1, m = sym.mult, c = ev.call, sl = roundTo(c.sl * m, sym.tick), tp1 = roundTo(c.tp1 * m, sym.tick), tp2 = roundTo(c.tp2 * m, sym.tick);
  const refRaw = (ev.entry && ev.entry.p) || (ev.m && ev.m.p) || null, ref = refRaw ? refRaw * m : null;
  if (!(s * (tp1 - sl) > 0) || !(s * (tp2 - tp1) >= 0)) return { skip: 'уровни кола не сходятся' };
  if (ref && Math.abs(pct(mark, ref)) > cfg.maxDrift) return { skip: `цена на Binance ${mark} отличается от цены кола ${+ref.toPrecision(5)} больше чем на ${cfg.maxDrift}%` };
  if (s * (mark - sl) <= 0) return { skip: 'цена уже за стопом' };
  if (s * (tp1 - mark) <= 0) return { skip: 'цена уже за первой целью' };
  const qty = Math.min(floorTo(cfg.usd * cfg.lev / mark, sym.step), sym.maxQty);
  if (!(qty > 0) || qty < sym.minQty) return { skip: `сумма ${cfg.usd * cfg.lev} USDT меньше минимального лота` };
  if (qty * mark < sym.minNotional) return { skip: `сумма меньше минимальной для ${sym.symbol} (${sym.minNotional} USDT)` };
  return { symbol: sym.symbol, side: s > 0 ? 'BUY' : 'SELL', exitSide: s > 0 ? 'SELL' : 'BUY', qty, sl, tp1, tp2, ref, ...split(qty, sym) };
}
export function split(qty, sym) { let q1 = floorTo(qty / 2, sym.step); if (q1 < sym.minQty || qty - q1 < sym.minQty) q1 = 0; return { q1, q2: +(qty - q1).toFixed(decimals(sym.step)) }; }

// ---------- Binance USDⓈ-M futures ----------
export class Binance {
  constructor(key, secret, base = 'https://fapi.binance.com') { this.key = key; this.secret = secret; this.base = base; this.offset = 0; }
  async raw(method, p, params = {}, signed = false) {
    const q = new URLSearchParams(Object.entries(params).filter(([, v]) => v != null).map(([k, v]) => [k, String(v)]));
    if (signed) { q.set('recvWindow', '10000'); q.set('timestamp', String(Date.now() + this.offset)); q.set('signature', crypto.createHmac('sha256', this.secret).update(q.toString()).digest('hex')); }
    const r = await fetch(this.base + p + (q.toString() ? '?' + q : ''), { method, headers: signed ? { 'X-MBX-APIKEY': this.key } : {}, signal: AbortSignal.timeout(15000) }), text = await r.text();
    let j; try { j = JSON.parse(text); } catch (e) { j = null; }
    if (r.status === 451) throw Object.assign(new Error('Binance не принимает запросы с этого сервера (451, запрещенная локация)'), { code: 451 });
    if (!r.ok || (j && j.code != null && j.code < 0)) throw Object.assign(new Error(`Binance ${r.status}: ${j && j.msg ? j.msg : text.slice(0, 120)}`), { code: j && j.code });
    return j;
  }
  async syncTime() { const t = await this.raw('GET', '/fapi/v1/time'); this.offset = t.serverTime - Date.now(); return this.offset; }
  exchangeInfo() { return this.raw('GET', '/fapi/v1/exchangeInfo'); }
  async mark(symbol) { return +(await this.raw('GET', '/fapi/v1/premiumIndex', { symbol })).markPrice; }
  async position(symbol) { const a = await this.raw('GET', '/fapi/v3/positionRisk', { symbol }, true), p = (Array.isArray(a) ? a : []).find(x => x.symbol === symbol && (x.positionSide || 'BOTH') === 'BOTH'); return { amt: p ? +p.positionAmt : 0, entry: p ? +p.entryPrice : 0 }; }
  async hedgeMode() { return !!(await this.raw('GET', '/fapi/v1/positionSide/dual', {}, true)).dualSidePosition; }
  async usdt() { const a = await this.raw('GET', '/fapi/v3/balance', {}, true), b = a.find(x => x.asset === 'USDT'); return b ? { total: +b.balance, free: +b.availableBalance } : { total: 0, free: 0 }; }
  async marginType(symbol, marginType) { try { await this.raw('POST', '/fapi/v1/marginType', { symbol, marginType }, true); } catch (e) { if (e.code !== -4046) throw e; } }
  leverage(symbol, leverage) { return this.raw('POST', '/fapi/v1/leverage', { symbol, leverage }, true); }
  order(p) { return this.raw('POST', '/fapi/v1/order', p, true); }
  algo(p) { return this.raw('POST', '/fapi/v1/algoOrder', { algoType: 'CONDITIONAL', ...p }, true); }   // stops live in the Algo Service since 2025-12-09
  cancelAlgo(algoId) { return this.raw('DELETE', '/fapi/v1/algoOrder', { algoId }, true); }
  cancelAllAlgo(symbol) { return this.raw('DELETE', '/fapi/v1/algoOpenOrders', { symbol }, true); }
  cancelAll(symbol) { return this.raw('DELETE', '/fapi/v1/allOpenOrders', { symbol }, true); }
  async pnl(symbol, startTime) { const a = await this.raw('GET', '/fapi/v1/userTrades', { symbol, startTime, limit: 1000 }, true); return a.reduce((s, t) => s + (+t.realizedPnl || 0) - (t.commissionAsset === 'USDT' ? +t.commission || 0 : 0), 0); }
}

// ---------- trader ----------
export class Trader {
  constructor({ cfg, x, state, save, notify, now = () => Date.now(), stopFile = () => false }) { Object.assign(this, { cfg, x, state, save, notify, now, stopFile }); this.state.seen ??= {}; this.state.open ??= {}; this.syms = {}; }
  async loadSymbols() { this.syms = parseSymbols(await this.x.exchangeInfo()); }
  wants(e) { return e && e.call && e.call.sl && e.call.tp1 && e.call.tp2 && (e.dir === 'long' || e.dir === 'short'); }

  async tick(events) {
    const list = (events && events.list) || [], calls = list.filter(e => this.wants(e));
    if (!this.state.init) { for (const e of calls) this.state.seen[e.id] = 1; this.state.init = 1; this.save(); await this.notify(`Трейдер запущен (${this.cfg.live ? 'реальные ордера' : 'тест, ордера не отправляются'}). Старые колы пропущены: ${calls.length}.`); }
    for (const e of calls) {
      if (this.state.seen[e.id]) continue; this.state.seen[e.id] = 1; this.save();
      try { await this.consider(e); } catch (err) { await this.notify(`${e.a}: ошибка при открытии — ${err.message}`); }
    }
    for (const t of Object.values(this.state.open)) { try { await this.manage(t); } catch (err) { console.error(new Date().toISOString(), t.symbol, 'manage:', err.message); } }
    const ids = new Set(calls.map(e => e.id)); if (calls.length) for (const id of Object.keys(this.state.seen)) if (!ids.has(id)) delete this.state.seen[id];
    this.save();
  }

  async consider(e) {
    const c = this.cfg, tag = `${e.a} ${e.dir === 'long' ? 'лонг' : 'шорт'}`, skip = why => this.notify(`${tag}: пропуск — ${why}`);
    if ((this.now() / 1000 - e.ts) / 60 > c.maxAgeMin) return skip('кол старше ' + c.maxAgeMin + ' мин');
    if (!c.types.includes(e.type)) return skip('тип сигнала не в списке');
    if ((e.score || 0) < c.minScore) return skip('скор ниже ' + c.minScore);
    if (this.stopFile()) return skip('новые входы остановлены файлом STOP');
    const sym = resolveSymbol(this.syms, e.a); if (!sym) return skip('нет фьючерса на Binance');
    if (this.state.open[sym.symbol]) return skip('по токену уже открыта позиция');
    if (Object.keys(this.state.open).length >= c.maxOpen) return skip('открыто максимум позиций: ' + c.maxOpen);
    const mark = await this.x.mark(sym.symbol), p = plan(e, sym, mark, c); if (p.skip) return skip(p.skip);
    if (!c.live) return this.notify(`[тест] ${tag}: открыл бы ${p.qty} ${sym.symbol} по ~${mark}, стоп ${p.sl}, цели ${p.tp1} и ${p.tp2}`);
    if ((await this.x.position(sym.symbol)).amt !== 0) return skip('на бирже уже есть позиция по ' + sym.symbol);
    await this.x.marginType(sym.symbol, 'ISOLATED'); await this.x.leverage(sym.symbol, c.lev);
    const o = await this.x.order({ symbol: sym.symbol, side: p.side, type: 'MARKET', quantity: fmt(p.qty, sym.step), newOrderRespType: 'RESULT' });
    let qty = +o.executedQty || 0, entry = +o.avgPrice || 0;
    if (!(qty > 0) || !(entry > 0)) { await sleep(this.cfg.live ? 800 : 0); const pos = await this.x.position(sym.symbol); qty = Math.abs(pos.amt); entry = pos.entry; }
    if (!(qty > 0)) return skip('рыночный ордер не исполнился');
    const t = { id: e.id, a: e.a, symbol: sym.symbol, dir: e.dir, side: p.side, exitSide: p.exitSide, qty, entry, sl: p.sl, tp1: p.tp1, tp2: p.tp2, ...split(qty, sym), tick: sym.tick, step: sym.step, stage: 0, ts: this.now() };
    try { t.stopId = (await this.x.algo({ symbol: t.symbol, side: t.exitSide, type: 'STOP_MARKET', triggerPrice: fmt(t.sl, t.tick), closePosition: 'true', workingType: c.workingType })).algoId; }
    catch (err) { return this.flatten(t, 'не удалось поставить стоп (' + err.message + ')'); }
    this.state.open[t.symbol] = t; this.save();
    const warn = [];
    for (const [price, q] of t.q1 > 0 ? [[t.tp1, t.q1], [t.tp2, t.q2]] : [[t.tp1, t.qty]]) { try { await this.x.order({ symbol: t.symbol, side: t.exitSide, type: 'LIMIT', timeInForce: 'GTC', reduceOnly: 'true', price: fmt(price, t.tick), quantity: fmt(q, t.step) }); } catch (err) { warn.push(`цель ${price} не выставлена: ${err.message}`); } }
    await this.notify(`${tag}: открыт ${qty} ${t.symbol} по ${entry} (${ru(qty * entry)} USDT, плечо ${c.lev}x). Стоп ${t.sl} (${ru(pct(t.sl, entry) * (e.dir === 'long' ? 1 : -1))}%), цели ${t.tp1} и ${t.tp2}.${warn.length ? ' ВНИМАНИЕ: ' + warn.join('; ') : ''}`);
  }

  async manage(t) {
    const amt = Math.abs((await this.x.position(t.symbol)).amt);
    if (amt === 0) {
      await this.x.cancelAll(t.symbol).catch(() => { }); await this.x.cancelAllAlgo(t.symbol).catch(() => { });
      const pnl = await this.x.pnl(t.symbol, t.ts - 5000).catch(() => null);
      delete this.state.open[t.symbol]; this.save();
      return this.notify(`${t.a} ${t.dir === 'long' ? 'лонг' : 'шорт'}: позиция закрыта.${pnl != null ? ` Результат ${pnl >= 0 ? '+' : '−'}${ru(Math.abs(pnl))} USDT с комиссиями.` : ''}`);
    }
    if (this.now() - t.ts > this.cfg.maxHoldH * 3600e3) return this.flatten(t, `прошло ${this.cfg.maxHoldH} ч`);
    if (t.stage === 0 && t.q1 > 0 && amt <= t.qty - t.q1 + +t.step / 2) {
      const ns = this.cfg.stopAfterTp1 === 'tp1' ? t.tp1 : roundTo(t.entry, t.tick);
      if (t.stopId != null) await this.x.cancelAlgo(t.stopId).catch(() => { });
      try { t.stopId = (await this.x.algo({ symbol: t.symbol, side: t.exitSide, type: 'STOP_MARKET', triggerPrice: fmt(ns, t.tick), closePosition: 'true', workingType: this.cfg.workingType })).algoId; }
      catch (err) { return this.flatten(t, 'первая цель взята, но новый стоп не встал (' + err.message + ')'); }
      t.stage = 1; t.sl = ns; this.save();
      return this.notify(`${t.a}: первая цель ${t.tp1} взята, стоп перенесен на ${ns}. Остаток ${amt} идет до ${t.tp2}.`);
    }
  }

  async flatten(t, why) {
    await this.x.cancelAll(t.symbol).catch(() => { }); await this.x.cancelAllAlgo(t.symbol).catch(() => { });
    let left = null, err = null;
    try { const amt = Math.abs((await this.x.position(t.symbol)).amt); left = amt; if (amt > 0) { await this.x.order({ symbol: t.symbol, side: t.exitSide, type: 'MARKET', reduceOnly: 'true', quantity: fmt(amt, t.step) }); left = 0; } } catch (e) { err = e.message; }
    if (left === 0) delete this.state.open[t.symbol]; else this.state.open[t.symbol] = t;
    this.save();
    return this.notify(left === 0 ? `${t.a}: позиция закрыта по рынку — ${why}.` : `${t.a}: СРОЧНО ПРОВЕРЬ ПОЗИЦИЮ ${t.symbol} ВРУЧНУЮ — ${why}; закрыть по рынку не удалось${err ? ' (' + err + ')' : ''}.`);
  }
}

// ---------- runtime ----------
async function getJson(url) { const r = await fetch(url, { signal: AbortSignal.timeout(20000) }); if (!r.ok) throw new Error('HTTP ' + r.status + ' ' + url); return r.json(); }
function makeNotify(cfg) { return async text => { console.log(new Date().toISOString(), text); if (!cfg.tgToken || !cfg.tgChat) return; try { await fetch(`https://api.telegram.org/bot${cfg.tgToken}/sendMessage`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ chat_id: cfg.tgChat, text: 'Трейдер · ' + text, disable_web_page_preview: true }), signal: AbortSignal.timeout(10000) }); } catch (e) { console.error('telegram:', e.message); } }; }

async function check(cfg) {
  const x = new Binance(cfg.key, cfg.secret); let ok = true;
  try { console.log('Binance отвечает, расхождение часов', await x.syncTime(), 'мс'); } catch (e) { console.log('Binance недоступен:', e.message); return 1; }
  const syms = parseSymbols(await x.exchangeInfo()), core = await getJson(cfg.site + '/core.json?' + Date.now());
  const yes = [], no = [], bad = [];
  for (const [k, t] of Object.entries(core.tokens)) { const s = resolveSymbol(syms, k); if (!s) { no.push(k); continue; } const m = await x.mark(s.symbol), d = t.price ? Math.abs(pct(m, t.price * s.mult)) : null; (d != null && d <= cfg.maxDrift ? yes : bad).push(d != null && d <= cfg.maxDrift ? k : `${k} (${s.symbol}: ${m} против ${t.price})`); await sleep(60); }
  console.log(`Торгуются (${yes.length}):`, yes.join(', ')); console.log(`Нет фьючерса (${no.length}):`, no.join(', ') || '—'); console.log(`Тикер есть, но цена другая — бот их пропустит (${bad.length}):`, bad.join('; ') || '—');
  if (!cfg.key || !cfg.secret) { console.log('Ключи не заданы: BINANCE_KEY и BINANCE_SECRET в .env'); return 1; }
  try { const b = await x.usdt(); console.log(`Ключ работает. USDT на фьючерсах: ${b.total}, свободно ${b.free}`); if (await x.hedgeMode()) { console.log('Включен режим хеджирования. Переключи фьючерсы в односторонний режим (One-way), иначе бот не запустится.'); ok = false; } } catch (e) { console.log('Ключ не работает:', e.message); ok = false; }
  console.log(`Настройки: ${cfg.live ? 'РЕАЛЬНЫЕ ОРДЕРА' : 'тест без ордеров'}, ${cfg.usd} USDT на сделку, плечо ${cfg.lev}x, максимум позиций ${cfg.maxOpen}, стоп после первой цели: ${cfg.stopAfterTp1 === 'tp1' ? 'на первую цель' : 'на вход'}`);
  if (cfg.live && !(cfg.usd > 0)) { console.log('Не задана сумма USD_PER_TRADE'); ok = false; }
  return ok ? 0 : 1;
}

async function run(cfg) {
  if (cfg.live && (!cfg.key || !cfg.secret)) throw new Error('LIVE=1, но ключи BINANCE_KEY/BINANCE_SECRET не заданы');
  if (!(cfg.usd > 0)) throw new Error('Не задана сумма на сделку USD_PER_TRADE');
  const file = path.join(DIR, 'state.json'), state = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
  const save = () => { fs.writeFileSync(file + '.tmp', JSON.stringify(state)); fs.renameSync(file + '.tmp', file); };
  const x = new Binance(cfg.key, cfg.secret), notify = makeNotify(cfg), tr = new Trader({ cfg, x, state, save, notify, stopFile: () => fs.existsSync(path.join(DIR, 'STOP')) });
  await x.syncTime(); await tr.loadSymbols();
  if (cfg.live && await x.hedgeMode()) throw new Error('На счете включен режим хеджирования. Переключи фьючерсы в односторонний режим (One-way).');
  let n = 0;
  for (;;) {
    try { if (n % 60 === 0) { await x.syncTime(); await tr.loadSymbols(); } await tr.tick(await getJson(cfg.site + '/sig/events.json?' + Date.now())); }
    catch (e) { console.error(new Date().toISOString(), 'loop:', e.message); }
    n++; await sleep(cfg.pollSec * 1000);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const cfg = config(loadEnv(path.join(DIR, '.env')));
  (process.argv[2] === 'check' ? check(cfg).then(c => process.exit(c)) : run(cfg)).catch(e => { console.error(e.message); process.exit(1); });
}
