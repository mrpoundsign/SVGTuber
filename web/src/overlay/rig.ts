/**
 * Rig Binding, Pivot Calculation, and DOM Directives Traversal
 */

import type { RigDefinition, AccessoryConfig, ParamFrame } from "../shared/types.ts";
import { evaluateCondition, parseDirectiveString, parseDuration, type DirectiveItem } from "./directives.ts";

export type PartRole25D =
  | "head_root"
  | "ear"
  | "ear_or_horn"
  | "side_hair"
  | "face_feature"
  | "face_mouth"
  | "face_dist"
  | "snout_sub"
  | "hair_front"
  | "back_hair"
  | "outer_back_hair"
  | "neck"
  | "other";

export interface RigBinding {
  el: SVGGraphicsElement;
  id: string;
  label: string;
  cx: number;
  cy: number;
  bbox?: BoundingBox;
  baseTransform: string;
  directives: DirectiveItem[];
  isAccessoryBinding?: boolean;
  accId?: string;
  _sideOffset?: number;
  _vertOffset?: number;
  _headRx?: number;
  _headRy?: number;
  _scaleCx?: number;
  _isHeadRoot?: boolean;
  _isBodyRoot?: boolean;
  _isBackOfHead?: boolean;
  _bilateralWide?: boolean;
  _neckLever?: number;
  _headSocketY?: number;
  _mirrorSign?: 1 | -1;
  _partRole?: PartRole25D;
  _scaleCy?: number;
  _currentTx?: number;
  _currentTy?: number;
  _currentRot?: number;
  _currentSx?: number;
  _currentSy?: number;
  _currentSkewY?: number;
  _rotHistory?: number[];
  _physicsState?: {
    curTx: number;
    curTy: number;
    curRot: number;
    vx: number;
    vy: number;
    vRot: number;
  };
}

export interface BoundingBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function resolvePivot(
  pivotStr: string | undefined | null,
  bbox: BoundingBox,
  resolveTargetBBox?: (id: string) => BoundingBox | null
): { cx: number; cy: number } {
  let cx = bbox.x + bbox.width / 2;
  let cy = bbox.y + bbox.height / 2;

  if (!pivotStr) return { cx, cy };

  const pivot = pivotStr.toLowerCase().trim();
  if (pivot === "top" || pivot === "top-center" || pivot === "topcenter") {
    cy = bbox.y;
    cx = bbox.x + bbox.width / 2;
  } else if (pivot === "bottom" || pivot === "bottom-center" || pivot === "bottomcenter") {
    cy = bbox.y + bbox.height;
    cx = bbox.x + bbox.width / 2;
  } else if (pivot === "left" || pivot === "center-left" || pivot === "leftcenter") {
    cx = bbox.x;
    cy = bbox.y + bbox.height / 2;
  } else if (pivot === "right" || pivot === "center-right" || pivot === "rightcenter") {
    cx = bbox.x + bbox.width;
    cy = bbox.y + bbox.height / 2;
  } else if (pivot === "top-left" || pivot === "topleft") {
    cx = bbox.x;
    cy = bbox.y;
  } else if (pivot === "top-right" || pivot === "topright") {
    cx = bbox.x + bbox.width;
    cy = bbox.y;
  } else if (pivot === "bottom-left" || pivot === "bottomleft") {
    cx = bbox.x;
    cy = bbox.y + bbox.height;
  } else if (pivot === "bottom-right" || pivot === "bottomright") {
    cx = bbox.x + bbox.width;
    cy = bbox.y + bbox.height;
  } else if (pivot === "center" || pivot === "middle") {
    cx = bbox.x + bbox.width / 2;
    cy = bbox.y + bbox.height / 2;
  } else if (pivot.startsWith("#") && resolveTargetBBox) {
    const tb = resolveTargetBBox(pivot);
    if (tb) {
      cx = tb.x + tb.width / 2;
      cy = tb.y + tb.height / 2;
    }
  } else if (pivot.includes(",") || pivot.includes(" ")) {
    const parts = pivot.split(/[, ]+/).filter(Boolean);
    if (parts.length >= 2) {
      const px = parseFloat(parts[0]);
      const py = parseFloat(parts[1]);
      if (!isNaN(px) && !isNaN(py)) {
        cx = px;
        cy = py;
      }
    }
  }

  return { cx, cy };
}

export function computeMouthExclusivity(states: {
  hasNeutral: boolean;
  hasSmile: boolean;
  hasOpen: boolean;
  isOpen: boolean;
  isSmile: boolean;
}): { showNeutral: boolean; showSmile: boolean; showOpen: boolean } {
  if (states.isOpen) {
    return { showNeutral: false, showSmile: false, showOpen: true };
  }
  if (states.isSmile) {
    return { showNeutral: false, showSmile: true, showOpen: false };
  }
  if (states.hasNeutral) {
    return { showNeutral: true, showSmile: false, showOpen: false };
  }
  return { showNeutral: false, showSmile: false, showOpen: false };
}

export function computeEyeExclusivity(states: {
  closedL: boolean;
  closedR: boolean;
  hasIndependentEyes: boolean;
  closedCombined?: boolean;
}): {
  showClosedL: boolean;
  showOpenL: boolean;
  showClosedR: boolean;
  showOpenR: boolean;
  showClosedCombined: boolean;
  showOpenCombined: boolean;
} {
  return {
    showClosedL: states.closedL,
    showOpenL: !states.closedL,
    showClosedR: states.closedR,
    showOpenR: !states.closedR,
    showClosedCombined: Boolean(states.closedCombined && !states.hasIndependentEyes),
    showOpenCombined: Boolean(!states.closedCombined && !states.hasIndependentEyes),
  };
}

function safeCssEscape(val: string): string {
  if (typeof CSS !== "undefined" && typeof CSS.escape === "function") {
    return CSS.escape(val);
  }
  return val.replace(/([^\w-])/g, "\\$1");
}

