// 내보낸 JSON 이 문서의 숫자와 맞는지. 숫자가 바뀌면 분석 결과가 바뀐 것이니 화면 문구도 다시 본다.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';

const file = new URL('../data/twin_data.json', import.meta.url);
const skip = !existsSync(file) && 'data/twin_data.json 없음';
const data = skip ? null : JSON.parse(readFileSync(file, 'utf8'));
const KEYS = ['set1', 'set2', 'set3'];
const chans = (s) => Object.entries(s.ch).map(([c, v]) => [Number(c), v]);

test('건강한 베어링 채널에는 2배 경보가 없다', { skip }, () => {
  for (const k of KEYS) {
    const s = data.sets[k];
    for (const b of s.bearings) if (!b.failed) for (const c of b.ch) assert.deepEqual(s.ch[c].ep.r2, [], `${k} ch${c}`);
  }
});

test('유지 2배 경보 선행 시간', { skip }, () => {
  assert.equal(data.sets.set1.ch[6].held.r2.h, 10.54);
  assert.equal(data.sets.set2.ch[1].held.r2.h, 1.3333);
  assert.equal(data.sets.set3.ch[3].held.r2.h, 4.0);
});

test('세트 1 ch8·ch5 구간과 잘린 유지', { skip }, () => {
  const s = data.sets.set1;
  assert.equal(s.ch[8].ep.r2.length, 4);
  assert.ok(s.ch[8].ep.r2.every(([, e]) => e !== null));
  assert.equal(s.ch[5].ep.r2.length, 2);
  for (const k of KEYS) {
    for (const [c, v] of chans(data.sets[k])) {
      const clipped = v.held.r2?.clipped === true;
      assert.equal(clipped, k === 'set1' && c === 5, `${k} ch${c}`);
    }
  }
});

test('held 가 있음 = 마지막 구간이 끝까지', { skip }, () => {
  for (const k of KEYS) {
    for (const [c, v] of chans(data.sets[k])) {
      for (const kind of ['r2', 's5', 'acc5']) {
        const open = v.ep[kind].length > 0 && v.ep[kind].at(-1)[1] === null;
        assert.equal(v.held[kind] !== null, open, `${k} ch${c} ${kind}`);
      }
    }
  }
});

test('잘린 파일 수와 시작', { skip }, () => {
  const s1 = data.sets.set1;
  assert.deepEqual([s1.ch[5].clip.length, s1.ch[6].clip.length], [3, 1]);
  assert.equal(data.sets.set2.ch[1].clip.length, 2);
  assert.equal(data.sets.set3.ch[3].clip.length, 4);
  assert.deepEqual(KEYS.map((k) => data.sets[k].clip_from), [2152, 975, 6316]);
  for (const k of KEYS) {
    const total = chans(data.sets[k]).reduce((a, [, v]) => a + v.clip.length, 0);
    assert.equal(total, { set1: 4, set2: 2, set3: 4 }[k], k);
  }
});

test('4,448번째 파일 표시', { skip }, () => {
  assert.equal(data.sets.set3.marks[0].i, 4447);
});

test('성적표 값', { skip }, () => {
  const s = data.score;
  assert.deepEqual(Object.keys(s).sort(), ['cost', 's1b3', 's1b4', 's2b1', 's3b3']);
  const keys = ['s1b3', 's1b4', 's2b1', 's3b3'];
  assert.deepEqual(keys.map((k) => (s[k].r2.at_end ? s[k].r2.held_h : null)), [10.54, null, 1.3333, 4.0]);
  assert.deepEqual(keys.map((k) => s[k].s5acc.held_h), [45.4756, 130.6814, 74.8333, 59.1667]);
  assert.deepEqual(keys.map((k) => (s[k].s5vel.at_end ? s[k].s5vel.held_h : null)), [12.2067, null, 2.0, 23.5]);
  assert.deepEqual([s.s1b4.r2.n_ep, s.s1b4.r2.first_h], [4, 93.55]);
  assert.deepEqual([s.s2b1.n_late, s.s3b3.n_late], [4, 3]);
  assert.equal(s.s1b3.only_ch, 6);
  assert.deepEqual(s.cost, { r2_fa: 0, acc_fa: { set3: { k3: 27, k5: 2, k8: 1 } }, healthy_acc_h: [12.54, 46.67] });
});

