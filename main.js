// Main Application Entry Point

class DDoSVisualizationApp {
    constructor() {
        this.globe = null;
        this.attackData = null;
        this.attackVisualizer = null;
        this.uiControls = null;
        this.wsManager = null;
        this.tooltip = null;
        this.satellites = null;
        this.features = null;
        this.map2d = null;

        // Timing
        this.lastTime = Date.now();
        this.attackGenerationInterval = 2000; // Generate new attack every 2 seconds
        this.lastAttackGeneration = Date.now();

        // Settings
        this.maxActiveAttacks = 20;

        this.init();
    }

    async init() {
        console.log('[App] Initializing DDoS Visualization Platform...');

        // Show loading screen
        this.showLoading();

        try {
            // Initialize core components
            await this.initializeComponents();

            // Setup WebSocket (optional)
            this.setupWebSocket();

            // Start animation loop
            this.animate();

            // Hide loading screen
            setTimeout(() => {
                this.hideLoading();
                console.log('[App] Initialization complete!');
            }, 1500);

        } catch (error) {
            console.error('[App] Initialization failed:', error);
            console.error('[App] Error stack:', error.stack);

            const loadingScreen = document.getElementById('loading-screen');
            loadingScreen.innerHTML = `
                <div style="text-align: center; color: #ff5252;">
                    <h2>Initialization Error</h2>
                    <p>${error.message}</p>
                    <p style="font-size: 12px; margin-top: 20px;">Check browser console for details</p>
                    <button onclick="location.reload()" style="margin-top: 20px; padding: 10px 20px; cursor: pointer;">
                        Reload Page
                    </button>
                </div>
            `;
        }
    }

    async initializeComponents() {
        console.log('[App] Setting up components...');

        // Initialize data manager
        this.attackData = new AttackData();
        console.log('[App] Attack data manager initialized');

        // Initialize 3D globe
        const canvas = document.getElementById('globe-canvas');
        this.globe = new Globe(canvas);
        console.log('[App] Globe initialized');

        // Initialize attack visualizer
        this.attackVisualizer = new AttackVisualizer(this.globe, this.attackData);
        console.log('[App] Attack visualizer initialized');

        // Initialize satellite system
        this.satellites = new SatelliteSystem(this.globe);
        console.log('[App] Satellite system initialized');

        // Initialize 2D map view
        this.map2d = new Map2D(canvas, this.globe);
        console.log('[App] 2D map system initialized');

        // Link map2d to attack visualizer
        this.attackVisualizer.map2d = this.map2d;

        // Initialize UI controls
        this.uiControls = new UIControls(
            this.globe,
            this.attackVisualizer,
            this.attackData,
            this.satellites
        );
        console.log('[App] UI controls initialized');

        // Initialize tooltip
        this.tooltip = new TooltipHandler();
        console.log('[App] Tooltip handler initialized');

        // Initialize feature manager (quick wins)
        this.features = new FeatureManager(this);
        console.log('[App] Feature manager initialized');

        // Setup hover effects
        this.setupHoverEffects();
    }

    setupWebSocket() {
        this.wsManager = new WebSocketManager();

        // Check if WebSocket URL is provided in URL params
        const urlParams = new URLSearchParams(window.location.search);
        const wsUrl = urlParams.get('ws');

        if (wsUrl) {
            console.log('[App] WebSocket URL provided, connecting...');

            // Connect with message handler
            this.wsManager.connect(wsUrl, (attack) => {
                // Generate unique ID if not provided
                if (!attack.id) {
                    attack.id = this.attackData.attackIdCounter++;
                }

                // Add color based on type
                const colors = {
                    volumetric: 0xff5252,
                    protocol: 0xffc107,
                    application: 0x4caf50
                };
                attack.color = colors[attack.type] || 0xff5252;

                // Set start time
                attack.startTime = Date.now();

                // Add to data manager
                this.attackData.addAttack(attack);

                // Visualize
                this.attackVisualizer.addAttack(attack);

                console.log(`[App] Received attack from WebSocket: ${attack.type} - ${attack.source.city} → ${attack.target.city}`);
            });

            // Disable automatic attack generation when using WebSocket
            this.useWebSocketData = true;

        } else {
            console.log('[App] No WebSocket URL provided, using simulated data');
            console.log('[App] To connect: add ?ws=ws://your-server:port to the URL');
            this.useWebSocketData = false;
        }
    }

    setupHoverEffects() {
        const canvas = document.getElementById('globe-canvas');

        canvas.addEventListener('mousemove', (event) => {
            const raycaster = this.globe.getRaycaster();
            const mouse = this.globe.getMouse();
            const camera = this.globe.getCamera();

            mouse.x = (event.clientX / window.innerWidth) * 2 - 1;
            mouse.y = -(event.clientY / window.innerHeight) * 2 + 1;

            raycaster.setFromCamera(mouse, camera);

            const node = this.attackVisualizer.getNodeAtPosition(raycaster, camera);

            if (node && node.userData.attack) {
                canvas.style.cursor = 'pointer';

                const attack = node.userData.attack;
                const tooltipContent = `
                    <strong>${attack.type.toUpperCase()}</strong><br>
                    ${attack.source.city} → ${attack.target.city}<br>
                    ${attack.bandwidth} Mbps
                `;

                this.tooltip.show(tooltipContent, event.clientX, event.clientY);
            } else {
                canvas.style.cursor = 'grab';
                this.tooltip.hide();
            }
        });
    }

