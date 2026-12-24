# Changelog

All notable user-facing changes to **SVGTuber** are documented in this file.

---

## [Unreleased]

---

## [v0.1.0] — 2026-12-24

### Added
- **2.5D Facing Direction (`facingYaw`)**: Added resting 3/4 stance yaw control (`-35°` to `+35°` with Left / Center / Right preset buttons) in Studio, persisted in settings and streamed through the tracking engine with smooth critically-damped easing.
- **2.5D Torso, Arm, Front Prop, Back Hood & Tail Depth**: Added `body_root`, `body_back`, `body_arm`, `body_front`, `body_detail`, and `body_tail` projection roles plus automatic dynamic `<clipPath>` masking for torso decals, organic cheek warmth/blush, and robot visor screens.
- **3D Mechanical/Robot Box Head Sides**: Added explicit `Head_Side_Left_Group` / `Head_Side_Right_Group` panels to `robot_avatar.svg` (chamfered 3D prism side walls with recessed vents) and `triangle_robot_avatar.svg` (parallel 3D prism sides with outer accent stripes), plus opt-in `data-hinge="vertical"` hinged box mode and auto-synthesized side silhouettes for custom robot SVGs.
- **2.5D Dressing Room Accessories**: Equipped accessories (sunglasses, glasses, cat ears/hats, sweat drops, body props) now follow live 2.5D head and body perspective on both organic and robot avatars, while keeping internal accessory directives free from double-2.5D transforms.
- **Documentation & MCP Parity**: Added a 2.5D Head & Body Depth section to `docs/RIGGING_GUIDE.md`, updated `docs/MCP_GUIDE.md` and `internal/mcp/instructions.go`, and synced `svgtuber_generate_studio_widget` with Tier 1/2 2.5D projection and a Facing Direction slider.

### Changed
- **Unified 3D Ellipsoid Projection**: Replaced independent yaw/pitch surface approximations with exact `Rx(dTheta) * Ry(dPhi)` ellipsoid rotation for curved diagonal eye-lines, separated full-width `hair_crown` domes from narrow `hair_front` bangs, and decoupled resting `facingYaw` from `[Follow]` head translation so the head stays centered over the shoulders.
- **Dependencies**: Updated `github.com/srwiley/oksvg` to `v0.1.0` (with transitive `rasterx` and `golang.org/x/text` updates; kept `github.com/fyne-io/oksvg` on `v0.2.1-0.20260918172519-a9af55fa95d9`).

### Fixed
- **Robot 3D Box Alignment**: Fixed recessed visor eyes/mouths sliding off bezels, prism and opt-in hinged side-panel alignment, visor `<clipPath>` direct-shape rendering (avoiding invalid `<g>` inside `<clipPath>` and flattening grouped clip sources with parent-first transforms), and attached robot antennae/beacons during head turns.
- **Body & Mechanical Neck Guards**: Added intermediate-ancestor guards inside `Body_Group` so nested drawstrings and robot `Neck_Group` / `Neck_Ring_*` never double-transform or fall through into `body_detail`.
- **Facing Yaw Bounds & Smoothing**: Clamped `facingYaw` to `[-35, 35]` in Go config load/update and routed it through `stepSmoothedPose` to prevent 1-frame snaps and physics spikes on preset clicks.
- **2.5D Visibility & Double-Dip Fixes**: Aligned `mech_head_side` visibility threshold with `compute25DPerspective`, subtracted existing `[Follow]` offsets on organic ears and `body_front` accessories, and passed exact directive yaw/pitch into `[Dist]` compensation.

---

## [v0.0.10] — 2026-11-10

### 🎨 Embedded Default Avatars & Studio Creator Character
- **Zero-Setup Embedded Starter Roster (`(default)`)**: Bundled 5 ready-to-stream default avatars (`avatar.svg`, `classic_avatar.svg`, `cow_avatar.svg`, `robot_avatar.svg`, `triangle_robot_avatar.svg`) and starter accessories directly inside the `svgtuber` binary (`@default~*`), clearly labeled with `(default)` in the Studio avatar selector alongside any custom or same-named workspace SVG files.
- **Copy Embedded or Active Avatar to Editable File (`📋 Copy to Edit`)**: Duplicate any built-in `(default)` or workspace avatar directly into your editable `avatars/` folder under a custom `.svg` filename (`POST /api/avatars/copy`), automatically carrying over equipped accessories and switching live Inkscape hot-reloading to the new file.
- **New Flagship Studio Creator Avatar**: Redesigned the default `avatar.svg` with clean semi-stylized animated proportions, multi-stop shading, layered hair sway/chain physics, hoodie collar & resting headphones, and full expression layers (`blush`, `angry`, `sweat`, `sparkle`).
- **Organic Spherical Eyelid & Lash Closure**: Organic avatars now smoothly wrap upper eyelashes, eyelid strokes, and creases around the eyeball across partial blinks and squints without shape-snapping, while mechanical/robot optical lenses remain crisp and round.