export function findAnchorTarget(
  svg: SVGSVGElement,
  targetName: string,
  bindings: RigBinding[] = []
): SVGGraphicsElement {
  if (!targetName || targetName === "root_svg") return svg as any;

  const escaped = safeCssEscape(targetName);

  let target = svg.querySelector<SVGGraphicsElement>(`#${escaped}`);
  if (target) return target;

  target =
    svg.querySelector<SVGGraphicsElement>(`[data-name="${escaped}"]`) ||
    svg.querySelector<SVGGraphicsElement>(`[inkscape\\:label="${escaped}"]`) ||
    svg.querySelector<SVGGraphicsElement>(`[aria-label="${escaped}"]`);
  if (target) return target;

  const isHeadTarget = /^(layer_head|head|head_group|head_root)$/i.test(targetName.trim());
  if (isHeadTarget) {
    const headNameRegex = /^(layer_head|head|head_group|head_root)$/i;
    for (const b of bindings) {
      if (b.isAccessoryBinding) continue;
      const cleanId = (b.id || "").trim();
      // Strip IAMS [...] directive blocks before matching so parameter names like `headRoll`
      // on non-head elements (e.g. chest drawstrings or tails) never hijack headNode!
      const labelBase = (b.label || "").replace(/\[[^\]]*\]/g, "").trim();
      if (
        headNameRegex.test(cleanId) ||
        headNameRegex.test(labelBase) ||
        /^(head|layer_head)\b/i.test(cleanId) ||
        /^(head|layer_head)\b/i.test(labelBase)
      ) {
        return b.el;
      }
    }
    target =
      svg.querySelector<SVGGraphicsElement>("#Head_Group") ||
      svg.querySelector<SVGGraphicsElement>("#layer_head") ||
      svg.querySelector<SVGGraphicsElement>("#Head") ||
      svg.querySelector<SVGGraphicsElement>("#head") ||
      svg.querySelector<SVGGraphicsElement>('[id^="Head_Group" i]') ||
      svg.querySelector<SVGGraphicsElement>('[data-name^="Head_Group" i]') ||
      svg.querySelector<SVGGraphicsElement>('[data-name^="Head " i]') ||
      svg.querySelector<SVGGraphicsElement>('[inkscape\\:label^="Head_Group" i]') ||
      svg.querySelector<SVGGraphicsElement>('[inkscape\\:label^="Head " i]');
    if (target) return target;
  }

  target =
    svg.querySelector<SVGGraphicsElement>(`[id*="${escaped}"]`) ||
    svg.querySelector<SVGGraphicsElement>(`[data-name*="${escaped}"]`) ||
    svg.querySelector<SVGGraphicsElement>(`[inkscape\\:label*="${escaped}"]`);
  if (target) return target;

  return svg as any;
}

export interface Perspective25DOptions {
  headYaw: number;
  headPitch: number;
  sideOffset?: number;
  vertOffset?: number;
  headRx?: number;
  headRy?: number;
  partRole?: PartRole25D;
  isHeadRoot?: boolean;
  bilateralWide?: boolean;
  distFactor?: number;
  amount?: number;
  foreshorten?: number;
  persp?: number;
  skewXDeg?: number;
  skewYDeg?: number;
}

export interface Perspective25DResult {
  sx: number;
  sy: number;
  skewX: number;
  skewY: number;
  extraTx: number;
  extraTy: number;
}

/**
 * Soft spherical saturation curve (slope 1.0 near 0 deg, smoothly tapering toward +/-maxArcDeg)
 * so extreme head turns wrap organically around a spherical arc rather than sliding linearly off the neck/skull.
 */
export function softArcDeg(deg: number, maxArcDeg: number = 38): number {
  if (!deg || isNaN(deg)) return 0;
  return maxArcDeg * Math.tanh(deg / maxArcDeg);
}

/**
 * Computes the neck-hinged circular arc offset when a center-pivoted head rolls by rotDeg.
 * Prevents the head from spinning like a wheel around the nose and kicking the chin sideways off the collar.
 */
export function computeNeckRollArc(rotDeg: number, neckLever: number): { dx: number; dy: number } {
  if (!rotDeg || !neckLever || neckLever <= 0) return { dx: 0, dy: 0 };
  const rad = (rotDeg * Math.PI) / 180;
  return {
    dx: Math.sin(rad) * neckLever,
    dy: (1 - Math.cos(rad)) * neckLever * 0.45,
  };
}

/**
 * Detects whether an SVG transform string contains an odd number of coordinate reflections
 * (such as Inkscape horizontal flip `matrix(-1,0,0,1,tx,0)` or `scale(-1, 1)`).
 * When reflected (-1), screen-space horizontal translation, rotation, and skew invert sign in local space.
 */
export function computeTransformMirrorSign(transformStr: string | undefined | null): 1 | -1 {
  if (!transformStr) return 1;
  let sign: 1 | -1 = 1;
  const fnRegex = /(matrix|scale)\s*\(([^)]+)\)/gi;
  let match: RegExpExecArray | null;
  while ((match = fnRegex.exec(transformStr)) !== null) {
    const fn = match[1].toLowerCase();
    const nums = match[2]
      .split(/[\s,]+/)
      .filter(Boolean)
      .map(Number);
    if (fn === "matrix" && nums.length >= 4) {
      const det = nums[0] * nums[3] - nums[1] * nums[2];
      if (det < 0) sign = sign === 1 ? -1 : 1;
    } else if (fn === "scale" && nums.length >= 1) {
      const sx = nums[0];
      const sy = nums.length >= 2 ? nums[1] : sx;
      if (sx * sy < 0) sign = sign === 1 ? -1 : 1;
    }
  }
  return sign;
}

function resolveElementMirrorAndHeadCoords(
  el: SVGGraphicsElement,
  localCx: number,
  localCy: number,
  svg: SVGSVGElement,
  headNode: SVGGraphicsElement | null
): { mirrorSign: 1 | -1; headSpaceCx: number; headSpaceCy: number } {
  try {
    if (typeof el.getCTM === "function" && typeof svg.getCTM === "function") {
      const elCTM = el.getCTM();
      const svgCTM = svg.getCTM();
      if (elCTM && svgCTM) {
        const elDet = elCTM.a * elCTM.d - elCTM.b * elCTM.c;
        const svgDet = svgCTM.a * svgCTM.d - svgCTM.b * svgCTM.c;
        if (Math.abs(elDet) > 1e-6 && Math.abs(svgDet) > 1e-6) {
          const mirrorSign: 1 | -1 = elDet * svgDet < 0 ? -1 : 1;
          const refCTM = headNode && headNode !== (svg as any) && headNode.getCTM ? headNode.getCTM() : svgCTM;
          if (refCTM && typeof refCTM.inverse === "function") {
            const refDet = refCTM.a * refCTM.d - refCTM.b * refCTM.c;
            if (Math.abs(refDet) > 1e-6) {
              const rel = refCTM.inverse().multiply(elCTM);
              const hx = rel.a * localCx + rel.c * localCy + rel.e;
              const hy = rel.b * localCx + rel.d * localCy + rel.f;
              if (!isNaN(hx) && isFinite(hx) && !isNaN(hy) && isFinite(hy)) {
                return { mirrorSign, headSpaceCx: hx, headSpaceCy: hy };
              }
            }
          }
          return { mirrorSign, headSpaceCx: localCx, headSpaceCy: localCy };
        }
      }
    }
  } catch {}

  let sign: 1 | -1 = 1;
  let cur: Element | null = el;
  while (cur && cur !== svg && cur.tagName && cur.tagName.toLowerCase() !== "svg") {
    const tAttr = cur.getAttribute("transform");
    if (tAttr && computeTransformMirrorSign(tAttr) === -1) {
      sign = sign === 1 ? -1 : 1;
    }
    cur = cur.parentElement;
  }
  return { mirrorSign: sign, headSpaceCx: localCx, headSpaceCy: localCy };
}

export interface AvatarGeometryProfile {
  isMechanical: boolean;
  forceSpherical: boolean;
  headRx: number;
  headRy: number;
}

function tokenizeMeta(raw: string): string {
  return raw.replace(/[_.-]+/g, " ");
}

