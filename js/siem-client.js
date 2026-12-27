/* ============================================================================
   js/siem-client.js — Real-Data SIEM API, WebSocket & Replay Engine
   - Zero fake/demo data generation; strictly real SIEM backend integration
   - REST: /api/stats?hours=24, /api/replay?hours=24&limit=300, /api/sensors
   - WSS: ${wsProto}//${location.host}/ws with exponential backoff reconnect
   - 1h & 24h proportional replay engine with 1x / 5x / 20x speeds & scrubber
   - Ultra-subtle muted-by-default low-pass tactical WebAudio telemetry tick
   ============================================================================ */
(function (global) {
  'use strict';

  const VECTOR_META = {
    canary: { label: 'Canary Exfil -> C2', short: 'Canary Exfil', mitreId: 'T1552.001', mitreName: 'Credentials In Files' },
    ssh: { label: 'SSH Brute Force', short: 'SSH', mitreId: 'T1110', mitreName: 'Brute Force' },
    l7: { label: 'L7 Web Exploit', short: 'L7 Web', mitreId: 'T1190', mitreName: 'Exploit Public-Facing App' },
    udp: { label: 'UDP Amp', short: 'UDP Amp', mitreId: 'T1498.002', mitreName: 'Reflection Amplification' },
    remote: { label: 'Remote Service', short: 'Remote', mitreId: 'T1021', mitreName: 'Remote Services' },
    scan: { label: 'Port Scan', short: 'Port Scan', mitreId: 'T1046', mitreName: 'Network Service Discovery' }
  };

  const SCANNER_PATTERNS = [
    { re: /shodan/i, name: 'Shodan' },
    { re: /censys/i, name: 'Censys' },
    { re: /shadowserver/i, name: 'Shadowserver' },
    { re: /stretchoid/i, name: 'Stretchoid' },
    { re: /binaryedge/i, name: 'BinaryEdge' },
    { re: /onyphe/i, name: 'Onyphe' },
    { re: /rapid7|sonar/i, name: 'Rapid7 Sonar' },
    { re: /internet-measurement|driftnet/i, name: 'Driftnet' },
    { re: /palo alto|cortex|expanse/i, name: 'Palo Alto Expanse' },
    { re: /leakix/i, name: 'LeakIX' },
    { re: /criminalip/i, name: 'CriminalIP' },
    { re: /alpha strike/i, name: 'Alpha Strike' },
    { re: /netcraft/i, name: 'Netcraft' },
    { re: /zmap|masscan/i, name: 'Research Scanner' }
  ];

  // Fallback regional coordinates only when a known sensor region lacks explicit lat/lon
  const REGION_COORDS = {
    'us-southeast': { lat: 33.749, lon: -84.388, city: 'Atlanta, GA' },
    'atlanta': { lat: 33.749, lon: -84.388, city: 'Atlanta, GA' },
    'us-east': { lat: 40.7357, lon: -74.1724, city: 'Newark, NJ' },
    'us-west': { lat: 37.5485, lon: -121.9886, city: 'Fremont, CA' },
    'us-central': { lat: 32.7767, lon: -96.797, city: 'Dallas, TX' },
    'eu-central': { lat: 50.1109, lon: 8.6821, city: 'Frankfurt, DE' },
    'eu-west': { lat: 51.5074, lon: -0.1278, city: 'London, UK' },
    'ap-south': { lat: 1.3521, lon: 103.8198, city: 'Singapore' },
    'ap-northeast': { lat: 35.6762, lon: 139.6503, city: 'Tokyo, JP' },
    'ap-southeast': { lat: -33.8688, lon: 151.2093, city: 'Sydney, AU' }
  };

  function parseTimestamp(raw) {
    if (typeof raw === 'number' && Number.isFinite(raw)) {
      return raw < 1e12 ? raw * 1000 : raw;
    }
    if (typeof raw === 'string' && raw.trim()) {
      const asNum = Number(raw);
      if (Number.isFinite(asNum)) {
        return asNum < 1e12 ? asNum * 1000 : asNum;
      }
      const parsed = Date.parse(raw);
      if (Number.isFinite(parsed)) return parsed;
    }
    return Date.now();
  }

  function toNum(v) {
    if (v === null || v === undefined || v === '') return NaN;
    const n = Number(v);
    return Number.isFinite(n) ? n : NaN;
  }

  function classifyVector(rawVector, dstPort, protocol) {
    const s = String(rawVector || '').toLowerCase();
    if (/canary|tripwire|exfil/.test(s)) return 'canary';
    if (/ssh|cowrie|brute/.test(s)) return 'ssh';
    if (/l7|http|https|web|sqli|xss|rce|waf|api|nginx|exploit|app/.test(s)) return 'l7';
    if (/udp|amp|dns_amp|ntp|memcached|ssdp|chargen|volumetric|flood/.test(s)) return 'udp';
    if (/remote|rdp|smb|telnet|vnc|mysql|postgres|redis|mssql|ftp|sip|protocol|db/.test(s)) return 'remote';
    if (/scan|recon|probe|discovery|icmp|syn_scan/.test(s)) return 'scan';

    const p = Number(dstPort);
    const proto = String(protocol || '').toUpperCase();
    if (p === 22 || p === 2222) return 'ssh';
    if (p === 80 || p === 443 || p === 8080 || p === 8443 || p === 8000) return 'l7';
    if (proto === 'UDP' && (p === 53 || p === 123 || p === 1900 || p === 11211 || p === 161 || p === 389)) return 'udp';
    if ([23, 21, 445, 3389, 5900, 3306, 5432, 6379, 1433, 27017, 5060].includes(p)) return 'remote';
    return 'scan';
  }

  function detectScanner(raw, orgText) {
    if (raw && typeof raw.is_scanner === 'boolean') {
      return {
        isScanner: raw.is_scanner,
        scannerName: raw.scanner_name || raw.scanner_tag || (raw.is_scanner ? 'Known Scanner' : '')
      };
    }
    if (raw && typeof raw.isScanner === 'boolean') {
      return {
        isScanner: raw.isScanner,
        scannerName: raw.scannerName || raw.scanner_name || (raw.isScanner ? 'Known Scanner' : '')
      };
    }
    const explicitTag = raw && (raw.scanner_name || raw.scanner_tag || raw.scannerName || (typeof raw.scanner === 'string' ? raw.scanner : ''));
    if (explicitTag) {
      return { isScanner: true, scannerName: String(explicitTag) };
    }
    if (raw && raw.scanner === true) {
      return { isScanner: true, scannerName: 'Known Scanner' };
    }
    const haystack = [orgText, raw && raw.user_agent, raw && raw.tags].filter(Boolean).join(' ');
    for (let i = 0; i < SCANNER_PATTERNS.length; i++) {
      if (SCANNER_PATTERNS[i].re.test(haystack)) {
        return { isScanner: true, scannerName: SCANNER_PATTERNS[i].name };
      }
    }
    return { isScanner: false, scannerName: '' };
  }

  /**
   * Subtle, low-pass filtered tactical telemetry tick (STRICTLY muted by default).
   */
  class TacticalAudio {
    constructor() {
      this.enabled = false;
      this.ctx = null;
      this.lastTickMs = 0;
    }

    setEnabled(flag) {
      this.enabled = Boolean(flag);
      if (this.enabled && !this.ctx) {
        const AudioCtx = global.AudioContext || global.webkitAudioContext;
        if (AudioCtx) {
          this.ctx = new AudioCtx();
        }
      }
      if (this.enabled && this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(function () {});
      }
    }

    tick(vector) {
      if (!this.enabled || !this.ctx) return;
      const nowMs = performance.now();
      if (nowMs - this.lastTickMs < 180) return;
      this.lastTickMs = nowMs;

      try {
        const t = this.ctx.currentTime;
        const osc = this.ctx.createOscillator();
        const filter = this.ctx.createBiquadFilter();
        const gain = this.ctx.createGain();

        // Deep subtle sine pulse routed through low-pass filter (no arcade buzz)
        const baseFreq = vector === 'canary' ? 285 : (vector === 'udp' ? 155 : (vector === 'l7' ? 215 : 185));
        osc.type = 'sine';
        osc.frequency.setValueAtTime(baseFreq, t);
        osc.frequency.exponentialRampToValueAtTime(baseFreq * 0.72, t + 0.036);

        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(380, t);
        filter.Q.setValueAtTime(0.7, t);

        gain.gain.setValueAtTime(0.0001, t);
        gain.gain.linearRampToValueAtTime(0.028, t + 0.005);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.038);

        osc.connect(filter);
        filter.connect(gain);
        gain.connect(this.ctx.destination);

        osc.start(t);
        osc.stop(t + 0.042);
      } catch (_) {}
    }
  }

  class SiemClient {
    constructor(options) {
      const params = new URLSearchParams(global.location.search);
      this.apiBase = (options && options.apiBase) || params.get('api') || '';
      const wsProto = global.location.protocol === 'https:' ? 'wss:' : 'ws:';
      this.wsUrl = (options && options.wsUrl) || params.get('ws') || (wsProto + '//' + global.location.host + '/ws');

      this.onStatusChange = (options && options.onStatusChange) || function () {};
      this.onStats = (options && options.onStats) || function () {};
      this.onSensors = (options && options.onSensors) || function () {};
      this.onReplayLoaded = (options && options.onReplayLoaded) || function () {};
      this.onEvent = (options && options.onEvent) || function () {};
      this.onReplayProgress = (options && options.onReplayProgress) || function () {};

      this.ws = null;
      this.wsState = 'connecting'; // 'connecting' | 'live' | 'standby'
      this.reconnectAttempt = 0;
      this.reconnectTimer = null;
      this.pollTimer = null;
      this.destroyed = false;

      this.sensors = [];
      this.sensorById = new Map();
      this.seenEventIds = new Set();

      // Replay playback state
      this.mode = 'live'; // 'live' | 'replay1h' | 'replay24h'
      this.replayEvents = [];
      this.replayPlaying = false;
      this.replaySpeed = 5; // 1 | 5 | 20
      this.replayCursorIdx = 0;
      this.replayMinTs = 0;
      this.replayMaxTs = 0;
      this.replayCurrentTs = 0;
      this.replayRafId = null;
      this.replayLastFrame = 0;

      // Live staggered intro burst timers
      this.introTimers = [];

      this.audio = new TacticalAudio();
    }

    async start() {
      this._setWsState('connecting');

      // Fetch sensors first so event destination coordinates can resolve cleanly
      await this.fetchSensors();
      await Promise.all([
        this.fetchStats(24),
        this.fetchInitialReplay(24, 450)
      ]);

      this._connectWebSocket();

      // Periodically keep 24h KPIs & sensor heartbeats fresh
      this.pollTimer = setInterval(() => {
        if (this.destroyed) return;
        this.fetchSensors();
        this.fetchStats(24);
      }, 30000);
    }

    async _fetchJson(path) {
      const url = this.apiBase + path;
      const resp = await fetch(url, {
        headers: { 'Accept': 'application/json' },
        cache: 'no-store'
      });
      if (!resp.ok) {
        throw new Error('HTTP ' + resp.status + ' for ' + path);
      }
      return resp.json();
    }

    async fetchSensors() {
      try {
        const data = await this._fetchJson('/api/sensors');
        const list = Array.isArray(data) ? data : (data.sensors || data.nodes || data.data || []);
        this.sensors = list.map((s) => this.normalizeSensor(s)).filter(Boolean);
        this.sensorById.clear();
        for (let i = 0; i < this.sensors.length; i++) {
          const s = this.sensors[i];
          this.sensorById.set(s.id, s);
          if (s.name) this.sensorById.set(s.name, s);
          if (s.region) this.sensorById.set(s.region, s);
        }
        this.onSensors(this.sensors);
      } catch (_) {
        // Honest empty state if unreachable; do not fabricate sensors
      }
    }

    async fetchStats(hours) {
      try {
        const data = await this._fetchJson('/api/stats?hours=' + (hours || 24));
        this.onStats(this.normalizeStats(data));
      } catch (_) {
        // Backend unreachable or returning error — handled honestly by status pill
      }
    }

    async fetchInitialReplay(hours, limit) {
      try {
        const data = await this._fetchJson('/api/replay?hours=' + (hours || 24) + '&limit=' + (limit || 450));
        const rawList = Array.isArray(data) ? data : (data.events || data.attacks || data.items || data.data || []);
        const normalized = rawList
          .map((e, idx) => this.normalizeEvent(e, idx))
          .filter(Boolean)
          .sort((a, b) => a.ts - b.ts);

        this.replayEvents = normalized;
        for (let i = 0; i < normalized.length; i++) {
          this.seenEventIds.add(normalized[i].id);
        }
        this.onReplayLoaded(normalized, hours || 24);

        // Immediately animate a staggered burst of the latest real SIEM events on the globe
        if (this.mode === 'live' && normalized.length > 0) {
          this._staggerRecentBurst(normalized.slice(-28));
        }
        return normalized;
      } catch (_) {
        this.onReplayLoaded([], hours || 24);
        return [];
      }
    }

    _staggerRecentBurst(events) {
      this._clearIntroTimers();
      for (let i = 0; i < events.length; i++) {
        const ev = events[i];
        const delay = 80 + i * 95;
        const tid = setTimeout(() => {
          if (this.mode === 'live' && !this.destroyed) {
            this.onEvent(ev, { source: 'initial-burst', silent: true });
          }
        }, delay);
        this.introTimers.push(tid);
      }
    }

    _clearIntroTimers() {
      for (let i = 0; i < this.introTimers.length; i++) {
        clearTimeout(this.introTimers[i]);
      }
      this.introTimers = [];
    }

    _connectWebSocket() {
      if (this.destroyed) return;
      if (this.ws) {
        try { this.ws.close(); } catch (_) {}
      }

      try {
        this.ws = new WebSocket(this.wsUrl);
      } catch (_) {
        this._setWsState('standby');
        this._scheduleReconnect();
        return;
      }

      this.ws.onopen = () => {
        this.reconnectAttempt = 0;
        this._setWsState('live');
      };

      this.ws.onmessage = (msg) => {
        this._handleWsMessage(msg.data);
      };

      this.ws.onerror = () => {
        // onclose will trigger reconnect
      };

      this.ws.onclose = () => {
        if (this.destroyed) return;
        this._setWsState(this.reconnectAttempt >= 1 ? 'standby' : 'connecting');
        this._scheduleReconnect();
      };
    }

    _scheduleReconnect() {
      if (this.destroyed) return;
      clearTimeout(this.reconnectTimer);
      const delay = Math.min(20000, 1500 * Math.pow(1.75, this.reconnectAttempt));
      this.reconnectAttempt++;
      this.reconnectTimer = setTimeout(() => {
        this._setWsState('connecting');
        this._connectWebSocket();
      }, delay);
    }

    _setWsState(state) {
      this.wsState = state;
      this.onStatusChange(this.wsState, this.mode);
    }

    _handleWsMessage(rawText) {
      let payload;
      try {
        payload = JSON.parse(rawText);
      } catch (_) {
        return;
      }
      if (!payload || typeof payload !== 'object') return;

      if (payload.type === 'ping') {
        try {
          if (this.ws && this.ws.readyState === WebSocket.OPEN) {
            this.ws.send(JSON.stringify({ type: 'pong' }));
          }
        } catch (_) {}
        return;
      }

      if (payload.type === 'stats' && (payload.data || payload.stats)) {
        this.onStats(this.normalizeStats(payload.data || payload.stats));
        return;
      }

      if ((payload.type === 'sensors' || payload.type === 'sensor_status') && (payload.data || payload.sensors)) {
        const list = Array.isArray(payload.data) ? payload.data : (payload.sensors || []);
        if (list.length) {
          this.sensors = list.map((s) => this.normalizeSensor(s)).filter(Boolean);
          this.onSensors(this.sensors);
        }
        return;
      }

      if (Array.isArray(payload.events)) {
        for (let i = 0; i < payload.events.length; i++) {
          this._ingestLiveEvent(payload.events[i]);
        }
        return;
      }

      const candidate = payload.event || payload.attack || payload.data || payload;
      if (candidate && (candidate.src_ip || candidate.source_ip || candidate.ip || candidate.vector || candidate.attack_type || candidate.src_lat !== undefined)) {
        this._ingestLiveEvent(candidate);
      }
    }

    _ingestLiveEvent(raw) {
      const ev = this.normalizeEvent(raw);
      if (!ev) return;
      if (this.seenEventIds.has(ev.id)) return;
      this.seenEventIds.add(ev.id);
      if (this.seenEventIds.size > 4000) {
        const first = this.seenEventIds.values().next().value;
        this.seenEventIds.delete(first);
      }
      this.replayEvents.push(ev);
      if (this.replayEvents.length > 600) {
        this.replayEvents.shift();
      }
      if (this.mode === 'live') {
        this.audio.tick(ev.vector);
        this.onEvent(ev, { source: 'ws', silent: false });
      }
    }

    /* ========================================================================
       Replay Mode Controls (Live | Replay 1h | Replay 24h)
       ======================================================================== */
    async setMode(newMode) {
      this._clearIntroTimers();
      this._stopReplayLoop();
      this.mode = newMode;
      this.onStatusChange(this.wsState, this.mode);

      if (newMode === 'live') {
        this.replayPlaying = false;
        this.onReplayProgress(1, 'LIVE', false);
        return;
      }

      const hours = newMode === 'replay1h' ? 1 : 24;
      let events = [];
      try {
        const data = await this._fetchJson('/api/replay?hours=' + hours + '&limit=450');
        const rawList = Array.isArray(data) ? data : (data.events || data.attacks || data.items || data.data || []);
        events = rawList.map((e, idx) => this.normalizeEvent(e, idx)).filter(Boolean).sort((a, b) => a.ts - b.ts);
      } catch (_) {
        const cutoff = Date.now() - hours * 3600 * 1000;
        events = this.replayEvents.filter((e) => e.ts >= cutoff).sort((a, b) => a.ts - b.ts);
      }

      this.replayEvents = events;
      this.onReplayLoaded(events, hours);

      if (events.length === 0) {
        this.replayPlaying = false;
        this.onReplayProgress(0, 'NO EVENTS', false);
        return;
      }

      this.replayMinTs = events[0].ts;
      this.replayMaxTs = Math.max(events[events.length - 1].ts, this.replayMinTs + 1000);
      this.replayCurrentTs = this.replayMinTs;
      this.replayCursorIdx = 0;
      this.replayPlaying = true;
      this._startReplayLoop();
    }

    toggleReplayPlay() {
      if (this.mode === 'live' || this.replayEvents.length === 0) return;
      this.replayPlaying = !this.replayPlaying;
      if (this.replayPlaying) {
        if (this.replayCursorIdx >= this.replayEvents.length) {
          this.replayCurrentTs = this.replayMinTs;
          this.replayCursorIdx = 0;
        }
        this._startReplayLoop();
      } else {
        this._stopReplayLoop();
        const frac = (this.replayCurrentTs - this.replayMinTs) / Math.max(1, this.replayMaxTs - this.replayMinTs);
        this.onReplayProgress(frac, this._formatClock(this.replayCurrentTs), false);
      }
    }

    cycleReplaySpeed() {
      const speeds = [1, 5, 20];
      const idx = speeds.indexOf(this.replaySpeed);
      this.replaySpeed = speeds[(idx + 1) % speeds.length];
      return this.replaySpeed;
    }

    seekReplay(fraction) {
      if (this.mode === 'live' || this.replayEvents.length === 0) return;
      const f = Math.max(0, Math.min(1, fraction));
      this.replayCurrentTs = this.replayMinTs + f * (this.replayMaxTs - this.replayMinTs);
      // Find cursor right before currentTs and emit a small burst around seek position
      let idx = 0;
      while (idx < this.replayEvents.length && this.replayEvents[idx].ts < this.replayCurrentTs) {
        idx++;
      }
      this.replayCursorIdx = idx;
      const startBurst = Math.max(0, idx - 6);
      for (let i = startBurst; i < idx; i++) {
        this.onEvent(this.replayEvents[i], { source: 'replay-seek', silent: true });
      }
      this.onReplayProgress(f, this._formatClock(this.replayCurrentTs), this.replayPlaying);
    }

    _startReplayLoop() {
      this._stopReplayLoop();
      this.replayLastFrame = performance.now();
      const BASE_DURATION_SEC = 75; // Full window traverses in 75s at 1x, 15s at 5x, 3.75s at 20x

      const step = (now) => {
        if (this.destroyed || this.mode === 'live' || !this.replayPlaying) return;
        this.replayRafId = requestAnimationFrame(step);

        const dt = Math.min(0.1, (now - this.replayLastFrame) / 1000);
        this.replayLastFrame = now;

        const spanMs = Math.max(1000, this.replayMaxTs - this.replayMinTs);
        const simDeltaMs = (dt / BASE_DURATION_SEC) * spanMs * this.replaySpeed;
        this.replayCurrentTs += simDeltaMs;

        let emitted = 0;
        while (
          this.replayCursorIdx < this.replayEvents.length &&
          this.replayEvents[this.replayCursorIdx].ts <= this.replayCurrentTs
        ) {
          const ev = this.replayEvents[this.replayCursorIdx++];
          // Cap per-frame emit burst to keep animations silky smooth at 20x, while never dropping Canary Exfil tripwires
          if (emitted < 5 || ev.isCanaryExfil) {
            this.audio.tick(ev.vector);
            this.onEvent(ev, { source: 'replay', silent: false });
          }
          emitted++;
        }

        if (this.replayCurrentTs >= this.replayMaxTs) {
          // Loop cleanly back to start of replay window
          this.replayCurrentTs = this.replayMinTs;
          this.replayCursorIdx = 0;
        }

        const frac = (this.replayCurrentTs - this.replayMinTs) / spanMs;
        this.onReplayProgress(frac, this._formatClock(this.replayCurrentTs), true);
      };

      this.replayRafId = requestAnimationFrame(step);
    }

    _stopReplayLoop() {
      if (this.replayRafId) {
        cancelAnimationFrame(this.replayRafId);
        this.replayRafId = null;
      }
    }

    _formatClock(ts) {
      const d = new Date(ts);
      const hh = String(d.getUTCHours()).padStart(2, '0');
      const mm = String(d.getUTCMinutes()).padStart(2, '0');
      const ss = String(d.getUTCSeconds()).padStart(2, '0');
      return hh + ':' + mm + ':' + ss + 'Z';
    }

    /* ========================================================================
       Normalizers
       ======================================================================== */
    normalizeSensor(raw) {
      if (!raw || typeof raw !== 'object') return null;
      const id = String(raw.id || raw.sensor_id || raw.name || raw.hostname || 'sensor');
      const region = String(raw.region || raw.datacenter || raw.location || '');
      const fallbackGeo = REGION_COORDS[region.toLowerCase()] || REGION_COORDS[id.toLowerCase()] || null;

      let lat = toNum(raw.lat !== undefined ? raw.lat : raw.latitude);
      let lon = toNum(raw.lon !== undefined ? raw.lon : (raw.lng !== undefined ? raw.lng : raw.longitude));
      if (!Number.isFinite(lat) && fallbackGeo) lat = fallbackGeo.lat;
      if (!Number.isFinite(lon) && fallbackGeo) lon = fallbackGeo.lon;

      const lastSeen = raw.last_seen || raw.lastSeen || raw.updated_at ? parseTimestamp(raw.last_seen || raw.lastSeen || raw.updated_at) : Date.now();
      let status = 'online';
      if (raw.status) {
        const st = String(raw.status).toLowerCase();
        if (st === 'offline' || st === 'down' || st === 'dead') status = 'offline';
        else if (st === 'degraded' || st === 'warn' || st === 'stale') status = 'degraded';
        else status = 'online';
      } else if (typeof raw.online === 'boolean') {
        status = raw.online ? 'online' : 'offline';
      } else if (Date.now() - lastSeen > 10 * 60 * 1000) {
        status = 'degraded';
      }

      return {
        id: id,
        name: String(raw.name || raw.label || raw.sensor_id || id),
        region: region || (fallbackGeo ? fallbackGeo.city : 'Edge'),
        city: String(raw.city || (fallbackGeo ? fallbackGeo.city : region || 'Sensor')),
        provider: 'Regional Honeypot',
        lat: lat,
        lon: lon,
        status: status,
        lastSeen: lastSeen,
        eventCount: Number(raw.event_count ?? raw.events_24h ?? raw.attacks_24h ?? raw.count ?? 0) || 0
      };
    }

    normalizeEvent(raw, fallbackIdx) {
      if (!raw || typeof raw !== 'object') return null;
      const srcObj = raw.source || raw.src || {};
      const dstObj = raw.target || raw.dst || raw.sensor_info || {};

      const ts = parseTimestamp(raw.ts ?? raw.timestamp ?? raw.time ?? raw.created_at ?? raw.seen_at);
      const srcIp = String(raw.src_ip ?? raw.source_ip ?? raw.sourceIp ?? raw.ip ?? srcObj.ip ?? '—');
      const dstPortRaw = raw.dst_port ?? raw.dest_port ?? raw.target_port ?? raw.port ?? dstObj.port;
      const dstPort = dstPortRaw !== undefined && dstPortRaw !== null && dstPortRaw !== '' ? Number(dstPortRaw) : null;
      const protocol = String(raw.protocol ?? raw.proto ?? (dstPort === 53 || dstPort === 123 ? 'UDP' : 'TCP')).toUpperCase();

      const rawVector = raw.vector ?? raw.attack_type ?? raw.category ?? raw.type ?? raw.event_type ?? '';
      const isCanaryExfil = Boolean(raw.is_canary_exfil || raw.isCanaryExfil || String(rawVector).toLowerCase() === 'canary');
      const vector = isCanaryExfil ? 'canary' : classifyVector(rawVector, dstPort, protocol);
      const meta = VECTOR_META[vector] || VECTOR_META.scan;

      const srcLat = toNum(raw.src_lat ?? raw.source_lat ?? raw.sourceLat ?? raw.lat ?? srcObj.lat ?? (raw.geo && raw.geo.lat));
      const srcLon = toNum(raw.src_lon ?? raw.src_lng ?? raw.source_lon ?? raw.source_lng ?? raw.sourceLon ?? raw.lon ?? raw.lng ?? srcObj.lon ?? srcObj.lng ?? (raw.geo && raw.geo.lon));

      const dstSensorId = String(raw.sensor_id ?? raw.sensor ?? raw.dst_sensor ?? raw.target_sensor ?? dstObj.id ?? '');
      const dstRegion = String(raw.dst_region ?? raw.sensor_region ?? raw.region ?? raw.target_region ?? dstObj.region ?? '');

      let dstLat = toNum(raw.dst_lat ?? raw.target_lat ?? raw.targetLat ?? raw.sensor_lat ?? dstObj.lat);
      let dstLon = toNum(raw.dst_lon ?? raw.dst_lng ?? raw.target_lon ?? raw.target_lng ?? raw.targetLon ?? raw.sensor_lon ?? dstObj.lon);

      const matchedSensor = this.sensorById.get(dstSensorId) || this.sensorById.get(dstRegion) || this.sensors[0] || null;
      if (!Number.isFinite(dstLat) || !Number.isFinite(dstLon)) {
        if (matchedSensor && Number.isFinite(matchedSensor.lat) && Number.isFinite(matchedSensor.lon)) {
          dstLat = matchedSensor.lat;
          dstLon = matchedSensor.lon;
        } else if (REGION_COORDS[dstRegion.toLowerCase()]) {
          dstLat = REGION_COORDS[dstRegion.toLowerCase()].lat;
          dstLon = REGION_COORDS[dstRegion.toLowerCase()].lon;
        }
      }

      const srcAsn = String(raw.src_asn ?? raw.asn ?? raw.source_asn ?? srcObj.asn ?? '');
      const srcOrg = String(raw.src_org ?? raw.asn_org ?? raw.as_org ?? raw.org ?? raw.source_org ?? raw.isp ?? srcObj.org ?? '');
      const scannerInfo = detectScanner(raw, srcOrg);

      const id = String(
        raw.id ?? raw.event_id ?? raw.uid ?? (ts + '-' + srcIp + '-' + (dstPort || 0) + '-' + (fallbackIdx || 0))
      );

      const mitreId = String(raw.mitre_id ?? raw.mitre_technique_id ?? (raw.mitre && raw.mitre.id) ?? meta.mitreId);
      const mitreName = String(raw.mitre_name ?? raw.mitre_technique ?? (raw.mitre && raw.mitre.name) ?? meta.mitreName);

      const sampleStr = typeof raw.sample === 'string' ? raw.sample.slice(0, 240) : '';
      const payloadRaw = raw.payload ?? raw.payload_sample ?? raw.sample ?? raw.uri ?? raw.http_uri ?? raw.request ?? raw.command ?? raw.summary ?? '';
      const payload = typeof payloadRaw === 'string' ? payloadRaw.slice(0, 400) : JSON.stringify(payloadRaw).slice(0, 400);

      const exfilLat = toNum(raw.exfil_lat ?? raw.exfilLat);
      const exfilLon = toNum(raw.exfil_lon ?? raw.exfilLon);

      return {
        id: id,
        ts: ts,
        isoTime: new Date(ts).toISOString(),
        srcIp: srcIp,
        srcLat: srcLat,
        srcLon: srcLon,
        srcCountry: String(raw.src_country ?? raw.source_country ?? raw.country_name ?? raw.country ?? srcObj.country ?? 'Unknown'),
        srcCountryCode: String(raw.src_country_code ?? raw.source_country_code ?? raw.country_code ?? raw.cc ?? srcObj.countryCode ?? '').toUpperCase().slice(0, 3),
        srcCity: String(raw.src_city ?? raw.source_city ?? raw.city ?? srcObj.city ?? ''),
        srcAsn: srcAsn,
        srcOrg: srcOrg,
        dstSensorId: dstSensorId || (matchedSensor ? matchedSensor.id : 'sensor'),
        dstSensorName: String(raw.sensor_name ?? raw.sensor_label ?? (matchedSensor ? matchedSensor.name : dstSensorId || 'Honeypot Sensor')),
        dstRegion: dstRegion || (matchedSensor ? matchedSensor.region : ''),
        dstLat: dstLat,
        dstLon: dstLon,
        vector: vector,
        vectorLabel: meta.label,
        rawVector: String(rawVector || meta.label),
        protocol: protocol,
        dstPort: Number.isFinite(dstPort) ? dstPort : null,
        srcPort: toNum(raw.src_port ?? raw.source_port) || null,
        mitreId: mitreId,
        mitreName: mitreName,
        packets: Number(raw.packets ?? raw.packet_count ?? 1) || 1,
        bytes: Number(raw.bytes ?? raw.byte_count ?? 0) || 0,
        isScanner: scannerInfo.isScanner,
        scannerName: scannerInfo.scannerName,
        sample: sampleStr,
        payload: payload,
        isCanaryExfil: isCanaryExfil,
        crossIp: Boolean(raw.cross_ip || raw.crossIp),
        exfilIp: raw.exfil_ip ? String(raw.exfil_ip) : (raw.exfilIp ? String(raw.exfilIp) : ''),
        exfilLat: exfilLat,
        exfilLon: exfilLon,
        exfilCountry: String(raw.exfil_country ?? raw.exfilCountry ?? ''),
        exfilCountryCode: String(raw.exfil_country_code ?? raw.exfilCountryCode ?? '').toUpperCase().slice(0, 3),
        exfilAsn: String(raw.exfil_asn ?? raw.exfilAsn ?? ''),
        exfilOrg: String(raw.exfil_org ?? raw.exfilOrg ?? ''),
        severity: String(raw.severity || (isCanaryExfil ? 'critical' : (vector === 'udp' || vector === 'l7' ? 'high' : 'medium')))
      };
    }

    normalizeStats(raw) {
      if (!raw || typeof raw !== 'object') return null;

      // Normalize vector counts into canonical buckets (including Canary Exfil)
      const vectorCounts = { canary: 0, ssh: 0, l7: 0, udp: 0, remote: 0, scan: 0 };
      const rawVecs = raw.by_vector || raw.vectors || raw.attack_types || raw.categories;
      if (Array.isArray(rawVecs)) {
        for (let i = 0; i < rawVecs.length; i++) {
          const item = rawVecs[i];
          const key = classifyVector(item.vector || item.type || item.name || item.category);
          vectorCounts[key] += Number(item.count ?? item.events ?? item.total ?? 0) || 0;
        }
      } else if (rawVecs && typeof rawVecs === 'object') {
        Object.keys(rawVecs).forEach((k) => {
          const key = classifyVector(k);
          vectorCounts[key] += Number(rawVecs[k]) || 0;
        });
      }

      const normalizeList = (src, mapFn) => {
        if (Array.isArray(src)) return src.map(mapFn).filter(Boolean);
        if (src && typeof src === 'object') {
          return Object.keys(src).map((k) => mapFn({ name: k, count: src[k] })).filter(Boolean);
        }
        return [];
      };

      const topCountries = normalizeList(raw.top_countries || raw.by_country || raw.countries, (c) => ({
        code: String(c.country_code || c.code || c.cc || '').toUpperCase().slice(0, 3),
        name: String(c.country || c.country_name || c.name || c.code || 'Unknown'),
        count: Number(c.count ?? c.events ?? c.total ?? 0) || 0
      }));

      const topAsns = normalizeList(raw.top_asns || raw.by_asn || raw.asns || raw.top_orgs, (a) => ({
        asn: String(a.asn || a.src_asn || ''),
        org: String(a.org || a.asn_org || a.as_org || a.name || a.asn || 'Unknown ASN'),
        count: Number(a.count ?? a.events ?? a.total ?? 0) || 0
      }));

      const topPorts = normalizeList(raw.top_ports || raw.by_port || raw.ports, (p) => ({
        port: p.port ?? p.dst_port ?? p.name,
        protocol: String(p.protocol || p.proto || '').toUpperCase(),
        count: Number(p.count ?? p.events ?? p.total ?? 0) || 0
      }));

      const topMitre = normalizeList(raw.top_mitre || raw.by_mitre || raw.mitre || raw.mitre_techniques, (m) => ({
        id: String(m.mitre_id || m.id || m.technique_id || m.name || ''),
        name: String(m.mitre_name || m.technique || m.label || ''),
        count: Number(m.count ?? m.events ?? m.total ?? 0) || 0
      }));

      const rawTimeline = raw.timeline || raw.hourly || raw.buckets || raw.series || raw.activity || [];
      const timeline = Array.isArray(rawTimeline)
        ? rawTimeline.map((b) => (typeof b === 'number' ? { count: b } : {
            ts: b.ts || b.hour || b.bucket || b.time || '',
            count: Number(b.count ?? b.events ?? b.attacks ?? b.value ?? 0) || 0
          }))
        : [];

      const totalAttacks = Number(raw.total_attacks ?? raw.total_events ?? raw.total ?? raw.attacks_24h ?? raw.count ?? 0) || 0;
      const uniqueIps = Number(raw.unique_ips ?? raw.unique_sources ?? raw.distinct_ips ?? raw.sources ?? 0) || 0;
      const epmRaw = raw.events_per_min ?? raw.attacks_per_min ?? raw.rate_per_min ?? raw.epm;
      const eventsPerMin = Number.isFinite(Number(epmRaw)) ? Number(epmRaw) : (totalAttacks > 0 ? totalAttacks / (24 * 60) : 0);

      let topVectorKey = raw.top_vector ? classifyVector(raw.top_vector) : null;
      if (!topVectorKey) {
        let best = 0;
        Object.keys(vectorCounts).forEach((k) => {
          if (vectorCounts[k] > best) {
            best = vectorCounts[k];
            topVectorKey = k;
          }
        });
      }

      const aiRaw = raw.ai_traps || raw.aiTraps || null;
      const aiTraps = aiRaw && typeof aiRaw === 'object' ? {
        activeNodes: Number(aiRaw.active_nodes ?? 6) || 6,
        sessionsWindow: Number(aiRaw.sessions_window ?? 0) || 0,
        sessionsTotal: Number(aiRaw.sessions_total ?? 0) || 0,
        liveNow: Number(aiRaw.live_now ?? 0) || 0,
        aiProbeEventsWindow: Number(aiRaw.ai_probe_events_window ?? 0) || 0,
        aofAttributedSessions: Number(aiRaw.aof_attributed_sessions ?? 0) || 0,
        aofAttributedEvents: Number(aiRaw.aof_attributed_events ?? 0) || 0,
        aofSharePct: Number(aiRaw.aof_share_pct ?? 0) || 0,
        oaCorrelatedSessions: Number(aiRaw.oa_correlated_sessions ?? 0) || 0,
        interactiveRuns: Number(aiRaw.interactive_runs ?? 0) || 0,
        canaryTripwires: Number(aiRaw.canary_tripwires ?? 0) || 0,
        quarantinedPayloads: Number(aiRaw.quarantined_payloads ?? 0) || 0
      } : null;

      const defRaw = raw.proactive_defense || raw.proactiveDefense || null;
      const proactiveDefense = defRaw && typeof defRaw === 'object' ? {
        quarantinedPayloads: Number(defRaw.quarantined_payloads ?? 0) || 0,
        gvisorDetonations: Number(defRaw.gvisor_detonations ?? 0) || 0,
        qualifiedCampaigns: Number(defRaw.qualified_campaigns ?? 0) || 0,
        qualifiedThreatHosts: Number(defRaw.qualified_threat_hosts ?? 0) || 0,
        iocsAcceptedTotal: Number(defRaw.iocs_accepted_total ?? 0) || 0,
        urlhausAccepted: Number(defRaw.urlhaus_accepted ?? 0) || 0,
        threatfoxAccepted: Number(defRaw.threatfox_accepted ?? 0) || 0,
        cleanAcceptancePct: Number(defRaw.clean_acceptance_pct ?? 100),
        confirmedTakedowns: Number(defRaw.confirmed_takedowns ?? 0) || 0,
        indexedOfflineTotal: Number(defRaw.indexed_offline_total ?? 0) || 0,
        activeInBlockfeeds: Number(defRaw.active_in_blockfeeds ?? 0) || 0,
        ispLartedTotal: Number(defRaw.isp_larted_total ?? 0) || 0,
        dnsBlocklistedTotal: Number(defRaw.dns_blocklisted_total ?? 0) || 0,
        recentDisclosures: Array.isArray(defRaw.recent_disclosures) ? defRaw.recent_disclosures : []
      } : null;

      if (aiTraps && aiTraps.canaryTripwires > 0 && !vectorCounts.canary) {
        vectorCounts.canary = aiTraps.canaryTripwires;
      }

      return {
        totalAttacks: totalAttacks,
        eventsPerMin: eventsPerMin,
        uniqueIps: uniqueIps,
        topVectorKey: topVectorKey,
        topVectorLabel: topVectorKey && VECTOR_META[topVectorKey] ? VECTOR_META[topVectorKey].label : (raw.top_vector || '—'),
        vectorCounts: vectorCounts,
        topCountries: topCountries,
        topAsns: topAsns,
        topPorts: topPorts,
        topMitre: topMitre,
        timeline: timeline,
        aiTraps: aiTraps,
        proactiveDefense: proactiveDefense
      };
    }

    destroy() {
      this.destroyed = true;
      this._clearIntroTimers();
      this._stopReplayLoop();
      clearTimeout(this.reconnectTimer);
      clearInterval(this.pollTimer);
      if (this.ws) {
        try { this.ws.close(); } catch (_) {}
      }
    }
  }

  SiemClient.VECTOR_META = VECTOR_META;
  global.SiemClient = SiemClient;
})(window);
