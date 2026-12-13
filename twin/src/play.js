// 재생의 순수 논리(DOM·three 없음). 시계는 운전 시간(초)으로 간다: 15분 넘는 틈은 10분으로 센다.
export const ZOOM_OP_H = { set1: 12, set2: 12, set3: 30 };
export const FAST_S = 40;
export const SLOW_S = 24;
export const GAP_STOP_H = 6;
export const ALARM_STOP_S = 1.5;
export const GAP_STOP_S = 1.2;
const GAP_S = 900;
const NOMINAL_S = 600;
const HOLD_S = 1800;
export const SET_KEYS = ['set1', 'set2', 'set3'];

// 세트 하나를 재생에 쓰는 모양으로 펼친다. 결과는 세트마다 한 번만 만든다.
export function prepare(key, set) {
  const n = set.dt.length + 1;
  const op = new Float64Array(n);
  const real = new Float64Array(n);
  for (let k = 1; k < n; k++) {
    const d = set.dt[k - 1];
    op[k] = op[k - 1] + (d > GAP_S ? NOMINAL_S : d);
    real[k] = real[k - 1] + d;
  }
  const opEnd = op[n - 1];
  const confirm = (i) => Math.min(op[i] + HOLD_S, opEnd);
  const chs = Object.keys(set.ch).map(Number).sort((a, b) => a - b);
  const bearingOf = {};
  for (const b of set.bearings) for (const c of b.ch) bearingOf[c] = b;
  const ep = {};
  for (const c of chs) {
    ep[c] = {};
    for (const kind of ['r2', 's5']) {
      ep[c][kind] = set.ch[c].ep[kind].map(([s, e]) => ({ s, e, onAt: confirm(s), offAt: e === null ? null : confirm(e) }));
    }
  }
  const zoomS = ZOOM_OP_H[key] * 3600;
  const zoomStart = opEnd - zoomS;
  const p = { key, set, n, op, real, opEnd, chs, bearingOf, ep, zoomS, zoomStart };
  p.fastRate = zoomStart / FAST_S;
  p.slowRate = zoomS / SLOW_S;
  p.stops = stopList(p);
  return p;
}

// 자동 멈춤: 고장 베어링 채널의 2배 경보 켜짐·꺼짐 확정, 어느 채널이든 끝까지 유지된 통계 경보의 켜짐 확정,
// 실제 6시간 이상 틈. 확정 시각이 종료와 같으면 종료 상태가 보여 주므로 넣지 않는다. 같은 순간은 하나로 합친다.
export function stopList(p) {
  const items = [];
  for (const c of p.chs) {
    const b = p.bearingOf[c];
    if (b.failed) {
      for (const e of p.ep[c].r2) {
        if (e.onAt < p.opEnd) items.push({ at: e.onAt, type: 'alarm', kind: 'r2', on: true, ch: c, i: e.s });
        if (e.offAt !== null && e.offAt < p.opEnd) items.push({ at: e.offAt, type: 'alarm', kind: 'r2', on: false, ch: c, i: e.e });
      }
    }
    const last = p.ep[c].s5.at(-1);
    if (last && last.offAt === null && last.onAt < p.opEnd) items.push({ at: last.onAt, type: 'alarm', kind: 's5', on: true, ch: c, i: last.s });
  }
  for (const g of p.set.gaps) {
    if (g.real_h >= GAP_STOP_H) items.push({ at: p.op[g.after + 1], type: 'gap', gap: g, i: g.after });
  }
  items.sort((a, b) => a.at - b.at || a.ch - b.ch);
  const stops = [];
  for (const it of items) {
    const prev = stops.at(-1);
    if (prev && prev.at === it.at) prev.items.push(it);
    else stops.push({ at: it.at, items: [it] });
  }
  for (const s of stops) {
    s.gap = s.items.find((it) => it.type === 'gap')?.gap ?? null;
    s.dur = s.items.some((it) => it.type === 'alarm') ? ALARM_STOP_S : GAP_STOP_S;
  }
  return stops;
}

