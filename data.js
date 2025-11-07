// Data Generator and GeoIP Mapping

// Major cities with coordinates for attack sources/targets
const CITIES = [
    // North America
    { name: "New York", country: "USA", lat: 40.7128, lon: -74.0060 },
    { name: "Los Angeles", country: "USA", lat: 34.0522, lon: -118.2437 },
    { name: "Chicago", country: "USA", lat: 41.8781, lon: -87.6298 },
    { name: "Toronto", country: "Canada", lat: 43.6532, lon: -79.3832 },
    { name: "Mexico City", country: "Mexico", lat: 19.4326, lon: -99.1332 },

    // Europe
    { name: "London", country: "UK", lat: 51.5074, lon: -0.1278 },
    { name: "Paris", country: "France", lat: 48.8566, lon: 2.3522 },
    { name: "Berlin", country: "Germany", lat: 52.5200, lon: 13.4050 },
    { name: "Moscow", country: "Russia", lat: 55.7558, lon: 37.6173 },
    { name: "Amsterdam", country: "Netherlands", lat: 52.3676, lon: 4.9041 },
    { name: "Stockholm", country: "Sweden", lat: 59.3293, lon: 18.0686 },

    // Asia
    { name: "Tokyo", country: "Japan", lat: 35.6762, lon: 139.6503 },
    { name: "Beijing", country: "China", lat: 39.9042, lon: 116.4074 },
    { name: "Shanghai", country: "China", lat: 31.2304, lon: 121.4737 },
    { name: "Hong Kong", country: "China", lat: 22.3193, lon: 114.1694 },
    { name: "Seoul", country: "South Korea", lat: 37.5665, lon: 126.9780 },
    { name: "Singapore", country: "Singapore", lat: 1.3521, lon: 103.8198 },
    { name: "Mumbai", country: "India", lat: 19.0760, lon: 72.8777 },
    { name: "Bangalore", country: "India", lat: 12.9716, lon: 77.5946 },
    { name: "Dubai", country: "UAE", lat: 25.2048, lon: 55.2708 },

    // Oceania
    { name: "Sydney", country: "Australia", lat: -33.8688, lon: 151.2093 },
    { name: "Melbourne", country: "Australia", lat: -37.8136, lon: 144.9631 },

    // South America
    { name: "São Paulo", country: "Brazil", lat: -23.5505, lon: -46.6333 },
    { name: "Buenos Aires", country: "Argentina", lat: -34.6037, lon: -58.3816 },

    // Africa
    { name: "Lagos", country: "Nigeria", lat: 6.5244, lon: 3.3792 },
    { name: "Johannesburg", country: "South Africa", lat: -26.2041, lon: 28.0473 },
    { name: "Cairo", country: "Egypt", lat: 30.0444, lon: 31.2357 }
];

// Attack types with properties
const ATTACK_TYPES = {
    volumetric: {
        name: "Volumetric",
        color: 0xff5252,
        protocols: ["UDP Flood", "ICMP Flood", "DNS Amplification", "NTP Amplification"],
        minBandwidth: 100,
        maxBandwidth: 5000
    },
    protocol: {
        name: "Protocol",
        color: 0xffc107,
        protocols: ["SYN Flood", "ACK Flood", "Fragmentation Attack"],
        minBandwidth: 50,
        maxBandwidth: 2000
    },
    application: {
        name: "Application",
        color: 0x4caf50,
        protocols: ["HTTP Flood", "Slowloris", "DNS Query Flood", "SSL Renegotiation"],
        minBandwidth: 10,
        maxBandwidth: 1000
    }
};

// Common ports by attack type
const COMMON_PORTS = {
    volumetric: [53, 123, 389, 1900, 11211],
    protocol: [80, 443, 22, 23, 3389],
    application: [80, 443, 53, 8080, 8443]
};

// Attack data class
class AttackData {
    constructor() {
        this.attacks = [];
        this.activeAttacks = new Map();
        this.attackIdCounter = 0;
        this.stats = {
            totalAttacks: 0,
            activeAttacks: 0,
            totalBandwidth: 0,
            uniqueSources: new Set(),
            uniqueTargets: new Set()
        };
    }

