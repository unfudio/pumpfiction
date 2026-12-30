// Logic tests with a fake exchange: no network, no keys.  node trader.test.mjs
import assert from 'node:assert/strict';
import { Trader, config, parseSymbols, resolveSymbol, plan, split, floorTo, roundTo, fmt, decimals } from './trader.mjs';

const INFO = { symbols: [
  { symbol: 'RIVERUSDT', status: 'TRADING', contractType: 'PERPETUAL', quoteAsset: 'USDT', filters: [{ filterType: 'PRICE_FILTER', tickSize: '0.0010' }, { filterType: 'LOT_SIZE', stepSize: '0.1', minQty: '0.1', maxQty: '100000' }, { filterType: 'MARKET_LOT_SIZE', stepSize: '0.1', minQty: '0.1', maxQty: '20000' }, { filterType: 'MIN_NOTIONAL', notional: '5' }] },
  { symbol: '1000XNYUSDT', status: 'TRADING', contractType: 'PERPETUAL', quoteAsset: 'USDT', filters: [{ filterType: 'PRICE_FILTER', tickSize: '0.00001' }, { filterType: 'LOT_SIZE', stepSize: '1', minQty: '1', maxQty: '9000000' }, { filterType: 'MIN_NOTIONAL', notional: '5' }] },
  { symbol: 'DEADUSDT', status: 'SETTLING', contractType: 'PERPETUAL', quoteAsset: 'USDT', filters: [] },
] };
class Fake {
  constructor() { this.log = []; this.pos = {}; this.px = {}; this.failAlgo = 0; this.nextId = 1; }
  async exchangeInfo() { return INFO; }
  async mark(s) { return this.px[s]; }
  async position(s) { return { amt: this.pos[s] || 0, entry: this.px[s] }; }
  async marginType() { } async leverage(s, l) { this.log.push(['lev', s, l]); }
  async order(p) { this.log.push(['order', p]); if (p.type === 'MARKET') { const q = +p.quantity * (p.side === 'BUY' ? 1 : -1); this.pos[p.symbol] = +(((this.pos[p.symbol] || 0) + q).toFixed(8)); return { executedQty: p.quantity, avgPrice: String(this.px[p.symbol]) }; } return { orderId: this.nextId++ }; }
  async algo(p) { if (this.failAlgo-- > 0) throw new Error('fail'); this.log.push(['algo', p]); return { algoId: this.nextId++ }; }
  async cancelAlgo(id) { this.log.push(['cancelAlgo', id]); } async cancelAllAlgo(s) { this.log.push(['cancelAllAlgo', s]); } async cancelAll(s) { this.log.push(['cancelAll', s]); }
  async pnl() { return 12.345; }
}
const mk = (env = {}) => { const x = new Fake(), msgs = [], state = {}, clock = { t: 1_800_000_000_000 }; const tr = new Trader({ cfg: config({ LIVE: '1', USD_PER_TRADE: '100', ...env }), x, state, save() { }, notify: async m => { msgs.push(m); }, now: () => clock.t }); return { x, msgs, state, tr, clock }; };
const call = (o = {}) => ({ id: 'RIVER-1', a: 'RIVER', type: 'silent_accumulation', dir: 'long', score: 80, ts: 1_800_000_000 - 60, m: { p: 1.5 }, call: { tp1: 1.65, tp2: 1.8, sl: 1.38 }, ...o });

// numbers
assert.equal(decimals('0.0010'), 3); assert.equal(floorTo(66.6666, '0.1'), 66.6); assert.equal(roundTo(1.38049, '0.0010'), 1.38); assert.equal(fmt(66.6, '0.1'), '66.6'); assert.equal(fmt(12, '1'), '12');
const syms = parseSymbols(INFO);
assert.equal(resolveSymbol(syms, 'RIVER').mult, 1); assert.equal(resolveSymbol(syms, 'XNY').mult, 1000); assert.equal(resolveSymbol(syms, 'DEAD'), null); assert.equal(resolveSymbol(syms, 'NOPE'), null);
assert.deepEqual(split(66.6, syms.RIVERUSDT), { q1: 33.3, q2: 33.3 }); assert.deepEqual(split(0.1, syms.RIVERUSDT), { q1: 0, q2: 0.1 });
const cfg = config({ USD_PER_TRADE: '100' }), RV = resolveSymbol(syms, 'RIVER');
assert.equal(plan(call(), RV, 1.5, cfg).qty, 66.6);
assert.match(plan(call(), RV, 1.6, cfg).skip, /отличается/);            // price ran away from the call
assert.match(plan(call({ m: null }), RV, 1.37, cfg).skip, /за стопом/);
assert.match(plan(call({ m: null }), RV, 1.66, cfg).skip, /за первой целью/);
assert.match(plan(call(), RV, 1.5, config({ USD_PER_TRADE: '0.1' })).skip, /минимального лота/);
const px = plan({ dir: 'short', m: { p: 0.003546 }, call: { tp1: 0.003238, tp2: 0.002918, sl: 0.003772 } }, resolveSymbol(syms, 'XNY'), 3.55, cfg);     // 1000x contract: levels scale
assert.equal(px.side, 'SELL'); assert.equal(px.sl, 3.772); assert.equal(px.tp1, 3.238); assert.equal(px.qty, 28);