test('모양', { skip }, () => {
  assert.deepEqual(KEYS.map((k) => Object.keys(data.sets[k].ch).length), [8, 4, 4]);
  for (const k of KEYS) {
    const s = data.sets[k];
    const n = s.dt.length + 1;
    for (const [, v] of chans(s)) {
      assert.equal(v.ratio.length, n);
      assert.ok(v.ratio.every(Number.isInteger));
    }
  }
});

// 기록 끝 상태 칸에 나오는 값. 화면과 같은 함수(bearingAt·mult·hours)로 만든다.
test('기록 끝 값 표', { skip }, async () => {
  const { prepare, bearingAt, refOf } = await import('./play.js');
  const { mult, hours } = await import('./format.js');
  const W = { risk: '위험', warn: '주의', ok: '정상' };
  const row = (k, n) => {
    const set = data.sets[k];
    const p = prepare(set);
    const b = set.bearings[n - 1];
    const st = bearingAt(p, b, p.n - 1);
    const rf = bearingAt(p, refOf(set, b), p.n - 1);
    const on = (h) => (h === null ? '꺼짐' : hours(h));
    const m = (s) => mult(s.ratio) + (s.clipped ? '+' : '');
    return [W[st.state], m(st), on(st.feelH), m(rf), on(st.sensorH)].join(' ');
  };
  const want = {
    'set1 1': '정상 0.8 꺼짐 3.5 꺼짐',
    'set1 2': '주의 0.9 꺼짐 3.5 12.5',
    'set1 3': '위험 3.5 10.5 0.9 34.8',
    'set1 4': '주의 1.8 꺼짐 0.9 130.7',
    'set2 1': '위험 3.0 1.33 1.2 74.8',
    'set2 2': '주의 1.1 꺼짐 3.0 25.2',
    'set2 3': '주의 1.2 꺼짐 3.0 13.8',
    'set2 4': '주의 1.1 꺼짐 3.0 46.7',
    'set3 1': '주의 1.2 꺼짐 57.2+ 18.3',
    'set3 2': '주의 1.2 꺼짐 57.2+ 26.8',
    'set3 3': '위험 57.2+ 4.00 1.2 59.2',
    'set3 4': '주의 1.1 꺼짐 57.2+ 29.2',
  };
  for (const [key, w] of Object.entries(want)) {
    const [k, n] = key.split(' ');
    assert.equal(row(k, Number(n)), w, key);
  }
});

test('세트 단추 글은 데이터와 맞는다(기간·고장 베어링·불확실)', { skip }, async () => {
  const { setNote } = await import('./ui/nav.js');
  const { spanDays } = await import('./format.js');
  const got = KEYS.map((k) => setNote(data.sets[k], data.sets[k].dt.reduce((a, d) => a + d, 0) / 3600));
  assert.deepEqual(got, ['34.5일 · 베어링 3 불확실 · 4', '6.8일 · 베어링 1 불확실', '44.7일 · 베어링 3 불확실']);
  KEYS.forEach((k, j) => {
    const s = data.sets[k];
    const T0 = s.dt.reduce((a, d) => a + d, 0) / 3600;
    const note = got[j];
    assert.ok(note.startsWith(`${spanDays(T0)}일`), note);
    for (const b of s.bearings.filter((x) => x.failed)) {
      const n = s.bearings.indexOf(b) + 1;
      const split = new Set(s.judge.filter((r) => r.bearing === b.id).map((r) => r.verdict)).size > 1;
      const own = s.judge.find((r) => r.bearing === b.id && r.ch === b.show);
      assert.ok(new RegExp(`(베어링 |· )${n}(?![0-9])`).test(note), `${k} ${n}`);
      if (split) assert.ok(note.includes(`베어링 ${n} 불확실`), `${k} ${n}`);
      else assert.ok(own, `${k} ${n}`);
    }
  });
});
