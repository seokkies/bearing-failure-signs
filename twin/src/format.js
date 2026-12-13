import { BAND_NAMES, VERDICT } from './text.js';

// 배율은 floor(×100) 정수로 들어온다. 버림이라 화면이 2.00 이상이면 실제 값도 2 이상이다.
export const ratioText = (q) => `${Math.floor(q / 100)}.${String(q % 100).padStart(2, '0')}배`;
export const bandOf = (q) => (q < 150 ? 0 : q < 200 ? 1 : q < 250 ? 2 : 3);
export const bandName = (q) => BAND_NAMES[bandOf(q)];
export const maxText = (q) => `${Math.floor(q / 10) / 10}`;

// 10 미만 소수 둘째, 100 미만 첫째, 그 위 정수. 자릿수는 반올림한 값으로 정한다(9.996 → 10.0).
export function hours(h) {
  const r2 = Math.round(h * 100) / 100;
  if (r2 < 10) return r2.toFixed(2);
  const r1 = Math.round(h * 10) / 10;
  if (r1 < 100) return r1.toFixed(1);
  return String(Math.round(h));
}

export const opDiffers = (h, op) => Math.abs(h - op) >= 0.005;
export const opNote = (h, op) => (opDiffers(h, op) ? `(운전 ${hours(op)}시간)` : '');
export const dateText = (iso) => `${iso.slice(5, 10)} ${iso.slice(11, 16)}`;
// 시간대 없는 현지 시각에 초를 더한다. UTC 로 셈해 기기 시간대의 영향을 받지 않는다.
export const addSec = (iso, s) => new Date(Date.parse(`${iso}Z`) + Math.round(s * 1000)).toISOString().slice(0, 19);

// 속도 글자: 1초에 몇 시간. 작은 값은 둘째 자리까지(1.25), 큰 값은 첫째 자리(8.3).
export const speedNum = (hps) => (hps < 2 ? String(parseFloat(hps.toFixed(2))) : hps.toFixed(1));

export const verdictWord = (v, n) => (v === 'split' ? VERDICT.split(n) : VERDICT[v]);
