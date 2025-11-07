# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

This is a 3D interactive DDoS attack visualization platform that displays network attack patterns on a WebGL-rendered globe. The application supports both simulated data (for demos) and real-time data integration via WebSocket, REST APIs, or direct database connections to SIEM platforms.

## Running the Application

### Frontend (Demo Mode - Simulated Data)
```bash
# Start web server
python3 -m http.server 8000

# Visit http://localhost:8000
```

### Backend Data Connector (Real Data)
```bash
# Install WebSocket dependency
npm install ws

# Run example connector (generates sample attacks)
node example-connector.js

# Visit http://localhost:8000/?ws=ws://localhost:8080
```

### Development Mode (Both)
```bash
# Runs both frontend server and WebSocket connector
npm run dev
```

## Architecture

### Component Hierarchy

The application follows a modular architecture with clear separation of concerns:

```
DDoSVisualizationApp (main.js)
├── Globe (globe.js)                    # 3D rendering, camera, lights, textures
├── AttackData (data.js)                # Data management, WebSocket, generation
├── AttackVisualizer (attacks.js)       # Attack arcs, particles, nodes
├── UIControls (controls.js)            # Event handlers, filters, stats UI
└── WebSocketManager (data.js)          # Real-time data connection
```

### Data Flow

1. **Data Input**:
   - **Demo Mode**: `AttackData.generateAttack()` creates simulated attacks every 2 seconds
   - **WebSocket Mode**: `WebSocketManager` receives attacks from external source via `?ws=` URL parameter
   - When WebSocket is connected, simulated generation is automatically disabled

2. **Data Processing**:
   - Attacks are added to `AttackData.activeAttacks` Map with unique IDs
   - Statistics are calculated (active attacks, bandwidth, unique IPs)
   - Expired attacks (based on duration) are automatically removed

3. **Visualization**:
   - `AttackVisualizer.addAttack()` creates Three.js objects:
     - Source/target nodes (pulsing spheres)
     - Attack arcs (curved lines via QuadraticBezierCurve3)
     - Particle systems (animated along arc curve)
   - All visualizations are added as children of `globe` mesh (not scene) so they rotate with the globe

4. **Rendering**:
   - Main animation loop in `main.js` calls `update()` on all components
   - Three.js renders scene with globe, attacks, atmosphere, city markers

### Coordinate System

**Critical**: The application uses spherical to Cartesian coordinate conversion consistently across all components:

```javascript
// Latitude/Longitude → 3D position (used in data.js, globe.js, attacks.js)
phi = (90 - lat) * (π / 180)
theta = (lon + 180) * (π / 180)
x = -radius * sin(phi) * cos(theta)
y = radius * cos(phi)
z = radius * sin(phi) * sin(theta)
```

This formula is used for:
- City marker placement (globe.js:432-437)
- Attack node positioning (data.js:184-191)
- Geographic grid lines (globe.js:119-218)

**Important**: All attack visualizations must be added to `globeMesh`, not `scene`, to rotate with the globe.

### Module Responsibilities

**data.js**:
- `CITIES`: 27 predefined city locations with lat/lon coordinates
- `ATTACK_TYPES`: Volumetric (red), Protocol (yellow), Application (green) with color codes
- `AttackData`: Manages active attacks, generates simulated data, tracks statistics
- `WebSocketManager`: Handles real-time connections with auto-reconnect
- `DataExporter`: JSON/CSV export functionality

**globe.js**:
- Creates Three.js scene, camera, renderer
- Loads NASA Blue Marble Earth textures from CDN
- Renders geographic grid (30° lat/lon intervals)
- Creates pulsing city markers at datacenter locations
- Handles mouse/touch controls (drag to rotate, wheel to zoom)

**attacks.js**:
- `AttackVisualizer`: Creates and animates attack visualizations
- Builds curved arcs using QuadraticBezierCurve3 between source/target
- Manages particle systems that flow along attack paths
- Implements filtering (by type, bandwidth threshold)
- Handles heatmap overlay for attack density

