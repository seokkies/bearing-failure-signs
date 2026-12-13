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
      for (const kind of ['r2', 's5']) {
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
