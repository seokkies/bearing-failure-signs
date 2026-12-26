// node --test src  (data/twin_data.json 이 있어야 돈다: export.py 를 먼저)
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { cameraAt, DEVICE_TARGET, project } from './camera.js';
import { at, bandsAt, bearingAt, holdIdx, LAST_MS, MAIN_MS, prepare, refOf, SLIDE_MS, verdictOf } from './play.js';
import { FWD_MS, look, mix, step } from './transition.js';
import { curveSvg } from './ui/curve.js';
import { hitPolygon, hull } from './ui/device.js';

const file = new URL('../data/twin_data.json', import.meta.url);
const skip = !existsSync(file) && 'data/twin_data.json 없음';
const data = skip ? null : JSON.parse(readFileSync(file, 'utf8'));
const cache = {};
const prep = (k) => (cache[k] ??= prepare(data.sets[k]));
const B = (k, n) => data.sets[k].bearings[n - 1];

test('b = 운전 36시간에 닿는 첫 기록(내보낸 base_i 와 같다)', { skip }, () => {
  for (const [k, want] of [['set1', 239], ['set2', 216], ['set3', 217]]) {
    const p = prep(k);
    assert.equal(p.b, want);
    let b = 0;
    while (p.op[b] < 36) b++;
    assert.equal(b, want, k);
  }
  assert.ok(Math.abs(prep('set1').T - 827.56) < 0.01);
});

test('재생: 14초 + 6시간 넘는 틈마다 300ms, 끝은 마지막 기록', { skip }, () => {
  assert.deepEqual(['set1', 'set2', 'set3'].map((k) => prep(k).slides.length), [11, 0, 2]);
  for (const k of ['set1', 'set2', 'set3']) {
    const p = prep(k);
    assert.equal(p.total, MAIN_MS + LAST_MS + SLIDE_MS * p.slides.length);
    assert.deepEqual(at(p, p.total), { i: p.n - 1, head: p.T, done: true });
    assert.equal(at(p, 0).i, 0);
    let prev = -1;
    for (let E = 0; E < p.total; E += 7) {
      const { i } = at(p, E);
      assert.ok(i >= prev, `${k} ${E}`);
      prev = i;
    }
  }
});

test('틈 안: 미끄러지는 동안 i 는 틈 앞 기록, 머리만 움직인다', { skip }, () => {
  const p = prep('set1');
  const sl = p.slides[0];
  const mid = at(p, sl.at + SLIDE_MS / 2);
  assert.equal(mid.i, sl.a);
  assert.ok(mid.head > p.t[sl.a] && mid.head < p.t[sl.a + 1]);
  assert.equal(at(p, sl.at + SLIDE_MS + 1).i, sl.a + 1);
});

test('틈을 다 건넌 순간 머리가 틈 앞으로 되감기지 않는다', { skip }, () => {
  const seen = [];
  for (const k of ['set1', 'set2', 'set3']) {
    const p = prep(k);
    p.slides.forEach((sl, j) => {
      seen.push(`${k} ${sl.a}`);
      const { head } = at(p, sl.at + SLIDE_MS * j + SLIDE_MS);
      assert.ok(head > p.t[sl.a + 1] - 1e-6, `${k} ${sl.a}: ${head} < ${p.t[sl.a + 1]}`);
    });
  }
  // 소수 오차가 실제로 되감기를 일으키는 틈 셋
  for (const w of ['set1 587', 'set1 892', 'set3 5935']) assert.ok(seen.includes(w), w);
});