/**
 * Detects whether an avatar SVG represents a rigid mechanical/robot chassis or CRT visor
 * (which should stay planar by default) vs. an organic avatar (which projects onto a 3D sphere).
 * Supports explicit opt-in (`spherical: true` / `sphere: 1`) or opt-out (`spherical: false` / `sphere: 0` / `flat_head`).
 */
export function isMechanicalAvatar(
  svg: SVGSVGElement,
  headNode?: SVGGraphicsElement | null
): { isMechanical: boolean; forceSpherical: boolean } {
  const rootMeta = `${svg.getAttribute?.("inkscape:label") || ""} ${svg.getAttribute?.("data-name") || ""} ${headNode?.getAttribute?.("inkscape:label") || ""} ${headNode?.getAttribute?.("data-name") || ""}`;
  if (/(?:spherical\s*:\s*true|sphere\s*:\s*(?:true|1)|\borganic[_\s-]*sphere\b)/i.test(rootMeta)) {
    return { isMechanical: false, forceSpherical: true };
  }
  if (/(?:spherical\s*:\s*false|sphere\s*:\s*(?:false|0)|\b(?:flat|planar)[_\s-]*head\b)/i.test(rootMeta)) {
    return { isMechanical: true, forceSpherical: false };
  }
  const titleEl = typeof svg.querySelector === "function" ? svg.querySelector("title") : null;
  const titleTokens = tokenizeMeta(`${titleEl?.textContent || ""} ${svg.getAttribute?.("sodipodi:docname") || ""}`);
  if (/\b(robot|mech|mecha|cyber|droid|android|crt|tv\s+head)\b/i.test(titleTokens)) {
    return { isMechanical: true, forceSpherical: false };
  }
  if (
    typeof svg.querySelector === "function" &&
    svg.querySelector(
      '[id*="Visor" i], [id*="Faceplate" i], [id*="Chassis" i], [id*="Neck_Pistons" i], [id*="Chest_Core" i], [data-name*="Visor" i], [inkscape\\:label*="Visor" i], [inkscape\\:label*="Faceplate" i]'
    )
  ) {
    return { isMechanical: true, forceSpherical: false };
  }
  return { isMechanical: false, forceSpherical: false };
}

