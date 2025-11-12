# Satellite Visualization Guide

## Overview

The DDoS Globe Visualization now includes a realistic Starlink-like satellite constellation orbiting the Earth. The satellite system simulates multiple orbital shells with different altitudes and inclinations, creating a dynamic and visually striking representation of satellite networks.

## Features

### Orbital Mechanics
- **Multiple Orbital Shells**: Three distinct shells at different altitudes (340km, 550km, 570km)
- **Realistic Inclinations**: Satellites orbit at 53° and 70° inclinations (matching Starlink configurations)
- **Orbital Planes**: Each shell has multiple orbital planes (36-72 planes per shell)
- **Satellites Per Plane**: 20-22 satellites distributed evenly around each orbital plane
- **Dynamic Motion**: Satellites move along their orbital paths with physically-based speed calculations

### Visual Elements
- **Satellite Meshes**: Small rectangular objects representing satellites
- **Color-Coded Shells**: Each orbital shell has a distinct cyan/blue color
- **Optional Orbit Lines**: Toggle-able orbital path visualization
- **Transparent Materials**: Satellites use semi-transparent materials for better visibility

### Performance
- **Total Satellites**: ~4,500+ satellites (configurable)
- **Efficient Rendering**: Optimized for real-time performance
- **Grouped Objects**: All satellites in a single Three.js group for efficient updates

## UI Controls

### Satellite Visibility
- **Show Satellites**: Toggle satellite rendering on/off
- **Show Orbit Paths**: Toggle orbital path lines

### Animation Controls
- **Satellite Speed Slider**: Adjust orbital speed from 0x to 5x
  - 0x = Frozen in place
  - 1x = Default realistic speed (time-compressed for visualization)
  - 5x = Fast motion for dramatic effect

## Technical Implementation

### Orbital Shells Configuration

```javascript
this.orbitalShells = [
    { altitude: 340, inclination: 53, numPlanes: 72, satsPerPlane: 22, color: 0x00ffff },
    { altitude: 550, inclination: 53, numPlanes: 72, satsPerPlane: 22, color: 0x00aaff },
    { altitude: 570, inclination: 70, numPlanes: 36, satsPerPlane: 20, color: 0x0088ff },
];
```

### Coordinate Transformations

The satellite positions are calculated using:
1. **Orbital plane coordinates**: Position along the circular orbit
2. **Inclination rotation**: Tilt the orbit relative to equator
3. **Longitude offset**: Distribute orbital planes around Earth

### Orbital Period Calculation

```javascript
orbitalPeriod = sqrt(orbitRadius^3) * 0.0001
```

Lower altitude satellites orbit faster (as per Kepler's laws).

## Browser Console Helpers

The satellite system exposes debug helpers via `window.debugSatellites`:

```javascript
// Toggle satellite visibility
debugSatellites.toggleVisibility()

// Toggle orbit lines
debugSatellites.toggleOrbits()

// Set orbit speed (0-10)
debugSatellites.setSpeed(2.5)

// Get satellite statistics
debugSatellites.getStats()

// Add custom satellite (altitude in km, inclination in degrees, longitude in degrees)
debugSatellites.addSatellite(450, 60, 120)
```

### Example Usage

```javascript
// Freeze satellites in place
debugSatellites.setSpeed(0)

// Show all orbit paths
debugSatellites.toggleOrbits()

// Add a custom satellite at 600km altitude
debugSatellites.addSatellite(600, 45, 0)

// View statistics
debugSatellites.getStats()
// Returns: { totalSatellites: 4536, orbitalShells: 3, orbitSpeed: 1.0, ... }
```

## Customization

### Adding More Satellites

Edit `satellites.js:25-29` to add more orbital shells:

```javascript
this.orbitalShells.push({
    altitude: 1200,        // km above Earth surface
    inclination: 87,       // degrees (polar orbit)
    numPlanes: 12,         // number of orbital planes
    satsPerPlane: 10,      // satellites per plane
    color: 0x00ff00        // green color
});
```

### Adjusting Satellite Appearance

```javascript
// Change satellite size (satellites.js:220)
this.satelliteSize = 2.0; // Larger satellites

// Change opacity (satellites.js:253)
this.setSatelliteOpacity(0.5); // More transparent
```

### Modifying Orbit Speed

```javascript
// In satellites.js:22
this.orbitSpeed = 2.0; // Default 2x speed
```

## Integration with Attack Visualization

The satellites are rendered in the same 3D scene as the DDoS attacks, creating a comprehensive cyber-space visualization:

- Satellites orbit independently of globe rotation
- Attack arcs may pass through satellite orbital paths
- Both systems update in the same animation loop for synchronization

## Performance Considerations

### Recommended Settings
- **Default satellites**: ~4,500 (good balance)
- **Low-end systems**: Reduce `numPlanes` or `satsPerPlane` values
- **High-end systems**: Add more orbital shells or increase density

### Optimization Tips
1. **Disable orbit lines** when not needed (most performance-intensive feature)
2. **Lower satellite count** by reducing `numPlanes` or `satsPerPlane`
3. **Adjust satellite size** to make fewer satellites more visible
4. **Use orbit speed = 0** when taking screenshots

## File Structure

- **satellites.js**: Main satellite system class
  - `SatelliteSystem`: Core class managing all satellites
  - `createSatelliteConstellation()`: Generates all satellites
  - `calculateOrbitalPosition()`: Computes 3D positions
  - `update()`: Animates satellite motion

## Browser Compatibility

- Requires WebGL support
- Works in all modern browsers (Chrome, Firefox, Safari, Edge)
- Three.js r128 or higher

## Future Enhancements

Potential additions:
- Satellite trails/paths showing recent movement
- Inter-satellite laser links
- Ground station connections
- Satellite name labels
- Collision detection visualization
- Real-time TLE (Two-Line Element) data integration
- GPS, Starlink, OneWeb, and other constellation presets

## Credits

Based on publicly available Starlink constellation parameters. Orbital mechanics simplified for real-time visualization purposes.
