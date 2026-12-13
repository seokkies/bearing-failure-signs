// node --test src  (data/twin_data.json 이 있어야 돈다: export.py 를 먼저)
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';
import {
  alarmsAt, barsAt, channelView, gapState, idxFrom, initial, parseUrl, phaseAt, prepare, remain, ringOf,
  sceneState, seekFile, step, switchSet, togglePlay,
} from './play.js';

const file = new URL('../data/twin_data.json', import.meta.url);
const skip = !existsSync(file) && 'data/twin_data.json 없음';
const data = skip ? null : JSON.parse(readFileSync(file, 'utf8'));
const cache = {};
const prep = (k) => (cache[k] ??= prepare(k, data.sets[k]));
const KEYS = ['set1', 'set2', 'set3'];

test('운전 시간 끝값 = op_end_h, 틈은 600초', { skip }, () => {
  for (const k of KEYS) {
    const p = prep(k);
    assert.ok(Math.abs(p.opEnd / 3600 - data.sets[k].op_end_h) < 1e-6, k);
    for (const g of p.set.gaps) assert.equal(p.op[g.after + 1] - p.op[g.after], 600);
  }
});

test('속도: 빠르게→느리게 한 번, 40초 + 24초', { skip }, () => {
  for (const k of KEYS) {
    const p = { ...prep(k), stops: [] };
    let st = { ...initial(k), playing: true };
    let changes = 0;
    let wall = 0;
    let prev = phaseAt(p, st.t);
    while (!st.ended) {
      st = step(p, st, 0.01);
      wall += 0.01;
      const ph = phaseAt(p, st.t);
      if (ph !== prev) changes++;
      prev = ph;
    }
    assert.equal(changes, 1, k);
    assert.ok(Math.abs(wall - 64) < 0.02, `${k} ${wall}`);
    assert.ok(Math.abs(p.zoomStart / p.fastRate - 40) < 1e-9 && Math.abs(p.zoomS / p.slowRate - 24) < 1e-9);
  }
});

test('확정 시각: +29분59초 꺼짐, +30분 켜짐', { skip }, () => {
  const p = prep('set1');
  const e = p.ep[8].r2[0];
  assert.equal(alarmsAt(p, p.op[e.s] + 1799)[8].r2.on, false);
  assert.equal(alarmsAt(p, p.op[e.s] + 1800)[8].r2.on, true);
  assert.equal(alarmsAt(p, p.op[e.e] + 1799)[8].r2.on, true);
  assert.equal(alarmsAt(p, p.op[e.e] + 1800)[8].r2.on, false);
});

test('종료에서 자르기', { skip }, () => {
  const p = prep('set1');
  assert.equal(p.ep[5].r2[1].onAt, p.opEnd);
  assert.equal(alarmsAt(p, p.op[p.n - 2])[5].r2.on, false);
  assert.equal(alarmsAt(p, p.opEnd)[5].r2.on, true);
  for (const k of KEYS) {
    const q = prep(k);
    for (const c of q.chs) for (const kind of ['r2', 's5']) for (const e of q.ep[c][kind]) {
      assert.ok(e.onAt <= q.opEnd && (e.offAt === null || e.offAt <= q.opEnd));
    }
  }
});

test('자동 멈춤 목록', { skip }, () => {
  const p = prep('set1');
  const alarms = p.stops.flatMap((s) => s.items).filter((it) => it.type === 'alarm');
  assert.equal(alarms.length, 13);
  const ch8 = alarms.filter((it) => it.ch === 8 && it.kind === 'r2').map((it) => it.on);
  assert.deepEqual(ch8, [true, false, true, false, true, false, true, false]);
  for (const it of alarms) {
    assert.ok(it.kind === 'r2' ? p.bearingOf[it.ch].failed : it.on);
  }
  assert.ok(p.stops.every((s) => s.at < p.opEnd));
  const gaps = KEYS.map((k) => prep(k).stops.flatMap((s) => s.items).filter((it) => it.type === 'gap'));
  assert.deepEqual(gaps.map((g) => g.length), [11, 0, 2]);
  assert.ok(gaps.flat().every((it) => it.gap.real_h >= 6));
});

test('틈 상태: 모두 기록 없음, 막대는 그대로', { skip }, () => {
  const p = prep('set1');
  const g = p.set.gaps.find((x) => x.real_h >= 6);
  const st = gapState(p, initial('set1'), g);
  const v = channelView(p, st);
  for (const c of p.chs) {
    assert.equal(v.chans[c].noRecord, true);
    assert.equal(v.chans[c].alarms.r2.on || v.chans[c].alarms.s5.on, false);
  }
  assert.deepEqual(barsAt(p, st.t).length, barsAt(p, p.op[g.after]).length);
});

test('지난 경보 횟수와 고리', { skip }, () => {
  const p = prep('set1');
  const st = sceneState(prep, 's1-b4-off');
  const a = alarmsAt(p, st.t);
  assert.deepEqual(a[8].r2, { on: false, past: 4 });
  assert.deepEqual(a[8].s5, { on: true, past: 1 });
  const b4 = p.set.bearings.find((b) => b.order === 4);
  assert.equal(ringOf(p, a, b4, null), 'dashed');
  const z = alarmsAt(p, p.opEnd);
  assert.deepEqual([z[8].r2, z[8].s5, z[7].s5, z[7].r2], [
    { on: false, past: 4 }, { on: false, past: 2 }, { on: false, past: 3 }, { on: false, past: 0 }]);
});

test('남은 시간', { skip }, () => {
  for (const k of KEYS) {
    const p = prep(k);
    assert.equal(remain(p, p.n - 1).h, 0);
    for (const c of p.chs) {
      const held = p.set.ch[c].held.r2;
      if (held) assert.ok(Math.abs(remain(p, held.i).h - held.h) < 1e-3, `${k} ch${c}`);
    }
  }
});

test('세트 전환은 어느 상태에서나 같은 결과', { skip }, () => {
  const p = prep('set1');
  const base = initial('set1');
  const states = [
    { ...base, playing: true, t: 1000 },
    { ...base, playing: true, pending: { left: 1, stop: p.stops[0] } },
    gapState(p, base, p.set.gaps[0]),
    { ...base, dragging: true, t: 5000 },
    seekFile(p, base, p.n - 1),
  ];
  const want = { set: 'set2', t: 0, i: 0, gap: null, playing: false, dragging: false, ended: false, pending: null };
  for (const s of states) assert.deepEqual(switchSet(s, 'set2'), want);
});

test('종료 상태 드나들기', { skip }, () => {
  const p = { ...prep('set2'), stops: [] };
  let st = { ...seekFile(p, initial('set2'), p.n - 2), playing: true };
  while (!st.ended) st = step(p, st, 0.05);
  assert.equal(st.playing, false);
  assert.equal(seekFile(p, st, st.i - 1).ended, false);
  const again = togglePlay(p, st);
  assert.equal(again.i, 0);
  assert.equal(again.playing, true);
  assert.equal(idxFrom(p, p.opEnd), p.n - 1);
});

test('URL', () => {
  assert.deepEqual(parseUrl('?scene=s2-end&set=3'), { scene: 's2-end' });
  assert.deepEqual(parseUrl('?scene=zzz'), { scene: 's1-open' });
  assert.deepEqual(parseUrl('?set=9'), { scene: 's1-open' });
  assert.deepEqual(parseUrl('?set=2'), { set: 'set2' });
  assert.deepEqual(parseUrl(''), { scene: 's1-open' });
});
