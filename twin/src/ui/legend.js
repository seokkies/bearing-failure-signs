// 3D 영역 오른쪽 아래 범례. 띠 이름은 패널과 같은 문자열을 쓴다. 고리 기호는 3D 의 이어진/끊긴 고리를 꼬리표와 잇는다.
import { BAND_NAMES, KIND, T } from '../text.js';
import { h } from './dom.js';
import { tag } from './panel.js';

export function buildLegend(parent) {
  const root = h('div', 'legend');
  root.setAttribute('aria-label', '범례');
  const r1 = h('div', 'lrow');
  BAND_NAMES.forEach((name, k) => r1.append(h('span', `dot band${k}`), h('span', 'ltext', name)));
  const r2 = h('div', 'lrow');
  r2.append(h('span', 'ringkey'), tag('r2', KIND.r2), h('span', 'ringkey dashed'), tag('s5', KIND.s5), h('span', 'dot hatch'), h('span', 'ltext', T.noRecord),
    h('span', 'clipkey'), h('span', 'ltext', T.clipped.replace(' · ', '')));
  root.append(r1, r2);
  parent.append(root);
  return root;
}
