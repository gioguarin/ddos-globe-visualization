// Satellite Orbital System
// Simulates Starlink-like satellite constellations orbiting Earth

class SatelliteSystem {
    constructor(globe) {
        this.globe = globe;
        this.scene = globe.getScene();
        this.globeRadius = globe.globeRadius;

        // Satellite collections
        this.satellites = [];
        this.satelliteGroup = new THREE.Group();
        this.orbitLines = [];

        // Orbital parameters (Starlink-like configuration)
        this.orbitalShells = [
            { altitude: 340, inclination: 53, numPlanes: 72, satsPerPlane: 22, color: 0x00ffff },  // Shell 1
            { altitude: 550, inclination: 53, numPlanes: 72, satsPerPlane: 22, color: 0x00aaff },  // Shell 2
            { altitude: 570, inclination: 70, numPlanes: 36, satsPerPlane: 20, color: 0x0088ff },  // Shell 3
        ];

        // Settings
        this.orbitSpeed = 1.0; // Speed multiplier for visualization
        this.showSatellites = false; // Disabled by default
        this.showOrbits = false;
        this.satelliteSize = 1.5;

        // Time tracking
        this.time = 0;

        this.init();
    }

    init() {
        console.log('[Satellites] Initializing satellite constellation...');

        // Add satellite group to scene (hidden by default)
        this.satelliteGroup.visible = this.showSatellites;
        this.scene.add(this.satelliteGroup);

        // Create satellites for each orbital shell
        this.createSatelliteConstellation();

        console.log(`[Satellites] Created ${this.satellites.length} satellites (hidden by default)`);
    }

    createSatelliteConstellation() {
        let totalSatellites = 0;

        this.orbitalShells.forEach((shell, shellIndex) => {
            // Calculate orbital radius (Earth radius + altitude)
            const orbitRadius = this.globeRadius + shell.altitude * 0.01 * this.globeRadius;

            // Create satellites distributed across orbital planes
            for (let plane = 0; plane < shell.numPlanes; plane++) {
                // Calculate longitude offset for this plane
                const longitudeOffset = (plane / shell.numPlanes) * 360;

                // Create orbital path for this plane
                if (this.showOrbits) {
                    this.createOrbitLine(orbitRadius, shell.inclination, longitudeOffset, shell.color);
                }

                // Create satellites in this plane
                for (let sat = 0; sat < shell.satsPerPlane; sat++) {
                    // Calculate phase angle around the orbit
                    const phaseAngle = (sat / shell.satsPerPlane) * Math.PI * 2;

                    const satellite = this.createSatellite(
                        orbitRadius,
                        shell.inclination,
                        longitudeOffset,
                        phaseAngle,
                        shell.color,
                        shellIndex
                    );

                    this.satellites.push(satellite);
                    this.satelliteGroup.add(satellite.mesh);
                    totalSatellites++;
                }
            }
        });
    }

    createSatellite(orbitRadius, inclination, longitudeOffset, phaseAngle, color, shellIndex) {
        // Create satellite mesh (small cube or sphere)
        const geometry = new THREE.BoxGeometry(
            this.satelliteSize,
            this.satelliteSize * 0.5,
            this.satelliteSize * 2
        );

        const material = new THREE.MeshBasicMaterial({
            color: color,
            transparent: true,
            opacity: 0.8
        });

        const mesh = new THREE.Mesh(geometry, material);

        // Calculate initial position
        const position = this.calculateOrbitalPosition(
            orbitRadius,
            inclination,
            longitudeOffset,
            phaseAngle
        );

        mesh.position.copy(position);

        // Store orbital parameters in satellite object
        const satellite = {
            mesh: mesh,
            orbitRadius: orbitRadius,
            inclination: inclination,
            longitudeOffset: longitudeOffset,
            phaseAngle: phaseAngle,
            color: color,
            shellIndex: shellIndex,
            // Orbital period calculation (simplified, based on altitude)
            // Lower satellites orbit faster
            orbitalPeriod: Math.sqrt(Math.pow(orbitRadius, 3)) * 0.0001
        };

        return satellite;
    }

    calculateOrbitalPosition(orbitRadius, inclination, longitudeOffset, phaseAngle) {
        // Convert angles to radians
        const inclinationRad = inclination * Math.PI / 180;
        const longitudeOffsetRad = longitudeOffset * Math.PI / 180;

        // Calculate position in orbital plane
        const x = orbitRadius * Math.cos(phaseAngle);
        const y = orbitRadius * Math.sin(phaseAngle);
        const z = 0;

        // Apply inclination rotation (around X axis)
        const y1 = y * Math.cos(inclinationRad) - z * Math.sin(inclinationRad);
        const z1 = y * Math.sin(inclinationRad) + z * Math.cos(inclinationRad);

        // Apply longitude rotation (around Y axis)
        const x2 = x * Math.cos(longitudeOffsetRad) - z1 * Math.sin(longitudeOffsetRad);
        const z2 = x * Math.sin(longitudeOffsetRad) + z1 * Math.cos(longitudeOffsetRad);

        return new THREE.Vector3(x2, y1, z2);
    }

    createOrbitLine(orbitRadius, inclination, longitudeOffset, color) {
        const points = [];
        const segments = 128;

        for (let i = 0; i <= segments; i++) {
            const phaseAngle = (i / segments) * Math.PI * 2;
            const position = this.calculateOrbitalPosition(
                orbitRadius,
                inclination,
                longitudeOffset,
                phaseAngle
            );
            points.push(position);
        }

        const geometry = new THREE.BufferGeometry().setFromPoints(points);
        const material = new THREE.LineBasicMaterial({
            color: color,
            transparent: true,
            opacity: 0.2
        });

        const orbitLine = new THREE.Line(geometry, material);
        this.orbitLines.push(orbitLine);
        this.scene.add(orbitLine);
    }

