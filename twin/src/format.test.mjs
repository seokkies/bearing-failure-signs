import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { addSec, bandName, hours, opNote, ratioText, speedNum, verdictWord } from './format.js';
import { cardLines } from './ui/card.js';

test('배율과 띠 경계', () => {
  assert.equal(ratioText(199), '1.99배');
  assert.equal(ratioText(200), '2.00배');
  assert.equal(ratioText(5720), '57.20배');
  assert.deepEqual([149, 150, 199, 200, 249, 250].map(bandName),
    ['1.5배 미만', '1.5배 이상', '1.5배 이상', '2배 이상', '2배 이상', '2.5배 이상']);
});

test('시간 표기', () => {
  const cases = [[9.994, '9.99'], [9.996, '10.0'], [99.96, '100'], [1.3333, '1.33'], [10.54, '10.5'], [0.4431, '0.44'], [3.6097, '3.61'], [148.43, '148']];
  for (const [h, want] of cases) assert.equal(hours(h), want, String(h));
  assert.equal(opNote(10.54, 3.6097), '(운전 3.61시간)');
  assert.equal(opNote(1.3333, 1.3333), '');
});

test('판정 낱말, 속도, 날짜', () => {
  assert.equal(verdictWord('yes'), '있었다');
  assert.equal(verdictWord('split', 6), '갈림(10조합 중 6조합에서 있었다)');
  assert.equal(verdictWord('no'), '없었다');
  assert.equal(speedNum(8.3333), '8.3');
  assert.equal(speedNum(0.5), '0.5');
  assert.equal(speedNum(1.25), '1.25');
  assert.equal(addSec('2003-10-31T23:59:00', 120), '2003-11-01T00:01:00');
});

const file = new URL('../data/twin_data.json', import.meta.url);
const skip = !existsSync(file) && 'data/twin_data.json 없음';

test('카드 글', { skip }, () => {
  const data = JSON.parse(readFileSync(file, 'utf8'));
  const s1 = cardLines(data.sets.set1).map((l) => l.text);
  assert.ok(s1.includes('베어링 3  ch6 있었다 · ch5 없었다'));
  assert.ok(s1.includes('가속도 RMS 로 재면 모두 없었다'));
  assert.ok(s1.some((t) => t.includes('잘린 파일에서 켜짐')));
  for (const k of ['set1', 'set2', 'set3']) {
    for (const t of cardLines(data.sets[k]).map((l) => l.text)) {
      if (t.includes('센서만 알던 기간')) assert.ok(t.includes('속도 RMS'), t);
    }
  }
  // 문서에 적은 세트 1 카드 전문과 같아야 한다
  assert.deepEqual(s1, [
    '세트 1 종료 정리',
    '베어링 3 · 고장(시험 뒤 확인)',
    'ch6  2배 경보 종료 10.5시간 전부터 유지(운전 3.61시간)',
    '센서만 알던 기간 1.67시간(속도 RMS 통계 경보 기준)',
    'ch5  2배 경보 종료 0.44시간 전, 잘린 파일에서 켜짐',
    '베어링 4 · 고장(시험 뒤 확인)',
    '종료 때 켜진 경보 없음(ch8 2배 경보 4번 켜졌다 꺼짐)',
    '건강한 베어링',
    '끝까지 유지된 통계 경보 없음',
    '보고서 판정 · 손으로 느낄 만한 변화가 있었나',
    '베어링 3  ch6 있었다 · ch5 없었다',
    '베어링 4  없었다',
    '가속도 RMS 로 재면 모두 없었다',
  ]);
});
