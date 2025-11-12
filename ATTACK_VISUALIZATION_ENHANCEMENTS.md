# Attack Visualization Enhancements

This document describes the enhanced attack visualization features including size-based arc representation and live attack log with attack vectors.

## Overview

The visualization now includes:
1. **Dynamic arc thickness** based on attack bandwidth
2. **Pulsing animations** for large attacks (>1000 Mbps)
3. **Live attack log** with real-time feed
4. **Attack vector display** showing protocol, source, target, and methodology

## Arc Visualization Enhancements

### Thickness Based on Attack Size (attacks.js:71-137)

Arcs now use **TubeGeometry** instead of simple lines to show variable thickness:

```javascript
// Thickness calculation (1-10 scale)
const thickness = Math.min(Math.max(bandwidth / 500, 1), 10);

// Tube radius based on attack size
tubeRadius = thickness * 0.3
```

#### Size Scale
- **Small attacks** (<500 Mbps): Thin arc (radius ~0.3)
- **Medium attacks** (500-2500 Mbps): Medium arc (radius ~1.5)
- **Large attacks** (>2500 Mbps): Thick arc (radius ~3.0)

### Opacity Based on Bandwidth (attacks.js:105-106)

Arc opacity increases with attack intensity:

```javascript
opacity = Math.min(0.4 + (bandwidth / 5000) * 0.4, 0.8)
```

- **Low bandwidth**: 0.4 opacity (subtle)
- **High bandwidth**: 0.8 opacity (prominent)

### Pulsing Effect for Large Attacks (attacks.js:130-134, 344-348)

Attacks exceeding 1000 Mbps pulse to draw attention:

```javascript
if (bandwidth > 1000) {
    arc.userData.pulseSpeed = 0.03;
    arc.userData.baseOpacity = opacity;
}

// Animation loop
const pulse = Math.sin(time * pulseSpeed) * 0.15 + 1;
arc.material.opacity = baseOpacity * pulse;
```

**Result**: 15% opacity variation at 0.03 Hz (~33 second cycle)

### Visual Differences by Attack Type

