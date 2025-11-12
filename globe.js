// Globe Visualization using Three.js

class Globe {
    constructor(container) {
        this.container = container;
        this.scene = null;
        this.camera = null;
        this.renderer = null;
        this.globe = null;
        this.atmosphere = null;
        this.starfield = null;
        this.raycaster = new THREE.Raycaster();
        this.mouse = new THREE.Vector2();

        // Globe properties
        this.globeRadius = 200;
        this.isRotating = true;
        this.rotationSpeed = 0.001;

        // Interaction
        this.isDragging = false;
        this.previousMousePosition = { x: 0, y: 0 };

        this.init();
    }

    init() {
        this.setupScene();
        this.setupCamera();
        this.setupRenderer();
        this.setupLights();
        this.createGlobe();
        this.createAtmosphere();
        this.createStarfield();
        this.setupEventListeners();
    }

    setupScene() {
        this.scene = new THREE.Scene();
        this.scene.background = new THREE.Color(0x0a0e27);
    }

    setupCamera() {
        const aspect = window.innerWidth / window.innerHeight;
        this.camera = new THREE.PerspectiveCamera(45, aspect, 0.1, 3000);
        this.camera.position.z = 600;
    }

    setupRenderer() {
        this.renderer = new THREE.WebGLRenderer({
            canvas: this.container,
            antialias: true,
            alpha: true
        });
        this.renderer.setSize(window.innerWidth, window.innerHeight);
        this.renderer.setPixelRatio(window.devicePixelRatio);
    }

    setupLights() {
        // Ambient light
        const ambientLight = new THREE.AmbientLight(0xffffff, 0.4);
        this.scene.add(ambientLight);

        // Directional light (sun)
        const sunLight = new THREE.DirectionalLight(0xffffff, 0.8);
        sunLight.position.set(500, 200, 500);
        this.scene.add(sunLight);

        // Hemisphere light for subtle color
        const hemiLight = new THREE.HemisphereLight(0x0000ff, 0x00ff00, 0.2);
        this.scene.add(hemiLight);
    }

    createGlobe() {
        const geometry = new THREE.SphereGeometry(this.globeRadius, 64, 64);

        // Create material - will be updated when texture loads
        const material = new THREE.MeshPhongMaterial({
            color: 0x2233ff,
            emissive: 0x112244,
            specular: new THREE.Color(0x333333),
            shininess: 5,
            flatShading: false
        });

        // Create globe mesh first
        this.globe = new THREE.Mesh(geometry, material);
        this.scene.add(this.globe);

        // Load Earth texture asynchronously
        const textureLoader = new THREE.TextureLoader();
        textureLoader.setCrossOrigin('anonymous');

        console.log('[Globe] Loading Earth texture...');

        // Try primary source
        textureLoader.load(
            'https://unpkg.com/three-globe@2.31.0/example/img/earth-blue-marble.jpg',
            (texture) => {
                material.map = texture;
                material.needsUpdate = true;
                console.log('[Globe] Earth texture loaded successfully');
            },
            (progress) => {
                if (progress.lengthComputable) {
                    const percent = (progress.loaded / progress.total * 100).toFixed(0);
                    console.log(`[Globe] Loading texture: ${percent}%`);
                }
            },
            (error) => {
                console.warn('[Globe] Primary texture failed, trying fallback...');
                console.error(error);

                // Try alternate CDN
                textureLoader.load(
                    'https://cdn.jsdelivr.net/npm/three-globe@2.31.0/example/img/earth-blue-marble.jpg',
                    (texture) => {
                        material.map = texture;
                        material.needsUpdate = true;
                        console.log('[Globe] Fallback texture loaded successfully');
                    },
                    undefined,
                    (error2) => {
                        console.warn('[Globe] All texture sources failed, using solid color');
                        console.error(error2);
                        // Keep the default blue color
                        material.color.setHex(0x1a5599);
                        material.emissive.setHex(0x0a1929);
                    }
                );
            }
        );

        // Try to load bump map (optional, won't break if it fails)
        textureLoader.load(
            'https://unpkg.com/three-globe@2.31.0/example/img/earth-topology.png',
            (texture) => {
                material.bumpMap = texture;
                material.bumpScale = 10;
                material.needsUpdate = true;
                console.log('[Globe] Bump map loaded');
            },
            undefined,
            () => {
                console.log('[Globe] Bump map not available (optional)');
            }
        );

        // Add grid lines that align with lat/lon coordinates
        this.addGridLines();

        // Add city markers to verify alignment
        this.addCityMarkers();
    }


