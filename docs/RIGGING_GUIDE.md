# SVGTuber Artist & Rigging Guide

This guide explains how to draw, structure, and rig vector avatars in **Inkscape**, **Vectorcraft**, or **Adobe Illustrator** for use with **SVGTuber**.

Unlike traditional PNGTubers that swap flat bitmap sprites or complex Live2D rigs that require proprietary software, SVGTuber turns standard SVGs into responsive, GPU-accelerated vector puppets using declarative labels in your layer names.

---

## 🎨 Quick Overview

- **Standard SVG:** Draw your avatar in Inkscape, Vectorcraft, or Illustrator using layers, groups, paths, gradients, and filters.
- **Declarative Labels:** Rig elements by naming layers with directives inside brackets: `LayerName [Directive {k: v; ...}]`. SVGTuber automatically recognizes `inkscape:label`, `data-name` (Vectorcraft/Illustrator), and standard `aria-label` attributes.
- **Multiple Directives:** You can chain multiple directives on a single layer:
  ```text
  Mouth Open [Show {when: isMouthOpen}; Scale {y: mouthOpen; from: 0.25; to: 1.2; pivot: top}]
  ```
- **Instant Hot-Reload:** Press `Ctrl+S` in your editor, and SVGTuber live-updates your avatar on stream immediately without restarting OBS or the server.

---

## 📁 Recommended Layer Hierarchy (Inkscape Stacking Order)

In Inkscape's **Layers and Objects** dock (`Ctrl+Shift+L`), layers at the **top of the panel are rendered in front (foreground)**, while layers at the **bottom are rendered in back (background)**.

![Inkscape Layers and Objects Rigging](images/inkscape_rigging.png)

Organize your layers in Inkscape from top to bottom (front to back) as follows:

```text
Avatar (Root SVG)
│
├── Head [Follow {yaw: 15; pitch: 10; roll: 8; pivot: center}]   ◄── Top in dock (renders in FRONT of body)
│   │
│   ├── Glasses / Accessories (Front-most)
│   │
│   ├── Front Hair [Dist {factor: 0.25}]
│   │
│   ├── Mouth
│   │   ├── Mouth Open [Show {when: isMouthOpen}; Scale {y: mouthOpen; from: 0.25; to: 1.2; pivot: top}]
│   │   ├── Mouth Smile [Show {when: isSmiling}]
│   │   └── Mouth Neutral [Hide {when: isMouthOpen || isSmiling}]
│   │
│   ├── Nose
│   │
│   ├── Eyes Closed (style="display: none;" by default in Inkscape)
│   │   ├── Left Eye Closed [Show {when: isBlinkL}]
│   │   └── Right Eye Closed [Show {when: isBlinkR}]
│   │
│   ├── Eyes Open
│   │   ├── Left Eye Open [Hide {when: isBlinkL}]
│   │   │   ├── Eye Whites & Outline
│   │   │   └── Pupil Left [Move {x: eyeX; y: eyeY; range: 6}]
│   │   │
│   │   └── Right Eye Open [Hide {when: isBlinkR}]
│   │       ├── Eye Whites & Outline
│   │       └── Pupil Right [Move {x: eyeX; y: eyeY; range: 6}]
│   │
│   ├── Expressions & Props (Directly under Head, outside Eyes)
│   │   ├── Sweat [Show {when: isSweat}]
│   │   └── Blush [Show {when: isBlush}]
│   │
│   ├── Face Shape (Skin base)
│   │
│   └── Back Hair [Dist {factor: 0.1}] (Behind face base)
│
└── Body [Idle {breathe: 0.02; period: 3.5s; pivot: bottom}]     ◄── Bottom in dock (renders BEHIND head)
    ├── Collar / Clothing Details
    ├── Neck
    └── Torso / Clothes Base
```

> [!IMPORTANT]
> **Head Above Body:** Always place the `Head` layer above the `Body` layer in Inkscape's layer panel. This ensures that when your head turns, tilts, or breathes, your chin and face naturally overlap the neck and collar rather than being obscured behind the body.

