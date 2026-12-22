// 화면 숫자 표기. 배수는 내림, 시간은 반올림.

// 내보낸 ratio 는 평소 대비 ×100 을 내린 정수다. 소수 첫째까지 내린다(2.0배면 실제도 2 이상).
export const mult = (q) => (Math.floor(q / 10) / 10).toFixed(1);

// 10 미만은 소수 둘째, 10 이상은 소수 첫째. 경계는 반올림한 값으로 정한다(9.996 → 10.0).
export function hours(h) {
  const r2 = Math.round(h * 100) / 100;
  return r2 < 10 ? r2.toFixed(2) : (Math.round(h * 10) / 10).toFixed(1);
}

export const dayOf = (t) => Math.floor(t / 24) + 1;
export const spanDays = (T) => (Math.round((T / 24) * 10) / 10).toFixed(1);

// 재생 머리의 "고장 X 전": 48시간 미만은 시간, 그 위는 일.
export function before(T, t) {
  const d = T - t;
  return d < 48 ? `고장 ${hours(d)}시간 전` : `고장 ${(Math.round((d / 24) * 10) / 10).toFixed(1)}일 전`;
}
