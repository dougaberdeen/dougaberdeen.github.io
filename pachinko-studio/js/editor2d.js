/* Pachinko Studio — Interactive 2D Blueprint Editor (Drag, Drop, Resize, Rotate, Mirror, Clearance Gauge) */
(function (global) {
  'use strict';

  const {
    BOARD,
    LINK_COLORS,
    COMPONENT_CATALOG,
    createComponent,
    expandNailCluster,
    getRailPolyline,
    clampToPlayfield,
    analyzeClearances,
  } = global.PachinkoCore;

  class BoardEditor2D {
    constructor(canvas, opts) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.opts = opts || {};

      this.board = null;
      this.selectedId = null;
      this.hoveredId = null;

      this.snapGrid = true;
      this.gridSize = 5;
      this.mirrorMode = false;
      this.showClearance = true;
      this.showHeatmap = false;
      this.heatmapSource = null; // reference to physics engine for live heatmap
      this.previewPoints = null;

      // Drag state
      this.drag = null; // { mode: 'move'|'resize'|'rotate'|'railA'|'railB'|'warpExit', comp, partner, startX, startY, orig }
      this.scale = 1;
      this.offsetX = 0;
      this.offsetY = 0;

      this._bindEvents();
      this.resize();
    }

    setBoard(board) {
      this.board = board;
      if (this.selectedId && !this._findComp(this.selectedId)) {
        this.selectedId = null;
      }
      this.render();
    }

    setSelected(id) {
      this.selectedId = id;
      if (this.opts.onSelect) this.opts.onSelect(this._findComp(id));
      this.render();
    }

    getSelected() {
      return this._findComp(this.selectedId);
    }

    _findComp(id) {
      if (!this.board || !id) return null;
      return this.board.components.find((c) => c.id === id) || null;
    }

    _findMirrorPartner(comp) {
      if (!comp || !this.board) return null;
      const mx = BOARD.PLAY_CX * 2 - comp.x;
      if (Math.abs(comp.x - BOARD.PLAY_CX) < 8) return null; // centered piece has no mirror twin
      let best = null, bestD = 14;
      for (const c of this.board.components) {
        if (c.id === comp.id || c.type !== comp.type) continue;
        const d = Math.hypot(c.x - mx, c.y - comp.y);
        if (d < bestD) { bestD = d; best = c; }
      }
      return best;
    }

    resize() {
      const rect = this.canvas.parentElement.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = Math.max(240, Math.floor(rect.width));
      const h = Math.max(280, Math.floor(rect.height));
      this.canvas.width = w * dpr;
      this.canvas.height = h * dpr;
      this.canvas.style.width = w + 'px';
      this.canvas.style.height = h + 'px';
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      this.viewW = w;
      this.viewH = h;

      const padSide = 16;
      const padTop = 14;
      const padBottom = 42;
      this.scale = Math.min((w - padSide * 2) / BOARD.W, (h - padTop - padBottom) / BOARD.H);
      this.offsetX = (w - BOARD.W * this.scale) * 0.5;
      this.offsetY = padTop + (h - padTop - padBottom - BOARD.H * this.scale) * 0.5;
      this.render();
    }

    screenToBoard(clientX, clientY) {
      const rect = this.canvas.getBoundingClientRect();
      return {
        x: (clientX - rect.left - this.offsetX) / this.scale,
        y: (clientY - rect.top - this.offsetY) / this.scale,
      };
    }

    boardToScreen(bx, by) {
      return {
        x: this.offsetX + bx * this.scale,
        y: this.offsetY + by * this.scale,
      };
    }

    _snap(val) {
      if (!this.snapGrid) return Math.round(val * 2) / 2;
      return Math.round(val / this.gridSize) * this.gridSize;
    }

    _bindEvents() {
      const canvas = this.canvas;

      // Allow vertical scrolling on empty canvas space on touchscreens,
      // while locking scroll when touching/dragging a component or handle.
      canvas.addEventListener('touchstart', (e) => {
        if (!this.board || e.touches.length !== 1) return;
        const touch = e.touches[0];
        const pt = this.screenToBoard(touch.clientX, touch.clientY);
        const sel = this.getSelected();
        if (sel && this._hitTestHandles(sel, pt.x, pt.y, true)) {
          e.preventDefault();
          return;
        }
        if (this._hitTestComponent(pt.x, pt.y, true)) {
          e.preventDefault();
        }
      }, { passive: false });

      canvas.addEventListener('touchmove', (e) => {
        if (this.drag) e.preventDefault();
      }, { passive: false });

      canvas.addEventListener('pointerdown', (e) => {
        if (e.button !== 0 || !this.board) return;
        const isTouch = e.pointerType === 'touch';
        const pt = this.screenToBoard(e.clientX, e.clientY);

        // 1. Check handles of currently selected component first
        const sel = this.getSelected();
        if (sel) {
          const handle = this._hitTestHandles(sel, pt.x, pt.y, isTouch);
          if (handle) {
            if (this.opts.onBeforeChange) this.opts.onBeforeChange();
            const partner = this.mirrorMode ? this._findMirrorPartner(sel) : null;
            this.drag = {
              mode: handle,
              comp: sel,
              partner,
              startX: pt.x,
              startY: pt.y,
              orig: JSON.parse(JSON.stringify(sel)),
              partnerOrig: partner ? JSON.parse(JSON.stringify(partner)) : null,
            };
            canvas.setPointerCapture(e.pointerId);
            return;
          }
        }

        // 2. Check component hit test (reverse order = top-most first)
        const hit = this._hitTestComponent(pt.x, pt.y, isTouch);
        if (hit) {
          this.setSelected(hit.comp.id);
          if (this.opts.onBeforeChange) this.opts.onBeforeChange();
          const partner = this.mirrorMode ? this._findMirrorPartner(hit.comp) : null;
          this.drag = {
            mode: hit.sub === 'warpExit' ? 'warpExit' : 'move',
            comp: hit.comp,
            partner,
            startX: pt.x,
            startY: pt.y,
            orig: JSON.parse(JSON.stringify(hit.comp)),
            partnerOrig: partner ? JSON.parse(JSON.stringify(partner)) : null,
          };
          canvas.setPointerCapture(e.pointerId);
        } else {
          this.setSelected(null);
        }
      });

      canvas.addEventListener('pointermove', (e) => {
        if (!this.board) return;
        const pt = this.screenToBoard(e.clientX, e.clientY);

        if (this.drag) {
          this._handleDrag(pt.x, pt.y);
          if (this.opts.onBoardMutate) this.opts.onBoardMutate(true);
          this.render();
          return;
        }

        // Hover cursor feedback
        const sel = this.getSelected();
        if (sel) {
          const h = this._hitTestHandles(sel, pt.x, pt.y);
          if (h) {
            canvas.style.cursor = h === 'rotate' ? 'grab' : 'nwse-resize';
            return;
          }
        }
        const hit = this._hitTestComponent(pt.x, pt.y);
        const newHover = hit ? hit.comp.id : null;
        canvas.style.cursor = hit ? 'move' : 'default';
        if (newHover !== this.hoveredId) {
          this.hoveredId = newHover;
          this.render();
        }
      });

      const endDrag = () => {
        if (!this.drag) return;
        this.drag = null;
        if (this.opts.onBoardMutate) this.opts.onBoardMutate(false);
        this.render();
      };
      canvas.addEventListener('pointerup', endDrag);
      canvas.addEventListener('pointercancel', endDrag);

      // HTML5 Drag & Drop from Component Palette
      canvas.addEventListener('dragover', (e) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
      });

      canvas.addEventListener('drop', (e) => {
        e.preventDefault();
        const type = e.dataTransfer.getData('text/pachinko-type') || e.dataTransfer.getData('text/plain');
        if (!type || !COMPONENT_CATALOG[type] || !this.board) return;
        const pt = this.screenToBoard(e.clientX, e.clientY);
        this.addComponentAt(type, pt.x, pt.y);
      });
    }

    addComponentAt(type, rawX, rawY) {
      if (!this.board || !COMPONENT_CATALOG[type]) return null;
      if (this.opts.onBeforeChange) this.opts.onBeforeChange();

      const clamped = clampToPlayfield(this._snap(rawX), this._snap(rawY), 16);
      const overrides = { x: clamped.x, y: clamped.y };
      if (type === 'warp') {
        const ex = clampToPlayfield(BOARD.PLAY_CX, Math.min(420, clamped.y + 80), 20);
        overrides.exitX = ex.x;
        overrides.exitY = ex.y;
      }
      const comp = createComponent(type, overrides);
      this.board.components.push(comp);

      // If mirror mode is ON and not on center line, automatically add mirrored twin!
      if (this.mirrorMode && Math.abs(comp.x - BOARD.PLAY_CX) >= 12) {
        const twin = this._createMirroredClone(comp);
        this.board.components.push(twin);
      }

      this.setSelected(comp.id);
      if (this.opts.onBoardMutate) this.opts.onBoardMutate(false);
      return comp;
    }

    _createMirroredClone(comp) {
      const copy = JSON.parse(JSON.stringify(comp));
      copy.id = global.PachinkoCore.makeId(comp.type);
      copy.x = BOARD.PLAY_CX * 2 - comp.x;
      if (typeof copy.angle === 'number') copy.angle = -copy.angle;
      if (copy.type === 'warp') {
        copy.exitX = BOARD.PLAY_CX * 2 - (comp.exitX || BOARD.PLAY_CX);
        copy.exitAngle = 180 - (comp.exitAngle || 90);
      }
      return copy;
    }

    _syncPartner(comp, partner) {
      if (!partner) return;
      partner.x = BOARD.PLAY_CX * 2 - comp.x;
      partner.y = comp.y;
      if (comp.type === 'nail') partner.radius = comp.radius;
      if (comp.type === 'nail_cluster') {
        partner.pattern = comp.pattern;
        partner.rows = comp.rows;
        partner.cols = comp.cols;
        partner.spacing = comp.spacing;
        partner.nailRadius = comp.nailRadius;
        partner.angle = -(comp.angle || 0);
      }
      if (comp.type === 'rail') {
        partner.length = comp.length;
        partner.thickness = comp.thickness;
        partner.curve = comp.curve;
        partner.bounce = comp.bounce;
        partner.angle = -(comp.angle || 0);
      }
      if (comp.type === 'windmill') {
        partner.radius = comp.radius;
        partner.blades = comp.blades;
        partner.color = comp.color;
      }
      if (comp.type === 'bumper') {
        partner.radius = comp.radius;
        partner.bounce = comp.bounce;
        partner.points = comp.points;
        partner.color = comp.color;
      }
      if (comp.type === 'tulip') {
        partner.scale = comp.scale;
        partner.payout = comp.payout;
        partner.linkGroup = comp.linkGroup;
        partner.color = comp.color;
      }
      if (comp.type === 'pocket' || comp.type === 'chucker' || comp.type === 'attacker' || comp.type === 'wings') {
        partner.width = comp.width;
        partner.payout = comp.payout;
      }
      if (comp.type === 'warp') {
        partner.radius = comp.radius;
        partner.exitX = BOARD.PLAY_CX * 2 - comp.exitX;
        partner.exitY = comp.exitY;
        partner.exitAngle = 180 - (comp.exitAngle || 90);
      }
    }

    _getHandles(c) {
      const handles = [];
      if (c.type === 'rail') {
        const pts = getRailPolyline(c, 2);
        const a = pts[0], b = pts[pts.length - 1];
        handles.push({ id: 'railA', x: a.x, y: a.y, color: '#38bdf8' });
        handles.push({ id: 'railB', x: b.x, y: b.y, color: '#38bdf8' });
      } else if (c.type === 'warp') {
        handles.push({ id: 'warpExit', x: c.exitX, y: c.exitY, color: '#c084fc' });
        handles.push({ id: 'resize', x: c.x + (c.radius || 13) + 6, y: c.y, color: '#38bdf8' });
      } else if (c.type === 'nail_cluster') {
        const r = Math.max(24, ((c.cols || 3) * (c.spacing || 22)) * 0.45);
        handles.push({ id: 'resize', x: c.x + r, y: c.y, color: '#38bdf8' });
        handles.push({ id: 'rotate', x: c.x, y: c.y - r - 12, color: '#fbbf24' });
      } else if (c.type === 'windmill' || c.type === 'bumper' || c.type === 'nail') {
        const rad = c.radius || 14;
        handles.push({ id: 'resize', x: c.x + rad + 6, y: c.y, color: '#38bdf8' });
      } else if (c.type === 'tulip') {
        const rad = 18 * (c.scale || 1);
        handles.push({ id: 'resize', x: c.x + rad + 5, y: c.y, color: '#38bdf8' });
      } else if (c.type === 'pocket' || c.type === 'chucker' || c.type === 'attacker' || c.type === 'wings') {
        const hw = (c.width || 24) * 0.5;
        handles.push({ id: 'resize', x: c.x + hw + 6, y: c.y, color: '#38bdf8' });
      }
      return handles;
    }

    _hitTestHandles(c, bx, by, isTouch) {
      const handles = this._getHandles(c);
      const hitR = isTouch ? Math.max(14, 18 / this.scale) : Math.max(8, 10 / this.scale);
      for (const h of handles) {
        if (Math.hypot(bx - h.x, by - h.y) <= hitR) return h.id;
      }
      return null;
    }

    _hitTestComponent(bx, by, isTouch) {
      const pad = isTouch ? 6 : 0;
      const comps = this.board.components;
      for (let i = comps.length - 1; i >= 0; i--) {
        const c = comps[i];
        if (c.type === 'warp') {
          if (Math.hypot(bx - c.exitX, by - c.exitY) <= (c.radius || 13) + 6 + pad) {
            return { comp: c, sub: 'warpExit' };
          }
          if (Math.hypot(bx - c.x, by - c.y) <= (c.radius || 13) + 6 + pad) {
            return { comp: c, sub: 'body' };
          }
        } else if (c.type === 'rail') {
          const pts = getRailPolyline(c, 6);
          for (let j = 0; j < pts.length - 1; j++) {
            const d = this._distToSegment(bx, by, pts[j].x, pts[j].y, pts[j + 1].x, pts[j + 1].y);
            if (d <= (c.thickness || 5) + 8 + pad) return { comp: c, sub: 'body' };
          }
        } else if (c.type === 'nail_cluster') {
          const pts = expandNailCluster(c);
          for (const p of pts) {
            if (Math.hypot(bx - p.x, by - p.y) <= 10 + pad) return { comp: c, sub: 'body' };
          }
          if (Math.hypot(bx - c.x, by - c.y) <= 14 + pad) return { comp: c, sub: 'body' };
        } else if (c.type === 'nail') {
          if (Math.hypot(bx - c.x, by - c.y) <= 10 + pad) return { comp: c, sub: 'body' };
        } else if (c.type === 'windmill' || c.type === 'bumper') {
          if (Math.hypot(bx - c.x, by - c.y) <= (c.radius || 16) + 5 + pad) return { comp: c, sub: 'body' };
        } else if (c.type === 'tulip') {
          if (Math.hypot(bx - c.x, by - c.y) <= 20 * (c.scale || 1) + pad) return { comp: c, sub: 'body' };
        } else {
          const hw = (c.width || 28) * 0.5 + 6 + pad;
          if (Math.abs(bx - c.x) <= hw && Math.abs(by - c.y) <= 18 + pad) return { comp: c, sub: 'body' };
        }
      }
      return null;
    }

    _distToSegment(px, py, ax, ay, bx, by) {
      const abx = bx - ax, aby = by - ay;
      const len2 = abx * abx + aby * aby;
      let t = len2 > 1e-6 ? ((px - ax) * abx + (py - ay) * aby) / len2 : 0;
      t = Math.max(0, Math.min(1, t));
      return Math.hypot(px - (ax + t * abx), py - (ay + t * aby));
    }

    _handleDrag(bx, by) {
      const { mode, comp, partner, startX, startY, orig } = this.drag;
      if (mode === 'move') {
        const dx = bx - startX, dy = by - startY;
        const next = clampToPlayfield(this._snap(orig.x + dx), this._snap(orig.y + dy), 14);
        const shiftX = next.x - orig.x;
        const shiftY = next.y - orig.y;
        comp.x = next.x;
        comp.y = next.y;
        if (comp.type === 'warp') {
          const ex = clampToPlayfield(orig.exitX + shiftX, orig.exitY + shiftY, 14);
          comp.exitX = ex.x;
          comp.exitY = ex.y;
        }
      } else if (mode === 'warpExit') {
        const next = clampToPlayfield(this._snap(bx), this._snap(by), 14);
        comp.exitX = next.x;
        comp.exitY = next.y;
      } else if (mode === 'railA' || mode === 'railB') {
        const pts = getRailPolyline(orig, 1);
        const fixed = mode === 'railA' ? pts[1] : pts[0];
        const moved = clampToPlayfield(this._snap(bx), this._snap(by), 10);
        const ax = mode === 'railA' ? moved.x : fixed.x;
        const ay = mode === 'railA' ? moved.y : fixed.y;
        const endBx = mode === 'railB' ? moved.x : fixed.x;
        const endBy = mode === 'railB' ? moved.y : fixed.y;
        const len = Math.max(28, Math.min(180, Math.hypot(endBx - ax, endBy - ay)));
        comp.x = Math.round(((ax + endBx) * 0.5) * 2) / 2;
        comp.y = Math.round(((ay + endBy) * 0.5) * 2) / 2;
        comp.length = Math.round(len);
        comp.angle = Math.round((Math.atan2(endBy - ay, endBx - ax) * 180) / Math.PI);
      } else if (mode === 'rotate') {
        const ang = (Math.atan2(by - comp.y, bx - comp.x) * 180) / Math.PI + 90;
        comp.angle = Math.round(ang);
      } else if (mode === 'resize') {
        const dist = Math.hypot(bx - comp.x, by - comp.y);
        if (comp.type === 'windmill') comp.radius = Math.max(13, Math.min(34, Math.round(dist - 4)));
        else if (comp.type === 'bumper') comp.radius = Math.max(9, Math.min(28, Math.round(dist - 4)));
        else if (comp.type === 'nail') comp.radius = Math.max(1.6, Math.min(4.5, Math.round((dist - 4) * 10) / 10));
        else if (comp.type === 'warp') comp.radius = Math.max(10, Math.min(19, Math.round(dist - 4)));
        else if (comp.type === 'tulip') comp.scale = Math.max(0.75, Math.min(1.45, Math.round(((dist - 4) / 18) * 20) / 20));
        else if (comp.type === 'nail_cluster') {
          const factor = Math.max(1.2, (comp.cols || 3) * 0.45);
          comp.spacing = Math.max(15, Math.min(42, Math.round(dist / factor)));
        } else if (comp.type === 'pocket') comp.width = Math.max(16, Math.min(42, Math.round((dist - 4) * 2)));
        else if (comp.type === 'chucker') comp.width = Math.max(16, Math.min(38, Math.round((dist - 4) * 2)));
        else if (comp.type === 'attacker') comp.width = Math.max(44, Math.min(100, Math.round((dist - 4) * 2)));
        else if (comp.type === 'wings') comp.width = Math.max(54, Math.min(112, Math.round((dist - 4) * 2)));
      }

      if (partner) this._syncPartner(comp, partner);
    }

    render() {
      const ctx = this.ctx;
      if (!ctx || !this.viewW) return;

      ctx.clearRect(0, 0, this.viewW, this.viewH);

      // Dark CAD backdrop
      ctx.fillStyle = '#090e1a';
      ctx.fillRect(0, 0, this.viewW, this.viewH);

      ctx.save();
      ctx.translate(this.offsetX, this.offsetY);
      ctx.scale(this.scale, this.scale);

      this._drawBoardBase(ctx);
      if (this.showHeatmap && this.heatmapSource) {
        this._drawHeatmap(ctx);
      }
      if (this.previewPoints && this.previewPoints.length > 1) {
        this._drawPreviewTrajectory(ctx);
      }

      if (this.board) {
        const analysis = this.showClearance ? analyzeClearances(this.board.components) : null;
        if (analysis) this._drawClearances(ctx, analysis);

        for (const c of this.board.components) {
          this._drawComponent(ctx, c, c.id === this.selectedId, c.id === this.hoveredId);
        }

        const sel = this.getSelected();
        if (sel) this._drawHandles(ctx, sel);
      }

      ctx.restore();
    }

    _drawBoardBase(ctx) {
      // Cabinet outer silhouette
      ctx.save();
      ctx.beginPath();
      ctx.arc(BOARD.ARCH_CX, BOARD.ARCH_CY, BOARD.ARCH_OUTER_R, Math.PI, 0, false);
      ctx.lineTo(BOARD.PLAY_RIGHT, BOARD.SLOPE_START_Y);
      ctx.lineTo(BOARD.PLAY_CX + BOARD.OUT_HOLE_HALF_W, BOARD.OUT_HOLE_Y);
      ctx.lineTo(BOARD.PLAY_CX - BOARD.OUT_HOLE_HALF_W, BOARD.OUT_HOLE_Y);
      ctx.lineTo(BOARD.PLAY_LEFT, BOARD.SLOPE_START_Y);
      ctx.lineTo(BOARD.PLAY_LEFT, BOARD.ARCH_CY);
      ctx.lineTo(BOARD.ARCH_CX - BOARD.ARCH_OUTER_R, BOARD.ARCH_CY);
      ctx.closePath();

      const grad = ctx.createLinearGradient(0, 0, 0, BOARD.H);
      grad.addColorStop(0, '#131d31');
      grad.addColorStop(1, '#0c1322');
      ctx.fillStyle = grad;
      ctx.fill();

      // Clip grid to interior
      ctx.save();
      ctx.clip();
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.06)';
      ctx.lineWidth = 0.8;
      for (let x = 30; x <= BOARD.PLAY_RIGHT; x += 20) {
        ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, BOARD.H); ctx.stroke();
      }
      for (let y = 20; y <= BOARD.H; y += 20) {
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(BOARD.W, y); ctx.stroke();
      }

      // Symmetry axis line
      ctx.strokeStyle = this.mirrorMode ? 'rgba(56, 189, 248, 0.45)' : 'rgba(148, 163, 184, 0.16)';
      ctx.setLineDash([5, 5]);
      ctx.lineWidth = this.mirrorMode ? 1.4 : 1.0;
      ctx.beginPath();
      ctx.moveTo(BOARD.PLAY_CX, 8);
      ctx.lineTo(BOARD.PLAY_CX, BOARD.OUT_HOLE_Y);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();

      // Left Shooter Lane shaded channel
      ctx.fillStyle = 'rgba(245, 158, 11, 0.09)';
      ctx.beginPath();
      ctx.rect(BOARD.ARCH_CX - BOARD.ARCH_OUTER_R, BOARD.ARCH_CY, 20, BOARD.LAUNCH_Y - BOARD.ARCH_CY + 14);
      ctx.fill();

      // Shooter Lane curved inner divider
      const exitRad = (BOARD.SHOOTER_EXIT_DEG * Math.PI) / 180;
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.moveTo(BOARD.PLAY_LEFT, BOARD.SLOPE_START_Y);
      ctx.lineTo(BOARD.PLAY_LEFT, BOARD.ARCH_CY);
      ctx.arc(BOARD.ARCH_CX, BOARD.ARCH_CY, BOARD.ARCH_INNER_R, Math.PI, exitRad, false);
      ctx.stroke();

      // One-way exit flap icon
      const exX = BOARD.ARCH_CX + Math.cos(exitRad) * BOARD.ARCH_INNER_R;
      const exY = BOARD.ARCH_CY + Math.sin(exitRad) * BOARD.ARCH_INNER_R;
      ctx.fillStyle = '#f59e0b';
      ctx.beginPath();
      ctx.arc(exX, exY, 3.5, 0, Math.PI * 2);
      ctx.fill();

      // Shooter upward arrows & label
      ctx.fillStyle = 'rgba(245, 158, 11, 0.65)';
      ctx.font = 'bold 9px monospace';
      ctx.textAlign = 'center';
      ctx.fillText('▲', BOARD.LAUNCH_X, 340);
      ctx.fillText('▲', BOARD.LAUNCH_X, 290);
      ctx.fillText('▲', BOARD.LAUNCH_X, 240);

      // Right Bounce Rubber Cushion
      ctx.strokeStyle = '#ef4444';
      ctx.lineWidth = 4.5;
      ctx.beginPath();
      ctx.arc(BOARD.ARCH_CX, BOARD.ARCH_CY, BOARD.ARCH_OUTER_R - 2, -0.52, 0.04, false);
      ctx.stroke();

      // Outer Cabinet Chrome Rim
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.moveTo(BOARD.ARCH_CX - BOARD.ARCH_OUTER_R, BOARD.LAUNCH_Y + 14);
      ctx.lineTo(BOARD.ARCH_CX - BOARD.ARCH_OUTER_R, BOARD.ARCH_CY);
      ctx.arc(BOARD.ARCH_CX, BOARD.ARCH_CY, BOARD.ARCH_OUTER_R, Math.PI, 0, false);
      ctx.lineTo(BOARD.PLAY_RIGHT, BOARD.SLOPE_START_Y);
      ctx.lineTo(BOARD.PLAY_CX + BOARD.OUT_HOLE_HALF_W, BOARD.OUT_HOLE_Y);
      ctx.stroke();

      // Left bottom drainage slope
      ctx.beginPath();
      ctx.moveTo(BOARD.PLAY_LEFT, BOARD.SLOPE_START_Y);
      ctx.lineTo(BOARD.PLAY_CX - BOARD.OUT_HOLE_HALF_W, BOARD.OUT_HOLE_Y);
      ctx.stroke();

      // Out Hole label
      ctx.fillStyle = 'rgba(239, 68, 68, 0.25)';
      ctx.fillRect(BOARD.PLAY_CX - BOARD.OUT_HOLE_HALF_W, BOARD.OUT_HOLE_Y - 4, BOARD.OUT_HOLE_HALF_W * 2, 10);
      ctx.fillStyle = '#f87171';
      ctx.font = 'bold 9px monospace';
      ctx.textAlign = 'center';
      ctx.fillText('OUT HOLE (56mm)', BOARD.PLAY_CX, BOARD.OUT_HOLE_Y + 14);

      ctx.restore();
    }

    _drawHeatmap(ctx) {
      const phys = this.heatmapSource;
      const cols = global.PachinkoPhysics.HEAT_COLS;
      const rows = global.PachinkoPhysics.HEAT_ROWS;
      const cw = BOARD.W / cols;
      const ch = BOARD.H / rows;
      const maxV = Math.max(1, phys.heatmapMax);

      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const val = phys.heatmap[r * cols + c];
          if (val <= 0) continue;
          const norm = Math.pow(val / maxV, 0.55);
          const hue = 210 - norm * 200; // blue -> amber -> red
          ctx.fillStyle = `hsla(${hue}, 95%, 56%, ${0.12 + norm * 0.58})`;
          ctx.fillRect(c * cw, r * ch, cw + 0.5, ch + 0.5);
        }
      }
    }

    _drawPreviewTrajectory(ctx) {
      ctx.save();
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.72)';
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      this.previewPoints.forEach((p, idx) => {
        if (idx === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      });
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }

    _drawClearances(ctx, analysis) {
      // Subtle 11mm ball-clearance halo around nails
      ctx.fillStyle = 'rgba(226, 182, 89, 0.05)';
      for (const n of analysis.nails) {
        ctx.beginPath();
        ctx.arc(n.x, n.y, n.r + BOARD.BALL_RADIUS, 0, Math.PI * 2);
        ctx.fill();
      }
      // Highlight jam-prone nail pairs (<11.4mm gap)
      for (const w of analysis.warnings) {
        ctx.strokeStyle = '#ef4444';
        ctx.lineWidth = 2.0;
        ctx.beginPath();
        ctx.moveTo(w.ax, w.ay);
        ctx.lineTo(w.bx, w.by);
        ctx.stroke();
        ctx.fillStyle = '#fca5a5';
        ctx.font = 'bold 8px monospace';
        ctx.textAlign = 'center';
        ctx.fillText(w.gap.toFixed(1) + 'mm!', (w.ax + w.bx) * 0.5, (w.ay + w.by) * 0.5 - 3);
      }
    }

    _drawComponent(ctx, c, isSelected, isHovered) {
      ctx.save();

      if (c.type === 'nail') {
        const r = c.radius || 2.3;
        ctx.fillStyle = '#e5b95c';
        ctx.strokeStyle = isSelected ? '#38bdf8' : '#784f12';
        ctx.lineWidth = isSelected ? 2 : 1;
        ctx.beginPath();
        ctx.arc(c.x, c.y, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      } else if (c.type === 'nail_cluster') {
        const pts = expandNailCluster(c);
        if (isSelected || isHovered) {
          ctx.strokeStyle = isSelected ? 'rgba(56, 189, 248, 0.55)' : 'rgba(148, 163, 184, 0.35)';
          ctx.lineWidth = 1.2;
          ctx.setLineDash([3, 3]);
          ctx.beginPath();
          pts.forEach((p, idx) => {
            if (idx === 0) ctx.moveTo(p.x, p.y);
            else ctx.lineTo(p.x, p.y);
          });
          ctx.stroke();
          ctx.setLineDash([]);
        }
        for (const p of pts) {
          ctx.fillStyle = '#e5b95c';
          ctx.strokeStyle = isSelected ? '#38bdf8' : '#784f12';
          ctx.lineWidth = isSelected ? 1.6 : 0.9;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
      } else if (c.type === 'rail') {
        const pts = getRailPolyline(c, 10);
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.strokeStyle = isSelected ? '#38bdf8' : '#93c5fd';
        ctx.lineWidth = (c.thickness || 5) + (isSelected ? 2 : 0);
        ctx.beginPath();
        pts.forEach((p, i) => i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y));
        ctx.stroke();
        ctx.strokeStyle = '#e2e8f0';
        ctx.lineWidth = Math.max(1.5, (c.thickness || 5) * 0.45);
        ctx.stroke();
      } else if (c.type === 'windmill') {
        const r = c.radius || 19;
        const blades = Math.max(3, Math.round(c.blades || 4));
        ctx.strokeStyle = c.color || '#38bdf8';
        ctx.lineWidth = 4;
        ctx.lineCap = 'round';
        for (let i = 0; i < blades; i++) {
          const a = (i * Math.PI * 2) / blades + 0.35;
          ctx.beginPath();
          ctx.moveTo(c.x, c.y);
          ctx.lineTo(c.x + Math.cos(a) * r, c.y + Math.sin(a) * r);
          ctx.stroke();
        }
        ctx.fillStyle = '#fbbf24';
        ctx.beginPath(); ctx.arc(c.x, c.y, 4.5, 0, Math.PI * 2); ctx.fill();
        if (isSelected || isHovered) {
          ctx.strokeStyle = isSelected ? '#38bdf8' : 'rgba(255,255,255,0.35)';
          ctx.lineWidth = 1.4;
          ctx.setLineDash([3, 3]);
          ctx.beginPath(); ctx.arc(c.x, c.y, r + 3, 0, Math.PI * 2); ctx.stroke();
          ctx.setLineDash([]);
        }
      } else if (c.type === 'bumper') {
        const r = c.radius || 14;
        ctx.fillStyle = c.color || '#f97316';
        ctx.beginPath(); ctx.arc(c.x, c.y, r, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#fef3c7';
        ctx.beginPath(); ctx.arc(c.x, c.y, r * 0.58, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = isSelected ? '#38bdf8' : '#7c2d12';
        ctx.lineWidth = isSelected ? 2.4 : 1.5;
        ctx.beginPath(); ctx.arc(c.x, c.y, r, 0, Math.PI * 2); ctx.stroke();
      } else if (c.type === 'warp') {
        const r = c.radius || 13;
        const col = c.color || '#a78bfa';
        // Translucent dashed connecting tube
        const mx = (c.x + c.exitX) * 0.5;
        const my = Math.min(c.y, c.exitY) - 34;
        ctx.strokeStyle = col;
        ctx.globalAlpha = 0.55;
        ctx.lineWidth = 5;
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        ctx.moveTo(c.x, c.y);
        ctx.quadraticCurveTo(mx, my, c.exitX, c.exitY);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.globalAlpha = 1;

        // Entrance Portal
        ctx.fillStyle = '#1e1b4b';
        ctx.strokeStyle = isSelected ? '#38bdf8' : col;
        ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(c.x, c.y, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#fff';
        ctx.font = 'bold 8px monospace';
        ctx.textAlign = 'center';
        ctx.fillText('IN', c.x, c.y + 3);

        // Exit Spout
        ctx.fillStyle = '#0f172a';
        ctx.strokeStyle = col;
        ctx.lineWidth = 2.4;
        ctx.beginPath(); ctx.arc(c.exitX, c.exitY, r * 0.82, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        // Exit direction arrow
        const ang = ((c.exitAngle || 90) * Math.PI) / 180;
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(c.exitX, c.exitY);
        ctx.lineTo(c.exitX + Math.cos(ang) * 16, c.exitY + Math.sin(ang) * 16);
        ctx.stroke();
        ctx.fillStyle = '#e9d5ff';
        ctx.fillText('OUT', c.exitX, c.exitY - r - 3);
      } else if (c.type === 'tulip') {
        const sc = c.scale || 1;
        const col = c.color || '#f43f5e';
        const openAng = (c.startsOpen ? 50 : 14) * Math.PI / 180;
        const pivotDx = 9.5 * sc, pivotY = c.y + 7 * sc, len = 19 * sc;
        // Draw both closed & ghost open arc so designer sees capture envelope!
        ctx.strokeStyle = 'rgba(244, 63, 94, 0.3)';
        ctx.lineWidth = 2;
        ctx.setLineDash([2, 2]);
        const ghostAng = 52 * Math.PI / 180;
        ctx.beginPath();
        ctx.moveTo(c.x - pivotDx, pivotY);
        ctx.lineTo(c.x - pivotDx - Math.sin(ghostAng) * len, pivotY - Math.cos(ghostAng) * len);
        ctx.moveTo(c.x + pivotDx, pivotY);
        ctx.lineTo(c.x + pivotDx + Math.sin(ghostAng) * len, pivotY - Math.cos(ghostAng) * len);
        ctx.stroke();
        ctx.setLineDash([]);

        // Cup base
        ctx.fillStyle = '#1e293b';
        ctx.strokeStyle = isSelected ? '#38bdf8' : col;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(c.x, pivotY, pivotDx, 0, Math.PI, false);
        ctx.fill(); ctx.stroke();

        // Petals
        ctx.strokeStyle = col;
        ctx.lineWidth = 4.2 * sc;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(c.x - pivotDx, pivotY);
        ctx.lineTo(c.x - pivotDx - Math.sin(openAng) * len, pivotY - Math.cos(openAng) * len);
        ctx.moveTo(c.x + pivotDx, pivotY);
        ctx.lineTo(c.x + pivotDx + Math.sin(openAng) * len, pivotY - Math.cos(openAng) * len);
        ctx.stroke();

        // Link Group indicator & Payout label
        if (c.linkGroup > 0) {
          ctx.fillStyle = LINK_COLORS[c.linkGroup] || '#f59e0b';
          ctx.beginPath(); ctx.arc(c.x, pivotY + 3, 3.2, 0, Math.PI * 2); ctx.fill();
        }
        ctx.fillStyle = '#fecdd3';
        ctx.font = 'bold 8px monospace';
        ctx.textAlign = 'center';
        ctx.fillText('+' + (c.payout || 10), c.x, c.y + 20 * sc);
      } else if (c.type === 'chucker') {
        const hw = (c.width || 24) * 0.5;
        ctx.fillStyle = 'rgba(245, 158, 11, 0.25)';
        ctx.strokeStyle = isSelected ? '#38bdf8' : '#f59e0b';
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.moveTo(c.x - hw, c.y - 7);
        ctx.lineTo(c.x - hw + 2, c.y + 8);
        ctx.lineTo(c.x + hw - 2, c.y + 8);
        ctx.lineTo(c.x + hw, c.y - 7);
        ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#fde68a';
        ctx.font = 'bold 8px monospace';
        ctx.textAlign = 'center';
        ctx.fillText('HESO ★', c.x, c.y + 19);
      } else if (c.type === 'attacker') {
        const hw = (c.width || 68) * 0.5;
        ctx.fillStyle = 'rgba(239, 68, 68, 0.22)';
        ctx.strokeStyle = isSelected ? '#38bdf8' : '#ef4444';
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.rect(c.x - hw, c.y - 6, hw * 2, 14);
        ctx.fill(); ctx.stroke();
        // Sloped roof lines
        ctx.strokeStyle = '#fca5a5';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(c.x - hw, c.y + 2);
        ctx.lineTo(c.x, c.y - 6);
        ctx.lineTo(c.x + hw, c.y + 2);
        ctx.stroke();
        ctx.fillStyle = '#fecaca';
        ctx.font = 'bold 8px monospace';
        ctx.textAlign = 'center';
        ctx.fillText('ATTACKER +' + (c.payout || 15), c.x, c.y + 18);
      } else if (c.type === 'wings') {
        const hw = (c.width || 78) * 0.5;
        const pocketHW = 12;
        const wingLen = Math.max(18, hw - pocketHW);
        // V-zone cup
        ctx.fillStyle = 'rgba(16, 185, 129, 0.24)';
        ctx.strokeStyle = isSelected ? '#38bdf8' : '#10b981';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(c.x - pocketHW, c.y - 4);
        ctx.lineTo(c.x - pocketHW, c.y + 12);
        ctx.lineTo(c.x + pocketHW, c.y + 12);
        ctx.lineTo(c.x + pocketHW, c.y - 4);
        ctx.fill(); ctx.stroke();
        // Flapping wings shown in open scoop position
        const ang = 34 * Math.PI / 180;
        ctx.strokeStyle = '#34d399';
        ctx.lineWidth = 4.5;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(c.x - pocketHW, c.y - 2);
        ctx.lineTo(c.x - pocketHW - Math.cos(ang) * wingLen, c.y - 2 - Math.sin(ang) * wingLen);
        ctx.moveTo(c.x + pocketHW, c.y - 2);
        ctx.lineTo(c.x + pocketHW + Math.cos(ang) * wingLen, c.y - 2 - Math.sin(ang) * wingLen);
        ctx.stroke();
        ctx.fillStyle = '#a7f3d0';
        ctx.font = 'bold 8px monospace';
        ctx.textAlign = 'center';
        ctx.fillText('V-WINGS +' + (c.payout || 14), c.x, c.y + 22);
      } else if (c.type === 'pocket') {
        const hw = (c.width || 24) * 0.5;
        const col = c.color || '#22c55e';
        ctx.fillStyle = 'rgba(34, 197, 94, 0.22)';
        ctx.strokeStyle = isSelected ? '#38bdf8' : col;
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.moveTo(c.x - hw, c.y - 6);
        ctx.lineTo(c.x - hw + 2, c.y + 8);
        ctx.lineTo(c.x + hw - 2, c.y + 8);
        ctx.lineTo(c.x + hw, c.y - 6);
        ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#bbf7d0';
        ctx.font = 'bold 8px monospace';
        ctx.textAlign = 'center';
        ctx.fillText('+' + (c.payout || 8), c.x, c.y + 18);
      }

      if (isSelected) {
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.85)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(c.x, c.y, 4, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }

    _drawHandles(ctx, sel) {
      const handles = this._getHandles(sel);
      for (const h of handles) {
        if (h.id === 'rotate') {
          ctx.strokeStyle = 'rgba(251, 191, 36, 0.7)';
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.moveTo(sel.x, sel.y);
          ctx.lineTo(h.x, h.y);
          ctx.stroke();
        }
        ctx.fillStyle = h.color;
        ctx.strokeStyle = '#090e1a';
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.arc(h.x, h.y, 5.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }
  }

  global.PachinkoEditor2D = BoardEditor2D;
})(window);
