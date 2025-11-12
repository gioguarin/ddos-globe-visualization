// Quick Win Features: Theme, Fullscreen, Screenshot, Sound, FPS, Keyboard Shortcuts, URL State, Copy

class FeatureManager {
    constructor(app) {
        this.app = app;
        this.soundEnabled = true;
        this.theme = 'dark';
        this.fpsHistory = [];
        this.lastFrameTime = Date.now();

        // Sound effects (using Web Audio API for procedural sounds)
        this.audioContext = null;

        this.init();
    }

    init() {
        console.log('[Features] Initializing quick win features...');

        // Initialize Audio Context (lazy load on first interaction)
        document.addEventListener('click', () => {
            if (!this.audioContext) {
                this.audioContext = new (window.AudioContext || window.webkitAudioContext)();
                console.log('[Features] Audio context initialized');
            }
        }, { once: true });

        this.setupViewToggle();
        this.setupThemeToggle();
        this.setupFullscreen();
        this.setupScreenshot();
        this.setupSoundToggle();
        this.setupFPSCounter();
        this.setupKeyboardShortcuts();
        this.setupCopyButton();
        this.loadStateFromURL();

        console.log('[Features] All quick win features initialized');
    }

    // ==================== VIEW TOGGLE (2D/3D) ====================
    setupViewToggle() {
        const viewBtn = document.getElementById('view-toggle');

        viewBtn.addEventListener('click', () => {
            this.toggle2D3D();
        });
    }

    toggle2D3D() {
        if (this.app.map2d) {
            this.app.map2d.toggle();

            const btn = document.getElementById('view-toggle');
            if (this.app.map2d.isEnabled()) {
                btn.textContent = '🌍'; // Globe icon when in 2D mode
                btn.classList.add('active');
                this.showNotification('🗺️ 2D Map View');
            } else {
                btn.textContent = '🗺️'; // Map icon when in 3D mode
                btn.classList.remove('active');
                this.showNotification('🌍 3D Globe View');
            }
        }
    }

    // ==================== THEME TOGGLE ====================
    setupThemeToggle() {
        const themeBtn = document.getElementById('theme-toggle');

        // Load saved theme from localStorage
        const savedTheme = localStorage.getItem('ddos-viz-theme') || 'dark';
        this.setTheme(savedTheme);

        themeBtn.addEventListener('click', () => {
            this.theme = this.theme === 'dark' ? 'light' : 'dark';
            this.setTheme(this.theme);
            this.saveStateToURL();
        });
    }

    setTheme(theme) {
        this.theme = theme;

        if (theme === 'light') {
            document.body.classList.add('light-theme');
            document.getElementById('theme-toggle').textContent = '☀️';

            // Update scene background for light theme
            if (this.app.globe) {
                this.app.globe.getScene().background = new THREE.Color(0xe0f0ff);
            }
        } else {
            document.body.classList.remove('light-theme');
            document.getElementById('theme-toggle').textContent = '🌓';

            // Restore dark background
            if (this.app.globe) {
                this.app.globe.getScene().background = new THREE.Color(0x0a0e27);
            }
        }

        localStorage.setItem('ddos-viz-theme', theme);
        console.log(`[Features] Theme set to ${theme}`);
    }

    // ==================== FULLSCREEN ====================
    setupFullscreen() {
        const fullscreenBtn = document.getElementById('fullscreen-btn');

        fullscreenBtn.addEventListener('click', () => {
            this.toggleFullscreen();
        });

        // Update button when fullscreen state changes
        document.addEventListener('fullscreenchange', () => {
            this.updateFullscreenButton();
        });
    }

    toggleFullscreen() {
        if (!document.fullscreenElement) {
            document.documentElement.requestFullscreen().catch(err => {
                console.error('[Features] Fullscreen failed:', err);
            });
        } else {
            document.exitFullscreen();
        }
    }

