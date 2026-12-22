// 진짜 데이터가 없을 때 화면을 띄워 보는 목업. 모양만 맞추고 숫자는 지어낸 것이라 meta.mock 으로 표시한다.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const N = 400;

function makeSet(k, chMap, failed) {
  const dt = Array.from({ length: N - 1 }, (_, i) => (i === 60 ? 8 * 3600 : 600));
  const ch = {};
  const bearings = chMap.map((chs, j) => ({ id: `b${j + 1}`, order: j + 1, failed: failed.includes(j + 1), ch: chs, show: chs.at(-1) }));
  for (const b of bearings) {
    for (const c of b.ch) {
      const ratio = Array.from({ length: N }, (_, i) => Math.floor(100 + (b.failed && i > 330 ? (i - 330) * 8 : 0) + (i % 7)));
      const r2 = b.failed ? [[360, null]] : [];
      const acc5 = b.failed ? [[300, null]] : [];
      ch[c] = {
        ratio, max: Math.max(...ratio), sigma_thr: 120, clip: [], ep: { r2, s5: [], acc5 },
        held: {
          r2: r2.length ? { i: 360, h: 6.5, op_h: 6.5, clipped: false } : null,
          s5: null,
          acc5: acc5.length ? { i: 300, h: 16.5, op_h: 16.5 } : null,
        },
      };
    }
  }
  const judge = bearings.filter((b) => b.failed).flatMap((b) => b.ch.map((c) => ({
    bearing: b.id, ch: c, r2_held_h: 6.5, r2_held_op_h: 6.5, clipped: false, s5_held_h: null, sensor_only_h: null,
    verdict: 'split', n_yes: 5, verdict_acc: 'no',
  })));
  const healthy = bearings.find((b) => !b.failed).show;
  const bad = bearings.find((b) => b.failed).show;
  return {
    label: `세트 ${k}`, t0: '', dt, op_end_h: 0, gaps: [{ after: 60, real_h: 8 }], clip_from: null,
    bearings, marks: [], judge, healthy_s5: null, ch, ref: { healthy, failed: bad }, base_i: 150,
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
