(function () {
  "use strict";

  const WORLD_W = 960;
  const WORLD_H = 540;
  const BEST_KEY = "galleon_autoclave_best_v1";

  const STATE = {
    MENU: "menu",
    INSPECT: "inspect",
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

  class GalleonAutoclaveGame {
    constructor() {
      this.canvas = document.getElementById("game-canvas");
      this.shell = document.getElementById("game-shell");
      this.sound = new window.SoundFX();
      this.env = new window.GalleonEnvironment(WORLD_W, WORLD_H);

      // DOM HUD & overlay references
      this.ui = {
        statsGroup: document.getElementById("hud-stats"),
        dashWrap: document.getElementById("hud-dash-wrap"),
        score: document.getElementById("hud-score"),
        combo: document.getElementById("hud-combo"),
        best: document.getElementById("hud-best"),
        dashFill: document.getElementById("hud-dash-fill"),
        btnPlay: document.getElementById("btn-play"),
        btnInspect: document.getElementById("btn-inspect"),
        btnScene: document.getElementById("btn-scene"),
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

      // Entities
      this.player = this._createPlayer();
      this.cores = [];
      this.hazards = [];
      this.particles = [];
      this.popups = [];
      this.trail = [];

      // Spawn timers
      this.hazardSpawnTimer = 1.15;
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
        // Ignore storage errors
      }
    }

    _bindUI() {
      this.ui.btnPlay.addEventListener("click", () => this.startGame());
      this.ui.btnInspect.addEventListener("click", () => this.toggleInspect());
      this.ui.btnScene.addEventListener("click", () => this.toggleInspect());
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

      if (code === "KeyV") {
        this.toggleInspect();
        return;
      }

      if (code === "Backquote" || code === "F3") {
        if (e) e.preventDefault();
        const on = this.engine.toggleDebug();
        this.ui.btnDebug.setAttribute("aria-pressed", String(on));
        return;
      }

      if (code === "KeyP" || code === "Escape") {
        if (this.state === STATE.INSPECT) {
          this.state = STATE.MENU;
          this._syncOverlays();
        } else if (this.state === STATE.PLAYING || this.state === STATE.PAUSED) {
          this.togglePause();
        }
        return;
      }

      if (code === "Enter") {
        if (this.state === STATE.MENU || this.state === STATE.GAMEOVER || this.state === STATE.INSPECT) {
          this.startGame();
        }
        return;
      }

      if (code === "KeyR" && this.state === STATE.GAMEOVER) {
        this.startGame();
      }
    }

    toggleInspect() {
      if (this.state === STATE.INSPECT) {
        this.state = STATE.MENU;
      } else {
        this.state = STATE.INSPECT;
      }
      this._syncOverlays();
    }

    _createPlayer() {
      return {
        x: WORLD_W / 2,
        y: WORLD_H / 2 + 12,
        vx: 0,
        vy: 0,
        angle: 0,
        radius: 15,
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

      this.player = this._createPlayer();
      this.cores = [];
      this.hazards = [];
      this.particles = [];
      this.popups = [];
      this.trail = [];
      this.hazardSpawnTimer = 0.8;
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

      this._emitBurst(this.player.x, this.player.y, "#e06a4c", 28, 250);
      this._emitBurst(this.player.x, this.player.y, "#58dce4", 18, 200);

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
      const inspecting = this.state === STATE.INSPECT;
      this.ui.overlayMenu.hidden = this.state !== STATE.MENU;
      this.ui.overlayPause.hidden = this.state !== STATE.PAUSED;
      this.ui.overlayGameOver.hidden = this.state !== STATE.GAMEOVER;

      this.ui.statsGroup.hidden = inspecting;
      this.ui.dashWrap.hidden = inspecting;
      this.ui.btnPause.hidden = this.state !== STATE.PLAYING && this.state !== STATE.PAUSED;
      this.ui.btnPause.setAttribute("aria-pressed", String(this.state === STATE.PAUSED));
      this.ui.btnPause.textContent = this.state === STATE.PAUSED ? "GO" : "II";

      this.ui.btnScene.setAttribute("aria-pressed", String(inspecting));
      this.ui.btnScene.textContent = inspecting ? "MENU" : "VIEW";
    }

    _syncHUD() {
      this.ui.score.textContent = String(this.score);
      this.ui.combo.textContent = `x${this.combo}`;
      this.ui.best.textContent = String(Math.max(this.bestScore, this.score));
      this.ui.dashFill.style.transform = `scaleX(${clamp(this.player.dashEnergy, 0, 1)})`;
    }

    _spawnCore() {
      const marginX = 112;
      const marginY = 92;
      let x = WORLD_W / 2;
      let y = WORLD_H / 2;

      // Spawn inside the open interior chamber between the boiler and condenser
      for (let attempt = 0; attempt < 12; attempt++) {
        x = rand(marginX + 120, WORLD_W - marginX - 120);
        y = rand(marginY + 56, WORLD_H - marginY - 26);
        if (Math.hypot(x - this.player.x, y - this.player.y) > 130) break;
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
      const pad = 42;
      let x = 0;
      let y = 0;

      if (side === 0) {
        x = rand(180, WORLD_W - 180);
        y = pad + 42;
      } else if (side === 1) {
        x = WORLD_W - pad - 42;
        y = rand(118, WORLD_H - 96);
      } else if (side === 2) {
        x = rand(180, WORLD_W - 180);
        y = WORLD_H - pad - 30;
      } else {
        x = pad + 42;
        y = rand(118, WORLD_H - 96);
      }

      const aimAngle = Math.atan2(this.player.y - y, this.player.x - x) + rand(-0.26, 0.26);
      const difficulty = 1 + Math.min(this.elapsed / 55, 1.45);
      const speed = rand(145, 215) * difficulty;
      const radius = rand(14, 21);

      this.hazards.push({
        x,
        y,
        vx: Math.cos(aimAngle) * speed,
        vy: Math.sin(aimAngle) * speed,
        radius,
        rot: Math.random() * Math.PI * 2,
        rotSpeed: rand(-2.8, 2.8),
        telegraph: 0.78,
        nearMissed: false,
        spikes: 8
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
          life: rand(0.28, 0.72),
          maxLife: 0.72,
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

      if (this.state !== STATE.PAUSED) {
        this.env.update(dt);
      }

      if (this.shakeTime > 0) {
        this.shakeTime = Math.max(0, this.shakeTime - dt);
      }

      if (this.state === STATE.INSPECT) {
        this._updateParticlesAndPopups(dt);
        return;
      }

      if (this.state === STATE.MENU) {
        const t = this.bgTime;
        this.player.x = WORLD_W / 2 + Math.cos(t * 0.65) * 140;
        this.player.y = WORLD_H / 2 + 6 + Math.sin(t * 1.3) * 44;
        this.player.angle = Math.atan2(Math.cos(t * 1.3) * 58, -Math.sin(t * 0.65) * 91);
        this.trail.push({
          x: this.player.x - Math.cos(this.player.angle) * 16,
          y: this.player.y - Math.sin(this.player.angle) * 16,
          r: rand(2, 4.2),
          life: 0.55,
          maxLife: 0.55,
          dash: false
        });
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

      this.elapsed += dt;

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
      let targetSpeed = 295;

      if (!axis.active && this.engine.pointer.active) {
        const dx = this.engine.pointer.worldX - p.x;
        const dy = this.engine.pointer.worldY - p.y;
        const dist = Math.hypot(dx, dy);
        if (dist > 8) {
          dirX = dx / dist;
          dirY = dy / dist;
          targetSpeed = Math.min(330, dist * 7);
        }
      }

      p.dashEnergy = Math.min(1, p.dashEnergy + dt * 0.38);

      if (this.engine.consumeDash() && p.dashEnergy >= 0.45 && p.dashTimer <= 0) {
        p.dashEnergy -= 0.45;
        p.dashTimer = 0.2;
        p.invulnTimer = 0.28;

        const dashDirX = dirX || Math.cos(p.angle);
        const dashDirY = dirY || Math.sin(p.angle);
        const dLen = Math.hypot(dashDirX, dashDirY) || 1;
        p.vx = (dashDirX / dLen) * 660;
        p.vy = (dashDirY / dLen) * 660;

        this.sound.dash();
        this.shakeTime = 0.08;
        this.shakePower = 4;
        this._emitBurst(p.x, p.y, "#bff4f8", 12, 160);
      }

      if (p.dashTimer > 0) {
        p.dashTimer = Math.max(0, p.dashTimer - dt);
      } else {
        const accel = 10.5;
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

      // Keep drone inside the sunken hold walls & deck bounds
      const minX = 96;
      const maxX = WORLD_W - 96;
      const minY = 82;
      const maxY = WORLD_H - 36;
      if (p.x < minX) {
        p.x = minX;
        p.vx = Math.max(0, p.vx);
      } else if (p.x > maxX) {
        p.x = maxX;
        p.vx = Math.min(0, p.vx);
      }
      if (p.y < minY) {
        p.y = minY;
        p.vy = Math.max(0, p.vy);
      } else if (p.y > maxY) {
        p.y = maxY;
        p.vy = Math.min(0, p.vy);
      }

      const speed = Math.hypot(p.vx, p.vy);
      if (speed > 20) {
        p.angle = Math.atan2(p.vy, p.vx);
      }

      // Propeller bubble wake
      if (speed > 18 || Math.random() < 0.35) {
        this.trail.push({
          x: p.x - Math.cos(p.angle) * 16 + rand(-3, 3),
          y: p.y - Math.sin(p.angle) * 16 + rand(-3, 3),
          r: p.dashTimer > 0 ? rand(3.5, 6.5) : rand(1.8, 3.8),
          life: p.dashTimer > 0 ? 0.55 : 0.48,
          maxLife: p.dashTimer > 0 ? 0.55 : 0.48,
          dash: p.dashTimer > 0
        });
      }
    }

    _updateCores(dt) {
      for (let i = this.cores.length - 1; i >= 0; i--) {
        const c = this.cores[i];
        c.pulse += dt * 4.2;
        c.life -= dt;

        const dist = Math.hypot(this.player.x - c.x, this.player.y - c.y);
        if (dist < this.player.radius + c.radius + 7) {
          this.coresCollected += 1;
          this.combo = Math.min(12, this.combo + 1);
          this.comboTimer = 4.2;
          const points = 100 * this.combo;
          this.score += points;
          this.player.dashEnergy = Math.min(1, this.player.dashEnergy + 0.16);

          this.sound.collect(this.combo);
          this._emitBurst(c.x, c.y, "#ffcb6b", 14, 175);
          this._addPopup(c.x, c.y - 14, `+${points}`, "#ffd685");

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
        const interval = Math.max(0.45, 1.42 - this.elapsed * 0.018);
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

        if (h.x < -70 || h.x > WORLD_W + 70 || h.y < -70 || h.y > WORLD_H + 70) {
          this.hazards.splice(i, 1);
          continue;
        }

        const dist = Math.hypot(p.x - h.x, p.y - h.y);
        const hitDist = p.radius + h.radius - 4;

        if (dist < hitDist) {
          if (p.invulnTimer > 0) {
            if (!h.nearMissed) {
              h.nearMissed = true;
              this.score += 50;
              this._emitBurst(h.x, h.y, "#7cecf2", 10, 125);
              this._addPopup(p.x, p.y - 22, "SURGE +50", "#8cf2f7");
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
          this._addPopup(p.x, p.y - 22, "GRAZE +35", "#e7be6d");
          this.sound.nearMiss();
        }
      }
    }

    _updateParticlesAndPopups(dt) {
      for (let i = this.trail.length - 1; i >= 0; i--) {
        const t = this.trail[i];
        t.y -= 26 * dt; // Propeller bubbles float gently upward
        t.life -= dt;
        if (t.life <= 0) this.trail.splice(i, 1);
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
        pop.y -= 36 * dt;
        pop.life -= dt;
        if (pop.life <= 0) this.popups.splice(i, 1);
      }
    }

    renderBackground(ctx, vp) {
      this.env.renderBackdrop(ctx, vp);
    }

    renderWorld(ctx) {
      ctx.save();

      if (this.shakeTime > 0) {
        const mag = this.shakePower * (this.shakeTime / 0.45);
        ctx.translate(rand(-mag, mag), rand(-mag, mag));
      }

      // 1. Sunken galleon interior, wooden decks, rusty pipes, steam machinery & underwater atmosphere
      this.env.renderInterior(ctx);

      // 2. Gameplay entities (hidden during pure Inspect Hold mode)
      if (this.state !== STATE.INSPECT) {
        this._drawTrail(ctx);
        this._drawCores(ctx);
        this._drawHazards(ctx);
        if (this.state !== STATE.GAMEOVER) {
          this._drawPlayer(ctx);
        }
        this._drawParticles(ctx);
        this._drawPopups(ctx);
      }

      // 3. Subtle underwater depth vignette & brass frame edge
      this.env.renderForeground(ctx);

      ctx.restore();
    }

    _drawTrail(ctx) {
      for (const t of this.trail) {
        const ratio = t.life / t.maxLife;
        ctx.strokeStyle = t.dash
          ? `rgba(196, 250, 255, ${(ratio * 0.72).toFixed(3)})`
          : `rgba(164, 232, 240, ${(ratio * 0.45).toFixed(3)})`;
        ctx.fillStyle = t.dash
          ? `rgba(124, 236, 244, ${(ratio * 0.28).toFixed(3)})`
          : `rgba(98, 206, 222, ${(ratio * 0.14).toFixed(3)})`;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(t.x, t.y, t.r, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }

    _drawCores(ctx) {
      for (const c of this.cores) {
        const pulse = Math.sin(c.pulse) * 2.2;
        // Warm glowing amber lantern aura contrasting cool underwater teal
        const glow = ctx.createRadialGradient(c.x, c.y, 2, c.x, c.y, c.radius * 3 + pulse);
        glow.addColorStop(0, "rgba(255, 214, 118, 0.75)");
        glow.addColorStop(0.5, "rgba(226, 146, 44, 0.22)");
        glow.addColorStop(1, "rgba(226, 146, 44, 0)");
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(c.x, c.y, c.radius * 3 + pulse, 0, Math.PI * 2);
        ctx.fill();

        // Brass pressurized lantern-core capsule
        ctx.save();
        ctx.translate(c.x, c.y);
        ctx.rotate(this.bgTime * 1.4 + c.pulse * 0.15);

        ctx.fillStyle = "#ffcb66";
        ctx.strokeStyle = "#fff1c7";
        ctx.lineWidth = 2;
        const r = c.radius + pulse * 0.3;
        ctx.beginPath();
        ctx.arc(0, 0, r * 0.85, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        // Cross brass retaining cage
        ctx.strokeStyle = "#8a5e28";
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.arc(0, 0, r * 1.05, 0, Math.PI * 2);
        ctx.moveTo(-r * 1.05, 0);
        ctx.lineTo(r * 1.05, 0);
        ctx.moveTo(0, -r * 1.05);
        ctx.lineTo(0, r * 1.05);
        ctx.stroke();
        ctx.restore();
      }
    }

    _drawHazards(ctx) {
      for (const h of this.hazards) {
        ctx.save();
        ctx.translate(h.x, h.y);

        if (h.telegraph > 0) {
          const ratio = h.telegraph / 0.78;
          ctx.strokeStyle = `rgba(224, 106, 76, ${(0.3 + (1 - ratio) * 0.65).toFixed(3)})`;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(0, 0, h.radius + ratio * 24, 0, Math.PI * 2);
          ctx.stroke();

          ctx.fillStyle = "rgba(224, 106, 76, 0.25)";
          ctx.beginPath();
          ctx.arc(0, 0, h.radius * 0.45, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
          continue;
        }

        // Subtle danger halo
        const glow = ctx.createRadialGradient(0, 0, 2, 0, 0, h.radius * 1.8);
        glow.addColorStop(0, "rgba(214, 78, 52, 0.4)");
        glow.addColorStop(1, "rgba(214, 78, 52, 0)");
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(0, 0, h.radius * 1.8, 0, Math.PI * 2);
        ctx.fill();

        // Rusted iron spiked sea mine
        ctx.rotate(h.rot);
        ctx.strokeStyle = "#4d382c";
        ctx.lineWidth = 3.2;
        for (let s = 0; s < h.spikes; s++) {
          const a = (s / h.spikes) * Math.PI * 2;
          ctx.beginPath();
          ctx.moveTo(Math.cos(a) * (h.radius * 0.65), Math.sin(a) * (h.radius * 0.65));
          ctx.lineTo(Math.cos(a) * (h.radius * 1.24), Math.sin(a) * (h.radius * 1.24));
          ctx.stroke();
        }

        const mineGrad = ctx.createRadialGradient(-4, -4, 2, 0, 0, h.radius);
        mineGrad.addColorStop(0, "#755240");
        mineGrad.addColorStop(0.55, "#422c24");
        mineGrad.addColorStop(1, "#1e1614");
        ctx.fillStyle = mineGrad;
        ctx.strokeStyle = "#9c4b32";
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(0, 0, h.radius * 0.88, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        // Blinking red rivet eye
        const blink = 0.55 + 0.45 * Math.sin(this.bgTime * 7 + h.rot);
        ctx.fillStyle = `rgba(255, 110, 74, ${blink.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(0, 0, 3.8, 0, Math.PI * 2);
        ctx.fill();

        ctx.restore();
      }
    }

    _drawPlayer(ctx) {
      const p = this.player;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.angle);

      // Directional headlamp beam illuminating nearby murky water
      ctx.save();
      ctx.globalCompositeOperation = "screen";
      const beam = ctx.createLinearGradient(12, 0, 148, 0);
      beam.addColorStop(0, p.invulnTimer > 0 ? "rgba(182, 255, 252, 0.42)" : "rgba(150, 236, 240, 0.24)");
      beam.addColorStop(1, "rgba(120, 224, 232, 0)");
      ctx.fillStyle = beam;
      ctx.beginPath();
      ctx.moveTo(12, -5);
      ctx.lineTo(148, -42);
      ctx.lineTo(148, 42);
      ctx.lineTo(12, 5);
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      // Rear brass propeller fins
      ctx.fillStyle = "#8a6634";
      ctx.strokeStyle = "#261b10";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(-10, -13);
      ctx.lineTo(-18, -16);
      ctx.lineTo(-16, -4);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-10, 13);
      ctx.lineTo(-18, 16);
      ctx.lineTo(-16, 4);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Vintage riveted brass diving hull
      const hullGrad = ctx.createLinearGradient(0, -14, 0, 14);
      hullGrad.addColorStop(0, p.invulnTimer > 0 ? "#f2fffd" : "#e3ba6d");
      hullGrad.addColorStop(0.5, "#a67936");
      hullGrad.addColorStop(1, "#4d361b");
      ctx.fillStyle = hullGrad;
      ctx.strokeStyle = "#24190c";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(0, 0, 18, 12.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Glowing aqua glass bathysphere viewport dome
      const dome = ctx.createRadialGradient(8, -2, 1, 7, 0, 8);
      dome.addColorStop(0, "#ffffff");
      dome.addColorStop(0.5, "#74e8f0");
      dome.addColorStop(1, "#186274");
      ctx.fillStyle = dome;
      ctx.beginPath();
      ctx.arc(8, 0, 6.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#3a2914";
      ctx.lineWidth = 1.6;
      ctx.stroke();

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
    window.game = new GalleonAutoclaveGame();
  });
})();
