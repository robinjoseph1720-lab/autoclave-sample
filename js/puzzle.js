(function () {
  "use strict";

  const WORLD_W = 960;
  const WORLD_H = 540;

  const TARGET_PSI_MIN = 65;
  const TARGET_PSI_MAX = 75;
  const DANGER_PSI = 80;
  const BASE_PSI = 15;
  const TARGET_BALLAST = 2; // 2 * 60kg = 120kg exact counterbalance
  const CYCLE_DURATION = 5.4; // HEAT (0-30%) -> HOLD (30-72%) -> VENT (72-100%)
  const TIME_LIMIT = 180; // 3:00 before hold floods
  const MAX_INTEGRITY = 3; // 3 boiler rupture strikes -> DEFEAT
  const OVERPRESSURE_STRIKE_SEC = 5.5;
  const RESTART_DURATION = 0.28;

  const STATE = {
    MENU: "menu",
    TUTORIAL: "tutorial",
    PLAYING: "playing",
    VICTORY: "victory",
    DEFEAT: "defeat",
    RESTART: "restart"
  };

  const TUTORIAL_STEPS = [
    {
      title: "1. Fit the Brass Gear",
      body: "Click or drag the loose brass gear on the lower-left deck onto the center gear shaft. Once all three gears mesh, the autoclave door unlocks."
    },
    {
      title: "2. Load All 3 Sealed Trays",
      body: "Open the autoclave door (Space, Enter, Q/E, or click), move all 3 sealed specimen trays inside, then close and clamp the door shut."
    },
    {
      title: "3. Balance Cannon Ballast",
      body: "Load 2 of the 3 iron cannonballs (60 kg each) from the right shot rack into the hanging sling to level the balance beam at exactly 120 kg."
    },
    {
      title: "4. Align Coupled Rings, Valves & Cycle",
      body: "An interlocking brass pinion couples both steam rings so turning one counter-rotates its neighbor (click the pinion to disengage). Align both notches to the top pipe, hold 65–75 PSI, and press CYCLE!"
    }
  ];

  function clamp(v, min, max) {
    return Math.max(min, Math.min(max, v));
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function distToCircle(px, py, cx, cy, r) {
    return Math.hypot(px - cx, py - cy) <= r;
  }

  function pointInRect(px, py, x, y, w, h) {
    return px >= x && px <= x + w && py >= y && py <= y + h;
  }

  function distToSegment(px, py, x1, y1, x2, y2) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const lenSq = dx * dx + dy * dy;
    const t = lenSq > 0 ? clamp(((px - x1) * dx + (py - y1) * dy) / lenSq, 0, 1) : 0;
    const projX = x1 + t * dx;
    const projY = y1 + t * dy;
    return { dist: Math.hypot(px - projX, py - projY), x: projX, y: projY };
  }

  function resolveCircleVsCircle(cx, cy, cr, ox, oy, or) {
    const dx = cx - ox;
    const dy = cy - oy;
    const dist = Math.hypot(dx, dy);
    const minDist = cr + or;
    if (dist < minDist) {
      const nx = dist > 0.001 ? dx / dist : 0;
      const ny = dist > 0.001 ? dy / dist : -1;
      return { x: ox + nx * minDist, y: oy + ny * minDist, hit: true, hx: ox + nx * or, hy: oy + ny * or };
    }
    return { x: cx, y: cy, hit: false };
  }

  function resolveCircleVsRect(cx, cy, cr, rx, ry, rw, rh) {
    const closestX = clamp(cx, rx, rx + rw);
    const closestY = clamp(cy, ry, ry + rh);
    const dx = cx - closestX;
    const dy = cy - closestY;
    const distSq = dx * dx + dy * dy;
    if (distSq < cr * cr) {
      const dist = Math.sqrt(distSq);
      if (dist > 0.001) {
        const push = cr - dist;
        return { x: cx + (dx / dist) * push, y: cy + (dy / dist) * push, hit: true, hx: closestX, hy: closestY };
      }
      // Inside rect center fallback: push out along nearest edge
      const left = cx - rx;
      const right = rx + rw - cx;
      const top = cy - ry;
      const bottom = ry + rh - cy;
      const m = Math.min(left, right, top, bottom);
      if (m === left) return { x: rx - cr, y: cy, hit: true, hx: rx, hy: cy };
      if (m === right) return { x: rx + rw + cr, y: cy, hit: true, hx: rx + rw, hy: cy };
      if (m === top) return { x: cx, y: ry - cr, hit: true, hx: cx, hy: ry };
      return { x: cx, y: ry + rh + cr, hit: true, hx: cx, hy: ry + rh };
    }
    return { x: cx, y: cy, hit: false };
  }

  const DECK_BOUNDS = { x: 96, y: 74, w: 768, h: 432 };

  class AutoclavePuzzleRoom {
    constructor() {
      this.canvas = document.getElementById("game-canvas");
      this.shell = document.getElementById("game-shell");
      this.sound = new window.SoundFX();
      this.env = new window.GalleonEnvironment(WORLD_W, WORLD_H, { puzzleRoom: true });

      this.ui = {
        chipGears: document.getElementById("chip-gears"),
        chipRig: document.getElementById("chip-rig"),
        chipBallast: document.getElementById("chip-ballast"),
        chipPressure: document.getElementById("chip-pressure"),
        chipRings: document.getElementById("chip-rings"),
        chipTrays: document.getElementById("chip-trays"),
        chipCycle: document.getElementById("chip-cycle"),
        timerWrap: document.getElementById("hud-timer-wrap"),
        timer: document.getElementById("hud-timer"),
        integrityWrap: document.getElementById("hud-integrity-wrap"),
        integrity: document.getElementById("hud-integrity"),
        controlsBar: document.getElementById("controls-bar"),
        btnMenu: document.getElementById("btn-menu"),
        btnHelp: document.getElementById("btn-help"),
        btnReset: document.getElementById("btn-reset"),
        btnMute: document.getElementById("btn-mute"),
        btnDebug: document.getElementById("btn-debug"),
        btnStart: document.getElementById("btn-start"),
        btnTutorial: document.getElementById("btn-tutorial"),
        tutStepLabel: document.getElementById("tut-step-label"),
        tutTitle: document.getElementById("tut-title"),
        tutBody: document.getElementById("tut-body"),
        tutDots: document.getElementById("tut-dots"),
        btnTutPrev: document.getElementById("btn-tut-prev"),
        btnTutNext: document.getElementById("btn-tut-next"),
        btnTutSkip: document.getElementById("btn-tut-skip"),
        btnPlayAgain: document.getElementById("btn-play-again"),
        btnAdmire: document.getElementById("btn-admire"),
        btnWinMenu: document.getElementById("btn-win-menu"),
        btnDefRestart: document.getElementById("btn-def-restart"),
        btnDefTut: document.getElementById("btn-def-tut"),
        btnDefMenu: document.getElementById("btn-def-menu"),
        overlayMenu: document.getElementById("overlay-menu"),
        overlayTutorial: document.getElementById("overlay-tutorial"),
        overlayVictory: document.getElementById("overlay-victory"),
        overlayDefeat: document.getElementById("overlay-defeat"),
        overlayRestart: document.getElementById("overlay-restart"),
        winTime: document.getElementById("win-time"),
        winMoves: document.getElementById("win-moves"),
        winHull: document.getElementById("win-hull"),
        winRank: document.getElementById("win-rank"),
        defeatReason: document.getElementById("defeat-reason"),
        defGears: document.getElementById("def-gears"),
        defBallast: document.getElementById("def-ballast"),
        defTrays: document.getElementById("def-trays"),
        defTime: document.getElementById("def-time")
      };

      this.state = STATE.MENU;
      this.roomMode = "main"; // "main" | "tutorial"
      this.tutorialStep = 0;
      this.tutorialReturnState = STATE.MENU;
      this.restartTimer = 0;
      this.admiringVictory = false;
      this.defeatReason = "";

      this.showBounds = false; // toggled with B key or shown automatically with F3 debug mode
      this.activeCollisions = new Set(); // IDs of colliders currently contacting a dragged sprite
      this.lastBumpTime = 0;

      this.hover = null; // { id, label, x, y }
      // 3b. Concentric Rotatable Brass Steam-Channel Rings coupled by an interlocking pinion gear
      // Starts at (2, 2) -> mathematically solvable in 2 coupled counter-rotating turns -> (0, 0)!
      this.rings = [
        { id: "outerRing", label: "Outer Steam Ring", radius: 79, state: 2, angle: Math.PI, targetAngle: Math.PI, hitMin: 73, hitMax: 89 },
        { id: "innerRing", label: "Inner Steam Ring", radius: 66, state: 2, angle: Math.PI, targetAngle: Math.PI, hitMin: 60, hitMax: 73 }
      ];
      this.ringsCoupled = true;
      this.pinionAngle = 0;
      this.pinionTargetAngle = 0;

      // 5b. Overhead Nautical Rigging, Pulleys & Tension Winch (controls mechanical alignment key)
      // -1 = SLACK, 0 = TAUT (aligned!), +1 = STRAIN (over-taut)
      this.rigTension = -1;
      this.rigSag = 32;
      this.rigKeySkew = -0.28;
      this.rigSheaveAngle = 0;
      this.rigSheaveTargetAngle = 0;
      this.rigWinchPos = { x: 144, y: 148 };

      this.selectedId = "looseGear";
      this.inputMode = "keyboard"; // "keyboard" | "mouse"
      this.drag = null; // { id, startX, startY, x, y, moved, pointerId }
      this.cursorWorld = { x: WORLD_W / 2, y: WORLD_H / 2 };
      this.time = 0;
      this.shakeTime = 0;
      this.shakePower = 0;
      this.toast = null; // { text, color, life, maxLife }
      this.steamBursts = [];
      this.sparkles = [];

      this._initState();

      this.engine = new window.GameEngine({
        canvas: this.canvas,
        container: this.shell,
        worldWidth: WORLD_W,
        worldHeight: WORLD_H,
        onUpdate: (dt) => this.update(dt),
        onRenderBackground: (ctx, vp) => this.env.renderBackdrop(ctx, vp),
        onRender: (ctx) => this.render(ctx),
        onKeyDown: (code, e) => this._handleKeyDown(code, e)
      });

      this._bindUI();
      this._bindPointer();
      this._setState(STATE.MENU);
      this._syncHUD();
      this.engine.start();
    }

    _initState(mode = this.roomMode) {
      this.roomMode = mode === "tutorial" ? "tutorial" : "main";
      const isTut = this.roomMode === "tutorial";

      this.elapsed = 0;
      this.timeLeft = isTut ? 999 : TIME_LIMIT;
      this.integrity = MAX_INTEGRITY;
      this.overpressureTimer = 0;
      this.moves = 0;
      this.admiringVictory = false;
      this.defeatReason = "";

      // 1. Steam Valves (Tutorial uses 2 simplified basic valves; Main uses 3 full valves)
      this.valves = isTut
        ? [
            { id: "valveA", label: "Intake Valve", x: 368, y: 184, r: 28, state: 0, values: [0, 25, 40], angle: 0, targetAngle: 0, color: "#b64234" },
            { id: "valveB", label: "Steam Valve", x: 544, y: 184, r: 28, state: 0, values: [0, 15, 30], angle: 0, targetAngle: 0, color: "#b66828" }
          ]
        : [
            { id: "valveA", label: "Valve A (Intake)", x: 232, y: 184, r: 26, state: 0, values: [0, 20, 40], angle: 0, targetAngle: 0, color: "#b64234" },
            { id: "valveB", label: "Valve B (Boiler)", x: 392, y: 184, r: 26, state: 1, values: [0, 15, 35], angle: Math.PI * 0.66, targetAngle: Math.PI * 0.66, color: "#b66828" },
            { id: "valveC", label: "Valve C (Relief)", x: 552, y: 184, r: 26, state: 0, values: [0, -15, -30], angle: 0, targetAngle: 0, color: "#347284" }
          ];
      this.currentPsi = this._computeTargetPsi();
      this.displayPsi = this.currentPsi;
      this.psiRate = 0; // live PSI/sec change rate for trend indicator
      this.cyclePhase = "IDLE"; // "IDLE" | "HEAT" | "HOLD" | "VENT"

      // 2. Brass Gear Train + Loose Pinion (pre-installed & hidden in basic Tutorial Room)
      this.gearInstalled = isTut;
      this.gearAnimating = false;
      this.gearAnimT = 0;
      this.gearAngle = 0;
      this.gearBoostVel = 0;
      this.gearMom = {
        driveAngle: 0,
        midAngle: 0,
        outAngle: 0,
        driveVel: 0,
        midVel: 0,
        outVel: 0,
        pinionVel: 0,
        pinionSpin: 0,
        pulsePhase: 0,
        ringKick: 0
      };
      this.looseGearAngle = 0;
      this.looseGearTargetAngle = 0;
      this.looseGearPos = { x: 142, y: 466 };
      this.gearShaftPos = { x: 212, y: 326 };

      // 3. Autoclave Door & Sterilization Cycle
      this.doorClosed = true;
      this.doorOpenAmt = 0; // 0 = closed, 1 = fully swung open
      this.doorWheelAngle = 0;
      this.doorWheelTargetAngle = 0;
      this.cycling = false;
      this.cycleProgress = 0;
      this.sterilized = false;
      this.cycleBtnPulse = 0;

      // 3b. Concentric Rotatable Brass Steam-Channel Rings (pre-aligned in basic Tutorial Room)
      this.rings = isTut
        ? [
            { id: "outerRing", label: "Outer Steam Ring", radius: 79, state: 0, angle: 0, targetAngle: 0, hitMin: 73, hitMax: 89 },
            { id: "innerRing", label: "Inner Steam Ring", radius: 66, state: 0, angle: 0, targetAngle: 0, hitMin: 60, hitMax: 73 }
          ]
        : [
            { id: "outerRing", label: "Outer Steam Ring", radius: 79, state: 2, angle: Math.PI, targetAngle: Math.PI, hitMin: 73, hitMax: 89 },
            { id: "innerRing", label: "Inner Steam Ring", radius: 66, state: 2, angle: Math.PI, targetAngle: Math.PI, hitMin: 60, hitMax: 73 }
          ];
      this.ringsCoupled = true;
      this.pinionAngle = 0;
      this.pinionTargetAngle = 0;

      // 5b. Overhead Nautical Rigging, Pulleys & Tension Winch (pre-taut & hidden in basic Tutorial Room)
      this.rigTension = isTut ? 0 : -1;
      this.rigSag = isTut ? 2 : 32;
      this.rigKeySkew = isTut ? 0 : -0.28;
      this.rigSheaveAngle = 0;
      this.rigSheaveTargetAngle = 0;
      this.rigWinchPos = { x: 144, y: 148 };

      this.selectedId = isTut ? "door" : "looseGear";
      this.drag = null;

      // 4. Sealed Trays (Tutorial has 1 single tray; Main has 3 specimen trays)
      this.trays = isTut
        ? [
            { id: 0, name: "Training Vial", rackX: 456, rackY: 472, slotX: 456, slotY: 360, loaded: false, sterile: false, sterilizeProgress: 0, sterilizeRate: 0.34, animX: 456, animY: 472, sealColor: "#3cb8a6" }
          ]
        : [
            { id: 0, name: "Coral Specimen", rackX: 304, rackY: 472, slotX: 410, slotY: 360, loaded: false, sterile: false, sterilizeProgress: 0, sterilizeRate: 0.26, animX: 304, animY: 472, sealColor: "#c8463e" },
            { id: 1, name: "Clockwork Core", rackX: 402, rackY: 472, slotX: 456, slotY: 360, loaded: false, sterile: false, sterilizeProgress: 0, sterilizeRate: 0.21, animX: 402, animY: 472, sealColor: "#d69a38" },
            { id: 2, name: "Deep-Sea Vial", rackX: 500, rackY: 472, slotX: 502, slotY: 360, loaded: false, sterile: false, sterilizeProgress: 0, sterilizeRate: 0.17, animX: 500, animY: 472, sealColor: "#3cb8a6" }
          ];

      // 5. Cannon Ballast (pre-balanced & hidden in basic Tutorial Room)
      this.cannonBalls = isTut
        ? []
        : [
            { id: 0, rackX: 682, rackY: 476, slingOffsetX: -24, loaded: false, x: 682, y: 476 },
            { id: 1, rackX: 744, rackY: 476, slingOffsetX: 0, loaded: false, x: 744, y: 476 },
            { id: 2, rackX: 806, rackY: 476, slingOffsetX: 24, loaded: false, x: 806, y: 476 }
          ];
      this.cannonShift = isTut ? 0 : -1;
      this.cannonShiftX = isTut ? 0 : -26;
      this.deckTilt = isTut ? 0 : -0.04;
      this.cannonDrop = 0;
      this.scaleTilt = isTut ? 0 : -0.35;

      this.steamBursts = [];
      this.sparkles = [];
      this.toast = null;
    }

    _getSteamFlow() {
      const a = this.valves[0];
      const b = this.valves[1];
      const c = this.valves[2];
      return {
        intakePsi: a ? a.values[a.state] : 0,
        boilerPsi: b ? b.values[b.state] : 0,
        reliefPsi: c ? c.values[c.state] : 0,
        intakeLevel: a ? a.state : 0,
        boilerLevel: b ? b.state : 0,
        reliefLevel: c ? c.state : 0,
        totalPsi: this._computeTargetPsi()
      };
    }

    _computeTargetPsi() {
      let total = BASE_PSI;
      for (const v of this.valves) {
        total += v.values[v.state];
      }
      return clamp(total, 0, 100);
    }

    _isPressureValid() {
      const psi = this.currentPsi;
      return psi >= TARGET_PSI_MIN && psi <= TARGET_PSI_MAX;
    }

    _getCyclePhase() {
      if (!this.cycling) return "IDLE";
      if (this.cycleProgress < 0.3) return "HEAT";
      if (this.cycleProgress < 0.72) return "HOLD";
      return "VENT";
    }

    _updateGearMomentum(dt) {
      const m = this.gearMom;
      const flow = this._getSteamFlow();

      // Smooth manual crank damping & secondary wheel animations
      this.gearBoostVel = lerp(this.gearBoostVel, 0, Math.min(1, dt * 3.4));
      this.looseGearAngle = lerp(this.looseGearAngle, this.looseGearTargetAngle, Math.min(1, dt * 11));
      this.doorWheelAngle = lerp(this.doorWheelAngle, this.doorWheelTargetAngle, Math.min(1, dt * 10));

      // Determine cycle-driven torque target on the primary Drive Gear
      let targetDriveVel = (0.45 + flow.intakeLevel * 0.72) + this.gearBoostVel;
      if (this.cycling) {
        if (this.cyclePhase === "HEAT") {
          targetDriveVel = 5.8 + this.gearBoostVel;
        } else if (this.cyclePhase === "HOLD") {
          targetDriveVel = 3.2 + Math.sin(this.time * 7.2) * 1.4 + this.gearBoostVel;
        } else if (this.cyclePhase === "VENT") {
          // Rapid depressurization triggers reverse blowback torque across coupled gears!
          targetDriveVel = -3.6 + this.gearBoostVel;
        }
      }

      // 1. Primary Drive Gear accelerates with inertia
      m.driveVel = lerp(m.driveVel, targetDriveVel, Math.min(1, dt * 4.5));
      m.driveAngle += dt * m.driveVel;

      // 2. Center Pinion Gear (12 -> 9 tooth ratio = -1.333x) transfers momentum when installed
      const targetMidVel = this.gearInstalled ? -m.driveVel * (12 / 9) : 0;
      m.midVel = lerp(m.midVel, targetMidVel, Math.min(1, dt * (this.gearInstalled ? 6.5 : 2.2)));
      m.midAngle += dt * m.midVel;

      // 3. Output Gear (9 -> 10 tooth ratio = -0.9x) receives cascaded momentum from Center Pinion
      const targetOutVel = this.gearInstalled ? -m.midVel * (9 / 10) : 0;
      m.outVel = lerp(m.outVel, targetOutVel, Math.min(1, dt * (this.gearInstalled ? 5.2 : 2.2)));
      m.outAngle += dt * m.outVel;

      // 4. Ring Coupling Pinion receives momentum across the horizontal brass drive shaft when coupled
      const targetPinionVel = (this.gearInstalled && this.ringsCoupled) ? m.outVel * 1.25 : 0;
      m.pinionVel = lerp(m.pinionVel, targetPinionVel, Math.min(1, dt * (this.ringsCoupled ? 4.2 : 2.0)));
      m.pinionSpin += dt * m.pinionVel;

      // Elastic torque shimmer transferred to coupled steam rings during heavy cycle surges
      const surgeAmp = (this.cycling && this.ringsCoupled && this.gearInstalled)
        ? clamp(Math.abs(m.pinionVel) * 0.008, 0, 0.045)
        : 0;
      m.ringKick = Math.sin(this.time * 18) * surgeAmp;

      // Travelling momentum glow phase along drive rod
      m.pulsePhase = (m.pulsePhase + dt * (m.outVel * 0.45)) % 1;
      if (m.pulsePhase < 0) m.pulsePhase += 1;

      // Keep legacy gearAngle synced & emit intake exhaust puffs at high flow
      this.gearAngle = m.driveAngle;
      if (this.gearInstalled && flow.intakeLevel === 2 && Math.random() < dt * 3.5) {
        this._emitSteam(205, 258, 1, -0.15, -0.9);
      }
    }

    _updatePressure(dt) {
      const prevPsi = this.currentPsi;
      const flow = this._getSteamFlow();
      const valveEq = flow.totalPsi;

      let targetEq = valveEq;
      let rate = 0.25;

      if (this.cycling) {
        this.cyclePhase = this._getCyclePhase();
        if (this.cyclePhase === "HEAT") {
          targetEq = clamp(valveEq + 12, 74, 86);
          rate = 1.15;
        } else if (this.cyclePhase === "HOLD") {
          targetEq = 71;
          rate = 1.45;
        } else {
          // End-of-cycle automated steam purge depressurizes rapidly before door opens
          targetEq = 22;
          rate = 1.6;
        }
      } else {
        this.cyclePhase = "IDLE";
        if (!this.doorClosed) {
          // Open autoclave door vents chamber straight down to ambient pressure
          targetEq = BASE_PSI;
          rate = 1.55;
          if (this.currentPsi > 22 && Math.random() < dt * 9) {
            this._emitSteam(456, 316, 1, (Math.random() - 0.5) * 0.35, -1.0);
          }
        } else {
          // Continuous valve-driven rise / drop with ring channel throttle
          const ringFactor = this._areRingsAligned() ? 1.0 : 0.42;
          const rising = valveEq > this.currentPsi;
          if (rising) {
            rate = (0.28 + flow.intakeLevel * 0.38 + flow.boilerLevel * 0.35) * ringFactor;
          } else {
            rate = 0.22 + flow.reliefLevel * 0.72;
          }
        }
      }

      const nextPsi = clamp(this.currentPsi + (targetEq - this.currentPsi) * Math.min(1, dt * rate), 0, 100);
      this.currentPsi = nextPsi;
      const instantRate = dt > 0 ? (nextPsi - prevPsi) / dt : 0;
      this.psiRate = lerp(this.psiRate, instantRate, Math.min(1, dt * 6));
      this.displayPsi = nextPsi;
    }

    _loadedTrayCount() {
      return this.trays.reduce((sum, t) => sum + (t.loaded ? 1 : 0), 0);
    }

    _sterileTrayCount() {
      return this.trays.reduce((sum, t) => sum + (t.sterile ? 1 : 0), 0);
    }

    _averageSterilizePct() {
      const total = this.trays.reduce((sum, t) => sum + clamp(t.sterilizeProgress, 0, 1), 0);
      return Math.round((total / this.trays.length) * 100);
    }

    _isSterilizingActive() {
      return (
        this.doorClosed &&
        this._areRingsAligned() &&
        this._isPressureValid() &&
        this._loadedTrayCount() > 0 &&
        this.trays.some((t) => t.loaded && !t.sterile)
      );
    }

    _loadedBallastCount() {
      return this.cannonBalls.reduce((sum, b) => sum + (b.loaded ? 1 : 0), 0);
    }

    _getCollisionShapes() {
      const pinOff = this.ringsCoupled ? 0 : 7;
      const canX = 776 + this.cannonShiftX;
      const canY = 336 + this.cannonDrop;
      const shapes = [];

      // 1. VALVES (circle interaction bounds)
      for (const v of this.valves) {
        shapes.push({ id: v.id, group: "valve", type: "circle", x: v.x, y: v.y, r: v.r + 6, solid: true });
      }

      // Skip hidden full-hold stations inside the controlled Tutorial Room
      const isTut = this.roomMode === "tutorial";
      if (isTut) {
        shapes.push({ id: "pressureGauge", group: "machinery", type: "circle", x: 628, y: 282, r: 38, solid: true });
        shapes.push({ id: "autoclaveBody", group: "machinery", type: "rect", x: 342, y: 256, w: 256, h: 160, solid: true });
        shapes.push({ id: "trayRack", group: "machinery", type: "rect", x: 386, y: 448, w: 140, h: 52, solid: false });
        return shapes;
      }

      // 2. GEARS & RINGS (circles & annuli)
      shapes.push({ id: "driveGear", group: "gear", type: "circle", x: 158, y: 326, r: 34, solid: false });
      shapes.push({ id: "outGear", group: "gear", type: "circle", x: 262, y: 326, r: 30, solid: false });
      if (this.gearInstalled) {
        shapes.push({ id: "midGear", group: "gear", type: "circle", x: 212, y: 326, r: 26, solid: false });
      } else {
        shapes.push({ id: "looseGear", group: "gear", type: "circle", x: this.looseGearPos.x, y: this.looseGearPos.y, r: 28, solid: false });
      }
      shapes.push({ id: "ringPinion", group: "gear", type: "circle", x: 456 + 52 + pinOff, y: 344 + 52 + pinOff, r: 16, solid: false });
      for (const ring of this.rings) {
        shapes.push({ id: ring.id, group: "gear", type: "ring", x: 456, y: 344, rMin: ring.hitMin, rMax: ring.hitMax, solid: false });
      }

      // 3. ROPES & PULLEYS (capsule & circle interaction bounds)
      shapes.push({ id: "rigWinch", group: "rope", type: "circle", x: this.rigWinchPos.x, y: this.rigWinchPos.y, r: 28, solid: true });
      shapes.push({ id: "guideSheave", group: "rope", type: "circle", x: 668, y: 104, r: 17, solid: true });
      shapes.push({ id: "ballastPulley", group: "rope", type: "circle", x: 776, y: 152, r: 18, solid: true });
      shapes.push({ id: "ropeMainSpan", group: "rope", type: "capsule", x1: this.rigWinchPos.x, y1: this.rigWinchPos.y - 16, x2: 668, y2: 92, r: 9, solid: false });
      shapes.push({ id: "ropeGuideToPulley", group: "rope", type: "capsule", x1: 676, y1: 104, x2: 768, y2: 142, r: 8, solid: false });
      shapes.push({ id: "ropeStayLine", group: "rope", type: "capsule", x1: 662, y1: 114, x2: 456, y2: 250, r: 8, solid: false });

      // 4. MACHINERY (solid AABB & circle bounds)
      shapes.push({ id: "gearPlate", group: "machinery", type: "rect", x: 110, y: 262, w: 190, h: 128, solid: true });
      shapes.push({ id: "pressureGauge", group: "machinery", type: "circle", x: 628, y: 282, r: 38, solid: true });
      shapes.push({ id: "autoclaveBody", group: "machinery", type: "rect", x: 342, y: 256, w: 256, h: 160, solid: true });
      shapes.push({ id: "cannonCarriage", group: "machinery", type: "rect", x: canX - 58, y: canY - 22, w: 116, h: 62, solid: true });
      shapes.push({ id: "trayRack", group: "machinery", type: "rect", x: 244, y: 448, w: 316, h: 52, solid: false });
      shapes.push({ id: "shotRack", group: "machinery", type: "rect", x: 646, y: 464, w: 198, h: 34, solid: false });

      return shapes;
    }

    _resolveDragCollisions(dragId, rawX, rawY, radius) {
      let x = clamp(rawX, DECK_BOUNDS.x + radius, DECK_BOUNDS.x + DECK_BOUNDS.w - radius);
      let y = clamp(rawY, DECK_BOUNDS.y + radius, DECK_BOUNDS.y + DECK_BOUNDS.h - radius);
      this.activeCollisions.clear();

      // Determine which solid machinery colliders are valid pass-through drop targets for this sprite
      const allowGearPlate = dragId === "looseGear";
      const allowAutoclave = dragId.startsWith("tray_") && !this.doorClosed;
      const allowCannon = dragId.startsWith("ball_");

      const shapes = this._getCollisionShapes();
      let bumped = null;

      for (const s of shapes) {
        if (!s.solid) continue;
        if (allowGearPlate && s.id === "gearPlate") continue;
        if (allowAutoclave && s.id === "autoclaveBody") continue;
        if (allowCannon && s.id === "cannonCarriage") continue;

        let res = { x, y, hit: false };
        if (s.type === "circle") {
          res = resolveCircleVsCircle(x, y, radius, s.x, s.y, s.r);
        } else if (s.type === "rect") {
          res = resolveCircleVsRect(x, y, radius, s.x, s.y, s.w, s.h);
        }

        if (res.hit) {
          x = res.x;
          y = res.y;
          this.activeCollisions.add(s.id);
          bumped = { id: s.id, x: res.hx, y: res.hy };
        }
      }

      // Re-clamp against deck hull walls after separation push-out
      x = clamp(x, DECK_BOUNDS.x + radius, DECK_BOUNDS.x + DECK_BOUNDS.w - radius);
      y = clamp(y, DECK_BOUNDS.y + radius, DECK_BOUNDS.y + DECK_BOUNDS.h - radius);

      if (bumped && this.time - this.lastBumpTime > 0.14) {
        this.lastBumpTime = this.time;
        this._emitSparkles(bumped.x, bumped.y, "#f0c869", 3);
        this.sound.playTone({ type: "triangle", startFreq: 195, endFreq: 135, duration: 0.045, gain: 0.025 });
      }

      return { x, y };
    }

    _toDeckCoords(px, py) {
      // Inverse-rotate screen-world coordinates by live deckTilt so clicks stay 100% accurate
      const cx = WORLD_W / 2;
      const cy = WORLD_H / 2;
      const dx = px - cx;
      const dy = py - cy;
      const c = Math.cos(-this.deckTilt);
      const s = Math.sin(-this.deckTilt);
      return { x: cx + dx * c - dy * s, y: cy + dx * s + dy * c };
    }

    _isBallastValid() {
      if (this.roomMode === "tutorial") return true;
      return this._loadedBallastCount() === TARGET_BALLAST && this.cannonShift === 0;
    }

    _alignedRingCount() {
      return this.rings.reduce((sum, ring) => sum + (ring.state === 0 ? 1 : 0), 0);
    }

    _isRiggingAligned() {
      return this.rigTension === 0;
    }

    _areRingsAligned() {
      return this._alignedRingCount() === this.rings.length && this._isRiggingAligned();
    }

    _isReadyToCycle() {
      return (
        this.gearInstalled &&
        this._isBallastValid() &&
        this._isPressureValid() &&
        this._areRingsAligned() &&
        this._loadedTrayCount() === this.trays.length &&
        this.doorClosed &&
        !this.cycling &&
        !this.sterilized
      );
    }

    _setState(nextState) {
      this.state = nextState;
      this.drag = null;
      this.hover = null;
      this.canvas.style.cursor = "default";

      this.ui.overlayMenu.hidden = nextState !== STATE.MENU;
      this.ui.overlayTutorial.hidden = nextState !== STATE.TUTORIAL;
      this.ui.overlayVictory.hidden = nextState !== STATE.VICTORY || this.admiringVictory;
      this.ui.overlayDefeat.hidden = nextState !== STATE.DEFEAT;
      this.ui.overlayRestart.hidden = nextState !== STATE.RESTART;

      this.ui.controlsBar.hidden = nextState !== STATE.PLAYING;
      this.ui.btnMenu.hidden = nextState === STATE.MENU;
      this.ui.btnReset.hidden = nextState === STATE.MENU || nextState === STATE.RESTART;

      if (nextState === STATE.TUTORIAL) {
        this._renderTutorialStep();
      }
    }

    _renderTutorialStep() {
      const step = TUTORIAL_STEPS[this.tutorialStep] || TUTORIAL_STEPS[0];
      this.ui.tutStepLabel.textContent = `Step ${this.tutorialStep + 1} of ${TUTORIAL_STEPS.length}`;
      this.ui.tutTitle.textContent = step.title;
      this.ui.tutBody.textContent = step.body;

      const dots = this.ui.tutDots.querySelectorAll(".tut-dot");
      dots.forEach((d, idx) => d.classList.toggle("active", idx === this.tutorialStep));

      this.ui.btnTutPrev.disabled = this.tutorialStep === 0;
      this.ui.btnTutPrev.style.opacity = this.tutorialStep === 0 ? "0.45" : "1";
      this.ui.btnTutNext.textContent =
        this.tutorialStep === TUTORIAL_STEPS.length - 1 ? "Start Hold" : "Next";
      this.ui.btnTutSkip.textContent =
        this.tutorialReturnState === STATE.PLAYING ? "Resume" : "Skip";
    }

    _openTutorial(returnState) {
      this.tutorialReturnState = returnState;
      this.tutorialStep = 0;
      this._setState(STATE.TUTORIAL);
    }

    _triggerDefeat(reason) {
      if (this.state !== STATE.PLAYING) return;
      this.defeatReason = reason;
      this.cycling = false;
      this.shakeTime = 0.55;
      this.shakePower = 10;
      this._emitSteam(456, 256, 30, 0, -1.2);
      this.sound.errorBuzz();
      this.sound.playTone({ type: "sawtooth", startFreq: 190, endFreq: 55, duration: 0.65, gain: 0.09 });

      this.ui.defeatReason.textContent = reason;
      this.ui.defGears.textContent = this.gearInstalled ? "Meshed" : "Missing";
      this.ui.defBallast.textContent = `${this._loadedBallastCount() * 60}kg`;
      this.ui.defTrays.textContent = `${this._loadedTrayCount()}/3`;
      this.ui.defTime.textContent = `${this.elapsed.toFixed(1)}s`;

      this._syncHUD();
      this._setState(STATE.DEFEAT);
    }

    _triggerVictory() {
      this.cycling = false;
      this.cycleProgress = 1;
      this.sterilized = true;
      this.doorClosed = false;
      this.admiringVictory = false;
      for (const t of this.trays) {
        t.sterile = true;
        t.sterilizeProgress = 1;
      }

      this.sound.victory();
      this._emitSparkles(456, 344, "#72f5c0", 30);
      this._emitSteam(456, 250, 26, 0, -1.2);

      const rank =
        this.integrity === MAX_INTEGRITY && this.elapsed < 75
          ? "S"
          : this.integrity >= 2 && this.elapsed < 125
            ? "A"
            : "B";

      this.ui.winTime.textContent = `${this.elapsed.toFixed(1)}s`;
      this.ui.winMoves.textContent = String(this.moves);
      this.ui.winHull.textContent = `${this.integrity}/${MAX_INTEGRITY}`;
      this.ui.winRank.textContent = this.roomMode === "tutorial" ? "PASS" : rank;
      this.ui.btnPlayAgain.textContent = this.roomMode === "tutorial" ? "Enter Full Hold" : "Restart";

      this._syncHUD();
      this._setState(STATE.VICTORY);
    }

    _bindUI() {
      // MENU
      this.ui.btnStart.addEventListener("click", () => {
        this.sound.unlock();
        this._initState("main");
        this._syncHUD();
        this._setState(STATE.PLAYING);
        this._showToast("Fit the missing brass gear & balance the hold", "#e7c375");
      });
      this.ui.btnTutorial.addEventListener("click", () => {
        this.sound.unlock();
        this._initState("tutorial");
        this._syncHUD();
        this._setState(STATE.PLAYING);
        this._showToast("Tutorial Room — follow the golden prompts!", "#6be8b8");
      });

      // TUTORIAL
      this.ui.btnTutPrev.addEventListener("click", () => {
        if (this.tutorialStep > 0) {
          this.tutorialStep -= 1;
          this._renderTutorialStep();
        }
      });
      this.ui.btnTutNext.addEventListener("click", () => {
        if (this.tutorialStep < TUTORIAL_STEPS.length - 1) {
          this.tutorialStep += 1;
          this._renderTutorialStep();
        } else {
          this.sound.unlock();
          if (this.tutorialReturnState === STATE.PLAYING) {
            this._setState(STATE.PLAYING);
          } else {
            this.resetRoom();
          }
        }
      });
      this.ui.btnTutSkip.addEventListener("click", () => {
        this.sound.unlock();
        if (this.tutorialReturnState === STATE.PLAYING) {
          this._setState(STATE.PLAYING);
        } else {
          this.resetRoom();
        }
      });

      // HUD
      this.ui.btnMenu.addEventListener("click", () => {
        this.sound.unlock();
        this._setState(STATE.MENU);
      });
      this.ui.btnHelp.addEventListener("click", () => {
        this.sound.unlock();
        const returnTo = this.state === STATE.PLAYING ? STATE.PLAYING : STATE.MENU;
        this._openTutorial(returnTo);
      });
      this.ui.btnReset.addEventListener("click", () => this.resetRoom());

      // VICTORY
      this.ui.btnPlayAgain.addEventListener("click", () => {
        if (this.roomMode === "tutorial") {
          this.roomMode = "main";
        }
        this.resetRoom();
      });
      this.ui.btnAdmire.addEventListener("click", () => {
        this.admiringVictory = true;
        this.ui.overlayVictory.hidden = true;
      });
      this.ui.btnWinMenu.addEventListener("click", () => this._setState(STATE.MENU));

      // DEFEAT
      this.ui.btnDefRestart.addEventListener("click", () => this.resetRoom());
      this.ui.btnDefTut.addEventListener("click", () => this._openTutorial(STATE.DEFEAT));
      this.ui.btnDefMenu.addEventListener("click", () => this._setState(STATE.MENU));

      // AUDIO & DEBUG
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

    _bindPointer() {
      // Prevent browser context menu on canvas so right-click can counter-rotate valves/gears
      this.canvas.addEventListener("contextmenu", (e) => {
        e.preventDefault();
      });

      this.canvas.addEventListener("pointermove", (e) => {
        const raw = this.engine.screenToWorld(e.clientX, e.clientY);
        const pt = this._toDeckCoords(raw.x, raw.y);
        this.cursorWorld.x = pt.x;
        this.cursorWorld.y = pt.y;

        if (this.drag && this.drag.pointerId === e.pointerId) {
          if (Math.hypot(pt.x - this.drag.startX, pt.y - this.drag.startY) > 8) {
            this.drag.moved = true;
          }
          const radius = this.drag.id === "looseGear" ? 22 : this.drag.id.startsWith("ball_") ? 16 : 20;
          const resolved = this.drag.moved
            ? this._resolveDragCollisions(this.drag.id, pt.x, pt.y, radius)
            : { x: pt.x, y: pt.y };
          this.drag.x = resolved.x;
          this.drag.y = resolved.y;
          this.canvas.style.cursor = "grabbing";
          return;
        }

        if (this.state !== STATE.PLAYING) {
          this.hover = null;
          this.canvas.style.cursor = "default";
          return;
        }
        this.hover = this._hitTest(pt.x, pt.y);
        if (this.hover) {
          this.inputMode = "mouse";
          this.selectedId = this.hover.id;
        }
        this.canvas.style.cursor = this.hover ? (this._isDraggable(this.hover.id) ? "grab" : "pointer") : "default";
      });

      this.canvas.addEventListener("pointerdown", (e) => {
        this.sound.unlock();
        if (this.state !== STATE.PLAYING) return;
        const raw = this.engine.screenToWorld(e.clientX, e.clientY);
        const pt = this._toDeckCoords(raw.x, raw.y);
        const hit = this._hitTest(pt.x, pt.y);
        if (!hit) return;

        this.inputMode = "mouse";
        this.selectedId = hit.id;

        // Right-click counter-rotates valves, gears, or the autoclave door wheel
        if (e.button === 2) {
          if (this._isRotatable(hit.id)) {
            this._rotate(hit.id, -1);
          } else {
            this._interact(hit.id);
          }
          return;
        }

        if (e.button !== 0 && e.pointerType === "mouse") return;

        if (this._isDraggable(hit.id) && !this.cycling) {
          this.drag = {
            id: hit.id,
            pointerId: e.pointerId,
            startX: pt.x,
            startY: pt.y,
            x: pt.x,
            y: pt.y,
            moved: false
          };
          this.canvas.style.cursor = "grabbing";
          return;
        }

        this._interact(hit.id);
      });

      const endDrag = (e) => {
        if (!this.drag || this.drag.pointerId !== e.pointerId) return;
        const d = this.drag;
        this.drag = null;
        this.activeCollisions.clear();
        this.canvas.style.cursor = "default";

        if (!d.moved) {
          // Short click behaves identically to instant activation
          this._interact(d.id);
          return;
        }

        // Handle drop targets for dragged physical components
        if (d.id === "looseGear") {
          if (distToCircle(d.x, d.y, this.gearShaftPos.x, this.gearShaftPos.y, 92)) {
            this._interact("looseGear");
          } else {
            this._showToast("Drop the brass gear onto the center gear shaft", "#f0c869");
          }
        } else if (d.id.startsWith("tray_")) {
          const idx = parseInt(d.id.split("_")[1], 10);
          const tray = this.trays[idx];
          if (!tray) return;
          const overChamber = distToCircle(d.x, d.y, 456, 344, 88);
          const overRack = pointInRect(d.x, d.y, 224, 424, 356, 108);
          if (!tray.loaded && overChamber) {
            this._interact(d.id);
          } else if (tray.loaded && overRack) {
            this._interact(d.id);
          }
        } else if (d.id.startsWith("ball_")) {
          const idx = parseInt(d.id.split("_")[1], 10);
          const ball = this.cannonBalls[idx];
          if (!ball) return;
          const overSling = distToCircle(d.x, d.y, 776, 391 + this.cannonDrop, 88);
          const overRack = pointInRect(d.x, d.y, 624, 434, 240, 96);
          if (!ball.loaded && overSling) {
            this._interact(d.id);
          } else if (ball.loaded && overRack) {
            this._interact(d.id);
          }
        }
      };

      window.addEventListener("pointerup", endDrag);
      window.addEventListener("pointercancel", endDrag);

      // Mouse wheel rotates hovered (or currently selected) valve, gear, or door handwheel
      this.canvas.addEventListener("wheel", (e) => {
        if (this.state !== STATE.PLAYING) return;
        const raw = this.engine.screenToWorld(e.clientX, e.clientY);
        const pt = this._toDeckCoords(raw.x, raw.y);
        const hit = this._hitTest(pt.x, pt.y);
        const targetId = (hit && hit.id) || this.selectedId;
        if (targetId && this._isRotatable(targetId)) {
          e.preventDefault();
          this.sound.unlock();
          this.inputMode = "mouse";
          this.selectedId = targetId;
          this._rotate(targetId, e.deltaY > 0 ? 1 : -1);
        }
      }, { passive: false });
    }

    _isRotatable(id) {
      return (
        id.startsWith("valve") ||
        id === "rigWinch" ||
        id === "cannonCarriage" ||
        id === "outerRing" ||
        id === "innerRing" ||
        id === "gearTrain" ||
        id === "looseGear" ||
        id === "door"
      );
    }

    _isDraggable(id) {
      if (id === "looseGear") return !this.gearInstalled && !this.gearAnimating;
      if (id.startsWith("tray_")) return !this.sterilized;
      if (id.startsWith("ball_")) return !this.cycling;
      return false;
    }

    _getSelectableItems() {
      const items = [
        ...this.valves.map((v) => {
          const val = v.values[v.state];
          const sign = val > 0 ? `+${val}` : String(val);
          return { id: v.id, x: v.x, y: v.y, r: v.r + 8, label: `${v.label}: ${sign} PSI  (Q/E/Wheel to rotate)` };
        })
      ];

      if (this.roomMode !== "tutorial") {
        if (!this.gearInstalled && !this.gearAnimating) {
          items.push({
            id: "looseGear",
            x: this.looseGearPos.x,
            y: this.looseGearPos.y,
            r: 32,
            label: "Loose Brass Gear  (Space/Click to fit · Q/E to spin)"
          });
          items.push({
            id: "gearShaft",
            x: this.gearShaftPos.x,
            y: this.gearShaftPos.y,
            r: 30,
            label: "Empty Gear Shaft — Fit Loose Brass Gear"
          });
        } else {
          items.push({
            id: "gearTrain",
            x: 205,
            y: 326,
            r: 56,
            label: "Brass Gear Train  (Q/E/Wheel to manually crank)"
          });
        }

        // Selectable handles for Outer & Inner Steam-Channel Rings
        items.push({
          id: "outerRing",
          x: 456,
          y: 344 - 79,
          r: 20,
          label: this.rings[0].state === 0
            ? "Outer Steam Ring: ALIGNED  (Q/E/Wheel/Click to turn)"
            : "Outer Steam Ring: MISALIGNED  (Align notch to top pipe!)"
        });
        items.push({
          id: "innerRing",
          x: 456,
          y: 344 - 66,
          r: 16,
          label: this.rings[1].state === 0
            ? "Inner Steam Ring: ALIGNED  (Q/E/Wheel/Click to turn)"
            : `Inner Steam Ring: MISALIGNED  (${this.ringsCoupled ? "Coupled — drives Outer Ring!" : "Free"})`
        });
        items.push({
          id: "ringPinion",
          x: 456 + 52,
          y: 344 + 52,
          r: 16,
          label: this.ringsCoupled
            ? "Coupling Pinion: ENGAGED (Click to disengage rings)"
            : "Coupling Pinion: DISENGAGED (Click to couple rings)"
        });

        const rigStateTxt = this.rigTension === 0 ? "TAUT (ALIGNED)" : this.rigTension < 0 ? "SLACK" : "OVER-TAUT";
        items.push({
          id: "rigWinch",
          x: this.rigWinchPos.x,
          y: this.rigWinchPos.y,
          r: 28,
          label: `Rigging Winch: ${rigStateTxt}  (Click/Q/E/Wheel to tension rope)`
        });
      }

      const doorX = this.doorOpenAmt >= 0.45 ? 388 : 456;
      const doorY = 344;
      items.push({
        id: "door",
        x: doorX,
        y: doorY,
        r: this.doorOpenAmt >= 0.45 ? 38 : 58,
        label: this.gearInstalled
          ? this.doorClosed
            ? "Autoclave Door (Space/Click/Q/E to open)"
            : "Autoclave Door (Space/Click/Q/E to clamp)"
          : "Autoclave Door — Locked (Fit missing gear!)"
      });

      items.push({
        id: "cycleBtn",
        x: 574,
        y: 358,
        r: 24,
        label: this.sterilized
          ? "Cycle Complete — Trays Sterilized"
          : this.cycling
            ? "Sterilization in progress..."
            : this._isReadyToCycle()
              ? "Start Autoclave Cycle  (Space/Click!)"
              : "Autoclave Cycle  (Locked — check gauges)"
      });

      const trayLabel = (t) => {
        const pct = Math.round(t.sterilizeProgress * 100);
        if (t.sterile) return `${t.name} — 100% STERILE`;
        if (t.loaded && pct > 0) return `${t.name} — ${pct}% sterilizing`;
        return t.loaded
          ? `${t.name} (Space/Click/Drag to unload)`
          : `${t.name} — Sealed Tray (${pct > 0 ? `${pct}% · ` : ""}load into autoclave)`;
      };

      for (const t of this.trays) {
        const tx = t.loaded ? t.slotX : t.rackX;
        const ty = t.loaded ? t.slotY : t.rackY;
        if (!t.loaded || (this.doorOpenAmt > 0.6 && !this.cycling)) {
          items.push({
            id: `tray_${t.id}`,
            x: tx,
            y: ty,
            r: t.loaded ? 22 : 34,
            label: trayLabel(t)
          });
        }
      }

      if (this.roomMode !== "tutorial") {
        const shiftTxt = this.cannonShift === 0 ? "CENTER" : this.cannonShift < 0 ? "PORT" : "STBD";
        items.push({
          id: "cannonCarriage",
          x: 776 + this.cannonShiftX,
          y: 336 + this.cannonDrop,
          r: 44,
          label: `Cannon Carriage: ${shiftTxt}  (Click/Q/E/Wheel to shift along deck)`
        });
      }

      for (const b of this.cannonBalls) {
        items.push({
          id: `ball_${b.id}`,
          x: b.x,
          y: b.y,
          r: 22,
          label: b.loaded
            ? "Ballast Shot 60kg (Space/Click/Drag to remove)"
            : "Iron Cannonball 60kg (Space/Click/Drag to load)"
        });
      }

      return items;
    }

    _cycleSelection(step) {
      const items = this._getSelectableItems();
      if (!items.length) return;
      const idx = items.findIndex((x) => x.id === this.selectedId);
      const next = (idx + step + items.length) % items.length;
      this.selectedId = items[next].id;
      this.inputMode = "keyboard";
      this.hover = null;
      this.sound.playTone({ type: "sine", startFreq: 520, endFreq: 610, duration: 0.04, gain: 0.025 });
    }

    _moveSelectionSpatial(dx, dy) {
      const items = this._getSelectableItems();
      if (!items.length) return;
      const current = items.find((x) => x.id === this.selectedId) || items[0];

      let best = null;
      let bestScore = Infinity;
      for (const it of items) {
        if (it.id === current.id) continue;
        const vx = it.x - current.x;
        const vy = it.y - current.y;
        const dot = vx * dx + vy * dy;
        if (dot <= 14) continue;
        const perp = Math.abs(vx * -dy + vy * dx);
        const score = dot + perp * 2.1;
        if (score < bestScore) {
          bestScore = score;
          best = it;
        }
      }

      if (best) {
        this.selectedId = best.id;
        this.inputMode = "keyboard";
        this.hover = null;
        this.sound.playTone({ type: "sine", startFreq: 480, endFreq: 560, duration: 0.04, gain: 0.025 });
      }
    }

    _rotate(id, dir) {
      if (this.cycling) {
        this.sound.errorBuzz();
        this._showToast("Mechanisms locked during sterilization cycle!", "#e07a5f");
        return;
      }

      if (id.startsWith("valve")) {
        const v = this.valves.find((x) => x.id === id);
        if (!v) return;
        v.state = (v.state + dir + 3) % 3;
        v.targetAngle += dir * ((Math.PI * 2) / 3);
        this.moves += 1;
        this.sound.valveTurn(v.state);
        this._emitSteam(v.x, v.y - 18, v.id === "valveC" ? 14 : 7, 0, -1);

        const eqPsi = this._computeTargetPsi();
        if (eqPsi >= TARGET_PSI_MIN && eqPsi <= TARGET_PSI_MAX) {
          this._showToast(`Valves set: ${eqPsi} PSI target — climbing to SAFE`, "#6be8b8");
        } else if (eqPsi > TARGET_PSI_MAX) {
          this._showToast(`Target ${eqPsi} PSI — DANGER! Open Valve C relief`, "#f27a66");
          this.shakeTime = 0.14;
          this.shakePower = 3.5;
        } else {
          this._showToast(`Valves set: ${eqPsi} PSI target (${eqPsi > this.currentPsi ? "rising" : "falling"})`, "#82dce8");
        }
        this._syncHUD();
        return;
      }

      if (id === "cannonCarriage") {
        const next = this.cannonShift + dir;
        if (next > 1) this.cannonShift = -1;
        else if (next < -1) this.cannonShift = 1;
        else this.cannonShift = next;
        this.moves += 1;
        this.sound.cannonThud(this.cannonShift === 0);
        this.shakeTime = 0.16;
        this.shakePower = 4.5;
        this._emitSteam(776 + this.cannonShiftX, 358 + this.cannonDrop, 8, -dir * 0.5, -0.6);
        const posName = this.cannonShift === 0 ? "CENTER" : this.cannonShift < 0 ? "PORT (Left)" : "STARBOARD (Right)";
        this._showToast(
          this.cannonShift === 0 && this._loadedBallastCount() === TARGET_BALLAST
            ? "Deck LEVEL! Ballast balanced at 120 kg CENTER!"
            : `Cannon rolled ${posName}`,
          this.cannonShift === 0 ? "#6be8b8" : "#ffd278"
        );
        this._syncHUD();
        return;
      }

      if (id === "rigWinch") {
        // Step tension smoothly between -1 (SLACK), 0 (TAUT), +1 (STRAIN)
        const next = this.rigTension + dir;
        if (next > 1) this.rigTension = -1;
        else if (next < -1) this.rigTension = 1;
        else this.rigTension = next;

        this.rigSheaveTargetAngle += dir * (Math.PI * 0.75);
        this.moves += 1;
        this.sound.playTone({
          type: "triangle",
          startFreq: this.rigTension === 0 ? 440 : this.rigTension > 0 ? 310 : 185,
          endFreq: this.rigTension === 0 ? 620 : this.rigTension > 0 ? 390 : 150,
          duration: 0.16,
          gain: 0.06
        });
        if (this.rigTension === 0) {
          this._emitSparkles(456, 252, "#6df7c0", 12);
          this._showToast("Rigging TAUT — alignment key dead center!", "#6be8b8");
        } else if (this.rigTension > 0) {
          this.shakeTime = 0.1;
          this.shakePower = 3;
          this._showToast("Rigging OVER-TAUT — alignment skewed right!", "#f2a966");
        } else {
          this._showToast("Rigging SLACK — alignment skewed left!", "#ffd278");
        }
        this._syncHUD();
        return;
      }

      if (id === "outerRing" || id === "innerRing") {
        const ring = this.rings.find((r) => r.id === id);
        if (!ring) return;
        const neighbor = this.rings.find((r) => r.id !== id);

        ring.state = (ring.state + dir + 4) % 4;
        ring.targetAngle += dir * (Math.PI * 0.5);

        // Interlocking brass pinion transfers counter-rotation to the neighboring ring!
        if (this.ringsCoupled && neighbor) {
          const oppDir = -dir;
          neighbor.state = (neighbor.state + oppDir + 4) % 4;
          neighbor.targetAngle += oppDir * (Math.PI * 0.5);
          this.pinionTargetAngle += dir * Math.PI;
          this._emitSparkles(456 + 52, 344 + 52, "#ffd97d", 6);
          if (this.gearInstalled) {
            this.gearBoostVel = clamp(this.gearBoostVel + dir * 4.2, -9, 9);
          }
        }

        this.moves += 1;
        this.sound.playTone({
          type: "triangle",
          startFreq: this._areRingsAligned() ? 580 : 280,
          endFreq: this._areRingsAligned() ? 860 : 220,
          duration: 0.14,
          gain: 0.065
        });
        this._emitSteam(456, 260, this._areRingsAligned() ? 14 : 6, 0, -0.9);
        if (this._areRingsAligned()) {
          this._emitSparkles(456, 268, "#72f5c0", 16);
          this._showToast("Steam channels aligned into autoclave!", "#6be8b8");
        } else if (ring.state === 0) {
          this._showToast(`${ring.label} aligned (${this._alignedRingCount()}/2)`, "#8ef2c8");
        } else if (this.ringsCoupled && neighbor) {
          this._showToast(`Gear pinion turned ${neighbor.label} oppositely!`, "#ffd278");
        }
        this._syncHUD();
        return;
      }

      if (id === "gearTrain" && this.gearInstalled) {
        this.gearBoostVel = clamp(this.gearBoostVel + dir * 5.2, -9, 9);
        this.sound.playTone({ type: "triangle", startFreq: dir > 0 ? 320 : 250, endFreq: dir > 0 ? 440 : 190, duration: 0.09, gain: 0.05 });
        this._emitSparkles(212, 326, "#f0c869", 5);
        return;
      }

      if (id === "looseGear" && !this.gearInstalled) {
        this.looseGearTargetAngle += dir * (Math.PI / 3);
        this.sound.playTone({ type: "triangle", startFreq: 420, endFreq: 360, duration: 0.06, gain: 0.04 });
        return;
      }

      if (id === "door") {
        if (!this.gearInstalled) {
          this.doorWheelTargetAngle += dir * 0.25;
          this.sound.errorBuzz();
          this.shakeTime = 0.1;
          this.shakePower = 2.5;
          this._showToast("Door jammed! Fit the loose brass gear first", "#f0c869");
          return;
        }
        this.doorWheelTargetAngle += dir * (Math.PI * 0.5);
        // Rotating CCW opens closed door; CW closes open door (or toggles cleanly)
        if (dir < 0 && this.doorClosed) {
          this._interact("door");
        } else if (dir > 0 && !this.doorClosed) {
          this._interact("door");
        } else {
          this.sound.playTone({ type: "triangle", startFreq: 260, endFreq: 300, duration: 0.07, gain: 0.04 });
        }
      }
    }

    _handleKeyDown(code, e) {
      this.sound.unlock();
      if (code === "KeyM") {
        const muted = this.sound.toggleMute();
        this.ui.btnMute.setAttribute("aria-pressed", String(muted));
        this.ui.btnMute.textContent = muted ? "OFF" : "SFX";
        return;
      }
      if (code === "KeyR") {
        this.resetRoom();
        return;
      }
      if (code === "Backquote" || code === "F3") {
        if (e) e.preventDefault();
        const on = this.engine.toggleDebug();
        this.ui.btnDebug.setAttribute("aria-pressed", String(on));
        return;
      }
      if (code === "KeyB") {
        this.showBounds = !this.showBounds;
        this._showToast(
          this.showBounds ? "Collision & interaction bounds: ON" : "Collision bounds: OFF",
          this.showBounds ? "#6df7c0" : "#9fb2b8"
        );
        return;
      }
      if (code === "KeyH") {
        if (this.state === STATE.TUTORIAL) {
          this._setState(this.tutorialReturnState === STATE.PLAYING ? STATE.PLAYING : STATE.MENU);
        } else if (this.state === STATE.PLAYING || this.state === STATE.MENU || this.state === STATE.DEFEAT) {
          this._openTutorial(this.state);
        }
        return;
      }
      if (this.state === STATE.MENU) {
        if (code === "Enter" || code === "Space") {
          this.resetRoom();
        }
        return;
      }
      if (this.state === STATE.TUTORIAL) {
        if (code === "Escape") {
          this._setState(this.tutorialReturnState === STATE.PLAYING ? STATE.PLAYING : STATE.MENU);
        } else if (code === "ArrowRight" || code === "Enter" || code === "Space") {
          this.ui.btnTutNext.click();
        } else if (code === "ArrowLeft") {
          this.ui.btnTutPrev.click();
        }
        return;
      }
      if (this.state === STATE.VICTORY || this.state === STATE.DEFEAT) {
        if (code === "Enter" || code === "Space") {
          this.resetRoom();
        } else if (code === "Escape") {
          this._setState(STATE.MENU);
        }
        return;
      }
      if (this.state !== STATE.PLAYING) {
        return;
      }

      // Keyboard Selection (Tab / Shift+Tab, WASD / Arrow Keys, Number shortcuts 1-9)
      if (code === "Tab") {
        if (e) e.preventDefault();
        this._cycleSelection(e && e.shiftKey ? -1 : 1);
      } else if (code === "ArrowLeft" || code === "KeyA") {
        this._moveSelectionSpatial(-1, 0);
      } else if (code === "ArrowRight" || code === "KeyD") {
        this._moveSelectionSpatial(1, 0);
      } else if (code === "ArrowUp" || code === "KeyW") {
        this._moveSelectionSpatial(0, -1);
      } else if (code === "ArrowDown" || code === "KeyS") {
        this._moveSelectionSpatial(0, 1);
      } else if (code === "KeyQ" || code === "BracketLeft" || code === "PageDown") {
        // Rotate counter-clockwise
        if (this.selectedId) this._rotate(this.selectedId, -1);
      } else if (code === "KeyE" || code === "BracketRight" || code === "PageUp") {
        // Rotate clockwise
        if (this.selectedId) this._rotate(this.selectedId, 1);
      } else if (code === "Space" || code === "Enter") {
        // Activate currently selected component
        if (this.selectedId) {
          this._interact(this.selectedId);
        }
      } else if (code >= "Digit1" && code <= "Digit9") {
        const idx = parseInt(code.replace("Digit", ""), 10) - 1;
        const quickMap = [
          "valveA",
          "valveB",
          "valveC",
          this.gearInstalled ? "gearTrain" : "looseGear",
          "door",
          "cycleBtn",
          "tray_0",
          "tray_1",
          "tray_2"
        ];
        if (quickMap[idx]) {
          this.selectedId = quickMap[idx];
          this.inputMode = "keyboard";
          this.hover = null;
          this.sound.playTone({ type: "sine", startFreq: 540, endFreq: 640, duration: 0.04, gain: 0.025 });
        }
      }
    }

    resetRoom() {
      this.sound.unlock();
      this.restartTimer = RESTART_DURATION;
      this._setState(STATE.RESTART);
    }

    _showToast(text, color = "#e7c375") {
      this.toast = { text, color, life: 2.4, maxLife: 2.4 };
    }

    _emitSteam(x, y, count = 10, dirX = 0, dirY = -1) {
      for (let i = 0; i < count; i++) {
        this.steamBursts.push({
          x: x + (Math.random() - 0.5) * 14,
          y: y + (Math.random() - 0.5) * 10,
          vx: dirX * (45 + Math.random() * 55) + (Math.random() - 0.5) * 38,
          vy: dirY * (45 + Math.random() * 60) + (Math.random() - 0.5) * 28,
          r: 6 + Math.random() * 10,
          life: 0.7 + Math.random() * 0.7,
          maxLife: 1.4
        });
      }
    }

    _emitSparkles(x, y, color, count = 14) {
      for (let i = 0; i < count; i++) {
        const a = Math.random() * Math.PI * 2;
        const spd = 40 + Math.random() * 120;
        this.sparkles.push({
          x,
          y,
          vx: Math.cos(a) * spd,
          vy: Math.sin(a) * spd,
          r: 2 + Math.random() * 2.8,
          color,
          life: 0.45 + Math.random() * 0.45,
          maxLife: 0.9
        });
      }
    }

    _hitTest(px, py) {
      if (this.roomMode !== "tutorial") {
        // 0. Overhead Rigging Tension Winch Pulley
        if (distToCircle(px, py, this.rigWinchPos.x, this.rigWinchPos.y, 28)) {
          const txt = this.rigTension === 0 ? "TAUT (ALIGNED)" : this.rigTension < 0 ? "SLACK" : "OVER-TAUT";
          return {
            id: "rigWinch",
            label: `Rigging Winch: ${txt}  (Click/Wheel/Q/E to tension rope)`,
            x: this.rigWinchPos.x + 14,
            y: this.rigWinchPos.y - 38
          };
        }

        // 0b. Overhead Rigging Ropes & Pulley Sheaves (capsule & circle interaction bounds)
        const ropeLines = [
          [this.rigWinchPos.x, this.rigWinchPos.y - 16, 668, 92],
          [676, 104, 768, 142],
          [662, 114, 456, 250]
        ];
        for (const [x1, y1, x2, y2] of ropeLines) {
          const hit = distToSegment(px, py, x1, y1, x2, y2);
          if (hit.dist <= 10) {
            const txt = this.rigTension === 0 ? "TAUT (ALIGNED)" : this.rigTension < 0 ? "SLACK" : "OVER-TAUT";
            return {
              id: "rigWinch",
              label: `Rigging Rope: ${txt}  (Click/Wheel to adjust winch tension)`,
              x: hit.x,
              y: hit.y - 18
            };
          }
        }
      }

      // 1. Steam Valves
      for (const v of this.valves) {
        if (distToCircle(px, py, v.x, v.y, v.r + 6)) {
          const val = v.values[v.state];
          const sign = val > 0 ? `+${val}` : String(val);
          return {
            id: v.id,
            label: `${v.label}: ${sign} PSI  (Click to rotate)`,
            x: v.x,
            y: v.y - 42
          };
        }
      }

      // 2. Loose Brass Gear on lower-left deck
      if (!this.gearInstalled && !this.gearAnimating && distToCircle(px, py, this.looseGearPos.x, this.looseGearPos.y, 32)) {
        return {
          id: "looseGear",
          label: "Loose Brass Pinion Gear  (Click to fit on shaft)",
          x: this.looseGearPos.x + 12,
          y: this.looseGearPos.y - 40
        };
      }

      // 3. Empty Center Shaft on gear train
      if (!this.gearInstalled && !this.gearAnimating && distToCircle(px, py, this.gearShaftPos.x, this.gearShaftPos.y, 30)) {
        return {
          id: "gearShaft",
          label: "Empty Gear Shaft — Needs Loose Brass Gear",
          x: this.gearShaftPos.x,
          y: this.gearShaftPos.y - 46
        };
      }

      // 3b. Meshed Gear Train (crankable with Q/E/Wheel/Right-click)
      if (this.roomMode !== "tutorial" && this.gearInstalled && pointInRect(px, py, 114, 266, 184, 122)) {
        return {
          id: "gearTrain",
          label: "Brass Gear Train  (Q/E/Wheel/Right-click to crank)",
          x: 205,
          y: 252
        };
      }

      // 4. Autoclave Cycle Lever/Button
      if (distToCircle(px, py, 574, 358, 24)) {
        return {
          id: "cycleBtn",
          label: this.sterilized
            ? "Cycle Complete — Trays Sterilized"
            : this.cycling
              ? "Sterilization in progress..."
              : this._isReadyToCycle()
                ? "Start Autoclave Cycle  (Click!)"
                : "Autoclave Cycle  (Locked — check gauges)",
          x: 574,
          y: 320
        };
      }

      if (this.roomMode !== "tutorial") {
        // 4a. Interlocking Brass Coupling Pinion Gear between concentric rings
        const pinOff = this.ringsCoupled ? 0 : 7;
        if (distToCircle(px, py, 456 + 52 + pinOff, 344 + 52 + pinOff, 18)) {
          return {
            id: "ringPinion",
            label: this.ringsCoupled
              ? "Coupling Pinion: ENGAGED (Click to disengage rings)"
              : "Coupling Pinion: DISENGAGED (Click to couple rings)",
            x: 456 + 52 + pinOff,
            y: 344 + 26 + pinOff
          };
        }

        // 4b. Concentric Rotatable Brass Steam-Channel Rings around Autoclave Door
        const doorDist = Math.hypot(px - 456, py - 344);
        for (const ring of this.rings) {
          if (doorDist >= ring.hitMin && doorDist <= ring.hitMax) {
            const aligned = ring.state === 0;
            return {
              id: ring.id,
              label: `${ring.label}: ${aligned ? "ALIGNED" : "MISALIGNED"}  (Click/Wheel/Q/E to rotate)`,
              x: 456,
              y: 344 - ring.radius - 18
            };
          }
        }
      }

      // 5. Loaded Trays inside Open Autoclave Chamber
      if (this.doorOpenAmt > 0.65 && !this.cycling) {
        for (const t of this.trays) {
          if (t.loaded && pointInRect(px, py, t.slotX - 20, t.slotY - 26, 40, 48)) {
            return {
              id: `tray_${t.id}`,
              label: `${t.name} (Click to unload)`,
              x: t.slotX,
              y: t.slotY - 40
            };
          }
        }
      }

      // 6. Autoclave Door (cleanly inside Inner Ring!)
      if (distToCircle(px, py, 456, 344, 59) && this.doorOpenAmt < 0.45) {
        return {
          id: "door",
          label: this.gearInstalled
            ? "Autoclave Door (Click to open)"
            : "Autoclave Door — Locked (Fit missing gear!)",
          x: 456,
          y: 266
        };
      }
      // Open door swung to the left rim
      if (this.doorOpenAmt >= 0.45 && distToCircle(px, py, 378, 344, 42)) {
        return {
          id: "door",
          label: "Autoclave Door (Click to close & clamp)",
          x: 392,
          y: 274
        };
      }

      // 7. Sealed Trays on deck rack
      for (const t of this.trays) {
        if (!t.loaded && pointInRect(px, py, t.rackX - 42, t.rackY - 26, 84, 48)) {
          const pct = Math.round(t.sterilizeProgress * 100);
          return {
            id: `tray_${t.id}`,
            label: t.sterile
              ? `${t.name} — 100% STERILE`
              : `${t.name} — Sealed Tray (${pct > 0 ? `${pct}% · ` : ""}Click/Drag to load)`,
            x: t.rackX,
            y: t.rackY - 38
          };
        }
      }

      if (this.roomMode !== "tutorial") {
        // 7b. Shifting Cannon Carriage on iron deck rail
        const canX = 776 + this.cannonShiftX;
        const canY = 336 + this.cannonDrop;
        if (pointInRect(px, py, canX - 58, canY - 26, 116, 62)) {
          const shiftTxt = this.cannonShift === 0 ? "CENTER" : this.cannonShift < 0 ? "PORT" : "STBD";
          return {
            id: "cannonCarriage",
            label: `Cannon Carriage: ${shiftTxt}  (Click/Wheel/Q/E to shift ballast)`,
            x: canX,
            y: canY - 40
          };
        }
      }

      // 8. Cannonballs (on shot rack OR inside ballast sling)
      for (const b of this.cannonBalls) {
        if (distToCircle(px, py, b.x, b.y, 24)) {
          return {
            id: `ball_${b.id}`,
            label: b.loaded
              ? "Loaded Ballast Shot (60 kg — Click to remove)"
              : "Iron Cannonball (60 kg — Click to load ballast)",
            x: b.x,
            y: b.y - 34
          };
        }
      }

      return null;
    }

    _interact(id) {
      if (id.startsWith("valve")) {
        this._rotate(id, 1);
        return;
      }

      if (id === "cannonCarriage") {
        this._rotate("cannonCarriage", 1);
        return;
      }

      if (id === "rigWinch") {
        this._rotate("rigWinch", 1);
        return;
      }

      if (id === "ringPinion") {
        if (this.cycling) {
          this.sound.errorBuzz();
          return;
        }
        this.ringsCoupled = !this.ringsCoupled;
        this.moves += 1;
        this.sound.gearSnap();
        this._emitSparkles(456 + 52, 344 + 52, this.ringsCoupled ? "#6df7c0" : "#ffcb66", 10);
        this._showToast(
          this.ringsCoupled
            ? "Gear pinion ENGAGED — turning one ring drives its neighbor!"
            : "Gear pinion DISENGAGED — rings rotate independently",
          this.ringsCoupled ? "#6be8b8" : "#ffd278"
        );
        return;
      }

      if (id === "outerRing" || id === "innerRing") {
        this._rotate(id, 1);
        return;
      }

      if (id === "gearTrain") {
        this._rotate("gearTrain", 1);
        return;
      }

      if (id === "looseGear") {
        this.gearAnimating = true;
        this.gearAnimT = 0;
        this.moves += 1;
        this.sound.gearSnap();
        this._emitSparkles(this.looseGearPos.x, this.looseGearPos.y, "#f0c869", 10);
        return;
      }

      if (id === "gearShaft") {
        this.sound.errorBuzz();
        this._showToast("Click the loose brass gear on the left deck", "#f0c869");
        return;
      }

      if (id === "door") {
        if (!this.gearInstalled) {
          this.sound.errorBuzz();
          this.shakeTime = 0.12;
          this.shakePower = 3;
          this._showToast("Door jammed! Fit the loose brass gear first", "#f0c869");
          return;
        }
        if (this.cycling) {
          this.sound.errorBuzz();
          this._showToast("Chamber pressurized — wait for cycle!", "#f27a66");
          return;
        }
        this.doorClosed = !this.doorClosed;
        this.moves += 1;
        this.sound.doorLatch(!this.doorClosed);
        this._emitSteam(456, 344, this.doorClosed ? 6 : 14, 0, -1);
        this._syncHUD();
        return;
      }

      if (id.startsWith("tray_")) {
        const idx = parseInt(id.split("_")[1], 10);
        const tray = this.trays[idx];
        if (!tray) return;

        if (this.cycling) {
          this.sound.errorBuzz();
          return;
        }
        if (!this.gearInstalled) {
          this.sound.errorBuzz();
          this._showToast("Fit the loose brass gear to unlock the autoclave", "#f0c869");
          return;
        }
        if (this.doorClosed) {
          this.sound.errorBuzz();
          this._showToast("Open the autoclave door before loading trays", "#89dce3");
          return;
        }
        tray.loaded = !tray.loaded;
        this.moves += 1;
        this.sound.trayClink();
        if (tray.loaded && this._loadedTrayCount() === 3) {
          this._showToast("All 3 sealed trays loaded! Close & clamp the door", "#6be8b8");
        }
        this._syncHUD();
        return;
      }

      if (id.startsWith("ball_")) {
        const idx = parseInt(id.split("_")[1], 10);
        const ball = this.cannonBalls[idx];
        if (!ball) return;
        if (this.cycling) {
          this.sound.errorBuzz();
          this._showToast("Ballast locked during cycle!", "#f27a66");
          return;
        }
        ball.loaded = !ball.loaded;
        this.moves += 1;
        this.sound.cannonThud(ball.loaded);
        this.shakeTime = 0.14;
        this.shakePower = 4.5;
        this._emitSteam(ball.x, ball.y, 7, 0, -0.8);

        const count = this._loadedBallastCount();
        if (count === TARGET_BALLAST) {
          this._showToast("Cannon ballast LEVEL at 120 kg!", "#6be8b8");
        } else if (count > TARGET_BALLAST) {
          this._showToast("Over-ballast (180 kg)! Remove 1 cannonball", "#f27a66");
        }
        this._syncHUD();
        return;
      }

      if (id === "cycleBtn") {
        if (this.sterilized || this.cycling) return;
        if (!this.gearInstalled) {
          this.sound.errorBuzz();
          this._showToast("Step missing: Fit the loose brass gear", "#f0c869");
        } else if (this._loadedTrayCount() < 3) {
          this.sound.errorBuzz();
          this._showToast(`Load all 3 sealed trays (${this._loadedTrayCount()}/3)`, "#89dce3");
        } else if (!this.doorClosed) {
          this.sound.errorBuzz();
          this._showToast("Close & clamp the autoclave door first", "#89dce3");
        } else if (!this._isBallastValid()) {
          this.sound.errorBuzz();
          this._showToast("Balance cannon ballast to 120 kg (2 shot)", "#f2a966");
        } else if (!this._isPressureValid()) {
          this.sound.errorBuzz();
          this._showToast(`Wait or tune valves into SAFE (65–75 PSI · now ${Math.round(this.currentPsi)} PSI)`, "#f27a66");
        } else if (!this._isRiggingAligned()) {
          this.sound.errorBuzz();
          this._showToast("Adjust Rigging Winch pulley to TAUT for true alignment!", "#ffd278");
        } else if (!this._areRingsAligned()) {
          this.sound.errorBuzz();
          this._showToast(`Align both steam rings to top pipe (${this._alignedRingCount()}/2)`, "#8ef2c8");
        } else {
          this.cycling = true;
          this.cycleProgress = 0;
          this.moves += 1;
          this.sound.cycleStart();
          this.shakeTime = 0.25;
          this.shakePower = 5;
          this._emitSteam(456, 250, 22, 0, -1.2);
          this._showToast("Autoclave pressurized — sterilizing sealed trays...", "#ffd97a");
          this._syncHUD();
        }
      }
    }

    _syncHUD() {
      const setChip = (el, ok, text) => {
        el.classList.toggle("done", ok);
        if (text) el.textContent = text;
      };
      const trays = this._loadedTrayCount();
      const balls = this._loadedBallastCount();
      const psi = this._computeTargetPsi();

      setChip(this.ui.chipGears, this.gearInstalled, this.gearInstalled ? "Gears OK" : "Gears");
      const rigLabel = this.rigTension === 0 ? "Rig OK" : this.rigTension < 0 ? "Rig SLACK" : "Rig STRAIN";
      setChip(this.ui.chipRig, this.rigTension === 0, rigLabel);
      const shiftTag = this.cannonShift === 0 ? "CTR" : this.cannonShift < 0 ? "PORT" : "STBD";
      setChip(this.ui.chipBallast, this._isBallastValid(), `Ballast ${balls * 60}kg · ${shiftTag}`);
      const psiVal = Math.round(this.currentPsi);
      const trend = this.psiRate > 1.2 ? "▲" : this.psiRate < -1.2 ? "▼" : "●";
      const zone = psiVal > TARGET_PSI_MAX ? "danger" : psiVal >= TARGET_PSI_MIN ? "safe" : "low";
      setChip(this.ui.chipPressure, zone === "safe", `${psiVal} PSI ${trend} ${zone.toUpperCase()}`);
      this.ui.chipPressure.classList.toggle("chip-low", zone === "low");
      this.ui.chipPressure.classList.toggle("chip-danger", zone === "danger");
      const ringCount = this._alignedRingCount();
      setChip(this.ui.chipRings, ringCount === 2, ringCount === 2 ? "Rings OK" : `Rings ${ringCount}/2`);
      const isTut = this.roomMode === "tutorial";
      this.ui.chipGears.hidden = isTut;
      this.ui.chipRig.hidden = isTut;
      this.ui.chipBallast.hidden = isTut;
      this.ui.chipRings.hidden = isTut;
      this.ui.timerWrap.hidden = isTut;
      this.ui.integrityWrap.hidden = isTut;

      const sterileCount = this._sterileTrayCount();
      const totalTrays = this.trays.length;
      const avgPct = this._averageSterilizePct();
      const trayChipTxt = sterileCount === totalTrays
        ? `Sterile ${totalTrays}/${totalTrays}`
        : avgPct > 0
          ? `Trays ${trays}/${totalTrays} · ${avgPct}%`
          : `Trays ${trays}/${totalTrays}`;
      setChip(this.ui.chipTrays, sterileCount === totalTrays || (trays === totalTrays && this.doorClosed), trayChipTxt);
      setChip(
        this.ui.chipCycle,
        this.sterilized,
        this.sterilized ? "Complete" : this.cycling ? this.cyclePhase : "Cycle"
      );

      // Countdown timer formatting & urgency styling
      const sec = Math.max(0, Math.ceil(this.timeLeft));
      const mm = String(Math.floor(sec / 60)).padStart(2, "0");
      const ss = String(sec % 60).padStart(2, "0");
      this.ui.timer.textContent = `${mm}:${ss}`;
      this.ui.timerWrap.classList.toggle("warn", sec <= 45 && sec > 15);
      this.ui.timerWrap.classList.toggle("danger", sec <= 15);

      // Hull integrity pips
      const pips = this.ui.integrity.querySelectorAll(".pip");
      pips.forEach((p, idx) => p.classList.toggle("lost", idx >= this.integrity));
      this.ui.integrity.setAttribute("aria-label", `${this.integrity} of ${MAX_INTEGRITY} boiler integrity`);
      this.ui.integrityWrap.classList.toggle("danger", this.integrity <= 1 || this.currentPsi > DANGER_PSI);
    }

    update(dt) {
      this.time += dt;
      this.env.update(dt);

      // Explicit RESTART transition state
      if (this.state === STATE.RESTART) {
        this.restartTimer -= dt;
        if (this.restartTimer <= 0) {
          this._initState();
          this._syncHUD();
          this._setState(STATE.PLAYING);
          this._showToast("Chamber reset — seals ready!", "#9fdce2");
        }
        return;
      }

      if (this.state === STATE.PLAYING) {
        this.elapsed += dt;
        if (!this.sterilized && this.roomMode === "main") {
          this.timeLeft = Math.max(0, this.timeLeft - dt);
          if (this.timeLeft <= 0) {
            this._triggerDefeat("Time expired — rising seawater flooded the hold.");
            return;
          }

          // Sustained boiler overpressure (> 80 PSI) cracks hull integrity rivets
          if (this.currentPsi > DANGER_PSI && !this.cycling) {
            this.overpressureTimer += dt;
            if (this.overpressureTimer >= OVERPRESSURE_STRIKE_SEC) {
              this.overpressureTimer = 0;
              this.integrity = Math.max(0, this.integrity - 1);
              this.shakeTime = 0.28;
              this.shakePower = 7;
              this._emitSteam(566, 224, 20, 0, -1.2);
              this.sound.errorBuzz();
              if (this.integrity <= 0) {
                this._triggerDefeat("Boiler ruptured from critical overpressure (> 80 PSI).");
                return;
              }
              this._showToast(`Hull rupture! ${this.integrity}/${MAX_INTEGRITY} left — open Valve C!`, "#f27a66");
            }
          } else {
            this.overpressureTimer = Math.max(0, this.overpressureTimer - dt * 1.6);
          }

          this._syncHUD();
        }
      }

      if (this.shakeTime > 0) {
        this.shakeTime = Math.max(0, this.shakeTime - dt);
      }

      if (this.toast) {
        this.toast.life -= dt;
        if (this.toast.life <= 0) this.toast = null;
      }

      // Smooth valve & mechanical steam-channel ring rotation
      for (const v of this.valves) {
        v.angle = lerp(v.angle, v.targetAngle, Math.min(1, dt * 11));
      }
      for (const ring of this.rings) {
        ring.angle = lerp(ring.angle, ring.targetAngle, Math.min(1, dt * 10));
      }
      this.pinionAngle = lerp(this.pinionAngle, this.pinionTargetAngle, Math.min(1, dt * 12));
      // Continuous dynamic pressure increase/decrease driven by valves, door & machine cycle phase
      this._updatePressure(dt);

      // Gradual sealed tray sterilization whenever pressure holds inside the SAFE (65–75 PSI) band
      if (this.state === STATE.PLAYING && this.doorClosed && this._areRingsAligned() && this._isPressureValid()) {
        let activeAny = false;
        for (const t of this.trays) {
          if (t.loaded && !t.sterile) {
            activeAny = true;
            const boost = this.cycling ? 1.45 : 1.0;
            t.sterilizeProgress = clamp(t.sterilizeProgress + dt * t.sterilizeRate * boost, 0, 1);
            if (t.sterilizeProgress >= 1) {
              t.sterile = true;
              const sCount = this._sterileTrayCount();
              this.sound.playTone({ type: "triangle", startFreq: 587, endFreq: 880, duration: 0.18, gain: 0.065 });
              this._emitSparkles(456, 344, "#72f5c0", 12);
              this._showToast(
                sCount === 3
                  ? "All 3 sealed trays STERILE! Ready for final CYCLE!"
                  : `${t.name} sterilized (${sCount}/3)!`,
                "#6be8b8"
              );
            }
          }
        }
        if (activeAny && Math.random() < dt * 5) {
          this._emitSteam(456, 256, 1, (Math.random() - 0.5) * 0.25, -0.9);
        }
      }

      // Loose brass gear flying onto shaft
      if (this.gearAnimating) {
        this.gearAnimT += dt * 2.4;
        if (this.gearAnimT >= 1) {
          this.gearAnimating = false;
          this.gearInstalled = true;
          this.selectedId = "door";
          this.sound.gearSnap();
          this.shakeTime = 0.16;
          this.shakePower = 4;
          this._emitSparkles(this.gearShaftPos.x, this.gearShaftPos.y, "#f0c869", 18);
          this._showToast("Gear train meshed! Autoclave door unlocked", "#6be8b8");
          this._syncHUD();
        }
      }

      // Smooth rigging catenary sag, pulley sheave spin & mechanical alignment key skew
      const targetSag = this.rigTension === 0 ? 2 : this.rigTension < 0 ? 34 : -3;
      this.rigSag = lerp(this.rigSag, targetSag, Math.min(1, dt * 7));
      const ballastSkew = (this._loadedBallastCount() - TARGET_BALLAST) * 0.04;
      const targetKeySkew = (this.rigTension * 0.28) + ballastSkew;
      this.rigKeySkew = lerp(this.rigKeySkew, targetKeySkew, Math.min(1, dt * 6));
      this.rigSheaveAngle = lerp(
        this.rigSheaveAngle,
        this.rigSheaveTargetAngle + this.cannonDrop * 0.06,
        Math.min(1, dt * 8)
      );

      // Update cycle-driven angular momentum transfer across all coupled gears
      this._updateGearMomentum(dt);

      // Live relief chimney venting proportional to Valve C opening
      if (flow.reliefLevel > 0 && Math.random() < dt * (flow.reliefLevel * 4.2)) {
        this._emitSteam(552, 66, 1, (Math.random() - 0.5) * 0.25, -1.35);
      }

      // Smooth hinged door swing
      const targetOpen = this.doorClosed ? 0 : 1;
      this.doorOpenAmt = lerp(this.doorOpenAmt, targetOpen, Math.min(1, dt * 7.5));

      // Smooth tray movement between deck rack & autoclave interior (or cursor when dragged)
      for (const t of this.trays) {
        if (this.drag && this.drag.moved && this.drag.id === `tray_${t.id}`) {
          t.animX = this.drag.x;
          t.animY = this.drag.y;
        } else {
          const tx = t.loaded ? t.slotX : t.rackX;
          const ty = t.loaded ? t.slotY : t.rackY;
          t.animX = lerp(t.animX, tx, Math.min(1, dt * 10));
          t.animY = lerp(t.animY, ty, Math.min(1, dt * 10));
        }
      }

      // Smooth cannon horizontal shift, ballast drop, live deck tilt & balance scale
      const bCount = this._loadedBallastCount();
      const targetShiftX = this.cannonShift * 26;
      this.cannonShiftX = lerp(this.cannonShiftX, targetShiftX, Math.min(1, dt * 6));
      const targetDrop = bCount * 16;
      this.cannonDrop = lerp(this.cannonDrop, targetDrop, Math.min(1, dt * 6));

      const balancedNow = this._isBallastValid();
      const swell = balancedNow ? 0 : Math.sin(this.time * 0.85) * 0.0045;
      const targetDeckTilt = clamp(
        (bCount - TARGET_BALLAST) * 0.016 + this.cannonShift * 0.014 + swell,
        -0.052,
        0.052
      );
      this.deckTilt = lerp(this.deckTilt, targetDeckTilt, Math.min(1, dt * 4.2));
      const targetTilt = clamp(targetDeckTilt * 7.5, -0.45, 0.45);
      this.scaleTilt = lerp(this.scaleTilt, targetTilt, Math.min(1, dt * 5));

      for (const b of this.cannonBalls) {
        if (this.drag && this.drag.moved && this.drag.id === `ball_${b.id}`) {
          b.x = this.drag.x;
          b.y = this.drag.y;
        } else {
          const tx = b.loaded ? 776 + this.cannonShiftX + b.slingOffsetX : b.rackX;
          const ty = b.loaded ? 391 + this.cannonDrop : b.rackY;
          b.x = lerp(b.x, tx, Math.min(1, dt * 10));
          b.y = lerp(b.y, ty, Math.min(1, dt * 10));
        }
      }

      // Overpressure steam vent warning
      if (this.currentPsi > TARGET_PSI_MAX && Math.random() < dt * 8) {
        this._emitSteam(568, 224, 1, 0, -1);
      }

      // Active Sterilization Cycle (HEAT -> HOLD -> VENT)
      if (this.cycling) {
        this.cycleProgress += dt / CYCLE_DURATION;
        const steamRate = this.cyclePhase === "VENT" ? 28 : this.cyclePhase === "HEAT" ? 18 : 11;
        if (Math.random() < dt * steamRate) {
          this._emitSteam(
            this.cyclePhase === "VENT" ? 552 : 456,
            this.cyclePhase === "VENT" ? 66 : 248,
            this.cyclePhase === "VENT" ? 3 : 2,
            (Math.random() - 0.5) * 0.45,
            this.cyclePhase === "VENT" ? -1.45 : -1.1
          );
        }
        this.shakeTime = Math.max(this.shakeTime, 0.04);
        this.shakePower = this.cyclePhase === "HEAT" ? 2.6 : 1.8;

        if (this.cycleProgress >= 1) {
          this._triggerVictory();
        }
      }

      this.cycleBtnPulse += dt * 4;

      // Update steam bursts & sparkles
      for (let i = this.steamBursts.length - 1; i >= 0; i--) {
        const s = this.steamBursts[i];
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        s.vx *= 0.96;
        s.vy *= 0.97;
        s.r += dt * 18;
        s.life -= dt;
        if (s.life <= 0) this.steamBursts.splice(i, 1);
      }

      for (let i = this.sparkles.length - 1; i >= 0; i--) {
        const sp = this.sparkles[i];
        sp.x += sp.vx * dt;
        sp.y += sp.vy * dt;
        sp.vx *= 0.93;
        sp.vy *= 0.93;
        sp.life -= dt;
        if (sp.life <= 0) this.sparkles.splice(i, 1);
      }
    }

    // ------------------------------------------------------------------
    // RENDERING
    // ------------------------------------------------------------------
    render(ctx) {
      ctx.save();
      if (this.shakeTime > 0) {
        const m = this.shakePower;
        ctx.translate((Math.random() - 0.5) * m * 2, (Math.random() - 0.5) * m * 2);
      }

      // Apply live physical deck tilt driven by shifting cannon ballast!
      ctx.save();
      ctx.translate(WORLD_W / 2, WORLD_H / 2);
      ctx.rotate(this.deckTilt);
      ctx.translate(-WORLD_W / 2, -WORLD_H / 2);

      // 1. Sunken galleon wooden interior & underwater lighting
      this.env.renderInterior(ctx);

      // 2. Interactive Puzzle Stations (Tutorial Room shows only autoclave, basic valves & 1 sealed tray)
      if (this.roomMode === "tutorial") {
        this._renderValveManifold(ctx);
        this._renderAutoclave(ctx);
        this._renderTrayRack(ctx);
      } else {
        this._renderRigging(ctx);
        this._renderValveManifold(ctx);
        this._renderGearTrain(ctx);
        this._renderCannonBallast(ctx);
        this._renderAutoclave(ctx);
        this._renderTrayRack(ctx);
        this._renderLooseGear(ctx);
      }
      this._renderSteamBursts(ctx);
      this._renderSparkles(ctx);

      // 3. Foreground depth vignette
      this.env.renderForeground(ctx);

      // 4. Diegetic drag drop-zone cue, collision bounds overlay & selection reticle
      this._renderDropZones(ctx);
      if (this.showBounds || this.engine.showDebug) {
        this._renderCollisionBounds(ctx);
      }
      this._renderSelectionReticle(ctx);
      if (this.roomMode === "tutorial" && this.state === STATE.PLAYING) {
        this._renderTutorialGuide(ctx);
      }
      ctx.restore();

      // Gravity-upright tooltips & floating feedback toast
      this._renderHoverTooltip(ctx);
      this._renderToast(ctx);

      ctx.restore();
    }

    _renderRigging(ctx) {
      const wx = this.rigWinchPos.x;
      const wy = this.rigWinchPos.y;
      const gx = 668; // center-right guide pulley sheave
      const gy = 104;
      const bx = 776; // main ballast pulley wheel
      const by = 152;
      const keyX = 456; // autoclave top alignment key pivot
      const keyY = 250;

      const tension = this.rigTension;
      const taut = tension === 0;
      const strain = tension > 0;
      const vib = strain ? Math.sin(this.time * 36) * 1.6 : 0;

      const drawRope = (x1, y1, x2, y2, sagAmt, highlight) => {
        const mx = (x1 + x2) * 0.5;
        const my = (y1 + y2) * 0.5 + sagAmt + vib;
        ctx.save();
        // Rope shadow
        ctx.strokeStyle = "rgba(0, 0, 0, 0.45)";
        ctx.lineWidth = 7;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(x1 + 2, y1 + 3);
        ctx.quadraticCurveTo(mx + 2, my + 3, x2 + 2, y2 + 3);
        ctx.stroke();

        // Main braided hemp rope
        ctx.strokeStyle = strain ? "#b05c44" : taut ? "#9b7a48" : "#6e5536";
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.quadraticCurveTo(mx, my, x2, y2);
        ctx.stroke();

        // Spiral fiber texture weave
        ctx.strokeStyle = highlight;
        ctx.lineWidth = 2;
        ctx.setLineDash([4, 6]);
        ctx.lineDashOffset = -this.rigSheaveAngle * 14;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.quadraticCurveTo(mx, my, x2, y2);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
      };

      const fiberCol = taut
        ? "rgba(114, 245, 192, 0.72)"
        : strain
          ? "rgba(255, 138, 108, 0.72)"
          : "rgba(218, 184, 126, 0.55)";

      // 1. Primary overhead rigging span: Left Winch -> Guide Sheave -> Ballast Pulley
      drawRope(wx, wy - 16, gx, gy - 12, this.rigSag * 0.9, fiberCol);
      drawRope(gx + 8, gy, bx - 8, by - 10, this.rigSag * 0.45, fiberCol);

      // 2. Diagonal alignment stay-line: Guide Sheave -> Autoclave Top Alignment Key
      drawRope(gx - 6, gy + 10, keyX, keyY, this.rigSag * 0.35, fiberCol);

      // 3. Draw spinning Guide Pulley Sheave (hanging from overhead beam at 668, 104)
      const drawSheave = (px, py, r, angle) => {
        ctx.save();
        ctx.translate(px, py);
        // Iron ceiling hanger strap
        ctx.fillStyle = "#362b22";
        ctx.fillRect(-5, -42, 10, 42);
        ctx.rotate(angle);
        ctx.fillStyle = "#7a5b32";
        ctx.strokeStyle = "#1c140c";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(0, 0, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        // Sheave spokes
        ctx.strokeStyle = "#3c2a15";
        ctx.lineWidth = 2.4;
        for (let i = 0; i < 4; i++) {
          const a = (i / 4) * Math.PI * 2;
          ctx.beginPath();
          ctx.moveTo(-Math.cos(a) * (r - 2), -Math.sin(a) * (r - 2));
          ctx.lineTo(Math.cos(a) * (r - 2), Math.sin(a) * (r - 2));
          ctx.stroke();
        }
        ctx.fillStyle = "#c9a45c";
        ctx.beginPath();
        ctx.arc(0, 0, 4.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      };
      drawSheave(gx, gy, 15, this.rigSheaveAngle);

      // 4. Interactive Left Rope Winch Drum & Cleat
      const isHovered = this.hover && this.hover.id === "rigWinch";
      ctx.save();
      ctx.translate(wx, wy);

      // Mounting oak timber bracket
      ctx.fillStyle = "#362619";
      ctx.strokeStyle = "#160f09";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(-24, -22, 48, 48, 8);
      ctx.fill();
      ctx.stroke();

      if (isHovered) {
        ctx.strokeStyle = "rgba(255, 232, 138, 0.9)";
        ctx.lineWidth = 2.8;
        ctx.beginPath();
        ctx.arc(0, 0, 26, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Wrapped rope coil drum
      ctx.save();
      ctx.rotate(this.rigSheaveAngle);
      ctx.fillStyle = taut ? "#6ccfa4" : strain ? "#b85c42" : "#9c7840";
      ctx.strokeStyle = "#1f160d";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, 19, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Winch crank handles
      ctx.strokeStyle = "#e8cb84";
      ctx.lineWidth = 3;
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * 6, Math.sin(a) * 6);
        ctx.lineTo(Math.cos(a) * 21, Math.sin(a) * 21);
        ctx.stroke();
      }
      ctx.restore();

      ctx.fillStyle = "#2b1d0c";
      ctx.beginPath();
      ctx.arc(0, 0, 5.5, 0, Math.PI * 2);
      ctx.fill();

      // Engraved tension readout badge under winch
      const lbl = taut ? "TAUT" : strain ? "STRAIN" : "SLACK";
      ctx.fillStyle = "rgba(6, 18, 24, 0.9)";
      ctx.strokeStyle = taut ? "#6df7c0" : strain ? "#ff8864" : "#ffd278";
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.roundRect(-27, 26, 54, 16, 5);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = taut ? "#6df7c0" : strain ? "#ff9275" : "#ffd278";
      ctx.font = "700 9px Inter, system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(lbl, 0, 34);
      ctx.restore();
    }

    _renderValveManifold(ctx) {
      const flow = this._getSteamFlow();
      const psi = flow.totalPsi;
      const valid = this._isPressureValid();
      const hot = psi > TARGET_PSI_MAX;
      const pipeColor = hot ? "#f06a52" : valid ? "#58dfb2" : "#67c8d6";

      const drawLivePipe = (x1, y1, x2, y2, thickness, material, flowSpeed, flowColor, reverseDir = false) => {
        ctx.save();
        ctx.lineCap = "round";
        // Shadow
        ctx.strokeStyle = "rgba(0,0,0,0.52)";
        ctx.lineWidth = thickness + 5;
        ctx.beginPath();
        ctx.moveTo(x1 + 2, y1 + 3);
        ctx.lineTo(x2 + 2, y2 + 3);
        ctx.stroke();

        // Metallic pipe wall
        const horiz = Math.abs(y2 - y1) < Math.abs(x2 - x1);
        const grad = horiz
          ? ctx.createLinearGradient(0, y1 - thickness / 2, 0, y1 + thickness / 2)
          : ctx.createLinearGradient(x1 - thickness / 2, 0, x1 + thickness / 2, 0);
        if (material === "iron") {
          grad.addColorStop(0, "#1c2022");
          grad.addColorStop(0.35, "#6b6157");
          grad.addColorStop(0.7, "#392921");
          grad.addColorStop(1, "#161210");
        } else {
          grad.addColorStop(0, "#243b36");
          grad.addColorStop(0.35, "#b47c4b");
          grad.addColorStop(0.7, "#5e3620");
          grad.addColorStop(1, "#1e120c");
        }
        ctx.strokeStyle = grad;
        ctx.lineWidth = thickness;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();

        // Inner sight-glass steam flow streak
        if (flowSpeed > 0) {
          ctx.strokeStyle = flowColor;
          ctx.lineWidth = Math.max(2.5, thickness * 0.28);
          ctx.setLineDash([7, 9]);
          ctx.lineDashOffset = (reverseDir ? 1 : -1) * this.time * flowSpeed;
          ctx.beginPath();
          ctx.moveTo(x1, y1);
          ctx.lineTo(x2, y2);
          ctx.stroke();
          ctx.setLineDash([]);
        }
        ctx.restore();
      };

      ctx.save();

      // 1. Overhead Relief Chimney Stack & side branches (Main Hold only)
      if (this.roomMode !== "tutorial") {
        drawLivePipe(552, 118, 552, 64, 15, "iron", flow.reliefLevel * 38, "rgba(182, 240, 250, 0.85)", true);
        ctx.fillStyle = "#8a683a";
        ctx.strokeStyle = "#1c150e";
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.roundRect(540, 58, 24, 9, 3);
        ctx.fill();
        ctx.stroke();

        // 2. Branch Pipe: Valve A -> Left Brass Gear Train Drive Cylinder
        drawLivePipe(232, 228, 205, 228, 12, "copper", flow.intakeLevel * 30, "rgba(255, 214, 118, 0.8)", false);
        drawLivePipe(205, 228, 205, 264, 12, "copper", flow.intakeLevel * 34, "rgba(255, 214, 118, 0.8)", false);

        // 3. Branch Pipe: Valve C -> Right Cannon Ballast Auxiliary Bleed Line
        drawLivePipe(552, 228, 716, 228, 10, "iron", flow.reliefLevel * 28, "rgba(130, 226, 240, 0.72)", false);
      }

      // 4. Vertical feed pipes from upper header (y=118) down through each valve
      for (const v of this.valves) {
        const isRelief = v.id === "valveC";
        const spd = v.state > 0 ? 28 + v.state * 28 : 0;
        const col = isRelief ? "rgba(156, 236, 250, 0.82)" : `${pipeColor}d0`;
        drawLivePipe(v.x, 118, v.x, 228, 14, "copper", spd, col, isRelief);
      }

      // 5. Horizontal main collector manifold running across to autoclave dome
      drawLivePipe(222, 228, 562, 228, 15, "iron", psi > BASE_PSI ? 22 + psi * 0.65 : 0, `${pipeColor}b8`, false);

      // 6. Autoclave top high-pressure dome drop pipe
      drawLivePipe(456, 228, 456, 258, 18, "iron", psi > BASE_PSI ? 30 + psi * 0.75 : 0, `${pipeColor}dd`, false);

      // 7. Inline brass-framed glass sight-windows between valves (zero pipe overlap)
      const drawSightWindow = (wx, ww, fillFrac, col) => {
        ctx.fillStyle = "rgba(8, 20, 26, 0.85)";
        ctx.strokeStyle = "#9c783f";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.roundRect(wx, 221, ww, 14, 4);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = col;
        ctx.globalAlpha = 0.35 + fillFrac * 0.55;
        ctx.fillRect(wx + 4, 224, Math.max(3, (ww - 8) * clamp(fillFrac, 0, 1)), 8);
        ctx.globalAlpha = 1;
      };
      drawSightWindow(258, 108, psi / 100, pipeColor);
      drawSightWindow(478, 54, flow.reliefLevel / 2, flow.reliefLevel > 0 ? "#7ee2f2" : "#3a565e");

      // Render 3 interactive handwheel valves with diegetic position arcs
      for (const v of this.valves) {
        const isHovered = this.hover && this.hover.id === v.id;
        ctx.save();
        ctx.translate(v.x, v.y);

        // 3 engraved position pips around valve rim (0 = off, 1 = half, 2 = max/vent)
        for (let i = 0; i < 3; i++) {
          const a = -Math.PI / 2 + i * ((Math.PI * 2) / 3);
          const px = Math.cos(a) * (v.r + 10);
          const py = Math.sin(a) * (v.r + 10);
          ctx.fillStyle = i <= v.state && v.state > 0
            ? (v.id === "valveC" ? "#7ce4f2" : "#ffcb66")
            : i === 0 && v.state === 0
              ? "#9eb2b8"
              : "rgba(120, 148, 156, 0.25)";
          ctx.beginPath();
          ctx.arc(px, py, i === v.state ? 4.2 : 2.6, 0, Math.PI * 2);
          ctx.fill();
        }

        if (isHovered) {
          ctx.strokeStyle = "rgba(255, 228, 138, 0.85)";
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.arc(0, 0, v.r + 7, 0, Math.PI * 2);
          ctx.stroke();
        }

        // Rotating spoked valve wheel
        ctx.save();
        ctx.rotate(v.angle);
        ctx.strokeStyle = "rgba(0,0,0,0.5)";
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.arc(2, 3, v.r, 0, Math.PI * 2);
        ctx.stroke();

        ctx.strokeStyle = v.color;
        ctx.lineWidth = 5.5;
        ctx.beginPath();
        ctx.arc(0, 0, v.r, 0, Math.PI * 2);
        ctx.stroke();

        for (let i = 0; i < 3; i++) {
          const a = (i / 3) * Math.PI * 2 - Math.PI / 2;
          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.lineTo(Math.cos(a) * v.r, Math.sin(a) * v.r);
          ctx.stroke();
        }

        // Brass pointer tab
        ctx.fillStyle = "#f2cf7c";
        ctx.beginPath();
        ctx.arc(0, -v.r, 4.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        // Center brass nut
        ctx.fillStyle = "#c89d4f";
        ctx.strokeStyle = "#2b1d0c";
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(0, 0, 7, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        // Crisp engraved value + flow direction badge underneath wheel
        const val = v.values[v.state];
        const arrow = v.state === 0 ? "■" : v.id === "valveC" ? "↑" : "↓";
        const txt = val > 0 ? `${arrow} +${val}` : val < 0 ? `${arrow} ${val}` : "OFF";
        ctx.fillStyle = "rgba(8, 22, 28, 0.9)";
        ctx.strokeStyle = v.state > 0 ? "rgba(232, 198, 122, 0.72)" : "rgba(120, 152, 160, 0.35)";
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.roundRect(-27, v.r + 6, 54, 17, 5);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = val > 0 ? "#ffd97d" : val < 0 ? "#7ee2f2" : "#9fb2b8";
        ctx.font = "700 9.5px Inter, system-ui, sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(txt, 0, v.r + 14.5);

        ctx.restore();
      }
      ctx.restore();
    }

    _drawToothedGear(ctx, x, y, radius, teeth, angle, color, rimColor) {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(angle);

      // Shadow
      ctx.fillStyle = "rgba(0,0,0,0.45)";
      ctx.beginPath();
      ctx.arc(2, 4, radius + 3, 0, Math.PI * 2);
      ctx.fill();

      const outerR = radius + 6;
      const innerR = radius - 3;
      ctx.fillStyle = color;
      ctx.strokeStyle = "#24190c";
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      for (let i = 0; i < teeth; i++) {
        const a0 = (i / teeth) * Math.PI * 2;
        const a1 = a0 + (0.28 / teeth) * Math.PI * 2;
        const a2 = a0 + (0.5 / teeth) * Math.PI * 2;
        const a3 = a0 + (0.78 / teeth) * Math.PI * 2;
        if (i === 0) ctx.moveTo(Math.cos(a0) * innerR, Math.sin(a0) * innerR);
        else ctx.lineTo(Math.cos(a0) * innerR, Math.sin(a0) * innerR);
        ctx.lineTo(Math.cos(a1) * outerR, Math.sin(a1) * outerR);
        ctx.lineTo(Math.cos(a2) * outerR, Math.sin(a2) * outerR);
        ctx.lineTo(Math.cos(a3) * innerR, Math.sin(a3) * innerR);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Inner web cutouts
      ctx.fillStyle = "#1d2224";
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2;
        ctx.beginPath();
        ctx.arc(Math.cos(a) * (radius * 0.52), Math.sin(a) * (radius * 0.52), radius * 0.19, 0, Math.PI * 2);
        ctx.fill();
      }

      // Hub
      ctx.fillStyle = rimColor;
      ctx.beginPath();
      ctx.arc(0, 0, radius * 0.25, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    _renderGearTrain(ctx) {
      ctx.save();
      // Bolted iron gear mounting plate
      ctx.fillStyle = "rgba(4, 10, 14, 0.58)";
      ctx.beginPath();
      ctx.roundRect(114, 266, 190, 128, 14);
      ctx.fill();

      const plate = ctx.createLinearGradient(0, 260, 0, 392);
      plate.addColorStop(0, "#3a322c");
      plate.addColorStop(1, "#1e1a18");
      ctx.fillStyle = plate;
      ctx.strokeStyle = "#6e5132";
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.roundRect(110, 262, 190, 128, 14);
      ctx.fill();
      ctx.stroke();

      // Horizontal drive rod linking output gear right into autoclave door lock & coupling pinion
      ctx.fillStyle = this.gearInstalled ? "#66d9a8" : "#704a34";
      ctx.fillRect(284, 321, 64, 10);
      ctx.strokeStyle = "#1e150e";
      ctx.lineWidth = 1.5;
      ctx.strokeRect(284, 321, 64, 10);

      // Travelling momentum transfer wave along drive rod when torque cascades
      if (this.gearInstalled && Math.abs(this.gearMom.outVel) > 0.3) {
        const px = 286 + this.gearMom.pulsePhase * 56;
        const pCol = this.gearMom.outVel < -0.4
          ? "rgba(126, 230, 245, 0.9)"
          : this.cyclePhase === "HEAT"
            ? "rgba(255, 212, 102, 0.95)"
            : "rgba(114, 245, 192, 0.9)";
        ctx.fillStyle = pCol;
        ctx.beginPath();
        ctx.roundRect(px - 6, 322, 12, 8, 3);
        ctx.fill();
      }

      // Left Drive Gear (real angular momentum)
      this._drawToothedGear(ctx, 158, 326, 30, 12, this.gearMom.driveAngle, "#a67936", "#d8b468");

      // Right Output Gear (real cascaded angular momentum)
      this._drawToothedGear(ctx, 262, 326, 26, 10, this.gearMom.outAngle, "#8f6a33", "#c8a356");

      // Center Shaft (empty or filled with snapped pinion)
      if (this.gearInstalled) {
        this._drawToothedGear(ctx, 212, 326, 22, 9, this.gearMom.midAngle, "#d8ac54", "#ffe08c");
      } else {
        const pulse = 0.45 + 0.55 * Math.sin(this.time * 4.5);
        ctx.strokeStyle = `rgba(240, 200, 105, ${pulse.toFixed(3)})`;
        ctx.lineWidth = 2.2;
        ctx.setLineDash([6, 5]);
        ctx.beginPath();
        ctx.arc(212, 326, 24, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.fillStyle = "#5a4632";
        ctx.beginPath();
        ctx.arc(212, 326, 7, 0, Math.PI * 2);
        ctx.fill();
      }

      // Plate title label
      ctx.fillStyle = this.gearInstalled ? "#76e8ba" : "#d8bc7f";
      ctx.font = "700 10px Inter, system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(this.gearInstalled ? "LOCK DRIVE: ENGAGED" : "LOCK DRIVE: MISSING GEAR", 205, 282);

      // Live momentum / RPM transfer readout along bottom of gear plate
      const rpm = Math.round(Math.abs(this.gearMom.outVel) * 14);
      const dirTxt = this.gearMom.outVel < -0.5 ? "REV ▼" : this.gearMom.outVel > 0.5 ? "FWD ▲" : "IDLE";
      const badgeTxt = !this.gearInstalled
        ? "NO TRANSFER"
        : this.cycling
          ? `${this.cyclePhase} · ${dirTxt} ${rpm} RPM`
          : `${this.ringsCoupled ? "COUPLED" : "ISOLATED"} · ${rpm} RPM`;
      ctx.fillStyle = "rgba(6, 18, 24, 0.88)";
      ctx.beginPath();
      ctx.roundRect(132, 367, 146, 17, 5);
      ctx.fill();
      ctx.fillStyle = !this.gearInstalled
        ? "#b8a074"
        : this.gearMom.outVel < -0.5
          ? "#7ee2f2"
          : this.cyclePhase === "HEAT"
            ? "#ffd266"
            : "#6df7c0";
      ctx.font = "700 9px Inter, system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(badgeTxt, 205, 375.5);

      ctx.restore();
    }

    _renderLooseGear(ctx) {
      if (this.gearInstalled) return;

      let gx = this.looseGearPos.x;
      let gy = this.looseGearPos.y;
      let rot = this.looseGearAngle + Math.sin(this.time * 1.4) * 0.06;

      if (this.drag && this.drag.moved && this.drag.id === "looseGear") {
        gx = this.drag.x;
        gy = this.drag.y;
        rot += this.time * 1.8;
      } else if (this.gearAnimating) {
        const t = clamp(this.gearAnimT, 0, 1);
        const ease = 1 - Math.pow(1 - t, 3);
        gx = lerp(this.looseGearPos.x, this.gearShaftPos.x, ease);
        gy = lerp(this.looseGearPos.y, this.gearShaftPos.y, ease) - Math.sin(t * Math.PI) * 70;
        rot = t * Math.PI * 2;
      }

      const isHovered = this.hover && this.hover.id === "looseGear";
      if (!this.gearAnimating) {
        // Subtle pulsing discovery ring on wooden deck
        const pulse = 0.3 + 0.35 * Math.sin(this.time * 3.8);
        ctx.strokeStyle = isHovered ? "rgba(255, 232, 138, 0.95)" : `rgba(240, 200, 105, ${pulse.toFixed(3)})`;
        ctx.lineWidth = isHovered ? 3 : 2;
        ctx.beginPath();
        ctx.arc(gx, gy, 31 + (isHovered ? 2 : Math.sin(this.time * 3.8) * 3), 0, Math.PI * 2);
        ctx.stroke();
      }

      this._drawToothedGear(ctx, gx, gy, 22, 9, rot, "#e0b356", "#ffe396");
    }

    _renderAutoclave(ctx) {
      const x = 342;
      const y = 256;
      const w = 256;
      const h = 160;
      const cx = 456;
      const cy = 344;

      ctx.save();
      // Heavy ground shadow
      ctx.fillStyle = "rgba(2, 8, 12, 0.65)";
      ctx.beginPath();
      ctx.ellipse(x + w * 0.5, y + h + 14, w * 0.54, 18, 0, 0, Math.PI * 2);
      ctx.fill();

      // Heavy bolted oak cradle feet
      ctx.fillStyle = "#2d2015";
      ctx.strokeStyle = "#120c08";
      ctx.lineWidth = 2;
      ctx.fillRect(x + 28, y + h - 8, 36, 22);
      ctx.strokeRect(x + 28, y + h - 8, 36, 22);
      ctx.fillRect(x + w - 64, y + h - 8, 36, 22);
      ctx.strokeRect(x + w - 64, y + h - 8, 36, 22);

      // Main cylindrical autoclave steel/brass body
      const body = ctx.createLinearGradient(0, y, 0, y + h);
      body.addColorStop(0, "#313c3e");
      body.addColorStop(0.18, "#6f5d47");
      body.addColorStop(0.45, "#463729");
      body.addColorStop(0.82, "#241c17");
      body.addColorStop(1, "#14100d");
      ctx.fillStyle = body;
      ctx.strokeStyle = "#8f6b3c";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, 26);
      ctx.fill();
      ctx.stroke();

      // Riveted outer brass frame seam
      for (let rx = x + 28; rx <= x + w - 28; rx += 32) {
        ctx.fillStyle = "#b79150";
        ctx.beginPath();
        ctx.arc(rx, y + 10, 2.2, 0, Math.PI * 2);
        ctx.arc(rx, y + h - 10, 2.2, 0, Math.PI * 2);
        ctx.fill();
      }

      // 3 Status Indicator Lamps across top-left bezel
      const lamps = [
        { label: "GEAR", ok: this.gearInstalled, lx: x + 36 },
        { label: "BAL", ok: this._isBallastValid(), lx: x + 80 },
        { label: "PSI", ok: this._isPressureValid(), lx: x + 124 }
      ];
      for (const lp of lamps) {
        ctx.fillStyle = lp.ok ? "#5af0b4" : "#b83d32";
        ctx.beginPath();
        ctx.arc(lp.lx, y + 26, 6, 0, Math.PI * 2);
        ctx.fill();
        if (lp.ok) {
          ctx.fillStyle = "rgba(90, 240, 180, 0.35)";
          ctx.beginPath();
          ctx.arc(lp.lx, y + 26, 12, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.strokeStyle = "#1b140d";
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(lp.lx, y + 26, 6, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = "#d9cba8";
        ctx.font = "700 8px Inter, system-ui, sans-serif";
        ctx.textAlign = "center";
        ctx.fillText(lp.label, lp.lx, y + 40);
      }

      // Mounted Brass Pressure Gauge (right shoulder of autoclave — zero overlap with valves or cycle button)
      this._renderPressureGauge(ctx, 628, 282, 34);

      // Recessed Autoclave Chamber interior behind door
      ctx.fillStyle = "#08141a";
      ctx.beginPath();
      ctx.arc(cx, cy, 62, 0, Math.PI * 2);
      ctx.fill();

      // Warm boiling chamber glow when cycling / sterilized
      if (this.cycling || this.sterilized) {
        const gCol = this.sterilized ? "rgba(86, 242, 182, 0.42)" : "rgba(255, 190, 74, 0.5)";
        const chGlow = ctx.createRadialGradient(cx, cy, 8, cx, cy, 62);
        chGlow.addColorStop(0, gCol);
        chGlow.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = chGlow;
        ctx.beginPath();
        ctx.arc(cx, cy, 62, 0, Math.PI * 2);
        ctx.fill();
      }

      // Internal stainless tray shelf bar
      ctx.fillStyle = "#4d595c";
      ctx.fillRect(cx - 56, cy + 20, 112, 6);

      // Render loaded trays INSIDE the chamber!
      for (const t of this.trays) {
        if (t.loaded) {
          this._drawSingleTray(ctx, t, true);
        }
      }

      // Hinged circular autoclave door (compresses horizontally on left hinge when swinging open!)
      ctx.save();
      const hingeX = cx - 64;
      const scaleX = lerp(1, -0.26, this.doorOpenAmt);
      ctx.translate(hingeX, cy);
      ctx.scale(scaleX, 1);
      ctx.translate(64, 0);

      const isDoorHovered = this.hover && this.hover.id === "door";
      const doorGrad = ctx.createRadialGradient(-16, -18, 6, 0, 0, 62);
      doorGrad.addColorStop(0, "#d4ad64");
      doorGrad.addColorStop(0.5, "#7e5e32");
      doorGrad.addColorStop(1, "#332518");
      ctx.fillStyle = doorGrad;
      ctx.strokeStyle = isDoorHovered ? "#fff0a8" : "#1f160d";
      ctx.lineWidth = isDoorHovered ? 3.5 : 2.5;
      ctx.beginPath();
      ctx.arc(0, 0, 59, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Door rivets
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2;
        ctx.fillStyle = "#e8cb84";
        ctx.beginPath();
        ctx.arc(Math.cos(a) * 49, Math.sin(a) * 49, 2.4, 0, Math.PI * 2);
        ctx.fill();
      }

      // Center glass inspection viewport on door
      const sterilizingNow = this._isSterilizingActive();
      const vpCol = this.sterilized || this._sterileTrayCount() === 3
        ? "#72f5c0"
        : this.cycling || sterilizingNow
          ? "#ffcf66"
          : "#226878";
      const vpGlow = ctx.createRadialGradient(-5, -5, 2, 0, 0, 26);
      vpGlow.addColorStop(0, this.cycling || this.sterilized || sterilizingNow ? "#ffffff" : "#62c8d8");
      vpGlow.addColorStop(0.6, vpCol);
      vpGlow.addColorStop(1, "#0b222a");
      ctx.fillStyle = vpGlow;
      ctx.beginPath();
      ctx.arc(0, 0, 26, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#3f2e1c";
      ctx.lineWidth = 4;
      ctx.stroke();

      // Live 3-tray sterilization progress bars visible inside closed viewport glass
      if (!this.cycling && this.doorClosed && this._loadedTrayCount() > 0) {
        this.trays.forEach((t, idx) => {
          if (!t.loaded) return;
          const by = -9 + idx * 8;
          ctx.fillStyle = "rgba(6, 18, 22, 0.72)";
          ctx.fillRect(-15, by, 30, 5);
          ctx.fillStyle = t.sterile ? "#6df7c0" : sterilizingNow ? "#ffd266" : "#89a8ad";
          ctx.fillRect(-15, by, 30 * clamp(t.sterilizeProgress, 0, 1), 5);
        });
      }

      // Sterilization cycle circular progress arc & active phase label
      if (this.cycling) {
        ctx.strokeStyle = this.cyclePhase === "VENT" ? "#7ee2f2" : this.cyclePhase === "HOLD" ? "#6df7c0" : "#ffe28a";
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.arc(0, 0, 34, -Math.PI / 2, -Math.PI / 2 + this.cycleProgress * Math.PI * 2);
        ctx.stroke();

        ctx.fillStyle = "#081c24";
        ctx.fillRect(-19, -8, 38, 16);
        ctx.fillStyle = this.cyclePhase === "VENT" ? "#8ce8f8" : this.cyclePhase === "HOLD" ? "#76f7c2" : "#ffdb85";
        ctx.font = "800 8px Inter, system-ui, sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(this.cyclePhase, 0, 0);
      }

      // Rotating spoked brass handwheel clamp bezel around viewport
      ctx.save();
      ctx.rotate(this.doorWheelAngle);
      ctx.strokeStyle = "#c99f54";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 0, 42, 0, Math.PI * 2);
      ctx.stroke();
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * 29, Math.sin(a) * 29);
        ctx.lineTo(Math.cos(a) * 46, Math.sin(a) * 46);
        ctx.stroke();
      }
      ctx.restore();
      ctx.restore();

      // Outer concentric rotatable brass steam-channel rings (Main Hold only; clean brass rim in Tutorial Room)
      if (this.roomMode === "tutorial") {
        ctx.strokeStyle = "#b58d48";
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.arc(cx, cy, 64, 0, Math.PI * 2);
        ctx.stroke();
      } else {
        this._renderChannelRings(ctx, cx, cy);
      }

      // CYCLE Start Plunger Button (shifted right for clean ring clearance)
      const ready = this._isReadyToCycle();
      const btnHover = this.hover && this.hover.id === "cycleBtn";
      const btnPulse = 0.5 + 0.5 * Math.sin(this.cycleBtnPulse);

      if (ready) {
        ctx.fillStyle = `rgba(90, 240, 180, ${(0.28 + btnPulse * 0.34).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(574, 358, 27, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = this.sterilized ? "#34c78d" : ready ? "#5af0b4" : this.cycling ? "#e0a538" : "#5c4636";
      ctx.strokeStyle = btnHover ? "#ffffff" : "#22180e";
      ctx.lineWidth = btnHover ? 3 : 2;
      ctx.beginPath();
      ctx.arc(574, 358, 19, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = ready || this.sterilized ? "#082419" : "#efe0be";
      ctx.font = "800 8.5px Inter, system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(this.sterilized ? "DONE" : this.cycling ? this.cyclePhase : "CYCLE", 574, 358);

      ctx.restore();
    }

    _renderChannelRings(ctx, cx, cy) {
      const bothAligned = this._areRingsAligned();

      ctx.save();
      for (const ring of this.rings) {
        const hovered = this.hover && this.hover.id === ring.id;
        const selected = this.inputMode === "keyboard" && this.selectedId === ring.id;
        const aligned = ring.state === 0;

        // Engraved dark brass ring groove
        ctx.strokeStyle = "#18120c";
        ctx.lineWidth = 12;
        ctx.beginPath();
        ctx.arc(cx, cy, ring.radius, 0, Math.PI * 2);
        ctx.stroke();

        // Main rotatable brass ring body
        ctx.strokeStyle = hovered || selected
          ? "#ffe8a0"
          : aligned
            ? "#55c79e"
            : "#9c7840";
        ctx.lineWidth = 9;
        ctx.beginPath();
        ctx.arc(cx, cy, ring.radius, 0, Math.PI * 2);
        ctx.stroke();

        // Subtle interlocking gear teeth around the mated inner/outer edges
        const teethCount = ring.id === "outerRing" ? 28 : 24;
        const toothDir = ring.id === "outerRing" ? -1 : 1;
        const kick = ring.id === "outerRing" ? this.gearMom.ringKick : -this.gearMom.ringKick;
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(ring.angle + kick);
        ctx.strokeStyle = aligned ? "#72f5c0" : "#6e5128";
        ctx.lineWidth = 2;
        for (let t = 0; t < teethCount; t++) {
          const a = (t / teethCount) * Math.PI * 2;
          const r0 = ring.radius + toothDir * 4.5;
          const r1 = ring.radius + toothDir * 6.8;
          ctx.beginPath();
          ctx.moveTo(Math.cos(a) * r0, Math.sin(a) * r0);
          ctx.lineTo(Math.cos(a) * r1, Math.sin(a) * r1);
          ctx.stroke();
        }
        ctx.restore();

        // Rotating engraved steam channel notch & directional rivets
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(ring.angle);

        // Open steam channel slot pointing up (-PI/2) when ring.angle === 0
        ctx.strokeStyle = "#0a1c22";
        ctx.lineWidth = 10;
        ctx.beginPath();
        ctx.arc(0, 0, ring.radius, -Math.PI / 2 - 0.16, -Math.PI / 2 + 0.16);
        ctx.stroke();

        // Glowing internal channel bridge line
        ctx.strokeStyle = aligned ? "#6df7c0" : "#ffcb66";
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.moveTo(0, -(ring.radius - 5));
        ctx.lineTo(0, -(ring.radius + 5));
        ctx.stroke();

        // Decorative brass grip rivets opposite and flanking the channel
        for (let i = 1; i < 4; i++) {
          const a = -Math.PI / 2 + i * (Math.PI * 0.5);
          ctx.fillStyle = "#3a2815";
          ctx.beginPath();
          ctx.arc(Math.cos(a) * ring.radius, Math.sin(a) * ring.radius, 2.5, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }

      // Interlocking Brass Coupling Pinion Gear visually meshing both concentric rings
      const pinOffset = this.ringsCoupled ? 0 : 7;
      const pinX = cx + 52 + pinOffset;
      const pinY = cy + 52 + pinOffset;
      const pinHover = this.hover && this.hover.id === "ringPinion";
      if (pinHover) {
        ctx.strokeStyle = "rgba(255, 232, 138, 0.9)";
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(pinX, pinY, 17, 0, Math.PI * 2);
        ctx.stroke();
      }
      this._drawToothedGear(
        ctx,
        pinX,
        pinY,
        9.5,
        8,
        this.pinionAngle + this.gearMom.pinionSpin,
        this.ringsCoupled ? "#e0b65c" : "#6d6052",
        this.ringsCoupled ? "#6df7c0" : "#b89c72"
      );

      // Alignment key chevron driven directly by overhead ropes, pulleys & rigging tension!
      const rigOk = this._isRiggingAligned();
      ctx.save();
      ctx.translate(cx, cy - 95);
      ctx.rotate(this.rigKeySkew);
      ctx.fillStyle = bothAligned ? "#6df7c0" : !rigOk ? "#ff8864" : "#ffd278";
      ctx.strokeStyle = "#181108";
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(-8, 0);
      ctx.lineTo(8, 0);
      ctx.lineTo(0, 12);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      // Live glowing steam stream piercing through both aligned channel slots!
      if (bothAligned) {
        ctx.strokeStyle = "rgba(114, 245, 192, 0.85)";
        ctx.lineWidth = 4;
        ctx.setLineDash([5, 5]);
        ctx.lineDashOffset = -this.time * 42;
        ctx.beginPath();
        ctx.moveTo(cx, cy - 94);
        ctx.lineTo(cx, cy - 58);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      ctx.restore();
    }

    _getPressureZone(psi) {
      if (psi > TARGET_PSI_MAX) return { name: "DANGER", color: "#ff725e", arc: "#d93c2f" };
      if (psi >= TARGET_PSI_MIN) return { name: "SAFE", color: "#68f0b8", arc: "#26cf84" };
      return { name: "LOW", color: "#76d4e6", arc: "#2f9cb8" };
    }

    _renderPressureGauge(ctx, cx, cy, r) {
      const targetPsi = this.currentPsi;
      const trend = this.psiRate > 1.2 ? "▲" : this.psiRate < -1.2 ? "▼" : "●";
      const zone = this._getPressureZone(targetPsi);
      const critical = targetPsi > DANGER_PSI;
      const pulse = 0.5 + 0.5 * Math.sin(this.time * (critical ? 9 : 3.5));

      ctx.save();

      // Live iron riser bracket linking autoclave body to pressure gauge
      ctx.strokeStyle = "#5a4632";
      ctx.lineWidth = 10;
      ctx.beginPath();
      ctx.moveTo(592, 294);
      ctx.lineTo(628, 294);
      ctx.lineTo(628, 282);
      ctx.stroke();

      // Active state aura behind gauge bezel
      const auraAlpha = zone.name === "DANGER" ? 0.28 + pulse * 0.28 : zone.name === "SAFE" ? 0.24 : 0.14;
      const aura = ctx.createRadialGradient(cx, cy, r * 0.7, cx, cy, r + 18);
      aura.addColorStop(0, zone.name === "DANGER"
        ? `rgba(240, 82, 62, ${auraAlpha.toFixed(3)})`
        : zone.name === "SAFE"
          ? `rgba(74, 240, 174, ${auraAlpha.toFixed(3)})`
          : `rgba(82, 198, 224, ${auraAlpha.toFixed(3)})`);
      aura.addColorStop(1, "rgba(0, 0, 0, 0)");
      ctx.fillStyle = aura;
      ctx.beginPath();
      ctx.arc(cx, cy, r + 18, 0, Math.PI * 2);
      ctx.fill();

      // Brass instrument bezel with rivets
      ctx.fillStyle = "#b58d48";
      ctx.strokeStyle = critical ? "#ff6852" : "#1d150c";
      ctx.lineWidth = critical ? 3 : 2.5;
      ctx.beginPath();
      ctx.arc(cx, cy, r + 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 - Math.PI / 2;
        ctx.fillStyle = "#e6ca86";
        ctx.beginPath();
        ctx.arc(cx + Math.cos(a) * (r + 2.5), cy + Math.sin(a) * (r + 2.5), 1.4, 0, Math.PI * 2);
        ctx.fill();
      }

      // Aged parchment dial face
      const face = ctx.createRadialGradient(cx - 4, cy - 6, 3, cx, cy, r);
      face.addColorStop(0, "#ede6cc");
      face.addColorStop(0.8, "#c2b898");
      face.addColorStop(1, "#7c745a");
      ctx.fillStyle = face;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();

      // Arc angles: 0 PSI at 0.78*PI, 100 PSI at 2.22*PI (sweep = 1.44*PI)
      const valToAng = (v) => Math.PI * 0.78 + (clamp(v, 0, 100) / 100) * Math.PI * 1.44;
      const arcR = r - 7;

      // 1. LOW zone arc (0–65 PSI) — cool cyan/blue
      ctx.strokeStyle = "#2f9cb8";
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.arc(cx, cy, arcR, valToAng(0), valToAng(TARGET_PSI_MIN));
      ctx.stroke();

      // 2. SAFE zone arc (65–75 PSI) — bright emerald target window
      ctx.strokeStyle = "#26cf84";
      ctx.lineWidth = 8.5;
      ctx.beginPath();
      ctx.arc(cx, cy, arcR, valToAng(TARGET_PSI_MIN), valToAng(TARGET_PSI_MAX));
      ctx.stroke();

      // 3. DANGER zone arc (75–100 PSI) — crimson warning
      ctx.strokeStyle = "#d93c2f";
      ctx.lineWidth = 7.5;
      ctx.beginPath();
      ctx.arc(cx, cy, arcR, valToAng(TARGET_PSI_MAX), valToAng(100));
      ctx.stroke();

      // Optional live boiler-rupture countdown arc when > 80 PSI
      if (critical && this.overpressureTimer > 0) {
        const frac = clamp(this.overpressureTimer / OVERPRESSURE_STRIKE_SEC, 0, 1);
        ctx.strokeStyle = "#ff2b2b";
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        ctx.arc(cx, cy, r + 8.5, -Math.PI / 2, -Math.PI / 2 + frac * Math.PI * 2);
        ctx.stroke();
      }

      // Tick marks & crisp numeric scale labels
      ctx.strokeStyle = "#231c15";
      ctx.fillStyle = "#2a2219";
      ctx.font = "700 6.5px Inter, system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      for (let v = 0; v <= 100; v += 10) {
        const a = valToAng(v);
        const isMajor = v === 0 || v === 50 || v === 70 || v === 100;
        ctx.lineWidth = isMajor ? 1.8 : 1.1;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * (r - 12), cy + Math.sin(a) * (r - 12));
        ctx.lineTo(cx + Math.cos(a) * (r - 3), cy + Math.sin(a) * (r - 3));
        ctx.stroke();
        if (isMajor) {
          ctx.fillText(String(v), cx + Math.cos(a) * (r - 18), cy + Math.sin(a) * (r - 18));
        }
      }

      // Subtle inner label
      ctx.fillStyle = "#4d4333";
      ctx.font = "700 6px Inter, system-ui, sans-serif";
      ctx.fillText("PSI", cx, cy + 12);

      // Live spring-damped needle with subtle pressure vibration
      const jitter = this.cycling
        ? Math.sin(this.time * 28) * 1.4
        : critical
          ? Math.sin(this.time * 26) * 2.2
          : targetPsi > TARGET_PSI_MAX
            ? Math.sin(this.time * 18) * 1.2
            : Math.sin(this.time * 3.5) * 0.45;
      const na = valToAng(this.displayPsi + jitter);
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(na);
      ctx.strokeStyle = "rgba(0,0,0,0.28)";
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.moveTo(-7, 1.5);
      ctx.lineTo(r - 6, 1.5);
      ctx.stroke();

      ctx.strokeStyle = "#8f1912";
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(-7, 0);
      ctx.lineTo(r - 6, 0);
      ctx.stroke();
      ctx.restore();

      // Center brass cap
      ctx.fillStyle = "#261d14";
      ctx.beginPath();
      ctx.arc(cx, cy, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#c8a258";
      ctx.beginPath();
      ctx.arc(cx, cy, 2.2, 0, Math.PI * 2);
      ctx.fill();

      // Curved glass lens specular sheen
      ctx.strokeStyle = "rgba(255, 255, 255, 0.34)";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(cx, cy, r - 4, Math.PI * 1.12, Math.PI * 1.46);
      ctx.stroke();

      // Live PSI + Zone Status Readout Plate underneath gauge
      ctx.fillStyle = "rgba(6, 18, 24, 0.94)";
      ctx.strokeStyle = zone.color;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.roundRect(cx - 42, cy + r - 1, 84, 17, 5);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = zone.color;
      ctx.font = "800 8.5px Inter, system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(`${Math.round(targetPsi)} PSI ${trend} ${zone.name}`, cx, cy + r + 7.5);

      ctx.restore();
    }

    _renderTrayRack(ctx) {
      ctx.save();
      // Foreground wooden workbench shelf (compact centered rack in Tutorial Room)
      const isTut = this.roomMode === "tutorial";
      const rx = isTut ? 386 : 244;
      const rw = isTut ? 140 : 316;
      ctx.fillStyle = "rgba(2, 8, 12, 0.55)";
      ctx.fillRect(rx + 2, 496, rw - 2, 14);

      const bench = ctx.createLinearGradient(0, 446, 0, 504);
      bench.addColorStop(0, "#59422b");
      bench.addColorStop(0.3, "#3e2c1c");
      bench.addColorStop(1, "#22170f");
      ctx.fillStyle = bench;
      ctx.strokeStyle = "#17100a";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(rx, 448, rw, 52, 8);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = "#cbb588";
      ctx.font = "700 9px Inter, system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(isTut ? "TRAINING TRAY" : "SEALED SPECIMEN TRAYS", rx + rw / 2, 441);

      // Draw trays sitting on the rack
      for (const t of this.trays) {
        if (!t.loaded) {
          this._drawSingleTray(ctx, t, false);
        }
      }
      ctx.restore();
    }

    _drawSingleTray(ctx, t, insideChamber) {
      const hovered = this.hover && this.hover.id === `tray_${t.id}`;
      ctx.save();
      ctx.translate(t.animX, t.animY);

      const w = insideChamber ? 34 : 74;
      const h = insideChamber ? 38 : 34;

      if (hovered) {
        ctx.strokeStyle = "rgba(255, 232, 138, 0.9)";
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.roundRect(-w / 2 - 4, -h / 2 - 4, w + 8, h + 8, 8);
        ctx.stroke();
      }

      // Riveted brass tray pan
      ctx.fillStyle = t.sterile ? "#367d65" : "#82663c";
      ctx.strokeStyle = "#24190c";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(-w / 2, -h / 2, w, h, 6);
      ctx.fill();
      ctx.stroke();

      // Inner dark glass lid
      ctx.fillStyle = t.sterile ? "#72f5c0" : "#1f3e46";
      ctx.fillRect(-w / 2 + 5, -h / 2 + 5, w - 10, h - 10);

      // Seal wax badge / clamp latch
      ctx.fillStyle = t.sterile ? "#f0fff7" : t.sealColor;
      ctx.beginPath();
      ctx.arc(0, -2, insideChamber ? 5.5 : 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#24190c";
      ctx.lineWidth = 1.4;
      ctx.stroke();

      // Built-in live sterilization progress bar along lower tray edge
      const barW = w - 12;
      const barH = 4.5;
      const bx = -barW / 2;
      const by = h / 2 - 9;
      const prog = clamp(t.sterilizeProgress, 0, 1);
      ctx.fillStyle = "rgba(6, 18, 22, 0.85)";
      ctx.fillRect(bx, by, barW, barH);
      if (prog > 0) {
        ctx.fillStyle = t.sterile ? "#6df7c0" : prog > 0.6 ? "#9cf088" : "#ffcb66";
        ctx.fillRect(bx, by, barW * prog, barH);
      }

      // Percentage / STERILE micro-badge on rack trays
      if (!insideChamber && (prog > 0 || t.sterile)) {
        ctx.fillStyle = t.sterile ? "#6df7c0" : "#ffd97d";
        ctx.font = "800 7.5px Inter, system-ui, sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(t.sterile ? "STERILE" : `${Math.round(prog * 100)}%`, 0, -h / 2 - 6);
      }

      ctx.restore();
    }

    _renderCannonBallast(ctx) {
      const drop = this.cannonDrop;
      const balanced = this._isBallastValid();
      const loadedCount = this._loadedBallastCount();

      ctx.save();

      // 1. Iron vertical guide rails on right bulkhead
      ctx.strokeStyle = "#3c3228";
      ctx.lineWidth = 8;
      ctx.beginPath();
      ctx.moveTo(716, 224);
      ctx.lineTo(716, 424);
      ctx.moveTo(836, 224);
      ctx.lineTo(836, 424);
      ctx.stroke();

      // 2. Pulley chain running from overhead beam down to cannon carriage
      ctx.strokeStyle = "#4d433b";
      ctx.lineWidth = 4;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      ctx.moveTo(776, 118);
      ctx.lineTo(776, 300 + drop);
      ctx.stroke();
      ctx.setLineDash([]);

      // Overhead brass pulley wheel
      ctx.fillStyle = "#a68142";
      ctx.strokeStyle = "#21170c";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(776, 152, 16, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // 3. Wall-mounted Brass Balance Beam Scale
      ctx.save();
      ctx.translate(776, 206);
      ctx.fillStyle = "rgba(8, 22, 28, 0.9)";
      ctx.strokeStyle = balanced ? "#5af0b4" : "#9c783e";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(-62, -26, 124, 52, 10);
      ctx.fill();
      ctx.stroke();

      // Tilting spirit/balance beam
      ctx.save();
      ctx.rotate(this.scaleTilt);
      ctx.strokeStyle = balanced ? "#5af0b4" : "#e3bc6e";
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.moveTo(-40, 2);
      ctx.lineTo(40, 2);
      ctx.stroke();
      ctx.fillStyle = balanced ? "#5af0b4" : "#e3bc6e";
      ctx.beginPath();
      ctx.arc(-40, 2, 4, 0, Math.PI * 2);
      ctx.arc(40, 2, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // Live tilt degrees & spirit bubble on Brass Balance Beam Scale
      const deg = (this.deckTilt * 180) / Math.PI;
      const degTxt = Math.abs(deg) < 0.25 ? "LEVEL 0.0°" : `${deg < 0 ? "PORT" : "STBD"} ${Math.abs(deg).toFixed(1)}°`;
      ctx.fillStyle = balanced ? "#68f0b8" : loadedCount > TARGET_BALLAST ? "#ff7d6b" : "#f0d48c";
      ctx.font = "700 9.5px Inter, system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(
        balanced ? `120kg · ${degTxt}` : `${loadedCount * 60}/120kg · ${degTxt}`,
        0,
        -12
      );
      ctx.fillStyle = "#b7c8ca";
      ctx.font = "600 8px Inter, system-ui, sans-serif";
      ctx.fillText("DECK BALANCE", 0, 17);
      ctx.restore();

      // Horizontal rolling iron track behind cannon carriage
      ctx.strokeStyle = "#483a2e";
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(698, 376 + drop);
      ctx.lineTo(854, 376 + drop);
      ctx.stroke();

      // 4. Submerged Cast-Iron Naval Cannon on Wheeled Oak Carriage (shifts BOTH vertically & horizontally!)
      const canX = 776 + this.cannonShiftX;
      const canHovered = this.hover && this.hover.id === "cannonCarriage";
      ctx.save();
      ctx.translate(canX, 336 + drop);

      if (canHovered) {
        ctx.strokeStyle = "rgba(255, 232, 138, 0.85)";
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.roundRect(-72, -28, 144, 102, 12);
        ctx.stroke();
      }

      // Heavy cast-iron naval cannon barrel pointing left
      const barGrad = ctx.createLinearGradient(0, -24, 0, 24);
      barGrad.addColorStop(0, "#4a4f52");
      barGrad.addColorStop(0.35, "#2b2f33");
      barGrad.addColorStop(0.75, "#191c1e");
      barGrad.addColorStop(1, "#0e1012");
      ctx.fillStyle = barGrad;
      ctx.strokeStyle = "#5c3b28";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-66, -12);
      ctx.lineTo(48, -22);
      ctx.lineTo(54, 0);
      ctx.lineTo(48, 22);
      ctx.lineTo(-66, 12);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Muzzle ring & rust collars
      ctx.fillStyle = "#6e4429";
      ctx.fillRect(-68, -15, 8, 30);
      ctx.fillRect(-16, -18, 8, 36);
      ctx.fillRect(22, -21, 8, 42);

      // Rear cascabel knob
      ctx.fillStyle = "#2b2f33";
      ctx.beginPath();
      ctx.arc(60, 0, 8, 0, Math.PI * 2);
      ctx.fill();

      // Oak gun carriage cradle under barrel
      ctx.fillStyle = "#4d3621";
      ctx.strokeStyle = "#17100a";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(-48, 12, 96, 26, 5);
      ctx.fill();
      ctx.stroke();

      // Carriage wooden truck wheels
      for (const wx of [-32, 32]) {
        ctx.fillStyle = "#2e2014";
        ctx.beginPath();
        ctx.arc(wx, 40, 10, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }

      // Hanging iron ballast sling underneath carriage
      ctx.strokeStyle = balanced ? "#5af0b4" : "#876e4b";
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.roundRect(-40, 42, 80, 26, 8);
      ctx.stroke();
      ctx.restore();

      // 5. Lower-right wooden Shot Rack holding un-loaded iron cannonballs
      ctx.fillStyle = "#3a2818";
      ctx.strokeStyle = "#17100a";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(646, 464, 198, 34, 8);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#cbb588";
      ctx.font = "700 9px Inter, system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("CANNON BALLAST RACK (60 kg ea)", 745, 456);

      // Render interactive iron cannonballs
      for (const b of this.cannonBalls) {
        const hovered = this.hover && this.hover.id === `ball_${b.id}`;
        ctx.save();
        ctx.translate(b.x, b.y);
        if (hovered) {
          ctx.strokeStyle = "rgba(255, 232, 138, 0.92)";
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.arc(0, 0, 21, 0, Math.PI * 2);
          ctx.stroke();
        }
        const g = ctx.createRadialGradient(-5, -6, 2, 0, 0, 17);
        g.addColorStop(0, "#757d82");
        g.addColorStop(0.5, "#33393d");
        g.addColorStop(1, "#121517");
        ctx.fillStyle = g;
        ctx.strokeStyle = b.loaded && balanced ? "#5af0b4" : "#5c4230";
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(0, 0, 16, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }

      ctx.restore();
    }

    _renderSteamBursts(ctx) {
      ctx.save();
      for (const s of this.steamBursts) {
        const a = clamp(s.life / s.maxLife, 0, 1) * 0.42;
        const g = ctx.createRadialGradient(s.x, s.y, 1, s.x, s.y, s.r);
        g.addColorStop(0, `rgba(210, 246, 250, ${a.toFixed(3)})`);
        g.addColorStop(1, "rgba(210, 246, 250, 0)");
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    _renderSparkles(ctx) {
      ctx.save();
      for (const sp of this.sparkles) {
        const a = clamp(sp.life / sp.maxLife, 0, 1);
        ctx.globalAlpha = a;
        ctx.fillStyle = sp.color;
        ctx.beginPath();
        ctx.arc(sp.x, sp.y, sp.r * a, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      ctx.restore();
    }

    _renderCollisionBounds(ctx) {
      const palette = {
        valve: { stroke: "rgba(92, 224, 242, 0.8)", fill: "rgba(92, 224, 242, 0.1)" },
        gear: { stroke: "rgba(255, 210, 102, 0.8)", fill: "rgba(255, 210, 102, 0.09)" },
        rope: { stroke: "rgba(232, 168, 92, 0.8)", fill: "rgba(232, 168, 92, 0.1)" },
        machinery: { stroke: "rgba(114, 245, 192, 0.72)", fill: "rgba(114, 245, 192, 0.06)" }
      };

      ctx.save();
      // Playable hold boundary perimeter
      ctx.strokeStyle = "rgba(114, 245, 192, 0.55)";
      ctx.lineWidth = 2;
      ctx.setLineDash([10, 6]);
      ctx.strokeRect(DECK_BOUNDS.x, DECK_BOUNDS.y, DECK_BOUNDS.w, DECK_BOUNDS.h);
      ctx.setLineDash([]);

      for (const s of this._getCollisionShapes()) {
        const hit = this.activeCollisions.has(s.id);
        const col = hit
          ? { stroke: "rgba(255, 102, 82, 0.98)", fill: "rgba(255, 102, 82, 0.25)" }
          : palette[s.group];
        ctx.strokeStyle = col.stroke;
        ctx.fillStyle = col.fill;
        ctx.lineWidth = hit ? 2.8 : 1.5;

        if (s.type === "circle") {
          ctx.beginPath();
          ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        } else if (s.type === "rect") {
          ctx.fillRect(s.x, s.y, s.w, s.h);
          ctx.strokeRect(s.x, s.y, s.w, s.h);
        } else if (s.type === "ring") {
          ctx.beginPath();
          ctx.arc(s.x, s.y, s.rMax, 0, Math.PI * 2);
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(s.x, s.y, s.rMin, 0, Math.PI * 2);
          ctx.stroke();
        } else if (s.type === "capsule") {
          ctx.lineCap = "round";
          ctx.lineWidth = s.r * 2;
          ctx.strokeStyle = col.fill;
          ctx.beginPath();
          ctx.moveTo(s.x1, s.y1);
          ctx.lineTo(s.x2, s.y2);
          ctx.stroke();
          ctx.lineWidth = 1.4;
          ctx.strokeStyle = col.stroke;
          ctx.setLineDash([5, 4]);
          ctx.beginPath();
          ctx.moveTo(s.x1, s.y1);
          ctx.lineTo(s.x2, s.y2);
          ctx.stroke();
          ctx.setLineDash([]);
        }
      }
      ctx.restore();
    }

    _renderTutorialGuide(ctx) {
      const tray = this.trays[0];
      let msg = "";
      let hx = null;
      let hy = null;
      let hr = 32;

      if (!tray.loaded && this.doorClosed) {
        msg = "Tutorial 1/5: Click or press Space on the Autoclave Door to open it";
        hx = 456; hy = 344; hr = 64;
      } else if (!tray.loaded && !this.doorClosed) {
        msg = "Tutorial 2/5: Click or drag the Sealed Tray inside the Autoclave";
        hx = tray.rackX; hy = tray.rackY; hr = 42;
      } else if (tray.loaded && !this.doorClosed) {
        msg = "Tutorial 3/5: Close & clamp the Autoclave Door";
        hx = 388; hy = 344; hr = 40;
      } else if (!this._isPressureValid() && !tray.sterile) {
        msg = "Tutorial 4/5: Turn both basic valves into the SAFE zone (65–75 PSI)";
        hx = this.valves[0].state < 2 ? this.valves[0].x : this.valves[1].x;
        hy = this.valves[0].y;
        hr = 36;
      } else if (!tray.sterile) {
        msg = `Tutorial 5/5: Hold SAFE pressure — sterilizing tray (${Math.round(tray.sterilizeProgress * 100)}%)`;
        hx = 456; hy = 344; hr = 38;
      } else {
        msg = "Ready! Press CYCLE on the autoclave to finish training";
        hx = 574; hy = 358; hr = 28;
      }

      if (hx !== null) {
        const pulse = 0.5 + 0.5 * Math.sin(this.time * 5.2);
        ctx.save();
        ctx.strokeStyle = `rgba(255, 224, 122, ${(0.45 + pulse * 0.5).toFixed(3)})`;
        ctx.lineWidth = 3;
        ctx.setLineDash([7, 5]);
        ctx.beginPath();
        ctx.arc(hx, hy, hr + pulse * 6, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
      }

      // Clean floating instruction pill near top of tutorial room
      ctx.save();
      ctx.font = "700 12.5px Inter, system-ui, sans-serif";
      const tw = ctx.measureText(msg).width;
      const bw = tw + 28;
      const bx = (WORLD_W - bw) / 2;
      ctx.fillStyle = "rgba(6, 20, 28, 0.92)";
      ctx.strokeStyle = "#e7be6d";
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.roundRect(bx, 66, bw, 28, 999);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#ffe6a6";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(msg, WORLD_W / 2, 80.5);
      ctx.restore();
    }

    _renderDropZones(ctx) {
      if (!this.drag || !this.drag.moved) return;
      const pulse = 0.55 + 0.45 * Math.sin(this.time * 8);
      ctx.save();
      ctx.strokeStyle = `rgba(104, 240, 184, ${(0.55 + pulse * 0.4).toFixed(3)})`;
      ctx.fillStyle = "rgba(90, 240, 180, 0.12)";
      ctx.lineWidth = 2.6;
      ctx.setLineDash([8, 6]);

      if (this.drag.id === "looseGear") {
        ctx.beginPath();
        ctx.arc(this.gearShaftPos.x, this.gearShaftPos.y, 38, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      } else if (this.drag.id.startsWith("tray_")) {
        const idx = parseInt(this.drag.id.split("_")[1], 10);
        const tray = this.trays[idx];
        if (tray && !tray.loaded) {
          ctx.beginPath();
          ctx.arc(456, 344, 68, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        } else if (tray && tray.loaded) {
          ctx.beginPath();
          ctx.roundRect(244, 444, 316, 58, 10);
          ctx.fill();
          ctx.stroke();
        }
      } else if (this.drag.id.startsWith("ball_")) {
        const idx = parseInt(this.drag.id.split("_")[1], 10);
        const ball = this.cannonBalls[idx];
        if (ball && !ball.loaded) {
          ctx.beginPath();
          ctx.roundRect(726 + this.cannonShiftX, 370 + this.cannonDrop, 100, 46, 12);
          ctx.fill();
          ctx.stroke();
        } else if (ball && ball.loaded) {
          ctx.beginPath();
          ctx.roundRect(644, 456, 202, 46, 10);
          ctx.fill();
          ctx.stroke();
        }
      }
      ctx.setLineDash([]);
      ctx.restore();
    }

    _renderSelectionReticle(ctx) {
      if (this.state !== STATE.PLAYING || !this.selectedId) return;
      if (this.drag && this.drag.moved) return;

      const items = this._getSelectableItems();
      const target = items.find((x) => x.id === this.selectedId);
      if (!target) return;

      const pad = target.r + 5 + Math.sin(this.time * 4.2) * 2.5;
      const b = 10; // bracket corner leg length
      ctx.save();
      ctx.translate(target.x, target.y);
      ctx.strokeStyle = this.inputMode === "keyboard" ? "rgba(114, 245, 210, 0.92)" : "rgba(248, 224, 146, 0.72)";
      ctx.lineWidth = this.inputMode === "keyboard" ? 2.6 : 1.8;

      // Four crisp brass corner brackets framing the active mechanical component
      ctx.beginPath();
      // Top-left
      ctx.moveTo(-pad, -pad + b);
      ctx.lineTo(-pad, -pad);
      ctx.lineTo(-pad + b, -pad);
      // Top-right
      ctx.moveTo(pad - b, -pad);
      ctx.lineTo(pad, -pad);
      ctx.lineTo(pad, -pad + b);
      // Bottom-right
      ctx.moveTo(pad, pad - b);
      ctx.lineTo(pad, pad);
      ctx.lineTo(pad - b, pad);
      // Bottom-left
      ctx.moveTo(-pad + b, pad);
      ctx.lineTo(-pad, pad);
      ctx.lineTo(-pad, pad - b);
      ctx.stroke();

      // Tiny rotation hint badge below rotatable components when selected by keyboard
      if (this.inputMode === "keyboard" && this._isRotatable(target.id)) {
        ctx.fillStyle = "rgba(6, 18, 26, 0.85)";
        ctx.beginPath();
        ctx.roundRect(-28, pad + 5, 56, 15, 4);
        ctx.fill();
        ctx.fillStyle = "#8ef7d2";
        ctx.font = "700 8.5px Inter, system-ui, sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText("Q ↺   E ↻", 0, pad + 12.5);
      }

      ctx.restore();
    }

    _renderHoverTooltip(ctx) {
      if (this.state !== STATE.PLAYING || (this.drag && this.drag.moved)) return;

      let tip = this.hover;
      if (!tip && this.inputMode === "keyboard" && this.selectedId) {
        const sel = this._getSelectableItems().find((x) => x.id === this.selectedId);
        if (sel) {
          tip = { id: sel.id, label: sel.label, x: sel.x, y: sel.y - sel.r - 18 };
        }
      }
      if (!tip) return;

      ctx.save();
      ctx.font = "600 12px Inter, system-ui, sans-serif";
      const tw = ctx.measureText(tip.label).width;
      const bw = tw + 22;
      const bh = 26;
      const bx = clamp(tip.x - bw / 2, 16, WORLD_W - bw - 16);
      const by = clamp(tip.y - bh / 2, 64, WORLD_H - bh - 44);

      ctx.fillStyle = "rgba(6, 18, 26, 0.92)";
      ctx.strokeStyle = this.inputMode === "keyboard" ? "rgba(114, 245, 210, 0.72)" : "rgba(220, 184, 108, 0.72)";
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.roundRect(bx, by, bw, bh, 7);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = "#f4ebd4";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(tip.label, bx + bw / 2, by + bh / 2 + 0.5);
      ctx.restore();
    }

    _renderToast(ctx) {
      if (!this.toast) return;
      const alpha = Math.min(1, this.toast.life / 0.45);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.font = "700 12.5px Inter, system-ui, sans-serif";
      const tw = ctx.measureText(this.toast.text).width;
      const bw = tw + 28;
      const bh = 28;
      const bx = (WORLD_W - bw) / 2;
      const by = 64;

      ctx.fillStyle = "rgba(5, 16, 24, 0.88)";
      ctx.strokeStyle = this.toast.color;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect(bx, by, bw, bh, 999);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = this.toast.color;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(this.toast.text, WORLD_W / 2, by + bh / 2 + 0.5);
      ctx.restore();
    }
  }

  window.addEventListener("DOMContentLoaded", () => {
    window.puzzleRoom = new AutoclavePuzzleRoom();
  });
})();
