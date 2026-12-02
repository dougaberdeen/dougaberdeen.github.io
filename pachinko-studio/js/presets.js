/* Pachinko Studio — 4 Authentic Curated Pachinko Machine Presets */
(function (global) {
  'use strict';

  const { createComponent } = global.PachinkoCore;

  // Helper to place symmetric pair around PLAY_CX = 250
  function symPair(type, dx, y, optsLeft, optsRight) {
    const cx = 250;
    const left = createComponent(type, Object.assign({ x: cx - dx, y }, optsLeft || {}));
    const rightOpts = Object.assign({}, optsLeft || {}, optsRight || {});
    if (typeof rightOpts.angle === 'number' && !(optsRight && 'angle' in optsRight)) {
      rightOpts.angle = -rightOpts.angle;
    }
    if (typeof rightOpts.curve === 'number' && !(optsRight && 'curve' in optsRight)) {
      rightOpts.curve = rightOpts.curve;
    }
    if (type === 'warp' && !(optsRight && 'exitX' in optsRight)) {
      rightOpts.exitX = cx + (cx - (optsLeft.exitX || cx));
      rightOpts.exitAngle = 180 - (optsLeft.exitAngle || 90);
    }
    const right = createComponent(type, Object.assign({ x: cx + dx, y }, rightOpts));
    return [left, right];
  }

  const PRESETS = {
    masamura_1948: {
      id: 'masamura_1948',
      name: 'Masamura Classic (1948)',
      era: '1948 Nagoya Blueprint',
      description: 'Takeichi Masamura’s revolutionary symmetrical gauge: Heaven Nails (Tenkugi), Armor channels, dual Windmills, linked Tulips, and central Heso pocket.',
      theme: 'cobalt_chrome',
      physics: { tiltDeg: 4.0, gravityScale: 1.0, restitutionScale: 1.0, chaosJitter: 0.08 },
      components: [
        // Tenkugi (Heaven Nails) crown at top center
        createComponent('nail_cluster', { x: 250, y: 88, pattern: 'diamond', rows: 3, cols: 3, spacing: 22, angle: 0, nailRadius: 2.3 }),
        // Upper shoulder scatter rows
        ...symPair('nail_cluster', 92, 132, { pattern: 'row', cols: 4, spacing: 22, angle: 28, nailRadius: 2.2 }),
        // Yoroi (Side armor) angled rails guiding balls inward
        ...symPair('rail', 158, 224, { length: 78, angle: 56, curve: 0.12, thickness: 5, bounce: 0.62 }),
        // Mid-field staggered Galton nails
        ...symPair('nail_cluster', 74, 212, { pattern: 'triangle', rows: 3, cols: 3, spacing: 22, angle: 0, nailRadius: 2.2 }),
        // Iconic paired Windmills (Fūsha)
        ...symPair('windmill', 112, 276, { radius: 20, blades: 4, color: '#38bdf8' }),
        // Center divider bumper & guiding nails
        createComponent('bumper', { x: 250, y: 192, radius: 13, bounce: 1.15, points: 2, color: '#f59e0b' }),
        // Central Start Chucker (Heso) with guard nails
        createComponent('chucker', { x: 250, y: 292, width: 25, payout: 6, linkGroup: 1, jackpotChance: 0.4 }),
        ...symPair('nail', 19, 274, { radius: 2.2 }),
        // Twin Linked Tulips flanking lower-mid field
        ...symPair('tulip', 84, 344, { scale: 1.05, payout: 10, startsOpen: false, linkGroup: 1, color: '#f43f5e' }),
        // Lower side prize cups
        ...symPair('pocket', 148, 396, { width: 24, payout: 8, color: '#22c55e' }),
        // Bottom Bonus Attacker
        createComponent('attacker', { x: 250, y: 416, width: 66, payout: 15, alwaysOpen: false }),
        // Lower scatter nails above drainage
        ...symPair('nail_cluster', 86, 434, { pattern: 'row', cols: 3, spacing: 23, angle: 22, nailRadius: 2.2 }),
      ],
    },

    nishijin_tulip: {
      id: 'nishijin_tulip',
      name: 'Nishijin Tulip Cascade (1974)',
      era: '1970s Mechanical Era',
      description: 'Vintage compound-linkage (Rendō) machine: hit the upper Tulip or Heso to bloom an interlocking cascade of lower Tulips with bouncy rubber bumpers.',
      theme: 'shogun_walnut',
      physics: { tiltDeg: 4.2, gravityScale: 1.0, restitutionScale: 1.05, chaosJitter: 0.08 },
      components: [
        // Top Tenkugi arc
        createComponent('nail_cluster', { x: 250, y: 78, pattern: 'arc', cols: 5, spacing: 24, angle: 0, nailRadius: 2.3 }),
        // Upper center Tulip (starts OPEN to hook early shots!)
        createComponent('tulip', { x: 250, y: 146, scale: 1.05, payout: 8, startsOpen: true, linkGroup: 1, color: '#f59e0b' }),
        // Twin elastic bumpers below shoulders
        ...symPair('bumper', 92, 166, { radius: 14, bounce: 1.28, points: 2, color: '#f97316' }),
        // Curved bronze funnel rails
        ...symPair('rail', 148, 232, { length: 88, angle: 50, curve: -0.22, thickness: 5, bounce: 0.65 }),
        // Mid spinners
        ...symPair('windmill', 64, 234, { radius: 18, blades: 5, color: '#fbbf24' }),
        // Galton scatter flanking center
        ...symPair('nail_cluster', 120, 304, { pattern: 'grid', rows: 2, cols: 3, spacing: 22, angle: 12, nailRadius: 2.2 }),
        // Central Heso Chucker opens Group 1 & 2
        createComponent('chucker', { x: 250, y: 314, width: 24, payout: 6, linkGroup: 1, jackpotChance: 0.42 }),
        // Three-Tulip lower crown (Rendō cascade!)
        ...symPair('tulip', 96, 378, { scale: 1.1, payout: 12, startsOpen: false, linkGroup: 1, color: '#e11d48' }),
        createComponent('tulip', { x: 250, y: 412, scale: 1.15, payout: 15, startsOpen: false, linkGroup: 1, color: '#f43f5e' }),
        // Guard nails near bottom
        ...symPair('nail_cluster', 152, 420, { pattern: 'row', cols: 3, spacing: 21, angle: 28, nailRadius: 2.2 }),
        // Side bonus cups
        ...symPair('pocket', 166, 332, { width: 22, payout: 9, color: '#10b981' }),
      ],
    },

    hanemono_wings: {
      id: 'hanemono_wings',
      name: 'Hanemono Wing Master (1985)',
      era: '1980s Mechanical Yakumono',
      description: 'Features timed mechanical Wings (Hane) scooping balls into a high-value V-Zone, paired with Warp Tunnels that drop balls right onto the wing stage!',
      theme: 'sakura_gold',
      physics: { tiltDeg: 3.8, gravityScale: 1.0, restitutionScale: 1.0, chaosJitter: 0.07 },
      components: [
        // Top pyramid split
        createComponent('nail_cluster', { x: 250, y: 80, pattern: 'triangle', rows: 3, cols: 3, spacing: 22, angle: 0, nailRadius: 2.2 }),
        // Left & Right Warp Portals feeding straight above the Wings!
        ...symPair('warp', 132, 162, { exitX: 230, exitY: 162, radius: 13, exitAngle: 78, color: '#c084fc' }),
        // Upper armor rails feeding warps & center
        ...symPair('rail', 168, 128, { length: 62, angle: 44, curve: 0.1, thickness: 5, bounce: 0.65 }),
        // Central Hanemono Mechanical Wings!
        createComponent('wings', { x: 250, y: 246, width: 88, payout: 16, cycleSec: 3.4, alwaysCycle: true }),
        // Twin Windmills outside wings
        ...symPair('windmill', 138, 256, { radius: 19, blades: 4, color: '#f472b6' }),
        // Mid-lower guide rails funneling toward Heso & Tulips
        ...symPair('rail', 142, 344, { length: 76, angle: 34, curve: -0.15, thickness: 5, bounce: 0.6 }),
        // Guard nails
        ...symPair('nail_cluster', 74, 336, { pattern: 'row', cols: 3, spacing: 22, angle: -18, nailRadius: 2.2 }),
        // Lower Start Chucker + Attacker
        createComponent('chucker', { x: 250, y: 360, width: 24, payout: 6, linkGroup: 2, jackpotChance: 0.45 }),
        ...symPair('tulip', 110, 412, { scale: 1.0, payout: 10, startsOpen: false, linkGroup: 2, color: '#10b981' }),
        createComponent('attacker', { x: 250, y: 444, width: 68, payout: 18, alwaysOpen: false }),
      ],
    },

    fever_dejipachi: {
      id: 'fever_dejipachi',
      name: 'Neon Shibuya Fever (Modern)',
      era: 'Modern Dejipachi Arena',
      description: 'High-energy Fever layout: dense nail rivers, Warp Stage funneling into the central Heso, active bumpers, and a massive bottom Attacker jackpot trough.',
      theme: 'neon_shibuya',
      physics: { tiltDeg: 4.0, gravityScale: 1.02, restitutionScale: 1.08, chaosJitter: 0.09 },
      components: [
        // Top diamond & side flow lanes
        createComponent('nail_cluster', { x: 250, y: 80, pattern: 'diamond', rows: 3, cols: 3, spacing: 21, angle: 0, nailRadius: 2.2 }),
        ...symPair('nail_cluster', 102, 134, { pattern: 'grid', rows: 3, cols: 3, spacing: 22, angle: 16, nailRadius: 2.1 }),
        // Left Warp to Center Stage
        createComponent('warp', { x: 86, y: 222, exitX: 250, exitY: 224, radius: 14, exitAngle: 90, color: '#38bdf8' }),
        // Right Warp to High-Payout Right Lane
        createComponent('warp', { x: 414, y: 222, exitX: 334, exitY: 274, radius: 14, exitAngle: 112, color: '#f43f5e' }),
        // High-energy neon bumper trio
        createComponent('bumper', { x: 250, y: 174, radius: 13, bounce: 1.35, points: 3, color: '#38bdf8' }),
        ...symPair('bumper', 88, 286, { radius: 14, bounce: 1.3, points: 3, color: '#f43f5e' }),
        // Center Stage rails cradling the Heso
        ...symPair('rail', 48, 272, { length: 54, angle: 34, curve: -0.25, thickness: 4.5, bounce: 0.55 }),
        // Start Chucker (Heso)
        createComponent('chucker', { x: 250, y: 318, width: 26, payout: 5, linkGroup: 1, jackpotChance: 0.5 }),
        // Twin outer windmills
        ...symPair('windmill', 152, 326, { radius: 20, blades: 6, color: '#06b6d4' }),
        // Flanking Tulips
        ...symPair('tulip', 112, 396, { scale: 1.05, payout: 11, startsOpen: false, linkGroup: 1, color: '#38bdf8' }),
        // Huge Fever Attacker door at bottom center!
        createComponent('attacker', { x: 250, y: 424, width: 82, payout: 20, alwaysOpen: false }),
        // Outer funnel rails toward center
        ...symPair('rail', 176, 412, { length: 64, angle: 36, curve: 0.08, thickness: 5, bounce: 0.62 }),
      ],
    },

    blank_canvas: {
      id: 'blank_canvas',
      name: 'Empty Workshop Canvas',
      era: 'Custom Scratch Build',
      description: 'A clean slate with just a central Start Chucker so you can design your own Pachinko machine from scratch.',
      theme: 'shogun_walnut',
      physics: { tiltDeg: 4.0, gravityScale: 1.0, restitutionScale: 1.0, chaosJitter: 0.08 },
      components: [
        createComponent('chucker', { x: 250, y: 340, width: 24, payout: 6, linkGroup: 1, jackpotChance: 0.4 }),
      ],
    },
  };

  function clonePreset(presetId) {
    const p = PRESETS[presetId] || PRESETS.masamura_1948;
    return JSON.parse(JSON.stringify(p));
  }

  global.PachinkoPresets = {
    PRESETS,
    clonePreset,
  };
})(window);
