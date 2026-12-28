import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tideGraph, jiaiBands, fishingSpan } from '../js/tidegraph.js';
import { tideForTrip } from '../js/tide.js';
import { normalizeTrip } from '../js/model.js';

const sun = { sunrise: '07:10', sunset: '17:00' };
const trip = (o = {}, off = 0) => {
  const t = normalizeTrip({ date: '2026-12-20', river: '長浜港', startTime: '18:30', endTime: '01:30', ...o });
  t.sea.side = 'seto';
  Object.assign(t.sea.tide, tideForTrip('seto', t.date, '', off), { auto: true });
  return t;
};

test('fishingSpan: past midnight continues after 24', () => {
  assert.deepEqual(fishingSpan(trip()), [18.5, 25.5]);
  assert.equal(fishingSpan(trip({ endTime: '' })), null);
});

test('jiaiBands: next-day bands and clipping to the fishing time', () => {
  assert.deepEqual(jiaiBands(trip({ jiai: ['20〜22時', '0〜3時'] }), sun), [[20, 22], [24, 25.5]]);
  assert.deepEqual(jiaiBands(trip({ jiai: ['夕まずめ'], startTime: '16:00', endTime: '21:00' }), sun), [[16.5, 17.5]]);
  const [a, z] = jiaiBands(trip({ jiai: ['朝まずめ'], startTime: '22:00', endTime: '08:00' }), sun)[0];
  assert.ok(Math.abs(a - 30.667) < 0.01 && Math.abs(z - 31.667) < 0.01);
  assert.ok(jiaiBands(trip({ jiai: ['朝まずめ'], startTime: '05:00', endTime: '09:00' }), sun)[0][0] < 7);
  assert.deepEqual(jiaiBands(trip({ jiai: ['0〜3時'], endTime: '' }), sun), [[24, 27]]);
});

test('tideGraph: 0-24h normally, extended only past midnight', () => {
  assert.match(tideGraph(trip(), sun), /tg-day/);
  assert.doesNotMatch(tideGraph(trip({ endTime: '23:00' }), sun), /tg-day/);
  assert.doesNotMatch(tideGraph(trip({ jiai: ['夕まずめ', '日中', '〜20時'] }), {}), /NaN|undefined/);
});

test('tideGraph: times match the saved tide table, including the port offset', () => {
  for (const off of [0, 25, -40]) {
    const t = trip({ endTime: '23:00' }, off), html = tideGraph(t, sun);
    const min = (s) => +s.split(':')[0] * 60 + +s.split(':')[1];
    const drawn = [...html.matchAll(/>(\d+:\d+)満</g)].map((m) => min(m[1]));
    assert.equal(drawn.length, t.sea.tide.highs.length);
    t.sea.tide.highs.forEach((h, i) => assert.ok(Math.abs(min(h.time) - drawn[i]) <= 1, `${off}: ${h.time} vs ${drawn[i]}`));
  }
});

test('tideGraph: hand-edited tide or no port keeps the text cells', () => {
  const hand = trip(); hand.sea.tide.auto = false;
  assert.equal(tideGraph(hand, sun), '');
  const none = trip(); none.sea.side = '';
  assert.equal(tideGraph(none, sun), '');
});
