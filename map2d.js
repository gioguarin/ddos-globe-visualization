// 2D Map Visualization
// Alternative flat map view using Mercator projection

class Map2D {
    constructor(canvas, globe) {
        this.canvas = canvas;
        this.globe = globe;
        this.scene = globe.getScene();
        this.camera = null;
        this.enabled = false;

        // 2D camera and controls
        this.mapCamera = null;
        this.originalCamera = null;

        // Map dimensions
        this.mapWidth = 2048;
        this.mapHeight = 1024;

        // Zoom and pan
        this.zoom = 1.0;
        this.panX = 0;
        this.panY = 0;
        this.isDragging = false;
        this.lastMouseX = 0;
        this.lastMouseY = 0;

        // Map objects
        this.mapGroup = new THREE.Group();
        this.cityMarkers2D = [];
        this.attackArcs2D = [];

        this.init();
    }

    init() {
        console.log('[Map2D] Initializing 2D map view...');

        // Create orthographic camera for 2D view
        const aspect = window.innerWidth / window.innerHeight;
        const viewSize = 600;
        this.mapCamera = new THREE.OrthographicCamera(
            -viewSize * aspect, // left
            viewSize * aspect,  // right
            viewSize,           // top
            -viewSize,          // bottom
            0.1,                // near
            2000                // far
        );
        this.mapCamera.position.set(0, 0, 1000);
        this.mapCamera.lookAt(0, 0, 0);

        this.createMap();
        this.setupEventListeners();

        // Add to scene but hide initially
        this.scene.add(this.mapGroup);
        this.mapGroup.visible = false;

        console.log('[Map2D] 2D map initialized');
    }

    createMap() {
        // Create background rectangle
        const bgGeometry = new THREE.PlaneGeometry(this.mapWidth, this.mapHeight);
        const bgMaterial = new THREE.MeshBasicMaterial({
            color: 0x0a1929,
            side: THREE.DoubleSide
        });
        const background = new THREE.Mesh(bgGeometry, bgMaterial);
        background.position.z = -1;
        this.mapGroup.add(background);

        // Draw continents using simplified coordinates
        this.drawContinents();

        // Add grid lines
        this.addGridLines();

        // Add city markers in 2D
        this.addCityMarkers2D();
    }

    drawContinents() {
        // Simplified continent outlines (major landmasses)
        const continentGroup = new THREE.Group();

        // Draw continents as filled shapes
        this.drawContinent(continentGroup, this.getNorthAmericaCoords(), 0x1a3a4a);
        this.drawContinent(continentGroup, this.getSouthAmericaCoords(), 0x1a3a4a);
        this.drawContinent(continentGroup, this.getEuropeCoords(), 0x1a3a4a);
        this.drawContinent(continentGroup, this.getAfricaCoords(), 0x1a3a4a);
        this.drawContinent(continentGroup, this.getAsiaCoords(), 0x1a3a4a);
        this.drawContinent(continentGroup, this.getAustraliaCoords(), 0x1a3a4a);

        this.mapGroup.add(continentGroup);
    }

    drawContinent(group, coords, color) {
        // Convert lat/lon to 2D points
        const points = coords.map(coord => {
            const pos = this.geoToPosition(coord[0], coord[1]);
            return new THREE.Vector2(pos.x, pos.y);
        });

        // Create shape
        const shape = new THREE.Shape(points);
        const geometry = new THREE.ShapeGeometry(shape);
        const material = new THREE.MeshBasicMaterial({
            color: color,
            side: THREE.DoubleSide
        });

        const mesh = new THREE.Mesh(geometry, material);
        mesh.position.z = 0;
        group.add(mesh);

        // Add outline
        const outlinePoints = coords.map(coord => {
            const pos = this.geoToPosition(coord[0], coord[1]);
            return new THREE.Vector3(pos.x, pos.y, 1);
        });
        outlinePoints.push(outlinePoints[0]); // Close the loop

        const lineGeometry = new THREE.BufferGeometry().setFromPoints(outlinePoints);
        const lineMaterial = new THREE.LineBasicMaterial({
            color: 0x00d9ff,
            opacity: 0.4,
            transparent: true
        });
        const line = new THREE.Line(lineGeometry, lineMaterial);
        group.add(line);
    }

