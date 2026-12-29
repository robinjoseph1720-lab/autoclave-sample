(function () {
  "use strict";

  const WORLD_W = 960;
  const WORLD_H = 540;
  const BEST_KEY = "aether_drift_best_v1";

  const STATE = {
    MENU: "menu",
    PLAYING: "playing",
    PAUSED: "paused",
    GAMEOVER: "gameover"
  };

  function clamp(v, min, max) {
    return Math.max(min, Math.min(max, v));
  }

  function rand(min, max) {
    return Math.random() * (max - min) + min;
  }

  class AetherDriftGame {
    constructor() {
      this.canvas = document.getElementById("game-canvas");
      this.shell = document.getElementById("game-shell");
      this.sound = new window.SoundFX();

      // DOM HUD & overlay references
      this.ui = {
        score: document.getElementById("hud-score"),
        combo: document.getElementById("hud-combo"),
        best: document.getElementById("hud-best"),
        dashFill: document.getElementById("hud-dash-fill"),
        btnPlay: document.getElementById("btn-play"),
        btnResume: document.getElementById("btn-resume"),
        btnRestartPause: document.getElementById("btn-restart-pause"),
        btnRetry: document.getElementById("btn-retry"),
        btnPause: document.getElementById("btn-pause"),
        btnMute: document.getElementById("btn-mute"),
        btnDebug: document.getElementById("btn-debug"),
        overlayMenu: document.getElementById("overlay-menu"),
        overlayPause: document.getElementById("overlay-pause"),
        overlayGameOver: document.getElementById("overlay-gameover"),
        overScore: document.getElementById("over-score"),
        overBest: document.getElementById("over-best"),
        overCores: document.getElementById("over-cores"),
        overTime: document.getElementById("over-time")
      };

      this.state = STATE.MENU;
      this.bestScore = this._loadBest();
      this.score = 0;
      this.combo = 1;
      this.comboTimer = 0;
      this.coresCollected = 0;
      this.elapsed = 0;
      this.bgTime = 0;

      // Juice timers
      this.shakeTime = 0;
      this.shakePower = 0;
      this.hitStop = 0;

      // Entities
      this.stars = this._createStars(95);
      this.player = this._createPlayer();
      this.cores = [];
      this.hazards = [];
      this.particles = [];
      this.popups = [];
      this.trail = [];

      // Spawn timers
      this.hazardSpawnTimer = 1.2;
      this.coreRespawnTimer = 0;

      this.engine = new window.GameEngine({
        canvas: this.canvas,
        container: this.shell,
        worldWidth: WORLD_W,
        worldHeight: WORLD_H,
        onUpdate: (dt) => this.update(dt),
        onRenderBackground: (ctx, vp) => this.renderBackground(ctx, vp),
        onRender: (ctx, vp) => this.renderWorld(ctx, vp),
        onKeyDown: (code, e) => this._handleKeyDown(code, e)
      });

      this._bindUI();
      this._spawnCore();
      this._spawnCore();
      this._syncHUD();
      this._syncOverlays();
      this.engine.start();
    }

    _loadBest() {
      try {
        const raw = localStorage.getItem(BEST_KEY);
        const val = parseInt(raw, 10);
        return Number.isFinite(val) && val > 0 ? val : 0;
      } catch {
        return 0;
      }
    }

    _saveBest(value) {
      try {
        localStorage.setItem(BEST_KEY, String(value));
      } catch {
        // Ignore storage errors (private mode, sandboxed iframe, etc.)
      }
    }

    _bindUI() {
      this.ui.btnPlay.addEventListener("click", () => this.startGame());
      this.ui.btnRetry.addEventListener("click", () => this.startGame());
      this.ui.btnRestartPause.addEventListener("click", () => this.startGame());
      this.ui.btnResume.addEventListener("click", () => this.togglePause());
      this.ui.btnPause.addEventListener("click", () => this.togglePause());

      this.ui.btnMute.addEventListener("click", () => {
        this.sound.unlock();
        const muted = this.sound.toggleMute();
        this.ui.btnMute.setAttribute("aria-pressed", String(muted));
        this.ui.btnMute.textContent = muted ? "OFF" : "SFX";
      });

      this.ui.btnDebug.addEventListener("click", () => {
        const on = this.engine.toggleDebug();
        this.ui.btnDebug.setAttribute("aria-pressed", String(on));
      });
    }

    _handleKeyDown(code, e) {
      this.sound.unlock();

      if (code === "KeyM") {
        const muted = this.sound.toggleMute();
        this.ui.btnMute.setAttribute("aria-pressed", String(muted));
        this.ui.btnMute.textContent = muted ? "OFF" : "SFX";
        return;
      }

      if (code === "Backquote" || code === "F3") {
        e.preventDefault();
        const on = this.engine.toggleDebug();
        this.ui.btnDebug.setAttribute("aria-pressed", String(on));
        return;
      }

      if (code === "KeyP" || code === "Escape") {
        if (this.state === STATE.PLAYING || this.state === STATE.PAUSED) {
          this.togglePause();
        }
        return;
      }

      if (code === "Enter") {
        if (this.state === STATE.MENU || this.state === STATE.GAMEOVER) {
          this.startGame();
        }
        return;
      }

      if (code === "KeyR" && this.state === STATE.GAMEOVER) {
        this.startGame();
      }
    }

    _createStars(count) {
      const stars = [];
      for (let i = 0; i < count; i++) {
        const depth = Math.random();
        stars.push({
          x: Math.random(),
          y: Math.random(),
          r: 0.6 + depth * 1.8,
          speed: 0.008 + depth * 0.032,
          alpha: 0.25 + depth * 0.6,
          phase: Math.random() * Math.PI * 2
        });
      }
      return stars;
    }

    _createPlayer() {
      return {
        x: WORLD_W / 2,
        y: WORLD_H / 2,
        vx: 0,
        vy: 0,
        angle: -Math.PI / 2,
        radius: 14,
        dashEnergy: 1,
        dashTimer: 0,
        invulnTimer: 0
      };
    }

    startGame() {
      this.sound.unlock();
      this.sound.start();

      this.state = STATE.PLAYING;
      this.score = 0;
      this.combo = 1;
      this.comboTimer = 0;
      this.coresCollected = 0;
      this.elapsed = 0;
      this.shakeTime = 0;
      this.shakePower = 0;
      this.hitStop = 0;

      this.player = this._createPlayer();
      this.cores = [];
      this.hazards = [];
      this.particles = [];
      this.popups = [];
      this.trail = [];
      this.hazardSpawnTimer = 0.7;
      this.coreRespawnTimer = 0;
      this.engine.consumeDash();

      this._spawnCore();
      this._spawnCore();
      this._syncHUD();
      this._syncOverlays();
    }

    togglePause() {
      if (this.state === STATE.PLAYING) {
        this.state = STATE.PAUSED;
      } else if (this.state === STATE.PAUSED) {
        this.state = STATE.PLAYING;
      }
      this._syncOverlays();
    }

    _gameOver() {
      this.state = STATE.GAMEOVER;
      this.sound.hit();
      this.shakeTime = 0.45;
      this.shakePower = 12;

      this._emitBurst(this.player.x, this.player.y, "#ff5f6d", 28, 280);
      this._emitBurst(this.player.x, this.player.y, "#38e2d4", 18, 220);

      if (this.score > this.bestScore) {
        this.bestScore = this.score;
        this._saveBest(this.bestScore);
      }

      this.ui.overScore.textContent = String(this.score);
      this.ui.overBest.textContent = String(this.bestScore);
      this.ui.overCores.textContent = String(this.coresCollected);
      this.ui.overTime.textContent = `${this.elapsed.toFixed(1)}s`;

      this._syncHUD();
      this._syncOverlays();
    }

    _syncOverlays() {
      this.ui.overlayMenu.hidden = this.state !== STATE.MENU;
      this.ui.overlayPause.hidden = this.state !== STATE.PAUSED;
      this.ui.overlayGameOver.hidden = this.state !== STATE.GAMEOVER;
      this.ui.btnPause.hidden = this.state !== STATE.PLAYING && this.state !== STATE.PAUSED;
      this.ui.btnPause.setAttribute("aria-pressed", String(this.state === STATE.PAUSED));
      this.ui.btnPause.textContent = this.state === STATE.PAUSED ? "GO" : "II";
    }

    _syncHUD() {
      this.ui.score.textContent = String(this.score);
      this.ui.combo.textContent = `x${this.combo}`;
      this.ui.best.textContent = String(Math.max(this.bestScore, this.score));
      this.ui.dashFill.style.transform = `scaleX(${clamp(this.player.dashEnergy, 0, 1)})`;
    }

    _spawnCore() {
      const margin = 64;
      let x = WORLD_W / 2;
      let y = WORLD_H / 2;

      // Pick a location away from the player for fun movement
      for (let attempt = 0; attempt < 12; attempt++) {
        x = rand(margin, WORLD_W - margin);
        y = rand(margin, WORLD_H - margin);
        if (Math.hypot(x - this.player.x, y - this.player.y) > 160) break;
      }

      this.cores.push({
        x,
        y,
        radius: 12,
        pulse: Math.random() * Math.PI * 2,
        life: 14
      });
    }

    _spawnHazard() {
      const side = Math.floor(Math.random() * 4);
      const pad = 28;
      let x = 0;
      let y = 0;

      if (side === 0) {
        x = rand(pad, WORLD_W - pad);
        y = pad;
      } else if (side === 1) {
        x = WORLD_W - pad;
        y = rand(pad, WORLD_H - pad);
      } else if (side === 2) {
        x = rand(pad, WORLD_W - pad);
        y = WORLD_H - pad;
      } else {
        x = pad;
        y = rand(pad, WORLD_H - pad);
      }

      // Aim generally toward the player with a slight spread
      const aimAngle = Math.atan2(this.player.y - y, this.player.x - x) + rand(-0.28, 0.28);
      const difficulty = 1 + Math.min(this.elapsed / 55, 1.45);
      const speed = rand(155, 225) * difficulty;
      const radius = rand(13, 21);

      this.hazards.push({
        x,
        y,
        vx: Math.cos(aimAngle) * speed,
        vy: Math.sin(aimAngle) * speed,
        radius,
        rot: Math.random() * Math.PI * 2,
        rotSpeed: rand(-3.6, 3.6),
        telegraph: 0.72,
        nearMissed: false,
        sides: Math.random() < 0.5 ? 5 : 6
      });
    }

    _emitBurst(x, y, color, count, speed) {
      for (let i = 0; i < count; i++) {
        const angle = Math.random() * Math.PI * 2;
        const mag = rand(0.25, 1) * speed;
        this.particles.push({
          x,
          y,
          vx: Math.cos(angle) * mag,
          vy: Math.sin(angle) * mag,
          life: rand(0.25, 0.65),
          maxLife: 0.65,
          size: rand(2, 4.5),
          color
        });
      }
    }

    _addPopup(x, y, text, color) {
      this.popups.push({ x, y, text, color, life: 0.85, maxLife: 0.85 });
    }

    update(dt) {
      this.bgTime += dt;

      // Always drift the starfield softly (except while paused)
      if (this.state !== STATE.PAUSED) {
        const driftScale = this.state === STATE.PLAYING ? 1.2 : 0.45;
        for (const s of this.stars) {
          s.y += s.speed * driftScale * dt;
          if (s.y > 1.02) {
            s.y = -0.02;
            s.x = Math.random();
          }
        }
      }

      if (this.shakeTime > 0) {
        this.shakeTime = Math.max(0, this.shakeTime - dt);
      }

      // Gentle ambient motion on the menu screen
      if (this.state === STATE.MENU) {
        const t = this.bgTime;
        this.player.x = WORLD_W / 2 + Math.cos(t * 0.8) * 140;
        this.player.y = WORLD_H / 2 + Math.sin(t * 1.6) * 58;
        this.player.angle = Math.atan2(Math.cos(t * 1.6) * 92, -Math.sin(t * 0.8) * 112);
        this.trail.push({ x: this.player.x, y: this.player.y, life: 0.35, maxLife: 0.35, dash: false });
        this._updateParticlesAndPopups(dt);
        return;
      }

      if (this.state === STATE.GAMEOVER) {
        this._updateParticlesAndPopups(dt);
        return;
      }

      if (this.state === STATE.PAUSED) {
        return;
      }

      if (this.hitStop > 0) {
        this.hitStop = Math.max(0, this.hitStop - dt);
        return;
      }

      this.elapsed += dt;

      // Combo decay
      if (this.combo > 1) {
        this.comboTimer -= dt;
        if (this.comboTimer <= 0) {
          this.combo = 1;
        }
      }

      this._updatePlayer(dt);
      this._updateCores(dt);
      this._updateHazards(dt);
      this._updateParticlesAndPopups(dt);
      this._syncHUD();
    }

    _updatePlayer(dt) {
      const p = this.player;
      const axis = this.engine.getMoveAxis();
      let dirX = axis.x;
      let dirY = axis.y;
      let targetSpeed = 305;

      // Pointer steering fallback when keyboard movement is idle
      if (!axis.active && this.engine.pointer.active) {
        const dx = this.engine.pointer.worldX - p.x;
        const dy = this.engine.pointer.worldY - p.y;
        const dist = Math.hypot(dx, dy);
        if (dist > 8) {
          dirX = dx / dist;
          dirY = dy / dist;
          targetSpeed = Math.min(340, dist * 7);
        }
      }

      // Recharge dash
      p.dashEnergy = Math.min(1, p.dashEnergy + dt * 0.38);

      // Dash activation
      if (this.engine.consumeDash() && p.dashEnergy >= 0.45 && p.dashTimer <= 0) {
        p.dashEnergy -= 0.45;
        p.dashTimer = 0.2;
        p.invulnTimer = 0.28;

        const dashDirX = dirX || Math.cos(p.angle);
        const dashDirY = dirY || Math.sin(p.angle);
        const dLen = Math.hypot(dashDirX, dashDirY) || 1;
        p.vx = (dashDirX / dLen) * 690;
        p.vy = (dashDirY / dLen) * 690;

        this.sound.dash();
        this.shakeTime = 0.08;
        this.shakePower = 4;
        this._emitBurst(p.x, p.y, "#38e2d4", 10, 170);
      }

      if (p.dashTimer > 0) {
        p.dashTimer = Math.max(0, p.dashTimer - dt);
      } else {
        const accel = 12;
        const desiredVx = dirX * targetSpeed;
        const desiredVy = dirY * targetSpeed;
        p.vx += (desiredVx - p.vx) * Math.min(1, accel * dt);
        p.vy += (desiredVy - p.vy) * Math.min(1, accel * dt);
      }

      if (p.invulnTimer > 0) {
        p.invulnTimer = Math.max(0, p.invulnTimer - dt);
      }

      p.x += p.vx * dt;
      p.y += p.vy * dt;

      // Soft playfield bounds with slight bounce feel
      const margin = p.radius + 10;
      if (p.x < margin) {
        p.x = margin;
        p.vx = Math.max(0, p.vx);
      } else if (p.x > WORLD_W - margin) {
        p.x = WORLD_W - margin;
        p.vx = Math.min(0, p.vx);
      }
      if (p.y < margin) {
        p.y = margin;
        p.vy = Math.max(0, p.vy);
      } else if (p.y > WORLD_H - margin) {
        p.y = WORLD_H - margin;
        p.vy = Math.min(0, p.vy);
      }

      const speed = Math.hypot(p.vx, p.vy);
      if (speed > 20) {
        p.angle = Math.atan2(p.vy, p.vx);
      }

      // Thruster ribbon trail
      this.trail.push({
        x: p.x,
        y: p.y,
        life: p.dashTimer > 0 ? 0.34 : 0.24,
        maxLife: p.dashTimer > 0 ? 0.34 : 0.24,
        dash: p.dashTimer > 0
      });
    }

    _updateCores(dt) {
      for (let i = this.cores.length - 1; i >= 0; i--) {
        const c = this.cores[i];
        c.pulse += dt * 4.5;
        c.life -= dt;

        const dist = Math.hypot(this.player.x - c.x, this.player.y - c.y);
        if (dist < this.player.radius + c.radius + 6) {
          this.coresCollected += 1;
          this.combo = Math.min(12, this.combo + 1);
          this.comboTimer = 4.2;
          const points = 100 * this.combo;
          this.score += points;
          this.player.dashEnergy = Math.min(1, this.player.dashEnergy + 0.16);

          this.sound.collect(this.combo);
          this._emitBurst(c.x, c.y, "#ffbe4f", 14, 190);
          this._addPopup(c.x, c.y - 12, `+${points}`, "#ffbe4f");

          this.cores.splice(i, 1);
          continue;
        }

        if (c.life <= 0) {
          this.cores.splice(i, 1);
        }
      }

      if (this.cores.length < 2) {
        this.coreRespawnTimer -= dt;
        if (this.coreRespawnTimer <= 0) {
          this._spawnCore();
          this.coreRespawnTimer = 0.45;
        }
      }
    }

    _updateHazards(dt) {
      this.hazardSpawnTimer -= dt;
      if (this.hazardSpawnTimer <= 0) {
        this._spawnHazard();
        const interval = Math.max(0.42, 1.38 - this.elapsed * 0.018);
        this.hazardSpawnTimer = interval;
      }

      const p = this.player;
      for (let i = this.hazards.length - 1; i >= 0; i--) {
        const h = this.hazards[i];
        h.rot += h.rotSpeed * dt;

        if (h.telegraph > 0) {
          h.telegraph = Math.max(0, h.telegraph - dt);
          continue;
        }

        h.x += h.vx * dt;
        h.y += h.vy * dt;

        // Cull off-screen hazards
        if (h.x < -80 || h.x > WORLD_W + 80 || h.y < -80 || h.y > WORLD_H + 80) {
          this.hazards.splice(i, 1);
          continue;
        }

        const dist = Math.hypot(p.x - h.x, p.y - h.y);
        const hitDist = p.radius + h.radius - 4;

        if (dist < hitDist) {
          if (p.invulnTimer > 0) {
            // Dashing right through a shard awards a style graze
            if (!h.nearMissed) {
              h.nearMissed = true;
              this.score += 50;
              this._emitBurst(h.x, h.y, "#38e2d4", 8, 130);
              this._addPopup(p.x, p.y - 20, "PHASE +50", "#38e2d4");
              this.sound.nearMiss();
            }
          } else {
            this._gameOver();
            return;
          }
        } else if (!h.nearMissed && dist < hitDist + 28) {
          h.nearMissed = true;
          this.score += 35;
          this.comboTimer = Math.min(4.5, this.comboTimer + 0.6);
          this._addPopup(p.x, p.y - 22, "GRAZE +35", "#9df6ef");
          this.sound.nearMiss();
        }
      }
    }

    _updateParticlesAndPopups(dt) {
      for (let i = this.trail.length - 1; i >= 0; i--) {
        this.trail[i].life -= dt;
        if (this.trail[i].life <= 0) this.trail.splice(i, 1);
      }

      for (let i = this.particles.length - 1; i >= 0; i--) {
        const pt = this.particles[i];
        pt.x += pt.vx * dt;
        pt.y += pt.vy * dt;
        pt.vx *= 0.94;
        pt.vy *= 0.94;
        pt.life -= dt;
        if (pt.life <= 0) this.particles.splice(i, 1);
      }

      for (let i = this.popups.length - 1; i >= 0; i--) {
        const pop = this.popups[i];
        pop.y -= 38 * dt;
        pop.life -= dt;
        if (pop.life <= 0) this.popups.splice(i, 1);
      }
    }

    renderBackground(ctx, vp) {
      const grad = ctx.createRadialGradient(
        vp.cssWidth * 0.5,
        vp.cssHeight * 0.45,
        40,
        vp.cssWidth * 0.5,
        vp.cssHeight * 0.5,
        Math.max(vp.cssWidth, vp.cssHeight) * 0.72
      );
      grad.addColorStop(0, "#101b33");
      grad.addColorStop(0.55, "#090f1d");
      grad.addColorStop(1, "#050810");
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, vp.cssWidth, vp.cssHeight);

      // Full-bleed parallax starfield extends cleanly into ultrawide/tall margins
      for (const s of this.stars) {
        const twinkle = 0.7 + 0.3 * Math.sin(this.bgTime * 2.2 + s.phase);
        ctx.fillStyle = `rgba(215, 232, 255, ${(s.alpha * twinkle).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(s.x * vp.cssWidth, s.y * vp.cssHeight, s.r, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    renderWorld(ctx) {
      ctx.save();

      // Apply micro screen shake
      if (this.shakeTime > 0) {
        const mag = this.shakePower * (this.shakeTime / 0.45);
        ctx.translate(rand(-mag, mag), rand(-mag, mag));
      }

      this._drawArena(ctx);
      this._drawTrail(ctx);
      this._drawCores(ctx);
      this._drawHazards(ctx);
      if (this.state !== STATE.GAMEOVER) {
        this._drawPlayer(ctx);
      }
      this._drawParticles(ctx);
      this._drawPopups(ctx);

      ctx.restore();
    }

    _drawArena(ctx) {
      // Subtle translucent playfield frame so players immediately read boundaries on any aspect ratio
      ctx.save();
      ctx.fillStyle = "rgba(10, 17, 32, 0.42)";
      ctx.beginPath();
      ctx.roundRect(0, 0, WORLD_W, WORLD_H, 18);
      ctx.fill();

      // Subtle tactical grid inside the playfield
      ctx.strokeStyle = "rgba(148, 179, 255, 0.055)";
      ctx.lineWidth = 1;
      const step = 60;
      ctx.beginPath();
      for (let x = step; x < WORLD_W; x += step) {
        ctx.moveTo(x, 0);
        ctx.lineTo(x, WORLD_H);
      }
      for (let y = step; y < WORLD_H; y += step) {
        ctx.moveTo(0, y);
        ctx.lineTo(WORLD_W, y);
      }
      ctx.stroke();

      // Arena border
      ctx.strokeStyle = "rgba(56, 226, 212, 0.24)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(1, 1, WORLD_W - 2, WORLD_H - 2, 18);
      ctx.stroke();
      ctx.restore();
    }

    _drawTrail(ctx) {
      for (let i = 0; i < this.trail.length; i++) {
        const t = this.trail[i];
        const ratio = t.life / t.maxLife;
        ctx.fillStyle = t.dash
          ? `rgba(120, 255, 240, ${(ratio * 0.48).toFixed(3)})`
          : `rgba(56, 226, 212, ${(ratio * 0.25).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(t.x, t.y, 4 + ratio * (t.dash ? 8 : 5), 0, Math.PI * 2);
        ctx.fill();
      }
    }

    _drawCores(ctx) {
      for (const c of this.cores) {
        const pulse = Math.sin(c.pulse) * 2.5;
        const glow = ctx.createRadialGradient(c.x, c.y, 2, c.x, c.y, c.radius * 2.8 + pulse);
        glow.addColorStop(0, "rgba(255, 212, 102, 0.85)");
        glow.addColorStop(0.5, "rgba(255, 174, 52, 0.22)");
        glow.addColorStop(1, "rgba(255, 174, 52, 0)");

        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(c.x, c.y, c.radius * 2.8 + pulse, 0, Math.PI * 2);
        ctx.fill();

        // Crisp diamond core
        ctx.save();
        ctx.translate(c.x, c.y);
        ctx.rotate(this.bgTime * 2 + c.pulse * 0.2);
        ctx.fillStyle = "#ffcf66";
        ctx.strokeStyle = "#fff5d6";
        ctx.lineWidth = 2;
        const r = c.radius + pulse * 0.35;
        ctx.beginPath();
        ctx.moveTo(0, -r);
        ctx.lineTo(r, 0);
        ctx.lineTo(0, r);
        ctx.lineTo(-r, 0);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
    }

    _drawHazards(ctx) {
      for (const h of this.hazards) {
        ctx.save();
        ctx.translate(h.x, h.y);

        if (h.telegraph > 0) {
          // Telegraphed warning ring before shard launches
          const ratio = h.telegraph / 0.72;
          ctx.strokeStyle = `rgba(255, 95, 109, ${(0.35 + (1 - ratio) * 0.65).toFixed(3)})`;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(0, 0, h.radius + ratio * 22, 0, Math.PI * 2);
          ctx.stroke();

          ctx.fillStyle = "rgba(255, 95, 109, 0.25)";
          ctx.beginPath();
          ctx.arc(0, 0, h.radius * 0.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
          continue;
        }

        // Glow
        const glow = ctx.createRadialGradient(0, 0, 2, 0, 0, h.radius * 1.9);
        glow.addColorStop(0, "rgba(255, 95, 109, 0.45)");
        glow.addColorStop(1, "rgba(255, 95, 109, 0)");
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(0, 0, h.radius * 1.9, 0, Math.PI * 2);
        ctx.fill();

        // Rotating polygon shard
        ctx.rotate(h.rot);
        ctx.fillStyle = "#ff4e62";
        ctx.strokeStyle = "#ffc2c8";
        ctx.lineWidth = 2;
        ctx.beginPath();
        for (let s = 0; s < h.sides; s++) {
          const a = (s / h.sides) * Math.PI * 2;
          const rad = s % 2 === 0 ? h.radius : h.radius * 0.68;
          const px = Math.cos(a) * rad;
          const py = Math.sin(a) * rad;
          if (s === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
    }

    _drawPlayer(ctx) {
      const p = this.player;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.angle);

      // Soft aura
      const auraColor = p.invulnTimer > 0 ? "rgba(157, 255, 246, 0.58)" : "rgba(56, 226, 212, 0.34)";
      const aura = ctx.createRadialGradient(0, 0, 3, 0, 0, p.radius * 2.5);
      aura.addColorStop(0, auraColor);
      aura.addColorStop(1, "rgba(56, 226, 212, 0)");
      ctx.fillStyle = aura;
      ctx.beginPath();
      ctx.arc(0, 0, p.radius * 2.5, 0, Math.PI * 2);
      ctx.fill();

      // Sleek delta ship
      ctx.fillStyle = p.invulnTimer > 0 ? "#d9fffc" : "#38e2d4";
      ctx.strokeStyle = "#e8ffff";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(19, 0);
      ctx.lineTo(-13, -11);
      ctx.lineTo(-7, 0);
      ctx.lineTo(-13, 11);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Cockpit accent
      ctx.fillStyle = "#08202c";
      ctx.beginPath();
      ctx.arc(4, 0, 3.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    _drawParticles(ctx) {
      for (const pt of this.particles) {
        const ratio = clamp(pt.life / pt.maxLife, 0, 1);
        ctx.globalAlpha = ratio;
        ctx.fillStyle = pt.color;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, pt.size * ratio, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }

    _drawPopups(ctx) {
      ctx.save();
      ctx.font = "700 14px Inter, system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      for (const pop of this.popups) {
        const alpha = clamp(pop.life / pop.maxLife, 0, 1);
        ctx.globalAlpha = alpha;
        ctx.fillStyle = pop.color;
        ctx.fillText(pop.text, pop.x, pop.y);
      }
      ctx.restore();
    }
  }

  window.addEventListener("DOMContentLoaded", () => {
    window.game = new AetherDriftGame();
  });
})();
