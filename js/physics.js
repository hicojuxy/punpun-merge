// 胖胖果冻罐 — 8 子步丝滑纯滚动库仑物理与饱满碰撞合成求解器
// 消除切向过阻尼“粘球感”，精确耦合圆盘角速度纯滚动与防顶死点滑落助推

import { TIERS, WORLD } from './config.js?v=6';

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
    spawnScale: opts.isMerged ? 0.62 : 1,
    spawnScaleVel: opts.isMerged ? 8.2 : 0,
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
  const strength = Math.min(0.22, impactSpeed * 0.00042);
  if (strength < 0.025) return;
  if (strength > Math.abs(ball.squash)) {
    ball.squash = strength;
    ball.squashVel = 0;
    ball.squashAngle = normalAngle;
  }
  if (impactSpeed > 340 && ball.happyTimer <= 0) {
    ball.shockTimer = Math.max(ball.shockTimer, 0.28);
  }
}

function clampWallAndFloorPosition(b, leftWall, rightWall, floorY) {
  if (b.x - b.radius < leftWall) b.x = leftWall + b.radius;
  if (b.x + b.radius > rightWall) b.x = rightWall - b.radius;
  if (b.y + b.radius > floorY) b.y = floorY - b.radius;
}

export function stepPhysics(game, dt) {
  const balls = game.balls;
  const subDt = dt / WORLD.SUB_STEPS;
  const leftWall = WORLD.WALL_PAD;
  const rightWall = WORLD.WIDTH - WORLD.WALL_PAD;
  const floorY = WORLD.HEIGHT - WORLD.FLOOR_PAD;
  const mergePad = WORLD.MERGE_PAD ?? 2.6;
  const simultaneousPad = 5.2;

  // 收集本帧内所有同时接触的同级球无向图边，本帧结束按连通分量一次性整组消除合成（支持 3 球及以上同消！）
  const sameTierAdj = new Map();
  const linkSameTier = (u, v) => {
    if (!sameTierAdj.has(u)) sameTierAdj.set(u, new Set());
    if (!sameTierAdj.has(v)) sameTierAdj.set(v, new Set());
    sameTierAdj.get(u).add(v);
    sameTierAdj.get(v).add(u);
  };
  let maxImpact = 0;

  const airDrag = Math.pow(WORLD.AIR_DAMPING, 1);
  const floorRollDecay = 1 - 0.36 * subDt; // 地板滚动每秒仅轻衰减 36%，顺畅滚向同级球

  for (let step = 0; step < WORLD.SUB_STEPS; step++) {
    // 1. 积分移动与墙体/地板清脆反弹
    for (let i = 0; i < balls.length; i++) {
      const b = balls[i];
      if (b.merging) continue;

      b.vy += WORLD.GRAVITY * subDt;

      b.vx *= airDrag;
      b.vy *= airDrag;
      b.angVel *= 1 - 0.25 * subDt;

      b.x += b.vx * subDt;
      b.y += b.vy * subDt;
      b.angle += b.angVel * subDt;

      // 仅当球几乎完全停稳时才做极轻柔回正，滚动途中绝不扯后腿
      const speedSq = b.vx * b.vx + b.vy * b.vy;
      if (speedSq < 120 && Math.abs(b.angVel) < 0.7) {
        b.angVel -= Math.sin(b.angle) * WORLD.UPRIGHT_TORQUE * subDt;
      }

      // 左墙（极低壁面切向阻力，球贴墙下落不挂壁）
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
      // 地板（纯滚动角速度同步 + 极低滚动摩擦，落地后顺滑滚开）
      if (b.y + b.radius > floorY) {
        const impact = Math.abs(b.vy);
        b.y = floorY - b.radius;
        if (b.vy > 0) {
          const rest = impact > 55 ? WORLD.RESTITUTION : 0;
          b.vy = -b.vy * rest;
          b.vx *= floorRollDecay;
          if (Math.abs(b.vx) < 3.5 && impact < 25) {
            b.vx = 0;
            b.angVel *= 0.85;
          } else {
            // 接触罐底自然转为纯滚动角速度 w = vx / r
            const targetW = b.vx / b.radius;
            b.angVel += (targetW - b.angVel) * Math.min(1, 14 * subDt);
          }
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

    // 2. 球体间无粘滞纯滚动碰撞求解与同级亲和合成检测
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

        // 同级球接触：记录接触图边且不在第 1 个子步提前冻结或弹开，确保同一帧内一球落入两球夹缝时能同时碰掉两侧同级球！
        if (a.tierIndex === b.tierIndex) {
          const mergeDist = minDist + mergePad;
          if (distSq <= mergeDist * mergeDist) {
            linkSameTier(a, b);
          }
          continue;
        }

        if (distSq >= minDist * minDist) continue;

        let dist = Math.sqrt(distSq);
        if (dist < 0.001) {
          dx = (a.id < b.id ? 1 : -1) * 0.08;
          dy = -0.06;
          dist = Math.hypot(dx, dy);
        }

        // n 从 a 指向 b
        const nx = dx / dist;
        const ny = dy / dist;
        const overlap = minDist - dist;

        const invMassA = 1 / a.mass;
        const invMassB = 1 / b.mass;
        const invMassSum = invMassA + invMassB;

        // 高刚度位置分离 (0.96)，保证碰撞体积饱满扎实不穿插
        const sep = overlap * 0.96;
        a.x -= nx * sep * (invMassA / invMassSum);
        a.y -= ny * sep * (invMassA / invMassSum);
        b.x += nx * sep * (invMassB / invMassSum);
        b.y += ny * sep * (invMassB / invMassSum);

        // 防粘球冰面级顺滑滚落助推：只要上球落在下球上半球面 (|ny| > 0.36)，顺切线方向干脆利落滑入低处空隙
        const absNy = Math.abs(ny);
        if (absNy > 0.36) {
          const upper = ny > 0 ? a : b;
          const lower = ny > 0 ? b : a;
          if (Math.abs(upper.vx - lower.vx) < 175) {
            let dir = Math.sign(upper.x - lower.x);
            if (dir === 0) dir = upper.id % 2 === 0 ? 1 : -1;
            if (upper.x - upper.radius < leftWall + 14) dir = 1;
            else if (upper.x + upper.radius > rightWall - 14) dir = -1;
            const slideBoost = absNy > 0.78 ? 1580 : 880;
            upper.vx += dir * slideBoost * subDt;
          }
        }

        // 法向相对速度冲量
        const rvx = b.vx - a.vx;
        const rvy = b.vy - a.vy;
        const velAlongNormal = rvx * nx + rvy * ny;

        if (velAlongNormal < 0) {
          const impact = -velAlongNormal;
          const restitution = impact > 45 ? WORLD.RESTITUTION : 0.08;
          const jImpulse = (-(1 + restitution) * velAlongNormal) / invMassSum;

          a.vx -= jImpulse * nx * invMassA;
          a.vy -= jImpulse * ny * invMassA;
          b.vx += jImpulse * nx * invMassB;
          b.vy += jImpulse * ny * invMassB;

          // 真·圆盘纯滚动库仑切向摩擦：计算接触表面真实滑移速度（含双方角速度线速度分量）
          // 当球已处于顺滑纯滚动时 slipVel = 0，切向阻力为 0，球在重力下飞快顺斜面滚落！
          const tx = -ny;
          const ty = nx;
          const slipVel = rvx * tx + rvy * ty - a.angVel * a.radius - b.angVel * b.radius;

          // 实心圆盘 I = 0.5 * m * r^2 -> 切向有效质量倒数 = 3 * invMassSum
          const rawJt = -slipVel / (3 * invMassSum);
          const maxJt = jImpulse * WORLD.FRICTION;
          const jt = Math.max(-maxJt, Math.min(maxJt, rawJt));

          a.vx -= jt * tx * invMassA;
          a.vy -= jt * ty * invMassA;
          b.vx += jt * tx * invMassB;
          b.vy += jt * ty * invMassB;

          // 2D (X右, Y下) 顺时针正角速度叉积：tau_A = (r_a * n) x (-jt * t) = -jt * r_a；tau_B = (-r_b * n) x (jt * t) = -jt * r_b
          a.angVel -= (2 * jt) / (a.mass * a.radius);
          b.angVel -= (2 * jt) / (b.mass * b.radius);

          const normalAngle = Math.atan2(ny, nx);
          triggerSquash(a, normalAngle, impact);
          triggerSquash(b, normalAngle, impact);

          if (impact > maxImpact) maxImpact = impact;
        }
      }
    }

    // 3. 第二遍纯位置松弛修正（彻底消除多球挤压时的碰撞圈缩水感）
    for (let i = 0; i < balls.length; i++) {
      const a = balls[i];
      if (a.merging) continue;
      for (let j = i + 1; j < balls.length; j++) {
        const b = balls[j];
        if (b.merging || a.tierIndex === b.tierIndex) continue;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const minDist = a.radius + b.radius;
        const dSq = dx * dx + dy * dy;
        if (dSq > 0.0001 && dSq < minDist * minDist) {
          const d = Math.sqrt(dSq);
          const corr = ((minDist - d) / d) * 0.92;
          const imA = 1 / a.mass;
          const imB = 1 / b.mass;
          const wA = imA / (imA + imB);
          const wB = 1 - wA;
          a.x -= dx * corr * wA;
          a.y -= dy * corr * wA;
          b.x += dx * corr * wB;
          b.y += dy * corr * wB;
        }
      }
      clampWallAndFloorPosition(a, leftWall, rightWall, floorY);
    }
  }

  // 3.5 汇总本帧同级接触连通分量（支持 2 球常规合成，以及 3 球及以上同时接触整组消除合成！）
  const mergeGroups = [];
  if (sameTierAdj.size > 0) {
    // 同帧贴合容差补齐：若球 A 本帧已触发同级接触，紧贴在它外缘 (<= simultaneousPad) 的另一颗同级球也视为同时接触
    const touchedBalls = [...sameTierAdj.keys()];
    for (let i = 0; i < touchedBalls.length; i++) {
      const u = touchedBalls[i];
      for (let j = 0; j < balls.length; j++) {
        const v = balls[j];
        if (u === v || v.merging || u.tierIndex !== v.tierIndex) continue;
        const maxD = u.radius + v.radius + simultaneousPad;
        const dx = v.x - u.x;
        const dy = v.y - u.y;
        if (dx * dx + dy * dy <= maxD * maxD) {
          linkSameTier(u, v);
        }
      }
    }

    const visited = new Set();
    for (const startBall of sameTierAdj.keys()) {
      if (visited.has(startBall) || startBall.merging) continue;
      const group = [];
      const queue = [startBall];
      visited.add(startBall);

      while (queue.length > 0) {
        const curr = queue.shift();
        group.push(curr);
        const neighbors = sameTierAdj.get(curr);
        if (!neighbors) continue;
        for (const nb of neighbors) {
          if (!visited.has(nb) && !nb.merging) {
            visited.add(nb);
            queue.push(nb);
          }
        }
      }

      if (group.length >= 2) {
        for (const member of group) {
          member.merging = true;
        }
        mergeGroups.push(group);
      }
    }
  }

  // 4. 更新每颗球的果冻弹簧与鲜活表情计时器
  for (let i = 0; i < balls.length; i++) {
    const b = balls[i];
    b.age += dt;

    if (Math.abs(b.squash) > 0.0005 || Math.abs(b.squashVel) > 0.0005) {
      const stiffness = 340;
      const damping = 17;
      b.squashVel += (-stiffness * b.squash - damping * b.squashVel) * dt;
      b.squash += b.squashVel * dt;
    } else {
      b.squash = 0;
      b.squashVel = 0;
    }

    if (Math.abs(1 - b.spawnScale) > 0.002 || Math.abs(b.spawnScaleVel) > 0.01) {
      b.spawnScaleVel += ((1 - b.spawnScale) * 340 - b.spawnScaleVel * 18) * dt;
      b.spawnScale += b.spawnScaleVel * dt;
    } else {
      b.spawnScale = 1;
      b.spawnScaleVel = 0;
    }

    if (b.flashAlpha > 0) b.flashAlpha = Math.max(0, b.flashAlpha - dt * 2.8);
    if (b.happyTimer > 0) b.happyTimer = Math.max(0, b.happyTimer - dt);
    if (b.shockTimer > 0) b.shockTimer = Math.max(0, b.shockTimer - dt);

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

  return { mergeGroups, maxImpact };
}