export function classifyRigBindings25D(
  svg: SVGSVGElement,
  bindings: RigBinding[],
  fallbackCenter?: { x: number; y: number }
): AvatarGeometryProfile {
  let headCenterCx = 0;
  let headCenterCy = 0;
  let headHalfWidth = 120;
  let headTopY = 0;
  let headHeight = 260;

  const headNode = findAnchorTarget(svg, "layer_head", bindings);
  const mechInfo = isMechanicalAvatar(svg, headNode !== (svg as any) ? headNode : null);
  let skullBaseEl: SVGGraphicsElement | null = null;
  if (headNode && headNode !== (svg as any)) {
    try {
      skullBaseEl =
        headNode.querySelector<SVGGraphicsElement>("#Head_Base_Group, #Head, #head_base, #face_base, #ellipse7") ||
        headNode;
      const hb = skullBaseEl.getBBox();
      if (hb && hb.width > 0) {
        headCenterCx = hb.x + hb.width / 2;
        headHalfWidth = Math.max(20, hb.width / 2);
        headTopY = hb.y;
        headHeight = Math.max(40, hb.height);
        headCenterCy = hb.y + hb.height / 2;
      }
    } catch {}
  }
  if (headCenterCx === 0 && fallbackCenter) {
    headCenterCx = fallbackCenter.x;
    headHalfWidth = Math.max(40, fallbackCenter.x * 0.35);
    headTopY = fallbackCenter.y - 110;
    headHeight = 220;
    headCenterCy = fallbackCenter.y;
  } else if (headCenterCy === 0) {
    headCenterCy = headTopY + headHeight / 2;
  }
  const headHalfHeight = Math.max(25, headHeight / 2);

  const pushAutoBinding = (targetEl: SVGGraphicsElement, metaLabel: string) => {
    if (!targetEl || targetEl.classList?.contains("svgtuber-accessory")) return;
    if (bindings.some((existing) => existing.el === targetEl)) return;
    try {
      const cb = targetEl.getBBox();
      if (cb && (cb.width > 0 || cb.height > 0)) {
        bindings.push({
          el: targetEl,
          id: targetEl.id || "face_auto",
          label: metaLabel.trim(),
          cx: cb.x + cb.width / 2,
          cy: cb.y + cb.height / 2,
          bbox: { x: cb.x, y: cb.y, width: cb.width, height: cb.height },
          baseTransform: targetEl.getAttribute("transform") || "",
          directives: [],
        });
      }
    } catch {}
  };

  // Auto-bind interior cheek warmth / blush / freckle shapes nested inside skullBaseEl (e.g. #Cheek_Warmth_L/R
  // inside #Head_Base_Group) so cheek shading rides the curved sphere with the eyes and mouth.
  if (skullBaseEl && skullBaseEl !== headNode && skullBaseEl.children) {
    const innerCheekRegex = /\b(cheek\s+warmth|cheeks?\s+blush|blush\s+oval|freckles?)\b/i;
    Array.from(skullBaseEl.children).forEach((sub) => {
      const gSub = sub as SVGGraphicsElement;
      if (!gSub || typeof gSub.getBBox !== "function") return;
      const meta = `${gSub.id || ""} ${gSub.getAttribute("inkscape:label") || ""} ${gSub.getAttribute("data-name") || ""}`;
      if (innerCheekRegex.test(tokenizeMeta(meta))) {
        pushAutoBinding(gSub, meta);
      }
    });
  }

  // Auto-bind unrigged facial & hair sibling elements inside headNode (such as static Brows, Nose,
  // or unrigged crown paths inside a Front Hair wrapper) so 3D spherical head turns move the whole face coherently.
  if (headNode && headNode !== (svg as any) && headNode.children) {
    const faceSiblingRegex =
      /\b(brows?|eyebrows?|nose|snout|muzzle|mouth|lips?|cheeks?|blush|freckles?|whiskers?|glasses|ears?|hair|forelock|crown|bangs?)\b/i;
    const splittableBilateralRegex = /\b(brows?|eyebrows?|cheeks?|blush|ears?)\b/i;
    const wrapperPassThroughRegex = /\b(hair|bangs?|forelock|crown|brows?|eyebrows?|cheeks?)\b/i;

    Array.from(headNode.children).forEach((child) => {
      const gChild = child as SVGGraphicsElement;
      if (!gChild || gChild === skullBaseEl || gChild.classList?.contains("svgtuber-accessory")) return;
      if (bindings.some((existing) => existing.el === gChild || existing.el.contains(gChild))) {
        return;
      }
      const rawMeta = `${gChild.id || ""} ${gChild.getAttribute("inkscape:label") || ""} ${gChild.getAttribute("data-name") || ""}`;
      const tokMeta = tokenizeMeta(rawMeta);
      const containsBoundDescendant = bindings.some((existing) => gChild.contains(existing.el));

      if (containsBoundDescendant) {
        // Wrapper group (e.g. #hair_front containing rigged #path20 bangs + unrigged #path19 crown):
        // bind any remaining unrigged sibling shapes inside the wrapper so they wrap with their rigged siblings.
        if (wrapperPassThroughRegex.test(tokMeta) && gChild.children) {
          Array.from(gChild.children).forEach((sub) => {
            const gSub = sub as SVGGraphicsElement;
            if (!gSub || typeof gSub.getBBox !== "function") return;
            if (bindings.some((ex) => ex.el === gSub || gSub.contains(ex.el) || ex.el.contains(gSub))) return;
            const subMeta = `${rawMeta} ${gSub.id || ""} ${gSub.getAttribute("inkscape:label") || ""}`;
            pushAutoBinding(gSub, subMeta);
          });
        }
        return;
      }

      if (!faceSiblingRegex.test(tokMeta)) return;

      // If an unrigged wrapper <g> (like Classic Avatar's #g8 "Brows") holds separate left & right child shapes
      // on opposite sides of headCenterCx, bind each child individually so each brow/cheek gets true near/far longitude scaling!
      if (
        gChild.tagName &&
        gChild.tagName.toLowerCase() === "g" &&
        splittableBilateralRegex.test(tokMeta) &&
        gChild.children &&
        gChild.children.length >= 2
      ) {
        const subEls = Array.from(gChild.children).filter(
          (n) => typeof (n as SVGGraphicsElement).getBBox === "function"
        ) as SVGGraphicsElement[];
        let hasLeft = false;
        let hasRight = false;
        subEls.forEach((sEl) => {
          try {
            const sb = sEl.getBBox();
            if (sb && sb.width > 0) {
              const sCx = sb.x + sb.width / 2;
              if (sCx < headCenterCx - 4) hasLeft = true;
              if (sCx > headCenterCx + 4) hasRight = true;
            }
          } catch {}
        });
        if (hasLeft && hasRight) {
          subEls.forEach((sEl) => {
            const subMeta = `${rawMeta} ${sEl.id || ""} ${sEl.getAttribute("inkscape:label") || ""}`;
            pushAutoBinding(sEl, subMeta);
          });
          return;
        }
      }

      pushAutoBinding(gChild, rawMeta);
    });
  }

  for (const b of bindings) {
    const lowerId = (b.id || "").toLowerCase();
    const lowerLabel = (b.label || "").toLowerCase();
    b._isHeadRoot =
      Boolean(headNode && headNode !== (svg as any) && b.el === headNode) ||
      lowerId === "head" ||
      lowerId === "layer_head" ||
      lowerId === "head_group" ||
      lowerLabel.startsWith("head ") ||
      lowerLabel.startsWith("head[") ||
      lowerLabel.startsWith("head_group");

    const hasExplicitFollow = b.directives.some((d) => {
      const t = (d.type || (d as any).Type || d.name || "").toLowerCase().trim();
      return t === "follow";
    });
    b._isBodyRoot =
      !b._isHeadRoot &&
      !b.isAccessoryBinding &&
      !hasExplicitFollow &&
      (lowerId === "layer_body" ||
        lowerId === "body" ||
        lowerId === "body_group" ||
        lowerId === "torso" ||
        lowerLabel.startsWith("body ") ||
        lowerLabel.startsWith("body[") ||
        lowerLabel.startsWith("body_group"));
  }

  const initialCount = bindings.length;
  for (let idx = 0; idx < initialCount; idx++) {
    const b = bindings[idx];
    let localCx = b.cx;
    let localCy = b.cy;
    if (b.bbox && b.bbox.width > 0) {
      localCx = b.bbox.x + b.bbox.width / 2;
      localCy = b.bbox.y + b.bbox.height / 2;
    } else {
      try {
        const eb = b.el.getBBox();
        if (eb && eb.width > 0) {
          b.bbox = { x: eb.x, y: eb.y, width: eb.width, height: eb.height };
          localCx = eb.x + eb.width / 2;
          localCy = eb.y + eb.height / 2;
        }
      } catch {}
    }

    const { mirrorSign, headSpaceCx, headSpaceCy } = resolveElementMirrorAndHeadCoords(
      b.el,
      localCx,
      localCy,
      svg,
      headNode
    );
    b._mirrorSign = mirrorSign;
    b._headRx = headHalfWidth;
    b._headRy = headHalfHeight;

    if (b._isHeadRoot) {
      b._partRole = "head_root";
      b._sideOffset = 0;
      b._vertOffset = 0;
      b._scaleCy = b.cy;
      const neckSocketY = headTopY + headHeight * 0.85;
      b._headSocketY = neckSocketY;
      if (b.cy < neckSocketY) {
        b._neckLever = Math.min(headHeight * 0.42, Math.max(0, (neckSocketY - b.cy) * 0.72));
      } else {
        b._neckLever = 0;
      }
      continue;
    }

    b._scaleCy = b.cy;
    b._sideOffset = Math.max(-1, Math.min(1, (headSpaceCx - headCenterCx) / headHalfWidth));
    b._vertOffset = Math.max(-1, Math.min(1, (headSpaceCy - headCenterCy) / headHalfHeight));
    b._bilateralWide = Boolean(
      b.bbox && b.bbox.width > headHalfWidth * 1.3 && Math.abs(b._sideOffset) < 0.2
    );
    if (b._bilateralWide) {
      b._scaleCx = headCenterCx;
    }

    const inHead = Boolean(headNode && headNode !== (svg as any) && headNode.contains(b.el));
    if (!inHead) {
      const extTok = tokenizeMeta(`${(b.id || "").toLowerCase()} ${(b.label || "").toLowerCase()}`);
      if (/\b(back\s+hair|hair\s+back)\b/.test(extTok)) {
        b._partRole = "outer_back_hair";
        b._isBackOfHead = true;
        b._scaleCx = headCenterCx;
        b._scaleCy = b.bbox && b.bbox.height > 0 ? b.bbox.y : b.cy;
      } else if (
        (!mechInfo.isMechanical || mechInfo.forceSpherical) &&
        /\bneck\b/.test(extTok) &&
        !/\b(ring|pistons?|collar|necklace|accessory|tie|scarf)\b/.test(extTok)
      ) {
        b._partRole = "neck";
        b._headSocketY = headTopY + headHeight * 0.85;
        b._scaleCy = b.bbox && b.bbox.height > 0 ? b.bbox.y + b.bbox.height : b.cy;
      } else {
        b._partRole = "other";
      }
      continue;
    }

    const intermediateAncestors = bindings.filter(
      (pb) =>
        pb !== b &&
        !pb._isHeadRoot &&
        Boolean(headNode && headNode.contains(pb.el)) &&
        Boolean(pb.el && pb.el.contains(b.el))
    );
    if (intermediateAncestors.length > 0) {
      // Direct children of a [Dist] snout/muzzle group: keep Mouth_* groups planted inside
      // their parent snout ("other" role) so they don't double-shift or tilt, while bilateral
      // snout sub-elements (such as Nostrils) get "snout_sub" foreshortening.
      const distParent = intermediateAncestors.find((pb) =>
        pb.directives.some((d) => {
          const t = (d.type || (d as any).Type || d.name || "").toLowerCase().trim();
          return t === "dist" || t === "distance" || t === "parallax";
        })
      );
      const isMouthChild = /mouth/i.test(b.id || "") || /mouth/i.test(b.label || "");
      if (distParent && intermediateAncestors.length === 1 && !isMouthChild) {
        b._partRole = "snout_sub";
        const dpBBox = distParent.bbox;
        if (dpBBox && dpBBox.width > 0) {
          const dpCx = dpBBox.x + dpBBox.width / 2;
          const dpHalfW = Math.max(20, dpBBox.width / 2);
          b._sideOffset = Math.max(-1, Math.min(1, (localCx - dpCx) / dpHalfW));
        }
      } else {
        b._partRole = "other";
      }
      continue;
    }

    const hasDist = b.directives.some((d) => {
      const t = (d.type || (d as any).Type || d.name || "").toLowerCase().trim();
      return t === "dist" || t === "distance" || t === "parallax";
    });
    const hasSway = b.directives.some((d) => {
      const t = (d.type || (d as any).Type || d.name || "").toLowerCase().trim();
      return t === "sway";
    });
    const lowerCombined = `${(b.id || "").toLowerCase()} ${(b.label || "").toLowerCase()}`;
    const tokCombined = tokenizeMeta(lowerCombined);
    const isHairLike = /\b(hair|bangs?|forelock|crown|ahoge|braids?|mane|ponytail|twintails?)\b/.test(tokCombined);
    const isBackHair = /\b(back\s+hair|hair\s+back|behind)\b/.test(tokCombined);
    const isFrontHair = /\b(crown|forelock|bangs?|front\s+hair|hair\s+front)\b/.test(tokCombined);
    const isSideHair = /\b(side\s+hair|hair\s+side|side\s+lock|braids?|twintails?)\b/.test(tokCombined);
    const isCrownHornOrTuft = /\b(horns?|antenna?e?|ahoge|top\s+accessory|cowlick|tuft)\b/.test(tokCombined);
    const isAnatomicalEar = !isCrownHornOrTuft && /\bears?\b/.test(tokCombined);
    const isNoseOrSnout = /\b(nose|snout|muzzle|beak)\b/.test(tokCombined);
    const isMouth = /\b(mouth|lips?)\b/.test(tokCombined);
    const isFloatingAmbient = /\b(sparkle|aura|halo)\b/.test(tokCombined);

    if (isBackHair) {
      // Back hair behind the skull counter-shifts opposite to front facial features for 3D cranial volume.
      b._partRole = "back_hair";
      b._isBackOfHead = true;
    } else if (isFloatingAmbient) {
      b._partRole = "other";
    } else if ((hasDist && !isHairLike) || isNoseOrSnout) {
      b._partRole = "face_dist";
      b._scaleCy = b.cy;
      // Also auto-bind any unbound Nostril sub-elements inside this snout group for 3D muzzle curvature
      const nostrils = b.el.querySelectorAll<SVGGraphicsElement>('[id*="Nostril" i], [id*="nostril" i]');
      nostrils.forEach((nEl) => {
        if (bindings.some((existing) => existing.el === nEl)) return;
        try {
          const nb = nEl.getBBox();
          if (nb && nb.width > 0) {
            const nCx = nb.x + nb.width / 2;
            const nCy = nb.y + nb.height / 2;
            const dpBBox = b.bbox;
            const dpCx = dpBBox && dpBBox.width > 0 ? dpBBox.x + dpBBox.width / 2 : headCenterCx;
            const dpHalfW = dpBBox && dpBBox.width > 0 ? Math.max(20, dpBBox.width / 2) : headHalfWidth;
            const subInfo = resolveElementMirrorAndHeadCoords(nEl, nCx, nCy, svg, headNode);
            bindings.push({
              el: nEl,
              id: nEl.id || "nostril",
              label: nEl.id || "nostril",
              cx: nCx,
              cy: nCy,
              bbox: { x: nb.x, y: nb.y, width: nb.width, height: nb.height },
              baseTransform: nEl.getAttribute("transform") || "",
              directives: [],
              _isHeadRoot: false,
              _headRx: headHalfWidth,
              _headRy: headHalfHeight,
              _mirrorSign: subInfo.mirrorSign,
              _partRole: "snout_sub",
              _scaleCy: nCy,
              _sideOffset: Math.max(-1, Math.min(1, (nCx - dpCx) / dpHalfW)),
              _vertOffset: Math.max(-1, Math.min(1, (subInfo.headSpaceCy - headCenterCy) / headHalfHeight)),
            });
          }
        } catch {}
      });
    } else if (isFrontHair || (isHairLike && !isSideHair && !isCrownHornOrTuft && Math.abs(b._sideOffset || 0) < 0.38)) {
      b._partRole = "hair_front";
    } else if (isSideHair) {
      b._partRole = "side_hair";
    } else if (isAnatomicalEar) {
      b._partRole = "ear";
    } else if (hasSway || isCrownHornOrTuft) {
      b._partRole = "ear_or_horn";
    } else if (isMouth) {
      b._partRole = "face_mouth";
    } else {
      b._partRole = "face_feature";
    }
  }

  return {
    isMechanical: mechInfo.isMechanical,
    forceSpherical: mechInfo.forceSpherical,
    headRx: headHalfWidth,
    headRy: headHalfHeight,
  };
}

