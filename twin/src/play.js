// 재생과 상태의 순수 논리(DOM·three 없음). 화면은 기록 번호 i 하나로 그린다.
export const MAIN_MS = 9000; // 마지막 12시간 앞
export const LAST_MS = 5000; // 마지막 12시간
export const LAST_H = 12;
export const SLIDE_MS = 300; // 6시간 넘는 틈을 가로지르는 시간(14초 밖에 더한다)
export const SLIDE_GAP_H = 6;
const NOMINAL_H = 1 / 6; // 15분 넘는 간격은 운전 시간으로 10분만 센다
const HOLD_H = 0.5; // 같은 쪽으로 30분(운전 시간)을 버티면 경보가 켜지고 꺼진다

// 세트 하나를 재생에 쓰는 모양으로 펼친다. 세트마다 한 번만 만든다.
export function prepare(set) {
  const n = set.dt.length + 1;
  const t = new Float64Array(n);
  const op = new Float64Array(n);
  const gapAfter = new Set(set.gaps.map((g) => g.after));
  for (let k = 1; k < n; k++) {
    const d = set.dt[k - 1] / 3600;
    t[k] = t[k - 1] + d;
    op[k] = op[k - 1] + (gapAfter.has(k - 1) ? NOMINAL_H : d);
  }
  const T = t[n - 1];
  const opEnd = op[n - 1];
  let kCut = 0;
  while (t[kCut] < T - LAST_H) kCut++;
  const opCut = op[kCut];
  const msOf = (u) => (u <= opCut ? (opCut ? u / opCut : 0) * MAIN_MS : MAIN_MS + ((u - opCut) / (opEnd - opCut)) * LAST_MS);
  // 미끄러짐은 틈 다음 기록에 닿는 순간에 넣는다. 그동안 i 는 틈 앞 기록에 머문다.
  const slides = set.gaps
    .filter((g) => g.real_h > SLIDE_GAP_H)
    .map((g) => ({ a: g.after, at: msOf(op[g.after + 1]) }))
    .sort((x, y) => x.a - y.a);
  const total = MAIN_MS + LAST_MS + SLIDE_MS * slides.length;
  return { set, n, t, op, T, opEnd, opCut, kCut, msOf, slides, total, b: set.base_i };
}

