// 화면 문구는 모두 여기 둔다. 숫자는 JSON 에서 채운다.
export const BAND_NAMES = ['1.5배 미만', '1.5배 이상', '2배 이상', '2.5배 이상'];
export const KIND = { r2: '2배 경보', s5: '통계 경보' };
export const PAST = { r2: (n) => `2배 ${n}번`, s5: (n) => `통계 ${n}번` };
export const VERDICT = {
  yes: '있었다',
  no: '없었다',
  split: (n) => `갈림(10조합 중 ${n}조합에서 있었다)`,
};

export const T = {
  title: (label, n, opH) => `${label} · 베어링 ${n}개 진동, 평소의 몇 배인가 · 운전 ${opH}시간`,
  setButton: (label) => label,
  setHours: (h) => `${h}시간`,
  schematic: '개략도 · 배치만 맞춤, 실제 치수 아님',
  failed: ['고장', '시험 뒤 확인'],
  failedEnd: '고장(시험 뒤 확인)',
  clipped: ' · 잘린 파일',
  noRecord: '기록 없음',
  gapTip: (h) => `기록 없음 ${h}시간`,
  past: '지난 ',
  flash: (kind, on) => `${KIND[kind]} ${on ? '켜짐' : '꺼짐'}`,
  live: (b, ch, kind, on) => `${b} ch${ch} ${KIND[kind]} ${on ? '켜짐' : '꺼짐'}`,
  // to: 꺼짐 시각, null = 끝까지 유지, undefined = 아직 켜져 있음(재생 중)
  barTip: (ch, kind, from, to) => `ch${ch} · ${KIND[kind]} · 켜짐 ${from}${to === undefined ? '' : ` → ${to ? `꺼짐 ${to}` : '종료까지'}`}`,
  twoLine: '2배 선',
  keyOdd: '홀수',
  keyEven: '짝수',
  maxLabel: (prefix, v) => `${prefix}최대 ${v}배`,
  mark: (n) => `${n.toLocaleString('en-US')}번째 파일`,
  ticks0: '0시간',
  end: '종료',
  zoomLabel: (h) => `확대 · 종료 전 운전 ${h}시간`,
  pin: (h, op) => `${h}시간 전${op ? `(운전 ${op})` : ''}`,
  play: '재생',
  pause: '멈춤',
  restart: '처음부터',
  fast: (v) => `빠르게 · 1초에 ${v}시간`,
  slow: (v) => `느리게 · 1초에 ${v}시간`,
  remain: (h, op) => `종료까지 ${h}시간${op ? ` · 운전 ${op}시간` : ''}`,
  sliderText: (op, h) => `운전 ${op}시간, 종료까지 ${h}시간`,
  howto: '배율 = 진동 속도 RMS ÷ 기준 구간(운전 12–36시간) 중앙값',
  slider: '재생 위치',
  setGroup: '세트',
  load: '하중',
  motor: '모터·벨트',
  mock: '목업 데이터',
};

export const CARD = {
  title: (label) => `${label} 종료 정리`,
  bearing: (k) => `베어링 ${k} · 고장(시험 뒤 확인)`,
  held: (ch, h, note) => `ch${ch}  2배 경보 종료 ${h}시간 전부터 유지${note}`,
  heldClipped: (ch, h) => `ch${ch}  2배 경보 종료 ${h}시간 전, 잘린 파일에서 켜짐`,
  sensorOnly: (h) => `센서만 알던 기간 ${h}시간(속도 RMS 통계 경보 기준)`,
  noneAtEnd: (past) => `종료 때 켜진 경보 없음${past ? `(${past})` : ''}`,
  pastR2: (ch, n) => `ch${ch} 2배 경보 ${n}번 켜졌다 꺼짐`,
  healthy: '건강한 베어링',
  healthyHeld: (ch, k, h) => `ch${ch}(베어링 ${k}) 통계 경보 종료 ${h}시간 전부터 유지`,
  healthyNone: '끝까지 유지된 통계 경보 없음',
  judgeHead: '보고서 판정 · 손으로 느낄 만한 변화가 있었나',
  judgeBearing: (k, words) => `베어링 ${k}  ${words}`,
  judgeCh: (ch, word) => `ch${ch} ${word}`,
  acc: (all, words) => `가속도 RMS 로 재면 ${all ? '모두 ' : ''}${words}`,
};
