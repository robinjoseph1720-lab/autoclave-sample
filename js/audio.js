(function () {
  "use strict";

  /**
   * Lightweight procedural Web Audio synthesizer so the game has crisp sound
   * feedback without requiring external audio asset files.
   */
  class SoundFX {
    constructor() {
      this.ctx = null;
      this.muted = false;
    }

    unlock() {
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return;
        this.ctx = new AudioCtx();
      }
      if (this.ctx.state === "suspended") {
        this.ctx.resume().catch(() => {});
      }
    }

    setMuted(muted) {
      this.muted = Boolean(muted);
    }

    toggleMute() {
      this.muted = !this.muted;
      return this.muted;
    }

    playTone({ type = "sine", startFreq = 440, endFreq = startFreq, duration = 0.12, gain = 0.08 }) {
      if (this.muted || !this.ctx || this.ctx.state !== "running") return;

      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const amp = this.ctx.createGain();

      osc.type = type;
      osc.frequency.setValueAtTime(startFreq, now);
      if (endFreq !== startFreq) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);
      }

      amp.gain.setValueAtTime(0.0001, now);
      amp.gain.linearRampToValueAtTime(gain, now + 0.01);
      amp.gain.exponentialRampToValueAtTime(0.0001, now + duration);

      osc.connect(amp);
      amp.connect(this.ctx.destination);

      osc.start(now);
      osc.stop(now + duration + 0.02);
    }

    collect(combo) {
      const base = 420 + Math.min(combo, 12) * 38;
      this.playTone({ type: "triangle", startFreq: base, endFreq: base * 1.45, duration: 0.14, gain: 0.08 });
      this.playTone({ type: "sine", startFreq: base * 1.5, endFreq: base * 2, duration: 0.1, gain: 0.04 });
    }

    nearMiss() {
      this.playTone({ type: "sine", startFreq: 680, endFreq: 960, duration: 0.09, gain: 0.045 });
    }

    dash() {
      this.playTone({ type: "sawtooth", startFreq: 260, endFreq: 90, duration: 0.18, gain: 0.05 });
    }

    hit() {
      this.playTone({ type: "sawtooth", startFreq: 180, endFreq: 42, duration: 0.36, gain: 0.11 });
      this.playTone({ type: "square", startFreq: 110, endFreq: 35, duration: 0.28, gain: 0.06 });
    }

    start() {
      this.playTone({ type: "triangle", startFreq: 330, endFreq: 660, duration: 0.18, gain: 0.07 });
    }
  }

  window.SoundFX = SoundFX;
})();