// op ≤ u 인 마지막 기록
export function idxAt(p, u) {
  let lo = 0;
  let hi = p.n - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (p.op[mid] <= u) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

// 재생 시작부터 E ms 지난 때의 기록 번호 i 와 재생 머리의 시계 시간(h).
export function at(p, E) {
  if (E >= p.total) return { i: p.n - 1, head: p.T, done: true };
  let b = Math.max(0, E);
  let from = 0; // 지나온 틈 다음 기록. 소수 오차로 u 가 그 앞에 떨어져도 되감기지 않는다.
  for (const sl of p.slides) {
    if (b < sl.at) break;
    if (b < sl.at + SLIDE_MS) {
      const f = (b - sl.at) / SLIDE_MS;
      return { i: sl.a, head: p.t[sl.a] + (p.t[sl.a + 1] - p.t[sl.a]) * f, done: false };
    }
    b -= SLIDE_MS;
    from = sl.a + 1;
  }
  const u = b <= MAIN_MS ? (b / MAIN_MS) * p.opCut : p.opCut + ((b - MAIN_MS) / LAST_MS) * (p.opEnd - p.opCut);
  const i = Math.max(from, idxAt(p, u));
  return { i, head: p.t[i], done: false };
}

// 기록 j 부터 30분이 차는 기록. 기록마다 다음 기록까지의 운전 시간(틈·마지막 기록은 10분)을 더한다(scripts/alarms.py 와 같은 셈).
// 마지막 기록은 자기 10분까지 세어 차므로 거기서 멈춘다.
export function holdIdx(p, j) {
  let k = j;
  while (k < p.n - 1 && p.op[k + 1] - p.op[j] < HOLD_H - 1e-9) k++;
  return k;
}

// 구간 [s, e] 가 켜지는 기록: 30분 확정과 평소 값 재기(b) 중 늦은 쪽
export const onIdx = (p, seg) => Math.max(holdIdx(p, seg[0]), p.b);
// 켜졌던 구간이 꺼지는 기록: 미초과가 30분 찬 기록. 끝나지 않은 구간은 Infinity.
const offIdx = (p, seg) => (seg[1] === null ? Infinity : holdIdx(p, seg[1]));
// 켜지기 전에 끝난 구간은 화면에 한 번도 뜨지 않는다.
const shown = (p, seg) => seg[1] === null || seg[1] > onIdx(p, seg);

// i 에서 켜져 있는 구간(없으면 null)
export function activeSeg(p, eps, i) {
  for (const seg of eps) {
    if (shown(p, seg) && onIdx(p, seg) <= i && i < offIdx(p, seg)) return seg;
  }
  return null;
}

// 곡선에 칠할 띠. 켜진 뒤에만 보이고, 칠하는 범위는 넘기 시작한 때(b 앞이면 b)부터 미초과가 시작된 때까지다.
export function bandsAt(eps, i, p) {
  const out = [];
  for (const seg of eps) {
    if (!shown(p, seg) || i < onIdx(p, seg)) continue;
    const from = p.t[Math.max(seg[0], p.b)];
    const to = Math.min(seg[1] === null ? p.t[i] : p.t[seg[1]], p.t[i]);
    out.push({ seg, from, to, on: i < offIdx(p, seg) });
  }
  return out;
}

// 베어링 하나의 i 시각 상태
export function bearingAt(p, bearing, i) {
  const ch = p.set.ch[bearing.show];
  const r2 = activeSeg(p, ch.ep.r2, i);
  const acc = activeSeg(p, ch.ep.acc5, i);
  const since = (seg) => (seg ? p.t[i] - p.t[Math.max(seg[0], p.b)] : null);
  return {
    state: r2 ? 'risk' : acc ? 'warn' : 'ok',
    feelH: since(r2),
    sensorH: since(acc),
    ratio: ch.ratio[i],
    clipped: ch.clip.includes(i),
    failedChip: bearing.failed && i === p.n - 1,
  };
}

// 비교 곡선의 베어링: 고장 베어링 화면은 정상 쪽, 정상 베어링 화면은 고장 쪽. ref 값은 센서 번호(show)다.
export function refOf(set, bearing) {
  const ch = bearing.failed ? set.ref.healthy : set.ref.failed;
  const b = set.bearings.find((x) => x.show === ch);
  if (!b) throw new Error(`비교 베어링 없음: 센서 ${ch}`);
  return b;
}

// 기록 끝 판정. 글은 화면이 text.js 로 만든다.
export function verdictOf(p, bearing) {
  const ch = p.set.ch[bearing.show];
  const lastOff = (eps) => {
    const ends = eps.filter((e) => e[1] !== null && shown(p, e));
    return ends.length ? p.T - p.t[ends.at(-1)[1]] : null;
  };
  const fact = (kind) => {
    const held = ch.held[kind];
    if (held) return { h: held.h, off: false };
    const off = lastOff(ch.ep[kind]);
    return off === null ? null : { h: off, off: true };
  };
  const sensor = fact('acc5');
  if (!bearing.failed) return { failed: false, sensor };
  const rows = p.set.judge.filter((r) => r.bearing === bearing.id);
  const row = rows.find((r) => r.ch === bearing.show);
  if (!row) throw new Error(`판정 행 없음: ${bearing.id}`);
  const feel = fact('r2');
  const split = rows.some((r) => r.verdict !== row.verdict);
  let reason;
  let other = null;
  if (split) {
    reason = { kind: 'sensors' };
    const o = rows.find((r) => r.ch !== bearing.show && p.set.ch[r.ch].held.r2);
    if (o) other = { h: p.set.ch[o.ch].held.r2.h, clipped: !!p.set.ch[o.ch].held.r2.clipped };
  } else if (row.n_yes === 10) reason = { kind: 'all' };
  else if (row.n_yes === 0) {
    // 끝에 켜져 있는데 0가지면 값이 잘린 기록에서 켜졌거나 정상 베어링이 먼저 오른 것이다.
    // 12-36시간 기준 결과로 이유를 고른다.
    reason = { kind: !ch.held.r2 ? 'off' : ch.held.r2.clipped ? 'clipped' : 'late' };
  } else reason = { kind: 'some', n: row.n_yes };
  return { failed: true, verdict: split ? 'split' : row.verdict, feel, sensor, reason, other };
}
