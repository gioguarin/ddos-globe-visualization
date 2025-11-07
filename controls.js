// UI Controls and Event Handlers

class UIControls {
    constructor(globe, attackVisualizer, attackData) {
        this.globe = globe;
        this.attackVisualizer = attackVisualizer;
        this.attackData = attackData;

        this.isPaused = false;
        this.selectedNode = null;

        this.init();
    }

    init() {
        this.setupFilterControls();
        this.setupSpeedControl();
        this.setupThresholdControl();
        this.setupViewOptions();
        this.setupPlaybackControls();
        this.setupClickHandlers();
        this.setupStatsUpdater();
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
            }
        });

        // Close details panel
        const closeBtn = document.getElementById('close-details');
        closeBtn.addEventListener('click', () => {
            this.hideAttackDetails();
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

        const html = `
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