    // Simplified continent coordinates [lat, lon]
    getNorthAmericaCoords() {
        return [
            // Arctic coast
            [70, -170], [70, -160], [72, -150], [70, -140], [68, -135],
            // Alaska
            [65, -140], [60, -145], [58, -152], [55, -160], [52, -165],
            [60, -170], [65, -165], [70, -170],
            // Canada west coast
            [60, -140], [58, -135], [54, -130], [50, -125], [48, -123],
            // US west coast
            [46, -124], [42, -124], [38, -122], [34, -118], [32, -117],
            // Mexico west coast
            [28, -112], [24, -110], [22, -106], [18, -105], [14, -90],
            // Central America
            [12, -87], [10, -84], [8, -80], [9, -79],
            // Panama
            [9, -77], [10, -75], [11, -74], [12, -73], [13, -72],
            // Caribbean
            [15, -73], [18, -78], [21, -82], [24, -84], [26, -82],
            // Florida
            [28, -80], [30, -84], [31, -85],
            // US east coast
            [32, -81], [36, -76], [40, -74], [42, -71], [44, -68],
            // Northeast
            [46, -66], [48, -64], [50, -62], [52, -60], [54, -58],
            // Labrador
            [56, -62], [58, -65], [60, -68], [62, -70], [64, -72],
            // Hudson Bay
            [66, -78], [68, -85], [68, -95], [66, -100], [64, -98],
            // Canada north
            [66, -105], [68, -110], [70, -115], [72, -120], [70, -125],
            [68, -130], [70, -135], [70, -140], [70, -150], [70, -160], [70, -170]
        ];
    }

    getSouthAmericaCoords() {
        return [
            // Venezuela/Colombia
            [12, -72], [10, -74], [8, -76], [6, -77], [4, -78],
            [2, -79], [0, -79], [-2, -80], [-4, -81],
            // Peru
            [-8, -79], [-12, -77], [-16, -74], [-18, -71],
            // Chile
            [-22, -70], [-28, -71], [-34, -72], [-40, -73],
            [-46, -74], [-52, -70], [-54, -68],
            // Argentina
            [-54, -66], [-52, -64], [-48, -62], [-44, -60],
            [-40, -62], [-36, -58], [-34, -56],
            // Uruguay
            [-32, -54], [-30, -52],
            // Brazil east coast
            [-28, -48], [-24, -46], [-20, -42], [-16, -39],
            [-12, -38], [-8, -35], [-4, -35], [0, -35],
            // Brazil north
            [2, -38], [4, -42], [4, -48], [2, -52],
            [0, -55], [-2, -58], [0, -62], [2, -64],
            // Guianas
            [4, -60], [6, -58], [7, -56], [8, -54], [9, -52],
            [10, -51], [11, -60], [12, -65], [12, -70], [12, -72]
        ];
    }

    getAfricaCoords() {
        return [
            // Morocco/Tunisia
            [37, -6], [35, -4], [34, 10], [33, 11],
            // Libya/Egypt
            [32, 20], [31, 25], [30, 32], [29, 34],
            // Red Sea
            [27, 35], [25, 37], [20, 38], [15, 42], [12, 43],
            // Horn of Africa
            [11, 48], [8, 48], [5, 45], [2, 42], [0, 40],
            // East coast
            [-3, 39], [-8, 39], [-12, 40], [-16, 38], [-20, 36],
            [-26, 33], [-28, 32],
            // South Africa
            [-30, 31], [-32, 28], [-34, 25], [-34, 22], [-34, 18],
            // West coast
            [-32, 17], [-28, 15], [-24, 14], [-20, 13], [-16, 12],
            // Angola/Namibia
            [-12, 12], [-8, 13], [-4, 10], [0, 9],
            // Central Africa
            [4, 10], [8, 10], [12, 13], [14, 18],
            // West Africa
            [12, 8], [10, 0], [8, -4], [7, -8], [6, -10],
            // Gulf of Guinea
            [4, -10], [5, -5], [8, -2], [10, 0], [14, 0], [16, 3],
            [18, 5], [20, 8], [24, 10], [28, 10], [32, 8],
            [35, 2], [37, -2], [37, -6]
        ];
    }

