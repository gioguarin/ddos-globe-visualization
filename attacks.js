// Attack Visualization System

class AttackVisualizer {
    constructor(globe, attackData) {
        this.globe = globe;
        this.attackData = attackData;
        this.scene = globe.getScene();
        this.globeMesh = globe.getGlobe();
        this.globeRadius = globe.getGlobeRadius();
        this.map2d = null; // Will be set by main app

        // Visual elements
        this.attackArcs = new Map();
        this.attackNodes = new Map();
        this.particles = new Map();

        // Animation settings
        this.animationSpeed = 1.0;

        // Filters
        this.filters = {
            volumetric: true,
            protocol: true,
            application: true,
            minBandwidth: 0
        };

        // Heatmap
        this.heatmapEnabled = false;
        this.heatmapData = new Map();

        // Labels
        this.labelsEnabled = true;
        this.labels = [];
    }

    // Create attack node (pulsing sphere)
    createAttackNode(position, color, intensity) {
        const geometry = new THREE.SphereGeometry(2, 16, 16);
        const material = new THREE.MeshBasicMaterial({
            color: color,
            transparent: true,
            opacity: 0.8
        });

        const node = new THREE.Mesh(geometry, material);
        node.position.set(position.x, position.y, position.z);

        // Outer glow
        const glowGeometry = new THREE.SphereGeometry(3, 16, 16);
        const glowMaterial = new THREE.MeshBasicMaterial({
            color: color,
            transparent: true,
            opacity: 0.3,
            side: THREE.BackSide
        });

        const glow = new THREE.Mesh(glowGeometry, glowMaterial);
        node.add(glow);

        // Store animation data
        node.userData = {
            baseScale: 1 + (intensity / 5000),
            pulseSpeed: 0.05,
            time: 0
        };

        return node;
    }

    // Create attack arc (curved line between source and target)
    createAttackArc(sourcePos, targetPos, color, attackType, bandwidth) {
        // Calculate arc height based on distance
        const distance = sourcePos.distanceTo(targetPos);

        // Increase arc height significantly, especially for long distances
        // Use a more aggressive formula to ensure arcs clear the globe
        const baseHeight = distance * 0.5; // Increased from 0.3
        const extraHeight = Math.min(distance * 0.2, this.globeRadius * 0.3); // Additional height for very long arcs
        const arcHeight = baseHeight + extraHeight;

        // Create curve with elevated midpoint
        const midPoint = new THREE.Vector3()
            .addVectors(sourcePos, targetPos)
            .multiplyScalar(0.5)
            .normalize()
            .multiplyScalar(this.globeRadius + arcHeight);

        const curve = new THREE.QuadraticBezierCurve3(
            sourcePos,
            midPoint,
            targetPos
        );

        // Create line geometry with more points for Layer 7 attacks
        const pointCount = attackType === 'application' ? 80 : 50;
        const points = curve.getPoints(pointCount);

        // Calculate arc thickness based on bandwidth (1-10 scale)
        const thickness = Math.min(Math.max(bandwidth / 500, 1), 10);

        // Create tube geometry instead of line for variable thickness
        const tubeGeometry = new THREE.TubeGeometry(
            curve,
            pointCount,
            thickness * 0.3, // radius based on attack size
            8, // radial segments
            false // closed
        );

        // Calculate opacity based on bandwidth (larger attacks more opaque)
        const opacity = Math.min(0.4 + (bandwidth / 5000) * 0.4, 0.8);

        // Use different material for Layer 7 attacks
        const material = attackType === 'application'
            ? new THREE.MeshBasicMaterial({
                color: color,
                transparent: true,
                opacity: opacity * 0.9,
                side: THREE.DoubleSide
            })
            : new THREE.MeshBasicMaterial({
                color: color,
                transparent: true,
                opacity: opacity,
                side: THREE.DoubleSide
            });

        const arc = new THREE.Mesh(tubeGeometry, material);

        arc.userData.curve = curve;
        arc.userData.attackType = attackType;
        arc.userData.bandwidth = bandwidth;
        arc.userData.thickness = thickness;

        // Add pulsing effect for large attacks
        if (bandwidth > 1000) {
            arc.userData.pulseSpeed = 0.03;
            arc.userData.baseOpacity = opacity;
        }

        return arc;
    }