export function compute25DPerspective(opts: Perspective25DOptions): Perspective25DResult {
  const yaw = opts.headYaw || 0;
  const pitch = opts.headPitch || 0;
  const amt = opts.amount !== undefined ? opts.amount : 0;
  const yawRad = (yaw * Math.PI) / 180;
  const pitchRad = (pitch * Math.PI) / 180;
  const sinYaw = Math.sin(yawRad);
  const cosYaw = Math.cos(yawRad);
  const sinPitch = Math.sin(pitchRad);
  const cosPitch = Math.cos(pitchRad);

  let sx = 1;
  let sy = 1;
  let skewX = 0;
  let skewY = 0;
  let extraTx = 0;
  let extraTy = 0;

  const side = Math.max(-1, Math.min(1, opts.sideOffset || 0));
  const vert = Math.max(-1, Math.min(1, opts.vertOffset || 0));
  const headRx = opts.headRx && opts.headRx > 20 ? opts.headRx : 120;
  const headRy = opts.headRy && opts.headRy > 20 ? opts.headRy : 145;
  const role: PartRole25D =
    opts.partRole || (opts.isHeadRoot ? "head_root" : opts.distFactor ? "face_dist" : "other");

  if (amt > 0) {
    const effYaw = softArcDeg(yaw, 38);
    const effPitch = softArcDeg(pitch, 30);
    const dPhi = Math.max(-0.62, Math.min(0.62, (effYaw * 0.72 * amt * Math.PI) / 180));
    const dTheta = Math.max(-0.50, Math.min(0.50, (effPitch * 0.65 * amt * Math.PI) / 180));
    const sinDPhi = Math.sin(dPhi);
    const cosDPhi = Math.cos(dPhi);
    const sinDTheta = Math.sin(dTheta);
    const cosDTheta = Math.cos(dTheta);
    const blendAmt = Math.min(1, amt);

    if (role === "head_root") {
      // Gentle cosine cranium foreshortening around center pivot (all DOM children inside head_root inherit this).
      sx *= 1 - (1 - cosYaw) * 0.14 * amt;
      sy *= 1 - (1 - cosPitch) * 0.10 * amt;
      skewY += -sinYaw * sinPitch * 2.2 * amt;
      extraTx += -sinYaw * headRx * 0.06 * amt;
    } else if (role === "outer_back_hair" || role === "neck") {
      // Handled by exact cranial/cervical socket coupling in the 2-pass transform evaluator.
    } else if (role === "ear") {
      // Anatomical side ears behind Head_Base_Group:
      // - Far ear (side * sinDPhi > 0) tucks inward behind #Head so the cheek naturally occludes it, and narrows.
      // - Near ear (side * sinDPhi < 0) rotates forward into fuller 3/4 view from its inner attachment pivot.
      // - Pitch moves ears opposite to front facial features (ears rise when bowing head down, drop when looking up).
      if (side * sinDPhi >= 0) {
        extraTx += -side * Math.abs(sinDPhi) * headRx * 0.36;
        sx *= Math.max(0.52, 1 - Math.abs(side * sinDPhi) * 1.45);
      } else {
        extraTx += sinDPhi * headRx * 0.08;
        sx *= Math.min(1.16, 1 + Math.abs(side * sinDPhi) * 0.42);
      }
      extraTy += -sinDTheta * headRy * 0.28;
      skewY += -side * sinPitch * 4.5 * amt;
    } else if (role === "ear_or_horn") {
      // Crown-mounted horns / cowlicks / ahoge: welded at their skull attachment pivot (zero extraTx/extraTy)
      // with differential near/far width compression and subtle pitch counter-tilt.
      const asymK = side * sinYaw >= 0 ? 0.38 : 0.14;
      const autoScale = 1 - side * sinYaw * asymK * amt - (1 - cosYaw) * 0.05 * amt;
      sx *= Math.max(0.60, Math.min(1.16, autoScale));
      skewY += -side * sinPitch * 4.5 * amt;
    } else if (role === "back_hair") {
      // Back hair behind the cranium counter-shifts opposite to the front face in both yaw and pitch,
      // accounting for any negative [Dist] parallax already present on the group so it never over-travels.
      const alreadyBackTx = effYaw * Math.min(0, opts.distFactor || 0) * 2.2;
      const alreadyBackTy = effPitch * Math.min(0, opts.distFactor || 0) * 1.6;
      extraTx += -sinDPhi * headRx * 0.18 - alreadyBackTx * blendAmt;
      extraTy += -sinDTheta * headRy * 0.14 - alreadyBackTy * blendAmt;
      sx *= Math.max(0.88, 1 - (1 - cosDPhi) * 0.45);
    } else if (role === "hair_front") {
      // Forehead crown & bangs wrap forward across the upper sphere shell (accounting for any existing [Dist] shift).
      const df = Math.max(0, opts.distFactor || 0);
      const alreadyDistTx = effYaw * df * 2.2;
      const alreadyDistTy = effPitch * df * 1.6;
      const targetTx = headRx * 0.44 * sinDPhi;
      const minAddTx = headRx * 0.14 * sinDPhi;
      const remTx = targetTx - alreadyDistTx * blendAmt;
      extraTx += targetTx >= 0 ? Math.max(minAddTx, remTx) : Math.min(minAddTx, remTx);

      const targetTy = headRy * 0.34 * sinDTheta;
      const minAddTy = headRy * 0.08 * sinDTheta;
      const remTy = targetTy - alreadyDistTy * blendAmt;
      extraTy += targetTy >= 0 ? Math.max(minAddTy, remTy) : Math.min(minAddTy, remTy);

      sx *= Math.max(0.82, 1 - (1 - cosDPhi) * 1.15);
      sy *= Math.max(0.86, 1 - (1 - cosDTheta) * 0.85);
      skewY += -sinYaw * sinPitch * 1.8 * amt;
    } else if (role === "side_hair") {
      // Temple-framing side locks & braids: leading side lock hugs & foreshortens at the far temple,
      // while trailing side lock sweeps forward across the trailing cheek.
      const df = Math.max(0, opts.distFactor || 0);
      const alreadyDistTx = effYaw * df * 2.2;
      const alreadyDistTy = effPitch * df * 1.6;
      const targetTx = headRx * (side * sinDPhi >= 0 ? 0.16 : 0.36) * sinDPhi;
      extraTx += targetTx - alreadyDistTx * blendAmt;
      const targetTy = headRy * 0.24 * sinDTheta;
      extraTy += targetTy - alreadyDistTy * blendAmt;
      if (side * sinDPhi >= 0) {
        sx *= Math.max(0.66, 1 - Math.abs(side * sinDPhi) * 1.05);
      } else {
        sx *= Math.min(1.10, 1 + Math.abs(side * sinDPhi) * 0.28);
      }
      skewY += -sinYaw * sinPitch * 1.6 * amt;
    } else if (role === "face_feature" || role === "face_mouth") {
      // True 3D Ellipsoid Surface Projection for eyes, eyebrows, cheeks, and mouths:
      if (opts.bilateralWide) {
        // Exact symmetric 3D rotation for bilateral blush/cheek pairs around headCenterCx:
        // x'(+-x0) = z0 * sin(dPhi) +- x0 * cos(dPhi)
        extraTx += headRx * 0.45 * sinDPhi;
        extraTy += headRy * 0.38 * sinDTheta;
        sx *= Math.max(0.74, cosDPhi);
        sy *= Math.max(0.82, cosDTheta);
        skewY += -sinYaw * sinPitch * 1.8 * amt;
      } else {
        const phi0 = Math.asin(Math.max(-0.82, Math.min(0.82, side * 0.80)));
        const theta0 = Math.asin(Math.max(-0.78, Math.min(0.78, vert * 0.75)));
        const phi1 = Math.max(-1.22, Math.min(1.22, phi0 + dPhi));
        const theta1 = Math.max(-1.10, Math.min(1.10, theta0 + dTheta));
        const rhoX = role === "face_mouth" ? 0.56 : 0.50;
        const rhoY = role === "face_mouth" ? 0.44 : 0.42;

        extraTx += headRx * rhoX * (Math.sin(phi1) - Math.sin(phi0));
        extraTy += headRy * rhoY * (Math.sin(theta1) - Math.sin(theta0));

        const rawSx = Math.cos(phi1) / Math.max(0.35, Math.cos(phi0));
        if (role === "face_mouth") {
          const mouthSx = rawSx - (1 - cosDPhi) * 0.85;
          sx *= Math.max(0.70, Math.min(1.06, mouthSx));
        } else {
          const dampedSx = rawSx < 1 ? 1 - (1 - rawSx) * 0.95 : 1 + (rawSx - 1) * 0.55;
          sx *= Math.max(0.64, Math.min(1.10, dampedSx));
        }

        const rawSy = Math.cos(theta1) / Math.max(0.35, Math.cos(theta0));
        const dampedSy = rawSy < 1 ? 1 - (1 - rawSy) * 0.65 : 1 + (rawSy - 1) * 0.35;
        sy *= Math.max(0.78, Math.min(1.06, dampedSy));
        skewY += -sinYaw * sinPitch * 2.2 * amt;
      }
    } else if (role === "face_dist") {
      // Protruding nose / snout / muzzle on the outer spherical shell (ρ_x ≈ 0.60),
      // blending seamlessly with any explicit [Dist] parallax already on the group.
      const df = opts.distFactor !== undefined ? Math.max(0, opts.distFactor) : 0;
      const alreadyDistTx = effYaw * df * 2.2;
      const alreadyDistTy = effPitch * df * 1.6;
      const targetTx = headRx * 0.60 * sinDPhi;
      const minAddTx = sinYaw * (Math.max(0.08, df) * 8.0) * amt;
      const remTx = targetTx - alreadyDistTx * blendAmt;
      extraTx += targetTx >= 0 ? Math.max(minAddTx, remTx) : Math.min(minAddTx, remTx);

      const targetTy = headRy * 0.48 * sinDTheta;
      const minAddTy = sinPitch * (Math.max(0.08, df) * 10.0) * amt;
      const remTy = targetTy - alreadyDistTy * blendAmt;
      extraTy += (targetTy >= 0 ? Math.max(minAddTy, remTy) : Math.min(minAddTy, remTy)) - (1 - cosYaw) * 2.2 * amt;

      sx *= Math.max(0.78, Math.min(1.08, 1 - (1 - cosDPhi) * 1.35));
      sy *= Math.max(0.82, 1 - (1 - cosDTheta) * 1.10);
    } else if (role === "snout_sub") {
      // Sub-features on the front tip of a protruding snout/muzzle (e.g. bilateral nostrils).
      extraTx += -side * (1 - cosDPhi) * headRx * 0.08;
      const asymK = side * sinYaw >= 0 ? 0.42 : 0.16;
      const autoScale = 1 - side * sinYaw * asymK * amt - (1 - cosYaw) * 0.05 * amt;
      sx *= Math.max(0.60, Math.min(1.14, autoScale));
    } else {
      const asymK = side * sinYaw >= 0 ? 0.28 : 0.14;
      const autoScale = 1 - side * sinYaw * asymK * amt - (1 - cosYaw) * 0.08 * amt;
      sx *= Math.max(0.64, Math.min(1.16, autoScale));
      skewY += -sinYaw * sinPitch * 1.8 * amt;
    }
  }

  if (opts.foreshorten !== undefined && !isNaN(opts.foreshorten) && opts.foreshorten !== 0) {
    sx *= 1 - (1 - cosYaw) * opts.foreshorten;
    sy *= 1 - (1 - cosPitch) * (opts.foreshorten * 0.75);
  }

  if (opts.persp !== undefined && !isNaN(opts.persp) && opts.persp !== 0) {
    const pScale = 1 - side * sinYaw * opts.persp;
    sx *= Math.max(0.55, Math.min(1.30, pScale));
  }

  if (opts.skewXDeg !== undefined && !isNaN(opts.skewXDeg) && opts.skewXDeg !== 0) {
    skewX += sinYaw * 2.3 * opts.skewXDeg;
  }

  if (opts.skewYDeg !== undefined && !isNaN(opts.skewYDeg) && opts.skewYDeg !== 0) {
    skewY += sinPitch * 2.9 * opts.skewYDeg;
  }

  return { sx, sy, skewX, skewY, extraTx, extraTy };
}

