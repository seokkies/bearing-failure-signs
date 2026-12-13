// 진짜 데이터가 없을 때 화면을 띄워 보는 목업. 모양만 맞추고 숫자는 지어낸 것이라 meta.mock 으로 표시한다.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const N = 200;

function makeSet(k, chMap, failed) {
  const dt = Array.from({ length: N - 1 }, (_, i) => (i === 60 ? 8 * 3600 : 600));
  const ch = {};
  const bearings = chMap.map((chs, j) => ({ id: `B${j + 1}`, order: j + 1, failed: failed.includes(j + 1), ch: chs }));
  for (const b of bearings) {
    for (const c of b.ch) {
      const ratio = Array.from({ length: N }, (_, i) => Math.floor(100 + (b.failed ? (i > 150 ? (i - 150) * 12 : 0) : 0) + (i % 7)));
      const r2 = b.failed ? [[120, 124], [130, 134], [140, 144], [150, 154], [180, null]] : [];
      const s5 = b.failed ? [[100, 110], [170, null]] : [];
      ch[c] = {
        ratio, max: Math.max(...ratio), sigma_thr: 120, clip: b.failed ? [190] : [], ep: { r2, s5 },
        held: {
          r2: r2.length ? { i: 180, time: '', h: 3.33, op_h: 3.33, clipped: false } : null,
          s5: s5.length ? { i: 170, time: '', h: 5.0, op_h: 5.0, clipped: false } : null,
        },
      };
    }
  }
  const judge = bearings.filter((b) => b.failed).flatMap((b) => b.ch.map((c) => ({
    bearing: b.id, ch: c, r2_held_h: 3.33, r2_held_op_h: 3.33, clipped: false, s5_held_h: 5.0, sensor_only_h: 1.67,
    verdict: 'no', n_yes: 0, verdict_acc: 'no',
  })));
  return {
    label: `세트 ${k}`, t0: '2000-01-01T00:00:00', dt, op_end_h: 0, gaps: [{ after: 60, real_h: 8 }], clip_from: null,
    bearings, marks: k === 3 ? [{ kind: 'file', i: 100, file: '', label: '' }] : [], judge, healthy_s5: null, ch,
  };
}

const data = {
  meta: { mock: true, indicator: 'mock', baseline_op_h: [12, 36], ratio_scale: 100, rules: {}, clip: {}, inputs: {} },
  sets: {
    set1: makeSet(1, [[1, 2], [3, 4], [5, 6], [7, 8]], [3, 4]),
    set2: makeSet(2, [[1], [2], [3], [4]], [1]),
    set3: makeSet(3, [[1], [2], [3], [4]], [3]),
  },
};
const out = join(ROOT, 'mock', 'twin_data.json');
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify(data));
console.log(`mock -> ${out}`);
