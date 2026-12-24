/**
 * SVGTuber Overlay Entry Point
 */

import type { ParamFrame, AccessoryConfig, RigDefinition } from "../shared/types.ts";
import { evaluateCondition, parseDirectiveString, parseDuration, type DirectiveItem } from "./directives.ts";
import {
  resolvePivot,
  computeMouthExclusivity,
  computeEyeExclusivity,
  findAnchorTarget,
  classifyRigBindings25D,
  compute25DPerspective,
  formatPivotScaleSkewTransform,
  softArcDeg,
  computeNeckRollArc,
  computeTransformMirrorSign,
  computeSphericalEyePaths,
  type SphericalEyeMetrics,
  type AvatarGeometryProfile,
  type RigBinding,
} from "./rig.ts";
import {
  createSmoothedPoseState,
  stepSmoothedPose,
  stepBounceEnvelope,
  stepDampedSpring,
  mapLegacySpringParams,
} from "./physics.ts";
import {
  computeAnchorCenter,
  buildAccessoryTransform,
  buildAccessoryTransform25D,
  classifyAccessory25D,
  isAccessoryVisible,
} from "./accessories.ts";

(() => {
  const container = document.getElementById("avatar-container") as HTMLElement | null;
  const statusIndicator = document.getElementById("status-indicator") as HTMLElement | null;
  if (!container) return;

  let socket: WebSocket | null = null;
  let reconnectTimer: any = null;

  let activeRigBindings: RigBinding[] = [];
  let boundMouthNeutral: SVGGraphicsElement | null = null;
  let boundMouthNeutralBaseTransform = "";
  let boundMouthSmile: SVGGraphicsElement | null = null;
  let boundMouthOpen: SVGGraphicsElement | null = null;
  let boundMouthOpenBaseTransform = "";
  let boundOpenCx = 256;
  let boundOpenCy = 310;
  let boundMouthA: SVGGraphicsElement | null = null;
  let boundMouthI: SVGGraphicsElement | null = null;
  let boundMouthU: SVGGraphicsElement | null = null;
  let boundMouthE: SVGGraphicsElement | null = null;
  let boundMouthO: SVGGraphicsElement | null = null;
  let boundMouthFrown: SVGGraphicsElement | null = null;
  let boundMouthFrownIsAuto = false;
  let boundFrownCx = 256;
  let boundFrownCy = 310;
  let boundMouthTongue: SVGGraphicsElement | null = null;
  let boundTongueCx = 256;
  let boundTongueTopY = 315;
  let boundEyesOpen: SVGGraphicsElement | null = null;
  let boundEyesClosed: SVGGraphicsElement | null = null;
  let boundEyeOpenL: SVGGraphicsElement | null = null;
  let boundEyeClosedL: SVGGraphicsElement | null = null;
  let boundEyeOpenR: SVGGraphicsElement | null = null;
  let boundEyeClosedR: SVGGraphicsElement | null = null;

  interface BoundSphericalEye {
    metrics: SphericalEyeMetrics;
    openGroup: SVGGraphicsElement;
    closedGroup: SVGGraphicsElement | null;
    clipPathPath: SVGPathElement;
    scleraPathEl: SVGPathElement | null;
    lashEl: SVGPathElement | null;
    lidStrokeEl: SVGPathElement | null;
    autoLidStrokeEl: SVGPathElement | null;
    shadowEl: SVGPathElement | null;
    creaseEl: SVGPathElement | null;
    bottomLidEl: SVGPathElement | null;
    curClosure: number;
    velClosure: number;
    curSquint: number;
    velSquint: number;
    lastAppliedClosure: number;
    lastAppliedSquint: number;
  }

  let sphericalEyeL: BoundSphericalEye | null = null;
  let sphericalEyeR: BoundSphericalEye | null = null;
  let activeAvatarIsMechanical = false;
  let activeAvatarForceSpherical = false;
  let activeGeoProfile: AvatarGeometryProfile | null = null;

  let activeExpressions: Record<string, boolean> = {};
  let activeAccessories: AccessoryConfig[] = [];
  const accessorySVGCache = new Map<string, string>();
  const urlParams = new URLSearchParams(window.location.search);
  const isFreezeMode = urlParams.has("freeze") || urlParams.has("rest");

  let latestParams: Partial<ParamFrame> = {
    present: false,
    headYaw: 0,
    headPitch: 0,
    headRoll: 0,
    headX: 0,
    headY: 0,
    headZ: 0,
    eyeX: 0,
    eyeY: 0,
    blinkL: 0,
    blinkR: 0,
    mouthOpen: 0,
    smile: 0,
    browUp: 0,
    browL: 0,
    browR: 0,
    mouthThreshold: 0.08,
    blinkThreshold: 0.45,
    blinkThresholdL: 0.45,
    blinkThresholdR: 0.45,
    blinkSyncDelayMs: 50,
  };
  let animLoopStarted = false;

  // Live settings override & interactive 2.5D turn preview state so toggling the checkbox
  // or dragging the slider in Studio takes effect immediately (even with camera off or stationary).
  let perspSkewOverride: { enabled?: boolean; amount?: number; facingYaw?: number } = {};
  let perspPreviewUntil = 0;
  let perspPreviewStart = 0;

  function applySettingsOverride(settings: any, preview25D = false) {
    if (!settings || !settings.tracking) return;
    const t = settings.tracking;
    if (typeof t.perspectiveSkewEnabled === "boolean") {
      perspSkewOverride.enabled = t.perspectiveSkewEnabled;
      latestParams.perspectiveSkewEnabled = t.perspectiveSkewEnabled;
    }
    if (typeof t.perspectiveSkewAmount === "number" && !isNaN(t.perspectiveSkewAmount)) {
      perspSkewOverride.amount = t.perspectiveSkewAmount;
      latestParams.perspectiveSkewAmount = t.perspectiveSkewAmount;
    }
    if (typeof t.facingYaw === "number" && !isNaN(t.facingYaw)) {
      perspSkewOverride.facingYaw = t.facingYaw;
      latestParams.facingYaw = t.facingYaw;
    }
    if (typeof t.physicsEnabled === "boolean") {
      latestParams.physicsEnabled = t.physicsEnabled;
    }
    if (typeof t.physicsAmount === "number" && !isNaN(t.physicsAmount)) {
      latestParams.physicsAmount = t.physicsAmount;
    }
    if (typeof t.depthZoomAmount === "number" && !isNaN(t.depthZoomAmount)) {
      latestParams.depthZoomAmount = t.depthZoomAmount;
    }
    const hasPositivePerspAmt =
      perspSkewOverride.amount === undefined || perspSkewOverride.amount > 0;
    if (preview25D && perspSkewOverride.enabled && hasPositivePerspAmt) {
      const now = performance.now();
      if (now >= perspPreviewUntil) {
        perspPreviewStart = now;
      }
      perspPreviewUntil = now + 2200;
    } else if (!perspSkewOverride.enabled || !hasPositivePerspAmt) {
      perspPreviewUntil = 0;
    }
  }

  try {
    const rawSaved = localStorage.getItem("svgtuber_persp_skew");
    if (rawSaved) {
      const parsed = JSON.parse(rawSaved);
      if (typeof parsed.enabled === "boolean") {
        perspSkewOverride.enabled = parsed.enabled;
        latestParams.perspectiveSkewEnabled = parsed.enabled;
      }
      if (typeof parsed.amount === "number" && !isNaN(parsed.amount)) {
        perspSkewOverride.amount = parsed.amount;
        latestParams.perspectiveSkewAmount = parsed.amount;
      }
      if (typeof parsed.facingYaw === "number" && !isNaN(parsed.facingYaw)) {
        perspSkewOverride.facingYaw = parsed.facingYaw;
        latestParams.facingYaw = parsed.facingYaw;
      }
    }
  } catch {}

  if (typeof BroadcastChannel !== "undefined") {
    try {
      const settingsChannel = new BroadcastChannel("svgtuber_settings");
      settingsChannel.onmessage = (ev) => {
        const data = ev.data;
        if (data && data.type === "settings_update" && data.settings) {
          applySettingsOverride(data.settings, Boolean(data.preview25D));
        }
      };
    } catch {}
  }

  window.addEventListener("storage", (ev) => {
    if (ev.key === "svgtuber_persp_skew" && ev.newValue) {
      try {
        const parsed = JSON.parse(ev.newValue);
        if (typeof parsed.enabled === "boolean") {
          perspSkewOverride.enabled = parsed.enabled;
          latestParams.perspectiveSkewEnabled = parsed.enabled;
        }
        if (typeof parsed.amount === "number" && !isNaN(parsed.amount)) {
          perspSkewOverride.amount = parsed.amount;
          latestParams.perspectiveSkewAmount = parsed.amount;
        }
        if (typeof parsed.facingYaw === "number" && !isNaN(parsed.facingYaw)) {
          perspSkewOverride.facingYaw = parsed.facingYaw;
          latestParams.facingYaw = parsed.facingYaw;
        }
        if (parsed.previewAt && Date.now() - parsed.previewAt < 1500 && perspSkewOverride.enabled) {
          const now = performance.now();
          if (now >= perspPreviewUntil) {
            perspPreviewStart = now;
          }
          perspPreviewUntil = now + 2200;
        }
      } catch {}
    }
  });

  async function fetchInitialSettings() {
    try {
      const res = await fetch(`/api/settings?t=${Date.now()}`);
      if (!res.ok) return;
      const data = await res.json();
      if (data && data.settings) {
        applySettingsOverride(data.settings, false);
      }
    } catch {}
  }

  function setStatus(text: string, visible = false) {
    if (statusIndicator) {
      statusIndicator.textContent = text;
      if (visible) {
        document.body.classList.add("show-status");
      } else {
        document.body.classList.remove("show-status");
      }
    }
  }

  async function loadRig() {
    try {
      const res = await fetch(`/rig.json?t=${Date.now()}`);
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}: ${res.statusText}`);
      }
      const rigDef = await res.json();
      bindRig(rigDef);
    } catch (err) {
      console.warn("[SVGTuber] Could not load rig.json:", err);
    }
  }

  function bindRig(rigDef: any) {
    const accessoryBindings = activeRigBindings.filter((b) => b.isAccessoryBinding);
    activeRigBindings = [];
    boundMouthNeutral = null;
    boundMouthNeutralBaseTransform = "";
    boundMouthSmile = null;
    boundMouthOpen = null;
    boundMouthOpenBaseTransform = "";
    boundMouthA = null;
    boundMouthI = null;
    boundMouthU = null;
    boundMouthE = null;
    boundMouthO = null;
    boundMouthFrown = null;
    boundMouthFrownIsAuto = false;
    boundMouthTongue = null;
    boundEyesOpen = null;
    boundEyesClosed = null;
    boundEyeOpenL = null;
    boundEyeClosedL = null;
    boundEyeOpenR = null;
    boundEyeClosedR = null;
    sphericalEyeL = null;
    sphericalEyeR = null;

    if (!rigDef || !rigDef.elements || rigDef.elements.length === 0) {
      activeRigBindings = accessoryBindings;
      return;
    }

    const svg = container!.querySelector("svg");
    if (!svg) {
      activeRigBindings = accessoryBindings;
      return;
    }

    svg.querySelector("#svgtuber_mouth_frown_auto")?.remove();

    rigDef.elements.forEach((elem: any) => {
      let el: SVGGraphicsElement | null = elem.id ? svg.querySelector(`#${CSS.escape(elem.id)}`) : null;
      if (!el && elem.label) {
        el = svg.querySelector(`[data-name="${CSS.escape(elem.label)}"]`);
      }
      if (!el && elem.label) {
        el = svg.querySelector(`[inkscape\\:label="${CSS.escape(elem.label)}"]`);
      }
      if (!el && elem.label) {
        el = svg.querySelector(`[aria-label="${CSS.escape(elem.label)}"]`);
      }
      if (!el) return;

      if (!el.id && elem.id) {
        el.id = elem.id;
      }

      const lowerId = (elem.id || "").toLowerCase();
      const lowerLabel = (elem.label || "").toLowerCase();

      if (
        lowerId === "mouth_neutral" ||
        lowerId === "mouth_resting_group" ||
        lowerLabel.includes("mouth neutral") ||
        lowerLabel.includes("mouth_resting")
      ) {
        boundMouthNeutral = el;
        boundMouthNeutralBaseTransform = el.getAttribute("transform") || "";
      }
      if (
        lowerId === "mouth_smile" ||
        lowerId === "mouth_smile_group" ||
        lowerLabel.includes("mouth smile") ||
        lowerLabel.includes("mouth_smile")
      ) {
        boundMouthSmile = el;
      }
      if (
        lowerId === "mouth_open" ||
        lowerId === "mouth_open_group" ||
        lowerLabel.includes("mouth open") ||
        lowerLabel.includes("mouth_open")
      ) {
        boundMouthOpen = el;
      }
      if (
        lowerId === "mouth_frown" ||
        lowerId === "mouth_frown_group" ||
        lowerLabel.includes("mouth frown") ||
        lowerLabel.includes("mouth_frown")
      ) {
        boundMouthFrown = el;
      }
      if (lowerId === "mouth_a" || lowerLabel.includes("mouth a") || lowerLabel.includes("viseme_a")) {
        boundMouthA = el;
      }
      if (lowerId === "mouth_i" || lowerLabel.includes("mouth i") || lowerLabel.includes("viseme_i")) {
        boundMouthI = el;
      }
      if (lowerId === "mouth_u" || lowerLabel.includes("mouth u") || lowerLabel.includes("viseme_u")) {
        boundMouthU = el;
      }
      if (lowerId === "mouth_e" || lowerLabel.includes("mouth e") || lowerLabel.includes("viseme_e")) {
        boundMouthE = el;
      }
      if (lowerId === "mouth_o" || lowerLabel.includes("mouth o") || lowerLabel.includes("viseme_o")) {
        boundMouthO = el;
      }
      if (lowerId === "eyes_open" || lowerLabel.includes("eyes open")) boundEyesOpen = el;
      if (lowerId === "eyes_closed" || lowerLabel.includes("eyes closed")) boundEyesClosed = el;
      if (
        lowerId === "eye_open_left" ||
        lowerId === "eye_open_left_group" ||
        lowerLabel.includes("left eye open") ||
        lowerLabel.includes("eye_open_left")
      ) {
        boundEyeOpenL = el;
      }
      if (
        lowerId === "eye_closed_left" ||
        lowerId === "eye_closed_left_group" ||
        lowerLabel.includes("left eye closed") ||
        lowerLabel.includes("eye_closed_left")
      ) {
        boundEyeClosedL = el;
      }
      if (
        lowerId === "eye_open_right" ||
        lowerId === "eye_open_right_group" ||
        lowerLabel.includes("right eye open") ||
        lowerLabel.includes("eye_open_right")
      ) {
        boundEyeOpenR = el;
      }
      if (
        lowerId === "eye_closed_right" ||
        lowerId === "eye_closed_right_group" ||
        lowerLabel.includes("right eye closed") ||
        lowerLabel.includes("eye_closed_right")
      ) {
        boundEyeClosedR = el;
      }

      if (el.dataset.svgtuberBaseTransform === undefined) {
        el.dataset.svgtuberBaseTransform = elem.transform || el.getAttribute("transform") || "";
      }
      const baseTransform = elem.transform || el.dataset.svgtuberBaseTransform || "";
      if (baseTransform) {
        el.setAttribute("transform", baseTransform);
      } else {
        el.removeAttribute("transform");
      }

      let cx = 0,
        cy = 0;
      let measuredBBox: { x: number; y: number; width: number; height: number } | undefined;
      const prevDisplay = el.style.display;
      const isHidden = getComputedStyle(el).display === "none" || prevDisplay === "none";
      if (isHidden) {
        el.style.display = "inline";
      }

      try {
        const bbox = el.getBBox();
        measuredBBox = { x: bbox.x, y: bbox.y, width: bbox.width, height: bbox.height };
        const directives = (elem.directives || []) as DirectiveItem[];
        let explicitPivot: string | undefined;
        for (const d of directives) {
          const params = (d.params || (d as any).Params || {}) as Record<string, string>;
          if (params.pivot) {
            explicitPivot = params.pivot;
            break;
          }
        }
        const p = resolvePivot(explicitPivot, bbox, (id) => {
          const targetEl = svg.querySelector<SVGGraphicsElement>(id);
          return targetEl ? targetEl.getBBox() : null;
        });
        cx = p.cx;
        cy = p.cy;
      } catch (e) {
        console.warn(`[SVGTuber] getBBox failed for #${elem.id}:`, e);
      } finally {
        if (isHidden) {
          el.style.display = prevDisplay;
        }
      }

      activeRigBindings.push({
        el,
        id: elem.id || el.id || "",
        label: elem.label || "",
        cx,
        cy,
        bbox: measuredBBox,
        baseTransform,
        directives: (elem.directives || []) as DirectiveItem[],
      });
    });

    activeRigBindings.push(...accessoryBindings);

    // Auto-synthesize a frown mouth curve if the SVG has a smile mouth but no dedicated frown layer
    const smileEl = boundMouthSmile as SVGGraphicsElement | null;
    if (!boundMouthFrown && smileEl && smileEl.parentElement) {
      try {
        const prevDisp = smileEl.style.display;
        smileEl.style.display = "inline";
        const sb = smileEl.getBBox();
        smileEl.style.display = prevDisp;
        boundFrownCx = sb.x + sb.width / 2;
        boundFrownCy = sb.y + sb.height / 2;

        const frownClone = smileEl.cloneNode(true) as SVGGraphicsElement;
        frownClone.id = "svgtuber_mouth_frown_auto";
        frownClone.querySelectorAll('[id*="Tongue" i], [id*="tongue" i]').forEach((n) => n.remove());
        frownClone.style.display = "none";
        smileEl.parentElement.insertBefore(frownClone, smileEl.nextSibling);
        boundMouthFrown = frownClone;
        boundMouthFrownIsAuto = true;
        activeRigBindings.push({
          el: frownClone,
          id: frownClone.id,
          label: "mouth_frown_auto",
          cx: boundFrownCx,
          cy: boundFrownCy,
          bbox: { x: sb.x, y: sb.y, width: sb.width, height: sb.height },
          baseTransform: frownClone.getAttribute("transform") || "",
          directives: [],
        });
      } catch (e) {
        console.warn("[SVGTuber] Could not auto-synthesize frown layer:", e);
      }
    }

    // Bind open mouth center and tongue sub-element inside open mouth for procedural vowel & tongue shaping
    const openEl = boundMouthOpen as SVGGraphicsElement | null;
    if (openEl) {
      boundMouthOpenBaseTransform = openEl.getAttribute("transform") || "";
      try {
        const prevOpenDisp = openEl.style.display;
        openEl.style.display = "inline";
        const ob = openEl.getBBox();
        openEl.style.display = prevOpenDisp;
        boundOpenCx = ob.x + ob.width / 2;
        boundOpenCy = ob.y + ob.height / 2;
      } catch {}
    }
    const tongueScope = openEl || svg;
    boundMouthTongue = tongueScope.querySelector<SVGGraphicsElement>(
      "#Mouth_Tongue, #mouth_tongue, #path18"
    );
    if (boundMouthTongue && openEl) {
      try {
        const prevOpenDisp = openEl.style.display;
        openEl.style.display = "inline";
        const tb = boundMouthTongue.getBBox();
        openEl.style.display = prevOpenDisp;
        boundTongueCx = tb.x + tb.width / 2;
        boundTongueTopY = tb.y;
      } catch {}
    }

    const domAccs = svg.querySelectorAll<SVGGraphicsElement>(".svgtuber-accessory");
    domAccs.forEach((accGroup) => scanAndBindAccessoryDirectives(accGroup));

    // Bind spherical partial-closure eyelid & lash deformers for anatomical eyes (sclera + iris/pupil)
    sphericalEyeL = bindSphericalEyeRig(svg, "left", boundEyeOpenL, boundEyeClosedL);
    sphericalEyeR = bindSphericalEyeRig(svg, "right", boundEyeOpenR, boundEyeClosedR);

    // Precompute normalized ellipsoid coordinates (_sideOffset, _vertOffset), anatomical 3D role (_partRole),
    // and mechanical vs. organic avatar profile once at bind time for zero-overhead 60 FPS rendering.
    const geoProfile = classifyRigBindings25D(
      svg,
      activeRigBindings,
      computeTargetAnchorCenter(svg as any, svg)
    );
    activeGeoProfile = geoProfile;
    activeAvatarIsMechanical = geoProfile.isMechanical;
    activeAvatarForceSpherical = geoProfile.forceSpherical;

    console.log(`[SVGTuber] Bound ${activeRigBindings.length} elements to rig directives.`);

    if (!animLoopStarted) {
      animLoopStarted = true;
      requestAnimationFrame(animateLoop);
    }
  }

  function rememberAndRestoreOrigPathD(el: SVGPathElement | null): void {
    if (!el) return;
    if (el.dataset.svgtuberOrigD === undefined) {
      el.dataset.svgtuberOrigD = el.getAttribute("d") || "";
    } else if (el.dataset.svgtuberOrigD) {
      el.setAttribute("d", el.dataset.svgtuberOrigD);
    }
  }

  function isDarkScreenFill(el: SVGGraphicsElement): boolean {
    let raw = (el.getAttribute("fill") || "").trim().toLowerCase();
    if (!raw || raw.startsWith("url(")) {
      try {
        raw = (getComputedStyle(el).fill || "").trim().toLowerCase();
      } catch {
        return false;
      }
    }
    let r = 255,
      g = 255,
      b = 255;
    const hex6 = raw.match(/^#([0-9a-f]{6})$/i);
    const hex3 = raw.match(/^#([0-9a-f]{3})$/i);
    const rgbMatch = raw.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
    if (hex6) {
      r = parseInt(hex6[1].slice(0, 2), 16);
      g = parseInt(hex6[1].slice(2, 4), 16);
      b = parseInt(hex6[1].slice(4, 6), 16);
    } else if (hex3) {
      r = parseInt(hex3[1][0] + hex3[1][0], 16);
      g = parseInt(hex3[1][1] + hex3[1][1], 16);
      b = parseInt(hex3[1][2] + hex3[1][2], 16);
    } else if (rgbMatch) {
      r = parseInt(rgbMatch[1], 10);
      g = parseInt(rgbMatch[2], 10);
      b = parseInt(rgbMatch[3], 10);
    } else {
      return false;
    }
    const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
    return lum < 0.28;
  }

  function isMechanicalOrRobotEye(
    svg: SVGSVGElement,
    openGroup: SVGGraphicsElement,
    scleraEl: SVGGraphicsElement,
    hasOrganicLid: boolean
  ): boolean {
    const groupMeta = `${openGroup.id || ""} ${openGroup.getAttribute("inkscape:label") || ""} ${openGroup.getAttribute("data-name") || ""}`;
    if (/eye_round|no_spherical|lens_eye|spherical\s*:\s*false/i.test(groupMeta)) {
      return true;
    }
    if (hasOrganicLid) {
      return false;
    }
    const titleText = `${svg.querySelector("title")?.textContent || ""} ${svg.getAttribute("sodipodi:docname") || ""}`.replace(
      /[_.-]+/g,
      " "
    );
    if (/\b(robot|mech|mecha|cyber|droid)\b/i.test(titleText)) {
      return true;
    }
    if (
      svg.querySelector(
        '[id*="Visor" i], [id*="Faceplate" i], [id*="Chassis" i], [id*="Neck_Pistons" i], [id*="Chest_Core" i], [data-name*="Visor" i]'
      )
    ) {
      return true;
    }
    return isDarkScreenFill(scleraEl);
  }

  function applySphericalEyeDom(eye: BoundSphericalEye, closure: number, squint: number): void {
    const sp = computeSphericalEyePaths(eye.metrics, closure, squint);
    eye.clipPathPath.setAttribute("d", sp.apertureD);
    if (eye.scleraPathEl) {
      eye.scleraPathEl.setAttribute("d", sp.apertureD);
    }
    if (eye.lashEl) {
      eye.lashEl.setAttribute("d", sp.lashCrescentD);
    }
    if (eye.lidStrokeEl) {
      eye.lidStrokeEl.setAttribute("d", sp.lidStrokeD);
    }
    if (eye.autoLidStrokeEl) {
      eye.autoLidStrokeEl.style.display = "inline";
      eye.autoLidStrokeEl.setAttribute("d", sp.lidStrokeD);
    }
    if (eye.shadowEl) {
      eye.shadowEl.setAttribute("d", sp.shadowD);
    }
    if (eye.creaseEl) {
      eye.creaseEl.setAttribute("d", sp.creaseD);
    }
    if (eye.bottomLidEl) {
      eye.bottomLidEl.setAttribute("d", sp.bottomLidD);
    }
    eye.lastAppliedClosure = closure;
    eye.lastAppliedSquint = squint;
  }

  function bindSphericalEyeRig(
    svg: SVGSVGElement,
    side: "left" | "right",
    openGroup: SVGGraphicsElement | null,
    closedGroup: SVGGraphicsElement | null
  ): BoundSphericalEye | null {
    if (!openGroup) return null;

    openGroup.querySelectorAll(".svgtuber-auto-upper-lash, .svgtuber-spherical-sclera").forEach((n) => n.remove());
    openGroup.querySelectorAll<SVGGraphicsElement>("[data-svgtuber-hidden-circle]").forEach((ch) => {
      ch.style.display = "";
      delete ch.dataset.svgtuberHiddenCircle;
    });

    const pupilGroup = openGroup.querySelector<SVGGraphicsElement>(
      '[id*="Pupil" i], [id*="Iris" i], [inkscape\\:label*="Pupil" i], [data-name*="Pupil" i]'
    );
    // Skip non-anatomical digital/visor eyes without iris/pupil
    if (!pupilGroup) return null;

    let scleraEl: SVGGraphicsElement | null = null;
    let lashEl: SVGPathElement | null = null;
    let lidStrokeEl: SVGPathElement | null = null;
    let shadowEl: SVGPathElement | null = null;
    let creaseEl: SVGPathElement | null = null;
    let bottomLidEl: SVGPathElement | null = null;

    const candidates = Array.from(openGroup.children).filter(
      (ch) => ch !== pupilGroup && !ch.contains(pupilGroup)
    ) as SVGGraphicsElement[];

    const innerWrap = openGroup.querySelector(".svgtuber-pupil-clip-wrap");
    if (innerWrap) {
      Array.from(innerWrap.children).forEach((ch) => {
        if (ch !== pupilGroup && !candidates.includes(ch as SVGGraphicsElement)) {
          candidates.push(ch as SVGGraphicsElement);
        }
      });
    }

    for (const child of candidates) {
      const tag = child.tagName.toLowerCase();
      const idMeta = `${child.id || ""} ${child.getAttribute("inkscape:label") || ""} ${child.getAttribute("data-name") || ""}`;
      if (tag === "path") {
        const pathChild = child as SVGPathElement;
        if (/eyelash_top|lash_top|upper_lash/i.test(idMeta)) {
          lashEl = pathChild;
          continue;
        }
        if (/eyelid_top|upper_lid/i.test(idMeta)) {
          lidStrokeEl = pathChild;
          continue;
        }
        if (/eye_shadow|sclera_shadow|lid_shadow/i.test(idMeta)) {
          shadowEl = pathChild;
          continue;
        }
        if (/lid_crease|eye_crease|double_lid/i.test(idMeta)) {
          creaseEl = pathChild;
          continue;
        }
        if (/eyelid_bottom|lower_lid|bottom_lid/i.test(idMeta)) {
          bottomLidEl = pathChild;
          continue;
        }
      }
      if (!scleraEl && (tag === "path" || tag === "circle" || tag === "ellipse")) {
        const fillAttr = (child.getAttribute("fill") || "").toLowerCase();
        const computedFill = (() => {
          try {
            return (getComputedStyle(child).fill || "").toLowerCase();
          } catch {
            return "";
          }
        })();
        if (fillAttr !== "none" && computedFill !== "none") {
          scleraEl = child;
        }
      }
    }

    if (!scleraEl) return null;

    const origScleraPath = scleraEl.tagName.toLowerCase() === "path" ? (scleraEl as SVGPathElement) : null;
    rememberAndRestoreOrigPathD(origScleraPath);
    rememberAndRestoreOrigPathD(lashEl);
    rememberAndRestoreOrigPathD(lidStrokeEl);
    rememberAndRestoreOrigPathD(shadowEl);
    rememberAndRestoreOrigPathD(creaseEl);
    rememberAndRestoreOrigPathD(bottomLidEl);

    // Keep robot / mechanical lens eyes 100% round at all times!
    if (isMechanicalOrRobotEye(svg, openGroup, scleraEl, Boolean(lashEl || lidStrokeEl))) {
      return null;
    }

    const prevDisp = openGroup.style.display;
    const wasHidden = getComputedStyle(openGroup).display === "none" || prevDisp === "none";
    if (wasHidden) openGroup.style.display = "inline";

    let bx = 0,
      by = 0,
      bw = 0,
      bh = 0;
    let wingOuter: number | undefined;
    let wingInner: number | undefined;
    let lashThickness: number | undefined;

    try {
      const sb = scleraEl.getBBox();
      bx = sb.x;
      by = sb.y;
      bw = sb.width;
      bh = sb.height;
      if (lashEl) {
        const lb = lashEl.getBBox();
        if (lb.width > 0) {
          wingOuter =
            side === "left"
              ? Math.max(0, bx - lb.x)
              : Math.max(0, lb.x + lb.width - (bx + bw));
          wingInner =
            side === "left"
              ? Math.max(0, lb.x + lb.width - (bx + bw))
              : Math.max(0, bx - lb.x);
          lashThickness = Math.max(3.5, Math.min(bh * 0.22, bh * 0.155));
        }
      }
    } catch {
      if (wasHidden) openGroup.style.display = prevDisp;
      return null;
    }

    if (wasHidden) openGroup.style.display = prevDisp;
    if (bw < 12 || bh < 8) return null;

    const svgNs = "http://www.w3.org/2000/svg";
    let defs = svg.querySelector("defs");
    if (!defs) {
      defs = document.createElementNS(svgNs, "defs");
      svg.insertBefore(defs, svg.firstChild);
    }

    const clipId = `svgtuber_eye_clip_${side}`;
    defs.querySelector(`#${clipId}`)?.remove();
    const clipEl = document.createElementNS(svgNs, "clipPath");
    clipEl.setAttribute("id", clipId);
    clipEl.setAttribute("clipPathUnits", "userSpaceOnUse");
    const clipPathPath = document.createElementNS(svgNs, "path");
    clipEl.appendChild(clipPathPath);
    defs.appendChild(clipEl);

    // Upgrade <circle>/<ellipse> scleras (e.g. classic_avatar.svg) to a <path> with preserved stroke/fill
    // so the sclera outline continuously follows the eye shape instead of getting clipped off.
    let scleraPathEl: SVGPathElement | null = origScleraPath;
    if (!scleraPathEl) {
      const synthPath = document.createElementNS(svgNs, "path");
      synthPath.setAttribute("class", `svgtuber-spherical-sclera ${scleraEl.getAttribute("class") || ""}`.trim());
      for (const attr of ["fill", "stroke", "stroke-width", "stroke-linejoin", "opacity"]) {
        const val = scleraEl.getAttribute(attr);
        if (val !== null) synthPath.setAttribute(attr, val);
      }
      if (!synthPath.hasAttribute("stroke-linejoin")) {
        synthPath.setAttribute("stroke-linejoin", "round");
      }
      openGroup.insertBefore(synthPath, scleraEl);
      scleraEl.dataset.svgtuberHiddenCircle = "1";
      scleraEl.style.display = "none";
      scleraPathEl = synthPath;
    }

    // Stationary local-space wrapper around pupilGroup (and shadow) so pupil translations
    // clip cleanly inside the spherical eye aperture!
    let clipWrap = openGroup.querySelector<SVGGElement>(".svgtuber-pupil-clip-wrap");
    if (!clipWrap) {
      clipWrap = document.createElementNS(svgNs, "g");
      clipWrap.setAttribute("class", "svgtuber-pupil-clip-wrap");
      openGroup.insertBefore(clipWrap, pupilGroup);
      if (shadowEl) {
        clipWrap.appendChild(shadowEl);
      }
      clipWrap.appendChild(pupilGroup);
    }
    clipWrap.setAttribute("clip-path", `url(#${clipId})`);

    // Ensure stroked upper lid sits in front of the clipped pupil so partial closure draws over the iris
    if (lidStrokeEl && lidStrokeEl.parentNode === openGroup) {
      openGroup.appendChild(lidStrokeEl);
    }

    let autoLidStrokeEl: SVGPathElement | null = null;
    if (!lashEl && !lidStrokeEl) {
      let baseStroke = scleraEl.getAttribute("stroke") || "";
      let baseStrokeW = parseFloat(scleraEl.getAttribute("stroke-width") || "");
      if (!baseStroke || isNaN(baseStrokeW)) {
        try {
          const cs = getComputedStyle(scleraEl);
          if (!baseStroke && cs.stroke && cs.stroke !== "none") baseStroke = cs.stroke;
          if (isNaN(baseStrokeW) && cs.strokeWidth) baseStrokeW = parseFloat(cs.strokeWidth);
        } catch {
          // ignore computed style errors
        }
      }
      autoLidStrokeEl = document.createElementNS(svgNs, "path");
      autoLidStrokeEl.setAttribute("class", "svgtuber-auto-upper-lash");
      autoLidStrokeEl.setAttribute("fill", "none");
      autoLidStrokeEl.setAttribute("stroke", baseStroke || "#1e1b4b");
      autoLidStrokeEl.setAttribute(
        "stroke-width",
        Math.max(2.6, (isNaN(baseStrokeW) ? 3.0 : baseStrokeW) * 1.18).toFixed(2)
      );
      autoLidStrokeEl.setAttribute("stroke-linecap", "round");
      autoLidStrokeEl.style.display = "inline";
      openGroup.appendChild(autoLidStrokeEl);
    }

    const metrics: SphericalEyeMetrics = {
      side,
      bx,
      by,
      bw,
      bh,
      hasFilledLash: Boolean(lashEl),
      wingOuter,
      wingInner,
      lashThickness,
    };

    const boundEye: BoundSphericalEye = {
      metrics,
      openGroup,
      closedGroup,
      clipPathPath,
      scleraPathEl,
      lashEl,
      lidStrokeEl,
      autoLidStrokeEl,
      shadowEl,
      creaseEl,
      bottomLidEl,
      curClosure: 0,
      velClosure: 0,
      curSquint: 0,
      velSquint: 0,
      lastAppliedClosure: -1,
      lastAppliedSquint: -1,
    };

    // Immediately apply c=0, q=0 so organic eyes start in their natural eye shape with zero snap!
    applySphericalEyeDom(boundEye, 0, 0);
    return boundEye;
  }

  function stepAndApplySphericalEye(
    eye: BoundSphericalEye,
    rawBlink: number,
    thresh: number,
    squintVal: number,
    smileVal: number,
    eyeYVal: number,
    autoBlink: boolean,
    dt: number
  ) {
    let targetClosure = 0;
    let targetSquint = 0;

    if (!isFreezeMode) {
      if (autoBlink) {
        targetClosure = Math.max(0, Math.min(1, rawBlink));
      } else {
        const safeThresh = Math.max(0.22, thresh || 0.45);
        const fullCloseRef = Math.min(0.82, Math.max(0.32, safeThresh * 1.12));
        const normBlink =
          rawBlink <= 0.03
            ? 0
            : Math.min(1.0, (rawBlink - 0.03) / Math.max(0.18, fullCloseRef - 0.03));

        const gazeFollow = eyeYVal > 0 ? eyeYVal * 0.14 : eyeYVal * 0.06;
        const exprNarrow = squintVal * 0.22 + Math.max(0, smileVal - 0.20) * 0.10;
        targetClosure = Math.max(0, Math.min(1.0, normBlink + gazeFollow + exprNarrow));

        targetSquint = Math.max(
          0,
          Math.min(1.0, squintVal * 0.80 + Math.max(0, smileVal - 0.15) * 0.45)
        );
      }
    }

    const cStep = stepDampedSpring(eye.curClosure, eye.velClosure, targetClosure, 52.0, 1.0, dt);
    const qStep = stepDampedSpring(eye.curSquint, eye.velSquint, targetSquint, 30.0, 1.0, dt);
    eye.curClosure = Math.max(0, Math.min(1, cStep.position));
    eye.velClosure = cStep.velocity;
    eye.curSquint = Math.max(0, Math.min(1, qStep.position));
    eye.velSquint = qStep.velocity;

    if (eye.closedGroup && eye.curClosure >= 0.93) {
      eye.openGroup.style.display = "none";
      eye.closedGroup.style.display = "inline";
      eye.lastAppliedClosure = -1;
      return;
    }

    eye.openGroup.style.display = "inline";
    if (eye.closedGroup) {
      eye.closedGroup.style.display = "none";
    }

    if (
      Math.abs(eye.curClosure - eye.lastAppliedClosure) >= 0.0004 ||
      Math.abs(eye.curSquint - eye.lastAppliedSquint) >= 0.0004
    ) {
      applySphericalEyeDom(eye, eye.curClosure, eye.curSquint);
    }
  }

  async function loadAvatar() {
    try {
      const res = await fetch(`/avatar.svg?t=${Date.now()}`);
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}: ${res.statusText}`);
      }
      const svgText = await res.text();
      const parser = new DOMParser();
      const doc = parser.parseFromString(svgText, "image/svg+xml");
      const svgElement = doc.documentElement;

      if (svgElement.nodeName.toLowerCase() !== "svg") {
        throw new Error("Parsed document is not an SVG element");
      }

      if (!svgElement.hasAttribute("viewBox") && svgElement.hasAttribute("width") && svgElement.hasAttribute("height")) {
        const w = parseFloat(svgElement.getAttribute("width") || "0");
        const h = parseFloat(svgElement.getAttribute("height") || "0");
        if (!isNaN(w) && !isNaN(h)) {
          svgElement.setAttribute("viewBox", `0 0 ${w} ${h}`);
        }
      }

      container!.innerHTML = "";
      container!.appendChild(svgElement);
      console.log("[SVGTuber] Avatar SVG loaded successfully.");

      await loadRig();
      await syncAccessories();
    } catch (err: any) {
      console.error("[SVGTuber] Failed to load avatar:", err);
      setStatus(`Avatar load error: ${err.message}`, true);
    }
  }

  function scanAndBindAccessoryDirectives(accNode: SVGGraphicsElement | null) {
    if (!accNode) return;
    const accId = accNode.dataset.accessoryId;
    if (accId) {
      activeRigBindings = activeRigBindings.filter((b) => b.accId !== accId);
    }

    const allElements = [accNode, ...Array.from(accNode.querySelectorAll<SVGGraphicsElement>("*"))];
    allElements.forEach((el) => {
      let label =
        el.getAttribute("inkscape:label") ||
        el.getAttributeNS("http://www.inkscape.org/namespaces/inkscape", "label") ||
        el.getAttribute("data-name") ||
        el.getAttribute("aria-label") ||
        el.getAttribute("label") ||
        "";

      if (!label && el.attributes) {
        for (let i = 0; i < el.attributes.length; i++) {
          const attr = el.attributes[i];
          if (attr.name.toLowerCase().endsWith("label") || attr.localName === "label") {
            label = attr.value;
            break;
          }
        }
      }
      if (!label && el.id && el.id.includes("{")) {
        label = el.id;
      }
      if (!label) return;

      const directives = parseDirectiveString(label);
      if (directives.length === 0) return;

      if (el.dataset.originalTransform === undefined) {
        el.dataset.originalTransform = el.getAttribute("transform") || "";
      }
      const baseTransform = el.dataset.originalTransform;

      let cx = 0,
        cy = 0;
      const prevDisplay = el.style.display;
      const isHidden = getComputedStyle(el).display === "none" || prevDisplay === "none";
      if (isHidden) el.style.display = "inline";

      const curTransform = el.getAttribute("transform");
      if (curTransform !== baseTransform) {
        if (baseTransform) {
          el.setAttribute("transform", baseTransform);
        } else {
          el.removeAttribute("transform");
        }
      }

      try {
        const bbox = el.getBBox();
        let explicitPivot: string | undefined;
        for (const d of directives) {
          const params = d.params || {};
          if (params.pivot) {
            explicitPivot = params.pivot;
            break;
          }
        }
        const p = resolvePivot(explicitPivot, bbox);
        cx = p.cx;
        cy = p.cy;
      } catch (e) {
        console.warn("[SVGTuber] Accessory getBBox error:", e);
      } finally {
        if (curTransform !== null && curTransform !== undefined) {
          el.setAttribute("transform", curTransform);
        }
        if (isHidden) el.style.display = prevDisplay;
      }

      activeRigBindings.push({
        el,
        id: el.id || "",
        label,
        cx,
        cy,
        baseTransform,
        directives,
        isAccessoryBinding: true,
        accId: accId || accNode.dataset.accessoryId,
        _mirrorSign: computeTransformMirrorSign(baseTransform),
      });
    });
  }

  function computeTargetAnchorCenter(targetNode: SVGGraphicsElement, svg: SVGSVGElement) {
    if (!targetNode || targetNode === (svg as any)) {
      if (svg.viewBox && svg.viewBox.baseVal && svg.viewBox.baseVal.width > 0) {
        return {
          x: svg.viewBox.baseVal.x + svg.viewBox.baseVal.width / 2,
          y: svg.viewBox.baseVal.y + svg.viewBox.baseVal.height / 2,
        };
      }
      const w = parseFloat(svg.getAttribute("width") || "512") || 512;
      const h = parseFloat(svg.getAttribute("height") || "512") || 512;
      return { x: w / 2, y: h / 2 };
    }

    const attachedAccs = targetNode.querySelectorAll<HTMLElement>(".svgtuber-accessory");
    const prevDisplays: string[] = [];
    attachedAccs.forEach((node) => {
      prevDisplays.push(node.style.display);
      node.style.display = "none";
    });

    const prevDisplay = targetNode.style.display;
    const isHidden = getComputedStyle(targetNode).display === "none" || prevDisplay === "none";
    if (isHidden) targetNode.style.display = "inline";

    let anchorX = 0,
      anchorY = 0;
    try {
      const tb = targetNode.getBBox();
      if (tb && (tb.width > 0 || tb.height > 0)) {
        anchorX = tb.x + tb.width / 2;
        anchorY = tb.y + tb.height / 2;
      }
    } catch (e) {}

    if (isHidden) targetNode.style.display = prevDisplay;
    attachedAccs.forEach((node, i) => {
      node.style.display = prevDisplays[i];
    });

    if (anchorX === 0 && anchorY === 0) {
      if (svg.viewBox && svg.viewBox.baseVal && svg.viewBox.baseVal.width > 0) {
        anchorX = svg.viewBox.baseVal.x + svg.viewBox.baseVal.width / 2;
        anchorY = svg.viewBox.baseVal.y + svg.viewBox.baseVal.height / 2;
      } else {
        const w = parseFloat(svg.getAttribute("width") || "512") || 512;
        const h = parseFloat(svg.getAttribute("height") || "512") || 512;
        anchorX = w / 2;
        anchorY = h / 2;
      }
    }
    return { x: anchorX, y: anchorY };
  }

  const inFlightAccessoryLoads = new Set<string>();
  let syncQueue = Promise.resolve();

  function syncAccessories(list?: AccessoryConfig[]) {
    syncQueue = syncQueue.then(() => _doSyncAccessories(list)).catch((err) => {
      console.warn("[SVGTuber] syncAccessories error:", err);
    });
    return syncQueue;
  }

  async function _doSyncAccessories(list?: AccessoryConfig[]) {
    if (Array.isArray(list)) {
      activeAccessories = list;
    } else {
      try {
        const res = await fetch(`/api/accessories?t=${Date.now()}`);
        if (res.ok) {
          const data = await res.json();
          if (Array.isArray(data.accessories)) {
            activeAccessories = data.accessories;
          }
        }
      } catch (e) {}
    }
    const svg = container!.querySelector("svg");
    if (!svg) return;

    const currentAccIds = new Set(activeAccessories.filter((a) => a.enabled).map((a) => a.id));

    const seenAccIds = new Set<string>();
    const existingDomAccs = svg.querySelectorAll<SVGGraphicsElement>(".svgtuber-accessory");
    existingDomAccs.forEach((node) => {
      const accId = node.dataset.accessoryId || "";
      if (!currentAccIds.has(accId) || seenAccIds.has(accId)) {
        node.remove();
        activeRigBindings = activeRigBindings.filter((b) => b.accId !== accId);
      } else {
        seenAccIds.add(accId);
      }
    });

    for (const acc of activeAccessories) {
      if (!acc.enabled) continue;

      let accGroup = svg.querySelector<SVGGraphicsElement>(
        `.svgtuber-accessory[data-accessory-id="${CSS.escape(acc.id)}"]`
      );
      if (!accGroup) {
        if (inFlightAccessoryLoads.has(acc.id)) continue;
        inFlightAccessoryLoads.add(acc.id);

        let rawSvg = accessorySVGCache.get(acc.file);
        if (!rawSvg) {
          try {
            const res = await fetch(`/accessories/${encodeURIComponent(acc.file)}?t=${Date.now()}`);
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            rawSvg = await res.text();
            accessorySVGCache.set(acc.file, rawSvg);
          } catch (err) {
            inFlightAccessoryLoads.delete(acc.id);
            console.warn(`[SVGTuber] Failed to load accessory ${acc.file}:`, err);
            continue;
          }
        }

        const alreadyInserted = svg.querySelector<SVGGraphicsElement>(
          `.svgtuber-accessory[data-accessory-id="${CSS.escape(acc.id)}"]`
        );
        if (alreadyInserted) {
          inFlightAccessoryLoads.delete(acc.id);
          accGroup = alreadyInserted;
        } else {
          const parser = new DOMParser();
          const doc = parser.parseFromString(rawSvg, "image/svg+xml");
          const accSvgEl = doc.documentElement;
          if (!accSvgEl || accSvgEl.nodeName.toLowerCase() !== "svg") {
            inFlightAccessoryLoads.delete(acc.id);
            continue;
          }

          let vbX = 0,
            vbY = 0,
            vbW = 100,
            vbH = 100;
          if (accSvgEl.hasAttribute("viewBox")) {
            const parts = (accSvgEl.getAttribute("viewBox") || "").split(/[\s,]+/).map(Number);
            if (parts.length === 4) {
              vbX = parts[0];
              vbY = parts[1];
              vbW = parts[2];
              vbH = parts[3];
            }
          } else {
            vbW = parseFloat(accSvgEl.getAttribute("width") || "100") || 100;
            vbH = parseFloat(accSvgEl.getAttribute("height") || "100") || 100;
          }
          const centerX = vbX + vbW / 2;
          const centerY = vbY + vbH / 2;

          accGroup = document.createElementNS("http://www.w3.org/2000/svg", "g") as SVGGraphicsElement;
          accGroup.classList.add("svgtuber-accessory");
          accGroup.dataset.accessoryId = acc.id;
          accGroup.dataset.accessoryFile = acc.file;
          accGroup.dataset.centerX = String(centerX);
          accGroup.dataset.centerY = String(centerY);

          const innerWrapper = document.createElementNS("http://www.w3.org/2000/svg", "g");
          innerWrapper.setAttribute("transform", `translate(${-centerX}, ${-centerY})`);

          while (accSvgEl.firstChild) {
            innerWrapper.appendChild(accSvgEl.firstChild);
          }
          accGroup.appendChild(innerWrapper);

          let targetNode = findAnchorTarget(svg, acc.target || "layer_head", activeRigBindings);

          const anchor = computeTargetAnchorCenter(targetNode, svg);
          accGroup.dataset.anchorX = String(anchor.x);
          accGroup.dataset.anchorY = String(anchor.y);
          accGroup.dataset.currentTarget = acc.target || "layer_head";

          if (acc.order === "back") {
            targetNode.insertBefore(accGroup, targetNode.firstChild);
          } else {
            targetNode.appendChild(accGroup);
          }

          scanAndBindAccessoryDirectives(accGroup);
          inFlightAccessoryLoads.delete(acc.id);
        }
      } else {
        const desiredTarget = findAnchorTarget(svg, acc.target || "layer_head", activeRigBindings);
        const targetChanged = accGroup.dataset.currentTarget !== (acc.target || "layer_head");
        if ((accGroup.parentElement as any) !== desiredTarget || targetChanged) {
          accGroup.dataset.currentTarget = acc.target || "layer_head";
          if (acc.order === "back") {
            desiredTarget.insertBefore(accGroup, desiredTarget.firstChild);
          } else {
            desiredTarget.appendChild(accGroup);
          }
          const newAnchor = computeTargetAnchorCenter(desiredTarget, svg);
          accGroup.dataset.anchorX = String(newAnchor.x);
          accGroup.dataset.anchorY = String(newAnchor.y);
        } else {
          if (acc.order === "back" && (accGroup as any) !== desiredTarget.firstChild) {
            desiredTarget.insertBefore(accGroup, desiredTarget.firstChild);
          } else if (acc.order === "front" && (accGroup as any) !== desiredTarget.lastChild) {
            desiredTarget.appendChild(accGroup);
          }
        }
      }

      const anchorX = parseFloat(accGroup.dataset.anchorX || "0") || 0;
      const anchorY = parseFloat(accGroup.dataset.anchorY || "0") || 0;
      accGroup.setAttribute("transform", buildAccessoryTransform(acc, { x: anchorX, y: anchorY }));
      accGroup.style.display = isAccessoryVisible(acc, activeExpressions) ? "" : "none";

      scanAndBindAccessoryDirectives(accGroup);
    }

    if (latestParams) {
      applyRigTransforms(performance.now());
    }
  }

  const DEFAULT_PARAM_FALLBACKS: Record<string, number> = {
    mouththreshold: 0.08,
    blinkthreshold: 0.45,
    smilethreshold: 0.35,
  };

  const smoothedPoseState = createSmoothedPoseState();
  let renderedParams: Partial<ParamFrame> = latestParams;

  function getParam(name: string, fallback: any = 0): any {
    if (!name) return fallback;
    const clean = name.trim();
    const lower = clean.toLowerCase();
    const def = DEFAULT_PARAM_FALLBACKS[lower] !== undefined ? DEFAULT_PARAM_FALLBACKS[lower] : fallback;

    const src = renderedParams || latestParams;
    if (!src) return def;
    if (clean in src) {
      const val = (src as any)[clean];
      if (typeof val === "number" || typeof val === "boolean") return val;
    }
    for (const key of Object.keys(src)) {
      if (key.toLowerCase() === lower) {
        const val = (src as any)[key];
        if (typeof val === "number" || typeof val === "boolean") return val;
      }
    }
    if (src.raw) {
      if (clean in src.raw) return src.raw[clean];
      for (const key of Object.keys(src.raw)) {
        if (key.toLowerCase() === lower) return src.raw[key];
      }
    }
    if ((lower === "browl" || lower === "browr") && typeof src.browUp === "number") {
      return src.browUp;
    }
    if (
      (lower === "browinnerup" || lower === "browup") &&
      (typeof src.browL === "number" || typeof src.browR === "number")
    ) {
      return Math.max(0, ((src.browL || 0) + (src.browR || 0)) / 2);
    }
    return def;
  }

  let hasPrevPose = false;
  let prevHeadYaw = 0;
  let prevHeadPitch = 0;
  let prevHeadRoll = 0;
  let prevAudioVol = 0;
  let lastTransformTime = 0;

  function applyRigTransforms(now: number) {
    if (activeAccessories && activeAccessories.length > 0) {
      const svg = container!.querySelector("svg");
      if (svg) {
        for (const acc of activeAccessories) {
          if (!acc.enabled || !acc.expression) continue;
          const accNode = svg.querySelector<HTMLElement>(
            `.svgtuber-accessory[data-accessory-id="${CSS.escape(acc.id)}"]`
          );
          if (accNode) {
            accNode.style.display = isAccessoryVisible(acc, activeExpressions) ? "" : "none";
          }
        }
      }
    }

    if (!latestParams || (activeRigBindings.length === 0 && activeAccessories.length === 0)) return;

    const dt = lastTransformTime ? Math.min(0.05, Math.max(0.001, (now - lastTransformTime) / 1000)) : 1 / 60;
    lastTransformTime = now;

    if (perspSkewOverride.facingYaw !== undefined) {
      latestParams.facingYaw = perspSkewOverride.facingYaw;
    }
    const poseSmoothMult =
      typeof latestParams.poseSmoothing === "number" && !isNaN(latestParams.poseSmoothing) && latestParams.poseSmoothing > 0
        ? latestParams.poseSmoothing
        : 1.0;
    const p: Partial<ParamFrame> = isFreezeMode
      ? latestParams
      : stepSmoothedPose(smoothedPoseState, latestParams as ParamFrame, dt, poseSmoothMult);
    renderedParams = p;

    const isPerspEnabled =
      perspSkewOverride.enabled !== undefined
        ? perspSkewOverride.enabled
        : p.perspectiveSkewEnabled !== undefined
          ? Boolean(p.perspectiveSkewEnabled)
          : true;
    let globalPerspAmount = 0;
    if (!isFreezeMode && isPerspEnabled) {
      const rawAmt =
        perspSkewOverride.amount !== undefined
          ? perspSkewOverride.amount
          : p.perspectiveSkewAmount !== undefined
            ? parseFloat(String(p.perspectiveSkewAmount))
            : 1.0;
      globalPerspAmount = isNaN(rawAmt) ? 1.0 : Math.max(0, rawAmt);
    }

    const rawFacingYaw = p.facingYaw !== undefined ? parseFloat(String(p.facingYaw)) : 0;
    const facingYaw =
      isPerspEnabled && !isNaN(rawFacingYaw) ? Math.max(-35, Math.min(35, rawFacingYaw)) : 0;

    const trackedHeadYaw = p.headYaw || 0;
    let perspHeadYaw = isPerspEnabled
      ? softArcDeg(facingYaw, 35) + softArcDeg(trackedHeadYaw, 34)
      : trackedHeadYaw;
    let headPitch = p.headPitch || 0;
    const headRoll = p.headRoll || 0;
    const audioVol = parseFloat(String(p.audioVolume || 0));

    // When the user toggles the 2.5D checkbox or drags the 2.5D slider while the camera is off
    // or while looking straight at the slider (|trackedHeadYaw| < 5°), perform a smooth 2.2s preview head turn
    // oscillating around facingYaw so the 2.5D perspective skew/scale effect is immediately visible!
    let previewDeltaYaw = 0;
    if (!isFreezeMode && globalPerspAmount > 0 && now < perspPreviewUntil && Math.abs(trackedHeadYaw) < 5) {
      const elapsed = (now - perspPreviewStart) / 1000;
      const remRatio = Math.min(1, (perspPreviewUntil - now) / 350);
      previewDeltaYaw = Math.sin(elapsed * Math.PI * 1.45) * 22 * remRatio;
      perspHeadYaw = facingYaw + previewDeltaYaw;
      headPitch = -Math.sin(elapsed * Math.PI * 1.15) * 10 * remRatio;
    }

    // Decouple stance yaw (facingYaw) from [Follow] head translation so resting at ±22° rotates
    // torso & head cleanly in place without sliding the head sideways off the shoulders.
    const liveYaw = trackedHeadYaw + previewDeltaYaw;
    const followHeadYaw = liveYaw + facingYaw * 0.22;
    const springYaw = liveYaw + facingYaw * 0.35;
    const bodyYaw = facingYaw * 0.78 + liveYaw * 0.22;

    const rawDeltaYaw = hasPrevPose ? springYaw - prevHeadYaw : 0;
    const rawDeltaPitch = hasPrevPose ? headPitch - prevHeadPitch : 0;
    const rawDeltaRoll = hasPrevPose ? headRoll - prevHeadRoll : 0;
    const maxStepDeg = 220 * dt;
    const deltaYaw = Math.max(-maxStepDeg, Math.min(maxStepDeg, rawDeltaYaw));
    const deltaPitch = Math.max(-maxStepDeg, Math.min(maxStepDeg, rawDeltaPitch));
    const deltaRoll = Math.max(-maxStepDeg, Math.min(maxStepDeg, rawDeltaRoll));
    const deltaVol = hasPrevPose ? Math.min(0.35, Math.max(0, audioVol - prevAudioVol)) : 0;

    hasPrevPose = true;
    prevHeadYaw = springYaw;
    prevHeadPitch = headPitch;
    prevHeadRoll = headRoll;
    prevAudioVol = audioVol;

    const arcYaw = softArcDeg(followHeadYaw, 38);
    const arcPitch = softArcDeg(headPitch, 32);
    const dPhiVis = (softArcDeg(softArcDeg(perspHeadYaw, 38) * 0.78 * globalPerspAmount, 38) * Math.PI) / 180;
    const sinDPhiVis = Math.sin(dPhiVis);
    const visorClipShapes = container!.querySelectorAll<SVGGraphicsElement>(
      "#svgtuber_visor_clip_shape, .svgtuber-visor-clip-shape"
    );

    let globalPhysicsMult = 1.0;
    if (isFreezeMode || p.physicsEnabled === false) {
      globalPhysicsMult = 0;
    } else if (p.physicsAmount !== undefined) {
      const val = parseFloat(String(p.physicsAmount));
      globalPhysicsMult = isNaN(val) ? 1.0 : Math.max(0, val);
    }

    const headRootBinding = activeRigBindings.find((cand) => cand._isHeadRoot) || null;
    const bodyRootBinding =
      activeRigBindings.find(
        (cand) =>
          cand._isBodyRoot ||
          (!cand._isHeadRoot &&
            !cand.isAccessoryBinding &&
            /^(layer_body|body|body_group|torso)$/i.test((cand.id || "").trim()))
      ) || null;

    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < activeRigBindings.length; i++) {
        const b = activeRigBindings[i];
        const isRootPass = b === headRootBinding || b === bodyRootBinding;
        if ((pass === 0) !== isRootPass) continue;

        const el = b.el;
        let tx = 0,
          ty = 0,
          rot = 0,
          sx = 1,
          sy = 1,
          skewX = 0,
          skewY = 0;
        let tipSwaySkewX = 0;
        let bDistFactor: number | undefined;
        let physicsDirective: DirectiveItem | null = null;
        let hasSwayOnElement = false;

        // Subtle torso follow-through from waist pivot so the body leans naturally with the head
        // instead of staying frozen like cardboard when the avatar's body group lacks explicit [Follow].
        if (b._isBodyRoot && !isFreezeMode) {
          tx += arcYaw * 0.16;
          ty += arcPitch * 0.08;
          rot += headRoll * 0.14;
        }

      for (let j = 0; j < b.directives.length; j++) {
        const d = b.directives[j];
        const type = (d.type || (d as any).Type || d.name || "").toLowerCase().trim();
        const params = d.params || (d as any).Params || {};

        switch (type) {
          case "show": {
            const cond = evaluateCondition(params.when, p, activeExpressions);
            el.style.display = cond ? "inline" : "none";
            break;
          }
          case "hide": {
            const cond = evaluateCondition(params.when, p, activeExpressions);
            el.style.display = cond ? "none" : "inline";
            break;
          }
          case "follow": {
            const yawF = parseFloat(params.yaw || "0");
            const pitchF = parseFloat(params.pitch || "0");
            const rollF = parseFloat(params.roll || "0");
            const rotAdd = headRoll * (rollF / 10);
            rot += rotAdd;
            tx += arcYaw * (yawF / 15);
            ty += arcPitch * (pitchF / 15);

            if (b._isHeadRoot && b._neckLever && b._neckLever > 0 && Math.abs(rotAdd) > 0.01) {
              const neckArc = computeNeckRollArc(rotAdd, b._neckLever);
              tx += neckArc.dx;
              ty += neckArc.dy;
            }

            const fore = params.foreshorten || params.turnscale ? parseFloat(params.foreshorten || params.turnscale) : undefined;
            const persp = params.persp ? parseFloat(params.persp) : undefined;
            const kx = params.skewx ? parseFloat(params.skewx) : undefined;
            const ky = params.skewy ? parseFloat(params.skewy) : undefined;
            if (fore !== undefined || persp !== undefined || kx !== undefined || ky !== undefined) {
              const p25 = compute25DPerspective({
                headYaw: perspHeadYaw,
                headPitch,
                directiveYaw: arcYaw,
                directivePitch: arcPitch,
                sideOffset: b._sideOffset || 0,
                partRole: b._partRole,
                isHeadRoot: Boolean(b._isHeadRoot),
                bilateralWide: Boolean(b._bilateralWide),
                amount: 0,
                foreshorten: fore,
                persp,
                skewXDeg: kx,
                skewYDeg: ky,
              });
              sx *= p25.sx;
              sy *= p25.sy;
              skewX += p25.skewX;
              skewY += p25.skewY;
            }
            break;
          }
          case "dist":
          case "distance":
          case "parallax": {
            const rawFactor = parseFloat(params.factor || "0");
            // Back-of-head layers nested inside a [Follow] Head group already inherit +1.0x head shift;
            // if an existing avatar used positive `Back Hair [Dist {factor: 0.1}]`, invert to -0.1 so it
            // naturally lags behind the skull instead of shifting ahead of the face.
            const factor = b._isBackOfHead && rawFactor > 0 ? -rawFactor : rawFactor;
            bDistFactor = factor;
            tx += arcYaw * factor * 2.2;
            ty += arcPitch * factor * 1.6;

            const fore = params.foreshorten || params.turnscale ? parseFloat(params.foreshorten || params.turnscale) : undefined;
            const persp = params.persp ? parseFloat(params.persp) : undefined;
            const kx = params.skewx ? parseFloat(params.skewx) : undefined;
            const ky = params.skewy ? parseFloat(params.skewy) : undefined;
            if (fore !== undefined || persp !== undefined || kx !== undefined || ky !== undefined) {
              const p25 = compute25DPerspective({
                headYaw: perspHeadYaw,
                headPitch,
                directiveYaw: arcYaw,
                directivePitch: arcPitch,
                sideOffset: b._sideOffset || 0,
                partRole: b._partRole,
                isHeadRoot: false,
                distFactor: factor,
                amount: 0,
                foreshorten: fore,
                persp,
                skewXDeg: kx,
                skewYDeg: ky,
              });
              sx *= p25.sx;
              sy *= p25.sy;
              skewX += p25.skewX;
              skewY += p25.skewY;
            }
            break;
          }
          case "skew": {
            const hasExplicitAxis = Boolean(params.x || params.y);
            const rawX = params.x ? getParam(params.x, 0) : hasExplicitAxis ? 0 : perspHeadYaw / 25;
            const rawY = params.y ? getParam(params.y, 0) : hasExplicitAxis ? 0 : headPitch / 20;
            const px = params.x && params.x.toLowerCase() === "headyaw" ? rawX / 25 : rawX;
            const py = params.y && params.y.toLowerCase() === "headpitch" ? rawY / 20 : rawY;
            const rangeX = parseFloat(params.rangex || params.skewx || params.range || "5");
            const rangeY = parseFloat(params.rangey || params.skewy || params.range || "0");
            skewX += px * rangeX;
            skewY += py * rangeY;

            const fore = params.foreshorten || params.turnscale ? parseFloat(params.foreshorten || params.turnscale) : undefined;
            const persp = params.persp ? parseFloat(params.persp) : undefined;
            if (fore !== undefined || persp !== undefined) {
              const p25 = compute25DPerspective({
                headYaw: perspHeadYaw,
                headPitch,
                directiveYaw: arcYaw,
                directivePitch: arcPitch,
                sideOffset: b._sideOffset || 0,
                isHeadRoot: Boolean(b._isHeadRoot),
                amount: 0,
                foreshorten: fore,
                persp,
              });
              sx *= p25.sx;
              sy *= p25.sy;
            }
            break;
          }
          case "move": {
            const px = params.x ? getParam(params.x, 0) : 0;
            const py = params.y ? getParam(params.y, 0) : 0;
            const rangeX = parseFloat(params.rangex || params.range || "8");
            const rangeY = parseFloat(params.rangey || params.range || "8");
            tx += px * rangeX;
            ty += py * rangeY;
            break;
          }
          case "scale": {
            const px = params.x ? getParam(params.x, null) : null;
            const py = params.y ? getParam(params.y, null) : null;
            const fromX = parseFloat(params.fromx || params.from || "1.0");
            const toX = parseFloat(params.tox || params.to || "1.0");
            const fromY = parseFloat(params.fromy || params.from || "1.0");
            const toY = parseFloat(params.toy || params.to || "1.0");

            if (px !== null && !isNaN(px)) {
              sx *= fromX + (toX - fromX) * px;
            }
            if (py !== null && !isNaN(py)) {
              sy *= fromY + (toY - fromY) * py;
            }
            break;
          }
          case "depth": {
            const zVal = parseFloat(String(p.headZ || 0));
            const amount = parseFloat(params.amount || params.factor || "0.25");
            const minScale = parseFloat(params.min || "0.80");
            const maxScale = parseFloat(params.max || "1.25");
            const depthScale = Math.max(minScale, Math.min(maxScale, 1.0 + zVal * amount));
            sx *= depthScale;
            sy *= depthScale;
            break;
          }
          case "idle":
          case "breathe": {
            if (!isFreezeMode) {
              const breathe = parseFloat(params.breathe || "0.02");
              const period = parseDuration(params.period, 3500);
              const phase = ((now % period) / period) * 2 * Math.PI;
              const idleFactor = 1.0 + Math.sin(phase) * breathe;
              sy *= idleFactor;
            }
            break;
          }
          case "rotate": {
            const pVal = getParam(params.param || params.target || params.source, 0);
            if (params.from !== undefined || params.to !== undefined) {
              const fromAngle = parseFloat(params.from || "0");
              const toAngle = parseFloat(params.to || "0");
              rot += fromAngle + (toAngle - fromAngle) * pVal;
            } else {
              const range = parseFloat(params.range || params.deg || params.angle || "15");
              rot += pVal * range;
            }
            break;
          }
          case "fade":
          case "opacity": {
            let pVal: number;
            if (params.when) {
              pVal = evaluateCondition(params.when, p, activeExpressions) ? 1.0 : 0.0;
            } else {
              const src = params.param || params.target || params.source;
              pVal = getParam(src, 0);
              if (
                src &&
                src.toLowerCase() === "smile" &&
                activeExpressions &&
                (activeExpressions["blush"] || activeExpressions["isblush"])
              ) {
                pVal = 1.0;
              }
            }
            const from = parseFloat(params.from !== undefined ? params.from : "0.0");
            const to = parseFloat(params.to !== undefined ? params.to : "1.0");
            const targetOpacity = Math.max(0, Math.min(1, from + (to - from) * pVal));

            if (d._currentOpacity === undefined) {
              d._currentOpacity = from;
            }

            let rate = 0.1;
            if (params.speed) {
              rate = Math.max(0.01, Math.min(1.0, parseFloat(params.speed)));
            } else if (params.duration) {
              const durMs = parseDuration(params.duration, 300);
              rate = Math.max(0.01, Math.min(1.0, (1000 / 60 / durMs) * 3.0));
            }

            d._currentOpacity += (targetOpacity - d._currentOpacity) * rate;
            if (Math.abs(targetOpacity - d._currentOpacity) < 0.005) {
              d._currentOpacity = targetOpacity;
            }

            el.style.opacity = d._currentOpacity.toFixed(3);
            if (d._currentOpacity > 0.005) {
              el.style.display = "inline";
            } else if (from <= 0.005 && targetOpacity <= 0.005) {
              el.style.display = "none";
            }
            break;
          }
          case "bounce": {
            const bounceMult = parseFloat(p.bounceAmount !== undefined ? String(p.bounceAmount) : "1.0");
            if (bounceMult <= 0) {
              d._bounceEnv = 0;
              break;
            }

            const height = parseFloat(params.height || params.y || "7");
            const squash = parseFloat(params.squash || "0.04");
            const minVol = parseFloat(params.minvolume || params.gate || "0.03");
            const vol = parseFloat(String(p.audioVolume || 0));
            const isSpeaking = Boolean(p.isSpeaking || vol > minVol);
            const isLaughing = Boolean(p.isLaughing);
            const isShouting = Boolean(p.isShouting);
            const activeBounce = (isSpeaking && vol > 0.01) || isLaughing;
            d._bounceEnv = stepBounceEnvelope(d._bounceEnv || 0, activeBounce, dt);

            if (activeBounce) {
              d._bouncePeakVol = Math.min(1.0, Math.max(isLaughing ? 0.55 : 0.2, (vol - minVol) / Math.max(0.01, 1.0 - minVol)));
            }

            if (d._bounceEnv > 0.002) {
              const normVol = (d._bouncePeakVol ?? 0.25) * d._bounceEnv;
              const baseSpeed = parseFloat(params.speed || "16");
              const speed = isLaughing ? baseSpeed * 1.35 : baseSpeed;
              const hop = Math.abs(Math.sin(now * speed * 0.001));
              const laughBoost = isLaughing ? 1.25 : 1.0;
              const bounceOffset = -hop * height * normVol * bounceMult * laughBoost;
              ty += bounceOffset;
              if (isShouting && activeBounce) {
                // High-energy vocal peak excitement vibration
                tx += Math.sin(now * 0.085) * 1.4 * bounceMult * d._bounceEnv;
              }
              if (squash > 0) {
                sy *= 1.0 + hop * squash * normVol * bounceMult * laughBoost;
                sx *= 1.0 - hop * squash * 0.5 * normVol * bounceMult;
              }
            }
            break;
          }
          case "sway": {
            hasSwayOnElement = true;
            if (globalPhysicsMult <= 0) break;
            const srcParam = (params.param || params.source || "headRoll").trim();
            const pVal = getParam(srcParam, 0);
            const range = parseFloat(params.range || params.deg || params.angle || "10") * globalPhysicsMult;
            const gravity = parseFloat(params.gravity !== undefined ? params.gravity : "0.6");
            const stiffness = parseFloat(params.stiffness || params.k || "0.18");
            const damping = parseFloat(params.damping || params.c || "0.84");
            const wind = parseFloat(params.wind || "0");
            const mass = parseFloat(params.mass || params.inertia || "0.5");

            let targetAngle = 0;
            const rollFactor = parseFloat(params.roll !== undefined ? params.roll : String(gravity));
            const yawFactor = parseFloat(params.yaw !== undefined ? params.yaw : "0.75");

            if (
              srcParam.toLowerCase() === "headroll" ||
              srcParam.toLowerCase() === "auto" ||
              srcParam.toLowerCase() === "head"
            ) {
              targetAngle = -(headRoll / 15.0) * range * rollFactor * 0.75;
              targetAngle += (arcYaw / 28.0) * (range * 0.30) * yawFactor;
            } else if (srcParam.toLowerCase() === "headyaw") {
              targetAngle = (softArcDeg(pVal, 35) / 20.0) * range * yawFactor;
            } else {
              targetAngle = pVal * range;
            }

            if (wind > 0) {
              const phase = b.cx * 0.05 + b.cy * 0.02;
              targetAngle += Math.sin(now * 0.0022 + phase) * wind * range;
            }

            const maxSwayDeg = Math.max(1.5, Math.abs(range) * 1.25);
            targetAngle = softArcDeg(targetAngle, maxSwayDeg);

            if (d._angle === undefined) {
              d._angle = targetAngle;
              d._velocity = 0;
            }
            if (d._velocity === undefined) {
              d._velocity = 0;
            }

            const { omega, zeta } = mapLegacySpringParams(stiffness, damping, mass);
            const rollSign = range < 0 ? -1 : 1;
            const rangeScale = Math.min(2.0, Math.abs(range) / 10.0);
            // Rotational velocity impulse (in deg/s) scaled proportionally to the element's rigged `range`
            // so small parts (e.g. 3 deg tufts) never blow out like long ribbons on rapid head turns.
            const impulseDegPerSec =
              (-deltaYaw * (params.yaw !== undefined ? parseFloat(params.yaw) : 0.85) * 4.2 -
                deltaRoll * (params.roll !== undefined ? parseFloat(params.roll) : 0.7 * rollSign) * 3.4) *
              rangeScale *
              Math.min(1.2, Math.max(0.25, mass * 1.6)) *
              Math.min(1.5, globalPhysicsMult);

            const maxVel = maxSwayDeg * omega * 1.6;
            const seededVel = Math.max(-maxVel, Math.min(maxVel, d._velocity + impulseDegPerSec));
            const stepped = stepDampedSpring(d._angle, seededVel, targetAngle, omega, Math.max(0.78, zeta), dt);
            d._angle = softArcDeg(stepped.position, maxSwayDeg);
            d._velocity = Math.max(-maxVel, Math.min(maxVel, stepped.velocity));

            if (b._partRole === "outer_back_hair" && headRootBinding) {
              tipSwaySkewX += -d._angle * 0.65;
            } else {
              rot += d._angle;
            }

            const swayX = parseFloat(params.swayx || "0");
            if (swayX !== 0) {
              tx += d._angle * swayX;
            }
            break;
          }
          case "physics":
          case "spring": {
            physicsDirective = d;
            break;
          }
          case "chain": {
            if (globalPhysicsMult <= 0) break;

            if (d._parentBinding === undefined) {
              let parentRef = (params.parent || "").trim();
              if (parentRef.startsWith("#")) parentRef = parentRef.substring(1);

              if (parentRef) {
                d._parentBinding =
                  activeRigBindings.find(
                    (pb) =>
                      pb !== b &&
                      (pb.id === parentRef ||
                        (pb.el && pb.el.id === parentRef) ||
                        (pb.label && pb.label.toLowerCase().includes(parentRef.toLowerCase())))
                  ) || null;
              }

              if (!d._parentBinding) {
                let pNode = b.el.parentElement as Element | null;
                while (pNode && pNode.tagName && pNode.tagName.toLowerCase() !== "svg") {
                  const pb = activeRigBindings.find((cand) => cand.el === (pNode as any));
                  if (pb) {
                    d._parentBinding = pb;
                    break;
                  }
                  pNode = pNode.parentElement;
                }
              }

              if (!d._parentBinding) {
                const myIdx = activeRigBindings.indexOf(b);
                if (myIdx > 0) {
                  d._parentBinding = activeRigBindings[myIdx - 1];
                }
              }
            }

            const parentB = d._parentBinding as RigBinding | null;
            if (!parentB) break;

            const factor = parseFloat(params.factor || params.mult || "0.75");
            const lag = Math.max(1, parseInt(params.lag || params.delay || "3", 10));
            const stiffness = parseFloat(params.stiffness || params.k || "0.20");
            const damping = parseFloat(params.damping || params.c || "0.84");
            const whip = Math.min(0.6, Math.max(0, parseFloat(params.whip || "0.22"))) * Math.min(1.5, globalPhysicsMult);

            const history = parentB._rotHistory || [parentB._currentRot || 0];
            const histIdx = Math.max(0, history.length - 1 - lag);
            const delayedRot = history[histIdx] !== undefined ? history[histIdx] : parentB._currentRot || 0;
            const currentParentRot = parentB._currentRot || 0;
            const prevParentRot =
              history[history.length - 2] !== undefined ? history[history.length - 2] : currentParentRot;
            const parentDeltaRot = Math.max(-maxStepDeg, Math.min(maxStepDeg, currentParentRot - prevParentRot));

            const maxChainDeg =
              params.range || params.max
                ? Math.max(2, parseFloat(params.range || params.max || "20"))
                : 18;
            const targetAngle = softArcDeg(delayedRot * factor * Math.min(1.4, globalPhysicsMult), maxChainDeg);

            if (d._chainAngle === undefined) {
              d._chainAngle = targetAngle;
              d._chainVel = 0;
            }
            if (d._chainVel === undefined) {
              d._chainVel = 0;
            }

            const { omega, zeta } = mapLegacySpringParams(stiffness, damping, 0.5);
            const whipImpulseDegPerSec = (-parentDeltaRot * 2.2 - deltaYaw * 1.4) * whip;
            const maxChainVel = maxChainDeg * omega * 1.5;
            const seededChainVel = Math.max(-maxChainVel, Math.min(maxChainVel, d._chainVel + whipImpulseDegPerSec));
            const steppedChain = stepDampedSpring(
              d._chainAngle,
              seededChainVel,
              targetAngle,
              omega,
              Math.max(0.80, zeta),
              dt
            );
            d._chainAngle = softArcDeg(steppedChain.position, maxChainDeg);
            d._chainVel = Math.max(-maxChainVel, Math.min(maxChainVel, steppedChain.velocity));

            rot += d._chainAngle;

            const isDOMChild = parentB.el && parentB.el.contains(b.el);
            if (!isDOMChild) {
              const rad = (parentB._currentRot || 0) * (Math.PI / 180);
              const dx0 = b.cx - parentB.cx;
              const dy0 = b.cy - parentB.cy;
              const rx = dx0 * Math.cos(rad) - dy0 * Math.sin(rad);
              const ry = dx0 * Math.sin(rad) + dy0 * Math.cos(rad);
              tx += rx - dx0 + (parentB._currentTx || 0);
              ty += ry - dy0 + (parentB._currentTy || 0);
              rot += parentB._currentRot || 0;
            }
            break;
          }
        }
      }

      if (b._partRole === "mech_head_side") {
        const sideVisible = globalPerspAmount > 0 && (b._sideOffset || 0) * sinDPhiVis < -0.004;
        el.style.display = sideVisible ? "inline" : "none";
      }

      if (globalPerspAmount > 0 && b._partRole && b._partRole !== "other") {
        const p25 = compute25DPerspective({
          headYaw: perspHeadYaw,
          headPitch,
          directiveYaw: arcYaw,
          directivePitch: arcPitch,
          bodyYaw,
          isMechanical: activeAvatarIsMechanical && !activeAvatarForceSpherical,
          sideOffset: b._sideOffset || 0,
          vertOffset: b._vertOffset || 0,
          headRx: b._headRx,
          headRy: b._headRy,
          bodyRx: b._bodyRx,
          followYaw: b._followYaw,
          followPitch: b._followPitch,
          mechSideMode: b._mechSideMode,
          inVisor: Boolean(b._inVisor),
          partRole: b._partRole,
          isHeadRoot: Boolean(b._isHeadRoot),
          bilateralWide: Boolean(b._bilateralWide),
          distFactor: bDistFactor,
          amount: globalPerspAmount,
        });
        tx += p25.extraTx;
        ty += p25.extraTy;
        sx *= p25.sx;
        sy *= p25.sy;
        skewX += p25.skewX;
        skewY += p25.skewY;
      }

      if (physicsDirective && globalPhysicsMult > 0) {
        const pParams = physicsDirective.params || (physicsDirective as any).Params || {};
        const k = parseFloat(pParams.stiffness || pParams.k || "0.18");
        const damp = parseFloat(pParams.damping || pParams.c || "0.84");
        const rawMass = parseFloat(pParams.mass || pParams.inertia || "0.5");
        const effMult = Math.min(1.5, globalPhysicsMult);
        const axis = (pParams.axis || "all").toLowerCase();

        if (!b._physicsState) {
          b._physicsState = {
            curTx: tx,
            curTy: ty,
            curRot: rot,
            vx: 0,
            vy: 0,
            vRot: 0,
          };
        }

        const state = b._physicsState;
        const { omega, zeta } = mapLegacySpringParams(k, damp, rawMass);
        const safeZeta = Math.max(0.82, zeta);
        // When an element has BOTH [Sway] and [Physics] (e.g. Forelock_Group / bangs / Tail Root),
        // [Sway] already drives its rotational follow-through, so scale translational inertia down
        // and skip double-springing `rot` to prevent 4th-order resonant beating!
        const swayCoexistScale = hasSwayOnElement ? 0.25 : 1.0;
        const maxLagPx = hasSwayOnElement ? 3.5 : 10.0;
        const maxLagDeg = 10.0;

        const inertiaVx = -deltaYaw * rawMass * 2.6 * effMult * swayCoexistScale;
        const inertiaVy = (-deltaPitch * rawMass * 2.2 - deltaVol * rawMass * 14.0) * effMult * swayCoexistScale;
        const inertiaVRot = -deltaRoll * rawMass * 2.0 * effMult;

        if (axis === "all" || axis.includes("x")) {
          const stepX = stepDampedSpring(state.curTx, state.vx + inertiaVx, tx, omega, safeZeta, dt);
          const lagX = softArcDeg(stepX.position - tx, maxLagPx);
          state.curTx = tx + lagX;
          state.vx = stepX.velocity;
          tx = state.curTx;
        }

        if (axis === "all" || axis.includes("y")) {
          const stepY = stepDampedSpring(state.curTy, state.vy + inertiaVy, ty, omega, safeZeta, dt);
          const lagY = softArcDeg(stepY.position - ty, maxLagPx);
          state.curTy = ty + lagY;
          state.vy = stepY.velocity;
          ty = state.curTy;
        }

        const explicitRotAxis = axis.includes("rot") || axis.includes("angle") || axis.includes("roll");
        if ((!hasSwayOnElement && axis === "all") || explicitRotAxis) {
          const stepR = stepDampedSpring(state.curRot, state.vRot + inertiaVRot, rot, omega, safeZeta, dt);
          const lagR = softArcDeg(stepR.position - rot, maxLagDeg);
          state.curRot = rot + lagR;
          state.vRot = stepR.velocity;
          rot = state.curRot;
        } else {
          state.curRot = rot;
          state.vRot = 0;
        }
      } else if (b._physicsState && globalPhysicsMult <= 0) {
        b._physicsState.curTx = tx;
        b._physicsState.curTy = ty;
        b._physicsState.curRot = rot;
        b._physicsState.vx = 0;
        b._physicsState.vy = 0;
        b._physicsState.vRot = 0;
      }

        let rotCx = b.cx;
        let rotCy = b.cy;
        let scaleCx = b._scaleCx !== undefined ? b._scaleCx : b.cx;
        let scaleCy = b._scaleCy !== undefined ? b._scaleCy : b.cy;

        if (b._partRole === "outer_back_hair" && headRootBinding) {
          tx = headRootBinding._currentTx || 0;
          ty = headRootBinding._currentTy || 0;
          rot = headRootBinding._currentRot || 0;
          sx = headRootBinding._currentSx !== undefined ? headRootBinding._currentSx : 1;
          sy = headRootBinding._currentSy !== undefined ? headRootBinding._currentSy : 1;
          skewY = headRootBinding._currentSkewY || 0;
          rotCx = headRootBinding.cx;
          rotCy = headRootBinding.cy;
          scaleCx = headRootBinding._scaleCx !== undefined ? headRootBinding._scaleCx : headRootBinding.cx;
          scaleCy = headRootBinding._scaleCy !== undefined ? headRootBinding._scaleCy : headRootBinding.cy;

          if (globalPerspAmount > 0) {
            const dPhi = (softArcDeg(softArcDeg(perspHeadYaw, 38) * 0.78 * globalPerspAmount, 38) * Math.PI) / 180;
            const dTheta = (softArcDeg(softArcDeg(headPitch, 30) * 0.68 * globalPerspAmount, 30) * Math.PI) / 180;
            tx += -Math.sin(dPhi) * (b._headRx || 120) * 0.12;
            ty += -Math.sin(dTheta) * (b._headRy || 145) * 0.10;
            sx *= 1 - (1 - Math.cos(dPhi)) * 0.14;
          }
        } else if (
          b._partRole === "neck" &&
          headRootBinding &&
          (!activeAvatarIsMechanical || activeAvatarForceSpherical)
        ) {
          tx = 0;
          ty = 0;
          rot = 0;
          const socketY = b._headSocketY || (b.bbox ? b.bbox.y + 24 : b.cy);
          const headRotRad = ((headRootBinding._currentRot || 0) * Math.PI) / 180;
          const headSocketDx =
            (headRootBinding._currentTx || 0) - (socketY - headRootBinding.cy) * Math.sin(headRotRad);
          let bodySocketDx = 0;
          if (bodyRootBinding && bodyRootBinding.el && bodyRootBinding.el.contains(b.el)) {
            const bodyRotRad = ((bodyRootBinding._currentRot || 0) * Math.PI) / 180;
            bodySocketDx =
              (bodyRootBinding._currentTx || 0) - (socketY - bodyRootBinding.cy) * Math.sin(bodyRotRad);
          }
          const remDx = headSocketDx * 0.92 - bodySocketDx;
          const bottomY = b.bbox && b.bbox.height > 0 ? b.bbox.y + b.bbox.height : b.cy;
          const neckSpan = Math.max(50, bottomY - socketY);
          skewX += Math.max(-18, Math.min(18, -((Math.atan2(remDx, neckSpan) * 180) / Math.PI)));
          scaleCy = bottomY;
          const headTy = headRootBinding._currentTy || 0;
          if (headTy < 0) {
            sy *= 1 + Math.min(0.16, (-headTy / Math.max(80, b.bbox ? b.bbox.height : 120)) * 0.7);
          }
        }

        b._currentTx = tx;
        b._currentTy = ty;
        b._currentRot = rot;
        b._currentSx = sx;
        b._currentSy = sy;
        b._currentSkewY = skewY;
        if (!b._rotHistory) {
          b._rotHistory = [];
        }
        b._rotHistory.push(rot);
        if (b._rotHistory.length > 40) {
          b._rotHistory.shift();
        }

        const mSign = b._mirrorSign || 1;
        const emitTx = tx * mSign;
        const emitRot = rot * mSign;
        const emitSkewX = skewX * mSign;
        const emitSkewY = skewY * mSign;

        const animParts: string[] = [];
        if (emitTx !== 0 || ty !== 0) {
          animParts.push(`translate(${emitTx.toFixed(2)}, ${ty.toFixed(2)})`);
        }
        if (emitRot !== 0) {
          animParts.push(`rotate(${emitRot.toFixed(2)}, ${rotCx.toFixed(2)}, ${rotCy.toFixed(2)})`);
        }
        const pivotScaleSkew = formatPivotScaleSkewTransform(sx, sy, emitSkewX, emitSkewY, scaleCx, scaleCy);
        if (pivotScaleSkew) {
          animParts.push(pivotScaleSkew);
        }
        if (Math.abs(tipSwaySkewX) > 0.01) {
          const crownTopY = b.bbox && b.bbox.height > 0 ? b.bbox.y : b.cy;
          animParts.push(
            `translate(0.00, ${crownTopY.toFixed(2)}) skewX(${(tipSwaySkewX * mSign).toFixed(2)}) translate(0.00, ${(-crownTopY).toFixed(2)})`
          );
        }

        if (el.style.transform) el.style.transform = "";
        if (el.style.transformBox) el.style.transformBox = "";
        if (el.style.transformOrigin) el.style.transformOrigin = "";

        const syncVisorClip = (shapeTransform: string) => {
          if (visorClipShapes.length === 0 || b._partRole !== "mech_head_base") return;
          visorClipShapes.forEach((clipShape) => {
            const baseT = (clipShape.dataset?.baseTransform || "").trim();
            const combined =
              shapeTransform && baseT ? `${shapeTransform} ${baseT}` : shapeTransform || baseT;
            if (combined) {
              clipShape.setAttribute("transform", combined);
            } else {
              clipShape.removeAttribute("transform");
            }
          });
        };

        if (animParts.length > 0) {
          const animStr = animParts.join(" ");
          const finalTransform = b.baseTransform ? `${b.baseTransform.trim()} ${animStr}` : animStr;
          el.setAttribute("transform", finalTransform);
          syncVisorClip(finalTransform);
        } else {
          if (b.baseTransform) {
            const baseT = b.baseTransform.trim();
            el.setAttribute("transform", baseT);
            syncVisorClip(baseT);
          } else {
            el.removeAttribute("transform");
            syncVisorClip("");
          }
        }
      }
    }

    if (activeAccessories && activeAccessories.length > 0) {
      const svg = container!.querySelector("svg");
      if (svg) {
        const isMechAvatar = activeAvatarIsMechanical && !activeAvatarForceSpherical;
        for (const acc of activeAccessories) {
          if (!acc.enabled) continue;
          const accNode = svg.querySelector<SVGGraphicsElement>(
            `.svgtuber-accessory[data-accessory-id="${CSS.escape(acc.id)}"]`
          );
          if (!accNode) continue;
          const anchor = {
            x: parseFloat(accNode.dataset.anchorX || "0") || 0,
            y: parseFloat(accNode.dataset.anchorY || "0") || 0,
          };
          if (globalPerspAmount > 0 && !isFreezeMode && activeGeoProfile) {
            const targetName = accNode.dataset.currentTarget || acc.target || "";
            const isBodyTarget =
              /^(layer_body|body|body_group|torso)$/i.test(targetName.trim()) ||
              Boolean(
                bodyRootBinding?.el &&
                  bodyRootBinding.el.contains(accNode) &&
                  !(headRootBinding?.el && headRootBinding.el.contains(accNode))
              );
            const cls = classifyAccessory25D({
              file: acc.file,
              name: acc.name,
              id: acc.id,
              order: acc.order,
              isBodyTarget,
              finalX: anchor.x + (acc.x || 0),
              finalY: anchor.y + (acc.y || 0),
              headCenterCx: activeGeoProfile.headCenterCx,
              headCenterCy: activeGeoProfile.headCenterCy,
              headRx: activeGeoProfile.headRx,
              headRy: activeGeoProfile.headRy,
              bodyCenterCx: activeGeoProfile.bodyCenterCx,
              bodyRx: activeGeoProfile.bodyRx,
            });
            const p25 = compute25DPerspective({
              headYaw: perspHeadYaw,
              headPitch,
              bodyYaw,
              isMechanical: isMechAvatar,
              sideOffset: cls.sideOffset,
              vertOffset: cls.vertOffset,
              headRx: activeGeoProfile.headRx,
              headRy: activeGeoProfile.headRy,
              bodyRx: activeGeoProfile.bodyRx,
              partRole: cls.partRole,
              bilateralWide: cls.bilateralWide,
              inVisor: false,
              amount: globalPerspAmount,
            });
            accNode.setAttribute("transform", buildAccessoryTransform25D(acc, anchor, p25));
          } else {
            accNode.setAttribute("transform", buildAccessoryTransform(acc, anchor));
          }
        }
      }
    }

    if (boundMouthNeutral || boundMouthSmile || boundMouthOpen || boundMouthFrown) {
      const tongueVal = Math.max(0, Math.min(1, parseFloat(String(p.tongueOut || 0))));
      const frownVal = Math.max(0, Math.min(1, parseFloat(String(p.frown || 0))));
      const puckerVal = Math.max(0, Math.min(1, parseFloat(String(p.mouthPucker || 0))));
      const jawXVal = Math.max(-1, Math.min(1, parseFloat(String(p.jawX || 0))));

      const isTongue = Boolean(p.isTongueOut || tongueVal >= 0.35);
      const frownThresh = parseFloat(String(p.frownThreshold || 0.4));
      const isFrown = Boolean(
        p.isFrowning !== undefined ? p.isFrowning : frownVal >= frownThresh
      );
      const isSmile = Boolean(boundMouthSmile && boundMouthSmile.style.display !== "none");
      const isOpen = Boolean((boundMouthOpen && boundMouthOpen.style.display !== "none") || isTongue);

      const mResult = computeMouthExclusivity({
        hasNeutral: Boolean(boundMouthNeutral),
        hasSmile: Boolean(boundMouthSmile),
        hasOpen: Boolean(boundMouthOpen),
        isOpen,
        isSmile,
      });

      const showFrown = Boolean(!mResult.showOpen && !mResult.showSmile && isFrown && boundMouthFrown);
      const showNeutral = Boolean(mResult.showNeutral && !showFrown);

      if (boundMouthNeutral) {
        boundMouthNeutral.style.display = showNeutral ? "inline" : "none";
        const neutralRigBound = activeRigBindings.some((rb) => rb.el === boundMouthNeutral);
        const curNeutralTransform = neutralRigBound
          ? boundMouthNeutral.getAttribute("transform") || boundMouthNeutralBaseTransform
          : boundMouthNeutralBaseTransform;
        if (showNeutral && (puckerVal > 0.06 || Math.abs(jawXVal) > 0.04 || frownVal > 0.15)) {
          const sxN = 1.0 - puckerVal * 0.45;
          const syN = 1.0 + puckerVal * 0.40;
          const jx = jawXVal * 7.0;
          const fy = frownVal * 2.5;
          const neutralPose = `translate(${jx.toFixed(2)}, ${fy.toFixed(2)}) translate(${boundFrownCx.toFixed(2)}, ${boundFrownCy.toFixed(2)}) scale(${sxN.toFixed(3)}, ${syN.toFixed(3)}) translate(${(-boundFrownCx).toFixed(2)}, ${(-boundFrownCy).toFixed(2)})`;
          boundMouthNeutral.setAttribute(
            "transform",
            curNeutralTransform ? `${curNeutralTransform.trim()} ${neutralPose}` : neutralPose
          );
        } else if (!neutralRigBound) {
          if (boundMouthNeutralBaseTransform) {
            boundMouthNeutral.setAttribute("transform", boundMouthNeutralBaseTransform);
          } else if (boundMouthNeutral.hasAttribute("transform")) {
            boundMouthNeutral.removeAttribute("transform");
          }
        }
      }
      if (boundMouthSmile) boundMouthSmile.style.display = mResult.showSmile ? "inline" : "none";

      // Explicit vowel viseme layers (#mouth_a, #mouth_i, #mouth_u, #mouth_e, #mouth_o) or procedural vowel shaping on #mouth_open
      const activeViseme = !isTongue && mResult.showOpen ? String(p.viseme || "") : "";
      const explicitVisemeEl =
        activeViseme === "A"
          ? boundMouthA
          : activeViseme === "I"
            ? boundMouthI
            : activeViseme === "U"
              ? boundMouthU
              : activeViseme === "E"
                ? boundMouthE
                : activeViseme === "O"
                  ? boundMouthO
                  : null;

      if (boundMouthA) boundMouthA.style.display = explicitVisemeEl === boundMouthA ? "inline" : "none";
      if (boundMouthI) boundMouthI.style.display = explicitVisemeEl === boundMouthI ? "inline" : "none";
      if (boundMouthU) boundMouthU.style.display = explicitVisemeEl === boundMouthU ? "inline" : "none";
      if (boundMouthE) boundMouthE.style.display = explicitVisemeEl === boundMouthE ? "inline" : "none";
      if (boundMouthO) boundMouthO.style.display = explicitVisemeEl === boundMouthO ? "inline" : "none";

      if (boundMouthOpen) {
        const showGenericOpen = Boolean(mResult.showOpen && !explicitVisemeEl);
        boundMouthOpen.style.display = showGenericOpen ? "inline" : "none";
        const openRigBound = activeRigBindings.some((rb) => rb.el === boundMouthOpen);
        if (showGenericOpen) {
          const vA = Math.max(0, Math.min(1, parseFloat(String(p.visemeA || 0))));
          const vI = Math.max(0, Math.min(1, parseFloat(String(p.visemeI || 0))));
          const vU = Math.max(0, Math.min(1, parseFloat(String(p.visemeU || 0))));
          const vE = Math.max(0, Math.min(1, parseFloat(String(p.visemeE || 0))));
          const vO = Math.max(0, Math.min(1, parseFloat(String(p.visemeO || 0))));
          const hasVowelOrPose =
            vA > 0.05 ||
            vI > 0.05 ||
            vU > 0.05 ||
            vE > 0.05 ||
            vO > 0.05 ||
            puckerVal > 0.06 ||
            Math.abs(jawXVal) > 0.04;
          if (hasVowelOrPose) {
            const sxOpen = Math.max(
              0.52,
              Math.min(
                1.35,
                1.0 + vA * 0.10 + vI * 0.22 + vE * 0.14 - vU * 0.34 - vO * 0.22 - puckerVal * 0.25
              )
            );
            const syOpen = Math.max(
              0.65,
              Math.min(
                1.35,
                1.0 + vA * 0.16 + vO * 0.15 - vI * 0.24 - vE * 0.10 - vU * 0.06 + puckerVal * 0.12
              )
            );
            const jx = jawXVal * 7.0;
            const vowelTransform = `translate(${jx.toFixed(2)}, 0) translate(${boundOpenCx.toFixed(2)}, ${boundOpenCy.toFixed(2)}) scale(${sxOpen.toFixed(3)}, ${syOpen.toFixed(3)}) translate(${(-boundOpenCx).toFixed(2)}, ${(-boundOpenCy).toFixed(2)})`;
            const curOpenTransform = openRigBound
              ? boundMouthOpen.getAttribute("transform") || boundMouthOpenBaseTransform
              : boundMouthOpenBaseTransform;
            boundMouthOpen.setAttribute(
              "transform",
              curOpenTransform ? `${curOpenTransform.trim()} ${vowelTransform}` : vowelTransform
            );
          } else if (!openRigBound) {
            if (boundMouthOpenBaseTransform) {
              boundMouthOpen.setAttribute("transform", boundMouthOpenBaseTransform);
            } else if (boundMouthOpen.hasAttribute("transform")) {
              boundMouthOpen.removeAttribute("transform");
            }
          }
        }
      }
      if (boundMouthFrown) {
        boundMouthFrown.style.display = showFrown ? "inline" : "none";
        if (showFrown && boundMouthFrownIsAuto) {
          const frownRigBound = activeRigBindings.some((rb) => rb.el === boundMouthFrown);
          const curFrownTransform = frownRigBound
            ? boundMouthFrown.getAttribute("transform") || ""
            : "";
          const frownArc = 0.65 + frownVal * 0.35;
          const puckerScaleX = 1.0 - puckerVal * 0.42;
          const jx = jawXVal * 7.0;
          const frownPose = `translate(${jx.toFixed(2)}, 2.5) translate(${boundFrownCx.toFixed(2)}, ${boundFrownCy.toFixed(2)}) scale(${puckerScaleX.toFixed(3)}, ${(-frownArc).toFixed(3)}) translate(${(-boundFrownCx).toFixed(2)}, ${(-boundFrownCy).toFixed(2)})`;
          boundMouthFrown.setAttribute(
            "transform",
            curFrownTransform ? `${curFrownTransform.trim()} ${frownPose}` : frownPose
          );
        }
      }

      // Procedural tongue protrusion inside boundMouthOpen
      if (boundMouthTongue) {
        if (mResult.showOpen && tongueVal > 0.08) {
          const tyTongue = tongueVal * 10.0;
          const sxTongue = 1.0 + tongueVal * 0.22;
          const syTongue = 1.0 + tongueVal * 0.95;
          boundMouthTongue.setAttribute(
            "transform",
            `translate(0, ${tyTongue.toFixed(2)}) translate(${boundTongueCx.toFixed(2)}, ${boundTongueTopY.toFixed(2)}) scale(${sxTongue.toFixed(3)}, ${syTongue.toFixed(3)}) translate(${(-boundTongueCx).toFixed(2)}, ${(-boundTongueTopY).toFixed(2)})`
          );
        } else if (boundMouthTongue.hasAttribute("transform")) {
          boundMouthTongue.removeAttribute("transform");
        }
      }
    }

    if (sphericalEyeL || sphericalEyeR) {
      const blinkValL = Math.max(0, Math.min(1, parseFloat(String(p.blinkL || 0))));
      const blinkValR = Math.max(0, Math.min(1, parseFloat(String(p.blinkR || 0))));
      const threshBase = parseFloat(String(p.blinkThreshold || 0.45));
      const threshL = parseFloat(String(p.blinkThresholdL || threshBase));
      const threshR = parseFloat(String(p.blinkThresholdR || threshBase));
      const squintL = Math.max(0, Math.min(1, parseFloat(String(p.eyeSquintL ?? p.eyeSquint ?? 0))));
      const squintR = Math.max(0, Math.min(1, parseFloat(String(p.eyeSquintR ?? p.eyeSquint ?? 0))));
      const smileVal = Math.max(0, Math.min(1, parseFloat(String(p.smile || 0))));
      const eyeYVal = Math.max(-1, Math.min(1, parseFloat(String(p.eyeY || 0))));
      const autoBlinkActive = Boolean(p.autoBlink);

      if (sphericalEyeL) {
        stepAndApplySphericalEye(
          sphericalEyeL,
          blinkValL,
          threshL,
          squintL,
          smileVal,
          eyeYVal,
          autoBlinkActive,
          dt
        );
      } else if (boundEyeClosedL && boundEyeClosedL.style.display !== "none" && boundEyeOpenL) {
        boundEyeOpenL.style.display = "none";
      }

      if (sphericalEyeR) {
        stepAndApplySphericalEye(
          sphericalEyeR,
          blinkValR,
          threshR,
          squintR,
          smileVal,
          eyeYVal,
          autoBlinkActive,
          dt
        );
      } else if (boundEyeClosedR && boundEyeClosedR.style.display !== "none" && boundEyeOpenR) {
        boundEyeOpenR.style.display = "none";
      }
    } else {
      if (boundEyeClosedL && boundEyeClosedL.style.display !== "none") {
        if (boundEyeOpenL) boundEyeOpenL.style.display = "none";
      }
      if (boundEyeClosedR && boundEyeClosedR.style.display !== "none") {
        if (boundEyeOpenR) boundEyeOpenR.style.display = "none";
      }
    }

    if (boundEyesClosed && boundEyesClosed.style.display !== "none" && !boundEyeClosedL && !boundEyeClosedR) {
      if (boundEyesOpen) boundEyesOpen.style.display = "none";
    }

    // Apply global head depth (headZ) lean-in / lean-back zoom on the avatar container
    if (container && !isFreezeMode) {
      const depthAmt = p.depthZoomAmount !== undefined ? parseFloat(String(p.depthZoomAmount)) : 0.25;
      const headZ = parseFloat(String(p.headZ || 0));
      if (depthAmt > 0 && Math.abs(headZ) > 0.002) {
        const zScale = Math.max(0.80, Math.min(1.25, 1.0 + headZ * depthAmt * 0.35));
        container.style.transform = `scale(${zScale.toFixed(4)})`;
      } else if (container.style.transform) {
        container.style.transform = "";
      }
    }
  }

  function animateLoop(now: number) {
    applyRigTransforms(now);
    requestAnimationFrame(animateLoop);
  }

  function connectWebSocket() {
    if (socket && (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING)) {
      return;
    }

    const protocol = location.protocol === "https:" ? "wss:" : "ws:";
    const isEmbeddedPreview = window.self !== window.top || urlParams.has("preview");
    const wsUrl = `${protocol}//${location.host}/ws/overlay${isEmbeddedPreview ? "?preview=1" : ""}`;
    console.log(`[SVGTuber] Connecting WebSocket: ${wsUrl}`);
    setStatus("Connecting WebSocket...", true);

    socket = new WebSocket(wsUrl);

    socket.onopen = () => {
      console.log("[SVGTuber] WebSocket connected.");
      setStatus("Connected", false);
      if (reconnectTimer) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
    };

    socket.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data);
        if (msg.type === "reload") {
          console.log("[SVGTuber] Received reload signal, reloading avatar...");
          loadAvatar();
        } else if (msg.type === "rig_update") {
          console.log("[SVGTuber] Received rig update.");
          bindRig(msg.rig);
        } else if (msg.type === "expression_update") {
          activeExpressions = msg.expressions || {};
          syncAccessories();
          applyRigTransforms(performance.now());
        } else if (msg.type === "accessory_update") {
          syncAccessories(msg.accessories);
        } else if (msg.type === "settings_update") {
          if (msg.settings) {
            applySettingsOverride(msg.settings, false);
          }
        } else if (msg.type === "param_frame") {
          if (isFreezeMode) return;
          if (typeof msg.perspectiveSkewEnabled === "boolean") {
            perspSkewOverride.enabled = msg.perspectiveSkewEnabled;
          } else if (perspSkewOverride.enabled !== undefined) {
            msg.perspectiveSkewEnabled = perspSkewOverride.enabled;
          }
          if (typeof msg.perspectiveSkewAmount === "number" && !isNaN(msg.perspectiveSkewAmount)) {
            perspSkewOverride.amount = msg.perspectiveSkewAmount;
          } else if (perspSkewOverride.amount !== undefined) {
            msg.perspectiveSkewAmount = perspSkewOverride.amount;
          }
          if (typeof msg.facingYaw === "number" && !isNaN(msg.facingYaw)) {
            perspSkewOverride.facingYaw = msg.facingYaw;
          } else if (perspSkewOverride.facingYaw !== undefined) {
            msg.facingYaw = perspSkewOverride.facingYaw;
          }
          latestParams = msg;
          (window as any).latestParams = msg;
          if (msg.expressions) {
            activeExpressions = Object.assign({}, activeExpressions, msg.expressions);
          }
          if (document.hidden) {
            applyRigTransforms(performance.now());
          }
        }
      } catch (err) {
        console.error("[SVGTuber] Failed to parse message:", err, event.data);
      }
    };

    socket.onclose = () => {
      setStatus("Disconnected. Reconnecting...", true);
      scheduleReconnect();
    };

    socket.onerror = (err) => {
      console.error("[SVGTuber] WebSocket error:", err);
      socket?.close();
    };
  }

  function scheduleReconnect() {
    if (!reconnectTimer) {
      reconnectTimer = setTimeout(() => {
        reconnectTimer = null;
        connectWebSocket();
      }, 2000);
    }
  }

  fetchInitialSettings();
  loadAvatar();
  connectWebSocket();
})();
