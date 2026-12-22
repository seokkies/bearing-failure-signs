// 직교 투영. 장면 좌표는 three 식(X 축방향, Y 위, Z 앞)이다. 화면 좌표는 1440×900 판 px.
// 카메라 방향은 바꾸지 않고 목표점과 줌만 움직이므로, 3D 를 못 그리는 브라우저도 같은 식으로 팻말을 놓는다.
const norm = (v) => { const l = Math.hypot(...v); return v.map((a) => a / l); };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

export const DIR = norm([0.2435, 0.6157, 0.7494]); // 목표점 → 카메라
export const RIGHT = norm(cross([0, 1, 0], DIR));
export const UP = cross(DIR, RIGHT);
export const UNIT = 72; // 줌 1 에서 1 단위 = 72 판px
export const DEVICE_TARGET = [2.866, 0, -1.785];
export const BEARING_X = [0, 3.3, 6.6, 9.9];
export const HOUSING_Y = 0.86; // 하우징 가운데 높이
export const ZOOM_IN = 2.8;

// 판 위 위치. cx, cy 는 그 그림 칸의 가운데(큰 장면은 판 가운데).
export function project(P, T, z = 1, unit = UNIT, cx = 720, cy = 450) {
  const d = [P[0] - T[0], P[1] - T[1], P[2] - T[2]];
  return [cx + unit * z * dot(RIGHT, d), cy - unit * z * dot(UP, d)];
}

// 점 H 가 판 위 S 에 오도록 하는 목표점(줌 z).
export function targetFor(H, S, z, unit = UNIT, cx = 720, cy = 450) {
  const a = (S[0] - cx) / (unit * z);
  const b = -(S[1] - cy) / (unit * z);
  return [0, 1, 2].map((j) => H[j] - a * RIGHT[j] - b * UP[j]);
}

export const easeInOutCubic = (x) => (x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2);

// 장치 화면 → 베어링 k(0~3) 로 다가가는 카메라. e 는 0~1(이징을 거친 값).
export function cameraAt(k, e) {
  const H = [BEARING_X[k], HOUSING_Y, 0];
  const S0 = project(H, DEVICE_TARGET);
  const z = ZOOM_IN ** e;
  const S = [S0[0] + (720 - S0[0]) * e, S0[1] + (450 - S0[1]) * e];
  return { T: targetFor(H, S, z), z };
}
