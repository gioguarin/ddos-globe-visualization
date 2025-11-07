# Quick Start Guide - Real Data Integration

Get your DDoS Globe Visualization connected to real data in under 5 minutes!

## Option 1: Test with Sample WebSocket Server (Fastest)

### Step 1: Install Node.js dependencies

```bash
cd /Users/gguarin/SOCC_ddos_globe
npm install ws
```

### Step 2: Start the example connector

```bash
node example-connector.js
```

You'll see:
```
[WebSocket] Server started on ws://localhost:8080
[Sample] Generating test attacks every 3 seconds...
```

### Step 3: Open the visualization

In your browser, navigate to:
```
http://localhost:8000/?ws=ws://localhost:8080
```

Or start a web server if needed:
```bash
# In a new terminal
python3 -m http.server 8000
```

**That's it!** You should now see real-time attacks coming from the WebSocket server.

---

## Option 2: Connect to Your Database

### MySQL/MariaDB Example

1. **Edit `example-connector.js`** - Find the `connectToDatabase()` function and uncomment:

```javascript
async function connectToDatabase() {
    const mysql = require('mysql2/promise');

    const connection = await mysql.createConnection({
        host: 'your-database-host',
        user: 'your_username',
        password: 'your_password',
        database: 'your_database'
    });

    setInterval(async () => {
        const [rows] = await connection.execute(`
            SELECT
                attack_type,
                protocol,
                source_ip, source_city, source_country, source_lat, source_lon,
                target_ip, target_city, target_country, target_lat, target_lon,
                port, bandwidth_mbps, timestamp
            FROM ddos_attacks
            WHERE timestamp > DATE_SUB(NOW(), INTERVAL 30 SECOND)
        `);

        rows.forEach(row => {
            const attack = {
                type: row.attack_type,
                protocol: row.protocol,
                source: {
                    ip: row.source_ip,
                    city: row.source_city,
                    country: row.source_country,
                    lat: row.source_lat,
                    lon: row.source_lon
                },
                target: {
                    ip: row.target_ip,
                    city: row.target_city,
                    country: row.target_country,
                    lat: row.target_lat,
                    lon: row.target_lon
                },
                port: row.port,
                bandwidth: row.bandwidth_mbps,
                duration: 20000
            };
            broadcast(attack);
        });
    }, 5000); // Check every 5 seconds
}
```

2. **Install MySQL dependency:**
```bash
npm install mysql2
```

3. **Comment out the sample generator** in the `main()` function

4. **Restart the connector:**
```bash
node example-connector.js
```

### PostgreSQL Example

Replace MySQL code with:

```javascript
const { Pool } = require('pg');

const pool = new Pool({
    host: 'your-postgres-host',
    user: 'your_username',
    password: 'your_password',
    database: 'your_database',
    port: 5432
});

setInterval(async () => {
    const result = await pool.query(`
        SELECT * FROM ddos_attacks
        WHERE timestamp > NOW() - INTERVAL '30 seconds'
    `);

    result.rows.forEach(row => {
        const attack = formatAttack(row);
        broadcast(attack);
    });
}, 5000);
```

Install dependency:
```bash
npm install pg
```

---

## Option 3: Connect to Splunk

### Step 1: Install Splunk SDK

```bash
npm install splunk-sdk
```

### Step 2: Create `splunk-connector.js`:

```javascript
const splunk = require('splunk-sdk');
const WebSocket = require('ws');

const service = new splunk.Service({
    username: "admin",
    password: "your-password",
    host: "splunk.yourcompany.com",
    port: 8089
});

service.login((err, success) => {
    if (err) {
        console.error("Login failed:", err);
        return;
    }

    console.log("Connected to Splunk");

    // Create WebSocket server
    const wss = new WebSocket.Server({ port: 8080 });

    // Real-time search
    setInterval(() => {
        const query = `search index=firewall sourcetype=ddos_attack earliest=-1m
            | table _time, attack_type, src_ip, src_city, src_lat, src_lon,
                     dest_ip, dest_city, dest_lat, dest_lon, bandwidth_mbps, dest_port`;

        service.jobs.create(query, (err, job) => {
            if (err) return;

            job.fetch((err) => {
                if (err) return;

                job.results({}, (err, results) => {
                    if (err) return;

                    results.rows.forEach(row => {
                        const attack = {
                            type: row[1],
                            source: {
                                ip: row[2],
                                city: row[3],
                                lat: parseFloat(row[4]),
                                lon: parseFloat(row[5])
                            },
                            target: {
                                ip: row[6],
                                city: row[7],
                                lat: parseFloat(row[8]),
                                lon: parseFloat(row[9])
                            },
                            bandwidth: parseInt(row[10]),
                            port: parseInt(row[11])
                        };

                        // Broadcast to all clients
                        wss.clients.forEach(client => {
                            if (client.readyState === WebSocket.OPEN) {
                                client.send(JSON.stringify(attack));
                            }
                        });
                    });
                });
            });
        });
    }, 10000); // Every 10 seconds
});
```

### Step 3: Run it

```bash
node splunk-connector.js
```