// 운전 시각이 t 이하인 마지막 파일
export function idxAt(p, t) {
  let lo = 0;
  let hi = p.n - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (p.op[mid] <= t) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

// 운전 시각이 t 이상인 첫 파일
export function idxFrom(p, t) {
  const i = idxAt(p, t);
  return p.op[i] >= t ? i : Math.min(i + 1, p.n - 1);
}

export const nearestIdx = (p, t) => {
  const i = idxAt(p, t);
  return i < p.n - 1 && p.op[i + 1] - t < t - p.op[i] ? i + 1 : i;
};

// 시각 t 의 경보 상태. all = 종료 상태나 freeze 처럼 전부 그릴 때.
export function alarmsAt(p, t) {
  const out = {};
  for (const c of p.chs) {
    out[c] = {};
    for (const kind of ['r2', 's5']) {
      let on = false;
      let past = 0;
      for (const e of p.ep[c][kind]) {
        if (e.onAt > t) break;
        if (e.offAt !== null && e.offAt <= t) past++;
        else on = true;
      }
      out[c][kind] = { on, past };
    }
  }
  return out;
}

// 막대는 시작 파일부터 칠한다. 켜져 있으면 끝은 지금 위치, 꺼짐이 확정되면 넘지 않은 첫 파일.
export function barsAt(p, t) {
  const bars = [];
  for (const c of p.chs) {
    for (const kind of ['r2', 's5']) {
      for (const e of p.ep[c][kind]) {
        if (e.onAt > t) break;
        const closed = e.offAt !== null && e.offAt <= t;
        bars.push({ ch: c, kind, s: e.s, e: e.e, from: p.op[e.s], to: closed ? p.op[e.e] : Math.min(t, p.opEnd), closed, held: e.e === null });
      }
    }
  }
  return bars;
}

// 베어링 고리: 2배 경보가 하나라도 켜지면 이어진 고리, 통계 경보만이면 끊긴 고리.
export function ringOf(p, alarms, b, gap) {
  if (gap) return null;
  if (b.ch.some((c) => alarms[c].r2.on)) return 'solid';
  if (b.ch.some((c) => alarms[c].s5.on)) return 'dashed';
  return null;
}

// 패널·센서 점이 쓰는 채널 표시. 틈 상태면 기록 없음.
export function channelView(p, st) {
  const i = viewIdx(p, st);
  const alarms = alarmsAt(p, st.t);
  const out = {};
  for (const c of p.chs) {
    const ch = p.set.ch[c];
    out[c] = st.gap
      ? { noRecord: true, alarms: { r2: { on: false, past: alarms[c].r2.past }, s5: { on: false, past: alarms[c].s5.past } } }
      : { noRecord: false, q: ch.ratio[i], clip: ch.clip.includes(i), alarms: alarms[c] };
  }
  return { i, chans: out, alarms };
}

export const viewIdx = (p, st) => (st.gap ? st.gap.after : idxAt(p, st.t));

export function remain(p, i) {
  return { h: (p.real[p.n - 1] - p.real[i]) / 3600, op: (p.opEnd - p.op[i]) / 3600 };
}

export const rateAt = (p, t) => (t < p.zoomStart ? p.fastRate : p.slowRate);
export const phaseAt = (p, t) => (t < p.zoomStart ? 'fast' : 'slow');

// ---- 재생 상태 ----
export const initial = (key) => ({ set: key, t: 0, i: 0, gap: null, playing: false, dragging: false, ended: false, pending: null });

// 어느 상태에서 바꿔도 결과가 같다: 처음, 멈춤, 끌기·타이머·틈·종료 모두 해제.
export const switchSet = (_st, key) => initial(key);

export function seekFile(p, st, i) {
  const k = Math.max(0, Math.min(p.n - 1, i));
  return { ...st, t: p.op[k], i: k, gap: null, playing: false, pending: null, ended: k === p.n - 1 };
}

export const seekOp = (p, st, dh) => seekFile(p, st, nearestIdx(p, st.t + dh * 3600));

export function gapState(p, st, g) {
  return { ...st, t: p.op[g.after + 1], i: g.after, gap: g, playing: false, pending: null, ended: false };
}

export function togglePlay(p, st) {
  if (st.ended) return { ...seekFile(p, st, 0), playing: true };
  return { ...st, playing: !st.playing, dragging: false };
}

// 실제 시간 dt(초)만큼 재생을 진행한다. 멈춤 지점을 넘지 않고 그 자리에서 pending 을 건다.
export function step(p, st, dt) {
  if (!st.playing) return st;
  if (st.pending) {
    const left = st.pending.left - dt;
    if (left > 0) return { ...st, pending: { ...st.pending, left } };
    return { ...st, pending: null, gap: null, i: idxAt(p, st.t) };
  }
  let t = st.t;
  let budget = dt;
  // 빠르게 → 느리게 경계를 넘을 때 남은 시간을 새 속도로 쓴다.
  while (budget > 1e-9) {
    const rate = rateAt(p, t);
    const lim = t < p.zoomStart ? p.zoomStart : p.opEnd;
    const need = (lim - t) / rate;
    if (need >= budget) { t += budget * rate; budget = 0; } else { t = lim; budget -= need; if (t >= p.opEnd) break; }
  }
  const stop = p.stops.find((s) => s.at > st.t && s.at <= t);
  if (stop) {
    return { ...st, t: stop.at, i: stop.gap ? stop.gap.after : idxAt(p, stop.at), gap: stop.gap, pending: { left: stop.dur, stop } };
  }
  if (t >= p.opEnd) return { ...st, t: p.opEnd, i: p.n - 1, playing: false, ended: true, gap: null };
  return { ...st, t, i: idxAt(p, t) };
}

// ---- 장면 ----
export const SCENES = ['s1-open', 's1-gap', 's1-b4-on', 's1-b4-off', 's1-end', 's2-end', 's3-4448', 's3-end'];

export function sceneState(prep, name) {
  const key = `set${name[1]}`;
  const p = prep(key);
  const st = initial(key);
  const ch8 = () => p.ep[8].r2;
  switch (name) {
    case 's1-open': return st;
    case 's1-gap': return gapState(p, st, p.set.gaps[0]);
    case 's1-b4-on': return seekFile(p, st, idxFrom(p, ch8()[0].onAt));
    case 's1-b4-off': return seekFile(p, st, idxFrom(p, ch8()[3].offAt));
    case 's3-4448': return seekFile(p, st, p.set.marks[0].i);
    default: return seekFile(p, st, p.n - 1);
  }
}

// ?scene 이 ?set 보다 우선. 모르는 값은 s1-open.
export function parseUrl(search) {
  const q = new URLSearchParams(search);
  const scene = q.get('scene');
  if (scene !== null) return { scene: SCENES.includes(scene) ? scene : 's1-open' };
  const set = q.get('set');
  if (set !== null) return ['1', '2', '3'].includes(set) ? { set: `set${set}` } : { scene: 's1-open' };
  return { scene: 's1-open' };
}
