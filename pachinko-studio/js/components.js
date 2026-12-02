/* Pachinko Studio — Core Constants, Board Geometry & Component Catalog */
(function (global) {
  'use strict';

  const BOARD = {
    W: 480,             // Total board width in mm
    H: 540,             // Total board height in mm
    PLAY_LEFT: 32,      // Inner playfield left wall (right edge of shooter track)
    PLAY_RIGHT: 468,    // Inner playfield right wall
    PLAY_CX: 250,       // Symmetry center of active playfield
    ARCH_CX: 240,       // Outer arch center X
    ARCH_CY: 236,       // Outer arch center Y
    ARCH_OUTER_R: 228,  // Outer cabinet arch radius (top y=8, left x=12, right x=468)
    ARCH_INNER_R: 208,  // Inner shooter lane divider radius (20mm lane width)
    SHOOTER_EXIT_DEG: -140, // Where inner shooter divider stops along top-left arch
    BALL_RADIUS: 5.5,   // Standardized 11.0 mm diameter pachinko ball
    OUT_HOLE_Y: 530,    // Out hole Y
    OUT_HOLE_HALF_W: 28,// 56 mm wide out hole centered at PLAY_CX
    SLOPE_START_Y: 454, // Where bottom drainage funnel begins
    LAUNCH_X: 22,       // Ball spawn X inside left shooter track
    LAUNCH_Y: 452,      // Ball spawn Y at shooter hammer
  };

  const THEMES = {
    shogun_walnut: {
      id: 'shogun_walnut',
      name: 'Shogun Walnut (1974)',
      cabinetColor: 0x3b2316,
      cabinetTrim: 0xc99a45,
      backBgTop: '#1c2a3a',
      backBgBot: '#0f1724',
      accentGold: '#e6b85c',
      accentRed: '#c83e37',
      pattern: 'seigaiha',
      glassTint: 0xdff2ff,
    },
    sakura_gold: {
      id: 'sakura_gold',
      name: 'Sakura Brass Parlor',
      cabinetColor: 0x4c1d24,
      cabinetTrim: 0xe3b868,
      backBgTop: '#2b1925',
      backBgBot: '#160d14',
      accentGold: '#f2c777',
      accentRed: '#e85d75',
      pattern: 'sakura',
      glassTint: 0xfff0f5,
    },
    neon_shibuya: {
      id: 'neon_shibuya',
      name: 'Neon Shibuya Fever',
      cabinetColor: 0x141824,
      cabinetTrim: 0x38bdf8,
      backBgTop: '#0d1528',
      backBgBot: '#070b14',
      accentGold: '#38bdf8',
      accentRed: '#f43f5e',
      pattern: 'circuit',
      glassTint: 0xdbeafe,
    },
    cobalt_chrome: {
      id: 'cobalt_chrome',
      name: 'Masamura Cobalt (1948)',
      cabinetColor: 0x22272e,
      cabinetTrim: 0xcbd5e1,
      backBgTop: '#16263b',
      backBgBot: '#0d1828',
      accentGold: '#f59e0b',
      accentRed: '#ef4444',
      pattern: 'sunburst',
      glassTint: 0xe2e8f0,
    },
  };

  const LINK_COLORS = ['#94a3b8', '#f59e0b', '#10b981', '#ec4899'];

  // Catalog of all draggable, configurable Pachinko components
  const COMPONENT_CATALOG = {
    nail: {
      type: 'nail',
      name: 'Brass Nail',
      jpName: '釘 (Kugi)',
      category: 'Nails & Flow',
      description: 'Single precision brass nail. Place in pairs around pockets to tune entry probability like a kugishi.',
      color: '#e2b659',
      defaults: { x: 250, y: 180, radius: 2.3 },
      props: [
        { key: 'radius', label: 'Head Radius (mm)', type: 'range', min: 1.6, max: 4.5, step: 0.1 },
      ],
    },
    nail_cluster: {
      type: 'nail_cluster',
      name: 'Nail Array',
      jpName: '釘群 (Pattern)',
      category: 'Nails & Flow',
      description: 'Parametric nail formation: Heaven crown (Tenkugi), diamond scatter, Galton grid, armor row, or funnel arc.',
      color: '#d4a340',
      defaults: {
        x: 250, y: 120, pattern: 'diamond',
        rows: 3, cols: 3, spacing: 22, angle: 0, nailRadius: 2.2,
      },
      props: [
        { key: 'pattern', label: 'Formation', type: 'select', options: [
          { value: 'diamond', label: 'Diamond (Tenkugi)' },
          { value: 'triangle', label: 'Triangle Pyramid' },
          { value: 'grid', label: 'Staggered Galton Grid' },
          { value: 'row', label: 'Diagonal Line (Yoroi)' },
          { value: 'arc', label: 'Curved Fan Arc' },
        ]},
        { key: 'rows', label: 'Rows / Layers', type: 'range', min: 1, max: 6, step: 1 },
        { key: 'cols', label: 'Cols / Count', type: 'range', min: 2, max: 9, step: 1 },
        { key: 'spacing', label: 'Nail Spacing (mm)', type: 'range', min: 15, max: 42, step: 1 },
        { key: 'angle', label: 'Rotation (°)', type: 'range', min: -180, max: 180, step: 1 },
        { key: 'nailRadius', label: 'Nail Radius (mm)', type: 'range', min: 1.6, max: 3.8, step: 0.1 },
      ],
    },
    rail: {
      type: 'rail',
      name: 'Guide Rail',
      jpName: '誘導レール',
      category: 'Nails & Flow',
      description: 'Straight or curved chrome/acrylic channel wall that guides ball streams into specific lanes.',
      color: '#93c5fd',
      defaults: { x: 160, y: 240, length: 76, thickness: 5, angle: 28, curve: 0, bounce: 0.65 },
      props: [
        { key: 'length', label: 'Length (mm)', type: 'range', min: 28, max: 180, step: 2 },
        { key: 'angle', label: 'Angle (°)', type: 'range', min: -180, max: 180, step: 1 },
        { key: 'curve', label: 'Curvature', type: 'range', min: -0.65, max: 0.65, step: 0.05 },
        { key: 'thickness', label: 'Thickness (mm)', type: 'range', min: 3.5, max: 10, step: 0.5 },
        { key: 'bounce', label: 'Restitution', type: 'range', min: 0.3, max: 1.0, step: 0.05 },
      ],
    },
    windmill: {
      type: 'windmill',
      name: 'Windmill',
      jpName: '風車 (Fūsha)',
      category: 'Kinetic Parts',
      description: 'Free-spinning star wheel. Absorbs ball momentum into angular velocity and deflects trajectories.',
      color: '#38bdf8',
      defaults: { x: 150, y: 220, radius: 19, blades: 4, color: '#38bdf8', damping: 0.985 },
      props: [
        { key: 'radius', label: 'Blade Radius (mm)', type: 'range', min: 13, max: 34, step: 1 },
        { key: 'blades', label: 'Blades', type: 'range', min: 3, max: 6, step: 1 },
        { key: 'color', label: 'Acrylic Color', type: 'color' },
      ],
    },
    bumper: {
      type: 'bumper',
      name: 'Elastic Bumper',
      jpName: 'ゴム (Bumper)',
      category: 'Kinetic Parts',
      description: 'High-restitution rubber-ringed brass post that energetically kicks balls sideways and rings a chime.',
      color: '#f97316',
      defaults: { x: 250, y: 210, radius: 14, bounce: 1.25, points: 2, color: '#f97316' },
      props: [
        { key: 'radius', label: 'Radius (mm)', type: 'range', min: 9, max: 28, step: 1 },
        { key: 'bounce', label: 'Kick Power', type: 'range', min: 0.85, max: 1.6, step: 0.05 },
        { key: 'points', label: 'Hit Bonus (pts)', type: 'range', min: 0, max: 10, step: 1 },
        { key: 'color', label: 'Ring Color', type: 'color' },
      ],
    },
    warp: {
      type: 'warp',
      name: 'Warp Tunnel',
      jpName: 'ワープ (Warp)',
      category: 'Kinetic Parts',
      description: 'Side-lane intake portal that ferries balls through a translucent tube and drops them at the exit spout.',
      color: '#a78bfa',
      defaults: { x: 115, y: 175, exitX: 250, exitY: 255, radius: 13, exitAngle: 90, color: '#a78bfa' },
      props: [
        { key: 'radius', label: 'Portal Radius (mm)', type: 'range', min: 10, max: 19, step: 1 },
        { key: 'exitAngle', label: 'Exit Direction (°)', type: 'range', min: 20, max: 160, step: 5 },
        { key: 'color', label: 'Tube Color', type: 'color' },
      ],
    },
    tulip: {
      type: 'tulip',
      name: 'Tulip Pocket',
      jpName: 'チューリップ',
      category: 'Targets & Payouts',
      description: 'Iconic Nishijin mechanical flower pocket. Closed = narrow target (opens on hit). Open = wide flared funnel (snaps shut after catch).',
      color: '#f43f5e',
      defaults: { x: 160, y: 340, scale: 1.0, payout: 10, startsOpen: false, linkGroup: 1, color: '#f43f5e' },
      props: [
        { key: 'scale', label: 'Size Scale', type: 'range', min: 0.75, max: 1.45, step: 0.05 },
        { key: 'payout', label: 'Ball Payout', type: 'range', min: 3, max: 25, step: 1 },
        { key: 'startsOpen', label: 'Starts Open', type: 'checkbox' },
        { key: 'linkGroup', label: 'Link Group (Rendō)', type: 'select', options: [
          { value: 0, label: 'None (Independent)' },
          { value: 1, label: 'Group 1 (Amber)' },
          { value: 2, label: 'Group 2 (Emerald)' },
          { value: 3, label: 'Group 3 (Rose)' },
        ]},
        { key: 'color', label: 'Petal Color', type: 'color' },
      ],
    },
    chucker: {
      type: 'chucker',
      name: 'Start Chucker',
      jpName: 'ヘソ (Heso)',
      category: 'Targets & Payouts',
      description: 'Central jackpot trigger pocket. Catches balls to spin the 3-reel Fever slot, opening Attackers & linked Tulips!',
      color: '#f59e0b',
      defaults: { x: 250, y: 318, width: 24, payout: 5, linkGroup: 1, jackpotChance: 0.35 },
      props: [
        { key: 'width', label: 'Mouth Width (mm)', type: 'range', min: 16, max: 38, step: 1 },
        { key: 'payout', label: 'Base Payout', type: 'range', min: 1, max: 15, step: 1 },
        { key: 'jackpotChance', label: 'Fever Odds', type: 'range', min: 0.1, max: 1.0, step: 0.05 },
        { key: 'linkGroup', label: 'Opens Tulip Group', type: 'select', options: [
          { value: 0, label: 'None' },
          { value: 1, label: 'Group 1 (Amber)' },
          { value: 2, label: 'Group 2 (Emerald)' },
          { value: 3, label: 'Group 3 (Rose)' },
        ]},
      ],
    },
    attacker: {
      type: 'attacker',
      name: 'Bonus Attacker',
      jpName: 'アタッカー',
      category: 'Targets & Payouts',
      description: 'Wide hinged trapdoor. Closed normally (balls roll off); swings wide open during Fever Mode for massive payouts!',
      color: '#ef4444',
      defaults: { x: 250, y: 418, width: 68, payout: 15, alwaysOpen: false },
      props: [
        { key: 'width', label: 'Door Width (mm)', type: 'range', min: 44, max: 100, step: 2 },
        { key: 'payout', label: 'Ball Payout', type: 'range', min: 5, max: 30, step: 1 },
        { key: 'alwaysOpen', label: 'Always Open (Test)', type: 'checkbox' },
      ],
    },
    wings: {
      type: 'wings',
      name: 'Hanemono Wings',
      jpName: '羽根モノ (Hane)',
      category: 'Targets & Payouts',
      description: '1980s mechanical flapping wings flanking a V-zone chamber. Scoops falling balls inward when open!',
      color: '#10b981',
      defaults: { x: 250, y: 245, width: 78, payout: 14, cycleSec: 3.6, alwaysCycle: true },
      props: [
        { key: 'width', label: 'Wingspan (mm)', type: 'range', min: 54, max: 112, step: 2 },
        { key: 'payout', label: 'V-Zone Payout', type: 'range', min: 5, max: 30, step: 1 },
        { key: 'cycleSec', label: 'Flap Period (s)', type: 'range', min: 1.6, max: 7.0, step: 0.2 },
        { key: 'alwaysCycle', label: 'Continuous Flap', type: 'checkbox' },
      ],
    },
    pocket: {
      type: 'pocket',
      name: 'Prize Pocket',
      jpName: '入賞口 (Cup)',
      category: 'Targets & Payouts',
      description: 'Classic fixed brass & enamel catch pocket paying steady ball rewards.',
      color: '#22c55e',
      defaults: { x: 115, y: 390, width: 24, payout: 8, color: '#22c55e' },
      props: [
        { key: 'width', label: 'Mouth Width (mm)', type: 'range', min: 16, max: 42, step: 1 },
        { key: 'payout', label: 'Ball Payout', type: 'range', min: 2, max: 30, step: 1 },
        { key: 'color', label: 'Enamel Color', type: 'color' },
      ],
    },
  };

  let nextIdCounter = 1;
  function makeId(prefix) {
    return (prefix || 'c') + '_' + (nextIdCounter++) + '_' + Math.random().toString(36).slice(2, 6);
  }

  function createComponent(type, overrides) {
    const def = COMPONENT_CATALOG[type];
    if (!def) throw new Error('Unknown component type: ' + type);
    return Object.assign({ id: makeId(type), type: type }, JSON.parse(JSON.stringify(def.defaults)), overrides || {});
  }

  /**
   * Expands a nail_cluster into absolute [{x, y, r}] coordinates.
   */
  function expandNailCluster(c) {
    const pts = [];
    const rad = ((c.angle || 0) * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const sp = c.spacing || 22;
    const nr = c.nailRadius || 2.2;
    const rows = Math.max(1, Math.round(c.rows || 3));
    const cols = Math.max(1, Math.round(c.cols || 3));

    const pushLocal = (lx, ly) => {
      pts.push({
        x: c.x + lx * cos - ly * sin,
        y: c.y + lx * sin + ly * cos,
        r: nr,
      });
    };

    if (c.pattern === 'row') {
      const half = (cols - 1) * 0.5;
      for (let i = 0; i < cols; i++) {
        pushLocal((i - half) * sp, 0);
      }
    } else if (c.pattern === 'triangle') {
      const yMid = ((rows - 1) * sp * 0.866) * 0.5;
      for (let r = 0; r < rows; r++) {
        const count = r + 1;
        const half = (count - 1) * 0.5;
        for (let k = 0; k < count; k++) {
          pushLocal((k - half) * sp, r * sp * 0.866 - yMid);
        }
      }
    } else if (c.pattern === 'diamond') {
      const n = Math.max(2, rows);
      const totalRows = n * 2 - 1;
      const yMid = ((totalRows - 1) * sp * 0.78) * 0.5;
      for (let r = 0; r < totalRows; r++) {
        const count = r < n ? r + 1 : totalRows - r;
        const half = (count - 1) * 0.5;
        for (let k = 0; k < count; k++) {
          pushLocal((k - half) * sp, r * sp * 0.78 - yMid);
        }
      }
    } else if (c.pattern === 'arc') {
      const count = Math.max(3, cols);
      const arcSpan = Math.min(Math.PI * 1.15, (count - 1) * 0.34);
      const radius = (sp * (count - 1)) / Math.max(0.4, arcSpan);
      for (let i = 0; i < count; i++) {
        const t = count === 1 ? 0 : (i / (count - 1) - 0.5);
        const a = -Math.PI * 0.5 + t * arcSpan;
        pushLocal(Math.cos(a) * radius, Math.sin(a) * radius + radius * 0.85);
      }
    } else {
      // Staggered Galton grid
      const rowH = sp * 0.866;
      const yMid = ((rows - 1) * rowH) * 0.5;
      for (let r = 0; r < rows; r++) {
        const count = r % 2 === 1 && cols > 2 ? cols - 1 : cols;
        const half = (count - 1) * 0.5;
        for (let k = 0; k < count; k++) {
          pushLocal((k - half) * sp, r * rowH - yMid);
        }
      }
    }
    return pts;
  }

  /**
   * Samples a straight or curved guide rail into polyline vertices [{x, y}].
   */
  function getRailPolyline(c, segments) {
    const segs = segments || (Math.abs(c.curve || 0) > 0.01 ? 10 : 1);
    const halfL = (c.length || 70) * 0.5;
    const rad = ((c.angle || 0) * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const bend = (c.curve || 0) * (c.length || 70) * 0.45;
    const pts = [];
    for (let i = 0; i <= segs; i++) {
      const t = i / segs; // 0..1
      const u = (t - 0.5) * 2; // -1..1
      const lx = u * halfL;
      const ly = (1 - u * u) * bend;
      pts.push({
        x: c.x + lx * cos - ly * sin,
        y: c.y + lx * sin + ly * cos,
      });
    }
    return pts;
  }

  /**
   * Checks whether a point (x, y) is inside the valid active playfield region.
   */
  function isInsidePlayfield(x, y, margin) {
    const m = margin || 10;
    if (x < BOARD.PLAY_LEFT + m || x > BOARD.PLAY_RIGHT - m) return false;
    if (y < 14 + m || y > BOARD.OUT_HOLE_Y - 20) return false;
    if (y < BOARD.ARCH_CY) {
      const dx = x - BOARD.ARCH_CX;
      const dy = y - BOARD.ARCH_CY;
      if (Math.hypot(dx, dy) > BOARD.ARCH_INNER_R - m) return false;
    }
    // Check bottom drainage slopes
    if (y > BOARD.SLOPE_START_Y - m) {
      if (x < BOARD.PLAY_CX - BOARD.OUT_HOLE_HALF_W) {
        const t = (x - BOARD.PLAY_LEFT) / ((BOARD.PLAY_CX - BOARD.OUT_HOLE_HALF_W) - BOARD.PLAY_LEFT);
        const slopeY = BOARD.SLOPE_START_Y + t * (BOARD.OUT_HOLE_Y - BOARD.SLOPE_START_Y);
        if (y > slopeY - m) return false;
      } else if (x > BOARD.PLAY_CX + BOARD.OUT_HOLE_HALF_W) {
        const t = (BOARD.PLAY_RIGHT - x) / (BOARD.PLAY_RIGHT - (BOARD.PLAY_CX + BOARD.OUT_HOLE_HALF_W));
        const slopeY = BOARD.SLOPE_START_Y + t * (BOARD.OUT_HOLE_Y - BOARD.SLOPE_START_Y);
        if (y > slopeY - m) return false;
      }
    }
    return true;
  }

  /**
   * Clamps a component center into the playable arena.
   */
  function clampToPlayfield(x, y, margin) {
    const m = margin || 14;
    let cx = Math.max(BOARD.PLAY_LEFT + m, Math.min(BOARD.PLAY_RIGHT - m, x));
    let cy = Math.max(20 + m, Math.min(BOARD.OUT_HOLE_Y - 26, y));
    if (cy < BOARD.ARCH_CY) {
      const dx = cx - BOARD.ARCH_CX;
      const dy = cy - BOARD.ARCH_CY;
      const dist = Math.hypot(dx, dy);
      const maxR = BOARD.ARCH_INNER_R - m;
      if (dist > maxR && dist > 0.001) {
        cx = BOARD.ARCH_CX + (dx / dist) * maxR;
        cy = BOARD.ARCH_CY + (dy / dist) * maxR;
      }
    }
    if (cy > BOARD.SLOPE_START_Y - m) {
      if (cx < BOARD.PLAY_CX - BOARD.OUT_HOLE_HALF_W) {
        const t = Math.max(0, (cx - BOARD.PLAY_LEFT) / ((BOARD.PLAY_CX - BOARD.OUT_HOLE_HALF_W) - BOARD.PLAY_LEFT));
        const maxY = BOARD.SLOPE_START_Y + t * (BOARD.OUT_HOLE_Y - BOARD.SLOPE_START_Y) - m;
        cy = Math.min(cy, maxY);
      } else if (cx > BOARD.PLAY_CX + BOARD.OUT_HOLE_HALF_W) {
        const t = Math.max(0, (BOARD.PLAY_RIGHT - cx) / (BOARD.PLAY_RIGHT - (BOARD.PLAY_CX + BOARD.OUT_HOLE_HALF_W)));
        const maxY = BOARD.SLOPE_START_Y + t * (BOARD.OUT_HOLE_Y - BOARD.SLOPE_START_Y) - m;
        cy = Math.min(cy, maxY);
      }
    }
    return { x: Math.round(cx * 2) / 2, y: Math.round(cy * 2) / 2 };
  }

  /**
   * Computes nail-to-nail jam warnings (clear gap < 11.2 mm where balls can bridge/jam).
   */
  function analyzeClearances(components) {
    const nails = [];
    for (const c of components) {
      if (c.type === 'nail') {
        nails.push({ x: c.x, y: c.y, r: c.radius || 2.3, id: c.id });
      } else if (c.type === 'nail_cluster') {
        const pts = expandNailCluster(c);
        for (const p of pts) nails.push({ x: p.x, y: p.y, r: p.r, id: c.id });
      }
    }
    const warnings = [];
    const minClear = BOARD.BALL_RADIUS * 2 + 0.4; // 11.4 mm
    for (let i = 0; i < nails.length; i++) {
      for (let j = i + 1; j < nails.length; j++) {
        const a = nails[i], b = nails[j];
        const dx = b.x - a.x, dy = b.y - a.y;
        const d = Math.hypot(dx, dy);
        const gap = d - a.r - b.r;
        if (gap < minClear && gap > 0.5) {
          warnings.push({ ax: a.x, ay: a.y, bx: b.x, by: b.y, gap });
        }
      }
    }
    return { nails, warnings };
  }

  global.PachinkoCore = {
    BOARD,
    THEMES,
    LINK_COLORS,
    COMPONENT_CATALOG,
    makeId,
    createComponent,
    expandNailCluster,
    getRailPolyline,
    isInsidePlayfield,
    clampToPlayfield,
    analyzeClearances,
  };
})(window);
