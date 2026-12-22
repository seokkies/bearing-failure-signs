// 베어링 화면의 곡선(1312×390). 기록 i 까지를 SVG 문자열로 만든다. DOM 이 없어 node 에서도 돈다.
import { bandsAt } from '../play.js';
import { dayOf } from '../format.js';
import { T as TX } from '../text.js';
import { C, CURVE as K } from '../tokens.js';

const f1 = (v) => v.toFixed(1);
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
// 글꼴을 못 잴 때의 폭 어림(t16 굵게: 한글 16px, 그 밖 9px)
export const roughWidth = (s) => [...s].reduce((w, c) => w + (c.charCodeAt(0) > 0x2e80 ? 16 : 9), 0);

const Y = (r) => K.bottom - K.perX * Math.min(r, K.maxR);
const rect = (x, w, fill, op) => `<rect x="${f1(x)}" y="${K.top}" width="${f1(Math.max(0, w))}" height="${K.bottom - K.top}" fill="${fill}"${op ? ` fill-opacity="${op}"` : ''}/>`;
const vline = (x, stroke, w, dash) => `<line x1="${f1(x)}" y1="${K.top}" x2="${f1(x)}" y2="${K.bottom}" stroke="${stroke}" stroke-width="${w}"${dash ? ` stroke-dasharray="${dash}"` : ''}/>`;
const text = (x, y, s, { cls = 't16', fill = C.ink2, anchor } = {}) =>
  `<text x="${f1(x)}" y="${f1(y)}" class="${cls}" fill="${fill}"${anchor ? ` text-anchor="${anchor}"` : ''}>${esc(s)}</text>`;

// 선 조각들. 틈 다음에서 끊는다. thin 이면 화면 px 열마다 첫·최소·최대·끝만 남긴다.
function lines(r, k0, k1, fx, gapAfter, thin) {
  const out = [];
  let cur = [];
  let col = null;
  let bucket = [];
  const flush = () => {
    if (!bucket.length) return;
    let lo = bucket[0];
    let hi = bucket[0];
    for (const k of bucket) {
      if (r[k] < r[lo]) lo = k;
      if (r[k] > r[hi]) hi = k;
    }
    for (const k of [...new Set([bucket[0], lo, hi, bucket.at(-1)])].sort((a, b) => a - b)) cur.push([fx(k), Y(r[k] / 100)]);
    bucket = [];
  };
  for (let k = k0; k <= k1; k++) {
    if (thin) {
      const c = Math.floor(fx(k));
      if (c !== col) { flush(); col = c; }
      bucket.push(k);
    } else cur.push([fx(k), Y(r[k] / 100)]);
    if (gapAfter.has(k) && k < k1) {
      flush();
      if (cur.length) out.push(cur);
      cur = [];
      col = null;
    }
  }
  flush();
  if (cur.length) out.push(cur);
  return out;
}
const pathOf = (segs) => segs.map((pts) => (pts.length === 1 ? [pts[0], [pts[0][0] + 0.5, pts[0][1]]] : pts)
  .map((q, j) => `${j ? 'L' : 'M'}${f1(q[0])},${f1(q[1])}`).join('')).join('');

// 5.5배를 넘기 시작한 곳(▲). 색은 곡선 색, merge 안의 것은 하나로 합친다. 그림 오른쪽 끝을 넘지 않게 민다.
function peaks(r, k0, k1, fx, merge, fill, xMax = K.w - 5) {
  const xs = [];
  for (let k = k0; k <= k1; k++) {
    if (r[k] / 100 > K.maxR && (k === k0 || r[k - 1] / 100 <= K.maxR)) {
      const x = Math.min(fx(k), xMax);
      if (!xs.length || x - xs.at(-1) >= merge) xs.push(x);
    }
  }
  return xs.map((x) => `<path d="M${f1(x - 5)},${K.top} L${f1(x)},${K.top - 9} L${f1(x + 5)},${K.top} Z" fill="${fill}"/>`).join('');
}

