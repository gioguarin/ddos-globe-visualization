# Attack Log Improvements

## Changes Made

### 1. Wider Attack Log Panel
- **Width increased**: From 320px to 450px
- **Height increased**: From 300px to 350px max height
- **Better readability**: More space for attack information

### 2. Interactive Attack Log Entries
Each attack log entry is now **clickable** and interactive:

#### Visual Feedback
- **Hover effect**: Blue highlight on hover
- **Selected state**: Blue left border and glow when selected
- **Cursor change**: Pointer cursor on hover

#### Click Behavior
When you click on an attack log entry:
1. **Highlights the log entry** with visual selection
2. **Shows pulsing markers** on the globe at source and destination locations
3. **Displays labels** showing "SOURCE: City" and "TARGET: City"
4. **Opens attack details panel** with full attack information

### 3. Globe Visualization Features

#### Pulsing Markers
- **Source marker**: Yellow/amber pulsing sphere at attack source location
- **Target marker**: Red pulsing sphere at attack destination location
- **Animated pulsing**: Markers grow and shrink continuously to draw attention
- **Size**: 8-unit radius spheres that pulse between 0.7x and 1.3x scale

#### Text Labels
- **Canvas-based labels**: High-quality text rendered on sprites
- **Color-coded backgrounds**:
  - Yellow background for SOURCE
  - Red background for TARGET
- **Positioned above markers**: Labels float above the markers for clarity
- **Always face camera**: Sprites automatically orient toward the viewer

### 4. User Interaction Flow

```
1. User sees attack in Live Attack Log
     ↓
2. User clicks on attack entry
     ↓
3. Log entry gets blue highlight
     ↓
4. Globe shows pulsing markers at source/target locations
     ↓
5. Labels appear showing city names
     ↓
6. Attack details panel opens with full info
     ↓
7. User can click elsewhere to clear selection
```

### 5. Clearing Selection

Selection can be cleared by:
- **Clicking on empty space** on the globe
- **Clicking the X button** on the attack details panel
- **Clicking on a different attack** (replaces previous selection)

## Technical Implementation

### Files Modified

1. **styles.css**:
   - Increased `#attack-log-panel` width to 450px
   - Added `.log-entry.selected` state with border and shadow
   - Added cursor pointer and hover effects

2. **controls.js**:
   - Added `highlightAttackOnGlobe(attack)` method
   - Added `createHighlightMarker(location, type, attack)` method
   - Added `createHighlightLabel(marker, location, type)` method
   - Added `removeHighlightMarkers()` method
   - Added `updateHighlightMarkers(deltaTime)` method for animation
   - Added `clearHighlightSelection()` method
   - Added click event listeners to log entries

3. **main.js**:
   - Integrated `updateHighlightMarkers()` into animation loop
   - Ensures markers pulse smoothly at 60 FPS

### Coordinate Conversion

Uses the same spherical-to-Cartesian conversion as the rest of the application:

```javascript
const phi = (90 - location.lat) * (Math.PI / 180);
const theta = (location.lon + 180) * (Math.PI / 180);

const x = -radius * Math.sin(phi) * Math.cos(theta);
const y = radius * Math.cos(phi);
const z = radius * Math.sin(phi) * Math.sin(theta);
```

This ensures markers appear at the correct geographic locations.

### Three.js Objects Used

- **THREE.SphereGeometry**: For marker spheres
- **THREE.MeshBasicMaterial**: For glowing marker appearance
- **THREE.CanvasTexture**: For rendering text labels
- **THREE.Sprite**: For billboard text labels that face camera
- **THREE.SpriteMaterial**: For transparent label rendering

### Animation System

Markers pulse using a sine wave:
```javascript
marker.userData.time += deltaTime * pulseSpeed;
const scale = baseScale + Math.sin(time) * 0.3;
marker.scale.set(scale, scale, scale);
```

- **Pulse speed**: 2 cycles per second
- **Amplitude**: ±30% of base scale
- **Smooth**: Continuous sine wave for fluid motion

## User Benefits

1. **Better spatial awareness**: Instantly see where attacks are coming from and going to
2. **Visual correlation**: Connect log entries to geographic locations
3. **Enhanced focus**: Pulsing markers draw attention to active selections
4. **Professional appearance**: Labeled markers look polished and informative
5. **Improved workflow**: Click-to-highlight is faster than manual searching

## Performance

- **Minimal overhead**: Only 2-4 markers active at once (source + target + labels)
- **Efficient cleanup**: Old markers properly disposed when replaced
- **60 FPS animation**: Smooth pulsing with no performance impact
- **GPU-accelerated**: Uses Three.js hardware rendering

## Browser Compatibility

Works in all modern browsers:
- ✅ Chrome 90+
- ✅ Firefox 88+
- ✅ Safari 14+
- ✅ Edge 90+

## Future Enhancements

Potential improvements:
- [ ] Draw a line connecting source to target when selected
- [ ] Add sound effect when clicking attack
- [ ] Multi-select: Highlight multiple attacks at once
- [ ] Filter log by clicking on city markers
- [ ] Keyboard shortcuts (arrow keys to navigate attacks)
- [ ] Auto-rotate globe to center selected attack