> [!TIP]
> Keep expression props (like `Sweat` or `Blush`) directly under the `Head` layer rather than inside `Eyes Open`. If an expression is placed inside `Eyes Open`, blinking will hide the entire group and temporarily hide the expression too!
>
> 💡 **Prefer Modular Accessories?** Instead of drawing all hats, sunglasses, props, and expression overlays directly inside your main avatar file, you can create them as standalone SVG files and attach them via SVGTuber's Dressing Room! See the [Modular Accessories & Dressing Room Guide](ACCESSORIES_GUIDE.md).

---

## 📐 Directives Reference

### 1. `[Follow]` — Head & Neck Movement
Rotates and translates the element in response to the streamer's head gestures.

```text
Head [Follow {yaw: 15; pitch: 10; roll: 8; pivot: center}]
```

| Parameter | Type | Default | Description |
|---|---|---|---|
| `yaw` | float | `0` | Degrees of horizontal head turn multiplier |
| `pitch` | float | `0` | Degrees of vertical head tilt multiplier |
| `roll` | float | `0` | Degrees of angular head tilt (ear to shoulder) |
| `x` | float | `0` | Horizontal translation multiplier (pixels) |
| `y` | float | `0` | Vertical translation multiplier (pixels) |
| `pivot` | string | `center` | Pivot point: `center`, `top`, `bottom`, `left`, `right`, or element ID `#element_id` |

---

### 2. `[Dist]` / `[Parallax]` — 2.5D Depth Effect
Creates depth by shifting foreground elements (like front hair bangs) more and background elements (like back hair) less as the head turns.

```text
Front Hair [Dist {factor: 0.25}]
Back Hair [Dist {factor: -0.1}]
```

| Parameter | Type | Default | Description |
|---|---|---|---|
| `factor` | float | `0` | Parallax strength. Positive shifts with head turn; negative shifts opposite. |

---

### 3. `[Show]` & `[Hide]` — Visibility Swapping
Toggles layer visibility (`display: inline` / `display: none`) based on facial tracking parameters or custom stream expressions.

```text
Left Eye Open [Hide {when: isBlinkL}]
Left Eye Closed [Show {when: isBlinkL}]
Mouth Smile [Show {when: isSmiling}]
Blush [Show {when: isBlush}]
```

#### Available Built-in Condition Variables:
- `isBlinkL`: `true` when left eye blinks shut.
- `isBlinkR`: `true` when right eye blinks shut.
- `isMouthOpen`: `true` when speaking or opening jaw.
- `isSmiling`: `true` when smiling.
- `isSpeaking`: `true` when microphone volume exceeds noise gate.
- Numeric parameters for thresholding: `blinkL`, `blinkR`, `mouthOpen`, `smile`, `browL`, `browR`, `browUp`.

#### Boolean Expressions:
You can combine variables using standard operators (`&&`, `||`, `!`, `>`, `<`):
- `[Hide {when: isMouthOpen || isSmiling}]` (shows only when resting)
- `[Show {when: isSweat && (isBlinkL || isBlinkR)}]` (only sweat while blinking)
- `[Show {when: mouthOpen > 0.4}]` (wide mouth scream)

---

### 4. `[Move]` — Eye Pupil & Gaze Tracking
Translates an element within a bounded range. Ideal for pupils tracking webcam eye gaze.

```text
Pupil Left [Move {x: eyeX; y: eyeY; range: 6}]
```

| Parameter | Type | Default | Description |
|---|---|---|---|
| `x` | param | — | Parameter driving horizontal movement (`eyeX`) |
| `y` | param | — | Parameter driving vertical movement (`eyeY`) |
| `range` | float | `8` | Maximum pixel translation in either axis |
| `rangex` | float | `range` | Specific horizontal range limit |
| `rangey` | float | `range` | Specific vertical range limit |

---

