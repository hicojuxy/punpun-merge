// 胖胖果冻罐 (Punpun Merge) — 主游戏循环、双端输入控制、道具状态机与战绩明信片导出

import { COMBO_QUOTES, SKILLS, SPAWN_WEIGHTS, TIERS, WORLD } from './config.js?v=4';
import { sound } from './audio.js?v=4';
import { createBall, stepPhysics } from './physics.js?v=4';
import { Renderer, roundRectPath } from './renderer.js?v=4';

const STORAGE_KEYS = {
  BEST: 'punpun_merge_best_v1',
  EMPERORS: 'punpun_merge_emperors_v1',
  UNLOCKED: 'punpun_merge_unlocked_v1',
  SESSION: 'punpun_merge_session_v1',
};

function safeGet(key, fallback = '') {
  try {
    return localStorage.getItem(key) ?? fallback;
  } catch (_) {
    return fallback;
  }
}

function safeSet(key, val) {
  try {
    localStorage.setItem(key, val);
  } catch (_) {}
}

function safeRemove(key) {
  try {
    localStorage.removeItem(key);
  } catch (_) {}
}

class PunpunMergeGame {
  constructor() {
    this.canvas = document.getElementById('gameCanvas');
    this.stageWrap = document.getElementById('stageWrap');
    this.renderer = new Renderer(this.canvas);

    this.balls = [];
    this.particles = [];
    this.rings = [];
    this.pawSlaps = [];
    this.floatingTexts = [];

    this.score = 0;
    this.bestScore = parseInt(safeGet(STORAGE_KEYS.BEST, '0'), 10) || 0;
    this.emperorCount = parseInt(safeGet(STORAGE_KEYS.EMPERORS, '0'), 10) || 0;
    this.unlockedSet = this.loadUnlockedSet();

    this.currentTier = 0;
    this.nextTier = this.rollSpawnTier();
    this.maxSessionTier = 0;

    this.aimX = WORLD.WIDTH / 2;
    this.dropCooldown = 0;
    this.dangerTimer = 0;
    this.combo = 0;
    this.comboTimer = 0;
    this.energy = 0;
    this.skills = { shake: 1, pop: 1, upgrade: 1 };
    this.activeSkillMode = null; // null | 'pop' | 'upgrade'
    this.hoveredBallId = null;

    this.shakeTimer = 0;
    this.screenKick = 0;
    this.shakeOffset = { x: 0, y: 0 };

    this.gameOver = false;
    this.celebratedThisRun = false;
    this.elapsed = 0;
    this.keysDown = new Set();
    this.isPointerDragging = false;
    this.saveThrottle = 0;

    this.bindUI();
    this.bindControls();

    // 尝试恢复未结束的存档局，否则开新局
    if (!this.restoreSession()) {
      this.startNewGame(false);
    } else {
      this.syncAllUI();
    }

    this.lastFrameTime = performance.now();
    requestAnimationFrame((now) => this.loop(now));
  }

  loadUnlockedSet() {
    try {
      const raw = JSON.parse(safeGet(STORAGE_KEYS.UNLOCKED, '[0,1,2]'));
      if (Array.isArray(raw)) return new Set(raw);
    } catch (_) {}
    return new Set([0, 1, 2]);
  }

  saveUnlockedSet() {
    safeSet(STORAGE_KEYS.UNLOCKED, JSON.stringify([...this.unlockedSet]));
  }

  rollSpawnTier() {
    const total = SPAWN_WEIGHTS.reduce((acc, item) => acc + item.weight, 0);
    let r = Math.random() * total;
    for (const item of SPAWN_WEIGHTS) {
      r -= item.weight;
      if (r <= 0) return item.tierIndex;
    }
    return 0;
  }

  clampAimX(x, tierIndex = this.currentTier) {
    const r = TIERS[tierIndex].radius;
    const minX = WORLD.WALL_PAD + r + 2;
    const maxX = WORLD.WIDTH - WORLD.WALL_PAD - r - 2;
    return Math.max(minX, Math.min(maxX, x));
  }

  startNewGame(playSfx = true) {
    if (playSfx) sound.playClick();
    this.balls = [];
    this.particles = [];
    this.rings = [];
    this.pawSlaps = [];
    this.floatingTexts = [];

    this.score = 0;
    this.currentTier = this.rollSpawnTier();
    this.nextTier = this.rollSpawnTier();
    this.maxSessionTier = Math.max(this.currentTier, this.nextTier);
    this.aimX = WORLD.WIDTH / 2;
    this.dropCooldown = 0;
    this.dangerTimer = 0;
    this.combo = 0;
    this.comboTimer = 0;
    this.energy = 0;
    this.skills = { shake: 1, pop: 1, upgrade: 1 };
    this.activeSkillMode = null;
    this.hoveredBallId = null;
    this.gameOver = false;
    this.celebratedThisRun = false;

    safeRemove(STORAGE_KEYS.SESSION);
    this.hideAllModals();
    this.syncAllUI();
  }

  saveSession() {
    if (this.gameOver) {
      safeRemove(STORAGE_KEYS.SESSION);
      return;
    }
    const payload = {
      score: this.score,
      currentTier: this.currentTier,
      nextTier: this.nextTier,
      maxSessionTier: this.maxSessionTier,
      energy: this.energy,
      skills: this.skills,
      celebratedThisRun: this.celebratedThisRun,
      balls: this.balls.map((b) => ({
        t: b.tierIndex,
        x: Math.round(b.x * 10) / 10,
        y: Math.round(b.y * 10) / 10,
        a: Math.round(b.angle * 100) / 100,
      })),
    };
    safeSet(STORAGE_KEYS.SESSION, JSON.stringify(payload));
  }

