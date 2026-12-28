// まとめ画面の「釣れるパターン」。過去の記録から、釣れた潮・効率・時期の傾向を出す（DOMに依存しない）
import { num, has, tripHours } from './model.js';
import { SIDE_STATION, tideEvents } from './tide.js';
import { fishingSpan, jiaiBands, tideOffset } from './tidegraph.js';
import { tripMax, sizeScore } from './stats.js';

export const FEW = 3; // これより少ない回数は「少ない」とし、順位の下に置く
const round1 = (n) => Math.round(n * 10) / 10;
const done = (t) => has(t.count);

// 干潮→満潮→干潮を8つに分けた名前
export const PHASES = ['上げ始め', '上げの前半', '上げの後半', '満潮の直前', '満潮の直後', '下げの前半', '下げの後半', '干潮の直前'];

// 潮のどこで釣れたか。その潮で釣りをしていた時間のうち、時合だった割合（%）
// 0匹の日も「釣れなかった時間」として数える。釣れたのに時合が未入力の日は、分からないので使わない
// → { used: 使えた回数, phases: [{ label, mark, pct（少ないときは null）, trips, hours }], best: 番号 | -1 }
export function tidePattern(trips, sunOf) {
  const acc = PHASES.map(() => ({ fish: 0, hit: 0, ids: new Set() }));
  let used = 0;
  for (const t of trips) {
    const span = fishingSpan(t), station = SIDE_STATION[t.sea?.side];
    if (!done(t) || !span || !station || !t.date) continue;
    const bands = num(t.count) > 0 ? jiaiBands(t, sunOf(t)) : [];
    if (num(t.count) > 0 && !bands.length) continue;
    const off = tideOffset(t.sea.tide || {}, station, t.date);
    if (off === null) continue;
    const ev = tideEvents(station, t.date, span[0] - off - 10, span[1] - off + 10);
    used += 1;
    // 15分ごとに、その時の潮がどこかを調べる
    for (let h = span[0] + 0.125; h < span[1]; h += 0.25) {
      const i = ev.findIndex((e) => e.h + off > h), a = ev[i - 1], z = ev[i];
      if (!a || !z || a.type === z.type) continue;
      const p = acc[(a.type === 'low' ? 0 : 4) + Math.min(3, Math.floor(((h - off - a.h) / (z.h - a.h)) * 4))];
      p.fish += 0.25; p.ids.add(t.id);
      if (bands.some(([s, e]) => h >= s && h < e)) p.hit += 0.25;
    }
  }
  // 画面には％ではなく印で出す。いつも（全部の潮の平均）と比べて ◎よく釣れる ○ふつう △あまり
  const usual = acc.reduce((s, p) => s + p.hit, 0) / (acc.reduce((s, p) => s + p.fish, 0) || 1);
  const markOf = (r) => (usual && r >= usual * 1.3 ? '◎' : usual && r >= usual * 0.7 ? '○' : '△');
  const phases = acc.map((p, i) => ({
    label: PHASES[i], trips: p.ids.size, hours: p.fish,
    pct: p.ids.size >= FEW ? Math.round((p.hit / p.fish) * 100) : null,
    mark: p.ids.size >= FEW ? markOf(p.hit / p.fish) : '？',
  }));
  const top = Math.max(0, ...phases.map((p) => p.pct || 0));
  return { used, phases, best: top > 0 ? phases.findIndex((p) => p.pct === top) : -1 };
}

function rate(list) {
  const hours = list.reduce((s, t) => s + tripHours(t), 0);
  return { trips: list.length, rate: hours ? round1(list.reduce((s, t) => s + num(t.count), 0) / hours) : 0 };
}
// 1時間あたりの匹数（開始・終了の時刻がある記録だけ）
// → { all: { trips, rate }, by(keyFn): [{ key, trips, rate, few }] }
export function hourly(trips) {
  const list = trips.filter((t) => done(t) && tripHours(t));
  return {
    all: rate(list),
    by: (keyFn) => [...new Set(list.map(keyFn).filter(Boolean))]
      .map((key) => { const r = rate(list.filter((t) => keyFn(t) === key)); return { key, ...r, few: r.trips < FEW }; })
      .sort((a, b) => a.few - b.few || b.rate - a.rate || b.trips - a.trips),
  };
}

export const TERMS = ['上旬', '中旬', '下旬'];
// 時期別（1か月を上旬 1〜10日・中旬 11〜20日・下旬 21日〜 に分ける）
// → [{ month, terms: [{ term, trips, count, avg, max, places: [{ name, count }] }] }]（記録のある時期だけ）
export function byTerm(trips) {
  const m = new Map();
  for (const t of trips) {
    const month = Number((t.date || '').slice(5, 7)), day = Number((t.date || '').slice(8, 10));
    if (!done(t) || !month || !day) continue;
    const key = month * 3 + Math.min(2, Math.floor((day - 1) / 10));
    if (!m.has(key)) m.set(key, []);
    m.get(key).push(t);
  }
  const out = [];
  for (const [key, list] of [...m].sort((a, b) => a[0] - b[0])) {
    const month = Math.floor(key / 3);
    const count = list.reduce((s, t) => s + num(t.count), 0);
    const big = list.reduce((b, t) => (sizeScore(t) > (b ? sizeScore(b) : 0) ? t : b), null);
    const places = new Map();
    for (const t of list) if (num(t.count) > 0) places.set(t.river || '港未入力', (places.get(t.river || '港未入力') || 0) + num(t.count));
    if (out.at(-1)?.month !== month) out.push({ month, terms: [] });
    out.at(-1).terms.push({
      term: TERMS[key % 3], trips: list.length, count, avg: round1(count / list.length), max: big ? tripMax(big) : null,
      places: [...places].map(([name, c]) => ({ name, count: c })).sort((a, b) => b.count - a.count),
    });
  }
  return out;
}
