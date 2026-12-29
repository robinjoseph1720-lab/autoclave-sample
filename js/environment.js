(function () {
  "use strict";

  /**
   * Procedural 2D HTML5 Canvas renderer for the sunken galleon interior:
   * - Static detailed architecture (wooden decks, curved oak ribs, rusty riveted pipes,
   *   brass/iron steam autoclave & condenser machinery, portholes, floor grates, barrels)
   *   baked once to an offscreen canvas for crisp, smooth 60 FPS performance.
   * - Live animated underwater atmosphere (volumetric god rays, water caustics,
   *   rising bubble streams, hissing pipe steam puffs, swaying kelp, flickering boiler
   *   viewport glow, jittering pressure gauges, turning flywheel, and marine snow).
   */
  function seededRandom(seed) {
    let s = seed >>> 0;
    return function () {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };
  }

  class GalleonEnvironment {
    constructor(worldWidth = 960, worldHeight = 540, options = {}) {
      this.w = worldWidth;
      this.h = worldHeight;
      this.puzzleRoom = Boolean(options.puzzleRoom);
      this.time = 0;

      // Offscreen cached layers for high visual detail without per-frame draw overhead
      this.staticCanvas = document.createElement("canvas");
      this.staticCanvas.width = this.w;
      this.staticCanvas.height = this.h;
      this.staticCtx = this.staticCanvas.getContext("2d");

      this._buildStaticScene();
      this._initDynamicElements();
    }

    _initDynamicElements() {
      const rand = seededRandom(40917);

      // Rising bubble streams anchored to vents, floor grate, and leaky pipe flanges
      this.bubbleVents = [
        { x: 182, y: 274, rate: 0.24, spread: 10 }, // Boiler top relief valve
        { x: 356, y: 122, rate: 0.32, spread: 8 },  // Overhead pipe flange leak
        { x: 482, y: 468, rate: 0.22, spread: 64 }, // Bilge grate under main deck
        { x: 644, y: 118, rate: 0.28, spread: 8 },  // Right manifold joint
        { x: 786, y: 256, rate: 0.20, spread: 10 }, // Condenser steam valve
        { x: 104, y: 446, rate: 0.36, spread: 18 }  // Left hull crack
      ];

      this.bubbles = [];
      for (let i = 0; i < 65; i++) {
        const vent = this.bubbleVents[i % this.bubbleVents.length];
        this.bubbles.push({
          x: vent.x + (rand() - 0.5) * vent.spread,
          y: rand() * this.h,
          r: 1.5 + rand() * 4.2,
          speed: 24 + rand() * 42,
          wobbleAmp: 4 + rand() * 9,
          wobbleFreq: 1.6 + rand() * 2.2,
          phase: rand() * Math.PI * 2,
          alpha: 0.22 + rand() * 0.45,
          ventIdx: i % this.bubbleVents.length
        });
      }

      // Soft steam/silt plumes venting periodically from rusty joints
      this.steamSources = [
        { x: 252, y: 294, dirX: 0.55, dirY: -0.85, color: "rgba(182, 232, 236, " },
        { x: 742, y: 248, dirX: -0.5, dirY: -0.88, color: "rgba(176, 226, 230, " },
        { x: 422, y: 120, dirX: 0.15, dirY: 0.98, color: "rgba(168, 220, 228, " }
      ];
      this.steamPuffs = [];
      for (let i = 0; i < 36; i++) {
        const src = this.steamSources[i % this.steamSources.length];
        this.steamPuffs.push(this._makeSteamPuff(src, rand, true));
      }

      // Drifting marine snow / illuminated silt particles
      this.motes = [];
      for (let i = 0; i < 95; i++) {
        this.motes.push({
          x: rand() * this.w,
          y: rand() * this.h,
          r: 0.7 + rand() * 2.0,
          vx: -8 + rand() * 16,
          vy: -4 + rand() * 14,
          alpha: 0.14 + rand() * 0.46,
          phase: rand() * Math.PI * 2
        });
      }

      // Distant background ocean snow (full-bleed margins)
      this.outerMotes = [];
      for (let i = 0; i < 55; i++) {
        this.outerMotes.push({
          x: rand(),
          y: rand(),
          r: 0.8 + rand() * 1.9,
          speed: 0.006 + rand() * 0.018,
          alpha: 0.14 + rand() * 0.34,
          phase: rand() * Math.PI * 2
        });
      }

      // Swaying underwater kelp fronds growing along hull ribs & deck seams
      this.kelp = [
        { x: 54, y: 518, h: 165, segs: 8, width: 9, color: "#15463f", phase: 0.2 },
        { x: 82, y: 526, h: 128, segs: 7, width: 7, color: "#1c5a4f", phase: 1.4 },
        { x: 136, y: 530, h: 88, segs: 5, width: 6, color: "#133f39", phase: 2.3 },
        { x: 294, y: 452, h: 74, segs: 5, width: 5, color: "#195248", phase: 0.9 },
        { x: 668, y: 446, h: 82, segs: 5, width: 6, color: "#174b42", phase: 2.9 },
        { x: 856, y: 526, h: 140, segs: 7, width: 8, color: "#14423b", phase: 1.8 },
        { x: 902, y: 518, h: 185, segs: 8, width: 10, color: "#1c5a4f", phase: 0.6 },
        { x: 928, y: 524, h: 118, segs: 6, width: 7, color: "#123b35", phase: 3.5 }
      ];

      // Hanging algae / moss strands draped from overhead deck beams & pipes
      this.moss = [
        { x: 196, y: 76, len: 52, phase: 0.4 },
        { x: 312, y: 124, len: 42, phase: 1.7 },
        { x: 410, y: 88, len: 64, phase: 2.5 },
        { x: 562, y: 84, len: 58, phase: 0.8 },
        { x: 678, y: 124, len: 48, phase: 2.1 },
        { x: 764, y: 74, len: 56, phase: 3.3 }
      ];

      // Volumetric sunbeam shafts descending from breached upper deck planks
      this.godRays = [
        { x: 300, topW: 78, botW: 210, slant: 135, alpha: 0.14, speed: 0.42, phase: 0.0 },
        { x: 472, topW: 110, botW: 270, slant: 120, alpha: 0.19, speed: 0.34, phase: 1.4 },
        { x: 648, topW: 66, botW: 185, slant: 112, alpha: 0.11, speed: 0.50, phase: 2.7 }
      ];
    }

    _makeSteamPuff(src, rand, randomAge = false) {
      const maxLife = 1.6 + rand() * 1.4;
      const life = randomAge ? rand() * maxLife : maxLife;
      const age = maxLife - life;
      const speed = 20 + rand() * 28;
      return {
        src,
        x: src.x + src.dirX * speed * age * 0.6 + (rand() - 0.5) * 12,
        y: src.y + src.dirY * speed * age * 0.6 + (rand() - 0.5) * 10,
        vx: src.dirX * speed + (rand() - 0.5) * 14,
        vy: src.dirY * speed - 8,
        r: 7 + rand() * 8,
        life,
        maxLife,
        randSeed: rand()
      };
    }

    // ------------------------------------------------------------------
    // STATIC ARCHITECTURE BAKING (offscreen canvas)
    // ------------------------------------------------------------------
    _buildStaticScene() {
      const ctx = this.staticCtx;
      const rand = seededRandom(88421);

      // 1. Deep submerged interior bulkhead base
      const bg = ctx.createLinearGradient(0, 0, 0, this.h);
      bg.addColorStop(0, "#103a49");
      bg.addColorStop(0.28, "#0a2430");
      bg.addColorStop(0.68, "#071820");
      bg.addColorStop(1, "#051015");
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, this.w, this.h);

      // 2. Rear waterlogged oak plank wall
      this._drawRearBulkhead(ctx, rand);

      // 3. Two tarnished brass portholes revealing the abyssal ocean outside
      this._drawPorthole(ctx, 258, 184, 34);
      this._drawPorthole(ctx, 704, 184, 34);

      // 4. Breached upper hull opening letting sunlit cyan ocean peek in
      this._drawUpperBreach(ctx, rand);

      // 5. Overhead oak deck beams & iron knees
      this._drawCeilingBeams(ctx, rand);

      // 6. Upper mezzanine timber catwalk with wooden balustrade
      this._drawUpperCatwalk(ctx, rand);

      // 7. Curved galleon hull ribs along left and right walls
      this._drawHullRibs(ctx, rand);

      // 8. Heavy rusty riveted pipework network (back layer)
      if (!this.puzzleRoom) {
        this._drawPipework(ctx, rand);
      } else {
        // Minimal upper rear steam header & subtle corner braces so interactive valves/machinery take center stage
        this._drawPipeSegment(ctx, 84, 118, 876, 118, 22, "iron", rand);
        this._drawPipeSegment(ctx, 116, 146, 844, 146, 11, "copper", rand);
        this._drawFlange(ctx, 160, 118, 30, true);
        this._drawFlange(ctx, 800, 118, 30, true);
      }

      // 9. Wooden main deck floor with perspective planks & bilge grate
      this._drawMainDeck(ctx, rand);

      // 10. Foreground static machinery (replaced by interactive stations in puzzleRoom mode)
      if (!this.puzzleRoom) {
        this._drawAutoclaveBoiler(ctx, rand);
        this._drawCondenserMachinery(ctx, rand);
      }

      // 11. Ship interior props (barrels, wooden crate, rope coil, hanging chain hoist)
      if (!this.puzzleRoom) {
        this._drawProps(ctx, rand);
      } else {
        this._drawHangingChain(ctx, 108, 62, 118);
        this._drawHangingChain(ctx, 858, 60, 126);
      }

      // 12. Subtle barnacle clusters clinging near damp seams
      this._drawBarnacles(ctx, rand);

      // 13. Subtle ambient edge shading to give deep cavernous galleon volume
      const edgeVig = ctx.createRadialGradient(
        this.w * 0.5, this.h * 0.44, this.w * 0.22,
        this.w * 0.5, this.h * 0.5, this.w * 0.64
      );
      edgeVig.addColorStop(0, "rgba(0, 0, 0, 0)");
      edgeVig.addColorStop(0.75, "rgba(2, 10, 15, 0.28)");
      edgeVig.addColorStop(1, "rgba(1, 6, 10, 0.66)");
      ctx.fillStyle = edgeVig;
      ctx.fillRect(0, 0, this.w, this.h);
    }

    _drawRearBulkhead(ctx, rand) {
      const plankH = 26;
      const startY = 44;
      const endY = 420;

      for (let y = startY, row = 0; y < endY; y += plankH, row++) {
        // Alternate deep waterlogged oak hues with teal-dampened shadow
        const shade = Math.floor(rand() * 14);
        const baseR = 44 + shade;
        const baseG = 35 + Math.floor(shade * 0.8);
        const baseB = 26 + Math.floor(shade * 0.7);
        const grad = ctx.createLinearGradient(0, y, 0, y + plankH);
        grad.addColorStop(0, `rgba(${baseR + 8}, ${baseG + 8}, ${baseB + 6}, 0.88)`);
        grad.addColorStop(0.85, `rgba(${baseR - 10}, ${baseG - 6}, ${baseB - 2}, 0.92)`);
        grad.addColorStop(1, "rgba(10, 14, 16, 0.96)");
        ctx.fillStyle = grad;
        ctx.fillRect(0, y, this.w, plankH);

        // Subtle horizontal wood grain streaks
        ctx.strokeStyle = `rgba(18, 28, 28, ${(0.28 + rand() * 0.22).toFixed(2)})`;
        ctx.lineWidth = 1;
        for (let g = 0; g < 4; g++) {
          const gy = y + 4 + rand() * (plankH - 8);
          ctx.beginPath();
          ctx.moveTo(0, gy);
          ctx.bezierCurveTo(
            this.w * 0.3, gy + (rand() - 0.5) * 4,
            this.w * 0.7, gy + (rand() - 0.5) * 4,
            this.w, gy
          );
          ctx.stroke();
        }

        // Plank vertical butt joints with wooden peg nails
        const offset = (row % 2) * 110 + Math.floor(rand() * 45);
        for (let jx = offset; jx < this.w; jx += 220) {
          ctx.strokeStyle = "rgba(8, 12, 14, 0.7)";
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(jx, y);
          ctx.lineTo(jx, y + plankH);
          ctx.stroke();

          ctx.fillStyle = "rgba(18, 14, 10, 0.85)";
          ctx.beginPath();
          ctx.arc(jx - 6, y + 7, 1.8, 0, Math.PI * 2);
          ctx.arc(jx - 6, y + plankH - 7, 1.8, 0, Math.PI * 2);
          ctx.arc(jx + 6, y + 7, 1.8, 0, Math.PI * 2);
          ctx.arc(jx + 6, y + plankH - 7, 1.8, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Cool blue-teal water depth wash over the wooden bulkhead so it feels deeply submerged
      const tint = ctx.createLinearGradient(0, startY, 0, endY);
      tint.addColorStop(0, "rgba(16, 86, 106, 0.48)");
      tint.addColorStop(0.5, "rgba(10, 48, 62, 0.36)");
      tint.addColorStop(1, "rgba(6, 22, 30, 0.52)");
      ctx.fillStyle = tint;
      ctx.fillRect(0, startY, this.w, endY - startY);

      // Damp vertical algae/rust stain drips along upper seams
      for (let i = 0; i < 24; i++) {
        const dx = rand() * this.w;
        const dy = 70 + rand() * 80;
        const dh = 40 + rand() * 140;
        const dg = ctx.createLinearGradient(dx, dy, dx, dy + dh);
        dg.addColorStop(0, i % 3 === 0 ? "rgba(116, 56, 26, 0.25)" : "rgba(18, 64, 52, 0.30)");
        dg.addColorStop(1, "rgba(0, 0, 0, 0)");
        ctx.fillStyle = dg;
        ctx.fillRect(dx, dy, 8 + rand() * 16, dh);
      }
    }

    _drawPorthole(ctx, cx, cy, r) {
      ctx.save();
      // Deep shadow behind flange
      ctx.fillStyle = "rgba(2, 8, 12, 0.65)";
      ctx.beginPath();
      ctx.arc(cx + 3, cy + 5, r + 14, 0, Math.PI * 2);
      ctx.fill();

      // Exterior deep-sea water view
      const water = ctx.createRadialGradient(cx, cy - 8, 4, cx, cy, r + 4);
      water.addColorStop(0, "#3ec8d8");
      water.addColorStop(0.45, "#156d84");
      water.addColorStop(1, "#072633");
      ctx.fillStyle = water;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();

      // Distant swaying kelp silhouette inside porthole
      ctx.fillStyle = "rgba(5, 28, 34, 0.55)";
      ctx.beginPath();
      ctx.moveTo(cx - 12, cy + r);
      ctx.quadraticCurveTo(cx - 18, cy + 4, cx - 6, cy - 12);
      ctx.quadraticCurveTo(cx - 2, cy + 8, cx - 4, cy + r);
      ctx.fill();

      // Subtle glass specular reflection
      ctx.strokeStyle = "rgba(185, 245, 255, 0.35)";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(cx, cy, r - 6, Math.PI * 1.12, Math.PI * 1.48);
      ctx.stroke();

      // Oxidized brass rim with verdigris patina
      const rim = ctx.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
      rim.addColorStop(0, "#9d7a42");
      rim.addColorStop(0.35, "#5b4827");
      rim.addColorStop(0.7, "#3a5a4d"); // patina
      rim.addColorStop(1, "#332617");
      ctx.strokeStyle = rim;
      ctx.lineWidth = 13;
      ctx.beginPath();
      ctx.arc(cx, cy, r + 4, 0, Math.PI * 2);
      ctx.stroke();

      // Inner dark bezel
      ctx.strokeStyle = "rgba(8, 12, 14, 0.85)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx, cy, r - 2, 0, Math.PI * 2);
      ctx.stroke();

      // Crossbar iron mullion
      ctx.strokeStyle = "#3c3224";
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(cx - r, cy);
      ctx.lineTo(cx + r, cy);
      ctx.moveTo(cx, cy - r);
      ctx.lineTo(cx, cy + r);
      ctx.stroke();

      // Rivets around brass flange
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        const rx = cx + Math.cos(a) * (r + 5);
        const ry = cy + Math.sin(a) * (r + 5);
        ctx.fillStyle = "#b79558";
        ctx.beginPath();
        ctx.arc(rx, ry, 2.3, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "rgba(0,0,0,0.5)";
        ctx.beginPath();
        ctx.arc(rx + 0.8, ry + 0.8, 1.4, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    _drawUpperBreach(ctx, rand) {
      // Jagged hole broken open in the upper wooden deck letting sunlight flood in
      ctx.save();
      const sky = ctx.createRadialGradient(480, 0, 20, 480, 20, 290);
      sky.addColorStop(0, "rgba(116, 236, 245, 0.92)");
      sky.addColorStop(0.42, "rgba(38, 142, 168, 0.72)");
      sky.addColorStop(1, "rgba(8, 38, 52, 0)");
      ctx.fillStyle = sky;
      ctx.beginPath();
      ctx.moveTo(235, 0);
      ctx.lineTo(725, 0);
      ctx.lineTo(676, 62);
      ctx.lineTo(598, 54);
      ctx.lineTo(564, 72);
      ctx.lineTo(448, 66);
      ctx.lineTo(392, 74);
      ctx.lineTo(322, 58);
      ctx.closePath();
      ctx.fill();

      // Broken splintered planks projecting inward across the breach
      ctx.fillStyle = "#2b2016";
      ctx.strokeStyle = "#0e1518";
      ctx.lineWidth = 1.5;
      const splinters = [
        [240, 0, 318, 22, 298, 58, 230, 44],
        [330, 0, 362, 52, 344, 56, 308, 0],
        [612, 0, 650, 0, 622, 54, 604, 48],
        [664, 0, 738, 0, 730, 46, 652, 62]
      ];
      for (const s of splinters) {
        ctx.beginPath();
        ctx.moveTo(s[0], s[1]);
        ctx.lineTo(s[2], s[3]);
        ctx.lineTo(s[4], s[5]);
        ctx.lineTo(s[6], s[7]);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }

      // Faint rippling surface glow right at the top breach
      ctx.strokeStyle = "rgba(186, 250, 255, 0.35)";
      ctx.lineWidth = 2;
      for (let i = 0; i < 6; i++) {
        const rx = 310 + rand() * 340;
        const ry = 8 + rand() * 24;
        ctx.beginPath();
        ctx.moveTo(rx - 22, ry);
        ctx.quadraticCurveTo(rx, ry - 5, rx + 22, ry);
        ctx.stroke();
      }
      ctx.restore();
    }

    _drawCeilingBeams(ctx, rand) {
      // Heavy main overhead crossbeam framing the breached upper deck
      const beamGrad = ctx.createLinearGradient(0, 0, 0, 78);
      beamGrad.addColorStop(0, "#1d150f");
      beamGrad.addColorStop(0.65, "#332519");
      beamGrad.addColorStop(1, "#121315");

      // Left ceiling section
      ctx.fillStyle = beamGrad;
      ctx.fillRect(0, 0, 265, 68);
      // Right ceiling section
      ctx.fillRect(695, 0, 265, 68);

      // Transverse lower ceiling lintel beams with small gaps near breach
      ctx.fillStyle = "#261c13";
      ctx.fillRect(0, 62, 290, 20);
      ctx.fillRect(670, 62, 290, 20);

      // Heavy iron straps bolting the overhead beams
      const strapXs = [108, 224, 736, 852];
      for (const sx of strapXs) {
        this._drawIronBracket(ctx, sx, 0, 18, 82);
      }

      // Cross-hull ribs visible inside ceiling shadow
      ctx.fillStyle = "rgba(14, 18, 20, 0.72)";
      for (let rx = 44; rx < 260; rx += 72) {
        ctx.fillRect(rx, 0, 18, 66);
      }
      for (let rx = 716; rx < 936; rx += 72) {
        ctx.fillRect(rx, 0, 18, 66);
      }
      void rand;
    }

    _drawUpperCatwalk(ctx) {
      // Wooden mezzanine deck running across rear bulkhead for depth & layered architecture
      const y = 266;
      // Support brackets under catwalk
      ctx.fillStyle = "#201710";
      for (let x = 148; x <= 812; x += 132) {
        ctx.beginPath();
        ctx.moveTo(x, y + 14);
        ctx.lineTo(x + 26, y + 14);
        ctx.lineTo(x, y + 48);
        ctx.closePath();
        ctx.fill();
      }

      // Cast shadow onto rear wall
      const sh = ctx.createLinearGradient(0, y + 12, 0, y + 46);
      sh.addColorStop(0, "rgba(0, 8, 12, 0.55)");
      sh.addColorStop(1, "rgba(0, 8, 12, 0)");
      ctx.fillStyle = sh;
      ctx.fillRect(100, y + 12, this.w - 200, 34);

      // Catwalk deck plank edge
      const deckGrad = ctx.createLinearGradient(0, y - 4, 0, y + 14);
      deckGrad.addColorStop(0, "#4f402e");
      deckGrad.addColorStop(0.5, "#34271b");
      deckGrad.addColorStop(1, "#181412");
      ctx.fillStyle = deckGrad;
      ctx.fillRect(92, y, this.w - 184, 14);

      // Iron bolts along catwalk fascia
      ctx.fillStyle = "#7a5332";
      for (let x = 114; x < this.w - 110; x += 48) {
        ctx.beginPath();
        ctx.arc(x, y + 7, 2, 0, Math.PI * 2);
        ctx.fill();
      }

      // Wooden balustrade posts and top rail
      ctx.fillStyle = "#2c2117";
      ctx.fillRect(108, y - 34, this.w - 216, 6);
      ctx.fillStyle = "#3f3224";
      ctx.fillRect(108, y - 34, this.w - 216, 2);

      for (let px = 120; px <= this.w - 120; px += 44) {
        ctx.fillStyle = "#281e15";
        ctx.fillRect(px - 3, y - 30, 6, 30);
        // Subtle teal rim highlight facing the center breach
        ctx.fillStyle = "rgba(86, 198, 206, 0.16)";
        ctx.fillRect(px > this.w / 2 ? px - 3 : px + 1, y - 30, 2, 30);
      }
    }

    _drawHullRibs(ctx) {
      // Iconic curved galleon timber ribs along the left and right edges framing the hold
      const drawRibSide = (isLeft) => {
        ctx.save();
        if (!isLeft) {
          ctx.translate(this.w, 0);
          ctx.scale(-1, 1);
        }

        // Curved dark hull shell wall
        const wallGrad = ctx.createLinearGradient(0, 0, 118, 0);
        wallGrad.addColorStop(0, "#100c08");
        wallGrad.addColorStop(0.55, "#2a1f16");
        wallGrad.addColorStop(1, "rgba(18, 28, 30, 0.2)");
        ctx.fillStyle = wallGrad;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(116, 0);
        ctx.quadraticCurveTo(38, 240, 108, this.h);
        ctx.lineTo(0, this.h);
        ctx.closePath();
        ctx.fill();

        // Three heavy overlapping curved oak ribs
        const ribOffsets = [0, 34, 68];
        for (let i = 0; i < ribOffsets.length; i++) {
          const ox = ribOffsets[i];
          ctx.strokeStyle = i === 0 ? "#241911" : i === 1 ? "#3a2a1c" : "#4b3826";
          ctx.lineWidth = i === 2 ? 16 : 22;
          ctx.lineCap = "butt";
          ctx.beginPath();
          ctx.moveTo(ox + 34, -8);
          ctx.quadraticCurveTo(ox - 10, 250, ox + 46, this.h + 8);
          ctx.stroke();

          // Damp teal highlight along inner rib edge
          ctx.strokeStyle = "rgba(88, 206, 214, 0.14)";
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.moveTo(ox + 42, -4);
          ctx.quadraticCurveTo(ox - 1, 250, ox + 54, this.h + 4);
          ctx.stroke();
        }

        // Rusty iron cross-braces bolted onto ribs
        this._drawIronBracket(ctx, 22, 134, 56, 12);
        this._drawIronBracket(ctx, 10, 284, 54, 12);
        this._drawIronBracket(ctx, 20, 412, 58, 12);

        ctx.restore();
      };

      drawRibSide(true);
      drawRibSide(false);
    }

    _drawMainDeck(ctx, rand) {
      const horizonY = 414;

      // Deck shadow line meeting the rear bulkhead
      const floorGrad = ctx.createLinearGradient(0, horizonY, 0, this.h);
      floorGrad.addColorStop(0, "#1c1a16");
      floorGrad.addColorStop(0.25, "#3a2c1f");
      floorGrad.addColorStop(0.7, "#2c2016");
      floorGrad.addColorStop(1, "#16100b");
      ctx.fillStyle = floorGrad;
      ctx.fillRect(0, horizonY, this.w, this.h - horizonY);

      // Perspective plank lines converging gently toward upper-center vanishing point
      const vpX = this.w * 0.5;
      const vpY = 80;
      ctx.strokeStyle = "rgba(8, 10, 12, 0.72)";
      ctx.lineWidth = 2;
      for (let bx = -180; bx <= this.w + 180; bx += 68) {
        const t = (horizonY - vpY) / (this.h - vpY);
        const topX = vpX + (bx - vpX) * t;
        ctx.beginPath();
        ctx.moveTo(topX, horizonY);
        ctx.lineTo(bx, this.h);
        ctx.stroke();
      }

      // Subtle wet sheen & horizontal plank seam bands across deck
      const bands = [434, 462, 496, 532];
      for (let i = 0; i < bands.length; i++) {
        const by = bands[i];
        ctx.strokeStyle = "rgba(10, 14, 14, 0.65)";
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(0, by);
        ctx.lineTo(this.w, by);
        ctx.stroke();

        // Subtle cool waterlogged highlight along top lip of each deck plank
        ctx.strokeStyle = `rgba(92, 198, 206, ${(0.08 + i * 0.015).toFixed(3)})`;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(0, by + 1.5);
        ctx.lineTo(this.w, by + 1.5);
        ctx.stroke();
      }

      // Subtle wet wooden highlight wash underneath the central light breach
      const pool = ctx.createRadialGradient(this.w * 0.5, 456, 20, this.w * 0.5, 456, 280);
      pool.addColorStop(0, "rgba(72, 208, 218, 0.22)");
      pool.addColorStop(0.55, "rgba(38, 130, 142, 0.09)");
      pool.addColorStop(1, "rgba(0, 0, 0, 0)");
      ctx.fillStyle = pool;
      ctx.fillRect(0, horizonY, this.w, this.h - horizonY);

      // Center recessed iron & brass bilge grate (bubbles stream up from below!)
      this._drawBilgeGrate(ctx, 396, 444, 168, 46);

      // Subtle dark timber baseboard trim along rear bulkhead seam
      ctx.fillStyle = "#1a140f";
      ctx.fillRect(0, horizonY - 6, this.w, 10);
      ctx.fillStyle = "rgba(110, 190, 196, 0.14)";
      ctx.fillRect(0, horizonY - 6, this.w, 1.5);

      // Stray wood bolt heads on foreground deck
      ctx.fillStyle = "rgba(14, 10, 8, 0.85)";
      for (let i = 0; i < 30; i++) {
        const nx = 90 + rand() * (this.w - 180);
        const ny = 426 + rand() * 102;
        ctx.beginPath();
        ctx.arc(nx, ny, 1.6, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    _drawBilgeGrate(ctx, x, y, w, h) {
      ctx.save();
      // Outer recessed trapezoid frame
      ctx.fillStyle = "#040d12";
      ctx.beginPath();
      ctx.moveTo(x + 12, y);
      ctx.lineTo(x + w - 12, y);
      ctx.lineTo(x + w, y + h);
      ctx.lineTo(x, y + h);
      ctx.closePath();
      ctx.fill();

      // Faint eerie teal bilge water glow peeking through grate
      const bilge = ctx.createRadialGradient(x + w / 2, y + h * 0.6, 8, x + w / 2, y + h * 0.6, w * 0.55);
      bilge.addColorStop(0, "rgba(42, 164, 178, 0.34)");
      bilge.addColorStop(1, "rgba(4, 16, 22, 0)");
      ctx.fillStyle = bilge;
      ctx.fill();

      // Iron grate bars
      ctx.strokeStyle = "#3c3329";
      ctx.lineWidth = 4;
      const bars = 9;
      for (let i = 1; i < bars; i++) {
        const t = i / bars;
        const tx = x + 12 + (w - 24) * t;
        const bx = x + w * t;
        ctx.beginPath();
        ctx.moveTo(tx, y);
        ctx.lineTo(bx, y + h);
        ctx.stroke();
      }
      ctx.strokeStyle = "#2d241c";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(x + 6, y + h * 0.5);
      ctx.lineTo(x + w - 6, y + h * 0.5);
      ctx.stroke();

      // Rusty bronze outer bezel
      ctx.strokeStyle = "#6e4e2e";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(x + 12, y);
      ctx.lineTo(x + w - 12, y);
      ctx.lineTo(x + w, y + h);
      ctx.lineTo(x, y + h);
      ctx.closePath();
      ctx.stroke();
      ctx.restore();
    }

    _drawPipework(ctx, rand) {
      // Overhead main corroded steam header spanning across the upper hold
      this._drawPipeSegment(ctx, 84, 118, 876, 118, 26, "iron", rand);
      // Secondary copper hot-steam line tucked underneath
      this._drawPipeSegment(ctx, 134, 146, 826, 146, 14, "copper", rand);

      // Left vertical drop pipe feeding into the autoclave boiler
      this._drawPipeSegment(ctx, 182, 118, 182, 290, 22, "iron", rand);
      // Mid-left angled bypass pipe
      this._drawPipeSegment(ctx, 356, 118, 356, 336, 16, "copper", rand);
      this._drawPipeSegment(ctx, 250, 336, 356, 336, 16, "copper", rand);

      // Right vertical drop pipe feeding into the condenser column
      this._drawPipeSegment(ctx, 786, 118, 786, 286, 22, "iron", rand);
      // Mid-right manifold drop
      this._drawPipeSegment(ctx, 644, 118, 644, 344, 16, "copper", rand);
      this._drawPipeSegment(ctx, 644, 344, 742, 344, 16, "copper", rand);

      // Low deck transfer pipe linking boiler & condenser behind main grate
      this._drawPipeSegment(ctx, 174, 392, 786, 392, 20, "iron", rand);

      // Bolted flanges & elbow collars at every junction
      const flanges = [
        [182, 118, 34, true],
        [356, 118, 34, true],
        [482, 118, 34, true],
        [644, 118, 34, true],
        [786, 118, 34, true],
        [182, 220, 30, false],
        [356, 232, 24, false],
        [644, 232, 24, false],
        [786, 214, 30, false],
        [356, 392, 28, true],
        [604, 392, 28, true]
      ];
      for (const [fx, fy, size, vertical] of flanges) {
        this._drawFlange(ctx, fx, fy, size, vertical);
      }

      // Red/brass handwheel shutoff valves mounted on accessible pipes
      this._drawValveWheel(ctx, 356, 206, 17);
      this._drawValveWheel(ctx, 644, 294, 15);
      this._drawValveWheel(ctx, 482, 392, 19);
    }

    _drawPipeSegment(ctx, x1, y1, x2, y2, thickness, material, rand) {
      const isHoriz = Math.abs(y2 - y1) < Math.abs(x2 - x1);
      ctx.save();

      // Contact shadow
      ctx.strokeStyle = "rgba(2, 8, 12, 0.55)";
      ctx.lineWidth = thickness + 5;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(x1 + 3, y1 + 5);
      ctx.lineTo(x2 + 3, y2 + 5);
      ctx.stroke();

      // Cylindrical metallic gradient
      let grad;
      if (isHoriz) {
        grad = ctx.createLinearGradient(0, y1 - thickness / 2, 0, y1 + thickness / 2);
      } else {
        grad = ctx.createLinearGradient(x1 - thickness / 2, 0, x1 + thickness / 2, 0);
      }

      if (material === "copper") {
        grad.addColorStop(0, "#243a35"); // verdigris shadow edge
        grad.addColorStop(0.26, "#9e6b43");
        grad.addColorStop(0.45, "#b98657");
        grad.addColorStop(0.76, "#5a3420");
        grad.addColorStop(1, "#23140e");
      } else {
        grad.addColorStop(0, "#1c1f22");
        grad.addColorStop(0.24, "#56504b");
        grad.addColorStop(0.42, "#746960");
        grad.addColorStop(0.72, "#3a2920");
        grad.addColorStop(1, "#181312");
      }

      ctx.strokeStyle = grad;
      ctx.lineWidth = thickness;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();

      // Organic rust patches & oxidized patina spots along the pipe
      const len = Math.hypot(x2 - x1, y2 - y1);
      const count = Math.max(2, Math.floor(len / 72));
      for (let i = 0; i < count; i++) {
        const t = 0.08 + rand() * 0.84;
        const rx = x1 + (x2 - x1) * t + (rand() - 0.5) * (isHoriz ? 10 : thickness * 0.35);
        const ry = y1 + (y2 - y1) * t + (rand() - 0.5) * (isHoriz ? thickness * 0.35 : 10);
        const isPatina = material === "copper" && rand() < 0.55;
        ctx.fillStyle = isPatina
          ? `rgba(66, 152, 128, ${(0.28 + rand() * 0.25).toFixed(2)})`
          : `rgba(146, 62, 26, ${(0.34 + rand() * 0.28).toFixed(2)})`;
        ctx.beginPath();
        ctx.ellipse(rx, ry, 5 + rand() * 9, 3 + rand() * 5, rand() * Math.PI, 0, Math.PI * 2);
        ctx.fill();
      }

      // Crisp specular highlight rim line facing upper deck breach
      ctx.strokeStyle = material === "copper"
        ? "rgba(232, 198, 152, 0.28)"
        : "rgba(182, 224, 232, 0.22)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      if (isHoriz) {
        ctx.moveTo(x1, y1 - thickness * 0.28);
        ctx.lineTo(x2, y2 - thickness * 0.28);
      } else {
        ctx.moveTo(x1 - thickness * 0.26, y1);
        ctx.lineTo(x2 - thickness * 0.26, y2);
      }
      ctx.stroke();

      ctx.restore();
    }

    _drawFlange(ctx, x, y, size, vertical) {
      ctx.save();
      const fw = vertical ? 11 : size;
      const fh = vertical ? size : 11;
      ctx.fillStyle = "#2b211b";
      ctx.strokeStyle = "#100c09";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect(x - fw / 2, y - fh / 2, fw, fh, 2.5);
      ctx.fill();
      ctx.stroke();

      // Rust tint on flange edge
      ctx.fillStyle = "rgba(154, 68, 30, 0.42)";
      ctx.fillRect(x - fw / 2 + 1, y - fh / 2 + 1, fw - 2, fh * 0.42);

      // Tiny bolt rivets
      ctx.fillStyle = "#8a7868";
      if (vertical) {
        ctx.beginPath();
        ctx.arc(x, y - fh * 0.32, 1.8, 0, Math.PI * 2);
        ctx.arc(x, y + fh * 0.32, 1.8, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.arc(x - fw * 0.32, y, 1.8, 0, Math.PI * 2);
        ctx.arc(x + fw * 0.32, y, 1.8, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    _drawValveWheel(ctx, x, y, r) {
      ctx.save();
      // Shadow
      ctx.strokeStyle = "rgba(0,0,0,0.5)";
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.arc(x + 2, y + 3, r, 0, Math.PI * 2);
      ctx.stroke();

      // Spokes
      ctx.strokeStyle = "#6e2922";
      ctx.lineWidth = 3;
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + 0.35;
        ctx.beginPath();
        ctx.moveTo(x - Math.cos(a) * r, y - Math.sin(a) * r);
        ctx.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
        ctx.stroke();
      }

      // Weathered crimson iron wheel rim
      ctx.strokeStyle = "#943528";
      ctx.lineWidth = 4.5;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.stroke();

      // Top highlight
      ctx.strokeStyle = "rgba(255, 196, 170, 0.3)";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(x, y, r, Math.PI * 1.1, Math.PI * 1.65);
      ctx.stroke();

      // Brass center nut
      ctx.fillStyle = "#b08b4d";
      ctx.beginPath();
      ctx.arc(x, y, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    _drawAutoclaveBoiler(ctx, rand) {
      // Iconic horizontal brass-and-iron steam autoclave sitting on heavy timber cradles (left side)
      const x = 102;
      const y = 294;
      const w = 164;
      const h = 114;

      ctx.save();
      // Ground shadow onto wooden deck
      ctx.fillStyle = "rgba(2, 8, 12, 0.62)";
      ctx.beginPath();
      ctx.ellipse(x + w * 0.52, y + h + 28, w * 0.58, 18, 0, 0, Math.PI * 2);
      ctx.fill();

      // Heavy timber cradle feet resting on main deck
      ctx.fillStyle = "#2d2016";
      ctx.strokeStyle = "#120c08";
      ctx.lineWidth = 2;
      ctx.fillRect(x + 18, y + h - 6, 28, 36);
      ctx.strokeRect(x + 18, y + h - 6, 28, 36);
      ctx.fillRect(x + w - 46, y + h - 6, 28, 36);
      ctx.strokeRect(x + w - 46, y + h - 6, 28, 36);

      // Cylindrical iron-and-rust boiler body
      const bodyGrad = ctx.createLinearGradient(0, y, 0, y + h);
      bodyGrad.addColorStop(0, "#242c2e");
      bodyGrad.addColorStop(0.18, "#6f5d48");
      bodyGrad.addColorStop(0.36, "#554230");
      bodyGrad.addColorStop(0.75, "#2b2019");
      bodyGrad.addColorStop(1, "#14100d");
      ctx.fillStyle = bodyGrad;
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, 26);
      ctx.fill();

      // Domed brass pressure door on right face
      const capGrad = ctx.createRadialGradient(x + w - 34, y + 36, 8, x + w - 16, y + h / 2, 74);
      capGrad.addColorStop(0, "#d4ae66");
      capGrad.addColorStop(0.45, "#876233");
      capGrad.addColorStop(0.85, "#423222");
      capGrad.addColorStop(1, "#1e1712");
      ctx.fillStyle = capGrad;
      ctx.beginPath();
      ctx.ellipse(x + w - 8, y + h / 2, 22, h * 0.46, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#1a130c";
      ctx.lineWidth = 2;
      ctx.stroke();

      // Rust patches & verdigris stains over boiler tank
      for (let i = 0; i < 12; i++) {
        const px = x + 16 + rand() * (w - 36);
        const py = y + 12 + rand() * (h - 24);
        ctx.fillStyle = i % 3 === 0
          ? "rgba(62, 134, 114, 0.25)"
          : "rgba(148, 60, 24, 0.34)";
        ctx.beginPath();
        ctx.ellipse(px, py, 8 + rand() * 14, 5 + rand() * 8, rand() * Math.PI, 0, Math.PI * 2);
        ctx.fill();
      }

      // Riveted iron reinforcing bands around cylinder
      for (const bx of [x + 42, x + 98, x + 144]) {
        ctx.fillStyle = "#312720";
        ctx.fillRect(bx - 6, y, 12, h);
        ctx.strokeStyle = "rgba(0,0,0,0.65)";
        ctx.lineWidth = 1.5;
        ctx.strokeRect(bx - 6, y, 12, h);

        for (let ry = y + 12; ry < y + h - 6; ry += 18) {
          ctx.fillStyle = "#967b56";
          ctx.beginPath();
          ctx.arc(bx, ry, 2.2, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Thick riveted viewport ring (animated warm glow rendered in live pass)
      const vx = x + 70;
      const vy = y + 54;
      ctx.fillStyle = "#111618";
      ctx.beginPath();
      ctx.arc(vx, vy, 23, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#a88346";
      ctx.lineWidth = 6;
      ctx.stroke();

      // Steam chimney dome & pressure gauge stalk on top
      ctx.fillStyle = "#524130";
      ctx.fillRect(x + 68, y - 24, 24, 26);
      ctx.fillStyle = "#9e7a42";
      ctx.beginPath();
      ctx.roundRect(x + 62, y - 30, 36, 9, 4);
      ctx.fill();

      // Boiler pressure gauge dial casing (needle animated live)
      this._drawGaugeBase(ctx, x + 132, y - 14, 18);

      // Subtle teal top rim light from breached upper deck
      ctx.strokeStyle = "rgba(130, 232, 240, 0.25)";
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(x + 24, y + 2);
      ctx.lineTo(x + w - 26, y + 2);
      ctx.stroke();

      ctx.restore();
    }

    _drawCondenserMachinery(ctx, rand) {
      // Tall vertical riveted steam condenser / piston column on right side
      const x = 740;
      const y = 218;
      const w = 104;
      const h = 214;

      ctx.save();
      // Ground shadow
      ctx.fillStyle = "rgba(2, 8, 12, 0.62)";
      ctx.beginPath();
      ctx.ellipse(x + w * 0.5, y + h + 6, w * 0.72, 16, 0, 0, Math.PI * 2);
      ctx.fill();

      // Heavy cast-iron pedestal base
      ctx.fillStyle = "#241d17";
      ctx.beginPath();
      ctx.roundRect(x - 10, y + h - 24, w + 20, 28, 6);
      ctx.fill();
      ctx.strokeStyle = "#100c09";
      ctx.lineWidth = 2;
      ctx.stroke();

      // Vertical tank body
      const colGrad = ctx.createLinearGradient(x, 0, x + w, 0);
      colGrad.addColorStop(0, "#1c2426");
      colGrad.addColorStop(0.28, "#725b43");
      colGrad.addColorStop(0.55, "#4c3929");
      colGrad.addColorStop(0.84, "#241b15");
      colGrad.addColorStop(1, "#120e0b");
      ctx.fillStyle = colGrad;
      ctx.beginPath();
      ctx.roundRect(x, y, w, h - 18, [34, 34, 8, 8]);
      ctx.fill();

      // Horizontal brass cooling fins along mid-section
      for (let fy = y + 66; fy <= y + 148; fy += 16) {
        ctx.fillStyle = "#6c5234";
        ctx.fillRect(x - 8, fy, w + 16, 7);
        ctx.fillStyle = "rgba(18, 22, 22, 0.6)";
        ctx.fillRect(x - 8, fy + 5, w + 16, 3);
      }

      // Rust & patina patches
      for (let i = 0; i < 10; i++) {
        const px = x + 10 + rand() * (w - 20);
        const py = y + 16 + rand() * (h - 46);
        ctx.fillStyle = i % 2 === 0
          ? "rgba(150, 62, 26, 0.34)"
          : "rgba(58, 134, 114, 0.28)";
        ctx.beginPath();
        ctx.ellipse(px, py, 6 + rand() * 10, 5 + rand() * 12, 0, 0, Math.PI * 2);
        ctx.fill();
      }

      // Brass pressure collar & bolts
      ctx.fillStyle = "#8a6a3a";
      ctx.fillRect(x - 4, y + 36, w + 8, 10);
      for (let bx = x + 6; bx < x + w; bx += 18) {
        ctx.fillStyle = "#d9bc7a";
        ctx.beginPath();
        ctx.arc(bx, y + 41, 2, 0, Math.PI * 2);
        ctx.fill();
      }

      // Mounted pressure gauge facing interior
      this._drawGaugeBase(ctx, x + 28, y + 184, 16);

      // Subtle teal rim highlight facing the center breach
      ctx.strokeStyle = "rgba(120, 228, 236, 0.28)";
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(x + 2, y + 34);
      ctx.lineTo(x + 2, y + h - 28);
      ctx.stroke();

      ctx.restore();
    }

    _drawGaugeBase(ctx, cx, cy, r) {
      ctx.save();
      // Pipe stem
      ctx.fillStyle = "#4d3c2b";
      ctx.fillRect(cx - 4, cy + r - 2, 8, 16);

      // Brass bezel
      ctx.fillStyle = "#b08b49";
      ctx.strokeStyle = "#1c150e";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx, cy, r + 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Aged parchment face
      const face = ctx.createRadialGradient(cx, cy - 3, 2, cx, cy, r);
      face.addColorStop(0, "#d8d1b5");
      face.addColorStop(0.8, "#9c9477");
      face.addColorStop(1, "#5c5742");
      ctx.fillStyle = face;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();

      // Red danger arc
      ctx.strokeStyle = "#b8352a";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(cx, cy, r - 4, -Math.PI * 0.25, Math.PI * 0.22);
      ctx.stroke();

      // Tick marks
      ctx.strokeStyle = "#2b251d";
      ctx.lineWidth = 1.4;
      for (let i = 0; i <= 8; i++) {
        const a = Math.PI * 0.78 + (i / 8) * Math.PI * 1.44;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * (r - 6), cy + Math.sin(a) * (r - 6));
        ctx.lineTo(cx + Math.cos(a) * (r - 2), cy + Math.sin(a) * (r - 2));
        ctx.stroke();
      }
      ctx.restore();
    }

    _drawProps(ctx) {
      // Waterlogged wooden barrel beside boiler
      this._drawBarrel(ctx, 294, 412, 34, 48);
      // Half-collapsed cargo crate near right condenser
      this._drawCrate(ctx, 646, 404, 58, 42);
      // Hanging rusted chain hoist near center-top breach
      this._drawHangingChain(ctx, 482, 66, 152);
      this._drawHangingChain(ctx, 326, 58, 92);
      this._drawHangingChain(ctx, 622, 60, 108);
    }

    _drawBarrel(ctx, cx, cy, w, h) {
      ctx.save();
      ctx.fillStyle = "rgba(2, 8, 12, 0.55)";
      ctx.beginPath();
      ctx.ellipse(cx, cy + h * 0.52, w * 0.65, 8, 0, 0, Math.PI * 2);
      ctx.fill();

      const grad = ctx.createLinearGradient(cx - w / 2, 0, cx + w / 2, 0);
      grad.addColorStop(0, "#1c140e");
      grad.addColorStop(0.35, "#573f2b");
      grad.addColorStop(0.75, "#332418");
      grad.addColorStop(1, "#140e0a");
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.ellipse(cx, cy, w * 0.52, h * 0.5, 0, 0, Math.PI * 2);
      ctx.fill();

      // Iron hoops
      ctx.strokeStyle = "#483529";
      ctx.lineWidth = 4;
      for (const oy of [-12, 12]) {
        ctx.beginPath();
        ctx.moveTo(cx - w * 0.48, cy + oy);
        ctx.quadraticCurveTo(cx, cy + oy + 5, cx + w * 0.48, cy + oy);
        ctx.stroke();
      }
      ctx.restore();
    }

    _drawCrate(ctx, x, y, w, h) {
      ctx.save();
      ctx.fillStyle = "rgba(2, 8, 12, 0.5)";
      ctx.fillRect(x - 4, y + h - 4, w + 8, 10);

      ctx.fillStyle = "#3f2e1e";
      ctx.strokeStyle = "#17110c";
      ctx.lineWidth = 2;
      ctx.fillRect(x, y, w, h);
      ctx.strokeRect(x, y, w, h);

      // Diagonal timber brace
      ctx.strokeStyle = "#2b1f14";
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(x + 4, y + h - 4);
      ctx.lineTo(x + w - 4, y + 4);
      ctx.stroke();

      ctx.strokeStyle = "rgba(110, 212, 220, 0.16)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x + 2, y + 1);
      ctx.lineTo(x + w - 2, y + 1);
      ctx.stroke();
      ctx.restore();
    }

    _drawHangingChain(ctx, x, topY, len) {
      ctx.save();
      ctx.strokeStyle = "#38302b";
      ctx.lineWidth = 2.6;
      const linkH = 10;
      for (let y = topY; y < topY + len; y += linkH) {
        ctx.beginPath();
        if (Math.floor((y - topY) / linkH) % 2 === 0) {
          ctx.ellipse(x, y, 4.5, 6, 0, 0, Math.PI * 2);
        } else {
          ctx.moveTo(x, y - 5);
          ctx.lineTo(x, y + 5);
        }
        ctx.stroke();
      }
      // Simple rusted hook at bottom
      ctx.strokeStyle = "#6e462d";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(x, topY + len + 7, 7, -Math.PI * 0.5, Math.PI * 0.95);
      ctx.stroke();
      ctx.restore();
    }

    _drawIronBracket(ctx, x, y, w, h) {
      ctx.fillStyle = "#2d2520";
      ctx.fillRect(x, y, w, h);
      ctx.fillStyle = "rgba(150, 62, 28, 0.42)";
      ctx.fillRect(x, y, w, h * 0.4);
      ctx.fillStyle = "#7a6d62";
      ctx.beginPath();
      ctx.arc(x + 5, y + h / 2, 1.8, 0, Math.PI * 2);
      ctx.arc(x + w - 5, y + h / 2, 1.8, 0, Math.PI * 2);
      ctx.fill();
    }

    _drawBarnacles(ctx, rand) {
      const clusters = [
        [98, 422], [116, 434], [250, 424], [740, 430], [848, 422], [872, 438],
        [182, 134], [786, 134], [120, 294]
      ];
      for (const [cx, cy] of clusters) {
        const count = 4 + Math.floor(rand() * 4);
        for (let i = 0; i < count; i++) {
          const bx = cx + (rand() - 0.5) * 26;
          const by = cy + (rand() - 0.5) * 14;
          const br = 2.5 + rand() * 3.8;
          ctx.fillStyle = rand() < 0.5 ? "#5d685c" : "#788070";
          ctx.beginPath();
          ctx.arc(bx, by, br, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = "#182422";
          ctx.beginPath();
          ctx.arc(bx, by, br * 0.42, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    // ------------------------------------------------------------------
    // UPDATE & LIVE RENDERING
    // ------------------------------------------------------------------
    update(dt) {
      this.time += dt;

      // Rising bubbles
      for (const b of this.bubbles) {
        b.y -= b.speed * dt;
        if (b.y < -12) {
          const vent = this.bubbleVents[b.ventIdx];
          b.y = vent.y;
          b.x = vent.x + (Math.random() - 0.5) * vent.spread;
        }
      }

      // Hissing pipe steam plumes diffusing into water
      for (let i = 0; i < this.steamPuffs.length; i++) {
        const p = this.steamPuffs[i];
        p.life -= dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vx *= 0.985;
        p.vy *= 0.99;
        p.r += dt * 14;
        if (p.life <= 0) {
          this.steamPuffs[i] = this._makeSteamPuff(p.src, Math.random, false);
        }
      }

      // Marine snow / sediment motes drifting inside the hold
      for (const m of this.motes) {
        m.x += (m.vx + Math.sin(this.time * 0.6 + m.phase) * 7) * dt;
        m.y += (m.vy + Math.cos(this.time * 0.45 + m.phase) * 5) * dt;
        if (m.x < -10) m.x = this.w + 10;
        else if (m.x > this.w + 10) m.x = -10;
        if (m.y < -10) m.y = this.h + 10;
        else if (m.y > this.h + 10) m.y = -10;
      }

      // Full-bleed margin particles
      for (const om of this.outerMotes) {
        om.y += om.speed * dt;
        if (om.y > 1.03) {
          om.y = -0.03;
          om.x = Math.random();
        }
      }
    }

    renderBackdrop(ctx, vp) {
      // Seamless deep ocean gradient extending across ultrawide or tall screens
      const ocean = ctx.createLinearGradient(0, 0, 0, vp.cssHeight);
      ocean.addColorStop(0, "#104658");
      ocean.addColorStop(0.32, "#07222f");
      ocean.addColorStop(0.75, "#031018");
      ocean.addColorStop(1, "#02080d");
      ctx.fillStyle = ocean;
      ctx.fillRect(0, 0, vp.cssWidth, vp.cssHeight);

      // Subtle glowing sunlight aura overhead outside the main frame
      const surfaceGlow = ctx.createRadialGradient(
        vp.cssWidth * 0.5, -20, 20,
        vp.cssWidth * 0.5, 0, Math.max(vp.cssWidth, vp.cssHeight) * 0.62
      );
      surfaceGlow.addColorStop(0, "rgba(72, 208, 224, 0.24)");
      surfaceGlow.addColorStop(1, "rgba(72, 208, 224, 0)");
      ctx.fillStyle = surfaceGlow;
      ctx.fillRect(0, 0, vp.cssWidth, vp.cssHeight);

      // Distant drifting ocean snow in full-bleed margins
      for (const om of this.outerMotes) {
        const sway = Math.sin(this.time * 0.9 + om.phase) * 8;
        ctx.fillStyle = `rgba(168, 232, 238, ${(om.alpha * 0.7).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(om.x * vp.cssWidth + sway, om.y * vp.cssHeight, om.r, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    renderInterior(ctx) {
      // 1. Blit pre-baked wooden decks, ribs, pipes, autoclave & condenser
      ctx.drawImage(this.staticCanvas, 0, 0);

      // 2. Animated boiler viewport glow & pressure gauge needles (only in static showcase mode)
      if (!this.puzzleRoom) {
        this._renderMachineryLive(ctx);
      }

      // 3. Underwater caustics shimmering across wooden deck & machinery
      this._renderCaustics(ctx);

      // 4. Hissing translucent steam puffs from pipe joints
      this._renderSteamPuffs(ctx);

      // 5. Swaying kelp fronds and hanging moss
      this._renderFlora(ctx);

      // 6. Rising bubble streams
      this._renderBubbles(ctx);

      // 7. Volumetric god-ray light shafts from upper deck breach
      this._renderGodRays(ctx);

      // 8. Drifting marine snow catching the sunbeams
      this._renderMarineSnow(ctx);
    }

    renderForeground(ctx) {
      // Subtle translucent dark water vignette reinforcing underwater depth
      const vig = ctx.createRadialGradient(
        this.w * 0.5, this.h * 0.45, this.w * 0.34,
        this.w * 0.5, this.h * 0.5, this.w * 0.62
      );
      vig.addColorStop(0, "rgba(0, 0, 0, 0)");
      vig.addColorStop(1, "rgba(2, 12, 18, 0.36)");
      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, this.w, this.h);

      // Crisp brass-and-oak frame border so playfield bounds remain readable on all screens
      ctx.strokeStyle = "rgba(86, 186, 194, 0.22)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(1, 1, this.w - 2, this.h - 2, 12);
      ctx.stroke();
    }

    _renderMachineryLive(ctx) {
      const t = this.time;

      // Boiler viewport flickering amber furnace + bioluminescent steam glow
      const flicker = 0.85 + 0.15 * Math.sin(t * 7.2) * Math.sin(t * 3.1);
      const vx = 172;
      const vy = 348;
      const glow = ctx.createRadialGradient(vx, vy, 2, vx, vy, 58);
      glow.addColorStop(0, `rgba(255, 196, 86, ${(0.52 * flicker).toFixed(3)})`);
      glow.addColorStop(0.45, `rgba(232, 122, 34, ${(0.22 * flicker).toFixed(3)})`);
      glow.addColorStop(1, "rgba(232, 122, 34, 0)");
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(vx, vy, 58, 0, Math.PI * 2);
      ctx.fill();

      const core = ctx.createRadialGradient(vx - 3, vy - 3, 2, vx, vy, 20);
      core.addColorStop(0, "#fff2bd");
      core.addColorStop(0.55, "#ffae3d");
      core.addColorStop(1, "#702814");
      ctx.fillStyle = core;
      ctx.beginPath();
      ctx.arc(vx, vy, 19, 0, Math.PI * 2);
      ctx.fill();

      // Viewport glass highlight
      ctx.strokeStyle = "rgba(255, 244, 212, 0.45)";
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(vx, vy, 14, Math.PI * 1.15, Math.PI * 1.55);
      ctx.stroke();

      // Turning brass flywheel behind condenser column
      ctx.save();
      ctx.translate(724, 344);
      ctx.rotate(t * 0.85);
      ctx.strokeStyle = "#7c5f34";
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(0, 0, 22, 0, Math.PI * 2);
      ctx.stroke();
      ctx.lineWidth = 3;
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(Math.cos(a) * 22, Math.sin(a) * 22);
        ctx.stroke();
      }
      ctx.fillStyle = "#c9a45e";
      ctx.beginPath();
      ctx.arc(0, 0, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // Jittering pressure gauge needles
      this._drawNeedle(ctx, 234, 280, 14, 0.52 + Math.sin(t * 1.7) * 0.22 + Math.sin(t * 11) * 0.04);
      this._drawNeedle(ctx, 768, 402, 12, -0.35 + Math.sin(t * 2.2 + 1.2) * 0.28 + Math.sin(t * 9) * 0.04);
    }

    _drawNeedle(ctx, cx, cy, r, angle) {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(angle);
      ctx.strokeStyle = "#8c1d18";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-4, 0);
      ctx.lineTo(r - 2, 0);
      ctx.stroke();
      ctx.fillStyle = "#2b241c";
      ctx.beginPath();
      ctx.arc(0, 0, 2.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    _renderCaustics(ctx) {
      ctx.save();
      ctx.globalCompositeOperation = "screen";
      const t = this.time;

      // Shimmering aqua caustic ribbons undulating across the main wooden deck
      for (let i = 0; i < 6; i++) {
        const y = 426 + i * 19;
        ctx.strokeStyle = `rgba(74, 212, 224, ${(0.08 + 0.03 * Math.sin(t * 1.8 + i)).toFixed(3)})`;
        ctx.lineWidth = 2 + (i % 2);
        ctx.beginPath();
        for (let x = 120; x <= this.w - 120; x += 28) {
          const wave = Math.sin(x * 0.028 + t * 1.9 + i * 1.3) * 4.5 +
                       Math.cos(x * 0.052 - t * 1.4 + i) * 2.5;
          if (x === 120) ctx.moveTo(x, y + wave);
          else ctx.lineTo(x, y + wave);
        }
        ctx.stroke();
      }
      ctx.restore();
    }

    _renderSteamPuffs(ctx) {
      ctx.save();
      for (const p of this.steamPuffs) {
        const ratio = p.life / p.maxLife;
        const alpha = Math.sin(ratio * Math.PI) * 0.24;
        const g = ctx.createRadialGradient(p.x, p.y, 1, p.x, p.y, p.r);
        g.addColorStop(0, `${p.src.color}${alpha.toFixed(3)})`);
        g.addColorStop(1, `${p.src.color}0)`);
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    _renderFlora(ctx) {
      const t = this.time;

      // Hanging moss / algae strands swaying softly under ceiling beams & pipes
      ctx.save();
      ctx.strokeStyle = "#1b5849";
      ctx.lineWidth = 2.6;
      ctx.lineCap = "round";
      for (const m of this.moss) {
        const sway = Math.sin(t * 1.2 + m.phase) * 9;
        ctx.beginPath();
        ctx.moveTo(m.x, m.y);
        ctx.quadraticCurveTo(m.x + sway * 0.5, m.y + m.len * 0.55, m.x + sway, m.y + m.len);
        ctx.stroke();
      }

      // Lush underwater kelp fronds along deck seams and curved hull ribs
      for (const k of this.kelp) {
        ctx.strokeStyle = k.color;
        ctx.lineWidth = k.width;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(k.x, k.y);
        const segH = k.h / k.segs;
        let prevX = k.x;
        let prevY = k.y;
        for (let s = 1; s <= k.segs; s++) {
          const frac = s / k.segs;
          const nx = k.x + Math.sin(t * 1.15 + k.phase - frac * 2.1) * (frac * 24);
          const ny = k.y - s * segH;
          ctx.quadraticCurveTo(prevX, (prevY + ny) * 0.5, nx, ny);
          prevX = nx;
          prevY = ny;
        }
        ctx.stroke();

        // Faint teal edge catch-light on swaying kelp tip
        ctx.strokeStyle = "rgba(88, 212, 198, 0.16)";
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
      ctx.restore();
    }

    _renderBubbles(ctx) {
      ctx.save();
      for (const b of this.bubbles) {
        const bx = b.x + Math.sin(this.time * b.wobbleFreq + b.phase) * b.wobbleAmp;
        ctx.strokeStyle = `rgba(182, 245, 255, ${b.alpha.toFixed(3)})`;
        ctx.fillStyle = `rgba(116, 224, 238, ${(b.alpha * 0.22).toFixed(3)})`;
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.arc(bx, b.y, b.r, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        // Tiny bright specular crescent
        ctx.fillStyle = `rgba(235, 255, 255, ${(b.alpha * 0.9).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(bx - b.r * 0.32, b.y - b.r * 0.32, Math.max(0.7, b.r * 0.26), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    _renderGodRays(ctx) {
      ctx.save();
      ctx.globalCompositeOperation = "screen";
      const t = this.time;

      for (const r of this.godRays) {
        const pulse = 0.72 + 0.28 * Math.sin(t * r.speed + r.phase);
        const drift = Math.sin(t * r.speed * 0.65 + r.phase) * 18;
        const grad = ctx.createLinearGradient(r.x, 0, r.x + r.slant, this.h);
        grad.addColorStop(0, `rgba(124, 240, 248, ${(r.alpha * pulse).toFixed(3)})`);
        grad.addColorStop(0.55, `rgba(54, 178, 196, ${(r.alpha * 0.45 * pulse).toFixed(3)})`);
        grad.addColorStop(1, "rgba(22, 92, 112, 0)");

        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.moveTo(r.x - r.topW * 0.5, 0);
        ctx.lineTo(r.x + r.topW * 0.5, 0);
        ctx.lineTo(r.x + r.slant + r.botW * 0.5 + drift, this.h);
        ctx.lineTo(r.x + r.slant - r.botW * 0.5 + drift, this.h);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }

    _renderMarineSnow(ctx) {
      ctx.save();
      for (const m of this.motes) {
        // Motes brighten subtly when passing through central sunlit water column
        const inLight = m.x > 260 && m.x < 720 ? 1.25 : 0.72;
        const a = Math.min(0.8, m.alpha * inLight);
        ctx.fillStyle = `rgba(202, 242, 246, ${a.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(m.x, m.y, m.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  window.GalleonEnvironment = GalleonEnvironment;
})();
