/* Pachinko Studio — Main Application Controller & State Synchronization */
(function (global) {
  'use strict';

  const { BOARD, COMPONENT_CATALOG, expandNailCluster, analyzeClearances, makeId } = global.PachinkoCore;
  const { clonePreset } = global.PachinkoPresets;

  const STORAGE_KEY = 'pachinko_craft_studio_board_v1';

  const PALETTE_ICONS = {
    nail: '●',
    nail_cluster: '❖',
    rail: '╱',
    windmill: '✦',
    bumper: '◎',
    warp: '↹',
    tulip: '⚘',
    chucker: '★',
    attacker: '▭',
    wings: '⟋⟍',
    pocket: '∪',
  };

  class PachinkoStudioApp {
    constructor() {
      this.viewMode = 'split'; // 'split' | 'edit' | 'play'
      this.board = this._loadInitialBoard();
      this.undoStack = [];
      this.redoStack = [];

      this.launchCfg = {
        mode: 'arch', // 'arch' | 'turret'
        power: 0.62,
        angleDeg: 0,
        turretX: BOARD.PLAY_CX,
      };
      this.autoFire = false;
      this.autoFireAccum = 0;
      this.burstRemaining = 0;
      this.burstAccum = 0;
      this.simSpeed = 1.0;

      // Audio
      this.audio = new global.PachinkoAudio();

      // Physics Engine
      this.physics = new global.PachinkoPhysics(this.board, {
        onLaunch: (p) => this.audio.playLaunch(p),
        onNailHit: (spd) => this.audio.playNailHit(spd),
        onWindmillClick: (w) => this.audio.playWindmillClick(w),
        onBumperHit: () => this.audio.playBumperHit(),
        onWarp: () => this.audio.playWarp(),
        onScore: (payout) => this.audio.playScore(payout),
        onFever: () => {
          this.audio.playFeverFanfare();
          this.showToast('★ 777 FEVER MODE! Bonus Attackers & Tulips Open!');
        },
      });

      // 2D Blueprint Editor
      this.editor = new global.PachinkoEditor2D(document.getElementById('editor-canvas'), {
        onBeforeChange: () => this._pushUndo(),
        onSelect: (comp) => this._renderInspector(comp),
        onBoardMutate: (isDragging) => this._onBoardChanged(isDragging),
      });
      this.editor.heatmapSource = this.physics;
      this.editor.setBoard(this.board);

      // 3D Three.js Parlor Renderer
      this.renderer3d = new global.PachinkoRenderer3D(document.getElementById('three-container'));
      this.renderer3d.rebuildBoard(this.board);

      this._buildPalette();
      this._bindUI();
      this._syncControlsFromBoard();
      this._updateLaunchPreview();
      this._updateHUD();
      this._setViewMode('split');

      // Start main animation loop
      this.lastFrameTime = performance.now();
      this._loop = this._loop.bind(this);
      requestAnimationFrame(this._loop);

      // Expose clean debug/test handle on window
      global.__pachinkoApp = this;
    }

    _safeLoadStorage() {
      try {
        const raw = window.localStorage.getItem(STORAGE_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.components)) return parsed;
      } catch (e) {
        // Expected on x20web Origin: null sandbox — ignore gracefully
      }
      return null;
    }

    _safeSaveStorage() {
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(this.board));
      } catch (e) {
        // Ignore on sandboxed origins
      }
    }

    _loadInitialBoard() {
      const saved = this._safeLoadStorage();
      return saved || clonePreset('masamura_1948');
    }

    _pushUndo() {
      this.undoStack.push(JSON.stringify(this.board));
      if (this.undoStack.length > 40) this.undoStack.shift();
      this.redoStack = [];
    }

    undo() {
      if (this.undoStack.length === 0) return;
      this.redoStack.push(JSON.stringify(this.board));
      this.board = JSON.parse(this.undoStack.pop());
      this._applyFullBoardReload();
      this.showToast('Undid last change');
    }

    redo() {
      if (this.redoStack.length === 0) return;
      this.undoStack.push(JSON.stringify(this.board));
      this.board = JSON.parse(this.redoStack.pop());
      this._applyFullBoardReload();
      this.showToast('Redid change');
    }

    _applyFullBoardReload() {
      this.editor.setBoard(this.board);
      this.physics.setBoard(this.board);
      this.renderer3d.rebuildBoard(this.board);
      this._syncControlsFromBoard();
      this._renderInspector(this.editor.getSelected());
      this._updateLaunchPreview();
      this._updateHUD();
      this._safeSaveStorage();
    }

    _onBoardChanged(isDragging) {
      this.physics.setBoard(this.board);
      this.renderer3d.rebuildBoard(this.board);
      this._renderInspector(this.editor.getSelected());
      this._updateHUD();
      if (!isDragging) this._safeSaveStorage();
    }

    _buildPalette() {
      const host = document.getElementById('palette-container');
      host.innerHTML = '';

      const categories = ['Nails & Flow', 'Kinetic Parts', 'Targets & Payouts'];
      for (const cat of categories) {
        const sec = document.createElement('div');
        sec.className = 'palette-category';
        const title = document.createElement('div');
        title.className = 'palette-cat-title';
        title.textContent = cat;
        sec.appendChild(title);

        const grid = document.createElement('div');
        grid.className = 'palette-grid';

        for (const def of Object.values(COMPONENT_CATALOG)) {
          if (def.category !== cat) continue;
          const item = document.createElement('div');
          item.className = 'palette-item';
          item.draggable = true;
          item.dataset.type = def.type;
          item.title = def.description;
          item.innerHTML = `
            <div class="palette-swatch" style="color:${def.color};border-color:${def.color}44">${PALETTE_ICONS[def.type] || '●'}</div>
            <div class="palette-meta">
              <div class="palette-name"><span>${def.name}</span><span class="palette-jp">${def.jpName}</span></div>
              <div class="palette-hint">${def.description}</div>
            </div>
          `;

          item.addEventListener('dragstart', (e) => {
            e.dataTransfer.setData('text/pachinko-type', def.type);
            e.dataTransfer.setData('text/plain', def.type);
            e.dataTransfer.effectAllowed = 'copy';
          });

          // Click-to-add directly onto board center (slightly jittered so repeated clicks don't overlap)
          item.addEventListener('click', () => {
            if (this.viewMode === 'play') this._setViewMode('split');
            const jx = (Math.random() - 0.5) * 40;
            const jy = (Math.random() - 0.5) * 40;
            this.editor.addComponentAt(def.type, BOARD.PLAY_CX + jx, 220 + jy);
            this.showToast(`Added ${def.name}`);
          });

          grid.appendChild(item);
        }

        sec.appendChild(grid);
        host.appendChild(sec);
      }
    }

    _bindUI() {
      // View Mode Tabs
      document.querySelectorAll('.mode-tab').forEach((btn) => {
        btn.addEventListener('click', () => this._setViewMode(btn.dataset.mode));
      });

      // Preset Picker
      const presetSel = document.getElementById('preset-select');
      presetSel.addEventListener('change', () => {
        this._pushUndo();
        this.board = clonePreset(presetSel.value);
        this.physics.clearBalls();
        this.physics.resetStats();
        this.editor.setSelected(null);
        this._applyFullBoardReload();
        this.showToast(`Loaded: ${this.board.name}`);
      });

      // Theme Picker
      const themeSel = document.getElementById('theme-select');
      themeSel.addEventListener('change', () => {
        this.board.theme = themeSel.value;
        this.renderer3d.setTheme(this.board.theme);
        this._safeSaveStorage();
      });

      // Mute toggle
      const muteBtn = document.getElementById('btn-mute');
      muteBtn.addEventListener('click', () => {
        this.audio.setMuted(!this.audio.muted);
        muteBtn.textContent = this.audio.muted ? 'Sound: Off' : 'Sound: On';
      });

      // Editor Toolbar
      document.getElementById('btn-undo').addEventListener('click', () => this.undo());
      document.getElementById('btn-redo').addEventListener('click', () => this.redo());

      const mirrorBtn = document.getElementById('btn-mirror');
      mirrorBtn.addEventListener('click', () => {
        this.editor.mirrorMode = !this.editor.mirrorMode;
        mirrorBtn.classList.toggle('active', this.editor.mirrorMode);
        mirrorBtn.textContent = this.editor.mirrorMode ? 'Mirror: On' : 'Mirror';
        this.editor.render();
      });

      const snapBtn = document.getElementById('btn-snap');
      snapBtn.addEventListener('click', () => {
        this.editor.snapGrid = !this.editor.snapGrid;
        snapBtn.classList.toggle('active', this.editor.snapGrid);
      });

      const clearGaugeBtn = document.getElementById('btn-clearance');
      clearGaugeBtn.addEventListener('click', () => {
        this.editor.showClearance = !this.editor.showClearance;
        clearGaugeBtn.classList.toggle('active', this.editor.showClearance);
        this.editor.render();
      });

      const syncHeatmap = (active) => {
        this.editor.showHeatmap = active;
        this.renderer3d.showHeatmap = active;
        document.getElementById('btn-heat-2d').classList.toggle('active', active);
        document.getElementById('btn-heat-3d').classList.toggle('active', active);
        this.editor.render();
      };
      document.getElementById('btn-heat-2d').addEventListener('click', () => syncHeatmap(!this.editor.showHeatmap));
      document.getElementById('btn-heat-3d').addEventListener('click', () => syncHeatmap(!this.renderer3d.showHeatmap));

      document.getElementById('btn-clear-board').addEventListener('click', () => {
        this._pushUndo();
        this.board.components = [];
        this.editor.setSelected(null);
        this._applyFullBoardReload();
        this.showToast('Cleared board components');
      });

      // 3D Toolbar
      document.querySelectorAll('.cam-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          document.querySelectorAll('.cam-btn').forEach((b) => b.classList.remove('active'));
          btn.classList.add('active');
          this.renderer3d.setCameraPreset(btn.dataset.cam);
        });
      });

      const glassBtn = document.getElementById('btn-glass');
      glassBtn.addEventListener('click', () => {
        this.renderer3d.showGlass = !this.renderer3d.showGlass;
        glassBtn.classList.toggle('active', this.renderer3d.showGlass);
      });

      document.getElementById('sim-speed').addEventListener('change', (e) => {
        this.simSpeed = parseFloat(e.target.value) || 1.0;
      });

      // Launch Mode Controls
      const setLaunchMode = (mode) => {
        this.launchCfg.mode = mode;
        document.getElementById('mode-arch').classList.toggle('active', mode === 'arch');
        document.getElementById('mode-turret').classList.toggle('active', mode === 'turret');
        document.getElementById('turret-controls').style.display = mode === 'turret' ? 'block' : 'none';
        document.getElementById('launch-mode-badge').textContent = mode === 'turret' ? 'Angle Nozzle' : 'Arch Rail';
        document.getElementById('lbl-power').textContent = mode === 'turret' ? 'Injection Velocity' : 'Shooter Power (Handoru)';
        this._updateLaunchPreview();
      };
      document.getElementById('mode-arch').addEventListener('click', () => setLaunchMode('arch'));
      document.getElementById('mode-turret').addEventListener('click', () => setLaunchMode('turret'));

      const powerSlider = document.getElementById('slider-power');
      powerSlider.addEventListener('input', () => {
        this.launchCfg.power = parseInt(powerSlider.value, 10) / 100;
        document.getElementById('val-power').textContent = powerSlider.value + '%';
        this._updateLaunchPreview();
      });

      const angleSlider = document.getElementById('slider-angle');
      angleSlider.addEventListener('input', () => {
        this.launchCfg.angleDeg = parseInt(angleSlider.value, 10);
        document.getElementById('val-angle').textContent = (this.launchCfg.angleDeg > 0 ? '+' : '') + this.launchCfg.angleDeg + '°';
        this._updateLaunchPreview();
      });

      const turretXSlider = document.getElementById('slider-turret-x');
      turretXSlider.addEventListener('input', () => {
        this.launchCfg.turretX = parseInt(turretXSlider.value, 10);
        document.getElementById('val-turret-x').textContent = this.launchCfg.turretX + ' mm';
        this._updateLaunchPreview();
      });

      document.getElementById('btn-fire').addEventListener('click', () => {
        this.physics.launchBall(this.launchCfg);
      });

      document.getElementById('btn-burst').addEventListener('click', () => {
        this.burstRemaining += 10;
        this.burstAccum = 0;
      });

      const autoBtn = document.getElementById('btn-autofire');
      autoBtn.addEventListener('click', () => {
        this.autoFire = !this.autoFire;
        autoBtn.classList.toggle('active', this.autoFire);
        autoBtn.textContent = this.autoFire ? 'Auto-Fire: On' : 'Auto-Fire: Off';
      });

      document.getElementById('btn-clear-balls').addEventListener('click', () => {
        this.physics.clearBalls();
        this.burstRemaining = 0;
      });

      document.getElementById('btn-reset-stats').addEventListener('click', () => {
        this.physics.resetStats();
        this.editor.render();
        this._updateTelemetry();
      });

      // Quick 100-Ball Benchmark Simulator!
      document.getElementById('btn-quick-sim').addEventListener('click', () => {
        const res = this.physics.runQuickBenchmark(100, this.launchCfg);
        syncHeatmap(true);
        this._updateTelemetry();
        this.editor.render();
        this.showToast(
          `100-Ball Sim: ${res.rtp.toFixed(1)}% RTP (${res.ballsWon} won, ${res.fevers} Fevers, ${res.jamsNudged} jams)`
        );
      });

      // Cabinet Physics Sliders
      const tiltSlider = document.getElementById('slider-tilt');
      tiltSlider.addEventListener('input', () => {
        const v = parseFloat(tiltSlider.value);
        this.board.physics.tiltDeg = v;
        document.getElementById('val-tilt').textContent = v.toFixed(1) + '°';
        this.physics.setBoard(this.board);
        this.renderer3d.rebuildBoard(this.board);
        this._updateLaunchPreview();
      });

      const restSlider = document.getElementById('slider-rest');
      restSlider.addEventListener('input', () => {
        const v = parseFloat(restSlider.value);
        this.board.physics.restitutionScale = v;
        document.getElementById('val-rest').textContent = v.toFixed(2) + '×';
        this.physics.setBoard(this.board);
      });

      const chaosSlider = document.getElementById('slider-chaos');
      chaosSlider.addEventListener('input', () => {
        const v = parseFloat(chaosSlider.value);
        this.board.physics.chaosJitter = v;
        document.getElementById('val-chaos').textContent = v.toFixed(2);
        this.physics.setBoard(this.board);
      });

      // Modals
      document.getElementById('btn-guide').addEventListener('click', () => {
        document.getElementById('modal-guide').classList.add('open');
      });
      document.getElementById('btn-io').addEventListener('click', () => {
        document.getElementById('io-textarea').value = JSON.stringify(this.board, null, 2);
        document.getElementById('modal-io').classList.add('open');
      });
      document.querySelectorAll('.modal-close').forEach((btn) => {
        btn.addEventListener('click', () => {
          document.getElementById(btn.dataset.close).classList.remove('open');
        });
      });
      document.querySelectorAll('.modal-backdrop').forEach((bg) => {
        bg.addEventListener('click', (e) => {
          if (e.target === bg) bg.classList.remove('open');
        });
      });

      document.getElementById('btn-io-copy').addEventListener('click', () => {
        const ta = document.getElementById('io-textarea');
        ta.select();
        try {
          navigator.clipboard.writeText(ta.value);
          this.showToast('Copied board JSON to clipboard!');
        } catch (e) {
          document.execCommand('copy');
          this.showToast('Copied board JSON!');
        }
      });

      document.getElementById('btn-io-download').addEventListener('click', () => {
        const blob = new Blob([JSON.stringify(this.board, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = (this.board.id || 'pachinko_machine') + '.json';
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      });

      document.getElementById('btn-io-load').addEventListener('click', () => {
        try {
          const parsed = JSON.parse(document.getElementById('io-textarea').value);
          if (!parsed || !Array.isArray(parsed.components)) {
            throw new Error('Missing components array');
          }
          this._pushUndo();
          this.board = parsed;
          if (!this.board.physics) this.board.physics = { tiltDeg: 4, gravityScale: 1, restitutionScale: 1, chaosJitter: 0.08 };
          this.physics.clearBalls();
          this.physics.resetStats();
          this.editor.setSelected(null);
          this._applyFullBoardReload();
          document.getElementById('modal-io').classList.remove('open');
          this.showToast('Loaded custom blueprint!');
        } catch (err) {
          this.showToast('Invalid JSON: ' + err.message);
        }
      });

      // Keyboard Shortcuts
      window.addEventListener('keydown', (e) => {
        if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT')) {
          return;
        }
        if (e.code === 'Space') {
          e.preventDefault();
          this.physics.launchBall(this.launchCfg);
          return;
        }
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
          e.preventDefault();
          if (e.shiftKey) this.redo();
          else this.undo();
          return;
        }
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
          e.preventDefault();
          this.redo();
          return;
        }
        const sel = this.editor.getSelected();
        if (!sel) return;
        if (e.key === 'Delete' || e.key === 'Backspace') {
          e.preventDefault();
          this._deleteComponent(sel.id);
        } else if (e.key.toLowerCase() === 'd') {
          e.preventDefault();
          this._duplicateComponent(sel);
        } else if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
          e.preventDefault();
          this._pushUndo();
          const step = e.shiftKey ? 5 : 1;
          if (e.key === 'ArrowUp') sel.y -= step;
          if (e.key === 'ArrowDown') sel.y += step;
          if (e.key === 'ArrowLeft') sel.x -= step;
          if (e.key === 'ArrowRight') sel.x += step;
          this.editor.render();
          this._onBoardChanged(false);
        }
      });

      window.addEventListener('resize', () => {
        this.editor.resize();
        this.renderer3d.resize();
      });
    }

    _setViewMode(mode) {
      this.viewMode = mode;
      document.querySelectorAll('.mode-tab').forEach((t) => {
        t.classList.toggle('active', t.dataset.mode === mode);
      });
      const p2d = document.getElementById('pane-2d');
      const p3d = document.getElementById('pane-3d');
      const leftSide = document.getElementById('sidebar-left');

      p2d.classList.toggle('hidden', mode === 'play');
      p3d.classList.toggle('hidden', mode === 'edit');
      leftSide.style.display = mode === 'play' ? 'none' : 'flex';

      // Force canvas & WebGL resize after layout change
      requestAnimationFrame(() => {
        if (mode !== 'play') this.editor.resize();
        if (mode !== 'edit') this.renderer3d.resize();
      });
    }

    _syncControlsFromBoard() {
      const p = this.board.physics || {};
      const tilt = p.tiltDeg != null ? p.tiltDeg : 4.0;
      const rest = p.restitutionScale != null ? p.restitutionScale : 1.0;
      const chaos = p.chaosJitter != null ? p.chaosJitter : 0.08;
      document.getElementById('slider-tilt').value = tilt;
      document.getElementById('val-tilt').textContent = tilt.toFixed(1) + '°';
      document.getElementById('slider-rest').value = rest;
      document.getElementById('val-rest').textContent = rest.toFixed(2) + '×';
      document.getElementById('slider-chaos').value = chaos;
      document.getElementById('val-chaos').textContent = chaos.toFixed(2);
      document.getElementById('theme-select').value = this.board.theme || 'shogun_walnut';
      if (this.board.id && document.querySelector(`#preset-select option[value="${this.board.id}"]`)) {
        document.getElementById('preset-select').value = this.board.id;
      }
    }

    _updateLaunchPreview() {
      const pts = this.physics.computeLaunchPreview(this.launchCfg);
      this.editor.previewPoints = pts;
      this.editor.render();
      this.renderer3d.setLaunchConfig(this.launchCfg, pts);
    }

    _deleteComponent(id) {
      const comp = this.board.components.find((c) => c.id === id);
      if (!comp) return;
      this._pushUndo();
      const partner = this.editor.mirrorMode ? this.editor._findMirrorPartner(comp) : null;
      this.board.components = this.board.components.filter((c) => c.id !== id && (!partner || c.id !== partner.id));
      this.editor.setSelected(null);
      this._onBoardChanged(false);
    }

    _duplicateComponent(comp) {
      this._pushUndo();
      const copy = JSON.parse(JSON.stringify(comp));
      copy.id = makeId(comp.type);
      copy.x = Math.min(BOARD.PLAY_RIGHT - 18, comp.x + 18);
      copy.y = Math.min(BOARD.SLOPE_START_Y - 18, comp.y + 18);
      if (copy.type === 'warp') {
        copy.exitX = Math.min(BOARD.PLAY_RIGHT - 18, copy.exitX + 18);
        copy.exitY = Math.min(BOARD.SLOPE_START_Y - 18, copy.exitY + 18);
      }
      this.board.components.push(copy);
      this.editor.setSelected(copy.id);
      this._onBoardChanged(false);
    }

    _mirrorCloneComponent(comp) {
      if (Math.abs(comp.x - BOARD.PLAY_CX) < 8) {
        this.showToast('Component is already on the centerline');
        return;
      }
      this._pushUndo();
      const copy = this.editor._createMirroredClone(comp);
      this.board.components.push(copy);
      this.editor.setSelected(copy.id);
      this._onBoardChanged(false);
      this.showToast('Created mirrored twin across centerline');
    }

    _explodeNailCluster(comp) {
      if (comp.type !== 'nail_cluster') return;
      this._pushUndo();
      const pts = expandNailCluster(comp);
      this.board.components = this.board.components.filter((c) => c.id !== comp.id);
      for (const p of pts) {
        this.board.components.push({
          id: makeId('nail'),
          type: 'nail',
          x: Math.round(p.x * 2) / 2,
          y: Math.round(p.y * 2) / 2,
          radius: p.r,
        });
      }
      this.editor.setSelected(null);
      this._onBoardChanged(false);
      this.showToast(`Exploded into ${pts.length} individual brass nails`);
    }

    _renderInspector(comp) {
      const body = document.getElementById('inspector-body');
      const tag = document.getElementById('inspector-type-tag');

      if (!comp) {
        tag.textContent = 'None';
        body.innerHTML = '<div class="inspector-empty">Select any part on the 2D blueprint to inspect, resize, rotate, or tune its payout &amp; link group.</div>';
        return;
      }

      const def = COMPONENT_CATALOG[comp.type];
      tag.textContent = def ? def.name : comp.type;
      body.innerHTML = '';

      // Coordinate readout
      const posRow = document.createElement('div');
      posRow.className = 'control-row';
      posRow.innerHTML = `<div class="control-label"><span>Position</span><span class="val">X:${comp.x.toFixed(0)} Y:${comp.y.toFixed(0)} mm</span></div>`;
      body.appendChild(posRow);

      // Dynamic properties from COMPONENT_CATALOG
      for (const prop of (def ? def.props : [])) {
        const row = document.createElement('div');
        row.className = 'control-row';

        if (prop.type === 'range') {
          const val = comp[prop.key] != null ? comp[prop.key] : def.defaults[prop.key];
          row.innerHTML = `
            <div class="control-label">
              <span>${prop.label}</span>
              <span class="val">${val}</span>
            </div>
            <input type="range" min="${prop.min}" max="${prop.max}" step="${prop.step}" value="${val}">
          `;
          const inp = row.querySelector('input');
          const valSpan = row.querySelector('.val');
          inp.addEventListener('pointerdown', () => this._pushUndo());
          inp.addEventListener('input', () => {
            const num = parseFloat(inp.value);
            comp[prop.key] = num;
            valSpan.textContent = num;
            if (this.editor.mirrorMode) {
              const p = this.editor._findMirrorPartner(comp);
              if (p) this.editor._syncPartner(comp, p);
            }
            this.editor.render();
            this._onBoardChanged(true);
          });
          inp.addEventListener('change', () => this._safeSaveStorage());
        } else if (prop.type === 'select') {
          const val = comp[prop.key] != null ? comp[prop.key] : def.defaults[prop.key];
          const lbl = document.createElement('div');
          lbl.className = 'control-label';
          lbl.innerHTML = `<span>${prop.label}</span>`;
          const sel = document.createElement('select');
          sel.style.width = '100%';
          for (const opt of prop.options) {
            const o = document.createElement('option');
            o.value = opt.value;
            o.textContent = opt.label;
            if (String(opt.value) === String(val)) o.selected = true;
            sel.appendChild(o);
          }
          sel.addEventListener('change', () => {
            this._pushUndo();
            const parsed = isNaN(Number(sel.value)) ? sel.value : Number(sel.value);
            comp[prop.key] = parsed;
            if (this.editor.mirrorMode) {
              const p = this.editor._findMirrorPartner(comp);
              if (p) this.editor._syncPartner(comp, p);
            }
            this.editor.render();
            this._onBoardChanged(false);
          });
          row.appendChild(lbl);
          row.appendChild(sel);
        } else if (prop.type === 'checkbox') {
          const val = !!comp[prop.key];
          row.className = 'checkbox-row';
          row.innerHTML = `<span>${prop.label}</span><input type="checkbox" ${val ? 'checked' : ''}>`;
          const cb = row.querySelector('input');
          cb.addEventListener('change', () => {
            this._pushUndo();
            comp[prop.key] = cb.checked;
            if (comp.type === 'tulip') {
              const st = this.physics.compState.get(comp.id);
              if (st) st.open = cb.checked;
            }
            this.editor.render();
            this._onBoardChanged(false);
          });
        } else if (prop.type === 'color') {
          const val = comp[prop.key] || def.defaults[prop.key] || '#38bdf8';
          row.className = 'checkbox-row';
          row.innerHTML = `<span>${prop.label}</span><input type="color" value="${val}" style="width:42px;height:22px;border:none;background:none;cursor:pointer">`;
          const inp = row.querySelector('input');
          inp.addEventListener('input', () => {
            comp[prop.key] = inp.value;
            this.editor.render();
            this._onBoardChanged(false);
          });
        }

        body.appendChild(row);
      }

      // Action Buttons (Mirror Twin, Duplicate, Explode Cluster, Delete)
      const actions = document.createElement('div');
      actions.className = 'inspector-actions';

      const dupBtn = document.createElement('button');
      dupBtn.className = 'btn btn-sm';
      dupBtn.textContent = 'Duplicate';
      dupBtn.addEventListener('click', () => this._duplicateComponent(comp));
      actions.appendChild(dupBtn);

      const mirBtn = document.createElement('button');
      mirBtn.className = 'btn btn-sm';
      mirBtn.textContent = 'Mirror Twin';
      mirBtn.addEventListener('click', () => this._mirrorCloneComponent(comp));
      actions.appendChild(mirBtn);

      if (comp.type === 'nail_cluster') {
        const expBtn = document.createElement('button');
        expBtn.className = 'btn btn-sm';
        expBtn.textContent = 'Explode Nails';
        expBtn.title = 'Convert array into individually movable nails';
        expBtn.addEventListener('click', () => this._explodeNailCluster(comp));
        actions.appendChild(expBtn);
      }

      const delBtn = document.createElement('button');
      delBtn.className = 'btn btn-sm btn-danger';
      delBtn.textContent = 'Delete';
      delBtn.addEventListener('click', () => this._deleteComponent(comp.id));
      actions.appendChild(delBtn);

      body.appendChild(actions);
    }

    _updateHUD() {
      const analysis = analyzeClearances(this.board.components);
      document.getElementById('hud-parts').textContent = this.board.components.length;
      document.getElementById('hud-nails').textContent = analysis.nails.length;
      const jamEl = document.getElementById('hud-jams');
      jamEl.textContent = analysis.warnings.length;
      jamEl.style.color = analysis.warnings.length > 0 ? '#f87171' : '#34d399';
    }

    _updateTelemetry() {
      const st = this.physics.stats;
      const rtp = st.ballsLaunched > 0 ? (st.ballsWon / st.ballsLaunched) * 100 : 0;
      const net = st.ballsWon - st.ballsLaunched;

      const rtpEl = document.getElementById('kpi-rtp');
      rtpEl.textContent = rtp.toFixed(1) + '%';
      rtpEl.className = 'kpi-val ' + (rtp >= 95 ? 'pos' : rtp > 0 ? 'gold' : '');

      const netEl = document.getElementById('kpi-net');
      netEl.textContent = (net > 0 ? '+' : '') + net;
      netEl.className = 'kpi-val ' + (net > 0 ? 'pos' : net < 0 ? 'neg' : '');

      document.getElementById('kpi-io').textContent = `${st.ballsLaunched} / ${st.ballsWon}`;
      document.getElementById('kpi-fj').textContent = `${st.fevers} / ${st.jamsNudged}`;
      document.getElementById('hud-active-balls').textContent = this.physics.balls.length;
      document.getElementById('hud-bank').textContent = st.ballBank;

      const feverBanner = document.getElementById('fever-banner');
      if (this.physics.feverTimer > 0) {
        feverBanner.classList.add('active');
        feverBanner.textContent = `★ 777 FEVER MODE (${this.physics.feverTimer.toFixed(1)}s) — ATTACKER OPEN! ★`;
      } else {
        feverBanner.classList.remove('active');
      }

      const hb = st.hitsByType;
      document.getElementById('hit-breakdown').innerHTML = `
        <span class="hit-chip">Tulip: ${hb.tulip || 0}</span>
        <span class="hit-chip">Heso: ${hb.chucker || 0}</span>
        <span class="hit-chip">Attack: ${hb.attacker || 0}</span>
        <span class="hit-chip">Wings: ${hb.wings || 0}</span>
        <span class="hit-chip">Cup: ${hb.pocket || 0}</span>
        <span class="hit-chip">Warp: ${hb.warp || 0}</span>
      `;
    }

    showToast(msg) {
      const el = document.getElementById('toast');
      el.textContent = msg;
      el.classList.add('show');
      clearTimeout(this._toastTimer);
      this._toastTimer = setTimeout(() => el.classList.remove('show'), 2800);
    }

    _loop(now) {
      const rawDt = Math.min(0.05, (now - this.lastFrameTime) / 1000);
      this.lastFrameTime = now;

      // Auto-Fire & Burst Spawners
      if (this.autoFire) {
        this.autoFireAccum += rawDt;
        if (this.autoFireAccum >= 0.42) {
          this.autoFireAccum = 0;
          this.physics.launchBall(this.launchCfg);
        }
      }
      if (this.burstRemaining > 0) {
        this.burstAccum += rawDt;
        if (this.burstAccum >= 0.14) {
          this.burstAccum = 0;
          this.burstRemaining--;
          this.physics.launchBall(this.launchCfg);
        }
      }

      // Step Physics (even when in split or play mode; pause balls only if none active)
      if (this.viewMode !== 'edit' || this.physics.balls.length > 0) {
        this.physics.step(rawDt * this.simSpeed, true);
      }

      if (this.viewMode !== 'edit') {
        this.renderer3d.renderFrame(this.physics, rawDt);
      }

      // Refresh 2D heatmap live when enabled & balls are moving
      if (this.viewMode !== 'play' && this.editor.showHeatmap && this.physics.balls.length > 0) {
        this.editor.render();
      }

      this._updateTelemetry();
      requestAnimationFrame(this._loop);
    }
  }

  window.addEventListener('DOMContentLoaded', () => {
    new PachinkoStudioApp();
  });
})(window);