    getEuropeCoords() {
        return [
            // Scandinavia north
            [71, 25], [70, 28], [69, 30], [68, 28], [67, 22],
            // Norway west coast
            [65, 12], [62, 6], [60, 5], [58, 6],
            // Denmark
            [56, 8], [55, 10], [55, 12],
            // Germany/Poland
            [54, 14], [52, 14], [50, 15], [48, 16],
            // Alps
            [46, 12], [45, 10], [44, 8],
            // Italy
            [42, 12], [40, 15], [38, 16], [37, 15],
            // Greece
            [38, 22], [39, 24], [40, 24], [41, 26],
            // Turkey
            [42, 28], [42, 35], [41, 40], [40, 42],
            // Black Sea
            [44, 42], [46, 39], [48, 38], [50, 38],
            // Russia/Ukraine
            [52, 32], [54, 30], [56, 32], [58, 34], [60, 36],
            [62, 38], [64, 40], [66, 42], [68, 48], [70, 52],
            // Russia north
            [70, 60], [70, 70], [69, 80], [68, 90], [68, 100],
            // Ural turn
            [66, 100], [64, 98], [62, 92], [60, 88], [58, 82],
            [56, 75], [54, 68], [52, 60],
            // Back west
            [50, 52], [48, 46], [46, 42], [44, 40],
            // Balkans
            [42, 40], [40, 38], [38, 36], [36, 34],
            // Mediterranean
            [36, 30], [36, 24], [36, 18], [36, 12],
            // Spain/Portugal
            [38, 8], [40, 6], [42, 0], [44, -4], [46, -6],
            // France
            [48, -2], [50, 2], [52, 4],
            // Britain
            [54, 0], [56, -2], [58, -4], [60, -3],
            // Scotland
            [58, -6], [56, -7], [54, -6], [52, -5],
            [50, -3], [48, 0], [46, 2], [44, 4],
            // Back to Scandinavia
            [46, 8], [48, 12], [52, 14], [56, 14], [60, 14],
            [64, 16], [68, 20], [70, 22], [71, 25]
        ];
    }

    getAsiaCoords() {
        return [
            // Russia north coast
            [70, 50], [70, 70], [72, 90], [72, 110], [70, 130], [68, 150],
            [66, 165], [64, 175], [62, 180], [60, 177],
            // Kamchatka/Kuril
            [58, 170], [54, 163], [50, 155],
            // Japan connection
            [46, 150], [42, 145], [38, 140], [36, 138],
            // Korea
            [35, 130], [34, 126],
            // China east coast
            [32, 122], [30, 120], [28, 120], [26, 120], [24, 118],
            [22, 116], [20, 110], [18, 109],
            // Southeast Asia
            [16, 108], [14, 108], [12, 106], [10, 104], [8, 102],
            [6, 101], [4, 100], [2, 102], [0, 104],
            // Indonesia
            [-2, 108], [-4, 112], [-6, 116], [-8, 120], [-10, 124],
            // Back north through Malaysia
            [-8, 118], [-4, 110], [0, 108], [4, 106],
            // Thailand/Myanmar
            [8, 100], [12, 98], [16, 96], [18, 94], [20, 94],
            // India
            [22, 88], [24, 80], [26, 76], [28, 74], [28, 70],
            [26, 68], [24, 70], [20, 72], [16, 74], [12, 76],
            [8, 78], [8, 82], [10, 86],
            // Sri Lanka loop
            [8, 80], [6, 80], [8, 78],
            // India west coast
            [12, 74], [16, 72], [20, 70], [22, 68], [24, 66],
            // Pakistan
            [26, 64], [28, 62], [30, 62], [32, 62],
            // Afghanistan/Iran
            [34, 60], [36, 58], [38, 54], [40, 48], [40, 44],
            // Middle East
            [38, 40], [36, 36], [34, 36], [32, 36], [30, 38],
            [28, 36], [26, 34], [24, 36],
            // Arabia
            [20, 40], [18, 44], [16, 48], [14, 48], [12, 46],
            // Back north
            [14, 44], [18, 42], [22, 40], [26, 42], [30, 44],
            [34, 46], [38, 48], [42, 52], [46, 56], [50, 60],
            // Central Asia
            [52, 68], [54, 76], [56, 84], [58, 92], [60, 100],
            [62, 110], [64, 120], [66, 130], [68, 140],
            // Russia far east
            [70, 145], [70, 140], [70, 120], [70, 100], [70, 80], [70, 60], [70, 50]
        ];
    }

    getAustraliaCoords() {
        return [
            // Northern Territory
            [-10, 130], [-12, 135], [-14, 138],
            // Queensland
            [-16, 142], [-18, 145], [-20, 148], [-24, 152], [-28, 154],
            // NSW
            [-32, 152], [-36, 150], [-38, 148],
            // Victoria
            [-39, 146], [-38, 144], [-36, 142],
            // South Australia
            [-35, 138], [-34, 136], [-32, 134], [-30, 132],
            // Western Australia
            [-28, 130], [-26, 128], [-24, 125], [-20, 122], [-18, 120],
            [-16, 118], [-14, 118], [-12, 120], [-10, 124], [-10, 130]
        ];
    }