| Type | Geometry | Color | Thickness | Special Effect |
|------|----------|-------|-----------|----------------|
| **Volumetric** | Tube | Red (#ff5252) | Bandwidth-based | Pulse if >1000 Mbps |
| **Protocol** | Tube | Yellow (#ffc107) | Bandwidth-based | Pulse if >1000 Mbps |
| **Application (Layer 7)** | Tube | Green (#4caf50) | Bandwidth-based | Slightly dimmer opacity |

### Fade-Out Animation (attacks.js:350-355)

Attacks fade out gradually in their final 30% of duration:

```javascript
if (age > fadeStart) {
    const fadeProgress = (age - fadeStart) / (attack.duration - fadeStart);
    arc.material.opacity *= (1 - fadeProgress * 0.7);
}
```

## Live Attack Log

### Real-Time Attack Feed (controls.js:166-276)

The attack log now displays a **live scrolling feed** of all attacks with detailed information.

#### Features

1. **Auto-updates** every 500ms (2x per second)
2. **Keeps 20 most recent** attacks
3. **Shows expired attacks** for 5 seconds before removal (faded at 50% opacity)
4. **Auto-scrolls** to top for newest entries
5. **Slide-in animation** for new attacks

### Attack Vector Display

Each log entry shows:

#### 1. Attack Header
```
Attack #123                    2m 45s
```
- Attack ID for correlation with globe visualization
- Elapsed time with color-coded status:
  - **Green**: Active attack
  - **Grey**: Expired attack

#### 2. Attack Vector
```
[HTTP Flood]  1250 Mbps
```
- **Protocol badge**: Color-coded by attack type
  - Red: Volumetric (UDP Flood, ICMP Flood, etc.)
  - Yellow: Protocol (SYN Flood, ACK Flood, etc.)
  - Green: Application/Layer 7 (HTTP Flood, Slowloris, etc.)
- **Bandwidth**: Color-coded by severity
  - Grey: <500 Mbps (normal)
  - Yellow: 500-2000 Mbps (medium)
  - Red: >2000 Mbps (high)

#### 3. Source → Target
```
Moscow → New York:443
```
- **Source city** (yellow): Origin of attack
- **Arrow** (grey): Direction indicator
- **Target city:port** (red): Destination under attack

#### 4. Layer 7 Details (if applicable)
```
POST /api/search | 45,000 req/s
```
- HTTP method and target resource
- Requests per second rate

### Example Log Entry

```
┌─────────────────────────────────────┐
│ Attack #42              [ACTIVE] 1m │
├─────────────────────────────────────┤
│ [Slowloris]  75 Mbps                │
│ Beijing → San Francisco:443         │
│ POST /login | 2,500 req/s           │
└─────────────────────────────────────┘
```

### Color Coding Legend

| Element | Color | Meaning |
|---------|-------|---------|
| Attack ID | Cyan (#00d9ff) | Unique identifier |
| Active timer | Green (#4caf50) | Attack in progress |
| Expired timer | Grey (#8e8e8e) | Attack ended |
| Volumetric badge | Red (#ff5252) | Network layer attack |
| Protocol badge | Yellow (#ffc107) | Transport layer attack |
| Application badge | Green (#4caf50) | Application layer attack |
| Source city | Yellow (#ffc107) | Attack origin |
| Target city | Red (#ff5252) | Attack destination |
| High bandwidth | Red (#ff5252) | >2000 Mbps |
| Medium bandwidth | Yellow (#ffc107) | 500-2000 Mbps |

## CSS Enhancements (styles.css)

### Slide-In Animation (styles.css:409-417)
```css
@keyframes slideIn {
    from {
        opacity: 0;
        transform: translateX(-10px);
    }
    to {
        opacity: 1;
        transform: translateX(0);
    }
}
```

New attacks slide in from the left over 0.3 seconds.

### Responsive Layout (styles.css:447-502)

Log entries use flexible layout:
- Header: Flex row (attack ID + time)
- Details: Flex column (protocol, vector, Layer 7)
- Vector: Flex row with gaps for alignment

## Integration Points

### Adding Custom Attacks via WebSocket

Send attacks with bandwidth to control visualization:

```javascript
{
    type: "volumetric",
    protocol: "UDP Flood",
    bandwidth: 3500,  // Large attack = thick, pulsing arc
    source: { city: "Moscow", country: "Russia", lat: 55.76, lon: 37.62, ip: "1.2.3.4" },
    target: { city: "New York", country: "USA", lat: 40.71, lon: -74.01, ip: "5.6.7.8" },
    port: 80,
    duration: 20000
}
```

### Visual Impact by Bandwidth

| Bandwidth | Arc Thickness | Opacity | Pulse | Log Color |
|-----------|---------------|---------|-------|-----------|
| 50 Mbps | Thin (0.3) | 0.4 | No | Grey |
| 500 Mbps | Medium (0.6) | 0.5 | No | Yellow |
| 1500 Mbps | Thick (1.2) | 0.6 | **Yes** | Yellow |
| 3000 Mbps | Very Thick (2.4) | 0.7 | **Yes** | Red |
| 5000+ Mbps | Maximum (3.0) | 0.8 | **Yes** | Red |

## Performance Considerations

### TubeGeometry Impact
- **Vertices**: ~640 per arc (80 segments × 8 radial segments)
- **Acceptable**: Up to 20 concurrent attacks (~12,800 vertices)
- **Optimized**: Automatic cleanup of expired attacks

### Update Frequency
- **Globe rendering**: 60 FPS
- **Attack log**: 2 updates/second (500ms interval)
- **Statistics**: 1 update/second (1000ms interval)

### Memory Management
- **Log entries**: Limited to 20 most recent
- **Expired attacks**: Kept for 5 seconds, then removed
- **Arc geometries**: Disposed when attacks expire

## Browser Console Debugging

### Inspect Attack Arcs
```javascript
// View all active arcs
debugApp.attackVisualizer.attackArcs.forEach((arc, id) => {
    console.log(`Attack ${id}: thickness=${arc.userData.thickness}, bandwidth=${arc.userData.bandwidth}`);
});

// Find large attacks
debugApp.attackData.getActiveAttacks()
    .filter(a => a.bandwidth > 1000)
    .forEach(a => console.log(`Large attack #${a.id}: ${a.bandwidth} Mbps`));
```

### Test Attack Log
```javascript
// Generate massive attack to test visualization
debugApp.generateAttack();

// Check log entries
console.log(debugApp.uiControls.attackLogList);
```

## Files Modified

### Core Visualization
- **attacks.js**: Tube geometry, thickness calculation, pulsing animation
  - Lines 71-137: `createAttackArc()` with thickness/opacity
  - Lines 336-357: Pulsing and fade-out animation

### UI & Styling
- **controls.js**: Live attack log with vector display
  - Lines 166-276: Real-time log update logic
- **styles.css**: Enhanced log entry styling
  - Lines 402-502: Log entry layout, colors, animations
- **index.html**: Attack log panel (unchanged, already present)

## Future Enhancements

Potential additions:
1. **Attack intensity heatmap** based on arc thickness
2. **Sound alerts** for large attacks (>2000 Mbps)
3. **Attack path history** showing previous attack routes
4. **Geofencing alerts** for specific regions under attack
5. **Attack correlation** showing coordinated multi-vector attacks
6. **Export log to CSV/JSON** with full attack vectors
7. **Search/filter log** by protocol, source, target, or bandwidth
