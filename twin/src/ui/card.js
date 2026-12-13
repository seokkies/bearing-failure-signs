// 종료 정리 카드. 판정 줄은 계산하지 않고 judge 값을 낱말로 옮긴다.
import { hours, opNote, verdictWord } from '../format.js';
import { CARD } from '../text.js';
import { h } from './dom.js';

// [{text, lv}] lv 0 = 소제목, 1 = 줄, 2 = 딸린 줄. DOM 없이 테스트한다.
export function cardLines(set) {
  const out = [{ text: CARD.title(set.label), lv: 0 }];  const failed = set.bearings.filter((b) => b.failed);
  for (const b of failed) {
    out.push({ text: CARD.bearing(b.order), lv: 0 });
    const rows = set.judge.filter((j) => j.bearing === b.id);
    const held = rows.filter((j) => j.r2_held_h !== null && !j.clipped);
    const clipped = rows.filter((j) => j.r2_held_h !== null && j.clipped);
    for (const j of held) {
      out.push({ text: CARD.held(j.ch, hours(j.r2_held_h), opNote(j.r2_held_h, j.r2_held_op_h)), lv: 1 });
      if (j.sensor_only_h !== null) out.push({ text: CARD.sensorOnly(hours(j.sensor_only_h)), lv: 2 });
    }
    for (const j of clipped) out.push({ text: CARD.heldClipped(j.ch, hours(j.r2_held_h)), lv: 1 });
    if (!held.length && !clipped.length) {
      const past = b.ch.filter((c) => set.ch[c].ep.r2.length).map((c) => CARD.pastR2(c, set.ch[c].ep.r2.length)).join(' · ');
      out.push({ text: CARD.noneAtEnd(past), lv: 1 });
    }
  }
  out.push({ text: CARD.healthy, lv: 0 });
  const hs = set.healthy_s5;
  if (hs) {
    const k = set.bearings.find((b) => b.ch.includes(hs.ch)).order;
    out.push({ text: CARD.healthyHeld(hs.ch, k, hours(hs.h)), lv: 1 });
  } else out.push({ text: CARD.healthyNone, lv: 1 });
  out.push({ text: CARD.judgeHead, lv: 0 });
  for (const b of failed) {
    const rows = set.judge.filter((j) => j.bearing === b.id);
    const words = rows.map((j) => verdictWord(j.verdict, j.n_yes));
    // 단어가 다르면 채널마다. 유지 경보가 있는 채널을 앞에 둔다(카드 위쪽 줄 순서와 같게).
    const order = [...rows].sort((a, z) => rank(a) - rank(z));
    const text = words.every((w) => w === words[0])
      ? words[0]
      : order.map((j) => CARD.judgeCh(j.ch, verdictWord(j.verdict, j.n_yes))).join(' · ');
    out.push({ text: CARD.judgeBearing(b.order, text), lv: 1 });
  }
  const acc = set.judge.map((j) => verdictWord(j.verdict_acc, 0));
  out.push({ text: CARD.acc(acc.length > 1, acc.every((w) => w === acc[0]) ? acc[0] : acc.join(' · ')), lv: 1 });
  return out;
}

const rank = (j) => (j.r2_held_h !== null && !j.clipped ? 0 : j.r2_held_h !== null ? 1 : 2);

export function buildCard(parent) {
  const el = h('div', 'card');
  el.hidden = true;
  parent.append(el);
  return {
    show(set) {
      el.replaceChildren(...cardLines(set).map((l) => h('div', `cl lv${l.lv}`, l.text)));
      el.hidden = false;
    },
    hide() { el.hidden = true; el.replaceChildren(); },
    el,
  };
}
