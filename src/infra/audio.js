/**
 * Web Audio API 프로시저럴 신스 효과음 엔진 (무에셋 원칙).
 * 5종 효과음: 호버, 선택 확정, 정산 비프, 경보음, 도감 해금.
 */

class TerminalAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.volume = 0.65;
  }

  configure({ muted, volume } = {}) {
    if (typeof muted === 'boolean') this.muted = muted;
    if (typeof volume === 'number' && Number.isFinite(volume)) {
      this.volume = Math.min(1, Math.max(0, volume));
    }
  }

  ensureContext() {
    if (this.muted || this.volume <= 0) return null;
    if (typeof window === 'undefined') return null;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    if (!this.ctx) {
      try {
        this.ctx = new AudioCtx();
      } catch {
        return null;
      }
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  tone({ freq = 440, endFreq = null, duration = 0.08, type = 'sine', gain = 0.14, delay = 0 }) {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const amp = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== null) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);
    }

    const peak = Math.max(0.0001, gain * this.volume);
    amp.gain.setValueAtTime(0.0001, now);
    amp.gain.linearRampToValueAtTime(peak, now + 0.008);
    amp.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(amp);
    amp.connect(ctx.destination);

    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  // 1. 호버 틱
  playHover() {
    this.tone({ freq: 880, endFreq: 740, duration: 0.032, type: 'triangle', gain: 0.05 });
  }

  // 2. 선택 확정 릴레이음
  playConfirm() {
    this.tone({ freq: 520, endFreq: 660, duration: 0.06, type: 'square', gain: 0.08, delay: 0 });
    this.tone({ freq: 780, endFreq: 780, duration: 0.075, type: 'triangle', gain: 0.11, delay: 0.055 });
  }

  // 3. 정산 비프
  playSettlement() {
    this.tone({ freq: 440, duration: 0.065, type: 'sine', gain: 0.1, delay: 0 });
    this.tone({ freq: 554.37, duration: 0.065, type: 'sine', gain: 0.1, delay: 0.08 });
    this.tone({ freq: 659.25, duration: 0.11, type: 'triangle', gain: 0.11, delay: 0.16 });
  }

  // 4. 경보음
  playAlert() {
    this.tone({ freq: 240, endFreq: 185, duration: 0.15, type: 'sawtooth', gain: 0.12, delay: 0 });
    this.tone({ freq: 220, endFreq: 165, duration: 0.18, type: 'sawtooth', gain: 0.12, delay: 0.19 });
  }

  // 5. 도감 해금 차임
  playRecordUnlock() {
    this.tone({ freq: 587.33, duration: 0.09, type: 'triangle', gain: 0.1, delay: 0 });
    this.tone({ freq: 880, duration: 0.11, type: 'triangle', gain: 0.1, delay: 0.09 });
    this.tone({ freq: 1174.66, duration: 0.18, type: 'sine', gain: 0.11, delay: 0.19 });
  }
}

export const audio = new TerminalAudio();
