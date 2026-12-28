// カードに出すタイドグラフ（めやす）。潮の曲線に、釣りをした時間・時合・初アタリ・移動を重ねる。
// DOMに依存しない（SVGの文字列を返す）
import { SIDE_STATION, tideHeight, tideEvents, jstToMs } from './tide.js';
import { isNextDayTime } from './model.js';

const toH = (s) => (/^\d{1,2}:\d{2}$/.test(s || '') ? Number(s.split(':')[0]) + Number(s.split(':')[1]) / 60 : null);
const hm = (h) => { const m = Math.round(h * 60) % 1440; return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`; };
const clockH = (t, time) => { const h = toH(time); return h === null ? null : h + (isNextDayTime(t, time) ? 24 : 0); };

// 釣りをした時間 → [始め, 終わり]（当日0時からの時間。24以上は翌日）。終わりが未入力なら null
export function fishingSpan(t) {
  const s = toH(t.startTime), e = toH(t.endTime);
  if (s === null || e === null || s === e) return null;
  return [s, e < s ? e + 24 : e];
}

// 選んだ時合 → グラフの帯 [始め, 終わり]。まずめは日の出・日の入りの前後30分とみなす（作者の決定）
export function jiaiBands(t, sun = {}) {
  const rise = toH(sun.sunrise), set = toH(sun.sunset), start = toH(t.startTime);
  const span = fishingSpan(t);
  const base = {
    夕まずめ: set === null ? null : [set - 0.5, set + 0.5],
    朝まずめ: rise === null ? null : [rise - 0.5, rise + 0.5],
    日中: rise === null || set === null ? null : [rise, set],
    '〜20時': [start !== null && start < 20 ? start : 17, 20],
    '20〜22時': [20, 22], '22〜24時': [22, 24], '0〜3時': [0, 3],
  };
  const out = [];
  for (const name of t.jiai || []) {
    const b = base[name];
    if (!b) continue;
    // 夜釣りの「0〜3時」「朝まずめ」は翌日の分。釣りをした時間と重なる方を選び、はみ出した分は切る
    const next = [b[0] + 24, b[1] + 24];
    if (span) {
      const hit = [b, next].map(([a, z]) => [Math.max(a, span[0]), Math.min(z, span[1])]).find(([a, z]) => z > a);
      if (hit) { out.push(hit); continue; }
    }
    out.push(start !== null && start >= 12 && b[1] <= start ? next : b);
  }
  return out;
}

// カードの満潮・干潮の時刻と、計算した時刻の差（港ごとの補正。時間）。合わなければ null
export function tideOffset(tide, station, date) {
  const saved = [...(tide.highs || []).map((x) => ['high', x]), ...(tide.lows || []).map((x) => ['low', x])].find(([, x]) => toH(x.time) !== null);
  if (!saved) return 0;
  const h = toH(saved[1].time) + (saved[1].nextDay ? 24 : 0);
  const d = tideEvents(station, date, h - 4, h + 4).filter((e) => e.type === saved[0])
    .map((e) => h - e.h).sort((a, b) => Math.abs(a) - Math.abs(b))[0];
  if (d === undefined) return null;
  return Math.abs(d) < 0.02 ? 0 : d;
}

// → SVGと凡例のHTML。グラフにできない記録（手で直した潮・港が未入力）は ''（文字の欄のまま出す）
export function tideGraph(t, sun = {}) {
  const tide = t.sea?.tide, station = SIDE_STATION[t.sea?.side];
  if (!tide?.auto || !station || !/^\d{4}-\d{2}-\d{2}$/.test(t.date || '')) return '';
  const off = tideOffset(tide, station, t.date);
  if (off === null) return '';

  const span = fishingSpan(t), bands = jiaiBands(t, sun);
  const hit = t.kind === 'tachiuo' ? clockH(t, t.tachiuo?.firstHit) : null;
  const moves = (t.moves || []).filter((m) => m.river || m.point).map((m) => clockH(t, m.time)).filter((h) => h !== null);
  // ふだんは0〜24時。0時をまたいだ日だけ、終わりの時刻まで右に伸ばす
  const last = Math.max(24, span?.[1] || 0, hit || 0, ...moves, ...bands.map((b) => b[1]));
  const X1 = last > 24 ? Math.ceil(last + 0.5) : 24;

  const at = (h) => tideHeight(station, jstToMs(t.date, h - off));
  const pts = [];
  for (let i = 0; i <= X1 * 4; i++) pts.push([i / 4, at(i / 4)]);
  const ys = pts.map((p) => p[1]), min = Math.min(...ys), max = Math.max(...ys), range = max - min || 1;
  const W = 360, H = 110, L = 4, top = 16, bot = 96;
  const lo = min - range * 0.26, hi = max + range * 0.04; // 下は干潮の時刻を書く分をあける
  const n = (v) => v.toFixed(1);
  const x = (h) => L + (h / X1) * (W - L * 2);
  const y = (v) => bot - ((v - lo) / (hi - lo)) * (bot - top);
  const line = (list) => list.map((p) => `L${n(x(p[0]))},${n(y(p[1]))}`).join('');
  const area = ([a, z], cls) => `<path class="${cls}" d="M${n(x(a))},${bot}${line([[a, at(a)], ...pts.filter((p) => p[0] > a && p[0] < z), [z, at(z)]])}L${n(x(z))},${bot}Z"/>`;

  let g = '';
  const rise = toH(sun.sunrise), set = toH(sun.sunset);
  if (rise !== null && set !== null) {
    for (const [a, z] of [[0, rise], [set, Math.min(X1, rise + 24)]]) g += `<rect class="tg-night" x="${n(x(a))}" y="2" width="${n(x(z) - x(a))}" height="${bot - 2}"/>`;
  }
  if (span) g += area(span, 'tg-fish');
  g += bands.map((b) => area(b, 'tg-jiai')).join('');
  if (X1 > 24) g += `<line class="tg-day" x1="${n(x(24))}" x2="${n(x(24))}" y1="2" y2="${bot}"/>`;
  g += `<path class="tg-line" d="M${line(pts).slice(1)}"/><line class="tg-axis" x1="${L}" x2="${W - L}" y1="${bot}" y2="${bot}"/>`;
  for (const h of moves) g += `<line class="tg-move" x1="${n(x(h))}" x2="${n(x(h))}" y1="12" y2="${bot}"/><text class="tg-icon" x="${n(x(h))}" y="11" font-size="9">📍</text>`;
  if (hit !== null) {
    const hy = y(at(hit)); // 曲線の下に置く。低いところでは上に
    g += `<text class="tg-icon" x="${n(x(hit))}" y="${n(hy < 62 ? hy + 17 : hy - 6)}" font-size="13">🐟</text>`;
  }
  for (const e of tideEvents(station, t.date, -off, X1 - off)) {
    const h = e.h + off, high = e.type === 'high', cy = y(e.cm);
    g += `<circle class="tg-dot" cx="${n(x(h))}" cy="${n(cy)}" r="2.5"/><text class="tg-time" x="${n(Math.min(W - 28, Math.max(28, x(h))))}" y="${n(high ? cy - 5 : cy + 12)}">${h >= 24 ? '翌' : ''}${hm(h)}${high ? '満' : '干'}</text>`;
  }
  for (let h = 0; h <= X1; h += 6) g += `<text class="tg-hour" x="${n(x(h))}" y="${bot + 11}" text-anchor="${h === 0 ? 'start' : h > X1 - 1 ? 'end' : 'middle'}">${h >= 24 ? '翌' : ''}${h % 24}時</text>`;

  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="タイドグラフ（めやす）">${g}</svg>
    <div class="tg-legend">${span ? '<span><i class="tg-fish"></i>釣り</span>' : ''}${bands.length ? '<span><i class="tg-jiai"></i>時合</span>' : ''}${hit !== null ? '<span>🐟初アタリ</span>' : ''}${moves.length ? '<span>📍移動</span>' : ''}<span class="tg-note">潮はめやす</span></div>`;
}
