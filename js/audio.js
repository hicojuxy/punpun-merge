// 胖胖果冻罐 — Web Audio API 治愈系程序化音效与触感反馈引擎（零外部音频依赖）

class SoundEngine {
  constructor() {
    this.ctx = null;
    this.muted = localStorage.getItem('punpun_merge_muted') === '1';
    this.lastBumpTime = 0;
  }

  init() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  toggleMute() {
    this.muted = !this.muted;
    localStorage.setItem('punpun_merge_muted', this.muted ? '1' : '0');
    if (!this.muted) {
      this.init();
      this.playClick();
    }
    return this.muted;
  }

  haptic(pattern = 12) {
    if (this.muted) return;
    if (typeof navigator !== 'undefined' && navigator.vibrate) {
      try {
        navigator.vibrate(pattern);
      } catch (_) {}
    }
  }

  playClick() {
    if (this.muted) return;
    this.init();
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(520, t);
    osc.frequency.exponentialRampToValueAtTime(760, t + 0.055);
    gain.gain.setValueAtTime(0.09, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.06);
    osc.connect(gain).connect(this.ctx.destination);
    osc.start(t);
    osc.stop(t + 0.065);
  }

  // 投放时的轻柔气泡声 "啵~"
  playDrop(tierIndex = 0) {
    if (this.muted) return;
    this.init();
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    const base = Math.max(220, 440 - tierIndex * 28);
    osc.type = 'sine';
    osc.frequency.setValueAtTime(base * 1.15, t);
    osc.frequency.exponentialRampToValueAtTime(base * 0.72, t + 0.09);
    gain.gain.setValueAtTime(0.11, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.095);
    osc.connect(gain).connect(this.ctx.destination);
    osc.start(t);
    osc.stop(t + 0.1);
    this.haptic(8);
  }

  // 果冻软碰撞声（带节流防轰鸣）
  playBump(intensity = 0.5) {
    if (this.muted || !this.ctx) return;
    const now = performance.now();
    if (now - this.lastBumpTime < 55) return;
    const clamped = Math.min(1, Math.max(0.08, intensity));
    if (clamped < 0.16) return;
    this.lastBumpTime = now;

    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    const freq = 140 + clamped * 95;
    osc.frequency.setValueAtTime(freq, t);
    osc.frequency.exponentialRampToValueAtTime(75, t + 0.05);
    gain.gain.setValueAtTime(clamped * 0.055, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.055);
    osc.connect(gain).connect(this.ctx.destination);
    osc.start(t);
    osc.stop(t + 0.06);
  }

  // 合成清脆马林巴 + 随 Combo 升调 + 高阶软萌喵叫
  playMerge(newTierIndex, combo = 1) {
    if (this.muted) return;
    this.init();
    if (!this.ctx) return;

    const t = this.ctx.currentTime;
    // 五声音阶频率表 (C5, D5, E5, G5, A5, C6, D6, E6, G6)
    const pentatonic = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5, 1174.66, 1318.51, 1567.98];
    const noteIdx = Math.min(pentatonic.length - 1, (combo - 1) + Math.floor(newTierIndex / 3));
    const rootFreq = pentatonic[noteIdx];

    // 1. 气泡啵破前奏音
    const popOsc = this.ctx.createOscillator();
    const popGain = this.ctx.createGain();
    popOsc.type = 'sine';
    popOsc.frequency.setValueAtTime(rootFreq * 0.72, t);
    popOsc.frequency.exponentialRampToValueAtTime(rootFreq * 1.45, t + 0.055);
    popGain.gain.setValueAtTime(0.15, t);
    popGain.gain.exponentialRampToValueAtTime(0.001, t + 0.06);
    popOsc.connect(popGain).connect(this.ctx.destination);
    popOsc.start(t);
    popOsc.stop(t + 0.065);

    // 2. 温暖木琴主音 + 泛音
    const mainOsc = this.ctx.createOscillator();
    const subOsc = this.ctx.createOscillator();
    const mainGain = this.ctx.createGain();
    mainOsc.type = 'sine';
    subOsc.type = 'triangle';
    mainOsc.frequency.setValueAtTime(rootFreq, t + 0.02);
    subOsc.frequency.setValueAtTime(rootFreq * 1.5, t + 0.03);
    mainGain.gain.setValueAtTime(0.001, t);
    mainGain.gain.linearRampToValueAtTime(0.16, t + 0.025);
    mainGain.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
    mainOsc.connect(mainGain);
    subOsc.connect(mainGain);
    mainGain.connect(this.ctx.destination);
    mainOsc.start(t + 0.02);
    subOsc.start(t + 0.03);
    mainOsc.stop(t + 0.3);
    subOsc.stop(t + 0.3);