### 5. `[Scale]` — Dynamic Mouth / Element Scaling
Scales an element along X or Y axis based on a tracking value.

```text
Mouth Open [Scale {y: mouthOpen; from: 0.25; to: 1.2; pivot: top}; Scale {x: mouthOpen; from: 0.75; to: 1.2; pivot: top}]
```

| Parameter | Type | Default | Description |
|---|---|---|---|
| `x` / `y` | param | — | Parameter driving the scale (e.g. `mouthOpen`) |
| `from` | float | `1.0` | Minimum scale factor at rest (e.g. `0.25` = 25% height) |
| `to` | float | `1.0` | Maximum scale factor when fully open (e.g. `1.2` = 120% height) |
| `pivot` | string | `center` | Scaling origin point: `top`, `bottom`, `center` |

---

### 6. `[Idle]` — Breathing & Subtle Sway
Applies an automatic, soothing breathing or sway animation so your avatar feels alive even when completely still.

```text
Body [Idle {breathe: 0.02; period: 3.5s; pivot: bottom}]
```

| Parameter | Type | Default | Description |
|---|---|---|---|
| `breathe` | float | `0.02` | Vertical scaling amplitude (e.g. `0.02` = 2% rise and fall) |
| `period` | duration | `3.5s` | Cycle time in seconds or milliseconds (`3.5s` or `3500ms`) |
| `pivot` | string | `bottom` | Anchor point (`bottom` anchors feet/torso to bottom of canvas) |

---

### 7. `[Rotate]` — Parameter-Driven Tilting & Rotation
Rotates an element around its local pivot based on any face tracking parameter or custom expression (e.g., expressive eyebrows, animal ears twitching, or head accessories tilting).

```text
Brow Left [Move {y: browL; rangeY: -8}] [Rotate {param: browL; range: -6; pivot: center}]
Brow Right [Move {y: browR; rangeY: -8}] [Rotate {param: browR; range: 6; pivot: center}]
Right Ear [Rotate {param: eyeBlinkR; from: 0; to: -10; pivot: bottom}]
```

| Parameter | Type | Default | Description |
|---|---|---|---|
| `param` | string | — | Tracking parameter or blendshape (e.g. `browL`, `browR`, `browInnerUp`, `smile`, `headRoll`) |
| `range` | float | `15` | Total angular range in degrees multiplied by the parameter value |
| `from` | float | `0` | Starting angle in degrees at parameter value `0.0` |
| `to` | float | `0` | Target angle in degrees at parameter value `1.0` |
| `pivot` | string | `center` | Anchor origin: `center`, `top`, `bottom`, `left`, `right`, or `#element_id` |

---

### 8. `[Fade]` / `[Opacity]` — Smooth Expression Transitions
Smoothly adjusts layer opacity instead of abrupt binary popping. Perfect for gentle blush, sweating, tears, or ambient shadows.

```text
Blush [Fade {param: isBlush; from: 0.0; to: 0.85}]
Sweat [Opacity {when: isSweat; from: 0.0; to: 1.0}]
```

| Parameter | Type | Default | Description |
|---|---|---|---|
| `param` / `when` | string | — | Parameter or boolean condition driving opacity |
| `from` | float | `0.0` | Minimum opacity when inactive (`0.0` = fully transparent) |
| `to` | float | `1.0` | Maximum opacity when active (`1.0` = fully opaque) |

---

### 9. `[Bounce]` — Voice-Reactive Audio Jiggle
Applies an energetic vertical bounce and subtle squash-and-stretch whenever you speak, giving classic PNGTuber-style liveliness in both Hybrid and Audio-Only modes.

```text
Body [Bounce {height: 8; squash: 0.04; minVolume: 0.05}]
Ahoge [Bounce {height: 14; squash: 0.0; speed: 24}]
```

