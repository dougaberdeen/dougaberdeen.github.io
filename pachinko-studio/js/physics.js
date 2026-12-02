/* Pachinko Studio — 480Hz Sub-Stepped 2.5D Rigid-Body Physics Engine */
(function (global) {
  'use strict';

  const { BOARD, expandNailCluster, getRailPolyline } = global.PachinkoCore;

  const BASE_GRAVITY = 1780; // mm/s^2 scaled for authentic tactile pacing
  const SUBSTEPS = 8;
  const HEAT_COLS = 48;
  const HEAT_ROWS = 54;
  const MAX_ACTIVE_BALLS = 90;

  class PachinkoPhysics {
    constructor(boardState, callbacks) {
      this.callbacks = callbacks || {};
      this.balls = [];
      this.nextBallId = 1;
      this.time = 0;

      // Dynamic component runtime state keyed by component id
      this.compState = new Map();
      // Compiled static primitives for fast sub-stepped collisions
      this.staticPins = [];
      this.staticSegments = [];
      this.bumpers = [];
      this.windmills = [];
      this.tulips = [];
      this.chuckers = [];
      this.attackers = [];
      this.wings = [];
      this.pockets = [];
      this.warps = [];

      // Fever / Jackpot state
      this.feverTimer = 0;
      this.reelSpinTimer = 0;
      this.reelDigits = [7, 7, 7];
      this.reelTarget = [7, 7, 7];
      this.reelPendingWin = false;
      this.chuckerHitsSinceJackpot = 0;

      // Telemetry & Heatmap
      this.heatmap = new Float32Array(HEAT_COLS * HEAT_ROWS);
      this.heatmapMax = 1;
      this.resetStats();

      // Particle/FX event queue consumed by 3D renderer
      this.fxQueue = [];

      this.setBoard(boardState);
    }

    resetStats() {
      this.stats = {
        ballsLaunched: 0,
        ballsWon: 0,
        ballsLost: 0,
        scorePoints: 0,
        fevers: 0,
        jamsNudged: 0,
        hitsByType: { tulip: 0, chucker: 0, attacker: 0, wings: 0, pocket: 0, bumper: 0, warp: 0 },
        hitsByComp: {},
        ballBank: 120,
      };
      this.heatmap.fill(0);
      this.heatmapMax = 1;
    }

    clearBalls() {
      this.balls = [];
      this.fxQueue = [];
    }

    setBoard(boardState) {
      this.board = boardState;
      this.physicsCfg = Object.assign(
        { tiltDeg: 4.0, gravityScale: 1.0, restitutionScale: 1.0, chaosJitter: 0.08 },
        boardState.physics || {}
      );
      this._compileBoard();
    }

    _compileBoard() {
      this.staticPins = [];
      this.staticSegments = [];
      this.bumpers = [];
      this.windmills = [];
      this.tulips = [];
      this.chuckers = [];
      this.attackers = [];
      this.wings = [];
      this.pockets = [];
      this.warps = [];

      const comps = this.board.components || [];
      const activeIds = new Set();

      for (const c of comps) {
        activeIds.add(c.id);
        let st = this.compState.get(c.id);

        if (c.type === 'nail') {
          this.staticPins.push({ x: c.x, y: c.y, r: c.radius || 2.3, id: c.id });
        } else if (c.type === 'nail_cluster') {
          const pts = expandNailCluster(c);
          for (const p of pts) {
            this.staticPins.push({ x: p.x, y: p.y, r: p.r, id: c.id });
          }
        } else if (c.type === 'rail') {
          const pts = getRailPolyline(c);
          const halfT = (c.thickness || 5) * 0.5;
          const bounce = c.bounce != null ? c.bounce : 0.65;
          for (let i = 0; i < pts.length - 1; i++) {
            this.staticSegments.push({
              ax: pts[i].x, ay: pts[i].y,
              bx: pts[i + 1].x, by: pts[i + 1].y,
              r: halfT, bounce, id: c.id,
            });
          }
        } else if (c.type === 'bumper') {
          if (!st) st = { flash: 0 };
          this.compState.set(c.id, st);
          this.bumpers.push({ comp: c, state: st });
        } else if (c.type === 'windmill') {
          if (!st) st = { angle: 0, omega: 0, clickAccum: 0 };
          this.compState.set(c.id, st);
          this.windmills.push({ comp: c, state: st });
        } else if (c.type === 'tulip') {
          if (!st) {
            st = {
              open: !!c.startsOpen,
              openAmount: c.startsOpen ? 1 : 0,
              flash: 0,
              closeDelay: 0,
            };
          }
          this.compState.set(c.id, st);
          this.tulips.push({ comp: c, state: st });
        } else if (c.type === 'chucker') {
          if (!st) st = { flash: 0 };
          this.compState.set(c.id, st);
          this.chuckers.push({ comp: c, state: st });
        } else if (c.type === 'attacker') {
          if (!st) st = { openAmount: c.alwaysOpen ? 1 : 0, flash: 0 };
          this.compState.set(c.id, st);
          this.attackers.push({ comp: c, state: st });
        } else if (c.type === 'wings') {
          if (!st) st = { phase: 0, openAmount: 0, flash: 0 };
          this.compState.set(c.id, st);
          this.wings.push({ comp: c, state: st });
        } else if (c.type === 'pocket') {
          if (!st) st = { flash: 0 };
          this.compState.set(c.id, st);
          this.pockets.push({ comp: c, state: st });
        } else if (c.type === 'warp') {
          if (!st) st = { flash: 0 };
          this.compState.set(c.id, st);
          this.warps.push({ comp: c, state: st });
        }
      }

      // Prune removed components
      for (const k of Array.from(this.compState.keys())) {
        if (!activeIds.has(k)) this.compState.delete(k);
      }
    }

    /**
     * Launches a steel ball via either Classic Arch Shooter or Direct Angle Injector.
     */
    launchBall(opts) {
      if (this.balls.length >= MAX_ACTIVE_BALLS) return null;
      const mode = (opts && opts.mode) || 'arch';
      const power = Math.max(0.15, Math.min(1.0, (opts && opts.power != null) ? opts.power : 0.62));
      const jitter = this.physicsCfg.chaosJitter || 0.08;
      const rand = () => (Math.random() - 0.5) * 2;

      let x, y, vx, vy, inShooter;

      if (mode === 'turret') {
        const turretX = Math.max(105, Math.min(395, (opts && opts.turretX != null) ? opts.turretX : BOARD.PLAY_CX));
        const angleDeg = Math.max(-72, Math.min(72, (opts && opts.angleDeg != null) ? opts.angleDeg : 0));
        // Place nozzle just inside the top arch at turretX
        const dx = turretX - BOARD.ARCH_CX;
        const maxR = BOARD.ARCH_OUTER_R - 14;
        const archY = BOARD.ARCH_CY - Math.sqrt(Math.max(100, maxR * maxR - dx * dx));
        x = turretX;
        y = Math.max(24, archY + 8);
        const speed = (280 + power * 960) * (1 + rand() * 0.015 * jitter);
        const rad = ((90 - angleDeg) * Math.PI) / 180; // 0 deg = straight down (+Y), +deg = right, -deg = left
        vx = Math.cos(rad) * speed;
        vy = Math.sin(rad) * speed;
        inShooter = false;
      } else {
        // Classic left-rail arch shooter!
        // Calibrated for BASE_GRAVITY=1780 & arch height 440mm:
        // Low power (20-40%) -> drops left; Medium (45-70%) -> center Tenkugi; High (75-100%) -> right bounce rubber!
        x = BOARD.LAUNCH_X + rand() * 0.6;
        y = BOARD.LAUNCH_Y;
        const speed = (1165 + power * 365) * (1 + rand() * 0.014 * jitter);
        vx = rand() * 6 * jitter;
        vy = -speed;
        inShooter = true;
      }

      const ball = {
        id: this.nextBallId++,
        x, y, vx, vy,
        spin: 0,
        inShooter,
        age: 0,
        stuckTime: 0,
        warping: null, // { comp, t, duration, sx, sy, ex, ey }
        trail: [],
      };
      this.balls.push(ball);
      this.stats.ballsLaunched++;
      this.stats.ballBank = Math.max(0, this.stats.ballBank - 1);
      if (this.callbacks.onLaunch) this.callbacks.onLaunch(power);
      return ball;
    }

    /**
     * Computes a clean preview trajectory curve (for UI aim guide).
     */
    computeLaunchPreview(opts) {
      const mode = (opts && opts.mode) || 'arch';
      const power = Math.max(0.15, Math.min(1.0, (opts && opts.power != null) ? opts.power : 0.62));
      const tiltRad = ((this.physicsCfg.tiltDeg || 4) * Math.PI) / 180;
      const g = BASE_GRAVITY * Math.cos(tiltRad) * (this.physicsCfg.gravityScale || 1.0);
      const R = BOARD.BALL_RADIUS;

      let x, y, vx, vy, inShooter;
      if (mode === 'turret') {
        const turretX = Math.max(105, Math.min(395, (opts && opts.turretX != null) ? opts.turretX : BOARD.PLAY_CX));
        const angleDeg = Math.max(-72, Math.min(72, (opts && opts.angleDeg != null) ? opts.angleDeg : 0));
        const dx = turretX - BOARD.ARCH_CX;
        const maxR = BOARD.ARCH_OUTER_R - 14;
        const archY = BOARD.ARCH_CY - Math.sqrt(Math.max(100, maxR * maxR - dx * dx));
        x = turretX;
        y = Math.max(24, archY + 8);
        const speed = 280 + power * 960;
        const rad = ((90 - angleDeg) * Math.PI) / 180;
        vx = Math.cos(rad) * speed;
        vy = Math.sin(rad) * speed;
        inShooter = false;
      } else {
        x = BOARD.LAUNCH_X;
        y = BOARD.LAUNCH_Y;
        vx = 0;
        vy = -(1165 + power * 365);
        inShooter = true;
      }

      const pts = [{ x, y }];
      const dt = 0.004;
      const steps = mode === 'turret' ? 110 : 210;
      const exitRad = (BOARD.SHOOTER_EXIT_DEG * Math.PI) / 180;

      for (let s = 0; s < steps; s++) {
        vy += g * dt;
        x += vx * dt;
        y += vy * dt;

        // Outer arch containment
        if (y < BOARD.ARCH_CY) {
          const dx = x - BOARD.ARCH_CX;
          const dy = y - BOARD.ARCH_CY;
          const d = Math.hypot(dx, dy);
          const maxR = BOARD.ARCH_OUTER_R - R;
          if (d > maxR && d > 0.001) {
            const nx = dx / d, ny = dy / d;
            x = BOARD.ARCH_CX + nx * maxR;
            y = BOARD.ARCH_CY + ny * maxR;
            const vn = vx * nx + vy * ny;
            if (vn > 0) {
              const e = inShooter ? 0.05 : 0.45;
              vx -= (1 + e) * vn * nx;
              vy -= (1 + e) * vn * ny;
              // Slight rolling friction along arch
              vx *= 0.9992;
              vy *= 0.9992;
            }
          }
          if (inShooter) {
            const ang = Math.atan2(dy, dx);
            if (ang > exitRad && ang < 0) {
              inShooter = false;
            }
          }
        } else {
          if (inShooter && x < BOARD.PLAY_LEFT) {
            const minX = (BOARD.ARCH_CX - BOARD.ARCH_OUTER_R) + R;
            const maxX = BOARD.PLAY_LEFT - R - 1;
            if (x < minX) { x = minX; vx = Math.abs(vx) * 0.2; }
            if (x > maxX) { x = maxX; vx = -Math.abs(vx) * 0.2; }
          } else {
            if (x < BOARD.PLAY_LEFT + R) { x = BOARD.PLAY_LEFT + R; vx = Math.abs(vx) * 0.5; }
            if (x > BOARD.PLAY_RIGHT - R) { x = BOARD.PLAY_RIGHT - R; vx = -Math.abs(vx) * 0.5; }
          }
        }

        if (s % 4 === 0) pts.push({ x, y });
        if (!inShooter && y > 360) break;
      }
      return pts;
    }

    /**
     * Advance physics simulation by dt seconds (clamped for stability).
     */
    step(dtRaw, recordVisuals) {
      const dt = Math.min(0.033, Math.max(0.001, dtRaw));
      const subDt = dt / SUBSTEPS;
      const tiltRad = ((this.physicsCfg.tiltDeg || 4) * Math.PI) / 180;
      const gravity = BASE_GRAVITY * Math.cos(tiltRad) * (this.physicsCfg.gravityScale || 1.0);
      const restScale = this.physicsCfg.restitutionScale || 1.0;

      // Update Fever timer & digital reels
      this._updateFever(dt);

      // Decay flashes
      for (const st of this.compState.values()) {
        if (st.flash > 0) st.flash = Math.max(0, st.flash - dt * 3.2);
      }

      for (let s = 0; s < SUBSTEPS; s++) {
        this.time += subDt;
        this._stepDynamicParts(subDt);
        this._stepBalls(subDt, gravity, restScale, recordVisuals !== false);
      }

      // Record trails & heatmap once per frame
      for (const b of this.balls) {
        if (!b.inShooter && !b.warping) {
          const hx = Math.floor((b.x / BOARD.W) * HEAT_COLS);
          const hy = Math.floor((b.y / BOARD.H) * HEAT_ROWS);
          if (hx >= 0 && hx < HEAT_COLS && hy >= 0 && hy < HEAT_ROWS) {
            const idx = hy * HEAT_COLS + hx;
            this.heatmap[idx] += 1;
            if (this.heatmap[idx] > this.heatmapMax) this.heatmapMax = this.heatmap[idx];
          }
          if (recordVisuals !== false) {
            b.trail.push({ x: b.x, y: b.y });
            if (b.trail.length > 16) b.trail.shift();
          }
        }
      }
    }

    _updateFever(dt) {
      if (this.feverTimer > 0) {
        this.feverTimer = Math.max(0, this.feverTimer - dt);
      }
      if (this.reelSpinTimer > 0) {
        this.reelSpinTimer -= dt;
        const spinRate = Math.floor(this.time * 24);
        if (this.reelSpinTimer > 1.0) {
          this.reelDigits = [(spinRate) % 9 + 1, (spinRate + 3) % 9 + 1, (spinRate + 6) % 9 + 1];
        } else if (this.reelSpinTimer > 0.55) {
          this.reelDigits = [this.reelTarget[0], (spinRate + 3) % 9 + 1, (spinRate + 6) % 9 + 1];
        } else if (this.reelSpinTimer > 0.15) {
          this.reelDigits = [this.reelTarget[0], this.reelTarget[1], (spinRate + 6) % 9 + 1];
        } else {
          this.reelDigits = this.reelTarget.slice();
          this.reelSpinTimer = 0;
          if (this.reelPendingWin) {
            this.reelPendingWin = false;
            this.feverTimer = 10.5;
            this.stats.fevers++;
            // Open all tulips in celebration!
            for (const t of this.tulips) {
              t.state.open = true;
              t.state.flash = 1.0;
            }
            this.fxQueue.push({ type: 'fever', x: BOARD.PLAY_CX, y: 180 });
            if (this.callbacks.onFever) this.callbacks.onFever();
          }
        }
      }
    }

    _stepDynamicParts(dt) {
      const feverActive = this.feverTimer > 0;

      // Windmills viscous drag
      for (const w of this.windmills) {
        const damp = Math.pow(w.comp.damping || 0.985, dt * 60);
        w.state.omega *= damp;
        if (Math.abs(w.state.omega) < 0.02) w.state.omega = 0;
        const dAng = w.state.omega * dt;
        w.state.angle += dAng;
        w.state.clickAccum += Math.abs(dAng);
        const clickStep = (Math.PI * 2) / Math.max(3, w.comp.blades || 4);
        if (w.state.clickAccum >= clickStep) {
          w.state.clickAccum -= clickStep;
          if (Math.abs(w.state.omega) > 2.2 && this.callbacks.onWindmillClick) {
            this.callbacks.onWindmillClick(w.state.omega);
          }
        }
      }

      // Tulips petal interpolation
      for (const t of this.tulips) {
        if (t.state.closeDelay > 0) {
          t.state.closeDelay -= dt;
          if (t.state.closeDelay <= 0) t.state.open = false;
        }
        const target = t.state.open ? 1 : 0;
        const diff = target - t.state.openAmount;
        t.state.openAmount += diff * Math.min(1, dt * 14);
      }

      // Attackers door interpolation
      for (const a of this.attackers) {
        const target = (feverActive || a.comp.alwaysOpen) ? 1 : 0;
        a.state.openAmount += (target - a.state.openAmount) * Math.min(1, dt * 10);
      }

      // Hanemono wings cyclic flapping
      for (const wg of this.wings) {
        const period = Math.max(1.2, wg.comp.cycleSec || 3.6);
        if (wg.comp.alwaysCycle || feverActive) {
          wg.state.phase = (wg.state.phase + dt / period) % 1;
          // Open smoothly for 48% of cycle (or 72% during Fever)
          const openRatio = feverActive ? 0.72 : 0.46;
          const p = wg.state.phase;
          let target = 0;
          if (p < openRatio) {
            target = Math.sin((p / openRatio) * Math.PI);
            target = Math.min(1, target * 1.45);
          }
          wg.state.openAmount += (target - wg.state.openAmount) * Math.min(1, dt * 16);
        } else {
          wg.state.openAmount += (0 - wg.state.openAmount) * Math.min(1, dt * 10);
        }
      }
    }

    _stepBalls(dt, gravity, restScale, emitFx) {
      const R = BOARD.BALL_RADIUS;
      const exitRad = (BOARD.SHOOTER_EXIT_DEG * Math.PI) / 180;
      const toRemove = new Set();

      for (let i = 0; i < this.balls.length; i++) {
        const b = this.balls[i];
        b.age += dt;

        // Handle Warp Transit
        if (b.warping) {
          b.warping.t += dt;
          const u = Math.min(1, b.warping.t / b.warping.duration);
          // Smooth cubic ease along elevated control point
          const mx = (b.warping.sx + b.warping.ex) * 0.5;
          const my = Math.min(b.warping.sy, b.warping.ey) - 34;
          const inv = 1 - u;
          b.x = inv * inv * b.warping.sx + 2 * inv * u * mx + u * u * b.warping.ex;
          b.y = inv * inv * b.warping.sy + 2 * inv * u * my + u * u * b.warping.ey;
          if (u >= 1) {
            const angRad = ((b.warping.comp.exitAngle || 90) * Math.PI) / 180;
            const exitSpeed = 240;
            b.vx = Math.cos(angRad) * exitSpeed;
            b.vy = Math.sin(angRad) * exitSpeed;
            b.warping = null;
          }
          continue;
        }

        // Apply gravity & subtle air/glass drag
        b.vy += gravity * dt;
        const airDrag = 1 - 0.08 * dt;
        b.vx *= airDrag;
        b.vy *= airDrag;
        b.spin *= (1 - 1.5 * dt);

        b.x += b.vx * dt;
        b.y += b.vy * dt;

        // 1. Cabinet Outer Arch & Perimeter Containment
        this._collideCabinet(b, R, exitRad, restScale);

        if (b.inShooter) {
          // If weak launch fell back down to bottom of shooter track, nudge or clear
          if (b.y > BOARD.LAUNCH_Y + 12) {
            b.y = BOARD.LAUNCH_Y + 12;
            b.vy = -Math.max(1250, Math.abs(b.vy) * 1.1);
          }
          continue;
        }

        // 2. Static Brass Nails (Pins)
        const nailRest = Math.min(0.92, 0.72 * restScale);
        for (let p = 0; p < this.staticPins.length; p++) {
          const pin = this.staticPins[p];
          const hitSpeed = this._collideBallCircle(b, pin.x, pin.y, pin.r, nailRest, 0.14);
          if (hitSpeed > 45 && emitFx) {
            if (this.callbacks.onNailHit) this.callbacks.onNailHit(hitSpeed);
          }
        }

        // 3. Static Guide Rails
        for (let g = 0; g < this.staticSegments.length; g++) {
          const seg = this.staticSegments[g];
          this._collideBallSegment(b, seg.ax, seg.ay, seg.bx, seg.by, seg.r, Math.min(0.95, seg.bounce * restScale), 0, 0);
        }

        // 4. Elastic Bumpers
        for (let k = 0; k < this.bumpers.length; k++) {
          const { comp, state } = this.bumpers[k];
          const hitSpeed = this._collideBallCircle(b, comp.x, comp.y, comp.radius || 14, comp.bounce || 1.25, 0.06, 130);
          if (hitSpeed > 25) {
            state.flash = 1.0;
            this.stats.hitsByType.bumper++;
            this.stats.scorePoints += (comp.points || 2);
            if (emitFx) {
              this.fxQueue.push({ type: 'bumper', x: comp.x, y: comp.y, color: comp.color || '#f97316' });
              if (this.callbacks.onBumperHit) this.callbacks.onBumperHit();
            }
          }
        }

        // 5. Rotating Windmills (Coupled rigid-body blades!)
        for (let w = 0; w < this.windmills.length; w++) {
          this._collideWindmill(b, this.windmills[w], restScale);
        }

        // 6. Tulip Pockets
        for (let t = 0; t < this.tulips.length; t++) {
          if (this._collideTulip(b, this.tulips[t], restScale, emitFx)) {
            toRemove.add(b.id);
            break;
          }
        }
        if (toRemove.has(b.id)) continue;

        // 7. Start Chuckers (Heso)
        for (let ch = 0; ch < this.chuckers.length; ch++) {
          if (this._collideChucker(b, this.chuckers[ch], restScale, emitFx)) {
            toRemove.add(b.id);
            break;
          }
        }
        if (toRemove.has(b.id)) continue;

        // 8. Bonus Attackers
        for (let at = 0; at < this.attackers.length; at++) {
          if (this._collideAttacker(b, this.attackers[at], restScale, emitFx)) {
            toRemove.add(b.id);
            break;
          }
        }
        if (toRemove.has(b.id)) continue;

        // 9. Hanemono Mechanical Wings
        for (let wg = 0; wg < this.wings.length; wg++) {
          if (this._collideWings(b, this.wings[wg], restScale, emitFx)) {
            toRemove.add(b.id);
            break;
          }
        }
        if (toRemove.has(b.id)) continue;

        // 10. Fixed Prize Pockets
        for (let pk = 0; pk < this.pockets.length; pk++) {
          if (this._collidePocket(b, this.pockets[pk], restScale, emitFx)) {
            toRemove.add(b.id);
            break;
          }
        }
        if (toRemove.has(b.id)) continue;

        // 11. Warp Tunnels
        for (let wp = 0; wp < this.warps.length; wp++) {
          const { comp, state } = this.warps[wp];
          const d = Math.hypot(b.x - comp.x, b.y - comp.y);
          if (d < (comp.radius || 13) * 0.85 && b.age > 0.25) {
            state.flash = 1.0;
            this.stats.hitsByType.warp++;
            b.warping = {
              comp,
              t: 0,
              duration: 0.34,
              sx: b.x, sy: b.y,
              ex: comp.exitX != null ? comp.exitX : BOARD.PLAY_CX,
              ey: comp.exitY != null ? comp.exitY : comp.y + 80,
            };
            if (emitFx) {
              this.fxQueue.push({ type: 'warp', x: comp.x, y: comp.y, color: comp.color || '#a78bfa' });
              if (this.callbacks.onWarp) this.callbacks.onWarp();
            }
            break;
          }
        }

        // 12. Out Hole (Bottom Drainage)
        if (b.y > BOARD.OUT_HOLE_Y + 6) {
          toRemove.add(b.id);
          this.stats.ballsLost++;
          continue;
        }

        // 13. Anti-jam micro-nudge (realistic cabinet vibration if ball bridges on user nails)
        const spd = Math.hypot(b.vx, b.vy);
        if (spd < 16) {
          b.stuckTime += dt;
          if (b.stuckTime > 0.65) {
            b.vx += (Math.random() - 0.5) * 260;
            b.vy -= 140;
            b.stuckTime = 0;
            this.stats.jamsNudged++;
          }
        } else {
          b.stuckTime = Math.max(0, b.stuckTime - dt * 2);
        }
      }

      // 14. Ball-to-Ball Elastic Steel Collisions
      const minD = R * 2;
      const minD2 = minD * minD;
      const ballRest = Math.min(0.95, 0.84 * restScale);
      for (let i = 0; i < this.balls.length; i++) {
        const a = this.balls[i];
        if (a.warping || toRemove.has(a.id)) continue;
        for (let j = i + 1; j < this.balls.length; j++) {
          const b = this.balls[j];
          if (b.warping || toRemove.has(b.id)) continue;
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const d2 = dx * dx + dy * dy;
          if (d2 < minD2 && d2 > 0.0001) {
            const d = Math.sqrt(d2);
            const nx = dx / d, ny = dy / d;
            const pen = (minD - d) * 0.5;
            a.x -= nx * pen; a.y -= ny * pen;
            b.x += nx * pen; b.y += ny * pen;

            const rvx = b.vx - a.vx;
            const rvy = b.vy - a.vy;
            const vn = rvx * nx + rvy * ny;
            if (vn < 0) {
              const imp = -(1 + ballRest) * vn * 0.5;
              a.vx -= imp * nx; a.vy -= imp * ny;
              b.vx += imp * nx; b.vy += imp * ny;
            }
          }
        }
      }

      if (toRemove.size > 0) {
        this.balls = this.balls.filter((b) => !toRemove.has(b.id));
      }
    }

    _collideCabinet(b, R, exitRad, restScale) {
      // Top circular arch (y < ARCH_CY)
      if (b.y < BOARD.ARCH_CY) {
        const dx = b.x - BOARD.ARCH_CX;
        const dy = b.y - BOARD.ARCH_CY;
        const d = Math.hypot(dx, dy);
        const maxR = BOARD.ARCH_OUTER_R - R;

        if (d > maxR && d > 0.001) {
          const nx = dx / d, ny = dy / d;
          b.x = BOARD.ARCH_CX + nx * maxR;
          b.y = BOARD.ARCH_CY + ny * maxR;
          const vn = b.vx * nx + b.vy * ny;
          if (vn > 0) {
            // Right-side bounce rubber cushion around -35..0 deg kicks fast balls gently inward into right playfield!
            const ang = Math.atan2(dy, dx);
            const isBounceRubber = !b.inShooter && ang > -0.62 && ang < 0.04;
            const e = b.inShooter ? 0.05 : (isBounceRubber ? 0.62 : 0.45 * restScale);
            b.vx -= (1 + e) * vn * nx;
            b.vy -= (1 + e) * vn * ny;
            if (isBounceRubber && b.vx > -120) {
              // Authentic angled bounce rubber deflects strong shots back into the nail matrix
              b.vx -= 140;
              b.vy *= 0.72;
            }
            // Subtle rolling drag along the outer chrome rail
            const tx = -ny, ty = nx;
            const vt = b.vx * tx + b.vy * ty;
            b.vx -= vt * 0.0008 * tx;
            b.vy -= vt * 0.0008 * ty;
          }
        }

        const ang = Math.atan2(dy, dx);
        if (b.inShooter) {
          // Inner curved shooter rail keeps ball in lane until exitRad
          if (ang <= exitRad || ang > 0) {
            const minR = BOARD.ARCH_INNER_R + R;
            if (d < minR && d > 0.001) {
              const nx = dx / d, ny = dy / d;
              b.x = BOARD.ARCH_CX + nx * minR;
              b.y = BOARD.ARCH_CY + ny * minR;
              const vn = b.vx * nx + b.vy * ny;
              if (vn < 0) {
                b.vx -= 1.15 * vn * nx;
                b.vy -= 1.15 * vn * ny;
              }
            }
          } else {
            // Exited the shooter lane into the active playfield!
            b.inShooter = false;
          }
        } else {
          // One-way flap prevents playfield balls from re-entering the left shooter lane!
          if (ang < exitRad && ang > -Math.PI) {
            const maxPlayR = BOARD.ARCH_INNER_R - R;
            if (d > maxPlayR && d > 0.001) {
              const nx = dx / d, ny = dy / d;
              b.x = BOARD.ARCH_CX + nx * maxPlayR;
              b.y = BOARD.ARCH_CY + ny * maxPlayR;
              const vn = b.vx * nx + b.vy * ny;
              if (vn > 0) {
                b.vx -= 1.48 * vn * nx;
                b.vy -= 1.48 * vn * ny;
              }
            }
          }
        }
      } else {
        // Below ARCH_CY: straight side walls + bottom drainage funnel
        if (b.inShooter) {
          const minX = (BOARD.ARCH_CX - BOARD.ARCH_OUTER_R) + R;
          const maxX = BOARD.PLAY_LEFT - R - 1;
          if (b.x < minX) { b.x = minX; if (b.vx < 0) b.vx = -b.vx * 0.15; }
          if (b.x > maxX) { b.x = maxX; if (b.vx > 0) b.vx = -b.vx * 0.15; }
        } else {
          if (b.x < BOARD.PLAY_LEFT + R) {
            b.x = BOARD.PLAY_LEFT + R;
            if (b.vx < 0) b.vx = -b.vx * 0.55 * restScale;
          }
          if (b.x > BOARD.PLAY_RIGHT - R) {
            b.x = BOARD.PLAY_RIGHT - R;
            if (b.vx > 0) b.vx = -b.vx * 0.55 * restScale;
          }
          // Bottom drainage funnel slopes leading into Out Hole
          this._collideBallSegment(
            b,
            BOARD.PLAY_LEFT, BOARD.SLOPE_START_Y,
            BOARD.PLAY_CX - BOARD.OUT_HOLE_HALF_W, BOARD.OUT_HOLE_Y,
            2.5, 0.42, 0, 0
          );
          this._collideBallSegment(
            b,
            BOARD.PLAY_RIGHT, BOARD.SLOPE_START_Y,
            BOARD.PLAY_CX + BOARD.OUT_HOLE_HALF_W, BOARD.OUT_HOLE_Y,
            2.5, 0.42, 0, 0
          );
        }
      }
    }

    _collideBallCircle(b, cx, cy, cr, restitution, friction, minKick) {
      const minD = BOARD.BALL_RADIUS + cr;
      const dx = b.x - cx;
      const dy = b.y - cy;
      const d2 = dx * dx + dy * dy;
      if (d2 >= minD * minD || d2 < 1e-8) return 0;

      const d = Math.sqrt(d2);
      const nx = dx / d, ny = dy / d;
      // Positional correction
      b.x = cx + nx * minD;
      b.y = cy + ny * minD;

      const vn = b.vx * nx + b.vy * ny;
      if (vn < 0) {
        const tx = -ny, ty = nx;
        const vt = b.vx * tx + b.vy * ty;
        let outVn = -restitution * vn;
        if (minKick && outVn < minKick) outVn = minKick;

        const dVn = outVn - vn;
        b.vx += dVn * nx;
        b.vy += dVn * ny;

        // Tangential friction + subtle spin coupling
        const slip = vt - b.spin * BOARD.BALL_RADIUS;
        const jt = -slip * friction;
        b.vx += jt * tx;
        b.vy += jt * ty;
        b.spin += (jt / BOARD.BALL_RADIUS) * 0.35;

        // Tiny authentic chaotic micro-jitter on brass pins
        const jit = (this.physicsCfg.chaosJitter || 0.08) * 14;
        if (jit > 0) {
          b.vx += (Math.random() - 0.5) * jit;
        }
        return -vn;
      }
      return 0;
    }

    _collideBallSegment(b, ax, ay, bx, by, segR, restitution, wallVx, wallVy) {
      const abx = bx - ax, aby = by - ay;
      const abLen2 = abx * abx + aby * aby;
      let t = 0;
      if (abLen2 > 1e-6) {
        t = ((b.x - ax) * abx + (b.y - ay) * aby) / abLen2;
        t = Math.max(0, Math.min(1, t));
      }
      const px = ax + t * abx;
      const py = ay + t * aby;
      const dx = b.x - px;
      const dy = b.y - py;
      const minD = BOARD.BALL_RADIUS + segR;
      const d2 = dx * dx + dy * dy;
      if (d2 >= minD * minD || d2 < 1e-8) return 0;

      const d = Math.sqrt(d2);
      const nx = dx / d, ny = dy / d;
      b.x = px + nx * minD;
      b.y = py + ny * minD;

      const rvx = b.vx - (wallVx || 0);
      const rvy = b.vy - (wallVy || 0);
      const vn = rvx * nx + rvy * ny;
      if (vn < 0) {
        const j = -(1 + restitution) * vn;
        b.vx += j * nx;
        b.vy += j * ny;
        // Mild rolling friction along rail
        const tx = -ny, ty = nx;
        const vt = rvx * tx + rvy * ty;
        b.vx -= vt * 0.04 * tx;
        b.vy -= vt * 0.04 * ty;
        return -vn;
      }
      return 0;
    }

    _collideWindmill(b, wObj, restScale) {
      const c = wObj.comp;
      const st = wObj.state;
      const rad = c.radius || 19;
      const blades = Math.max(3, Math.round(c.blades || 4));
      const maxReach = rad + BOARD.BALL_RADIUS + 4;
      if (Math.abs(b.x - c.x) > maxReach || Math.abs(b.y - c.y) > maxReach) return;

      // Center brass hub
      this._collideBallCircle(b, c.x, c.y, 4.5, 0.6 * restScale, 0.12);

      // Each rotating blade
      const inertia = 320 * (rad / 19) * (rad / 19); // moment of inertia relative to unit ball mass
      for (let i = 0; i < blades; i++) {
        const a = st.angle + (i * Math.PI * 2) / blades;
        const ex = c.x + Math.cos(a) * rad;
        const ey = c.y + Math.sin(a) * rad;

        const abx = ex - c.x, aby = ey - c.y;
        const abLen2 = abx * abx + aby * aby;
        let t = ((b.x - c.x) * abx + (b.y - c.y) * aby) / abLen2;
        t = Math.max(0.15, Math.min(1, t));
        const px = c.x + t * abx;
        const py = c.y + t * aby;
        const dx = b.x - px, dy = b.y - py;
        const minD = BOARD.BALL_RADIUS + 2.2;
        const d2 = dx * dx + dy * dy;
        if (d2 < minD * minD && d2 > 1e-8) {
          const d = Math.sqrt(d2);
          const nx = dx / d, ny = dy / d;
          b.x = px + nx * minD;
          b.y = py + ny * minD;

          const rx = px - c.x, ry = py - c.y;
          // Velocity of blade contact point: omega x r = (-omega * ry, omega * rx)
          const bvx = -st.omega * ry;
          const bvy = st.omega * rx;
          const rvx = b.vx - bvx;
          const rvy = b.vy - bvy;
          const vn = rvx * nx + rvy * ny;
          if (vn < 0) {
            const rCrossN = rx * ny - ry * nx;
            const denom = 1.0 + (rCrossN * rCrossN) / inertia;
            const e = 0.58 * restScale;
            const j = -(1 + e) * vn / denom;
            b.vx += j * nx;
            b.vy += j * ny;
            // Torque applied to windmill is -(r x (j*n))
            st.omega -= (rCrossN * j) / inertia;
            st.omega = Math.max(-22, Math.min(22, st.omega));
          }
        }
      }
    }

    _awardCatch(comp, typeKey, payout, emitFx) {
      this.stats.ballsWon += payout;
      this.stats.ballBank += payout;
      this.stats.scorePoints += payout * 10;
      this.stats.hitsByType[typeKey] = (this.stats.hitsByType[typeKey] || 0) + 1;
      this.stats.hitsByComp[comp.id] = (this.stats.hitsByComp[comp.id] || 0) + 1;
      if (emitFx) {
        this.fxQueue.push({
          type: 'score',
          x: comp.x, y: comp.y,
          payout,
          color: comp.color || '#f59e0b',
        });
        if (this.callbacks.onScore) this.callbacks.onScore(payout, typeKey, comp);
      }
    }

    _openLinkedTulips(linkGroup, excludeId) {
      if (!linkGroup) return;
      for (const t of this.tulips) {
        if (t.comp.id !== excludeId && t.comp.linkGroup === linkGroup) {
          t.state.open = true;
          t.state.closeDelay = 0;
          t.state.flash = 0.9;
        }
      }
    }

    _collideTulip(b, tObj, restScale, emitFx) {
      const c = tObj.comp;
      const st = tObj.state;
      const sc = c.scale || 1.0;
      if (Math.abs(b.x - c.x) > 36 * sc || Math.abs(b.y - c.y) > 36 * sc) return false;

      // Hinged left & right tulip petals
      const pivotDx = 9.5 * sc;
      const pivotY = c.y + 7 * sc;
      const petalLen = 19 * sc;
      // Closed = nearly upright (11 deg outward), Open = wide 50 deg funnel!
      const petalAng = (11 + st.openAmount * 42) * Math.PI / 180;

      const lpx = c.x - pivotDx, rpx = c.x + pivotDx;
      const ltx = lpx - Math.sin(petalAng) * petalLen;
      const lty = pivotY - Math.cos(petalAng) * petalLen;
      const rtx = rpx + Math.sin(petalAng) * petalLen;
      const rty = pivotY - Math.cos(petalAng) * petalLen;

      this._collideBallSegment(b, lpx, pivotY, ltx, lty, 2.2 * sc, 0.5 * restScale, 0, 0);
      this._collideBallSegment(b, rpx, pivotY, rtx, rty, 2.2 * sc, 0.5 * restScale, 0, 0);

      // Catch sensor inside the tulip cup
      const dx = Math.abs(b.x - c.x);
      const dy = b.y - c.y;
      if (dx < 8.5 * sc && dy > -3 * sc && dy < 11 * sc && b.vy > -40) {
        st.flash = 1.0;
        const payout = c.payout || 10;
        this._awardCatch(c, 'tulip', payout, emitFx);
        if (!st.open) {
          st.open = true;
          st.closeDelay = 0;
          this._openLinkedTulips(c.linkGroup, c.id);
        } else {
          // Classic tulip snaps shut shortly after catching while open
          st.closeDelay = 0.16;
          this._openLinkedTulips(c.linkGroup, c.id);
        }
        return true;
      }
      return false;
    }

    _collideChucker(b, chObj, restScale, emitFx) {
      const c = chObj.comp;
      const st = chObj.state;
      const hw = (c.width || 24) * 0.5;
      if (Math.abs(b.x - c.x) > hw + 22 || Math.abs(b.y - c.y) > 26) return false;

      // Brass left & right side lips of Start Chucker
      this._collideBallSegment(b, c.x - hw, c.y - 7, c.x - hw + 2, c.y + 8, 2.4, 0.58 * restScale, 0, 0);
      this._collideBallSegment(b, c.x + hw, c.y - 7, c.x + hw - 2, c.y + 8, 2.4, 0.58 * restScale, 0, 0);

      // Sensor catch
      if (Math.abs(b.x - c.x) < hw - 2.2 && b.y > c.y - 4 && b.y < c.y + 10 && b.vy > -30) {
        st.flash = 1.0;
        this._awardCatch(c, 'chucker', c.payout || 5, emitFx);
        this._openLinkedTulips(c.linkGroup, c.id);

        // Trigger 3-Reel Digital Fever Slot if not already spinning
        if (this.reelSpinTimer <= 0 && this.feverTimer <= 0) {
          this.chuckerHitsSinceJackpot++;
          const chance = c.jackpotChance != null ? c.jackpotChance : 0.38;
          const isWin = Math.random() < chance || this.chuckerHitsSinceJackpot >= 4;
          if (isWin) {
            this.chuckerHitsSinceJackpot = 0;
            const winDigit = 7;
            this.reelTarget = [winDigit, winDigit, winDigit];
            this.reelPendingWin = true;
          } else {
            const d1 = Math.floor(Math.random() * 8) + 1;
            const d2 = d1; // exciting "reach" near-miss!
            const d3 = ((d1 + Math.floor(Math.random() * 6) + 1) % 9) + 1;
            this.reelTarget = [d1, d2, d3];
            this.reelPendingWin = false;
          }
          this.reelSpinTimer = 1.65;
        }
        return true;
      }
      return false;
    }

    _collideAttacker(b, atObj, restScale, emitFx) {
      const c = atObj.comp;
      const st = atObj.state;
      const hw = (c.width || 68) * 0.5;
      if (Math.abs(b.x - c.x) > hw + 20 || Math.abs(b.y - c.y) > 26) return false;

      if (st.openAmount < 0.45) {
        // Closed sloped cover deflects balls cleanly off both sides
        this._collideBallSegment(b, c.x - hw, c.y + 3, c.x, c.y - 6, 3.0, 0.55 * restScale, 0, 0);
        this._collideBallSegment(b, c.x, c.y - 6, c.x + hw, c.y + 3, 3.0, 0.55 * restScale, 0, 0);
        return false;
      }

      // Open Attacker: side walls + huge catch mouth!
      this._collideBallSegment(b, c.x - hw, c.y - 8, c.x - hw, c.y + 8, 2.5, 0.4, 0, 0);
      this._collideBallSegment(b, c.x + hw, c.y - 8, c.x + hw, c.y + 8, 2.5, 0.4, 0, 0);
      if (Math.abs(b.x - c.x) < hw - 2 && b.y > c.y - 5 && b.y < c.y + 10) {
        st.flash = 1.0;
        this._awardCatch(c, 'attacker', c.payout || 15, emitFx);
        return true;
      }
      return false;
    }

    _collideWings(b, wgObj, restScale, emitFx) {
      const c = wgObj.comp;
      const st = wgObj.state;
      const w = c.width || 78;
      const hw = w * 0.5;
      if (Math.abs(b.x - c.x) > hw + 24 || Math.abs(b.y - c.y) > 38) return false;

      // Central V-zone pocket walls
      const pocketHW = 12;
      this._collideBallSegment(b, c.x - pocketHW, c.y - 4, c.x - pocketHW, c.y + 12, 2.5, 0.5 * restScale, 0, 0);
      this._collideBallSegment(b, c.x + pocketHW, c.y - 4, c.x + pocketHW, c.y + 12, 2.5, 0.5 * restScale, 0, 0);

      // Articulated left & right Hanemono wings!
      // Closed (openAmount=0): angled steeply down-outward like a roof (balls slide away)
      // Open (openAmount=1): tilted up-outward like a funnel scooping balls inward!
      const wingLen = Math.max(18, hw - pocketHW);
      const wingAng = (-26 + st.openAmount * 74) * Math.PI / 180; // -26 deg (roof) to +48 deg (funnel)
      const lpx = c.x - pocketHW, rpx = c.x + pocketHW;
      const py = c.y - 2;
      const ltx = lpx - Math.cos(wingAng) * wingLen;
      const lty = py - Math.sin(wingAng) * wingLen;
      const rtx = rpx + Math.cos(wingAng) * wingLen;
      const rty = py - Math.sin(wingAng) * wingLen;

      this._collideBallSegment(b, lpx, py, ltx, lty, 2.8, 0.55 * restScale, 0, 0);
      this._collideBallSegment(b, rpx, py, rtx, rty, 2.8, 0.55 * restScale, 0, 0);

      // V-zone catch sensor
      if (Math.abs(b.x - c.x) < pocketHW - 2.2 && b.y > c.y - 2 && b.y < c.y + 12 && b.vy > -30) {
        st.flash = 1.0;
        this._awardCatch(c, 'wings', c.payout || 14, emitFx);
        return true;
      }
      return false;
    }

    _collidePocket(b, pkObj, restScale, emitFx) {
      const c = pkObj.comp;
      const st = pkObj.state;
      const hw = (c.width || 24) * 0.5;
      if (Math.abs(b.x - c.x) > hw + 18 || Math.abs(b.y - c.y) > 22) return false;

      this._collideBallSegment(b, c.x - hw, c.y - 6, c.x - hw + 2, c.y + 8, 2.4, 0.55 * restScale, 0, 0);
      this._collideBallSegment(b, c.x + hw, c.y - 6, c.x + hw - 2, c.y + 8, 2.4, 0.55 * restScale, 0, 0);

      if (Math.abs(b.x - c.x) < hw - 2.2 && b.y > c.y - 3 && b.y < c.y + 10 && b.vy > -30) {
        st.flash = 1.0;
        this._awardCatch(c, 'pocket', c.payout || 8, emitFx);
        return true;
      }
      return false;
    }

    /**
     * Runs a rapid headless benchmark simulation (e.g., 100 balls swept across launch powers/angles)
     * so the player can immediately evaluate their custom board's RTP, flow heatmap, and balance!
     */
    runQuickBenchmark(numBalls, launchOpts) {
      const count = numBalls || 100;
      const mode = (launchOpts && launchOpts.mode) || 'arch';
      const basePower = (launchOpts && launchOpts.power != null) ? launchOpts.power : 0.62;
      const sweep = !(launchOpts && launchOpts.fixedShot);

      // Save live balls & audio callbacks temporarily
      const savedCallbacks = this.callbacks;
      this.callbacks = {};
      this.clearBalls();
      this.resetStats();

      let launched = 0;
      let frame = 0;
      const maxFrames = count * 18 + 360;

      while (frame < maxFrames && (launched < count || this.balls.length > 0)) {
        if (launched < count && frame % 4 === 0 && this.balls.length < 28) {
          const p = sweep ? (0.28 + 0.68 * ((launched % 10) / 9)) : basePower;
          const ang = sweep ? (-45 + 90 * ((launched % 10) / 9)) : (launchOpts.angleDeg || 0);
          this.launchBall({
            mode,
            power: p,
            angleDeg: ang,
            turretX: launchOpts && launchOpts.turretX,
          });
          launched++;
        }
        this.step(1 / 60, false);
        frame++;
      }

      this.clearBalls();
      this.callbacks = savedCallbacks;
      const rtp = this.stats.ballsLaunched > 0
        ? (this.stats.ballsWon / this.stats.ballsLaunched) * 100
        : 0;
      return {
        ballsLaunched: this.stats.ballsLaunched,
        ballsWon: this.stats.ballsWon,
        ballsLost: this.stats.ballsLost,
        rtp,
        fevers: this.stats.fevers,
        jamsNudged: this.stats.jamsNudged,
        hitsByType: Object.assign({}, this.stats.hitsByType),
      };
    }
  }

  global.PachinkoPhysics = PachinkoPhysics;
  global.PachinkoPhysics.HEAT_COLS = HEAT_COLS;
  global.PachinkoPhysics.HEAT_ROWS = HEAT_ROWS;
})(window);