    // Generate random attack
    generateAttack() {
        const types = Object.keys(ATTACK_TYPES);
        const attackType = types[Math.floor(Math.random() * types.length)];
        const typeConfig = ATTACK_TYPES[attackType];

        // Select random source and target (ensure they're different)
        const sourceCity = CITIES[Math.floor(Math.random() * CITIES.length)];
        let targetCity;
        do {
            targetCity = CITIES[Math.floor(Math.random() * CITIES.length)];
        } while (targetCity === sourceCity);

        // Generate attack properties
        const bandwidth = Math.floor(
            Math.random() * (typeConfig.maxBandwidth - typeConfig.minBandwidth) +
            typeConfig.minBandwidth
        );

        const protocol = typeConfig.protocols[
            Math.floor(Math.random() * typeConfig.protocols.length)
        ];

        const port = COMMON_PORTS[attackType][
            Math.floor(Math.random() * COMMON_PORTS[attackType].length)
        ];

        const attack = {
            id: this.attackIdCounter++,
            type: attackType,
            protocol: protocol,
            source: {
                city: sourceCity.name,
                country: sourceCity.country,
                lat: sourceCity.lat,
                lon: sourceCity.lon,
                ip: this.generateRandomIP()
            },
            target: {
                city: targetCity.name,
                country: targetCity.country,
                lat: targetCity.lat,
                lon: targetCity.lon,
                ip: this.generateRandomIP()
            },
            port: port,
            bandwidth: bandwidth,
            packetsPerSecond: Math.floor(bandwidth * 1000 * (Math.random() * 0.5 + 0.5)),
            startTime: Date.now(),
            duration: Math.floor(Math.random() * 30000) + 10000, // 10-40 seconds
            color: typeConfig.color
        };

        return attack;
    }

    // Generate random IP address
    generateRandomIP() {
        return `${Math.floor(Math.random() * 256)}.${Math.floor(Math.random() * 256)}.` +
               `${Math.floor(Math.random() * 256)}.${Math.floor(Math.random() * 256)}`;
    }

    // Add attack to active list
    addAttack(attack) {
        this.activeAttacks.set(attack.id, attack);
        this.stats.totalAttacks++;
        this.stats.uniqueSources.add(attack.source.ip);
        this.stats.uniqueTargets.add(attack.target.ip);
        this.updateStats();
    }

    // Remove expired attacks
    updateAttacks() {
        const now = Date.now();
        const expiredAttacks = [];

        this.activeAttacks.forEach((attack, id) => {
            if (now - attack.startTime > attack.duration) {
                expiredAttacks.push(id);
            }
        });

        expiredAttacks.forEach(id => {
            this.activeAttacks.delete(id);
        });

        this.updateStats();
    }

    // Update statistics
    updateStats() {
        this.stats.activeAttacks = this.activeAttacks.size;

        let totalBandwidth = 0;
        this.activeAttacks.forEach(attack => {
            totalBandwidth += attack.bandwidth;
        });
        this.stats.totalBandwidth = totalBandwidth;
    }

    // Get statistics
    getStats() {
        return {
            activeAttacks: this.stats.activeAttacks,
            totalBandwidth: (this.stats.totalBandwidth / 1000).toFixed(2), // Convert to Gbps
            uniqueSources: this.stats.uniqueSources.size,
            uniqueTargets: this.stats.uniqueTargets.size
        };
    }

    // Get all active attacks
    getActiveAttacks() {
        return Array.from(this.activeAttacks.values());
    }

    // Convert lat/lon to 3D coordinates
    static latLonToVector3(lat, lon, radius) {
        const phi = (90 - lat) * (Math.PI / 180);
        const theta = (lon + 180) * (Math.PI / 180);

        const x = -(radius * Math.sin(phi) * Math.cos(theta));
        const y = radius * Math.cos(phi);
        const z = radius * Math.sin(phi) * Math.sin(theta);

        return { x, y, z };
    }

    // Get cities data
    getCities() {
        return CITIES;
    }

    // Get attack types
    getAttackTypes() {
        return ATTACK_TYPES;
    }
}

