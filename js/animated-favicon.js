/**
 * Custom Spinning 3D Wireframe Threat-Globe Animated Favicon (ddos.gioguarin.com)
 * 32x32 offscreen canvas -> PNG dataURL @ ~4.5 FPS (220ms)
 * - Rotating orthographic 3D wireframe meridians + latitude bands
 * - Live shooting crimson/coral threat attack arcs + expanding sensor impact pulse
 * - Theme-aware: Dark (Obsidian Navy + Akamai Cyan + Crimson Threat Arcs) &
 *                Light (Warm Alabaster/Charcoal + Signal Orange + Crimson Threat Arcs)
 * - Auto-pauses when tab is hidden; single crisp static frame on prefers-reduced-motion: reduce
 */
(function () {
  'use strict';

  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  if (window.__gioAnimatedFaviconInit) return;
  window.__gioAnimatedFaviconInit = true;

  var SIZE = 32;
  var CX = 16;
  var CY = 16;
  var GLOBE_R = 10.6;
  var FRAME_MS = 220;
  var CYCLE_STEPS = 16;
  var STATIC_STEP = 5;

  var PALETTES = {
    dark: {
      bgTop: '#0b172a',
      bgBot: '#050911',
      border: 'rgba(56, 189, 248, 0.56)',
      sphereHi: 'rgba(0, 155, 222, 0.30)',
      sphereLo: 'rgba(4, 14, 30, 0.85)',
      rim: '#38bdf8',
      grid: 'rgba(56, 189, 248, 0.42)',
      gridStrong: 'rgba(125, 211, 252, 0.68)',
      sensor: '#38bdf8',
      arcRgb: [244, 63, 94],
      head: '#ffe4e6',
      headGlow: 'rgba(244, 63, 94, 0.72)'
    },
    light: {
      bgTop: '#fffdf9',
      bgBot: '#f1e7db',
      border: '#1c1917',
      sphereHi: 'rgba(245, 130, 32, 0.22)',
      sphereLo: 'rgba(28, 25, 23, 0.08)',
      rim: '#ea580c',
      grid: 'rgba(234, 88, 12, 0.38)',
      gridStrong: 'rgba(194, 65, 12, 0.68)',
      sensor: '#f58220',
      arcRgb: [220, 38, 38],
      head: '#dc2626',
      headGlow: 'rgba(220, 38, 38, 0.55)'
    }
  };

  var canvas = document.createElement('canvas');
  canvas.width = SIZE;
  canvas.height = SIZE;
  var ctx = canvas.getContext('2d');
  if (!ctx) return;

  var reducedMotionMq = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  var colorSchemeMq = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  var step = STATIC_STEP;
  var timerId = null;
  var iconLink = null;

  function detectTheme() {
    var root = document.documentElement;
    var attr = root.getAttribute('data-theme');
    if (attr === 'light' || attr === 'dark') return attr;
    if (root.classList.contains('dark')) return 'dark';
    if (root.classList.contains('light')) return 'light';
    try {
      var m = document.cookie.match(/(?:^|;\s*)gio_theme=(dark|light)(?:;|$)/);
      if (m) return m[1];
    } catch (_) {}
    if (colorSchemeMq) return colorSchemeMq.matches ? 'dark' : 'light';
    return 'dark';
  }

  function ensureIconLink() {
    if (iconLink && iconLink.parentNode) return iconLink;
    var head = document.head || document.getElementsByTagName('head')[0];
    if (!head) return null;

    var existing = head.querySelectorAll('link[rel~="icon"]');
    for (var i = 0; i < existing.length; i++) {
      var rel = (existing[i].getAttribute('rel') || '').toLowerCase();
      if (rel.indexOf('apple-touch') !== -1) continue;
      if (!iconLink) {
        iconLink = existing[i];
      } else {
        existing[i].parentNode.removeChild(existing[i]);
      }
    }

    if (!iconLink) {
      iconLink = document.createElement('link');
      head.appendChild(iconLink);
    }
    iconLink.setAttribute('rel', 'icon');
    iconLink.setAttribute('type', 'image/png');
    iconLink.setAttribute('sizes', '32x32');
    return iconLink;
  }

  function roundedRectPath(c, x, y, w, h, r) {
    c.beginPath();
    c.moveTo(x + r, y);
    c.lineTo(x + w - r, y);
    c.quadraticCurveTo(x + w, y, x + w, y + r);
    c.lineTo(x + w, y + h - r);
    c.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    c.lineTo(x + r, y + h);
    c.quadraticCurveTo(x, y + h, x, y + h - r);
    c.lineTo(x, y + r);
    c.quadraticCurveTo(x, y, x + r, y);
    c.closePath();
  }

  function quadPoint(p0, p1, p2, t) {
    var mt = 1 - t;
    return [
      mt * mt * p0[0] + 2 * mt * t * p1[0] + t * t * p2[0],
      mt * mt * p0[1] + 2 * mt * t * p1[1] + t * t * p2[1]
    ];
  }

  function drawFrame(frameStep, themeName) {
    var pal = PALETTES[themeName] || PALETTES.dark;
    var phase = (frameStep % CYCLE_STEPS) / CYCLE_STEPS;

    ctx.clearRect(0, 0, SIZE, SIZE);

    // 1. Rounded-square badge background
    var bgGrad = ctx.createLinearGradient(0, 1, 0, 31);
    bgGrad.addColorStop(0, pal.bgTop);
    bgGrad.addColorStop(1, pal.bgBot);
    roundedRectPath(ctx, 1.25, 1.25, 29.5, 29.5, 6.75);
    ctx.fillStyle = bgGrad;
    ctx.fill();

    ctx.strokeStyle = pal.border;
    ctx.lineWidth = 1.4;
    ctx.stroke();

    // 2. 3D Sphere base & clipped wireframe grid
    ctx.save();
    ctx.beginPath();
    ctx.arc(CX, CY, GLOBE_R, 0, Math.PI * 2);
    ctx.clip();

    var sphereGrad = ctx.createRadialGradient(CX - 3.5, CY - 3.5, 1.5, CX, CY, GLOBE_R * 1.15);
    sphereGrad.addColorStop(0, pal.sphereHi);
    sphereGrad.addColorStop(1, pal.sphereLo);
    ctx.fillStyle = sphereGrad;
    ctx.fillRect(CX - GLOBE_R - 1, CY - GLOBE_R - 1, GLOBE_R * 2 + 2, GLOBE_R * 2 + 2);

    // Equator + upper/lower latitude parallels
    ctx.strokeStyle = pal.grid;
    ctx.lineWidth = 1.0;

    ctx.beginPath();
    ctx.moveTo(CX - GLOBE_R, CY);
    ctx.lineTo(CX + GLOBE_R, CY);
    ctx.stroke();

    var latOffsets = [-4.9, 4.9];
    for (var l = 0; l < latOffsets.length; l++) {
      var ly = CY + latOffsets[l];
      var lw = Math.sqrt(Math.max(0, GLOBE_R * GLOBE_R - latOffsets[l] * latOffsets[l]));
      ctx.beginPath();
      ctx.ellipse(CX, ly, lw, 1.8, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    // 3 Smoothly Rotating 3D Longitude Meridians (orthographic cosine width)
    for (var m = 0; m < 3; m++) {
      var lon = phase * Math.PI + (m * Math.PI) / 3;
      var rx = Math.abs(Math.cos(lon)) * GLOBE_R;
      var frontWeight = 0.5 + 0.5 * Math.abs(Math.sin(lon));
      ctx.beginPath();
      if (rx < 0.7) {
        ctx.moveTo(CX, CY - GLOBE_R);
        ctx.lineTo(CX, CY + GLOBE_R);
      } else {
        ctx.ellipse(CX, CY, rx, GLOBE_R, 0, 0, Math.PI * 2);
      }
      ctx.strokeStyle = frontWeight > 0.75 ? pal.gridStrong : pal.grid;
      ctx.lineWidth = 0.9 + frontWeight * 0.45;
      ctx.stroke();
    }

    // 2 Rotating Honeypot Sensor Nodes on front hemisphere
    var sensors = [
      { lonOffset: 0.3, latY: -2.6 },
      { lonOffset: 2.35, latY: 3.1 }
    ];
    for (var si = 0; si < sensors.length; si++) {
      var sLon = phase * Math.PI * 2 + sensors[si].lonOffset;
      if (Math.cos(sLon) > -0.15) {
        var rLat = Math.sqrt(Math.max(1, GLOBE_R * GLOBE_R - sensors[si].latY * sensors[si].latY));
        var sx = CX + Math.sin(sLon) * rLat * 0.88;
        var sy = CY + sensors[si].latY;
        ctx.fillStyle = pal.sensor;
        ctx.fillRect(sx - 1.1, sy - 1.1, 2.2, 2.2);
      }
    }

    ctx.restore();

    // 3. Crisp outer globe atmosphere ring
    ctx.beginPath();
    ctx.arc(CX, CY, GLOBE_R, 0, Math.PI * 2);
    ctx.strokeStyle = pal.rim;
    ctx.lineWidth = 1.45;
    ctx.stroke();

    // 4. Live Threat Attack Arc + Expanding Target Impact Ring (2 alternating trajectories)
    var halfStep = frameStep % 8;
    var isArcB = frameStep >= 8;
    var p0 = isArcB ? [10.5, 22.5] : [8.5, 19.0];
    var p1 = isArcB ? [14.0, 5.0] : [16.5, 4.5];
    var p2 = isArcB ? [22.8, 12.2] : [23.2, 13.8];

    var ar = pal.arcRgb[0];
    var ag = pal.arcRgb[1];
    var ab = pal.arcRgb[2];

    if (halfStep <= 5) {
      // Shooting arc flight phase (steps 0..5)
      var headT = Math.min(1, (halfStep + 1) / 5.5);
      var tailT = Math.max(0, headT - 0.55);
      var segs = 7;

      for (var k = 0; k < segs; k++) {
        var tA = tailT + ((headT - tailT) * k) / segs;
        var tB = tailT + ((headT - tailT) * (k + 1)) / segs;
        var ptA = quadPoint(p0, p1, p2, tA);
        var ptB = quadPoint(p0, p1, p2, tB);
        var frac = (k + 1) / segs;
        ctx.beginPath();
        ctx.moveTo(ptA[0], ptA[1]);
        ctx.lineTo(ptB[0], ptB[1]);
        ctx.strokeStyle = 'rgba(' + ar + ',' + ag + ',' + ab + ',' + (0.2 + frac * 0.8).toFixed(2) + ')';
        ctx.lineWidth = 1.1 + frac * 1.1;
        ctx.lineCap = 'round';
        ctx.stroke();
      }

      // Luminous traveling packet head
      var hp = quadPoint(p0, p1, p2, headT);
      ctx.fillStyle = pal.headGlow;
      ctx.beginPath();
      ctx.arc(hp[0], hp[1], 2.5, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = pal.head;
      ctx.beginPath();
      ctx.arc(hp[0], hp[1], 1.35, 0, Math.PI * 2);
      ctx.fill();
    }

    // Impact pulse ring on touchdown (steps 4..7)
    if (halfStep >= 4) {
      var impactProgress = (halfStep - 4) / 3.5;
      var ringR = 1.6 + impactProgress * 4.4;
      var ringAlpha = Math.max(0, 1 - impactProgress * 0.92);

      ctx.beginPath();
      ctx.arc(p2[0], p2[1], ringR, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(' + ar + ',' + ag + ',' + ab + ',' + ringAlpha.toFixed(2) + ')';
      ctx.lineWidth = 1.4;
      ctx.stroke();

      ctx.fillStyle = 'rgba(' + ar + ',' + ag + ',' + ab + ',' + Math.min(1, ringAlpha + 0.25).toFixed(2) + ')';
      ctx.beginPath();
      ctx.arc(p2[0], p2[1], 1.6, 0, Math.PI * 2);
      ctx.fill();
    }

    var link = ensureIconLink();
    if (link) {
      try {
        link.href = canvas.toDataURL('image/png');
      } catch (_) {}
    }
  }

  function isReducedMotion() {
    return !!(reducedMotionMq && reducedMotionMq.matches);
  }

  function stopLoop() {
    if (timerId !== null) {
      clearInterval(timerId);
      timerId = null;
    }
  }

  function startLoop() {
    stopLoop();
    var theme = detectTheme();
    if (isReducedMotion()) {
      drawFrame(STATIC_STEP, theme);
      return;
    }
    if (document.visibilityState === 'hidden') return;
    drawFrame(step, theme);
    timerId = setInterval(function () {
      if (document.visibilityState === 'hidden') {
        stopLoop();
        return;
      }
      step = (step + 1) % CYCLE_STEPS;
      drawFrame(step, detectTheme());
    }, FRAME_MS);
  }

  function renderNow() {
    drawFrame(isReducedMotion() ? STATIC_STEP : step, detectTheme());
  }

  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'hidden') {
      stopLoop();
    } else {
      startLoop();
    }
  });

  if (reducedMotionMq) {
    var onMotionChange = function () {
      startLoop();
    };
    if (reducedMotionMq.addEventListener) {
      reducedMotionMq.addEventListener('change', onMotionChange);
    } else if (reducedMotionMq.addListener) {
      reducedMotionMq.addListener(onMotionChange);
    }
  }

  if (typeof MutationObserver !== 'undefined') {
    var mo = new MutationObserver(function () {
      renderNow();
    });
    mo.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme', 'class']
    });
  }

  window.GioAnimatedFavicon = { renderNow: renderNow };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', startLoop, { once: true });
  } else {
    startLoop();
  }
})();
