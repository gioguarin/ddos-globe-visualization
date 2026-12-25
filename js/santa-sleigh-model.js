/* ============================================================================
   js/santa-sleigh-model.js - 3D & 2D Articulated Santa Sleigh + Reindeer Convoy
   - Centripetal Catmull-Rom 3D spherical route rail through all 420 waypoints
   - Sculpted Three.js 3D crimson/gold curled-runner sleigh, gift sack & Santa
   - 8 articulated galloping reindeer in 4 pairs + Rudolph leading with red nose
   - Dynamic golden reins & stardust wake riding smoothly along the laid-out path
   ============================================================================ */
(function (global) {
  'use strict';

  const RAIL_SUBDIVS = 8;

  function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }

  /**
   * Inverse of EarthRenderer's latLonToVec3:
   *   x = -R * sin(theta) * cos(phi)
   *   y =  R * cos(theta)
   *   z =  R * sin(theta) * sin(phi)
   * where theta = (90 - lat) * pi/180, phi = (lon + 180) * pi/180.
   */
  function vec3ToLatLon(v) {
    const r = Math.max(1e-6, v.length());
    const lat = 90 - Math.acos(clamp(v.y / r, -1, 1)) * (180 / Math.PI);
    let phiDeg = Math.atan2(v.z, -v.x) * (180 / Math.PI);
    if (phiDeg < 0) phiDeg += 360;
    let lon = phiDeg - 180;
    if (lon > 180) lon -= 360;
    if (lon < -180) lon += 360;
    return { lat: lat, lon: lon };
  }

  /**
   * Centripetal Catmull-Rom evaluation in 3D (alpha = 0.5 prevents loops/overshoot
   * when consecutive cities have uneven spacing).
   */
  function evalCentripetalCatmullRom(p0, p1, p2, p3, t, out) {
    const d01 = Math.max(1e-3, Math.sqrt(p0.distanceToSquared(p1)));
    const d12 = Math.max(1e-3, Math.sqrt(p1.distanceToSquared(p2)));
    const d23 = Math.max(1e-3, Math.sqrt(p2.distanceToSquared(p3)));

    const t0 = 0;
    const t1 = t0 + Math.sqrt(d01);
    const t2 = t1 + Math.sqrt(d12);
    const t3 = t2 + Math.sqrt(d23);
    const u = t1 + (t2 - t1) * t;

    const lerpVec = function (a, b, ta, tb, tu, dst) {
      const denom = Math.max(1e-6, tb - ta);
      const w = (tu - ta) / denom;
      dst.set(
        a.x + (b.x - a.x) * w,
        a.y + (b.y - a.y) * w,
        a.z + (b.z - a.z) * w
      );
      return dst;
    };

    const A1 = lerpVec(p0, p1, t0, t1, u, new THREE.Vector3());
    const A2 = lerpVec(p1, p2, t1, t2, u, new THREE.Vector3());
    const A3 = lerpVec(p2, p3, t2, t3, u, new THREE.Vector3());
    const B1 = lerpVec(A1, A2, t0, t2, u, new THREE.Vector3());
    const B2 = lerpVec(A2, A3, t1, t3, u, new THREE.Vector3());
    return lerpVec(B1, B2, t1, t2, u, out);
  }

  /**
   * Precompute a smooth 3D spherical rail across all 420 stops so the laid-out
   * path line and the articulated Rudolph -> Reindeer -> Sleigh convoy share
   * the exact same continuous curve.
   */
  function createRouteRail(stops, latLonToVec3, baseRadius) {
    const n = stops.length;
    const ctrl = new Array(n);
    for (let i = 0; i < n; i++) {
      ctrl[i] = latLonToVec3(stops[i].lat, stops[i].lon, 1).normalize();
    }

    const totalSamples = (n - 1) * RAIL_SUBDIVS + 1;
    const points = new Array(totalSamples);
    const normals = new Array(totalSamples);
    const lats = new Float32Array(totalSamples);
    const lons = new Float32Array(totalSamples);
    const cumLen = new Float32Array(totalSamples);
    const stopArcLen = new Float32Array(n);

    const tmp = new THREE.Vector3();
    let idx = 0;
    for (let i = 0; i < n - 1; i++) {
      const p0 = ctrl[Math.max(0, i - 1)];
      const p1 = ctrl[i];
      const p2 = ctrl[i + 1];
      const p3 = ctrl[Math.min(n - 1, i + 2)];
      const steps = i === n - 2 ? RAIL_SUBDIVS : RAIL_SUBDIVS - 1;

      for (let s = 0; s <= steps; s++) {
        const t = s / RAIL_SUBDIVS;
        evalCentripetalCatmullRom(p0, p1, p2, p3, t, tmp).normalize();
        const normal = tmp.clone();
        // Gentle cruise altitude above the globe surface
        const pos = normal.clone().multiplyScalar(baseRadius);
        const ll = vec3ToLatLon(normal);

        points[idx] = pos;
        normals[idx] = normal;
        lats[idx] = ll.lat;
        lons[idx] = ll.lon;
        if (idx === 0) {
          cumLen[0] = 0;
        } else {
          cumLen[idx] = cumLen[idx - 1] + pos.distanceTo(points[idx - 1]);
        }
        if (s === 0) {
          stopArcLen[i] = cumLen[idx];
        }
        idx++;
      }
    }
    stopArcLen[n - 1] = cumLen[totalSamples - 1];

    const totalLength = cumLen[totalSamples - 1];

    function stopFloatToArcLen(stopFloat) {
      const clamped = clamp(stopFloat, 0, n - 1);
      const i0 = Math.min(n - 1, Math.floor(clamped));
      const i1 = Math.min(n - 1, i0 + 1);
      const f = clamped - i0;
      return stopArcLen[i0] + (stopArcLen[i1] - stopArcLen[i0]) * f;
    }

    function sampleIndexFloatFromArcLen(s) {
      const target = clamp(s, 0, totalLength);
      let lo = 0;
      let hi = totalSamples - 1;
      while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (cumLen[mid] <= target) lo = mid;
        else hi = mid - 1;
      }
      if (lo >= totalSamples - 1) return totalSamples - 1;
      const segSpan = Math.max(1e-6, cumLen[lo + 1] - cumLen[lo]);
      return lo + (target - cumLen[lo]) / segSpan;
    }

    /**
     * Sample position, right-handed tangent frame (leftX, upY, fwdZ), and lat/lon
     * at exact arc-length `s` along the precomputed rail.
     */
    function sampleAtArcLen(s) {
      const target = clamp(s, 0, totalLength);
      const kf = sampleIndexFloatFromArcLen(target);
      const k0 = Math.min(totalSamples - 1, Math.floor(kf));
      const k1 = Math.min(totalSamples - 1, k0 + 1);
      const f = kf - k0;

      const pos = points[k0].clone().lerp(points[k1], f);
      const up = pos.clone().normalize();
      pos.copy(up).multiplyScalar(baseRadius);

      // Compute smooth forward tangent using neighbors around kf
      const ka = Math.max(0, k0 - 1);
      const kb = Math.min(totalSamples - 1, k1 + 1);
      const fwd = points[kb].clone().sub(points[ka]);
      // Project tangent perpendicular to radial up
      fwd.addScaledVector(up, -fwd.dot(up));
      if (fwd.lengthSq() < 1e-8) {
        fwd.set(0, 0, 1).addScaledVector(up, -up.z);
      }
      fwd.normalize();

      // Right-handed basis: X = Y x Z = up x fwd (port/left), det = +1
      const left = new THREE.Vector3().crossVectors(up, fwd).normalize();
      const ll = vec3ToLatLon(up);

      return {
        arcLen: target,
        sampleFloat: kf,
        pos: pos,
        up: up,
        fwd: fwd,
        left: left,
        lat: ll.lat,
        lon: ll.lon
      };
    }

    return {
      totalSamples: totalSamples,
      totalLength: totalLength,
      points: points,
      normals: normals,
      lats: lats,
      lons: lons,
      cumLen: cumLen,
      stopArcLen: stopArcLen,
      stopFloatToArcLen: stopFloatToArcLen,
      sampleIndexFloatFromArcLen: sampleIndexFloatFromArcLen,
      sampleAtArcLen: sampleAtArcLen
    };
  }

  function makeGlowTexture(innerRgba, midRgba, outerRgba) {
    const c = document.createElement('canvas');
    c.width = 64;
    c.height = 64;
    const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 31);
    g.addColorStop(0.0, innerRgba);
    g.addColorStop(0.38, midRgba);
    g.addColorStop(1.0, outerRgba);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
    return new THREE.CanvasTexture(c);
  }

  /**
   * Build one articulated 3D Reindeer mesh (+Z forward, +Y up).
   * If `isRudolph` is true, equips the glowing ruby-red nose beacon & beam!
   */
  function createReindeerUnit(mats, isRudolph) {
    const root = new THREE.Group();
    const bodyGroup = new THREE.Group();
    root.add(bodyGroup);

    const coatMat = isRudolph ? mats.rudolphCoat : mats.deerCoat;

    // Sculpted barrel torso
    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.30, 0.30, 0.74), coatMat);
    torso.position.set(0, 0.50, 0);
    bodyGroup.add(torso);

    const chest = new THREE.Mesh(new THREE.SphereGeometry(0.165, 10, 8), mats.deerChest);
    chest.position.set(0, 0.49, 0.28);
    chest.scale.set(0.95, 0.95, 1.15);
    bodyGroup.add(chest);

    const rump = new THREE.Mesh(new THREE.SphereGeometry(0.155, 10, 8), coatMat);
    rump.position.set(0, 0.51, -0.28);
    bodyGroup.add(rump);

    // Perky white-tipped tail
    const tail = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.16, 7), mats.whiteFur);
    tail.position.set(0, 0.62, -0.42);
    tail.rotation.x = -0.65;
    bodyGroup.add(tail);

    // Muscular angled neck
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.125, 0.42, 9), coatMat);
    neck.position.set(0, 0.72, 0.34);
    neck.rotation.x = 0.44;
    bodyGroup.add(neck);

    // Festive red collar & gold jingle bell
    const collar = new THREE.Mesh(
      new THREE.TorusGeometry(0.12, 0.026, 8, 16),
      isRudolph ? mats.goldTrim : mats.sleighRed
    );
    collar.position.set(0, 0.63, 0.31);
    collar.rotation.x = Math.PI * 0.5 + 0.44;
    bodyGroup.add(collar);

    const bell = new THREE.Mesh(new THREE.SphereGeometry(0.042, 8, 8), mats.goldTrim);
    bell.position.set(0, 0.56, 0.42);
    bodyGroup.add(bell);

    // Head & tapered snout
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.135, 10, 10), coatMat);
    head.position.set(0, 0.91, 0.46);
    head.scale.set(0.92, 0.96, 1.15);
    bodyGroup.add(head);

    const snout = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.088, 0.22, 9), mats.deerMuzzle);
    snout.position.set(0, 0.88, 0.61);
    snout.rotation.x = Math.PI * 0.5 + 0.12;
    bodyGroup.add(snout);

    // Perked ears
    [-1, 1].forEach(function (side) {
      const ear = new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.14, 6), coatMat);
      ear.position.set(side * 0.12, 1.01, 0.41);
      ear.rotation.z = -side * 0.52;
      ear.rotation.x = -0.22;
      bodyGroup.add(ear);
    });

    // Branching ivory antlers (main beam + forward brow tine + crown fork)
    [-1, 1].forEach(function (side) {
      const antlerGroup = new THREE.Group();
      antlerGroup.position.set(side * 0.075, 1.02, 0.43);

      const mainBeam = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.024, 0.34, 6), mats.antler);
      mainBeam.position.set(side * 0.08, 0.14, -0.06);
      mainBeam.rotation.z = -side * 0.42;
      mainBeam.rotation.x = -0.34;
      antlerGroup.add(mainBeam);

      const browTine = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.017, 0.16, 6), mats.antler);
      browTine.position.set(side * 0.07, 0.10, 0.05);
      browTine.rotation.z = -side * 0.3;
      browTine.rotation.x = 0.62;
      antlerGroup.add(browTine);

      const crownTine = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.016, 0.17, 6), mats.antler);
      crownTine.position.set(side * 0.14, 0.25, -0.04);
      crownTine.rotation.z = -side * 0.12;
      crownTine.rotation.x = 0.15;
      antlerGroup.add(crownTine);

      bodyGroup.add(antlerGroup);
    });

    // Nose (dark nose for the 8 reindeer; glowing ruby beacon + forward beam for Rudolph!)
    let noseSprite = null;
    let noseBeam = null;
    if (isRudolph) {
      const nose = new THREE.Mesh(new THREE.SphereGeometry(0.068, 12, 12), mats.rudolphNose);
      nose.position.set(0, 0.87, 0.74);
      bodyGroup.add(nose);

      noseSprite = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: mats.redGlowTex,
          color: 0xff2a2a,
          transparent: true,
          opacity: 0.95,
          blending: THREE.AdditiveBlending,
          depthWrite: false
        })
      );
      noseSprite.scale.set(0.85, 0.85, 1);
      noseSprite.position.set(0, 0.87, 0.76);
      bodyGroup.add(noseSprite);

      // Subtle forward ruby searchlight cone guiding the team along the path
      const beamGeom = new THREE.ConeGeometry(0.55, 2.2, 16, 1, true);
      beamGeom.translate(0, -1.1, 0);
      beamGeom.rotateX(-Math.PI * 0.5);
      noseBeam = new THREE.Mesh(beamGeom, mats.rudolphBeam);
      noseBeam.position.set(0, 0.87, 0.76);
      bodyGroup.add(noseBeam);
    } else {
      const darkNose = new THREE.Mesh(new THREE.SphereGeometry(0.038, 8, 8), mats.beltBlack);
      darkNose.position.set(0, 0.87, 0.72);
      bodyGroup.add(darkNose);
    }

    // 4 Articulated pivoting legs for bounding flight gallop
    function makeLeg(x, z) {
      const pivot = new THREE.Group();
      pivot.position.set(x, 0.39, z);
      const upper = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.026, 0.34, 7), coatMat);
      upper.position.set(0, -0.16, 0);
      const hoof = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.06, 0.075), mats.beltBlack);
      hoof.position.set(0, -0.34, 0.01);
      pivot.add(upper, hoof);
      bodyGroup.add(pivot);
      return pivot;
    }

    const legFL = makeLeg(0.10, 0.24);
    const legFR = makeLeg(-0.10, 0.24);
    const legBL = makeLeg(0.10, -0.24);
    const legBR = makeLeg(-0.10, -0.24);

    return {
      root: root,
      bodyGroup: bodyGroup,
      legFL: legFL,
      legFR: legFR,
      legBL: legBL,
      legBR: legBR,
      noseSprite: noseSprite,
      noseBeam: noseBeam
    };
  }

  /**
   * Build the sculpted crimson-and-gold curled-runner Sleigh + Gift Sack + Santa Claus.
   */
  function createSleighAndSantaUnit(mats) {
    const root = new THREE.Group();
    const carriage = new THREE.Group();
    root.add(carriage);

    // 1. Twin curled golden ski runners with swan-neck front scrolls
    [-1, 1].forEach(function (side) {
      const x = side * 0.64;
      const runnerCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(x, 0.12, -1.48),
        new THREE.Vector3(x, 0.05, -1.05),
        new THREE.Vector3(x, 0.05, 0.55),
        new THREE.Vector3(x, 0.24, 1.15),
        new THREE.Vector3(x, 0.72, 1.44),
        new THREE.Vector3(x, 0.88, 1.22),
        new THREE.Vector3(x, 0.70, 1.08)
      ]);
      const runner = new THREE.Mesh(
        new THREE.TubeGeometry(runnerCurve, 26, 0.052, 8, false),
        mats.goldTrim
      );
      carriage.add(runner);

      // Vertical stanchions mounting hull to runners
      [-0.76, 0.36].forEach(function (zPos) {
        const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.34, 7), mats.goldTrim);
        strut.position.set(x, 0.22, zPos);
        carriage.add(strut);
      });
    });

    // Front gold runner crossbar
    const frontBar = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.034, 1.28, 8), mats.goldTrim);
    frontBar.rotation.z = Math.PI * 0.5;
    frontBar.position.set(0, 0.26, 1.06);
    carriage.add(frontBar);

    // 2. Crimson lacquered sleigh hull + curved dashboard + swept backrest
    const floorHull = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.24, 2.12), mats.sleighRed);
    floorHull.position.set(0, 0.44, -0.14);
    carriage.add(floorHull);

    // Side walls with gold top rails
    [-1, 1].forEach(function (side) {
      const wall = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.46, 1.98), mats.sleighRed);
      wall.position.set(side * 0.56, 0.72, -0.14);
      carriage.add(wall);

      const railCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(side * 0.57, 1.24, -1.16),
        new THREE.Vector3(side * 0.57, 0.92, -0.35),
        new THREE.Vector3(side * 0.57, 0.88, 0.42),
        new THREE.Vector3(side * 0.57, 1.04, 0.96)
      ]);
      const goldRail = new THREE.Mesh(
        new THREE.TubeGeometry(railCurve, 18, 0.038, 7, false),
        mats.goldTrim
      );
      carriage.add(goldRail);
    });

    // Curved front cowl / hood
    const hood = new THREE.Mesh(
      new THREE.CylinderGeometry(0.58, 0.58, 1.16, 14, 1, false, 0, Math.PI),
      mats.sleighRed
    );
    hood.rotation.z = Math.PI * 0.5;
    hood.rotation.y = Math.PI * 0.5;
    hood.position.set(0, 0.66, 0.82);
    hood.scale.set(0.72, 0.78, 1.0);
    carriage.add(hood);

    // High swept royal backrest
    const backrest = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.72, 0.14), mats.sleighRedDark);
    backrest.position.set(0, 0.90, -1.12);
    backrest.rotation.x = -0.26;
    carriage.add(backrest);

    const backCrest = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.20, 8), mats.goldTrim);
    backCrest.rotation.z = Math.PI * 0.5;
    backCrest.position.set(0, 1.25, -1.21);
    carriage.add(backCrest);

    // Bench seat
    const seat = new THREE.Mesh(new THREE.BoxGeometry(1.04, 0.16, 0.56), mats.seatVelvet);
    seat.position.set(0, 0.60, -0.18);
    carriage.add(seat);

    // 3. Overflowing magic toy sack + colorful wrapped gift boxes in rear bay
    const sack = new THREE.Mesh(new THREE.SphereGeometry(0.48, 12, 10), mats.sackBurlap);
    sack.position.set(0, 0.94, -0.70);
    sack.scale.set(1.08, 1.02, 0.92);
    carriage.add(sack);

    const giftSpecs = [
      { x: -0.24, y: 1.32, z: -0.68, s: 0.24, mat: mats.giftEmerald, rx: 0.2, rz: 0.18 },
      { x: 0.22, y: 1.34, z: -0.64, s: 0.23, mat: mats.giftCyan, rx: -0.15, rz: -0.22 },
      { x: 0.02, y: 1.40, z: -0.82, s: 0.21, mat: mats.goldTrim, rx: 0.25, rz: -0.1 }
    ];
    giftSpecs.forEach(function (g) {
      const box = new THREE.Mesh(new THREE.BoxGeometry(g.s, g.s, g.s), g.mat);
      box.position.set(g.x, g.y, g.z);
      box.rotation.set(g.rx, 0.3, g.rz);
      carriage.add(box);
    });

    // 4. Santa Claus at the helm!
    const santa = new THREE.Group();
    santa.position.set(0, 0.68, -0.02);
    carriage.add(santa);

    // Red coat torso + white fur hem & vertical trim + black belt & gold buckle
    const coat = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.36, 0.62, 14), mats.sleighRed);
    coat.position.set(0, 0.31, 0);
    santa.add(coat);

    const furHem = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.06, 8, 18), mats.whiteFur);
    furHem.rotation.x = Math.PI * 0.5;
    furHem.position.set(0, 0.06, 0);
    santa.add(furHem);

    const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.335, 0.345, 0.11, 14), mats.beltBlack);
    belt.position.set(0, 0.25, 0);
    santa.add(belt);

    const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.13, 0.06), mats.goldTrim);
    buckle.position.set(0, 0.25, 0.33);
    santa.add(buckle);

    const furCollar = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.055, 8, 16), mats.whiteFur);
    furCollar.rotation.x = Math.PI * 0.5;
    furCollar.position.set(0, 0.60, 0.02);
    santa.add(furCollar);

    // Head, rosy nose, full white beard & drooping Santa hat with pom-pom
    const face = new THREE.Mesh(new THREE.SphereGeometry(0.21, 14, 12), mats.santaSkin);
    face.position.set(0, 0.78, 0.03);
    santa.add(face);

    const beardMain = new THREE.Mesh(new THREE.SphereGeometry(0.20, 12, 10), mats.whiteFur);
    beardMain.position.set(0, 0.68, 0.14);
    beardMain.scale.set(1.02, 1.15, 0.92);
    santa.add(beardMain);

    const mustacheL = new THREE.Mesh(new THREE.SphereGeometry(0.065, 8, 8), mats.whiteFur);
    mustacheL.position.set(0.06, 0.75, 0.23);
    mustacheL.scale.set(1.3, 0.65, 0.8);
    const mustacheR = mustacheL.clone();
    mustacheR.position.x = -0.06;
    santa.add(mustacheL, mustacheR);

    const hatBrim = new THREE.Mesh(new THREE.TorusGeometry(0.21, 0.055, 8, 18), mats.whiteFur);
    hatBrim.rotation.x = Math.PI * 0.5 - 0.16;
    hatBrim.position.set(0, 0.91, 0.01);
    santa.add(hatBrim);

    const hatCone = new THREE.Mesh(new THREE.ConeGeometry(0.20, 0.44, 12), mats.sleighRed);
    hatCone.position.set(0, 1.09, -0.08);
    hatCone.rotation.x = -0.52;
    santa.add(hatCone);

    const pomPom = new THREE.Mesh(new THREE.SphereGeometry(0.075, 10, 10), mats.whiteFur);
    pomPom.position.set(0, 1.24, -0.22);
    santa.add(pomPom);

    // Forward-reaching arms + white fur cuffs + dark mittens holding the reins
    [-1, 1].forEach(function (side) {
      const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.085, 0.46, 9), mats.sleighRed);
      arm.position.set(side * 0.30, 0.46, 0.22);
      arm.rotation.x = Math.PI * 0.5 - 0.25;
      arm.rotation.z = side * 0.16;
      santa.add(arm);

      const cuff = new THREE.Mesh(new THREE.TorusGeometry(0.078, 0.028, 7, 12), mats.whiteFur);
      cuff.position.set(side * 0.24, 0.52, 0.42);
      santa.add(cuff);

      const mitten = new THREE.Mesh(new THREE.SphereGeometry(0.072, 8, 8), mats.beltBlack);
      mitten.position.set(side * 0.22, 0.53, 0.49);
      santa.add(mitten);
    });

    // Soft warm lantern glow sprite under the sleigh
    const lanternGlow = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: mats.goldGlowTex,
        color: 0xffd166,
        transparent: true,
        opacity: 0.55,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      })
    );
    lanternGlow.scale.set(3.6, 3.6, 1);
    lanternGlow.position.set(0, 0.55, 0);
    carriage.add(lanternGlow);

    return {
      root: root,
      carriage: carriage,
      santa: santa,
      lanternGlow: lanternGlow
    };
  }

  /**
   * Build the complete 3D Santa Convoy (Sleigh + 8 Reindeer in 4 pairs + Rudolph
   * + Golden Reins + Shimmering Stardust Wake + Local Warm Rig Light).
   */
  function createConvoy3D() {
    const group = new THREE.Group();

    const mats = {
      sleighRed: new THREE.MeshLambertMaterial({ color: 0xdc2626, emissive: 0x450a0a }),
      sleighRedDark: new THREE.MeshLambertMaterial({ color: 0x991b1b, emissive: 0x3b0707 }),
      goldTrim: new THREE.MeshLambertMaterial({ color: 0xfbbf24, emissive: 0x78350f }),
      whiteFur: new THREE.MeshLambertMaterial({ color: 0xf8fafc, emissive: 0x475569 }),
      beltBlack: new THREE.MeshLambertMaterial({ color: 0x1e293b, emissive: 0x090d16 }),
      seatVelvet: new THREE.MeshLambertMaterial({ color: 0x4c0519, emissive: 0x1f030b }),
      sackBurlap: new THREE.MeshLambertMaterial({ color: 0xb45309, emissive: 0x451a03 }),
      giftEmerald: new THREE.MeshLambertMaterial({ color: 0x10b981, emissive: 0x064e3b }),
      giftCyan: new THREE.MeshLambertMaterial({ color: 0x38bdf8, emissive: 0x0c4a6e }),
      santaSkin: new THREE.MeshLambertMaterial({ color: 0xfdba74, emissive: 0x431407 }),
      deerCoat: new THREE.MeshLambertMaterial({ color: 0x8b5a2b, emissive: 0x2e1a0a }),
      rudolphCoat: new THREE.MeshLambertMaterial({ color: 0x9a5b25, emissive: 0x361d0a }),
      deerChest: new THREE.MeshLambertMaterial({ color: 0xc49a6c, emissive: 0x3b2816 }),
      deerMuzzle: new THREE.MeshLambertMaterial({ color: 0x5c3a1e, emissive: 0x1f1208 }),
      antler: new THREE.MeshLambertMaterial({ color: 0xf1e4d1, emissive: 0x443c30 }),
      rudolphNose: new THREE.MeshBasicMaterial({ color: 0xff1e1e }),
      rudolphBeam: new THREE.MeshBasicMaterial({
        color: 0xff2e2e,
        transparent: true,
        opacity: 0.22,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      }),
      redGlowTex: makeGlowTexture(
        'rgba(255, 245, 245, 1.0)',
        'rgba(255, 38, 38, 0.72)',
        'rgba(255, 0, 0, 0.0)'
      ),
      goldGlowTex: makeGlowTexture(
        'rgba(255, 250, 220, 0.95)',
        'rgba(251, 191, 36, 0.45)',
        'rgba(251, 191, 36, 0.0)'
      )
    };

    const sleigh = createSleighAndSantaUnit(mats);
    group.add(sleigh.root);

    // 4 pairs of reindeer (Donner/Blitzen, Comet/Cupid, Prancer/Vixen, Dasher/Dancer)
    const pairs = [];
    for (let p = 0; p < 4; p++) {
      const leftDeer = createReindeerUnit(mats, false);
      const rightDeer = createReindeerUnit(mats, false);
      group.add(leftDeer.root, rightDeer.root);
      pairs.push({
        forwardOffset: 2.35 + p * 1.65,
        lateralOffset: 0.50,
        phaseOffset: p * 0.85,
        left: leftDeer,
        right: rightDeer
      });
    }

    // Rudolph leading solo out front!
    const rudolph = createReindeerUnit(mats, true);
    group.add(rudolph.root);
    const rudolphOffset = 2.35 + 4 * 1.65 + 0.15; // 9.10 local units ahead of sleigh

    // Dynamic Golden Reins (16 line segments = 32 vertices * 3 floats)
    // Segments:
    //   0,1: Santa L/R mittens -> Pair 0 L/R collars
    //   2..7: Pair 0 -> Pair 1 -> Pair 2 -> Pair 3 L/R traces
    //   8,9: Pair 3 L/R collars -> Rudolph V-lead collar
    //   10..13: Cross-yoke bars across each of the 4 pairs
    const reinsVerts = new Float32Array(14 * 2 * 3);
    const reinsGeom = new THREE.BufferGeometry();
    reinsGeom.setAttribute('position', new THREE.BufferAttribute(reinsVerts, 3));
    const reinsMat = new THREE.LineBasicMaterial({
      color: 0xfbbf24,
      transparent: true,
      opacity: 0.88,
      depthWrite: false
    });
    const reinsLine = new THREE.LineSegments(reinsGeom, reinsMat);
    reinsLine.frustumCulled = false;
    group.add(reinsLine);

    // Shimmering stardust wake particles trailing behind the sleigh runners
    const wakeCount = 28;
    const wakePositions = new Float32Array(wakeCount * 3);
    const wakeGeom = new THREE.BufferGeometry();
    wakeGeom.setAttribute('position', new THREE.BufferAttribute(wakePositions, 3));
    const wakeMat = new THREE.PointsMaterial({
      color: 0xfef08a,
      size: 6.5,
      sizeAttenuation: false,
      map: mats.goldGlowTex,
      transparent: true,
      opacity: 0.78,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });
    const wakePoints = new THREE.Points(wakeGeom, wakeMat);
    wakePoints.frustumCulled = false;
    group.add(wakePoints);

    // Warm local rig light so the 3D convoy stays richly shaded on Earth's night side
    const rigLight = new THREE.PointLight(0xffe8c2, 0.75, 42);
    group.add(rigLight);

    return {
      group: group,
      mats: mats,
      sleigh: sleigh,
      pairs: pairs,
      rudolph: rudolph,
      rudolphOffset: rudolphOffset,
      reinsVerts: reinsVerts,
      reinsGeom: reinsGeom,
      reinsLine: reinsLine,
      wakeCount: wakeCount,
      wakePositions: wakePositions,
      wakeGeom: wakeGeom,
      wakePoints: wakePoints,
      rigLight: rigLight
    };
  }

  const _basisMat = new THREE.Matrix4();
  const _tmpQuat = new THREE.Quaternion();
  const _tmpVecA = new THREE.Vector3();
  const _tmpVecB = new THREE.Vector3();

  /**
   * Position, orient, and animate the entire 3D Santa sleigh + 8 reindeer + Rudolph
   * convoy along the curved 3D `rail` at arc-length `sleighArcLen` (`60 FPS`).
   */
  function updateConvoy3D(convoy, rail, sleighArcLen, modelScale, timeSec) {
    if (!convoy || !rail) return null;

    const sc = clamp(modelScale, 0.35, 1.85);
    const sleighSample = rail.sampleAtArcLen(sleighArcLen);

    // 1. Place & orient Sleigh + Santa with gentle flight bob
    const sleighBob = Math.sin(timeSec * 3.2) * 0.08 * sc;
    _basisMat.makeBasis(sleighSample.left, sleighSample.up, sleighSample.fwd);
    _tmpQuat.setFromRotationMatrix(_basisMat);

    convoy.sleigh.root.position
      .copy(sleighSample.pos)
      .addScaledVector(sleighSample.up, sleighBob);
    convoy.sleigh.root.quaternion.copy(_tmpQuat);
    convoy.sleigh.root.scale.set(sc, sc, sc);
    convoy.sleigh.carriage.rotation.x = Math.sin(timeSec * 3.2 - 0.6) * 0.04;

    // Warm overhead rig light rides above the center of the reindeer team
    const midSample = rail.sampleAtArcLen(Math.min(rail.totalLength, sleighArcLen + 4.5 * sc));
    convoy.rigLight.position.copy(midSample.pos).addScaledVector(midSample.up, 6.5 * sc);

    // Helper to animate one reindeer's bounding gallop
    const animateDeer = function (deer, phase) {
      const gallop = Math.sin(phase);
      const gallopHind = Math.sin(phase - 0.65);
      deer.legFL.rotation.x = gallop * 0.68;
      deer.legFR.rotation.x = Math.sin(phase + 0.32) * 0.68;
      deer.legBL.rotation.x = -gallopHind * 0.68;
      deer.legBR.rotation.x = -Math.sin(phase - 0.33) * 0.68;
      deer.bodyGroup.rotation.x = Math.cos(phase) * 0.11;
    };

    // Track collar world coordinates so golden reins connect seamlessly
    const collarLeftPts = new Array(4);
    const collarRightPts = new Array(4);
    const gallopBase = timeSec * 7.4;

    // 2. Place & animate the 4 reindeer pairs along the curved path ahead of the sleigh
    for (let p = 0; p < 4; p++) {
      const pair = convoy.pairs[p];
      const pairArc = Math.min(rail.totalLength, sleighArcLen + pair.forwardOffset * sc);
      const smp = rail.sampleAtArcLen(pairArc);
      _basisMat.makeBasis(smp.left, smp.up, smp.fwd);
      _tmpQuat.setFromRotationMatrix(_basisMat);

      const phaseL = gallopBase - pair.phaseOffset;
      const phaseR = gallopBase - pair.phaseOffset + 0.42;
      const bobL = (0.12 + Math.sin(phaseL) * 0.11) * sc;
      const bobR = (0.12 + Math.sin(phaseR) * 0.11) * sc;
      const lat = pair.lateralOffset * sc;

      pair.left.root.position
        .copy(smp.pos)
        .addScaledVector(smp.left, lat)
        .addScaledVector(smp.up, bobL);
      pair.left.root.quaternion.copy(_tmpQuat);
      pair.left.root.scale.set(sc, sc, sc);
      animateDeer(pair.left, phaseL);

      pair.right.root.position
        .copy(smp.pos)
        .addScaledVector(smp.left, -lat)
        .addScaledVector(smp.up, bobR);
      pair.right.root.quaternion.copy(_tmpQuat);
      pair.right.root.scale.set(sc, sc, sc);
      animateDeer(pair.right, phaseR);

      // Collar attachment world coordinates
      collarLeftPts[p] = pair.left.root.position.clone()
        .addScaledVector(smp.up, 0.60 * sc)
        .addScaledVector(smp.fwd, 0.28 * sc);
      collarRightPts[p] = pair.right.root.position.clone()
        .addScaledVector(smp.up, 0.60 * sc)
        .addScaledVector(smp.fwd, 0.28 * sc);
    }

    // 3. Place & animate Rudolph leading out in front with pulsing red nose beacon!
    const rudolphArc = Math.min(rail.totalLength, sleighArcLen + convoy.rudolphOffset * sc);
    const rSmp = rail.sampleAtArcLen(rudolphArc);
    _basisMat.makeBasis(rSmp.left, rSmp.up, rSmp.fwd);
    _tmpQuat.setFromRotationMatrix(_basisMat);

    const rPhase = gallopBase - 3.6;
    const rBob = (0.15 + Math.sin(rPhase) * 0.12) * sc;
    convoy.rudolph.root.position
      .copy(rSmp.pos)
      .addScaledVector(rSmp.up, rBob);
    convoy.rudolph.root.quaternion.copy(_tmpQuat);
    convoy.rudolph.root.scale.set(sc * 1.05, sc * 1.05, sc * 1.05);
    animateDeer(convoy.rudolph, rPhase);

    if (convoy.rudolph.noseSprite) {
      const nosePulse = 0.88 + Math.sin(timeSec * 8.5) * 0.20;
      convoy.rudolph.noseSprite.scale.set(nosePulse, nosePulse, 1);
    }
    if (convoy.rudolph.noseBeam) {
      convoy.rudolph.noseBeam.material.opacity = 0.17 + Math.sin(timeSec * 8.5) * 0.06;
    }

    const rudolphCollar = convoy.rudolph.root.position.clone()
      .addScaledVector(rSmp.up, 0.62 * sc)
      .addScaledVector(rSmp.fwd, 0.26 * sc);

    // 4. Update dynamic golden reins connecting Santa's hands -> 4 pairs -> Rudolph
    const handLeft = sleighSample.pos.clone()
      .addScaledVector(sleighSample.up, (1.20 * sc) + sleighBob)
      .addScaledVector(sleighSample.fwd, 0.46 * sc)
      .addScaledVector(sleighSample.left, 0.22 * sc);
    const handRight = sleighSample.pos.clone()
      .addScaledVector(sleighSample.up, (1.20 * sc) + sleighBob)
      .addScaledVector(sleighSample.fwd, 0.46 * sc)
      .addScaledVector(sleighSample.left, -0.22 * sc);

    const rv = convoy.reinsVerts;
    let cursor = 0;
    const writeSeg = function (a, b) {
      rv[cursor++] = a.x; rv[cursor++] = a.y; rv[cursor++] = a.z;
      rv[cursor++] = b.x; rv[cursor++] = b.y; rv[cursor++] = b.z;
    };

    writeSeg(handLeft, collarLeftPts[0]);
    writeSeg(handRight, collarRightPts[0]);
    for (let p = 0; p < 3; p++) {
      writeSeg(collarLeftPts[p], collarLeftPts[p + 1]);
      writeSeg(collarRightPts[p], collarRightPts[p + 1]);
    }
    writeSeg(collarLeftPts[3], rudolphCollar);
    writeSeg(collarRightPts[3], rudolphCollar);
    for (let p = 0; p < 4; p++) {
      writeSeg(collarLeftPts[p], collarRightPts[p]);
    }
    convoy.reinsGeom.attributes.position.needsUpdate = true;

    // 5. Shimmering golden stardust wake drifting behind the sleigh runners
    const wv = convoy.wakePositions;
    for (let i = 0; i < convoy.wakeCount; i++) {
      const drift = ((timeSec * 1.8 + i * 0.28) % 6.2) * sc;
      const wArc = Math.max(0, sleighArcLen - (1.45 * sc) - drift);
      const wSmp = rail.sampleAtArcLen(wArc);
      const sideJitter = ((i % 2 === 0 ? 0.48 : -0.48) + Math.sin(i * 12.9898 + timeSec * 2.4) * 0.22) * sc;
      const upJitter = (0.12 + Math.cos(i * 7.23 + timeSec * 3.1) * 0.16) * sc;
      _tmpVecA.copy(wSmp.pos)
        .addScaledVector(wSmp.left, sideJitter)
        .addScaledVector(wSmp.up, upJitter);
      wv[i * 3] = _tmpVecA.x;
      wv[i * 3 + 1] = _tmpVecA.y;
      wv[i * 3 + 2] = _tmpVecA.z;
    }
    convoy.wakeGeom.attributes.position.needsUpdate = true;

    // Return midpoint between Sleigh and Rudolph for smooth camera framing
    _tmpVecB.copy(sleighSample.pos).lerp(rSmp.pos, 0.42);
    const focusLL = vec3ToLatLon(_tmpVecB);
    return {
      sleighSample: sleighSample,
      rudolphSample: rSmp,
      focusLat: focusLL.lat,
      focusLon: focusLL.lon
    };
  }

  /**
   * Draw a crisp 2D vector top-down/profile miniature Sleigh + 8 Reindeer + Rudolph
   * convoy riding along the laid-out 2D route spline!
   */
  function drawConvoy2D(ctx, rail, sleighArcLen, toXY, shortestDstLon, baseX, zoom, timeSec, theme, destLabel) {
    if (!ctx || !rail) return;

    const pxSpacing = clamp(5.5 * Math.sqrt(zoom), 5.5, 13.5);
    // Convert pixel spacing loosely to rail arc units so 2D convoy stays cleanly proportioned
    const arcStep = clamp(2.1 / Math.sqrt(Math.max(1, zoom * 0.65)), 0.75, 2.2);

    const s0 = rail.sampleAtArcLen(sleighArcLen);
    const pSleigh = toXY(baseX, s0.lat, s0.lon);

    const pairPts = [];
    for (let p = 0; p < 4; p++) {
      const smp = rail.sampleAtArcLen(Math.min(rail.totalLength, sleighArcLen + (p + 1) * arcStep));
      const adjLon = shortestDstLon(s0.lon, smp.lon);
      pairPts.push(toXY(baseX, smp.lat, adjLon));
    }
    const rSmp = rail.sampleAtArcLen(Math.min(rail.totalLength, sleighArcLen + 5.15 * arcStep));
    const pRudolph = toXY(baseX, rSmp.lat, shortestDstLon(s0.lon, rSmp.lon));

    // Local 2D screen tangent & perpendicular normal at each station
    const headingAngle = Math.atan2(pRudolph.y - pSleigh.y, pRudolph.x - pSleigh.x);
    const nx = -Math.sin(headingAngle);
    const ny = Math.cos(headingAngle);
    const pairHalfW = clamp(2.5 * Math.sqrt(zoom), 2.4, 5.2);

    ctx.save();

    // 1. Golden reins lines connecting Sleigh -> 4 Pairs -> Rudolph
    ctx.strokeStyle = 'rgba(251, 191, 36, 0.88)';
    ctx.lineWidth = 1.15;
    ctx.beginPath();
    [-1, 1].forEach(function (side) {
      ctx.moveTo(pSleigh.x + nx * side * pairHalfW * 0.7, pSleigh.y + ny * side * pairHalfW * 0.7);
      for (let p = 0; p < 4; p++) {
        ctx.lineTo(pairPts[p].x + nx * side * pairHalfW, pairPts[p].y + ny * side * pairHalfW);
      }
      ctx.lineTo(pRudolph.x, pRudolph.y);
    });
    ctx.stroke();

    // 2. 8 Reindeer in 4 pairs (chestnut ovals with slight gallop oscillation)
    for (let p = 0; p < 4; p++) {
      const bob = Math.sin(timeSec * 7.2 - p * 0.85) * 0.9;
      [-1, 1].forEach(function (side) {
        const dx = pairPts[p].x + nx * side * pairHalfW;
        const dy = pairPts[p].y + ny * side * pairHalfW + bob * 0.35;
        ctx.save();
        ctx.translate(dx, dy);
        ctx.rotate(headingAngle);
        ctx.fillStyle = '#a16207';
        ctx.strokeStyle = '#fde68a';
        ctx.lineWidth = 0.7;
        ctx.beginPath();
        ctx.ellipse(0, 0, 3.1, 1.7, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      });
    }

    // 3. Rudolph in the lead with glowing pulsing red nose!
    ctx.save();
    ctx.translate(pRudolph.x, pRudolph.y);
    ctx.rotate(headingAngle);
    ctx.fillStyle = '#9a5b25';
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 0.85;
    ctx.beginPath();
    ctx.ellipse(0, 0, 3.5, 1.9, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Rudolph's glowing red nose at front tip (+4.2, 0)
    const nosePulse = 3.5 + Math.sin(timeSec * 8.0) * 1.6;
    const grad = ctx.createRadialGradient(4.2, 0, 0.5, 4.2, 0, nosePulse + 4);
    grad.addColorStop(0, 'rgba(255, 240, 240, 1)');
    grad.addColorStop(0.35, 'rgba(255, 34, 34, 0.9)');
    grad.addColorStop(1, 'rgba(255, 0, 0, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(4.2, 0, nosePulse + 4, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#ff1e1e';
    ctx.beginPath();
    ctx.arc(4.2, 0, 2.0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // 4. Crimson & Gold Sleigh + Santa at the rear
    ctx.save();
    ctx.translate(pSleigh.x, pSleigh.y);
    ctx.rotate(headingAngle);
    // Gold runners
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(-6.2, -3.6); ctx.lineTo(5.2, -3.6);
    ctx.moveTo(-6.2, 3.6); ctx.lineTo(5.2, 3.6);
    ctx.stroke();
    // Crimson sleigh carriage
    ctx.fillStyle = '#dc2626';
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(-5.5, -2.8, 10.2, 5.6, 2.2);
    else ctx.rect(-5.5, -2.8, 10.2, 5.6);
    ctx.fill();
    ctx.stroke();
    // Toy sack (back) + Santa white beard/hat (front)
    ctx.fillStyle = '#b45309';
    ctx.beginPath();
    ctx.arc(-2.6, 0, 2.0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(1.5, 0, 1.9, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ef4444';
    ctx.beginPath();
    ctx.arc(0.9, 0, 1.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // 5. Crisp callsign tag offset cleanly so it never covers Rudolph or the reindeer
    if (destLabel) {
      const badgeText = 'SANTA1 ' + destLabel;
      ctx.font = '700 10px ui-monospace, SFMono-Regular, Menlo, monospace';
      const tw = ctx.measureText(badgeText).width;
      const bx = pSleigh.x - (tw + 12) * 0.5;
      const by = Math.max(pSleigh.y, pRudolph.y) + pxSpacing + 7;
      ctx.fillStyle = theme === 'light' ? 'rgba(255, 255, 255, 0.92)' : 'rgba(6, 16, 31, 0.9)';
      ctx.strokeStyle = 'rgba(239, 68, 68, 0.85)';
      ctx.lineWidth = 1.15;
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(bx, by, tw + 12, 17, 5);
      else ctx.rect(bx, by, tw + 12, 17);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = theme === 'light' ? '#b91c1c' : '#f8fafc';
      ctx.fillText(badgeText, bx + 6, by + 12);
    }

    ctx.restore();
  }

  global.SantaSleighModel = {
    RAIL_SUBDIVS: RAIL_SUBDIVS,
    vec3ToLatLon: vec3ToLatLon,
    createRouteRail: createRouteRail,
    createConvoy3D: createConvoy3D,
    updateConvoy3D: updateConvoy3D,
    drawConvoy2D: drawConvoy2D
  };
})(typeof window !== 'undefined' ? window : globalThis);