    addGridLines() {
        const gridGroup = new THREE.Group();

        // Equator (highlight it more)
        const equatorPoints = [];
        const segments = 128;
        for (let i = 0; i <= segments; i++) {
            const theta = (i / segments) * Math.PI * 2;
            equatorPoints.push(new THREE.Vector3(
                Math.cos(theta) * this.globeRadius,
                0,
                Math.sin(theta) * this.globeRadius
            ));
        }
        const equatorGeometry = new THREE.BufferGeometry().setFromPoints(equatorPoints);
        const equatorMaterial = new THREE.LineBasicMaterial({
            color: 0x00d9ff,
            transparent: true,
            opacity: 0.3
        });
        const equator = new THREE.Line(equatorGeometry, equatorMaterial);
        equator.rotation.x = Math.PI / 2;
        gridGroup.add(equator);

        // Latitude lines (every 30 degrees for major lines)
        for (let lat = -60; lat <= 60; lat += 30) {
            if (lat === 0) continue; // Skip equator (already added)

            const radius = this.globeRadius * Math.cos(lat * Math.PI / 180);
            const points = [];

            for (let i = 0; i <= segments; i++) {
                const theta = (i / segments) * Math.PI * 2;
                points.push(new THREE.Vector3(
                    Math.cos(theta) * radius,
                    0,
                    Math.sin(theta) * radius
                ));
            }

            const geometry = new THREE.BufferGeometry().setFromPoints(points);
            const material = new THREE.LineBasicMaterial({
                color: 0x00d9ff,
                transparent: true,
                opacity: 0.15
            });

            const circle = new THREE.Line(geometry, material);
            circle.rotation.x = Math.PI / 2;
            circle.position.y = this.globeRadius * Math.sin(lat * Math.PI / 180);
            gridGroup.add(circle);
        }

        // Prime meridian (0° longitude - highlight)
        const primeMeridianPoints = [];
        for (let i = 0; i <= segments; i++) {
            const theta = (i / segments) * Math.PI * 2;
            primeMeridianPoints.push(new THREE.Vector3(
                0,
                Math.cos(theta) * this.globeRadius,
                Math.sin(theta) * this.globeRadius
            ));
        }
        const pmGeometry = new THREE.BufferGeometry().setFromPoints(primeMeridianPoints);
        const pmMaterial = new THREE.LineBasicMaterial({
            color: 0x00d9ff,
            transparent: true,
            opacity: 0.3
        });
        const primeMeridian = new THREE.Line(pmGeometry, pmMaterial);
        gridGroup.add(primeMeridian);

        // Longitude lines (every 30 degrees)
        for (let lon = 30; lon < 360; lon += 30) {
            const points = [];

            for (let i = 0; i <= segments; i++) {
                const theta = (i / segments) * Math.PI * 2;
                points.push(new THREE.Vector3(
                    0,
                    Math.cos(theta) * this.globeRadius,
                    Math.sin(theta) * this.globeRadius
                ));
            }

            const geometry = new THREE.BufferGeometry().setFromPoints(points);
            const material = new THREE.LineBasicMaterial({
                color: 0x00d9ff,
                transparent: true,
                opacity: 0.15
            });

            const line = new THREE.Line(geometry, material);
            line.rotation.y = lon * Math.PI / 180;
            gridGroup.add(line);
        }

        this.globe.add(gridGroup);
        console.log('[Globe] Grid lines added (30° intervals)');
    }

    createAtmosphere() {
        const atmosphereGeometry = new THREE.SphereGeometry(this.globeRadius + 10, 64, 64);
        const atmosphereMaterial = new THREE.MeshBasicMaterial({
            color: 0x00d9ff,
            transparent: true,
            opacity: 0.1,
            side: THREE.BackSide
        });

        this.atmosphere = new THREE.Mesh(atmosphereGeometry, atmosphereMaterial);
        this.scene.add(this.atmosphere);
    }

