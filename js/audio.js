// 胖胖果冻罐 — Web Audio API 全平台高响度治愈系音效与触感引擎（含 iOS/移动端硬件解锁与主总线压缩）

class SoundEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.analyser = null;
    this.unlocked = false;
    this.muted = this._readMuted();
    this.lastBumpTime = 0;
    this.bindGlobalUnlock();
  }

  _readMuted() {
    try {
      return localStorage.getItem('punpun_merge_muted') === '1';
    } catch (_) {
      return false;
    }
  }

  // 监听全页面任意受信任用户手势，确保桌面浏览器、iOS Safari、Android WebView 100% 唤醒音频流
  bindGlobalUnlock() {
    if (typeof window === 'undefined') return;
    const unlockEvents = ['pointerdown', 'pointerup', 'touchend', 'mousedown', 'click', 'keydown'];
    const tryUnlock = () => {
      this.init();
      if (this.ctx && this.ctx.state === 'running' && this.unlocked) {
        unlockEvents.forEach((ev) => window.removeEventListener(ev, tryUnlock, true));
      }
    };
    unlockEvents.forEach((ev) => {
      window.addEventListener(ev, tryUnlock, { capture: true, passive: true });
    });

    // 页面从后台切回前台时自动恢复被系统挂起的 AudioContext
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && this.ctx && !this.muted) {
        if (this.ctx.state === 'suspended' || this.ctx.state === 'interrupted') {
          this.ctx.resume().catch(() => {});
        }
      }
    });
  }

  init() {
    try {
      // iOS 17+ Web Audio Session：允许游戏音效正常走媒体扬声器通道
      if (typeof navigator !== 'undefined' && navigator.audioSession) {
        try {
          navigator.audioSession.type = 'playback';
        } catch (_) {}
      }

      if (!this.ctx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return;
        this.ctx = new AudioCtx();

        // 主总线：MasterGain -> DynamicsCompressor -> Analyser -> Destination
        const compressor = this.ctx.createDynamicsCompressor();
        compressor.threshold.setValueAtTime(-14, this.ctx.currentTime);
        compressor.knee.setValueAtTime(18, this.ctx.currentTime);
        compressor.ratio.setValueAtTime(6, this.ctx.currentTime);
        compressor.attack.setValueAtTime(0.003, this.ctx.currentTime);
        compressor.release.setValueAtTime(0.15, this.ctx.currentTime);

        this.master = this.ctx.createGain();
        this.master.gain.setValueAtTime(0.92, this.ctx.currentTime);

        this.analyser = this.ctx.createAnalyser();
        this.analyser.fftSize = 256;

        this.master.connect(compressor);
        compressor.connect(this.analyser);
        this.analyser.connect(this.ctx.destination);
      }

      if (this.ctx.state !== 'running') {
        this.ctx.resume().catch(() => {});
      }

      // 播放 1 帧静音 Buffer，彻底解除 iOS / WebKit 硬件声卡静音锁
      if (!this.unlocked && this.ctx) {
        const buf = this.ctx.createBuffer(1, 1, 22050);
        const src = this.ctx.createBufferSource();
        src.buffer = buf;
        src.connect(this.ctx.destination);
        src.start(0);
        if (this.ctx.state === 'running') {
          this.unlocked = true;
        }
      }
    } catch (_) {}
  }

  // 确保在 AudioContext 真正进入 running 后执行发声回调，防止首次点击吞音
  withRunningCtx(fn) {
    if (this.muted) return;
    this.init();
    if (!this.ctx || !this.master) return;
    if (this.ctx.state === 'running') {
      this.unlocked = true;
      fn(this.ctx, this.master, this.ctx.currentTime);
    } else {
      this.ctx
        .resume()
        .then(() => {
          this.unlocked = true;
          if (!this.muted && this.ctx && this.master) {
            fn(this.ctx, this.master, this.ctx.currentTime);
          }
        })
        .catch(() => {});
    }
  }

  toggleMute() {
    this.muted = !this.muted;
    try {
      localStorage.setItem('punpun_merge_muted', this.muted ? '1' : '0');
    } catch (_) {}
    if (!this.muted) {
      this.playToggleOnChime();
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

  // 开启声音时的清脆双音叮咚确认音
  playToggleOnChime() {
    this.withRunningCtx((ctx, out, t) => {
      [587.33, 880].forEach((freq, idx) => {
        const start = t + idx * 0.07;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, start);
        gain.gain.setValueAtTime(0.001, start);
        gain.gain.linearRampToValueAtTime(0.38, start + 0.012);
        gain.gain.exponentialRampToValueAtTime(0.002, start + 0.22);
        osc.connect(gain).connect(out);
        osc.start(start);
        osc.stop(start + 0.23);
      });
    });
  }

  // UI 按钮清脆木扣点击声
  playClick() {
    this.withRunningCtx((ctx, out, t) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(620, t);
      osc.frequency.exponentialRampToValueAtTime(980, t + 0.065);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.34, t + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.002, t + 0.085);
      osc.connect(gain).connect(out);
      osc.start(t);
      osc.stop(t + 0.09);
    });
  }

  // 投放时的饱满水滴气泡声 "啵噜~"（针对手机和笔记本喇叭调优至 320~760Hz 黄金频段）
  playDrop(tierIndex = 0) {
    this.withRunningCtx((ctx, out, t) => {
      const base = Math.max(280, 480 - tierIndex * 24);

      // 主气泡上扬扫频
      const osc = ctx.createOscillator();
      const sub = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = 'triangle';
      sub.type = 'sine';

      osc.frequency.setValueAtTime(base * 0.85, t);
      osc.frequency.exponentialRampToValueAtTime(base * 1.65, t + 0.085);
      osc.frequency.exponentialRampToValueAtTime(base * 1.15, t + 0.13);

      sub.frequency.setValueAtTime(base * 1.7, t);
      sub.frequency.exponentialRampToValueAtTime(base * 2.4, t + 0.09);

      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.42, t + 0.012);
      gain.gain.setValueAtTime(0.36, t + 0.045);
      gain.gain.exponentialRampToValueAtTime(0.002, t + 0.135);

      const subGain = ctx.createGain();
      subGain.gain.setValueAtTime(0.16, t);
      subGain.gain.exponentialRampToValueAtTime(0.001, t + 0.1);

      osc.connect(gain);
      sub.connect(subGain).connect(gain);
      gain.connect(out);

      osc.start(t);
      sub.start(t);
      osc.stop(t + 0.14);
      sub.stop(t + 0.11);
    });
    this.haptic(8);
  }

  // 果冻软糖碰撞声（260~520Hz 弹性木质轻叩音，手机小喇叭也能清晰听见）
  playBump(intensity = 0.5) {
    if (this.muted) return;
    const now = performance.now();
    if (now - this.lastBumpTime < 55) return;
    const clamped = Math.min(1, Math.max(0.12, intensity));
    if (clamped < 0.15) return;
    this.lastBumpTime = now;

    this.withRunningCtx((ctx, out, t) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      const startFreq = 280 + clamped * 220;
      osc.frequency.setValueAtTime(startFreq, t);
      osc.frequency.exponentialRampToValueAtTime(165, t + 0.075);

      const peak = 0.16 + clamped * 0.24;
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(peak, t + 0.006);
      gain.gain.exponentialRampToValueAtTime(0.002, t + 0.08);

      osc.connect(gain).connect(out);
      osc.start(t);
      osc.stop(t + 0.085);
    });
  }

  // 合成清脆马林巴木琴双音和弦 + 气泡啵破音 + 随 Combo 自动升调 + 高阶软萌喵叫
  playMerge(newTierIndex, combo = 1) {
    this.withRunningCtx((ctx, out, t) => {
      // 明亮大调五声音阶 (C5 ~ A6)
      const pentatonic = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5, 1174.66, 1318.51, 1567.98, 1760.0];
      const noteIdx = Math.min(pentatonic.length - 1, (combo - 1) + Math.floor(newTierIndex / 2));
      const rootFreq = pentatonic[noteIdx];

      // 1. 清脆果冻啵破前奏音 ("啵啪!")
      const popOsc = ctx.createOscillator();
      const popGain = ctx.createGain();
      popOsc.type = 'triangle';
      popOsc.frequency.setValueAtTime(rootFreq * 0.65, t);
      popOsc.frequency.exponentialRampToValueAtTime(rootFreq * 1.8, t + 0.065);
      popGain.gain.setValueAtTime(0.001, t);
      popGain.gain.linearRampToValueAtTime(0.45, t + 0.008);
      popGain.gain.exponentialRampToValueAtTime(0.002, t + 0.075);
      popOsc.connect(popGain).connect(out);
      popOsc.start(t);
      popOsc.stop(t + 0.08);

      // 2. 饱满马林巴主音 + 五度/三度泛音和弦
      const mainOsc = ctx.createOscillator();
      const harmOsc = ctx.createOscillator();
      const mainGain = ctx.createGain();
      const harmGain = ctx.createGain();

      mainOsc.type = 'triangle';
      harmOsc.type = 'sine';
      mainOsc.frequency.setValueAtTime(rootFreq, t + 0.02);
      harmOsc.frequency.setValueAtTime(rootFreq * 1.5, t + 0.03);

      mainGain.gain.setValueAtTime(0.001, t + 0.015);
      mainGain.gain.linearRampToValueAtTime(0.52, t + 0.032);
      mainGain.gain.setValueAtTime(0.42, t + 0.08);
      mainGain.gain.exponentialRampToValueAtTime(0.002, t + 0.38);

      harmGain.gain.setValueAtTime(0.001, t + 0.025);
      harmGain.gain.linearRampToValueAtTime(0.28, t + 0.045);
      harmGain.gain.exponentialRampToValueAtTime(0.002, t + 0.32);

      mainOsc.connect(mainGain).connect(out);
      harmOsc.connect(harmGain).connect(out);

      mainOsc.start(t + 0.015);
      harmOsc.start(t + 0.025);
      mainOsc.stop(t + 0.39);
      harmOsc.stop(t + 0.33);

      // 3. Lv.5 (猫咪阶层) 以上附带软萌合成“喵呜~”滑音
      if (newTierIndex >= 4) {
        this._scheduleMeow(ctx, out, newTierIndex >= 8 ? 0.92 : 1.12, t + 0.055);
      }

      // 4. 终极胖胖本尊（Lv.11）璀璨庆典琶音
      if (newTierIndex >= 10) {
        this._scheduleFanfare(ctx, out, t + 0.08);
      }
    });

    if (newTierIndex >= 10) {
      this.haptic([25, 40, 35, 40, 60]);
    } else {
      this.haptic(combo >= 3 ? [15, 25, 20] : 14);
    }
  }

  _scheduleMeow(ctx, out, pitchScale, t) {
    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    osc.type = 'sawtooth';
    const f0 = 560 * pitchScale;
    osc.frequency.setValueAtTime(f0 * 0.92, t);
    osc.frequency.exponentialRampToValueAtTime(f0 * 1.36, t + 0.09);
    osc.frequency.exponentialRampToValueAtTime(f0 * 0.84, t + 0.29);

    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1250 * pitchScale, t);
    filter.frequency.exponentialRampToValueAtTime(820 * pitchScale, t + 0.29);
    filter.Q.value = 2.6;

    gain.gain.setValueAtTime(0.001, t);
    gain.gain.linearRampToValueAtTime(0.32, t + 0.045);
    gain.gain.setValueAtTime(0.26, t + 0.12);
    gain.gain.exponentialRampToValueAtTime(0.002, t + 0.3);

    osc.connect(filter).connect(gain).connect(out);
    osc.start(t);
    osc.stop(t + 0.31);
  }

  // 解锁道具时的清脆奖励提示音
  playPowerupGift() {
    this.withRunningCtx((ctx, out, t) => {
      [659.25, 880, 1174.66].forEach((freq, idx) => {
        const s = t + idx * 0.055;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, s);
        gain.gain.setValueAtTime(0.001, s);
        gain.gain.linearRampToValueAtTime(0.36, s + 0.01);
        gain.gain.exponentialRampToValueAtTime(0.002, s + 0.22);
        osc.connect(gain).connect(out);
        osc.start(s);
        osc.stop(s + 0.23);
      });
    });
  }

  playSkill(type) {
    this.withRunningCtx((ctx, out, t) => {
      if (type === 'shake') {
        [0, 0.085, 0.17, 0.255].forEach((offset, idx) => {
          const s = t + offset;
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'triangle';
          osc.frequency.setValueAtTime(260 + idx * 75, s);
          osc.frequency.exponentialRampToValueAtTime(520 + idx * 90, s + 0.07);
          gain.gain.setValueAtTime(0.001, s);
          gain.gain.linearRampToValueAtTime(0.4, s + 0.01);
          gain.gain.exponentialRampToValueAtTime(0.002, s + 0.08);
          osc.connect(gain).connect(out);
          osc.start(s);
          osc.stop(s + 0.085);
        });
      } else if (type === 'pop') {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(860, t);
        osc.frequency.exponentialRampToValueAtTime(210, t + 0.16);
        gain.gain.setValueAtTime(0.001, t);
        gain.gain.linearRampToValueAtTime(0.5, t + 0.01);
        gain.gain.exponentialRampToValueAtTime(0.002, t + 0.17);
        osc.connect(gain).connect(out);
        osc.start(t);
        osc.stop(t + 0.18);
      } else if (type === 'undo') {
        // 倒着往下滑的三个音，像把带子倒回去
        [880, 659.25, 493.88].forEach((freq, idx) => {
          const s = t + idx * 0.06;
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(freq, s);
          osc.frequency.exponentialRampToValueAtTime(freq * 0.8, s + 0.1);
          gain.gain.setValueAtTime(0.001, s);
          gain.gain.linearRampToValueAtTime(0.4, s + 0.01);
          gain.gain.exponentialRampToValueAtTime(0.002, s + 0.13);
          osc.connect(gain).connect(out);
          osc.start(s);
          osc.stop(s + 0.14);
        });
      } else if (type === 'upgrade') {
        [523.25, 659.25, 783.99, 1046.5].forEach((freq, idx) => {
          const s = t + idx * 0.05;
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'triangle';
          osc.frequency.setValueAtTime(freq, s);
          gain.gain.setValueAtTime(0.001, s);
          gain.gain.linearRampToValueAtTime(0.42, s + 0.01);
          gain.gain.exponentialRampToValueAtTime(0.002, s + 0.22);
          osc.connect(gain).connect(out);
          osc.start(s);
          osc.stop(s + 0.23);
        });
      }
    });

    if (type === 'shake') this.haptic([20, 35, 20, 35, 20]);
    else if (type === 'pop') this.haptic([18, 20, 12]);
    else this.haptic([12, 20, 30]);
  }

  playFanfare() {
    this.withRunningCtx((ctx, out, t) => {
      this._scheduleFanfare(ctx, out, t);
    });
  }

  _scheduleFanfare(ctx, out, t) {
    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.51, 1567.98];
    notes.forEach((freq, i) => {
      const s = t + i * 0.07;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, s);
      gain.gain.setValueAtTime(0.001, s);
      gain.gain.linearRampToValueAtTime(0.44, s + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.002, s + 0.45);
      osc.connect(gain).connect(out);
      osc.start(s);
      osc.stop(s + 0.46);
    });
  }

  playGameOver() {
    this.withRunningCtx((ctx, out, t) => {
      [493.88, 440, 392, 329.63].forEach((freq, i) => {
        const s = t + i * 0.12;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, s);
        gain.gain.setValueAtTime(0.001, s);
        gain.gain.linearRampToValueAtTime(0.38, s + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.002, s + 0.28);
        osc.connect(gain).connect(out);
        osc.start(s);
        osc.stop(s + 0.29);
      });
    });
    this.haptic([40, 60, 80]);
  }
}

export const sound = new SoundEngine();
