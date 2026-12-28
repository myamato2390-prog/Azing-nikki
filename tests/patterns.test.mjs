import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tidePattern, hourly, byTerm } from '../js/patterns.js';
import { tideEvents } from '../js/tide.js';
import { normalizeTrip } from '../js/model.js';

let n = 0;
const trip = (o) => { const t = normalizeTrip({ id: `t${n++}`, river: '長浜港', count: 5, ...o }); t.sea.side = 'seto'; return t; };
const noSun = () => ({});

test('byTerm: splits months into three, with places, size and count', () => {
  const r = byTerm([
    trip({ date: '2026-12-10', count: 4, maxSize: 18 }), trip({ date: '2025-12-01', count: 6, maxSize: 21, river: '三崎港' }),
    trip({ date: '2026-12-11', count: 0 }), trip({ date: '2026-12-31', count: 2 }), trip({ date: '2026-01-20', count: 1 }),
    trip({ date: '2026-12-05', count: null }),
  ]);
  assert.deepEqual(r.map((m) => [m.month, m.terms.map((t) => t.term)]), [[1, ['中旬']], [12, ['上旬', '中旬', '下旬']]]);
  const [a, b] = r[1].terms;
  assert.deepEqual([a.trips, a.count, a.avg, a.max], [2, 10, 5, 21]);
  assert.deepEqual(a.places, [{ name: '三崎港', count: 6 }, { name: '長浜港', count: 4 }]);
  assert.deepEqual([b.count, b.places.length, b.max], [0, 0, null]);
});

test('byTerm: tachiuo uses the F size', () => {
  const t = normalizeTrip({ kind: 'tachiuo', date: '2026-11-21', count: 3, river: '三崎港', tachiuo: { sizes: { F5: 1, F3: 2 } } });
  assert.equal(byTerm([t])[0].terms[0].max, 'F5');
});

test('hourly: catch divided by hours, small samples last', () => {
  const list = [...Array(3)].map(() => trip({ date: '2026-12-01', startTime: '18:00', endTime: '20:00', count: 10 }));
  list.push(trip({ date: '2026-12-02', river: '三崎港', startTime: '23:00', endTime: '01:00', count: 40 }), trip({ date: '2026-12-02', count: 99 }));
  const h = hourly(list);
  assert.deepEqual(h.all, { trips: 4, rate: 8.8 });
  assert.deepEqual(h.by((t) => t.river).map((r) => [r.key, r.rate, r.few]), [['長浜港', 5, false], ['三崎港', 20, true]]);
});

test('tidePattern: share of fishing time in jiai by tide phase; blank days count, unknown days do not', () => {
  // 20〜22時がまるごと「満潮の後」に入る日を選ぶ
  const dates = [];
  for (let i = 1; i < 300 && dates.length < 4; i++) {
    const d = new Date(Date.UTC(2026, 0, i)).toISOString().slice(0, 10);
    if (tideEvents('MT', d, 19.5, 20).some((e) => e.type === 'high')) dates.push(d);
  }
  assert.equal(dates.length, 4);
  const at = (d, o) => trip({ date: d, startTime: '20:00', endTime: '22:00', ...o });
  const hits = dates.map((d) => at(d, { jiai: ['20〜22時'] }));
  const p = tidePattern(hits, noSun);
  assert.equal(p.used, 4);
  assert.equal(p.phases[4].pct, 100);
  assert.equal(p.phases[0].pct, null); // 釣りをしていない潮
  assert.equal(p.phases[0].mark, '？');
  assert.equal(p.phases[4].mark, '○'); // 全部同じなら「ふつう」
  assert.equal(tidePattern(dates.map((d) => at(d, { count: 0 })), noSun).phases[4].mark, '△');
  const q = tidePattern([...hits, ...dates.map((d) => at(d, { count: 0 })), at(dates[0], { jiai: [] })], noSun);
  assert.equal(q.used, 8);
  assert.equal(q.phases[4].pct, 50);
  assert.equal(tidePattern([], noSun).best, -1);
});