export function formatPivotScaleSkewTransform(
  sx: number,
  sy: number,
  skewX: number,
  skewY: number,
  cx: number,
  cy: number
): string {
  const hasScale = Math.abs(sx - 1) > 1e-4 || Math.abs(sy - 1) > 1e-4;
  const hasSkewX = Math.abs(skewX) > 0.01;
  const hasSkewY = Math.abs(skewY) > 0.01;
  if (!hasScale && !hasSkewX && !hasSkewY) return "";

  const inner: string[] = [`translate(${cx.toFixed(2)}, ${cy.toFixed(2)})`];
  if (hasSkewX) {
    inner.push(`skewX(${skewX.toFixed(2)})`);
  }
  if (hasSkewY) {
    inner.push(`skewY(${skewY.toFixed(2)})`);
  }
  if (hasScale) {
    inner.push(`scale(${sx.toFixed(4)}, ${sy.toFixed(4)})`);
  }
  inner.push(`translate(${(-cx).toFixed(2)}, ${(-cy).toFixed(2)})`);
  return inner.join(" ");
}

export interface SphericalEyeMetrics {
  side: "left" | "right";
  bx: number;
  by: number;
  bw: number;
  bh: number;
  hasFilledLash?: boolean;
  wingOuter?: number;
  wingInner?: number;
  lashThickness?: number;
}

