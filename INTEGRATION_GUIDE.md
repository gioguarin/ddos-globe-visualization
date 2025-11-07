# Data Integration Guide

This guide explains how to connect the DDoS Globe Visualization to real-time data sources including SIEM platforms, databases, and log aggregators.

## Table of Contents

1. [WebSocket Integration (Real-Time)](#1-websocket-integration)
2. [REST API Polling](#2-rest-api-polling)
3. [Direct Database Connection](#3-direct-database-connection)
4. [SIEM Integrations](#4-siem-integrations)
5. [File-Based Ingestion](#5-file-based-ingestion)
6. [Message Queue Integration](#6-message-queue-integration)

---

## 1. WebSocket Integration (Real-Time)

**Best for:** Real-time streaming data, live attack feeds

### Backend WebSocket Server (Node.js)

Create `websocket-server.js`:

```javascript
const WebSocket = require('ws');
const mysql = require('mysql2');

// Create WebSocket server
const wss = new WebSocket.Server({ port: 8080 });

// Database connection
const db = mysql.createConnection({
    host: 'localhost',
    user: 'your_user',
    password: 'your_password',
    database: 'security_logs'
});

// Broadcast to all connected clients
function broadcast(data) {
    wss.clients.forEach(client => {
        if (client.readyState === WebSocket.OPEN) {
            client.send(JSON.stringify(data));
        }
    });
}

// Poll database for new attacks
setInterval(() => {
    const query = `
        SELECT
            attack_type,
            protocol,
            source_city, source_country, source_lat, source_lon, source_ip,
            target_city, target_country, target_lat, target_lon, target_ip,
            port, bandwidth_mbps, timestamp
        FROM ddos_attacks
        WHERE timestamp > DATE_SUB(NOW(), INTERVAL 10 SECOND)
        ORDER BY timestamp DESC
    `;

    db.query(query, (err, results) => {
        if (err) {
            console.error('Database error:', err);
            return;
        }

        results.forEach(row => {
            const attack = {
                type: row.attack_type, // 'volumetric', 'protocol', or 'application'
                protocol: row.protocol,
                source: {
                    city: row.source_city,
                    country: row.source_country,
                    lat: row.source_lat,
                    lon: row.source_lon,
                    ip: row.source_ip
                },
                target: {
                    city: row.target_city,
                    country: row.target_country,
                    lat: row.target_lat,
                    lon: row.target_lon,
                    ip: row.target_ip
                },
                port: row.port,
                bandwidth: row.bandwidth_mbps,
                duration: 20000
            };

            broadcast(attack);
        });
    });
}, 5000); // Poll every 5 seconds

wss.on('connection', (ws) => {
    console.log('Client connected');
    ws.send(JSON.stringify({ type: 'connected', message: 'WebSocket connected' }));

    ws.on('close', () => {
        console.log('Client disconnected');
    });
});

console.log('WebSocket server running on ws://localhost:8080');
```

**Install dependencies:**
```bash
npm install ws mysql2
node websocket-server.js
```

**Connect frontend:**
```
http://localhost:8000/?ws=ws://localhost:8080
```

### Update `data.js` to handle WebSocket data

Add to `data.js`:

```javascript
// In WebSocketManager class
onMessage(callback) {
    if (this.ws) {
        this.ws.onmessage = (event) => {
            try {
                const data = JSON.parse(event.data);
                callback(data);
            } catch (e) {
                console.error('[WebSocket] Parse error:', e);
            }
        };
    }
}
```

---

## 2. REST API Polling

**Best for:** Existing REST APIs, moderate update frequency

### Backend REST API (Express.js)

Create `api-server.js`:

```javascript
const express = require('express');
const cors = require('cors');
const mysql = require('mysql2/promise');

const app = express();
app.use(cors());

// Database pool
const pool = mysql.createPool({
    host: 'localhost',
    user: 'your_user',
    password: 'your_password',
    database: 'security_logs',
    waitForConnections: true,
    connectionLimit: 10
});

// Get recent attacks
app.get('/api/attacks', async (req, res) => {
    try {
        const since = req.query.since || '1 MINUTE';
        const [rows] = await pool.query(`
            SELECT
                attack_type,
                protocol,
                source_city, source_country, source_lat, source_lon, source_ip,
                target_city, target_country, target_lat, target_lon, target_ip,
                port, bandwidth_mbps, packets_per_sec, duration_ms,
                timestamp
            FROM ddos_attacks
            WHERE timestamp > DATE_SUB(NOW(), INTERVAL ${mysql.escape(since)})
            ORDER BY timestamp DESC
            LIMIT 100
        `);

        const attacks = rows.map(row => ({
            id: row.id,
            type: row.attack_type,
            protocol: row.protocol,
            source: {
                city: row.source_city,
                country: row.source_country,
                lat: parseFloat(row.source_lat),
                lon: parseFloat(row.source_lon),
                ip: row.source_ip
            },
            target: {
                city: row.target_city,
                country: row.target_country,
                lat: parseFloat(row.target_lat),
                lon: parseFloat(row.target_lon),
                ip: row.target_ip
            },
            port: row.port,
            bandwidth: row.bandwidth_mbps,
            packetsPerSecond: row.packets_per_sec,
            duration: row.duration_ms,
            startTime: new Date(row.timestamp).getTime()
        }));

        res.json({ attacks });
    } catch (err) {
        console.error('API error:', err);
        res.status(500).json({ error: 'Database error' });
    }
});

// Statistics endpoint
app.get('/api/stats', async (req, res) => {
    try {
        const [stats] = await pool.query(`
            SELECT
                COUNT(*) as active_attacks,
                SUM(bandwidth_mbps) as total_bandwidth,
                COUNT(DISTINCT source_ip) as unique_sources,
                COUNT(DISTINCT target_ip) as unique_targets
            FROM ddos_attacks
            WHERE timestamp > DATE_SUB(NOW(), INTERVAL 5 MINUTE)
        `);

        res.json(stats[0]);
    } catch (err) {
        res.status(500).json({ error: 'Database error' });
    }
});

app.listen(3000, () => {
    console.log('API server running on http://localhost:3000');
});
```

**Install and run:**
```bash
npm install express cors mysql2
node api-server.js
```

### Frontend REST API Client

Create `api-client.js`:

```javascript
class APIClient {
    constructor(baseUrl) {
        this.baseUrl = baseUrl;
        this.lastFetch = 0;
    }

    async fetchAttacks(since = '1 MINUTE') {
        try {
            const response = await fetch(`${this.baseUrl}/api/attacks?since=${since}`);
            const data = await response.json();
            return data.attacks || [];
        } catch (error) {
            console.error('[API] Fetch error:', error);
            return [];
        }
    }

    async fetchStats() {
        try {
            const response = await fetch(`${this.baseUrl}/api/stats`);
            return await response.json();
        } catch (error) {
            console.error('[API] Stats error:', error);
            return null;
        }
    }

    startPolling(callback, interval = 5000) {
        setInterval(async () => {
            const attacks = await this.fetchAttacks('30 SECOND');
            callback(attacks);
        }, interval);
    }
}
```

Add to `index.html` before other scripts:
```html
<script src="api-client.js"></script>
```

Update `main.js`:
```javascript
// In DDoSVisualizationApp.setupWebSocket()
const apiUrl = 'http://localhost:3000';
const apiClient = new APIClient(apiUrl);

apiClient.startPolling((attacks) => {
    attacks.forEach(attack => {
        if (!this.attackData.activeAttacks.has(attack.id)) {
            this.attackData.addAttack(attack);
            this.attackVisualizer.addAttack(attack);
        }
    });
}, 5000);
```

---

## 3. Direct Database Connection

**Best for:** Server-side rendering, Node.js environments

### PostgreSQL Integration

```javascript
const { Pool } = require('pg');

const pool = new Pool({
    user: 'postgres',
    host: 'localhost',
    database: 'security_db',
    password: 'password',
    port: 5432,
});

async function getRecentAttacks() {
    const query = `
        SELECT * FROM ddos_attacks
        WHERE timestamp > NOW() - INTERVAL '5 minutes'
        ORDER BY timestamp DESC
    `;

    const result = await pool.query(query);
    return result.rows;
}

// Listen for new inserts (PostgreSQL LISTEN/NOTIFY)
const client = await pool.connect();
await client.query('LISTEN new_attack');

client.on('notification', (msg) => {
    const attack = JSON.parse(msg.payload);
    // Broadcast via WebSocket
    wss.clients.forEach(ws => {
        ws.send(JSON.stringify(attack));
    });
});
```

### MySQL Integration

```javascript
const mysql = require('mysql2/promise');

const connection = await mysql.createConnection({
    host: 'localhost',
    user: 'root',
    password: 'password',
    database: 'security_logs'
});

// Query with GeoIP lookup
const [attacks] = await connection.execute(`
    SELECT
        a.*,
        gs.city as source_city, gs.latitude as source_lat, gs.longitude as source_lon,
        gt.city as target_city, gt.latitude as target_lat, gt.longitude as target_lon
    FROM ddos_attacks a
    LEFT JOIN geoip gs ON INET_ATON(a.source_ip) BETWEEN gs.ip_start AND gs.ip_end
    LEFT JOIN geoip gt ON INET_ATON(a.target_ip) BETWEEN gt.ip_start AND gt.ip_end
    WHERE a.timestamp > DATE_SUB(NOW(), INTERVAL 5 MINUTE)
`);
```

---

## 4. SIEM Integrations

### Splunk Integration

**Option A: Splunk REST API**

```python
# splunk_connector.py
import splunklib.client as client
import splunklib.results as results
import json
from websocket_server import broadcast

service = client.connect(
    host='splunk.company.com',
    port=8089,
    username='admin',
    password='password'
)

# Real-time search
query = """
search index=firewall sourcetype=ddos_attack
| stats count, sum(bandwidth) as total_bandwidth by source_ip, dest_ip, attack_type
| lookup geoip source_ip AS ip OUTPUT city as source_city, lat as source_lat, lon as source_lon
| lookup geoip dest_ip AS ip OUTPUT city as dest_city, lat as dest_lat, lon as dest_lon
"""

job = service.jobs.create(query, earliest_time="-5m", latest_time="now")

while not job.is_done():
    time.sleep(1)

for result in results.ResultsReader(job.results()):
    attack = {
        'type': result['attack_type'],
        'source': {
            'ip': result['source_ip'],
            'city': result.get('source_city', 'Unknown'),
            'lat': float(result.get('source_lat', 0)),
            'lon': float(result.get('source_lon', 0))
        },
        'target': {
            'ip': result['dest_ip'],
            'city': result.get('dest_city', 'Unknown'),
            'lat': float(result.get('dest_lat', 0)),
            'lon': float(result.get('dest_lon', 0))
        },
        'bandwidth': int(result['total_bandwidth'])
    }
    broadcast(attack)
```

**Option B: Splunk HTTP Event Collector (HEC)**

Configure Splunk to forward events to your WebSocket server using a custom alert action.

### Elastic Stack (ELK) Integration

```javascript
// elasticsearch_connector.js
const { Client } = require('@elastic/elasticsearch');
const WebSocket = require('ws');

const client = new Client({ node: 'http://localhost:9200' });

async function streamAttacks(ws) {
    const result = await client.search({
        index: 'firewall-*',
        body: {
            query: {
                bool: {
                    must: [
                        { match: { event_type: 'ddos_attack' }},
                        { range: { '@timestamp': { gte: 'now-5m' }}}
                    ]
                }
            },
            sort: [{ '@timestamp': 'desc' }],
            size: 100
        }
    });

    result.hits.hits.forEach(hit => {
        const doc = hit._source;
        ws.send(JSON.stringify({
            type: doc.attack_type,
            protocol: doc.protocol,
            source: {
                ip: doc.source_ip,
                city: doc.source_geo.city,
                lat: doc.source_geo.location.lat,
                lon: doc.source_geo.location.lon
            },
            target: {
                ip: doc.dest_ip,
                city: doc.dest_geo.city,
                lat: doc.dest_geo.location.lat,
                lon: doc.dest_geo.location.lon
            },
            bandwidth: doc.bandwidth_mbps,
            port: doc.dest_port
        }));
    });
}

// Poll every 10 seconds
setInterval(() => {
    wss.clients.forEach(ws => {
        if (ws.readyState === WebSocket.OPEN) {
            streamAttacks(ws);
        }
    });
}, 10000);
```

### QRadar Integration

```python
# qradar_connector.py
import requests
import json

QRADAR_URL = 'https://qradar.company.com/api'
API_TOKEN = 'your-api-token'

headers = {
    'SEC': API_TOKEN,
    'Content-Type': 'application/json',
    'Version': '15.0'
}

# AQL Query
aql_query = """
SELECT
    sourceip, destinationip, sourceport, destinationport,
    category, magnitude, starttime, eventcount
FROM events
WHERE category = 13
AND starttime > LAST 5 MINUTES
"""

response = requests.post(
    f'{QRADAR_URL}/ariel/searches',
    headers=headers,
    json={'query_expression': aql_query}
)

search_id = response.json()['search_id']

# Poll for results
import time
while True:
    status = requests.get(
        f'{QRADAR_URL}/ariel/searches/{search_id}',
        headers=headers
    ).json()

    if status['status'] == 'COMPLETED':
        results = requests.get(
            f'{QRADAR_URL}/ariel/searches/{search_id}/results',
            headers=headers
        ).json()

        # Process and broadcast results
        break

    time.sleep(2)
```

---

## 5. File-Based Ingestion

**Best for:** Log files, batch processing, offline analysis

### JSON Log Files

```javascript
// file-watcher.js
const fs = require('fs');
const chokidar = require('chokidar');

const watcher = chokidar.watch('/var/log/ddos/*.json', {
    persistent: true
});

watcher.on('add', (path) => {
    const data = JSON.parse(fs.readFileSync(path, 'utf8'));

    // Process and broadcast
    broadcast({
        type: data.attack_type,
        source: {
            ip: data.src_ip,
            lat: data.src_lat,
            lon: data.src_lon,
            city: data.src_city,
            country: data.src_country
        },
        target: {
            ip: data.dst_ip,
            lat: data.dst_lat,
            lon: data.dst_lon,
            city: data.dst_city,
            country: data.dst_country
        },
        bandwidth: data.bandwidth_mbps,
        port: data.dst_port,
        protocol: data.protocol
    });
});
```

### CSV Processing

```javascript
const csv = require('csv-parser');
const fs = require('fs');

fs.createReadStream('attacks.csv')
    .pipe(csv())
    .on('data', (row) => {
        const attack = {
            type: row.attack_type,
            source: {
                ip: row.source_ip,
                city: row.source_city,
                lat: parseFloat(row.source_lat),
                lon: parseFloat(row.source_lon)
            },
            target: {
                ip: row.target_ip,
                city: row.target_city,
                lat: parseFloat(row.target_lat),
                lon: parseFloat(row.target_lon)
            },
            bandwidth: parseInt(row.bandwidth_mbps)
        };
        broadcast(attack);
    });
```

---

## 6. Message Queue Integration

**Best for:** High-volume, distributed systems

### Apache Kafka

```javascript
const { Kafka } = require('kafkajs');

const kafka = new Kafka({
    clientId: 'ddos-viz',
    brokers: ['localhost:9092']
});

const consumer = kafka.consumer({ groupId: 'viz-group' });

await consumer.connect();
await consumer.subscribe({ topic: 'ddos-attacks' });

await consumer.run({
    eachMessage: async ({ topic, partition, message }) => {
        const attack = JSON.parse(message.value.toString());

        // Broadcast to WebSocket clients
        wss.clients.forEach(client => {
            if (client.readyState === WebSocket.OPEN) {
                client.send(JSON.stringify(attack));
            }
        });
    },
});
```

### RabbitMQ

```javascript
const amqp = require('amqplib');

const connection = await amqp.connect('amqp://localhost');
const channel = await connection.createChannel();

await channel.assertQueue('ddos_attacks');

channel.consume('ddos_attacks', (msg) => {
    if (msg !== null) {
        const attack = JSON.parse(msg.content.toString());

        // Broadcast to clients
        broadcast(attack);

        channel.ack(msg);
    }
});
```

---

## Database Schema Example

```sql
CREATE TABLE ddos_attacks (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    attack_type ENUM('volumetric', 'protocol', 'application') NOT NULL,
    protocol VARCHAR(50),

    source_ip VARCHAR(45) NOT NULL,
    source_city VARCHAR(100),
    source_country VARCHAR(100),
    source_lat DECIMAL(10, 8),
    source_lon DECIMAL(11, 8),

    target_ip VARCHAR(45) NOT NULL,
    target_city VARCHAR(100),
    target_country VARCHAR(100),
    target_lat DECIMAL(10, 8),
    target_lon DECIMAL(11, 8),

    port INT,
    bandwidth_mbps INT,
    packets_per_sec BIGINT,
    duration_ms INT,

    timestamp TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    INDEX idx_timestamp (timestamp),
    INDEX idx_source_ip (source_ip),
    INDEX idx_target_ip (target_ip)
);
```

---

## GeoIP Lookup Integration

If your data doesn't include lat/lon, integrate MaxMind GeoIP:

```javascript
const maxmind = require('maxmind');

const cityLookup = await maxmind.open('./GeoLite2-City.mmdb');

function getLocation(ip) {
    const geo = cityLookup.get(ip);
    return {
        city: geo?.city?.names?.en || 'Unknown',
        country: geo?.country?.names?.en || 'Unknown',
        lat: geo?.location?.latitude || 0,
        lon: geo?.location?.longitude || 0
    };
}

// Use in your connector
const sourceGeo = getLocation(attack.source_ip);
const targetGeo = getLocation(attack.target_ip);
```

Download GeoLite2: https://dev.maxmind.com/geoip/geolite2-free-geolocation-data

---

## Quick Start Recommendations

1. **For Testing**: Use the REST API approach with a simple Express server
2. **For Production**: Use WebSocket with your SIEM's API
3. **For High Volume**: Use Kafka or RabbitMQ message queues
4. **For Existing Systems**: Connect via REST API or database queries

## Next Steps

1. Choose your integration method
2. Set up the backend connector (examples above)
3. Test with sample data
4. Connect your SIEM/database
5. Monitor performance and adjust polling intervals

Need help with a specific integration? Check the examples directory or reach out for support!
