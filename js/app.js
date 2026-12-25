/* ============================================================================
   js/app.js — ddos.gioguarin.com v2 SOCC Threat Intelligence Controller
   Wires EarthRenderer + SiemClient + Telemetry HUD + Filters + Inspector
   ============================================================================ */
(function (global) {
  'use strict';

  const MAX_FEED_ITEMS = 220;

  // Global honeypot sensor candidates staged visually in Yellow before CIS hardening & launch
  const STAGED_SENSORS = [
    {
      id: 'staged-eu-central',
      name: 'Frankfurt Honeypot',
      region: 'eu-central',
      provider: 'Regional Honeypot',
      lat: 50.1109,
      lon: 8.6821,
      status: 'staged',
      stageNote: 'Pending CIS Level 1 hardening & launch',
      eventCount: 0
    },
    {
      id: 'staged-ap-south',
      name: 'Singapore Honeypot',
      region: 'ap-south',
      provider: 'Regional Honeypot',
      lat: 1.3521,
      lon: 103.8198,
      status: 'staged',
      stageNote: 'Pending CIS Level 1 hardening & launch',
      eventCount: 0
    },
    {
      id: 'staged-ap-northeast',
      name: 'Tokyo Honeypot',
      region: 'ap-northeast',
      provider: 'Regional Honeypot',
      lat: 35.6762,
      lon: 139.6503,
      status: 'staged',
      stageNote: 'Pending CIS Level 1 hardening & launch',
      eventCount: 0
    },
    {
      id: 'staged-br-gru',
      name: 'São Paulo Honeypot',
      region: 'br-gru',
      provider: 'Regional Honeypot',
      lat: -23.5505,
      lon: -46.6333,
      status: 'staged',
      stageNote: 'CIS Level 1 hardening in progress',
      eventCount: 0
    },
    {
      id: 'staged-us-mia',
      name: 'Miami Honeypot',
      region: 'us-mia',
      provider: 'Regional Honeypot',
      lat: 25.7617,
      lon: -80.1918,
      status: 'staged',
      stageNote: 'CIS Level 1 hardening in progress',
      eventCount: 0
    }
  ];

  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatCompact(n) {
    const num = Number(n) || 0;
    if (num >= 1e6) return (num / 1e6).toFixed(1) + 'M';
    if (num >= 1e4) return (num / 1e3).toFixed(1) + 'K';
    return num.toLocaleString();
  }

  function formatBytes(b) {
    const n = Number(b) || 0;
    if (n <= 0) return '0 B';
    if (n >= 1048576) return (n / 1048576).toFixed(1) + ' MB';
    if (n >= 1024) return (n / 1024).toFixed(1) + ' KB';
    return n + ' B';
  }

  function formatTimeShort(ts) {
    const d = new Date(ts);
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    const ss = String(d.getSeconds()).padStart(2, '0');
    return hh + ':' + mm + ':' + ss;
  }

  class ThreatSoccApp {
    constructor() {
      this.state = {
        theme: this._loadSavedTheme(),
        viewMode: '3d',
        wireframeMode: false,
        vectorFilter: 'all',
        hideScanners: false,
        sfxEnabled: false,
        autoRotate: true,
        axisLocked: false,
        wsState: 'connecting',
        playbackMode: 'live',
        sensors: [],
        disabledSensors: new Set(),
        selectedSensorId: null,
        serverStats: null,
        events: [],        // newest-first buffer for feed (real SIEM events only)
        selectedEvent: null,
        mobileTab: 'map',  // always open to an unobstructed Map Only view for visitors
        mobileSheetExpanded: false,
        santaEnabled: this._getInitialSantaEnabled(),
        santaFollow: false,
        santaCollapsed: true, // start SANTA1 HUD minimized as a compact pill
        santaForceReplay: this._hasSantaUrlForce()
      };

      this.dom = this._queryDom();
      this.renderer = null;
      this.siem = null;
      this.feedRenderQueued = false;
      this._compareChartMode = 'countries';
      this._lastCompareData = null;
    }

    _hasSantaUrlForce() {
      try {
        const q = new URL(window.location.href).searchParams.get('santa');
        return q === '1' || q === 'true' || q === 'sim' || q === 'replay';
      } catch (_) {
        return false;
      }
    }

    _getInitialSantaEnabled() {
      try {
        const q = new URL(window.location.href).searchParams.get('santa');
        if (q === '0' || q === 'off' || q === 'false') return false;
        if (q === '1' || q === 'true' || q === 'sim' || q === 'replay') return true;
        const saved = sessionStorage.getItem('ddos-santa-enabled');
        if (saved === '1') return true;
        if (saved === '0') return false;
      } catch (_) {}
      if (global.SantaTracker && global.SantaTracker.getSeasonalContext) {
        return Boolean(global.SantaTracker.getSeasonalContext(Date.now()).inSeasonalWindow);
      }
      return false;
    }

    _readSharedThemeCookie() {
      try {
        const m = document.cookie.match(/(?:^|;\s*)gio_theme=(dark|light)(?:;|$)/);
        return m ? m[1] : null;
      } catch (_) {
        return null;
      }
    }

    _writeSharedThemeCookie(clean) {
      try {
        const host = location.hostname || '';
        const isGio = host === 'gioguarin.com' || host.endsWith('.gioguarin.com');
        const domPart = isGio ? '; Domain=.gioguarin.com' : '';
        const secPart = location.protocol === 'https:' ? '; Secure' : '';
        document.cookie = 'gio_theme=' + clean + '; Path=/' + domPart + '; Max-Age=31536000; SameSite=Lax' + secPart;
      } catch (_) {}
    }

    _loadSavedTheme() {
      try {
        const url = new URL(window.location.href);
        const qTheme = url.searchParams.get('theme');
        if (qTheme === 'light' || qTheme === 'dark') {
          url.searchParams.delete('theme');
          window.history.replaceState({}, '', url.toString());
          this._writeSharedThemeCookie(qTheme);
          try { localStorage.setItem('ddos-socc-theme', qTheme); } catch (_) {}
          return qTheme;
        }
      } catch (_) {}
      const cookieTheme = this._readSharedThemeCookie();
      if (cookieTheme === 'light' || cookieTheme === 'dark') return cookieTheme;
      try {
        const saved = localStorage.getItem('ddos-socc-theme');
        if (saved === 'light' || saved === 'dark') return saved;
      } catch (_) {}
      return 'dark';
    }

    _queryDom() {
      const $ = (id) => document.getElementById(id);
      return {
        shell: $('app-shell'),
        stage: $('stage'),
        canvas3d: $('globe-canvas'),
        canvas2d: $('map2d-canvas'),
        loader: $('stage-loader'),
        tooltip: $('globe-tooltip'),
        stageArcCount: $('stage-arc-count'),

        statusPill: $('live-status-pill'),
        statusText: $('live-status-text'),
        statusShort: $('live-status-short'),

        kpiTotal: $('kpi-total'),
        kpiEpm: $('kpi-epm'),
        kpiIps: $('kpi-ips'),
        kpiAof: $('kpi-aof'),
        kpiChipAof: $('kpi-chip-aof'),
        kpiTopVector: $('kpi-top-vector'),
        sparkArea: $('spark-area'),
        sparkLine: $('spark-line'),

        btnHideScanners: $('btn-hide-scanners'),
        btnViewMode: $('btn-view-mode'),
        viewModeLabel: $('view-mode-label'),
        btnSurfaceMode: $('btn-surface-mode'),
        surfaceModeLabel: $('surface-mode-label'),
        btnTheme: $('btn-theme'),
        themeLabel: $('theme-label'),
        btnSfx: $('btn-sfx'),
        sfxLabel: $('sfx-label'),
        btnSanta: $('btn-santa-tracker'),
        toggleLeftRail: $('toggle-left-rail'),
        toggleRightRail: $('toggle-right-rail'),

        santaHudCard: $('santa-hud-card'),
        btnSantaBrandToggle: $('btn-santa-brand-toggle'),
        santaHudDot: $('santa-hud-dot'),
        santaMiniDest: $('santa-mini-dest'),
        santaPhaseBadge: $('santa-phase-badge'),
        btnSantaLocate: $('btn-santa-locate'),
        btnSantaFollow: $('btn-santa-follow'),
        btnSantaCollapse: $('btn-santa-collapse'),
        btnSantaClose: $('btn-santa-close'),
        santaRouteLabel: $('santa-route-label'),
        santaEtaVal: $('santa-eta-val'),
        santaCityMain: $('santa-city-main'),
        santaCitySub: $('santa-city-sub'),
        santaProgressBar: $('santa-progress-bar'),
        santaGiftsVal: $('santa-gifts-val'),
        santaSpeedVal: $('santa-speed-val'),
        santaStopsVal: $('santa-stops-val'),
        santaFlLabel: $('santa-fl-label'),
        santaFlVal: $('santa-fl-val'),
        santaCoordsVal: $('santa-coords-val'),
        santaModeNote: $('santa-mode-note'),

        // Mobile Dock, Sheet, Sensors & Synced Stats Controls
        mobileDock: $('mobile-dock'),
        mobileSheetBar: $('mobile-sheet-bar'),
        mobileSheetTitle: $('mobile-sheet-title'),
        mobileSheetExpand: $('mobile-sheet-expand'),
        mobileSheetClose: $('mobile-sheet-close'),
        mobileTabFeedDot: $('mobile-tab-feed-dot'),
        mobileTabSensorsBadge: $('mobile-tab-sensors-badge'),
        mobileSensorsCount: $('mobile-sensors-count'),
        mobileSensorsClearFilter: $('mobile-sensors-clear-filter'),
        mobileSensorsList: $('mobile-sensors-list'),
        stageSensorChip: $('stage-sensor-chip'),
        stageSensorChipName: $('stage-sensor-chip-name'),
        btnStageClearSensor: $('btn-stage-clear-sensor'),

        mobileUtcClock: $('mobile-utc-clock'),
        mobileStatusSummary: $('mobile-status-summary'),
        mobileKpiTotal: $('mobile-kpi-total'),
        mobileKpiEpm: $('mobile-kpi-epm'),
        mobileKpiIps: $('mobile-kpi-ips'),
        mobileKpiTopVector: $('mobile-kpi-top-vector'),
        mobileKpiAof: $('mobile-kpi-aof'),
        mobileKpiAiSessions: $('mobile-kpi-ai-sessions'),

        aofLiveBadge: $('aof-live-badge'),
        aofEventsVal: $('aof-events-val'),
        aofSessionsVal: $('aof-sessions-val'),
        aofOaVal: $('aof-oa-val'),
        aofTripwiresVal: $('aof-tripwires-val'),
        aofSharePct: $('aof-share-pct'),
        aofShareBar: $('aof-share-bar'),
        mobileSparkArea: $('mobile-spark-area'),
        mobileSparkLine: $('mobile-spark-line'),

        mobileModeLive: $('mobile-mode-live'),
        mobileModeReplay1h: $('mobile-mode-replay-1h'),
        mobileModeReplay24h: $('mobile-mode-replay-24h'),
        mobileBtnReplayPlay: $('mobile-btn-replay-play'),
        mobileBtnReplaySpeed: $('mobile-btn-replay-speed'),
        mobileReplayScrubber: $('mobile-replay-scrubber'),
        mobileReplayCanaryTicks: $('mobile-replay-canary-ticks'),
        mobileReplayTimeLabel: $('mobile-replay-time-label'),

        mobileBtnSurfaceMode: $('mobile-btn-surface-mode'),
        mobileSurfaceLabel: $('mobile-surface-label'),
        mobileBtnSfx: $('mobile-btn-sfx'),
        mobileSfxLabel: $('mobile-sfx-label'),
        mobileBtnHideScanners: $('mobile-btn-hide-scanners'),
        mobileScannersLabel: $('mobile-scanners-label'),
        mobileBtnSanta: $('mobile-btn-santa'),
        mobileSantaLabel: $('mobile-santa-label'),

        vectorFilterList: $('vector-filter-list'),
        topCountriesList: $('top-countries-list'),
        topAsnsList: $('top-asns-list'),
        topPortsList: $('top-ports-list'),
        topMitreList: $('top-mitre-list'),

        btnAutoRotate: $('btn-autorotate'),
        btnAxisLock: $('btn-axis-lock'),
        btnResetView: $('btn-reset-view'),
        btnZoomIn: $('btn-zoom-in'),
        btnZoomOut: $('btn-zoom-out'),

        feedCount: $('feed-count'),
        feedFilterSummary: $('feed-filter-summary'),
        btnClearSelection: $('btn-clear-selection'),
        feedList: $('siem-feed-list'),

        inspector: $('event-inspector'),
        inspVectorBadge: $('insp-vector-badge'),
        inspTime: $('insp-time'),
        inspSrcLabel: $('insp-src-label'),
        inspSrcIp: $('insp-src-ip'),
        inspOrigin: $('insp-origin'),
        inspAsn: $('insp-asn'),
        inspSensorLabel: $('insp-sensor-label'),
        inspSensor: $('insp-sensor'),
        inspProtoPort: $('insp-proto-port'),
        inspMitre: $('insp-mitre'),
        inspVolume: $('insp-volume'),
        inspScanner: $('insp-scanner'),
        inspPayloadWrap: $('insp-payload-wrap'),
        inspPayload: $('insp-payload'),
        btnCopyEvent: $('btn-copy-event'),
        btnCloseInspector: $('btn-close-inspector'),

        sensorHealthList: $('sensor-health-list'),
        modeLive: $('mode-live'),
        modeReplay1h: $('mode-replay-1h'),
        modeReplay24h: $('mode-replay-24h'),
        btnReplayPlay: $('btn-replay-play'),
        btnReplaySpeed: $('btn-replay-speed'),
        replayScrubber: $('replay-scrubber'),
        replayCanaryTicks: $('replay-canary-ticks'),
        replayTimeLabel: $('replay-time-label')
      };
    }

    async init() {
      this._applyTheme(this.state.theme, false);
      this._setMobileTab(this.state.mobileTab);
      this._bindControls();

      this.renderer = new global.EarthRenderer({
        stageEl: this.dom.stage,
        canvas3d: this.dom.canvas3d,
        canvas2d: this.dom.canvas2d,
        theme: this.state.theme,
        onHover: (hit, x, y) => this._handleStageHover(hit, x, y),
        onSelect: (hit) => this._handleStageSelect(hit),
        onActiveCountChange: (count) => {
          this.dom.stageArcCount.textContent = count + (count === 1 ? ' active arc' : ' active arcs');
        },
        onSantaFollowChange: (following) => {
          this.state.santaFollow = Boolean(following);
          if (this.dom.btnSantaFollow) {
            this.dom.btnSantaFollow.classList.toggle('active', this.state.santaFollow);
            this.dom.btnSantaFollow.setAttribute('aria-pressed', this.state.santaFollow ? 'true' : 'false');
            this.dom.btnSantaFollow.textContent = this.state.santaFollow ? 'Locked' : 'Follow';
          }
        }
      });

      try {
        await this.renderer.init();
      } catch (err) {
        console.error('[SOCC] Renderer initialization failed:', err);
      } finally {
        this.dom.loader.classList.add('fade-out');
        setTimeout(() => this.dom.loader.classList.add('hidden'), 380);
      }

      this._initSantaTracker();

      this.siem = new global.SiemClient({
        onStatusChange: (wsState, mode) => this._handleStatusChange(wsState, mode),
        onStats: (stats) => this._handleStats(stats),
        onSensors: (sensors) => this._handleSensors(sensors),
        onReplayLoaded: (events, hours) => this._handleReplayLoaded(events, hours),
        onEvent: (ev, meta) => this._handleEvent(ev, meta),
        onReplayProgress: (frac, label, playing) => this._handleReplayProgress(frac, label, playing)
      });

      this.siem.start();
    }

    /* ========================================================================
       Event Handlers from SiemClient
       ======================================================================== */
    _handleStatusChange(wsState, mode) {
      this.state.wsState = wsState;
      this.state.playbackMode = mode;
      this._renderStatusPill();
    }

    _renderStatusPill() {
      const pill = this.dom.statusPill;
      const text = this.dom.statusText;
      pill.classList.remove('status-live', 'status-replay', 'status-connecting', 'status-standby');

      const onlineCount = this.state.sensors.filter((s) => s.status === 'online').length;
      const stagedCount = this.state.sensors.filter((s) => s.status === 'staged').length;
      const sensorSuffix =
        (onlineCount > 0 ? ' · ' + onlineCount + ' Live' : '') +
        (stagedCount > 0 ? ' · ' + stagedCount + ' Staged' : '');

      if (this.state.playbackMode === 'replay24h') {
        pill.classList.add('status-replay');
        text.textContent = '24H REPLAY';
        if (this.dom.statusShort) this.dom.statusShort.textContent = '24H';
      } else if (this.state.playbackMode === 'replay1h') {
        pill.classList.add('status-replay');
        text.textContent = '1H REPLAY';
        if (this.dom.statusShort) this.dom.statusShort.textContent = '1H';
      } else if (this.state.wsState === 'live') {
        pill.classList.add('status-live');
        text.textContent = 'LIVE SIEM' + sensorSuffix;
        if (this.dom.statusShort) this.dom.statusShort.textContent = 'LIVE';
      } else if (this.state.wsState === 'connecting') {
        pill.classList.add('status-connecting');
        text.textContent = 'CONNECTING...';
        if (this.dom.statusShort) this.dom.statusShort.textContent = 'SYNC';
      } else {
        pill.classList.add('status-standby');
        text.textContent = onlineCount > 0 ? ('STANDBY' + sensorSuffix) : 'STANDBY';
        if (this.dom.statusShort) this.dom.statusShort.textContent = 'OFF';
      }

      if (this.dom.mobileStatusSummary) {
        this.dom.mobileStatusSummary.textContent = text.textContent;
      }
    }

    _handleSensors(sensors) {
      const live = Array.isArray(sensors) ? sensors.slice() : [];
      const liveRegions = new Set(live.map((s) => s.region));
      const merged = live.slice();
      for (let i = 0; i < STAGED_SENSORS.length; i++) {
        const st = STAGED_SENSORS[i];
        if (!liveRegions.has(st.region)) {
          merged.push(Object.assign({}, st));
        }
      }
      this.state.sensors = merged;
      if (this.renderer) {
        this.renderer.setSensors(this.state.sensors);
      }
      this._renderSensorHealth();
      this._renderStatusPill();
    }

    _handleStats(stats) {
      if (!stats) return;
      this.state.serverStats = stats;
      this._renderAnalytics();
    }

    _handleReplayLoaded(events) {
      // Store newest-first for SIEM feed while keeping real chronological order intact
      const newestFirst = events.slice().reverse();
      this.state.events = newestFirst.slice(0, MAX_FEED_ITEMS);
      this._renderReplayCanaryTicks(events);
      this._scheduleFeedRender();
      this._renderAnalytics();
    }

    _renderReplayCanaryTicks(events) {
      const list = Array.isArray(events) ? events : [];
      const containers = [this.dom.replayCanaryTicks, this.dom.mobileReplayCanaryTicks].filter(Boolean);
      if (!containers.length) return;
      if (list.length < 2) {
        containers.forEach((c) => { c.innerHTML = ''; });
        return;
      }
      const minTs = list[0].ts;
      const maxTs = Math.max(list[list.length - 1].ts, minTs + 1000);
      const span = Math.max(1, maxTs - minTs);
      const canaries = list.filter((e) => e && e.isCanaryExfil);
      if (!canaries.length) {
        containers.forEach((c) => { c.innerHTML = ''; });
        return;
      }
      const html = canaries.map((ev) => {
        const frac = Math.max(0.005, Math.min(0.995, (ev.ts - minTs) / span));
        const pct = (frac * 100).toFixed(2);
        const sShort = (ev.dstSensorName || 'Honeypot').replace(/\s*\([^)]*\)/g, '');
        const c2Target = [ev.exfilIp || 'C2', ev.exfilCountryCode || ev.exfilCountry].filter(Boolean).join(' · ');
        const tip = 'Canary Exfil (' + formatTimeShort(ev.ts) + ') · ' + sShort + ' -> ' + c2Target;
        return (
          '<button type="button" class="canary-tick-pin" style="left:' + pct + '%" ' +
            'data-seek-frac="' + frac.toFixed(5) + '" data-event-id="' + escapeHtml(ev.id) + '" ' +
            'title="' + escapeHtml(tip) + '" aria-label="' + escapeHtml(tip) + '"></button>'
        );
      }).join('');
      containers.forEach((c) => { c.innerHTML = html; });
    }

    _handleEvent(ev, meta) {
      if (!ev) return;

      // Spawn ballistic arc on globe/map
      if (this.renderer) {
        this.renderer.spawnAttack(ev);
      }

      // Add live WebSocket events to top of SIEM feed and bump real counters
      if (meta && meta.source === 'ws') {
        this.state.events.unshift(ev);
        if (this.state.events.length > MAX_FEED_ITEMS) {
          this.state.events.length = MAX_FEED_ITEMS;
        }
        if (this.state.serverStats) {
          this.state.serverStats.totalAttacks += 1;
          if (this.state.serverStats.vectorCounts[ev.vector] !== undefined) {
            this.state.serverStats.vectorCounts[ev.vector] += 1;
          }
        }
        // Increment matching sensor count
        for (let i = 0; i < this.state.sensors.length; i++) {
          const s = this.state.sensors[i];
          if (s.id === ev.dstSensorId || s.name === ev.dstSensorName || (s.region && s.region === ev.dstRegion)) {
            s.eventCount = (s.eventCount || 0) + 1;
            break;
          }
        }
        this._scheduleFeedRender();
        this._renderAnalytics();
        this._renderSensorHealth();
      }
    }

    _handleReplayProgress(frac, label, playing) {
      const clamped = Math.max(0, Math.min(1, frac));
      const valStr = String(Math.round(clamped * 1000));
      const lbl = label || 'LIVE';
      const icon = playing ? '❚❚' : '▶';
      this.dom.replayScrubber.value = valStr;
      this.dom.replayTimeLabel.textContent = lbl;
      this.dom.btnReplayPlay.textContent = icon;
      if (this.dom.mobileReplayScrubber) this.dom.mobileReplayScrubber.value = valStr;
      if (this.dom.mobileReplayTimeLabel) this.dom.mobileReplayTimeLabel.textContent = lbl;
      if (this.dom.mobileBtnReplayPlay) this.dom.mobileBtnReplayPlay.textContent = icon;
    }

    /* ========================================================================
       Analytics, Sparkline & Left Intel Rail Rendering
       ======================================================================== */
    _computeClientRollup(events) {
      const vectorCounts = { canary: 0, ssh: 0, l7: 0, udp: 0, remote: 0, scan: 0 };
      const countries = new Map();
      const asns = new Map();
      const ports = new Map();
      const mitre = new Map();
      const ipSet = new Set();

      // 24 hourly sparkline buckets
      const now = Date.now();
      const buckets = new Array(24).fill(0);

      for (let i = 0; i < events.length; i++) {
        const e = events[i];
        if (vectorCounts[e.vector] !== undefined) vectorCounts[e.vector]++;
        if (e.srcIp && e.srcIp !== '—') ipSet.add(e.srcIp);

        const cKey = (e.srcCountryCode || e.srcCountry || 'UNK');
        const cCur = countries.get(cKey) || { code: e.srcCountryCode || '??', name: e.srcCountry || 'Unknown', count: 0 };
        cCur.count++;
        countries.set(cKey, cCur);

        const aLabel = e.srcOrg || e.srcAsn || 'Unclassified ASN';
        const aCur = asns.get(aLabel) || { asn: e.srcAsn, org: aLabel, count: 0 };
        aCur.count++;
        asns.set(aLabel, aCur);

        if (e.dstPort) {
          const pKey = e.dstPort + '/' + e.protocol;
          const pCur = ports.get(pKey) || { port: e.dstPort, protocol: e.protocol, count: 0 };
          pCur.count++;
          ports.set(pKey, pCur);
        }

        if (e.mitreId) {
          const mCur = mitre.get(e.mitreId) || { id: e.mitreId, name: e.mitreName, count: 0 };
          mCur.count++;
          mitre.set(e.mitreId, mCur);
        }

        const ageHrs = (now - e.ts) / 3600000;
        if (ageHrs >= 0 && ageHrs < 24) {
          const bIdx = Math.min(23, Math.max(0, 23 - Math.floor(ageHrs)));
          buckets[bIdx]++;
        }
      }

      const sortDesc = (arr) => arr.sort((a, b) => b.count - a.count);
      let topVecKey = null;
      let topVecCnt = 0;
      Object.keys(vectorCounts).forEach((k) => {
        if (vectorCounts[k] > topVecCnt) {
          topVecCnt = vectorCounts[k];
          topVecKey = k;
        }
      });

      const meta = global.SiemClient.VECTOR_META;
      return {
        totalAttacks: events.length,
        eventsPerMin: events.length / (24 * 60),
        uniqueIps: ipSet.size,
        topVectorLabel: topVecKey && meta[topVecKey] ? meta[topVecKey].label : '—',
        vectorCounts: vectorCounts,
        topCountries: sortDesc(Array.from(countries.values())).slice(0, 6),
        topAsns: sortDesc(Array.from(asns.values())).slice(0, 5),
        topPorts: sortDesc(Array.from(ports.values())).slice(0, 8),
        topMitre: sortDesc(Array.from(mitre.values())).slice(0, 5),
        timeline: buckets.map((c) => ({ count: c }))
      };
    }

    _renderAnalytics() {
      const filteredEvents = this.state.events.filter((e) => {
        if (this.state.hideScanners && e.isScanner) return false;
        if (e.dstSensorId && this.state.disabledSensors.has(e.dstSensorId)) return false;
        if (this.state.selectedSensorId && e.dstSensorId !== this.state.selectedSensorId) return false;
        return true;
      });

      const clientRollup = this._computeClientRollup(filteredEvents);
      // Prefer authoritative 24h /api/stats when unfiltered; fall back to client rollup when Hide Scanners, sensor filter, or sensor switches are active
      const useServer = Boolean(this.state.serverStats) &&
        !this.state.hideScanners &&
        !this.state.selectedSensorId &&
        this.state.disabledSensors.size === 0;
      const stats = useServer ? this.state.serverStats : clientRollup;

      const totalStr = formatCompact(stats.totalAttacks);
      const epmStr = (Number(stats.eventsPerMin) || 0).toFixed(1);
      const ipsStr = formatCompact(stats.uniqueIps);
      const topVecStr = stats.topVectorLabel || '—';

      this.dom.kpiTotal.textContent = totalStr;
      this.dom.kpiEpm.textContent = epmStr;
      this.dom.kpiIps.textContent = ipsStr;
      this.dom.kpiTopVector.textContent = topVecStr;

      if (this.dom.mobileKpiTotal) this.dom.mobileKpiTotal.textContent = totalStr;
      if (this.dom.mobileKpiEpm) this.dom.mobileKpiEpm.textContent = epmStr;
      if (this.dom.mobileKpiIps) this.dom.mobileKpiIps.textContent = ipsStr;
      if (this.dom.mobileKpiTopVector) this.dom.mobileKpiTopVector.textContent = topVecStr;

      // AI Traps & Autonomous Offensive Frameworks (AOF) telemetry
      const serverAi = this.state.serverStats && this.state.serverStats.aiTraps;
      const clientAiEvents = filteredEvents.filter((e) =>
        [11434, 8000, 7860, 3000, 8888].includes(Number(e.dstPort)) ||
        /AI-ACTOR-PROBE|LLM-GAME-TRAP|LLM-TRIPWIRE/i.test(String(e.payload || ''))
      ).length;
      const aofEventsNum = serverAi ? serverAi.aofAttributedEvents : clientAiEvents;
      const aiSessionsNum = serverAi ? serverAi.sessionsWindow : 0;
      const oaSessionsNum = serverAi ? serverAi.oaCorrelatedSessions : 0;
      const tripwiresNum = serverAi ? serverAi.canaryTripwires : 0;
      const liveTrapsNum = serverAi ? serverAi.liveNow : 0;
      const sharePct = serverAi ? Math.max(0, Math.min(100, serverAi.aofSharePct)) : (clientAiEvents > 0 ? 100 : 0);

      if (this.dom.kpiAof) this.dom.kpiAof.textContent = formatCompact(aofEventsNum);
      if (this.dom.kpiChipAof && serverAi) {
        this.dom.kpiChipAof.title =
          formatCompact(aofEventsNum) + ' AOF-attributed attacks across ' +
          formatCompact(aiSessionsNum) + ' wild AI Trap sessions (' +
          sharePct.toFixed(1) + '% AOF share, ' +
          tripwiresNum + ' canary exfil tripwires)';
      }
      if (this.dom.mobileKpiAof) this.dom.mobileKpiAof.textContent = formatCompact(aofEventsNum);
      if (this.dom.mobileKpiAiSessions) this.dom.mobileKpiAiSessions.textContent = formatCompact(aiSessionsNum);
      if (this.dom.aofEventsVal) this.dom.aofEventsVal.textContent = formatCompact(aofEventsNum);
      if (this.dom.aofSessionsVal) this.dom.aofSessionsVal.textContent = formatCompact(aiSessionsNum);
      if (this.dom.aofOaVal) this.dom.aofOaVal.textContent = formatCompact(oaSessionsNum);
      if (this.dom.aofTripwiresVal) this.dom.aofTripwiresVal.textContent = formatCompact(tripwiresNum);
      if (this.dom.aofSharePct) this.dom.aofSharePct.textContent = sharePct.toFixed(0) + '%';
      if (this.dom.aofShareBar) this.dom.aofShareBar.style.width = Math.max(sharePct > 0 ? 4 : 0, Math.round(sharePct)) + '%';
      if (this.dom.aofLiveBadge) {
        this.dom.aofLiveBadge.textContent = liveTrapsNum > 0 ? (liveTrapsNum + ' LIVE · 6 NODES') : '6 NODES';
        this.dom.aofLiveBadge.classList.toggle('aof-badge-hot', liveTrapsNum > 0);
      }

      // Sparkline
      const timeline = (stats.timeline && stats.timeline.length >= 2) ? stats.timeline : clientRollup.timeline;
      this._renderSparkline(timeline);

      // Vector filter pill counts
      const vc = (useServer && stats.vectorCounts && Object.values(stats.vectorCounts).some((n) => n > 0))
        ? stats.vectorCounts
        : clientRollup.vectorCounts;
      const canaryCnt = vc.canary || clientRollup.vectorCounts.canary || tripwiresNum || 0;
      const totalVec = canaryCnt + (vc.ssh || 0) + (vc.l7 || 0) + (vc.udp || 0) + (vc.remote || 0) + (vc.scan || 0);
      const countMap = { all: totalVec || stats.totalAttacks || 0, canary: canaryCnt, ssh: vc.ssh || 0, l7: vc.l7 || 0, udp: vc.udp || 0, remote: vc.remote || 0, scan: vc.scan || 0 };

      this.dom.vectorFilterList.querySelectorAll('[data-count-for]').forEach((el) => {
        const key = el.getAttribute('data-count-for');
        el.textContent = formatCompact(countMap[key] || 0);
      });

      // Top Countries
      const countries = (useServer && stats.topCountries && stats.topCountries.length) ? stats.topCountries.slice(0, 6) : clientRollup.topCountries;
      this._renderMeterList(this.dom.topCountriesList, countries, (c) => ({
        prefix: c.code || '',
        label: c.name || 'Unknown',
        count: c.count
      }), 'No country telemetry');

      // Top ASNs
      const asns = (useServer && stats.topAsns && stats.topAsns.length) ? stats.topAsns.slice(0, 5) : clientRollup.topAsns;
      this._renderMeterList(this.dom.topAsnsList, asns, (a) => ({
        prefix: a.asn ? ('AS' + String(a.asn).replace(/^AS/i, '')) : '',
        label: a.org || a.asn || 'Unknown ASN',
        count: a.count
      }), 'No ASN telemetry');

      // Top Ports
      const ports = (useServer && stats.topPorts && stats.topPorts.length) ? stats.topPorts.slice(0, 8) : clientRollup.topPorts;
      if (!ports.length) {
        this.dom.topPortsList.innerHTML = '<div class="empty-inline">No port telemetry</div>';
      } else {
        this.dom.topPortsList.innerHTML = ports.map((p) => {
          const proto = p.protocol ? ' ' + escapeHtml(p.protocol) : '';
          return '<span class="port-chip">:' + escapeHtml(p.port) + proto + ' <small>' + formatCompact(p.count) + '</small></span>';
        }).join('');
      }

      // Top MITRE ATT&CK
      const mitre = (useServer && stats.topMitre && stats.topMitre.length) ? stats.topMitre.slice(0, 5) : clientRollup.topMitre;
      if (!mitre.length) {
        this.dom.topMitreList.innerHTML = '<div class="empty-inline">No technique mappings</div>';
      } else {
        this.dom.topMitreList.innerHTML = mitre.map((m) => (
          '<div class="mitre-row">' +
            '<div class="mitre-left">' +
              '<span class="mitre-id">' + escapeHtml(m.id) + '</span>' +
              '<span class="mitre-name" title="' + escapeHtml(m.name) + '">' + escapeHtml(m.name || 'Technique') + '</span>' +
            '</div>' +
            '<span class="meter-val mono">' + formatCompact(m.count) + '</span>' +
          '</div>'
        )).join('');
      }
    }

    _renderMeterList(container, items, extractFn, emptyMsg) {
      if (!items || !items.length) {
        container.innerHTML = '<div class="empty-inline">' + escapeHtml(emptyMsg) + '</div>';
        return;
      }
      const max = Math.max(1, items[0].count || 1);
      container.innerHTML = items.map((item) => {
        const d = extractFn(item);
        const pct = Math.max(4, Math.round((d.count / max) * 100));
        const prefixHtml = d.prefix ? '<span class="meter-cc">' + escapeHtml(d.prefix) + '</span>' : '';
        return (
          '<div class="meter-row">' +
            '<div class="meter-top">' +
              '<span class="meter-label" title="' + escapeHtml(d.label) + '">' + prefixHtml + escapeHtml(d.label) + '</span>' +
              '<span class="meter-val mono">' + formatCompact(d.count) + '</span>' +
            '</div>' +
            '<div class="meter-track"><div class="meter-fill" style="width:' + pct + '%"></div></div>' +
          '</div>'
        );
      }).join('');
    }

    _renderSparkline(buckets) {
      const W = 112;
      const H = 24;
      if (!buckets || buckets.length < 2) {
        const flat = 'M0,' + (H - 2) + ' L' + W + ',' + (H - 2);
        this.dom.sparkLine.setAttribute('d', flat);
        this.dom.sparkArea.setAttribute('d', '');
        if (this.dom.mobileSparkLine) this.dom.mobileSparkLine.setAttribute('d', flat);
        if (this.dom.mobileSparkArea) this.dom.mobileSparkArea.setAttribute('d', '');
        return;
      }
      const vals = buckets.map((b) => Number(b.count) || 0);
      const max = Math.max(1, Math.max.apply(null, vals));
      const pts = vals.map((v, i) => {
        const x = (i / (vals.length - 1)) * W;
        const y = (H - 2) - (v / max) * (H - 5);
        return [x.toFixed(1), y.toFixed(1)];
      });
      const lineD = 'M' + pts.map((p) => p[0] + ',' + p[1]).join(' L');
      const areaD = lineD + ' L' + W + ',' + H + ' L0,' + H + ' Z';
      this.dom.sparkLine.setAttribute('d', lineD);
      this.dom.sparkArea.setAttribute('d', areaD);
      if (this.dom.mobileSparkLine) this.dom.mobileSparkLine.setAttribute('d', lineD);
      if (this.dom.mobileSparkArea) this.dom.mobileSparkArea.setAttribute('d', areaD);
    }

    /* ========================================================================
       Bottom Sensor Health Pills
       ======================================================================== */
    _renderSensorHealth() {
      const wrap = this.dom.sensorHealthList;
      const mobileList = this.dom.mobileSensorsList;
      const count = this.state.sensors.length;

      if (this.dom.mobileSensorsCount) {
        this.dom.mobileSensorsCount.textContent = count + (count === 1 ? ' node' : ' nodes');
      }
      if (this.dom.mobileTabSensorsBadge) {
        this.dom.mobileTabSensorsBadge.textContent = String(count);
      }

      const focusedSensor = this.state.selectedSensorId
        ? this.state.sensors.find((s) => s.id === this.state.selectedSensorId)
        : null;
      if (this.dom.mobileSensorsClearFilter) {
        this.dom.mobileSensorsClearFilter.classList.toggle('hidden', !focusedSensor);
      }
      if (this.dom.mobileTabFeedDot) {
        this.dom.mobileTabFeedDot.classList.toggle('hidden', !focusedSensor && this.state.vectorFilter === 'all');
      }
      if (this.dom.stageSensorChip && this.dom.stageSensorChipName) {
        if (focusedSensor) {
          this.dom.stageSensorChipName.textContent = focusedSensor.name.replace(/\s*\([^)]*\)/g, '');
          this.dom.stageSensorChip.classList.remove('hidden');
        } else {
          this.dom.stageSensorChip.classList.add('hidden');
        }
      }

      if (!count) {
        wrap.innerHTML =
          '<span class="sensor-pill sensor-standby">' +
            '<span class="sensor-dot"></span>' +
            '<span>Sensors: Awaiting heartbeat</span>' +
          '</span>';
        if (mobileList) {
          mobileList.innerHTML = '<div class="empty-inline">Awaiting sensor heartbeat…</div>';
        }
        return;
      }

      wrap.innerHTML = this.state.sensors.map((s) => {
        const isStaged = s.status === 'staged';
        const isMuted = this.state.disabledSensors.has(s.id);
        const isFocused = this.state.selectedSensorId === s.id;
        const cls = (isStaged
          ? 'sensor-staged'
          : (isMuted ? 'sensor-muted' : (s.status === 'online' ? 'sensor-online' : (s.status === 'degraded' ? 'sensor-degraded' : 'sensor-standby')))) + (isFocused ? ' sensor-focused' : '');
        const shortName = s.name.replace(/\s*\([^)]*\)/g, '');
        const cnt = (!isStaged && s.eventCount) ? '<span class="sensor-cnt">' + formatCompact(s.eventCount) + '</span>' : '';
        const ctrlHtml = isStaged
          ? '<span class="sensor-stage-tag">STAGED</span>'
          : '<span class="sensor-switch ' + (isMuted ? 'off' : 'on') + '" data-toggle-sensor="' + escapeHtml(s.id) + '" title="' + (isMuted ? 'Enable live sensor stream' : 'Mute live sensor stream') + '">' + (isMuted ? 'OFF' : 'ON') + '</span>';
        const tip = isStaged
          ? (s.provider + ' — STAGED (' + (s.stageNote || 'Pending CIS hardening') + ')')
          : (s.provider + ' — ' + (isMuted ? 'STREAM MUTED' : s.status.toUpperCase()) + ' · Click switch to toggle live data');
        return (
          '<div class="sensor-pill ' + cls + '" data-sensor-id="' + escapeHtml(s.id) + '" title="' + escapeHtml(tip) + '" role="button" tabindex="0">' +
            '<span class="sensor-dot"></span>' +
            '<span class="sensor-label-txt">' + escapeHtml(shortName) + '</span>' +
            cnt +
            ctrlHtml +
          '</div>'
        );
      }).join('');

      if (mobileList) {
        mobileList.innerHTML = this.state.sensors.map((s) => {
          const isStaged = s.status === 'staged';
          const isMuted = this.state.disabledSensors.has(s.id);
          const isFocused = this.state.selectedSensorId === s.id;
          const cls = (isStaged
            ? 'sensor-staged'
            : (isMuted ? 'sensor-muted' : (s.status === 'online' ? 'sensor-online' : (s.status === 'degraded' ? 'sensor-degraded' : 'sensor-standby')))) + (isFocused ? ' sensor-focused' : '');
          const shortName = s.name.replace(/\s*\([^)]*\)/g, '');
          const metaParts = [s.region || 'global'];
          if (isStaged) {
            metaParts.push('Pending launch');
          } else if (isMuted) {
            metaParts.push('Stream muted');
          } else {
            metaParts.push(formatCompact(s.eventCount || 0) + ' hits');
          }
          const focusBadge = isFocused ? '<span class="ms-filter-tag">Filtered</span>' : '';
          const ctrlHtml = isStaged
            ? '<span class="ms-stage-pill">STAGED</span>'
            : '<button type="button" class="ms-switch ' + (isMuted ? 'off' : 'on') + '" data-toggle-sensor="' + escapeHtml(s.id) + '" aria-label="Toggle ' + escapeHtml(shortName) + ' stream">' + (isMuted ? 'OFF' : 'ON') + '</button>';
          return (
            '<div class="mobile-sensor-card ' + cls + '" data-sensor-id="' + escapeHtml(s.id) + '" role="button" tabindex="0">' +
              '<div class="ms-left">' +
                '<span class="ms-dot"></span>' +
                '<div class="ms-info">' +
                  '<div class="ms-name-row"><span class="ms-name">' + escapeHtml(shortName) + '</span>' + focusBadge + '</div>' +
                  '<span class="ms-meta mono">' + escapeHtml(metaParts.join(' · ')) + '</span>' +
                '</div>' +
              '</div>' +
              ctrlHtml +
            '</div>'
          );
        }).join('');
      }
    }

    /* ========================================================================
       Right Rail Live SIEM Feed & Event Inspector
       ======================================================================== */
    _scheduleFeedRender() {
      if (this.feedRenderQueued) return;
      this.feedRenderQueued = true;
      requestAnimationFrame(() => {
        this.feedRenderQueued = false;
        this._renderFeed();
      });
    }

    _getFilteredEvents() {
      const vf = this.state.vectorFilter;
      const hideScanners = this.state.hideScanners;
      const disabled = this.state.disabledSensors;
      const selSensor = this.state.selectedSensorId;
      return this.state.events.filter((e) => {
        if (hideScanners && e.isScanner) return false;
        if (vf !== 'all' && e.vector !== vf) return false;
        if (e.dstSensorId && disabled.has(e.dstSensorId)) return false;
        if (selSensor && e.dstSensorId !== selSensor) return false;
        return true;
      });
    }

    _toggleSensorFilter(sensor) {
      if (!sensor || this.state.selectedSensorId === sensor.id) {
        this.state.selectedSensorId = null;
      } else {
        this.state.selectedSensorId = sensor.id;
        if (this.renderer && Number.isFinite(sensor.lat) && Number.isFinite(sensor.lon)) {
          this.renderer.focusOn(sensor.lat, sensor.lon, 390);
        }
      }
      this._renderSensorHealth();
      this._scheduleFeedRender();
      this._renderAnalytics();
    }

    _renderFeed() {
      const visible = this._getFilteredEvents();
      const countText = visible.length + (visible.length === 1 ? ' event' : ' events');
      this.dom.feedCount.textContent = countText;
      if (this.dom.mobileSheetTitle && this.state.mobileTab === 'feed') {
        this.dom.mobileSheetTitle.textContent = 'Live SIEM Feed · ' + visible.length;
      }

      const vecLabel = this.state.vectorFilter === 'all'
        ? 'All vectors'
        : (global.SiemClient.VECTOR_META[this.state.vectorFilter]?.label || this.state.vectorFilter);
      const focusedSensor = this.state.selectedSensorId
        ? this.state.sensors.find((s) => s.id === this.state.selectedSensorId)
        : null;
      if (focusedSensor) {
        const sName = focusedSensor.name.replace(/\s*\([^)]*\)/g, '');
        this.dom.feedFilterSummary.innerHTML =
          '<span class="sensor-filter-badge">' +
            '<span>Honeypot: ' + escapeHtml(sName) + '</span>' +
            '<button type="button" class="sensor-filter-clear" id="btn-clear-sensor-filter" title="Show all honeypots">✕</button>' +
          '</span>' +
          (this.state.vectorFilter !== 'all' ? ' · ' + escapeHtml(vecLabel) : '') +
          (this.state.hideScanners ? ' · Scanners hidden' : '');
      } else {
        this.dom.feedFilterSummary.textContent = vecLabel + (this.state.hideScanners ? ' · Scanners hidden' : '');
      }

      if (!visible.length) {
        const title = this.state.events.length > 0
          ? 'No Matching SIEM Events'
          : (this.state.wsState === 'standby' ? 'SIEM Backend Unreachable' : 'Awaiting Live SIEM Events');
        const msg = this.state.events.length > 0
          ? 'Adjust vector filters or toggle "Hide Scanners" to display recorded events.'
          : (this.state.wsState === 'standby'
              ? 'Retrying connection to /ws and /api/replay automatically. Zero simulated data is displayed.'
              : 'Connected and listening for incoming honeypot events. Try Replay 24h below to review recorded attacks.');
        this.dom.feedList.innerHTML =
          '<div class="feed-empty">' +
            '<div class="feed-empty-title">' + escapeHtml(title) + '</div>' +
            '<p>' + escapeHtml(msg) + '</p>' +
          '</div>';
        return;
      }

      const selectedId = this.state.selectedEvent ? this.state.selectedEvent.id : null;
      const maxRender = Math.min(visible.length, 140);
      const parts = [];

      for (let i = 0; i < maxRender; i++) {
        const ev = visible[i];
        const isSel = selectedId && ev.id === selectedId;
        const ccHtml = ev.srcCountryCode ? '<span class="sr-cc">' + escapeHtml(ev.srcCountryCode) + '</span>' : '';
        const portText = ev.dstPort ? (':' + ev.dstPort + ' ' + ev.protocol) : ev.protocol;
        const asnText = ev.srcOrg || (ev.srcAsn ? 'AS' + ev.srcAsn : ev.srcCountry || 'Unknown');
        const scanTag = ev.isScanner
          ? '<span class="tag-scanner" title="' + escapeHtml(ev.scannerName || 'Scanner') + '">SCANNER</span>'
          : (ev.isCanaryExfil ? '<span class="tag-canary" title="Stolen honeypot credential canary redeemed by external C2">C2 EXFIL</span>' : '');
        const isHello = typeof ev.sample === 'string' && ev.sample.startsWith('[HELLO]');
        const helloLine = isHello
          ? '<div class="sr-hello">👋 ' + escapeHtml(ev.sample.slice(7).trim()) + '</div>'
          : '';
        const sensorShort = (ev.dstSensorName || 'Honeypot').replace(/\s*\([^)]*\)/g, '');
        const exfilC2Label = [ev.exfilIp || 'C2', ev.exfilCountryCode || ev.exfilCountry, ev.exfilAsn].filter(Boolean).join(' · ');
        const exfilLine = ev.isCanaryExfil
          ? '<div class="sr-exfil-route mono">' + escapeHtml(sensorShort + ' (IP Hidden) -> C2 ' + exfilC2Label) + '</div>'
          : '';
        const primaryIpDisplay = ev.isCanaryExfil
          ? (ev.crossIp && ev.exfilIp && ev.srcIp !== ev.exfilIp
              ? ('Harvester ' + ev.srcIp)
              : ('C2 ' + (ev.exfilIp || ev.srcIp)))
          : ev.srcIp;

        parts.push(
          '<button class="siem-row vec-' + escapeHtml(ev.vector) + (isSel ? ' selected' : '') + (isHello ? ' is-hello' : '') + (ev.isCanaryExfil ? ' is-canary-exfil' : '') + '" data-event-id="' + escapeHtml(ev.id) + '">' +
            '<div class="sr-top">' +
              '<span class="sr-vec vec-' + escapeHtml(ev.vector) + '">' + escapeHtml(isHello ? 'Visitor Ping' : ev.vectorLabel) + '</span>' +
              '<span class="sr-time mono">' + escapeHtml(formatTimeShort(ev.ts)) + '</span>' +
            '</div>' +
            '<div class="sr-mid">' +
              '<span class="sr-ip mono">' + ccHtml + escapeHtml(primaryIpDisplay) + '</span>' +
              '<span class="sr-port mono">' + escapeHtml(portText) + '</span>' +
            '</div>' +
            exfilLine +
            helloLine +
            '<div class="sr-bot">' +
              '<span class="sr-asn">' + escapeHtml(asnText) + '</span>' +
              '<span class="sr-tags">' + scanTag + '<span class="tag-mitre">' + escapeHtml(ev.mitreId) + '</span></span>' +
            '</div>' +
          '</button>'
        );
      }

      this.dom.feedList.innerHTML = parts.join('');
    }

    _selectEvent(ev, shouldFocus) {
      this.state.selectedEvent = ev || null;
      if (this.renderer) {
        this.renderer.selectEvent(ev, shouldFocus);
      }

      if (!ev) {
        this.dom.inspector.classList.add('hidden');
        this.dom.btnClearSelection.classList.add('hidden');
        this._scheduleFeedRender();
        return;
      }

      this.dom.btnClearSelection.classList.remove('hidden');
      this.dom.inspector.classList.remove('hidden');

      const vecColor = global.EarthRenderer.VECTOR_COLORS[ev.vector] || '#009bde';
      this.dom.inspVectorBadge.textContent = ev.vectorLabel;
      this.dom.inspVectorBadge.style.background = vecColor;
      this.dom.inspVectorBadge.style.color = ev.vector === 'canary' ? '#0f172a' : '#ffffff';
      this.dom.inspTime.textContent = ev.isoTime.replace('T', ' ').slice(0, 19) + 'Z';
      if (ev.isCanaryExfil) {
        const isTwoIp = ev.crossIp && ev.exfilIp && ev.srcIp !== ev.exfilIp;
        if (this.dom.inspSrcLabel) {
          this.dom.inspSrcLabel.textContent = isTwoIp ? 'Harvester -> C2 IP' : 'Attacker C2 IP';
        }
        this.dom.inspSrcIp.textContent = isTwoIp
          ? (ev.srcIp + ' -> ' + ev.exfilIp)
          : (ev.exfilIp || ev.srcIp);
      } else {
        if (this.dom.inspSrcLabel) this.dom.inspSrcLabel.textContent = 'Attacker IP';
        this.dom.inspSrcIp.textContent = ev.srcIp;
      }

      const originParts = [ev.srcCity, ev.srcCountry].filter(Boolean);
      const originStr = originParts.join(', ') + (ev.srcCountryCode ? ' (' + ev.srcCountryCode + ')' : '');
      const exfilDestStr = ev.isCanaryExfil && (ev.exfilCountry || ev.exfilCountryCode)
        ? (ev.crossIp ? (' -> C2 ' + (ev.exfilCountry || ev.exfilCountryCode)) : '')
        : '';
      this.dom.inspOrigin.textContent = (originStr || 'Unknown') + exfilDestStr;

      const asnSource = ev.isCanaryExfil && (ev.exfilAsn || ev.exfilOrg)
        ? { asn: ev.exfilAsn, org: ev.exfilOrg ? ('C2: ' + ev.exfilOrg) : '' }
        : { asn: ev.srcAsn, org: ev.srcOrg };
      const asnPrefix = asnSource.asn ? ('AS' + String(asnSource.asn).replace(/^AS/i, '') + ' · ') : '';
      this.dom.inspAsn.textContent = (asnPrefix + (asnSource.org || '')).replace(/\s*·\s*$/, '') || 'Unknown ASN';

      if (this.dom.inspSensorLabel) {
        this.dom.inspSensorLabel.textContent = 'Honeypot (IP Hidden)';
      }
      this.dom.inspSensor.textContent = ev.dstSensorName + (ev.dstRegion ? ' (' + ev.dstRegion + ')' : '');
      this.dom.inspProtoPort.textContent = ev.protocol + (ev.dstPort ? ' / :' + ev.dstPort : '');
      this.dom.inspMitre.textContent = ev.mitreId + (ev.mitreName ? ' · ' + ev.mitreName : '');
      this.dom.inspVolume.textContent = formatCompact(ev.packets) + ' pkt / ' + formatBytes(ev.bytes);
      this.dom.inspScanner.textContent = ev.isCanaryExfil
        ? (ev.crossIp ? 'Cross-IP Canary Exfil' : 'Canary Redemption')
        : (ev.isScanner ? ('Scanner: ' + (ev.scannerName || 'Research')) : 'Unclassified / Threat');

      if (ev.payload && ev.payload.trim()) {
        this.dom.inspPayloadWrap.classList.remove('hidden');
        this.dom.inspPayload.textContent = ev.payload;
      } else {
        this.dom.inspPayloadWrap.classList.add('hidden');
      }

      this._scheduleFeedRender();
      if (this._isMobileLayout() && this.state.mobileTab === 'map') {
        this._setMobileTab('feed');
      }
    }

    _isMobileLayout() {
      return window.innerWidth <= 900 || (window.innerWidth <= 1024 && window.innerHeight <= 560);
    }

    _isLandscapeMobile() {
      return window.innerWidth <= 1024 && window.innerHeight <= 560;
    }

    _setMobileTab(tab) {
      const valid = ['feed', 'sensors', 'stats', 'map'];
      const next = valid.includes(tab) ? tab : 'map';
      this.state.mobileTab = next;
      const shell = this.dom.shell;
      if (!shell) return;
      shell.classList.remove('mobile-tab-feed', 'mobile-tab-sensors', 'mobile-tab-stats', 'mobile-tab-map');
      shell.classList.add('mobile-tab-' + next);
      if (next === 'map') {
        this.state.mobileSheetExpanded = false;
        shell.classList.remove('mobile-sheet-expanded');
      } else if (this._isLandscapeMobile()) {
        this.state.mobileSheetExpanded = true;
        shell.classList.add('mobile-sheet-expanded');
      }

      if (this.dom.mobileDock) {
        this.dom.mobileDock.querySelectorAll('.mobile-tab-btn').forEach((btn) => {
          const isAct = btn.getAttribute('data-mobile-tab') === next;
          btn.classList.toggle('active', isAct);
          btn.setAttribute('aria-pressed', isAct ? 'true' : 'false');
        });
      }

      if (this.dom.mobileSheetTitle) {
        const feedLen = this._getFilteredEvents().length;
        const titles = {
          feed: feedLen > 0 ? ('Live SIEM Feed · ' + feedLen) : 'Live SIEM Feed',
          sensors: 'Honeypot Sensors',
          stats: 'Stats & Controls',
          map: 'Map'
        };
        this.dom.mobileSheetTitle.textContent = titles[next] || 'Telemetry';
      }
      if (this.dom.mobileSheetExpand) {
        this.dom.mobileSheetExpand.textContent = this.state.mobileSheetExpanded ? '▼' : '▲';
        const label = this.state.mobileSheetExpanded ? 'Shrink drawer' : 'Expand full screen';
        this.dom.mobileSheetExpand.title = label;
        this.dom.mobileSheetExpand.setAttribute('aria-label', label);
      }
    }

    _setMobileSheetExpanded(expanded) {
      this.state.mobileSheetExpanded = Boolean(expanded);
      if (this.dom.shell) {
        this.dom.shell.classList.toggle('mobile-sheet-expanded', this.state.mobileSheetExpanded);
      }
      if (this.dom.mobileSheetExpand) {
        this.dom.mobileSheetExpand.textContent = this.state.mobileSheetExpanded ? '▼' : '▲';
        const label = this.state.mobileSheetExpanded ? 'Shrink drawer' : 'Expand full screen';
        this.dom.mobileSheetExpand.title = label;
        this.dom.mobileSheetExpand.setAttribute('aria-label', label);
      }
    }

    /* ========================================================================
       Stage Hover & Click Interactions
       ======================================================================== */
    _handleStageHover(hit, x, y) {
      const tt = this.dom.tooltip;
      if (!hit) {
        tt.classList.add('hidden');
        return;
      }

      if (hit.kind === 'santa' && hit.santa) {
        const s = hit.santa;
        const routeLine = s.currentStop
          ? ('Delivering in ' + s.currentStop.city + ', ' + s.currentStop.region)
          : ((s.prevStop ? s.prevStop.city : 'North Pole') + ' -> ' + (s.nextStop ? (s.nextStop.city + ', ' + s.nextStop.region) : 'North Pole'));
        const kinLine = s.phase === 'in_flight'
          ? ('Mach ' + s.mach.toFixed(1) + ' (' + s.speedKmh.toLocaleString() + ' km/h) · HDG ' + Math.round(s.headingDeg) + ' deg ' + s.headingCard)
          : (s.phaseLabel + ' · ' + s.visitedCount + '/' + s.totalStops + ' stops');
        tt.innerHTML =
          '<div class="tt-title"><span class="v-dot" style="background:#ef4444"></span>SANTA1 // NORAD-TRACK</div>' +
          '<div class="tt-meta">' + escapeHtml(routeLine) + '</div>' +
          '<div class="tt-meta mono">' + escapeHtml(kinLine) + '</div>' +
          '<div class="tt-meta mono">Gifts: ' + escapeHtml(s.presentsDelivered.toLocaleString()) + '</div>';
      } else if (hit.kind === 'sensor' && hit.sensor) {
        const s = hit.sensor;
        const isStaged = s.status === 'staged';
        const isMuted = this.state.disabledSensors.has(s.id);
        const dotColor = isStaged
          ? '#facc15'
          : (isMuted ? '#64748b' : (s.status === 'online' ? '#10b981' : (s.status === 'degraded' ? '#f59e0b' : '#64748b')));
        const statusLine = isStaged
          ? 'STAGED · Pending CIS Hardening & Launch'
          : ('Status: ' + (isMuted ? 'MUTED (Switch OFF)' : s.status.toUpperCase()) + (s.eventCount ? ' · ' + formatCompact(s.eventCount) + ' hits' : ''));
        tt.innerHTML =
          '<div class="tt-title"><span class="v-dot" style="background:' + dotColor + '"></span>' + escapeHtml(s.name) + '</div>' +
          '<div class="tt-meta">' + escapeHtml(s.provider + ' · ' + s.region) + '</div>' +
          '<div class="tt-meta mono">' + escapeHtml(statusLine) + '</div>';
      } else if (hit.kind === 'event' && hit.event) {
        const e = hit.event;
        const col = global.EarthRenderer.VECTOR_COLORS[e.vector] || '#009bde';
        if (e.isCanaryExfil) {
          const sShort = (e.dstSensorName || 'Honeypot').replace(/\s*\([^)]*\)/g, '');
          const c2Desc = [e.exfilIp || 'C2', e.exfilCountry || e.exfilCountryCode, e.exfilAsn].filter(Boolean).join(' · ');
          tt.innerHTML =
            '<div class="tt-title"><span class="v-dot" style="background:' + col + '"></span>Canary Exfil &rarr; C2</div>' +
            '<div class="tt-meta mono">' + escapeHtml(sShort + ' -> ' + c2Desc) + '</div>' +
            '<div class="tt-meta">Harvester ' + escapeHtml(e.srcIp) + ' · ' + escapeHtml(e.mitreId) + '</div>';
        } else {
          tt.innerHTML =
            '<div class="tt-title"><span class="v-dot" style="background:' + col + '"></span>' + escapeHtml(e.vectorLabel) + '</div>' +
            '<div class="tt-meta mono">' + escapeHtml(e.srcIp) + (e.dstPort ? ' → :' + escapeHtml(e.dstPort) : '') + '</div>' +
            '<div class="tt-meta">' + escapeHtml([e.srcCity, e.srcCountry].filter(Boolean).join(', ') || 'Unknown') + ' · ' + escapeHtml(e.mitreId) + '</div>';
        }
      } else {
        tt.classList.add('hidden');
        return;
      }

      tt.classList.remove('hidden');
      const sw = this.dom.stage.clientWidth;
      const sh = this.dom.stage.clientHeight;
      const clampedX = Math.min(Math.max(8, x), Math.max(8, sw - 260));
      const clampedY = Math.min(Math.max(40, y), Math.max(40, sh - 70));
      tt.style.left = clampedX + 'px';
      tt.style.top = clampedY + 'px';
    }

    _handleStageSelect(hit) {
      if (!hit) return;
      if (hit.kind === 'santa' && hit.santa) {
        this._setSantaCollapsed(false);
        if (this.renderer) {
          this.renderer.focusOn(hit.santa.lat, hit.santa.lon, 244);
        }
      } else if (hit.kind === 'sensor' && hit.sensor) {
        this._toggleSensorFilter(hit.sensor);
      } else if (hit.kind === 'event' && hit.event) {
        this._selectEvent(hit.event, true);
      }
    }

    /* ========================================================================
       SANTA1 // NORAD-Track Live Telemetry Loop & Controls
       ======================================================================== */
    _initSantaTracker() {
      if (!global.SantaTracker) return;
      this._setSantaCollapsed(this.state.santaCollapsed);
      this._applySantaEnabled(this.state.santaEnabled, false);

      const tickSanta = () => {
        if (!this.state.santaEnabled) return;
        const snap = global.SantaTracker.getSnapshot(Date.now(), true);
        this._lastSantaSnap = snap;
        if (this.renderer) {
          this.renderer.setSantaSnapshot(snap);
        }
        this._renderSantaHud(snap);
      };

      tickSanta();
      this._santaTimer = setInterval(tickSanta, 250);
    }

    _applySantaEnabled(enabled, persist) {
      this.state.santaEnabled = Boolean(enabled);
      if (persist) {
        try { sessionStorage.setItem('ddos-santa-enabled', this.state.santaEnabled ? '1' : '0'); } catch (_) {}
      }
      if (this.dom.btnSanta) {
        this.dom.btnSanta.classList.toggle('active', this.state.santaEnabled);
        this.dom.btnSanta.setAttribute('aria-pressed', this.state.santaEnabled ? 'true' : 'false');
      }
      if (this.dom.mobileBtnSanta) {
        this.dom.mobileBtnSanta.classList.toggle('active', this.state.santaEnabled);
      }
      if (this.dom.mobileSantaLabel) {
        this.dom.mobileSantaLabel.textContent = this.state.santaEnabled ? 'SANTA1: Live' : 'SANTA1: Off';
      }
      if (this.dom.santaHudCard) {
        this.dom.santaHudCard.classList.toggle('hidden', !this.state.santaEnabled);
      }
      if (this.renderer) {
        this.renderer.setSantaEnabled(this.state.santaEnabled);
        if (this.state.santaEnabled && global.SantaTracker) {
          const snap = global.SantaTracker.getSnapshot(Date.now(), true);
          this._lastSantaSnap = snap;
          this.renderer.setSantaSnapshot(snap);
          this._renderSantaHud(snap);
        }
      }
      if (!this.state.santaEnabled && this.state.santaFollow) {
        this.state.santaFollow = false;
        if (this.dom.btnSantaFollow) {
          this.dom.btnSantaFollow.classList.remove('active');
          this.dom.btnSantaFollow.setAttribute('aria-pressed', 'false');
          this.dom.btnSantaFollow.textContent = 'Follow';
        }
      }
    }

    _setSantaCollapsed(collapsed) {
      this.state.santaCollapsed = Boolean(collapsed);
      if (this.dom.santaHudCard) {
        this.dom.santaHudCard.classList.toggle('is-collapsed', this.state.santaCollapsed);
      }
      if (this.dom.btnSantaCollapse) {
        this.dom.btnSantaCollapse.textContent = this.state.santaCollapsed ? '+' : '_';
        const tip = this.state.santaCollapsed
          ? 'Expand SANTA1 telemetry card'
          : 'Minimize SANTA1 telemetry card';
        this.dom.btnSantaCollapse.title = tip;
        this.dom.btnSantaCollapse.setAttribute('aria-label', tip);
        this.dom.btnSantaCollapse.setAttribute('aria-expanded', this.state.santaCollapsed ? 'false' : 'true');
      }
      if (this.dom.btnSantaBrandToggle) {
        this.dom.btnSantaBrandToggle.setAttribute('aria-expanded', this.state.santaCollapsed ? 'false' : 'true');
      }
    }

    _formatDurationShort(totalSec) {
      const s = Math.max(0, Math.round(totalSec));
      const hrs = Math.floor(s / 3600);
      const mins = Math.floor((s % 3600) / 60);
      const secs = s % 60;
      if (hrs > 0) {
        return hrs + 'h ' + String(mins).padStart(2, '0') + 'm';
      }
      return String(mins).padStart(2, '0') + ':' + String(secs).padStart(2, '0');
    }

    _renderSantaHud(snap) {
      if (!snap || !this.dom.santaHudCard) return;
      const isDelivering = snap.phase === 'delivering';

      if (this.dom.santaHudDot) {
        this.dom.santaHudDot.classList.toggle('is-delivering', isDelivering);
      }
      if (this.dom.santaPhaseBadge) {
        this.dom.santaPhaseBadge.textContent = snap.mode === 'replay'
          ? (snap.phaseLabel + ' · REPLAY')
          : snap.phaseLabel;
        this.dom.santaPhaseBadge.classList.toggle('is-delivering', isDelivering);
      }
      if (this.dom.santaMiniDest) {
        if (snap.nextStop) {
          this.dom.santaMiniDest.textContent = '-> ' + snap.nextStop.city;
        } else if (snap.currentStop) {
          this.dom.santaMiniDest.textContent = snap.currentStop.city;
        } else {
          this.dom.santaMiniDest.textContent = 'RTB';
        }
      }

      if ((snap.phase === 'in_flight' || snap.phase === 'delivering') && snap.nextStop) {
        if (this.dom.santaRouteLabel) {
          this.dom.santaRouteLabel.textContent = snap.phase === 'delivering'
            ? 'FLYOVER · NEXT WAYPOINT'
            : 'NEXT WAYPOINT';
        }
        if (this.dom.santaEtaVal) this.dom.santaEtaVal.textContent = 'ETA ' + this._formatDurationShort(snap.etaSec);
        if (this.dom.santaCityMain) {
          this.dom.santaCityMain.textContent = snap.nextStop.city + ', ' + snap.nextStop.region;
        }
        if (this.dom.santaCitySub) {
          const fromTxt = snap.prevStop ? (snap.prevStop.city + ' (' + snap.prevStop.region + ')') : 'North Pole';
          this.dom.santaCitySub.textContent = 'From ' + fromTxt + ' · ' + snap.legDistanceKm.toLocaleString() + ' km leg';
        }
      } else if (snap.currentStop) {
        if (this.dom.santaRouteLabel) {
          this.dom.santaRouteLabel.textContent = snap.phase === 'preflight' ? 'LAUNCH PAD' : 'CURRENT LOCATION';
        }
        if (this.dom.santaEtaVal) {
          this.dom.santaEtaVal.textContent = snap.phase === 'landed'
            ? 'COMPLETE'
            : ((snap.phase === 'preflight' ? 'T-' : 'DEP ') + this._formatDurationShort(snap.etaSec));
        }
        if (this.dom.santaCityMain) {
          this.dom.santaCityMain.textContent = snap.currentStop.city + ', ' + snap.currentStop.region;
        }
        if (this.dom.santaCitySub) {
          this.dom.santaCitySub.textContent = snap.nextStop
            ? ('Next: ' + snap.nextStop.city + ', ' + snap.nextStop.region)
            : '25-hour global circuit complete';
        }
      }

      if (this.dom.santaProgressBar) {
        this.dom.santaProgressBar.style.width = snap.progressPct.toFixed(2) + '%';
      }
      if (this.dom.santaGiftsVal) {
        this.dom.santaGiftsVal.textContent = snap.presentsDelivered.toLocaleString();
      }
      if (this.dom.santaSpeedVal) {
        if (snap.phase === 'in_flight' || snap.phase === 'delivering') {
          this.dom.santaSpeedVal.textContent =
            'Mach ' + snap.mach.toFixed(1) + ' · ' + Math.round(snap.headingDeg) + '° ' + snap.headingCard;
        } else {
          this.dom.santaSpeedVal.textContent = 'STANDBY · 0 kt';
        }
      }
      if (this.dom.santaStopsVal) {
        this.dom.santaStopsVal.textContent =
          snap.visitedCount + ' / ' + snap.totalStops + ' (' + snap.progressPct.toFixed(0) + '%)';
      }

      if (this.dom.santaFlVal) {
        if (snap.floridaDelivered) {
          if (this.dom.santaFlLabel) this.dom.santaFlLabel.textContent = 'Florida Status';
          this.dom.santaFlVal.textContent = 'DELIVERED · FL';
          this.dom.santaFlVal.classList.add('is-delivered');
        } else {
          if (this.dom.santaFlLabel) this.dom.santaFlLabel.textContent = 'Florida ETA (EST)';
          const flDate = new Date(snap.floridaArrMs - 5 * 3600000);
          let hh = flDate.getUTCHours();
          const mm = String(flDate.getUTCMinutes()).padStart(2, '0');
          const ampm = hh >= 12 ? 'PM' : 'AM';
          hh = hh % 12 || 12;
          this.dom.santaFlVal.textContent =
            hh + ':' + mm + ' ' + ampm + ' · T-' + this._formatDurationShort(snap.floridaEtaSec);
          this.dom.santaFlVal.classList.remove('is-delivered');
        }
      }

      if (this.dom.santaCoordsVal) {
        const latStr = Math.abs(snap.lat).toFixed(2) + (snap.lat >= 0 ? 'N' : 'S');
        const lonStr = Math.abs(snap.lon).toFixed(2) + (snap.lon >= 0 ? 'E' : 'W');
        this.dom.santaCoordsVal.textContent =
          latStr + ', ' + lonStr + ' · SoFlo ' + snap.sofloDistKm.toLocaleString() + ' km';
      }
      if (this.dom.santaModeNote) {
        this.dom.santaModeNote.textContent = snap.mode === 'replay'
          ? 'UTC replay · 0 ext calls'
          : 'Live UTC · 0 ext calls';
      }
    }

    /* ========================================================================
       UI Control Bindings & Theme / Keyboard Shortcuts
       ======================================================================== */
    _applyTheme(theme, persist) {
      this.state.theme = theme === 'light' ? 'light' : 'dark';
      document.documentElement.setAttribute('data-theme', this.state.theme);
      this.dom.themeLabel.textContent = this.state.theme === 'dark' ? 'Dark' : 'Light';
      if (this.renderer) {
        this.renderer.setTheme(this.state.theme);
      }
      const themeHex = this.state.theme === 'dark' ? '#06101f' : '#faf8f5';
      document.querySelectorAll('meta[name="theme-color"]').forEach((tag) => {
        tag.setAttribute('content', themeHex);
      });
      this._writeSharedThemeCookie(this.state.theme);
      if (persist) {
        try { localStorage.setItem('ddos-socc-theme', this.state.theme); } catch (_) {}
      }
    }

    _bindControls() {
      // Top Bar Controls (synced with Mobile Stats tab buttons)
      const toggleHideScanners = () => {
        this.state.hideScanners = !this.state.hideScanners;
        this.dom.btnHideScanners.classList.toggle('active', this.state.hideScanners);
        if (this.dom.mobileBtnHideScanners) {
          this.dom.mobileBtnHideScanners.classList.toggle('active', this.state.hideScanners);
        }
        if (this.dom.mobileScannersLabel) {
          this.dom.mobileScannersLabel.textContent = this.state.hideScanners ? 'Hidden' : 'Showing';
        }
        if (this.renderer) {
          this.renderer.setFilters(this.state.vectorFilter, this.state.hideScanners);
        }
        this._renderAnalytics();
        this._scheduleFeedRender();
      };
      this.dom.btnHideScanners.addEventListener('click', toggleHideScanners);
      if (this.dom.mobileBtnHideScanners) {
        this.dom.mobileBtnHideScanners.addEventListener('click', toggleHideScanners);
      }

      const btnSurface = this.dom.btnSurfaceMode;
      const surfaceLabel = this.dom.surfaceModeLabel;
      const syncViewModeButtons = () => {
        const is2D = this.state.viewMode === '2d';
        if (btnSurface) {
          btnSurface.disabled = is2D;
          btnSurface.classList.toggle('is-disabled', is2D);
          btnSurface.title = is2D
            ? 'Satellite view is only available in 3D mode (2D uses pure vector wireframe)'
            : 'Switch 3D surface between 4K Satellite Night Lights and Vector Wireframe (W)';
        }
        if (this.dom.mobileBtnSurfaceMode) {
          this.dom.mobileBtnSurfaceMode.disabled = is2D;
          this.dom.mobileBtnSurfaceMode.classList.toggle('is-disabled', is2D);
        }
        if (this.dom.btnAxisLock) {
          this.dom.btnAxisLock.disabled = is2D;
          this.dom.btnAxisLock.classList.toggle('is-disabled', is2D);
        }
        if (this.dom.btnAutoRotate) {
          this.dom.btnAutoRotate.disabled = is2D;
          this.dom.btnAutoRotate.classList.toggle('is-disabled', is2D);
        }
      };

      this.dom.btnViewMode.addEventListener('click', () => {
        this.state.viewMode = this.state.viewMode === '3d' ? '2d' : '3d';
        this.dom.viewModeLabel.textContent = this.state.viewMode.toUpperCase();
        this.dom.btnViewMode.classList.toggle('active', this.state.viewMode === '2d');
        syncViewModeButtons();
        if (this.renderer) {
          this.renderer.setMode(this.state.viewMode);
        }
      });
      syncViewModeButtons();

      // 3D Surface Mode Toggle (4K Satellite City Lights <-> Crisp Vector Wireframe)
      const toggleSurfaceMode = () => {
        if (this.state.viewMode === '2d') return;
        this.state.wireframeMode = !this.state.wireframeMode;
        const lbl = this.state.wireframeMode ? 'Wireframe' : 'Satellite';
        if (surfaceLabel) surfaceLabel.textContent = lbl;
        if (btnSurface) btnSurface.classList.toggle('active', this.state.wireframeMode);
        if (this.dom.mobileSurfaceLabel) this.dom.mobileSurfaceLabel.textContent = lbl;
        if (this.dom.mobileBtnSurfaceMode) {
          this.dom.mobileBtnSurfaceMode.classList.toggle('active', this.state.wireframeMode);
        }
        if (this.renderer && this.renderer.setWireframeMode) {
          this.renderer.setWireframeMode(this.state.wireframeMode);
        }
      };
      if (btnSurface) btnSurface.addEventListener('click', toggleSurfaceMode);
      if (this.dom.mobileBtnSurfaceMode) {
        this.dom.mobileBtnSurfaceMode.addEventListener('click', toggleSurfaceMode);
      }

      this.dom.btnTheme.addEventListener('click', () => {
        this._applyTheme(this.state.theme === 'dark' ? 'light' : 'dark', true);
      });

      const toggleSfx = () => {
        this.state.sfxEnabled = !this.state.sfxEnabled;
        const lbl = this.state.sfxEnabled ? 'SFX: On' : 'SFX: Off';
        this.dom.sfxLabel.textContent = lbl;
        this.dom.btnSfx.classList.toggle('active', this.state.sfxEnabled);
        if (this.dom.mobileSfxLabel) this.dom.mobileSfxLabel.textContent = lbl;
        if (this.dom.mobileBtnSfx) this.dom.mobileBtnSfx.classList.toggle('active', this.state.sfxEnabled);
        if (this.siem && this.siem.audio) {
          this.siem.audio.setEnabled(this.state.sfxEnabled);
        }
      };
      this.dom.btnSfx.addEventListener('click', toggleSfx);
      if (this.dom.mobileBtnSfx) this.dom.mobileBtnSfx.addEventListener('click', toggleSfx);

      // SANTA1 // NORAD-Track Toggle & HUD Controls
      const toggleSanta = () => {
        const next = !this.state.santaEnabled;
        this._applySantaEnabled(next, true);
        if (next && this._lastSantaSnap && this.renderer) {
          this.renderer.focusOn(this._lastSantaSnap.lat, this._lastSantaSnap.lon, 275);
        }
      };
      if (this.dom.btnSanta) this.dom.btnSanta.addEventListener('click', toggleSanta);
      if (this.dom.mobileBtnSanta) this.dom.mobileBtnSanta.addEventListener('click', toggleSanta);

      if (this.dom.btnSantaLocate) {
        this.dom.btnSantaLocate.addEventListener('click', () => {
          if (this._lastSantaSnap && this.renderer) {
            this.renderer.focusOn(this._lastSantaSnap.lat, this._lastSantaSnap.lon, 244);
          }
        });
      }
      if (this.dom.btnSantaFollow) {
        this.dom.btnSantaFollow.addEventListener('click', () => {
          const nextFollow = !this.state.santaFollow;
          this.state.santaFollow = nextFollow;
          this.dom.btnSantaFollow.classList.toggle('active', nextFollow);
          this.dom.btnSantaFollow.setAttribute('aria-pressed', nextFollow ? 'true' : 'false');
          this.dom.btnSantaFollow.textContent = nextFollow ? 'Locked' : 'Follow';
          if (this.renderer) {
            this.renderer.setSantaFollow(nextFollow, false);
          }
        });
      }
      const toggleSantaCollapse = () => {
        this._setSantaCollapsed(!this.state.santaCollapsed);
      };
      if (this.dom.btnSantaCollapse) {
        this.dom.btnSantaCollapse.addEventListener('click', toggleSantaCollapse);
      }
      if (this.dom.btnSantaBrandToggle) {
        this.dom.btnSantaBrandToggle.addEventListener('click', toggleSantaCollapse);
      }
      if (this.dom.btnSantaClose) {
        this.dom.btnSantaClose.addEventListener('click', () => {
          this._applySantaEnabled(false, true);
        });
      }

      // Live UTC Clock (ticks every second)
      const utcEl = document.getElementById('utc-clock');
      const mobileUtcEl = this.dom.mobileUtcClock;
      const updateUtcClock = () => {
        const now = new Date();
        const txt = now.toISOString().slice(11, 19) + ' UTC';
        if (utcEl) utcEl.textContent = txt;
        if (mobileUtcEl) mobileUtcEl.textContent = txt;
      };
      updateUtcClock();
      setInterval(updateUtcClock, 1000);

      // Keyboard & Hash Support for Architecture + Comparison Modals
      const archModal = document.getElementById('arch-modal');
      const btnHow = document.getElementById('btn-how-it-works');
      const archClose = document.getElementById('arch-close');
      const archBackdrop = document.getElementById('arch-backdrop');
      const setModalOpen = (open) => {
        if (!archModal) return;
        archModal.classList.toggle('hidden', !open);
        if (btnHow) btnHow.classList.toggle('active', open);
      };

      const compareModal = document.getElementById('compare-modal');
      const btnCompare = document.getElementById('btn-compare-telemetry');
      const mobileBtnCompare = document.getElementById('mobile-btn-compare');
      const compareClose = document.getElementById('compare-close');
      const compareBackdrop = document.getElementById('compare-backdrop');
      const compareRefresh = document.getElementById('compare-refresh');
      let compareLoaded = false;

      const setCompareOpen = (open) => {
        if (!compareModal) return;
        compareModal.classList.toggle('hidden', !open);
        if (btnCompare) btnCompare.classList.toggle('active', open);
        if (open) {
          setModalOpen(false);
          if (!compareLoaded) {
            compareLoaded = true;
            this._loadComparisonData(false);
          }
        }
      };

      if (btnHow) btnHow.addEventListener('click', () => {
        const nextOpen = archModal.classList.contains('hidden');
        if (nextOpen) setCompareOpen(false);
        setModalOpen(nextOpen);
      });
      if (archClose) archClose.addEventListener('click', () => setModalOpen(false));
      if (archBackdrop) archBackdrop.addEventListener('click', () => setModalOpen(false));

      if (btnCompare) btnCompare.addEventListener('click', () => setCompareOpen(compareModal.classList.contains('hidden')));
      if (mobileBtnCompare) mobileBtnCompare.addEventListener('click', () => setCompareOpen(true));
      if (compareClose) compareClose.addEventListener('click', () => setCompareOpen(false));
      if (compareBackdrop) compareBackdrop.addEventListener('click', () => setCompareOpen(false));
      if (compareRefresh) compareRefresh.addEventListener('click', () => this._loadComparisonData(true));
      document.querySelectorAll('[data-cmp-chart-mode]').forEach((tabBtn) => {
        tabBtn.addEventListener('click', () => {
          const nextMode = tabBtn.getAttribute('data-cmp-chart-mode') || 'countries';
          this._compareChartMode = nextMode;
          document.querySelectorAll('[data-cmp-chart-mode]').forEach((b) => {
            const isSel = b.getAttribute('data-cmp-chart-mode') === nextMode;
            b.classList.toggle('active', isSel);
            b.setAttribute('aria-pressed', isSel ? 'true' : 'false');
          });
          this._renderComparisonChart(this._lastCompareData);
        });
      });

      if (location.hash === '#compare') {
        setTimeout(() => setCompareOpen(true), 80);
      }

      window.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
          if (compareModal && !compareModal.classList.contains('hidden')) {
            setCompareOpen(false);
          } else if (archModal && !archModal.classList.contains('hidden')) {
            setModalOpen(false);
          }
        } else if (e.key === '?' && !e.metaKey && !e.ctrlKey && !e.altKey) {
          const tag = (e.target && e.target.tagName) || '';
          if (tag !== 'INPUT' && tag !== 'TEXTAREA') {
            setModalOpen(archModal ? archModal.classList.contains('hidden') : false);
          }
        } else if ((e.key === 'c' || e.key === 'C') && !e.metaKey && !e.ctrlKey && !e.altKey) {
          const tag = (e.target && e.target.tagName) || '';
          if (tag !== 'INPUT' && tag !== 'TEXTAREA') {
            setCompareOpen(compareModal ? compareModal.classList.contains('hidden') : false);
          }
        }
      });

      // Rail Collapse (Desktop >900px) & Mobile Dock / Sheet Gestures (<=900px or phone landscape)
      this.dom.toggleLeftRail.addEventListener('click', () => {
        if (this._isMobileLayout()) {
          this._setMobileTab(this.state.mobileTab === 'stats' ? 'map' : 'stats');
        } else {
          this.dom.shell.classList.toggle('left-collapsed');
        }
      });

      this.dom.toggleRightRail.addEventListener('click', () => {
        if (this._isMobileLayout()) {
          this._setMobileTab(this.state.mobileTab === 'feed' ? 'map' : 'feed');
        } else {
          this.dom.shell.classList.toggle('right-collapsed');
        }
      });

      if (this.dom.mobileDock) {
        this.dom.mobileDock.addEventListener('click', (e) => {
          const btn = e.target.closest('.mobile-tab-btn');
          if (!btn) return;
          const targetTab = btn.getAttribute('data-mobile-tab');
          if (!targetTab) return;
          if (targetTab === 'map') {
            this._setMobileTab('map');
          } else if (this.state.mobileTab === targetTab) {
            this._setMobileTab('map');
          } else {
            this._setMobileTab(targetTab);
          }
        });
      }

      if (this.dom.mobileSheetExpand) {
        this.dom.mobileSheetExpand.addEventListener('click', () => {
          this._setMobileSheetExpanded(!this.state.mobileSheetExpanded);
        });
      }

      if (this.dom.mobileSheetClose) {
        this.dom.mobileSheetClose.addEventListener('click', () => {
          this._setMobileTab('map');
        });
      }

      // Touch swipe up/down on mobile sheet grabber bar to expand / shrink / collapse
      if (this.dom.mobileSheetBar) {
        let swipeStartY = 0;
        let swiping = false;
        this.dom.mobileSheetBar.addEventListener('pointerdown', (e) => {
          if (e.target.closest('button')) return;
          swiping = true;
          swipeStartY = e.clientY;
        });
        this.dom.mobileSheetBar.addEventListener('pointerup', (e) => {
          if (!swiping) return;
          swiping = false;
          const dy = e.clientY - swipeStartY;
          if (dy < -28) {
            this._setMobileSheetExpanded(true);
          } else if (dy > 32) {
            if (this.state.mobileSheetExpanded) {
              this._setMobileSheetExpanded(false);
            } else {
              this._setMobileTab('map');
            }
          }
        });
        this.dom.mobileSheetBar.addEventListener('pointercancel', () => { swiping = false; });
      }

      const syncLandscapeFullscreen = () => {
        if (this._isLandscapeMobile() && this.state.mobileTab !== 'map' && !this.state.mobileSheetExpanded) {
          this._setMobileSheetExpanded(true);
        }
      };
      window.addEventListener('resize', syncLandscapeFullscreen);
      window.addEventListener('orientationchange', syncLandscapeFullscreen);

      if (this.dom.mobileSensorsClearFilter) {
        this.dom.mobileSensorsClearFilter.addEventListener('click', () => this._toggleSensorFilter(null));
      }
      if (this.dom.btnStageClearSensor) {
        this.dom.btnStageClearSensor.addEventListener('click', () => this._toggleSensorFilter(null));
      }

      // Left Rail Vector Filter Pills
      this.dom.vectorFilterList.addEventListener('click', (e) => {
        const btn = e.target.closest('.vector-pill');
        if (!btn) return;
        const vec = btn.getAttribute('data-vector') || 'all';
        this.state.vectorFilter = vec;
        this.dom.vectorFilterList.querySelectorAll('.vector-pill').forEach((el) => {
          el.classList.toggle('active', el === btn);
        });
        if (this.renderer) {
          this.renderer.setFilters(this.state.vectorFilter, this.state.hideScanners);
        }
        this._renderSensorHealth();
        this._scheduleFeedRender();
      });

      // Center Stage Camera Controls
      this.dom.btnAutoRotate.addEventListener('click', () => {
        this.state.autoRotate = !this.state.autoRotate;
        this.dom.btnAutoRotate.classList.toggle('active', this.state.autoRotate);
        if (this.renderer) this.renderer.setAutoRotate(this.state.autoRotate);
      });

      if (this.dom.btnAxisLock) {
        this.dom.btnAxisLock.addEventListener('click', () => {
          this.state.axisLocked = !this.state.axisLocked;
          this.dom.btnAxisLock.classList.toggle('active', this.state.axisLocked);
          this.dom.btnAxisLock.textContent = this.state.axisLocked ? 'Horizon Locked' : 'Lock Horizon';
          if (this.renderer) this.renderer.setAxisLock(this.state.axisLocked);
        });
      }

      this.dom.btnResetView.addEventListener('click', () => {
        this._selectEvent(null, false);
        if (this.renderer) this.renderer.resetCamera();
      });

      this.dom.btnZoomIn.addEventListener('click', () => {
        if (this.renderer) this.renderer.zoomBy(-65);
      });

      this.dom.btnZoomOut.addEventListener('click', () => {
        if (this.renderer) this.renderer.zoomBy(65);
      });

      // Right Rail SIEM Feed Click -> Select & Inspect (and replay two-hop Canary Exfil chain pulse)
      this.dom.feedList.addEventListener('click', (e) => {
        const row = e.target.closest('.siem-row');
        if (!row) return;
        const id = row.getAttribute('data-event-id');
        const found = this.state.events.find((ev) => ev.id === id);
        if (found) {
          if (found.isCanaryExfil && this.renderer) {
            this.renderer.spawnAttack(found);
          }
          this._selectEvent(found, true);
        }
      });

      this.dom.btnClearSelection.addEventListener('click', () => this._selectEvent(null, false));
      this.dom.btnCloseInspector.addEventListener('click', () => this._selectEvent(null, false));

      this.dom.btnCopyEvent.addEventListener('click', () => {
        if (!this.state.selectedEvent || !navigator.clipboard) return;
        const ev = this.state.selectedEvent;
        const publicExport = {
          id: ev.id,
          isoTime: ev.isoTime,
          vector: ev.vectorLabel,
          mitreId: ev.mitreId,
          mitreName: ev.mitreName,
          attackerIpMasked: ev.srcIp,
          attackerCountry: ev.srcCountryCode || ev.srcCountry,
          attackerAsn: ev.srcAsn,
          attackerOrg: ev.srcOrg,
          c2ExfilIpMasked: ev.isCanaryExfil ? (ev.exfilIp || ev.srcIp) : undefined,
          c2Country: ev.isCanaryExfil ? (ev.exfilCountryCode || ev.exfilCountry) : undefined,
          c2Asn: ev.isCanaryExfil ? ev.exfilAsn : undefined,
          c2Org: ev.isCanaryExfil ? ev.exfilOrg : undefined,
          crossIpRedemption: ev.isCanaryExfil ? ev.crossIp : undefined,
          targetHoneypotRegion: ev.dstRegion || ev.dstSensorName,
          targetHoneypotIp: '[REDACTED]',
          protocol: ev.protocol,
          dstPort: ev.dstPort,
          sample: ev.payload || null
        };
        navigator.clipboard.writeText(JSON.stringify(publicExport, null, 2)).then(() => {
          this.dom.btnCopyEvent.textContent = 'Copied';
          setTimeout(() => { this.dom.btnCopyEvent.textContent = 'Copy'; }, 1200);
        }).catch(() => {});
      });

      // Clear sensor filter pill inside SIEM feed header
      this.dom.feedFilterSummary.addEventListener('click', (e) => {
        if (e.target.closest('#btn-clear-sensor-filter')) {
          this._toggleSensorFilter(null);
        }
      });

      // Bottom & Mobile Sensor Pill Click -> Toggle Live Switch OR Filter SIEM Feed & Focus Globe on Sensor
      const handleSensorListClick = (e) => {
        const toggleEl = e.target.closest('[data-toggle-sensor]');
        if (toggleEl) {
          e.stopPropagation();
          const sid = toggleEl.getAttribute('data-toggle-sensor');
          if (this.state.disabledSensors.has(sid)) {
            this.state.disabledSensors.delete(sid);
          } else {
            this.state.disabledSensors.add(sid);
          }
          if (this.renderer) {
            this.renderer.setDisabledSensors(this.state.disabledSensors);
          }
          this._renderSensorHealth();
          this._scheduleFeedRender();
          this._renderAnalytics();
          return;
        }
        const pill = e.target.closest('[data-sensor-id]');
        if (!pill) return;
        const sid = pill.getAttribute('data-sensor-id');
        const sensor = this.state.sensors.find((s) => s.id === sid);
        if (sensor) {
          this._toggleSensorFilter(sensor);
        }
      };
      this.dom.sensorHealthList.addEventListener('click', handleSensorListClick);
      if (this.dom.mobileSensorsList) {
        this.dom.mobileSensorsList.addEventListener('click', handleSensorListClick);
      }

      // Bottom & Mobile Replay Mode Segmented Controls
      const playbackModeBtns = [
        this.dom.modeLive,
        this.dom.modeReplay1h,
        this.dom.modeReplay24h,
        this.dom.mobileModeLive,
        this.dom.mobileModeReplay1h,
        this.dom.mobileModeReplay24h
      ].filter(Boolean);

      const setPlaybackUi = (mode) => {
        playbackModeBtns.forEach((b) => {
          b.classList.toggle('active', b.getAttribute('data-mode') === mode);
        });
        const isReplay = mode !== 'live';
        this.dom.btnReplayPlay.disabled = !isReplay;
        if (this.dom.mobileBtnReplayPlay) this.dom.mobileBtnReplayPlay.disabled = !isReplay;
        if (this.renderer) this.renderer.clearArcs();
        if (this.siem) this.siem.setMode(mode);
      };

      this.dom.modeLive.addEventListener('click', () => setPlaybackUi('live'));
      this.dom.modeReplay1h.addEventListener('click', () => setPlaybackUi('replay1h'));
      this.dom.modeReplay24h.addEventListener('click', () => setPlaybackUi('replay24h'));
      if (this.dom.mobileModeLive) this.dom.mobileModeLive.addEventListener('click', () => setPlaybackUi('live'));
      if (this.dom.mobileModeReplay1h) this.dom.mobileModeReplay1h.addEventListener('click', () => setPlaybackUi('replay1h'));
      if (this.dom.mobileModeReplay24h) this.dom.mobileModeReplay24h.addEventListener('click', () => setPlaybackUi('replay24h'));

      const toggleReplayPlay = () => {
        if (this.siem) this.siem.toggleReplayPlay();
      };
      this.dom.btnReplayPlay.addEventListener('click', toggleReplayPlay);
      if (this.dom.mobileBtnReplayPlay) this.dom.mobileBtnReplayPlay.addEventListener('click', toggleReplayPlay);

      const cycleReplaySpeed = () => {
        if (!this.siem) return;
        const nextSpeed = this.siem.cycleReplaySpeed();
        this.dom.btnReplaySpeed.textContent = nextSpeed + 'x';
        if (this.dom.mobileBtnReplaySpeed) this.dom.mobileBtnReplaySpeed.textContent = nextSpeed + 'x';
      };
      this.dom.btnReplaySpeed.addEventListener('click', cycleReplaySpeed);
      if (this.dom.mobileBtnReplaySpeed) this.dom.mobileBtnReplaySpeed.addEventListener('click', cycleReplaySpeed);

      const handleScrubInput = (e) => {
        const frac = Number(e.target.value) / 1000;
        if (this.state.playbackMode === 'live') {
          // Scrubbing directly from Live switches smoothly into 24h Replay at that offset
          setPlaybackUi('replay24h');
          setTimeout(() => {
            if (this.siem) this.siem.seekReplay(frac);
          }, 250);
        } else if (this.siem) {
          this.siem.seekReplay(frac);
        }
      };
      this.dom.replayScrubber.addEventListener('input', handleScrubInput);
      if (this.dom.mobileReplayScrubber) {
        this.dom.mobileReplayScrubber.addEventListener('input', handleScrubInput);
      }

      const handleCanaryTickClick = (e) => {
        const pin = e.target.closest('.canary-tick-pin');
        if (!pin) return;
        e.preventDefault();
        e.stopPropagation();
        const frac = Number(pin.getAttribute('data-seek-frac') || 0);
        const evId = pin.getAttribute('data-event-id');
        const focusCanary = () => {
          if (this.siem) this.siem.seekReplay(frac);
          const found = (this.siem && this.siem.replayEvents.find((x) => x.id === evId)) ||
            this.state.events.find((x) => x.id === evId);
          if (found) {
            if (this.renderer) this.renderer.spawnAttack(found);
            this._selectEvent(found, true);
          }
        };
        if (this.state.playbackMode === 'live') {
          setPlaybackUi('replay24h');
          setTimeout(focusCanary, 280);
        } else {
          focusCanary();
        }
      };
      if (this.dom.replayCanaryTicks) {
        this.dom.replayCanaryTicks.addEventListener('click', handleCanaryTickClick);
      }
      if (this.dom.mobileReplayCanaryTicks) {
        this.dom.mobileReplayCanaryTicks.addEventListener('click', handleCanaryTickClick);
      }

      // Keyboard Shortcuts
      document.addEventListener('keydown', (e) => {
        if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
        if (e.key === 'Escape') {
          this._selectEvent(null, false);
        } else if (e.key === 'm' || e.key === 'M') {
          this.dom.btnViewMode.click();
        } else if (e.key === 't' || e.key === 'T') {
          this.dom.btnTheme.click();
        } else if (e.key === 'r' || e.key === 'R') {
          this.dom.btnAutoRotate.click();
        } else if ((e.key === 'n' || e.key === 'N') && !e.metaKey && !e.ctrlKey && !e.altKey) {
          if (this.dom.btnSanta) this.dom.btnSanta.click();
        } else if (e.key === '[') {
          this.dom.toggleLeftRail.click();
        } else if (e.key === ']') {
          this.dom.toggleRightRail.click();
        } else if (e.key === ' ' && this.state.playbackMode !== 'live') {
          e.preventDefault();
          this.dom.btnReplayPlay.click();
        }
      });
    }

    async _loadComparisonData(forceRefresh) {
      const noteEl = document.getElementById('compare-status-note');
      const hpEl = document.getElementById('cmp-hp-events');
      const hpSubEl = document.getElementById('cmp-hp-sub');
      const oaEl = document.getElementById('cmp-oa-hosts');
      const oaSubEl = document.getElementById('cmp-oa-sub');
      const ovEl = document.getElementById('cmp-overlap-ips');
      const ovSubEl = document.getElementById('cmp-overlap-sub');
      const hpVecEl = document.getElementById('cmp-hp-vectors');
      const oaToolsEl = document.getElementById('cmp-oa-tools');
      const countriesEl = document.getElementById('cmp-shared-countries');
      const asnsEl = document.getElementById('cmp-shared-asns');
      const ipWrapEl = document.getElementById('cmp-ip-overlap');
      const refreshBtn = document.getElementById('compare-refresh');

      if (refreshBtn) {
        refreshBtn.disabled = true;
        refreshBtn.textContent = 'Syncing...';
      }

      try {
        const hideSc = this.state.hideScanners ? '1' : '0';
        const ref = forceRefresh ? '1' : '0';
        const res = await fetch('/api/third-party/offensive-agency?hours=24&hide_scanners=' + hideSc + '&refresh=' + ref);
        const data = await res.json();
        this._lastCompareData = data;
        this._renderComparisonChart(data);

        if (noteEl) {
          if (data.error) {
            noteEl.textContent = data.error;
            noteEl.classList.remove('hidden');
          } else {
            noteEl.textContent = '';
            noteEl.classList.add('hidden');
          }
        }

        const hp = data.honeypot || {};
        if (hpEl) hpEl.textContent = formatCompact(hp.total_events || 0);
        if (hpSubEl) {
          hpSubEl.textContent = formatCompact(hp.unique_ips || 0) + ' unique IPs · ' + (hp.active_sensors || 0) + '/' + (hp.total_sensors || 0) + ' sensors active';
        }

        const tp = data.third_party;
        if (tp) {
          if (oaEl) oaEl.textContent = Number(tp.total_hosts || 0).toLocaleString();
          if (oaSubEl) {
            oaSubEl.textContent = Number(tp.confirmed_hosts || 0).toLocaleString() + ' confirmed · ' + (tp.framework_count || 0) + ' AI tools · ' + (tp.latest_date || '');
          }
        } else {
          if (oaEl) oaEl.textContent = 'Unavailable';
          if (oaSubEl) oaSubEl.textContent = 'offensive.agency snapshot offline';
        }

        const ov = data.overlap || {};
        if (ovEl) ovEl.textContent = String(ov.exact_ip_matches_30d_count || 0) + ' (30d)';
        if (ovSubEl) {
          ovSubEl.textContent = (ov.exact_ip_matches_window_count || 0) + ' in 24h · ' + ((ov.shared_asns || []).length) + ' shared ASNs · ' + ((ov.shared_countries || []).length) + ' shared countries';
        }

        // Vector Bars
        if (hpVecEl) {
          const vecMap = hp.vector_breakdown || {};
          const vecLabels = {
            ssh_bruteforce: 'SSH Brute Force',
            web_exploit: 'L7 Web Exploit',
            udp_amp: 'UDP Amp',
            remote_service: 'Remote Service',
            port_scan: 'Port Scan'
          };
          const vecRows = Object.entries(vecMap).sort((a, b) => b[1] - a[1]);
          const maxVec = Math.max(...vecRows.map((r) => r[1]), 1);
          hpVecEl.innerHTML = vecRows.map(([k, count]) => {
            const pct = Math.max(3, Math.round((count / maxVec) * 100));
            return (
              '<div class="cmp-bar-row">' +
                '<div class="cmp-bar-top"><span>' + escapeHtml(vecLabels[k] || k) + '</span><span class="mono">' + formatCompact(count) + '</span></div>' +
                '<div class="cmp-bar-track"><div class="cmp-bar-fill" style="width:' + pct + '%"></div></div>' +
              '</div>'
            );
          }).join('');
        }

        // Top offensive.agency Frameworks
        if (oaToolsEl) {
          const tools = (tp && Array.isArray(tp.top_tools)) ? tp.top_tools.slice(0, 6) : [];
          if (tools.length === 0) {
            oaToolsEl.innerHTML = '<div class="empty-inline">No offensive.agency framework data available</div>';
          } else {
            const maxT = Math.max(...tools.map((t) => t.total), 1);
            oaToolsEl.innerHTML = tools.map((t) => {
              const pct = Math.max(4, Math.round((t.total / maxT) * 100));
              return (
                '<div class="cmp-bar-row">' +
                  '<div class="cmp-bar-top"><span>' + escapeHtml(t.name) + '</span><span class="mono">' + Number(t.total).toLocaleString() + ' (' + Number(t.confirmed).toLocaleString() + ' conf)</span></div>' +
                  '<div class="cmp-bar-track"><div class="cmp-bar-fill is-secondary" style="width:' + pct + '%"></div></div>' +
                '</div>'
              );
            }).join('');
          }
        }

        // Shared Countries
        if (countriesEl) {
          const sc = Array.isArray(ov.shared_countries) ? ov.shared_countries.slice(0, 6) : [];
          if (sc.length === 0) {
            countriesEl.innerHTML = '<div class="empty-inline">No overlapping countries recorded in current window</div>';
          } else {
            countriesEl.innerHTML = sc.map((c) => {
              const label = String(c.country_code || '') + ' · ' + String(c.country || '');
              const tip = label + ' | HP ' + formatCompact(c.honeypot_hits || 0) + ' hits (' + Number(c.honeypot_pct).toFixed(1) + '%) | OA ' + Number(c.third_party_hosts || 0).toLocaleString() + ' hosts (' + Number(c.third_party_pct).toFixed(1) + '%)';
              return (
                '<div class="cmp-pair-row">' +
                  '<span class="cmp-pair-tip" data-tooltip="' + escapeHtml(tip) + '" aria-label="' + escapeHtml(tip) + '" tabindex="0"><span class="cmp-pair-main">' + escapeHtml(label) + '</span></span>' +
                  '<span class="cmp-pair-stats mono">' +
                    '<span class="cmp-metric-col"><span class="cmp-tag cmp-tag-hp">HP</span><span class="cmp-val-hp">' + Number(c.honeypot_pct).toFixed(1) + '%</span></span>' +
                    '<span class="cmp-metric-col"><span class="cmp-tag cmp-tag-oa">OA</span><span class="cmp-val-oa">' + Number(c.third_party_pct).toFixed(1) + '%</span></span>' +
                  '</span>' +
                '</div>'
              );
            }).join('');
          }
        }

        // Shared ASNs
        if (asnsEl) {
          const sa = Array.isArray(ov.shared_asns) ? ov.shared_asns.slice(0, 6) : [];
          if (sa.length === 0) {
            asnsEl.innerHTML = '<div class="empty-inline">No overlapping ASNs recorded in current window</div>';
          } else {
            asnsEl.innerHTML = sa.map((a) => {
              const label = String(a.asn || '') + ' · ' + String(a.org || 'Unknown');
              const tip = label + ' | HP ' + formatCompact(a.honeypot_hits || 0) + ' hits (' + Number(a.honeypot_unique_ips || 0).toLocaleString() + ' IPs) | OA ' + Number(a.third_party_hosts || 0).toLocaleString() + ' hosts';
              return (
                '<div class="cmp-pair-row">' +
                  '<span class="cmp-pair-tip" data-tooltip="' + escapeHtml(tip) + '" aria-label="' + escapeHtml(tip) + '" tabindex="0"><span class="cmp-pair-main">' + escapeHtml(label) + '</span></span>' +
                  '<span class="cmp-pair-stats mono">' +
                    '<span class="cmp-metric-col"><span class="cmp-tag cmp-tag-hp">HP</span><span class="cmp-val-hp">' + formatCompact(a.honeypot_hits) + '</span></span>' +
                    '<span class="cmp-metric-col"><span class="cmp-tag cmp-tag-oa">OA</span><span class="cmp-val-oa">' + Number(a.third_party_hosts).toLocaleString() + '</span></span>' +
                  '</span>' +
                '</div>'
              );
            }).join('');
          }
        }

        // Exact IP Matches or Latest Hosts Table
        if (ipWrapEl) {
          const matches = Array.isArray(ov.exact_ip_matches_30d) ? ov.exact_ip_matches_30d : [];
          if (matches.length > 0) {
            ipWrapEl.innerHTML =
              '<table class="cmp-table"><thead><tr><th>IP (Masked)</th><th><span class="cmp-tag cmp-tag-hp">HP</span> Hits (30d)</th><th>Country</th><th><span class="cmp-tag cmp-tag-oa">OA</span> Tools</th><th>ASN / Org</th></tr></thead><tbody>' +
              matches.map((m) =>
                '<tr>' +
                  '<td class="mono">' + (m.host_url ? ('<a class="cmp-link" href="' + escapeHtml(m.host_url) + '" target="_blank" rel="noopener noreferrer">' + escapeHtml(m.ip) + '</a>') : escapeHtml(m.ip)) + '</td>' +
                  '<td class="mono cmp-val-hp">' + Number(m.honeypot_hits_30d).toLocaleString() + '</td>' +
                  '<td class="mono">' + escapeHtml(m.country) + '</td>' +
                  '<td class="mono cmp-val-oa">' + escapeHtml((m.tools || []).join(', ')) + '</td>' +
                  '<td>' + escapeHtml((m.asn || '') + ' · ' + (m.org || '')) + '</td>' +
                '</tr>'
              ).join('') +
              '</tbody></table>';
          } else {
            const recent = (tp && Array.isArray(tp.recent_hosts)) ? tp.recent_hosts.slice(0, 6) : [];
            const noteHead = '<p class="arch-note" style="margin-bottom:8px;">No exact IP overlap across passive honeypot captures (30d) and offensive.agency right now. Latest confirmed offensive.agency hosts:</p>';
            if (recent.length === 0) {
              ipWrapEl.innerHTML = '<div class="empty-inline">No offensive.agency host entries available</div>';
            } else {
              ipWrapEl.innerHTML = noteHead +
                '<table class="cmp-table"><thead><tr><th>Host IP</th><th>Country</th><th>Framework(s)</th><th>ASN / Org</th><th>First Seen</th></tr></thead><tbody>' +
                recent.map((h) =>
                  '<tr>' +
                    '<td class="mono"><a class="cmp-link" href="' + escapeHtml(h.host_url) + '" target="_blank" rel="noopener noreferrer">' + escapeHtml(h.ip) + '</a></td>' +
                    '<td class="mono">' + escapeHtml(h.country) + '</td>' +
                    '<td class="mono">' + escapeHtml((h.tools || []).join(', ')) + '</td>' +
                    '<td>' + escapeHtml((h.asn || '') + ' · ' + (h.org || '')) + '</td>' +
                    '<td class="mono">' + escapeHtml(h.first_seen || '-') + '</td>' +
                  '</tr>'
                ).join('') +
                '</tbody></table>';
            }
          }
        }
      } catch (err) {
        if (noteEl) {
          noteEl.textContent = 'Failed to load offensive.agency comparison telemetry.';
          noteEl.classList.remove('hidden');
        }
      } finally {
        if (refreshBtn) {
          refreshBtn.disabled = false;
          refreshBtn.textContent = 'Refresh';
        }
      }
    }

    _renderComparisonChart(data) {
      const container = document.getElementById('cmp-overlap-chart');
      if (!container) return;
      if (!data || !data.overlap) {
        container.innerHTML = '<div class="empty-inline">Comparison chart awaits offensive.agency correlation data.</div>';
        return;
      }

      const ov = data.overlap;
      const mode = this._compareChartMode || 'countries';
      let series = [];

      if (mode === 'asns') {
        const asns = Array.isArray(ov.shared_asns) ? ov.shared_asns.slice(0, 7) : [];
        const totalHpAll = Math.max(Number(data.honeypot && data.honeypot.total_events) || 0, 1);
        const totalOaAll = Math.max(Number(data.third_party && data.third_party.total_hosts) || 0, 1);
        series = asns.map((a) => ({
          label: String(a.asn || 'N/A'),
          fullLabel: String(a.asn || '') + ' - ' + String(a.org || 'Unknown'),
          hpPct: Number((((Number(a.honeypot_hits) || 0) / totalHpAll) * 100).toFixed(1)),
          oaPct: Number((((Number(a.third_party_hosts) || 0) / totalOaAll) * 100).toFixed(1)),
          hpRaw: formatCompact(a.honeypot_hits || 0) + ' hits',
          oaRaw: Number(a.third_party_hosts || 0).toLocaleString() + ' hosts',
        }));
      } else {
        const countries = Array.isArray(ov.shared_countries) ? ov.shared_countries.slice(0, 8) : [];
        series = countries.map((c) => ({
          label: String(c.country_code || 'XX'),
          fullLabel: String(c.country_code || '') + ' - ' + String(c.country || ''),
          hpPct: Number(c.honeypot_pct || 0),
          oaPct: Number(c.third_party_pct || 0),
          hpRaw: formatCompact(c.honeypot_hits || 0) + ' hits',
          oaRaw: Number(c.third_party_hosts || 0).toLocaleString() + ' hosts',
        }));
      }

      if (series.length === 0) {
        container.innerHTML = '<div class="empty-inline">No overlapping ' + (mode === 'asns' ? 'ASNs' : 'countries') + ' in the selected window.</div>';
        return;
      }

      const maxVal = Math.max(10, ...series.flatMap((s) => [s.hpPct, s.oaPct]));
      const ceilPct = Math.min(100, Math.ceil(maxVal / 10) * 10);
      const W = 680;
      const H = 205;
      const padL = 42;
      const padR = 16;
      const padT = 16;
      const padB = 34;
      const plotW = W - padL - padR;
      const plotH = H - padT - padB;
      const stepW = plotW / series.length;
      const barW = Math.max(10, Math.min(20, stepW * 0.28));

      const gridLines = [0, 0.25, 0.5, 0.75, 1].map((t) => {
        const y = (padT + plotH - t * plotH).toFixed(1);
        const tick = Math.round(ceilPct * t);
        return (
          '<line x1="' + padL + '" y1="' + y + '" x2="' + (W - padR) + '" y2="' + y + '" stroke="var(--border-subtle)" stroke-dasharray="3 3" />' +
          '<text x="' + (padL - 7) + '" y="' + (Number(y) + 3.5).toFixed(1) + '" text-anchor="end" fill="var(--text-muted)" font-size="10" font-family="var(--font-mono)">' + tick + '%</text>'
        );
      }).join('');

      const bars = series.map((s, idx) => {
        const cx = padL + stepW * idx + stepW / 2;
        const hpH = Math.max(2, (s.hpPct / ceilPct) * plotH);
        const oaH = Math.max(2, (s.oaPct / ceilPct) * plotH);
        const hpX = (cx - barW - 2).toFixed(1);
        const oaX = (cx + 2).toFixed(1);
        const hpY = (padT + plotH - hpH).toFixed(1);
        const oaY = (padT + plotH - oaH).toFixed(1);
        const tip = escapeHtml(s.fullLabel + ' | HP: ' + s.hpPct + '% (' + s.hpRaw + ') | OA: ' + s.oaPct + '% (' + s.oaRaw + ')');
        return (
          '<g>' +
            '<title>' + tip + '</title>' +
            '<rect x="' + hpX + '" y="' + hpY + '" width="' + barW.toFixed(1) + '" height="' + hpH.toFixed(1) + '" rx="3" fill="#facc15" stroke="#ca8a04" stroke-width="0.6" opacity="0.95"></rect>' +
            '<rect x="' + oaX + '" y="' + oaY + '" width="' + barW.toFixed(1) + '" height="' + oaH.toFixed(1) + '" rx="3" fill="#ef4444" stroke="#b91c1c" stroke-width="0.6" opacity="0.92"></rect>' +
            '<text x="' + cx.toFixed(1) + '" y="' + (padT + plotH + 15) + '" text-anchor="middle" fill="var(--text-primary)" font-size="10.5" font-weight="600" font-family="var(--font-mono)">' + escapeHtml(s.label) + '</text>' +
          '</g>'
        );
      }).join('');

      container.innerHTML =
        '<svg class="cmp-chart-svg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Dynamic overlap chart comparing passive honeypots and offensive.agency telemetry">' +
          gridLines +
          bars +
        '</svg>';
    }
  }

  document.addEventListener('DOMContentLoaded', function () {
    const app = new ThreatSoccApp();
    global.threatSoccApp = app;
    app.init();
  });
})(window);