test('짧은 구간 [1800, 1803]: 1802 에 켜져 미초과 30분이 차는 1805 에 꺼진다, 띠는 1802 부터 남는다', { skip }, () => {
  const p = prep('set1');
  const b4 = B('set1', 4);
  const st = (i) => bearingAt(p, b4, i).state;
  assert.deepEqual([1801, 1802, 1803, 1804, 1805].map(st), ['warn', 'risk', 'risk', 'risk', 'warn']);
  const has = (i) => bandsAt(p.set.ch[8].ep.r2, i, p).some((bd) => bd.seg[0] === 1800);
  assert.deepEqual([1801, 1802, 1803, 2000].map(has), [false, true, true, true]);
  const bd = bandsAt(p.set.ch[8].ep.r2, 2000, p).find((x) => x.seg[0] === 1800);
  assert.equal(bd.from, p.t[1800]);
  assert.equal(bd.to, p.t[1803]);
  assert.equal(bd.on, false);
});

test('30분은 기록 수가 아니라 운전 시간으로 센다(5분 간격이면 기록 여섯)', { skip }, () => {
  const p = prep('set1');
  // 세트 1 ch8 센서 경보 [1521, null]: 1521 부터 5분 간격이라 30분이 1526 에서 찬다
  assert.deepEqual(p.set.ch[8].ep.acc5.at(-1), [1521, null]);
  assert.equal(holdIdx(p, 1521), 1526);
  assert.ok(p.op[1526] - p.op[1521] < 0.5 && p.op[1527] - p.op[1521] >= 0.5 - 1e-9);
  assert.equal(bearingAt(p, B('set1', 4), 1525).sensorH, null);
  assert.ok(bearingAt(p, B('set1', 4), 1526).sensorH > 0);
  const q = prepare({ dt: Array(9).fill(300), gaps: [], base_i: 0 });
  assert.equal(holdIdx(q, 0), 5);
  assert.equal(holdIdx(q, 8), 9); // 마지막 기록에서 멈춘다
});

test('12시간 이하 세트: msOf(0) 은 0, 끝은 14초', () => {
  const q = prepare({ dt: Array(5).fill(600), gaps: [], base_i: 0 });
  assert.equal(q.opCut, 0);
  assert.equal(q.msOf(0), 0);
  assert.equal(q.msOf(q.opEnd), MAIN_MS + LAST_MS);
});

// 합성 세트: 10분 간격 기록 300개, b = 216, 고장 베어링 b1(센서 1) 하나
const fake = (ch1, judge) => prepare({
  dt: Array(299).fill(600), gaps: [], base_i: 216,
  ch: { 1: ch1 }, judge: [{ bearing: 'b1', ch: 1, verdict: 'no', n_yes: 0, ...judge }],
});
const fb = { id: 'b1', failed: true, show: 1 };

test('b 앞에서 끝나 뜬 적 없는 경보는 판정에서 "꺼짐"이 아니라 "켜진 적 없음"', () => {
  const p = fake({ ep: { r2: [], acc5: [[20, 25]] }, held: { r2: null, acc5: null }, ratio: [], clip: [] });
  assert.equal(bearingAt(p, fb, 216).sensorH, null);
  assert.equal(bandsAt(p.set.ch[1].ep.acc5, 299, p).length, 0);
  assert.equal(verdictOf(p, { ...fb, failed: false }).sensor, null);
  const q = fake({ ep: { r2: [], acc5: [[20, 25], [250, 260]] }, held: { r2: null, acc5: null }, ratio: [], clip: [] });
  assert.equal(verdictOf(q, { ...fb, failed: false }).sensor.h.toFixed(2), (q.T - q.t[260]).toFixed(2));
});

test('설정 0가지인데 끝에 체감 경보가 켜져 있으면 잘림·늦음으로 적는다(예외 없음)', () => {
  const ep = { r2: [[290, null]], acc5: [] };
  const v = (r2) => verdictOf(fake({ ep, held: { r2, acc5: null }, ratio: [], clip: [] }), fb).reason.kind;
  assert.equal(v({ h: 1.5, clipped: true }), 'clipped');
  assert.equal(v({ h: 1.5, clipped: false }), 'late');
  assert.equal(v(null), 'off');
  const all = verdictOf(fake({ ep, held: { r2: { h: 1.5 }, acc5: null }, ratio: [], clip: [] }, { n_yes: 10, verdict: 'yes' }), fb);
  assert.deepEqual([all.verdict, all.reason.kind], ['yes', 'all']);
});