### 🌊 Smooth Head Pose & Critically-Damped Spring Physics
- **Flip-Free Head Turns & Ease-In/Out Pose Filtering**: Normalized MediaPipe PnP rotation matrices with profile clamp guards to prevent ±180° gimbal flips on wide head turns, paired with a 2nd-order critically-damped ease-in/out pose filter (`PoseSmoothing`) and 120 Hz client frame interpolation.
- **Analytical Damped Secondary Springs**: Upgraded `[Sway]`, `[Physics]`, and `[Chain]` directives to frame-rate-independent analytical damped springs so hair, ears, cords, and accessories settle smoothly without bobblehead ringing.
- **MCP Rigging & Preview Sync**: Updated `svgtuber -mcp` auto-rigging, validation, CLI flags, and `svgtuber_generate_studio_widget` to match the new spherical eye rig and physics pipeline.

### 🌐 3D Spherical Head Wrap & Cervical Neck / Back-Hair Coupling
- **True 3D Ellipsoid Surface Projection (`Organic Sphere`)**: Enabled by default (`Version: 3`, `0.85x`) on organic avatars while automatically keeping mechanical/robot chassis and CRT visors planar and rigid (`isMechanicalAvatar`, with optional `spherical: true` / `spherical: false` SVG overrides).
- **Anatomical Depth Hierarchy & Ear Counter-Pitch**: Projects facial and cranial features onto a 3D ellipsoid centered on the skull base—wrapping protruding noses/snouts farthest, shifting and foreshortening mouths along the jaw meridian, narrowing leading/far eyes, brows, and cheek shading while widening trailing/near features, sweeping forehead bangs and temple side-locks around the cranium, counter-shifting back hair, and tucking the far ear behind `#Head_Base_Group` with vertical pitch counter-shift.
- **Crown-Pinned Back-Hair & Cervical Neck Socket Coupling**: Locks external `#Back_Hair_Layer` (`outer_back_hair`) to the exact 2-pass head-root transform with crown-pinned tip-only `skewX` sway so the hair crown never separates on head rolls or turns, and couples organic `#Neck` layers via a rounded cervical dome, collar-pinned `skewX`, and upward-pitch vertical stretch while leaving mechanical robot pistons untouched.
- **Studio & Standalone Preview Controls**: Updated **Tuning → 👀 Eyes & Head** with **3D Spherical Head Wrap** (`Organic Sphere (Auto-Flat Robots)`) and **Sphere Curvature Amount**, and synced `svgtuber_generate_studio_widget` with interactive `3D Sphere Wrap` controls.

### 🛠️ Guided Setup Persistence & Adaptive Eye Calibration Fixes
- **Confirmed Save & Cross-Tab Sync**: `🪄 Guided Setup` now awaits server confirmation (`⏳ Saving...`) with `keepalive` persistence before closing, syncs calibrated settings immediately across Studio tabs and OBS overlays, and preserves existing user settings for any skipped or mic/camera-inactive steps.
- **Pop-Out Microphone & Adaptive Blink Thresholds**: Automatically activates and merges local microphone audio in the Guided Setup pop-out even when webcam frames stream from the main Studio tab, removes the hardcoded `0.45` blink-threshold floor so glasses/wink thresholds tune smoothly across `0.30`–`0.68` with `0.01` slider precision, fixes 4 automation/physics checkbox bindings, and adds a live **Calibrated Profile** status bar with one-click **Clear** under **👀 Eyes & Head**.

---

## [v0.0.9] — 2026-11-06