| Parameter | Type | Default | Description |
|---|---|---|---|
| `height` | float | `8` | Maximum bounce height in pixels at peak voice volume |
| `squash` | float | `0.03` | Squash-and-stretch intensity factor |
| `minVolume` | float | `0.04` | Noise gate threshold below which bounce is idle |
| `speed` | float | `18` | Oscillation bounce frequency |

> [!TIP]
> You can also tune or mute the bounce intensity globally at any time using the **Voice Bounce** slider (`0.0x`–`3.0x`) in the Studio **Audio Calibration & Lip-Sync** card!

---

### 10. `[Sway]` — Pendulum Harmonic Sway
Creates lifelike pendulum oscillation for hair clumps, animal ears, antennas, ribbons, and earrings. Reacts smoothly to head roll (tilt), turning inertia, and optional ambient wind.

```text
Front Bangs [Sway {pivot: top; range: 8; stiffness: 0.15; damping: 0.82}]
Earrings [Sway {pivot: top; range: 14; gravity: 0.8; mass: 0.6}]
Ribbon [Sway {pivot: top-center; range: 10; wind: 0.04}]
```

| Parameter | Type | Default | Description |
|---|---|---|---|
| `pivot` | string | `center` | Anchor root: `top`, `bottom`, `left`, `right`, `top-left`, `top-right`, `#element_id`, or `x,y` |
| `range` | float | `10` | Maximum sway angle in degrees |
| `param` | string | `headRoll` | Driving parameter (defaults to head tilt / roll) |
| `stiffness` | float | `0.15` | Spring pull strength back toward equilibrium |
| `damping` | float | `0.82` | Velocity friction/decay (`0.95` = jelly wobble, `0.6` = heavy/damped) |
| `gravity` | float | `0.6` | Downward gravity alignment factor when head tilts |
| `mass` | float | `0.5` | Resistance / lag against fast lateral turning |
| `wind` | float | `0.0` | Subtle continuous breeze flutter intensity |

---

### 11. `[Physics]` / `[Spring]` — Secondary Motion & Elastic Lag
Applies a damped harmonic oscillator filter to any element's transformations. Hair strands, ears, and clothing lag behind head movements and voice bounces, overshooting and settling with elastic softness.

```text
Front Hair [Dist {factor: 0.15}] [Physics {stiffness: 0.16; damping: 0.82; mass: 0.5}]
Cat Ears [Follow {yaw: 8; pitch: 6}] [Physics {stiffness: 0.22; damping: 0.78}]
Back Hair [Dist {factor: 0.10}] [Physics {stiffness: 0.12; damping: 0.85; mass: 0.4}]
```

| Parameter | Type | Default | Description |
|---|---|---|---|
| `stiffness` | float | `0.16` | Spring restorative force |
| `damping` | float | `0.82` | Velocity decay rate per frame |
| `mass` | float | `0.5` | Inertia resistance to head acceleration and voice bounces |
| `axis` | string | `all` | Constrain physics to: `all`, `x`, `y`, or `rot` |

> [!TIP]
> You can tune or disable physics globally at any time using the **Physics & Hair Sway** toggle and amount slider (`0.0x`–`2.5x`) under **Automations & Life** in Studio!

---

### 12. `[Chain]` — Multi-Segment Hierarchical Chains
Allows multi-joint appendages (hair braids, ponytails, animal tails, ribbons, scarves) to curve and whip naturally by propagating parent rotation down an element hierarchy with latency and spring dynamics.

```text
Left Braid 1 [Sway {pivot: top; range: 8}]
Left Braid 2 [Chain {factor: 0.85; lag: 3; pivot: top}]
Left Braid 3 [Chain {factor: 0.90; lag: 4; pivot: top}]
```

