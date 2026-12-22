// 장치 화면 아래 범례 셋: 위험 · 주의 · 정상
import { T } from '../text.js';
import { h } from './dom.js';

const SWATCH = [
  '<rect x="1.5" y="1.5" width="31" height="17" rx="4" fill="#F0442F" fill-opacity=".45" stroke="#C8321F" stroke-width="3"/>',
  '<rect x="1.5" y="1.5" width="31" height="17" rx="4" fill="#F5A524" fill-opacity=".3" stroke="#B57A00" stroke-width="2.5" stroke-dasharray="6 4"/>',
  '<rect x="1" y="1" width="32" height="18" rx="4" fill="#F5F6F7" stroke="#B9BFC4" stroke-width="1.5"/>',
];

export function buildLegend() {
  const root = h('div', 'legend t16');
  T.legend.forEach((label, k) => {
    const item = h('span');
    item.innerHTML = `<svg viewBox="0 0 34 20" aria-hidden="true">${SWATCH[k]}</svg>`;
    item.append(label);
    root.append(item);
  });
  return root;
}
