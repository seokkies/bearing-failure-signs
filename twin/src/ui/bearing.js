// 베어링 화면: 위치(장치 단추·제목·작은 장치 그림) · 상태와 수치 · 곡선 · 판정(기록 끝에만)
import { before, dayOf, hours, mult, spanDays } from '../format.js';
import { bearingAt, refOf, verdictOf } from '../play.js';
import { README_URL, STATE_WORD, T, VERDICT_WORD } from '../text.js';
import { replayButton } from './controls.js';
import { curveSvg } from './curve.js';
import { h } from './dom.js';

const ARROW = '<svg width="16" height="14" viewBox="0 0 16 14" aria-hidden="true"><path d="M7 1 L1 7 L7 13 M1 7 H15" fill="none" stroke="#1D2125" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const SW = {
  risk: '<rect x="1.5" y="1.5" width="25" height="15" rx="4" fill="#F0442F" fill-opacity=".45" stroke="#C8321F" stroke-width="3"/>',
  warn: '<rect x="1.5" y="1.5" width="25" height="15" rx="4" fill="#F5A524" fill-opacity=".3" stroke="#B57A00" stroke-width="2.5" stroke-dasharray="6 4"/>',
  off: '<rect x="1" y="1" width="26" height="16" rx="4" fill="none" stroke="#C2C8CD" stroke-width="1.5"/>',
};
const swatch = (k) => `<svg viewBox="0 0 28 18" aria-hidden="true">${SW[k]}</svg>`;
const ICON = {
  split: '<path d="M13 2 A11 11 0 0 1 13 24 Z" fill="#1D2125"/>',
  yes: '<circle cx="13" cy="13" r="11" fill="#1D2125"/>',
  no: '',
};
const icon = (v) => `<svg width="26" height="26" viewBox="0 0 26 26" aria-hidden="true"><circle cx="13" cy="13" r="11" fill="#fff" stroke="#1D2125" stroke-width="2.2"/>${ICON[v]}</svg>`;

// "이름 <b>값</b>" 한 줄
const fact = (cls, label, bold) => {
  const el = h('span', cls);
  el.append(label ? `${label} ` : '', h('b', '', bold));
  return el;
};
const lead = (f) => (f ? (f.off ? T.offBefore(hours(f.h)) : T.leadBefore(hours(f.h))) : T.neverOn);

