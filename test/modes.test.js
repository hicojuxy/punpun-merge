import test from 'node:test';
import assert from 'node:assert/strict';
import { ACHIEVEMENTS, MODES, claim, cleanStats, clockText, dayKey, freshStats, seededAt } from '../js/modes.js';
import { canUpgradeTier, TIERS, WORLD } from '../js/config.js';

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

test('11 阶球体尺寸与容器比例：双 10 级可并排落底，11 级本尊不卡侧道且水位宽裕', () => {
  const innerW = WORLD.WIDTH - WORLD.WALL_PAD * 2;
  const safeH = WORLD.HEIGHT - WORLD.FLOOR_PAD - WORLD.DANGER_Y;
  for (let i = 1; i < TIERS.length; i++) {
    assert.ok(TIERS[i].radius > TIERS[i - 1].radius, `Lv.${i + 1} 半径应大于 Lv.${i}`);
  }
  const lv9 = TIERS[8];
  const lv10 = TIERS[9];
  const lv11 = TIERS[10];
  // 两颗 Lv.10 酷胖哥可并排躺在罐底相碰合出大胖胖
  assert.ok(lv10.radius * 4 < innerW, '两颗 Lv.10 直径之和应小于罐子内宽');
  // Lv.11 胖胖本尊贴边时，侧面通道足以让 Lv.9 纸箱胖顺滑落底不卡半腰
  assert.ok(lv11.radius * 2 + lv9.radius * 2 < innerW, 'Lv.11 与 Lv.9 应能并排落底不卡缝');
  // Lv.11 躺底后上方仍留有超过 54% 的充裕安全高度，不会刚合出就顶到危险水位
  assert.ok(safeH - lv11.radius * 2 >= safeH * 0.54, 'Lv.11 躺底后上方安全水位应充裕');
});

test('进化逗猫棒平衡上限：仅 1~6 级可用，7 级（三花麻薯猫）及以上球全部禁用', () => {
  assert.equal(WORLD.UPGRADE_MAX_LEVEL, 6);
  for (let i = 0; i < TIERS.length; i++) {
    const lv = TIERS[i].level;
    if (lv < 7) {
      assert.equal(canUpgradeTier(i), true, `Lv.${lv} 应允许使用进化棒`);
    } else {
      assert.equal(canUpgradeTier(i), false, `Lv.${lv}（7级及以上）不应允许使用进化棒`);
    }
  }
  assert.equal(canUpgradeTier(-1), false);
  assert.equal(canUpgradeTier(99), false);
});
