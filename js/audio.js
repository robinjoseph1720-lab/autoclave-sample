(function () {
  "use strict";

  /**
   * Lightweight procedural Web Audio synthesizer for underwater steam,
   * brass valves, interlocking gears, iron cannon ballast, and autoclave cycles.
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

    toggleMute() {
      this.muted = !this.muted;
      return this.muted;
    }

    playTone({ type = "sine", startFreq = 440, endFreq = startFreq, duration = 0.12, gain = 0.08, delay = 0 }) {
      if (this.muted || !this.ctx || this.ctx.state !== "running") return;

      const now = this.ctx.currentTime + delay;
      const osc = this.ctx.createOscillator();
      const amp = this.ctx.createGain();

      osc.type = type;
      osc.frequency.setValueAtTime(startFreq, now);
      if (endFreq !== startFreq) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);
      }

      amp.gain.setValueAtTime(0.0001, now);
      amp.gain.linearRampToValueAtTime(gain, now + 0.012);
      amp.gain.exponentialRampToValueAtTime(0.0001, now + duration);

      osc.connect(amp);
      amp.connect(this.ctx.destination);

      osc.start(now);
      osc.stop(now + duration + 0.02);
    }

    playNoise({ duration = 0.18, gain = 0.05, filterFreq = 900, delay = 0 }) {
      if (this.muted || !this.ctx || this.ctx.state !== "running") return;
      const sampleRate = this.ctx.sampleRate;
      const length = Math.max(1, Math.floor(sampleRate * duration));
      const buffer = this.ctx.createBuffer(1, length, sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < length; i++) {
        data[i] = Math.random() * 2 - 1;
      }

      const now = this.ctx.currentTime + delay;
      const src = this.ctx.createBufferSource();
      src.buffer = buffer;

      const filter = this.ctx.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.setValueAtTime(filterFreq, now);
      filter.Q.setValueAtTime(1.1, now);

      const amp = this.ctx.createGain();
      amp.gain.setValueAtTime(0.0001, now);
      amp.gain.linearRampToValueAtTime(gain, now + 0.02);
      amp.gain.exponentialRampToValueAtTime(0.0001, now + duration);

      src.connect(filter);
      filter.connect(amp);
      amp.connect(this.ctx.destination);
      src.start(now);
    }

    valveTurn(level = 1) {
      const f = 220 + level * 60;
      this.playTone({ type: "triangle", startFreq: f, endFreq: f * 0.72, duration: 0.12, gain: 0.065 });
      this.playNoise({ duration: 0.16, gain: 0.045, filterFreq: 1200 + level * 350, delay: 0.02 });
    }

    gearSnap() {
      this.playTone({ type: "square", startFreq: 180, endFreq: 320, duration: 0.09, gain: 0.06 });
      this.playTone({ type: "triangle", startFreq: 520, endFreq: 680, duration: 0.16, gain: 0.07, delay: 0.06 });
      this.playTone({ type: "sine", startFreq: 760, endFreq: 480, duration: 0.22, gain: 0.045, delay: 0.12 });
    }

    trayClink() {
      this.playTone({ type: "triangle", startFreq: 680, endFreq: 540, duration: 0.11, gain: 0.06 });
      this.playTone({ type: "sine", startFreq: 1120, endFreq: 980, duration: 0.08, gain: 0.035, delay: 0.02 });
    }

    cannonThud(loading = true) {
      this.playTone({
        type: "sine",
        startFreq: loading ? 128 : 160,
        endFreq: loading ? 46 : 72,
        duration: 0.24,
        gain: 0.12
      });
      this.playTone({ type: "triangle", startFreq: 210, endFreq: 85, duration: 0.16, gain: 0.05 });
      this.playNoise({ duration: 0.14, gain: 0.04, filterFreq: 380 });
    }

    doorLatch(opening = false) {
      this.playTone({
        type: "sawtooth",
        startFreq: opening ? 150 : 210,
        endFreq: opening ? 240 : 110,
        duration: 0.18,
        gain: 0.05
      });
      this.playNoise({ duration: 0.22, gain: 0.038, filterFreq: 700, delay: 0.04 });
    }

    cycleStart() {
      this.playTone({ type: "sawtooth", startFreq: 110, endFreq: 260, duration: 0.55, gain: 0.055 });
      this.playNoise({ duration: 0.65, gain: 0.06, filterFreq: 1450 });
    }

    errorBuzz() {
      this.playTone({ type: "sawtooth", startFreq: 165, endFreq: 120, duration: 0.14, gain: 0.045 });
      this.playTone({ type: "sawtooth", startFreq: 145, endFreq: 105, duration: 0.16, gain: 0.04, delay: 0.11 });
    }

    victory() {
      const notes = [392, 493.88, 587.33, 783.99];
      notes.forEach((n, i) => {
        this.playTone({ type: "triangle", startFreq: n, endFreq: n * 1.01, duration: 0.34, gain: 0.075, delay: i * 0.1 });
        this.playTone({ type: "sine", startFreq: n * 1.5, endFreq: n * 1.5, duration: 0.28, gain: 0.03, delay: i * 0.1 + 0.02 });
      });
      this.playNoise({ duration: 0.45, gain: 0.04, filterFreq: 1600, delay: 0.25 });
    }
  }

  window.SoundFX = SoundFX;
})();