    addGridLines() {
        const gridGroup = new THREE.Group();

        // Latitude lines (horizontal)
        for (let lat = -80; lat <= 80; lat += 20) {
            const y = this.latToY(lat);
            const points = [
                new THREE.Vector3(-this.mapWidth / 2, y, 2),
                new THREE.Vector3(this.mapWidth / 2, y, 2)
            ];
            const geometry = new THREE.BufferGeometry().setFromPoints(points);
            const material = new THREE.LineBasicMaterial({
                color: 0x00d9ff,
                transparent: true,
                opacity: 0.2
            });
            const line = new THREE.Line(geometry, material);
            gridGroup.add(line);
        }

        // Longitude lines (vertical)
        for (let lon = -180; lon <= 180; lon += 30) {
            const x = this.lonToX(lon);
            const points = [
                new THREE.Vector3(x, -this.mapHeight / 2, 2),
                new THREE.Vector3(x, this.mapHeight / 2, 2)
            ];
            const geometry = new THREE.BufferGeometry().setFromPoints(points);
            const material = new THREE.LineBasicMaterial({
                color: 0x00d9ff,
                transparent: true,
                opacity: 0.2
            });
            const line = new THREE.Line(geometry, material);
            gridGroup.add(line);
        }

        this.mapGroup.add(gridGroup);
    }

    addCityMarkers2D() {
        // Clear existing markers
        this.cityMarkers2D.forEach(marker => this.mapGroup.remove(marker));
        this.cityMarkers2D = [];

        // Get cities from global CITIES array
        if (typeof CITIES === 'undefined') {
            console.warn('[Map2D] CITIES not available');
            return;
        }

        CITIES.forEach(city => {
            const pos = this.geoToPosition(city.lat, city.lon);

            // Create marker
            const geometry = new THREE.CircleGeometry(5, 16);
            const material = new THREE.MeshBasicMaterial({
                color: 0x00d9ff,
                transparent: true,
                opacity: 0.8
            });

            const marker = new THREE.Mesh(geometry, material);
            marker.position.set(pos.x, pos.y, 3);
            marker.userData = { city: city };

            this.mapGroup.add(marker);
            this.cityMarkers2D.push(marker);
        });

        console.log(`[Map2D] Added ${this.cityMarkers2D.length} city markers`);
    }

    // Convert lat/lon to 2D Mercator projection coordinates
    latToY(lat) {
        // Mercator projection
        const latRad = lat * Math.PI / 180;
        // Clamp latitude to avoid infinity at poles
        const clampedLat = Math.max(-85, Math.min(85, lat));
        const clampedRad = clampedLat * Math.PI / 180;
        const mercatorY = Math.log(Math.tan(Math.PI / 4 + clampedRad / 2));
        return -(mercatorY * this.mapHeight / (2 * Math.PI));
    }

    lonToX(lon) {
        // Simple linear mapping for longitude
        return (lon / 180) * (this.mapWidth / 2);
    }

    // Convert lat/lon to 2D position
    geoToPosition(lat, lon) {
        return {
            x: this.lonToX(lon),
            y: this.latToY(lat),
            z: 2
        };
    }

    setupEventListeners() {
        // Note: event listeners only work when 2D is enabled
        // The main globe.js handlers are disabled when we switch to 2D
    }

    onResize() {
        if (!this.enabled) return;

        const aspect = window.innerWidth / window.innerHeight;
        const viewSize = 600 / this.zoom;

        this.mapCamera.left = -viewSize * aspect;
        this.mapCamera.right = viewSize * aspect;
        this.mapCamera.top = viewSize;
        this.mapCamera.bottom = -viewSize;
        this.mapCamera.updateProjectionMatrix();
    }

    updateCamera() {
        const aspect = window.innerWidth / window.innerHeight;
        const viewSize = 600 / this.zoom;

        this.mapCamera.left = -viewSize * aspect;
        this.mapCamera.right = viewSize * aspect;
        this.mapCamera.top = viewSize;
        this.mapCamera.bottom = -viewSize;

        this.mapCamera.position.x = this.panX;
        this.mapCamera.position.y = this.panY;

        this.mapCamera.updateProjectionMatrix();
    }