// WebSocket connection manager
class WebSocketManager {
    constructor() {
        this.connected = false;
        this.wsUrl = null;
        this.ws = null;
        this.reconnectAttempts = 0;
        this.maxReconnectAttempts = 5;
        this.reconnectDelay = 3000;
        this.messageHandlers = [];
    }

    // Connect to WebSocket server
    connect(url, onMessageCallback) {
        this.wsUrl = url;
        console.log(`[WebSocket] Connecting to ${url}...`);

        try {
            this.ws = new WebSocket(url);

            this.ws.onopen = () => {
                this.connected = true;
                this.reconnectAttempts = 0;
                console.log('[WebSocket] Connected successfully');
            };

            this.ws.onmessage = (event) => {
                try {
                    const data = JSON.parse(event.data);

                    // Handle info messages
                    if (data.type === 'info') {
                        console.log('[WebSocket]', data.message);
                        return;
                    }

                    // Call the callback with attack data
                    if (onMessageCallback) {
                        onMessageCallback(data);
                    }

                    // Call all registered handlers
                    this.messageHandlers.forEach(handler => handler(data));

                } catch (e) {
                    console.error('[WebSocket] Parse error:', e);
                }
            };

            this.ws.onerror = (error) => {
                console.error('[WebSocket] Error:', error.message || 'Connection error');
            };

            this.ws.onclose = () => {
                this.connected = false;
                console.log('[WebSocket] Disconnected');

                // Attempt reconnection
                if (this.reconnectAttempts < this.maxReconnectAttempts) {
                    this.reconnectAttempts++;
                    console.log(`[WebSocket] Reconnecting in ${this.reconnectDelay/1000}s (attempt ${this.reconnectAttempts}/${this.maxReconnectAttempts})`);

                    setTimeout(() => {
                        this.connect(this.wsUrl, onMessageCallback);
                    }, this.reconnectDelay);
                } else {
                    console.error('[WebSocket] Max reconnection attempts reached');
                }
            };

        } catch (error) {
            console.error('[WebSocket] Connection failed:', error);
        }
    }

    // Register message handler
    onMessage(callback) {
        this.messageHandlers.push(callback);
    }

    // Disconnect
    disconnect() {
        if (this.ws) {
            this.ws.close();
            this.ws = null;
        }
        this.connected = false;
        console.log('[WebSocket] Disconnected');
    }

    // Send data
    send(data) {
        if (this.connected && this.ws) {
            this.ws.send(JSON.stringify(data));
        } else {
            console.warn('[WebSocket] Not connected, cannot send data');
        }
    }

    // Check connection status
    isConnected() {
        return this.connected && this.ws && this.ws.readyState === WebSocket.OPEN;
    }
}

// Export data exporter
class DataExporter {
    static exportToJSON(data) {
        const json = JSON.stringify(data, null, 2);
        const blob = new Blob([json], { type: 'application/json' });
        const url = URL.createObjectURL(blob);

        const a = document.createElement('a');
        a.href = url;
        a.download = `ddos-attacks-${Date.now()}.json`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
    }

    static exportToCSV(attacks) {
        const headers = [
            'ID', 'Type', 'Protocol', 'Source City', 'Source Country',
            'Source IP', 'Target City', 'Target Country', 'Target IP',
            'Port', 'Bandwidth (Mbps)', 'Packets/sec', 'Duration (ms)'
        ];

        const rows = attacks.map(attack => [
            attack.id,
            attack.type,
            attack.protocol,
            attack.source.city,
            attack.source.country,
            attack.source.ip,
            attack.target.city,
            attack.target.country,
            attack.target.ip,
            attack.port,
            attack.bandwidth,
            attack.packetsPerSecond,
            attack.duration
        ]);

        const csv = [
            headers.join(','),
            ...rows.map(row => row.join(','))
        ].join('\n');

        const blob = new Blob([csv], { type: 'text/csv' });
        const url = URL.createObjectURL(blob);

        const a = document.createElement('a');
        a.href = url;
        a.download = `ddos-attacks-${Date.now()}.csv`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
    }
}