### 🪄 Guided Fullscreen Setup & Glasses/Headset Calibration Wizard
- **Self-Paced Audio-Cued Calibration (`🪄 Guided Setup`)**: Pop-out or maximize a fullscreen calibration wizard on your main monitor with Web Audio synthesizer chimes and automatic move detection (or press `Spacebar` anytime to capture/advance):
  - **Step 1 — Neutral & Silence**: Captures your resting open-eye floor behind glasses, lens-prism gaze offset, ambient microphone noise floor, and composite resting facial baselines.
  - **Step 2 — Blinks & Left/Right Winks**: Combines MediaPipe blendshapes with 3D landmark Eye Aspect Ratio (EAR) closure (`FuseBlinkScoreWithSquint`) to rescue glare-washed blinks, configure **Glare Assist**, and tune independent left/right wink thresholds without cheek-squint false triggers when smiling.
  - **Step 3 — Directional Head Turns**: Automatically detects headphone or thick glasses-frame occlusion angles (`Head-Turn Wink Cutoff`) and tunes your personal **Head Yaw** and **Head Pitch** multipliers.
  - **Step 4 — Boom-Mic Smile & Vowel Calibration**: Automatically re-weights left/right mouth corners when a headset boom mic shadows one side of your face, tunes **Mic Gain** and **Mouth Sensitivity**, and calibrates your speaking voice pitch (`Hz`) and vowel formants (`"AH"`, `"EE"`, `"OO"`, `"EH"`, `"OH"`).

### 🎭 Expressive Facial Tracking, 5-Vowel Lip-Sync & Frown Fine-Tuning
- **New Facial Expression Channels**: Track **Frown** (`frown` / `isFrowning`), **Cheek Puff** (`cheekPuff` / `isCheekPuff`), **Mouth Pucker** (`mouthPucker` / `isMouthPucker`), **Optical Tongue Out** (`tongueOut` / `isTongueOut`), **Jaw Shift** (`jawX`), **Nose Sneer** (`noseSneer` / `isSneering`), and **Eye Squint** (`eyeSquintL`/`R`) with live Studio telemetry meters (**Pucker / Puff** and **Frown / Tongue**).
- **Frown Threshold Slider & Live Gauge Marker**: Added a tunable **Frown Threshold** slider (`0.15`–`0.95`, default `0.40`) under **👄 Mouth & Audio** and a live threshold marker on the **Frown / Tongue** gauge bar, plus 90th-percentile resting baseline calibration so relaxed resting faces never trigger false frowns.
- **5-Vowel Visemes (`A`, `I`, `U`, `E`, `O`) & Voice Dynamics**: Real-time F1/F2 formant vowel classification shapes `#mouth_open` (or switches explicit `#mouth_a/i/u/e/o` layers), alongside fundamental voice pitch (`audioPitch`), high-energy **Shouting** (`isShouting`), and staccato **Laughing** (`isLaughing`) detection.
- **Head Depth Zoom (`Depth (Lean Z)`)**: Smoothly zooms your avatar in and out as you lean toward or away from your webcam, controlled by the **Depth Zoom (Lean Z)** slider (`0.0x`–`1.0x`, default `0.25x`) under **👀 Eyes & Head**.

### 📐 2.5D Head Perspective Skew & Foreshortening
- **Simulate 3D Head Turns (`2.5D Head Skew & Scale`)**: New toggle and **2.5D Skew / Scale Amount** slider (`0.0x`–`2.0x`) under **👀 Eyes & Head** that adds level horizontal head foreshortening, asymmetric near/far eye and eyebrow perspective scaling, vertical pitch foreshortening, and snout/muzzle depth parallax—giving 2D SVG characters natural 2.5D depth without diagonal mouth tilting.
- **Explicit `[Skew]` Rig Directive**: Character artists can also add `Skew {track: yaw, pitch; amount: ...}` directives directly to SVG layers in Inkscape.

### 🎨 Vector-Node Tri-Bot App Icon
- **Unified Application Branding**: Added the custom **Vector-Node Tri-Bot** icon across the Desktop Control Window, Windows Setup Wizard (`SVGTuber-Setup.exe`), Windows executable PE resources, and Web Studio.

---

## [v0.0.8] — 2026-11-01