    // Create particle system for attack trajectory
    createParticleSystem(curve, color, speed, attackType) {
        // Layer 7 attacks have more, smaller particles to represent individual requests
        const particleCount = attackType === 'application' ? 50 : 30;
        const geometry = new THREE.BufferGeometry();
        const positions = new Float32Array(particleCount * 3);
        const colors = new Float32Array(particleCount * 3);
        const sizes = new Float32Array(particleCount);

        const colorObj = new THREE.Color(color);

        for (let i = 0; i < particleCount; i++) {
            const t = i / particleCount;
            const point = curve.getPoint(t);

            positions[i * 3] = point.x;
            positions[i * 3 + 1] = point.y;
            positions[i * 3 + 2] = point.z;

            colors[i * 3] = colorObj.r;
            colors[i * 3 + 1] = colorObj.g;
            colors[i * 3 + 2] = colorObj.b;

            // Smaller particles for Layer 7 attacks
            sizes[i] = attackType === 'application'
                ? Math.random() * 2 + 1
                : Math.random() * 3 + 2;
        }

        geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
        geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
        geometry.setAttribute('size', new THREE.BufferAttribute(sizes, 1));

        const material = new THREE.PointsMaterial({
            size: attackType === 'application' ? 2 : 3,
            vertexColors: true,
            transparent: true,
            opacity: attackType === 'application' ? 0.9 : 0.8,
            blending: THREE.AdditiveBlending,
            depthWrite: false
        });

        const particles = new THREE.Points(geometry, material);

        particles.userData = {
            curve: curve,
            progress: 0,
            speed: attackType === 'application' ? speed * 1.5 : speed, // Faster for Layer 7
            particleCount: particleCount,
            attackType: attackType
        };

        return particles;
    }

    // Add attack visualization
    addAttack(attack) {
        // Check filters
        if (!this.shouldDisplayAttack(attack)) {
            return;
        }

        const sourcePos = AttackData.latLonToVector3(
            attack.source.lat,
            attack.source.lon,
            this.globeRadius + 1
        );

        const targetPos = AttackData.latLonToVector3(
            attack.target.lat,
            attack.target.lon,
            this.globeRadius + 1
        );

        // Create source and target nodes
        const sourceNode = this.createAttackNode(
            sourcePos,
            attack.color,
            attack.bandwidth
        );
        sourceNode.userData.attack = attack;
        sourceNode.userData.type = 'source';

        const targetNode = this.createAttackNode(
            targetPos,
            attack.color,
            attack.bandwidth * 1.5
        );
        targetNode.userData.attack = attack;
        targetNode.userData.type = 'target';

        // Create arc
        const arc = this.createAttackArc(
            new THREE.Vector3(sourcePos.x, sourcePos.y, sourcePos.z),
            new THREE.Vector3(targetPos.x, targetPos.y, targetPos.z),
            attack.color,
            attack.type,
            attack.bandwidth
        );

        // Create particle system
        const particles = this.createParticleSystem(
            arc.userData.curve,
            attack.color,
            0.02 * this.animationSpeed,
            attack.type
        );

        // Add to globe (so they rotate with it)
        this.globeMesh.add(sourceNode);
        this.globeMesh.add(targetNode);
        this.globeMesh.add(arc);
        this.globeMesh.add(particles);

        // Store references
        this.attackNodes.set(`${attack.id}-source`, sourceNode);
        this.attackNodes.set(`${attack.id}-target`, targetNode);
        this.attackArcs.set(attack.id, arc);
        this.particles.set(attack.id, particles);

        // Add to 2D map if enabled
        if (this.map2d && this.map2d.isEnabled()) {
            this.map2d.addAttackArc2D(attack);
        }

        // Update heatmap
        if (this.heatmapEnabled) {
            this.updateHeatmap(attack);
        }
    }

    // Remove attack visualization
    removeAttack(attackId) {
        // Remove nodes
        const sourceNode = this.attackNodes.get(`${attackId}-source`);
        const targetNode = this.attackNodes.get(`${attackId}-target`);

        if (sourceNode) {
            this.globeMesh.remove(sourceNode);
            this.attackNodes.delete(`${attackId}-source`);
        }

        if (targetNode) {
            this.globeMesh.remove(targetNode);
            this.attackNodes.delete(`${attackId}-target`);
        }

        // Remove arc
        const arc = this.attackArcs.get(attackId);
        if (arc) {
            this.globeMesh.remove(arc);
            this.attackArcs.delete(attackId);
        }

        // Remove particles
        const particles = this.particles.get(attackId);
        if (particles) {
            this.globeMesh.remove(particles);
            this.particles.delete(attackId);
        }

        // Remove from 2D map if exists
        if (this.map2d) {
            this.map2d.removeAttackArc2D(attackId);
        }
    }