    createStarfield() {
        const starsGeometry = new THREE.BufferGeometry();
        const starsMaterial = new THREE.PointsMaterial({
            color: 0xffffff,
            size: 2,
            transparent: true,
            opacity: 0.8
        });

        const starsVertices = [];
        for (let i = 0; i < 2000; i++) {
            const x = (Math.random() - 0.5) * 2000;
            const y = (Math.random() - 0.5) * 2000;
            const z = (Math.random() - 0.5) * 2000;
            starsVertices.push(x, y, z);
        }

        starsGeometry.setAttribute(
            'position',
            new THREE.Float32BufferAttribute(starsVertices, 3)
        );

        this.starfield = new THREE.Points(starsGeometry, starsMaterial);
        this.scene.add(this.starfield);
    }

    setupEventListeners() {
        // Mouse events for interaction
        this.container.addEventListener('mousedown', this.onMouseDown.bind(this));
        this.container.addEventListener('mousemove', this.onMouseMove.bind(this));
        this.container.addEventListener('mouseup', this.onMouseUp.bind(this));
        this.container.addEventListener('wheel', this.onWheel.bind(this));

        // Touch events for mobile
        this.container.addEventListener('touchstart', this.onTouchStart.bind(this));
        this.container.addEventListener('touchmove', this.onTouchMove.bind(this));
        this.container.addEventListener('touchend', this.onTouchEnd.bind(this));

        // Window resize
        window.addEventListener('resize', this.onResize.bind(this));

        // Click for node selection
        this.container.addEventListener('click', this.onClick.bind(this));
    }

    onMouseDown(event) {
        this.isDragging = true;
        this.previousMousePosition = {
            x: event.clientX,
            y: event.clientY
        };
    }

    onMouseMove(event) {
        // Update mouse position for raycasting
        this.mouse.x = (event.clientX / window.innerWidth) * 2 - 1;
        this.mouse.y = -(event.clientY / window.innerHeight) * 2 + 1;

        if (this.isDragging) {
            const deltaX = event.clientX - this.previousMousePosition.x;
            const deltaY = event.clientY - this.previousMousePosition.y;

            // Rotate globe
            this.globe.rotation.y += deltaX * 0.005;
            this.globe.rotation.x += deltaY * 0.005;

            // Clamp X rotation
            this.globe.rotation.x = Math.max(-Math.PI / 2, Math.min(Math.PI / 2, this.globe.rotation.x));

            this.previousMousePosition = {
                x: event.clientX,
                y: event.clientY
            };
        }
    }

    onMouseUp() {
        this.isDragging = false;
    }

    onWheel(event) {
        event.preventDefault();
        const delta = event.deltaY * 0.5;
        this.camera.position.z = Math.max(300, Math.min(2500, this.camera.position.z + delta));
    }

    onTouchStart(event) {
        if (event.touches.length === 1) {
            this.isDragging = true;
            this.previousMousePosition = {
                x: event.touches[0].clientX,
                y: event.touches[0].clientY
            };
        }
    }

    onTouchMove(event) {
        if (event.touches.length === 1 && this.isDragging) {
            const deltaX = event.touches[0].clientX - this.previousMousePosition.x;
            const deltaY = event.touches[0].clientY - this.previousMousePosition.y;

            this.globe.rotation.y += deltaX * 0.005;
            this.globe.rotation.x += deltaY * 0.005;

            this.globe.rotation.x = Math.max(-Math.PI / 2, Math.min(Math.PI / 2, this.globe.rotation.x));

            this.previousMousePosition = {
                x: event.touches[0].clientX,
                y: event.touches[0].clientY
            };
        }
    }

    onTouchEnd() {
        this.isDragging = false;
    }

    onResize() {
        const width = window.innerWidth;
        const height = window.innerHeight;

        this.camera.aspect = width / height;
        this.camera.updateProjectionMatrix();
        this.renderer.setSize(width, height);
    }

