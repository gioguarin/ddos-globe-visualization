# DDoS Attack Visualization Platform

A real-time, 3D interactive globe visualization system for displaying network attack patterns using WebGL and Three.js. Features advanced Layer 7 attack analysis, dynamic arc sizing, and live attack vector feeds.

![Version](https://img.shields.io/badge/version-2.0-blue)
![Three.js](https://img.shields.io/badge/Three.js-r128-green)
![WebGL](https://img.shields.io/badge/WebGL-2.0-orange)

## Features

### Core Visualization
- **3D rotating Earth globe** with realistic NASA Blue Marble textures
- **2D flat map view** with Mercator projection (toggle with 🗺️ button or V key)
- **Geographic accuracy** with proper lat/lon coordinate mapping in both views
- **Optional satellite constellation** with ~4,500+ orbiting satellites (Starlink-like, disabled by default)
- **Realistic orbital mechanics** with proper inclinations (53°, 70°) and altitudes (340-570km)
- **City markers** showing datacenter locations (33 major cities worldwide)
- **Wireframe grid** aligned with geographic coordinates (30° intervals)
- **Dynamic attack arcs** with bandwidth-based thickness and pulsing effects
- **Particle streams** animated along attack paths (50 particles for Layer 7, 30 for others)

### Attack Analysis
- **Layer 7 (Application Layer) attacks** with specialized visualization:
  - HTTP/HTTPS Flood, Slowloris, Slow POST, RUDY, API Abuse
  - Displays HTTP method, target resource, request rate, error rate
  - User agent tracking and connection count metrics
- **Color-coded attack types**:
  - 🔴 Red (Volumetric): UDP/ICMP floods, DNS/NTP amplification
  - 🟡 Yellow (Protocol): SYN floods, ACK floods, fragmentation attacks
  - 🟢 Green (Application/Layer 7): HTTP floods, Slowloris, DNS query floods
- **Bandwidth-scaled arcs**: Thickness represents attack intensity (1-10x scale)
- **Pulsing effect**: Large attacks (>1000 Mbps) pulse to draw attention

### Live Attack Log
- **Real-time scrolling feed** updating 2x per second
- **Attack vector display**: Protocol badge → Source → Target:Port
- **Layer 7 details**: HTTP method, target resource, requests/second
- **Color-coded bandwidth**: Grey (<500), Yellow (500-2000), Red (>2000 Mbps)
- **Smooth animations**: Slide-in for new attacks, fade-out for expired
- **No flashing**: DOM diffing ensures smooth updates

### Interactive Features
- **Real-time statistics** dashboard with Layer 7 specific metrics
- **Interactive filtering** by attack type and bandwidth threshold
- **Click-to-inspect** attack details panel with copy-to-clipboard
- **Heatmap overlay** for attack density visualization
- **Satellite controls**: Toggle visibility, show orbit paths (speed tied to animation speed)
- **Unified animation speed**: Single slider controls both attacks and satellites (0.1x-3.0x)
- **Data export** (JSON/CSV) with full attack vectors
- **WebSocket support** for live data feeds from SIEM platforms
- **2D map mode**: Toggle between 3D globe and flat Mercator projection with detailed continents

### Quick Win Features ⚡
- **🗺️ 2D/3D view toggle** - Switch between flat map and globe (Keyboard: V)
- **🎨 Dark/Light theme toggle** - Switch between themes (Keyboard: T)
- **⛶ Fullscreen mode** - Immersive viewing experience (Keyboard: F)
- **📷 Screenshot capture** - Export high-quality PNG images (Keyboard: S)
- **🔊 Sound effects** - Procedural audio for attacks (Keyboard: M)
- **📊 FPS counter** - Real-time performance monitoring
- **⌨️ Keyboard shortcuts** - Quick access to all features (Press H for help)
- **🔗 URL state saving** - Share configurations via URL
- **📋 Copy attack details** - One-click clipboard export

## Quick Start

### Option 1: Demo Mode (Simulated Data)
```bash
# Start web server
python3 -m http.server 8000

# Visit in browser
open http://localhost:8000
```

The application will automatically generate realistic DDoS attacks including Layer 7 application attacks.

### Option 2: Real Data Integration (WebSocket)
```bash
# Install dependencies
npm install ws

# Start the example connector (generates sample attacks)
node example-connector.js

# In another terminal, start web server
python3 -m http.server 8000

# Visit with WebSocket parameter
open http://localhost:8000/?ws=ws://localhost:8080
```

### Option 3: Connect Your SIEM/Database

See **[INTEGRATION_GUIDE.md](INTEGRATION_GUIDE.md)** for comprehensive integration documentation with:
- MySQL/PostgreSQL databases
- Splunk (REST API or SDK)
- Elasticsearch/ELK Stack
- QRadar (AQL queries)
- Kafka/RabbitMQ message queues
- Log files (JSON/CSV)

## Usage

### Basic Controls

- **Rotate Globe**: Click and drag
- **Zoom**: Mouse wheel
- **Select Attack**: Click on any pulsing node
- **Reset View**: Click "Reset View" button
- **Pause/Resume**: Control attack generation
- **Export Data**: Download active attacks as JSON or CSV

### Visual Indicators

#### Arc Visualization
- **Thin arcs**: Small attacks (<500 Mbps)
- **Medium arcs**: Moderate attacks (500-2500 Mbps)
- **Thick arcs**: Large attacks (>2500 Mbps)
- **Pulsing arcs**: Critical attacks (>1000 Mbps)
- **Dashed lines**: Layer 7 application attacks (previously used, now tubes)

#### Attack Log
Each entry shows:
```
Attack #42              [ACTIVE] 1m 30s
[HTTP Flood]  1250 Mbps
Beijing → San Francisco:443
POST /login | 2,500 req/s
```

### Filters

- **Attack Type Toggles**: Enable/disable Volumetric, Protocol, Application
- **Bandwidth Threshold**: Filter attacks below specified Mbps (0-1000)
- **Animation Speed**: Adjust particle speed (0.1x - 3.0x)
- **View Options**: Heatmap, auto-rotate, city markers, labels

### WebSocket Integration

To connect to a live data feed:
```
http://localhost:8000/?ws=ws://your-server:port
```

#### Basic Attack Format
```json
{
  "type": "volumetric|protocol|application",
  "protocol": "UDP Flood",
  "source": {
    "city": "New York",
    "country": "USA",
    "lat": 40.7128,
    "lon": -74.0060,
    "ip": "1.2.3.4"
  },
  "target": {
    "city": "London",
    "country": "UK",
    "lat": 51.5074,
    "lon": -0.1278,
    "ip": "5.6.7.8"
  },
  "port": 80,
  "bandwidth": 500,
  "duration": 20000
}
```

#### Layer 7 Attack Format (Optional)
```json
{
  "type": "application",
  "protocol": "HTTP Flood",
  "source": { "city": "Moscow", "country": "Russia", "lat": 55.76, "lon": 37.62, "ip": "1.2.3.4" },
  "target": { "city": "New York", "country": "USA", "lat": 40.71, "lon": -74.01, "ip": "5.6.7.8" },
  "port": 443,
  "bandwidth": 150,
  "duration": 20000,
  "layer7": {
    "requestsPerSecond": 25000,
    "targetResource": "/api/search",
    "httpMethod": "POST",
    "userAgent": "python-requests/2.25.1",
    "connectionCount": 5000,
    "avgResponseTime": 2500,
    "errorRate": 75,
    "payloadSize": 50000
  }
}
```

If `layer7` data is not provided, the system auto-generates it for application attacks.

## City Locations

The platform includes 33 cities across 6 continents:

### North America (5)
- New York, Los Angeles, Chicago, Toronto, Mexico City

### Europe (6)
- London, Paris, Berlin, Moscow, St Petersburg, Amsterdam, Stockholm

### Asia (12)
- Tokyo, Beijing, Shanghai, Shenzhen, Guangzhou, Hong Kong, Pyongyang, Seoul, Singapore, Mumbai, Bangalore, Dubai

### Oceania (2)
- Sydney, Melbourne

### South America (2)
- São Paulo, Buenos Aires

### Africa (5)
- Lagos, Abuja, Victoria (Seychelles), Johannesburg, Cairo

Cities from regions known for DDoS activity (Russia, China, North Korea, Nigeria, Seychelles) are included for realistic threat modeling.

## Browser Console Commands

Access debug helpers via `window.debugApp`:

```javascript
// Generate a single attack
debugApp.generateAttack()

// Generate multiple attacks
debugApp.generateMassive(20)

// Get current statistics
debugApp.getStats()

// Clear all attacks
debugApp.clearAttacks()

// Set maximum active attacks
debugApp.setMaxAttacks(50)

// Inspect Layer 7 attacks
debugApp.attackData.getActiveAttacks()
  .filter(a => a.type === 'application')
  .forEach(a => console.log(a.layer7))
```

## Documentation

- **[CLAUDE.md](CLAUDE.md)**: Project architecture and development guide
- **[INTEGRATION_GUIDE.md](INTEGRATION_GUIDE.md)**: SIEM/database integration
- **[LAYER7_FEATURES.md](LAYER7_FEATURES.md)**: Layer 7 attack visualization
- **[ATTACK_VISUALIZATION_ENHANCEMENTS.md](ATTACK_VISUALIZATION_ENHANCEMENTS.md)**: Arc sizing and live log features
- **[2D_MAP_GUIDE.md](2D_MAP_GUIDE.md)**: 2D flat map view with Mercator projection
- **[SATELLITE_GUIDE.md](SATELLITE_GUIDE.md)**: Satellite constellation system documentation

## Browser Requirements

- Modern browser with WebGL 2.0 support
- Recommended: Chrome 90+, Firefox 88+, Safari 14+, Edge 90+
- Minimum 4GB RAM for smooth performance with 20+ concurrent attacks

## Project Structure

```
ddos-globe-visualization/
├── index.html              # Main HTML structure
├── styles.css              # Dark theme styling with log animations
├── data.js                 # Attack data generator, GeoIP mapping, Layer 7 data
├── globe.js                # 3D globe rendering (Three.js)
├── attacks.js              # Attack visualization with dynamic arcs
├── controls.js             # UI controls, event handlers, live log
├── main.js                 # Application orchestration
├── example-connector.js    # WebSocket server example
├── README.md               # This file
├── CLAUDE.md               # Architecture documentation
├── INTEGRATION_GUIDE.md    # SIEM integration guide
├── LAYER7_FEATURES.md      # Layer 7 documentation
└── ATTACK_VISUALIZATION_ENHANCEMENTS.md  # Arc/log features
```

## Customization

### Adjust Attack Generation Rate
Edit `main.js`:
```javascript
this.attackGenerationInterval = 2000; // milliseconds (2 seconds)
```

### Adjust Maximum Active Attacks
Edit `main.js`:
```javascript
this.maxActiveAttacks = 20; // concurrent attacks
```

### Add More Cities
Edit `data.js` and add to `CITIES` array:
```javascript
{ name: "City Name", country: "Country", lat: 0.0, lon: 0.0 }
```

### Modify Arc Height Formula
Edit `attacks.js` (lines 75-79):
```javascript
const baseHeight = distance * 0.5;
const extraHeight = Math.min(distance * 0.2, this.globeRadius * 0.3);
const arcHeight = baseHeight + extraHeight;
```

### Customize Layer 7 Protocols
Edit `data.js` ATTACK_TYPES.application:
```javascript
protocols: ["HTTP Flood", "Slowloris", /* add more */],
targetResources: ["/login", "/api/search", /* add more */]
```

## Performance Optimization

### For Lower-End Hardware
```javascript
// Reduce active attacks
debugApp.setMaxAttacks(10)

// Disable heatmap
document.getElementById('show-heatmap').checked = false

// Reduce animation speed
document.getElementById('speed-slider').value = 0.5
```

### For High-End Hardware
```javascript
// Increase concurrent attacks
debugApp.setMaxAttacks(50)

// Faster animations
document.getElementById('speed-slider').value = 2.0
```

## Troubleshooting

### Blank Screen
1. Check browser console for errors (F12)
2. Ensure all files are in the same directory
3. Use a web server (not file:// protocol)
4. Clear browser cache (Ctrl+Shift+Del)

### Performance Issues
1. Reduce maximum active attacks: `debugApp.setMaxAttacks(10)`
2. Disable heatmap overlay
3. Reduce animation speed slider
4. Close other browser tabs
5. Update graphics drivers

### WebGL Errors
- Update graphics drivers
- Try a different browser
- Check WebGL support: https://get.webgl.org/
- Enable hardware acceleration in browser settings

### Attack Log Flashing (Fixed in v2.0)
- Now uses DOM diffing instead of innerHTML replacement
- Smooth animations with no flashing

### Arcs Clipping Through Earth (Fixed in v2.0)
- Arc height formula improved: `baseHeight * 0.5 + extraHeight`
- Long-distance arcs now properly clear the globe

## Security Context

This tool is designed for **authorized security operations**:
- ✅ SOC (Security Operations Center) monitoring
- ✅ Security research and education
- ✅ Network defense visualization
- ✅ CTF competitions and security training
- ✅ Pentesting engagements with authorization
- ❌ Not for malicious use or unauthorized network testing

## Technical Specifications

### Performance Metrics
- **Rendering**: 60 FPS (WebGL accelerated)
- **Attack Log**: 2 updates/second (500ms interval)
- **Statistics**: 1 update/second (1000ms interval)
- **Max Vertices**: ~12,800 (20 attacks × 640 vertices per tube arc)

### Arc Geometry
- **Tube Segments**: 50-80 (80 for Layer 7)
- **Radial Segments**: 8
- **Thickness Range**: 0.3-3.0 units (based on bandwidth)
- **Opacity Range**: 0.4-0.8 (based on bandwidth)

### Memory Management
- **Log Entries**: Limited to 20 most recent
- **Expired Attacks**: Kept for 5 seconds, then removed
- **Auto-cleanup**: Geometries disposed on attack expiration

## Version History

### v2.0 (Current)
- ✨ Layer 7 attack visualization with HTTP details
- 📊 Dynamic arc thickness based on bandwidth
- 📝 Live attack log with attack vectors
- 🔧 Fixed arc clipping through Earth
- 🎨 Eliminated log flashing with DOM diffing
- 🌍 Added 6 new cities (33 total)
- ⚡ Pulsing effect for large attacks

### v1.0
- Initial release with basic attack visualization

## License

Created for educational and defensive security purposes.

## Contributing

This project is designed for security operations and education. When contributing:
- Follow the existing code structure in CLAUDE.md
- Test with multiple browsers
- Document new features thoroughly
- Maintain performance standards

## Support

For issues or questions:
1. Check browser console (F12) for error messages
2. Review troubleshooting section above
3. Consult documentation files (CLAUDE.md, LAYER7_FEATURES.md)
4. Three.js documentation: https://threejs.org/docs/

## Acknowledgments

- **Three.js** - 3D rendering engine
- **NASA Blue Marble** - Earth texture
- **WebGL** - Hardware-accelerated graphics
- Security research community for threat intelligence
