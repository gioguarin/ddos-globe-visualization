#!/usr/bin/env node

/**
 * Example Data Connector for DDoS Globe Visualization
 *
 * This script demonstrates how to connect your data source to the visualization.
 * Choose one of the methods below and customize for your environment.
 */

const WebSocket = require('ws');
const http = require('http');

// Configuration
const WS_PORT = 8080;
const HTTP_PORT = 3000;

// ============================================================================
// METHOD 1: WebSocket Server (Real-time streaming)
// ============================================================================

function startWebSocketServer() {
    const wss = new WebSocket.Server({ port: WS_PORT });
    console.log(`[WebSocket] Server started on ws://localhost:${WS_PORT}`);
    console.log(`[WebSocket] Connect frontend: http://localhost:8000/?ws=ws://localhost:${WS_PORT}`);

    wss.on('connection', (ws) => {
        console.log('[WebSocket] Client connected');

        ws.send(JSON.stringify({
            type: 'info',
            message: 'Connected to DDoS attack feed'
        }));

        ws.on('close', () => {
            console.log('[WebSocket] Client disconnected');
        });
    });

    // Broadcast function
    function broadcast(data) {
        const message = JSON.stringify(data);
        wss.clients.forEach(client => {
            if (client.readyState === WebSocket.OPEN) {
                client.send(message);
            }
        });
    }

    return { wss, broadcast };
}

// ============================================================================
// METHOD 2: HTTP REST API (Polling)
// ============================================================================

function startHTTPServer() {
    const server = http.createServer((req, res) => {
        // Enable CORS
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
        res.setHeader('Content-Type', 'application/json');

        if (req.method === 'OPTIONS') {
            res.writeHead(200);
            res.end();
            return;
        }

        if (req.url === '/api/attacks') {
            // Return attacks from your data source
            const attacks = getAttacksFromDataSource();
            res.writeHead(200);
            res.end(JSON.stringify({ attacks }));

        } else if (req.url === '/api/stats') {
            // Return statistics
            const stats = {
                activeAttacks: 0,
                totalBandwidth: 0,
                uniqueSources: 0,
                uniqueTargets: 0
            };
            res.writeHead(200);
            res.end(JSON.stringify(stats));

        } else {
            res.writeHead(404);
            res.end(JSON.stringify({ error: 'Not found' }));
        }
    });

    server.listen(HTTP_PORT, () => {
        console.log(`[HTTP] API server started on http://localhost:${HTTP_PORT}`);
        console.log(`[HTTP] Test: curl http://localhost:${HTTP_PORT}/api/attacks`);
    });

    return server;
}

// ============================================================================
// DATA SOURCE CONNECTORS
// ============================================================================

/**
 * Example 1: MySQL/PostgreSQL Database
 */
async function connectToDatabase() {
    // Uncomment and configure for your database:
    /*
    const mysql = require('mysql2/promise');

    const connection = await mysql.createConnection({
        host: 'localhost',
        user: 'your_user',
        password: 'your_password',
        database: 'security_logs'
    });

    setInterval(async () => {
        const [rows] = await connection.execute(`
            SELECT * FROM ddos_attacks
            WHERE timestamp > DATE_SUB(NOW(), INTERVAL 30 SECOND)
            ORDER BY timestamp DESC
        `);

        rows.forEach(row => {
            const attack = formatAttackFromDB(row);
            broadcast(attack);
        });
    }, 5000);
    */

    console.log('[Database] Configure your database connection in this function');
}

/**
 * Example 2: Log File Monitoring
 */
function monitorLogFiles() {
    // Uncomment and configure:
    /*
    const fs = require('fs');
    const readline = require('readline');

    const fileStream = fs.createReadStream('/var/log/ddos/attacks.log');
    const rl = readline.createInterface({
        input: fileStream,
        crlfDelay: Infinity
    });

    rl.on('line', (line) => {
        try {
            const attack = JSON.parse(line);
            broadcast(formatAttackFromLog(attack));
        } catch (e) {
            console.error('Parse error:', e);
        }
    });
    */

    console.log('[LogFile] Configure your log file path in this function');
}

/**
 * Example 3: SIEM API (Splunk, Elastic, QRadar)
 */
async function connectToSIEM() {
    // Example for Elasticsearch:
    /*
    const { Client } = require('@elastic/elasticsearch');
    const client = new Client({ node: 'http://localhost:9200' });

    setInterval(async () => {
        const result = await client.search({
            index: 'firewall-*',
            body: {
                query: {
                    bool: {
                        must: [
                            { match: { event_type: 'ddos_attack' }},
                            { range: { '@timestamp': { gte: 'now-30s' }}}
                        ]
                    }
                },
                size: 50
            }
        });

        result.hits.hits.forEach(hit => {
            const attack = formatAttackFromSIEM(hit._source);
            broadcast(attack);
        });
    }, 5000);
    */

    console.log('[SIEM] Configure your SIEM connection in this function');
}