    // Update animations
    update(deltaTime) {
        // Animate nodes (pulsing)
        this.attackNodes.forEach(node => {
            node.userData.time += deltaTime;
            const scale = node.userData.baseScale +
                Math.sin(node.userData.time * node.userData.pulseSpeed) * 0.3;
            node.scale.set(scale, scale, scale);

            // Rotate glow
            if (node.children[0]) {
                node.children[0].rotation.y += 0.01;
            }
        });

        // Animate particles along arcs
        this.particles.forEach((particleSystem, attackId) => {
            const userData = particleSystem.userData;
            userData.progress += userData.speed * this.animationSpeed;

            if (userData.progress > 1) {
                userData.progress = 0;
            }

            // Update particle positions along curve
            const positions = particleSystem.geometry.attributes.position.array;
            const particleCount = userData.particleCount;

            for (let i = 0; i < particleCount; i++) {
                const t = (userData.progress + i / particleCount) % 1;
                const point = userData.curve.getPoint(t);

                positions[i * 3] = point.x;
                positions[i * 3 + 1] = point.y;
                positions[i * 3 + 2] = point.z;
            }

            particleSystem.geometry.attributes.position.needsUpdate = true;
        });

        // Animate arcs: pulsing for large attacks and fade out based on age
        const time = Date.now() * 0.001;
        this.attackArcs.forEach((arc, attackId) => {
            const attack = this.attackData.activeAttacks.get(attackId);
            if (attack) {
                const age = Date.now() - attack.startTime;
                const fadeStart = attack.duration * 0.7;

                // Pulse large attacks
                if (arc.userData.pulseSpeed && arc.userData.baseOpacity) {
                    const pulse = Math.sin(time * arc.userData.pulseSpeed) * 0.15 + 1;
                    arc.material.opacity = arc.userData.baseOpacity * pulse;
                }

                // Fade out near end of duration
                if (age > fadeStart) {
                    const fadeProgress = (age - fadeStart) / (attack.duration - fadeStart);
                    const currentOpacity = arc.material.opacity;
                    arc.material.opacity = currentOpacity * (1 - fadeProgress * 0.7);
                }
            }
        });
    }

    // Check if attack should be displayed based on filters
    shouldDisplayAttack(attack) {
        if (!this.filters[attack.type]) {
            return false;
        }

        if (attack.bandwidth < this.filters.minBandwidth) {
            return false;
        }

        return true;
    }

    // Update filters
    updateFilters(filters) {
        this.filters = { ...this.filters, ...filters };

        // Remove attacks that no longer match filters
        const attacksToRemove = [];
        this.attackData.activeAttacks.forEach((attack, id) => {
            if (!this.shouldDisplayAttack(attack)) {
                attacksToRemove.push(id);
            }
        });

        attacksToRemove.forEach(id => this.removeAttack(id));
    }

    // Set animation speed
    setAnimationSpeed(speed) {
        this.animationSpeed = speed;
    }

    // Update heatmap
    updateHeatmap(attack) {
        const targetKey = `${attack.target.lat},${attack.target.lon}`;

        if (!this.heatmapData.has(targetKey)) {
            this.heatmapData.set(targetKey, {
                lat: attack.target.lat,
                lon: attack.target.lon,
                intensity: 0
            });
        }

        const data = this.heatmapData.get(targetKey);
        data.intensity += attack.bandwidth;
    }

    // Toggle heatmap
    toggleHeatmap(enabled) {
        this.heatmapEnabled = enabled;

        if (enabled) {
            this.renderHeatmap();
        } else {
            this.clearHeatmap();
        }
    }

    // Render heatmap overlay
    renderHeatmap() {
        this.clearHeatmap();

        this.heatmapData.forEach(data => {
            const position = AttackData.latLonToVector3(
                data.lat,
                data.lon,
                this.globeRadius + 2
            );

            const intensity = Math.min(data.intensity / 10000, 1);
            const size = 5 + intensity * 20;

            const geometry = new THREE.CircleGeometry(size, 32);
            const material = new THREE.MeshBasicMaterial({
                color: new THREE.Color().setHSL(0, 1, 0.5 - intensity * 0.3),
                transparent: true,
                opacity: 0.4 + intensity * 0.4,
                side: THREE.DoubleSide
            });

            const circle = new THREE.Mesh(geometry, material);
            circle.position.set(position.x, position.y, position.z);
            circle.lookAt(0, 0, 0);
            circle.userData.isHeatmap = true;

            this.globeMesh.add(circle);
        });
    }

    // Clear heatmap
    clearHeatmap() {
        const toRemove = [];
        this.globeMesh.children.forEach(child => {
            if (child.userData.isHeatmap) {
                toRemove.push(child);
            }
        });

        toRemove.forEach(obj => this.globeMesh.remove(obj));
    }

    // Toggle labels
    toggleLabels(enabled) {
        this.labelsEnabled = enabled;
        // Label implementation would require CSS2DRenderer
        // Simplified for this implementation
    }

    // Clear all visualizations
    clearAll() {
        this.attackNodes.forEach((node, key) => {
            this.globeMesh.remove(node);
        });
        this.attackArcs.forEach((arc, key) => {
            this.globeMesh.remove(arc);
        });
        this.particles.forEach((particles, key) => {
            this.globeMesh.remove(particles);
        });

        this.attackNodes.clear();
        this.attackArcs.clear();
        this.particles.clear();
        this.clearHeatmap();
    }

    // Get node at mouse position (for click detection)
    getNodeAtPosition(raycaster, camera) {
        const intersects = raycaster.intersectObjects(
            Array.from(this.attackNodes.values()),
            true
        );

        if (intersects.length > 0) {
            return intersects[0].object;
        }

        return null;
    }
}
