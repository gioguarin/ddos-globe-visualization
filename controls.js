// UI Controls and Event Handlers

class UIControls {
    constructor(globe, attackVisualizer, attackData, satellites) {
        this.globe = globe;
        this.attackVisualizer = attackVisualizer;
        this.attackData = attackData;
        this.satellites = satellites;

        this.isPaused = false;
        this.selectedNode = null;

        this.init();
    }

    init() {
        this.setupFilterControls();
        this.setupSpeedControl();
        this.setupThresholdControl();
        this.setupViewOptions();
        this.setupSatelliteControls();
        this.setupPlaybackControls();
        this.setupClickHandlers();
        this.setupStatsUpdater();
        this.setupAttackLogUpdater();
    }

    // Filter controls (attack types)
    setupFilterControls() {
        const volumetricCheckbox = document.getElementById('filter-volumetric');
        const protocolCheckbox = document.getElementById('filter-protocol');
        const applicationCheckbox = document.getElementById('filter-application');

        volumetricCheckbox.addEventListener('change', (e) => {
            this.attackVisualizer.updateFilters({ volumetric: e.target.checked });
        });

        protocolCheckbox.addEventListener('change', (e) => {
            this.attackVisualizer.updateFilters({ protocol: e.target.checked });
        });

        applicationCheckbox.addEventListener('change', (e) => {
            this.attackVisualizer.updateFilters({ application: e.target.checked });
        });
    }

    // Animation speed control
    setupSpeedControl() {
        const speedSlider = document.getElementById('speed-slider');
        const speedValue = document.getElementById('speed-value');

        speedSlider.addEventListener('input', (e) => {
            const speed = parseFloat(e.target.value);
            speedValue.textContent = `${speed.toFixed(1)}x`;
            this.attackVisualizer.setAnimationSpeed(speed);

            // Also update satellite speed
            if (this.satellites) {
                this.satellites.setOrbitSpeed(speed);
            }
        });
    }

    // Attack size threshold control
    setupThresholdControl() {
        const thresholdSlider = document.getElementById('threshold-slider');
        const thresholdValue = document.getElementById('threshold-value');

        thresholdSlider.addEventListener('input', (e) => {
            const threshold = parseInt(e.target.value);
            thresholdValue.textContent = `${threshold} Mbps`;
            this.attackVisualizer.updateFilters({ minBandwidth: threshold });
        });
    }

    // View options
    setupViewOptions() {
        const heatmapCheckbox = document.getElementById('show-heatmap');
        const autoRotateCheckbox = document.getElementById('auto-rotate');
        const cityMarkersCheckbox = document.getElementById('show-city-markers');
        const labelsCheckbox = document.getElementById('show-labels');

        heatmapCheckbox.addEventListener('change', (e) => {
            this.attackVisualizer.toggleHeatmap(e.target.checked);
        });

        autoRotateCheckbox.addEventListener('change', (e) => {
            this.globe.setAutoRotate(e.target.checked);
        });

        cityMarkersCheckbox.addEventListener('change', (e) => {
            this.globe.setCityMarkersVisible(e.target.checked);
        });

        labelsCheckbox.addEventListener('change', (e) => {
            this.attackVisualizer.toggleLabels(e.target.checked);
        });
    }

    // Satellite controls
    setupSatelliteControls() {
        if (!this.satellites) {
            return; // Satellites not initialized
        }

        const satellitesCheckbox = document.getElementById('show-satellites');
        const orbitsCheckbox = document.getElementById('show-orbits');

        if (satellitesCheckbox) {
            satellitesCheckbox.addEventListener('change', (e) => {
                if (this.satellites.showSatellites !== e.target.checked) {
                    this.satellites.toggleVisibility();
                }
            });
        }

        if (orbitsCheckbox) {
            orbitsCheckbox.addEventListener('change', (e) => {
                if (this.satellites.showOrbits !== e.target.checked) {
                    this.satellites.toggleOrbits();
                }
            });
        }
    }

