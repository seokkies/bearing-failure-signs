// 장치 화면의 겹침판(팻말·힌트·누름 영역)과 시간 줄. 3D 는 캔버스가 그리고, 여기는 같은 투영식으로 자리만 맞춘다.
import { BEARING_X, DEVICE_TARGET, project } from '../camera.js';
import { dayOf } from '../format.js';
import { STATE_WORD, T } from '../text.js';
import { C, SIGN, SIGN_OFFSET, STATE_STYLE } from '../tokens.js';
import { h, s } from './dom.js';

// 볼록 껍질(monotone chain). 누름 영역 = 받침·하우징·뚜껑 모서리를 투영한 점들의 껍질.
export function hull(pts) {
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (arr) => {
    const out = [];
    for (const q of arr) {
      while (out.length >= 2 && cross(out.at(-2), out.at(-1), q) <= 0) out.pop();
      out.push(q);
    }
    out.pop();
    return out;
  };
  return [...half(p), ...half(p.reverse())];
}

// 장치 화면(줌 1)에서 베어링 k 의 누름 영역. 치수는 world 의 받침·하우징·뚜껑 상자와 같다.
export function hitPolygon(k) {
  const xc = BEARING_X[k];
  const boxes = [[0.6, 0, 0.3, 1.0], [0.45, 0.3, 1.55, 0.66], [0.36, 1.55, 1.72, 0.42]];
  const pts = [];
  for (const [hx, y0, y1, hz] of boxes) {
    for (const x of [xc - hx, xc + hx]) for (const y of [y0, y1]) for (const z of [-hz, hz]) pts.push(project([x, y, z], DEVICE_TARGET));
  }
  return hull(pts);
}

export const signAt = (k, Tgt, z) => {
  const [x, y] = project([BEARING_X[k], 0, 0], Tgt, z);
  return [x + SIGN_OFFSET[0], y + SIGN_OFFSET[1]];
};

