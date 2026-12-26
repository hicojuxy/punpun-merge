import test from 'node:test';
import assert from 'node:assert/strict';
import { ACHIEVEMENTS, MODES, claim, cleanStats, clockText, dayKey, freshStats, seededAt } from '../js/modes.js';

test('每日挑战：同一天顺序固定，换一天就变，数值均匀', () => {
  const a = Array.from({ length: 200 }, (_, i) => seededAt('2026-12-26', i));
  assert.deepEqual(a, Array.from({ length: 200 }, (_, i) => seededAt('2026-12-26', i)));
  assert.notDeepEqual(a, Array.from({ length: 200 }, (_, i) => seededAt('2026-12-27', i)));
  assert.ok(a.every((v) => v >= 0 && v < 1));
  const many = Array.from({ length: 20000 }, (_, i) => seededAt('2026-12-26', i));
  for (let k = 0; k < 10; k++) {
    const share = many.filter((v) => Math.floor(v * 10) === k).length / many.length;
    assert.ok(Math.abs(share - 0.1) < 0.012, `第 ${k} 段占了 ${share}`);
  }
});

test('日期按本地时间算，倒计时写法正确', () => {
  assert.equal(dayKey(new Date(2026, 0, 5, 0, 30)), '2026-01-05');
  assert.deepEqual([180, 61, 59.2, 0.4, 0, -3].map(clockText), ['3:00', '1:01', '1:00', '0:01', '0:00', '0:00']);
});

test('成就只发一次，坏掉的存档能修好', () => {
  const s = freshStats();
  s.merges = 100;
  assert.deepEqual(claim(s, { best: 0, emperors: 0 }).map((a) => a.id), ['merge100']);
  assert.equal(claim(s, { best: 0, emperors: 0 }).length, 0);
  assert.equal(new Set(ACHIEVEMENTS.map((a) => a.id)).size, ACHIEVEMENTS.length);
  const fixed = cleanStats({ merges: 'x', drops: -4, earned: ['merge100', '乱写'], lastDaily: 5 });
  assert.deepEqual([fixed.merges, fixed.drops, fixed.earned, fixed.lastDaily], [0, 0, ['merge100'], '']);
  assert.deepEqual(cleanStats(null), freshStats());
  assert.equal(MODES.rush.limit, 180);
});
