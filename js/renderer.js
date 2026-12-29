// 胖胖果冻罐 — 高分屏矢量猫咪离屏缓存、次表面透光果冻材质 & 立体水晶玻璃工坊渲染器

import { canUpgradeTier, TIERS, WORLD } from './config.js?v=13';

// 兼容 iOS < 15.4 与各类移动端内置 WebView 的安全圆角矩形路径
export function roundRectPath(g, x, y, w, h, rad = 8) {
  const r = Math.max(0, Math.min(rad, Math.abs(w) * 0.5, Math.abs(h) * 0.5));
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

if (
  typeof CanvasRenderingContext2D !== 'undefined' &&
  !CanvasRenderingContext2D.prototype.roundRect
) {
  CanvasRenderingContext2D.prototype.roundRect = function (x, y, w, h, radii = 0) {
    const r = Array.isArray(radii) ? Number(radii[0]) || 0 : Number(radii) || 0;
    roundRectPath(this, x, y, w, h, r);
    return this;
  };
}

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.stageWrap = canvas.parentElement;
    this.stageCol = this.stageWrap ? this.stageWrap.parentElement : null;
    this.ctx = canvas.getContext('2d', { alpha: false }) || canvas.getContext('2d');
    this.dpr = Math.min(window.devicePixelRatio || 1, 2.0);
    this.spriteCache = new Map();
    this.normalBallCache = new Map();
    this.glossCache = new Map();
    this.previewCache = new Map();
    this.bgLayer = null;
    this.fgLayer = null;
    this.darkMode = typeof document !== 'undefined' && document.documentElement.dataset.theme === 'dark';
    // 罐内阳光漂浮绒光微尘
    this.sunMotes = Array.from({ length: 18 }, (_, i) => ({
      x: ((i * 73) % (WORLD.WIDTH - 40)) + 20,
      y: ((i * 97) % (WORLD.HEIGHT - 120)) + 70,
      r: 1.1 + (i % 4) * 0.55,
      spd: 5 + (i % 5) * 2.4,
      phase: i * 1.13,
    }));
    this.resize();
  }

  // 精确测算父容器真实像素空间，100% 杜绝 iOS Safari / 微信 WebView Flex 高度塌缩
  fitStage() {
    if (!this.stageWrap || !this.stageCol) return;
    const rect = this.stageCol.getBoundingClientRect();
    const availW = Math.max(200, rect.width - 4);
    const availH = Math.max(280, Math.min(660, rect.height - 4));
    const targetRatio = WORLD.WIDTH / WORLD.HEIGHT;
    let w = availW;
    let h = w / targetRatio;
    if (h > availH) {
      h = availH;
      w = h * targetRatio;
    }
    this.stageWrap.style.width = `${Math.floor(w)}px`;
    this.stageWrap.style.height = `${Math.floor(h)}px`;
  }

  resize() {
    this.fitStage();
    this.dpr = Math.min(window.devicePixelRatio || 1, 2.0);
    this.canvas.width = Math.round(WORLD.WIDTH * this.dpr);
    this.canvas.height = Math.round(WORLD.HEIGHT * this.dpr);
    this.spriteCache.clear();
    this.normalBallCache.clear();
    this.glossCache.clear();
    this.buildStaticLayers();
  }

  setDarkMode(dark) {
    const next = Boolean(dark);
    if (this.darkMode === next && this.bgLayer) return;
    this.darkMode = next;
    this.buildStaticLayers();
  }

  // 一次性预烘焙全屏静态背景（暖阳/深夜底色、斜射光束、方格网、原木底座）与前景水晶玻璃罩，每帧仅 1 次 drawImage 稳锁 60fps+
  buildStaticLayers() {
    const pw = Math.round(WORLD.WIDTH * this.dpr);
    const ph = Math.round(WORLD.HEIGHT * this.dpr);
    const dark = this.darkMode;

    // 1. 静态背景层
    const bg = document.createElement('canvas');
    bg.width = pw;
    bg.height = ph;
    const bgCtx = bg.getContext('2d', { alpha: false }) || bg.getContext('2d');
    bgCtx.scale(this.dpr, this.dpr);

    const bgGrad = bgCtx.createLinearGradient(0, 0, WORLD.WIDTH * 0.35, WORLD.HEIGHT);
    if (dark) {
      bgGrad.addColorStop(0, '#1c2623');
      bgGrad.addColorStop(0.36, '#17201e');
      bgGrad.addColorStop(0.85, '#131b19');
      bgGrad.addColorStop(1, '#101614');
    } else {
      bgGrad.addColorStop(0, '#FFFDF9');
      bgGrad.addColorStop(0.36, '#FCF6E8');
      bgGrad.addColorStop(0.85, '#F5EBD6');
      bgGrad.addColorStop(1, '#EADBC0');
    }
    bgCtx.fillStyle = bgGrad;
    bgCtx.fillRect(0, 0, WORLD.WIDTH, WORLD.HEIGHT);

    // 午后窗棂斜射暖阳 / 深夜暖台灯丁达尔光束
    const beamGrad = bgCtx.createLinearGradient(0, 0, WORLD.WIDTH * 0.85, WORLD.HEIGHT * 0.78);
    if (dark) {
      beamGrad.addColorStop(0, 'rgba(242, 194, 118, 0.085)');
      beamGrad.addColorStop(0.55, 'rgba(242, 194, 118, 0.026)');
      beamGrad.addColorStop(1, 'rgba(242, 194, 118, 0)');
    } else {
      beamGrad.addColorStop(0, 'rgba(255, 232, 168, 0.34)');
      beamGrad.addColorStop(0.55, 'rgba(255, 236, 185, 0.12)');
      beamGrad.addColorStop(1, 'rgba(255, 240, 200, 0)');
    }
    bgCtx.fillStyle = beamGrad;
    [
      [-30, 115, 195],
      [135, 95, 210],
      [275, 75, 190],
    ].forEach(([sx, wTop, shift]) => {
      bgCtx.beginPath();
      bgCtx.moveTo(sx, 0);
      bgCtx.lineTo(sx + wTop, 0);
      bgCtx.lineTo(sx + wTop + shift, WORLD.HEIGHT);
      bgCtx.lineTo(sx + shift * 0.82, WORLD.HEIGHT);
      bgCtx.closePath();
      bgCtx.fill();
    });

    // 工坊细方格纸暗纹
    bgCtx.strokeStyle = dark ? 'rgba(230, 223, 210, 0.036)' : 'rgba(30, 42, 36, 0.036)';
    bgCtx.lineWidth = 1;
    const grid = 28;
    bgCtx.beginPath();
    for (let x = grid; x < WORLD.WIDTH; x += grid) {
      bgCtx.moveTo(x, WORLD.DANGER_Y);
      bgCtx.lineTo(x, WORLD.HEIGHT - WORLD.FLOOR_PAD);
    }
    for (let y = WORLD.DANGER_Y; y < WORLD.HEIGHT - WORLD.FLOOR_PAD; y += grid) {
      bgCtx.moveTo(WORLD.WALL_PAD, y);
      bgCtx.lineTo(WORLD.WIDTH - WORLD.WALL_PAD, y);
    }
    bgCtx.stroke();

    // 罐底立体双层胡桃原木软垫底座 + 环境光遮蔽阴影
    const floorY = WORLD.HEIGHT - WORLD.FLOOR_PAD;
    const aoGrad = bgCtx.createLinearGradient(0, floorY - 26, 0, floorY);
    aoGrad.addColorStop(0, dark ? 'rgba(0, 0, 0, 0)' : 'rgba(74, 53, 37, 0)');
    aoGrad.addColorStop(1, dark ? 'rgba(0, 0, 0, 0.28)' : 'rgba(74, 53, 37, 0.09)');
    bgCtx.fillStyle = aoGrad;
    bgCtx.fillRect(0, floorY - 26, WORLD.WIDTH, 26);

    const woodGrad = bgCtx.createLinearGradient(0, floorY, 0, WORLD.HEIGHT);
    if (dark) {
      woodGrad.addColorStop(0, '#3e2e21');
      woodGrad.addColorStop(0.35, '#2f2218');
      woodGrad.addColorStop(1, '#221810');
    } else {
      woodGrad.addColorStop(0, '#E9D8BE');
      woodGrad.addColorStop(0.35, '#DEC6A4');
      woodGrad.addColorStop(1, '#C9AC85');
    }
    bgCtx.fillStyle = woodGrad;
    bgCtx.fillRect(0, floorY, WORLD.WIDTH, WORLD.FLOOR_PAD + 4);

    bgCtx.beginPath();
    bgCtx.moveTo(0, floorY + 1);
    bgCtx.lineTo(WORLD.WIDTH, floorY + 1);
    bgCtx.strokeStyle = dark ? 'rgba(255, 226, 182, 0.22)' : 'rgba(255, 252, 242, 0.72)';
    bgCtx.lineWidth = 2;
    bgCtx.stroke();

    bgCtx.beginPath();
    bgCtx.moveTo(0, floorY);
    bgCtx.lineTo(WORLD.WIDTH, floorY);
    bgCtx.strokeStyle = dark ? 'rgba(8, 10, 9, 0.65)' : 'rgba(74, 53, 37, 0.34)';
    bgCtx.lineWidth = 1.8;
    bgCtx.stroke();

    this.bgLayer = bg;

    // 2. 前景立体弧面水晶玻璃罐边缘折射高光罩
    const fg = document.createElement('canvas');
    fg.width = pw;
    fg.height = ph;
    const fgCtx = fg.getContext('2d');
    fgCtx.scale(this.dpr, this.dpr);

    const leftGlass = fgCtx.createLinearGradient(0, 0, 26, 0);
    leftGlass.addColorStop(0, dark ? 'rgba(210, 236, 228, 0.13)' : 'rgba(255, 255, 255, 0.48)');
    leftGlass.addColorStop(0.42, dark ? 'rgba(210, 236, 228, 0.05)' : 'rgba(255, 255, 255, 0.22)');
    leftGlass.addColorStop(1, 'rgba(255, 255, 255, 0)');
    fgCtx.fillStyle = leftGlass;
    fgCtx.fillRect(2, 10, 24, floorY - 14);

    fgCtx.fillStyle = dark ? 'rgba(220, 242, 236, 0.22)' : 'rgba(255, 255, 255, 0.68)';
    fgCtx.fillRect(5, WORLD.DANGER_Y - 18, 3.5, floorY - WORLD.DANGER_Y + 6);

    const rightGlass = fgCtx.createLinearGradient(WORLD.WIDTH - 22, 0, WORLD.WIDTH, 0);
    rightGlass.addColorStop(0, 'rgba(255, 255, 255, 0)');
    rightGlass.addColorStop(0.65, dark ? 'rgba(210, 236, 228, 0.07)' : 'rgba(255, 250, 236, 0.24)');
    rightGlass.addColorStop(1, dark ? 'rgba(0, 0, 0, 0.22)' : 'rgba(74, 53, 37, 0.08)');
    fgCtx.fillStyle = rightGlass;
    fgCtx.fillRect(WORLD.WIDTH - 22, 10, 22, floorY - 14);

    fgCtx.fillStyle = dark ? 'rgba(220, 242, 236, 0.16)' : 'rgba(255, 255, 255, 0.52)';
    fgCtx.fillRect(WORLD.WIDTH - 8.5, WORLD.DANGER_Y - 10, 2.5, floorY - WORLD.DANGER_Y - 4);

    this.fgLayer = fg;
  }

  // 生成常态表情完整球体离屏精灵（覆盖场上 95% 常态球，每帧零矢量路径开销）
  getNormalBallSprite(tierIndex) {
    if (this.normalBallCache.has(tierIndex)) {
      return this.normalBallCache.get(tierIndex);
    }
    const base = this.getBaseSprite(tierIndex);
    const tier = TIERS[tierIndex];
    const r = tier.radius;
    const off = document.createElement('canvas');
    off.width = base.canvas.width;
    off.height = base.canvas.height;
    const g = off.getContext('2d');
    g.drawImage(base.canvas, 0, 0);
    g.scale(this.dpr, this.dpr);
    g.translate(base.half, base.half);
    this.drawFace(g, tier, r, {
      blinking: false,
      happy: false,
      shock: false,
      danger: false,
      time: 0,
      omitSleepBubble: true,
    });
    const entry = { canvas: off, half: base.half, size: base.half * 2 };
    this.normalBallCache.set(tierIndex, entry);
    return entry;
  }

  // 生成世界空间果冻 SSS 次表面透光与水滴高光离屏贴图（彻底消灭每帧每球的 ctx.clip() 与实时渐变创建）
  getGlossSprite(tierIndex) {
    if (this.glossCache.has(tierIndex)) {
      return this.glossCache.get(tierIndex);
    }
    const tier = TIERS[tierIndex];
    const r = tier.radius;
    const half = Math.ceil(r) + 2;
    const size = half * 2;
    const off = document.createElement('canvas');
    off.width = Math.round(size * this.dpr);
    off.height = Math.round(size * this.dpr);
    const g = off.getContext('2d');
    g.scale(this.dpr, this.dpr);
    g.translate(half, half);
    this.drawWorldGloss(g, tier, r);
    const entry = { canvas: off, half, size };
    this.glossCache.set(tierIndex, entry);
    return entry;
  }

  // 生成单阶角色的高精度离屏底图（不含眨眼/动态嘴型，保证 120fps 零卡顿）
  getBaseSprite(tierIndex) {
    if (this.spriteCache.has(tierIndex)) {
      return this.spriteCache.get(tierIndex);
    }
    const tier = TIERS[tierIndex];
    const r = tier.radius;
    // 留出耳朵/皇冠探出圆周的边距
    const pad = Math.ceil(r * 0.34) + 6;
    const size = (r + pad) * 2;
    const off = document.createElement('canvas');
    off.width = Math.round(size * this.dpr);
    off.height = Math.round(size * this.dpr);
    const g = off.getContext('2d');
    g.scale(this.dpr, this.dpr);
    g.translate(r + pad, r + pad);

    this.drawCharacterBase(g, tier, r);

    const entry = { canvas: off, half: r + pad };
    this.spriteCache.set(tierIndex, entry);
    return entry;
  }

  // 生成用于 UI（下一个球预览、进化环、图鉴）的静态完整头像 DataURL
  getIconDataURL(tierIndex, pixelSize = 72) {
    const key = `${tierIndex}_${pixelSize}`;
    if (this.previewCache.has(key)) return this.previewCache.get(key);

    const tier = TIERS[tierIndex];
    const off = document.createElement('canvas');
    off.width = pixelSize * 2;
    off.height = pixelSize * 2;
    const g = off.getContext('2d');
    const r = tier.radius;
    const maxExtent = r * 1.28;
    const scale = (pixelSize * 0.88) / maxExtent;

    g.translate(pixelSize, pixelSize + (tierIndex >= 4 ? pixelSize * 0.04 : 0));
    g.scale(scale, scale);

    this.drawCharacterBase(g, tier, r);
    this.drawFace(g, tier, r, { blinking: false, happy: tierIndex === 10, shock: false, danger: false, time: 0 });
    this.drawWorldGloss(g, tier, r);

    const url = off.toDataURL('image/png');
    this.previewCache.set(key, url);
    return url;
  }

  drawCharacterBase(g, tier, r) {
    const isCat = tier.level >= 5;

    // 1. 猫咪外探双耳（紧凑贴合球面轮廓，避免视觉外探过多产生碰撞偏差感）
    if (isCat) {
      const earSpread = 0.62;
      const earInnerR = r * 0.87;
      const earTipR = r * 1.14;
      [-1, 1].forEach((side) => {
        const aMid = -Math.PI / 2 + side * earSpread;
        const a1 = aMid - side * 0.28;
        const a2 = aMid + side * 0.26;

        let earFill = tier.bg;
        if (tier.kind === 'cat-mocha') earFill = tier.accent;
        if (tier.kind === 'cat-calico') earFill = side < 0 ? tier.accent : tier.accent2;
        if (tier.level >= 8) earFill = tier.bgDark;

        g.beginPath();
        g.moveTo(Math.cos(a1) * earInnerR, Math.sin(a1) * earInnerR);
        g.quadraticCurveTo(
          Math.cos(aMid) * (earTipR * 1.06),
          Math.sin(aMid) * (earTipR * 1.06),
          Math.cos(a2) * earInnerR,
          Math.sin(a2) * earInnerR
        );
        g.closePath();
        g.fillStyle = earFill;
        g.fill();
        g.lineWidth = Math.max(2.2, r * 0.055);
        g.strokeStyle = tier.rim;
        g.lineJoin = 'round';
        g.stroke();

        // 粉嫩内耳蜗
        g.beginPath();
        const ia1 = aMid - side * 0.15;
        const ia2 = aMid + side * 0.14;
        g.moveTo(Math.cos(ia1) * (earInnerR * 0.96), Math.sin(ia1) * (earInnerR * 0.96));
        g.quadraticCurveTo(
          Math.cos(aMid) * (earTipR * 0.95),
          Math.sin(aMid) * (earTipR * 0.95),
          Math.cos(ia2) * (earInnerR * 0.96),
          Math.sin(ia2) * (earInnerR * 0.96)
        );
        g.closePath();
        g.fillStyle = '#FFAEC0';
        g.fill();
      });
    }

    // 2. 小鱼干尾鳍（Lv.3）
    if (tier.kind === 'fish') {
      g.save();
      g.beginPath();
      g.moveTo(r * 0.82, 0);
      g.quadraticCurveTo(r * 1.18, -r * 0.36, r * 1.12, -r * 0.06);
      g.quadraticCurveTo(r * 1.18, r * 0.36, r * 0.82, 0);
      g.fillStyle = tier.bgDark;
      g.fill();
      g.lineWidth = 2.2;
      g.strokeStyle = tier.rim;
      g.stroke();
      g.restore();
    }

    // 3. 主球体水润果冻渐变填充
    g.save();
    g.beginPath();
    g.arc(0, 0, r, 0, Math.PI * 2);
    const grad = g.createRadialGradient(-r * 0.28, -r * 0.32, r * 0.12, 0, 0, r);
    grad.addColorStop(0, tier.bg);
    grad.addColorStop(0.78, tier.bg);
    grad.addColorStop(1, tier.bgDark);
    g.fillStyle = grad;
    g.fill();

    // 裁剪球体内部绘制各阶花纹
    g.clip();

    // === 各阶专属纹理 ===
    if (tier.kind === 'snack-cube') {
      // 芝士冻干小气孔
      g.fillStyle = tier.bgDark;
      [[-0.36, -0.25, 0.13], [0.38, -0.3, 0.1], [-0.28, 0.42, 0.09], [0.32, 0.36, 0.12]].forEach(([px, py, pr]) => {
        g.beginPath();
        g.arc(px * r, py * r, pr * r, 0, Math.PI * 2);
        g.fill();
      });
    } else if (tier.kind === 'yarn') {
      // 毛线球交叉绕线纹
      g.strokeStyle = tier.bgDark;
      g.lineWidth = 2.2;
      [-0.45, -0.15, 0.15, 0.45].forEach((off) => {
        g.beginPath();
        g.arc(off * r, -r * 0.2, r * 0.95, 0.3, 2.5);
        g.stroke();
      });
      g.strokeStyle = tier.accent;
      g.lineWidth = 1.8;
      [-0.3, 0.05, 0.4].forEach((off) => {
        g.beginPath();
        g.arc(-r * 0.2, off * r, r * 0.9, -0.8, 1.2);
        g.stroke();
      });
    } else if (tier.kind === 'fish') {
      // 小鱼鳞片弧线
      g.strokeStyle = tier.accent;
      g.lineWidth = 2;
      [[0.22, -0.18], [0.38, 0.05], [0.22, 0.26]].forEach(([fx, fy]) => {
        g.beginPath();
        g.arc(fx * r, fy * r, r * 0.16, -Math.PI * 0.45, Math.PI * 0.45);
        g.stroke();
      });
    } else if (tier.kind === 'paw') {
      // 猫爪粉红掌垫麻薯
      g.fillStyle = tier.accent;
      // 主肉垫
      g.beginPath();
      g.ellipse(0, r * 0.22, r * 0.34, r * 0.26, 0, 0, Math.PI * 2);
      g.fill();
      // 四颗小趾豆
      [[-0.42, -0.14, -0.3], [-0.15, -0.34, -0.1], [0.15, -0.34, 0.1], [0.42, -0.14, 0.3]].forEach(([bx, by, rot]) => {
        g.beginPath();
        g.ellipse(bx * r, by * r, r * 0.13, r * 0.17, rot, 0, Math.PI * 2);
        g.fill();
      });
    } else if (tier.kind === 'cat-mocha') {
      // 暹罗/重点色面具浅斑
      g.fillStyle = 'rgba(110, 78, 55, 0.28)';
      g.beginPath();
      g.ellipse(0, r * 0.06, r * 0.48, r * 0.36, 0, 0, Math.PI * 2);
      g.fill();
    } else if (tier.kind === 'cat-calico') {
      // 三花猫左右额头圆斑
      g.fillStyle = tier.accent;
      g.beginPath();
      g.arc(-r * 0.56, -r * 0.52, r * 0.46, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = tier.accent2;
      g.beginPath();
      g.arc(r * 0.58, -r * 0.48, r * 0.42, 0, Math.PI * 2);
      g.fill();
    } else if (tier.level >= 8) {
      // === 胖胖本尊标志性毛色：奶油橘底 + 雪白倒 V 字开脸包子腮 + 白肚皮 + 额头 M 虎斑 ===
      g.fillStyle = tier.accent; // 雪白奶油毛色
      g.beginPath();
      // 从眉心倒 V 向下舒展包裹圆鼓鼓的包子脸颊与下巴肚皮
      g.moveTo(0, -r * 0.22);
      g.quadraticCurveTo(r * 0.26, r * 0.04, r * 0.78, r * 0.24);
      g.arc(0, 0, r * 1.05, 0.24, Math.PI - 0.24, false);
      g.quadraticCurveTo(-r * 0.26, r * 0.04, 0, -r * 0.22);
      g.closePath();
      g.fill();

      // 额头经典橘猫 M 型三条暖虎斑纹
      g.strokeStyle = tier.bgDark;
      g.lineCap = 'round';
      g.lineWidth = Math.max(3, r * 0.065);
      [-0.22, 0, 0.22].forEach((tx, idx) => {
        const topY = -r * 0.84;
        const botY = idx === 1 ? -r * 0.46 : -r * 0.52;
        g.beginPath();
        g.moveTo(tx * r * 1.15, topY);
        g.lineTo(tx * r * 0.78, botY);
        g.stroke();
      });

      // 两侧脸颊浅橘虎斑小腮纹
      [-1, 1].forEach((side) => {
        g.beginPath();
        g.moveTo(side * r * 0.72, -r * 0.14);
        g.lineTo(side * r * 0.94, -r * 0.18);
        g.moveTo(side * r * 0.76, -r * 0.01);
        g.lineTo(side * r * 0.96, -r * 0.02);
        g.stroke();
      });

      // 底部两只软萌雪白小揣手肉球
      g.fillStyle = '#FFFFFF';
      g.strokeStyle = tier.rim;
      g.lineWidth = Math.max(2, r * 0.036);
      [-0.32, 0.32].forEach((px) => {
        g.beginPath();
        g.ellipse(px * r, r * 0.78, r * 0.17, r * 0.12, 0, 0, Math.PI * 2);
        g.fill();
        g.stroke();
      });
    }

    // Lv.10 红色项圈与金铃铛
    if (tier.kind === 'cat-cool') {
      g.strokeStyle = '#C94A38';
      g.lineWidth = r * 0.09;
      g.beginPath();
      g.arc(0, r * 0.22, r * 0.56, 0.45, Math.PI - 0.45);
      g.stroke();

      g.fillStyle = '#F6C84C';
      g.strokeStyle = tier.rim;
      g.lineWidth = 2.2;
      g.beginPath();
      g.arc(0, r * 0.76, r * 0.11, 0, Math.PI * 2);
      g.fill();
      g.stroke();
    }

    // Lv.11 胖胖猫皇专属围兜金铃铛 + 璀璨金色内光晕
    if (tier.kind === 'cat-emperor') {
      const innerGlow = g.createRadialGradient(0, 0, r * 0.65, 0, 0, r);
      innerGlow.addColorStop(0, 'rgba(255, 220, 120, 0)');
      innerGlow.addColorStop(1, 'rgba(255, 210, 90, 0.25)');
      g.fillStyle = innerGlow;
      g.fillRect(-r, -r, r * 2, r * 2);
    }

    // 4. 柔和球体体积边缘内阴影（主镜面水滴高光已升级至世界光照空间 drawWorldGloss，滚动时不倒转！）
    const rimShadow = g.createRadialGradient(0, -r * 0.15, r * 0.48, 0, 0, r);
    rimShadow.addColorStop(0, 'rgba(30, 18, 8, 0)');
    rimShadow.addColorStop(0.82, 'rgba(30, 18, 8, 0.04)');
    rimShadow.addColorStop(1, 'rgba(30, 18, 8, 0.17)');
    g.fillStyle = rimShadow;
    g.fillRect(-r, -r, r * 2, r * 2);

    g.restore();

    // 高阶胖胖本尊蓬松包子腮细绒毛簇轮廓
    if (tier.level >= 8) {
      g.save();
      g.fillStyle = '#FFFFFF';
      g.strokeStyle = tier.rim;
      g.lineWidth = Math.max(1.8, r * 0.036);
      [-1, 1].forEach((s) => {
        const cx = s * r * 0.96;
        const cy = r * 0.16;
        g.beginPath();
        g.moveTo(s * r * 0.88, r * 0.04);
        g.quadraticCurveTo(cx + s * r * 0.1, cy - r * 0.02, s * r * 0.94, cy + r * 0.08);
        g.quadraticCurveTo(cx + s * r * 0.11, cy + r * 0.14, s * r * 0.84, cy + r * 0.2);
        g.fill();
        g.stroke();
      });
      g.restore();
    }

    // 5. 主圆精致深色外描边（向内收半个线宽，使视觉外轮廓边缘 100% 精确等于物理碰撞半径 r，彻底消除碰撞圈偏小感）
    const strokeW = Math.max(2.2, r * 0.048);
    g.beginPath();
    g.arc(0, 0, Math.max(2, r - strokeW * 0.45), 0, Math.PI * 2);
    g.lineWidth = strokeW;
    g.strokeStyle = tier.rim;
    g.stroke();

    // 6. 头顶外挂小装饰（紧凑贴合头顶圆弧，减少与上方球体的视觉交叠）
    if (tier.kind === 'cat-box') {
      g.save();
      g.translate(0, -r * 0.91);
      g.rotate(-0.06);
      const bw = r * 0.50;
      const bh = r * 0.22;
      g.fillStyle = '#D7A876';
      g.strokeStyle = tier.rim;
      g.lineWidth = 2.4;
      g.beginPath();
      roundRectPath(g, -bw / 2, -bh / 2, bw, bh, 4);
      g.fill();
      g.stroke();
      // 纸箱折页耳朵
      g.beginPath();
      g.moveTo(-bw / 2, -bh / 2);
      g.lineTo(-bw * 0.72, -bh * 0.95);
      g.moveTo(bw / 2, -bh / 2);
      g.lineTo(bw * 0.72, -bh * 0.95);
      g.stroke();
      g.restore();
    } else if (tier.kind === 'cat-emperor') {
      g.save();
      g.translate(0, -r * 0.97);
      const cw = r * 0.42;
      const ch = r * 0.22;
      g.beginPath();
      g.moveTo(-cw / 2, ch / 2);
      g.lineTo(-cw * 0.58, -ch * 0.45);
      g.lineTo(-cw * 0.18, 0);
      g.lineTo(0, -ch * 0.72);
      g.lineTo(cw * 0.18, 0);
      g.lineTo(cw * 0.58, -ch * 0.45);
      g.lineTo(cw / 2, ch / 2);
      g.closePath();
      g.fillStyle = '#FFD54F';
      g.fill();
      g.lineWidth = 2.6;
      g.strokeStyle = tier.rim;
      g.lineJoin = 'round';
      g.stroke();
      // 皇冠红宝石
      g.beginPath();
      g.arc(0, ch * 0.08, r * 0.045, 0, Math.PI * 2);
      g.fillStyle = '#E5534B';
      g.fill();
      g.restore();
    }
  }

  // 实时动态五官与表情绘制（眨眼、受惊 >_<、开心 ^ω^、墨镜、胖胖琥珀大眼）
  drawFace(g, tier, r, state) {
    // 猫爪麻薯把表情画在偏下方更可爱
    const faceY = tier.kind === 'paw' ? r * 0.24 : (tier.level >= 8 ? r * 0.02 : r * 0.04);
    const eyeSpread = tier.level >= 8 ? r * 0.31 : r * 0.29;
    const eyeY = faceY - r * 0.08;
    const isCat = tier.level >= 5;

    // 粉红腮红团
    g.fillStyle = tier.blush;
    g.globalAlpha = 0.48;
    [-1, 1].forEach((side) => {
      g.beginPath();
      g.ellipse(side * (eyeSpread + r * 0.12), eyeY + r * 0.15, r * 0.11, r * 0.068, 0, 0, Math.PI * 2);
      g.fill();
    });
    g.globalAlpha = 1;

    g.strokeStyle = tier.rim;
    g.fillStyle = tier.rim;
    g.lineCap = 'round';
    g.lineJoin = 'round';

    // === 眼睛 ===
    if (tier.kind === 'cat-cool' && !state.shock && !state.danger) {
      // Lv.10 酷炫像素墨镜
      const gw = r * 0.31;
      const gh = r * 0.21;
      g.fillStyle = '#241F21';
      g.strokeStyle = tier.rim;
      g.lineWidth = Math.max(2, r * 0.035);
      // 镜梁
      g.beginPath();
      g.moveTo(-eyeSpread, eyeY - gh * 0.15);
      g.lineTo(eyeSpread, eyeY - gh * 0.15);
      g.stroke();
      [-1, 1].forEach((side) => {
        const gx = side * eyeSpread - gw / 2;
        const gy = eyeY - gh / 2;
        g.beginPath();
        roundRectPath(g, gx, gy, gw, gh, 5);
        g.fill();
        g.stroke();
        // 墨镜斜反光条
        g.strokeStyle = 'rgba(255,255,255,0.65)';
        g.lineWidth = 2.4;
        g.beginPath();
        g.moveTo(gx + gw * 0.22, gy + gh * 0.75);
        g.lineTo(gx + gw * 0.56, gy + gh * 0.22);
        g.stroke();
        g.strokeStyle = tier.rim;
      });
    } else if (state.shock) {
      // 撞击受惊挤眼 > <
      g.lineWidth = Math.max(2.2, r * 0.052);
      [-1, 1].forEach((side) => {
        const ex = side * eyeSpread;
        const s = r * 0.095;
        g.beginPath();
        g.moveTo(ex - side * s, eyeY - s * 0.8);
        g.lineTo(ex + side * s * 0.7, eyeY);
        g.lineTo(ex - side * s, eyeY + s * 0.8);
        g.stroke();
      });
    } else if (state.happy || (tier.kind === 'cat-box' && !state.danger)) {
      // 开心弯弯笑眼 / 纸箱胖打盹眯眯眼 ^ ^
      g.lineWidth = Math.max(2.2, r * 0.052);
      [-1, 1].forEach((side) => {
        g.beginPath();
        g.arc(side * eyeSpread, eyeY + r * 0.04, r * 0.105, Math.PI * 1.15, Math.PI * 1.85);
        g.stroke();
      });
    } else if (state.blinking) {
      // 自然眨眼横弧线
      g.lineWidth = Math.max(2, r * 0.048);
      [-1, 1].forEach((side) => {
        g.beginPath();
        g.moveTo(side * eyeSpread - r * 0.09, eyeY);
        g.quadraticCurveTo(side * eyeSpread, eyeY + r * 0.04, side * eyeSpread + r * 0.09, eyeY);
        g.stroke();
      });
    } else if (tier.level >= 8) {
      // === 胖胖本尊标志性晶莹双层琥珀黄铜大圆眼 ===
      const er = state.danger ? r * 0.135 : r * 0.124;
      [-1, 1].forEach((side) => {
        const ex = side * eyeSpread;
        // 琥珀立体通透虹膜（上暗下亮玻璃体折射感）
        const irisGrad = g.createLinearGradient(ex, eyeY - er, ex, eyeY + er);
        irisGrad.addColorStop(0, '#9E611B');
        irisGrad.addColorStop(0.48, '#DC9A38');
        irisGrad.addColorStop(1, '#FFD778');
        g.beginPath();
        g.arc(ex, eyeY, er, 0, Math.PI * 2);
        g.fillStyle = irisGrad;
        g.fill();
        g.lineWidth = Math.max(1.8, r * 0.032);
        g.strokeStyle = tier.rim;
        g.stroke();

        // 深色圆润猫瞳孔
        g.beginPath();
        g.ellipse(ex, eyeY, er * (state.danger ? 0.45 : 0.62), er * 0.78, 0, 0, Math.PI * 2);
        g.fillStyle = '#231812';
        g.fill();

        // 双颗星光眼神高光
        g.fillStyle = '#FFFFFF';
        g.beginPath();
        g.arc(ex - er * 0.3, eyeY - er * 0.3, er * 0.28, 0, Math.PI * 2);
        g.fill();
        g.beginPath();
        g.arc(ex + er * 0.26, eyeY + er * 0.26, er * 0.14, 0, Math.PI * 2);
        g.fill();
      });
    } else {
      // 低阶萌物灵动圆豆眼
      const er = Math.max(2.6, r * (state.danger ? 0.125 : 0.105));
      [-1, 1].forEach((side) => {
        const ex = side * eyeSpread;
        g.beginPath();
        g.arc(ex, eyeY, er, 0, Math.PI * 2);
        g.fillStyle = tier.rim;
        g.fill();

        g.beginPath();
        g.arc(ex - er * 0.28, eyeY - er * 0.28, er * 0.36, 0, Math.PI * 2);
        g.fillStyle = '#FFFFFF';
        g.fill();
      });
    }

    // === 粉嫩小鼻头与嘴巴 ===
    const mouthY = eyeY + r * 0.14;
    if (isCat) {
      // 胖胖标志性粉嫩小三角鼻头
      const nw = Math.max(3.5, r * 0.085);
      const nh = Math.max(2.6, r * 0.062);
      g.beginPath();
      g.moveTo(-nw, mouthY - nh * 0.5);
      g.quadraticCurveTo(0, mouthY - nh * 0.9, nw, mouthY - nh * 0.5);
      g.quadraticCurveTo(0, mouthY + nh * 0.9, -nw, mouthY - nh * 0.5);
      g.fillStyle = '#F78C9A';
      g.fill();

      // 猫咪 ω 小嘴
      const mw = Math.max(4, r * 0.085);
      g.strokeStyle = tier.rim;
      g.lineWidth = Math.max(1.8, r * 0.036);
      g.beginPath();
      g.moveTo(-mw * 1.5, mouthY + nh * 0.85);
      g.quadraticCurveTo(-mw * 0.75, mouthY + nh * 1.9, 0, mouthY + nh * 0.65);
      g.quadraticCurveTo(mw * 0.75, mouthY + nh * 1.9, mw * 1.5, mouthY + nh * 0.85);
      g.stroke();

      // 开心或贪吃（Lv.8）时露出粉红小舌尖
      if (state.happy || tier.kind === 'cat-ginger') {
        g.beginPath();
        g.arc(0, mouthY + nh * 1.5, mw * 0.68, 0, Math.PI);
        g.fillStyle = '#FF7B8B';
        g.fill();
      }

      // 两侧软萌小胡须
      if (r >= 55) {
        g.strokeStyle = 'rgba(74, 53, 37, 0.48)';
        g.lineWidth = Math.max(1.4, r * 0.024);
        [-1, 1].forEach((side) => {
          g.beginPath();
          g.moveTo(side * r * 0.46, mouthY + r * 0.01);
          g.lineTo(side * r * 0.68, mouthY - r * 0.03);
          g.moveTo(side * r * 0.46, mouthY + r * 0.09);
          g.lineTo(side * r * 0.69, mouthY + r * 0.11);
          g.stroke();
        });
      }
    } else {
      // 小零食阶层的呆萌微笑嘴
      g.strokeStyle = tier.rim;
      g.lineWidth = Math.max(1.8, r * 0.055);
      g.beginPath();
      if (state.danger) {
        g.arc(0, mouthY + r * 0.07, r * 0.07, Math.PI * 1.1, Math.PI * 1.9);
      } else {
        g.arc(0, mouthY - r * 0.01, r * 0.085, 0.2, Math.PI - 0.2);
      }
      g.stroke();
    }

    // 纸箱打盹胖的小呼噜睡眠气泡
    if (tier.kind === 'cat-box' && !state.omitSleepBubble && !state.shock && !state.danger && !state.happy) {
      const bubbleR = r * (0.09 + Math.sin(state.time * 3.2) * 0.028);
      g.fillStyle = 'rgba(220, 245, 255, 0.72)';
      g.strokeStyle = 'rgba(77, 45, 20, 0.45)';
      g.lineWidth = 1.6;
      g.beginPath();
      g.arc(r * 0.16, mouthY - r * 0.02, bubbleR, 0, Math.PI * 2);
      g.fill();
      g.stroke();
    }

    // 危机警戒冷汗水滴 💧
    if (state.danger) {
      g.save();
      g.translate(eyeSpread + r * 0.14, eyeY - r * 0.18);
      const sw = Math.max(4, r * 0.09);
      g.beginPath();
      g.moveTo(0, -sw);
      g.quadraticCurveTo(sw * 0.85, sw * 0.2, 0, sw);
      g.quadraticCurveTo(-sw * 0.85, sw * 0.2, 0, -sw);
      g.fillStyle = '#5CC8FF';
      g.fill();
      g.lineWidth = 1.4;
      g.strokeStyle = '#1E5B7A';
      g.stroke();
      g.restore();
    }
  }

  // 主场景完整帧绘制
  render(game) {
    const ctx = this.ctx;
    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    // 屏幕震动位移偏移（alpha:false 下先补底色防边缘露黑）
    if (game.shakeOffset.x !== 0 || game.shakeOffset.y !== 0) {
      ctx.fillStyle = this.darkMode ? '#141c19' : '#F5EBD6';
      ctx.fillRect(0, 0, WORLD.WIDTH, WORLD.HEIGHT);
      ctx.translate(game.shakeOffset.x, game.shakeOffset.y);
    }

    // 1. 罐体暖奶油纸格纹底色
    this.drawBackground(ctx, game);

    // 2. 顶部警戒虚线与危机红光脉动
    this.drawDangerLine(ctx, game);

    // 3. 待投放猫球与瞄准激光虚线（道具瞄准模式时隐藏投放球，改画道具准星提示）
    if (!game.activeSkillMode && !game.gameOver) {
      this.drawDropper(ctx, game);
    }

    // 4. 所有物理果冻猫球（含底部接触投影）
    for (let i = 0; i < game.balls.length; i++) {
      this.drawBall(ctx, game.balls[i], game);
    }

    // 5. 前景立体水晶玻璃罐弧面折射高光与圆润罐口
    this.drawGlassForeground(ctx, game);

    // 6. 合成冲击波、糖霜粒子、猫爪拍击特效与浮动大字
    this.drawEffects(ctx, game);

    // 7. 道具瞄准模式覆盖提示与高亮圈
    if (game.activeSkillMode) {
      this.drawSkillTargeting(ctx, game);
    }

    ctx.restore();
  }

  // 世界空间次表面散射 (SSS) 果冻透射光与左上恒定水滴高光（球滚动时高光始终朝向阳光，晶莹立体！）
  drawWorldGloss(ctx, tier, r) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(0, 0, Math.max(1, r - 1.5), 0, Math.PI * 2);
    ctx.clip();

    // 右下方暖金色次表面果冻透光 (Subsurface Scattering Bounce)
    const sss = ctx.createRadialGradient(r * 0.32, r * 0.42, r * 0.08, r * 0.22, r * 0.32, r * 0.92);
    sss.addColorStop(0, 'rgba(255, 240, 185, 0.32)');
    sss.addColorStop(0.55, 'rgba(255, 225, 150, 0.08)');
    sss.addColorStop(1, 'rgba(255, 220, 140, 0)');
    ctx.fillStyle = sss;
    ctx.fillRect(-r, -r, r * 2, r * 2);

    // 左上方主晶莹水滴月牙高光 + 副光点
    const gloss = ctx.createLinearGradient(-r * 0.55, -r * 0.65, -r * 0.05, -r * 0.18);
    gloss.addColorStop(0, 'rgba(255, 255, 255, 0.62)');
    gloss.addColorStop(1, 'rgba(255, 255, 255, 0.12)');
    ctx.fillStyle = gloss;
    ctx.beginPath();
    ctx.ellipse(-r * 0.33, -r * 0.47, r * 0.27, r * 0.125, -0.54, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = 'rgba(255, 255, 255, 0.52)';
    ctx.beginPath();
    ctx.arc(-r * 0.58, -r * 0.23, Math.max(1.4, r * 0.062), 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  drawBackground(ctx, game) {
    // 1. 直接贴入预烘焙高清静态背景层（含暖阳渐变、丁达尔光束、方格纸、胡桃原木底座与 AO）
    if (!this.bgLayer) this.buildStaticLayers();
    ctx.drawImage(this.bgLayer, 0, 0, WORLD.WIDTH, WORLD.HEIGHT);

    // 2. 阳光 / 夜灯中缓缓漂浮的金色绒光微粒（轻量无 GC 合批绘制）
    const spanY = WORLD.HEIGHT - 90;
    ctx.fillStyle = this.darkMode ? 'rgba(255, 212, 128, 0.25)' : 'rgba(255, 206, 102, 0.34)';
    ctx.beginPath();
    for (let i = 0; i < this.sunMotes.length; i++) {
      const m = this.sunMotes[i];
      const my = (((m.y - game.elapsed * m.spd) % spanY) + spanY) % spanY + 60;
      const mx = m.x + Math.sin(game.elapsed * 1.1 + m.phase) * 9;
      const rad = m.r * (0.78 + 0.28 * Math.sin(game.elapsed * 2.1 + m.phase));
      ctx.moveTo(mx + rad, my);
      ctx.arc(mx, my, rad, 0, Math.PI * 2);
    }
    ctx.fill();

    // 3. Fever 狂热连击金橙流光边框
    if (game.combo >= 3) {
      ctx.save();
      ctx.strokeStyle = `rgba(232, 132, 74, ${(0.22 + Math.sin(game.elapsed * 8) * 0.1).toFixed(3)})`;
      ctx.lineWidth = 9;
      ctx.strokeRect(4, 4, WORLD.WIDTH - 8, WORLD.HEIGHT - 8);
      ctx.restore();
    }
  }

  // 前景立体弧面水晶玻璃罐边缘折射高光罩（直接贴入预烘焙静态前景层）
  drawGlassForeground(ctx) {
    if (!this.fgLayer) this.buildStaticLayers();
    ctx.drawImage(this.fgLayer, 0, 0, WORLD.WIDTH, WORLD.HEIGHT);
  }

  drawDangerLine(ctx, game) {
    const ratio = Math.min(1, game.dangerTimer / WORLD.DANGER_LIMIT);
    const pulse = ratio > 0 ? 0.45 + 0.45 * Math.sin(game.elapsed * 14) : 0.24;

    if (ratio > 0) {
      const warnGrad = ctx.createLinearGradient(0, WORLD.DANGER_Y - 36, 0, WORLD.DANGER_Y + 32);
      warnGrad.addColorStop(0, 'rgba(217, 83, 79, 0)');
      warnGrad.addColorStop(0.5, `rgba(217, 83, 79, ${0.18 * ratio})`);
      warnGrad.addColorStop(1, 'rgba(217, 83, 79, 0)');
      ctx.fillStyle = warnGrad;
      ctx.fillRect(0, WORLD.DANGER_Y - 36, WORLD.WIDTH, 68);
    }

    ctx.save();
    ctx.setLineDash([7, 6]);
    ctx.lineDashOffset = -game.elapsed * 18;
    ctx.strokeStyle = ratio > 0
      ? `rgba(224, 82, 71, ${0.55 + pulse * 0.45})`
      : (this.darkMode ? 'rgba(232, 142, 114, 0.32)' : 'rgba(163, 77, 54, 0.28)');
    ctx.lineWidth = ratio > 0 ? 2.4 : 1.5;
    ctx.beginPath();
    ctx.moveTo(WORLD.WALL_PAD, WORLD.DANGER_Y);
    ctx.lineTo(WORLD.WIDTH - WORLD.WALL_PAD, WORLD.DANGER_Y);
    ctx.stroke();
    ctx.restore();

    if (ratio > 0.08) {
      const leftSec = Math.max(0, WORLD.DANGER_LIMIT - game.dangerTimer).toFixed(1);
      ctx.save();
      ctx.fillStyle = this.darkMode ? '#FF7B72' : '#C94038';
      ctx.font = '700 12px "Avenir Next", "PingFang SC", "Microsoft YaHei", sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText(`⚠️ 快满啦 ${leftSec}s（可用道具救场！）`, WORLD.WIDTH - 16, WORLD.DANGER_Y - 8);
      ctx.restore();
    }
  }

  drawDropper(ctx, game) {
    const tierIndex = game.currentTier;
    const tier = TIERS[tierIndex];
    const r = tier.radius;
    const x = game.aimX;
    const y = WORLD.DROP_Y;
    const ready = game.dropCooldown <= 0;

    // 垂直瞄准虚线（直达当前 x 下方最高障碍球表面或地面）
    let hitY = WORLD.HEIGHT - WORLD.FLOOR_PAD;
    for (const b of game.balls) {
      const dx = Math.abs(b.x - x);
      if (dx < b.radius + r * 0.35) {
        const candidate = b.y - b.radius;
        if (candidate < hitY && candidate > y) hitY = candidate;
      }
    }

    ctx.save();
    ctx.setLineDash([5, 6]);
    ctx.strokeStyle = this.darkMode
      ? (ready ? 'rgba(210, 232, 220, 0.34)' : 'rgba(210, 232, 220, 0.14)')
      : (ready ? 'rgba(36, 69, 54, 0.32)' : 'rgba(36, 69, 54, 0.12)');
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(x, y + r * 0.6);
    ctx.lineTo(x, hitY);
    ctx.stroke();
    ctx.setLineDash([]);

    // 落点小圆点提示
    if (ready) {
      ctx.fillStyle = tier.bgDark;
      ctx.globalAlpha = 0.62;
      ctx.beginPath();
      ctx.arc(x, hitY - 3, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    }

    // 顶部可爱猫爪夹子
    ctx.strokeStyle = this.darkMode ? '#9c836c' : '#4A3525';
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, Math.max(12, y - r - 4));
    ctx.stroke();

    // 待投放球本体（冷却期以弹性放大淡入）
    const appearScale = ready ? 1 : Math.max(0.25, 1 - game.dropCooldown / WORLD.DROP_COOLDOWN);
    ctx.translate(x, y);
    ctx.scale(appearScale, appearScale);
    if (!ready) ctx.globalAlpha = 0.62;

    const normalSprite = this.getNormalBallSprite(tierIndex);
    ctx.drawImage(normalSprite.canvas, -normalSprite.half, -normalSprite.half, normalSprite.size, normalSprite.size);
    if (tier.kind === 'cat-box') {
      const mouthY = r * 0.02 - r * 0.08 + r * 0.14;
      const bubbleR = r * (0.09 + Math.sin(game.elapsed * 3.2) * 0.028);
      ctx.fillStyle = 'rgba(220, 245, 255, 0.72)';
      ctx.strokeStyle = 'rgba(77, 45, 20, 0.45)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(r * 0.16, mouthY - r * 0.02, bubbleR, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    const gloss = this.getGlossSprite(tierIndex);
    ctx.drawImage(gloss.canvas, -gloss.half, -gloss.half, gloss.size, gloss.size);
    ctx.restore();
  }

  drawBall(ctx, b, game) {
    const tier = TIERS[b.tierIndex];
    const sprite = this.getBaseSprite(b.tierIndex);
    const floorY = WORLD.HEIGHT - WORLD.FLOOR_PAD;

    // 接近罐底时投射温暖柔和的接触环境光阴影 (Contact AO Shadow)
    const distToFloor = floorY - (b.y + b.radius);
    if (distToFloor < 26) {
      const k = Math.max(0, 1 - Math.max(0, distToFloor) / 26);
      ctx.save();
      ctx.fillStyle = `rgba(62, 42, 24, ${(0.18 * k).toFixed(3)})`;
      ctx.beginPath();
      ctx.ellipse(b.x, floorY + 1.5, b.radius * (0.72 * k + 0.16), 4.2 * k + 1.2, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    ctx.save();
    // 警戒线慌张微颤
    const jitterX = b.inDanger ? Math.sin(game.elapsed * 42 + b.id) * 1.4 : 0;
    ctx.translate(b.x + jitterX, b.y);

    // 1. 诞生 Q 弹缩放
    if (b.spawnScale !== 1) {
      ctx.scale(b.spawnScale, b.spawnScale);
    }

    // 2. 碰撞果冻挤压形变 (Squash & Stretch：沿撞击法线压扁，垂直方向拉伸保持面积守恒)
    if (Math.abs(b.squash) > 0.003) {
      const sq = Math.max(-0.24, Math.min(0.24, b.squash));
      const scaleNormal = 1 - sq;
      const scaleTangent = 1 / scaleNormal;
      ctx.rotate(b.squashAngle);
      ctx.scale(scaleNormal, scaleTangent);
      ctx.rotate(-b.squashAngle);
    }

    // 3. 刚体自身滚动角度（常态球直接走 1 次合并精灵贴图，眨眼/开心/受惊/危机时切换动态五官）
    ctx.save();
    ctx.rotate(b.angle);

    const isDynamicFace = b.blinkDur > 0 || b.happyTimer > 0 || b.shockTimer > 0 || b.inDanger;
    if (!isDynamicFace) {
      const normalSprite = this.getNormalBallSprite(b.tierIndex);
      ctx.drawImage(normalSprite.canvas, -normalSprite.half, -normalSprite.half, normalSprite.size, normalSprite.size);
      if (tier.kind === 'cat-box') {
        const mouthY = b.radius * 0.02 - b.radius * 0.08 + b.radius * 0.14;
        const bubbleR = b.radius * (0.09 + Math.sin((game.elapsed + b.id * 0.7) * 3.2) * 0.028);
        ctx.fillStyle = 'rgba(220, 245, 255, 0.72)';
        ctx.strokeStyle = 'rgba(77, 45, 20, 0.45)';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(b.radius * 0.16, mouthY - b.radius * 0.02, bubbleR, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    } else {
      ctx.drawImage(sprite.canvas, -sprite.half, -sprite.half, sprite.half * 2, sprite.half * 2);
      this.drawFace(ctx, tier, b.radius, {
        blinking: b.blinkDur > 0,
        happy: b.happyTimer > 0,
        shock: b.shockTimer > 0,
        danger: b.inDanger,
        time: game.elapsed + b.id * 0.7,
      });
    }
    ctx.restore();

    // 4. 在不旋转的世界光照空间叠加预烘焙晶莹水滴高光与次表面果冻透射光（零 clip 零渐变开销！）
    const gloss = this.getGlossSprite(b.tierIndex);
    ctx.drawImage(gloss.canvas, -gloss.half, -gloss.half, gloss.size, gloss.size);

    // 刚合成瞬间的水润闪白柔光罩
    if (b.flashAlpha > 0.01) {
      ctx.beginPath();
      ctx.arc(0, 0, b.radius, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(255, 255, 245, ${b.flashAlpha})`;
      ctx.fill();
    }

    ctx.restore();
  }

  drawSkillTargeting(ctx, game) {
    const mode = game.activeSkillMode; // 'pop' | 'upgrade'
    const accent = mode === 'pop' ? '#E05A47' : '#2E8B67';

    for (const b of game.balls) {
      const eligible = mode === 'pop' || canUpgradeTier(b.tierIndex);
      const isHovered = game.hoveredBallId === b.id;
      if (!eligible) {
        if (isHovered && mode === 'upgrade') {
          ctx.save();
          ctx.translate(b.x, b.y);
          ctx.beginPath();
          ctx.arc(0, 0, b.radius + 4, 0, Math.PI * 2);
          ctx.setLineDash([4, 6]);
          ctx.strokeStyle = this.darkMode ? 'rgba(180, 180, 175, 0.42)' : 'rgba(110, 105, 98, 0.42)';
          ctx.lineWidth = 2;
          ctx.stroke();
          ctx.restore();
        }
        continue;
      }

      ctx.save();
      ctx.translate(b.x, b.y);
      ctx.beginPath();
      const pulseR = b.radius + 5 + Math.sin(game.elapsed * 7 + b.id) * 2.5;
      ctx.arc(0, 0, pulseR, 0, Math.PI * 2);
      ctx.setLineDash([6, 5]);
      ctx.strokeStyle = isHovered ? accent : (this.darkMode ? 'rgba(215, 235, 225, 0.45)' : 'rgba(36, 69, 54, 0.45)');
      ctx.lineWidth = isHovered ? 3.2 : 1.8;
      ctx.stroke();

      if (isHovered) {
        ctx.fillStyle = mode === 'pop' ? 'rgba(224, 90, 71, 0.16)' : 'rgba(46, 139, 103, 0.16)';
        ctx.fill();
      }
      ctx.restore();
    }
  }

  drawEffects(ctx, game) {
    // 1. 扩散冲击波光圈
    for (const ring of game.rings) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(ring.x, ring.y, ring.r, 0, Math.PI * 2);
      ctx.strokeStyle = ring.color;
      ctx.globalAlpha = ring.alpha;
      ctx.lineWidth = ring.lineWidth;
      ctx.stroke();
      ctx.restore();
    }

    // 2. 糖霜星尘与四角星粒子
    for (const p of game.particles) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, p.alpha);
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillStyle = p.color;
      if (p.shape === 'star') {
        const s = p.size;
        ctx.beginPath();
        ctx.moveTo(0, -s);
        ctx.quadraticCurveTo(s * 0.25, -s * 0.25, s, 0);
        ctx.quadraticCurveTo(s * 0.25, s * 0.25, 0, s);
        ctx.quadraticCurveTo(-s * 0.25, s * 0.25, -s, 0);
        ctx.quadraticCurveTo(-s * 0.25, -s * 0.25, 0, -s);
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.arc(0, 0, p.size, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // 3. 猫爪拍拍大肉垫拍击动画
    for (const paw of game.pawSlaps) {
      ctx.save();
      ctx.translate(paw.x, paw.y);
      ctx.scale(paw.scale, paw.scale);
      ctx.globalAlpha = paw.alpha;
      // 外圈白毛猫爪
      ctx.fillStyle = '#FFFDF7';
      ctx.strokeStyle = '#3D2E24';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 0, 34, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      // 粉红大掌垫
      ctx.fillStyle = '#FF8FA3';
      ctx.beginPath();
      ctx.ellipse(0, 7, 13, 10, 0, 0, Math.PI * 2);
      ctx.fill();
      [[-15, -7], [-5, -15], [5, -15], [15, -7]].forEach(([bx, by]) => {
        ctx.beginPath();
        ctx.arc(bx, by, 5.2, 0, Math.PI * 2);
        ctx.fill();
      });
      ctx.restore();
    }

    // 4. 抖音爽感浮动艺术字
    for (const ft of game.floatingTexts) {
      ctx.save();
      ctx.translate(ft.x, ft.y);
      ctx.scale(ft.scale, ft.scale);
      ctx.globalAlpha = Math.max(0, ft.alpha);
      ctx.font = `900 ${ft.fontSize}px "Avenir Next", "PingFang SC", "Microsoft YaHei", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      ctx.lineWidth = ft.fontSize >= 22 ? 5.5 : 4;
      ctx.strokeStyle = '#1E2A24';
      ctx.strokeText(ft.text, 0, 0);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, 0, 0);
      ctx.restore();
    }
  }
}