// ============================================================================
// DATA FORMATTING
// ============================================================================

/**
 * Format attack data to match the globe's expected format
 */
function formatAttack(data) {
    return {
        type: data.attack_type || 'volumetric', // 'volumetric', 'protocol', or 'application'
        protocol: data.protocol || 'Unknown',
        source: {
            city: data.source_city || 'Unknown',
            country: data.source_country || 'Unknown',
            lat: parseFloat(data.source_lat) || 0,
            lon: parseFloat(data.source_lon) || 0,
            ip: data.source_ip || '0.0.0.0'
        },
        target: {
            city: data.target_city || 'Unknown',
            country: data.target_country || 'Unknown',
            lat: parseFloat(data.target_lat) || 0,
            lon: parseFloat(data.target_lon) || 0,
            ip: data.target_ip || '0.0.0.0'
        },
        port: parseInt(data.port) || 80,
        bandwidth: parseInt(data.bandwidth_mbps) || 100,
        duration: parseInt(data.duration_ms) || 20000
    };
}

/**
 * Example: Get attacks from your data source
 * Replace this with your actual data retrieval logic
 */
function getAttacksFromDataSource() {
    // This is where you'd query your database, SIEM, or other source
    // For now, return empty array
    return [];
}

// ============================================================================
// SAMPLE DATA GENERATOR (for testing)
// ============================================================================

function generateSampleAttack() {
    const types = ['volumetric', 'protocol', 'application'];
    const protocols = {
        volumetric: ['UDP Flood', 'ICMP Flood', 'DNS Amplification'],
        protocol: ['SYN Flood', 'ACK Flood'],
        application: ['HTTP Flood', 'Slowloris']
    };

    const cities = [
        { name: 'New York', country: 'USA', lat: 40.7128, lon: -74.0060 },
        { name: 'London', country: 'UK', lat: 51.5074, lon: -0.1278 },
        { name: 'Tokyo', country: 'Japan', lat: 35.6762, lon: 139.6503 },
        { name: 'Sydney', country: 'Australia', lat: -33.8688, lon: 151.2093 }
    ];

    const type = types[Math.floor(Math.random() * types.length)];
    const source = cities[Math.floor(Math.random() * cities.length)];
    let target = cities[Math.floor(Math.random() * cities.length)];
    while (target === source) {
        target = cities[Math.floor(Math.random() * cities.length)];
    }

    return {
        type: type,
        protocol: protocols[type][Math.floor(Math.random() * protocols[type].length)],
        source: {
            ...source,
            ip: `${Math.floor(Math.random() * 256)}.${Math.floor(Math.random() * 256)}.${Math.floor(Math.random() * 256)}.${Math.floor(Math.random() * 256)}`
        },
        target: {
            ...target,
            ip: `${Math.floor(Math.random() * 256)}.${Math.floor(Math.random() * 256)}.${Math.floor(Math.random() * 256)}.${Math.floor(Math.random() * 256)}`
        },
        port: [80, 443, 22, 53, 8080][Math.floor(Math.random() * 5)],
        bandwidth: Math.floor(Math.random() * 5000) + 100,
        duration: Math.floor(Math.random() * 30000) + 10000
    };
}

// ============================================================================
// MAIN
// ============================================================================

function main() {
    console.log('='.repeat(70));
    console.log('DDoS Globe Visualization - Example Data Connector');
    console.log('='.repeat(70));
    console.log('');

    // Start WebSocket server
    const { broadcast } = startWebSocketServer();

    // Start HTTP API server (optional)
    // startHTTPServer();

    // Connect to your data source (uncomment the one you need)
    // connectToDatabase();
    // monitorLogFiles();
    // connectToSIEM();

    // For testing: Generate sample attacks every 3 seconds
    console.log('[Sample] Generating test attacks every 3 seconds...');
    setInterval(() => {
        const attack = generateSampleAttack();
        console.log(`[Sample] Generated: ${attack.type} - ${attack.source.city} → ${attack.target.city}`);
        broadcast(attack);
    }, 3000);

    console.log('');
    console.log('Ready! Connect your browser to:');
    console.log(`  http://localhost:8000/?ws=ws://localhost:${WS_PORT}`);
    console.log('');
    console.log('To use real data:');
    console.log('  1. Uncomment one of the data source connectors above');
    console.log('  2. Configure your database/SIEM credentials');
    console.log('  3. Comment out the sample data generator');
    console.log('  4. Restart this script');
}

// Run the server
if (require.main === module) {
    main();
}

module.exports = { formatAttack, startWebSocketServer, startHTTPServer };
