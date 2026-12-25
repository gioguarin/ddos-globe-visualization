/* ============================================================================
   js/earth-renderer.js — v2 Real-Data 3D WebGL Globe & 2D Equirectangular Map
   - Procedural 2048x1024 Natural Earth CanvasTexture (zero external CDN deps)
   - Mathematically exact R=200 sphere, geodesic graticules, 3D vector coastlines
   - Tangent-aligned sensor beacons & impact ripples via quaternion.setFromUnitVectors
   - Pre-allocated 120-arc object pool (zero GPU/GC leaks)
   - ResizeObserver for guaranteed circular aspect ratio on any panel collapse
   ============================================================================ */
(function (global) {
  'use strict';

  const GLOBE_RADIUS = 200;
  const ARC_POOL_SIZE = 120;
  const ARC_SEGMENTS = 48;
  const Z_AXIS = new THREE.Vector3(0, 0, 1);
  const Y_AXIS = new THREE.Vector3(0, 1, 0);

  const VECTOR_COLORS = {
    canary: '#fde047',
    ssh: '#f58220',
    l7: '#009bde',
    udp: '#ef4444',
    remote: '#a855f7',
    scan: '#eab308'
  };

  const THEME_PALETTES = {
    dark: {
      ocean: '#040a14',
      oceanGlow: '#07162a',
      land: '#0c1d34',
      border: 'rgba(0, 155, 222, 0.24)',
      coastTexture: 'rgba(0, 155, 222, 0.72)',
      gridTexture: 'rgba(0, 155, 222, 0.075)',
      coast3d: 0x009bde,
      coast3dOpacity: 0.72,
      graticule3d: 0x009bde,
      graticule3dOpacity: 0.12,
      atmoColor: new THREE.Color('#009bde'),
      atmoIntensity: 0.92,
      atmoLightMode: false,
      starsOpacity: 0.55,
      map2dBg: '#030913',
      map2dOcean: '#050e1c',
      map2dLand: '#0d2038',
      map2dCoast: 'rgba(0, 155, 222, 0.65)',
      map2dBorder: 'rgba(0, 155, 222, 0.18)',
      map2dGrid: 'rgba(0, 155, 222, 0.08)',
      sensorLabel: '#e8f2ff'
    },
    light: {
      ocean: '#eef3f8',
      oceanGlow: '#e4edf6',
      land: '#d8e2ec',
      border: 'rgba(100, 116, 139, 0.34)',
      coastTexture: '#64748b',
      gridTexture: 'rgba(100, 116, 139, 0.12)',
      coast3d: 0x475569,
      coast3dOpacity: 0.55,
      graticule3d: 0x64748b,
      graticule3dOpacity: 0.14,
      atmoColor: new THREE.Color('#f58220'),
      atmoIntensity: 0.45,
      atmoLightMode: true,
      starsOpacity: 0.0,
      map2dBg: '#e5edf5',
      map2dOcean: '#eef3f8',
      map2dLand: '#d5e0eb',
      map2dCoast: '#64748b',
      map2dBorder: 'rgba(100, 116, 139, 0.32)',
      map2dGrid: 'rgba(100, 116, 139, 0.14)',
      sensorLabel: '#0f172a'
    }
  };

  /**
   * Exact spherical projection aligned 1:1 with Three.js SphereGeometry UVs.
   * (lat=0, lon=0) -> (+R, 0, 0), (lat=0, lon=-90) -> (0, 0, +R), (lat=+90) -> (0, +R, 0).
   */
  function latLonToVec3(lat, lon, radius, target) {
    const phi = (lon + 180) * (Math.PI / 180);
    const theta = (90 - lat) * (Math.PI / 180);
    const sinT = Math.sin(theta);
    const x = -radius * sinT * Math.cos(phi);
    const y = radius * Math.cos(theta);
    const z = radius * sinT * Math.sin(phi);
    if (target) {
      target.set(x, y, z);
      return target;
    }
    return new THREE.Vector3(x, y, z);
  }

  /**
   * Convert lat/lon to camera spherical angles (yaw around Y, pitch from XZ plane)
   * such that the camera looks directly at that geographic coordinate.
   */
  function latLonToCameraAngles(lat, lon) {
    const v = latLonToVec3(lat, lon, 1);
    const yaw = Math.atan2(v.x, v.z);
    const pitch = Math.asin(Math.max(-0.98, Math.min(0.98, v.y)));
    return { yaw, pitch };
  }

  function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }

  /**
   * Real-time astronomical subsolar coordinate (lat, lon in degrees) from UTC time.
   * Solar declination follows seasonal axial tilt (-23.44..+23.44 deg),
   * subsolar longitude advances 15 deg westward per UTC hour.
   */
  function getSubsolarLatLon(date) {
    const d = date || new Date();
    const startOfYear = Date.UTC(d.getUTCFullYear(), 0, 1);
    const dayOfYear = (d.getTime() - startOfYear) / 86400000;
    const sunLat = -23.44 * Math.cos(((2 * Math.PI) / 365.24) * (dayOfYear + 10));
    const utcHours =
      d.getUTCHours() +
      d.getUTCMinutes() / 60 +
      d.getUTCSeconds() / 3600;
    let sunLon = (12 - utcHours) * 15;
    while (sunLon > 180) sunLon -= 360;
    while (sunLon < -180) sunLon += 360;
    return { lat: sunLat, lon: sunLon };
  }

  function shortestAngleDelta(from, to) {
    let diff = (to - from) % (Math.PI * 2);
    if (diff > Math.PI) diff -= Math.PI * 2;
    if (diff < -Math.PI) diff += Math.PI * 2;
    return diff;
  }

  class EarthRenderer {
    constructor(options) {
      this.stageEl = options.stageEl;
      this.canvas3d = options.canvas3d;
      this.canvas2d = options.canvas2d;
      this.onHover = options.onHover || function () {};
      this.onSelect = options.onSelect || function () {};
      this.onActiveCountChange = options.onActiveCountChange || function () {};
      this.onSantaFollowChange = options.onSantaFollowChange || function () {};

      this.theme = options.theme === 'light' ? 'light' : 'dark';
      this.mode = '3d'; // '3d' | '2d'
      this.autoRotate = true;

      this.worldData = null;
      this.landGeo = null;
      this.countriesGeo = null;
      this.bordersGeo = null;

      this.textureCanvas = document.createElement('canvas');
      this.textureCanvas.width = 2048;
      this.textureCanvas.height = 1024;
      this.earthTexture = null;
      this.dayTexture = null;
      this.nightTexture = null;
      this.nightImage2d = null;
      this.hasSatDay = false;
      this.hasSatNight = false;
      this.wireframeMode = false;
      this.disabledSensors = new Set();

      // Camera orbit state (default faces North America / Atlantic / Atlanta sensor)
      this.axisLocked = false;
      // Equatorial baseline pitch=0 keeps the live day/night shadow terminator strictly vertical,
      // while allowing smooth up/down vertical camera elevation (no roll) to inspect higher/lower latitudes
      this.fixedAxisPitch = 0;
      const initial = latLonToCameraAngles(18, -58);
      const initDist = this._getDefaultDistance3D();
      this.camState = {
        yaw: initial.yaw,
        pitch: this.fixedAxisPitch,
        distance: initDist,
        targetYaw: initial.yaw,
        targetPitch: this.fixedAxisPitch,
        targetDistance: initDist
      };

      this.isDragging = false;
      this.dragMoved = false;
      this.wasPinching = false;
      this.activePointers = new Map();
      this.pinchLastDist = 0;
      this.pinchLastMid = { x: 0, y: 0 };
      this.pointerStart = { x: 0, y: 0 };
      this.pointerLast = { x: 0, y: 0 };
      this.pointerNdc = new THREE.Vector2(-99, -99);
      this.pointerClient = { x: 0, y: 0, inside: false };

      this.sensors = [];
      this.sensorVisuals = new Map();

      this.arcPool = [];
      this.poolCursor = 0;
      this.activeArcCount = 0;
      this.selectedEvent = null;
      this.vectorFilter = 'all';
      this.hideScanners = false;

      // 2D infinite-wrap pan/zoom camera state
      this.map2dRect = { x: 0, y: 0, w: 1, h: 1 };
      this.map2dCam = {
        zoom: 1,
        targetZoom: 1,
        centerLon: -35,
        targetCenterLon: -35,
        centerLat: 18,
        targetCenterLat: 18
      };
      this.ctx2d = this.canvas2d.getContext('2d');
      this.map2dOffscreen = document.createElement('canvas');
      this.map2dOffscreen.width = 2048;
      this.map2dOffscreen.height = 1024;
      this.map2dDirty = true;

      this.rafId = null;
      this.lastFrameTs = performance.now();
      this.lastArcCountReport = -1;
      this.destroyed = false;

      this.raycaster = new THREE.Raycaster();
      this.hoverThrottleTs = 0;

      // SANTA1 // NORAD-Track live 3D/2D flight layer state
      this.santaEnabled = false;
      this.santaFollow = false;
      this.santaSnap = null;
      this.santaVis = null;
    }

    async init() {
      this._initThree();
      await this._loadWorldAtlas();
      this._renderEarthTexture();
      this._buildGlobeMeshes();
      this._alignGlobeToSolarVertical();
      this.resetCamera();
      this.camState.yaw = this.camState.targetYaw;
      this.camState.pitch = this.camState.targetPitch;
      this._loadHighResTextures();
      this._buildArcPool();
      this._buildSelectedOverlay();
      this._buildSantaOverlay();
      this._bindEvents();
      this._observeResize();
      this._handleResize();
      this._startLoop();
    }

    _initThree() {
      this.scene = new THREE.Scene();

      const w = Math.max(1, this.stageEl.clientWidth);
      const h = Math.max(1, this.stageEl.clientHeight);
      this.camera = new THREE.PerspectiveCamera(42, w / h, 5, 3000);

      this.renderer = new THREE.WebGLRenderer({
        canvas: this.canvas3d,
        antialias: true,
        alpha: true,
        powerPreference: 'high-performance'
      });
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      this.renderer.setSize(w, h, false);

      // Lighting balanced for clear dark-mode SOCC contrast and crisp light-mode shading
      this.ambientLight = new THREE.AmbientLight(0xffffff, 0.92);
      this.scene.add(this.ambientLight);

      this.keyLight = new THREE.DirectionalLight(0xdbeafe, 0.52);
      this.keyLight.position.set(350, 260, 420);
      this.scene.add(this.keyLight);

      this.rimLight = new THREE.DirectionalLight(0x009bde, 0.25);
      this.rimLight.position.set(-420, -140, -300);
      this.scene.add(this.rimLight);

      this.globeGroup = new THREE.Group();
      this.scene.add(this.globeGroup);

      this.sensorGroup = new THREE.Group();
      this.globeGroup.add(this.sensorGroup);

      this.arcGroup = new THREE.Group();
      this.globeGroup.add(this.arcGroup);

      // Subtle fixed North-South polar axis spindle (visible in Axis-Locked mode)
      const axisPts = [
        new THREE.Vector3(0, GLOBE_RADIUS + 2, 0),
        new THREE.Vector3(0, GLOBE_RADIUS + 26, 0),
        new THREE.Vector3(0, -(GLOBE_RADIUS + 2), 0),
        new THREE.Vector3(0, -(GLOBE_RADIUS + 26), 0)
      ];
      const axisGeom = new THREE.BufferGeometry().setFromPoints(axisPts);
      const pal = THEME_PALETTES[this.theme];
      this.axisMat = new THREE.LineBasicMaterial({
        color: pal.coast3d,
        transparent: true,
        opacity: 0.45,
        depthWrite: false
      });
      this.polarAxisLines = new THREE.LineSegments(axisGeom, this.axisMat);
      this.polarAxisLines.visible = true;
      this.globeGroup.add(this.polarAxisLines);

      this._buildStarfield();
    }

    _buildStarfield() {
      const count = 900;
      const positions = new Float32Array(count * 3);
      for (let i = 0; i < count; i++) {
        const u = Math.random();
        const v = Math.random();
        const theta = u * 2 * Math.PI;
        const phi = Math.acos(2 * v - 1);
        const r = 1050 + Math.random() * 550;
        positions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
        positions[i * 3 + 1] = r * Math.cos(phi);
        positions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
      }
      const geom = new THREE.BufferGeometry();
      geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      const pal = THEME_PALETTES[this.theme];
      this.starMat = new THREE.PointsMaterial({
        color: 0x9ec5e8,
        size: 1.6,
        transparent: true,
        opacity: pal.starsOpacity,
        sizeAttenuation: true,
        depthWrite: false
      });
      this.starfield = new THREE.Points(geom, this.starMat);
      this.scene.add(this.starfield);
    }

    async _loadWorldAtlas() {
      const resp = await fetch('vendor/countries-110m.json');
      if (!resp.ok) {
        throw new Error('Failed to load vendor/countries-110m.json (' + resp.status + ')');
      }
      this.worldData = await resp.json();
      if (global.topojson && this.worldData && this.worldData.objects) {
        this.landGeo = global.topojson.feature(this.worldData, this.worldData.objects.land);
        this.countriesGeo = global.topojson.feature(this.worldData, this.worldData.objects.countries);
        this.bordersGeo = global.topojson.mesh(
          this.worldData,
          this.worldData.objects.countries,
          function (a, b) { return a !== b; }
        );
      }
    }

    /**
     * Draw Natural Earth polygons & gridlines onto the 2048x1024 equirectangular canvas.
     */
    _renderEarthTexture() {
      const pal = THEME_PALETTES[this.theme];
      const ctx = this.textureCanvas.getContext('2d');
      const W = this.textureCanvas.width;
      const H = this.textureCanvas.height;

      // 1. Ocean fill with subtle latitude depth gradient
      const grad = ctx.createLinearGradient(0, 0, 0, H);
      grad.addColorStop(0, pal.ocean);
      grad.addColorStop(0.5, pal.oceanGlow);
      grad.addColorStop(1, pal.ocean);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, W, H);

      // 2. Subtle 15-degree bathymetry grid on texture
      ctx.strokeStyle = pal.gridTexture;
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let lon = -180; lon <= 180; lon += 15) {
        const x = ((lon + 180) / 360) * W;
        ctx.moveTo(x, 0);
        ctx.lineTo(x, H);
      }
      for (let lat = -75; lat <= 75; lat += 15) {
        const y = ((90 - lat) / 180) * H;
        ctx.moveTo(0, y);
        ctx.lineTo(W, y);
      }
      ctx.stroke();

      // 3. Solid landmass fill + coastline stroke
      if (this.landGeo) {
        ctx.fillStyle = pal.land;
        ctx.strokeStyle = pal.coastTexture;
        ctx.lineWidth = 1.35;
        ctx.lineJoin = 'round';
        this._traceGeoFeature(ctx, this.landGeo, W, H, true, true);
      }

      // 4. Country interior borders
      if (this.bordersGeo) {
        ctx.strokeStyle = pal.border;
        ctx.lineWidth = 0.85;
        ctx.beginPath();
        this._traceMultiLineString(ctx, this.bordersGeo.coordinates, W, H);
        ctx.stroke();
      }

      if (!this.earthTexture) {
        this.earthTexture = new THREE.CanvasTexture(this.textureCanvas);
        this.earthTexture.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
        this.earthTexture.needsUpdate = true;
      } else {
        this.earthTexture.needsUpdate = true;
      }

      this.map2dDirty = true;
    }

    _traceGeoFeature(ctx, geo, W, H, doFill, doStroke) {
      const features = geo.type === 'FeatureCollection' ? geo.features : [geo];
      for (let f = 0; f < features.length; f++) {
        const geom = features[f].geometry || features[f];
        if (!geom) continue;
        if (geom.type === 'Polygon') {
          this._drawPolygonRings(ctx, geom.coordinates, W, H, doFill, doStroke);
        } else if (geom.type === 'MultiPolygon') {
          for (let p = 0; p < geom.coordinates.length; p++) {
            this._drawPolygonRings(ctx, geom.coordinates[p], W, H, doFill, doStroke);
          }
        }
      }
    }

    /**
     * Unwrap a GeoJSON ring's longitudes continuously across +/-180 deg so
     * antimeridian-crossing polygons (Eurasia/Chukotka, Fiji, Wrangel, Antarctica)
     * never produce chord artifacts or inverted evenodd fills on Canvas2D.
     */
    _unwrapRing(ring) {
      const pts = [];
      let lon = ring[0][0];
      let minLon = lon;
      let maxLon = lon;
      pts.push([lon, ring[0][1]]);

      // Check if final vertex is a closing duplicate (or +/-180 pole seam jump)
      const n = ring.length;
      for (let i = 1; i < n; i++) {
        let nextLon = ring[i][0];
        const nextLat = ring[i][1];
        const prevLon = pts[i - 1][0];
        let delta = nextLon - prevLon;
        while (delta > 180) {
          nextLon -= 360;
          delta -= 360;
        }
        while (delta < -180) {
          nextLon += 360;
          delta += 360;
        }
        pts.push([nextLon, nextLat]);
        if (nextLon < minLon) minLon = nextLon;
        if (nextLon > maxLon) maxLon = nextLon;
      }

      // Detect polar-cap rings (e.g. Antarctica: spans ~360 deg from -180 to +180)
      const isPolarCap = n > 4 && Math.abs(pts[n - 2][0] - pts[0][0]) > 270;
      return { pts, minLon, maxLon, isPolarCap };
    }

    _drawPolygonRings(ctx, rings, W, H, doFill, doStroke) {
      if (!rings || !rings.length) return;

      const unwrapped = [];
      let minLon = Infinity;
      let maxLon = -Infinity;
      let anyPolarCap = false;

      for (let r = 0; r < rings.length; r++) {
        const ring = rings[r];
        if (!ring || ring.length < 2) continue;
        const u = this._unwrapRing(ring);
        unwrapped.push(u);
        if (u.minLon < minLon) minLon = u.minLon;
        if (u.maxLon > maxLon) maxLon = u.maxLon;
        if (u.isPolarCap) anyPolarCap = true;
      }
      if (!unwrapped.length) return;

      if (anyPolarCap) {
        // Polar cap (Antarctica): draw coastline from -180 to +180 and close cleanly along South Pole (y = H)
        const u = unwrapped[0];
        const count = u.pts.length - 1; // exclude closing 180 -> -180 jump
        if (doFill) {
          ctx.beginPath();
          for (let i = 0; i < count; i++) {
            const x = ((u.pts[i][0] + 180) / 360) * W;
            const y = ((90 - u.pts[i][1]) / 180) * H;
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          const lastX = ((u.pts[count - 1][0] + 180) / 360) * W;
          const firstX = ((u.pts[0][0] + 180) / 360) * W;
          ctx.lineTo(lastX, H);
          ctx.lineTo(firstX, H);
          ctx.closePath();
          ctx.fill();
        }
        if (doStroke) {
          ctx.beginPath();
          for (let i = 0; i < count; i++) {
            const x = ((u.pts[i][0] + 180) / 360) * W;
            const y = ((90 - u.pts[i][1]) / 180) * H;
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.stroke();
        }
        return;
      }

      // Tile unwrapped polygon at shifts (-360, 0, +360) that intersect [-180, +180]
      const shifts = [0];
      if (maxLon > 180) shifts.push(-360);
      if (minLon < -180) shifts.push(360);

      for (let s = 0; s < shifts.length; s++) {
        const shift = shifts[s];
        ctx.beginPath();
        for (let r = 0; r < unwrapped.length; r++) {
          const pts = unwrapped[r].pts;
          for (let i = 0; i < pts.length; i++) {
            const x = ((pts[i][0] + shift + 180) / 360) * W;
            const y = ((90 - pts[i][1]) / 180) * H;
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.closePath();
        }
        if (doFill) ctx.fill('evenodd');
        if (doStroke) ctx.stroke();
      }
    }

    _traceMultiLineString(ctx, lines, W, H) {
      for (let l = 0; l < lines.length; l++) {
        const line = lines[l];
        for (let i = 0; i < line.length; i++) {
          const lon = line[i][0];
          const lat = line[i][1];
          const x = ((lon + 180) / 360) * W;
          const y = ((90 - lat) / 180) * H;
          if (i === 0 || Math.abs(lon - line[i - 1][0]) > 180) {
            ctx.moveTo(x, y);
          } else {
            ctx.lineTo(x, y);
          }
        }
      }
    }

    _buildGlobeMeshes() {
      const pal = THEME_PALETTES[this.theme];

      // 1. Earth Sphere (R = 200) with 4K NASA Blue Marble Day + Black Marble Night City Lights Shader
      const sphereGeom = new THREE.SphereGeometry(GLOBE_RADIUS, 96, 64);
      const sunInit = getSubsolarLatLon(new Date());
      const sunVecInit = latLonToVec3(sunInit.lat, sunInit.lon, 1).normalize();
      this.sunState = { lat: sunInit.lat, lon: sunInit.lon, dir: sunVecInit, lastUpdateMs: performance.now() };

      this.earthMat = new THREE.ShaderMaterial({
        uniforms: {
          uMap: { value: this.earthTexture },
          uDayMap: { value: this.earthTexture },
          uNightMap: { value: this.earthTexture },
          uHasSatDay: { value: 0.0 },
          uHasSatNight: { value: 0.0 },
          uPureWireframe: { value: 0.0 },
          uSunDir: { value: sunVecInit.clone() },
          uIsLight: { value: this.theme === 'light' ? 1.0 : 0.0 }
        },
        vertexShader: [
          'varying vec2 vUv;',
          'varying vec3 vWorldNormal;',
          'void main() {',
          '  vUv = uv;',
          '  vWorldNormal = normalize(mat3(modelMatrix) * normal);',
          '  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);',
          '}'
        ].join('\n'),
        fragmentShader: [
          'uniform sampler2D uMap;',
          'uniform sampler2D uDayMap;',
          'uniform sampler2D uNightMap;',
          'uniform float uHasSatDay;',
          'uniform float uHasSatNight;',
          'uniform float uPureWireframe;',
          'uniform vec3 uSunDir;',
          'uniform float uIsLight;',
          'varying vec2 vUv;',
          'varying vec3 vWorldNormal;',
          'void main() {',
          '  vec3 n = normalize(vWorldNormal);',
          '  float ndotl = dot(n, normalize(uSunDir));',
          '  float dayFactor = smoothstep(-0.12, 0.22, ndotl);',
          '  float twilight = exp(-pow(ndotl / 0.105, 2.0));',
          '  // Pure lossless vector wireframe surface: ZERO raster texture sampling anywhere',
          '  if (uPureWireframe > 0.5) {',
          '    vec3 wfDay = uIsLight > 0.5 ? vec3(0.93, 0.95, 0.98) : vec3(0.035, 0.075, 0.145);',
          '    vec3 wfNight = uIsLight > 0.5 ? vec3(0.11, 0.18, 0.30) : vec3(0.012, 0.025, 0.055);',
          '    vec3 wfCol = mix(wfNight, wfDay, dayFactor);',
          '    wfCol += vec3(0.98, 0.50, 0.14) * twilight * (uIsLight > 0.5 ? 0.16 : 0.20);',
          '    gl_FragColor = vec4(wfCol, 1.0);',
          '    return;',
          '  }',
          '  vec4 vecTex = texture2D(uMap, vUv);',
          '  vec3 dayCol;',
          '  vec3 nightCol;',
          '  if (uHasSatDay > 0.5) {',
          '    vec3 satDay = texture2D(uDayMap, vUv).rgb;',
          '    if (uIsLight > 0.5) {',
          '      dayCol = mix(satDay * (0.94 + max(0.0, ndotl) * 0.2), vecTex.rgb, 0.16);',
          '    } else {',
          '      vec3 tacticalDay = satDay * vec3(0.68, 0.80, 0.96) * (0.72 + max(0.0, ndotl) * 0.55);',
          '      dayCol = mix(tacticalDay, vecTex.rgb * 1.15, 0.12);',
          '    }',
          '  } else {',
          '    dayCol = uIsLight > 0.5 ? vecTex.rgb * (1.0 + max(0.0, ndotl) * 0.08) : vecTex.rgb * (1.55 + max(0.0, ndotl) * 0.48);',
          '  }',
          '  if (uHasSatNight > 0.5) {',
          '    vec3 rawNight = texture2D(uNightMap, vUv).rgb;',
          '    float lum = max(rawNight.r, max(rawNight.g, rawNight.b));',
          '    vec3 lights = pow(rawNight, vec3(0.78)) * (1.75 + smoothstep(0.08, 0.55, lum) * 0.85);',
          '    lights *= vec3(1.12, 0.96, 0.72);',
          '    vec3 darkBase = uIsLight > 0.5 ? vec3(0.03, 0.06, 0.13) : mix(vec3(0.015, 0.035, 0.075), vecTex.rgb * 0.42, 0.55);',
          '    nightCol = darkBase + lights;',
          '  } else {',
          '    nightCol = uIsLight > 0.5 ? mix(vecTex.rgb * 0.42, vec3(0.07, 0.13, 0.24), 0.58) : vecTex.rgb * 0.52;',
          '  }',
          '  vec3 col = mix(nightCol, dayCol, dayFactor);',
          '  col += vec3(0.98, 0.50, 0.14) * twilight * (uIsLight > 0.5 ? 0.20 : 0.26);',
          '  gl_FragColor = vec4(col, 1.0);',
          '}'
        ].join('\n')
      });
      this.earthMesh = new THREE.Mesh(sphereGeom, this.earthMat);
      this.globeGroup.add(this.earthMesh);

      // 2. Accurate Geodesic Graticules hugging R = 200.25 (zero rotated hoops!)
      this.graticuleMat = new THREE.LineBasicMaterial({
        color: pal.graticule3d,
        transparent: true,
        opacity: pal.graticule3dOpacity,
        depthWrite: false
      });
      this.graticuleLines = this._createGeodesicGraticule(GLOBE_RADIUS + 0.25, this.graticuleMat);
      this.globeGroup.add(this.graticuleLines);

      // 3. Crisp 3D Vector Coastlines hugging R = 200.5
      this.coastMat = new THREE.LineBasicMaterial({
        color: pal.coast3d,
        transparent: true,
        opacity: pal.coast3dOpacity,
        depthWrite: false
      });
      this.coastLines = this._create3DCoastlines(GLOBE_RADIUS + 0.5, this.coastMat);
      if (this.coastLines) {
        this.globeGroup.add(this.coastLines);
      }

      // 3b. Crisp 3D Vector Interior Country Borders inside all continents (R = 200.42)
      this.border3dMat = new THREE.LineBasicMaterial({
        color: pal.coast3d,
        transparent: true,
        opacity: 0.34,
        depthWrite: false
      });
      this.borderLines = this._create3DBorders(GLOBE_RADIUS + 0.42, this.border3dMat);
      if (this.borderLines) {
        this.globeGroup.add(this.borderLines);
      }

      // 3c. Fine 3D Geodesic Wireframe Lattice (shown crisply when Wireframe mode is toggled)
      this.wireLatticeMat = new THREE.LineBasicMaterial({
        color: pal.graticule3d,
        transparent: true,
        opacity: 0.18,
        depthWrite: false
      });
      this.wireLattice = this._createGeodesicGraticule(GLOBE_RADIUS + 0.18, this.wireLatticeMat, 10);
      this.wireLattice.visible = false;
      this.globeGroup.add(this.wireLattice);

      // 4. Fresnel Atmospheric Rim Glow Shader (Outer halo R = 214)
      const atmoGeom = new THREE.SphereGeometry(GLOBE_RADIUS + 14, 64, 48);
      this.atmoMat = new THREE.ShaderMaterial({
        uniforms: {
          uColor: { value: pal.atmoColor.clone() },
          uIntensity: { value: pal.atmoIntensity }
        },
        vertexShader: [
          'varying vec3 vNormal;',
          'varying vec3 vViewDir;',
          'void main() {',
          '  vec4 mvPos = modelViewMatrix * vec4(position, 1.0);',
          '  vNormal = normalize(normalMatrix * normal);',
          '  vViewDir = normalize(-mvPos.xyz);',
          '  gl_Position = projectionMatrix * mvPos;',
          '}'
        ].join('\n'),
        fragmentShader: [
          'uniform vec3 uColor;',
          'uniform float uIntensity;',
          'varying vec3 vNormal;',
          'varying vec3 vViewDir;',
          'void main() {',
          '  float rim = clamp(0.62 - dot(vNormal, vViewDir), 0.0, 1.0);',
          '  float glow = pow(rim, 3.2) * uIntensity;',
          '  gl_FragColor = vec4(uColor, glow);',
          '}'
        ].join('\n'),
        side: THREE.BackSide,
        blending: pal.atmoLightMode ? THREE.NormalBlending : THREE.AdditiveBlending,
        transparent: true,
        depthWrite: false
      });
      this.atmosphereMesh = new THREE.Mesh(atmoGeom, this.atmoMat);
      this.globeGroup.add(this.atmosphereMesh);
    }

    _loadHighResTextures() {
      const loader = new THREE.TextureLoader();
      const maxAniso = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());

      loader.load(
        'vendor/earth-day.jpg',
        (tex) => {
          tex.anisotropy = maxAniso;
          tex.needsUpdate = true;
          this.dayTexture = tex;
          this.hasSatDay = true;
          if (this.earthMat && this.earthMat.uniforms) {
            this.earthMat.uniforms.uDayMap.value = tex;
            if (!this.wireframeMode) this.earthMat.uniforms.uHasSatDay.value = 1.0;
          }
        },
        undefined,
        () => {}
      );

      loader.load(
        'vendor/earth-night.jpg',
        (tex) => {
          tex.anisotropy = maxAniso;
          tex.needsUpdate = true;
          this.nightTexture = tex;
          this.hasSatNight = true;
          if (this.earthMat && this.earthMat.uniforms) {
            this.earthMat.uniforms.uNightMap.value = tex;
            if (!this.wireframeMode) this.earthMat.uniforms.uHasSatNight.value = 1.0;
          }
        },
        undefined,
        () => {}
      );

      // Load 4K night texture for 3D orbital shader only (2D mode stays 100% pure crisp vector wireframe)
      this.nightImage2d = null;
    }

    _createGeodesicGraticule(radius, material, stepDeg) {
      const verts = [];
      const tmpA = new THREE.Vector3();
      const tmpB = new THREE.Vector3();
      const step = stepDeg || 30;

      // Latitude circles sampled directly via latLonToVec3 (zero rotated hoops!)
      for (let lat = -90 + step; lat < 90; lat += step) {
        for (let lon = -180; lon < 180; lon += 4) {
          latLonToVec3(lat, lon, radius, tmpA);
          latLonToVec3(lat, lon + 4, radius, tmpB);
          verts.push(tmpA.x, tmpA.y, tmpA.z, tmpB.x, tmpB.y, tmpB.z);
        }
      }

      // Longitude meridians
      for (let lon = -180; lon < 180; lon += step) {
        for (let lat = -84; lat < 84; lat += 4) {
          latLonToVec3(lat, lon, radius, tmpA);
          latLonToVec3(lat + 4, lon, radius, tmpB);
          verts.push(tmpA.x, tmpA.y, tmpA.z, tmpB.x, tmpB.y, tmpB.z);
        }
      }

      const geom = new THREE.BufferGeometry();
      geom.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
      return new THREE.LineSegments(geom, material);
    }

    _create3DBorders(radius, material) {
      if (!this.bordersGeo || !this.bordersGeo.coordinates) return null;
      const verts = [];
      const tmpA = new THREE.Vector3();
      const tmpB = new THREE.Vector3();
      const lines = this.bordersGeo.coordinates;
      for (let l = 0; l < lines.length; l++) {
        const line = lines[l];
        if (!line || line.length < 2) continue;
        for (let i = 0; i < line.length - 1; i++) {
          const lon1 = line[i][0];
          const lat1 = line[i][1];
          const lon2 = line[i + 1][0];
          const lat2 = line[i + 1][1];
          if (Math.abs(lon2 - lon1) > 180) continue;
          latLonToVec3(lat1, lon1, radius, tmpA);
          latLonToVec3(lat2, lon2, radius, tmpB);
          verts.push(tmpA.x, tmpA.y, tmpA.z, tmpB.x, tmpB.y, tmpB.z);
        }
      }
      const geom = new THREE.BufferGeometry();
      geom.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
      return new THREE.LineSegments(geom, material);
    }

    _create3DCoastlines(radius, material) {
      if (!this.landGeo) return null;
      const verts = [];
      const tmpA = new THREE.Vector3();
      const tmpB = new THREE.Vector3();

      const pushRing = function (ring) {
        if (!ring || ring.length < 2) return;
        for (let i = 0; i < ring.length - 1; i++) {
          const lon1 = ring[i][0];
          const lat1 = ring[i][1];
          const lon2 = ring[i + 1][0];
          const lat2 = ring[i + 1][1];
          if (Math.abs(lon2 - lon1) > 180) continue;
          // Skip Antarctica south pole seam lines at lat <= -85
          if (lat1 < -84.5 && lat2 < -84.5) continue;
          latLonToVec3(lat1, lon1, radius, tmpA);
          latLonToVec3(lat2, lon2, radius, tmpB);
          verts.push(tmpA.x, tmpA.y, tmpA.z, tmpB.x, tmpB.y, tmpB.z);
        }
      };

      const features = this.landGeo.type === 'FeatureCollection' ? this.landGeo.features : [this.landGeo];
      for (let f = 0; f < features.length; f++) {
        const geom = features[f].geometry || features[f];
        if (!geom) continue;
        if (geom.type === 'Polygon') {
          geom.coordinates.forEach(pushRing);
        } else if (geom.type === 'MultiPolygon') {
          geom.coordinates.forEach(function (poly) {
            poly.forEach(pushRing);
          });
        }
      }

      const buffer = new THREE.BufferGeometry();
      buffer.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
      return new THREE.LineSegments(buffer, material);
    }

    /**
     * Pre-allocate 120 reusable ballistic arc slots (line + head + tangent origin dot + tangent impact ripple).
     */
    _buildArcPool() {
      const headGeom = new THREE.SphereGeometry(1.7, 10, 10);
      const originGeom = new THREE.CircleGeometry(1.35, 16);
      const rippleGeom = new THREE.RingGeometry(1.6, 2.75, 28);

      for (let i = 0; i < ARC_POOL_SIZE; i++) {
        const posArray = new Float32Array((ARC_SEGMENTS + 1) * 3);
        const lineGeom = new THREE.BufferGeometry();
        lineGeom.setAttribute('position', new THREE.BufferAttribute(posArray, 3));
        lineGeom.setDrawRange(0, 0);

        const lineMat = new THREE.LineBasicMaterial({
          color: 0x009bde,
          transparent: true,
          opacity: 0.85,
          depthWrite: false
        });
        const line = new THREE.Line(lineGeom, lineMat);
        line.visible = false;
        line.frustumCulled = false;

        const headMat = new THREE.MeshBasicMaterial({
          color: 0xffffff,
          transparent: true,
          opacity: 1,
          depthWrite: false
        });
        const head = new THREE.Mesh(headGeom, headMat);
        head.visible = false;

        const originMat = new THREE.MeshBasicMaterial({
          color: 0x009bde,
          transparent: true,
          opacity: 0.85,
          side: THREE.DoubleSide,
          depthWrite: false
        });
        const originDot = new THREE.Mesh(originGeom, originMat);
        originDot.visible = false;

        const rippleMat = new THREE.MeshBasicMaterial({
          color: 0x009bde,
          transparent: true,
          opacity: 0.9,
          side: THREE.DoubleSide,
          depthWrite: false
        });
        const ripple = new THREE.Mesh(rippleGeom, rippleMat);
        ripple.visible = false;

        this.arcGroup.add(line, head, originDot, ripple);

        this.arcPool.push({
          active: false,
          event: null,
          colorHex: '#009bde',
          age: 0,
          travelDuration: 1.5,
          fadeDuration: 2.2,
          points: new Array(ARC_SEGMENTS + 1),
          posArray: posArray,
          lineGeom: lineGeom,
          lineMat: lineMat,
          line: line,
          head: head,
          headMat: headMat,
          originDot: originDot,
          originMat: originMat,
          ripple: ripple,
          rippleMat: rippleMat,
          srcLat: 0,
          srcLon: 0,
          dstLat: 0,
          dstLon: 0,
          isExfilHop: false,
          c2Cc: ''
        });
      }
    }

    _buildSelectedOverlay() {
      const posArray = new Float32Array((ARC_SEGMENTS + 1) * 3);
      const geom = new THREE.BufferGeometry();
      geom.setAttribute('position', new THREE.BufferAttribute(posArray, 3));
      const mat = new THREE.LineBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.98,
        depthWrite: false
      });
      this.selLine = new THREE.Line(geom, mat);
      this.selLine.visible = false;
      this.selLine.frustumCulled = false;

      const srcDot = new THREE.Mesh(
        new THREE.CircleGeometry(2.6, 24),
        new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide, depthWrite: false })
      );
      srcDot.visible = false;

      const dstRing = new THREE.Mesh(
        new THREE.RingGeometry(3.2, 4.8, 32),
        new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide, transparent: true, opacity: 0.95, depthWrite: false })
      );
      dstRing.visible = false;

      // Secondary Hop-1 overlay (Harvester -> Honeypot) for two-hop Canary Exfil chains
      const hop1PosArray = new Float32Array((ARC_SEGMENTS + 1) * 3);
      const hop1Geom = new THREE.BufferGeometry();
      hop1Geom.setAttribute('position', new THREE.BufferAttribute(hop1PosArray, 3));
      const hop1Mat = new THREE.LineBasicMaterial({
        color: 0xf59e0b,
        transparent: true,
        opacity: 0.88,
        depthWrite: false
      });
      const hop1Line = new THREE.Line(hop1Geom, hop1Mat);
      hop1Line.visible = false;
      hop1Line.frustumCulled = false;

      const hop1Dot = new THREE.Mesh(
        new THREE.CircleGeometry(2.3, 20),
        new THREE.MeshBasicMaterial({ color: 0xf59e0b, side: THREE.DoubleSide, depthWrite: false })
      );
      hop1Dot.visible = false;

      this.selOverlay = {
        posArray: posArray,
        geom: geom,
        mat: mat,
        line: this.selLine,
        srcDot: srcDot,
        dstRing: dstRing,
        hop1PosArray: hop1PosArray,
        hop1Geom: hop1Geom,
        hop1Mat: hop1Mat,
        hop1Line: hop1Line,
        hop1Dot: hop1Dot
      };
      this.arcGroup.add(this.selLine, srcDot, dstRing, hop1Line, hop1Dot);
    }

    /**
     * Build pre-allocated 3D SANTA1 // NORAD-Track laid-out global spline path,
     * sculpted 3D Santa sleigh + 8 galloping reindeer + Rudolph red-nose lead,
     * dynamic golden reins, stardust wake, and transponder callsign tag.
     */
    _buildSantaOverlay() {
      if (!global.SantaTracker || !global.SantaSleighModel) return;

      const group = new THREE.Group();
      group.visible = false;
      this.globeGroup.add(group);

      const stops = global.SantaTracker.STOPS;
      const modelApi = global.SantaSleighModel;
      const rail = modelApi.createRouteRail(stops, latLonToVec3, GLOBE_RADIUS + 2.05);

      // Precomputed 3D spline vertices for smooth ribbon-unspooling trail behind the sleigh
      const pastVerts = new Float32Array((rail.totalSamples + 1) * 3);
      for (let i = 0; i < rail.totalSamples; i++) {
        const p = rail.points[i];
        pastVerts[i * 3] = p.x;
        pastVerts[i * 3 + 1] = p.y;
        pastVerts[i * 3 + 2] = p.z;
      }
      const pastPosAttr = new THREE.BufferAttribute(pastVerts, 3);

      // 1. Path-so-far crimson ribbon revealed continuously behind Santa's sleigh (zero upcoming path shown)
      const pastGeom = new THREE.BufferGeometry();
      pastGeom.setAttribute('position', pastPosAttr);
      pastGeom.setDrawRange(0, 0);
      const pastLine = new THREE.Line(
        pastGeom,
        new THREE.LineBasicMaterial({
          color: 0xef4444,
          transparent: true,
          opacity: 0.86,
          depthWrite: false
        })
      );
      pastLine.frustumCulled = false;

      // 2. Visited city pins only (revealed as Santa clears each stop; upcoming stops remain hidden)
      const allStopVerts = new Float32Array(stops.length * 3);
      const tmp = new THREE.Vector3();
      for (let i = 0; i < stops.length; i++) {
        latLonToVec3(stops[i].lat, stops[i].lon, GLOBE_RADIUS + 1.55, tmp);
        allStopVerts[i * 3] = tmp.x;
        allStopVerts[i * 3 + 1] = tmp.y;
        allStopVerts[i * 3 + 2] = tmp.z;
      }
      const visitedStopsGeom = new THREE.BufferGeometry();
      visitedStopsGeom.setAttribute('position', new THREE.BufferAttribute(allStopVerts, 3));
      visitedStopsGeom.setDrawRange(0, 0);
      const visitedStops = new THREE.Points(
        visitedStopsGeom,
        new THREE.PointsMaterial({
          color: 0x38bdf8,
          size: 4.5,
          sizeAttenuation: false,
          transparent: true,
          opacity: 0.85,
          depthWrite: false
        })
      );
      visitedStops.frustumCulled = false;

      // 3. Sculpted 3D Santa Sleigh + 8 Galloping Reindeer + Rudolph Red-Nose Convoy
      const convoy = modelApi.createConvoy3D();

      // 4. Compact floating callsign tag (`SANTA1`) when zoomed out
      const tagCanvas = document.createElement('canvas');
      tagCanvas.width = 256;
      tagCanvas.height = 64;
      const tctx = tagCanvas.getContext('2d');
      tctx.clearRect(0, 0, 256, 64);
      tctx.fillStyle = 'rgba(6, 16, 31, 0.88)';
      tctx.strokeStyle = 'rgba(239, 68, 68, 0.88)';
      tctx.lineWidth = 3;
      tctx.beginPath();
      if (tctx.roundRect) tctx.roundRect(14, 10, 228, 44, 11);
      else tctx.rect(14, 10, 228, 44);
      tctx.fill();
      tctx.stroke();
      tctx.fillStyle = '#ef4444';
      tctx.beginPath();
      tctx.arc(40, 32, 8, 0, Math.PI * 2);
      tctx.fill();
      tctx.fillStyle = '#f8fafc';
      tctx.font = '800 24px ui-monospace, SFMono-Regular, Menlo, monospace';
      tctx.textBaseline = 'middle';
      tctx.fillText('SANTA1', 60, 33);

      const tagTex = new THREE.CanvasTexture(tagCanvas);
      const tagMat = new THREE.SpriteMaterial({
        map: tagTex,
        transparent: true,
        depthTest: true,
        depthWrite: false
      });
      const tagSprite = new THREE.Sprite(tagMat);
      tagSprite.scale.set(16, 4, 1);

      const hitSphere = new THREE.Mesh(
        new THREE.SphereGeometry(9.5, 10, 10),
        new THREE.MeshBasicMaterial({ visible: false })
      );
      hitSphere.userData = { kind: 'santa' };

      group.add(
        pastLine,
        visitedStops,
        convoy.group,
        tagSprite,
        hitSphere
      );

      this.santaVis = {
        group: group,
        rail: rail,
        pastVerts: pastVerts,
        pastPosAttr: pastPosAttr,
        pastGeom: pastGeom,
        pastLine: pastLine,
        dirtyTipIdx: -1,
        visitedStopsGeom: visitedStopsGeom,
        convoy: convoy,
        tagSprite: tagSprite,
        tagMat: tagMat,
        hitSphere: hitSphere,
        focusLat: 0,
        focusLon: 0,
        sleighArcLen: 0
      };
    }

    setSantaEnabled(enabled) {
      this.santaEnabled = Boolean(enabled);
      if (this.santaVis) {
        this.santaVis.group.visible = this.santaEnabled && Boolean(this.santaSnap);
      }
      if (!this.santaEnabled && this.santaFollow) {
        this.setSantaFollow(false, true);
      }
    }

    setSantaFollow(follow, notify) {
      const next = Boolean(follow) && this.santaEnabled;
      if (this.santaFollow === next) return;
      this.santaFollow = next;
      if (this.santaFollow && this.santaSnap) {
        const lat = (this.santaVis && this.santaVis.focusLat) || this.santaSnap.lat;
        const lon = (this.santaVis && this.santaVis.focusLon) || this.santaSnap.lon;
        this.focusOn(lat, lon, 272);
      }
      if (notify) {
        this.onSantaFollowChange(this.santaFollow);
      }
    }

    setSantaSnapshot(snap) {
      this.santaSnap = snap || null;
      if (!this.santaVis) return;
      if (!this.santaEnabled || !this.santaSnap) {
        this.santaVis.group.visible = false;
        return;
      }
      this.santaVis.group.visible = true;
    }

    /**
     * Render / update cloud honeypot sensor beacons tangentially on the sphere.
     * Supports live online (green), staged (yellow), degraded (amber), and user-muted (slate).
     */
    setSensors(sensors) {
      this.sensors = Array.isArray(sensors) ? sensors.slice() : [];
      const seenIds = new Set();

      for (let i = 0; i < this.sensors.length; i++) {
        const s = this.sensors[i];
        if (!Number.isFinite(s.lat) || !Number.isFinite(s.lon)) continue;
        seenIds.add(s.id);

        let vis = this.sensorVisuals.get(s.id);
        const isMuted = this.disabledSensors.has(s.id);
        const colorHex = s.status === 'staged'
          ? 0xfacc15
          : (isMuted ? 0x475569 : (s.status === 'online' ? 0x10b981 : (s.status === 'degraded' ? 0xf59e0b : 0x64748b)));

        if (!vis) {
          const group = new THREE.Group();
          const normal = latLonToVec3(s.lat, s.lon, 1).normalize();

          // Tangent flat core disc
          const core = new THREE.Mesh(
            new THREE.CircleGeometry(2.5, 24),
            new THREE.MeshBasicMaterial({ color: colorHex, side: THREE.DoubleSide, depthWrite: false })
          );
          core.position.copy(normal).multiplyScalar(GLOBE_RADIUS + 0.9);
          core.quaternion.setFromUnitVectors(Z_AXIS, normal);

          // Tangent expanding radar halo ring
          const halo = new THREE.Mesh(
            new THREE.RingGeometry(2.8, 3.9, 32),
            new THREE.MeshBasicMaterial({
              color: colorHex,
              side: THREE.DoubleSide,
              transparent: true,
              opacity: 0.85,
              depthWrite: false
            })
          );
          halo.position.copy(normal).multiplyScalar(GLOBE_RADIUS + 1.0);
          halo.quaternion.setFromUnitVectors(Z_AXIS, normal);

          // Subtle outward normal beacon spire
          const spire = new THREE.Mesh(
            new THREE.CylinderGeometry(0.28, 0.9, 6.5, 8),
            new THREE.MeshBasicMaterial({
              color: colorHex,
              transparent: true,
              opacity: 0.78,
              depthWrite: false
            })
          );
          spire.position.copy(normal).multiplyScalar(GLOBE_RADIUS + 3.2);
          spire.quaternion.setFromUnitVectors(Y_AXIS, normal);

          // Raycast hit sphere
          const hit = new THREE.Mesh(
            new THREE.SphereGeometry(7.5, 10, 10),
            new THREE.MeshBasicMaterial({ visible: false })
          );
          hit.position.copy(normal).multiplyScalar(GLOBE_RADIUS + 2.5);
          hit.userData = { kind: 'sensor', sensor: s };

          group.add(core, halo, spire, hit);
          this.sensorGroup.add(group);
          vis = { group, core, halo, spire, hit, sensor: s, phase: Math.random() * Math.PI * 2 };
          this.sensorVisuals.set(s.id, vis);
        } else {
          vis.sensor = s;
          vis.hit.userData.sensor = s;
          vis.core.material.color.setHex(colorHex);
          vis.halo.material.color.setHex(colorHex);
          vis.spire.material.color.setHex(colorHex);
        }
      }

      // Remove stale sensors
      for (const [id, vis] of this.sensorVisuals.entries()) {
        if (!seenIds.has(id)) {
          this.sensorGroup.remove(vis.group);
          vis.core.geometry.dispose();
          vis.core.material.dispose();
          vis.halo.geometry.dispose();
          vis.halo.material.dispose();
          vis.spire.geometry.dispose();
          vis.spire.material.dispose();
          vis.hit.geometry.dispose();
          vis.hit.material.dispose();
          this.sensorVisuals.delete(id);
        }
      }
    }

    /**
     * Spawn a real SIEM attack arc using the pre-allocated 120-slot pool.
     * For Canary Exfil detonations, launches an outbound bright-yellow arc
     * pointing from the breached Honeypot to the external C2 destination
     * (paired with an optional amber Harvester -> Honeypot first hop when cross-IP).
     */
    spawnAttack(ev) {
      if (!ev) return;
      if (!this._passesFilters(ev)) return;

      if (ev.isCanaryExfil && Number.isFinite(ev.dstLat) && Number.isFinite(ev.dstLon) && Number.isFinite(ev.exfilLat) && Number.isFinite(ev.exfilLon)) {
        const hasHarvesterHop = Number.isFinite(ev.srcLat) && Number.isFinite(ev.srcLon) &&
          (Math.abs(ev.srcLat - ev.dstLat) > 0.05 || Math.abs(ev.srcLon - ev.dstLon) > 0.05);
        if (hasHarvesterHop) {
          this._activateArcSlot(ev, ev.srcLat, ev.srcLon, ev.dstLat, ev.dstLon, {
            colorHex: '#f59e0b',
            altScale: 0.95,
            fadeDuration: 3.1,
            initialAge: 0,
            isExfilHop: false,
            c2Cc: ''
          });
        }
        this._activateArcSlot(ev, ev.dstLat, ev.dstLon, ev.exfilLat, ev.exfilLon, {
          colorHex: '#fde047',
          altScale: 1.32,
          fadeDuration: 4.5,
          initialAge: hasHarvesterHop ? -0.26 : 0,
          isExfilHop: true,
          c2Cc: ev.exfilCountryCode || ''
        });
        return;
      }

      if (!Number.isFinite(ev.srcLat) || !Number.isFinite(ev.srcLon)) return;
      if (!Number.isFinite(ev.dstLat) || !Number.isFinite(ev.dstLon)) return;

      this._activateArcSlot(ev, ev.srcLat, ev.srcLon, ev.dstLat, ev.dstLon, {
        colorHex: VECTOR_COLORS[ev.vector] || '#009bde',
        altScale: 1.0,
        fadeDuration: 2.4,
        initialAge: 0,
        isExfilHop: false,
        c2Cc: ''
      });
    }

    _activateArcSlot(ev, sLat, sLon, dLat, dLon, opts) {
      const slot = this.arcPool[this.poolCursor];
      this.poolCursor = (this.poolCursor + 1) % ARC_POOL_SIZE;

      const start = latLonToVec3(sLat, sLon, GLOBE_RADIUS + 0.6);
      const end = latLonToVec3(dLat, dLon, GLOBE_RADIUS + 0.6);
      const colorHex = (opts && opts.colorHex) || VECTOR_COLORS[ev.vector] || '#009bde';
      const altScale = (opts && opts.altScale) || 1.0;
      const isExfilHop = Boolean(opts && opts.isExfilHop);
      const initialAge = (opts && typeof opts.initialAge === 'number') ? opts.initialAge : 0;

      // Build elevated great-circle curve points
      const chordDist = start.distanceTo(end);
      const arcAltitude = clamp(chordDist * 0.28 * altScale, isExfilHop ? 24 : 16, isExfilHop ? 128 : 105);
      const startN = start.clone().normalize();
      const endN = end.clone().normalize();
      const dot = clamp(startN.dot(endN), -1, 1);
      const omega = Math.acos(dot);

      const tmp = new THREE.Vector3();
      for (let i = 0; i <= ARC_SEGMENTS; i++) {
        const t = i / ARC_SEGMENTS;
        if (omega < 0.001) {
          tmp.copy(startN);
        } else {
          const sinO = Math.sin(omega);
          const a = Math.sin((1 - t) * omega) / sinO;
          const b = Math.sin(t * omega) / sinO;
          tmp.set(
            startN.x * a + endN.x * b,
            startN.y * a + endN.y * b,
            startN.z * a + endN.z * b
          ).normalize();
        }
        const elev = GLOBE_RADIUS + 0.6 + Math.sin(t * Math.PI) * arcAltitude;
        tmp.multiplyScalar(elev);
        slot.posArray[i * 3] = tmp.x;
        slot.posArray[i * 3 + 1] = tmp.y;
        slot.posArray[i * 3 + 2] = tmp.z;
        slot.points[i] = { x: tmp.x, y: tmp.y, z: tmp.z };
      }

      const visibleNow = initialAge >= 0;
      slot.lineGeom.attributes.position.needsUpdate = true;
      slot.lineGeom.setDrawRange(0, 2);
      slot.lineMat.color.set(colorHex);
      slot.lineMat.opacity = isExfilHop ? 0.98 : 0.88;
      slot.line.visible = visibleNow;

      slot.headMat.color.set(isExfilHop ? '#fef9c3' : colorHex);
      slot.headMat.opacity = 1.0;
      const headScale = isExfilHop ? 1.55 : 1.0;
      slot.head.scale.set(headScale, headScale, headScale);
      slot.head.position.set(slot.posArray[0], slot.posArray[1], slot.posArray[2]);
      slot.head.visible = visibleNow;

      // Tangent-aligned origin marker flat on the source surface
      slot.originDot.position.copy(startN).multiplyScalar(GLOBE_RADIUS + 0.75);
      slot.originDot.quaternion.setFromUnitVectors(Z_AXIS, startN);
      slot.originMat.color.set(colorHex);
      slot.originMat.opacity = isExfilHop ? 0.96 : 0.85;
      slot.originDot.visible = visibleNow;

      // Tangent-aligned expanding impact ripple flat on the target surface
      slot.ripple.position.copy(endN).multiplyScalar(GLOBE_RADIUS + 0.85);
      slot.ripple.quaternion.setFromUnitVectors(Z_AXIS, endN);
      slot.ripple.scale.set(0.2, 0.2, 1);
      slot.rippleMat.color.set(colorHex);
      slot.rippleMat.opacity = 0;
      slot.ripple.visible = false;

      slot.active = true;
      slot.event = ev;
      slot.colorHex = colorHex;
      slot.age = initialAge;
      slot.travelDuration = clamp(0.9 + (chordDist / 400) * 1.15, 0.85, isExfilHop ? 2.25 : 2.0);
      slot.fadeDuration = (opts && opts.fadeDuration) || 2.4;
      slot.srcLat = sLat;
      slot.srcLon = sLon;
      slot.dstLat = dLat;
      slot.dstLon = dLon;
      slot.isExfilHop = isExfilHop;
      slot.c2Cc = (opts && opts.c2Cc) || '';
    }

    clearArcs() {
      for (let i = 0; i < this.arcPool.length; i++) {
        const s = this.arcPool[i];
        s.active = false;
        s.event = null;
        s.line.visible = false;
        s.head.visible = false;
        s.originDot.visible = false;
        s.ripple.visible = false;
      }
    }

    setFilters(vectorFilter, hideScanners) {
      this.vectorFilter = vectorFilter || 'all';
      this.hideScanners = Boolean(hideScanners);
      for (let i = 0; i < this.arcPool.length; i++) {
        const s = this.arcPool[i];
        if (s.active && !this._passesFilters(s.event)) {
          s.active = false;
          s.line.visible = false;
          s.head.visible = false;
          s.originDot.visible = false;
          s.ripple.visible = false;
        }
      }
    }

    setDisabledSensors(disabledSet) {
      this.disabledSensors = disabledSet instanceof Set ? new Set(disabledSet) : new Set();
      this.setSensors(this.sensors);
      for (let i = 0; i < this.arcPool.length; i++) {
        const s = this.arcPool[i];
        if (s.active && !this._passesFilters(s.event)) {
          s.active = false;
          s.line.visible = false;
          s.head.visible = false;
          s.originDot.visible = false;
          s.ripple.visible = false;
        }
      }
    }

    _passesFilters(ev) {
      if (!ev) return false;
      if (this.hideScanners && ev.isScanner) return false;
      if (this.vectorFilter !== 'all' && ev.vector !== this.vectorFilter) return false;
      if (ev.dstSensorId && this.disabledSensors.has(ev.dstSensorId)) return false;
      return true;
    }

    selectEvent(ev, shouldFocus) {
      this.selectedEvent = ev || null;
      const isExfil = Boolean(ev && ev.isCanaryExfil && Number.isFinite(ev.dstLat) && Number.isFinite(ev.exfilLat));
      const fromLat = isExfil ? ev.dstLat : (ev && ev.srcLat);
      const fromLon = isExfil ? ev.dstLon : (ev && ev.srcLon);
      const toLat = isExfil ? ev.exfilLat : (ev && ev.dstLat);
      const toLon = isExfil ? ev.exfilLon : (ev && ev.dstLon);

      if (!ev || !Number.isFinite(fromLat) || !Number.isFinite(toLat)) {
        this.selOverlay.line.visible = false;
        this.selOverlay.srcDot.visible = false;
        this.selOverlay.dstRing.visible = false;
        this.selOverlay.hop1Line.visible = false;
        this.selOverlay.hop1Dot.visible = false;
        return;
      }

      const start = latLonToVec3(fromLat, fromLon, GLOBE_RADIUS + 1.0);
      const end = latLonToVec3(toLat, toLon, GLOBE_RADIUS + 1.0);
      const startN = start.clone().normalize();
      const endN = end.clone().normalize();
      const chordDist = start.distanceTo(end);
      const arcAlt = clamp(chordDist * (isExfil ? 0.36 : 0.3), isExfil ? 26 : 20, isExfil ? 130 : 112);
      const omega = Math.acos(clamp(startN.dot(endN), -1, 1));
      const tmp = new THREE.Vector3();

      for (let i = 0; i <= ARC_SEGMENTS; i++) {
        const t = i / ARC_SEGMENTS;
        if (omega < 0.001) {
          tmp.copy(startN);
        } else {
          const sinO = Math.sin(omega);
          const a = Math.sin((1 - t) * omega) / sinO;
          const b = Math.sin(t * omega) / sinO;
          tmp.set(
            startN.x * a + endN.x * b,
            startN.y * a + endN.y * b,
            startN.z * a + endN.z * b
          ).normalize();
        }
        tmp.multiplyScalar(GLOBE_RADIUS + 1.0 + Math.sin(t * Math.PI) * arcAlt);
        this.selOverlay.posArray[i * 3] = tmp.x;
        this.selOverlay.posArray[i * 3 + 1] = tmp.y;
        this.selOverlay.posArray[i * 3 + 2] = tmp.z;
      }

      const colorHex = VECTOR_COLORS[ev.vector] || '#009bde';
      this.selOverlay.geom.attributes.position.needsUpdate = true;
      this.selOverlay.mat.color.set(colorHex);
      this.selOverlay.line.visible = true;

      this.selOverlay.srcDot.position.copy(startN).multiplyScalar(GLOBE_RADIUS + 1.1);
      this.selOverlay.srcDot.quaternion.setFromUnitVectors(Z_AXIS, startN);
      this.selOverlay.srcDot.material.color.set(colorHex);
      this.selOverlay.srcDot.visible = true;

      this.selOverlay.dstRing.position.copy(endN).multiplyScalar(GLOBE_RADIUS + 1.1);
      this.selOverlay.dstRing.quaternion.setFromUnitVectors(Z_AXIS, endN);
      this.selOverlay.dstRing.material.color.set(colorHex);
      this.selOverlay.dstRing.visible = true;

      // Render Hop 1 (Harvester -> Honeypot) alongside Hop 2 (Honeypot -> C2) when inspecting a Canary Exfil chain
      if (isExfil && Number.isFinite(ev.srcLat) && Number.isFinite(ev.srcLon)) {
        const hStart = latLonToVec3(ev.srcLat, ev.srcLon, GLOBE_RADIUS + 0.9);
        const hEnd = latLonToVec3(ev.dstLat, ev.dstLon, GLOBE_RADIUS + 0.9);
        const hStartN = hStart.clone().normalize();
        const hEndN = hEnd.clone().normalize();
        const hDist = hStart.distanceTo(hEnd);
        const hAlt = clamp(hDist * 0.25, 16, 98);
        const hOmega = Math.acos(clamp(hStartN.dot(hEndN), -1, 1));
        for (let i = 0; i <= ARC_SEGMENTS; i++) {
          const t = i / ARC_SEGMENTS;
          if (hOmega < 0.001) {
            tmp.copy(hStartN);
          } else {
            const sinO = Math.sin(hOmega);
            const a = Math.sin((1 - t) * hOmega) / sinO;
            const b = Math.sin(t * hOmega) / sinO;
            tmp.set(
              hStartN.x * a + hEndN.x * b,
              hStartN.y * a + hEndN.y * b,
              hStartN.z * a + hEndN.z * b
            ).normalize();
          }
          tmp.multiplyScalar(GLOBE_RADIUS + 0.9 + Math.sin(t * Math.PI) * hAlt);
          this.selOverlay.hop1PosArray[i * 3] = tmp.x;
          this.selOverlay.hop1PosArray[i * 3 + 1] = tmp.y;
          this.selOverlay.hop1PosArray[i * 3 + 2] = tmp.z;
        }
        this.selOverlay.hop1Geom.attributes.position.needsUpdate = true;
        this.selOverlay.hop1Line.visible = true;
        this.selOverlay.hop1Dot.position.copy(hStartN).multiplyScalar(GLOBE_RADIUS + 1.05);
        this.selOverlay.hop1Dot.quaternion.setFromUnitVectors(Z_AXIS, hStartN);
        this.selOverlay.hop1Dot.visible = true;
      } else {
        this.selOverlay.hop1Line.visible = false;
        this.selOverlay.hop1Dot.visible = false;
      }

      if (shouldFocus) {
        // Focus smoothly on midpoint between source and destination
        const midLat = (fromLat + toLat) * 0.5;
        let dLon = toLon - fromLon;
        if (dLon > 180) dLon -= 360;
        if (dLon < -180) dLon += 360;
        let midLon = fromLon + dLon * 0.5;
        if (midLon > 180) midLon -= 360;
        if (midLon < -180) midLon += 360;
        this.focusOn(midLat, midLon, 470);
      }
    }

    _getDefaultDistance3D() {
      const w = Math.max(1, (this.stageEl && this.stageEl.clientWidth) || window.innerWidth || 1024);
      const h = Math.max(1, (this.stageEl && this.stageEl.clientHeight) || window.innerHeight || 768);
      const aspect = w / h;
      if (aspect < 1) {
        return Math.round(clamp(520 / Math.max(0.68, aspect), 540, 760));
      }
      return 520;
    }

    _getMaxDistance3D() {
      const w = Math.max(1, (this.stageEl && this.stageEl.clientWidth) || window.innerWidth || 1024);
      const h = Math.max(1, (this.stageEl && this.stageEl.clientHeight) || window.innerHeight || 768);
      return (w / h) < 1 ? 860 : 720;
    }

    _worldAnglesForLatLon(lat, lon) {
      const v = latLonToVec3(lat, lon, 1);
      if (this.globeGroup) {
        v.applyQuaternion(this.globeGroup.quaternion);
      }
      v.normalize();
      return {
        yaw: Math.atan2(v.x, v.z),
        pitch: Math.asin(clamp(v.y, -1, 1))
      };
    }

    _alignGlobeToSolarVertical() {
      if (!this.globeGroup || !this.sunState) return;
      const eSun = this.sunState.dir.clone().normalize();
      // Project Earth's North Pole onto the solar terminator plane (perpendicular to eSun)
      const eUp = Y_AXIS.clone().addScaledVector(eSun, -Y_AXIS.dot(eSun));
      if (eUp.lengthSq() < 1e-6) {
        eUp.set(0, 1, 0);
      } else {
        eUp.normalize();
      }
      const eSide = new THREE.Vector3().crossVectors(eSun, eUp).normalize();
      // Rotation matrix M whose rows are [eSun, eUp, eSide] maps:
      //   eSun -> World +X (1, 0, 0) [strictly horizontal sunlight]
      //   eUp  -> World +Y (0, 1, 0) [strictly vertical day/night shadow terminator]
      //   eSide-> World +Z (0, 0, 1)
      // while Earth's North-South polar axis leans at its exact live seasonal axial tilt!
      const m = new THREE.Matrix4().makeBasis(eSun, eUp, eSide).transpose();
      this.globeGroup.quaternion.setFromRotationMatrix(m);
      this.globeGroup.updateMatrixWorld(true);

      if (this.earthMat && this.earthMat.uniforms && this.earthMat.uniforms.uSunDir) {
        this.earthMat.uniforms.uSunDir.value.set(1, 0, 0);
      }
      if (this.keyLight) {
        this.keyLight.position.set(550, 0, 0);
      }
    }

    focusOn(lat, lon, distance) {
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
      const angles = this._worldAnglesForLatLon(lat, lon);
      this.camState.targetYaw = this.camState.yaw + shortestAngleDelta(this.camState.yaw, angles.yaw);
      this.camState.targetPitch = this.axisLocked
        ? this.fixedAxisPitch
        : clamp(angles.pitch, -1.25, 1.25);
      if (distance) {
        const w = Math.max(1, (this.stageEl && this.stageEl.clientWidth) || 1024);
        const h = Math.max(1, (this.stageEl && this.stageEl.clientHeight) || 768);
        const aspectScale = (w / h) < 1 ? (1 / Math.max(0.75, w / h)) : 1;
        this.camState.targetDistance = clamp(distance * aspectScale, 220, this._getMaxDistance3D());
      }
      // Also pan 2D infinite-wrap map smoothly via shortest longitude delta
      let dLon = ((lon - this.map2dCam.targetCenterLon + 540) % 360) - 180;
      this.map2dCam.targetCenterLon += dLon;
      this.map2dCam.targetCenterLat = clamp(lat, -72, 72);
      if (this.mode === '2d' && this.map2dCam.targetZoom < 2.2) {
        this.map2dCam.targetZoom = 2.6;
      }
    }

    resetCamera() {
      const initial = this._worldAnglesForLatLon(18, -58);
      this.camState.targetYaw = this.camState.yaw + shortestAngleDelta(this.camState.yaw, initial.yaw);
      this.camState.targetPitch = 0;
      this.camState.targetDistance = this._getDefaultDistance3D();
      this.map2dCam.targetZoom = 1;
      this.map2dCam.targetCenterLon = -35;
      this.map2dCam.targetCenterLat = 18;
    }

    setAxisLock(locked) {
      this.axisLocked = Boolean(locked);
      if (this.axisLocked) {
        this.camState.targetPitch = this.fixedAxisPitch;
      }
    }

    zoomBy(delta) {
      if (this.mode === '2d') {
        const factor = delta < 0 ? 1.32 : 1 / 1.32;
        this.map2dCam.targetZoom = clamp(this.map2dCam.targetZoom * factor, 1, 10);
        return;
      }
      this.camState.targetDistance = clamp(this.camState.targetDistance + delta, 220, this._getMaxDistance3D());
    }

    setAutoRotate(enabled) {
      this.autoRotate = Boolean(enabled);
    }

    setWireframeMode(enabled) {
      this.wireframeMode = Boolean(enabled);
      if (this.earthMat && this.earthMat.uniforms) {
        this.earthMat.uniforms.uPureWireframe.value = this.wireframeMode ? 1.0 : 0.0;
        this.earthMat.uniforms.uHasSatDay.value = (!this.wireframeMode && this.hasSatDay) ? 1.0 : 0.0;
        this.earthMat.uniforms.uHasSatNight.value = (!this.wireframeMode && this.hasSatNight) ? 1.0 : 0.0;
      }
      if (this.coastMat) {
        const pal = THEME_PALETTES[this.theme];
        this.coastMat.opacity = this.wireframeMode ? 0.96 : pal.coast3dOpacity;
      }
      if (this.border3dMat) {
        this.border3dMat.opacity = this.wireframeMode ? 0.62 : 0.34;
      }
      if (this.graticuleMat) {
        const pal = THEME_PALETTES[this.theme];
        this.graticuleMat.opacity = this.wireframeMode ? 0.30 : pal.graticule3dOpacity;
      }
      if (this.wireLattice) {
        this.wireLattice.visible = this.wireframeMode;
      }
    }

    setTheme(theme) {
      this.theme = theme === 'light' ? 'light' : 'dark';
      const pal = THEME_PALETTES[this.theme];
      this._renderEarthTexture();

      if (this.coastMat) {
        this.coastMat.color.setHex(pal.coast3d);
        this.coastMat.opacity = this.wireframeMode ? 0.96 : pal.coast3dOpacity;
      }
      if (this.axisMat) {
        this.axisMat.color.setHex(pal.coast3d);
      }
      if (this.border3dMat) {
        this.border3dMat.color.setHex(pal.coast3d);
        this.border3dMat.opacity = this.wireframeMode ? 0.62 : 0.34;
      }
      if (this.wireLatticeMat) {
        this.wireLatticeMat.color.setHex(pal.graticule3d);
      }
      if (this.graticuleMat) {
        this.graticuleMat.color.setHex(pal.graticule3d);
        this.graticuleMat.opacity = pal.graticule3dOpacity;
      }
      if (this.atmoMat) {
        this.atmoMat.uniforms.uColor.value.copy(pal.atmoColor);
        this.atmoMat.uniforms.uIntensity.value = pal.atmoIntensity;
        this.atmoMat.blending = pal.atmoLightMode ? THREE.NormalBlending : THREE.AdditiveBlending;
        this.atmoMat.needsUpdate = true;
      }
      if (this.starMat) {
        this.starMat.opacity = pal.starsOpacity;
      }
      if (this.earthMat && this.earthMat.uniforms) {
        this.earthMat.uniforms.uIsLight.value = this.theme === 'light' ? 1.0 : 0.0;
        this.earthMat.uniforms.uMap.value = this.earthTexture;
      }
      this.map2dDirty = true;
    }

    setMode(mode) {
      this.mode = mode === '2d' ? '2d' : '3d';
      if (this.mode === '2d') {
        this.canvas3d.classList.add('hidden');
        this.canvas2d.classList.remove('hidden');
        this.map2dDirty = true;
      } else {
        this.canvas2d.classList.add('hidden');
        this.canvas3d.classList.remove('hidden');
      }
      this._handleResize();
    }

    _observeResize() {
      if (typeof ResizeObserver !== 'undefined') {
        this.resizeObserver = new ResizeObserver(() => {
          this._handleResize();
        });
        this.resizeObserver.observe(this.stageEl);
      } else {
        window.addEventListener('resize', () => this._handleResize());
      }
    }

    _get2DMetrics(zoomVal) {
      const w = Math.max(1, this.stageEl.clientWidth);
      const h = Math.max(1, this.stageEl.clientHeight);
      const z = zoomVal != null ? zoomVal : this.map2dCam.zoom;
      const baseW = Math.max(w, h * 2);
      const worldW = baseW * z;
      const worldH = worldW * 0.5;
      return { w, h, baseW, worldW, worldH };
    }

    _clamp2DLat(lat, worldH, viewH) {
      if (worldH <= viewH) return 0;
      const maxLatOffset = ((worldH - viewH) * 0.5 / worldH) * 180;
      return clamp(lat, -maxLatOffset, maxLatOffset);
    }

    _handleResize() {
      if (!this.stageEl || this.stageEl.clientWidth < 2 || this.stageEl.clientHeight < 2) {
        return;
      }
      const w = Math.max(1, this.stageEl.clientWidth);
      const h = Math.max(1, this.stageEl.clientHeight);

      if (this.renderer && this.camera) {
        this.camera.aspect = w / h;
        this.camera.updateProjectionMatrix();
        this.renderer.setSize(w, h, false);
      }

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.canvas2d.width = Math.round(w * dpr);
      this.canvas2d.height = Math.round(h * dpr);
      this.ctx2d.setTransform(dpr, 0, 0, dpr, 0, 0);

      this.map2dRect = { x: 0, y: 0, w, h };
    }

    _bindEvents() {
      const getPinchMetrics = () => {
        const iter = this.activePointers.values();
        const a = iter.next().value;
        const b = iter.next().value;
        if (!a || !b) return null;
        return {
          dist: Math.hypot(b.x - a.x, b.y - a.y),
          midX: (a.x + b.x) * 0.5,
          midY: (a.y + b.y) * 0.5
        };
      };

      const onPointerDown = (e) => {
        if (e.button !== 0 && e.pointerType === 'mouse') return;
        this.activePointers.set(e.pointerId, {
          x: e.clientX,
          y: e.clientY,
          type: e.pointerType || 'mouse'
        });

        if (e.target.setPointerCapture) {
          try { e.target.setPointerCapture(e.pointerId); } catch (_) {}
        }

        if (this.activePointers.size === 1) {
          this.isDragging = true;
          this.dragMoved = false;
          this.wasPinching = false;
          this.pinchLastDist = 0;
          this.pointerStart.x = e.clientX;
          this.pointerStart.y = e.clientY;
          this.pointerLast.x = e.clientX;
          this.pointerLast.y = e.clientY;
        } else if (this.activePointers.size >= 2) {
          // Enter 2-finger pinch zoom mode (3D globe & 2D vector map)
          this.isDragging = true;
          this.dragMoved = true;
          this.wasPinching = true;
          const pm = getPinchMetrics();
          if (pm) {
            this.pinchLastDist = pm.dist;
            this.pinchLastMid.x = pm.midX;
            this.pinchLastMid.y = pm.midY;
          }
          this.onHover(null, 0, 0);
        }
      };

      const onPointerMove = (e) => {
        const rect = this.stageEl.getBoundingClientRect();
        this.pointerClient.x = e.clientX - rect.left;
        this.pointerClient.y = e.clientY - rect.top;
        this.pointerClient.inside = true;
        this.pointerNdc.x = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
        this.pointerNdc.y = -((e.clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1;

        if (this.activePointers.has(e.pointerId)) {
          const ptr = this.activePointers.get(e.pointerId);
          ptr.x = e.clientX;
          ptr.y = e.clientY;
        }

        // 2-finger pinch-to-zoom (and 2D midpoint pan)
        if (this.activePointers.size >= 2) {
          const pm = getPinchMetrics();
          if (!pm) return;
          if (this.pinchLastDist > 6 && pm.dist > 6) {
            const ratio = pm.dist / this.pinchLastDist;
            if (this.mode === '3d') {
              this.camState.targetDistance = clamp(
                this.camState.targetDistance / ratio,
                220,
                this._getMaxDistance3D()
              );
            } else {
              // Smooth pinch-centered zoom + simultaneous 2-finger pan in 2D mode
              const px = pm.midX - rect.left;
              const py = pm.midY - rect.top;
              const panDx = pm.midX - this.pinchLastMid.x;
              const panDy = pm.midY - this.pinchLastMid.y;

              const oldZ = this.map2dCam.targetZoom;
              const newZ = clamp(oldZ * ratio, 1, 10);
              const mOld = this._get2DMetrics(oldZ);
              const mNew = this._get2DMetrics(newZ);

              const lonUnderPinch = this.map2dCam.targetCenterLon + ((px - panDx - mOld.w * 0.5) / mOld.worldW) * 360;
              const latUnderPinch = this.map2dCam.targetCenterLat - ((py - panDy - mOld.h * 0.5) / mOld.worldH) * 180;

              this.map2dCam.targetZoom = newZ;
              this.map2dCam.zoom = newZ;
              this.map2dCam.targetCenterLon = lonUnderPinch - ((px - mNew.w * 0.5) / mNew.worldW) * 360;
              this.map2dCam.centerLon = this.map2dCam.targetCenterLon;
              const nextLat = this._clamp2DLat(
                latUnderPinch + ((py - mNew.h * 0.5) / mNew.worldH) * 180,
                mNew.worldH,
                mNew.h
              );
              this.map2dCam.targetCenterLat = nextLat;
              this.map2dCam.centerLat = nextLat;
            }
          }
          this.pinchLastDist = pm.dist;
          this.pinchLastMid.x = pm.midX;
          this.pinchLastMid.y = pm.midY;
          return;
        }

        const dragThreshold = e.pointerType === 'touch' ? 9 : 4;

        if (this.isDragging && this.mode === '3d') {
          const dx = e.clientX - this.pointerLast.x;
          const dy = e.clientY - this.pointerLast.y;
          if (Math.hypot(e.clientX - this.pointerStart.x, e.clientY - this.pointerStart.y) > dragThreshold) {
            this.dragMoved = true;
            if (this.santaFollow) this.setSantaFollow(false, true);
          }
          const sensitivity = 0.0046 * (this.camState.distance / 520);
          this.camState.targetYaw -= dx * sensitivity;
          if (!this.axisLocked) {
            this.camState.targetPitch = clamp(this.camState.targetPitch + dy * sensitivity, -1.32, 1.32);
          }
          this.pointerLast.x = e.clientX;
          this.pointerLast.y = e.clientY;
        } else if (this.isDragging && this.mode === '2d') {
          const dx = e.clientX - this.pointerLast.x;
          const dy = e.clientY - this.pointerLast.y;
          if (Math.hypot(e.clientX - this.pointerStart.x, e.clientY - this.pointerStart.y) > dragThreshold) {
            this.dragMoved = true;
            if (this.santaFollow) this.setSantaFollow(false, true);
          }
          const m = this._get2DMetrics(this.map2dCam.zoom);
          this.map2dCam.targetCenterLon -= (dx / m.worldW) * 360;
          this.map2dCam.centerLon = this.map2dCam.targetCenterLon;
          const nextLat = this._clamp2DLat(
            this.map2dCam.targetCenterLat + (dy / m.worldH) * 180,
            m.worldH,
            m.h
          );
          this.map2dCam.targetCenterLat = nextLat;
          this.map2dCam.centerLat = nextLat;
          this.pointerLast.x = e.clientX;
          this.pointerLast.y = e.clientY;
        } else if (e.pointerType !== 'touch') {
          const now = performance.now();
          if (now - this.hoverThrottleTs > 45) {
            this.hoverThrottleTs = now;
            const hit = this._pickAtPointer(false);
            this.onHover(hit, this.pointerClient.x, this.pointerClient.y);
          }
        }
      };

      const onPointerUp = (e) => {
        const wasTracked = this.activePointers.delete(e.pointerId);
        if (!wasTracked && !this.isDragging) return;

        // If 1 finger remains after a 2-finger pinch, hand off smoothly without jumping
        if (this.activePointers.size === 1) {
          const rem = this.activePointers.values().next().value;
          this.pinchLastDist = 0;
          this.pointerLast.x = rem.x;
          this.pointerLast.y = rem.y;
          this.pointerStart.x = rem.x;
          this.pointerStart.y = rem.y;
          this.isDragging = true;
          this.dragMoved = true;
          return;
        }

        if (this.activePointers.size > 1) {
          const pm = getPinchMetrics();
          if (pm) {
            this.pinchLastDist = pm.dist;
            this.pinchLastMid.x = pm.midX;
            this.pinchLastMid.y = pm.midY;
          }
          return;
        }

        const wasTap = !this.dragMoved && !this.wasPinching && e.type !== 'pointercancel';
        this.isDragging = false;
        this.wasPinching = false;
        this.pinchLastDist = 0;

        if (wasTap) {
          const rect = this.stageEl.getBoundingClientRect();
          this.pointerClient.x = e.clientX - rect.left;
          this.pointerClient.y = e.clientY - rect.top;
          this.pointerNdc.x = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
          this.pointerNdc.y = -((e.clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1;
          const isTouch = e.pointerType === 'touch';
          const hit = this._pickAtPointer(isTouch);
          if (hit) {
            this.onSelect(hit);
          }
        }
      };

      const onPointerLeave = (e) => {
        if (e.pointerType === 'touch') return;
        this.pointerClient.inside = false;
        this.onHover(null, 0, 0);
      };

      const onWheel = (e) => {
        e.preventDefault();
        if (this.mode === '3d') {
          const step = e.deltaY * 0.42;
          this.camState.targetDistance = clamp(this.camState.targetDistance + step, 220, this._getMaxDistance3D());
          return;
        }
        // Cursor-centered smooth zoom in 2D infinite-wrap mode
        const rect = this.stageEl.getBoundingClientRect();
        const px = e.clientX - rect.left;
        const py = e.clientY - rect.top;
        const oldZ = this.map2dCam.targetZoom;
        const factor = Math.exp(-e.deltaY * 0.0018);
        const newZ = clamp(oldZ * factor, 1, 10);
        if (Math.abs(newZ - oldZ) < 0.0001) return;

        const mOld = this._get2DMetrics(oldZ);
        const mNew = this._get2DMetrics(newZ);
        const lonUnderCursor = this.map2dCam.targetCenterLon + ((px - mOld.w * 0.5) / mOld.worldW) * 360;
        const latUnderCursor = this.map2dCam.targetCenterLat - ((py - mOld.h * 0.5) / mOld.worldH) * 180;

        this.map2dCam.targetZoom = newZ;
        this.map2dCam.targetCenterLon = lonUnderCursor - ((px - mNew.w * 0.5) / mNew.worldW) * 360;
        this.map2dCam.targetCenterLat = this._clamp2DLat(
          latUnderCursor + ((py - mNew.h * 0.5) / mNew.worldH) * 180,
          mNew.worldH,
          mNew.h
        );
      };

      [this.canvas3d, this.canvas2d].forEach((canvas) => {
        canvas.addEventListener('pointerdown', onPointerDown);
        canvas.addEventListener('pointermove', onPointerMove);
        canvas.addEventListener('pointerup', onPointerUp);
        canvas.addEventListener('pointercancel', onPointerUp);
        canvas.addEventListener('pointerleave', onPointerLeave);
        canvas.addEventListener('wheel', onWheel, { passive: false });
      });
    }

    _pickAtPointer(isTouch) {
      if (this.mode === '2d') {
        return this._pick2D(this.pointerClient.x, this.pointerClient.y, isTouch);
      }

      this.raycaster.setFromCamera(this.pointerNdc, this.camera);

      // 0. Check SANTA1 live sleigh beacon first when enabled
      if (this.santaEnabled && this.santaSnap && this.santaVis && this.santaVis.group.visible) {
        const sHit = this.raycaster.intersectObject(this.santaVis.hitSphere, false);
        if (sHit.length > 0) {
          return { kind: 'santa', santa: this.santaSnap };
        }
        // Forgiving screen-space tap target on mobile touch screens
        if (isTouch) {
          const w = Math.max(1, this.stageEl.clientWidth);
          const h = Math.max(1, this.stageEl.clientHeight);
          const camDir = this.camera.position.clone().normalize();
          const worldPos = new THREE.Vector3();
          this.santaVis.hitSphere.getWorldPosition(worldPos);
          if (worldPos.clone().normalize().dot(camDir) > 0.08) {
            const proj = worldPos.project(this.camera);
            const sx = (proj.x * 0.5 + 0.5) * w;
            const sy = (-proj.y * 0.5 + 0.5) * h;
            if (Math.hypot(this.pointerClient.x - sx, this.pointerClient.y - sy) < 32) {
              return { kind: 'santa', santa: this.santaSnap };
            }
          }
        }
      }

      // 1. Check sensor beacons first
      const sensorHits = [];
      for (const vis of this.sensorVisuals.values()) {
        sensorHits.push(vis.hit);
      }
      if (sensorHits.length > 0) {
        const res = this.raycaster.intersectObjects(sensorHits, false);
        if (res.length > 0) {
          return { kind: 'sensor', sensor: res[0].object.userData.sensor };
        }
      }

      // 1b. Forgiving screen-space tap radius for front-facing sensors on touch screens
      if (isTouch && this.sensorVisuals.size > 0) {
        const w = Math.max(1, this.stageEl.clientWidth);
        const h = Math.max(1, this.stageEl.clientHeight);
        const camDir = this.camera.position.clone().normalize();
        let bestSensor = null;
        let bestDist = 28;
        const proj = new THREE.Vector3();
        const worldPos = new THREE.Vector3();
        for (const vis of this.sensorVisuals.values()) {
          vis.hit.getWorldPosition(worldPos);
          // Only pick sensors on the visible hemisphere facing the camera
          if (worldPos.clone().normalize().dot(camDir) < 0.08) continue;
          proj.copy(worldPos).project(this.camera);
          const sx = (proj.x * 0.5 + 0.5) * w;
          const sy = (-proj.y * 0.5 + 0.5) * h;
          const d = Math.hypot(this.pointerClient.x - sx, this.pointerClient.y - sy);
          if (d < bestDist) {
            bestDist = d;
            bestSensor = vis.sensor;
          }
        }
        if (bestSensor) {
          return { kind: 'sensor', sensor: bestSensor };
        }
      }

      // 2. Check active attack arc heads & origin points
      const activeHeads = [];
      for (let i = 0; i < this.arcPool.length; i++) {
        const s = this.arcPool[i];
        if (s.active && s.head.visible) {
          s.head.userData.slotEvent = s.event;
          activeHeads.push(s.head);
        }
      }
      if (activeHeads.length > 0) {
        const res = this.raycaster.intersectObjects(activeHeads, false);
        if (res.length > 0) {
          return { kind: 'event', event: res[0].object.userData.slotEvent };
        }
      }

      return null;
    }

    _get2DVisibleTiles(m) {
      const wrappedCenter = ((this.map2dCam.centerLon + 180) % 360 + 360) % 360 - 180;
      const originX = m.w * 0.5 - ((wrappedCenter + 180) / 360) * m.worldW;
      const originY = m.h * 0.5 - ((90 - this.map2dCam.centerLat) / 180) * m.worldH;
      const minTile = Math.floor(-originX / m.worldW) - 1;
      const maxTile = Math.ceil((m.w - originX) / m.worldW) + 1;
      return { originX, originY, minTile, maxTile };
    }

    _pick2D(px, py, isTouch) {
      const m = this._get2DMetrics(this.map2dCam.zoom);
      const tv = this._get2DVisibleTiles(m);
      const sensorRadius = isTouch ? 24 : 13;
      const eventRadius = isTouch ? 18 : 11;

      // 0. Check SANTA1 sleigh marker across visible wrapped tiles
      if (this.santaEnabled && this.santaSnap) {
        const santaRadius = isTouch ? 26 : 15;
        for (let t = tv.minTile; t <= tv.maxTile; t++) {
          const baseX = tv.originX + t * m.worldW;
          const sx = baseX + ((this.santaSnap.lon + 180) / 360) * m.worldW;
          const sy = tv.originY + ((90 - this.santaSnap.lat) / 180) * m.worldH;
          if (Math.hypot(px - sx, py - sy) <= santaRadius) {
            return { kind: 'santa', santa: this.santaSnap };
          }
        }
      }

      // 1. Check sensor markers across all visible wrapped copies
      for (let t = tv.minTile; t <= tv.maxTile; t++) {
        const baseX = tv.originX + t * m.worldW;
        for (let i = 0; i < this.sensors.length; i++) {
          const s = this.sensors[i];
          if (!Number.isFinite(s.lat) || !Number.isFinite(s.lon)) continue;
          const sx = baseX + ((s.lon + 180) / 360) * m.worldW;
          const sy = tv.originY + ((90 - s.lat) / 180) * m.worldH;
          if (Math.hypot(px - sx, py - sy) <= sensorRadius) {
            return { kind: 'sensor', sensor: s };
          }
        }
      }
      // 2. Check active arc source points across all visible wrapped copies
      for (let t = tv.minTile; t <= tv.maxTile; t++) {
        const baseX = tv.originX + t * m.worldW;
        for (let i = 0; i < this.arcPool.length; i++) {
          const slot = this.arcPool[i];
          if (!slot.active || !slot.event) continue;
          const sx = baseX + ((slot.srcLon + 180) / 360) * m.worldW;
          const sy = tv.originY + ((90 - slot.srcLat) / 180) * m.worldH;
          if (Math.hypot(px - sx, py - sy) <= eventRadius) {
            return { kind: 'event', event: slot.event };
          }
          if (slot.isExfilHop) {
            const dx = baseX + ((slot.dstLon + 180) / 360) * m.worldW;
            const dy = tv.originY + ((90 - slot.dstLat) / 180) * m.worldH;
            if (Math.hypot(px - dx, py - dy) <= eventRadius + 3) {
              return { kind: 'event', event: slot.event };
            }
          }
        }
      }
      return null;
    }

    _startLoop() {
      const tick = (now) => {
        if (this.destroyed) return;
        this.rafId = requestAnimationFrame(tick);
        const dt = Math.min(0.08, (now - this.lastFrameTs) / 1000);
        this.lastFrameTs = now;

        this._updateArcs(dt);
        this._updateSensors(now * 0.001);
        this._updateSanta(now * 0.001, dt);
        this._updateSolarPosition(now);

        if (this.mode === '3d') {
          this._updateCamera(dt);
          this.renderer.render(this.scene, this.camera);
        } else {
          this._update2DCamera(dt);
          this._render2D(now * 0.001);
        }
      };
      this.rafId = requestAnimationFrame(tick);
    }

    _updateCamera(dt) {
      if (this.autoRotate && !this.isDragging && !this.selectedEvent && !this.santaFollow) {
        this.camState.targetYaw += dt * 0.085;
      }
      const ease = 1 - Math.exp(-dt * 8.5);
      this.camState.yaw += (this.camState.targetYaw - this.camState.yaw) * ease;
      this.camState.pitch += (this.camState.targetPitch - this.camState.pitch) * ease;
      this.camState.distance += (this.camState.targetDistance - this.camState.distance) * ease;

      const d = this.camState.distance;
      const cosP = Math.cos(this.camState.pitch);
      this.camera.position.set(
        d * cosP * Math.sin(this.camState.yaw),
        d * Math.sin(this.camState.pitch),
        d * cosP * Math.cos(this.camState.yaw)
      );
      this.camera.lookAt(0, 0, 0);
    }

    _updateSensors(timeSec) {
      for (const vis of this.sensorVisuals.values()) {
        const isMuted = vis.sensor && this.disabledSensors.has(vis.sensor.id);
        if (isMuted) {
          vis.halo.scale.set(1.0, 1.0, 1);
          vis.halo.material.opacity = 0.22;
          continue;
        }
        const isStaged = vis.sensor && vis.sensor.status === 'staged';
        const speed = isStaged ? 0.55 : 0.85;
        const pulse = (timeSec * speed + vis.phase) % 1;
        const scale = 1.0 + pulse * (isStaged ? 2.0 : 2.4);
        vis.halo.scale.set(scale, scale, 1);
        vis.halo.material.opacity = (1 - pulse) * (isStaged ? 0.88 : 0.78);
      }
      if (this.selOverlay && this.selOverlay.dstRing.visible) {
        const s = 1.0 + Math.sin(timeSec * 5) * 0.2;
        this.selOverlay.dstRing.scale.set(s, s, 1);
      }
    }

    _updateSanta(timeSec) {
      if (!this.santaEnabled || !this.santaVis || !global.SantaTracker || !global.SantaSleighModel) return;
      const vis = this.santaVis;

      // Sample continuous 60 FPS UTC trajectory so the sleigh & reindeer glide smoothly
      const snap = global.SantaTracker.getSnapshot(Date.now(), true);
      this.santaSnap = snap;
      vis.group.visible = true;

      const stops = global.SantaTracker.STOPS;
      const lastIdx = clamp(snap.lastVisitedIdx || 0, 0, stops.length - 1);
      const sleighArcLen = vis.rail.stopFloatToArcLen(snap.stopFloat || 0);
      vis.sleighArcLen = sleighArcLen;

      // Normalize camera distance by portrait aspect factor so mobile closeups match desktop framing & label fade
      const sw = Math.max(1, (this.stageEl && this.stageEl.clientWidth) || 1024);
      const sh = Math.max(1, (this.stageEl && this.stageEl.clientHeight) || 768);
      const aspectScale = (sw / sh) < 1 ? (1 / Math.max(0.75, sw / sh)) : 1;
      const effectiveDist = this.camState.distance / aspectScale;

      // Adaptive model scale: clearly visible from full-globe view (520), detailed & crisp in sleigh closeup (220..275)
      const modelScale = clamp((effectiveDist - 192) / 64, 0.50, 1.55);

      // Animate & orient the 3D Santa sleigh + 8 galloping reindeer + Rudolph convoy along the spline
      const pose = global.SantaSleighModel.updateConvoy3D(
        vis.convoy,
        vis.rail,
        sleighArcLen,
        modelScale,
        timeSec
      );

      // Reveal ONLY Santa's path so far (unspooling continuously from under the sleigh; zero upcoming path shown)
      const sleighSampleIdx = Math.floor(vis.rail.sampleIndexFloatFromArcLen(sleighArcLen));
      if (vis.dirtyTipIdx >= 0 && vis.dirtyTipIdx < vis.rail.totalSamples) {
        const orig = vis.rail.points[vis.dirtyTipIdx];
        vis.pastVerts[vis.dirtyTipIdx * 3] = orig.x;
        vis.pastVerts[vis.dirtyTipIdx * 3 + 1] = orig.y;
        vis.pastVerts[vis.dirtyTipIdx * 3 + 2] = orig.z;
      }
      const tipIdx = sleighSampleIdx + 1;
      if (pose && tipIdx <= vis.rail.totalSamples) {
        vis.pastVerts[tipIdx * 3] = pose.sleighSample.pos.x;
        vis.pastVerts[tipIdx * 3 + 1] = pose.sleighSample.pos.y;
        vis.pastVerts[tipIdx * 3 + 2] = pose.sleighSample.pos.z;
        vis.dirtyTipIdx = tipIdx;
        vis.pastPosAttr.needsUpdate = true;
        vis.pastGeom.setDrawRange(0, tipIdx + 1);
      } else {
        vis.pastGeom.setDrawRange(0, Math.min(vis.rail.totalSamples, sleighSampleIdx + 1));
      }

      // Reveal visited city markers only up to `lastIdx`
      vis.visitedStopsGeom.setDrawRange(0, lastIdx + 1);

      if (pose) {
        vis.focusLat = pose.focusLat;
        vis.focusLon = pose.focusLon;

        const tagOpacity = clamp((effectiveDist - 295) / 55, 0, 0.96);
        vis.tagSprite.visible = tagOpacity > 0.02;
        if (vis.tagSprite.visible) {
          const tagScale = 15.0 * modelScale;
          vis.tagSprite.scale.set(tagScale, tagScale * 0.25, 1);
          vis.tagSprite.position
            .copy(pose.sleighSample.pos)
            .addScaledVector(pose.sleighSample.up, 4.2 * modelScale);
          vis.tagMat.opacity = tagOpacity;
        }

        vis.hitSphere.position
          .copy(pose.sleighSample.pos)
          .lerp(pose.rudolphSample.pos, 0.45);
        vis.hitSphere.scale.setScalar(clamp(modelScale, 0.65, 1.45));
      }

      if (this.santaFollow && !this.isDragging) {
        const fLat = vis.focusLat || snap.lat;
        const fLon = vis.focusLon || snap.lon;
        if (this.mode === '3d') {
          const angles = this._worldAnglesForLatLon(fLat, fLon);
          this.camState.targetYaw = this.camState.yaw + shortestAngleDelta(this.camState.yaw, angles.yaw);
          if (!this.axisLocked) {
            this.camState.targetPitch = clamp(angles.pitch, -1.22, 1.22);
          }
        } else {
          const dLon = ((fLon - this.map2dCam.targetCenterLon + 540) % 360) - 180;
          this.map2dCam.targetCenterLon += dLon;
          this.map2dCam.targetCenterLat = clamp(fLat, -72, 72);
        }
      }
    }

    _updateArcs(dt) {
      let active = 0;
      for (let i = 0; i < this.arcPool.length; i++) {
        const s = this.arcPool[i];
        if (!s.active) continue;

        s.age += dt;
        if (s.age < 0) {
          s.line.visible = false;
          s.head.visible = false;
          s.originDot.visible = false;
          s.ripple.visible = false;
          continue;
        }
        const totalLife = s.travelDuration + s.fadeDuration;
        if (s.age >= totalLife) {
          s.active = false;
          s.line.visible = false;
          s.head.visible = false;
          s.originDot.visible = false;
          s.ripple.visible = false;
          continue;
        }

        active++;
        const travelP = clamp(s.age / s.travelDuration, 0, 1);

        if (travelP < 1) {
          const headIdx = Math.max(1, Math.floor(travelP * ARC_SEGMENTS));
          const tailLen = s.isExfilHop ? 38 : 28;
          const tailIdx = Math.max(0, headIdx - tailLen);
          s.lineGeom.setDrawRange(tailIdx, headIdx - tailIdx + 1);
          s.lineMat.opacity = s.isExfilHop ? 0.98 : 0.88;
          s.line.visible = true;

          const pt = s.points[headIdx];
          if (pt) {
            s.head.position.set(pt.x, pt.y, pt.z);
          }
          s.head.visible = true;
          s.headMat.opacity = 1.0;
          s.originDot.visible = true;
          s.originMat.opacity = (s.isExfilHop ? 0.96 : 0.85) * (1 - travelP * 0.35);
          s.ripple.visible = false;
        } else {
          // Impact phase: tangent-aligned surface ripple expands cleanly & arc fades
          const fadeP = clamp((s.age - s.travelDuration) / s.fadeDuration, 0, 1);
          s.lineGeom.setDrawRange(0, ARC_SEGMENTS + 1);
          s.lineMat.opacity = (1 - fadeP) * (s.isExfilHop ? 0.78 : 0.55);
          s.line.visible = true;
          s.head.visible = false;
          s.originDot.visible = true;
          s.originMat.opacity = (1 - fadeP) * (s.isExfilHop ? 0.7 : 0.5);

          const rippleP = clamp(fadeP * (s.isExfilHop ? 1.15 : 1.45), 0, 1);
          if (rippleP < 1) {
            s.ripple.visible = true;
            const sc = 0.4 + rippleP * (s.isExfilHop ? 5.6 : 4.2);
            s.ripple.scale.set(sc, sc, 1);
            s.rippleMat.opacity = (1 - rippleP) * (s.isExfilHop ? 0.98 : 0.92);
          } else {
            s.ripple.visible = false;
          }
        }
      }

      this.activeArcCount = active;
      if (active !== this.lastArcCountReport) {
        this.lastArcCountReport = active;
        this.onActiveCountChange(active);
      }
    }

    _updateSolarPosition(nowMs) {
      if (!this.sunState) return;
      if (nowMs - this.sunState.lastUpdateMs < 5000) return;
      this.sunState.lastUpdateMs = nowMs;
      const sun = getSubsolarLatLon(new Date());
      this.sunState.lat = sun.lat;
      this.sunState.lon = sun.lon;
      latLonToVec3(sun.lat, sun.lon, 1, this.sunState.dir).normalize();
      this._alignGlobeToSolarVertical();
    }

    _update2DCamera(dt) {
      const ease = 1 - Math.exp(-dt * 12);
      this.map2dCam.zoom += (this.map2dCam.targetZoom - this.map2dCam.zoom) * ease;
      this.map2dCam.centerLon += (this.map2dCam.targetCenterLon - this.map2dCam.centerLon) * ease;
      const m = this._get2DMetrics(this.map2dCam.zoom);
      this.map2dCam.targetCenterLat = this._clamp2DLat(this.map2dCam.targetCenterLat, m.worldH, m.h);
      this.map2dCam.centerLat += (this.map2dCam.targetCenterLat - this.map2dCam.centerLat) * ease;
      this.map2dCam.centerLat = this._clamp2DLat(this.map2dCam.centerLat, m.worldH, m.h);
    }

    _rebuildMap2DBase() {
      const W = 2048;
      const H = 1024;
      this.map2dOffscreen.width = W;
      this.map2dOffscreen.height = H;
      const ctx = this.map2dOffscreen.getContext('2d');
      ctx.setTransform(1, 0, 0, 1, 0, 0);

      const pal = THEME_PALETTES[this.theme];
      ctx.fillStyle = pal.map2dOcean;
      ctx.fillRect(0, 0, W, H);

      // Graticules (seamless across +/-180)
      ctx.strokeStyle = pal.map2dGrid;
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      for (let lon = -180; lon < 180; lon += 30) {
        const x = ((lon + 180) / 360) * W;
        ctx.moveTo(x, 0);
        ctx.lineTo(x, H);
      }
      for (let lat = -60; lat <= 60; lat += 30) {
        const y = ((90 - lat) / 180) * H;
        ctx.moveTo(0, y);
        ctx.lineTo(W, y);
      }
      ctx.stroke();

      if (this.landGeo) {
        ctx.fillStyle = pal.map2dLand;
        ctx.strokeStyle = pal.map2dCoast;
        ctx.lineWidth = 1.4;
        ctx.lineJoin = 'round';
        this._traceGeoFeature(ctx, this.landGeo, W, H, true, true);
      }
      if (this.bordersGeo) {
        ctx.strokeStyle = pal.map2dBorder;
        ctx.lineWidth = 0.9;
        ctx.beginPath();
        this._traceMultiLineString(ctx, this.bordersGeo.coordinates, W, H);
        ctx.stroke();
      }

      this.map2dDirty = false;
    }

    _render2D(timeSec) {
      const ctx = this.ctx2d;
      const pal = THEME_PALETTES[this.theme];
      const m = this._get2DMetrics(this.map2dCam.zoom);
      const tv = this._get2DVisibleTiles(m);

      // 1. Crisp vector ocean background
      ctx.fillStyle = pal.map2dOcean;
      ctx.fillRect(0, 0, m.w, m.h);

      // 2. Live infinite-resolution vector wireframe geography per visible tile (100% crisp at any zoom)
      const gridStep = this.map2dCam.zoom >= 7 ? 2 : (this.map2dCam.zoom >= 4 ? 5 : (this.map2dCam.zoom >= 2 ? 15 : 30));

      for (let t = tv.minTile; t <= tv.maxTile; t++) {
        const tileX = tv.originX + t * m.worldW;
        if (tileX + m.worldW < 0 || tileX > m.w) continue;

        ctx.save();
        ctx.translate(tileX, tv.originY);

        // Adaptive crisp vector wireframe graticules
        ctx.strokeStyle = pal.map2dGrid;
        ctx.lineWidth = 0.8;
        ctx.beginPath();
        for (let lon = -180; lon < 180; lon += gridStep) {
          const x = ((lon + 180) / 360) * m.worldW;
          if (tileX + x < -2 || tileX + x > m.w + 2) continue;
          ctx.moveTo(x, 0);
          ctx.lineTo(x, m.worldH);
        }
        for (let lat = -90 + gridStep; lat < 90; lat += gridStep) {
          const y = ((90 - lat) / 180) * m.worldH;
          if (tv.originY + y < -2 || tv.originY + y > m.h + 2) continue;
          ctx.moveTo(0, y);
          ctx.lineTo(m.worldW, y);
        }
        ctx.stroke();

        // Crisp vector landmasses (pure mathematical polygon paths — zero raster pixels)
        if (this.landGeo) {
          ctx.fillStyle = pal.map2dLand;
          this._traceGeoFeature(ctx, this.landGeo, m.worldW, m.worldH, true, false);
        }
        ctx.restore();
      }

      // 3. Real-time astronomical Day/Night vector terminator shade (100% vector, zero raster blur)
      if (this.sunState) {
        const sunLat = this.sunState.lat;
        const sunLon = this.sunState.lon;
        const tanDecl = Math.tan((Math.abs(sunLat) < 0.05 ? 0.05 : sunLat) * (Math.PI / 180));
        const nightPoleY = sunLat >= 0 ? tv.originY + m.worldH : tv.originY;

        for (let t = tv.minTile; t <= tv.maxTile; t++) {
          const baseX = tv.originX + t * m.worldW;
          if (baseX + m.worldW < 0 || baseX > m.w) continue;

          ctx.save();
          ctx.beginPath();
          for (let deg = -180; deg <= 180; deg += 2) {
            const termLat = Math.atan(-Math.cos((deg - sunLon) * (Math.PI / 180)) / tanDecl) * (180 / Math.PI);
            const tx = baseX + ((deg + 180) / 360) * m.worldW;
            const ty = tv.originY + ((90 - termLat) / 180) * m.worldH;
            if (deg === -180) ctx.moveTo(tx, ty);
            else ctx.lineTo(tx, ty);
          }
          ctx.lineTo(baseX + m.worldW, nightPoleY);
          ctx.lineTo(baseX, nightPoleY);
          ctx.closePath();

          ctx.fillStyle = this.theme === 'light' ? 'rgba(10, 22, 44, 0.30)' : 'rgba(1, 5, 14, 0.50)';
          ctx.fill();

          // Glowing golden-amber twilight curve along sunrise/sunset line
          ctx.beginPath();
          for (let deg = -180; deg <= 180; deg += 2) {
            const termLat = Math.atan(-Math.cos((deg - sunLon) * (Math.PI / 180)) / tanDecl) * (180 / Math.PI);
            const tx = baseX + ((deg + 180) / 360) * m.worldW;
            const ty = tv.originY + ((90 - termLat) / 180) * m.worldH;
            if (deg === -180) ctx.moveTo(tx, ty);
            else ctx.lineTo(tx, ty);
          }
          ctx.strokeStyle = 'rgba(245, 130, 32, 0.52)';
          ctx.lineWidth = 1.5;
          ctx.stroke();

          // Subsolar point indicator
          const sunX = baseX + ((sunLon + 180) / 360) * m.worldW;
          const sunY = tv.originY + ((90 - sunLat) / 180) * m.worldH;
          if (sunX >= -20 && sunX <= m.w + 20) {
            ctx.fillStyle = 'rgba(255, 196, 77, 0.92)';
            ctx.beginPath();
            ctx.arc(sunX, sunY, 3.5, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = 'rgba(255, 196, 77, 0.35)';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.arc(sunX, sunY, 7.5, 0, Math.PI * 2);
            ctx.stroke();
          }
          ctx.restore();
        }
      }

      // 4. Razor-sharp infinite-zoom vector coastlines & country borders layered cleanly on top
      for (let t = tv.minTile; t <= tv.maxTile; t++) {
        const tileX = tv.originX + t * m.worldW;
        if (tileX + m.worldW < 0 || tileX > m.w) continue;
        ctx.save();
        ctx.translate(tileX, tv.originY);
        if (this.bordersGeo) {
          ctx.strokeStyle = pal.map2dBorder;
          ctx.lineWidth = 0.7;
          ctx.beginPath();
          this._traceMultiLineString(ctx, this.bordersGeo.coordinates, m.worldW, m.worldH);
          ctx.stroke();
        }
        if (this.landGeo) {
          ctx.strokeStyle = pal.map2dCoast;
          ctx.lineWidth = 1.05;
          ctx.lineJoin = 'round';
          this._traceGeoFeature(ctx, this.landGeo, m.worldW, m.worldH, false, true);
        }
        ctx.restore();
      }

      const toXY = (baseX, lat, lon) => ({
        x: baseX + ((lon + 180) / 360) * m.worldW,
        y: tv.originY + ((90 - lat) / 180) * m.worldH
      });

      const shortestDstLon = (srcLon, dstLon) => {
        let dLon = dstLon - srcLon;
        if (dLon > 180) dLon -= 360;
        if (dLon < -180) dLon += 360;
        return srcLon + dLon;
      };

      // Draw active arcs (shortest wrap path across every visible tile copy)
      for (let t = tv.minTile; t <= tv.maxTile; t++) {
        const baseX = tv.originX + t * m.worldW;
        for (let i = 0; i < this.arcPool.length; i++) {
          const s = this.arcPool[i];
          if (!s.active || s.age < 0) continue;
          const adjDstLon = shortestDstLon(s.srcLon, s.dstLon);
          const p0 = toXY(baseX, s.srcLat, s.srcLon);
          const p2 = toXY(baseX, s.dstLat, adjDstLon);
          if (Math.max(p0.x, p2.x) < -120 || Math.min(p0.x, p2.x) > m.w + 120) continue;

          const mx = (p0.x + p2.x) * 0.5;
          const dist = Math.hypot(p2.x - p0.x, p2.y - p0.y);
          const my = (p0.y + p2.y) * 0.5 - clamp(dist * (s.isExfilHop ? 0.28 : 0.22), 14, 136);

          const travelP = clamp(s.age / s.travelDuration, 0, 1);
          const fadeP = travelP >= 1 ? clamp((s.age - s.travelDuration) / s.fadeDuration, 0, 1) : 0;

          ctx.save();
          ctx.strokeStyle = s.colorHex;
          ctx.globalAlpha = travelP < 1 ? (s.isExfilHop ? 0.98 : 0.85) : (1 - fadeP) * (s.isExfilHop ? 0.72 : 0.45);
          const baseLw = clamp(1.35 * Math.sqrt(this.map2dCam.zoom), 1.35, 2.4);
          ctx.lineWidth = s.isExfilHop ? baseLw * 1.45 : baseLw;
          ctx.beginPath();
          ctx.moveTo(p0.x, p0.y);
          ctx.quadraticCurveTo(mx, my, p2.x, p2.y);
          ctx.stroke();

          ctx.fillStyle = s.colorHex;
          ctx.beginPath();
          ctx.arc(p0.x, p0.y, s.isExfilHop ? 3.3 : 2.6, 0, Math.PI * 2);
          ctx.fill();

          if (travelP < 1) {
            const omt = 1 - travelP;
            const hx = omt * omt * p0.x + 2 * omt * travelP * mx + travelP * travelP * p2.x;
            const hy = omt * omt * p0.y + 2 * omt * travelP * my + travelP * travelP * p2.y;
            ctx.globalAlpha = 1;
            ctx.fillStyle = s.isExfilHop ? '#fef08a' : '#ffffff';
            ctx.beginPath();
            ctx.arc(hx, hy, s.isExfilHop ? 4.2 : 3.1, 0, Math.PI * 2);
            ctx.fill();
          } else {
            const ripP = clamp(fadeP * (s.isExfilHop ? 1.1 : 1.4), 0, 1);
            if (ripP < 1) {
              ctx.globalAlpha = (1 - ripP) * 0.95;
              ctx.strokeStyle = s.colorHex;
              ctx.lineWidth = s.isExfilHop ? 2.1 : 1.6;
              ctx.beginPath();
              ctx.arc(p2.x, p2.y, 3.5 + ripP * (s.isExfilHop ? 25 : 18), 0, Math.PI * 2);
              ctx.stroke();
            }
            if (s.isExfilHop && fadeP < 0.88) {
              ctx.globalAlpha = (1 - fadeP / 0.88) * 0.95;
              ctx.fillStyle = '#fde047';
              ctx.beginPath();
              ctx.arc(p2.x, p2.y, 3.8, 0, Math.PI * 2);
              ctx.fill();
              ctx.font = '700 10px -apple-system, BlinkMacSystemFont, sans-serif';
              ctx.fillText('C2 EXFIL' + (s.c2Cc ? ' [' + s.c2Cc + ']' : ''), p2.x + 8, p2.y - 6);
            }
          }
          ctx.restore();
        }
      }

      // Draw selected event trajectory across visible tiles
      if (this.selectedEvent) {
        const ev = this.selectedEvent;
        const isExfil = Boolean(ev.isCanaryExfil && Number.isFinite(ev.dstLat) && Number.isFinite(ev.exfilLat));
        const fromLat = isExfil ? ev.dstLat : ev.srcLat;
        const fromLon = isExfil ? ev.dstLon : ev.srcLon;
        const toLat = isExfil ? ev.exfilLat : ev.dstLat;
        const toLon = isExfil ? ev.exfilLon : ev.dstLon;
        if (Number.isFinite(fromLat) && Number.isFinite(toLat)) {
          const adjDstLon = shortestDstLon(fromLon, toLon);
          const col = VECTOR_COLORS[ev.vector] || '#009bde';
          for (let t = tv.minTile; t <= tv.maxTile; t++) {
            const baseX = tv.originX + t * m.worldW;
            const p0 = toXY(baseX, fromLat, fromLon);
            const p2 = toXY(baseX, toLat, adjDstLon);
            if (Math.max(p0.x, p2.x) < -120 || Math.min(p0.x, p2.x) > m.w + 120) continue;

            const mx = (p0.x + p2.x) * 0.5;
            const dist = Math.hypot(p2.x - p0.x, p2.y - p0.y);
            const my = (p0.y + p2.y) * 0.5 - clamp(dist * 0.24, 18, 125);

            ctx.save();
            // Draw Hop 1 (Harvester -> Honeypot) dashed amber line for Canary Exfil chains
            if (isExfil && Number.isFinite(ev.srcLat) && Number.isFinite(ev.srcLon)) {
              const adjHpLon = shortestDstLon(ev.srcLon, ev.dstLon);
              const h0 = toXY(baseX, ev.srcLat, ev.srcLon);
              const h2 = toXY(baseX, ev.dstLat, adjHpLon);
              const hmx = (h0.x + h2.x) * 0.5;
              const hDist = Math.hypot(h2.x - h0.x, h2.y - h0.y);
              const hmy = (h0.y + h2.y) * 0.5 - clamp(hDist * 0.19, 14, 96);
              ctx.strokeStyle = '#f59e0b';
              ctx.lineWidth = 2.0;
              ctx.setLineDash([5, 4]);
              ctx.beginPath();
              ctx.moveTo(h0.x, h0.y);
              ctx.quadraticCurveTo(hmx, hmy, h2.x, h2.y);
              ctx.stroke();
              ctx.setLineDash([]);

              ctx.fillStyle = '#f59e0b';
              ctx.beginPath();
              ctx.arc(h0.x, h0.y, 4.0, 0, Math.PI * 2);
              ctx.fill();
              if (ev.crossIp || Math.hypot(h0.x - p2.x, h0.y - p2.y) > 22) {
                ctx.font = '700 10px -apple-system, BlinkMacSystemFont, sans-serif';
                ctx.fillText('1. HARVEST' + (ev.srcCountryCode ? ' [' + ev.srcCountryCode + ']' : ''), h0.x + 7, h0.y + 13);
              }
            }

            ctx.strokeStyle = col;
            ctx.lineWidth = isExfil ? 2.9 : 2.5;
            ctx.beginPath();
            ctx.moveTo(p0.x, p0.y);
            ctx.quadraticCurveTo(mx, my, p2.x, p2.y);
            ctx.stroke();

            ctx.fillStyle = col;
            ctx.beginPath();
            ctx.arc(isExfil ? p2.x : p0.x, isExfil ? p2.y : p0.y, 4.8, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = '#ffffff';
            ctx.lineWidth = 1.5;
            ctx.stroke();
            if (isExfil) {
              ctx.fillStyle = '#fde047';
              ctx.font = '700 10.5px -apple-system, BlinkMacSystemFont, sans-serif';
              const stepPrefix = ev.crossIp ? '2. C2 EXFIL' : 'C2 EXFIL';
              ctx.fillText(stepPrefix + (ev.exfilCountryCode ? ' [' + ev.exfilCountryCode + ']' : ''), p2.x + 8, p2.y - 6);
            }
            ctx.restore();
          }
        }
      }

      // Draw sensor beacons across visible wrapped tiles
      for (let t = tv.minTile; t <= tv.maxTile; t++) {
        const baseX = tv.originX + t * m.worldW;
        for (let i = 0; i < this.sensors.length; i++) {
          const s = this.sensors[i];
          if (!Number.isFinite(s.lat) || !Number.isFinite(s.lon)) continue;
          const p = toXY(baseX, s.lat, s.lon);
          if (p.x < -120 || p.x > m.w + 120) continue;

          const isMuted = this.disabledSensors.has(s.id);
          const isStaged = s.status === 'staged';
          const col = isStaged
            ? '#facc15'
            : (isMuted ? '#475569' : (s.status === 'online' ? '#10b981' : (s.status === 'degraded' ? '#f59e0b' : '#64748b')));
          const pulse = (timeSec * (isStaged ? 0.55 : 0.85) + i * 0.37) % 1;

          ctx.save();
          if (!isMuted) {
            ctx.strokeStyle = col;
            ctx.globalAlpha = (1 - pulse) * 0.85;
            ctx.lineWidth = 1.5;
            if (isStaged) ctx.setLineDash([3, 2]);
            ctx.beginPath();
            ctx.arc(p.x, p.y, 4 + pulse * 13, 0, Math.PI * 2);
            ctx.stroke();
            ctx.setLineDash([]);
          }

          ctx.globalAlpha = 1;
          ctx.fillStyle = col;
          ctx.beginPath();
          ctx.arc(p.x, p.y, isStaged ? 4.2 : 4, 0, Math.PI * 2);
          ctx.fill();

          ctx.fillStyle = isStaged ? '#fde047' : pal.sensorLabel;
          ctx.font = '600 10px -apple-system, BlinkMacSystemFont, sans-serif';
          const labelTxt = (s.name || s.region || s.id) + (isStaged ? ' [STAGED]' : (isMuted ? ' [OFF]' : ''));
          ctx.fillText(labelTxt, p.x + 8, p.y + 3);
          ctx.restore();
        }
      }

      // Draw SANTA1 // NORAD-Track 2D path-so-far + articulated Sleigh, Reindeer & Rudolph convoy
      if (this.santaEnabled && this.santaSnap && this.santaVis && global.SantaTracker && global.SantaSleighModel) {
        const snap = this.santaSnap;
        const vis = this.santaVis;
        const rail = vis.rail;
        const stops = global.SantaTracker.STOPS;
        const lastIdx = clamp(snap.lastVisitedIdx || 0, 0, stops.length - 1);
        const splitSample = Math.floor(rail.sampleIndexFloatFromArcLen(vis.sleighArcLen));
        const liveSample = rail.sampleAtArcLen(vis.sleighArcLen);

        for (let t = tv.minTile; t <= tv.maxTile; t++) {
          const baseX = tv.originX + t * m.worldW;
          if (baseX + m.worldW < -180 || baseX > m.w + 180) continue;

          ctx.save();

          // 1. Completed crimson path so far behind Santa's sleigh (zero upcoming route revealed ahead)
          if (splitSample >= 1) {
            ctx.strokeStyle = 'rgba(239, 68, 68, 0.78)';
            ctx.lineWidth = 1.75;
            ctx.beginPath();
            for (let k = 0; k < splitSample; k += 2) {
              const kNext = Math.min(splitSample, k + 2);
              const latA = rail.lats[k];
              const lonA = rail.lons[k];
              const latB = rail.lats[kNext];
              const lonB = shortestDstLon(lonA, rail.lons[kNext]);
              if (Math.abs(lonB - lonA) > 90) continue;
              const pA = toXY(baseX, latA, lonA);
              const pB = toXY(baseX, latB, lonB);
              if (Math.max(pA.x, pB.x) < -80 || Math.min(pA.x, pB.x) > m.w + 80) continue;
              ctx.moveTo(pA.x, pA.y);
              ctx.lineTo(pB.x, pB.y);
            }
            // Connect exact last sample smoothly to live sleigh position
            const lastLat = rail.lats[splitSample];
            const lastLon = rail.lons[splitSample];
            const liveLon = shortestDstLon(lastLon, liveSample.lon);
            if (Math.abs(liveLon - lastLon) <= 90) {
              const pLast = toXY(baseX, lastLat, lastLon);
              const pLive = toXY(baseX, liveSample.lat, liveLon);
              ctx.moveTo(pLast.x, pLast.y);
              ctx.lineTo(pLive.x, pLive.y);
            }
            ctx.stroke();
          }

          // 2. Visited city pins only (revealed as Santa clears each stop)
          ctx.fillStyle = 'rgba(56, 189, 248, 0.82)';
          for (let i = 0; i <= lastIdx; i += 2) {
            const p = toXY(baseX, stops[i].lat, stops[i].lon);
            if (p.x < -16 || p.x > m.w + 16) continue;
            ctx.beginPath();
            ctx.arc(p.x, p.y, 1.8, 0, Math.PI * 2);
            ctx.fill();
          }

          // 3. Articulated 2D Sleigh + 8 Reindeer + Rudolph glowing red-nose lead
          const ps = toXY(baseX, snap.lat, snap.lon);
          if (ps.x >= -180 && ps.x <= m.w + 180) {
            const destShort = snap.prevStop ? snap.prevStop.city : 'LIVE';
            global.SantaSleighModel.drawConvoy2D(
              ctx,
              rail,
              vis.sleighArcLen,
              toXY,
              shortestDstLon,
              baseX,
              this.map2dCam.zoom,
              timeSec,
              this.theme,
              destShort
            );
          }
          ctx.restore();
        }
      }
    }
  }

  EarthRenderer.VECTOR_COLORS = VECTOR_COLORS;
  global.EarthRenderer = EarthRenderer;
})(window);