**controls.js**:
- `UIControls`: Binds UI elements to application state
- Manages attack type filters, animation speed, thresholds
- Handles node click detection for attack details panel
- Updates real-time statistics display

**main.js**:
- `DDoSVisualizationApp`: Application orchestrator and entry point
- Initializes all components in correct order
- Manages animation loop and timing
- Switches between simulated/WebSocket data modes
- Exposes debug helpers via `window.debugApp`

## WebSocket Data Format

External data sources must send attacks in this exact format:

```javascript
{
    type: "volumetric" | "protocol" | "application",
    protocol: "UDP Flood",
    source: {
        city: "New York",
        country: "USA",
        lat: 40.7128,
        lon: -74.0060,
        ip: "1.2.3.4"
    },
    target: {
        city: "London",
        country: "UK",
        lat: 51.5074,
        lon: -0.1278,
        ip: "5.6.7.8"
    },
    port: 80,
    bandwidth: 500,        // Mbps
    duration: 20000        // milliseconds (optional)
}
```

The frontend automatically adds `id`, `color`, `startTime` when receiving WebSocket data (main.js:106-130).

## Customization Points

### Adding New Cities
Edit `CITIES` array in `data.js`:
```javascript
{ name: "City Name", country: "Country", lat: 0.0, lon: 0.0 }
```
City markers are automatically created in `globe.js:addCityMarkers()`.

### Adjusting Performance
- `main.js:18`: `maxActiveAttacks = 20` - Maximum concurrent attacks
- `main.js:14`: `attackGenerationInterval = 2000` - Demo mode generation rate (ms)
- `data.js:51-66`: Attack bandwidth ranges per type
- `attacks.js:202`: Particle animation speed

### Changing Colors
- `data.js:47-68`: `ATTACK_TYPES` color codes (hex)
- `globe.js:134-187`: Grid line opacity
- `styles.css:48-90`: UI panel styling

## Integration with External Systems

See `INTEGRATION_GUIDE.md` for connecting to:
- MySQL/PostgreSQL databases
- Splunk (REST API or SDK)
- Elasticsearch/ELK Stack
- QRadar (AQL queries)
- Kafka/RabbitMQ message queues
- Log files (JSON/CSV)

The `example-connector.js` provides a working WebSocket server template with examples for each integration type.

## Browser Console Debugging

The application exposes debug helpers via `window.debugApp`:
- `debugApp.generateAttack()`: Create single attack (demo mode only)
- `debugApp.generateMassive(n)`: Create n attacks at once
- `debugApp.clearAttacks()`: Remove all active attacks
- `debugApp.getStats()`: View current statistics
- `debugApp.setMaxAttacks(n)`: Adjust concurrent attack limit

All components log to console with prefixes: `[App]`, `[Globe]`, `[WebSocket]`, etc.

## Important Technical Notes

### Three.js Version
Uses Three.js r128 from CDN (index.html:141). Code uses modern BufferGeometry API (not deprecated Geometry).

### Parent-Child Relationships
- Globe mesh contains: city markers, grid lines, attack visualizations
- Scene contains: globe, atmosphere, starfield
- This ensures attacks rotate with the globe when user drags

### Attack Lifecycle
1. Created: `AttackData.generateAttack()` or WebSocket receive
2. Added: `attackData.addAttack()` → `attackVisualizer.addAttack()`
3. Animated: `attackVisualizer.update()` called every frame
4. Expired: Removed when `Date.now() - startTime > duration`
5. Cleaned: `main.js:cleanupExpiredAttacks()` removes visualizations

### WebSocket Auto-Switching
When `?ws=` parameter is detected:
- `useWebSocketData = true` disables simulated attacks (main.js:133)
- Connection attempts auto-reconnect 5 times with 3s delay (data.js:288-297)
- Incoming attacks are validated and enriched with color/ID/startTime

## Security Context

This tool is designed for authorized security operations:
- SOC (Security Operations Center) monitoring
- Security research and education
- Network defense visualization
- CTF and security training

Not intended for malicious use or unauthorized network testing.