test('b 앞에서 끝난 구간은 켜지지도 칠해지지도 않는다(세트 3 베어링 2)', { skip }, () => {
  const p = prep('set3');
  for (const i of [20, 24, 100, 216, 217, 300]) assert.equal(bearingAt(p, B('set3', 2), i).sensorH, null, String(i));
  assert.equal(bandsAt(p.set.ch[2].ep.acc5, 300, p).length, 0);
  assert.equal(bearingAt(p, B('set1', 1), 0).state, 'ok');
});

test('잘린 기록과 체감 경보: 세트 2 베어링 1 은 975 에서 같이 바뀐다', { skip }, () => {
  const p = prep('set2');
  const b1 = B('set2', 1);
  const s974 = bearingAt(p, b1, 974);
  const s975 = bearingAt(p, b1, 975);
  assert.deepEqual([s974.state, s974.feelH, s974.clipped], ['warn', null, false]);
  assert.equal(s975.state, 'risk');
  assert.equal(s975.clipped, true);
  assert.equal(s975.feelH.toFixed(2), '0.33');
  assert.equal(bandsAt(p.set.ch[1].ep.r2, 974, p).length, 0);
  assert.equal(bandsAt(p.set.ch[1].ep.r2, 975, p).length, 1);
});

test('비교 곡선(ref 는 센서 번호)', { skip }, () => {
  const ids = (k) => data.sets[k].bearings.map((b) => refOf(data.sets[k], b).id);
  assert.deepEqual(ids('set1'), ['b3', 'b3', 'b2', 'b2']);
  assert.deepEqual(ids('set2'), ['b3', 'b1', 'b1', 'b1']);
  assert.deepEqual(ids('set3'), ['b3', 'b3', 'b2', 'b3']);
  assert.throws(() => refOf({ ref: { healthy: 9, failed: 9 }, bearings: [] }, { failed: true }), /비교 베어링 없음/);
});

test('판정: 세트 1 베어링 3 은 센서끼리 갈려 불확실, 베어링 4 는 꺼진 채 징후 없음', { skip }, () => {
  const v3 = verdictOf(prep('set1'), B('set1', 3));
  assert.equal(v3.verdict, 'split');
  assert.equal(v3.reason.kind, 'sensors');
  assert.deepEqual(v3.other, { h: 0.4431, clipped: true });
  const v4 = verdictOf(prep('set1'), B('set1', 4));
  assert.equal(v4.verdict, 'no');
  assert.equal(v4.reason.kind, 'off');
  assert.equal(v4.feel.off, true);
  assert.equal(v4.feel.h.toFixed(1), '82.4');
  assert.deepEqual(verdictOf(prep('set2'), B('set2', 1)).reason, { kind: 'some', n: 6 });
  assert.equal(verdictOf(prep('set1'), B('set1', 1)).sensor, null);
});

test('카메라: 장치 화면 베어링 바닥 중심, 끝 모습은 판 가운데', () => {
  const want = [[484, 486], [710, 531.2], [935.9, 576.4], [1161.9, 621.6]];
  want.forEach(([x, y], k) => {
    const [px, py] = project([[0, 3.3, 6.6, 9.9][k], 0, 0], DEVICE_TARGET);
    assert.ok(Math.abs(px - x) < 0.6 && Math.abs(py - y) < 0.6, `${k} ${px} ${py}`);
    const c0 = cameraAt(k, 0);
    const [qx, qy] = project([[0, 3.3, 6.6, 9.9][k], 0, 0], c0.T, c0.z);
    assert.ok(c0.z === 1 && Math.abs(qx - px) < 1e-6 && Math.abs(qy - py) < 1e-6);
    const c1 = cameraAt(k, 1);
    const [cx, cy] = project([[0, 3.3, 6.6, 9.9][k], 0.86, 0], c1.T, c1.z);
    assert.ok(Math.abs(cx - 720) < 1e-6 && Math.abs(cy - 450) < 1e-6);
  });
});