    animate() {
        requestAnimationFrame(() => this.animate());

        const currentTime = Date.now();
        const deltaTime = (currentTime - this.lastTime) / 1000;
        this.lastTime = currentTime;

        // Don't update if paused
        if (this.uiControls.isPausedState()) {
            this.globe.render();
            return;
        }

        // Update globe
        this.globe.update();

        // Update attack data (remove expired attacks)
        this.attackData.updateAttacks();

        // Generate new attacks periodically
        if (currentTime - this.lastAttackGeneration > this.attackGenerationInterval) {
            this.generateNewAttack();
            this.lastAttackGeneration = currentTime;
        }

        // Update attack visualizations
        this.attackVisualizer.update(deltaTime);

        // Update satellites
        if (this.satellites) {
            this.satellites.update(deltaTime);
        }

        // Update highlight markers
        if (this.uiControls) {
            this.uiControls.updateHighlightMarkers(deltaTime);
        }

        // Update FPS counter
        if (this.features) {
            this.features.updateFPS();
        }

        // Check for expired attacks and remove their visualizations
        this.cleanupExpiredAttacks();

        // Render scene
        this.globe.render();
    }

    generateNewAttack() {
        // Don't generate simulated attacks if using WebSocket data
        if (this.useWebSocketData) {
            return;
        }

        // Don't generate if we have too many active attacks
        if (this.attackData.activeAttacks.size >= this.maxActiveAttacks) {
            return;
        }

        // Generate random number of attacks (1-3)
        const numAttacks = Math.floor(Math.random() * 3) + 1;

        for (let i = 0; i < numAttacks; i++) {
            if (this.attackData.activeAttacks.size >= this.maxActiveAttacks) {
                break;
            }

            const attack = this.attackData.generateAttack();
            this.attackData.addAttack(attack);
            this.attackVisualizer.addAttack(attack);

            // Play sound effect
            if (this.features) {
                this.features.playAttackSound(attack.type, attack.bandwidth);
            }

            console.log(`[App] Generated attack ${attack.id}: ${attack.type} - ` +
                       `${attack.source.city} → ${attack.target.city} (${attack.bandwidth} Mbps)`);
        }
    }

    cleanupExpiredAttacks() {
        const activeIds = new Set(this.attackData.activeAttacks.keys());
        const visualizedIds = new Set(this.attackVisualizer.attackArcs.keys());

        // Remove visualizations for attacks that are no longer active
        visualizedIds.forEach(id => {
            if (!activeIds.has(id)) {
                this.attackVisualizer.removeAttack(id);
                console.log(`[App] Removed expired attack ${id}`);
            }
        });
    }

    showLoading() {
        const loadingScreen = document.getElementById('loading-screen');
        loadingScreen.classList.remove('hidden');
    }

    hideLoading() {
        const loadingScreen = document.getElementById('loading-screen');
        loadingScreen.classList.add('hidden');
    }
}

// Start application when DOM is ready
document.addEventListener('DOMContentLoaded', () => {
    console.log('[App] DOM loaded, starting application...');
    window.app = new DDoSVisualizationApp();
});

// Handle visibility change (pause when tab is hidden)
document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
        console.log('[App] Tab hidden, reducing activity...');
    } else {
        console.log('[App] Tab visible, resuming normal activity...');
    }
});

// Handle page unload
window.addEventListener('beforeunload', () => {
    console.log('[App] Application shutting down...');
    if (window.app && window.app.wsManager) {
        window.app.wsManager.disconnect();
    }
});

// Debug helpers (accessible from console)
window.debugApp = {
    generateAttack: () => {
        if (window.app) {
            window.app.generateNewAttack();
            return 'Attack generated';
        }
        return 'App not initialized';
    },

    clearAttacks: () => {
        if (window.app) {
            window.app.attackVisualizer.clearAll();
            return 'All attacks cleared';
        }
        return 'App not initialized';
    },

    getStats: () => {
        if (window.app) {
            return window.app.attackData.getStats();
        }
        return 'App not initialized';
    },

    generateMassive: (count = 10) => {
        if (window.app) {
            for (let i = 0; i < count; i++) {
                window.app.generateNewAttack();
            }
            return `Generated ${count} attacks`;
        }
        return 'App not initialized';
    },

    setMaxAttacks: (max) => {
        if (window.app) {
            window.app.maxActiveAttacks = max;
            return `Max attacks set to ${max}`;
        }
        return 'App not initialized';
    }
};

console.log('[App] Debug helpers available: window.debugApp');
console.log('  - debugApp.generateAttack(): Generate a new attack');
console.log('  - debugApp.clearAttacks(): Clear all attacks');
console.log('  - debugApp.getStats(): Get current statistics');
console.log('  - debugApp.generateMassive(n): Generate n attacks at once');
console.log('  - debugApp.setMaxAttacks(n): Set maximum active attacks');
