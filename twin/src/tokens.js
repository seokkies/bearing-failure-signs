// 색과 1440×900 판의 자리값. 길이는 판 px 이고 화면에는 rem(16px = 판 16px)으로 나간다.
export const BOARD = { w: 1440, h: 900, minScale: 0.8 };

export const C = {
  ink: '#1D2125',
  ink2: '#50575E',
  deviceBg: '#E9ECEE',
  bearingBg: '#F3F4F5',
  riskGlow: '#F0442F',
  riskEdge: '#C8321F',
  riskText: '#B42318',
  warnGlow: '#F5A524',
  warnEdge: '#B57A00',
  warnText: '#8F5A00',
  okEdge: '#C2C8CD',
  line: '#B9BFC4',
  post: '#8E959B',
};

// 상태 이름(코드) → 팻말·상태 상자의 색
export const STATE_STYLE = {
  risk: { edge: C.riskEdge, width: 3, dash: '', text: C.riskText },
  warn: { edge: C.warnEdge, width: 2.5, dash: '8 5', text: C.warnText },
  ok: { edge: C.okEdge, width: 1.5, dash: '', text: C.ink2 },
};

// 팻말 왼쪽 위 = 베어링 바닥 가운데의 투영 + SIGN_OFFSET
export const SIGN_OFFSET = [62, -251.7];
export const SIGN = { w: 172, h: 66 };
// 베어링 화면의 작은 장치 그림 칸. 1 단위 = 15px, 장면 원점이 칸의 (92, 40) 에 온다.
export const MINI = { x: 1126, y: 32, w: 250, h: 84, unit: 15, origin: [92, 40] };

// 곡선(베어링 화면 .curve svg 1312×390)
export const CURVE = {
  w: 1312, h: 390, x0: 120, x1: 960, zx0: 1040, zx1: 1312, top: 34, bottom: 352,
  perX: 57.8, maxR: 5.5, zoomH: 12, tickY: 382,
};
