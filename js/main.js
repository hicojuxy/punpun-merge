// 胖胖果冻罐 (Punpun Merge) — 主游戏循环、双端输入控制、道具状态机与战绩明信片导出

import { canUpgradeTier, COMBO_QUOTES, SKILLS, SPAWN_WEIGHTS, TIERS, WORLD } from './config.js?v=13';
import { ACHIEVEMENTS, MODES, claim, cleanStats, clockText, dayKey, freshStats, seededAt } from './modes.js?v=11';
import { sound } from './audio.js?v=11';
import { createBall, stepPhysics } from './physics.js?v=11';
import { Renderer, roundRectPath } from './renderer.js?v=13';

const STORAGE_KEYS = {
  BEST: 'punpun_merge_best_v1',
  EMPERORS: 'punpun_merge_emperors_v1',
  UNLOCKED: 'punpun_merge_unlocked_v1',
  SESSION: 'punpun_merge_session_v1',
  FPS_TARGET: 'punpun_merge_fps_target_v1',
  THEME: 'punpun_merge_theme_v1',
  MODE: 'punpun_merge_mode_v1',
  STATS: 'punpun_merge_stats_v1',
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

// 经典模式沿用旧键名，老玩家的最高分和没打完的一局都能接上
const bestKey = (mode) => (mode === 'classic' ? STORAGE_KEYS.BEST : `${STORAGE_KEYS.BEST}_${mode}`);
const sessionKey = (mode) => (mode === 'classic' ? STORAGE_KEYS.SESSION : `${STORAGE_KEYS.SESSION}_${mode}`);
const MODAL_IDS = ['dexModal', 'resultModal', 'restartModal', 'celebModal', 'postcardModal', 'modeModal'];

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
    const savedMode = safeGet(STORAGE_KEYS.MODE, 'classic');
    this.mode = Object.hasOwn(MODES, savedMode) ? savedMode : 'classic';
    this.today = dayKey();
    this.bestScore = this.loadBest(this.mode);
    this.stats = this.loadStats();
    this.emperorCount = parseInt(safeGet(STORAGE_KEYS.EMPERORS, '0'), 10) || 0;
    this.unlockedSet = this.loadUnlockedSet();
    // 默认开启 120 帧极速高刷模式（支持切换 120 / 60）
    this.targetFps = parseInt(safeGet(STORAGE_KEYS.FPS_TARGET, '120'), 10) === 60 ? 60 : 120;
    const savedTheme = safeGet(STORAGE_KEYS.THEME, '');
    this.darkMode =
      savedTheme === 'dark'
        ? true
        : savedTheme === 'light'
          ? false
          : Boolean(window.matchMedia?.('(prefers-color-scheme: dark)').matches);
    this.applyTheme(this.darkMode, false);

    this.rollIndex = 0;
    this.currentTier = 0;
    this.nextTier = 0;
    this.maxSessionTier = 0;
    this.timeLeft = 0;
    this.undoState = null;

    this.aimX = WORLD.WIDTH / 2;
    this.dropCooldown = 0;
    this.dangerTimer = 0;
    this.combo = 0;
    this.comboTimer = 0;
    this.energy = 0;
    this.skillsUsedCount = 0;
    this.upgradeUsedCount = 0;
    this.skills = { pop: 1, upgrade: WORLD.UPGRADE_TOTAL_LIMIT, undo: WORLD.UNDO_TOTAL_LIMIT };
    this.activeSkillMode = null; // null | 'pop' | 'upgrade'（撤回是即点即用，不进瞄准）
    this.hoveredBallId = null;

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
    this.lastPacedTime = this.lastFrameTime;
    this.fps = this.targetFps;
    this._fpsFrames = 0;
    this._fpsAccum = 0;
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

  loadStats() {
    try {
      return cleanStats(JSON.parse(safeGet(STORAGE_KEYS.STATS, 'null')));
    } catch (_) {
      return freshStats();
    }
  }

  saveStats() {
    safeSet(STORAGE_KEYS.STATS, JSON.stringify(this.stats));
  }

  // 每日挑战的最高分只算当天的
  loadBest(mode) {
    const raw = safeGet(bestKey(mode), '0');
    if (mode !== 'daily') return parseInt(raw, 10) || 0;
    const [day, score] = raw.split('|');
    return day === this.today ? parseInt(score, 10) || 0 : 0;
  }

  saveBest() {
    safeSet(bestKey(this.mode), this.mode === 'daily' ? `${this.today}|${this.bestScore}` : String(this.bestScore));
  }

  checkAchievements() {
    const got = claim(this.stats, { best: Math.max(this.score, this.bestScore), emperors: this.emperorCount });
    got.forEach((a, i) => {
      sound.playPowerupGift();
      this.spawnFloatingText(WORLD.WIDTH / 2, WORLD.DANGER_Y + 70 + i * 24, `🏅 成就：${a.name}`, '#FFE082', 18);
    });
    if (got.length) this.saveStats();
  }

  rollSpawnTier() {
    const total = SPAWN_WEIGHTS.reduce((acc, item) => acc + item.weight, 0);
    const roll = this.mode === 'daily' ? seededAt(this.today, this.rollIndex) : Math.random();
    this.rollIndex++;
    let r = roll * total;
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
    this.today = dayKey();
    this.bestScore = this.loadBest(this.mode);
    this.rollIndex = 0;
    this.timeLeft = MODES[this.mode].limit || 0;
    this.undoState = null;
    this.keysDown.clear();
    this.currentTier = this.rollSpawnTier();
    this.nextTier = this.rollSpawnTier();
    this.maxSessionTier = Math.max(this.currentTier, this.nextTier);
    this.aimX = WORLD.WIDTH / 2;
    this.dropCooldown = 0;
    this.dangerTimer = 0;
    this.combo = 0;
    this.comboTimer = 0;
    this.energy = 0;
    this.skillsUsedCount = 0;
    this.upgradeUsedCount = 0;
    this.skills = { pop: 1, upgrade: WORLD.UPGRADE_TOTAL_LIMIT, undo: WORLD.UNDO_TOTAL_LIMIT };
    this.activeSkillMode = null;
    this.hoveredBallId = null;
    this.gameOver = false;
    this.celebratedThisRun = false;

    safeRemove(sessionKey(this.mode));
    this.hideAllModals();
    this.syncAllUI();
  }

  // 当前获取下一个新道具所需的猫薄荷能量门槛：每次使用道具后严格翻倍 (150 -> 300 -> 600 -> 1200...)
  getCurrentEnergyMax() {
    const mult = Math.pow(2, Math.min(20, this.skillsUsedCount || 0));
    return WORLD.ENERGY_BASE * mult;
  }

  saveSession() {
    if (this.gameOver) {
      safeRemove(sessionKey(this.mode));
      return;
    }
    // 空罐子没什么可存的：切到别的玩法看一眼再回来，不该留下一局空档
    if (this.balls.length === 0) {
      safeRemove(sessionKey(this.mode));
      return;
    }
    const payload = {
      day: this.today,
      rollIndex: this.rollIndex,
      timeLeft: Math.round(this.timeLeft * 10) / 10,
      score: this.score,
      currentTier: this.currentTier,
      nextTier: this.nextTier,
      maxSessionTier: this.maxSessionTier,
      energy: this.energy,
      skillsUsedCount: this.skillsUsedCount,
      upgradeUsedCount: this.upgradeUsedCount,
      skills: this.skills,
      celebratedThisRun: this.celebratedThisRun,
      balls: this.balls.map((b) => ({
        t: b.tierIndex,
        x: Math.round(b.x * 10) / 10,
        y: Math.round(b.y * 10) / 10,
        a: Math.round(b.angle * 100) / 100,
      })),
    };
    safeSet(sessionKey(this.mode), JSON.stringify(payload));
  }

  restoreSession() {
    try {
      const raw = safeGet(sessionKey(this.mode), '');
      if (!raw) return false;
      const data = JSON.parse(raw);
      if (!data || !Array.isArray(data.balls) || data.balls.length === 0) return false;
      if (this.mode === 'daily' && data.day !== this.today) return false;

      this.score = Number(data.score) || 0;
      const tierOf = (v) => Math.max(0, Math.min(TIERS.length - 1, Math.floor(Number(v) || 0)));
      this.currentTier = tierOf(data.currentTier);
      this.nextTier = tierOf(data.nextTier);
      this.maxSessionTier = tierOf(data.maxSessionTier);
      this.rollIndex = Math.max(0, Math.floor(Number(data.rollIndex) || 0));
      const limit = MODES[this.mode].limit || 0;
      this.timeLeft = limit ? Math.max(1, Math.min(limit, Number(data.timeLeft) || limit)) : 0;
      this.skillsUsedCount = Math.max(0, Math.floor(Number(data.skillsUsedCount) || 0));
      this.upgradeUsedCount = Math.max(
        0,
        Math.min(WORLD.UPGRADE_TOTAL_LIMIT, Math.floor(Number(data.upgradeUsedCount) || 0))
      );

      const maxUpgradeLeft = WORLD.UPGRADE_TOTAL_LIMIT - this.upgradeUsedCount;
      if (data.skills) {
        const rawUpgrade =
          data.upgradeUsedCount !== undefined
            ? Number(data.skills.upgrade) || 0
            : Math.min(maxUpgradeLeft, Number(data.skills.upgrade) ?? maxUpgradeLeft);
        this.skills = {
          pop: Math.min(WORLD.MAX_SKILL_STACK, Math.max(0, Number(data.skills.pop) || 0)),
          upgrade: Math.min(maxUpgradeLeft, Math.max(0, rawUpgrade)),
          undo: Math.min(WORLD.UNDO_TOTAL_LIMIT, Math.max(0, Number(data.skills.undo ?? WORLD.UNDO_TOTAL_LIMIT) || 0)),
        };
      } else {
        this.skills = { pop: 1, upgrade: maxUpgradeLeft, undo: WORLD.UNDO_TOTAL_LIMIT };
      }

      const curMax = this.getCurrentEnergyMax();
      this.energy = this.isRefreshableMaxed() ? 0 : Math.min(curMax - 1, Math.max(0, Number(data.energy) || 0));
      this.celebratedThisRun = Boolean(data.celebratedThisRun);
      this.balls = data.balls.map((item) => {
        const ti = Math.max(0, Math.min(TIERS.length - 1, Number(item.t) || 0));
        const rad = TIERS[ti].radius;
        const cx = Math.max(WORLD.WALL_PAD + rad, Math.min(WORLD.WIDTH - WORLD.WALL_PAD - rad, Number(item.x) || WORLD.WIDTH / 2));
        const cy = Math.min(WORLD.HEIGHT - WORLD.FLOOR_PAD - rad, Number(item.y) || WORLD.HEIGHT / 2);
        return createBall(ti, cx, cy, { angle: item.a || 0, age: 2.0 });
      });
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

    document.querySelectorAll('.js-btn-fps').forEach((btn) => {
      btn.addEventListener('click', () => {
        sound.playClick();
        this.targetFps = this.targetFps === 120 ? 60 : 120;
        safeSet(STORAGE_KEYS.FPS_TARGET, String(this.targetFps));
        this.syncFpsBtns();
        this.spawnFloatingText(
          WORLD.WIDTH / 2,
          WORLD.DANGER_Y + 34,
          this.targetFps === 120 ? '⚡ 已开启 120帧 极速高刷模式' : '🔋 已切换 60帧 均衡省电模式',
          '#FFE082',
          15
        );
      });
    });

    document.querySelectorAll('.js-btn-theme').forEach((btn) => {
      btn.addEventListener('click', () => {
        sound.playClick();
        this.toggleTheme();
      });
    });

    document.querySelectorAll('.js-btn-dex').forEach((btn) => {
      btn.addEventListener('click', () => {
        sound.playClick();
        this.openDexModal();
      });
    });

    document.querySelectorAll('.js-btn-mode').forEach((btn) => {
      btn.addEventListener('click', () => {
        sound.playClick();
        this.openModeModal();
      });
    });
    document.getElementById('closeModeBtn').addEventListener('click', () => {
      sound.playClick();
      document.getElementById('modeModal').hidden = true;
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
    MODAL_IDS.filter((id) => id !== 'resultModal').forEach((id) => {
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
    // 切到后台或关页面时立刻存档，别等下一次定时存档
    window.addEventListener('pagehide', () => this.saveSession());
    document.addEventListener('visibilitychange', () => {
      this.keysDown.clear();
      if (document.hidden) this.saveSession();
    });
    window.addEventListener('blur', () => this.keysDown.clear());
    if (typeof ResizeObserver !== 'undefined' && this.renderer.stageCol) {
      new ResizeObserver(() => this.renderer.fitStage()).observe(this.renderer.stageCol);
    }
    requestAnimationFrame(() => this.renderer.fitStage());
  }

  hideAllModals() {
    MODAL_IDS.forEach((id) => {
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

  syncFpsBtns() {
    document.querySelectorAll('.js-btn-fps').forEach((el) => {
      const isMobileBtn = el.closest('.m-icon-btns');
      el.textContent = isMobileBtn ? `${this.targetFps}帧` : `${this.targetFps === 120 ? '⚡' : '🔋'} ${this.targetFps}帧`;
      el.classList.toggle('is-high-fps', this.targetFps === 120);
    });
  }

  applyTheme(dark, notify = false) {
    this.darkMode = Boolean(dark);
    document.documentElement.dataset.theme = this.darkMode ? 'dark' : 'light';
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', this.darkMode ? '#131a17' : '#f4f1e8');
    this.renderer.setDarkMode(this.darkMode);
    this.syncThemeBtns();
    if (notify) {
      this.spawnFloatingText(
        WORLD.WIDTH / 2,
        WORLD.DANGER_Y + 34,
        this.darkMode ? '🌙 已开启护眼黑夜模式' : '☀️ 已切换日间奶油模式',
        '#FFE082',
        16
      );
    }
  }

  toggleTheme() {
    const next = !this.darkMode;
    safeSet(STORAGE_KEYS.THEME, next ? 'dark' : 'light');
    this.applyTheme(next, true);
  }

  syncThemeBtns() {
    document.querySelectorAll('.js-btn-theme').forEach((el) => {
      const isLong = el.classList.contains('js-mode-theme');
      el.textContent = isLong ? (this.darkMode ? '☀️ 切回日间模式' : '🌙 护眼黑夜模式') : this.darkMode ? '☀️' : '🌙';
      el.classList.toggle('is-theme-dark', this.darkMode);
      el.setAttribute('aria-pressed', String(this.darkMode));
      el.title = this.darkMode ? '切回日间奶油模式 (快捷键 N)' : '开启护眼黑夜模式 (快捷键 N)';
    });
  }

  syncScores() {
    if (this.score > this.bestScore) {
      this.bestScore = this.score;
      this.saveBest();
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

  openModeModal() {
    this.saveSession();
    const list = document.getElementById('modeList');
    list.innerHTML = '';
    Object.values(MODES).forEach((m) => {
      const on = m.id === this.mode;
      const best = on ? this.bestScore : this.loadBest(m.id);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `mode-card${on ? ' is-current' : ''}`;
      btn.dataset.mode = m.id;
      btn.setAttribute('aria-pressed', String(on));
      btn.innerHTML = `
        <span class="mode-ico">${m.icon}</span>
        <span class="mode-copy"><strong>${m.name}</strong><small>${m.desc}</small></span>
        <span class="mode-best"><small>${m.id === 'daily' ? '今日最高' : '最高'}</small><b>${best.toLocaleString()}</b></span>
      `;
      btn.addEventListener('click', () => this.switchMode(m.id));
      list.appendChild(btn);
    });
    document.getElementById('modeModal').hidden = false;
  }

  // 换玩法：手上这局先存好，换回来能接着玩
  switchMode(mode) {
    if (!Object.hasOwn(MODES, mode)) return;
    sound.playClick();
    if (mode === this.mode) {
      document.getElementById('modeModal').hidden = true;
      return;
    }
    this.saveSession();
    this.mode = mode;
    safeSet(STORAGE_KEYS.MODE, mode);
    const had = safeGet(sessionKey(mode), '');
    this.startNewGame(false);
    if (had) {
      // 开新局会清掉存档，所以先留一份再放回去
      safeSet(sessionKey(mode), had);
      if (this.restoreSession()) this.syncAllUI();
      else safeRemove(sessionKey(mode));
    }
    this.spawnFloatingText(WORLD.WIDTH / 2, WORLD.DANGER_Y + 34, `${MODES[mode].icon} ${MODES[mode].name}`, '#FFE082', 20);
  }

  syncMode() {
    const m = MODES[this.mode];
    document.querySelectorAll('.js-mode-name').forEach((el) => {
      el.textContent = `${m.icon} ${m.name}`;
    });
    this.syncTimer();
  }

  syncTimer() {
    const badge = document.getElementById('timeBadge');
    const limited = Boolean(MODES[this.mode].limit);
    badge.hidden = !limited;
    if (!limited) return;
    const text = `⏱️ ${clockText(this.timeLeft)}`;
    if (badge.textContent !== text) badge.textContent = text;
    badge.classList.toggle('is-low', this.timeLeft <= 20);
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

  // 仅「猫爪拍拍」可通过猫薄荷充能刷新（进化棒整局限定 3 次，用完不刷新）
  isRefreshableMaxed() {
    return (this.skills.pop || 0) >= WORLD.MAX_SKILL_STACK;
  }

  syncEnergyAndSkills() {
    const popMaxed = this.isRefreshableMaxed();
    const curMax = this.getCurrentEnergyMax();
    const pct = popMaxed ? 100 : Math.min(100, Math.round((this.energy / curMax) * 100));
    const multTag = this.skillsUsedCount > 0 ? ` · ${Math.pow(2, this.skillsUsedCount)}x门槛` : '';

    document.querySelectorAll('.js-energy-fill').forEach((el) => {
      el.style.width = `${pct}%`;
    });
    document.querySelectorAll('.js-energy-text').forEach((el) => {
      el.textContent = popMaxed ? '满仓' : `${Math.floor(this.energy)}/${curMax}`;
    });
    document.querySelectorAll('.js-quota-label').forEach((el) => {
      el.textContent = popMaxed
        ? `(猫爪满仓 ${WORLD.MAX_SKILL_STACK}/${WORLD.MAX_SKILL_STACK})`
        : `(补猫爪${multTag})`;
    });

    document.querySelectorAll('[data-skill]').forEach((btn) => {
      const id = btn.getAttribute('data-skill');
      const count = this.skills[id] || 0;
      const badge = btn.querySelector('.skill-count');
      if (badge) {
        if (id === 'undo') {
          badge.textContent = count > 0 ? `${count}/${WORLD.UNDO_TOTAL_LIMIT}` : '已用完';
        } else if (id === 'upgrade') {
          badge.textContent = count > 0 ? `${count}/${WORLD.UPGRADE_TOTAL_LIMIT}` : '已用完';
          badge.classList.toggle('is-max', false);
        } else {
          badge.textContent = `${count}/${WORLD.MAX_SKILL_STACK}`;
          badge.classList.toggle('is-max', count >= WORLD.MAX_SKILL_STACK);
        }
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
      aimToastText.textContent = '🪄 点击 1~6 级的球进化一阶（7级及以上不可用）';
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

    const extra = { best: Math.max(this.score, this.loadBest('classic')), emperors: this.emperorCount };
    const wall = document.getElementById('achieveGrid');
    wall.innerHTML = ACHIEVEMENTS.map((a) => {
      const got = this.stats.earned.includes(a.id);
      const now = got ? a.goal : Math.min(a.goal, a.value(this.stats, extra));
      return `
        <div class="achieve-item${got ? ' got' : ''}">
          <span class="achieve-ico">${got ? a.icon : '🔒'}</span>
          <span class="achieve-copy"><strong>${a.name}</strong><small>${a.text}</small>
            <i class="achieve-bar"><i style="width:${Math.round((now / a.goal) * 100)}%"></i></i></span>
          <small class="achieve-num">${now}/${a.goal}</small>
        </div>`;
    }).join('');
    document.getElementById('achieveCount').textContent = `${this.stats.earned.length}/${ACHIEVEMENTS.length}`;
    document.getElementById('lifeStats').textContent =
      `一共玩了 ${this.stats.games} 局，投了 ${this.stats.drops} 颗，合成 ${this.stats.merges} 次，最长 ${this.stats.maxCombo} 连击。`;

    document.getElementById('dexModal').hidden = false;
  }

  syncAllUI() {
    this.syncMode();
    this.syncSoundBtns();
    this.syncFpsBtns();
    this.syncThemeBtns();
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

      if (e.key === 'Escape') {
        const open = MODAL_IDS.map((id) => document.getElementById(id)).find((el) => el && !el.hidden && el.id !== 'resultModal');
        if (open) open.hidden = true;
        else if (this.activeSkillMode) this.setSkillMode(null);
        return;
      }

      this.keysDown.add(e.code);

      if (['Space', 'Enter', 'ArrowDown', 'KeyS'].includes(e.code)) {
        // 若当前没有弹窗打开，空格/回车直接投放
        if (this.anyModalOpen()) return;
        e.preventDefault();
        if (!this.activeSkillMode) this.dropCurrentBall();
      } else if (e.key === '1') {
        if (!this.anyModalOpen()) this.activateSkill('pop');
      } else if (e.key === '2') {
        if (!this.anyModalOpen()) this.activateSkill('upgrade');
      } else if (e.key === '3') {
        if (!this.anyModalOpen()) this.activateSkill('undo');
      } else if (e.code === 'KeyN' && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey) {
        sound.playClick();
        this.toggleTheme();
      }
    });

    window.addEventListener('keyup', (e) => {
      this.keysDown.delete(e.code);
    });
  }

  anyModalOpen() {
    return MODAL_IDS.some((id) => {
      const el = document.getElementById(id);
      return el && !el.hidden;
    });
  }

  dropCurrentBall() {
    if (this.gameOver || this.dropCooldown > 0) return;

    this.undoState = this.snapshot();
    const tierIdx = this.currentTier;
    // 添加微小水平随机扰动，配合干脆下落初速防止垂直死点堆叠
    const jitter = (Math.random() - 0.5) * 1.4;
    const x = this.clampAimX(this.aimX + jitter, tierIdx);
    const ball = createBall(tierIdx, x, WORLD.DROP_Y, { vy: 118 });
    this.balls.push(ball);

    sound.playDrop(tierIdx);
    this.stats.drops++;
    this.countDaily();

    this.unlockTier(tierIdx, false);
    this.currentTier = this.nextTier;
    this.nextTier = this.rollSpawnTier();
    this.aimX = this.clampAimX(this.aimX, this.currentTier);
    this.dropCooldown = WORLD.DROP_COOLDOWN;

    this.syncNextPreview();
    this.saveSession();
  }

  // 每日挑战：同一天只记一次“来过”
  countDaily() {
    if (this.mode !== 'daily' || this.stats.lastDaily === this.today) return;
    this.stats.lastDaily = this.today;
    this.stats.dailyDays++;
    this.checkAchievements();
    this.saveStats();
  }

  // 投放前拍一张快照，撤回就是回到这一刻
  snapshot() {
    return {
      balls: this.balls.map((b) => ({ ...b })),
      score: this.score,
      bestScore: this.bestScore,
      emperorCount: this.emperorCount,
      celebratedThisRun: this.celebratedThisRun,
      currentTier: this.currentTier,
      nextTier: this.nextTier,
      maxSessionTier: this.maxSessionTier,
      rollIndex: this.rollIndex,
      energy: this.energy,
      pop: this.skills.pop,
      aimX: this.aimX,
    };
  }

  undoLastDrop() {
    const u = this.undoState;
    if (!u) {
      this.spawnFloatingText(WORLD.WIDTH / 2, WORLD.DANGER_Y + 34, '还没有可以撤回的一步', '#FFF4CE', 15);
      sound.playClick();
      return false;
    }
    this.undoState = null;
    this.skills.undo--;
    this.skills.pop = u.pop;
    this.balls = u.balls;
    for (const k of ['score', 'bestScore', 'emperorCount', 'celebratedThisRun', 'currentTier', 'nextTier', 'maxSessionTier', 'rollIndex', 'energy', 'aimX']) this[k] = u[k];
    this.combo = 0;
    this.comboTimer = 0;
    this.dangerTimer = 0;
    this.dropCooldown = WORLD.DROP_COOLDOWN;
    this.stats.undos++;
    this.saveBest();
    safeSet(STORAGE_KEYS.EMPERORS, String(this.emperorCount));
    sound.playSkill('undo');
    this.spawnFloatingText(WORLD.WIDTH / 2, WORLD.DANGER_Y + 34, '⏪ 退回上一步', '#A8F0C6', 20);
    this.updateComboBadge();
    this.syncScores();
    this.syncNextPreview();
    this.syncEnergyAndSkills();
    this.saveSession();
    return true;
  }

  // ============ 两大策略救场道具（猫爪充能翻倍补充 · 进化棒整局仅 3 次用完不刷新） ============
  setSkillMode(mode) {
    this.activeSkillMode = mode;
    this.hoveredBallId = null;
    this.syncEnergyAndSkills();
  }

  activateSkill(skillId) {
    if (this.gameOver) return;
    if (!Object.hasOwn(this.skills, skillId)) return;
    const count = this.skills[skillId] || 0;
    if (count <= 0) {
      const tip =
        skillId === 'undo'
          ? '这一局的撤回已经用掉了'
          : skillId === 'upgrade'
          ? '进化棒整局限定 3 次已用完，不再刷新喵~'
          : `攒满 ${this.getCurrentEnergyMax()} 猫薄荷能量可获新猫爪喵~`;
      this.spawnFloatingText(WORLD.WIDTH / 2, WORLD.DANGER_Y + 34, tip, '#FFF4CE', 14);
      sound.playClick();
      return;
    }

    if (this.balls.length === 0) return;
    if (skillId === 'undo') {
      this.setSkillMode(null);
      this.undoLastDrop();
      return;
    }
    if (skillId === 'upgrade' && this.activeSkillMode !== 'upgrade' && !this.balls.some((b) => canUpgradeTier(b.tierIndex))) {
      this.spawnFloatingText(WORLD.WIDTH / 2, WORLD.DANGER_Y + 34, '🪄 场上没有 1~6 级的球（7级及以上不可进化）', '#FFE082', 14.5);
      sound.playClick();
      return;
    }
    sound.playClick();
    this.setSkillMode(this.activeSkillMode === skillId ? null : skillId);
  }

  applyTargetedSkillAt(wx, wy) {
    const target = this.findBallAt(wx, wy);
    if (!target) return;

    if (this.activeSkillMode === 'pop') {
      // 用过别的道具以后，再撤回会把道具也变回来，所以快照作废
      this.undoState = null;
      this.skills.pop = Math.max(0, (this.skills.pop || 0) - 1);
      this.skillsUsedCount++;
      sound.playSkill('pop');
      this.pawSlaps.push({ x: target.x, y: target.y, scale: 0.4, alpha: 1, timer: 0.36 });
      this.spawnBurst(target.x, target.y, TIERS[target.tierIndex].bg, 20);
      this.spawnFloatingText(target.x, target.y - 12, '🐾 拍飞!', '#FFB5C2', 21);
      this.spawnFloatingText(
        WORLD.WIDTH / 2,
        WORLD.DANGER_Y + 26,
        `🌿 充能门槛翻倍 → ${this.getCurrentEnergyMax()}`,
        '#FFE082',
        13.5
      );
      this.balls = this.balls.filter((b) => b.id !== target.id);
      this.setSkillMode(null);
      this.saveSession();
    } else if (this.activeSkillMode === 'upgrade') {
      if (!canUpgradeTier(target.tierIndex)) {
        sound.playClick();
        const lv = TIERS[target.tierIndex]?.level ?? 7;
        this.spawnFloatingText(
          Math.max(105, Math.min(WORLD.WIDTH - 105, target.x)),
          target.y - 20,
          `Lv.${lv} 不可进化（7级及以上禁用）`,
          '#FFE082',
          14.5
        );
        return;
      }
      this.undoState = null;
      this.skills.upgrade = Math.max(0, (this.skills.upgrade || 0) - 1);
      this.upgradeUsedCount = Math.min(WORLD.UPGRADE_TOTAL_LIMIT, (this.upgradeUsedCount || 0) + 1);
      this.skillsUsedCount++;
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
      this.spawnFloatingText(target.x, target.y - 18, `🪄 进化 Lv.${newTier.level}! (剩${this.skills.upgrade}次)`, '#A8F0C6', 20);
      this.spawnFloatingText(
        WORLD.WIDTH / 2,
        WORLD.DANGER_Y + 26,
        `🌿 充能门槛翻倍 → ${this.getCurrentEnergyMax()}`,
        '#FFE082',
        13.5
      );
      this.unlockTier(nextIdx, true);
      this.setSkillMode(null);
      this.saveSession();
    }
  }

  // ============ 合成结算、多球同时接触全消加分、连击能量与特效 ============
  handleMerges(mergeGroups) {
    if (mergeGroups.length === 0) return;

    // 移除已被标记合并的全部旧球（无论是 2 球还是 3 球及以上同时接触，整组一次性消除腾出空间！）
    this.balls = this.balls.filter((b) => !b.merging);

    for (const group of mergeGroups) {
      const count = group.length;
      if (count < 2) continue;
      const extraCount = count - 2; // 多消球数（3球同消 extra=1，4球同消 extra=2）
      const tierIdx = group[0].tierIndex;

      let sumX = 0;
      let sumY = 0;
      let sumVx = 0;
      let sumVy = 0;
      for (const b of group) {
        sumX += b.x;
        sumY += b.y;
        sumVx += b.vx;
        sumVy += b.vy;
      }
      const mx = sumX / count;
      const my = sumY / count;

      // 连击刷新（多球同消额外叠高连击热度）
      this.combo = this.comboTimer > 0 ? this.combo + 1 + extraCount : 1 + extraCount;
      this.comboTimer = WORLD.COMBO_WINDOW;
      this.stats.merges++;
      if (extraCount > 0) this.stats.multi++;
      this.stats.maxCombo = Math.max(this.stats.maxCombo, this.combo);

      if (tierIdx === TIERS.length - 1) {
        // 终极彩蛋：两只或以上 Lv.11 巨无霸胖胖合体飞升清场大礼花！
        const bonus = 1000 + extraCount * 650;
        this.score += bonus;
        sound.playFanfare();
        this.screenKick = 9 + extraCount * 2;
        this.spawnBurst(mx, my, '#FFD166', 46 + extraCount * 14);
        this.rings.push({ x: mx, y: my, r: 24, maxR: 245, alpha: 1, lineWidth: 6, color: '#FFD166' });
        this.spawnFloatingText(mx, my - 20, `👑 ${count}胖飞升 +${bonus}!`, '#FFD166', 27);
        this.applyShockwave(mx, my, 240, 320);
        continue;
      }

      // 按规则：整组消除并升 1 阶 + 多消高倍加分！
      const nextIdx = tierIdx + 1;
      const nextTier = TIERS[nextIdx];
      const avgVx = (sumVx / count) * 0.36;
      const avgVy = Math.min(38, (sumVy / count) * 0.32 - 32);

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

      // 连击倍率 × 多球同消暴击加分倍率（3球同消 1.9x，4球同消 2.8x！）
      const comboMult = 1 + Math.min(1.5, (this.combo - 1) * 0.25);
      const multiMult = 1 + extraCount * 0.9;
      const gained = Math.round(nextTier.score * comboMult * multiMult);
      this.score += gained;

      // 积攒猫薄荷能量（多消额外奖励充能）
      const energyGain = Math.round(nextTier.energy * (1 + extraCount * 0.65)) + (this.combo > 1 ? this.combo * 4 : 0);
      this.addEnergy(energyGain);

      // 音效 & 微震屏 & 冲击波推开紧邻小球制造爽快连锁
      sound.playMerge(nextIdx, this.combo);
      if (nextIdx >= 6 || this.combo >= 3 || extraCount > 0) {
        this.screenKick = Math.min(8, 2.2 + nextIdx * 0.38 + extraCount * 1.5);
      }
      this.applyShockwave(clampedX, clampedY, nextTier.radius * (2.1 + extraCount * 0.35), 125 + nextIdx * 14 + extraCount * 35);

      // 若为 3 球及以上同消，在每颗被碰掉的球原位爆出糖霜星屑并叠加金色双光圈！
      if (extraCount > 0) {
        for (const b of group) {
          this.spawnBurst(b.x, b.y, TIERS[tierIdx].bg, 10);
        }
        this.rings.push({
          x: clampedX,
          y: clampedY,
          r: nextTier.radius * 0.75,
          maxR: nextTier.radius * 2.35,
          alpha: 0.95,
          lineWidth: 5,
          color: '#FFD166',
        });
      }

      this.spawnBurst(clampedX, clampedY, nextTier.bg, 14 + nextIdx * 2 + extraCount * 8);
      this.rings.push({
        x: clampedX,
        y: clampedY,
        r: nextTier.radius * 0.55,
        maxR: nextTier.radius * 1.75,
        alpha: 0.82,
        lineWidth: nextIdx >= 8 ? 4.5 : 3,
        color: nextIdx >= 9 || extraCount > 0 ? '#FFD166' : '#FFFDF7',
      });

      if (extraCount > 0) {
        const multiLabel = count === 3 ? `✨ 三球同消! +${gained}` : `🌟 ${count}球齐消! +${gained}`;
        this.spawnFloatingText(
          Math.max(92, Math.min(WORLD.WIDTH - 92, clampedX)),
          Math.max(76, clampedY - nextTier.radius * 0.45),
          multiLabel,
          '#FFD166',
          23
        );
      } else {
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

    if (this.mode === 'rush') this.stats.rushBest = Math.max(this.stats.rushBest, this.score);
    this.checkAchievements();
    this.syncScores();
    this.syncEnergyAndSkills();
    this.updateComboBadge();
  }

  addEnergy(amount) {
    // 进化棒用完不刷新，猫薄荷能量仅用于获取新「猫爪拍拍」
    if (this.isRefreshableMaxed()) {
      this.energy = 0;
      return;
    }
    this.energy += amount;
    const curMax = this.getCurrentEnergyMax();

    while (this.energy >= curMax && !this.isRefreshableMaxed()) {
      this.energy -= curMax;
      this.skills.pop = Math.min(WORLD.MAX_SKILL_STACK, (this.skills.pop || 0) + 1);
      const sk = SKILLS.pop;
      sound.playPowerupGift();
      this.spawnFloatingText(
        WORLD.WIDTH / 2,
        WORLD.DANGER_Y + 42,
        `🌿 充能满格！${sk.icon}${sk.name} +1 (${this.skills.pop}/${WORLD.MAX_SKILL_STACK})`,
        '#A8F0C6',
        16
      );

      if (this.isRefreshableMaxed()) {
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

  // ============ 主帧循环（原生支持 120fps 高刷满血直通 & 60fps 精确相位节流） ============
  loop(now) {
    requestAnimationFrame((t) => this.loop(t));

    // 宽松容差对齐目标刷新率，彻底避免手机 60Hz/90Hz/120Hz WebView 因 VSync 抖动 (±1ms) 误丢帧卡顿
    const minInterval = this.targetFps === 60 ? 1000 / 68 : 1000 / 138;
    const sincePaced = now - this.lastPacedTime;
    if (sincePaced < minInterval) return;
    this.lastPacedTime = now;

    const rawDt = (now - this.lastFrameTime) / 1000;
    this.lastFrameTime = now;
    if (rawDt > 0 && rawDt < 0.25) {
      this._fpsFrames++;
      this._fpsAccum += rawDt;
      if (this._fpsAccum >= 0.5) {
        this.fps = Math.round(this._fpsFrames / this._fpsAccum);
        this._fpsFrames = 0;
        this._fpsAccum = 0;
      }
    }
    const dt = Math.min(0.033, Math.max(0.001, rawDt));
    this.elapsed += dt;

    // 看图鉴、换玩法、确认重开的时候罐子要停住，不然回来就输了
    if (!this.gameOver && this.anyModalOpen()) {
      this.updateEffects(dt);
    } else if (!this.gameOver) {
      this.update(dt);
    } else {
      this.updateEffects(dt);
    }

    this.renderer.render(this);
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

    if (this.screenKick > 0) {
      this.shakeOffset.x = (Math.random() - 0.5) * this.screenKick * 2;
      this.shakeOffset.y = (Math.random() - 0.5) * this.screenKick * 2;
      this.screenKick = Math.max(0, this.screenKick - dt * 28);
    } else {
      this.shakeOffset.x = 0;
      this.shakeOffset.y = 0;
    }

    if (MODES[this.mode].limit && this.timeLeft > 0) {
      this.timeLeft = Math.max(0, this.timeLeft - dt);
      this.syncTimer();
      if (this.timeLeft === 0) {
        this.triggerGameOver('time');
        return;
      }
    }

    // 物理步进
    const { mergeGroups, maxImpact } = stepPhysics(this, dt);

    if (mergeGroups.length > 0) {
      this.handleMerges(mergeGroups);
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
      ft.vy *= Math.pow(0.94, dt * 60);
      ft.scale += (1 - ft.scale) * (1 - Math.exp(-16 * dt));
      ft.alpha = Math.min(1, ft.life / (ft.maxLife * 0.4));
    }
  }

  triggerGameOver(why = 'full') {
    this.gameOver = true;
    this.undoState = null;
    this.stats.games++;
    this.saveStats();
    this.setSkillMode(null);
    sound.playGameOver();

    const isNewBest = this.score >= this.bestScore && this.score > 0;
    this.syncScores();
    safeRemove(sessionKey(this.mode));
    document.getElementById('resultTitle').textContent = why === 'time' ? '三分钟到，收工！' : '罐子装满猫猫啦！';
    document.getElementById('resultMode').textContent = `${MODES[this.mode].icon} ${MODES[this.mode].name}${this.mode === 'daily' ? ` · ${this.today}` : ''}`;
    document.getElementById('finalBestLabel').textContent = this.mode === 'daily' ? '今日最高' : '历史最高';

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

    const today = dayKey(); // 用本地日期，凌晨玩也不会写成前一天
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
    g.fillText(`${MODES[this.mode].name}${this.mode === 'daily' ? '今日最高' : '最高纪录'}：${this.bestScore.toLocaleString()} 分`, 310, 246);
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
    g.fillText('▶ 手机/电脑秒玩：https://merge.punpunmaau.com', 74, 377);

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