  restoreSession() {
    try {
      const raw = safeGet(STORAGE_KEYS.SESSION, '');
      if (!raw) return false;
      const data = JSON.parse(raw);
      if (!data || !Array.isArray(data.balls) || data.balls.length === 0) return false;

      this.score = Number(data.score) || 0;
      this.currentTier = Number(data.currentTier) || 0;
      this.nextTier = Number(data.nextTier) || 0;
      this.maxSessionTier = Number(data.maxSessionTier) || 0;
      this.energy = Math.min(WORLD.ENERGY_MAX, Math.max(0, Number(data.energy) || 0));
      if (data.skills) {
        // 每种道具严格限制最多 MAX_SKILL_STACK (3) 个
        this.skills = {
          shake: Math.min(WORLD.MAX_SKILL_STACK, Math.max(0, Number(data.skills.shake) || 0)),
          pop: Math.min(WORLD.MAX_SKILL_STACK, Math.max(0, Number(data.skills.pop) || 0)),
          upgrade: Math.min(WORLD.MAX_SKILL_STACK, Math.max(0, Number(data.skills.upgrade) || 0)),
        };
        if (this.areAllSkillsMaxed()) {
          this.energy = 0;
        }
      }
      this.celebratedThisRun = Boolean(data.celebratedThisRun);
      this.balls = data.balls.map((item) =>
        createBall(item.t, item.x, item.y, { angle: item.a || 0, age: 2.0 })
      );
      this.aimX = this.clampAimX(WORLD.WIDTH / 2);
      return true;
    } catch (_) {
      return false;
    }
  }

  // ============ UI 绑定与实时同步 ============
  bindUI() {
    document.querySelectorAll('.js-btn-sound').forEach((btn) => {
      btn.addEventListener('click', () => {
        sound.toggleMute();
        this.syncSoundBtns();
      });
    });

    document.querySelectorAll('.js-btn-dex').forEach((btn) => {
      btn.addEventListener('click', () => {
        sound.playClick();
        this.openDexModal();
      });
    });

    document.querySelectorAll('.js-btn-restart').forEach((btn) => {
      btn.addEventListener('click', () => {
        sound.playClick();
        if (this.balls.length <= 2 || this.gameOver) {
          this.startNewGame(false);
        } else {
          document.getElementById('restartModal').hidden = false;
        }
      });
    });

    document.getElementById('confirmRestartBtn').addEventListener('click', () => {
      this.startNewGame(true);
    });
    document.getElementById('cancelRestartBtn').addEventListener('click', () => {
      sound.playClick();
      document.getElementById('restartModal').hidden = true;
    });

    document.getElementById('closeDexBtn').addEventListener('click', () => {
      sound.playClick();
      document.getElementById('dexModal').hidden = true;
    });

    document.getElementById('cancelSkillBtn').addEventListener('click', () => {
      sound.playClick();
      this.setSkillMode(null);
    });

    document.getElementById('playAgainBtn').addEventListener('click', () => {
      this.startNewGame(true);
    });

    document.getElementById('saveCardBtn').addEventListener('click', () => {
      sound.playClick();
      this.downloadPostcard();
    });

    document.getElementById('celebContinueBtn').addEventListener('click', () => {
      sound.playClick();
      document.getElementById('celebModal').hidden = true;
    });

    document.getElementById('celebCardBtn').addEventListener('click', () => {
      sound.playClick();
      this.downloadPostcard();
    });

    const closePostcardBtn = document.getElementById('closePostcardBtn');
    if (closePostcardBtn) {
      closePostcardBtn.addEventListener('click', () => {
        sound.playClick();
        document.getElementById('postcardModal').hidden = true;
      });
    }

    // 点击遮罩关闭弹窗
    ['dexModal', 'restartModal', 'celebModal', 'postcardModal'].forEach((id) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.addEventListener('click', (e) => {
        if (e.target === el) el.hidden = true;
      });
    });

