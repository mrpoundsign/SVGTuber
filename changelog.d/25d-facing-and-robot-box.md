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
