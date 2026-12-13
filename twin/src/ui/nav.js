// 머리줄: 제목, 기록 기간, 세트 전환(radiogroup).
import { addSec } from '../format.js';
import { SET_KEYS } from '../play.js';
import { T } from '../text.js';
import { AREA, place } from '../tokens.js';
import { h } from './dom.js';

export function buildNav(board, data, prep, onPick) {
  const root = place(h('header', 'head'), AREA.head);
  const title = h('h1', 'title');
  const period = h('div', 'period');
  const group = h('div', 'sets');
  group.setAttribute('role', 'radiogroup');
  group.setAttribute('aria-label', T.setGroup);
  const btns = SET_KEYS.map((key) => {
    const set = data.sets[key];
    const b = h('button', 'setbtn');
    b.type = 'button';
    b.setAttribute('role', 'radio');
    b.append(h('span', 'b1', T.setButton(set.label)), h('span', 'b2', T.setHours(Math.round(prep(key).opEnd / 3600))));
    b.addEventListener('click', () => onPick(key));
    group.append(b);
    return b;
  });
  // radiogroup 안에서는 화살표로 옮긴다(Tab 은 고른 버튼 하나만 거친다).
  group.addEventListener('keydown', (e) => {
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
    e.preventDefault();
    e.stopPropagation();
    const k = btns.indexOf(document.activeElement);
    const nk = (k + (e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? 2 : 1)) % 3;
    btns[nk].focus();
    onPick(SET_KEYS[nk]);
  });
  root.append(title, period, group);
  board.append(root);

  return {
    set(key) {
      const p = prep(key);
      const set = data.sets[key];
      title.textContent = T.title(set.label, set.bearings.length, (p.opEnd / 3600).toFixed(1));
      period.textContent = `${set.t0.slice(0, 10)} ~ ${addSec(set.t0, p.real[p.n - 1]).slice(0, 10)}`;
      btns.forEach((b, k) => {
        const on = SET_KEYS[k] === key;
        b.setAttribute('aria-checked', String(on));
        b.tabIndex = on ? 0 : -1;
        b.classList.toggle('on', on);
      });
    },
  };
}