    // Playback controls
    setupPlaybackControls() {
        const pauseBtn = document.getElementById('pause-btn');
        const resetBtn = document.getElementById('reset-btn');
        const exportBtn = document.getElementById('export-btn');

        pauseBtn.addEventListener('click', () => {
            this.isPaused = !this.isPaused;
            pauseBtn.textContent = this.isPaused ? 'Resume' : 'Pause';
        });

        resetBtn.addEventListener('click', () => {
            this.globe.resetView();
            this.attackVisualizer.clearAll();
        });

        exportBtn.addEventListener('click', () => {
            this.exportData();
        });
    }

    // Click handlers for node selection
    setupClickHandlers() {
        const canvas = document.getElementById('globe-canvas');

        canvas.addEventListener('click', (event) => {
            const raycaster = this.globe.getRaycaster();
            const mouse = this.globe.getMouse();
            const camera = this.globe.getCamera();

            mouse.x = (event.clientX / window.innerWidth) * 2 - 1;
            mouse.y = -(event.clientY / window.innerHeight) * 2 + 1;

            raycaster.setFromCamera(mouse, camera);

            const node = this.attackVisualizer.getNodeAtPosition(raycaster, camera);

            if (node) {
                this.showAttackDetails(node.userData.attack);
            } else {
                this.hideAttackDetails();
                // Also clear highlight markers when clicking empty space
                this.clearHighlightSelection();
            }
        });

        // Close details panel
        const closeBtn = document.getElementById('close-details');
        closeBtn.addEventListener('click', () => {
            this.hideAttackDetails();
            this.clearHighlightSelection();
        });
    }

    // Stats updater
    setupStatsUpdater() {
        setInterval(() => {
            this.updateStats();
        }, 1000);
    }

    // Update statistics display
    updateStats() {
        const stats = this.attackData.getStats();

        document.getElementById('active-attacks').textContent = stats.activeAttacks;
        document.getElementById('total-bandwidth').textContent = `${stats.totalBandwidth} Gbps`;
        document.getElementById('unique-sources').textContent = stats.uniqueSources;
        document.getElementById('unique-targets').textContent = stats.uniqueTargets;

        // Update Layer 7 specific stats
        document.getElementById('layer7-attacks').textContent = stats.layer7Attacks;
        document.getElementById('layer7-requests').textContent =
            stats.layer7RequestsPerSecond.toLocaleString();
    }

    // Attack log updater
    setupAttackLogUpdater() {
        this.attackLogList = [];
        this.maxLogEntries = 20;

        setInterval(() => {
            this.updateAttackLog();
        }, 500); // Update more frequently for real-time feel
    }

    // Update attack log display
    updateAttackLog() {
        const logContent = document.getElementById('attack-log-content');
        const activeAttacks = this.attackData.getActiveAttacks();
        const activeIds = new Set(activeAttacks.map(a => a.id));

        // Add new attacks to log
        activeAttacks.forEach(attack => {
            if (!this.attackLogList.find(log => log.id === attack.id)) {
                this.attackLogList.unshift({
                    id: attack.id,
                    attack: attack,
                    timestamp: Date.now()
                });

                // Create new DOM element for the attack
                const logEntry = this.createLogEntry(attack, true, 0);
                logContent.insertBefore(logEntry, logContent.firstChild);
            }
        });

        // Update existing entries and remove old ones
        const entriesToRemove = [];
        this.attackLogList = this.attackLogList.filter(log => {
            const isActive = activeIds.has(log.id);
            const elapsed = Date.now() - log.timestamp;

            // Remove if expired and past grace period
            if (!isActive && elapsed > 5000) {
                entriesToRemove.push(log.id);
                return false;
            }

            // Update existing DOM element
            const existingEntry = logContent.querySelector(`[data-attack-id="${log.id}"]`);
            if (existingEntry) {
                this.updateLogEntry(existingEntry, log.attack, isActive, elapsed);
            }

            return true;
        }).slice(0, this.maxLogEntries);

        // Remove DOM elements for expired attacks
        entriesToRemove.forEach(id => {
            const entry = logContent.querySelector(`[data-attack-id="${id}"]`);
            if (entry) {
                entry.style.transition = 'opacity 0.3s, transform 0.3s';
                entry.style.opacity = '0';
                entry.style.transform = 'translateX(-20px)';
                setTimeout(() => entry.remove(), 300);
            }
        });

        // Show "no attacks" message if empty
        if (this.attackLogList.length === 0 && logContent.children.length === 0) {
            logContent.innerHTML = '<div style="color: #8e8e8e; padding: 10px; text-align: center;">No active attacks</div>';
        } else {
            // Remove "no attacks" message if it exists
            const noAttacksMsg = logContent.querySelector('div[style*="No active attacks"]');
            if (noAttacksMsg) {
                noAttacksMsg.remove();
            }
        }
    }

