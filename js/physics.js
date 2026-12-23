// 胖胖果冻罐 — 8 子步高精度果冻物理与碰撞合成求解器

import { TIERS, WORLD } from './config.js?v=4';

let nextBallId = 1;

export function createBall(tierIndex, x, y, opts = {}) {
  const tier = TIERS[tierIndex];
  const r = tier.radius;
  return {
    id: opts.id || nextBallId++,
    tierIndex,
    x,
    y,
    vx: opts.vx || 0,
    vy: opts.vy || 0,
    angle: opts.angle || (Math.random() - 0.5) * 0.22,
    angVel: opts.angVel || 0,
    radius: r,
    mass: r * r * 0.01,
    // Q 弹果冻弹簧状态
    squash: opts.squash || 0,
    squashVel: opts.squashVel || 0,
    squashAngle: opts.squashAngle || Math.PI / 2,
    spawnScale: opts.isMerged ? 0.58 : 1,
    spawnScaleVel: opts.isMerged ? 7.8 : 0,
    flashAlpha: opts.isMerged ? 0.72 : 0,
    // 表情与状态机
    age: opts.age || 0,
    blinkCooldown: 1.5 + Math.random() * 4.2,
    blinkDur: 0,
    happyTimer: opts.isMerged ? 1.15 : 0,
    shockTimer: 0,
    inDanger: false,
    merging: false,
  };
}

export function triggerSquash(ball, normalAngle, impactSpeed) {
  const strength = Math.min(0.24, impactSpeed * 0.00048);
  if (strength < 0.025) return;
  if (strength > Math.abs(ball.squash)) {
    ball.squash = strength;
    ball.squashVel = 0;
    ball.squashAngle = normalAngle;
  }
  if (impactSpeed > 310 && ball.happyTimer <= 0) {
    ball.shockTimer = Math.max(ball.shockTimer, 0.28);
  }
}