    // 3. Lv.6 以上附带软萌合成“喵~”滑音
    if (newTierIndex >= 5) {
      this.playMeow(newTierIndex >= 9 ? 0.92 : 1.08, t + 0.05);
    }

    // 4. 终极胖胖猫皇（Lv.11）璀璨琶音庆典
    if (newTierIndex >= 10) {
      this.playFanfare();
      this.haptic([25, 40, 35, 40, 60]);
    } else {
      this.haptic(combo >= 3 ? [15, 25, 20] : 14);
    }
  }

  // 合成猫咪软萌喵呜滑音
  playMeow(pitchScale = 1.0, startTime = null) {
    if (this.muted || !this.ctx) return;
    const t = startTime ?? this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();

    osc.type = 'sawtooth';
    const f0 = 540 * pitchScale;
    osc.frequency.setValueAtTime(f0, t);
    osc.frequency.exponentialRampToValueAtTime(f0 * 1.32, t + 0.08);
    osc.frequency.exponentialRampToValueAtTime(f0 * 0.82, t + 0.26);

    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1150 * pitchScale, t);
    filter.frequency.exponentialRampToValueAtTime(780 * pitchScale, t + 0.26);
    filter.Q.value = 3.2;

    gain.gain.setValueAtTime(0.001, t);
    gain.gain.linearRampToValueAtTime(0.09, t + 0.045);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.27);

    osc.connect(filter).connect(gain).connect(this.ctx.destination);
    osc.start(t);
    osc.stop(t + 0.28);
  }

  playSkill(type) {
    if (this.muted) return;
    this.init();
    if (!this.ctx) return;
    const t = this.ctx.currentTime;

    if (type === 'shake') {
      // 晃动沙锤/弹簧声
      [0, 0.08, 0.16].forEach((offset, idx) => {
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(220 + idx * 70, t + offset);
        osc.frequency.exponentialRampToValueAtTime(420 + idx * 80, t + offset + 0.06);
        gain.gain.setValueAtTime(0.12, t + offset);
        gain.gain.exponentialRampToValueAtTime(0.001, t + offset + 0.07);
        osc.connect(gain).connect(this.ctx.destination);
        osc.start(t + offset);
        osc.stop(t + offset + 0.075);
      });
      this.haptic([20, 35, 20, 35, 20]);
    } else if (type === 'pop') {
      // 猫爪拍飞声
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(680, t);
      osc.frequency.exponentialRampToValueAtTime(190, t + 0.14);
      gain.gain.setValueAtTime(0.18, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.15);
      osc.connect(gain).connect(this.ctx.destination);
      osc.start(t);
      osc.stop(t + 0.16);
      this.haptic([18, 20, 12]);
    } else if (type === 'upgrade') {
      // 魔法仙女棒上升琶音
      [523.25, 659.25, 783.99, 1046.5].forEach((freq, idx) => {
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, t + idx * 0.045);
        gain.gain.setValueAtTime(0.12, t + idx * 0.045);
        gain.gain.exponentialRampToValueAtTime(0.001, t + idx * 0.045 + 0.18);
        osc.connect(gain).connect(this.ctx.destination);
        osc.start(t + idx * 0.045);
        osc.stop(t + idx * 0.045 + 0.19);
      });
      this.haptic([12, 20, 30]);
    }
  }

  playFanfare() {
    if (this.muted || !this.ctx) return;
    const t = this.ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.51, 1567.98];
    notes.forEach((freq, i) => {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t + i * 0.065);
      gain.gain.setValueAtTime(0.14, t + i * 0.065);
      gain.gain.exponentialRampToValueAtTime(0.001, t + i * 0.065 + 0.42);
      osc.connect(gain).connect(this.ctx.destination);
      osc.start(t + i * 0.065);
      osc.stop(t + i * 0.065 + 0.44);
    });
  }

  playGameOver() {
    if (this.muted || !this.ctx) return;
    const t = this.ctx.currentTime;
    [440, 392, 349.23, 293.66].forEach((freq, i) => {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t + i * 0.11);
      gain.gain.setValueAtTime(0.12, t + i * 0.11);
      gain.gain.exponentialRampToValueAtTime(0.001, t + i * 0.11 + 0.25);
      osc.connect(gain).connect(this.ctx.destination);
      osc.start(t + i * 0.11);
      osc.stop(t + i * 0.11 + 0.26);
    });
    this.haptic([40, 60, 80]);
  }
}

export const sound = new SoundEngine();