    update(deltaTime) {
        if (!this.showSatellites) {
            return;
        }

        // Update time
        this.time += deltaTime * this.orbitSpeed;

        // Update each satellite position
        this.satellites.forEach(satellite => {
            // Calculate new phase angle based on orbital period
            const angularVelocity = (2 * Math.PI) / satellite.orbitalPeriod;
            const currentPhase = satellite.phaseAngle + (this.time * angularVelocity);

            // Calculate new position
            const newPosition = this.calculateOrbitalPosition(
                satellite.orbitRadius,
                satellite.inclination,
                satellite.longitudeOffset,
                currentPhase
            );

            satellite.mesh.position.copy(newPosition);

            // Optional: make satellites face their direction of travel
            satellite.mesh.lookAt(this.scene.position);
        });
    }

    // Control methods
    toggleVisibility() {
        this.showSatellites = !this.showSatellites;
        this.satelliteGroup.visible = this.showSatellites;
        console.log(`[Satellites] Visibility: ${this.showSatellites}`);
    }

    toggleOrbits() {
        this.showOrbits = !this.showOrbits;

        if (this.showOrbits && this.orbitLines.length === 0) {
            // Create orbit lines if they don't exist
            this.orbitalShells.forEach(shell => {
                const orbitRadius = this.globeRadius + shell.altitude * 0.01 * this.globeRadius;
                for (let plane = 0; plane < shell.numPlanes; plane++) {
                    const longitudeOffset = (plane / shell.numPlanes) * 360;
                    this.createOrbitLine(orbitRadius, shell.inclination, longitudeOffset, shell.color);
                }
            });
        }

        // Toggle visibility of all orbit lines
        this.orbitLines.forEach(line => {
            line.visible = this.showOrbits;
        });

        console.log(`[Satellites] Orbit lines: ${this.showOrbits}`);
    }

    setOrbitSpeed(speed) {
        this.orbitSpeed = Math.max(0, Math.min(10, speed));
        console.log(`[Satellites] Orbit speed: ${this.orbitSpeed}x`);
    }

    setSatelliteSize(size) {
        this.satelliteSize = size;

        // Update all satellite meshes
        this.satellites.forEach(satellite => {
            satellite.mesh.scale.set(size, size, size);
        });

        console.log(`[Satellites] Satellite size: ${size}`);
    }

    setSatelliteOpacity(opacity) {
        this.satellites.forEach(satellite => {
            satellite.mesh.material.opacity = opacity;
        });
        console.log(`[Satellites] Opacity: ${opacity}`);
    }

    // Add a custom satellite at specific coordinates
    addCustomSatellite(altitude, inclination, longitude, color = 0x00ff00) {
        const orbitRadius = this.globeRadius + altitude * 0.01 * this.globeRadius;
        const satellite = this.createSatellite(
            orbitRadius,
            inclination,
            longitude,
            0, // Start at phase 0
            color,
            -1 // Custom shell
        );

        this.satellites.push(satellite);
        this.satelliteGroup.add(satellite.mesh);

        console.log(`[Satellites] Added custom satellite at ${altitude}km, ${inclination}° inclination`);
        return satellite;
    }

    // Clear all satellites
    clearAll() {
        this.satellites.forEach(satellite => {
            this.satelliteGroup.remove(satellite.mesh);
            satellite.mesh.geometry.dispose();
            satellite.mesh.material.dispose();
        });

        this.orbitLines.forEach(line => {
            this.scene.remove(line);
            line.geometry.dispose();
            line.material.dispose();
        });

        this.satellites = [];
        this.orbitLines = [];

        console.log('[Satellites] Cleared all satellites');
    }

    // Get statistics
    getStats() {
        return {
            totalSatellites: this.satellites.length,
            orbitalShells: this.orbitalShells.length,
            orbitSpeed: this.orbitSpeed,
            visible: this.showSatellites,
            orbitLinesVisible: this.showOrbits
        };
    }
}

// Debug helper
window.debugSatellites = {
    toggleVisibility: () => {
        if (window.app && window.app.satellites) {
            window.app.satellites.toggleVisibility();
            return 'Satellite visibility toggled';
        }
        return 'Satellites not initialized';
    },

    toggleOrbits: () => {
        if (window.app && window.app.satellites) {
            window.app.satellites.toggleOrbits();
            return 'Orbit lines toggled';
        }
        return 'Satellites not initialized';
    },

    setSpeed: (speed) => {
        if (window.app && window.app.satellites) {
            window.app.satellites.setOrbitSpeed(speed);
            return `Orbit speed set to ${speed}x`;
        }
        return 'Satellites not initialized';
    },

    getStats: () => {
        if (window.app && window.app.satellites) {
            return window.app.satellites.getStats();
        }
        return 'Satellites not initialized';
    },

    addSatellite: (altitude, inclination, longitude) => {
        if (window.app && window.app.satellites) {
            window.app.satellites.addCustomSatellite(altitude, inclination, longitude);
            return 'Custom satellite added';
        }
        return 'Satellites not initialized';
    }
};

console.log('[Satellites] Debug helpers available: window.debugSatellites');
console.log('  - debugSatellites.toggleVisibility(): Toggle satellite visibility');
console.log('  - debugSatellites.toggleOrbits(): Toggle orbit line visibility');
console.log('  - debugSatellites.setSpeed(n): Set orbit speed multiplier');
console.log('  - debugSatellites.getStats(): Get satellite statistics');
console.log('  - debugSatellites.addSatellite(alt, inc, lon): Add custom satellite');
