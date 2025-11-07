# DDoS Attack Visualization Platform

A real-time, 3D interactive globe visualization system for displaying network attack patterns using WebGL and Three.js.

## Features

- **3D rotating Earth globe** with realistic NASA Blue Marble textures
- **Geographic accuracy** with proper lat/lon coordinate mapping
- **City markers** showing datacenter locations (27 major cities worldwide)
- **Wireframe grid** aligned with geographic coordinates (30° intervals)
- **Animated attack arcs** with particle streams
- **Color-coded attack types** (Volumetric, Protocol, Application)
- **Real-time statistics** dashboard
- **Interactive filtering** and controls
- **Click-to-inspect** attack details
- **Heatmap overlay** for attack density
- **Data export** (JSON/CSV)
- **WebSocket support** for live data feeds

## Quick Start

### Option 1: Demo Mode (Simulated Data)
```bash
# Start web server
python3 -m http.server 8000

# Visit in browser
open http://localhost:8000
```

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

See **[QUICKSTART.md](QUICKSTART.md)** for step-by-step guides on connecting:
- MySQL/PostgreSQL databases
- Splunk
- Elasticsearch/ELK Stack
- QRadar
- Log files
- Custom data sources

See **[INTEGRATION_GUIDE.md](INTEGRATION_GUIDE.md)** for comprehensive integration documentation.

## Usage

### Basic Controls

- **Rotate Globe**: Click and drag
- **Zoom**: Mouse wheel
- **Select Attack**: Click on any pulsing node
- **Reset View**: Click "Reset View" button

### Attack Types

- **Red (Volumetric)**: UDP/ICMP floods, DNS/NTP amplification
- **Yellow (Protocol)**: SYN floods, ACK floods, fragmentation attacks
- **Green (Application)**: HTTP floods, Slowloris, DNS query floods

### Filters

- Toggle attack types on/off
- Adjust minimum attack size threshold
- Control animation speed (0.1x - 3.0x)
- Enable/disable heatmap overlay
- Auto-rotate globe

### WebSocket Integration

To connect to a live data feed:
```
http://localhost:8000/?ws=ws://your-server:port
```

Expected WebSocket message format:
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
```

## Browser Requirements

- Modern browser with WebGL support
- Recommended: Chrome 90+, Firefox 88+, Safari 14+, Edge 90+

## Project Structure

```
SOCC_ddos_globe/
├── index.html        # Main HTML structure
├── styles.css        # Dark theme styling
├── data.js          # Attack data generator & GeoIP mapping
├── globe.js         # 3D globe rendering (Three.js)
├── attacks.js       # Attack visualization system
├── controls.js      # UI controls & event handlers
└── main.js          # Application orchestration
```

## Customization

### Adjust Attack Generation Rate
Edit `main.js`:
```javascript
this.attackGenerationInterval = 2000; // milliseconds
```

### Adjust Maximum Active Attacks
Edit `main.js`:
```javascript
this.maxActiveAttacks = 20;
```

### Add More Cities
Edit `data.js` and add to `CITIES` array:
```javascript
{ name: "City Name", country: "Country", lat: 0.0, lon: 0.0 }
```

## Troubleshooting

### Blank Screen
1. Check browser console for errors (F12)
2. Ensure all files are in the same directory
3. Use a web server instead of file:// protocol
4. Clear browser cache

### Performance Issues
1. Reduce maximum active attacks: `debugApp.setMaxAttacks(10)`
2. Disable heatmap overlay
3. Reduce animation speed
4. Close other browser tabs

### WebGL Errors
- Update graphics drivers
- Try a different browser
- Check WebGL support: https://get.webgl.org/

## Security Note

This is an authorized security visualization tool for:
- SOC (Security Operations Center) monitoring
- Security research and education
- Network defense visualization
- CTF and security training

Not intended for malicious use.

## License

Created for educational and defensive security purposes.

## Support

For issues or questions, check:
1. Browser console (F12) for error messages
2. README troubleshooting section
3. Three.js documentation: https://threejs.org/docs/
