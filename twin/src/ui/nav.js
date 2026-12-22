// 장치 화면 머리(질문·답·출처)와 세트 단추 셋
import { spanDays } from '../format.js';
import { README_URL, T } from '../text.js';
import { h } from './dom.js';

// 세트 단추 둘째 칸 글. T0 은 세트의 시계 시간 길이(h).
export function setNote(set, T0) {
  const fails = set.bearings.filter((b) => b.failed).map((b, j) => {
    const v = new Set(set.judge.filter((r) => r.bearing === b.id).map((r) => r.verdict));
    const split = v.size > 1 || v.has('split');
    return T.noteBearing(b.order, j === 0, split);
  });
  return [T.noteDays(spanDays(T0)), ...fails].join(' · ');
}

export function buildHeader() {
  const root = h('header', 'ko');
  const a1 = h('h1', 't32');
  a1.append(T.answer[0], h('br'), T.answer[1]);
  const src = h('p', 't16 mute src');
  const span = h('span');
  const link = h('a', '', T.readme);
  link.href = README_URL;
  src.append(span, link);
  root.append(h('p', 't20 q', T.question), a1, src);
  return { el: root, setDays: (days) => { span.textContent = T.source(days); } };
}

// 세트 단추는 주소만 바꾼다(replaceState). onPick(key) 는 main 이 받는다. notes 는 keys 와 같은 순서.
export function buildSets(keys, notes, onPick) {
  const nav = h('nav', 'sets');
  nav.setAttribute('aria-label', T.sets);
  const btns = keys.map((key, j) => {
    const n = key.slice(3);
    const a = h('a', 'setbtn');
    a.href = `#s${n}`;
    a.append(h('span', 't16 b', T.setName(n)), h('span', 't16', notes[j]));
    a.addEventListener('click', (e) => { e.preventDefault(); onPick(key); });
    nav.append(a);
    return a;
  });
  return {
    el: nav,
    btns,
    setCurrent(key) {
      btns.forEach((a, k) => (keys[k] === key ? a.setAttribute('aria-current', 'true') : a.removeAttribute('aria-current')));
    },
  };
}