export interface SphericalEyePaths {
  apertureD: string;
  lashCrescentD: string;
  lidStrokeD: string;
  shadowD: string;
  creaseD: string;
  bottomLidD: string;
  yEq: number;
  yUpperBotApex: number;
  yLowerApex: number;
}

/**
 * Projects upper & lower eyelid circles rotating across a 3D spherical eyeball onto 2D SVG cubic Beziers.
 * - At closure = 0: the upper lash arches upward (∩) over the upper hemisphere of the eyeball.
 * - Near closure ~ 0.45: the upper lash flattens as it crosses the eyeball's widest front equator.
 * - For partial closure 0.48..0.95: while the eye is still partially open above the lower lid,
 *   the upper lash's bottom curve reverses concavity into a downward convex curve (∪) hugging the
 *   lower hemisphere of the spherical eyeball, clipping the top of the iris cleanly behind it.
 */
export function computeSphericalEyePaths(
  metrics: SphericalEyeMetrics,
  closure: number,
  squint: number = 0
): SphericalEyePaths {
  const c = Math.max(0, Math.min(1, isNaN(closure) ? 0 : closure));
  const q = Math.max(0, Math.min(1, isNaN(squint) ? 0 : squint));
  const { side, bx, by, bw, bh } = metrics;
  const hasFilledLash = Boolean(metrics.hasFilledLash);
  const wingOuter = metrics.wingOuter !== undefined ? metrics.wingOuter : bw * 0.045;
  const wingInner = metrics.wingInner !== undefined ? metrics.wingInner : bw * 0.015;
  const lashThick = metrics.lashThickness !== undefined ? metrics.lashThickness : Math.max(3.5, bh * 0.155);

  const dir = side === "left" ? 1 : -1;
  const xOuterBase = side === "left" ? bx : bx + bw;
  const xInnerBase = side === "left" ? bx + bw : bx;

  // Subtle horizontal cornea wrap as the eyelid margin sweeps across the front bulge of the sphere
  const corneaBulge = Math.sin(Math.PI * c) * (bw * 0.018);
  const xOuter = xOuterBase - dir * corneaBulge;
  const xInner = xInnerBase + dir * (corneaBulge * 0.5);
  const W = Math.abs(xInner - xOuter);

  const yEqBase = by + bh * 0.548;
  const yOuter = yEqBase + bh * 0.042 * c - bh * 0.02 * q;
  const yInner = by + bh * 0.535 + bh * 0.015 * c - bh * 0.015 * q;
  const yEq = 0.5 * (yOuter + yInner);

  // Lower lid apex: rises on Duchenne smile/squint and meets the descending upper lid near full closure
  const yBotOpen = by + bh;
  const yClosedApex = yEq + (yBotOpen - yEqBase) * 0.68;
  const squintLift = q * (yBotOpen - yEqBase) * 0.42;
  const closeLift = Math.pow(c, 2.0) * Math.max(0, yBotOpen - squintLift - yClosedApex);
  const yLowerApex = yBotOpen - squintLift - closeLift;

  // Spherical latitude sweep from +48 deg (upper hemisphere) through 0 deg (equator) to -48 deg (lower hemisphere)
  const phi0 = (48 * Math.PI) / 180;
  const phi1 = (-48 * Math.PI) / 180;
  const phi = phi0 + (phi1 - phi0) * c;
  const u = (Math.sin(phi0) - Math.sin(phi)) / (Math.sin(phi0) - Math.sin(phi1));

  const yLashBotOpen = hasFilledLash ? by + bh * 0.115 : by + bh * 0.02;
  const yUpperBotApex = Math.min(yLowerApex, yLashBotOpen + (yLowerApex - yLashBotOpen) * u);

  // Exact cubic Bezier midpoint control offset: B(0.5) = yEq + 0.75 * dyCtrl => dyCtrl = (4/3)*(yApex - yEq)
  const dyLow = (4 / 3) * (yLowerApex - yEq);
  const dyUpBot = (4 / 3) * (yUpperBotApex - yEq);

  const curThick = lashThick * (1.0 - 0.28 * c);
  const yApertureTopApex = Math.min(
    yLowerApex,
    hasFilledLash ? yUpperBotApex - curThick * 0.42 : yUpperBotApex
  );
  const dyApTop = (4 / 3) * (yApertureTopApex - yEq);

  const hOuter = 0.13 + 0.12 * c;
  const hInner = 0.87 - 0.13 * c;
  const xC1 = xOuter + dir * hOuter * W;
  const xC2 = xOuter + dir * hInner * W;
  const f = (n: number) => n.toFixed(2);

  const apertureD =
    `M${f(xOuter)} ${f(yOuter)} ` +
    `C${f(xC1)} ${f(yOuter + dyApTop * 0.96)} ${f(xC2)} ${f(yInner + dyApTop * 1.02)} ${f(xInner)} ${f(yInner)} ` +
    `C${f(xC2)} ${f(yInner + dyLow * 1.02)} ${f(xC1)} ${f(yOuter + dyLow * 0.96)} ${f(xOuter)} ${f(yOuter)} Z`;

  const xLashOuter = xOuter - dir * wingOuter;
  const yLashOuter = yOuter + 0.5 - 1.2 * c;
  const xLashInner = xInner + dir * wingInner;
  const yLashInner = yInner - 0.4;
  const xLashBotOuter = xOuter - dir * (wingOuter * 0.35);
  const yLashBotOuter = yOuter + 0.9;

  const yUpperTopApex = yUpperBotApex - curThick;
  const dyUpTop = (4 / 3) * (yUpperTopApex - yEq);
  const lashSpan = Math.abs(xLashInner - xLashOuter);
  const xLC1 = xLashOuter + dir * (hOuter + 0.02) * lashSpan;
  const xLC2 = xLashOuter + dir * (hInner - 0.02) * lashSpan;

  const lashCrescentD =
    `M${f(xLashOuter)} ${f(yLashOuter)} ` +
    `C${f(xLC1)} ${f(yLashOuter + dyUpTop * 0.96)} ${f(xLC2)} ${f(yLashInner + dyUpTop * 1.02)} ${f(xLashInner)} ${f(yLashInner)} ` +
    `C${f(xC2)} ${f(yInner + dyUpBot * 1.02)} ${f(xC1)} ${f(yOuter + dyUpBot * 0.96)} ${f(xLashBotOuter)} ${f(yLashBotOuter)} Z`;

  const lidStrokeD =
    `M${f(xLashOuter)} ${f(yLashOuter)} ` +
    `C${f(xC1)} ${f(yOuter + dyUpBot * 0.98)} ${f(xC2)} ${f(yInner + dyUpBot * 1.02)} ${f(xLashInner)} ${f(yLashInner)}`;

  const shadowBand = bh * 0.14 * (1.0 - 0.45 * c);
  const yShadowBotApex = Math.min(yLowerApex, yUpperBotApex + shadowBand);
  const dyShadowBot = (4 / 3) * (yShadowBotApex - yEq);
  const shadowD =
    `M${f(xOuter)} ${f(yOuter)} ` +
    `C${f(xC1)} ${f(yOuter + dyApTop * 0.96)} ${f(xC2)} ${f(yInner + dyApTop * 1.02)} ${f(xInner)} ${f(yInner)} ` +
    `C${f(xC2)} ${f(yInner + dyShadowBot * 1.02)} ${f(xC1)} ${f(yOuter + dyShadowBot * 0.96)} ${f(xOuter)} ${f(yOuter)} Z`;

  const xCreaseOuter = xOuter + dir * 0.09 * W;
  const xCreaseInner = xInner - dir * 0.06 * W;
  const yCreaseEnds = by - bh * 0.13 + bh * 0.54 * c;
  const yCreaseApex = yUpperTopApex - bh * (0.21 - 0.12 * c);
  const dyCrease = (4 / 3) * (yCreaseApex - yCreaseEnds);
  const creaseD =
    `M${f(xCreaseOuter)} ${f(yCreaseEnds)} ` +
    `C${f(xOuter + dir * 0.30 * W)} ${f(yCreaseEnds + dyCrease)} ${f(xOuter + dir * 0.68 * W)} ${f(yCreaseEnds + dyCrease)} ${f(xCreaseInner)} ${f(yCreaseEnds + 0.6)}`;

  const xBotOuter = xOuter + dir * 0.18 * W;
  const xBotInner = xInner - dir * 0.15 * W;
  const yBotEnds = yLowerApex - bh * 0.04 * (1.0 - c);
  const dyBotStroke = (4 / 3) * (yLowerApex + 0.8 - yBotEnds);
  const bottomLidD =
    `M${f(xBotOuter)} ${f(yBotEnds)} ` +
    `C${f(xOuter + dir * 0.38 * W)} ${f(yBotEnds + dyBotStroke)} ${f(xOuter + dir * 0.64 * W)} ${f(yBotEnds + dyBotStroke)} ${f(xBotInner)} ${f(yBotEnds - 1.2)}`;

  return {
    apertureD,
    lashCrescentD,
    lidStrokeD,
    shadowD,
    creaseD,
    bottomLidD,
    yEq,
    yUpperBotApex,
    yLowerApex,
  };
}