| Parameter | Type | Default | Description |
|---|---|---|---|
| `parent` | string | *(Auto)* | Parent element ID or selector (e.g. `#tail_1`). If omitted, automatically discovers the parent from DOM hierarchy or sequence |
| `factor` | float | `0.85` | Rotation transfer ratio from parent (`0.5` = subtle curve, `1.2` = exaggerated whip) |
| `lag` | int | `3` | Frame latency / delay before following parent rotation |
| `stiffness` | float | `0.18` | Spring return strength |
| `damping` | float | `0.80` | Motion decay friction |
| `whip` | float | `0.25` | Directional whip impulse multiplier on sudden turns |
| `pivot` | string | `top` | Segment pivot joint origin (`top`, `bottom`, `center`, etc.) |
| `range` | float | — | Optional maximum angle clamp in degrees |

> [!NOTE]
> `[Chain]` supports both **nested SVG groups** (Inkscape / Illustrator group hierarchies) and **sibling flat layers** (automatic forward-kinematics joint orbit).

---

## 🌐 2.5D Head & Body Depth

SVGTuber automatically adds smooth 2.5D perspective and facing depth on top of your rigged SVG—no extra math or proprietary mesh editors required.

- **Studio Controls**:
  - **2.5D Head & Body Depth** (`perspectiveSkewEnabled`): Master toggle for automatic 3D head/body projection.
  - **2.5D Depth Amount** (`perspectiveSkewAmount`, `0.0x`–`2.0x`): Global curvature/extrusion intensity.
  - **Facing Direction** (`facingYaw`, `-35°` to `+35°` with **← Left / Center / Right →** presets): Rotates the avatar's resting 3/4 stance smoothly in place without sliding the head sideways off the shoulders.

### Organic Avatars (3D Ellipsoid Projection)
By default, organic avatars wrap facial features across a 3D ellipsoid using unified `Rx(pitch) * Ry(yaw)` rotation for natural curved eye-lines on diagonal head turns:
- **`Hair_Crown_Group` vs. `Forelock_Group` / `Bangs`**: Name full-width cranium hair domes with `Crown` so they stay anchored near the head's mid-plane instead of pulling away from the temples; narrow front bangs (`Forelock` / `Bangs`) wrap forward across the forehead.
- **`Hood_Back_*` / Rear Torso Layers**: Elements drawn behind `#Body` (or named `Hood_Back_*`, `Cape`, `Cloak`, `Wing`, `Backpack`) automatically counter-shift opposite to torso turns.
- **Auto-Clipped Torso & Cheek Decals**: Unrigged interior decals inside `Body_Group` (spots, chest plates, stripes) are automatically clipped to `#Body`, and interior cheek warmth / blush layers are clipped to the base head shape so nothing spills outside silhouettes during turns.
- **Organic Neck Socket & Outer Back Hair**: `Neck_Group` shears smoothly to track `Head_Group` relative to `Body_Group`, and `Hair_Back_Outer_Group` locks to the head transform with crown-pinned sway.

### Mechanical & Robot Avatars (3D Box / Extruded-Prism Heads)
Avatars detected as mechanical (e.g., title contains `Robot`/`Mech`/`CRT`, or layers like `Visor`, `Faceplate`, `Chassis`, `Neck_Pistons`, `Chest_Core`) automatically use a rigid **3D Box / Extruded-Prism** projection instead of spherical cheek warping:
- **`Head_Side_Left_Group` & `Head_Side_Right_Group`**: Place optional hidden (`style="display: none;"`) side panels behind `Head_Base_Group` inside `Head_Group`:
  - **Parallel 3D prism mode (default)**: Side panels extrude parallel to `Head_Base_Group` with matching scale and zero skew, avoiding corner overhang on chamfered or triangular heads.
  - **Hinged box mode (opt-in)**: Add `data-hinge="vertical"` to a narrow side wall on a rectangular/CRT box head to unfold it pixel-for-pixel from the vertical front edge seam.
  - If omitted, SVGTuber auto-synthesizes hidden dark side silhouettes cloned from `#Head`.