export function buildBearing({ onBack, onReplay, width }) {
  const root = h('div', 'wrap ko');
  const where = h('section', 'row where');
  const back = h('a', 'btn back');
  back.innerHTML = ARROW;
  back.append(T.back);
  back.addEventListener('click', (e) => { e.preventDefault(); onBack(); });
  const title = h('div', 'title');
  const h1 = h('h1', 't20 b');
  h1.tabIndex = -1;
  const sub = h('p', 't16 mute');
  title.append(h1, sub);
  const mini = h('div', 'mini');
  mini.setAttribute('role', 'img');
  where.append(back, title, mini);

  const rules = [128, 248, 732].map((y) => {
    const r = h('div', 'rule');
    r.style.top = `${y / 16}rem`;
    return r;
  });

  const state = h('section', 'row state');
  state.setAttribute('aria-label', T.state);
  const badge = h('div', 'badge');
  const word = h('span', 't32 word');
  badge.append(h('span', 't16 mute', T.state), word);
  const nums = h('div', 'nums');
  state.append(badge, nums);

  const curve = h('section', 'row curve');
  const hd = h('div', 'hd');
  const replay = replayButton(onReplay);
  hd.append(h('h2', 't16 mute m', T.curveTitle), replay.el);
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  for (const [k, v] of [['width', 1312], ['height', 390], ['viewBox', '0 0 1312 390'], ['role', 'img']]) svg.setAttribute(k, v);
  curve.append(hd, svg);
  curve.setAttribute('aria-label', T.curveTitle);

  const judge = h('section', 'row judge');
  judge.setAttribute('aria-label', T.judge);

  root.append(where, rules[0], state, rules[1], curve, rules[2], judge);

  let P = null;
  let B = null;
  let R = null;
  let n = 0;
  let lastKey = '';
  let verdict = null;

  function fillJudge() {
    judge.textContent = '';
    const v = verdictOf(P, B);
    const lead1 = h('div', 'lead');
    const w = h('span', 'w');
    const right = h('div');
    const facts = h('div', 'facts t20');
    if (v.failed) {
      const a = h('a', 't32', VERDICT_WORD[v.verdict]);
      a.href = `${README_URL}#결론`;
      w.innerHTML = icon(v.verdict);
      w.append(a);
      facts.append(fact('', T.feel, lead(v.feel)), fact('', T.sensor, lead(v.sensor)));
      const r = v.reason;
      const reason = { all: T.reasonAll, off: T.reasonOff, clipped: T.reasonClipped, late: T.reasonLate, sensors: T.reasonSensors }[r.kind] ?? T.reasonSome(r.n);
      right.append(facts, h('p', 't16 mt8', reason));
      if (v.other) right.append(h('p', 't16', T.otherSensor(hours(v.other.h), v.other.clipped)));
      right.append(h('p', 't16 mute mt4', T.predict));
      verdict = VERDICT_WORD[v.verdict];
    } else {
      w.append(h('span', 't32', T.noFeel));
      const sensor = h('span');
      sensor.append(`${T.sensor} `, v.sensor ? h('b', '', lead(v.sensor)) : T.neverOn);
      facts.append(sensor, h('span', '', T.notFailed));
      right.append(facts, h('p', 't16 mute mt8', T.predict));
      verdict = T.noFeel;
    }
    lead1.append(h('span', 't16 mute', T.judge), w);
    judge.append(lead1, right);
  }

  return {
    el: root,
    h1,
    back,
    replay,
    // 세트 키(set1 …)와 베어링 순번 k(0~3)
    show(p, k) {
      P = p;
      B = p.set.bearings[k];
      R = refOf(p.set, B);
      n = k + 1;
      const s = p.set.label.replace(/\D/g, '');
      h1.textContent = T.bearingH1(s, n);
      back.href = `#s${s}`;
      mini.setAttribute('aria-label', T.miniAlt(n));
      svg.setAttribute('aria-label', T.curveAlt(n, B.failed ? T.healthyName : T.failedName));
      lastKey = '';
      fillJudge();
    },
    verdictWord: () => verdict,
    update(i, done) {
      const key = `${i}|${done}`;
      if (key === lastKey) return;
      lastKey = key;
      const st = bearingAt(P, B, i);
      const rf = bearingAt(P, R, i);
      const when = done ? T.failedWord : before(P.T, P.t[i]);
      sub.textContent = T.bearingSub(dayOf(P.t[i]), when, spanDays(P.T));
      word.className = `t32 word ${st.state}`;
      word.textContent = STATE_WORD[st.state];
      nums.textContent = '';
      const feel = h('span', 't20 k');
      feel.innerHTML = swatch(st.feelH === null ? 'off' : 'risk');
      feel.append(`${T.feel} `, h('b', '', st.feelH === null ? T.off : T.onFor(hours(st.feelH))));
      const sensor = h('span', 't20 k');
      sensor.innerHTML = swatch(st.sensorH === null ? 'off' : 'warn');
      sensor.append(`${T.sensor} `, h('b', '', st.sensorH === null ? T.off : T.onFor(hours(st.sensorH))));
      nums.append(
        fact('t20', '', T.multOf(mult(st.ratio), st.clipped)),
        feel,
        h('span', 't20 mute', T.cmpOf(B.failed ? T.healthyName : T.failedName, mult(rf.ratio), rf.clipped)),
        sensor,
      );
      svg.innerHTML = curveSvg(P, B, n, R, i, width);
      judge.style.visibility = done ? '' : 'hidden';
    },
  };
}
