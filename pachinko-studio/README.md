# Pachinko Craft Studio

**Pachinko Craft Studio** is a mobile-friendly browser-based 2D Japanese Pachinko machine blueprint editor and real-time 3D physics simulator. Players design and tune custom Pachinko boards (like a *kugishi* / nail master), play them in a focused 3D parlor cabinet, and benchmark board balance via live Return-to-Player (RTP) telemetry and ball-flow heatmaps.

## Game Premise & Features

- **Two Distinct Modes** (desktop & mobile portrait friendly):
  - **3D Play Mode** (default): Full-focus 3D Pachinko cabinet with minimal controls—only a **Ball Velocity** slider and a **FIRE** button (tap for single shot, **long press / hold** for continuous fire; `Space` also works on desktop). Includes three 3D view modes: **Normal**, **Heatmap**, and **Ball Cam** (a dynamic chase camera that follows each ball through the shooter arch and nail field).
  - **2D Blueprint Mode**: Interactive CAD-style editor with 5 mm grid snapping, centerline **Mirror** editing, direct resize/rotate/endpoint handles, 40-step Undo/Redo, and an **11 mm Clearance Gauge** flagging jam-prone nail gaps (`< 11.4 mm`). On desktop, Blueprint Parts stay in the left sidebar; on mobile portrait (`<= 820px`), the workspace scrolls vertically so users scroll down below the blueprint canvas to find Blueprint Parts, followed by the Component Inspector, Benchmark, and Cabinet Physics.
- **Component Palette (11 Types)**:
  - *Nails & Flow*: Brass Nail (`nail`), parametric Nail Array (`nail_cluster`: diamond, triangle, staggered Galton grid, diagonal row, fan arc; can be exploded into individual nails), straight/curved Guide Rail (`rail`).
  - *Kinetic Parts*: Free-spinning Windmill (`windmill` with coupled angular momentum), Elastic Bumper (`bumper`), and Warp Tunnel (`warp` with independently positionable `IN` portal and `OUT` spout).
  - *Targets & Payouts*: Tulip Pocket (`tulip` that blooms/snaps shut and supports *Rendō* Link Groups 1–3), Start Chucker / *Heso* (`chucker`), Bonus Attacker (`attacker` hinged trapdoor), Hanemono Mechanical Wings (`wings` cyclically scooping into a V-zone), and fixed Prize Pocket (`pocket`).
- **Gameplay & Benchmarking**:
  - Classic left-rail Arch Shooter (*Handoru*) where Ball Velocity controls the drop zone across the top arch and right bounce rubber.
  - **7-7-7 Fever Mode** triggered by the 3-reel cabinet marquee on Start Chucker hits; opens all Attackers and Tulips for 10.5 s.
  - Headless **Sim 100** benchmark in Blueprint mode sweeps launch velocities to calculate RTP%, hit breakdowns, and a spatial ball-flow heatmap. Includes 4 curated historical presets (1948 Masamura, 1974 Nishijin Tulip, 1985 Hanemono Wings, Modern Neon Shibuya) + Blank Canvas, 4 procedural cabinet themes, `localStorage` autosave, and JSON blueprint import/export.

## Technical Architecture

Pure static HTML/CSS/Vanilla JS with **no build step, no bundler, and no external CDN dependencies** (offline and strict-CSP / `Origin: null` friendly). Modules use IIFEs attached to `window` and are loaded in order via `<script>` tags in [index.html](index.html).

### Directory Layout