---

## Option 4: Connect to Elasticsearch/ELK

### Step 1: Install Elasticsearch client

```bash
npm install @elastic/elasticsearch
```

### Step 2: Edit `example-connector.js` - uncomment `connectToSIEM()`:

```javascript
async function connectToSIEM() {
    const { Client } = require('@elastic/elasticsearch');

    const client = new Client({
        node: 'https://your-elasticsearch:9200',
        auth: {
            username: 'elastic',
            password: 'your-password'
        }
    });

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
                size: 50,
                sort: [{ '@timestamp': 'desc' }]
            }
        });

        result.hits.hits.forEach(hit => {
            const doc = hit._source;
            const attack = {
                type: doc.attack_type,
                protocol: doc.protocol,
                source: {
                    ip: doc.source_ip,
                    city: doc.source_geo?.city_name,
                    country: doc.source_geo?.country_name,
                    lat: doc.source_geo?.location?.lat || 0,
                    lon: doc.source_geo?.location?.lon || 0
                },
                target: {
                    ip: doc.destination_ip,
                    city: doc.destination_geo?.city_name,
                    country: doc.destination_geo?.country_name,
                    lat: doc.destination_geo?.location?.lat || 0,
                    lon: doc.destination_geo?.location?.lon || 0
                },
                port: doc.destination_port,
                bandwidth: doc.bandwidth_mbps
            };
            broadcast(attack);
        });
    }, 5000);
}
```

---

## Required Data Format

Your data source must provide attacks in this format:

```javascript
{
    "type": "volumetric",        // or "protocol" or "application"
    "protocol": "UDP Flood",
    "source": {
        "ip": "1.2.3.4",
        "city": "New York",
        "country": "USA",
        "lat": 40.7128,
        "lon": -74.0060
    },
    "target": {
        "ip": "5.6.7.8",
        "city": "London",
        "country": "UK",
        "lat": 51.5074,
        "lon": -0.1278
    },
    "port": 80,
    "bandwidth": 500,            // in Mbps
    "duration": 20000            // in milliseconds (optional)
}
```

### If you don't have lat/lon coordinates

Use MaxMind GeoIP2 database:

```bash
npm install maxmind
```

Download the database:
```bash
# Sign up at https://dev.maxmind.com/geoip/geolite2-free-geolocation-data
# Download GeoLite2-City.mmdb
```

Add GeoIP lookup:

```javascript
const maxmind = require('maxmind');
const cityLookup = await maxmind.open('./GeoLite2-City.mmdb');

function getGeoLocation(ip) {
    const geo = cityLookup.get(ip);
    return {
        city: geo?.city?.names?.en || 'Unknown',
        country: geo?.country?.names?.en || 'Unknown',
        lat: geo?.location?.latitude || 0,
        lon: geo?.location?.longitude || 0
    };
}

// Use it:
const sourceGeo = getGeoLocation(attackData.source_ip);
const targetGeo = getGeoLocation(attackData.target_ip);
```

---

## Database Schema Reference

If you're creating a new table:

```sql
CREATE TABLE ddos_attacks (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    attack_type ENUM('volumetric', 'protocol', 'application'),
    protocol VARCHAR(50),

    source_ip VARCHAR(45),
    source_city VARCHAR(100),
    source_country VARCHAR(100),
    source_lat DECIMAL(10, 8),
    source_lon DECIMAL(11, 8),

    target_ip VARCHAR(45),
    target_city VARCHAR(100),
    target_country VARCHAR(100),
    target_lat DECIMAL(10, 8),
    target_lon DECIMAL(11, 8),

    port INT,
    bandwidth_mbps INT,
    packets_per_sec BIGINT,
    duration_ms INT,

    timestamp TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_timestamp (timestamp)
);
```

---

## Troubleshooting

### WebSocket won't connect

1. Check if the WebSocket server is running:
```bash
curl http://localhost:8080
```

2. Check browser console for errors (F12)

3. Make sure URL includes `?ws=` parameter:
```
http://localhost:8000/?ws=ws://localhost:8080
```

### No attacks appearing

1. Check WebSocket connection in browser console:
```javascript
// Should see:
[WebSocket] Connecting to ws://localhost:8080...
[WebSocket] Connected successfully
```

2. Verify data format matches expected format (see above)

3. Check database query is returning rows

### Database connection errors

1. Verify credentials and host
2. Check firewall rules
3. Ensure database user has SELECT permissions
4. Test connection with mysql/psql CLI first

---

## Performance Tips

1. **Limit query results:** Don't fetch more than 100 attacks at once
2. **Adjust polling interval:** 5-10 seconds is usually sufficient
3. **Use indexes:** Ensure timestamp columns are indexed
4. **Filter by time:** Only query recent attacks (last 1-5 minutes)

---

## Next Steps

Once you have data flowing:

1. Customize city locations in `data.js` to match your infrastructure
2. Adjust colors/animations in `attacks.js`
3. Add custom filters for your attack types
4. Set up alerting for high-bandwidth attacks

For more detailed integration examples, see `INTEGRATION_GUIDE.md`