export function stepPhysics(game, dt) {
  const balls = game.balls;
  const subDt = dt / WORLD.SUB_STEPS;
  const leftWall = WORLD.WALL_PAD;
  const rightWall = WORLD.WIDTH - WORLD.WALL_PAD;
  const floorY = WORLD.HEIGHT - WORLD.FLOOR_PAD;

  // 收集本帧发生的同级合并事件与碰撞声强
  const mergePairs = [];
  let maxImpact = 0;

  // 箱体「颠一颠」惯性力场
  let shakeAccelX = 0;
  let shakeAccelY = 0;
  if (game.shakeTimer > 0) {
    const phase = (0.58 - game.shakeTimer) * 38;
    shakeAccelX = Math.cos(phase) * 2650;
    shakeAccelY = -Math.abs(Math.sin(phase * 0.7)) * 980;
  }

  for (let step = 0; step < WORLD.SUB_STEPS; step++) {
    // 1. 积分移动与墙体约束
    for (let i = 0; i < balls.length; i++) {
      const b = balls[i];
      if (b.merging) continue;

      b.vy += (WORLD.GRAVITY + shakeAccelY) * subDt;
      b.vx += shakeAccelX * subDt;

      b.vx *= WORLD.AIR_DAMPING;
      b.vy *= WORLD.AIR_DAMPING;
      b.angVel *= 0.992;

      b.x += b.vx * subDt;
      b.y += b.vy * subDt;
      b.angle += b.angVel * subDt;

      // 轻柔不倒翁回正力矩（当滚动较慢时慢慢把猫脸扶正到自然角度）
      if (Math.abs(b.angVel) < 3.5) {
        b.angVel -= Math.sin(b.angle) * WORLD.UPRIGHT_TORQUE * subDt;
      }

      // 左墙
      if (b.x - b.radius < leftWall) {
        const impact = Math.abs(b.vx);
        b.x = leftWall + b.radius;
        if (b.vx < 0) {
          b.vx = -b.vx * WORLD.RESTITUTION;
          triggerSquash(b, 0, impact);
          if (impact > maxImpact) maxImpact = impact;
        }
      }
      // 右墙
      if (b.x + b.radius > rightWall) {
        const impact = Math.abs(b.vx);
        b.x = rightWall - b.radius;
        if (b.vx > 0) {
          b.vx = -b.vx * WORLD.RESTITUTION;
          triggerSquash(b, 0, impact);
          if (impact > maxImpact) maxImpact = impact;
        }
      }
      // 地板
      if (b.y + b.radius > floorY) {
        const impact = Math.abs(b.vy);
        b.y = floorY - b.radius;
        if (b.vy > 0) {
          b.vy = -b.vy * WORLD.RESTITUTION;
          // 地面滚动摩擦
          b.vx *= 0.985;
          b.angVel = b.angVel * 0.9 + (b.vx / b.radius) * 0.1;
          triggerSquash(b, Math.PI / 2, impact);
          if (impact > maxImpact) maxImpact = impact;
        }
      }
      // 顶部防飞出软限位
      if (b.y - b.radius < -80) {
        b.y = -80 + b.radius;
        if (b.vy < 0) b.vy = 0;
      }
    }

    // 2. 球体间碰撞求解与同级合成检测
    for (let i = 0; i < balls.length; i++) {
      const a = balls[i];
      if (a.merging) continue;

      for (let j = i + 1; j < balls.length; j++) {
        const b = balls[j];
        if (b.merging) continue;

        let dx = b.x - a.x;
        let dy = b.y - a.y;
        const minDist = a.radius + b.radius;
        const distSq = dx * dx + dy * dy;

        if (distSq >= minDist * minDist) continue;

        // 同级接触 -> 立即标记合并！
        if (a.tierIndex === b.tierIndex) {
          a.merging = true;
          b.merging = true;
          mergePairs.push([a, b]);
          break;
        }

        let dist = Math.sqrt(distSq);
        if (dist < 0.001) {
          dx = (Math.random() - 0.5) * 0.1 || 0.05;
          dy = -0.05;
          dist = Math.hypot(dx, dy);
        }

        const nx = dx / dist;
        const ny = dy / dist;
        const overlap = minDist - dist;

        // 按质量反比分离穿透
        const invMassA = 1 / a.mass;
        const invMassB = 1 / b.mass;
        const invMassSum = invMassA + invMassB;

        const sepFactor = 0.86;
        a.x -= nx * overlap * (invMassA / invMassSum) * sepFactor;
        a.y -= ny * overlap * (invMassA / invMassSum) * sepFactor;
        b.x += nx * overlap * (invMassB / invMassSum) * sepFactor;
        b.y += ny * overlap * (invMassB / invMassSum) * sepFactor;

        // 相对速度冲量响应
        const rvx = b.vx - a.vx;
        const rvy = b.vy - a.vy;
        const velAlongNormal = rvx * nx + rvy * ny;

        if (velAlongNormal < 0) {
          const impact = -velAlongNormal;
          const restitution = impact > 85 ? WORLD.RESTITUTION : 0.04;
          const jImpulse = (-(1 + restitution) * velAlongNormal) / invMassSum;

          const impulseX = jImpulse * nx;
          const impulseY = jImpulse * ny;

          a.vx -= impulseX * invMassA;
          a.vy -= impulseY * invMassA;
          b.vx += impulseX * invMassB;
          b.vy += impulseY * invMassB;

          // 切向摩擦与真实滚动角速度传递
          const tx = -ny;
          const ty = nx;
          const velAlongTangent = rvx * tx + rvy * ty;
          const jt = (-velAlongTangent * WORLD.FRICTION) / invMassSum;

          a.vx -= jt * tx * invMassA;
          a.vy -= jt * ty * invMassA;
          b.vx += jt * tx * invMassB;
          b.vy += jt * ty * invMassB;

          a.angVel -= (jt / (a.mass * a.radius)) * 1.4;
          b.angVel += (jt / (b.mass * b.radius)) * 1.4;

          // 触发双方果冻挤压形变
          const normalAngle = Math.atan2(ny, nx);
          triggerSquash(a, normalAngle, impact);
          triggerSquash(b, normalAngle, impact);

          if (impact > maxImpact) maxImpact = impact;
        }
      }
    }
  }

  // 3. 更新每颗球的果冻弹簧与鲜活表情计时器
  for (let i = 0; i < balls.length; i++) {
    const b = balls[i];
    b.age += dt;

    // 阻尼谐振果冻回弹
    if (Math.abs(b.squash) > 0.0005 || Math.abs(b.squashVel) > 0.0005) {
      const stiffness = 290;
      const damping = 15;
      b.squashVel += (-stiffness * b.squash - damping * b.squashVel) * dt;
      b.squash += b.squashVel * dt;
    } else {
      b.squash = 0;
      b.squashVel = 0;
    }

    // 诞生放大 Q 弹回弹 (0.58 -> 1.18 -> 1.0)
    if (Math.abs(1 - b.spawnScale) > 0.002 || Math.abs(b.spawnScaleVel) > 0.01) {
      b.spawnScaleVel += ((1 - b.spawnScale) * 320 - b.spawnScaleVel * 17) * dt;
      b.spawnScale += b.spawnScaleVel * dt;
    } else {
      b.spawnScale = 1;
      b.spawnScaleVel = 0;
    }

    if (b.flashAlpha > 0) b.flashAlpha = Math.max(0, b.flashAlpha - dt * 2.8);
    if (b.happyTimer > 0) b.happyTimer = Math.max(0, b.happyTimer - dt);
    if (b.shockTimer > 0) b.shockTimer = Math.max(0, b.shockTimer - dt);

    // 自然眨眼
    if (b.blinkDur > 0) {
      b.blinkDur -= dt;
    } else {
      b.blinkCooldown -= dt;
      if (b.blinkCooldown <= 0) {
        b.blinkDur = 0.13;
        b.blinkCooldown = 2.4 + Math.random() * 4.5;
      }
    }
  }

  return { mergePairs, maxImpact };
}
