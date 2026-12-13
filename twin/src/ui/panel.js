// 읽기 패널: 베어링 4줄, 줄마다 채널 블록(세트 1 은 둘). 숫자가 이 화면에서 가장 먼저 읽혀야 한다.
import { bandName, bandOf, ratioText } from '../format.js';
import { KIND, PAST, T } from '../text.js';
import { AREA, place, rem } from '../tokens.js';
import { h } from './dom.js';

export function buildPanel(board) {
  const root = place(h('section', 'panel'), AREA.panel);
  root.setAttribute('aria-label', '베어링별 배율과 경보');
  board.append(root);
  let blocks = {};

  function setData(p) {
    root.replaceChildren();
    blocks = {};
    p.set.bearings.forEach((b, k) => {
      const row = h('div', 'prow');
      Object.assign(row.style, { top: rem(k * 132), height: rem(116) });
      const name = h('div', 'pname');
      name.append(h('div', 'bname', `B${b.order}`));
      if (b.failed) for (const line of T.failed) name.append(h('div', 'pfailed', line));
      row.append(name);
      const w = b.ch.length === 2 ? 252 : 520;
      b.ch.forEach((c, j) => {
        const blk = h('div', 'blk');
        blk.dataset.ch = c;
        Object.assign(blk.style, { left: rem(120 + j * (w + 16)), width: rem(w) });
        const l1 = h('div', 'l1');
        const l2 = h('div', 'l2');
        const dot = h('span', 'dot');
        const num = h('span', 'num');
        l2.append(dot, num);
        const l3 = h('div', 'l3');
        blk.append(l1, l2, l3);
        row.append(blk);
        blocks[c] = { blk, l1, dot, num, l3 };
      });
      root.append(row);
    });
  }

  // flash: 지금 멈춤이 알리는 {ch, kind, on} 목록
  function update(view, flash) {
    for (const [c, v] of Object.entries(view.chans)) {
      const b = blocks[c];
      if (v.noRecord) {
        b.l1.textContent = `ch${c}`;
        b.dot.className = 'dot hatch';
        b.num.className = 'num none';
        b.num.textContent = T.noRecord;
        b.l3.replaceChildren();
        continue;
      }
      b.l1.textContent = `ch${c} · ${bandName(v.q)}${v.clip ? T.clipped : ''}`;
      b.dot.className = `dot band${bandOf(v.q)}`;
      b.num.className = 'num';
      b.num.textContent = ratioText(v.q);
      const items = [];
      const fl = flash.filter((f) => String(f.ch) === c);
      for (const kind of ['r2', 's5']) {
        const f = fl.find((x) => x.kind === kind);
        if (f) {
          items.push(f.on ? tag(kind, T.flash(kind, true)) : h('span', 'flash', T.flash(kind, false)));
        } else if (v.alarms[kind].on) items.push(tag(kind, KIND[kind]));
      }
      if (!fl.length) {
        const past = ['r2', 's5'].filter((k) => !v.alarms[k].on && v.alarms[k].past > 0).map((k) => PAST[k](v.alarms[k].past));
        if (past.length) items.push(h('span', 'past', T.past + past.join(' · ')));
      }
      b.l3.replaceChildren(...items);
    }
  }

  return { setData, update, root };
}

export const tag = (kind, text) => {
  const el = h('span', `tag ${kind === 'r2' ? 'sq' : 'rd'}`, text);
  el.dataset.kind = kind;
  return el;
};