    // Create a new log entry DOM element
    createLogEntry(attack, isActive, elapsed) {
        const elapsedStr = this.formatDuration(elapsed);

        // Determine bandwidth class
        let bandwidthClass = '';
        if (attack.bandwidth > 2000) {
            bandwidthClass = 'high';
        } else if (attack.bandwidth > 500) {
            bandwidthClass = 'medium';
        }

        // Get attack type color
        const attackTypeColors = {
            volumetric: '#ff5252',
            protocol: '#ffc107',
            application: '#4caf50'
        };
        const typeColor = attackTypeColors[attack.type] || '#00d9ff';

        // Build Layer 7 specific info
        let layer7Info = '';
        if (attack.type === 'application' && attack.layer7) {
            layer7Info = `<div style="font-size: 9px; color: #666; margin-top: 2px;">
                ${attack.layer7.httpMethod} ${attack.layer7.targetResource} | ${attack.layer7.requestsPerSecond.toLocaleString()} req/s
            </div>`;
        }

        const entryDiv = document.createElement('div');
        entryDiv.className = 'log-entry';
        entryDiv.setAttribute('data-attack-id', attack.id);
        entryDiv.style.opacity = isActive ? '1' : '0.5';

        // Add click handler to highlight attack on globe
        entryDiv.addEventListener('click', () => {
            this.highlightAttackOnGlobe(attack);
        });

        entryDiv.innerHTML = `
            <div class="log-entry-header">
                <div class="log-entry-host" title="Attack ID: ${attack.id}">
                    Attack #${attack.id}
                </div>
                <div class="log-entry-time ${isActive ? 'active' : ''}">${elapsedStr}</div>
            </div>
            <div class="log-entry-details">
                <div class="log-entry-vector">
                    <span class="log-entry-protocol attack-type ${attack.type}" style="background: rgba(${this.hexToRgb(typeColor)}, 0.2); color: ${typeColor}; border: 1px solid ${typeColor};">
                        ${attack.protocol}
                    </span>
                    <span class="log-entry-bandwidth ${bandwidthClass}">${attack.bandwidth} Mbps</span>
                </div>
                <div class="log-entry-vector">
                    <span class="log-entry-source">${attack.source.city}</span>
                    <span class="log-entry-arrow">→</span>
                    <span class="log-entry-target">${attack.target.city}:${attack.port}</span>
                </div>
                ${layer7Info}
            </div>
        `;

        return entryDiv;
    }

    // Update an existing log entry without recreating it
    updateLogEntry(entryElement, attack, isActive, elapsed) {
        const elapsedStr = this.formatDuration(elapsed);

        // Update opacity for active/expired state
        entryElement.style.opacity = isActive ? '1' : '0.5';

        // Update time display
        const timeElement = entryElement.querySelector('.log-entry-time');
        if (timeElement) {
            timeElement.textContent = elapsedStr;
            if (isActive) {
                timeElement.classList.add('active');
            } else {
                timeElement.classList.remove('active');
            }
        }
    }