// first run: existing calls are not traded
{ const { tr, x, msgs, state } = mk(); await tr.loadSymbols(); x.px.RIVERUSDT = 1.5; await tr.tick({ list: [call()] }); assert.equal(x.log.length, 0); assert.equal(state.seen['RIVER-1'], 1); assert.match(msgs[0], /запущен/); }

// full life of a long: entry, stop, two targets, stop moved after target 1, close
{ const { tr, x, msgs, state } = mk(); await tr.loadSymbols(); x.px.RIVERUSDT = 1.5; await tr.tick({ list: [] }); await tr.tick({ list: [call()] });
  const ord = x.log.filter(l => l[0] === 'order').map(l => l[1]), alg = x.log.filter(l => l[0] === 'algo').map(l => l[1]);
  assert.deepEqual(ord[0], { symbol: 'RIVERUSDT', side: 'BUY', type: 'MARKET', quantity: '66.6', newOrderRespType: 'RESULT' });
  assert.deepEqual(alg[0], { symbol: 'RIVERUSDT', side: 'SELL', type: 'STOP_MARKET', triggerPrice: '1.380', closePosition: 'true', workingType: 'MARK_PRICE' });
  assert.deepEqual(ord.slice(1).map(o => [o.type, o.side, o.price, o.quantity, o.reduceOnly]), [['LIMIT', 'SELL', '1.650', '33.3', 'true'], ['LIMIT', 'SELL', '1.800', '33.3', 'true']]);
  assert.equal(state.open.RIVERUSDT.stage, 0);
  await tr.tick({ list: [call()] }); assert.equal(x.log.filter(l => l[0] === 'order').length, 3);                      // same call is not traded twice
  x.pos.RIVERUSDT = 33.3; await tr.tick({ list: [call()] });                                                           // target 1 filled
  assert.equal(state.open.RIVERUSDT.stage, 1); assert.equal(x.log.filter(l => l[0] === 'algo')[1][1].triggerPrice, '1.500'); assert.ok(x.log.some(l => l[0] === 'cancelAlgo'));
  x.pos.RIVERUSDT = 0; await tr.tick({ list: [call()] });                                                              // closed
  assert.equal(state.open.RIVERUSDT, undefined); assert.match(msgs.at(-1), /закрыта.*\+12,35 USDT/); assert.ok(x.log.some(l => l[0] === 'cancelAll')); }

// stop cannot be placed -> position is closed at once, nothing stays open
{ const { tr, x, msgs, state } = mk(); await tr.loadSymbols(); x.px.RIVERUSDT = 1.5; await tr.tick({ list: [] }); x.failAlgo = 1; await tr.tick({ list: [call()] });
  assert.equal(x.pos.RIVERUSDT, 0); assert.equal(state.open.RIVERUSDT, undefined); assert.match(msgs.at(-1), /закрыта по рынку/);
  assert.deepEqual(x.log.filter(l => l[0] === 'order').at(-1)[1], { symbol: 'RIVERUSDT', side: 'SELL', type: 'MARKET', reduceOnly: 'true', quantity: '66.6' }); }

// filters: old call, low score, type, limit of positions, no perp, test mode
{ const { tr, x, msgs } = mk({ MAX_OPEN: '0' }); await tr.loadSymbols(); x.px.RIVERUSDT = 1.5; await tr.tick({ list: [] });
  await tr.tick({ list: [call({ id: 'a', ts: 1_800_000_000 - 3 * 3600 }), call({ id: 'b', score: 60 }), call({ id: 'c', type: 'squeeze_setup' }), call({ id: 'd' }), call({ id: 'e', a: 'NOPE' })] });
  assert.equal(x.log.filter(l => l[0] === 'order').length, 0); assert.match(msgs[1], /старше/); assert.match(msgs[2], /скор/); assert.match(msgs[3], /тип/); assert.match(msgs[4], /максимум/); assert.match(msgs[5], /нет фьючерса/); }
{ const { tr, x, msgs } = mk({ LIVE: '0' }); await tr.loadSymbols(); x.px.RIVERUSDT = 1.5; await tr.tick({ list: [] }); await tr.tick({ list: [call()] }); assert.equal(x.log.length, 0); assert.match(msgs.at(-1), /^\[тест\]/); }

// time limit closes the position
{ const { tr, x, state, clock, msgs } = mk({ MAX_HOLD_H: '1' }); await tr.loadSymbols(); x.px.RIVERUSDT = 1.5; await tr.tick({ list: [] }); await tr.tick({ list: [call()] }); clock.t += 2 * 3600e3; await tr.tick({ list: [call()] }); assert.equal(x.pos.RIVERUSDT, 0); assert.equal(state.open.RIVERUSDT, undefined); assert.match(msgs.at(-1), /прошло 1 ч/); }
console.log('trader: all tests passed');