    onClick(event) {
        // Raycasting for object selection
        this.mouse.x = (event.clientX / window.innerWidth) * 2 - 1;
        this.mouse.y = -(event.clientY / window.innerHeight) * 2 + 1;

        this.raycaster.setFromCamera(this.mouse, this.camera);

        // This will be used for selecting attack nodes
        // Implementation in attacks.js
    }

    setAutoRotate(enabled) {
        this.isRotating = enabled;
    }

    resetView() {
        this.camera.position.set(0, 0, 600);
        this.globe.rotation.set(0, 0, 0);
    }

    update() {
        if (this.isRotating && !this.isDragging) {
            this.globe.rotation.y += this.rotationSpeed;
        }

        // Slight atmosphere pulsing
        if (this.atmosphere) {
            const scale = 1 + Math.sin(Date.now() * 0.001) * 0.01;
            this.atmosphere.scale.set(scale, scale, scale);
        }

        // Animate city markers (pulsing)
        if (this.cityMarkerGroup) {
            const time = Date.now() * 0.001;
            this.cityMarkerGroup.children.forEach(marker => {
                if (marker.userData.isPulsing) {
                    const pulse = Math.sin(time * 2 + marker.userData.pulsePhase) * 0.3 + 1;
                    marker.scale.set(pulse, pulse, pulse);
                }
            });
        }
    }

    render() {
        this.renderer.render(this.scene, this.camera);
    }

    getGlobeRadius() {
        return this.globeRadius;
    }

    getScene() {
        return this.scene;
    }

    getGlobe() {
        return this.globe;
    }

    getCamera() {
        return this.camera;
    }

    setCamera(camera) {
        this.camera = camera;
    }

    getRaycaster() {
        return this.raycaster;
    }

    getMouse() {
        return this.mouse;
    }

    // Add city markers to visualize datacenter locations
    addCityMarkers() {
        // Import cities from data.js
        if (typeof CITIES === 'undefined') {
            console.warn('[Globe] CITIES not available yet');
            return;
        }

        this.cityMarkerGroup = new THREE.Group();
        this.cityMarkerGroup.name = 'cityMarkers';

        CITIES.forEach(city => {
            // Convert lat/lon to 3D position
            const phi = (90 - city.lat) * (Math.PI / 180);
            const theta = (city.lon + 180) * (Math.PI / 180);

            const x = -(this.globeRadius + 1.5) * Math.sin(phi) * Math.cos(theta);
            const y = (this.globeRadius + 1.5) * Math.cos(phi);
            const z = (this.globeRadius + 1.5) * Math.sin(phi) * Math.sin(theta);

            // Create marker with inner bright core
            const markerGeometry = new THREE.SphereGeometry(1, 8, 8);
            const markerMaterial = new THREE.MeshBasicMaterial({
                color: 0x00ffff,
                transparent: true,
                opacity: 1.0
            });

            const marker = new THREE.Mesh(markerGeometry, markerMaterial);
            marker.position.set(x, y, z);

            // Add outer glow sphere (instead of flat ring)
            const glowGeometry = new THREE.SphereGeometry(2, 16, 16);
            const glowMaterial = new THREE.MeshBasicMaterial({
                color: 0x00d9ff,
                transparent: true,
                opacity: 0.3,
                side: THREE.BackSide
            });

            const glow = new THREE.Mesh(glowGeometry, glowMaterial);
            glow.position.set(x, y, z);

            // Store city info and pulsing data
            marker.userData.city = city;
            marker.userData.isPulsing = true;
            marker.userData.pulsePhase = Math.random() * Math.PI * 2; // Random start phase

            glow.userData.city = city;
            glow.userData.isPulsing = true;
            glow.userData.pulsePhase = marker.userData.pulsePhase;

            this.cityMarkerGroup.add(marker);
            this.cityMarkerGroup.add(glow);
        });

        this.globe.add(this.cityMarkerGroup);
        console.log(`[Globe] Added ${CITIES.length} city markers`);
    }

    // Toggle city markers visibility
    setCityMarkersVisible(visible) {
        if (this.cityMarkerGroup) {
            this.cityMarkerGroup.visible = visible;
        }
    }
}