    // Helper to convert hex to RGB
    hexToRgb(hex) {
        const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
        return result
            ? `${parseInt(result[1], 16)}, ${parseInt(result[2], 16)}, ${parseInt(result[3], 16)}`
            : '0, 217, 255';
    }

    // Format duration in human-readable format
    formatDuration(milliseconds) {
        const seconds = Math.floor(milliseconds / 1000);
        const minutes = Math.floor(seconds / 60);
        const hours = Math.floor(minutes / 60);

        if (hours > 0) {
            const remainingMinutes = minutes % 60;
            return `${hours}h ${remainingMinutes}m`;
        } else if (minutes > 0) {
            const remainingSeconds = seconds % 60;
            return `${minutes}m ${remainingSeconds}s`;
        } else {
            return `${seconds}s`;
        }
    }

    // Show attack details panel
    showAttackDetails(attack) {
        const detailsPanel = document.getElementById('details-panel');
        const detailsContent = document.getElementById('attack-details-content');

        const typeNames = {
            volumetric: 'Volumetric',
            protocol: 'Protocol',
            application: 'Application'
        };

        let html = `
            <div class="detail-item">
                <span class="detail-label">Attack ID</span>
                <span class="detail-value">${attack.id}</span>
            </div>
            <div class="detail-item">
                <span class="detail-label">Type</span>
                <span class="detail-value">${typeNames[attack.type]}</span>
            </div>
            <div class="detail-item">
                <span class="detail-label">Protocol</span>
                <span class="detail-value">${attack.protocol}</span>
            </div>
            <div class="detail-item">
                <span class="detail-label">Source</span>
                <span class="detail-value">${attack.source.city}, ${attack.source.country}</span>
            </div>
            <div class="detail-item">
                <span class="detail-label">Source IP</span>
                <span class="detail-value">${attack.source.ip}</span>
            </div>
            <div class="detail-item">
                <span class="detail-label">Target</span>
                <span class="detail-value">${attack.target.city}, ${attack.target.country}</span>
            </div>
            <div class="detail-item">
                <span class="detail-label">Target IP</span>
                <span class="detail-value">${attack.target.ip}</span>
            </div>
            <div class="detail-item">
                <span class="detail-label">Port</span>
                <span class="detail-value">${attack.port}</span>
            </div>
            <div class="detail-item">
                <span class="detail-label">Bandwidth</span>
                <span class="detail-value">${attack.bandwidth} Mbps</span>
            </div>
            <div class="detail-item">
                <span class="detail-label">Packets/sec</span>
                <span class="detail-value">${attack.packetsPerSecond.toLocaleString()}</span>
            </div>
        `;

        // Add Layer 7 specific details
        if (attack.type === 'application' && attack.layer7) {
            html += `
                <div style="border-top: 1px solid #333; margin: 10px 0; padding-top: 10px;">
                    <div style="color: #4caf50; font-weight: bold; margin-bottom: 8px;">Layer 7 Details</div>
                </div>
                <div class="detail-item">
                    <span class="detail-label">Requests/sec</span>
                    <span class="detail-value">${attack.layer7.requestsPerSecond.toLocaleString()}</span>
                </div>
                <div class="detail-item">
                    <span class="detail-label">HTTP Method</span>
                    <span class="detail-value">${attack.layer7.httpMethod}</span>
                </div>
                <div class="detail-item">
                    <span class="detail-label">Target Resource</span>
                    <span class="detail-value" style="font-family: monospace; font-size: 11px;">${attack.layer7.targetResource}</span>
                </div>
                <div class="detail-item">
                    <span class="detail-label">User Agent</span>
                    <span class="detail-value" style="font-size: 10px;">${attack.layer7.userAgent}</span>
                </div>
                <div class="detail-item">
                    <span class="detail-label">Connections</span>
                    <span class="detail-value">${attack.layer7.connectionCount.toLocaleString()}</span>
                </div>
                <div class="detail-item">
                    <span class="detail-label">Avg Response Time</span>
                    <span class="detail-value">${attack.layer7.avgResponseTime} ms</span>
                </div>
                <div class="detail-item">
                    <span class="detail-label">Error Rate</span>
                    <span class="detail-value" style="color: ${attack.layer7.errorRate > 50 ? '#ff5252' : '#ffc107'};">${attack.layer7.errorRate}%</span>
                </div>
                <div class="detail-item">
                    <span class="detail-label">Payload Size</span>
                    <span class="detail-value">${(attack.layer7.payloadSize / 1024).toFixed(2)} KB</span>
                </div>
            `;
        }

        html += `
            <div class="detail-item">
                <span class="detail-label">Duration</span>
                <span class="detail-value">${(attack.duration / 1000).toFixed(1)}s</span>
            </div>
            <div class="detail-item">
                <span class="detail-label">Elapsed</span>
                <span class="detail-value">${((Date.now() - attack.startTime) / 1000).toFixed(1)}s</span>
            </div>
        `;

        detailsContent.innerHTML = html;
        detailsPanel.classList.remove('hidden');
    }

