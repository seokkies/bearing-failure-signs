import assert from 'node:assert/strict';
import test from 'node:test';
import { before, dayOf, hours, mult, spanDays } from './format.js';

test('배수는 소수 첫째까지 내림', () => {
  assert.equal(mult(199), '1.9');
  assert.equal(mult(200), '2.0');
  assert.equal(mult(5720), '57.2');
  assert.equal(mult(89), '0.8');
});

test('시간 수: 10 미만 소수 둘째, 10 이상 소수 첫째(경계는 반올림한 값)', () => {
  const cases = [[9.994, '9.99'], [9.996, '10.0'], [1.3333, '1.33'], [4, '4.00'], [0.4431, '0.44'], [10.54, '10.5'], [130.6814, '130.7'], [148.43, '148.4']];
  for (const [h, want] of cases) assert.equal(hours(h), want, String(h));
});

test('일째·기간·고장 X 전', () => {
  assert.equal(dayOf(0), 1);
  assert.equal(dayOf(23.99), 1);
  assert.equal(dayOf(24), 2);
  assert.equal(spanDays(827.6), '34.5');
  const T2 = 163.5;
  assert.equal(`시험 ${dayOf(72)}일째 · ${before(T2, 72)}`, '시험 4일째 · 고장 3.8일 전');
  assert.equal(`시험 ${dayOf(150)}일째 · ${before(T2, 150)}`, '시험 7일째 · 고장 13.5시간 전');
  assert.equal(before(100, 52.0001), '고장 48.0시간 전');
  assert.equal(before(100, 52), '고장 2.0일 전');
});