    updateFullscreenButton() {
        const btn = document.getElementById('fullscreen-btn');
        if (document.fullscreenElement) {
            btn.textContent = '⛶';
            btn.classList.add('active');
        } else {
            btn.textContent = '⛶';
            btn.classList.remove('active');
        }
    }

    // ==================== SCREENSHOT ====================
    setupScreenshot() {
        const screenshotBtn = document.getElementById('screenshot-btn');

        screenshotBtn.addEventListener('click', () => {
            this.takeScreenshot();
        });
    }

    takeScreenshot() {
        console.log('[Features] Taking screenshot...');

        const canvas = document.getElementById('globe-canvas');

        // Render one more frame to ensure it's up to date
        if (this.app.globe) {
            this.app.globe.render();
        }

        try {
            // Convert canvas to data URL
            const dataURL = canvas.toDataURL('image/png');

            // Create download link
            const link = document.createElement('a');
            const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
            link.download = `ddos-visualization-${timestamp}.png`;
            link.href = dataURL;
            link.click();

            console.log('[Features] Screenshot saved');

            // Visual feedback
            this.showNotification('📷 Screenshot saved!');
        } catch (error) {
            console.error('[Features] Screenshot failed:', error);
            this.showNotification('❌ Screenshot failed', 'error');
        }
    }

    // ==================== SOUND TOGGLE ====================
    setupSoundToggle() {
        const soundBtn = document.getElementById('sound-toggle');

        // Load saved preference
        const savedSound = localStorage.getItem('ddos-viz-sound');
        this.soundEnabled = savedSound !== 'false';
        this.updateSoundButton();

        soundBtn.addEventListener('click', () => {
            this.soundEnabled = !this.soundEnabled;
            this.updateSoundButton();
            localStorage.setItem('ddos-viz-sound', this.soundEnabled);

            // Play test sound
            if (this.soundEnabled) {
                this.playAttackSound('volumetric', 500);
            }
        });
    }

    updateSoundButton() {
        const btn = document.getElementById('sound-toggle');
        btn.textContent = this.soundEnabled ? '🔊' : '🔇';
        btn.classList.toggle('active', this.soundEnabled);
    }

    playAttackSound(type, bandwidth) {
        if (!this.soundEnabled || !this.audioContext) {
            return;
        }

        try {
            const now = this.audioContext.currentTime;
            const oscillator = this.audioContext.createOscillator();
            const gainNode = this.audioContext.createGain();

            oscillator.connect(gainNode);
            gainNode.connect(this.audioContext.destination);

            // Different sounds for different attack types
            switch (type) {
                case 'volumetric':
                    oscillator.type = 'sine';
                    oscillator.frequency.setValueAtTime(400, now);
                    oscillator.frequency.exponentialRampToValueAtTime(200, now + 0.2);
                    break;
                case 'protocol':
                    oscillator.type = 'square';
                    oscillator.frequency.setValueAtTime(300, now);
                    oscillator.frequency.exponentialRampToValueAtTime(150, now + 0.15);
                    break;
                case 'application':
                    oscillator.type = 'triangle';
                    oscillator.frequency.setValueAtTime(500, now);
                    oscillator.frequency.exponentialRampToValueAtTime(250, now + 0.1);
                    break;
            }

            // Volume based on bandwidth
            const volume = Math.min(0.1, bandwidth / 10000);
            gainNode.gain.setValueAtTime(volume, now);
            gainNode.gain.exponentialRampToValueAtTime(0.01, now + 0.3);

            oscillator.start(now);
            oscillator.stop(now + 0.3);
        } catch (error) {
            console.warn('[Features] Sound playback failed:', error);
        }
    }

    // ==================== FPS COUNTER ====================
    setupFPSCounter() {
        this.fpsElement = document.getElementById('fps-counter');
        this.lastFPSUpdate = Date.now();
        this.frameCount = 0;
    }