### 📦 Windows Setup Installer (`SVGTuber-Setup.exe`) & Verified Self-Updater
- **Guided Windows Setup Wizard (`SVGTuber-Setup.exe`)**: Standalone Obsidian Slate setup installer that installs `svgtuber.exe`, creates Start Menu & Desktop shortcuts, registers `svgtuber` in your user `PATH`, creates a starter `Documents\SVGTuber\` workspace with all sample avatars (`avatar.svg`, `cow_avatar.svg`, `robot_avatar.svg`, `triangle_robot_avatar.svg`) and `accessories/`, and supports Repair and clean Uninstall.
- **Built-In SHA-256 Verified Self-Updater**: Check GitHub Releases and apply verified updates directly from the Desktop Control Window, the Web Studio header badge (`⬆ Update`), or the CLI (`svgtuber -check-update` / `svgtuber -update`).
- **Elgato Stream Deck Hardware Plugin**: Bundled `com.github.mrpoundsign.svgtuber.sdPlugin` with 4 hardware actions (**Toggle Expression**, **Trigger Timed Expression**, **Switch Avatar**, **Recalibrate Pose**) and version-aware **Install / Update / Reinstall** directly from the desktop window or Windows Setup Wizard.

### 🖥️ Desktop Control Window & Live Connection Monitor
- **Native Desktop Companion Window**: Launching `svgtuber` opens a compact desktop control window (with no background console pop-up on Windows) featuring one-click **Open Studio Control Page**, **Copy OBS Overlay URL**, **Open Overlay**, configurable **Server Port** (default `7420`), and **Avatar Workspace** controls.
- **Live Connected Studios & Overlays**: Real-time indicators show the exact number of connected Studio tabs (`🟢 Connected Studios`) and external OBS/browser overlays (`🟢 Connected Overlays`).
- **Persistent Activity Log (`svgtuber.log`)**: Tracks live server log entry counts and latest events in real time with one-click **Open Log File** and **Open Log Folder** buttons.

### 🎛️ Focused 3-Mode Web Studio & Face Auto-Zoom
- **Three Zero-Scroll Studio Workspaces**:
  - **🎥 Live Stage (Stream)**: Side-by-side Face Tracker and Live Avatar Stage above a full-width Expressions (`1`–`9`) & Equipped Accessories deck.
  - **🎀 Wardrobe & Props**: Live Avatar Stage paired directly with the Accessories & Props Closet and interactive Dressing Room.
  - **🎛️ Calibration & Life**: Always-visible Face Tracker, Live Avatar Stage, compact Live Telemetry Gauges, and tabbed calibration controls (**👄 Mouth & Audio**, **👀 Eyes & Head**, **✨ Idle Life & Physics**).
- **Camera Face Auto-Zoom (`🔍 Auto-Zoom: ON/OFF`)**: Automatically centers and zooms the webcam and 478-point MediaPipe landmark mesh onto your detected face across the full vertical and horizontal range.

### 👀 Blink Stabilization During Head Turns & SVG Preprocessing Fixes
- **Head-Turn Blink Stabilizer (`Prevent Head-Turn Wink`)**: Suppresses false one-eye winks caused by 3D camera foreshortening when turning your head, with a configurable **Head-Turn Wink Cutoff** (`10°`–`45°`, default `25°`) under **Eyes & Head** calibration.
- **Elliptical Arc (`A`/`a`) & Skew SVG Transform Support**: Fixes bounding-box pivot calculations on SVG paths using elliptical arcs (`A`/`a`) and `skewX`/`skewY` transforms during SVG preprocessing and interactive Studio widget generation.

### 🛡️ Streamer Mode Privacy Shield
- **One-Click Stream Privacy (`🛡️ Streamer Mode`)**: Synchronized across both the Desktop Control Window and Web Studio—hides raw webcam video (keeping the 478-point face mesh visible) and redacts OBS URLs, server ports, and local file paths when sharing your screen on stream.

---

## [v0.0.7] — 2026-10-28

### 🤖 AI Rigging Assistant & MCP Mode (`svgtuber -mcp`)
- **One-Binary MCP Support**: Launch SVGTuber directly as an AI rigging assistant for Claude Desktop, Cursor, or Antigravity using `svgtuber -mcp` (matching the ArtCraft toolset convention).
- **One-Click Auto-Rigging**: Automatically rig entire SVG characters—including head turns, neck follow, eye blinking, pupil tracking, independent eyebrows, ear/horn sway, and talking mouths—in a single command (`svgtuber_auto_rig`).
- **Interactive Studio Preview Widget**: Generate a standalone, zero-scroll HTML Studio Widget (`svgtuber_generate_studio_widget`) to test every slider (Head Yaw/Pitch/Roll, Mouth Open, Smile, Eye Gaze, Left/Right Blink, Left/Right Eyebrow) and expression button right in your browser before going live on stream.
- **Built-in Rig Health Checker**: Automatically catch and repair common SVG rigging issues like detached limbs, missing pivot points, or Illustrator/Vectorcraft CSS quirks (`svgtuber_validate_rig` and `svgtuber_clean_svg`).
- **Built-in Rigging Guides**: AI assistants connected to `svgtuber -mcp` automatically receive the Universal Layer Naming Convention and step-by-step rigging instructions on startup, and you can read the full guide in [`docs/MCP_GUIDE.md`](docs/MCP_GUIDE.md).

### 🤨 Independent Left & Right Eyebrow Tracking (`browL` & `browR`)
- **Expressive Eyebrows on Stream**: Raise one eyebrow, raise both in surprise, or furrow your brows! SVGTuber now tracks your **Left** and **Right** eyebrows independently (`browL` and `browR`) across the Studio tracker and OBS overlay.
- **Live Studio Eyebrow Meters & Sensitivity Slider**: Added live **Brow Left** and **Brow Right** meters under *Facial Blendshapes* and a new **Eyebrow Range** sensitivity slider (`0.0x`–`3.0x`) under *Eyes & Head Pose* in the Studio dashboard.
- **Neutral Pose Calibration**: Clicking **Set Neutral Pose** now calibrates your resting eyebrow position alongside your head angle, mouth, and smile.

### 🎨 New Ready-to-Use Sample Avatars
- **Cow Avatar (`testdata/cow_avatar.svg`)**: Expressive chibi cow character with ear and horn sway, ringing cowbell physics, independent winking and eyebrow movement, and a chewing cud expression.
- **Retro TV Robot Avatar (`testdata/robot_avatar.svg`)**: CRT-screen robot with glowing cyan eyes, bobbing spring antenna, independent eyebrows, and a `100% NOT AI` badge.
- **Triangle Mecha Robot Avatar (`testdata/triangle_robot_avatar.svg`)**: Sleek inverted-triangle synth-bot with dual glowing antennae, hydraulic neck pistons, and independent LED eyes and brows.

---

## [v0.0.6] — 2026-10-12

### 🔒 Multi-Tab Session Lock & Jitter Prevention
- **Eliminated Multi-Tab Jitter**: Opening multiple Studio tabs at once no longer causes competing camera streams to vibrate your avatar. SVGTuber automatically locks tracking to a single active tab.
- **Take Over Tracking Button**: Secondary Studio tabs display a clear banner with a one-click **Take Over Tracking** button to switch control seamlessly.

### 📷 Camera & Avatar Switcher Improvements
- **Automatic Camera Shutdown in Audio-Only Mode**: Switching to **Audio Only** mode immediately turns off your webcam and releases camera hardware for privacy and lower CPU usage.
- **Cleaner Avatar Dropdown**: Accessory SVG files inside `accessories/` are automatically hidden from the main Avatar Switcher list.

---

## [v0.0.5] — 2026-10-12

### 👁️ Independent Eye Blinking, Winking & Gaze Polish
- **Left & Right Eye Threshold Sliders**: Tune left and right eye blink sensitivity independently in Studio, with a **Blink Sync Delay** slider (`0–150ms`) for natural bilateral blinks and clean intentional winks.
- **Wink-is-Blink Accessibility Toggle**: Optional **Mirror Eyes** toggle so winking either eye triggers a clean full blink on both eyes.
- **Natural Mirrored Pupil Gaze**: Looking left or right moves your avatar's pupils in the matching screen direction like a natural mirror.

---

## [v0.0.4] — 2026-10-11

### 🪞 Modular Accessories Closet & Interactive Dressing Room
- **Attach Props to Any Avatar**: Drop standalone SVG props (like `sunglasses.svg`, `cat_ears.svg`, or `sweat_drop.svg`) into an `accessories/` folder and equip them on any avatar without editing the main character file.
- **Live Dressing Room Mirror**: Position, scale, stretch, rotate, and layer accessories in front of or behind your avatar with a live zoomed mirror, pixel nudge D-pad, and Rest Pose toggle.
- **Per-Avatar Accessory Presets**: Equipped accessories and their exact placements are saved automatically per avatar.

---

## [v0.0.3] — 2026-10-10

### ✨ Expressive Directives, Hair Physics & Autonomous Life
- **Spring & Pendulum Hair Physics (`[Sway]`, `[Physics]`, `[Chain]`)**: Lifelike secondary motion and multi-segment chain whip for hair bangs, ponytails, animal ears, ribbons, and tails.
- **Voice-Reactive Bounce (`[Bounce]`)**: Energetic audio-driven hop and squash-and-stretch when speaking.
- **Autonomous Idle Life**: Configurable **Auto-Blink**, **Auto-Gaze** (subtle pupil micro-glances), and **Auto-Tilt** (gentle breathing sway) keep your avatar alive even when the camera is off.
- **Studio Hotkeys (`1`–`9`) & Stream Deck Webhooks**: Toggle custom expressions (`isBlush`, `isSweat`, etc.) with number keys or HTTP webhook URLs.