    // Hide attack details panel
    hideAttackDetails() {
        const detailsPanel = document.getElementById('details-panel');
        detailsPanel.classList.add('hidden');
    }

    // Export data
    exportData() {
        const attacks = this.attackData.getActiveAttacks();

        // Show export options
        const exportChoice = confirm(
            'Export as JSON? (OK)\nExport as CSV? (Cancel)'
        );

        if (exportChoice) {
            DataExporter.exportToJSON({
                timestamp: new Date().toISOString(),
                stats: this.attackData.getStats(),
                attacks: attacks
            });
        } else {
            DataExporter.exportToCSV(attacks);
        }
    }

    // Check if paused
    isPausedState() {
        return this.isPaused;
    }

    // Highlight attack source and destination on the globe
    highlightAttackOnGlobe(attack) {
        console.log(`[Controls] Highlighting attack ${attack.id}: ${attack.source.city} → ${attack.target.city}`);

        // Remove previous selection highlighting
        const logEntries = document.querySelectorAll('.log-entry');
        logEntries.forEach(entry => entry.classList.remove('selected'));

        // Highlight this entry
        const thisEntry = document.querySelector(`[data-attack-id="${attack.id}"]`);
        if (thisEntry) {
            thisEntry.classList.add('selected');
        }

        // Remove existing highlight markers
        this.removeHighlightMarkers();

        // Create highlight markers for source and destination
        this.createHighlightMarker(attack.source, 'source', attack);
        this.createHighlightMarker(attack.target, 'target', attack);

        // Also show the attack details panel
        this.showAttackDetails(attack);
    }

    // Create a pulsing highlight marker at a location
    createHighlightMarker(location, type, attack) {
        const globe = this.globe.getGlobe();
        const radius = this.globe.globeRadius;

        // Convert lat/lon to 3D position
        const phi = (90 - location.lat) * (Math.PI / 180);
        const theta = (location.lon + 180) * (Math.PI / 180);

        const x = -radius * Math.sin(phi) * Math.cos(theta);
        const y = radius * Math.cos(phi);
        const z = radius * Math.sin(phi) * Math.sin(theta);

        // Create marker geometry
        const geometry = new THREE.SphereGeometry(8, 16, 16);
        const color = type === 'source' ? 0xffc107 : 0xff5252; // Yellow for source, red for target
        const material = new THREE.MeshBasicMaterial({
            color: color,
            transparent: true,
            opacity: 0.8
        });

        const marker = new THREE.Mesh(geometry, material);
        marker.position.set(x, y, z);

        // Add pulsing animation data
        marker.userData = {
            isHighlightMarker: true,
            type: type,
            baseScale: 1,
            pulseSpeed: 2,
            time: 0
        };

        // Add to globe
        globe.add(marker);

        // Store reference for later removal
        if (!this.highlightMarkers) {
            this.highlightMarkers = [];
        }
        this.highlightMarkers.push(marker);

        // Create label
        this.createHighlightLabel(marker, location, type);
    }