// p: prepare 결과, bearing/ref: bearings 항목, n: 화면의 베어링 번호, i: 그릴 마지막 기록. width: 글 폭 재는 함수.
export function curveSvg(p, bearing, n, ref, i, width = roughWidth) {
  const { t, T } = p;
  const Z0 = T - K.zoomH;
  const X = (h) => K.x0 + (h / T) * (K.x1 - K.x0);
  const XZ = (h) => K.zx0 + ((h - Z0) / K.zoomH) * (K.zx1 - K.zx0);
  const ch = p.set.ch[bearing.show];
  const rc = p.set.ch[ref.show];
  const gapAfter = new Set(p.set.gaps.map((g) => g.after));
  const kz = p.kCut; // 확대 칸의 첫 기록(t ≥ T−12)
  const o = [];

  o.push(rect(K.x0, K.x1 - K.x0, '#FFFFFF'), rect(K.zx0, K.zx1 - K.zx0, '#FFFFFF'));

  // 틈: 지나간 것만 칠한다. 칸마다 가장 넓은 틈에만 "기록 없음"(80px 이상).
  const noRec = (spans) => {
    const w = spans.reduce((m, s) => (s && s[1] - s[0] > (m ? m[1] - m[0] : 0) ? s : m), null);
    if (w && w[1] - w[0] >= 80) o.push(text((w[0] + w[1]) / 2, K.top + 24, TX.noRecord, { anchor: 'middle' }));
  };
  const mainGaps = [];
  const zoomGaps = [];
  for (const g of p.set.gaps) {
    if (i < g.after + 1) continue;
    const a = t[g.after];
    const b = t[g.after + 1];
    o.push(rect(X(a), X(b) - X(a), C.deviceBg));
    mainGaps.push([X(a), X(b)]);
    if (b > Z0) {
      const za = XZ(Math.max(a, Z0));
      o.push(rect(za, XZ(b) - za, C.deviceBg));
      zoomGaps.push([za, XZ(b)]);
    }
  }
  noRec(mainGaps);
  noRec(zoomGaps);

  // 센서 경보 띠: 구간마다. 라벨은 본그림에서 가장 넓은 띠 하나, ◇ 는 지금 켜진 구간의 시작에만.
  const sb = bandsAt(ch.ep.acc5, i, p);
  let widest = null;
  for (const bd of sb) {
    const x = X(bd.from);
    o.push(rect(x, X(bd.to) - x, C.warnGlow, '.14'), vline(x, C.warnEdge, 2, '6 4'));
    if (!widest || bd.to - bd.from > widest.to - widest.from) widest = bd;
    if (bd.to > Z0) {
      const za = XZ(Math.max(bd.from, Z0));
      o.push(rect(za, XZ(bd.to) - za, C.warnGlow, '.14'));
    }
  }
  const labels = [];
  let sensorBox = null;
  if (widest) {
    const x = X(widest.from);
    const w = width(TX.sensor);
    const fits = x + 10 + w <= K.x1 - 4;
    sensorBox = fits ? [x + 10, x + 10 + w] : [x - 10 - w, x - 10];
    labels.push(text(fits ? x + 10 : x - 10, K.top + 24, TX.sensor, { cls: 't16 b', fill: C.warnText, anchor: fits ? null : 'end' }));
  }

  // 체감 경보 띠. 라벨은 확대 칸에 띠가 있으면 거기, 없으면 본그림 첫 띠 오른쪽.
  const rb = bandsAt(ch.ep.r2, i, p);
  let zoomLabelX = null;
  for (const bd of rb) {
    const x = X(bd.from);
    o.push(rect(x, X(bd.to) - x, C.riskGlow, '.35'));
    if (bd.to > Z0) {
      const za = XZ(Math.max(bd.from, Z0));
      o.push(rect(za, XZ(bd.to) - za, C.riskGlow, '.22'));
      if (bd.from >= Z0) o.push(vline(za, C.riskEdge, 2.5));
      zoomLabelX ??= za;
    }
  }
  if (zoomLabelX !== null) {
    const w = width(TX.feel);
    const inside = zoomLabelX - 10 - w < K.zx0;
    labels.push(text(inside ? zoomLabelX + 10 : zoomLabelX - 10, K.top + 24, TX.feel, { cls: 't16 b', fill: C.riskText, anchor: inside ? null : 'end' }));
  } else if (rb.length) {
    // 센서 경보 라벨과 가로로 겹치면 한 줄 아래에 단다(세트 1 베어링 4).
    const fx = X(rb[0].to) + 8;
    const clash = sensorBox && fx < sensorBox[1] + 6 && sensorBox[0] < fx + width(TX.feel) + 6;
    labels.push(text(fx, K.top + (clash ? 46 : 24), TX.feel, { cls: 't16 b', fill: C.riskText }));
  }

  // 기준선
  for (const [r, col, dash, lab] of [[1, C.line, '', TX.normal], [2, C.ink2, '7 6', TX.twice]]) {
    const y = f1(Y(r));
    const d = dash ? ` stroke-dasharray="${dash}"` : '';
    o.push(`<line x1="${K.x0}" y1="${y}" x2="${K.x1}" y2="${y}" stroke="${col}" stroke-width="1.5"${d}/>`);
    o.push(`<line x1="${K.zx0}" y1="${y}" x2="${K.zx1}" y2="${y}" stroke="${col}" stroke-width="1.5"${d}/>`);
    o.push(text(K.x0 - 12, Y(r) + 5, lab, { anchor: 'end' }));
  }

  // 곡선: 회색(비교) 먼저, 검은(이 베어링) 위에
  const fx = (k) => X(t[k]);
  const fz = (k) => XZ(t[k]);
  const mainRef = lines(rc.ratio, 0, i, fx, gapAfter, true);
  const mainMe = lines(ch.ratio, 0, i, fx, gapAfter, true);
  const path = (segs, stroke, w) => `<path d="${pathOf(segs)}" fill="none" stroke="${stroke}" stroke-width="${w}" stroke-linejoin="round"/>`;
  o.push(path(mainRef, '#A3A9AE', 1.5), path(mainMe, C.ink, 2));
  if (i >= kz) {
    o.push(path(lines(rc.ratio, kz, i, fz, gapAfter, false), '#A3A9AE', 1.8), path(lines(ch.ratio, kz, i, fz, gapAfter, false), C.ink, 2.5));
  }
  o.push(peaks(rc.ratio, 0, i, fx, 10, '#A3A9AE', K.x1 - 5), peaks(ch.ratio, 0, i, fx, 10, C.ink, K.x1 - 5));
  if (i >= kz) o.push(peaks(rc.ratio, kz, i, fz, 0, '#A3A9AE'), peaks(ch.ratio, kz, i, fz, 0, C.ink));

  const on = sb.find((bd) => bd.on);
  if (on) {
    const k = Math.max(on.seg[0], p.b);
    const dx = X(t[k]);
    const dy = Y(ch.ratio[k] / 100);
    o.push(`<path d="M${f1(dx)},${f1(dy - 9)} l9,9 l-9,9 l-9,-9 Z" fill="#FFFFFF" stroke="${C.warnEdge}" stroke-width="2.5"/>`);
  }

  // 곡선 이름: "베어링 N" 은 왼쪽 위, 비교 곡선 이름은 아래. 곡선과 겹치면 비교 이름을 곡선 위로 올린다.
  const minY = (segs, xa, xb) => {
    let m = Infinity;
    for (const pts of segs) for (const [x, y] of pts) if (x >= xa && x <= xb && y < m) m = y;
    return m;
  };
  const meName = TX.sign(n);
  const meX = K.x0 + 16;
  const meTop = minY(mainMe, meX, meX + width(meName));
  const meY = Math.max(K.top + 46, (meTop === Infinity ? Y(1) : meTop) - 16);
  labels.push(text(meX, meY, meName, { cls: 't16 b', fill: C.ink }));
  const refName = bearing.failed ? TX.healthyName : TX.failedName;
  const gX = K.x0 + 250;
  let gY = Y(0.3);
  const gw = width(refName);
  const near = Math.min(minY(mainRef, gX, gX + gw), minY(mainMe, gX, gX + gw));
  if (near < gY + 6) gY = Math.max(K.top + 46, near - 8);
  labels.push(text(gX, gY, refName));

  // 고장 세로선, 눈금, 확대 표시
  for (const x of [K.x1, K.zx1]) o.push(`<line x1="${x}" y1="${K.top - 6}" x2="${x}" y2="${K.bottom + 6}" stroke="${C.ink}" stroke-width="3"/>`);
  const N = dayOf(T);
  const mid = Math.floor(N / 2);
  o.push(
    text(K.x0, K.tickY, TX.day1),
    text(X(24 * mid), K.tickY, TX.tickDay(mid + 1), { anchor: 'middle' }),
    text(K.x1, K.tickY, TX.tickEnd(N), { cls: 't16 b', fill: C.ink, anchor: 'end' }),
    text(K.zx0, K.tickY, TX.tick12),
    text(K.zx1 - 2, K.tickY, TX.tickFail, { cls: 't16 b', fill: C.ink, anchor: 'end' }),
  );
  const xb = X(Z0);
  o.push(
    `<rect x="${f1(xb)}" y="${K.top - 10}" width="${f1(K.x1 + 6 - xb)}" height="${K.bottom - K.top + 20}" fill="none" stroke="${C.ink2}" stroke-width="1.5" rx="3"/>`,
    `<path d="M${K.x1 + 6},${K.top - 10} L${K.zx0},${K.top}" stroke="#9DA4AA" stroke-width="1.2" fill="none"/>`,
    `<path d="M${K.x1 + 6},${K.bottom + 10} L${K.zx0},${K.bottom}" stroke="#9DA4AA" stroke-width="1.2" fill="none"/>`,
    text(K.zx0, K.top - 14, TX.last12, { cls: 't16 b', fill: C.ink }),
  );
  return o.join('') + labels.join('');
}