    // 道具按钮（同时适配电脑右栏与手机底栏）
    document.querySelectorAll('[data-skill]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const skillId = btn.getAttribute('data-skill');
        this.activateSkill(skillId);
      });
    });

    const onViewportResize = () => {
      this.renderer.resize();
      this.renderEvoWheel();
      this.syncNextPreview();
    };
    window.addEventListener('resize', onViewportResize);
    if (typeof ResizeObserver !== 'undefined' && this.renderer.stageCol) {
      new ResizeObserver(() => this.renderer.fitStage()).observe(this.renderer.stageCol);
    }
    requestAnimationFrame(() => this.renderer.fitStage());
  }

  hideAllModals() {
    ['dexModal', 'resultModal', 'restartModal', 'celebModal', 'postcardModal'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.hidden = true;
    });
  }

  syncSoundBtns() {
    const icon = sound.muted ? '🔇' : '🔊';
    document.querySelectorAll('.js-btn-sound').forEach((el) => {
      el.textContent = icon;
    });
  }

  syncScores() {
    if (this.score > this.bestScore) {
      this.bestScore = this.score;
      safeSet(STORAGE_KEYS.BEST, String(this.bestScore));
    }
    document.querySelectorAll('.js-score').forEach((el) => {
      el.textContent = this.score.toLocaleString();
    });
    document.querySelectorAll('.js-best').forEach((el) => {
      el.textContent = this.bestScore.toLocaleString();
    });
    document.querySelectorAll('.js-emperor-count').forEach((el) => {
      el.textContent = String(this.emperorCount);
    });
  }

  syncNextPreview() {
    const tier = TIERS[this.nextTier];
    const url = this.renderer.getIconDataURL(this.nextTier, 68);
    document.querySelectorAll('.js-next-icon').forEach((img) => {
      img.src = url;
      img.alt = tier.name;
    });
    document.querySelectorAll('.js-next-name').forEach((el) => {
      el.textContent = `Lv.${tier.level} ${tier.name}`;
    });
  }

  areAllSkillsMaxed() {
    return ['shake', 'pop', 'upgrade'].every(
      (k) => (this.skills[k] || 0) >= WORLD.MAX_SKILL_STACK
    );
  }

  syncEnergyAndSkills() {
    const allMaxed = this.areAllSkillsMaxed();
    const pct = allMaxed ? 100 : Math.min(100, Math.round((this.energy / WORLD.ENERGY_MAX) * 100));

    document.querySelectorAll('.js-energy-fill').forEach((el) => {
      el.style.width = `${pct}%`;
    });
    document.querySelectorAll('.js-energy-text').forEach((el) => {
      el.textContent = allMaxed ? '已满' : `${pct}%`;
    });
    document.querySelectorAll('.js-quota-label').forEach((el) => {
      el.textContent = allMaxed
        ? `(全部满仓 ${WORLD.MAX_SKILL_STACK}/${WORLD.MAX_SKILL_STACK})`
        : `(每种上限 ${WORLD.MAX_SKILL_STACK} 个)`;
    });

    document.querySelectorAll('[data-skill]').forEach((btn) => {
      const id = btn.getAttribute('data-skill');
      const count = this.skills[id] || 0;
      const badge = btn.querySelector('.skill-count');
      if (badge) {
        badge.textContent = `${count}/${WORLD.MAX_SKILL_STACK}`;
        badge.classList.toggle('is-max', count >= WORLD.MAX_SKILL_STACK);
      }
      btn.classList.toggle('is-empty', count <= 0);
      btn.classList.toggle('is-active', this.activeSkillMode === id);
    });

    const aimToast = document.getElementById('aimToast');
    const aimToastText = document.getElementById('aimToastText');
    if (this.activeSkillMode === 'pop') {
      aimToastText.textContent = '🐾 点击罐内任意小球拍飞它';
      aimToast.hidden = false;
    } else if (this.activeSkillMode === 'upgrade') {
      aimToastText.textContent = '🪄 点击罐内猫球原地进化一阶';
      aimToast.hidden = false;
    } else {
      aimToast.hidden = true;
    }
  }

  renderEvoWheel() {
    const container = document.getElementById('evoWheel');
    if (!container) return;
    container.innerHTML = '';

    TIERS.forEach((tier, idx) => {
      const unlocked = this.unlockedSet.has(idx);
      const slot = document.createElement('div');
      slot.className = `evo-slot${unlocked ? ' is-unlocked' : ''}${idx === 10 ? ' is-emperor' : ''}`;
      slot.title = unlocked ? `Lv.${tier.level} ${tier.name}：${tier.desc}` : `Lv.${tier.level} 尚未解锁`;

      const img = document.createElement('img');
      img.src = this.renderer.getIconDataURL(idx, 56);
      img.alt = tier.name;

      const lbl = document.createElement('span');
      lbl.textContent = idx === 10 ? `👑 ${tier.shortName}` : `${tier.level}.${tier.shortName}`;

      slot.appendChild(img);
      slot.appendChild(lbl);
      slot.addEventListener('click', () => {
        sound.playClick();
        this.openDexModal();
      });
      container.appendChild(slot);
    });
  }

  openDexModal() {
    const stamp = document.getElementById('realCatStamp');
    if (this.unlockedSet.has(10) || this.emperorCount > 0) {
      stamp.textContent = `🏅 已认证 · 累计合出 ${Math.max(1, this.emperorCount)} 只胖胖`;
      stamp.classList.remove('locked');
    } else {
      stamp.textContent = '🔒 合出 Lv.11 点亮真猫金印';
      stamp.classList.add('locked');
    }

    const grid = document.getElementById('dexGrid');
    grid.innerHTML = '';
    TIERS.forEach((tier, idx) => {
      const unlocked = this.unlockedSet.has(idx);
      const card = document.createElement('div');
      card.className = `dex-item${unlocked ? ' unlocked' : ''}`;
      card.innerHTML = `
        <div class="dex-item-top">
          <img src="${this.renderer.getIconDataURL(idx, 64)}" alt="${tier.name}" />
          <div>
            <div class="dex-lvl">LV.${tier.level} · +${tier.score}分</div>
            <div class="dex-name">${unlocked ? tier.name : '？？？'}</div>
          </div>
        </div>
        <p class="dex-desc">${unlocked ? tier.desc : '继续合成更高阶的胖胖伙伴即可解锁图鉴档案。'}</p>
      `;
      grid.appendChild(card);
    });

    document.getElementById('dexModal').hidden = false;
  }

  syncAllUI() {
    this.syncSoundBtns();
    this.syncScores();
    this.syncNextPreview();
    this.syncEnergyAndSkills();
    this.renderEvoWheel();
  }

  // ============ 双端丝滑操控（触屏 Pointer Events + 鼠标 + 键盘全适配） ============
  canvasCoords(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    const scaleX = WORLD.WIDTH / rect.width;
    const scaleY = WORLD.HEIGHT / rect.height;
    return {
      x: (clientX - rect.left) * scaleX,
      y: (clientY - rect.top) * scaleY,
    };
  }

  findBallAt(wx, wy) {
    // 优先命中离点击中心最近的球（略微放宽触屏判定半径 +8px 方便手机手指点选）
    let best = null;
    let bestDist = Infinity;
    for (const b of this.balls) {
      const d = Math.hypot(b.x - wx, b.y - wy);
      if (d <= b.radius + 8 && d < bestDist) {
        best = b;
        bestDist = d;
      }
    }
    return best;
  }

  bindControls() {
    this.canvas.addEventListener('pointerdown', (e) => {
      if (this.gameOver) return;
      sound.init();
      const pt = this.canvasCoords(e.clientX, e.clientY);

      if (this.activeSkillMode) {
        this.applyTargetedSkillAt(pt.x, pt.y);
        return;
      }

      this.isPointerDragging = true;
      try {
        this.canvas.setPointerCapture(e.pointerId);
      } catch (_) {}
      this.aimX = this.clampAimX(pt.x);
    });

    this.canvas.addEventListener('pointermove', (e) => {
      if (this.gameOver) return;
      const pt = this.canvasCoords(e.clientX, e.clientY);

      if (this.activeSkillMode) {
        const hit = this.findBallAt(pt.x, pt.y);
        this.hoveredBallId = hit ? hit.id : null;
        return;
      }

      // 电脑鼠标悬停即实时跟随瞄准；手机触屏按住滑动实时瞄准
      if (e.pointerType === 'mouse' || this.isPointerDragging) {
        this.aimX = this.clampAimX(pt.x);
      }
    });

    const finishDrop = (e) => {
      if (!this.isPointerDragging) return;
      this.isPointerDragging = false;
      try {
        this.canvas.releasePointerCapture(e.pointerId);
      } catch (_) {}
      if (!this.gameOver && !this.activeSkillMode) {
        const pt = this.canvasCoords(e.clientX, e.clientY);
        this.aimX = this.clampAimX(pt.x);
        this.dropCurrentBall();
      }
    };

    this.canvas.addEventListener('pointerup', finishDrop);
    this.canvas.addEventListener('pointercancel', () => {
      this.isPointerDragging = false;
    });

    // 电脑键盘全快捷键操控
    window.addEventListener('keydown', (e) => {
      if (e.target && ['INPUT', 'TEXTAREA'].includes(e.target.tagName)) return;

      if (e.key === 'Escape' && this.activeSkillMode) {
        this.setSkillMode(null);
        return;
      }

      this.keysDown.add(e.code);

      if (['Space', 'Enter', 'ArrowDown', 'KeyS'].includes(e.code)) {
        // 若当前没有弹窗打开，空格/回车直接投放
        if (this.anyModalOpen()) return;
        e.preventDefault();
        if (!this.activeSkillMode) this.dropCurrentBall();
      } else if (e.key === '1') {
        if (!this.anyModalOpen()) this.activateSkill('shake');
      } else if (e.key === '2') {
        if (!this.anyModalOpen()) this.activateSkill('pop');
      } else if (e.key === '3') {
        if (!this.anyModalOpen()) this.activateSkill('upgrade');
      }
    });

    window.addEventListener('keyup', (e) => {
      this.keysDown.delete(e.code);
    });
  }

  anyModalOpen() {
    return ['dexModal', 'resultModal', 'restartModal', 'celebModal', 'postcardModal'].some((id) => {
      const el = document.getElementById(id);
      return el && !el.hidden;
    });
  }

  dropCurrentBall() {
    if (this.gameOver || this.dropCooldown > 0) return;

    const tierIdx = this.currentTier;
    // 添加极微小的水平随机扰动 (±0.4px)，防止垂直叠罗汉无限死锁
    const jitter = (Math.random() - 0.5) * 0.8;
    const x = this.clampAimX(this.aimX + jitter, tierIdx);
    const ball = createBall(tierIdx, x, WORLD.DROP_Y, { vy: 45 });
    this.balls.push(ball);

    sound.playDrop(tierIdx);

    this.unlockTier(tierIdx, false);
    this.currentTier = this.nextTier;
    this.nextTier = this.rollSpawnTier();
    this.aimX = this.clampAimX(this.aimX, this.currentTier);
    this.dropCooldown = WORLD.DROP_COOLDOWN;

    this.syncNextPreview();
    this.saveSession();
  }

  // ============ 三大抖音风救命爽感道具 ============
  setSkillMode(mode) {
    this.activeSkillMode = mode;
    this.hoveredBallId = null;
    this.syncEnergyAndSkills();
  }

  activateSkill(skillId) {
    if (this.gameOver) return;
    const count = this.skills[skillId] || 0;
    if (count <= 0) {
      this.spawnFloatingText(WORLD.WIDTH / 2, WORLD.DANGER_Y + 34, '攒满猫薄荷能量即可补充道具喵~', '#FFF4CE', 14);
      sound.playClick();
      return;
    }

    if (skillId === 'shake') {
      if (this.shakeTimer > 0) return;
      this.setSkillMode(null);
      this.skills.shake--;
      this.shakeTimer = 0.58;
      this.stageWrap.classList.remove('is-shaking');
      void this.stageWrap.offsetWidth;
      this.stageWrap.classList.add('is-shaking');
      sound.playSkill('shake');
      this.spawnFloatingText(WORLD.WIDTH / 2, WORLD.HEIGHT * 0.34, '🌪️ 颠一颠！', '#FFE082', 24);
      this.syncEnergyAndSkills();
      this.saveSession();
    } else if (skillId === 'pop' || skillId === 'upgrade') {
      if (this.balls.length === 0) return;
      sound.playClick();
      this.setSkillMode(this.activeSkillMode === skillId ? null : skillId);
    }
  }

  applyTargetedSkillAt(wx, wy) {
    const target = this.findBallAt(wx, wy);
    if (!target) return;

    if (this.activeSkillMode === 'pop') {
      this.skills.pop--;
      sound.playSkill('pop');
      this.pawSlaps.push({ x: target.x, y: target.y, scale: 0.4, alpha: 1, timer: 0.36 });
      this.spawnBurst(target.x, target.y, TIERS[target.tierIndex].bg, 20);
      this.spawnFloatingText(target.x, target.y - 12, '🐾 拍飞!', '#FFB5C2', 21);
      this.balls = this.balls.filter((b) => b.id !== target.id);
      this.setSkillMode(null);
      this.saveSession();
    } else if (this.activeSkillMode === 'upgrade') {
      if (target.tierIndex >= TIERS.length - 1) {
        this.spawnFloatingText(target.x, target.y - 20, '已经是满级胖胖啦！', '#FFE082', 15);
        return;
      }
      this.skills.upgrade--;
      sound.playSkill('upgrade');
      const nextIdx = target.tierIndex + 1;
      const newTier = TIERS[nextIdx];
      target.tierIndex = nextIdx;
      target.radius = newTier.radius;
      target.mass = newTier.radius * newTier.radius * 0.01;
      target.y = Math.min(target.y, WORLD.HEIGHT - WORLD.FLOOR_PAD - newTier.radius);
      target.x = this.clampAimX(target.x, nextIdx);
      target.spawnScale = 0.62;
      target.spawnScaleVel = 8.2;
      target.flashAlpha = 0.75;
      target.happyTimer = 1.2;

      this.spawnBurst(target.x, target.y, '#FFD166', 22);
      this.rings.push({ x: target.x, y: target.y, r: target.radius * 0.6, maxR: target.radius * 1.9, alpha: 0.85, lineWidth: 4, color: '#FFD166' });
      this.spawnFloatingText(target.x, target.y - 18, `🪄 进化 Lv.${newTier.level}!`, '#A8F0C6', 21);
      this.unlockTier(nextIdx, true);
      this.setSkillMode(null);
      this.saveSession();
    }
  }

  // ============ 合成结算、连击能量与特效 ============
  handleMerges(mergePairs) {
    if (mergePairs.length === 0) return;

    // 移除已被标记合并的旧球
    this.balls = this.balls.filter((b) => !b.merging);

    for (const [a, b] of mergePairs) {
      const mx = (a.x + b.x) * 0.5;
      const my = (a.y + b.y) * 0.5;
      const tierIdx = a.tierIndex;

      // 连击刷新
      this.combo = this.comboTimer > 0 ? this.combo + 1 : 1;
      this.comboTimer = WORLD.COMBO_WINDOW;

      if (tierIdx === TIERS.length - 1) {
        // 终极彩蛋：两只 Lv.11 巨无霸胖胖合体飞升清场大礼花！
        const bonus = 1000;
        this.score += bonus;
        sound.playFanfare();
        this.screenKick = 9;
        this.spawnBurst(mx, my, '#FFD166', 46);
        this.rings.push({ x: mx, y: my, r: 24, maxR: 240, alpha: 1, lineWidth: 6, color: '#FFD166' });
        this.spawnFloatingText(mx, my - 20, `👑 双胖飞升 +${bonus}!`, '#FFD166', 27);
        this.applyShockwave(mx, my, 240, 320);
        continue;
      }

      const nextIdx = tierIdx + 1;
      const nextTier = TIERS[nextIdx];
      const avgVx = (a.vx + b.vx) * 0.4;
      const avgVy = Math.min(40, (a.vy + b.vy) * 0.35 - 35);

      const clampedX = Math.max(
        WORLD.WALL_PAD + nextTier.radius,
        Math.min(WORLD.WIDTH - WORLD.WALL_PAD - nextTier.radius, mx)
      );
      const clampedY = Math.min(WORLD.HEIGHT - WORLD.FLOOR_PAD - nextTier.radius, my);

      const mergedBall = createBall(nextIdx, clampedX, clampedY, {
        vx: avgVx,
        vy: avgVy,
        isMerged: true,
      });
      this.balls.push(mergedBall);

      // 连击倍率计分
      const comboMult = 1 + Math.min(1.5, (this.combo - 1) * 0.25);
      const gained = Math.round(nextTier.score * comboMult);
      this.score += gained;

      // 积攒猫薄荷能量（满 100 自动随机奖励 1 个实用道具！）
      this.addEnergy(nextTier.energy + (this.combo > 1 ? this.combo * 4 : 0));

      // 音效 & 微震屏 & 冲击波推开紧邻小球制造爽快连锁
      sound.playMerge(nextIdx, this.combo);
      if (nextIdx >= 6 || this.combo >= 3) {
        this.screenKick = Math.min(7, 2 + nextIdx * 0.38);
      }
      this.applyShockwave(clampedX, clampedY, nextTier.radius * 2.1, 125 + nextIdx * 14);

      // 粒子与光圈特效
      this.spawnBurst(clampedX, clampedY, nextTier.bg, 14 + nextIdx * 2);
      this.rings.push({
        x: clampedX,
        y: clampedY,
        r: nextTier.radius * 0.55,
        maxR: nextTier.radius * 1.75,
        alpha: 0.82,
        lineWidth: nextIdx >= 8 ? 4.5 : 3,
        color: nextIdx >= 9 ? '#FFD166' : '#FFFDF7',
      });

      this.spawnFloatingText(clampedX, clampedY - nextTier.radius * 0.35, `+${gained}`, '#FFFDF7', nextIdx >= 7 ? 21 : 17);

      if (this.combo >= 2) {
        const quote = COMBO_QUOTES[Math.min(COMBO_QUOTES.length - 1, this.combo)] || `狂暴连击! x${this.combo}`;
        this.spawnFloatingText(
          Math.max(85, Math.min(WORLD.WIDTH - 85, clampedX)),
          Math.max(80, clampedY - nextTier.radius - 16),
          quote,
          '#FFD166',
          22
        );
      }

      this.unlockTier(nextIdx, true);

      // 合成出 Lv.11 巨无霸·胖胖本尊！
      if (nextIdx === TIERS.length - 1) {
        this.emperorCount++;
        safeSet(STORAGE_KEYS.EMPERORS, String(this.emperorCount));
        if (!this.celebratedThisRun) {
          this.celebratedThisRun = true;
          setTimeout(() => {
            if (!this.gameOver) {
              document.getElementById('celebModal').hidden = false;
            }
          }, 550);
        }
      }
    }

    this.syncScores();
    this.syncEnergyAndSkills();
    this.updateComboBadge();
  }

  addEnergy(amount) {
    if (this.areAllSkillsMaxed()) {
      this.energy = 0;
      return;
    }
    this.energy += amount;

    while (this.energy >= WORLD.ENERGY_MAX) {
      // 仅从当前数量尚未达到 3 个上限的道具中挑选数量最少的一个补充
      const candidates = Object.entries(this.skills)
        .filter(([, count]) => count < WORLD.MAX_SKILL_STACK)
        .sort((a, b) => a[1] - b[1]);

      if (candidates.length === 0) {
        this.energy = 0;
        break;
      }

      this.energy -= WORLD.ENERGY_MAX;
      const giftedKey = candidates[0][0];
      this.skills[giftedKey] = Math.min(WORLD.MAX_SKILL_STACK, this.skills[giftedKey] + 1);
      const sk = SKILLS[giftedKey];
      sound.playPowerupGift();
      this.spawnFloatingText(
        WORLD.WIDTH / 2,
        WORLD.DANGER_Y + 42,
        `🌿 充能满格！${sk.icon}${sk.name} +1 (${this.skills[giftedKey]}/${WORLD.MAX_SKILL_STACK})`,
        '#A8F0C6',
        16
      );

      if (this.areAllSkillsMaxed()) {
        this.energy = 0;
        break;
      }
    }
  }

  applyShockwave(cx, cy, range, strength) {
    for (const b of this.balls) {
      const dx = b.x - cx;
      const dy = b.y - cy;
      const dist = Math.hypot(dx, dy);
      if (dist > 1 && dist < range) {
        const falloff = 1 - dist / range;
        b.vx += (dx / dist) * strength * falloff;
        b.vy += (dy / dist) * strength * falloff * 0.75;
      }
    }
  }

  unlockTier(tierIdx, notify) {
    if (tierIdx > this.maxSessionTier) {
      this.maxSessionTier = tierIdx;
    }
    if (!this.unlockedSet.has(tierIdx)) {
      this.unlockedSet.add(tierIdx);
      this.saveUnlockedSet();
      this.renderEvoWheel();

      if (notify && tierIdx >= 3) {
        const tier = TIERS[tierIdx];
        const banner = document.getElementById('unlockToast');
        document.getElementById('unlockToastIcon').src = this.renderer.getIconDataURL(tierIdx, 48);
        document.getElementById('unlockToastText').textContent = `✨ 新图鉴解锁：Lv.${tier.level} ${tier.name}`;
        banner.hidden = false;
        clearTimeout(this.unlockToastTimer);
        this.unlockToastTimer = setTimeout(() => {
          banner.hidden = true;
        }, 2500);
      }
    }
  }

  updateComboBadge() {
    const badge = document.getElementById('comboBadge');
    if (this.combo >= 2 && this.comboTimer > 0) {
      badge.textContent = `🔥 COMBO x${this.combo}`;
      badge.hidden = false;
    } else {
      badge.hidden = true;
    }
  }

  spawnBurst(x, y, baseColor, count = 16) {
    const palette = [baseColor, '#FFFDF7', '#FFD166', '#FFA8B8'];
    for (let i = 0; i < count; i++) {
      const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.35;
      const speed = 70 + Math.random() * 185;
      this.particles.push({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 35,
        size: 3 + Math.random() * 4.5,
        color: palette[i % palette.length],
        shape: i % 3 === 0 ? 'star' : 'dot',
        rot: Math.random() * Math.PI,
        rotVel: (Math.random() - 0.5) * 8,
        alpha: 1,
        life: 0.45 + Math.random() * 0.32,
      });
    }
  }

  spawnFloatingText(x, y, text, color = '#FFFDF7', fontSize = 18) {
    this.floatingTexts.push({
      x,
      y,
      vy: -52,
      text,
      color,
      fontSize,
      scale: 0.55,
      alpha: 1,
      life: 0.92,
      maxLife: 0.92,
    });
  }

  // ============ 主帧循环 ============
  loop(now) {
    const rawDt = (now - this.lastFrameTime) / 1000;
    this.lastFrameTime = now;
    const dt = Math.min(0.033, Math.max(0.001, rawDt));
    this.elapsed += dt;

    if (!this.gameOver) {
      this.update(dt);
    } else {
      this.updateEffects(dt);
    }

    this.renderer.render(this);
    requestAnimationFrame((t) => this.loop(t));
  }

  update(dt) {
    // 键盘丝滑左右移动瞄准
    if (!this.activeSkillMode && !this.anyModalOpen()) {
      const moveSpeed = this.keysDown.has('ShiftLeft') || this.keysDown.has('ShiftRight') ? 160 : 330;
      if (this.keysDown.has('ArrowLeft') || this.keysDown.has('KeyA')) {
        this.aimX = this.clampAimX(this.aimX - moveSpeed * dt);
      }
      if (this.keysDown.has('ArrowRight') || this.keysDown.has('KeyD')) {
        this.aimX = this.clampAimX(this.aimX + moveSpeed * dt);
      }
    }

    if (this.dropCooldown > 0) {
      this.dropCooldown = Math.max(0, this.dropCooldown - dt);
    }

    if (this.comboTimer > 0) {
      this.comboTimer -= dt;
      if (this.comboTimer <= 0) {
        this.combo = 0;
        this.updateComboBadge();
      }
    }

    if (this.shakeTimer > 0) {
      this.shakeTimer = Math.max(0, this.shakeTimer - dt);
    }

    if (this.screenKick > 0) {
      this.shakeOffset.x = (Math.random() - 0.5) * this.screenKick * 2;
      this.shakeOffset.y = (Math.random() - 0.5) * this.screenKick * 2;
      this.screenKick = Math.max(0, this.screenKick - dt * 28);
    } else {
      this.shakeOffset.x = 0;
      this.shakeOffset.y = 0;
    }

    // 物理步进
    const { mergePairs, maxImpact } = stepPhysics(this, dt);

    if (mergePairs.length > 0) {
      this.handleMerges(mergePairs);
    } else if (maxImpact > 150) {
      sound.playBump((maxImpact - 130) / 520);
    }

    // 顶部警戒线溢出检测（仅对已落稳存活 > 1.15s 的球生效，杜绝刚投放误判）
    let anyOverflow = false;
    for (const b of this.balls) {
      if (b.age > 1.15 && b.y - b.radius < WORLD.DANGER_Y) {
        b.inDanger = true;
        anyOverflow = true;
      } else {
        b.inDanger = false;
      }
    }

    if (anyOverflow) {
      this.dangerTimer += dt;
      if (this.dangerTimer >= WORLD.DANGER_LIMIT) {
        this.triggerGameOver();
      }
    } else {
      this.dangerTimer = Math.max(0, this.dangerTimer - dt * 1.8);
    }

    this.updateEffects(dt);

    // 定期轻量自动存档
    this.saveThrottle += dt;
    if (this.saveThrottle >= 2.5) {
      this.saveThrottle = 0;
      this.saveSession();
    }
  }

  updateEffects(dt) {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.particles.splice(i, 1);
        continue;
      }
      p.vy += 380 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.rotVel * dt;
      p.alpha = Math.min(1, p.life * 2.4);
    }

    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.r += (r.maxR - r.r) * Math.min(1, dt * 12);
      r.alpha -= dt * 2.3;
      if (r.alpha <= 0) this.rings.splice(i, 1);
    }

    for (let i = this.pawSlaps.length - 1; i >= 0; i--) {
      const paw = this.pawSlaps[i];
      paw.timer -= dt;
      paw.scale += (1.12 - paw.scale) * Math.min(1, dt * 18);
      paw.alpha = Math.min(1, paw.timer * 3.5);
      if (paw.timer <= 0) this.pawSlaps.splice(i, 1);
    }

    for (let i = this.floatingTexts.length - 1; i >= 0; i--) {
      const ft = this.floatingTexts[i];
      ft.life -= dt;
      if (ft.life <= 0) {
        this.floatingTexts.splice(i, 1);
        continue;
      }
      ft.y += ft.vy * dt;
      ft.vy *= 0.94;
      ft.scale += (1 - ft.scale) * Math.min(1, dt * 16);
      ft.alpha = Math.min(1, ft.life / (ft.maxLife * 0.4));
    }
  }

  triggerGameOver() {
    this.gameOver = true;
    this.setSkillMode(null);
    sound.playGameOver();

    const isNewBest = this.score >= this.bestScore && this.score > 0;
    this.syncScores();
    safeRemove(STORAGE_KEYS.SESSION);

    const maxTier = TIERS[this.maxSessionTier] || TIERS[0];
    document.getElementById('newRecordBadge').hidden = !isNewBest;
    document.getElementById('finalMaxIcon').src = this.renderer.getIconDataURL(this.maxSessionTier, 72);
    document.getElementById('finalMaxName').textContent = `Lv.${maxTier.level} ${maxTier.name}`;
    document.getElementById('finalScore').textContent = this.score.toLocaleString();
    document.getElementById('finalBest').textContent = this.bestScore.toLocaleString();

    document.getElementById('resultModal').hidden = false;
  }

  // ============ 一键生成工坊邮戳风「胖胖战绩明信片」PNG ============
  downloadPostcard() {
    const card = document.createElement('canvas');
    card.width = 720;
    card.height = 460;
    const g = card.getContext('2d');

    // 奶油纸底与格纹
    g.fillStyle = '#F4F1E8';
    g.fillRect(0, 0, 720, 460);
    g.strokeStyle = 'rgba(30, 42, 36, 0.06)';
    g.lineWidth = 1;
    for (let x = 24; x < 720; x += 28) {
      g.beginPath();
      g.moveTo(x, 0);
      g.lineTo(x, 460);
      g.stroke();
    }
    for (let y = 24; y < 460; y += 28) {
      g.beginPath();
      g.moveTo(0, y);
      g.lineTo(720, y);
      g.stroke();
    }

    // 硬边阴影主卡片
    g.fillStyle = '#1E2A24';
    g.beginPath();
    roundRectPath(g, 30, 30, 666, 406, 16);
    g.fill();

    g.fillStyle = '#FFFDF7';
    g.strokeStyle = '#1E2A24';
    g.lineWidth = 3;
    g.beginPath();
    roundRectPath(g, 22, 22, 666, 406, 16);
    g.fill();
    g.stroke();

    // 顶部邮戳栏
    g.fillStyle = '#244536';
    g.font = '700 14px ui-monospace, SFMono-Regular, Menlo, monospace';
    g.fillText('🐾 PUNPUNMAAU ARCADE POSTCARD // 合成大胖胖', 52, 64);

    const today = new Date().toISOString().slice(0, 10);
    g.fillStyle = '#5F675B';
    g.textAlign = 'right';
    g.fillText(`DATE: ${today}`, 658, 64);
    g.textAlign = 'left';

    g.strokeStyle = 'rgba(30, 42, 36, 0.16)';
    g.lineWidth = 1.5;
    g.beginPath();
    g.moveTo(52, 82);
    g.lineTo(658, 82);
    g.stroke();

    // 左侧最高合成角色大插画
    const maxIdx = this.maxSessionTier;
    const maxTier = TIERS[maxIdx];
    g.save();
    g.translate(168, 232);
    const scale = 92 / maxTier.radius;
    g.scale(scale, scale);
    this.renderer.drawCharacterBase(g, maxTier, maxTier.radius);
    this.renderer.drawFace(g, maxTier, maxTier.radius, {
      blinking: false,
      happy: true,
      shock: false,
      danger: false,
      time: 0,
    });
    this.renderer.drawWorldGloss(g, maxTier, maxTier.radius);
    g.restore();

    // 右侧战绩数据
    g.fillStyle = '#A34D36';
    g.font = '700 15px "Avenir Next", "PingFang SC", "Microsoft YaHei", sans-serif';
    g.fillText(`最高合成：Lv.${maxTier.level} ${maxTier.name}`, 310, 134);

    g.fillStyle = '#1E2A24';
    g.font = '900 62px ui-monospace, SFMono-Regular, Menlo, monospace';
    g.fillText(this.score.toLocaleString(), 308, 206);

    g.fillStyle = '#5F675B';
    g.font = '700 15px "Avenir Next", "PingFang SC", "Microsoft YaHei", sans-serif';
    g.fillText(`历史最高纪录：${this.bestScore.toLocaleString()} 分`, 310, 246);
    g.fillText(`累计合成胖胖猫皇：${this.emperorCount} 只`, 310, 276);

    // 红色旋转方印章
    g.save();
    g.translate(586, 152);
    g.rotate(-0.12);
    g.strokeStyle = '#A34D36';
    g.lineWidth = 2.6;
    g.strokeRect(-44, -20, 88, 40);
    g.fillStyle = '#A34D36';
    g.font = '800 15px Georgia, "Songti SC", serif';
    g.textAlign = 'center';
    g.fillText('胖胖认证', 0, 6);
    g.restore();

    // 底部在线试玩地址条
    g.fillStyle = '#1E2A24';
    g.beginPath();
    roundRectPath(g, 52, 344, 606, 54, 10);
    g.fill();

    g.fillStyle = '#FFD670';
    g.font = '700 15px ui-monospace, SFMono-Regular, Menlo, monospace';
    g.fillText('▶ 在线挑战：https://hicojuxy.github.io/punpun-merge/', 74, 377);

    const dataUrl = card.toDataURL('image/png');
    const previewImg = document.getElementById('postcardPreviewImg');
    const modal = document.getElementById('postcardModal');
    if (previewImg && modal) {
      previewImg.src = dataUrl;
      modal.hidden = false;
    }

    try {
      const link = document.createElement('a');
      link.download = `punpun-merge-${this.score}.png`;
      link.href = dataUrl;
      link.click();
    } catch (_) {}
  }
}

window.addEventListener('DOMContentLoaded', () => {
  window.punpunSound = sound;
  window.punpunGame = new PunpunMergeGame();
});