- **Recessed Visor Clipping (`Head_Visor_Glass` / `Head_Visor_Screen`)**: Eyes, brows, and visor-mounted mouths inside the visor frame are automatically marked slightly recessed and dynamically clipped to the moving visor shape so features never slide over the bezel.
- **Rigid Attachments**: Robot antennae (`Top_Accessory_*`) and beacons track the faceplate top plane, while mechanical `Neck_Group` / `Neck_Ring_*` stay rigid instead of distorting as organic necks or torso decals.

### Explicit Mode Overrides
Add metadata on the root `<svg>` or `Head_Group` label when you want to override auto-detection:
- Force spherical wrap on a robot: `spherical: true` (or `organic_sphere`)
- Force rigid planar / box mode on an organic avatar: `spherical: false` (or `flat_head`)

---

## 🎭 Creating Custom Expressions

SVGTuber automatically scans your avatar SVG for any layer using the `is[A-Z]*` naming convention in a `[Show]` or `[Hide]` directive. **No server configuration or code editing is required!**

### Examples:
- Cheek blush marks:
  ```text
  Blush [Show {when: isBlush}]
  ```
- Forehead sweat drop:
  ```text
  Sweat [Show {when: isSweat}]
  ```
- Anger vein:
  ```text
  Angry [Show {when: isAngry}]
  ```
- Sunglasses prop:
  ```text
  Sunglasses [Show {when: isSunglasses}]
  ```
- Eye tears / crying:
  ```text
  Tears [Show {when: isCrying}]
  ```

### What happens automatically:
1. SVGTuber discovers the expression on avatar load or reload.
2. An interactive toggle button is automatically added to the Studio dashboard.
3. A number hotkey (`1`–`9`) is assigned in the Studio tab.
4. An instant webhook URL is generated for Elgato Stream Deck, Touch Portal, or macros:
   ```bash
   # Toggle on/off:
   curl -X POST "http://localhost:7420/api/expressions/toggle?name=blush"

   # Trigger for 3 seconds with auto-expiry:
   curl -X POST "http://localhost:7420/api/expressions/trigger?name=sweat&duration=3s"
   ```

---

## 🛠️ Step-by-Step Inkscape Workflow

### 1. How to Set Layer & Group Labels in Inkscape
1. Select the layer or group in the **Layers and Objects** dock (`Ctrl+Shift+L`).
2. Right-click and choose **Layer Properties** or **Object Properties**.
3. In the **Label** field, enter your desired name and directives, for example:
   ```text
   Head [Follow {yaw: 15; pitch: 10; roll: 8; pivot: center}]
   ```
4. Click **Set**.

### 2. Resting Pose vs. Alternate States
- For alternate states that should be hidden at rest (like closed eyes, smiling mouth, wide open mouth, blush, or sweat):
  1. Select the group in Inkscape.
  2. Open Object Properties (`Shift+Ctrl+O`) or XML Editor (`Shift+Ctrl+X`).
  3. Set `style="display: none;"` or click the eye icon next to the layer in the Layers dock to hide it by default.
  4. SVGTuber's animation engine will dynamically reveal it when the condition triggers.

### 3. Testing Your Avatar Live
1. Run SVGTuber pointing to your SVG:
   ```bash
   ./svgtuber -avatar path/to/your_avatar.svg -open-studio
   ```
2. Keep Inkscape and SVGTuber open side-by-side.
3. Every time you save (`Ctrl+S`) in Inkscape, SVGTuber immediately re-scans your rig and updates your avatar in OBS and Studio in real-time. If you added a new expression, click **`↻ Reload Rig`** in Studio to refresh the buttons instantly!

![SVGTuber Studio Face Tracker & Live Preview](images/studio_dashboard.png)

### 4. Displaying in OBS Studio
1. In OBS Studio, add a new **Browser Source** to your scene.
2. Set **URL** to `http://localhost:7420/overlay`.
3. Set **Width** to `1920` and **Height** to `1080` (or match your canvas resolution).
4. SVGTuber renders with a transparent background by default, compositing your avatar cleanly over games, backgrounds, or stream overlays.

![OBS Browser Source Properties & Stream Canvas](images/obs_browser_source.png)