| Path | Global / Role | Description |
| --- | --- | --- |
| `index.html` | Entry point | App shell, two-mode switcher, 3D play dock, blueprint toolbars, modals, and script load order. |
| `styles.css` | Styling | Dark arcade-precision layout with responsive mobile portrait (`<= 820px`) stacked scrolling in Blueprint mode. |
| `js/components.js` | `window.PachinkoCore` | `BOARD` geometry constants, `THEMES`, `COMPONENT_CATALOG` (drives defaults & Inspector UI), nail-cluster/rail geometry expanders, playfield clamping, and clearance analysis. |
| `js/presets.js` | `window.PachinkoPresets` | 5 built-in machine definitions and `clonePreset()`. |
| `js/audio.js` | `window.PachinkoAudio` | Zero-asset procedural Web Audio API synthesizer (nail pings, windmill clicks, launches, bumpers, warps, score chimes, Fever fanfare). |
| `js/physics.js` | `window.PachinkoPhysics` | Custom 2.5D rigid-body engine (`8` sub-steps/frame, ~480 Hz at 60 FPS, max 90 active balls) + headless `runQuickBenchmark()`. |
| `js/editor2d.js` | `window.PachinkoEditor2D` | HTML5 Canvas 2D blueprint editor (mouse & touch drag/resize/rotate, scroll-safe empty-canvas swipes on mobile, mirror sync, clearance gauge, trajectory preview, heatmap). |
| `js/renderer3d.js` | `window.PachinkoRenderer3D` | Three.js r134 3D parlor cabinet, responsive portrait/landscape camera framing, `normal` / `heatmap` / `ballcam` view modes, PBR materials, instanced balls/nails, animated parts, spark FX, and dynamic canvas marquee/backboard textures. |
| `js/app.js` | `window.__pachinkoApp` | Main controller (`PachinkoStudioApp`) synchronizing two-mode state, long-press continuous fire, 3D view modes, DOM UI, undo/redo, JSON I/O, shortcuts, and the `requestAnimationFrame` loop. |
| `lib/` | `window.THREE` | Locally vendored Three.js r134 (`three.min.js`, `OrbitControls.js`, `RoomEnvironment.js`). |
| `pachinko-studio-offline.html` | Standalone bundle | Single-file HTML distribution inlining CSS, `lib/*`, and `js/*`. *(Note for agents: re-bundle after modifying source files.)* |

### Key Implementation Details for Agents

- **Coordinate System**: Board logic uses **millimeters** on a `480 × 540` canvas (`Y` increases downward). The active playfield spans `X ∈ [32, 468]` with symmetry axis `PLAY_CX = 250`, ball radius `5.5 mm` (`11 mm` diameter), and a 56 mm Out Hole at `Y = 530`. `renderer3d.js` converts via `to3D(bx, by, bz)` at `SCALE = 0.01` (flipping `Y` up) and tilts `cabinetRoot.rotation.x` by `-tiltDeg`.
- **3D View Modes & Camera**:
  - `renderer3d.setViewMode3D('normal' | 'heatmap' | 'ballcam')` controls the active 3D mode (there is no Glass pane/mode).
  - `_computeBaseCameraPos()` computes camera distance dynamically from `camera.aspect` so the full cabinet fits cleanly on portrait phones as well as landscape monitors.
  - `_updateBallCam(physics, dt)` locks onto an active ball (`chaseBallId`) until it scores or exits, transforms cabinet-local chase/look-ahead coordinates through `cabinetRoot.matrixWorld`, smoothly damps camera position/FOV/look-at, and smoothly acquires the next active ball.
- **State & Rendering Sync**:
  - The board schema is `{ id, name, era, description, theme, physics: { tiltDeg, gravityScale, restitutionScale, chaosJitter }, components: [...] }`.
  - Editing the board calls `physics.setBoard(board)` (which recompiles `staticPins`, `staticSegments`, and component lists while preserving `compState` by component `id`) and `renderer3d.rebuildBoard(board)`.
  - Per frame in 3D Play mode, `renderer3d.renderFrame(physics, dt)` reads `physics.balls`, `physics.compState`, `physics.fxQueue`, `physics.reelDigits`, and `physics.heatmap` to update `InstancedMesh` transforms (up to 100 balls, 600 nails), animated meshes (`dynamicMeshes` Map), sparks, and canvas textures.
- **Data-Driven Components**: Adding or modifying component properties in `PachinkoCore.COMPONENT_CATALOG` automatically updates the palette and Inspector UI, though physics handling (`js/physics.js`), 2D rendering/handles (`js/editor2d.js`), and 3D mesh construction/animation (`js/renderer3d.js`) each switch on `comp.type`.
- **Physics Conventions**: Includes ball-pin, ball-segment, and ball-ball elastic collisions, rotational inertia coupling on windmills, quadratic Bezier transit for warps, automatic micro-nudge anti-jamming (`stuckTime > 0.65 s`), and a 4-hit pity guarantee on Start Chucker Fever triggers.
- **Debugging / Testing**: The live app instance is exposed globally at `window.__pachinkoApp`, and `physics.runQuickBenchmark(numBalls, launchOpts)` can evaluate board metrics synchronously without visual rendering.

## Running Locally

Open `index.html` directly in a modern browser (or serve the directory with any static HTTP server, e.g. `python3 -m http.server`). For a self-contained single file, open `pachinko-studio-offline.html`.