    updateFPS() {
        this.frameCount++;
        const now = Date.now();
        const elapsed = now - this.lastFPSUpdate;

        // Update FPS display every second
        if (elapsed >= 1000) {
            const fps = Math.round((this.frameCount * 1000) / elapsed);
            this.fpsElement.textContent = `FPS: ${fps}`;

            // Color code based on performance
            if (fps >= 55) {
                this.fpsElement.style.color = '#4caf50'; // Green
            } else if (fps >= 30) {
                this.fpsElement.style.color = '#ffc107'; // Yellow
            } else {
                this.fpsElement.style.color = '#ff5252'; // Red
            }

            this.frameCount = 0;
            this.lastFPSUpdate = now;
        }
    }

    // ==================== KEYBOARD SHORTCUTS ====================
    setupKeyboardShortcuts() {
        document.addEventListener('keydown', (event) => {
            // Don't trigger if user is typing in an input
            if (event.target.tagName === 'INPUT' || event.target.tagName === 'TEXTAREA') {
                return;
            }

            switch (event.key.toLowerCase()) {
                case ' ':
                case 'spacebar':
                    event.preventDefault();
                    // Toggle pause
                    document.getElementById('pause-btn').click();
                    this.showNotification(this.app.uiControls.isPausedState() ? '⏸️ Paused' : '▶️ Playing');
                    break;

                case 'r':
                    event.preventDefault();
                    // Reset view
                    document.getElementById('reset-btn').click();
                    this.showNotification('🔄 View Reset');
                    break;

                case 's':
                    event.preventDefault();
                    // Take screenshot
                    this.takeScreenshot();
                    break;

                case 'f':
                    event.preventDefault();
                    // Toggle fullscreen
                    this.toggleFullscreen();
                    break;

                case 't':
                    event.preventDefault();
                    // Toggle theme
                    document.getElementById('theme-toggle').click();
                    break;

                case 'm':
                    event.preventDefault();
                    // Toggle sound
                    document.getElementById('sound-toggle').click();
                    break;

                case 'v':
                    event.preventDefault();
                    // Toggle 2D/3D view
                    this.toggle2D3D();
                    break;

                case 'h':
                    event.preventDefault();
                    // Show help
                    this.showKeyboardHelp();
                    break;

                case 'escape':
                    // Close details panel
                    if (!document.getElementById('details-panel').classList.contains('hidden')) {
                        document.getElementById('close-details').click();
                    }
                    break;
            }
        });

        console.log('[Features] Keyboard shortcuts enabled (Press H for help)');
    }

    showKeyboardHelp() {
        const helpText = `
<strong>Keyboard Shortcuts:</strong><br><br>
<strong>V</strong> - Toggle 2D/3D View<br>
<strong>SPACE</strong> - Pause/Resume<br>
<strong>R</strong> - Reset View<br>
<strong>S</strong> - Take Screenshot<br>
<strong>F</strong> - Toggle Fullscreen<br>
<strong>T</strong> - Toggle Theme<br>
<strong>M</strong> - Toggle Sound<br>
<strong>H</strong> - Show This Help<br>
<strong>ESC</strong> - Close Panels
        `.trim();

        this.showNotification(helpText, 'info', 5000);
    }

    // ==================== URL STATE SAVING ====================
    saveStateToURL() {
        const params = new URLSearchParams();

        // Save theme
        params.set('theme', this.theme);

        // Save filters if available
        if (this.app.uiControls) {
            const volumetric = document.getElementById('filter-volumetric').checked;
            const protocol = document.getElementById('filter-protocol').checked;
            const application = document.getElementById('filter-application').checked;

            params.set('volumetric', volumetric);
            params.set('protocol', protocol);
            params.set('application', application);
        }

        // Update URL without reload
        const newURL = `${window.location.pathname}?${params.toString()}`;
        window.history.replaceState({}, '', newURL);
    }

