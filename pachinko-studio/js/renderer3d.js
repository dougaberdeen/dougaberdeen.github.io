/* Pachinko Studio — Three.js 3D Cabinet, PBR Materials, Animated Mechanics & FX Renderer */
(function (global) {
  'use strict';

  const { BOARD, THEMES, expandNailCluster, getRailPolyline } = global.PachinkoCore;

  const SCALE = 0.01; // 1 mm -> 0.01 Three.js units (4.8 x 5.4 units)
  const MAX_BALL_INSTANCES = 100;
  const MAX_NAIL_INSTANCES = 600;
  const MAX_SPARKS = 180;

  function to3D(bx, by, bz) {
    return new THREE.Vector3(
      (bx - BOARD.W * 0.5) * SCALE,
      (BOARD.H * 0.5 - by) * SCALE,
      (bz || 0) * SCALE
    );
  }

  class PachinkoRenderer3D {
    constructor(container) {
      this.container = container;
      this.viewMode3D = 'normal'; // 'normal' | 'heatmap' | 'ballcam'
      this.showHeatmap = false;
      this.showTrails = true;
      this.currentThemeId = null;

      this.dynamicMeshes = new Map();
      this.sparks = [];
      this.launchConfig = { mode: 'arch', power: 0.62, angleDeg: 0, turretX: BOARD.PLAY_CX };
      this._hasPreviewPts = false;

      // Ball Cam chasing state
      this.chaseBallId = null;
      this.ballCamActive = false;
      this._ballCamLook = new THREE.Vector3(0, 0.02, 0);
      this._chaseVelSmooth = new THREE.Vector2(0, 0);
      this._lastBallPos = new THREE.Vector3(0, 0.45, 0.08);
      this._lingerTimer = 0;
      this._userOrbited = false;

      this._initThree();
      this._initCabinet();
      this._initBallAndNailInstancing();
      this._initAimAndHeatmapOverlays();
      this._initSparkSystem();
      this.resize();
      this.resetCameraToFullBoard();
    }

    _initThree() {
      const w = Math.max(300, this.container.clientWidth || 640);
      const h = Math.max(300, this.container.clientHeight || 600);

      this.scene = new THREE.Scene();
      this.scene.background = new THREE.Color(0x090d16);

      this.camera = new THREE.PerspectiveCamera(38, w / h, 0.1, 60);
      this.camera.position.set(0, 0.15, 10.2);

      this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
      this.renderer.setSize(w, h);
      this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
      this.renderer.shadowMap.enabled = true;
      this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      this.renderer.toneMappingExposure = 0.94;
      this.renderer.outputEncoding = THREE.sRGBEncoding;

      this.container.innerHTML = '';
      this.container.appendChild(this.renderer.domElement);

      // Realistic reflections via PMREM + RoomEnvironment
      if (typeof THREE.RoomEnvironment === 'function') {
        const pmrem = new THREE.PMREMGenerator(this.renderer);
        const envTex = pmrem.fromScene(new THREE.RoomEnvironment(), 0.04).texture;
        this.scene.environment = envTex;
        pmrem.dispose();
      }

      // OrbitControls
      if (typeof THREE.OrbitControls === 'function') {
        this.controls = new THREE.OrbitControls(this.camera, this.renderer.domElement);
        this.controls.enableDamping = true;
        this.controls.dampingFactor = 0.07;
        this.controls.minDistance = 3.2;
        this.controls.maxDistance = 24;
        this.controls.maxPolarAngle = Math.PI * 0.72;
        this.controls.minPolarAngle = Math.PI * 0.18;
        this.controls.target.set(0, 0.02, 0);
        this.controls.addEventListener('start', () => {
          if (this.viewMode3D !== 'ballcam') {
            this._userOrbited = true;
          }
        });
      }

      // Parlor Studio Lighting
      const hemi = new THREE.HemisphereLight(0xfff4e0, 0x1a2640, 0.55);
      this.scene.add(hemi);

      const keyLight = new THREE.DirectionalLight(0xfff6e5, 1.35);
      keyLight.position.set(2.8, 5.2, 6.8);
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.set(1024, 1024);
      keyLight.shadow.camera.near = 1;
      keyLight.shadow.camera.far = 18;
      keyLight.shadow.camera.left = -4;
      keyLight.shadow.camera.right = 4;
      keyLight.shadow.camera.top = 4.5;
      keyLight.shadow.camera.bottom = -4.5;
      keyLight.shadow.bias = -0.0012;
      this.scene.add(keyLight);

      const fillLight = new THREE.DirectionalLight(0x7dd3fc, 0.5);
      fillLight.position.set(-4.2, 1.5, 4.0);
      this.scene.add(fillLight);

      this.feverLight = new THREE.PointLight(0xffb703, 0.0, 9);
      this.feverLight.position.set(0, 0.8, 1.6);
      this.scene.add(this.feverLight);

      // Root group for entire Pachinko cabinet (tilts slightly backward!)
      this.cabinetRoot = new THREE.Group();
      this.scene.add(this.cabinetRoot);

      // Shared PBR materials
      this.mats = {
        chrome: new THREE.MeshStandardMaterial({ color: 0xe8eef5, metalness: 0.96, roughness: 0.14, envMapIntensity: 1.0 }),
        ballSteel: new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 1.0, roughness: 0.05, envMapIntensity: 1.35 }),
        brass: new THREE.MeshStandardMaterial({ color: 0xe8b94c, metalness: 0.92, roughness: 0.22, envMapIntensity: 1.15 }),
        rubberRed: new THREE.MeshStandardMaterial({ color: 0xdc2626, metalness: 0.05, roughness: 0.65, envMapIntensity: 0.3 }),
        darkMetal: new THREE.MeshStandardMaterial({ color: 0x161f30, metalness: 0.65, roughness: 0.38, envMapIntensity: 0.45 }),
        cabinetWood: new THREE.MeshStandardMaterial({ color: 0x26150b, metalness: 0.22, roughness: 0.36, envMapIntensity: 0.14 }),
        cabinetTrim: new THREE.MeshStandardMaterial({ color: 0xc99a45, metalness: 0.85, roughness: 0.24, envMapIntensity: 0.95 }),
      };

      // Group for user-placed components
      this.boardPartsGroup = new THREE.Group();
      this.cabinetRoot.add(this.boardPartsGroup);
    }

    _makeBackboardTexture(theme) {
      const c = document.createElement('canvas');
      c.width = 768;
      c.height = 864;
      const ctx = c.getContext('2d');

      const grad = ctx.createLinearGradient(0, 0, 0, c.height);
      grad.addColorStop(0, theme.backBgTop);
      grad.addColorStop(1, theme.backBgBot);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, c.width, c.height);

      // Subtle radial parlor spotlight
      const rad = ctx.createRadialGradient(c.width * 0.52, c.height * 0.42, 30, c.width * 0.52, c.height * 0.42, 460);
      rad.addColorStop(0, 'rgba(255, 224, 150, 0.11)');
      rad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = rad;
      ctx.fillRect(0, 0, c.width, c.height);

      ctx.save();
      if (theme.pattern === 'seigaiha') {
        // Classic Japanese wave scales
        ctx.strokeStyle = 'rgba(230, 184, 92, 0.12)';
        ctx.lineWidth = 2;
        const r = 34;
        for (let row = 0; row < 28; row++) {
          for (let col = -1; col < 14; col++) {
            const x = col * r * 2 + (row % 2 === 0 ? 0 : r);
            const y = row * r * 0.95;
            for (let k = 1; k <= 3; k++) {
              ctx.beginPath();
              ctx.arc(x, y, (r * k) / 3, Math.PI, 0, false);
              ctx.stroke();
            }
          }
        }
      } else if (theme.pattern === 'sakura') {
        // Decorative golden parlor rings & stylized petals
        ctx.strokeStyle = 'rgba(242, 199, 119, 0.13)';
        ctx.lineWidth = 2;
        for (let r = 80; r <= 340; r += 65) {
          ctx.beginPath(); ctx.arc(c.width * 0.52, c.height * 0.44, r, 0, Math.PI * 2); ctx.stroke();
        }
        ctx.fillStyle = 'rgba(232, 93, 117, 0.14)';
        for (let i = 0; i < 36; i++) {
          const px = ((i * 197) % 700) + 34;
          const py = ((i * 313) % 780) + 40;
          ctx.save();
          ctx.translate(px, py);
          ctx.rotate(i * 0.7);
          ctx.beginPath();
          ctx.ellipse(0, 0, 14, 7, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      } else if (theme.pattern === 'circuit') {
        // Neon cyber rings & radial speed lines
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.13)';
        ctx.lineWidth = 2;
        for (let r = 70; r <= 360; r += 58) {
          ctx.beginPath(); ctx.arc(c.width * 0.52, c.height * 0.45, r, 0, Math.PI * 2); ctx.stroke();
        }
        ctx.strokeStyle = 'rgba(244, 63, 94, 0.1)';
        for (let a = 0; a < Math.PI * 2; a += Math.PI / 12) {
          ctx.beginPath();
          ctx.moveTo(c.width * 0.52 + Math.cos(a) * 60, c.height * 0.45 + Math.sin(a) * 60);
          ctx.lineTo(c.width * 0.52 + Math.cos(a) * 390, c.height * 0.45 + Math.sin(a) * 390);
          ctx.stroke();
        }
      } else {
        // 1948 Masamura Sunburst & Gauge Medallion
        ctx.strokeStyle = 'rgba(245, 158, 11, 0.12)';
        ctx.lineWidth = 2;
        for (let a = 0; a < Math.PI * 2; a += Math.PI / 16) {
          ctx.beginPath();
          ctx.moveTo(c.width * 0.52, c.height * 0.44);
          ctx.lineTo(c.width * 0.52 + Math.cos(a) * 440, c.height * 0.44 + Math.sin(a) * 440);
          ctx.stroke();
        }
        ctx.strokeStyle = 'rgba(203, 213, 225, 0.18)';
        ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(c.width * 0.52, c.height * 0.44, 140, 0, Math.PI * 2); ctx.stroke();
        ctx.beginPath(); ctx.arc(c.width * 0.52, c.height * 0.44, 240, 0, Math.PI * 2); ctx.stroke();
      }

      // Subtle center medallion ring
      ctx.strokeStyle = theme.accentGold;
      ctx.globalAlpha = 0.28;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(c.width * (BOARD.PLAY_CX / BOARD.W), c.height * 0.56, 74, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      const tex = new THREE.CanvasTexture(c);
      tex.encoding = THREE.sRGBEncoding;
      return tex;
    }

    _initCabinet() {
      const bw = BOARD.W * SCALE;
      const bh = BOARD.H * SCALE;

      // Playfield Backboard
      this.backboardMat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.62,
        metalness: 0.08,
        envMapIntensity: 0.22,
      });
      const backboard = new THREE.Mesh(new THREE.BoxGeometry(bw + 0.16, bh + 0.16, 0.18), this.backboardMat);
      backboard.position.set(0, 0, -0.09);
      backboard.receiveShadow = true;
      this.cabinetRoot.add(backboard);

      // Sculpted Outer Cabinet Housing (Left, Right, Top Header, Bottom Tray Console)
      const frameDepth = 0.72;
      const sideGeo = new THREE.BoxGeometry(0.36, bh + 1.38, frameDepth);
      const leftFrame = new THREE.Mesh(sideGeo, this.mats.cabinetWood);
      leftFrame.position.set(-bw * 0.5 - 0.18, -0.08, 0.08);
      leftFrame.castShadow = true; leftFrame.receiveShadow = true;
      this.cabinetRoot.add(leftFrame);

      const rightFrame = new THREE.Mesh(sideGeo, this.mats.cabinetWood);
      rightFrame.position.set(bw * 0.5 + 0.18, -0.08, 0.08);
      rightFrame.castShadow = true; rightFrame.receiveShadow = true;
      this.cabinetRoot.add(rightFrame);

      // Top Header Crown with 3-Reel Digital Fever Marquee!
      const topHeader = new THREE.Mesh(new THREE.BoxGeometry(bw + 0.72, 0.76, frameDepth), this.mats.cabinetWood);
      topHeader.position.set(0, bh * 0.5 + 0.34, 0.08);
      topHeader.castShadow = true;
      this.cabinetRoot.add(topHeader);

      // Metallic Gold Bezel around Top Marquee
      const marqueeBezel = new THREE.Mesh(new THREE.BoxGeometry(2.45, 0.54, 0.12), this.mats.cabinetTrim);
      marqueeBezel.position.set(0, bh * 0.5 + 0.34, 0.42);
      this.cabinetRoot.add(marqueeBezel);

      // Dynamic CanvasTexture for 3-Reel Digital Fever Display
      this.marqueeCanvas = document.createElement('canvas');
      this.marqueeCanvas.width = 512;
      this.marqueeCanvas.height = 112;
      this.marqueeCtx = this.marqueeCanvas.getContext('2d');
      this.marqueeTex = new THREE.CanvasTexture(this.marqueeCanvas);
      this.marqueeTex.encoding = THREE.sRGBEncoding;
      const marqueeScreen = new THREE.Mesh(
        new THREE.PlaneGeometry(2.3, 0.44),
        new THREE.MeshBasicMaterial({ map: this.marqueeTex })
      );
      marqueeScreen.position.set(0, bh * 0.5 + 0.34, 0.49);
      this.cabinetRoot.add(marqueeScreen);
      this._drawMarquee([7, 7, 7], 0, 0);

      // Bottom Console & Chrome Ball Tray (Uwa-zara)
      const botConsole = new THREE.Mesh(new THREE.BoxGeometry(bw + 0.72, 0.86, frameDepth + 0.42), this.mats.cabinetWood);
      botConsole.position.set(0, -bh * 0.5 - 0.38, 0.28);
      botConsole.castShadow = true; botConsole.receiveShadow = true;
      this.cabinetRoot.add(botConsole);

      // Chrome Ball Tray Trough
      const trayBack = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.22, 0.36), this.mats.chrome);
      trayBack.position.set(-0.65, -bh * 0.5 - 0.28, 0.68);
      this.cabinetRoot.add(trayBack);
      const trayLip = new THREE.Mesh(new THREE.BoxGeometry(2.64, 0.12, 0.06), this.mats.cabinetTrim);
      trayLip.position.set(-0.65, -bh * 0.5 - 0.22, 0.86);
      this.cabinetRoot.add(trayLip);

      // Decorative reserve steel balls resting in the tray!
      const trayBallGeo = new THREE.SphereGeometry(BOARD.BALL_RADIUS * SCALE, 14, 12);
      for (let i = 0; i < 14; i++) {
        const tb = new THREE.Mesh(trayBallGeo, this.mats.ballSteel);
        tb.position.set(-1.75 + i * 0.155, -bh * 0.5 - 0.13, 0.72 + (i % 2) * 0.06);
        this.cabinetRoot.add(tb);
      }

      // 3D Rotary Shooter Knob (Handoru) on lower-right console!
      this.handleGroup = new THREE.Group();
      this.handleGroup.position.set(1.62, -bh * 0.5 - 0.32, 0.82);
      const handleBase = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.36, 0.18, 28), this.mats.chrome);
      handleBase.rotation.x = Math.PI * 0.5;
      this.handleGroup.add(handleBase);
      const handleRing = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.045, 12, 28), this.mats.cabinetTrim);
      handleRing.position.z = 0.09;
      this.handleGroup.add(handleRing);
      const handleGrip = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.09, 0.14), this.mats.darkMetal);
      handleGrip.position.z = 0.12;
      this.handleGroup.add(handleGrip);
      const gripIndicator = new THREE.Mesh(new THREE.SphereGeometry(0.04, 12, 12), this.mats.rubberRed);
      gripIndicator.position.set(0.18, 0, 0.18);
      this.handleGroup.add(gripIndicator);
      this.cabinetRoot.add(this.handleGroup);

      // Outer Curved Arch & Perimeter Chrome Rails (matching exact physics geometry!)
      // Note: -Math.PI -> 0 sweeps across the TOP arch (sin <= 0 -> y <= ARCH_CY)
      const railDepth = 0.18;
      this._addArcWall(BOARD.ARCH_CX, BOARD.ARCH_CY, BOARD.ARCH_OUTER_R, -Math.PI, 0, 0.055, railDepth, this.mats.chrome);
      // Right vertical perimeter wall
      this._addWallSegment(BOARD.PLAY_RIGHT, BOARD.ARCH_CY, BOARD.PLAY_RIGHT, BOARD.SLOPE_START_Y, 0.055, railDepth, this.mats.chrome);
      // Left outer shooter track wall
      const leftOuterX = BOARD.ARCH_CX - BOARD.ARCH_OUTER_R;
      this._addWallSegment(leftOuterX, BOARD.ARCH_CY, leftOuterX, BOARD.LAUNCH_Y + 14, 0.055, railDepth, this.mats.chrome);
      // Inner shooter divider wall + curved top-left track (-Math.PI -> exitRad)
      this._addWallSegment(BOARD.PLAY_LEFT, BOARD.ARCH_CY, BOARD.PLAY_LEFT, BOARD.SLOPE_START_Y, 0.045, railDepth, this.mats.brass);
      const exitRad = (BOARD.SHOOTER_EXIT_DEG * Math.PI) / 180;
      this._addArcWall(BOARD.ARCH_CX, BOARD.ARCH_CY, BOARD.ARCH_INNER_R, -Math.PI, exitRad, 0.045, railDepth, this.mats.brass);

      // Right Bounce Rubber Cushion (Red)
      this._addArcWall(BOARD.ARCH_CX, BOARD.ARCH_CY, BOARD.ARCH_OUTER_R - 2, -0.58, -0.02, 0.065, railDepth * 0.9, this.mats.rubberRed);

      // Bottom Drainage Funnel Slopes
      this._addWallSegment(BOARD.PLAY_LEFT, BOARD.SLOPE_START_Y, BOARD.PLAY_CX - BOARD.OUT_HOLE_HALF_W, BOARD.OUT_HOLE_Y, 0.055, railDepth, this.mats.chrome);
      this._addWallSegment(BOARD.PLAY_RIGHT, BOARD.SLOPE_START_Y, BOARD.PLAY_CX + BOARD.OUT_HOLE_HALF_W, BOARD.OUT_HOLE_Y, 0.055, railDepth, this.mats.chrome);

      // Out Hole dark recess
      const outHole = new THREE.Mesh(
        new THREE.BoxGeometry(BOARD.OUT_HOLE_HALF_W * 2 * SCALE, 0.16, 0.22),
        new THREE.MeshBasicMaterial({ color: 0x05070d })
      );
      outHole.position.copy(to3D(BOARD.PLAY_CX, BOARD.OUT_HOLE_Y + 2, 2));
      this.cabinetRoot.add(outHole);

      // Subtle decorative cabinet LED border trim
      const trimLeft = new THREE.Mesh(new THREE.BoxGeometry(0.04, bh + 0.1, 0.05), this.mats.cabinetTrim);
      trimLeft.position.set(-bw * 0.5 - 0.02, 0, 0.42);
      this.cabinetRoot.add(trimLeft);
      const trimRight = trimLeft.clone();
      trimRight.position.x = bw * 0.5 + 0.02;
      this.cabinetRoot.add(trimRight);
    }

    _addWallSegment(ax, ay, bx, by, thick, depth, mat) {
      const p1 = to3D(ax, ay, 0);
      const p2 = to3D(bx, by, 0);
      const len = p1.distanceTo(p2);
      if (len < 0.001) return null;
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(len, thick, depth), mat);
      mesh.position.set((p1.x + p2.x) * 0.5, (p1.y + p2.y) * 0.5, depth * 0.5);
      mesh.rotation.z = Math.atan2(p2.y - p1.y, p2.x - p1.x);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.cabinetRoot.add(mesh);
      return mesh;
    }

    _addArcWall(cx, cy, r, startRad, endRad, thick, depth, mat) {
      const segs = 36;
      const pts = [];
      for (let i = 0; i <= segs; i++) {
        const a = startRad + (endRad - startRad) * (i / segs);
        // Note: in board coords Y is down, so sin(a) matches board Y!
        pts.push(to3D(cx + Math.cos(a) * r, cy + Math.sin(a) * r, (depth * 0.5) / SCALE));
      }
      const curve = new THREE.CatmullRomCurve3(pts);
      const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, segs, thick * 0.55, 8, false), mat);
      tube.castShadow = true;
      this.cabinetRoot.add(tube);
      return tube;
    }

    _initBallAndNailInstancing() {
      // Steel Ball Bearings (InstancedMesh)
      const ballGeo = new THREE.SphereGeometry(BOARD.BALL_RADIUS * SCALE, 20, 16);
      this.ballInst = new THREE.InstancedMesh(ballGeo, this.mats.ballSteel, MAX_BALL_INSTANCES);
      this.ballInst.castShadow = true;
      this.ballInst.count = 0;
      this.cabinetRoot.add(this.ballInst);

      // Brass Nail Shafts + Domed Heads (InstancedMesh)
      const shaftGeo = new THREE.CylinderGeometry(0.011, 0.012, 0.16, 8);
      shaftGeo.rotateX(Math.PI * 0.5);
      this.nailShaftInst = new THREE.InstancedMesh(shaftGeo, this.mats.brass, MAX_NAIL_INSTANCES);
      this.nailShaftInst.castShadow = true;
      this.nailShaftInst.count = 0;
      this.cabinetRoot.add(this.nailShaftInst);

      const headGeo = new THREE.SphereGeometry(1.0, 12, 10);
      this.nailHeadInst = new THREE.InstancedMesh(headGeo, this.mats.brass, MAX_NAIL_INSTANCES);
      this.nailHeadInst.castShadow = true;
      this.nailHeadInst.count = 0;
      this.cabinetRoot.add(this.nailHeadInst);

      this._dummy = new THREE.Object3D();
    }

    _initAimAndHeatmapOverlays() {
      // Aimed Turret Launcher 3D Assembly (shown only in 'turret' mode)
      this.turretGroup = new THREE.Group();
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 0.16, 18), this.mats.brass);
      base.rotation.x = Math.PI * 0.5;
      this.turretGroup.add(base);
      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.07, 0.34, 16), this.mats.chrome);
      barrel.position.set(0, -0.16, 0.02);
      this.turretGroup.add(barrel);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.068, 0.016, 8, 16), this.mats.rubberRed);
      ring.rotation.x = Math.PI * 0.5;
      ring.position.set(0, -0.32, 0.02);
      this.turretGroup.add(ring);
      this.turretGroup.visible = false;
      this.cabinetRoot.add(this.turretGroup);

      // Glowing Dotted Ballistic Trajectory Preview Line
      const previewGeo = new THREE.BufferGeometry();
      previewGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(120 * 3), 3));
      const previewMat = new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.72 });
      this.previewLine = new THREE.Line(previewGeo, previewMat);
      this.previewLine.frustumCulled = false;
      this.cabinetRoot.add(this.previewLine);

      // Live Heatmap 3D Overlay Plane
      this.heatCanvas = document.createElement('canvas');
      this.heatCanvas.width = 96;
      this.heatCanvas.height = 108;
      this.heatCtx = this.heatCanvas.getContext('2d');
      this.heatTex = new THREE.CanvasTexture(this.heatCanvas);
      this.heatMesh = new THREE.Mesh(
        new THREE.PlaneGeometry(BOARD.W * SCALE, BOARD.H * SCALE),
        new THREE.MeshBasicMaterial({ map: this.heatTex, transparent: true, opacity: 0.72, depthWrite: false })
      );
      this.heatMesh.position.set(0, 0, 0.015);
      this.heatMesh.visible = false;
      this.cabinetRoot.add(this.heatMesh);
    }

    _initSparkSystem() {
      const geo = new THREE.BufferGeometry();
      this.sparkPos = new Float32Array(MAX_SPARKS * 3);
      this.sparkCol = new Float32Array(MAX_SPARKS * 3);
      geo.setAttribute('position', new THREE.BufferAttribute(this.sparkPos, 3));
      geo.setAttribute('color', new THREE.BufferAttribute(this.sparkCol, 3));
      const mat = new THREE.PointsMaterial({
        size: 0.11,
        vertexColors: true,
        transparent: true,
        opacity: 0.92,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      this.sparkPoints = new THREE.Points(geo, mat);
      this.sparkPoints.frustumCulled = false;
      this.cabinetRoot.add(this.sparkPoints);
    }

    _spawnSparks(bx, by, hexColor, count) {
      const col = new THREE.Color(hexColor || '#fbbf24');
      const p = to3D(bx, by, 14);
      for (let i = 0; i < count; i++) {
        if (this.sparks.length >= MAX_SPARKS) this.sparks.shift();
        const a = Math.random() * Math.PI * 2;
        const spd = 0.6 + Math.random() * 1.9;
        this.sparks.push({
          x: p.x, y: p.y, z: p.z,
          vx: Math.cos(a) * spd,
          vy: Math.sin(a) * spd + 0.5,
          vz: 0.4 + Math.random() * 0.9,
          life: 0.35 + Math.random() * 0.3,
          maxLife: 0.65,
          r: col.r, g: col.g, b: col.b,
        });
      }
    }

    setTheme(themeId) {
      const theme = THEMES[themeId] || THEMES.shogun_walnut;
      if (this.currentThemeId === theme.id) return;
      this.currentThemeId = theme.id;

      this.mats.cabinetWood.color.setHex(theme.cabinetColor);
      this.mats.cabinetTrim.color.setHex(theme.cabinetTrim);

      if (this.backboardMat.map) this.backboardMat.map.dispose();
      this.backboardMat.map = this._makeBackboardTexture(theme);
      this.backboardMat.needsUpdate = true;
    }

    setLaunchConfig(cfg, previewPts) {
      this.launchConfig = Object.assign(this.launchConfig, cfg || {});
      // Rotate 3D shooter handle
      if (this.handleGroup) {
        this.handleGroup.rotation.z = -((this.launchConfig.power - 0.15) / 0.85) * 1.35 + 0.4;
      }

      // Position 3D Aimed Turret if in turret mode
      if (this.turretGroup) {
        this.turretGroup.visible = this.launchConfig.mode === 'turret';
        if (this.turretGroup.visible) {
          const tx = Math.max(105, Math.min(395, this.launchConfig.turretX || BOARD.PLAY_CX));
          const dx = tx - BOARD.ARCH_CX;
          const maxR = BOARD.ARCH_OUTER_R - 14;
          const archY = BOARD.ARCH_CY - Math.sqrt(Math.max(100, maxR * maxR - dx * dx));
          this.turretGroup.position.copy(to3D(tx, Math.max(24, archY + 8), 8));
          // 0 deg = straight down; +angleDeg = right (+X), so rotate around Z by +angleDeg!
          this.turretGroup.rotation.z = ((this.launchConfig.angleDeg || 0) * Math.PI) / 180;
        }
      }

      // Update Trajectory Preview Line
      if (previewPts && previewPts.length > 1) {
        const pos = this.previewLine.geometry.attributes.position;
        const n = Math.min(120, previewPts.length);
        for (let i = 0; i < n; i++) {
          const v = to3D(previewPts[i].x, previewPts[i].y, 6);
          pos.setXYZ(i, v.x, v.y, v.z);
        }
        this.previewLine.geometry.setDrawRange(0, n);
        pos.needsUpdate = true;
        this._hasPreviewPts = true;
        this.previewLine.visible = !(this.viewMode3D === 'ballcam' && this.ballCamActive);
      } else {
        this._hasPreviewPts = false;
        this.previewLine.visible = false;
      }
    }

    /**
     * Rebuilds all 3D playfield components whenever the board design changes.
     */
    rebuildBoard(board) {
      this.setTheme(board.theme || 'shogun_walnut');

      // Apply authentic physical cabinet tilt!
      const tilt = Math.max(0, Math.min(35, (board.physics && board.physics.tiltDeg) || 4));
      this.cabinetRoot.rotation.x = -(tilt * Math.PI) / 180;

      // Clear previous dynamic board meshes
      while (this.boardPartsGroup.children.length > 0) {
        const child = this.boardPartsGroup.children[0];
        this.boardPartsGroup.remove(child);
      }
      this.dynamicMeshes.clear();

      // Collect all nails into InstancedMesh for ultra-fast rendering
      const nails = [];
      const comps = board.components || [];

      for (const c of comps) {
        if (c.type === 'nail') {
          nails.push({ x: c.x, y: c.y, r: c.radius || 2.3 });
        } else if (c.type === 'nail_cluster') {
          const pts = expandNailCluster(c);
          for (const p of pts) nails.push(p);
        } else if (c.type === 'rail') {
          this._buildRailMesh(c);
        } else if (c.type === 'windmill') {
          this._buildWindmillMesh(c);
        } else if (c.type === 'bumper') {
          this._buildBumperMesh(c);
        } else if (c.type === 'tulip') {
          this._buildTulipMesh(c);
        } else if (c.type === 'chucker') {
          this._buildChuckerMesh(c);
        } else if (c.type === 'attacker') {
          this._buildAttackerMesh(c);
        } else if (c.type === 'wings') {
          this._buildWingsMesh(c);
        } else if (c.type === 'pocket') {
          this._buildPocketMesh(c);
        } else if (c.type === 'warp') {
          this._buildWarpMesh(c);
        }
      }

      // Populate instanced brass nails
      const count = Math.min(MAX_NAIL_INSTANCES, nails.length);
      this.nailShaftInst.count = count;
      this.nailHeadInst.count = count;
      for (let i = 0; i < count; i++) {
        const n = nails[i];
        const p = to3D(n.x, n.y, 7.5);
        this._dummy.position.set(p.x, p.y, 0.08);
        this._dummy.scale.set(1, 1, 1);
        this._dummy.rotation.set(0, 0, 0);
        this._dummy.updateMatrix();
        this.nailShaftInst.setMatrixAt(i, this._dummy.matrix);

        const hr = Math.max(0.018, n.r * SCALE);
        this._dummy.position.set(p.x, p.y, 0.165);
        this._dummy.scale.set(hr, hr, hr * 0.72);
        this._dummy.updateMatrix();
        this.nailHeadInst.setMatrixAt(i, this._dummy.matrix);
      }
      this.nailShaftInst.instanceMatrix.needsUpdate = true;
      this.nailHeadInst.instanceMatrix.needsUpdate = true;
    }

    _buildRailMesh(c) {
      const pts = getRailPolyline(c, 12);
      const vecs = pts.map((p) => to3D(p.x, p.y, 9));
      const curve = new THREE.CatmullRomCurve3(vecs);
      const r = Math.max(0.022, (c.thickness || 5) * 0.5 * SCALE);
      const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 16, r, 10, false), this.mats.chrome);
      tube.castShadow = true;
      this.boardPartsGroup.add(tube);

      // End brass caps
      const capGeo = new THREE.CylinderGeometry(r * 1.15, r * 1.15, 0.17, 10);
      capGeo.rotateX(Math.PI * 0.5);
      [vecs[0], vecs[vecs.length - 1]].forEach((ep) => {
        const cap = new THREE.Mesh(capGeo, this.mats.brass);
        cap.position.set(ep.x, ep.y, 0.09);
        this.boardPartsGroup.add(cap);
      });
    }

    _buildWindmillMesh(c) {
      const group = new THREE.Group();
      group.position.copy(to3D(c.x, c.y, 10));

      const r = (c.radius || 19) * SCALE;
      const blades = Math.max(3, Math.round(c.blades || 4));
      const mat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(c.color || '#38bdf8'),
        metalness: 0.2,
        roughness: 0.18,
        transparent: true,
        opacity: 0.85,
        emissive: new THREE.Color(c.color || '#38bdf8'),
        emissiveIntensity: 0.18,
      });

      const spinGroup = new THREE.Group();
      const bladeGeo = new THREE.BoxGeometry(r, 0.036, 0.14);
      for (let i = 0; i < blades; i++) {
        const a = (i * Math.PI * 2) / blades;
        const blade = new THREE.Mesh(bladeGeo, mat);
        blade.position.set(Math.cos(a) * r * 0.5, -Math.sin(a) * r * 0.5, 0);
        blade.rotation.z = -a;
        blade.castShadow = true;
        spinGroup.add(blade);
      }
      group.add(spinGroup);

      // Central brass hub screw
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.052, 0.19, 16), this.mats.brass);
      hub.rotation.x = Math.PI * 0.5;
      group.add(hub);

      this.boardPartsGroup.add(group);
      this.dynamicMeshes.set(c.id, { type: 'windmill', spinGroup });
    }

    _buildBumperMesh(c) {
      const group = new THREE.Group();
      group.position.copy(to3D(c.x, c.y, 9));
      const r = (c.radius || 14) * SCALE;
      const col = new THREE.Color(c.color || '#f97316');

      const ringMat = new THREE.MeshStandardMaterial({
        color: col,
        roughness: 0.45,
        metalness: 0.15,
        emissive: col,
        emissiveIntensity: 0.2,
      });
      const body = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 1.04, 0.16, 24), ringMat);
      body.rotation.x = Math.PI * 0.5;
      body.castShadow = true;
      group.add(body);

      const cap = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.62, r * 0.68, 0.19, 20), this.mats.brass);
      cap.rotation.x = Math.PI * 0.5;
      group.add(cap);

      const jewel = new THREE.Mesh(
        new THREE.SphereGeometry(r * 0.36, 16, 12),
        new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: col, emissiveIntensity: 0.8, roughness: 0.1 })
      );
      jewel.position.z = 0.08;
      group.add(jewel);

      this.boardPartsGroup.add(group);
      this.dynamicMeshes.set(c.id, { type: 'bumper', group, ringMat });
    }

    _buildTulipMesh(c) {
      const sc = c.scale || 1;
      const group = new THREE.Group();
      group.position.copy(to3D(c.x, c.y, 9));

      const col = new THREE.Color(c.color || '#f43f5e');
      const petalMat = new THREE.MeshStandardMaterial({
        color: col,
        metalness: 0.35,
        roughness: 0.25,
        emissive: col,
        emissiveIntensity: 0.18,
      });

      // Lower brass cup base
      const pivotDx = 9.5 * sc * SCALE;
      const pivotDy = -7 * sc * SCALE; // in 3D, +Y is up so +7mm down = -0.07
      const base = new THREE.Mesh(new THREE.BoxGeometry(pivotDx * 2.2, 0.09 * sc, 0.17), this.mats.brass);
      base.position.set(0, pivotDy - 0.03 * sc, 0);
      group.add(base);

      // Glowing inner catch jewel
      const coreMat = new THREE.MeshStandardMaterial({ color: 0xfef08a, emissive: col, emissiveIntensity: 0.4 });
      const core = new THREE.Mesh(new THREE.CylinderGeometry(0.065 * sc, 0.065 * sc, 0.08, 16), coreMat);
      core.rotation.x = Math.PI * 0.5;
      core.position.set(0, pivotDy + 0.04 * sc, -0.02);
      group.add(core);

      // Hinged Left & Right Petals
      const petalLen = 19 * sc * SCALE;
      const petalGeo = new THREE.BoxGeometry(0.044 * sc, petalLen, 0.15);
      petalGeo.translate(0, petalLen * 0.5, 0);

      const leftPivot = new THREE.Group();
      leftPivot.position.set(-pivotDx, pivotDy, 0);
      const leftMesh = new THREE.Mesh(petalGeo, petalMat);
      leftMesh.castShadow = true;
      leftPivot.add(leftMesh);
      group.add(leftPivot);

      const rightPivot = new THREE.Group();
      rightPivot.position.set(pivotDx, pivotDy, 0);
      const rightMesh = new THREE.Mesh(petalGeo, petalMat);
      rightMesh.castShadow = true;
      rightPivot.add(rightMesh);
      group.add(rightPivot);

      this.boardPartsGroup.add(group);
      this.dynamicMeshes.set(c.id, { type: 'tulip', leftPivot, rightPivot, petalMat, coreMat });
    }

    _buildChuckerMesh(c) {
      const hw = (c.width || 24) * 0.5 * SCALE;
      const group = new THREE.Group();
      group.position.copy(to3D(c.x, c.y, 9));

      const goldMat = new THREE.MeshStandardMaterial({
        color: 0xf59e0b,
        metalness: 0.85,
        roughness: 0.2,
        emissive: 0xd97706,
        emissiveIntensity: 0.25,
      });

      const leftLip = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.16, 0.17), goldMat);
      leftLip.position.set(-hw, 0, 0);
      group.add(leftLip);

      const rightLip = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.16, 0.17), goldMat);
      rightLip.position.set(hw, 0, 0);
      group.add(rightLip);

      const bottom = new THREE.Mesh(new THREE.BoxGeometry(hw * 2 + 0.04, 0.05, 0.17), goldMat);
      bottom.position.set(0, -0.08, 0);
      group.add(bottom);

      const backing = new THREE.Mesh(
        new THREE.BoxGeometry(hw * 1.85, 0.13, 0.06),
        new THREE.MeshStandardMaterial({ color: 0x111827, emissive: 0xf59e0b, emissiveIntensity: 0.35 })
      );
      backing.position.set(0, -0.01, -0.04);
      group.add(backing);

      this.boardPartsGroup.add(group);
      this.dynamicMeshes.set(c.id, { type: 'chucker', goldMat });
    }

    _buildAttackerMesh(c) {
      const hw = (c.width || 68) * 0.5 * SCALE;
      const group = new THREE.Group();
      group.position.copy(to3D(c.x, c.y, 8));

      // Back recess chute
      const chuteMat = new THREE.MeshStandardMaterial({
        color: 0x7f1d1d,
        emissive: 0xef4444,
        emissiveIntensity: 0.35,
      });
      const chute = new THREE.Mesh(new THREE.BoxGeometry(hw * 2, 0.15, 0.08), chuteMat);
      chute.position.z = -0.04;
      group.add(chute);

      // Side brass frames
      const sideGeo = new THREE.BoxGeometry(0.045, 0.18, 0.17);
      const lSide = new THREE.Mesh(sideGeo, this.mats.brass);
      lSide.position.set(-hw, 0, 0.02);
      group.add(lSide);
      const rSide = lSide.clone();
      rSide.position.x = hw;
      group.add(rSide);

      // Hinged front door panel (flips down forward when Fever opens it!)
      const doorMat = new THREE.MeshStandardMaterial({
        color: 0xdc2626,
        metalness: 0.5,
        roughness: 0.25,
        emissive: 0x991b1b,
        emissiveIntensity: 0.2,
      });
      const doorPivot = new THREE.Group();
      doorPivot.position.set(0, -0.07, 0.04);
      const doorMesh = new THREE.Mesh(new THREE.BoxGeometry(hw * 1.94, 0.15, 0.04), doorMat);
      doorMesh.position.set(0, 0.075, 0.02);
      doorPivot.add(doorMesh);
      group.add(doorPivot);

      this.boardPartsGroup.add(group);
      this.dynamicMeshes.set(c.id, { type: 'attacker', doorPivot, chuteMat, doorMat });
    }

    _buildWingsMesh(c) {
      const w = (c.width || 78) * SCALE;
      const hw = w * 0.5;
      const pocketHW = 12 * SCALE;
      const wingLen = Math.max(0.18, hw - pocketHW);
      const group = new THREE.Group();
      group.position.copy(to3D(c.x, c.y, 9));

      const wingMat = new THREE.MeshStandardMaterial({
        color: 0x10b981,
        metalness: 0.55,
        roughness: 0.22,
        emissive: 0x059669,
        emissiveIntensity: 0.25,
      });

      // Central V-zone pocket walls
      const lWall = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.17, 0.17), this.mats.brass);
      lWall.position.set(-pocketHW, -0.04, 0);
      group.add(lWall);
      const rWall = lWall.clone();
      rWall.position.x = pocketHW;
      group.add(rWall);
      const bot = new THREE.Mesh(new THREE.BoxGeometry(pocketHW * 2 + 0.04, 0.04, 0.17), this.mats.brass);
      bot.position.set(0, -0.12, 0);
      group.add(bot);

      // Left & Right articulated wings
      const leftPivot = new THREE.Group();
      leftPivot.position.set(-pocketHW, 0.02, 0);
      const lGeo = new THREE.BoxGeometry(wingLen, 0.048, 0.15);
      lGeo.translate(-wingLen * 0.5, 0, 0);
      const lWing = new THREE.Mesh(lGeo, wingMat);
      lWing.castShadow = true;
      leftPivot.add(lWing);
      group.add(leftPivot);

      const rightPivot = new THREE.Group();
      rightPivot.position.set(pocketHW, 0.02, 0);
      const rGeo = new THREE.BoxGeometry(wingLen, 0.048, 0.15);
      rGeo.translate(wingLen * 0.5, 0, 0);
      const rWing = new THREE.Mesh(rGeo, wingMat);
      rWing.castShadow = true;
      rightPivot.add(rWing);
      group.add(rightPivot);

      this.boardPartsGroup.add(group);
      this.dynamicMeshes.set(c.id, { type: 'wings', leftPivot, rightPivot, wingMat });
    }

    _buildPocketMesh(c) {
      const hw = (c.width || 24) * 0.5 * SCALE;
      const group = new THREE.Group();
      group.position.copy(to3D(c.x, c.y, 9));
      const col = new THREE.Color(c.color || '#22c55e');

      const mat = new THREE.MeshStandardMaterial({
        color: col,
        metalness: 0.45,
        roughness: 0.28,
        emissive: col,
        emissiveIntensity: 0.2,
      });

      const lWall = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.15, 0.16), this.mats.brass);
      lWall.position.set(-hw, 0, 0);
      group.add(lWall);
      const rWall = lWall.clone();
      rWall.position.x = hw;
      group.add(rWall);
      const bot = new THREE.Mesh(new THREE.BoxGeometry(hw * 2 + 0.04, 0.045, 0.16), mat);
      bot.position.set(0, -0.075, 0);
      group.add(bot);
      const back = new THREE.Mesh(new THREE.BoxGeometry(hw * 1.8, 0.12, 0.05), mat);
      back.position.set(0, -0.01, -0.05);
      group.add(back);

      this.boardPartsGroup.add(group);
      this.dynamicMeshes.set(c.id, { type: 'pocket', mat });
    }

    _buildWarpMesh(c) {
      const col = new THREE.Color(c.color || '#a78bfa');
      const r = (c.radius || 13) * SCALE;

      const mat = new THREE.MeshStandardMaterial({
        color: col,
        emissive: col,
        emissiveIntensity: 0.45,
        roughness: 0.2,
        metalness: 0.3,
      });

      // Entrance vortex ring
      const entry = new THREE.Mesh(new THREE.TorusGeometry(r, 0.028, 12, 24), mat);
      entry.position.copy(to3D(c.x, c.y, 7));
      this.boardPartsGroup.add(entry);

      // Exit spout ring
      const exit = new THREE.Mesh(new THREE.TorusGeometry(r * 0.8, 0.025, 12, 24), this.mats.chrome);
      exit.position.copy(to3D(c.exitX, c.exitY, 7));
      this.boardPartsGroup.add(exit);

      // Translucent curved warp tube arching subtly behind the glass
      const p1 = to3D(c.x, c.y, 6);
      const p3 = to3D(c.exitX, c.exitY, 6);
      const mx = (c.x + c.exitX) * 0.5;
      const my = Math.min(c.y, c.exitY) - 34;
      const p2 = to3D(mx, my, 15);
      const curve = new THREE.QuadraticBezierCurve3(p1, p2, p3);
      const tube = new THREE.Mesh(
        new THREE.TubeGeometry(curve, 20, 0.068, 10, false),
        new THREE.MeshStandardMaterial({
          color: col,
          transparent: true,
          opacity: 0.32,
          roughness: 0.15,
          emissive: col,
          emissiveIntensity: 0.25,
          depthWrite: false,
        })
      );
      this.boardPartsGroup.add(tube);
      this.dynamicMeshes.set(c.id, { type: 'warp', mat });
    }

    _drawMarquee(digits, feverTimer, ballsWon) {
      const ctx = this.marqueeCtx;
      const w = this.marqueeCanvas.width, h = this.marqueeCanvas.height;
      const isFever = feverTimer > 0;

      ctx.fillStyle = isFever ? '#2b0912' : '#090f1d';
      ctx.fillRect(0, 0, w, h);

      // Gold scanline accent
      ctx.strokeStyle = isFever ? '#fbbf24' : '#38bdf8';
      ctx.lineWidth = 4;
      ctx.strokeRect(4, 4, w - 8, h - 8);

      // Three 7-segment style digital reels in center
      for (let i = 0; i < 3; i++) {
        const rx = 148 + i * 74;
        ctx.fillStyle = isFever ? '#450a0a' : '#111827';
        ctx.fillRect(rx, 16, 62, 80);
        ctx.strokeStyle = isFever ? '#f59e0b' : '#334155';
        ctx.lineWidth = 2;
        ctx.strokeRect(rx, 16, 62, 80);

        ctx.fillStyle = isFever ? '#fde047' : '#f8fafc';
        ctx.font = 'bold 56px monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(digits[i] || 7), rx + 31, 58);
      }

      // Left Status Label
      ctx.fillStyle = isFever ? '#fbbf24' : '#94a3b8';
      ctx.font = 'bold 18px monospace';
      ctx.textAlign = 'left';
      ctx.fillText(isFever ? '★ FEVER!' : 'STUDIO', 18, 42);
      ctx.fillStyle = isFever ? '#fca5a5' : '#38bdf8';
      ctx.font = 'bold 20px monospace';
      ctx.fillText(isFever ? feverTimer.toFixed(1) + 's' : 'READY', 18, 72);

      // Right Payout Counter
      ctx.textAlign = 'right';
      ctx.fillStyle = '#94a3b8';
      ctx.font = 'bold 15px monospace';
      ctx.fillText('PAYOUT', w - 18, 38);
      ctx.fillStyle = '#34d399';
      ctx.font = 'bold 24px monospace';
      ctx.fillText('+' + ballsWon, w - 18, 70);

      this.marqueeTex.needsUpdate = true;
    }

    _updateHeatmapTexture(physics) {
      if (!this.showHeatmap) {
        this.heatMesh.visible = false;
        return;
      }
      this.heatMesh.visible = true;
      const cols = global.PachinkoPhysics.HEAT_COLS;
      const rows = global.PachinkoPhysics.HEAT_ROWS;
      const ctx = this.heatCtx;
      const cw = this.heatCanvas.width / cols;
      const ch = this.heatCanvas.height / rows;
      ctx.clearRect(0, 0, this.heatCanvas.width, this.heatCanvas.height);

      const maxV = Math.max(1, physics.heatmapMax);
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const v = physics.heatmap[r * cols + c];
          if (v <= 0) continue;
          const norm = Math.pow(v / maxV, 0.55);
          const hue = 210 - norm * 200;
          ctx.fillStyle = `hsla(${hue}, 95%, 56%, ${0.15 + norm * 0.68})`;
          ctx.fillRect(c * cw, r * ch, cw + 0.5, ch + 0.5);
        }
      }
      this.heatTex.needsUpdate = true;
    }

    _computeBaseCameraPos() {
      const aspect = (this.camera && this.camera.aspect) ? this.camera.aspect : 1;
      const vFov = (38 * Math.PI) / 180;
      const tanHalfV = Math.tan(vFov * 0.5);
      // Fit full cabinet (5.52 wide x 7.02 tall) with breathing margin in both portrait & landscape
      const zForHeight = (7.45 * 0.5) / tanHalfV;
      const zForWidth = (5.9 * 0.5) / (tanHalfV * Math.max(0.35, aspect));
      const z = Math.max(zForHeight, zForWidth);
      return new THREE.Vector3(0, 0.02, z);
    }

    resetCameraToFullBoard() {
      if (!this.camera) return;
      const pos = this._computeBaseCameraPos();
      this.camera.fov = 38;
      this.camera.updateProjectionMatrix();
      this.camera.position.copy(pos);
      if (this.controls) {
        this.controls.target.set(0, 0.02, 0);
        this.controls.maxDistance = Math.max(20, pos.z + 6);
        this.controls.update();
      } else {
        this.camera.lookAt(0, 0.02, 0);
      }
      this._ballCamLook.set(0, 0.02, 0);
    }

    setViewMode3D(mode) {
      const next = (mode === 'heatmap' || mode === 'ballcam') ? mode : 'normal';
      const prev = this.viewMode3D;
      this.viewMode3D = next;
      this.showHeatmap = (next === 'heatmap');

      if (next === 'ballcam') {
        if (this.controls) {
          this.controls.enabled = false;
          this._ballCamLook.copy(this.controls.target);
        }
        this.chaseBallId = null;
        this._lingerTimer = 0;
        this._chaseVelSmooth.set(0, 0);
      } else {
        if (this.controls) this.controls.enabled = true;
        this.ballCamActive = false;
        this.previewLine.visible = this._hasPreviewPts;
        if (prev === 'ballcam' || (next === 'normal' && prev === 'normal')) {
          this._userOrbited = false;
          this.resetCameraToFullBoard();
        }
      }
    }

    _updateBallCam(physics, dt) {
      this.cabinetRoot.updateMatrixWorld(true);
      const balls = physics.balls;

      // Keep tracking the locked ball until it finishes, then acquire newest active ball
      let ball = null;
      if (this.chaseBallId != null) {
        ball = balls.find((b) => b.id === this.chaseBallId) || null;
      }
      if (!ball && balls.length > 0) {
        ball = balls[balls.length - 1];
        this.chaseBallId = ball.id;
        this._lingerTimer = 0;
        this._chaseVelSmooth.set(ball.vx * SCALE, -ball.vy * SCALE);
      } else if (!ball) {
        this.chaseBallId = null;
      }

      const aspect = this.camera.aspect || 1;
      const safeDt = Math.min(0.05, Math.max(0.001, dt || 0.016));
      let desiredLocalPos;
      let desiredLocalLook;
      let targetFov;
      let posRate;
      let lookRate;

      if (ball) {
        this.ballCamActive = true;
        const zOff = ball.warping ? 14 : 7.5;
        const bPos = to3D(ball.x, ball.y, zOff);
        this._lastBallPos.copy(bPos);
        this._lingerTimer = 0.45;

        const vx3 = ball.vx * SCALE;
        const vy3 = -ball.vy * SCALE;
        const velAlpha = 1 - Math.exp(-safeDt * 5.0);
        this._chaseVelSmooth.x += (vx3 - this._chaseVelSmooth.x) * velAlpha;
        this._chaseVelSmooth.y += (vy3 - this._chaseVelSmooth.y) * velAlpha;

        const zDist = 2.05 + Math.max(0, (0.85 - aspect) * 1.45);
        if (ball.inShooter) {
          desiredLocalPos = new THREE.Vector3(bPos.x + 0.52, bPos.y - 0.12, zDist * 0.92);
          desiredLocalLook = new THREE.Vector3(bPos.x + 0.18, bPos.y + 0.35, 0.08);
        } else {
          const lx = Math.max(-0.34, Math.min(0.34, this._chaseVelSmooth.x * 0.08));
          const ly = Math.max(-0.42, Math.min(0.24, this._chaseVelSmooth.y * 0.07 - 0.14));
          desiredLocalPos = new THREE.Vector3(bPos.x * 0.92 - lx * 0.3, bPos.y + 0.42, zDist);
          desiredLocalLook = new THREE.Vector3(bPos.x + lx, bPos.y + ly, 0.08);
        }
        targetFov = 48;
        posRate = 8.5;
        lookRate = 11.5;
      } else if (this._lingerTimer > 0) {
        this._lingerTimer -= safeDt;
        this.ballCamActive = false;
        const zDist = 2.35 + Math.max(0, (0.85 - aspect) * 1.45);
        desiredLocalPos = new THREE.Vector3(this._lastBallPos.x * 0.85, this._lastBallPos.y + 0.35, zDist);
        desiredLocalLook = new THREE.Vector3(this._lastBallPos.x, this._lastBallPos.y, 0.08);
        targetFov = 46;
        posRate = 4.5;
        lookRate = 6.0;
      } else {
        this.ballCamActive = false;
        const readyZ = 4.5 + Math.max(0, (0.8 - aspect) * 2.6);
        desiredLocalPos = new THREE.Vector3(-0.35, 0.72, readyZ);
        desiredLocalLook = new THREE.Vector3(-0.15, 0.52, 0.08);
        targetFov = 42;
        posRate = 3.5;
        lookRate = 4.5;
      }

      // Transform from tilted cabinet-local space into world space
      desiredLocalPos.applyMatrix4(this.cabinetRoot.matrixWorld);
      desiredLocalLook.applyMatrix4(this.cabinetRoot.matrixWorld);

      const posAlpha = 1 - Math.exp(-safeDt * posRate);
      const lookAlpha = 1 - Math.exp(-safeDt * lookRate);
      this.camera.position.lerp(desiredLocalPos, posAlpha);
      this._ballCamLook.lerp(desiredLocalLook, lookAlpha);

      const nextFov = this.camera.fov + (targetFov - this.camera.fov) * (1 - Math.exp(-safeDt * 5.0));
      if (Math.abs(nextFov - this.camera.fov) > 0.01) {
        this.camera.fov = nextFov;
        this.camera.updateProjectionMatrix();
      }

      this.camera.lookAt(this._ballCamLook);
      if (this.controls) this.controls.target.copy(this._ballCamLook);
      this.previewLine.visible = this._hasPreviewPts && !this.ballCamActive;
    }

    resize() {
      const w = Math.max(200, this.container.clientWidth || 640);
      const h = Math.max(200, this.container.clientHeight || 600);
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(w, h);
      if (this.viewMode3D !== 'ballcam') {
        const base = this._computeBaseCameraPos();
        if (this.controls) this.controls.maxDistance = Math.max(20, base.z + 6);
        if (!this._userOrbited) {
          this.resetCameraToFullBoard();
        }
      }
    }

    /**
     * Syncs all dynamic 3D objects from the physics engine and renders one frame.
     */
    renderFrame(physics, dt) {
      // 1. Update Instanced Steel Ball Bearings
      const balls = physics.balls;
      const count = Math.min(MAX_BALL_INSTANCES, balls.length);
      this.ballInst.count = count;
      for (let i = 0; i < count; i++) {
        const b = balls[i];
        const zOff = b.warping ? 14 : 7.5;
        const p = to3D(b.x, b.y, zOff);
        this._dummy.position.copy(p);
        this._dummy.scale.set(1, 1, 1);
        this._dummy.rotation.set(0, 0, -b.spin * 0.1);
        this._dummy.updateMatrix();
        this.ballInst.setMatrixAt(i, this._dummy.matrix);
      }
      this.ballInst.instanceMatrix.needsUpdate = true;

      // 2. Sync Animated Mechanical Components
      for (const [id, obj] of this.dynamicMeshes.entries()) {
        const st = physics.compState.get(id);
        if (!st) continue;

        if (obj.type === 'windmill') {
          obj.spinGroup.rotation.z = -st.angle;
        } else if (obj.type === 'bumper') {
          const s = 1 + st.flash * 0.16;
          obj.group.scale.set(s, s, 1);
          obj.ringMat.emissiveIntensity = 0.2 + st.flash * 1.4;
        } else if (obj.type === 'tulip') {
          const ang = (11 + st.openAmount * 42) * Math.PI / 180;
          obj.leftPivot.rotation.z = ang;
          obj.rightPivot.rotation.z = -ang;
          obj.petalMat.emissiveIntensity = 0.18 + st.flash * 1.2 + st.openAmount * 0.25;
          obj.coreMat.emissiveIntensity = 0.3 + st.flash * 1.6;
        } else if (obj.type === 'chucker') {
          obj.goldMat.emissiveIntensity = 0.25 + st.flash * 1.4;
        } else if (obj.type === 'attacker') {
          // Hinged door swings open toward glass (+X rotation)
          obj.doorPivot.rotation.x = st.openAmount * 1.38;
          obj.chuteMat.emissiveIntensity = 0.3 + st.openAmount * 0.9 + st.flash * 1.2;
        } else if (obj.type === 'wings') {
          // Wing angles: -26 deg (closed roof) to +48 deg (open scoop funnel)
          const ang = (-26 + st.openAmount * 74) * Math.PI / 180;
          obj.leftPivot.rotation.z = -ang;
          obj.rightPivot.rotation.z = ang;
          obj.wingMat.emissiveIntensity = 0.25 + st.openAmount * 0.35 + st.flash * 1.2;
        } else if (obj.type === 'pocket') {
          obj.mat.emissiveIntensity = 0.2 + st.flash * 1.4;
        } else if (obj.type === 'warp') {
          obj.mat.emissiveIntensity = 0.45 + st.flash * 1.4;
        }
      }

      // 3. Consume Particle FX Queue
      while (physics.fxQueue.length > 0) {
        const fx = physics.fxQueue.shift();
        if (fx.type === 'fever') {
          this._spawnSparks(BOARD.PLAY_CX, 160, '#fde047', 42);
          this._spawnSparks(BOARD.PLAY_CX, 280, '#f43f5e', 30);
        } else if (fx.type === 'score') {
          this._spawnSparks(fx.x, fx.y, fx.color || '#34d399', 18);
        } else if (fx.type === 'bumper') {
          this._spawnSparks(fx.x, fx.y, fx.color || '#fb923c', 10);
        } else if (fx.type === 'warp') {
          this._spawnSparks(fx.x, fx.y, fx.color || '#c084fc', 12);
        }
      }

      // Update Sparks
      for (let i = this.sparks.length - 1; i >= 0; i--) {
        const sp = this.sparks[i];
        sp.life -= dt;
        if (sp.life <= 0) {
          this.sparks.splice(i, 1);
          continue;
        }
        sp.vy -= 3.5 * dt;
        sp.x += sp.vx * dt;
        sp.y += sp.vy * dt;
        sp.z += sp.vz * dt;
      }
      for (let i = 0; i < MAX_SPARKS; i++) {
        if (i < this.sparks.length) {
          const sp = this.sparks[i];
          const fade = Math.max(0, sp.life / sp.maxLife);
          this.sparkPos[i * 3] = sp.x;
          this.sparkPos[i * 3 + 1] = sp.y;
          this.sparkPos[i * 3 + 2] = sp.z;
          this.sparkCol[i * 3] = sp.r * fade;
          this.sparkCol[i * 3 + 1] = sp.g * fade;
          this.sparkCol[i * 3 + 2] = sp.b * fade;
        } else {
          this.sparkPos[i * 3] = 0;
          this.sparkPos[i * 3 + 1] = -99;
          this.sparkPos[i * 3 + 2] = 0;
        }
      }
      this.sparkPoints.geometry.attributes.position.needsUpdate = true;
      this.sparkPoints.geometry.attributes.color.needsUpdate = true;

      // 4. Fever Lighting & Marquee Display
      if (physics.feverTimer > 0) {
        const pulse = 0.5 + 0.5 * Math.sin(physics.time * 14);
        this.feverLight.intensity = 1.4 + pulse * 1.5;
        this.feverLight.color.setHSL(0.08 + pulse * 0.05, 1.0, 0.55);
      } else {
        this.feverLight.intensity = 0;
      }
      this._drawMarquee(physics.reelDigits, physics.feverTimer, physics.stats.ballsWon);

      // 5. Optional 3D Heatmap Overlay
      this._updateHeatmapTexture(physics);

      // 6. Camera update (Ball Cam chase or OrbitControls)
      if (this.viewMode3D === 'ballcam') {
        this._updateBallCam(physics, dt);
      } else if (this.controls) {
        this.controls.update();
      }
      this.renderer.render(this.scene, this.camera);
    }
  }

  global.PachinkoRenderer3D = PachinkoRenderer3D;
})(window);