test('전환 시간축과 되돌리기', () => {
  const at0 = look(0);
  const at1 = look(1);
  assert.deepEqual([at0.deviceUi, at0.canvas, at0.judge, at0.mini], [1, 1, 0, false]);
  assert.deepEqual([at1.deviceUi, at1.canvas, at1.judge, at1.mini, at1.bg], [0, 1, 1, true, 1]);
  assert.equal(look(799 / FWD_MS).mini, false);
  assert.equal(look(800 / FWD_MS).mini, true);
  assert.equal(look(700 / FWD_MS).canvas, 1 - 150 / 250);
  assert.equal(step(0, 1, 550), 0.5);
  assert.equal(step(0.5, 0, 440), 0); // 돌아갈 때는 880ms 기준
  assert.equal(step(1, 1, 16), 1);
  assert.equal(mix('#E9ECEE', '#F3F4F5', 0), '#e9ecee');
  assert.equal(mix('#E9ECEE', '#F3F4F5', 1), '#f3f4f5');
});

test('누름 영역 = 볼록 껍질, 바닥 중심을 품는다', () => {
  assert.deepEqual(hull([[0, 0], [2, 0], [1, 1], [2, 2], [0, 2]]).length, 4);
  for (let k = 0; k < 4; k++) {
    const poly = hitPolygon(k);
    const [x, y] = project([[0, 3.3, 6.6, 9.9][k], 0.5, 0], DEVICE_TARGET);
    let inside = false;
    for (let a = 0, b = poly.length - 1; a < poly.length; b = a++) {
      const [xa, ya] = poly[a];
      const [xb, yb] = poly[b];
      if ((ya > y) !== (yb > y) && x < ((xb - xa) * (y - ya)) / (yb - ya) + xa) inside = !inside;
    }
    assert.ok(inside, String(k));
  }
});

test('곡선 SVG: 숫자가 다 있고 끝에는 라벨이 붙는다', { skip }, () => {
  for (const k of ['set1', 'set2', 'set3']) {
    const p = prep(k);
    p.set.bearings.forEach((b, j) => {
      for (const i of [0, p.b, p.n - 1]) {
        const svg = curveSvg(p, b, j + 1, refOf(p.set, b), i);
        assert.ok(!/NaN|undefined|Infinity/.test(svg), `${k} b${j + 1} ${i}`);
      }
    });
  }
  const p2 = prep('set2');
  const end = curveSvg(p2, B('set2', 1), 1, B('set2', 3), p2.n - 1);
  for (const w of ['센서 경보', '체감 경보', '베어링 1', '정상 베어링', '마지막 12시간', '7일째 · 고장', '4일째']) assert.ok(end.includes(w), w);
  assert.ok(!curveSvg(p2, B('set2', 1), 1, B('set2', 3), 974).includes('체감 경보'));
  // 비교 곡선(회색)의 ▲ 는 회색이고, 본그림(960)과 확대 칸(1040~1312)의 오른쪽 끝을 넘지 않는다
  const p3 = prep('set3');
  const tri = [...curveSvg(p3, B('set3', 1), 1, B('set3', 3), p3.n - 1).matchAll(/L([\d.]+),34 Z" fill="([^"]+)"/g)];
  assert.ok(tri.length > 0 && tri.every(([, x, c]) => (+x <= 960 || (+x > 1040 && +x <= 1312)) && c === '#A3A9AE'), JSON.stringify(tri.map((m) => m.slice(1))));
  // 세트 1 은 148시간 틈 하나에만 "기록 없음"(본그림) + 확대 칸 7시간 틈
  const p1 = prep('set1');
  const s1 = curveSvg(p1, B('set1', 3), 3, B('set1', 2), p1.n - 1);
  assert.equal(s1.split('기록 없음').length - 1, 2);
});