    loadStateFromURL() {
        const params = new URLSearchParams(window.location.search);

        // Load theme
        const theme = params.get('theme');
        if (theme === 'light' || theme === 'dark') {
            this.setTheme(theme);
        }

        // Load filters (wait for UI to be ready)
        setTimeout(() => {
            if (params.has('volumetric')) {
                document.getElementById('filter-volumetric').checked = params.get('volumetric') === 'true';
            }
            if (params.has('protocol')) {
                document.getElementById('filter-protocol').checked = params.get('protocol') === 'true';
            }
            if (params.has('application')) {
                document.getElementById('filter-application').checked = params.get('application') === 'true';
            }

            // Trigger filter updates
            if (this.app.attackVisualizer) {
                this.app.attackVisualizer.updateFilters({
                    volumetric: document.getElementById('filter-volumetric').checked,
                    protocol: document.getElementById('filter-protocol').checked,
                    application: document.getElementById('filter-application').checked
                });
            }
        }, 500);

        console.log('[Features] State loaded from URL');
    }

    // ==================== COPY ATTACK DETAILS ====================
    setupCopyButton() {
        const copyBtn = document.getElementById('copy-details');

        copyBtn.addEventListener('click', () => {
            this.copyAttackDetails();
        });
    }

    copyAttackDetails() {
        const detailsContent = document.getElementById('attack-details-content');

        // Extract text content from the details panel
        const detailItems = detailsContent.querySelectorAll('.detail-item');
        let text = 'Attack Details:\n\n';

        detailItems.forEach(item => {
            const label = item.querySelector('.detail-label')?.textContent || '';
            const value = item.querySelector('.detail-value')?.textContent || '';
            text += `${label}: ${value}\n`;
        });

        // Copy to clipboard
        navigator.clipboard.writeText(text).then(() => {
            console.log('[Features] Attack details copied to clipboard');
            this.showNotification('📋 Copied to clipboard!');

            // Visual feedback on button
            const btn = document.getElementById('copy-details');
            const originalText = btn.textContent;
            btn.textContent = '✓ Copied!';
            setTimeout(() => {
                btn.textContent = originalText;
            }, 2000);
        }).catch(err => {
            console.error('[Features] Copy failed:', err);
            this.showNotification('❌ Copy failed', 'error');
        });
    }

    // ==================== NOTIFICATION SYSTEM ====================
    showNotification(message, type = 'info', duration = 2000) {
        // Remove existing notification
        const existing = document.getElementById('feature-notification');
        if (existing) {
            existing.remove();
        }

        // Create notification
        const notification = document.createElement('div');
        notification.id = 'feature-notification';
        notification.innerHTML = message;

        // Style based on type
        const colors = {
            info: '#00d9ff',
            success: '#4caf50',
            error: '#ff5252',
            warning: '#ffc107'
        };

        notification.style.cssText = `
            position: fixed;
            top: 80px;
            left: 50%;
            transform: translateX(-50%);
            background: rgba(0, 0, 0, 0.9);
            color: ${colors[type] || colors.info};
            padding: 15px 25px;
            border-radius: 8px;
            border: 2px solid ${colors[type] || colors.info};
            z-index: 10000;
            font-size: 14px;
            font-weight: 600;
            box-shadow: 0 4px 20px rgba(0, 0, 0, 0.5);
            animation: slideDown 0.3s ease-out;
            pointer-events: none;
            text-align: center;
            max-width: 400px;
        `;

        document.body.appendChild(notification);

        // Auto remove
        setTimeout(() => {
            notification.style.animation = 'slideUp 0.3s ease-in';
            setTimeout(() => notification.remove(), 300);
        }, duration);
    }
}

// Add CSS animations for notifications
const style = document.createElement('style');
style.textContent = `
    @keyframes slideDown {
        from {
            opacity: 0;
            transform: translateX(-50%) translateY(-20px);
        }
        to {
            opacity: 1;
            transform: translateX(-50%) translateY(0);
        }
    }

    @keyframes slideUp {
        from {
            opacity: 1;
            transform: translateX(-50%) translateY(0);
        }
        to {
            opacity: 0;
            transform: translateX(-50%) translateY(-20px);
        }
    }
`;
document.head.appendChild(style);
