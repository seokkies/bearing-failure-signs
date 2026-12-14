// 시간축 두 칸. 그림은 SVG(보드 px 좌표의 viewBox), 글자는 HTML 겹침이라 글꼴이 패널과 같게 그려진다.
import { addSec, dateText, hours, maxText, opDiffers } from '../format.js';
import { idxAt, ZOOM_OP_H } from '../play.js';
import { T } from '../text.js';
import { AREA, C, place, rem, TL } from '../tokens.js';
import { h, s } from './dom.js';

const W = AREA.axis[2];
const LO = Math.log(0.7);
const SPAN = Math.log(8) - LO;
const ROWS_H = TL.rowH * 4;
const FULL1 = TL.fullX + TL.fullW;
const ZOOM1 = TL.zoomX + TL.zoomW;
const NOMINAL_S = 600;

export function buildTimeline(board, { onSeek, onDragEnd }) {
  const root = place(h('div', 'axis'), AREA.axis);
  root.setAttribute('aria-label', '시간축');
  board.append(root);
  const svg = s('svg', { viewBox: `0 0 ${W} ${AREA.axis[3]}`, class: 'tl' });
  root.append(svg);
  const defs = s('defs', {}, svg);
  const pat = s('pattern', { id: 'hatch', width: 6, height: 6, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' }, defs);
  s('rect', { width: 6, height: 6, fill: C.panel }, pat);
  s('line', { x1: 0, y1: 0, x2: 0, y2: 6, stroke: C.hatch, 'stroke-width': 1.5 }, pat);
  for (const [id, x, w] of [['clipFull', TL.fullX, TL.fullW], ['clipZoom', TL.zoomX, TL.zoomW]]) {
    s('rect', { x, y: 0, width: w, height: ROWS_H }, s('clipPath', { id }, defs));
  }
  const gStatic = s('g', {}, svg);
  const gBars = s('g', {}, svg);
  const gPins = s('g', {}, svg);
  const gHead = s('g', {}, svg);
  const labels = h('div', 'tl-labels');
  const pinLabels = h('div', 'tl-labels');
  const tip = h('div', 'tip');
  tip.hidden = true;
  const gapNote = h('div', 'tip gapnote');
  gapNote.hidden = true;
  const handle = h('div', 'handle');
  handle.append(h('span', 'diamond'));
  Object.assign(handle, { tabIndex: 0 });
  handle.setAttribute('role', 'slider');
  handle.setAttribute('aria-label', T.slider);
  root.append(labels, pinLabels, gapNote, tip, handle);

  let p = null;
  let rowOf = {};
  let laneOf = {};
  const fx = (op) => TL.fullX + (op / p.opEnd) * TL.fullW;
  const zx = (op) => TL.zoomX + ((op - p.zoomStart) / p.zoomS) * TL.zoomW;
  const yv = (k, q) => {
    const v = Math.min(8, Math.max(0.7, q / 100));
    return k * TL.rowH + TL.plotH - ((Math.log(v) - LO) / SPAN) * TL.plotH;
  };
  const fileEnd = (i) => (i < p.n - 1 ? p.op[i + 1] : p.op[i] + NOMINAL_S);
  const label = (parent, cls, text, x, y, align = 'left') => {
    const el = h('div', `tl-label ${cls}`, text);
    el.style.top = rem(y);
    if (align === 'right') el.style.right = rem(W - x);
    else if (align === 'center') { el.style.left = rem(x); el.style.transform = 'translateX(-50%)'; } else el.style.left = rem(x);
    parent.append(el);
    return el;
  };
  const showTip = (text, x, y) => {
    tip.textContent = text;
    tip.hidden = false;
    tip.style.left = rem(Math.max(0, Math.min(W - 420, x - 40)));
    tip.style.bottom = rem(AREA.axis[3] - y + 6);
  };
  const hideTip = () => { tip.hidden = true; };
  const tipOn = (el, text, x, y) => {
    el.addEventListener('mouseenter', () => showTip(text(), x, y));
    el.addEventListener('mouseleave', hideTip);
    el.addEventListener('focus', () => showTip(text(), x, y));
    el.addEventListener('blur', hideTip);
  };

  function setData(prep) {
    p = prep;
    gStatic.replaceChildren();
    labels.replaceChildren();
    hideTip();
    rowOf = {};
    laneOf = {};
    p.set.bearings.forEach((b, k) => b.ch.forEach((c, j) => { rowOf[c] = k; laneOf[c] = b.ch.length === 2 ? j : -1; }));
    const g = gStatic;
    const zs = fx(p.zoomStart);
    s('rect', { x: zs, y: 0, width: FULL1 - zs, height: ROWS_H, fill: C.board }, g);
    const i0 = Math.max(0, idxAt(p, p.zoomStart));

    p.set.bearings.forEach((b, k) => {
      const y0 = k * TL.rowH;
      for (const [x0, x1] of [[TL.fullX, FULL1], [TL.zoomX, ZOOM1]]) {
        for (const r of [1, 1.5, 2.5, 2]) {
          const y = yv(k, r * 100);
          s('line', { x1: x0, x2: x1, y1: y, y2: y, stroke: r === 2 ? C.axis : C.grid, 'stroke-width': 1 }, g);
        }
      }
      // 이름 열
      label(labels, 'tl-name', `B${b.order}`, 0, y0);
      label(labels, 'tl-two', T.twoLine, TL.nameW, yv(k, 200) - 12, 'right');
      label(labels, 'tl-lane', '2배 경보', TL.nameW, y0 + TL.laneY, 'right');
      label(labels, 'tl-lane', '통계 경보', TL.nameW, y0 + TL.laneY + TL.laneH, 'right');
      for (const c of b.ch) {
        const ch = p.set.ch[c];
        const dash = laneOf[c] === 1 ? { 'stroke-dasharray': '4 3' } : {};
        const path = (from, xf) => {
          let d = '';
          for (let i = from; i < p.n; i++) d += `${i === from ? 'M' : 'L'}${xf(p.op[i]).toFixed(1)} ${yv(k, ch.ratio[i]).toFixed(1)}`;
          return d;
        };
        const line = (d, clip) => s('path', { d, fill: 'none', stroke: C.series, 'stroke-width': 2, 'vector-effect': 'non-scaling-stroke', 'clip-path': `url(#${clip})`, class: 'series', 'data-ch': c, ...dash }, g);
        line(path(0, fx), 'clipFull');
        line(path(i0, zx), 'clipZoom');
        // 8 넘는 구간의 시작에 위 삼각형
        for (let i = 0; i < p.n; i++) {
          if (ch.ratio[i] > 800 && (i === 0 || ch.ratio[i - 1] <= 800)) {
            for (const [x, ok] of [[fx(p.op[i]), true], [zx(p.op[i]), p.op[i] >= p.zoomStart]]) {
              if (ok) s('path', { d: `M${x - 4} ${y0 + 8}L${x + 4} ${y0 + 8}L${x} ${y0}Z`, fill: C.text }, g);
            }
          }
        }
        if (ch.max > 800) {
          label(labels, 'tl-max boxed', T.maxLabel(b.ch.length === 2 ? `ch${c} ` : '', maxText(ch.max)), TL.fullX + 8, y0 + 8);
        }
        // 잘린 파일: 이웃하면 이어 붙인다
        for (const [xf, lo, hi] of [[fx, TL.fullX, FULL1], [zx, TL.zoomX, ZOOM1]]) {
          let run = null;
          const flush = () => {
            if (!run) return;
            const w = Math.max(3, run[1] - run[0]);
            s('rect', { x: Math.max(lo, Math.min(run[0], hi - w)), y: y0, width: w, height: 4, fill: C.text, class: 'clipband', 'data-row': k }, g);
            run = null;
          };
          for (const i of ch.clip) {
            const a = xf(p.op[i]);
            const z = xf(fileEnd(i));
            if (run && a <= run[1] + 0.5) run[1] = z; else { flush(); run = [a, z]; }
          }
          flush();
        }
      }
    });

    // 틈: 그림 높이에만, 축을 벌리지 않고 자리 가운데에 덧그린다
    for (const gp of p.set.gaps) {
      const mid = p.op[gp.after] + NOMINAL_S / 2;
      const text = () => T.gapTip(hours(gp.real_h));
      for (let k = 0; k < 4; k++) {
        const y0 = k * TL.rowH;
        const x = fx(mid);
        const el = gp.real_h >= 6
          ? s('rect', { x: x - 3, y: y0, width: 6, height: TL.plotH, fill: 'url(#hatch)', class: 'gap' }, g)
          : s('rect', { x: x - 3, y: y0, width: 6, height: TL.plotH, fill: 'transparent', class: 'gap' }, g);
        // 짧은 틈은 1px 선만 보이고, 마우스 받는 자리는 6px 로 둔다.
        if (gp.real_h < 6) s('line', { x1: x, x2: x, y1: y0, y2: y0 + TL.plotH, stroke: C.axis, 'stroke-width': 1, 'vector-effect': 'non-scaling-stroke', 'shape-rendering': 'crispEdges', 'pointer-events': 'none' }, g);
        tipOn(el, text, x, y0);
        if (mid >= p.zoomStart) {
          const zxv = zx(mid);
          tipOn(s('rect', { x: zxv - 6, y: y0, width: 12, height: TL.plotH, fill: 'url(#hatch)', class: 'gap' }, g), text, zxv, y0);
        }
      }
    }

    for (const m of p.set.marks) {
      const x = fx(p.op[m.i]);
      s('line', { x1: x, x2: x, y1: 0, y2: ROWS_H, stroke: C.text2, 'stroke-width': 1, 'stroke-dasharray': '4 4' }, g);
      label(labels, 'tl-mark boxed', T.mark(m.i + 1), x + 6, 0);
    }
    s('rect', { x: TL.zoomX, y: 0, width: TL.zoomW, height: ROWS_H, fill: 'none', stroke: C.axis, 'stroke-width': 1 }, g);
    for (const x of [FULL1, ZOOM1]) s('line', { x1: x - 1, x2: x - 1, y1: 0, y2: ROWS_H, stroke: C.text, 'stroke-width': 2 }, g);

    // 눈금 글자. 종료 글자와 20px 안에 드는 마지막 눈금은 뺀다.
    const step = p.key === 'set3' ? 200 : 50;
    const ends = label(labels, 'tl-tick', T.end, FULL1, TL.tickY, 'right');
    const endW = ends.getBoundingClientRect().width / (root.getBoundingClientRect().width / W);
    for (let hh = 0; hh * 3600 < p.opEnd; hh += step) {
      const x = fx(hh * 3600);
      if (hh === 0) { label(labels, 'tl-tick', T.ticks0, TL.fullX, TL.tickY); continue; }
      const el = label(labels, 'tl-tick', String(hh), x, TL.tickY, 'center');
      const half = el.getBoundingClientRect().width / (root.getBoundingClientRect().width / W) / 2;
      if (x + half > FULL1 - endW - 20) el.remove();
    }
    // 채널 둘인 세트: 선 모양 열쇠를 이름 열 눈금 줄에 한 번만 둔다(레인 이름 옆에 두면 경보 이름처럼 읽힌다).
    if (p.set.bearings.some((b) => b.ch.length === 2)) {
      let x = 0;
      [T.keyOdd, T.keyEven].forEach((text, j) => {
        s('line', { x1: x, x2: x + 12, y1: TL.tickY + 12, y2: TL.tickY + 12, stroke: C.series, 'stroke-width': 2, ...(j ? { 'stroke-dasharray': '4 3' } : {}) }, g);
        const el = label(labels, 'tl-key', text, x + 16, TL.tickY);
        x += 16 + el.getBoundingClientRect().width / (root.getBoundingClientRect().width / W) + 8;
      });
    }
    const zh = ZOOM_OP_H[p.key];
    label(labels, 'tl-tick', T.zoomLabel(zh), TL.zoomX, TL.tickY);
    label(labels, 'tl-tick', String(zh / 2), TL.zoomX + TL.zoomW / 2, TL.tickY, 'center');
    label(labels, 'tl-tick', T.end, ZOOM1, TL.tickY, 'right');
    handle.setAttribute('aria-valuemin', '0');
    handle.setAttribute('aria-valuemax', String(p.n - 1));
  }

  // 막대: 레인 가운데 높이 8, 세트 1 은 높이 6 둘(위 홀수·아래 짝수). 최소 폭 3, 이웃 막대와 1px 은 남긴다.
  function drawBars(bars) {
    gBars.replaceChildren();
    const groups = new Map();
    for (const bar of bars) {
      const k = rowOf[bar.ch];
      const lane = k * TL.rowH + TL.laneY + (bar.kind === 's5' ? TL.laneH : 0);
      const j = laneOf[bar.ch];
      const [y, hh] = j < 0 ? [lane + 4, 8] : [lane + 1 + j * 8, 6];
      const spans = [['full', fx(bar.from), fx(bar.to)]];
      if (bar.to >= p.zoomStart) spans.push(['zoom', zx(Math.max(bar.from, p.zoomStart)), zx(bar.to)]);
      for (const [panel, x0, x1] of spans) {
        const key = `${panel}|${bar.ch}|${bar.kind}`;
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push({ bar, panel, x0, x1: Math.max(x1, x0 + 3), y, hh });
      }
    }
    for (const list of groups.values()) {
      list.sort((a, b) => a.x0 - b.x0);
      for (let q = 0; q + 1 < list.length; q++) {
        if (list[q + 1].x0 - list[q].x1 < 1) list[q].x1 = Math.max(list[q].x0 + 1, list[q + 1].x0 - 1);
      }
      for (const r of list) {
        const lim = r.panel === 'full' ? FULL1 : ZOOM1;
        const x0 = Math.min(r.x0, lim - 3);
        const el = s('rect', { x: x0, y: r.y, width: Math.min(r.x1, lim) - x0, height: r.hh, fill: C.alarm, stroke: C.edge, 'stroke-width': 1, class: 'bar', 'data-ch': r.bar.ch, 'data-kind': r.bar.kind, 'data-panel': r.panel, 'data-row': rowOf[r.bar.ch] }, gBars);
        const b = r.bar;
        const text = () => T.barTip(b.ch, b.kind, dateText(addSec(p.set.t0, p.real[b.s])),
          b.closed ? dateText(addSec(p.set.t0, p.real[b.e])) : b.held ? null : undefined);
        if (r.panel === 'full') { el.setAttribute('tabindex', '0'); el.setAttribute('aria-label', text()); } else el.setAttribute('aria-hidden', 'true');
        tipOn(el, text, x0, r.y);
      }
    }
  }

  // 핀: 고장 채널의 끝까지 유지된 2배 경보(잘린 파일에서 시작한 것은 빼고)와 건강한 채널의 유지 통계 경보.
  function drawPins(show) {
    gPins.replaceChildren();
    pinLabels.replaceChildren();
    if (!show) return;
    const pins = [];
    for (const b of p.set.bearings) {
      if (!b.failed) continue;
      for (const c of b.ch) {
        const hr = p.set.ch[c].held.r2;
        if (hr && !hr.clipped) pins.push([c, hr]);
      }
    }
    const hs = p.set.healthy_s5;
    if (hs) pins.push([hs.ch, p.set.ch[hs.ch].held.s5]);
    for (const [c, held] of pins) {
      const k = rowOf[c];
      const x = zx(p.op[held.i]);
      s('line', { x1: x, x2: x, y1: k * TL.rowH, y2: (k + 1) * TL.rowH, stroke: C.text, 'stroke-width': 1, class: 'pin' }, gPins);
      label(pinLabels, 'tl-pin boxed', T.pin(hours(held.h), opDiffers(held.h, held.op_h) ? hours(held.op_h) : null), x - 6, k * TL.rowH, 'right');
    }
  }

  function update(st, bars, ended, gapActive) {
    drawBars(bars);
    drawPins(ended);
    gHead.replaceChildren();
    const t = st.t;
    const inZoom = t >= p.zoomStart;
    const xs = [fx(t)];
    if (inZoom) xs.push(zx(t));
    for (const x of xs) s('line', { x1: x, x2: x, y1: 0, y2: ROWS_H, stroke: C.text, 'stroke-width': 2 }, gHead);
    const hx = inZoom ? zx(t) : fx(t);
    handle.style.left = rem(hx - 22);
    handle.style.top = rem(ROWS_H - 22);
    if (gapActive) {
      const mid = p.op[gapActive.after] + NOMINAL_S / 2;
      gapNote.textContent = T.gapTip(hours(gapActive.real_h));
      gapNote.hidden = false;
      gapNote.style.left = rem(Math.min(FULL1 - 200, fx(mid) + 6));
      gapNote.style.top = rem(0);
    } else gapNote.hidden = true;
  }

  // 끌기: 두 칸 그림 어디서나. 칸마다 자기 축척으로 읽는다.
  let drag = null;
  const toT = (e) => {
    const r = root.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * W;
    const y = ((e.clientY - r.top) / r.width) * W;
    if (y < 0 || y > ROWS_H + 22) return null;
    if (x >= TL.zoomX && x <= ZOOM1) return p.zoomStart + ((x - TL.zoomX) / TL.zoomW) * p.zoomS;
    if (x >= TL.fullX - 4 && x <= FULL1) return Math.max(0, ((x - TL.fullX) / TL.fullW) * p.opEnd);
    return null;
  };
  root.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    const t = toT(e);
    if (t === null) return;
    drag = { id: e.pointerId };
    root.setPointerCapture(e.pointerId);
    onSeek(t, true);
    e.preventDefault();
  });
  root.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const t = toT(e);
    if (t !== null) onSeek(t, true);
  });
  const end = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    drag = null;
    onDragEnd();
  };
  root.addEventListener('pointerup', end);
  root.addEventListener('pointercancel', end);
  function cancelDrag() {
    if (drag && root.hasPointerCapture(drag.id)) root.releasePointerCapture(drag.id);
    drag = null;
    hideTip();
  }

  return { setData, update, cancelDrag, handle, root };
}