    // Create a text label for the highlight marker
    createHighlightLabel(marker, location, type) {
        const canvas = document.createElement('canvas');
        const context = canvas.getContext('2d');
        canvas.width = 256;
        canvas.height = 64;

        // Draw background
        context.fillStyle = type === 'source' ? 'rgba(255, 193, 7, 0.9)' : 'rgba(255, 82, 82, 0.9)';
        context.fillRect(0, 0, canvas.width, canvas.height);

        // Draw text
        context.font = 'bold 24px Arial';
        context.fillStyle = 'white';
        context.textAlign = 'center';
        context.textBaseline = 'middle';
        const text = type === 'source' ? `SOURCE: ${location.city}` : `TARGET: ${location.city}`;
        context.fillText(text, canvas.width / 2, canvas.height / 2);

        // Create sprite
        const texture = new THREE.CanvasTexture(canvas);
        const spriteMaterial = new THREE.SpriteMaterial({
            map: texture,
            transparent: true,
            opacity: 0.9
        });
        const sprite = new THREE.Sprite(spriteMaterial);
        sprite.scale.set(40, 10, 1);
        sprite.position.copy(marker.position);
        sprite.position.y += 15; // Offset above marker

        sprite.userData = {
            isHighlightMarker: true
        };

        // Add to globe
        const globe = this.globe.getGlobe();
        globe.add(sprite);

        // Store reference
        this.highlightMarkers.push(sprite);
    }

    // Remove all highlight markers
    removeHighlightMarkers() {
        if (!this.highlightMarkers) {
            return;
        }

        const globe = this.globe.getGlobe();
        this.highlightMarkers.forEach(marker => {
            globe.remove(marker);
            if (marker.geometry) marker.geometry.dispose();
            if (marker.material) {
                if (marker.material.map) marker.material.map.dispose();
                marker.material.dispose();
            }
        });

        this.highlightMarkers = [];
    }

    // Update highlight markers (called from animation loop)
    updateHighlightMarkers(deltaTime) {
        if (!this.highlightMarkers) {
            return;
        }

        this.highlightMarkers.forEach(marker => {
            if (marker.userData.isHighlightMarker && marker.userData.pulseSpeed) {
                marker.userData.time += deltaTime * marker.userData.pulseSpeed;
                const scale = marker.userData.baseScale + Math.sin(marker.userData.time) * 0.3;
                marker.scale.set(scale, scale, scale);
            }
        });
    }

    // Clear all highlight selections
    clearHighlightSelection() {
        // Remove highlight from log entries
        const logEntries = document.querySelectorAll('.log-entry');
        logEntries.forEach(entry => entry.classList.remove('selected'));

        // Remove markers
        this.removeHighlightMarkers();
    }
}

// Tooltip handler
class TooltipHandler {
    constructor() {
        this.tooltip = this.createTooltip();
        this.visible = false;
    }

    createTooltip() {
        const tooltip = document.createElement('div');
        tooltip.className = 'tooltip';
        document.body.appendChild(tooltip);
        return tooltip;
    }

    show(content, x, y) {
        this.tooltip.innerHTML = content;
        this.tooltip.style.left = `${x + 10}px`;
        this.tooltip.style.top = `${y + 10}px`;
        this.tooltip.classList.add('visible');
        this.visible = true;
    }

    hide() {
        this.tooltip.classList.remove('visible');
        this.visible = false;
    }

    update(x, y) {
        if (this.visible) {
            this.tooltip.style.left = `${x + 10}px`;
            this.tooltip.style.top = `${y + 10}px`;
        }
    }
}