export function buildStage(onOpen) {
  const svg = s('svg', { class: 'stage', viewBox: '0 0 1440 900', role: 'group', 'aria-label': T.stageAlt });
  s('defs', {}, svg).innerHTML = '<filter id="sgshadow" x="-20%" y="-20%" width="140%" height="160%"><feDropShadow dx="0" dy="3" stdDeviation="4" flood-color="#1D2125" flood-opacity=".18"/></filter>';
  const hits = [];
  const signs = [];
  for (let k = 0; k < 4; k++) {
    const a = s('a', { class: 'hit', href: '#' }, svg);
    s('polygon', { points: hitPolygon(k).map((q) => q.map((v) => v.toFixed(1)).join(',')).join(' '), fill: '#000', 'fill-opacity': 0 }, a);
    const open = (e) => { e.preventDefault(); onOpen(k); };
    a.addEventListener('click', open);
    a.addEventListener('keydown', (e) => { if (e.key === ' ' || e.key === 'Enter') open(e); });
    hits.push(a);
  }
  for (let k = 0; k < 4; k++) {
    const g = s('g', { class: 'sign', 'aria-hidden': 'true' }, svg);
    const box = s('rect', { width: SIGN.w, height: SIGN.h, rx: 7, fill: '#FFFFFF', filter: 'url(#sgshadow)' }, g);
    s('rect', { class: 'ring', x: -6, y: -6, width: SIGN.w + 12, height: SIGN.h + 12, rx: 11, fill: 'none', stroke: C.ink, 'stroke-width': 2 }, g);
    s('text', { x: 14, y: 26, class: 't16 b', fill: C.ink }, g).textContent = T.sign(k + 1);
    const word = s('text', { x: 14, y: 52, class: 't16 b' }, g);
    const chip = s('g', {}, g);
    s('rect', { x: 56, y: 35, width: 44, height: 24, rx: 4, fill: C.ink }, chip);
    s('text', { x: 78, y: 52, class: 't16 b', fill: '#FFFFFF', 'text-anchor': 'middle' }, chip).textContent = T.failedChip;
    s('path', { d: 'M148,25.0 l7,8 l-7,8', fill: 'none', stroke: C.ink2, 'stroke-width': 2.2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, g);
    g.addEventListener('click', () => onOpen(k));
    hits[k].addEventListener('focus', () => g.classList.add('is-focus'));
    hits[k].addEventListener('blur', () => g.classList.remove('is-focus'));
    signs.push({ g, box, word, chip, key: '' });
  }
  const hint = s('g', { class: 'hint', 'aria-hidden': 'true' }, svg);
  s('text', { x: 0, y: -14, class: 't16 b', fill: C.ink }, hint).textContent = T.hint;
  s('path', { d: 'M0,0 L0,22 L5.5,17 L9.5,26 L13,24.5 L9,16 L16,16 Z', transform: 'translate(142,58)', fill: '#FFFFFF', stroke: C.ink, 'stroke-width': 1.6, 'stroke-linejoin': 'round' }, hint);

  return {
    el: svg,
    hits,
    signs,
    // 상태 넷(+ 고장 칩)을 팻말·누름 영역 이름에 쓴다. 바뀐 것만 고친다.
    setStates(set, sts) {
      sts.forEach((b, k) => {
        const key = `${set}|${b.state}|${b.failedChip}`;
        const sg = signs[k];
        if (sg.key === key) return;
        sg.key = key;
        const st = STATE_STYLE[b.state];
        sg.box.setAttribute('stroke', st.edge);
        sg.box.setAttribute('stroke-width', st.width);
        if (st.dash) sg.box.setAttribute('stroke-dasharray', st.dash);
        else sg.box.removeAttribute('stroke-dasharray');
        sg.word.textContent = STATE_WORD[b.state];
        sg.word.setAttribute('fill', st.text);
        sg.chip.style.display = b.failedChip ? '' : 'none';
        hits[k].setAttribute('aria-label', T.hitName(k + 1, STATE_WORD[b.state], b.failedChip));
        hits[k].setAttribute('href', `#${set.replace('set', 's')}-b${k + 1}`);
      });
    },
    // 팻말 자리(카메라를 따라감)와 불투명도. picked 는 누른 베어링(없으면 -1).
    place(Tgt, z, picked, uiAlpha, pickedAlpha, hintK) {
      signs.forEach((sg, k) => {
        const [x, y] = signAt(k, Tgt, z);
        sg.g.setAttribute('transform', `translate(${x.toFixed(1)},${y.toFixed(1)})`);
        sg.g.style.opacity = k === picked ? pickedAlpha : uiAlpha;
      });
      hint.style.display = hintK < 0 ? 'none' : '';
      if (hintK >= 0) {
        const [x, y] = signAt(hintK, Tgt, z);
        hint.setAttribute('transform', `translate(${x.toFixed(1)},${y.toFixed(1)})`);
        hint.style.opacity = uiAlpha;
      }
    },
  };
}

// 시간 줄. 채움 = t[i]/T, 틈은 점선. 재생 머리 글은 막대 아래에 둔다(양 끝 글과 겹치지 않게).
export function buildTrack() {
  const root = h('div', 'track');
  root.setAttribute('role', 'group');
  root.setAttribute('aria-label', T.track);
  const l0 = h('span', 't16 mute l0', T.day1);
  const l1 = h('span', 't16 b l1');
  const fill = h('div', 'fill');
  const gapBox = h('div');
  const head = h('div', 'head');
  const hl = h('span', 't16 hl');
  root.append(l0, l1, h('div', 'bar'), fill, gapBox, h('div', 'end'), head, hl);
  let gaps = [];
  let P = null;
  return {
    el: root,
    setSet(p) {
      P = p;
      l1.textContent = T.endDay(dayOf(p.T));
      gapBox.textContent = '';
      gaps = p.set.gaps.map((g) => {
        const a = p.t[g.after] / p.T;
        const b = p.t[g.after + 1] / p.T;
        const el = h('div', 'gap');
        el.style.left = `${a * 100}%`;
        el.style.width = `${(b - a) * 100}%`;
        const ink = h('i');
        el.append(ink);
        gapBox.append(el);
        return { a, b, ink };
      });
    },
    // head = 재생 머리의 시계 시간(h). 틈을 미끄러질 때는 기록 사이 값이다.
    set(headH, atEnd, label) {
      const f = Math.min(1, headH / P.T);
      fill.style.width = `${f * 100}%`;
      for (const g of gaps) g.ink.style.width = `${Math.min(1, Math.max(0, (f - g.a) / (g.b - g.a))) * 100}%`;
      head.style.display = atEnd ? 'none' : '';
      hl.style.display = atEnd ? 'none' : '';
      if (atEnd) return;
      head.style.left = `${f * 100}%`;
      hl.textContent = label;
      hl.style.left = `${f * 100}%`;
      hl.style.transform = `translateX(${f < 0.12 ? 0 : f > 0.88 ? -100 : -50}%)`;
    },
  };
}
