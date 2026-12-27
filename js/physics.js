// 胖胖果冻罐 — 8 子步高精度果冻物理、纯滚动库仑摩擦与多点支撑稳态休眠求解器
// 兼顾：单球斜坡顺滑滚落不粘滞 + 双球凹槽/墙角啮合迅速刹停零晃动 + 三球及以上同级同时接触全消

import { TIERS, WORLD } from './config.js?v=11';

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
    contacts: 0,
    lastVxSign: 0,
    oscHeat: 0,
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
  if (strength < 0.028) return;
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
  // 120fps 高刷帧 (dt <= 0.011s) 采用 5 子步即达 600Hz 物理采样率，兼顾超低 CPU 开销与 60/120Hz 完全一致的物理手感
  const subSteps = dt <= 0.011 ? 5 : WORLD.SUB_STEPS;
  const subDt = dt / subSteps;
  const leftWall = WORLD.WALL_PAD;
  const rightWall = WORLD.WIDTH - WORLD.WALL_PAD;
  const floorY = WORLD.HEIGHT - WORLD.FLOOR_PAD;
  const mergePad = WORLD.MERGE_PAD ?? 2.8;
  const collScale = WORLD.COLLISION_SCALE ?? 0.985;
  const simultaneousPad = 5.2;

  // 收集本帧内所有同时接触的同级球无向图边，本帧结束按连通分量一次性整组消除合成
  const sameTierAdj = new Map();
  const linkSameTier = (u, v) => {
    if (!sameTierAdj.has(u)) sameTierAdj.set(u, new Set());
    if (!sameTierAdj.has(v)) sameTierAdj.set(v, new Set());
    sameTierAdj.get(u).add(v);
    sameTierAdj.get(v).add(u);
  };
  let maxImpact = 0;

  // 严格帧率无关的时间指数空气阻尼（60fps 与 120fps 下滚落速度 100% 一致）
  const airDrag = Math.pow(WORLD.AIR_DAMPING, subDt * 480);
  const floorFrictionDecay = Math.max(0, 1 - 1.45 * subDt);

  for (let step = 0; step < subSteps; step++) {
    // 重置本子步支撑计数与唯一的下球法向记录
    for (let i = 0; i < balls.length; i++) {
      const b = balls[i];
      b.contacts = 0;
      b._singleSupportNx = 0;
      b._singleSupportNy = 0;
    }

    // 1. 积分移动与墙体/地板约束
    for (let i = 0; i < balls.length; i++) {
      const b = balls[i];
      if (b.merging) continue;

      b.vy += WORLD.GRAVITY * subDt;

      b.vx *= airDrag;
      b.vy *= airDrag;
      b.angVel *= 1 - 0.85 * subDt;

      b.x += b.vx * subDt;
      b.y += b.vy * subDt;
      b.angle += b.angVel * subDt;

      // 左墙
      if (b.x - b.radius < leftWall) {
        const impact = Math.abs(b.vx);
        b.x = leftWall + b.radius;
        b.contacts++;
        if (b.vx < 0) {
          b.vx = impact > 65 ? -b.vx * WORLD.RESTITUTION : 0;
          b.angVel *= 1 - 2.2 * subDt;
          triggerSquash(b, 0, impact);
          if (impact > maxImpact) maxImpact = impact;
        }
      }
      // 右墙
      if (b.x + b.radius > rightWall) {
        const impact = Math.abs(b.vx);
        b.x = rightWall - b.radius;
        b.contacts++;
        if (b.vx > 0) {
          b.vx = impact > 65 ? -b.vx * WORLD.RESTITUTION : 0;
          b.angVel *= 1 - 2.2 * subDt;
          triggerSquash(b, 0, impact);
          if (impact > maxImpact) maxImpact = impact;
        }
      }
      // 地板
      if (b.y + b.radius > floorY) {
        const impact = Math.abs(b.vy);
        b.y = floorY - b.radius;
        b.contacts++;
        if (b.vy > 0) {
          b.vy = impact > 70 ? -b.vy * WORLD.RESTITUTION : 0;
          b.vx *= floorFrictionDecay;
          if (Math.abs(b.vx) < 6 && impact < 35) {
            b.vx = 0;
            b.angVel = 0;
          } else {
            // 贴地纯滚动啮合 w = vx / r
            const targetW = b.vx / b.radius;
            b.angVel += (targetW - b.angVel) * Math.min(1, 24 * subDt);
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

    // 2. 球体间纯滚动库仑摩擦碰撞求解（无任何人为外推永动力，单球斜坡自然顺畅滚下，双球凹槽瞬间啮合稳停）
    for (let i = 0; i < balls.length; i++) {
      const a = balls[i];
      if (a.merging) continue;

      for (let j = i + 1; j < balls.length; j++) {
        const b = balls[j];
        if (b.merging) continue;

        let dx = b.x - a.x;
        let dy = b.y - a.y;
        const rawSumR = a.radius + b.radius;
        const distSq = dx * dx + dy * dy;

        if (a.tierIndex === b.tierIndex) {
          const mergeDist = rawSumR + mergePad;
          if (distSq <= mergeDist * mergeDist) {
            linkSameTier(a, b);
          }
          continue;
        }

        const minDist = rawSumR * collScale;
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

        a.contacts++;
        b.contacts++;
        if (ny > 0.25) {
          // b 在下方支撑 a
          a._singleSupportNx = -nx;
          a._singleSupportNy = ny;
        } else if (ny < -0.25) {
          // a 在下方支撑 b
          b._singleSupportNx = nx;
          b._singleSupportNy = -ny;
        }

        const invMassA = 1 / a.mass;
        const invMassB = 1 / b.mass;
        const invMassSum = invMassA + invMassB;

        const sep = overlap * 0.94;
        a.x -= nx * sep * (invMassA / invMassSum);
        a.y -= ny * sep * (invMassA / invMassSum);
        b.x += nx * sep * (invMassB / invMassSum);
        b.y += ny * sep * (invMassB / invMassSum);

        // 法向与切向冲量
        const rvx = b.vx - a.vx;
        const rvy = b.vy - a.vy;
        const velAlongNormal = rvx * nx + rvy * ny;

        if (velAlongNormal < 0) {
          const impact = -velAlongNormal;
          // 低速静压接触 (impact <= 65) 完全非弹性 (restitution = 0)，彻底杜绝微颤抖动
          const restitution = impact > 65 ? WORLD.RESTITUTION : 0;
          const jImpulse = (-(1 + restitution) * velAlongNormal) / invMassSum;

          a.vx -= jImpulse * nx * invMassA;
          a.vy -= jImpulse * ny * invMassA;
          b.vx += jImpulse * nx * invMassB;
          b.vy += jImpulse * ny * invMassB;

          // 真·实心圆盘库仑切向摩擦（黄金摩擦系数 0.20）
          // 单球斜坡上迅速进入纯滚动 (slipVel = 0)，重力驱动顺滑滚落；
          // 双球凹槽内左右接触点旋转方向互斥，库仑摩擦迅速耗散摆动动能稳稳刹停！
          const tx = -ny;
          const ty = nx;
          const slipVel = rvx * tx + rvy * ty - a.angVel * a.radius - b.angVel * b.radius;

          const rawJt = -slipVel / (3 * invMassSum);
          const maxJt = jImpulse * WORLD.FRICTION;
          const jt = Math.max(-maxJt, Math.min(maxJt, rawJt));

          a.vx -= jt * tx * invMassA;
          a.vy -= jt * ty * invMassA;
          b.vx += jt * tx * invMassB;
          b.vy += jt * ty * invMassB;

          a.angVel -= (2 * jt) / (a.mass * a.radius);
          b.angVel -= (2 * jt) / (b.mass * b.radius);

          const normalAngle = Math.atan2(ny, nx);
          triggerSquash(a, normalAngle, impact);
          triggerSquash(b, normalAngle, impact);

          if (impact > maxImpact) maxImpact = impact;
        }
      }
    }

    // 2.5 精准止晃系统：单向顺坡下落零阻碍，一旦接触爬坡 (vy < 0) 或水平左右折返立刻吸能锁稳！
    for (let i = 0; i < balls.length; i++) {
      const b = balls[i];
      if (b.merging) continue;

      if (b.contacts === 0) {
        b.oscHeat = Math.max(0, b.oscHeat - 3.0 * subDt);
        continue;
      }

      const spd = Math.hypot(b.vx, b.vy);

      // 检测接触状态下的水平左右折返（来回晃动的直接特征！）
      if (Math.abs(b.vx) > 3.5) {
        const sgn = Math.sign(b.vx);
        if (b.lastVxSign !== 0 && sgn !== b.lastVxSign) {
          b.oscHeat = Math.min(6, b.oscHeat + 1.4);
        }
        b.lastVxSign = sgn;
      }
      b.oscHeat = Math.max(0, b.oscHeat - 1.6 * subDt);

      // 1) 刚落下且孤零零正中单球极窄头顶死点 (contacts === 1, ny > 0.985) 时，轻推破缺防卡顶
      if (b.contacts === 1 && b.oscHeat < 0.5 && b._singleSupportNy > 0.985 && spd < 36) {
        let dir = Math.sign(b._singleSupportNx);
        if (dir === 0) dir = b.id % 2 === 0 ? 1 : -1;
        if (b.x - b.radius < leftWall + 18) dir = 1;
        else if (b.x + b.radius > rightWall - 18) dir = -1;
        b.vx += dir * 320 * subDt;
        continue;
      }

      // 2) 接触下球却在反向往上爬坡 (b.vy < -2)：立刻吸收爬坡动能，杜绝 U 型碗荡秋千
      if (b.vy < -2) {
        const upDecay = Math.max(0, 1 - 15.0 * subDt);
        b.vx *= upDecay;
        b.vy *= upDecay;
        b.angVel *= Math.max(0, 1 - 16.0 * subDt);
      }

      // 3) 多点支撑凹槽 (contacts >= 2) 或已出现左右折返晃动 (oscHeat >= 0.8)：快速平稳刹停
      if (b.contacts >= 2 || b.oscHeat >= 0.8) {
        const strength = (b.contacts >= 2 ? 12.0 : 0) + b.oscHeat * 9.5;
        if (spd < 130) {
          const decay = Math.max(0, 1 - strength * subDt);
          b.vx *= decay;
          if (b.vy < 20) b.vy *= decay;
          b.angVel *= Math.max(0, 1 - (strength + 6.0) * subDt);
          if (spd < 6.0 && Math.abs(b.angVel) < 0.35) {
            b.vx = 0;
            b.vy = 0;
            b.angVel = 0;
          }
        }
      } else {
        // 单向顺坡往下滚落：仅保留温润自然的果冻表面轻滚动摩擦 (1.2/s)，顺畅且有真实质感
        b.vx *= 1 - 1.2 * subDt;
        const targetW = b.vx / b.radius;
        b.angVel += (targetW - b.angVel) * Math.min(1, 18 * subDt);
      }
    }

    // 3. 第二遍纯位置松弛修正（保证碰撞体积饱满贴合）
    for (let i = 0; i < balls.length; i++) {
      const a = balls[i];
      if (a.merging) continue;
      for (let j = i + 1; j < balls.length; j++) {
        const b = balls[j];
        if (b.merging || a.tierIndex === b.tierIndex) continue;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const minDist = (a.radius + b.radius) * collScale;
        const dSq = dx * dx + dy * dy;
        if (dSq > 0.0001 && dSq < minDist * minDist) {
          const d = Math.sqrt(dSq);
          const corr = ((minDist - d) / d) * 0.88;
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
      const damping = 18;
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