    enable() {
        console.log('[Map2D] Enabling 2D map view');
        this.enabled = true;

        // Store original camera
        this.originalCamera = this.globe.getCamera();

        // Hide 3D globe and its children
        if (this.globe.getGlobe()) {
            this.globe.getGlobe().visible = false;
        }

        // Hide atmosphere
        if (this.globe.atmosphere) {
            this.globe.atmosphere.visible = false;
        }

        // Hide starfield
        if (this.globe.starfield) {
            this.globe.starfield.visible = false;
        }

        // Show 2D map
        this.mapGroup.visible = true;

        // Switch to 2D camera
        if (typeof this.globe.setCamera === 'function') {
            this.globe.setCamera(this.mapCamera);
        } else {
            this.globe.camera = this.mapCamera;
        }

        this.updateCamera();

        // Convert attacks to 2D
        this.updateAttacks2D();

        console.log('[Map2D] 2D view enabled');
    }

    disable() {
        console.log('[Map2D] Disabling 2D map view');
        this.enabled = false;

        // Show 3D globe
        if (this.globe.getGlobe()) {
            this.globe.getGlobe().visible = true;
        }

        // Show atmosphere
        if (this.globe.atmosphere) {
            this.globe.atmosphere.visible = true;
        }

        // Show starfield
        if (this.globe.starfield) {
            this.globe.starfield.visible = true;
        }

        // Hide 2D map
        this.mapGroup.visible = false;

        // Clear 2D attacks
        this.clearAttacks2D();

        // Restore original camera
        if (this.originalCamera) {
            if (typeof this.globe.setCamera === 'function') {
                this.globe.setCamera(this.originalCamera);
            } else {
                this.globe.camera = this.originalCamera;
            }
        }

        console.log('[Map2D] 3D view restored');
    }

    toggle() {
        if (this.enabled) {
            this.disable();
        } else {
            this.enable();
        }
    }

    // Update to show attacks in 2D
    updateAttacks2D() {
        // This will be called from the attack visualizer
        // For now, we'll handle it in the update loop
    }

    clearAttacks2D() {
        this.attackArcs2D.forEach(arc => {
            this.mapGroup.remove(arc);
            if (arc.geometry) arc.geometry.dispose();
            if (arc.material) arc.material.dispose();
        });
        this.attackArcs2D = [];
    }

    // Add attack arc in 2D (called from attack visualizer)
    addAttackArc2D(attack) {
        if (!this.enabled) return null;

        const sourcePos = this.geoToPosition(attack.source.lat, attack.source.lon);
        const targetPos = this.geoToPosition(attack.target.lat, attack.target.lon);

        // Create curved arc
        const midX = (sourcePos.x + targetPos.x) / 2;
        const midY = (sourcePos.y + targetPos.y) / 2;
        const distance = Math.sqrt(
            Math.pow(targetPos.x - sourcePos.x, 2) +
            Math.pow(targetPos.y - sourcePos.y, 2)
        );
        const arcHeight = distance * 0.15; // Arc height proportional to distance

        const curve = new THREE.QuadraticBezierCurve3(
            new THREE.Vector3(sourcePos.x, sourcePos.y, 4),
            new THREE.Vector3(midX, midY + arcHeight, 4),
            new THREE.Vector3(targetPos.x, targetPos.y, 4)
        );

        const points = curve.getPoints(50);
        const geometry = new THREE.BufferGeometry().setFromPoints(points);
        const material = new THREE.LineBasicMaterial({
            color: attack.color || 0xff5252,
            transparent: true,
            opacity: 0.6,
            linewidth: 2
        });

        const arc = new THREE.Line(geometry, material);
        arc.userData = { attackId: attack.id };
        this.mapGroup.add(arc);
        this.attackArcs2D.push(arc);

        return arc;
    }

    // Remove attack arc
    removeAttackArc2D(attackId) {
        const arcIndex = this.attackArcs2D.findIndex(arc => arc.userData.attackId === attackId);
        if (arcIndex >= 0) {
            const arc = this.attackArcs2D[arcIndex];
            this.mapGroup.remove(arc);
            if (arc.geometry) arc.geometry.dispose();
            if (arc.material) arc.material.dispose();
            this.attackArcs2D.splice(arcIndex, 1);
        }
    }

    // Reset view to default
    resetView() {
        this.zoom = 1.0;
        this.panX = 0;
        this.panY = 0;
        this.updateCamera();
    }

    // Get current view mode
    isEnabled() {
        return this.enabled;
    }

    // Update method (called from main loop)
    update() {
        if (!this.enabled) return;

        // Update can be used for animations in the future
    }
}

// Export for use in main app
if (typeof module !== 'undefined' && module.exports) {
    module.exports = Map2D;
}
