// 보드 1920×1080 좌표(px)를 rem 으로. 루트 글자 크기가 화면에 맞춰 바뀌므로 보드 전체가 같이 줄어든다.
export const rem = (px) => `${px / 16}rem`;

export const C = {
  board: '#F3F2EF',
  panel: '#FFFFFF',
  text: '#1A1C20',
  text2: '#454A52',
  muted: '#5C626B',
  series: '#2B3550',
  axis: '#80868F',
  grid: '#D6D8DC',
  band: ['#DADDE2', '#BCCBEE', '#7E97DB', '#3E57AA'],
  alarm: '#F0A43A',
  ink: '#1A1C20',
  edge: '#20232A',
  hatch: '#80868F',
  part: '#B9BDC3',
  base: '#E4E5E7',
  focus: '#1A1C20',
};

// 보드 안 영역(px). 시간축 안쪽 좌표는 시간축 왼쪽 위(48,656)를 0 으로 잡는다.
export const AREA = {
  head: [48, 40, 1824, 72],
  world: [48, 128, 1160, 512],
  panel: [1232, 128, 640, 512],
  axis: [48, 656, 1824, 328],
  controls: [48, 996, 1824, 44],
};
export const TL = { nameW: 112, fullX: 128, fullW: 1120, zoomX: 1280, zoomW: 528, rowH: 75, plotH: 40, laneY: 43, laneH: 16, tickY: 300 };

export const place = (el, [x, y, w, h]) => {
  Object.assign(el.style, { left: rem(x), top: rem(y), width: rem(w), height: rem(h) });
  return el;
};

export const cssVars = () => Object.entries({
  board: C.board, panel: C.panel, text: C.text, text2: C.text2, muted: C.muted, axis: C.axis, grid: C.grid,
  alarm: C.alarm, ink: C.ink, edge: C.edge, hatch: C.hatch, focus: C.focus,
  b0: C.band[0], b1: C.band[1], b2: C.band[2], b3: C.band[3],
}).map(([k, v]) => `--${k}:${v}`).join(';');
