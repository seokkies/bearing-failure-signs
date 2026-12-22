// 장치 ↔ 베어링 전환. 진행값 p(0 = 장치, 1 = 베어링)를 1100ms 시간축에 놓고, 각 층의 값을 p 만으로 정한다.
import { easeInOutCubic } from './camera.js';

export const FWD_MS = 1100;
export const BACK_MS = 880; // 돌아갈 때는 같은 길을 1.25배 빠르게
export const MINI_MS = 800; // 이 시각을 지나며 큰 장면 ↔ 작은 장치 그림이 바뀐다
const CAM_MS = 850;

const ramp = (ms, a, b) => Math.min(1, Math.max(0, (ms - a) / (b - a)));

export function look(p) {
  const ms = p * FWD_MS;
  const mini = ms >= MINI_MS;
  return {
    deviceUi: 1 - ramp(ms, 0, 150), // 머리말·세트 단추·다른 팻말·힌트·시간 줄·범례
    sign: 1 - ramp(ms, 250, 400), // 누른 베어링의 팻말
    cam: easeInOutCubic(Math.min(1, ms / CAM_MS)),
    bg: ramp(ms, 550, 800), // 바탕 #E9ECEE → #F3F4F5
    mini,
    canvas: mini ? ramp(ms, 800, 1000) : 1 - ramp(ms, 550, 800),
    state: ramp(ms, 700, 940),
    where: ramp(ms, 760, 1000),
    curve: ramp(ms, 820, 1060),
    judge: ramp(ms, 880, 1100),
  };
}

// 한 프레임 dt(ms) 동안 p 를 목표 쪽으로 옮긴다. 방향을 뒤집어도 지금 p 에서 이어 가므로 남은 시간은 남은 거리에 비례한다.
export function step(p, target, dt) {
  if (target > p) return Math.min(target, p + dt / FWD_MS);
  if (target < p) return Math.max(target, p - dt / BACK_MS);
  return p;
}

// 두 색(#RRGGBB) 사이
export function mix(a, b, f) {
  const c = (h, k) => parseInt(h.slice(1 + 2 * k, 3 + 2 * k), 16);
  return '#' + [0, 1, 2].map((k) => Math.round(c(a, k) + (c(b, k) - c(a, k)) * f).toString(16).padStart(2, '0')).join('');
}
