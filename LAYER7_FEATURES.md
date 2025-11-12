# Layer 7 (Application Layer) Attack Visualization

This document describes the Layer 7 attack visualization features implemented in the DDoS Globe Visualization platform.

## Overview

Layer 7 attacks target the application layer of the OSI model, focusing on overwhelming web servers, APIs, and application resources rather than consuming network bandwidth. This implementation provides specialized visualization and tracking for these sophisticated attacks.

## Visual Distinctions

Layer 7 attacks are visually distinct from volumetric and protocol attacks:

### 1. **Dashed Arc Lines** (attacks.js:95-109)
- **Layer 7**: Uses `LineDashedMaterial` with dashed lines (dash: 3, gap: 2)
- **Other attacks**: Use solid `LineBasicMaterial`
- **Rationale**: Dashed lines represent the request/response nature of application-layer attacks

### 2. **Particle System** (attacks.js:125-177)
- **Particle Count**: 50 particles (vs 30 for other attacks)
- **Particle Size**: Smaller (1-3 units vs 2-5 units)
- **Particle Speed**: 1.5x faster to represent rapid request rates
- **Opacity**: 0.9 (vs 0.8) for better visibility of individual requests

### 3. **Color Coding**
- **Layer 7**: Green (#4caf50)
- **Volumetric**: Red (#ff5252)
- **Protocol**: Yellow (#ffc107)

## Layer 7 Specific Data

Each Layer 7 attack includes the following additional properties (data.js:182-202):

```javascript
layer7: {
    requestsPerSecond: 100-100000,     // HTTP/HTTPS request rate
    targetResource: "/path/to/resource", // Targeted URL endpoint
    httpMethod: "GET|POST|PUT|...",     // HTTP method used
    userAgent: "...",                   // Client User-Agent string
    connectionCount: 1000-11000,        // Concurrent connections
    avgResponseTime: 100-5100ms,        // Server response latency
    errorRate: 20-100%,                 // HTTP error rate (4xx, 5xx)
    payloadSize: 1000-101000 bytes      // Request payload size
}
```

## Attack Protocols

Layer 7 attacks support 13 different attack types (data.js:64-78):

1. **HTTP Flood** - High volume of HTTP requests
2. **HTTPS Flood** - Encrypted HTTP request flood
3. **Slowloris** - Slow connection exhaustion
4. **Slow POST** - Incomplete POST request attack
5. **Slow Read** - Slow response reading attack
6. **HTTP GET Flood** - GET request flood
7. **HTTP POST Flood** - POST request flood
8. **SSL Renegotiation** - SSL/TLS handshake abuse
9. **DNS Query Flood** - DNS application layer flood
10. **RUDY (R-U-Dead-Yet)** - Slow form submission attack
11. **Sockstress** - TCP state exhaustion
12. **WordPress XML-RPC** - WordPress-specific attack
13. **API Abuse** - REST/GraphQL API exhaustion

## Targeted Resources

Common attack targets include (data.js:83-93):
- `/login` - Authentication endpoints
- `/api/search` - Search functionality
- `/checkout` - E-commerce payment flows
- `/upload` - File upload handlers
- `/admin` - Administrative interfaces
- `/api/data` - Data retrieval endpoints
- `/graphql` - GraphQL endpoints
- `/wp-xmlrpc.php` - WordPress XML-RPC
- `/api/v1/users` - User management APIs
- `/` - Homepage/root

## HTTP Methods

Attacks can use any standard HTTP method (data.js:95):
- GET, POST, PUT, DELETE, HEAD, OPTIONS

## User Agents

Simulated user agents include (data.js:96-101):
- Legitimate browsers (Mozilla/5.0)
- Command-line tools (curl, wget)
- Programming libraries (python-requests, Go-http-client)
- Bot/crawler signatures

## Detail Panel (controls.js:301-340)

When clicking on a Layer 7 attack node, the detail panel displays:

### Standard Attack Info
- Attack ID
- Type (Application/Layer 7)
- Protocol (e.g., "HTTP Flood")
- Source/Target cities and IPs
- Port number
- Bandwidth (Mbps)
- Packets per second

### Layer 7 Specific Section
- **Requests/sec**: HTTP request rate
- **HTTP Method**: GET, POST, etc.
- **Target Resource**: URL path being attacked
- **User Agent**: Client identification string
- **Connections**: Number of concurrent connections
- **Avg Response Time**: Server latency in milliseconds
- **Error Rate**: Percentage of failed requests (color-coded: red >50%, yellow ≤50%)
- **Payload Size**: Request body size in KB

## Statistics Tracking (data.js:243-263)

The statistics panel tracks Layer 7 specific metrics:

### Real-Time Metrics
- **Layer 7 Attacks**: Count of active application-layer attacks
- **Total Requests/sec**: Sum of all Layer 7 request rates

These are updated every second and displayed in a dedicated section with green highlighting.

## Bandwidth Characteristics

Layer 7 attacks have different bandwidth profiles (data.js:79-80):
- **Min Bandwidth**: 1 Mbps (much lower than volumetric)
- **Max Bandwidth**: 500 Mbps (moderate network impact)
- **Request Rate**: 100-100,000 requests per second

**Why lower bandwidth?** Layer 7 attacks focus on resource exhaustion (CPU, memory, database connections) rather than saturating network links. Even low-bandwidth attacks can be devastating if they target expensive application operations.

## WebSocket Integration

External systems can send Layer 7 attack data via WebSocket with this format:

```javascript
{
    type: "application",
    protocol: "HTTP Flood",
    source: {
        city: "Moscow",
        country: "Russia",
        lat: 55.7558,
        lon: 37.6173,
        ip: "1.2.3.4"
    },
    target: {
        city: "New York",
        country: "USA",
        lat: 40.7128,
        lon: -74.0060,
        ip: "5.6.7.8"
    },
    port: 443,
    bandwidth: 150,
    duration: 20000,

    // Layer 7 specific fields (optional)
    layer7: {
        requestsPerSecond: 25000,
        targetResource: "/api/search",
        httpMethod: "POST",
        userAgent: "python-requests/2.25.1",
        connectionCount: 5000,
        avgResponseTime: 2500,
        errorRate: 75,
        payloadSize: 50000
    }
}
```

If `layer7` data is not provided, the system will auto-generate it for demo purposes.

## File Locations

### Core Implementation
- `data.js:61-103` - Attack type definitions and Layer 7 properties
- `data.js:182-202` - Layer 7 data generation
- `data.js:243-274` - Statistics tracking

### Visualization
- `attacks.js:71-122` - Dashed arc rendering
- `attacks.js:125-177` - Enhanced particle system

### UI
- `index.html:46-55` - Layer 7 statistics panel
- `controls.js:151-164` - Statistics display
- `controls.js:301-351` - Attack detail panel with Layer 7 section

## Testing

### Demo Mode
```bash
python3 -m http.server 8000
# Visit http://localhost:8000
```

The application will automatically generate simulated Layer 7 attacks with realistic HTTP characteristics.

### WebSocket Mode
```bash
node example-connector.js
# Visit http://localhost:8000/?ws=ws://localhost:8080
```

Send custom Layer 7 attack data via WebSocket.

## Browser Console Helpers

Debug Layer 7 attacks using:

```javascript
// Generate a Layer 7 attack
debugApp.generateAttack();

// Check if it's Layer 7
let attacks = debugApp.getStats();
console.log('Layer 7 attacks:', attacks.layer7Attacks);

// View all active attacks
let active = debugApp.attackData.getActiveAttacks();
let layer7 = active.filter(a => a.type === 'application');
console.log(layer7);
```

## Color Legend

Look for **green** elements on the visualization:
- Green arcs with dashed lines = Layer 7 attacks
- Green "Layer 7 Details" section in attack panel
- Green statistics labels in the stats panel

## Performance Considerations

- Layer 7 attacks use 50 particles (vs 30) but smaller size, maintaining similar performance
- Dashed line rendering has minimal performance impact
- Statistics calculation includes Layer 7 aggregation with O(n) complexity

## Future Enhancements

Potential additions:
1. HTTP response code distribution (200, 403, 500, etc.)
2. Geographic heatmap specifically for Layer 7 targets
3. Timeline view of Layer 7 attack patterns
4. Bot signature detection scoring
5. Web Application Firewall (WAF) rule suggestions
6. Real-time threat intelligence integration
