(function () {
  "use strict";

  /**
   * Core 2D HTML5 Canvas engine:
   * - HiDPI / devicePixelRatio-aware responsive canvas sizing via ResizeObserver
   * - Consistent logical world coordinate mapping centered inside any viewport
   * - Fixed-timestep update loop via requestAnimationFrame with delta clamping
   * - Unified keyboard, mouse, and touch input mapped to world coordinates
   * - Live FPS & viewport telemetry for the optional debug overlay
   */
  class GameEngine {
    constructor({
      canvas,
      container,
      worldWidth = 960,
      worldHeight = 540,
      fixedDt = 1 / 60,
      maxDt = 0.05,
      onUpdate,
      onRender,
      onRenderBackground,
      onResize,
      onKeyDown
    }) {
      this.canvas = canvas;
      this.ctx = canvas.getContext("2d", { alpha: false });
      this.container = container || canvas.parentElement;

      this.worldWidth = worldWidth;
      this.worldHeight = worldHeight;
      this.fixedDt = fixedDt;
      this.maxDt = maxDt;

      this.onUpdate = onUpdate || (() => {});
      this.onRender = onRender || (() => {});
      this.onRenderBackground = onRenderBackground || null;
      this.onResize = onResize || null;
      this.onKeyDown = onKeyDown || null;

      // Responsive viewport state (updated whenever container or DPR changes)
      this.viewport = {
        cssWidth: window.innerWidth,
        cssHeight: window.innerHeight,
        pixelWidth: window.innerWidth,
        pixelHeight: window.innerHeight,
        dpr: 1,
        scale: 1,
        offsetX: 0,
        offsetY: 0,
        visibleLeft: 0,
        visibleRight: worldWidth,
        visibleTop: 0,
        visibleBottom: worldHeight
      };

      // Rendering loop state
      this.rafId = null;
      this.running = false;
      this.lastTimestamp = 0;
      this.accumulator = 0;
      this.showDebug = false;

      // Rolling FPS tracker
      this.fps = 60;
      this.frameTimeMs = 16.7;
      this._fpsFrames = 0;
      this._fpsElapsed = 0;

      // Input state
      this.keys = new Set();
      this.pointer = {
        active: false,
        id: null,
        screenX: 0,
        screenY: 0,
        worldX: worldWidth / 2,
        worldY: worldHeight / 2,
        lastTapTime: 0
      };
      this.dashQueued = false;

      // Bound listeners so destroy() cleans up cleanly
      this._boundLoop = (ts) => this._loop(ts);
      this._boundResize = () => this.resize();
      this._boundKeyDown = (e) => this._handleKeyDown(e);
      this._boundKeyUp = (e) => this._handleKeyUp(e);
      this._boundBlur = () => this._clearInputs();
      this._boundVisibility = () => this._handleVisibilityChange();
      this._boundPointerDown = (e) => this._handlePointerDown(e);
      this._boundPointerMove = (e) => this._handlePointerMove(e);
      this._boundPointerUp = (e) => this._handlePointerUp(e);

      this._resizeObserver = null;
      this._bindEvents();
      this.resize();
    }

    _bindEvents() {
      window.addEventListener("resize", this._boundResize);
      window.addEventListener("orientationchange", this._boundResize);
      window.addEventListener("keydown", this._boundKeyDown, { passive: false });
      window.addEventListener("keyup", this._boundKeyUp);
      window.addEventListener("blur", this._boundBlur);
      document.addEventListener("visibilitychange", this._boundVisibility);

      this.canvas.addEventListener("pointerdown", this._boundPointerDown);
      window.addEventListener("pointermove", this._boundPointerMove);
      window.addEventListener("pointerup", this._boundPointerUp);
      window.addEventListener("pointercancel", this._boundPointerUp);

      if (typeof ResizeObserver !== "undefined" && this.container) {
        this._resizeObserver = new ResizeObserver(() => this.resize());
        this._resizeObserver.observe(this.container);
      }
    }

    destroy() {
      this.stop();
      window.removeEventListener("resize", this._boundResize);
      window.removeEventListener("orientationchange", this._boundResize);
      window.removeEventListener("keydown", this._boundKeyDown);
      window.removeEventListener("keyup", this._boundKeyUp);
      window.removeEventListener("blur", this._boundBlur);
      document.removeEventListener("visibilitychange", this._boundVisibility);

      this.canvas.removeEventListener("pointerdown", this._boundPointerDown);
      window.removeEventListener("pointermove", this._boundPointerMove);
      window.removeEventListener("pointerup", this._boundPointerUp);
      window.removeEventListener("pointercancel", this._boundPointerUp);

      if (this._resizeObserver) {
        this._resizeObserver.disconnect();
        this._resizeObserver = null;
      }
    }

    resize() {
      const rect = this.container
        ? this.container.getBoundingClientRect()
        : { width: window.innerWidth, height: window.innerHeight };

      const cssWidth = Math.max(1, Math.round(rect.width));
      const cssHeight = Math.max(1, Math.round(rect.height));
      const dpr = Math.min(window.devicePixelRatio || 1, 2);

      const pixelWidth = Math.round(cssWidth * dpr);
      const pixelHeight = Math.round(cssHeight * dpr);

      if (this.canvas.width !== pixelWidth || this.canvas.height !== pixelHeight) {
        this.canvas.width = pixelWidth;
        this.canvas.height = pixelHeight;
      }

      // Uniform "contain" scale so the entire logical playfield is always visible
      const scale = Math.min(cssWidth / this.worldWidth, cssHeight / this.worldHeight);
      const offsetX = (cssWidth - this.worldWidth * scale) / 2;
      const offsetY = (cssHeight - this.worldHeight * scale) / 2;

      this.viewport = {
        cssWidth,
        cssHeight,
        pixelWidth,
        pixelHeight,
        dpr,
        scale,
        offsetX,
        offsetY,
        visibleLeft: -offsetX / scale,
        visibleRight: (cssWidth - offsetX) / scale,
        visibleTop: -offsetY / scale,
        visibleBottom: (cssHeight - offsetY) / scale
      };

      if (this.onResize) {
        this.onResize(this.viewport);
      }
    }

    screenToWorld(clientX, clientY) {
      const rect = this.canvas.getBoundingClientRect();
      const x = clientX - rect.left;
      const y = clientY - rect.top;
      return {
        x: (x - this.viewport.offsetX) / this.viewport.scale,
        y: (y - this.viewport.offsetY) / this.viewport.scale
      };
    }

    _handleKeyDown(e) {
      const code = e.code;
      if (
        code === "ArrowUp" ||
        code === "ArrowDown" ||
        code === "ArrowLeft" ||
        code === "ArrowRight" ||
        code === "Space"
      ) {
        e.preventDefault();
      }

      if (code === "Space" || code === "ShiftLeft" || code === "ShiftRight") {
        if (!e.repeat) {
          this.dashQueued = true;
        }
      }

      this.keys.add(code);

      if (!e.repeat && this.onKeyDown) {
        this.onKeyDown(code, e);
      }
    }

    _handleKeyUp(e) {
      this.keys.delete(e.code);
    }

    _clearInputs() {
      this.keys.clear();
      this.pointer.active = false;
      this.pointer.id = null;
    }

    _handleVisibilityChange() {
      if (document.hidden) {
        this._clearInputs();
        this.lastTimestamp = 0;
        this.accumulator = 0;
      }
    }

    _handlePointerDown(e) {
      if (this.pointer.active && this.pointer.id !== e.pointerId) return;

      const world = this.screenToWorld(e.clientX, e.clientY);
      this.pointer.active = true;
      this.pointer.id = e.pointerId;
      this.pointer.screenX = e.clientX;
      this.pointer.screenY = e.clientY;
      this.pointer.worldX = world.x;
      this.pointer.worldY = world.y;

      // Double-tap / right-click triggers dash on touch or mouse
      const now = performance.now();
      if (e.button === 2 || now - this.pointer.lastTapTime < 260) {
        this.dashQueued = true;
      }
      this.pointer.lastTapTime = now;
    }

    _handlePointerMove(e) {
      if (!this.pointer.active || this.pointer.id !== e.pointerId) return;
      const world = this.screenToWorld(e.clientX, e.clientY);
      this.pointer.screenX = e.clientX;
      this.pointer.screenY = e.clientY;
      this.pointer.worldX = world.x;
      this.pointer.worldY = world.y;
    }

    _handlePointerUp(e) {
      if (this.pointer.id === e.pointerId) {
        this.pointer.active = false;
        this.pointer.id = null;
      }
    }

    getMoveAxis() {
      let x = 0;
      let y = 0;
      if (this.keys.has("ArrowLeft") || this.keys.has("KeyA")) x -= 1;
      if (this.keys.has("ArrowRight") || this.keys.has("KeyD")) x += 1;
      if (this.keys.has("ArrowUp") || this.keys.has("KeyW")) y -= 1;
      if (this.keys.has("ArrowDown") || this.keys.has("KeyS")) y += 1;

      const len = Math.hypot(x, y);
      if (len > 1) {
        x /= len;
        y /= len;
      }
      return { x, y, active: len > 0 };
    }

    consumeDash() {
      if (this.dashQueued) {
        this.dashQueued = false;
        return true;
      }
      return false;
    }

    start() {
      if (this.running) return;
      this.running = true;
      this.lastTimestamp = 0;
      this.accumulator = 0;
      this.rafId = requestAnimationFrame(this._boundLoop);
    }

    stop() {
      this.running = false;
      if (this.rafId !== null) {
        cancelAnimationFrame(this.rafId);
        this.rafId = null;
      }
    }

    toggleDebug() {
      this.showDebug = !this.showDebug;
      return this.showDebug;
    }

    _loop(timestamp) {
      if (!this.running) return;

      if (this.lastTimestamp === 0) {
        this.lastTimestamp = timestamp;
      }

      const rawDt = (timestamp - this.lastTimestamp) / 1000;
      this.lastTimestamp = timestamp;

      // Clamp delta so tab switches or debugger pauses never break physics
      const clampedDt = Math.min(Math.max(rawDt, 0), this.maxDt);
      this.frameTimeMs = rawDt * 1000;

      // Update rolling FPS readout roughly 4 times per second
      this._fpsFrames += 1;
      this._fpsElapsed += rawDt;
      if (this._fpsElapsed >= 0.25) {
        this.fps = Math.round(this._fpsFrames / this._fpsElapsed);
        this._fpsFrames = 0;
        this._fpsElapsed = 0;
      }

      // Fixed-timestep simulation accumulator
      this.accumulator += clampedDt;
      let steps = 0;
      const maxSteps = 5;
      while (this.accumulator >= this.fixedDt && steps < maxSteps) {
        this.onUpdate(this.fixedDt);
        this.accumulator -= this.fixedDt;
        steps += 1;
      }

      const alpha = this.accumulator / this.fixedDt;
      this._renderFrame(alpha);

      this.rafId = requestAnimationFrame(this._boundLoop);
    }

    _renderFrame(alpha) {
      const ctx = this.ctx;
      const vp = this.viewport;

      // 1. Draw full-bleed background in CSS pixel space (handles ultrawide/mobile cleanly)
      ctx.setTransform(vp.dpr, 0, 0, vp.dpr, 0, 0);
      if (this.onRenderBackground) {
        this.onRenderBackground(ctx, vp);
      } else {
        ctx.fillStyle = "#070b14";
        ctx.fillRect(0, 0, vp.cssWidth, vp.cssHeight);
      }

      // 2. Transform into logical world coordinates centered inside the viewport
      ctx.save();
      ctx.translate(vp.offsetX, vp.offsetY);
      ctx.scale(vp.scale, vp.scale);
      this.onRender(ctx, vp, alpha);
      ctx.restore();

      // 3. Optional debug telemetry overlay in screen space
      if (this.showDebug) {
        this._renderDebug(ctx, vp);
      }
    }

    _renderDebug(ctx, vp) {
      const lines = [
        `FPS: ${this.fps} (${this.frameTimeMs.toFixed(1)} ms)`,
        `Window: ${vp.cssWidth} x ${vp.cssHeight} @ ${vp.dpr.toFixed(2)}x DPR`,
        `Canvas: ${vp.pixelWidth} x ${vp.pixelHeight} px`,
        `World: ${this.worldWidth} x ${this.worldHeight} (scale ${vp.scale.toFixed(2)})`
      ];

      ctx.save();
      ctx.font = '12px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      const pad = 10;
      const lineH = 16;
      const boxW = 300;
      const boxH = lines.length * lineH + pad * 2 - 4;
      const x = 14;
      const y = vp.cssHeight - boxH - 14;

      ctx.fillStyle = "rgba(4, 8, 18, 0.82)";
      ctx.strokeStyle = "rgba(56, 226, 212, 0.45)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(x, y, boxW, boxH, 8);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = "#9df6ef";
      ctx.textBaseline = "top";
      lines.forEach((line, idx) => {
        ctx.fillText(line, x + pad, y + pad + idx * lineH);
      });
      ctx.restore();
    }
  }

  window.GameEngine = GameEngine;
})();
