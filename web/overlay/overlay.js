// web/src/overlay/directives.ts
function evaluateCondition(expr, frame, activeExpressions = {}) {
  if (!expr || !expr.trim()) return true;
  try {
    const decoded = expr.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">");
    const hasComparison = /[><=!]=?/.test(decoded);
    const getParam = (key, fallback = null) => {
      const lower = key.toLowerCase();
      for (const k in frame) {
        if (k.toLowerCase() === lower) {
          const val = frame[k];
          if (val !== void 0 && val !== null) return val;
        }
      }
      return fallback;
    };
    const sanitized = decoded.replace(/\b([a-zA-Z_][a-zA-Z0-9_]*)\b/g, (match) => {
      if (match === "true" || match === "false") return match;
      const lower = match.toLowerCase();
      const exprName = lower.startsWith("is") && lower.length > 2 ? lower.substring(2) : lower;
      if (activeExpressions[exprName] !== void 0 || activeExpressions[lower] !== void 0) {
        return String(Boolean(activeExpressions[exprName] || activeExpressions[lower]));
      }
      if (!hasComparison) {
        if (lower === "blinkl" || lower === "isblinkl") {
          const b = getParam("isBlinkL", null);
          return String(
            b !== null ? Boolean(b) : getParam("blinkL", 0) >= getParam("blinkThresholdL", getParam("blinkThreshold", 0.45))
          );
        }
        if (lower === "blinkr" || lower === "isblinkr") {
          const b = getParam("isBlinkR", null);
          return String(
            b !== null ? Boolean(b) : getParam("blinkR", 0) >= getParam("blinkThresholdR", getParam("blinkThreshold", 0.45))
          );
        }
        if (lower === "mouthopen" || lower === "ismouthopen") {
          const b = getParam("isMouthOpen", null);
          return String(
            b !== null ? Boolean(b) : getParam("mouthOpen", 0) >= getParam("mouthThreshold", 0.08)
          );
        }
        if (lower === "smile" || lower === "issmiling") {
          const b = getParam("isSmiling", null);
          return String(
            b !== null ? Boolean(b) : getParam("smile", 0) >= getParam("smileThreshold", 0.5)
          );
        }
        if (lower === "speaking" || lower === "isspeaking") {
          return String(Boolean(getParam("isSpeaking", false)));
        }
        if (lower === "cheekpuff" || lower === "ischeekpuff") {
          const b = getParam("isCheekPuff", null);
          return String(b !== null ? Boolean(b) : getParam("cheekPuff", 0) >= 0.35);
        }
        if (lower === "mouthpucker" || lower === "ismouthpucker" || lower === "pucker" || lower === "ispucker") {
          const b = getParam("isMouthPucker", null);
          return String(b !== null ? Boolean(b) : getParam("mouthPucker", 0) >= 0.35);
        }
        if (lower === "tongueout" || lower === "istongueout") {
          const b = getParam("isTongueOut", null);
          return String(b !== null ? Boolean(b) : getParam("tongueOut", 0) >= 0.35);
        }
        if (lower === "frown" || lower === "isfrowning" || lower === "isfrown") {
          const b = getParam("isFrowning", null);
          return String(b !== null ? Boolean(b) : getParam("frown", 0) >= 0.35);
        }
        if (lower === "nosesneer" || lower === "issneering" || lower === "sneer") {
          const b = getParam("isSneering", null);
          return String(b !== null ? Boolean(b) : getParam("noseSneer", 0) >= 0.35);
        }
        if (lower === "eyesquint" || lower === "iseyesquint") {
          return String(getParam("eyeSquint", 0) >= 0.35);
        }
        if (lower === "shouting" || lower === "isshouting" || lower === "shout") {
          return String(Boolean(getParam("isShouting", false)));
        }
        if (lower === "laughing" || lower === "islaughing" || lower === "laugh") {
          return String(Boolean(getParam("isLaughing", false)));
        }
        if (lower === "visemea" || lower === "isvisemea") {
          return String(getParam("viseme", "") === "A" || getParam("visemeA", 0) >= 0.45);
        }
        if (lower === "visemei" || lower === "isvisemei") {
          return String(getParam("viseme", "") === "I" || getParam("visemeI", 0) >= 0.45);
        }
        if (lower === "visemeu" || lower === "isvisemeu") {
          return String(getParam("viseme", "") === "U" || getParam("visemeU", 0) >= 0.45);
        }
        if (lower === "visemee" || lower === "isvisemee") {
          return String(getParam("viseme", "") === "E" || getParam("visemeE", 0) >= 0.45);
        }
        if (lower === "visemeo" || lower === "isvisemeo") {
          return String(getParam("viseme", "") === "O" || getParam("visemeO", 0) >= 0.45);
        }
      }
      const val = getParam(match, null);
      if (typeof val === "boolean" || typeof val === "number") {
        return String(val);
      }
      return "0";
    });
    if (/^[0-9.\s><=!&|()+\-*/a-zA-Z]+$/.test(sanitized)) {
      return Boolean(Function(`"use strict"; return (${sanitized});`)());
    }
  } catch (e) {
    console.warn("[SVGTuber] evaluateCondition error:", e, expr);
  }
  return true;
}
function parseDirectiveString(str) {
  if (!str) return [];
  const regex = /([A-Za-z]+)\s*\{([^}]+)\}/g;
  const directives = [];
  let match;
  while ((match = regex.exec(str)) !== null) {
    const name = match[1];
    const paramStr = match[2] || "";
    const params = {};
    if (paramStr.trim()) {
      paramStr.split(";").forEach((pair) => {
        const idx = pair.indexOf(":");
        if (idx !== -1) {
          const k = pair.substring(0, idx).trim().toLowerCase();
          const v = pair.substring(idx + 1).trim();
          if (k) params[k] = v;
        } else if (pair.trim()) {
          const k = pair.trim().toLowerCase();
          params[k] = "true";
        }
      });
    }
    directives.push({
      type: name,
      Type: name,
      name,
      params
    });
  }
  return directives;
}
function parseDuration(val, defaultMs = 3500) {
  if (!val && val !== 0) return defaultMs;
  const str = String(val).trim().toLowerCase();
  if (str.endsWith("ms")) {
    return parseFloat(str) || defaultMs;
  }
  if (str.endsWith("s")) {
    return (parseFloat(str) || 1) * 1e3;
  }
  return parseFloat(str) || defaultMs;
}

// web/src/overlay/rig.ts
function resolvePivot(pivotStr, bbox, resolveTargetBBox) {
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
function computeMouthExclusivity(states) {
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
function safeCssEscape(val) {
  if (typeof CSS !== "undefined" && typeof CSS.escape === "function") {
    return CSS.escape(val);
  }
  return val.replace(/([^\w-])/g, "\\$1");
}
function findAnchorTarget(svg, targetName, bindings = []) {
  if (!targetName || targetName === "root_svg") return svg;
  const escaped = safeCssEscape(targetName);
  let target = svg.querySelector(`#${escaped}`);
  if (target) return target;
  target = svg.querySelector(`[data-name="${escaped}"]`) || svg.querySelector(`[inkscape\\:label="${escaped}"]`) || svg.querySelector(`[aria-label="${escaped}"]`);
  if (target) return target;
  const isHeadTarget = /^(layer_head|head|head_group|head_root)$/i.test(targetName.trim());
  if (isHeadTarget) {
    const headNameRegex = /^(layer_head|head|head_group|head_root)$/i;
    for (const b of bindings) {
      if (b.isAccessoryBinding) continue;
      const cleanId = (b.id || "").trim();
      const labelBase = (b.label || "").replace(/\[[^\]]*\]/g, "").trim();
      if (headNameRegex.test(cleanId) || headNameRegex.test(labelBase) || /^(head|layer_head)\b/i.test(cleanId) || /^(head|layer_head)\b/i.test(labelBase)) {
        return b.el;
      }
    }
    target = svg.querySelector("#Head_Group") || svg.querySelector("#layer_head") || svg.querySelector("#Head") || svg.querySelector("#head") || svg.querySelector('[id^="Head_Group" i]') || svg.querySelector('[data-name^="Head_Group" i]') || svg.querySelector('[data-name^="Head " i]') || svg.querySelector('[inkscape\\:label^="Head_Group" i]') || svg.querySelector('[inkscape\\:label^="Head " i]');
    if (target) return target;
  }
  target = svg.querySelector(`[id*="${escaped}"]`) || svg.querySelector(`[data-name*="${escaped}"]`) || svg.querySelector(`[inkscape\\:label*="${escaped}"]`);
  if (target) return target;
  return svg;
}
function project3DEllipsoid(x0, y0, z0, dPhi, dTheta) {
  const cosP = Math.cos(dPhi);
  const sinP = Math.sin(dPhi);
  const cosT = Math.cos(dTheta);
  const sinT = Math.sin(dTheta);
  const x1 = x0 * cosP + z0 * sinP;
  const zY = -x0 * sinP + z0 * cosP;
  const y1 = y0 * cosT + zY * sinT;
  const z1 = -y0 * sinT + zY * cosT;
  return { x1, y1, z1, zY };
}
function softArcDeg(deg, maxArcDeg = 38) {
  if (!deg || isNaN(deg)) return 0;
  return maxArcDeg * Math.tanh(deg / maxArcDeg);
}
function computeNeckRollArc(rotDeg, neckLever) {
  if (!rotDeg || !neckLever || neckLever <= 0) return { dx: 0, dy: 0 };
  const rad = rotDeg * Math.PI / 180;
  return {
    dx: Math.sin(rad) * neckLever,
    dy: (1 - Math.cos(rad)) * neckLever * 0.45
  };
}
function computeTransformMirrorSign(transformStr) {
  if (!transformStr) return 1;
  let sign = 1;
  const fnRegex = /(matrix|scale)\s*\(([^)]+)\)/gi;
  let match;
  while ((match = fnRegex.exec(transformStr)) !== null) {
    const fn = match[1].toLowerCase();
    const nums = match[2].split(/[\s,]+/).filter(Boolean).map(Number);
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
function resolveElementMirrorAndHeadCoords(el, localCx, localCy, svg, headNode) {
  try {
    if (typeof el.getCTM === "function" && typeof svg.getCTM === "function") {
      const elCTM = el.getCTM();
      const svgCTM = svg.getCTM();
      if (elCTM && svgCTM) {
        const elDet = elCTM.a * elCTM.d - elCTM.b * elCTM.c;
        const svgDet = svgCTM.a * svgCTM.d - svgCTM.b * svgCTM.c;
        if (Math.abs(elDet) > 1e-6 && Math.abs(svgDet) > 1e-6) {
          const mirrorSign = elDet * svgDet < 0 ? -1 : 1;
          const refCTM = headNode && headNode !== svg && headNode.getCTM ? headNode.getCTM() : svgCTM;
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
  } catch {
  }
  let sign = 1;
  let cur = el;
  while (cur && cur !== svg && cur.tagName && cur.tagName.toLowerCase() !== "svg") {
    const tAttr = cur.getAttribute("transform");
    if (tAttr && computeTransformMirrorSign(tAttr) === -1) {
      sign = sign === 1 ? -1 : 1;
    }
    cur = cur.parentElement;
  }
  return { mirrorSign: sign, headSpaceCx: localCx, headSpaceCy: localCy };
}
function tokenizeMeta(raw) {
  return raw.replace(/[_.-]+/g, " ");
}
function isMechanicalAvatar(svg, headNode) {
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
  if (typeof svg.querySelector === "function" && svg.querySelector(
    '[id*="Visor" i], [id*="Faceplate" i], [id*="Chassis" i], [id*="Neck_Pistons" i], [id*="Chest_Core" i], [data-name*="Visor" i], [inkscape\\:label*="Visor" i], [inkscape\\:label*="Faceplate" i]'
  )) {
    return { isMechanical: true, forceSpherical: false };
  }
  return { isMechanical: false, forceSpherical: false };
}
function classifyRigBindings25D(svg, bindings, fallbackCenter) {
  if (typeof svg.querySelectorAll === "function") {
    for (const cls of ["svgtuber-25d-clip-wrap", "svgtuber-head-clip-wrap", "svgtuber-visor-clip-wrap"]) {
      svg.querySelectorAll(`.${cls}`).forEach((wrap) => {
        const parent = wrap.parentNode;
        if (!parent) return;
        while (wrap.firstChild) {
          parent.insertBefore(wrap.firstChild, wrap);
        }
        parent.removeChild(wrap);
      });
    }
  }
  let headCenterCx = 0;
  let headCenterCy = 0;
  let headHalfWidth = 120;
  let headTopY = 0;
  let headHeight = 260;
  const headNode = findAnchorTarget(svg, "layer_head", bindings);
  const mechInfo = isMechanicalAvatar(svg, headNode !== svg ? headNode : null);
  let skullBaseEl = null;
  if (headNode && headNode !== svg) {
    try {
      skullBaseEl = headNode.querySelector("#Head_Base_Group, #Head, #head_base, #face_base, #ellipse7") || headNode;
      const hb = skullBaseEl.getBBox();
      if (hb && hb.width > 0) {
        headCenterCx = hb.x + hb.width / 2;
        headHalfWidth = Math.max(20, hb.width / 2);
        headTopY = hb.y;
        headHeight = Math.max(40, hb.height);
        headCenterCy = hb.y + hb.height / 2;
      }
    } catch {
    }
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
  const pushAutoBinding = (targetEl, metaLabel) => {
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
          directives: []
        });
      }
    } catch {
    }
  };
  if (skullBaseEl && skullBaseEl !== headNode && skullBaseEl.children) {
    const innerCheekRegex = /\b(cheek\s+warmth|cheeks?\s+blush|blush\s+oval|freckles?)\b/i;
    Array.from(skullBaseEl.children).forEach((sub) => {
      const gSub = sub;
      if (!gSub || typeof gSub.getBBox !== "function") return;
      const meta = `${gSub.id || ""} ${gSub.getAttribute("inkscape:label") || ""} ${gSub.getAttribute("data-name") || ""}`;
      if (innerCheekRegex.test(tokenizeMeta(meta))) {
        pushAutoBinding(gSub, meta);
      }
    });
  }
  if (headNode && headNode !== svg && headNode.children) {
    const faceSiblingRegex = /\b(brows?|eyebrows?|nose|snout|muzzle|mouth|lips?|cheeks?|blush|freckles?|whiskers?|glasses|ears?|hair|forelock|crown|bangs?)\b/i;
    const splittableBilateralRegex = /\b(brows?|eyebrows?|cheeks?|blush|ears?)\b/i;
    const wrapperPassThroughRegex = /\b(hair|bangs?|forelock|crown|brows?|eyebrows?|cheeks?)\b/i;
    Array.from(headNode.children).forEach((child) => {
      const gChild = child;
      if (!gChild || gChild === skullBaseEl || gChild.classList?.contains("svgtuber-accessory")) return;
      if (bindings.some((existing) => existing.el === gChild || existing.el.contains(gChild))) {
        return;
      }
      const rawMeta = `${gChild.id || ""} ${gChild.getAttribute("inkscape:label") || ""} ${gChild.getAttribute("data-name") || ""}`;
      const tokMeta = tokenizeMeta(rawMeta);
      const containsBoundDescendant = bindings.some((existing) => gChild.contains(existing.el));
      if (containsBoundDescendant) {
        if (wrapperPassThroughRegex.test(tokMeta) && gChild.children) {
          Array.from(gChild.children).forEach((sub) => {
            const gSub = sub;
            if (!gSub || typeof gSub.getBBox !== "function") return;
            if (bindings.some((ex) => ex.el === gSub || gSub.contains(ex.el) || ex.el.contains(gSub))) return;
            const subMeta = `${rawMeta} ${gSub.id || ""} ${gSub.getAttribute("inkscape:label") || ""}`;
            pushAutoBinding(gSub, subMeta);
          });
        }
        return;
      }
      if (!faceSiblingRegex.test(tokMeta)) return;
      if (gChild.tagName && gChild.tagName.toLowerCase() === "g" && splittableBilateralRegex.test(tokMeta) && gChild.children && gChild.children.length >= 2) {
        const subEls = Array.from(gChild.children).filter(
          (n) => typeof n.getBBox === "function"
        );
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
          } catch {
          }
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
    b._isHeadRoot = Boolean(headNode && headNode !== svg && b.el === headNode) || lowerId === "head" || lowerId === "layer_head" || lowerId === "head_group" || lowerLabel.startsWith("head ") || lowerLabel.startsWith("head[") || lowerLabel.startsWith("head_group");
    const hasExplicitFollow = b.directives.some((d) => {
      const t = (d.type || d.Type || d.name || "").toLowerCase().trim();
      return t === "follow";
    });
    b._isBodyRoot = !b._isHeadRoot && !b.isAccessoryBinding && !hasExplicitFollow && (lowerId === "layer_body" || lowerId === "body" || lowerId === "body_group" || lowerId === "torso" || lowerLabel.startsWith("body ") || lowerLabel.startsWith("body[") || lowerLabel.startsWith("body_group"));
  }
  let bodyCenterCx = headCenterCx;
  let bodyHalfWidth = Math.max(120, headHalfWidth * 1.45);
  let torsoEl = null;
  const bodyBinding = bindings.find((b) => b._isBodyRoot);
  const bodyNode = bodyBinding?.el || findAnchorTarget(svg, "layer_body", bindings);
  if (bodyNode && bodyNode !== svg) {
    try {
      torsoEl = bodyNode.querySelector("#Body, #body, #torso") || bodyNode;
      const bb = torsoEl.getBBox();
      if (bb && bb.width > 0) {
        bodyCenterCx = bb.x + bb.width / 2;
        bodyHalfWidth = Math.max(60, bb.width / 2);
      }
      if (bodyNode.children) {
        Array.from(bodyNode.children).forEach((child) => {
          const gChild = child;
          if (!gChild || gChild === torsoEl || gChild.classList?.contains("svgtuber-accessory")) return;
          if (bindings.some((ex) => ex.el === gChild || ex.el.contains(gChild) || gChild.contains(ex.el))) return;
          const rawMeta = `${gChild.id || ""} ${gChild.getAttribute("inkscape:label") || ""} ${gChild.getAttribute("data-name") || ""}`;
          const tok = tokenizeMeta(rawMeta.toLowerCase());
          if (/\b(neck|arms?)\b/.test(tok)) return;
          pushAutoBinding(gChild, rawMeta || "body_detail");
        });
      }
    } catch {
    }
  }
  const isMech = mechInfo.isMechanical && !mechInfo.forceSpherical;
  let visorEl = null;
  let visorBBox = null;
  if (isMech && headNode && headNode !== svg) {
    if (skullBaseEl && skullBaseEl !== headNode) {
      try {
        visorEl = skullBaseEl.querySelector(
          '[id*="Visor_Glass" i], [id*="Visor_Screen" i], [data-name*="Visor_Glass" i], [data-name*="Visor_Screen" i]'
        );
        if (visorEl && typeof visorEl.getBBox === "function") {
          const vb = visorEl.getBBox();
          if (vb && vb.width > 0 && vb.height > 0) {
            visorBBox = { x: vb.x, y: vb.y, width: vb.width, height: vb.height };
          }
        }
      } catch {
      }
    }
    if (skullBaseEl && skullBaseEl !== headNode && !bindings.some((ex) => ex.el === skullBaseEl)) {
      pushAutoBinding(skullBaseEl, skullBaseEl.id || "Head_Base_Group");
    }
    const existingLeftSide = headNode.querySelector(
      '[id*="Head_Side_Left" i], [data-name*="Head_Side_Left" i], [inkscape\\:label*="Head_Side_Left" i]'
    );
    const existingRightSide = headNode.querySelector(
      '[id*="Head_Side_Right" i], [data-name*="Head_Side_Right" i], [inkscape\\:label*="Head_Side_Right" i]'
    );
    if (existingLeftSide) pushAutoBinding(existingLeftSide, "Head_Side_Left_Group");
    if (existingRightSide) pushAutoBinding(existingRightSide, "Head_Side_Right_Group");
    if ((!existingLeftSide || !existingRightSide) && skullBaseEl && skullBaseEl !== headNode) {
      const doc2 = svg.ownerDocument || (typeof document !== "undefined" ? document : null);
      const headShape = skullBaseEl.querySelector("#Head, #head, path, rect, polygon") || (skullBaseEl.tagName?.toLowerCase() !== "g" ? skullBaseEl : null);
      if (doc2 && typeof doc2.createElementNS === "function" && headShape) {
        const makeSidePanel = (sideId, sideSign) => {
          const g = doc2.createElementNS("http://www.w3.org/2000/svg", "g");
          g.setAttribute("id", sideId);
          g.setAttribute("style", "display: none;");
          const clone = headShape.cloneNode(true);
          clone.removeAttribute("id");
          clone.setAttribute("fill", "#1e293b");
          clone.setAttribute("stroke", "#0f172a");
          clone.setAttribute("filter", "none");
          g.appendChild(clone);
          const firstEar = headNode.querySelector('[id*="Ear_" i], [id*="ear_" i]');
          headNode.insertBefore(g, firstEar || skullBaseEl);
          const hb = skullBaseEl.getBBox();
          bindings.push({
            el: g,
            id: sideId,
            label: sideId,
            cx: hb && hb.width > 0 ? hb.x + hb.width / 2 : headCenterCx,
            cy: hb && hb.height > 0 ? hb.y + hb.height / 2 : headCenterCy,
            bbox: hb && hb.width > 0 ? { x: hb.x, y: hb.y, width: hb.width, height: hb.height } : void 0,
            baseTransform: "",
            directives: [],
            _sideOffset: sideSign,
            _partRole: "mech_head_side",
            _mechSideMode: "prism",
            _scaleCx: headCenterCx,
            _scaleCy: headCenterCy,
            _headCenterCx: headCenterCx,
            _headCenterCy: headCenterCy,
            _headRx: headHalfWidth,
            _headRy: headHalfHeight
          });
        };
        try {
          if (!existingLeftSide) makeSidePanel("Head_Side_Left_Group", -1);
          if (!existingRightSide) makeSidePanel("Head_Side_Right_Group", 1);
        } catch {
        }
      }
    }
  }
  const initialCount = bindings.length;
  for (let idx = 0; idx < initialCount; idx++) {
    const b = bindings[idx];
    if (b.isAccessoryBinding) {
      b._partRole = "other";
      continue;
    }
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
      } catch {
      }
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
    b._headCenterCx = headCenterCx;
    b._headCenterCy = headCenterCy;
    b._followYaw = void 0;
    b._followPitch = void 0;
    for (const d of b.directives) {
      const dt = (d.type || d.Type || d.name || "").toLowerCase().trim();
      if (dt === "follow") {
        const dp = d.params || d.Params || {};
        const fy = parseFloat(dp.yaw || "0");
        const fp = parseFloat(dp.pitch || "0");
        if (!isNaN(fy)) b._followYaw = (b._followYaw || 0) + fy;
        if (!isNaN(fp)) b._followPitch = (b._followPitch || 0) + fp;
      }
    }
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
    const inHead = Boolean(headNode && headNode !== svg && headNode.contains(b.el));
    if (!inHead) {
      const extTok = tokenizeMeta(`${(b.id || "").toLowerCase()} ${(b.label || "").toLowerCase()}`);
      b._bodyRx = bodyHalfWidth;
      if (b._isBodyRoot) {
        b._partRole = "body_root";
        b._scaleCx = bodyCenterCx;
        b._sideOffset = 0;
        continue;
      }
      if (bodyNode && bodyNode !== svg && bodyNode.contains(b.el)) {
        const bodyIntermediateAncestors = bindings.filter(
          (pb) => pb !== b && !pb._isBodyRoot && Boolean(bodyNode.contains(pb.el)) && Boolean(pb.el && typeof pb.el.contains === "function" && pb.el.contains(b.el))
        );
        if (bodyIntermediateAncestors.length > 0) {
          b._partRole = "other";
          continue;
        }
      }
      const isBehindTorso = Boolean(
        bodyNode && bodyNode !== svg && torsoEl && torsoEl !== bodyNode && torsoEl !== b.el && bodyNode.contains(b.el) && typeof b.el.compareDocumentPosition === "function" && (b.el.compareDocumentPosition(torsoEl) & 4) !== 0
      );
      const hasSwayExt = b.directives.some((d) => {
        const t = (d.type || d.Type || d.name || "").toLowerCase().trim();
        return t === "sway";
      });
      if (/\b(back\s+hair|hair\s+back)\b/.test(extTok)) {
        b._partRole = "outer_back_hair";
        b._isBackOfHead = true;
        b._scaleCx = headCenterCx;
        b._scaleCy = b.bbox && b.bbox.height > 0 ? b.bbox.y : b.cy;
      } else if (/\bneck\b/.test(extTok) && !/\b(collar|necklace|tie|scarf)\b/.test(extTok)) {
        if (!isMech && !/\b(ring|pistons?|accessory)\b/.test(extTok)) {
          b._partRole = "neck";
          b._headSocketY = headTopY + headHeight * 0.85;
          b._scaleCy = b.bbox && b.bbox.height > 0 ? b.bbox.y + b.bbox.height : b.cy;
        } else {
          b._partRole = "other";
        }
      } else if (/\btail\b/.test(extTok)) {
        b._partRole = "body_tail";
        b._sideOffset = Math.max(-1, Math.min(1, (localCx - bodyCenterCx) / bodyHalfWidth));
      } else if (/\b(arms?|hands?|paws?|sleeves?|claws?)\b/.test(extTok)) {
        b._partRole = "body_arm";
        b._sideOffset = Math.max(-1, Math.min(1, (localCx - bodyCenterCx) / bodyHalfWidth));
        if (hasSwayExt) {
          b._scaleCx = b.cx;
          b._scaleCy = b.cy;
        } else if (b.bbox && b.bbox.width > 0) {
          b._scaleCx = b._sideOffset < 0 ? b.bbox.x + b.bbox.width : b.bbox.x;
          b._scaleCy = b.bbox.y;
        }
      } else if (/\b(hood\s+back|back\s+hood|cape|cloak|wing|wings|backpack)\b/.test(extTok) || isBehindTorso && !/\b(collar|chest|pebble|prop|badge|tie|scarf|necklace|bell|core)\b/.test(extTok)) {
        b._partRole = "body_back";
        b._sideOffset = Math.max(-1, Math.min(1, (localCx - bodyCenterCx) / bodyHalfWidth));
      } else if (/\b(collar|chest|pebble|prop|badge|tie|scarf|necklace|bell|core)\b/.test(extTok)) {
        b._partRole = "body_front";
        b._sideOffset = Math.max(-1, Math.min(1, (localCx - bodyCenterCx) / bodyHalfWidth));
      } else if (bodyNode && bodyNode !== svg && bodyNode.contains(b.el)) {
        b._partRole = "body_detail";
        b._sideOffset = Math.max(-1, Math.min(1, (localCx - bodyCenterCx) / bodyHalfWidth));
      } else {
        b._partRole = "other";
      }
      continue;
    }
    const intermediateAncestors = bindings.filter(
      (pb) => pb !== b && !pb._isHeadRoot && Boolean(headNode && headNode.contains(pb.el)) && Boolean(pb.el && pb.el.contains(b.el))
    );
    if (intermediateAncestors.length > 0) {
      const distParent = intermediateAncestors.find(
        (pb) => pb.directives.some((d) => {
          const t = (d.type || d.Type || d.name || "").toLowerCase().trim();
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
      const t = (d.type || d.Type || d.name || "").toLowerCase().trim();
      return t === "dist" || t === "distance" || t === "parallax";
    });
    const hasSway = b.directives.some((d) => {
      const t = (d.type || d.Type || d.name || "").toLowerCase().trim();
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
    if (isMech && skullBaseEl && b.el === skullBaseEl) {
      b._partRole = "mech_head_base";
      b._scaleCx = headCenterCx;
      b._scaleCy = headCenterCy;
      b._sideOffset = 0;
    } else if (isMech && /\bhead\s+side\s+(left|right)\b/.test(tokCombined)) {
      const sideSign = /\bleft\b/.test(tokCombined) ? -1 : 1;
      b._partRole = "mech_head_side";
      b._sideOffset = sideSign;
      if (b.el.getAttribute?.("data-hinge") === "vertical") {
        b._mechSideMode = "hinged";
        b._hingeX = headCenterCx + sideSign * headHalfWidth;
        b._scaleCx = b._hingeX;
        b._scaleCy = headCenterCy;
      } else {
        b._mechSideMode = "prism";
        b._scaleCx = headCenterCx;
        b._scaleCy = headCenterCy;
      }
    } else if (isBackHair) {
      b._partRole = "back_hair";
      b._isBackOfHead = true;
    } else if (isFloatingAmbient) {
      b._partRole = "other";
    } else if (hasDist && !isHairLike || isNoseOrSnout) {
      b._partRole = "face_dist";
      b._scaleCy = b.cy;
      const nostrils = b.el.querySelectorAll('[id*="Nostril" i], [id*="nostril" i]');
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
              _vertOffset: Math.max(-1, Math.min(1, (subInfo.headSpaceCy - headCenterCy) / headHalfHeight))
            });
          }
        } catch {
        }
      });
    } else if (isFrontHair || isHairLike && !isSideHair && !isCrownHornOrTuft && Math.abs(b._sideOffset || 0) < 0.38) {
      const isWideHairDome = Boolean(b.bbox && b.bbox.width > headHalfWidth * 1.65 && Math.abs(b._sideOffset || 0) < 0.25);
      const isBangName = /\b(forelock|bangs?)\b/.test(tokCombined);
      if (/\bcrown\b/.test(tokCombined) || !isBangName && isWideHairDome) {
        b._partRole = "hair_crown";
        b._scaleCx = headCenterCx;
      } else {
        b._partRole = "hair_front";
      }
    } else if (isSideHair) {
      b._partRole = "side_hair";
    } else if (isAnatomicalEar) {
      b._partRole = isMech ? "mech_ear" : "ear";
    } else if (hasSway || isCrownHornOrTuft) {
      b._partRole = "ear_or_horn";
    } else if (isMouth) {
      b._partRole = "face_mouth";
    } else {
      b._partRole = "face_feature";
    }
    if (isMech && visorBBox && (b._partRole === "face_feature" || b._partRole === "face_mouth" || b._partRole === "face_dist")) {
      const margin = 8;
      if (headSpaceCx >= visorBBox.x - margin && headSpaceCx <= visorBBox.x + visorBBox.width + margin && headSpaceCy >= visorBBox.y - margin && headSpaceCy <= visorBBox.y + visorBBox.height + margin) {
        b._inVisor = true;
      }
    }
  }
  const doc = svg.ownerDocument || (typeof document !== "undefined" ? document : null);
  if (doc && typeof doc.createElementNS === "function" && typeof svg.querySelector === "function") {
    const svgNs = "http://www.w3.org/2000/svg";
    const ensureDefs = () => {
      let defs = svg.querySelector("defs");
      if (!defs && typeof svg.insertBefore === "function") {
        defs = doc.createElementNS(svgNs, "defs");
        svg.insertBefore(defs, svg.firstChild);
      }
      return defs;
    };
    const collectClipTransform = (shape, stopAt) => {
      const parts = [];
      let cur = shape;
      while (cur) {
        const t = (cur.getAttribute?.("transform") || "").trim();
        if (t) parts.unshift(t);
        if (cur === stopAt) break;
        cur = cur.parentElement || cur.parentNode;
      }
      return parts.join(" ");
    };
    const buildClipPath = (clipId, sourceEl, shapeId) => {
      const defs = ensureDefs();
      if (!defs) return false;
      defs.querySelector?.(`#${clipId}`)?.remove();
      const isGroup = sourceEl.tagName?.toLowerCase() === "g";
      const shapes = isGroup ? typeof sourceEl.querySelectorAll === "function" ? Array.from(
        sourceEl.querySelectorAll("path, rect, circle, ellipse, polygon, polyline")
      ) : [] : [sourceEl];
      if (shapes.length === 0) return false;
      const clipEl = doc.createElementNS(svgNs, "clipPath");
      clipEl.setAttribute("id", clipId);
      clipEl.setAttribute("clipPathUnits", "userSpaceOnUse");
      shapes.forEach((shape, idx) => {
        const clone = shape.cloneNode(true);
        clone.removeAttribute("id");
        clone.removeAttribute("filter");
        clone.removeAttribute("style");
        clone.removeAttribute("opacity");
        clone.removeAttribute("class");
        const composedTransform = collectClipTransform(shape, sourceEl);
        if (composedTransform) {
          clone.setAttribute("transform", composedTransform);
        } else {
          clone.removeAttribute("transform");
        }
        if (shapeId) {
          clone.setAttribute("class", "svgtuber-visor-clip-shape");
          if (idx === 0) {
            clone.setAttribute("id", shapeId);
          }
          if (clone.dataset) {
            clone.dataset.baseTransform = composedTransform;
          }
        }
        clipEl.appendChild(clone);
      });
      defs.appendChild(clipEl);
      return true;
    };
    const wrapWithClip = (el, clipId, className) => {
      const parent = el.parentNode;
      if (!parent || parent.classList?.contains(className)) return;
      const wrap = doc.createElementNS(svgNs, "g");
      wrap.setAttribute("class", className);
      wrap.setAttribute("clip-path", `url(#${clipId})`);
      parent.insertBefore(wrap, el);
      wrap.appendChild(el);
    };
    try {
      if (torsoEl && bodyNode && torsoEl !== bodyNode) {
        const detailTargets = bindings.filter(
          (cand) => cand._partRole === "body_detail" && cand.directives.length === 0 && cand.el !== torsoEl && Boolean(bodyNode.contains(cand.el))
        );
        if (detailTargets.length > 0 && buildClipPath("svgtuber_body_clip", torsoEl)) {
          detailTargets.forEach((cand) => wrapWithClip(cand.el, "svgtuber_body_clip", "svgtuber-25d-clip-wrap"));
        }
      }
      if (!isMech && skullBaseEl) {
        const headClipSource = skullBaseEl.querySelector("#Head, #head, #ellipse7, path, ellipse") || (skullBaseEl.tagName?.toLowerCase() !== "g" ? skullBaseEl : null);
        const cheekTargets = bindings.filter((cand) => {
          if (cand._partRole !== "face_feature") return false;
          const meta = tokenizeMeta(`${cand.id || ""} ${cand.label || ""}`.toLowerCase());
          return /\b(cheek\s+warmth|blush)\b/.test(meta);
        });
        if (headClipSource && cheekTargets.length > 0 && buildClipPath("svgtuber_head_clip", headClipSource)) {
          cheekTargets.forEach((cand) => wrapWithClip(cand.el, "svgtuber_head_clip", "svgtuber-head-clip-wrap"));
        }
      }
      if (isMech && visorEl) {
        const visorTargets = bindings.filter((cand) => cand._inVisor);
        if (visorTargets.length > 0 && buildClipPath("svgtuber_visor_clip", visorEl, "svgtuber_visor_clip_shape")) {
          visorTargets.forEach((cand) => wrapWithClip(cand.el, "svgtuber_visor_clip", "svgtuber-visor-clip-wrap"));
        }
      }
    } catch {
    }
  }
  return {
    isMechanical: mechInfo.isMechanical,
    forceSpherical: mechInfo.forceSpherical,
    headRx: headHalfWidth,
    headRy: headHalfHeight,
    headCenterCx,
    headCenterCy,
    bodyCenterCx,
    bodyRx: bodyHalfWidth
  };
}
function compute25DPerspective(opts) {
  const yaw = opts.headYaw || 0;
  const pitch = opts.headPitch || 0;
  const amt = opts.amount !== void 0 ? opts.amount : 0;
  const yawRad = yaw * Math.PI / 180;
  const pitchRad = pitch * Math.PI / 180;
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
  const role = opts.partRole || (opts.isHeadRoot ? "head_root" : opts.distFactor ? "face_dist" : "other");
  if (amt > 0) {
    const effYaw = softArcDeg(yaw, 38);
    const effPitch = softArcDeg(pitch, 30);
    const dirYaw = opts.directiveYaw !== void 0 ? opts.directiveYaw : effYaw;
    const dirPitch = opts.directivePitch !== void 0 ? opts.directivePitch : effPitch;
    const dPhi = softArcDeg(effYaw * 0.78 * amt, 38) * Math.PI / 180;
    const dTheta = softArcDeg(effPitch * 0.68 * amt, 30) * Math.PI / 180;
    const sinDPhi = Math.sin(dPhi);
    const cosDPhi = Math.cos(dPhi);
    const sinDTheta = Math.sin(dTheta);
    const cosDTheta = Math.cos(dTheta);
    const blendAmt = Math.min(1, amt);
    const bodyYaw = opts.bodyYaw !== void 0 ? opts.bodyYaw : yaw * 0.25;
    const effBodyYaw = softArcDeg(bodyYaw, 34);
    const bDPhi = softArcDeg(effBodyYaw * 0.74 * amt, 34) * Math.PI / 180;
    const sinBDPhi = Math.sin(bDPhi);
    const cosBDPhi = Math.cos(bDPhi);
    const bodyRx = opts.bodyRx && opts.bodyRx > 20 ? opts.bodyRx : 210;
    if (role === "body_root") {
      sx *= Math.max(0.86, 1 - (1 - cosBDPhi) * 0.16);
      sy *= Math.max(0.92, 1 - (1 - cosDTheta) * 0.06);
    } else if (role === "body_front") {
      const targetTx = bodyRx * 0.13 * sinBDPhi;
      const alreadyFollowTx = opts.followYaw && opts.followYaw > 0 ? dirYaw * (opts.followYaw / 15) : 0;
      const remTx = targetTx - alreadyFollowTx * blendAmt;
      const minAddTx = bodyRx * 0.02 * sinBDPhi;
      if (opts.followYaw && opts.followYaw > 0) {
        extraTx += targetTx >= 0 ? Math.max(Math.min(minAddTx, targetTx), remTx) : Math.min(Math.max(minAddTx, targetTx), remTx);
      } else {
        extraTx += targetTx;
      }
      sx *= Math.max(0.82, cosBDPhi);
      skewY += -sinBDPhi * sinDTheta * 1.4;
    } else if (role === "body_back") {
      extraTx += -sinBDPhi * bodyRx * 0.14;
      sx *= Math.max(0.86, 1 - (1 - cosBDPhi) * 0.28);
    } else if (role === "body_detail") {
      if (Math.abs(side) < 0.25) {
        extraTx += bodyRx * 0.1 * sinBDPhi;
        sx *= Math.max(0.82, cosBDPhi);
      } else {
        const phi0 = Math.asin(Math.max(-0.8, Math.min(0.8, side * 0.72)));
        const phi1 = Math.max(-1.18, Math.min(1.18, phi0 + bDPhi));
        extraTx += bodyRx * 0.22 * (Math.sin(phi1) - Math.sin(phi0));
        const rawSx = Math.cos(phi1) / Math.max(0.38, Math.cos(phi0));
        sx *= Math.max(0.66, Math.min(1.08, rawSx));
      }
      skewY += -sinBDPhi * sinDTheta * 1.2;
    } else if (role === "body_arm") {
      if (side * sinBDPhi >= 0) {
        sx *= Math.max(0.76, 1 - Math.abs(side * sinBDPhi) * 0.42);
      } else {
        sx *= Math.min(1.06, 1 + Math.abs(side * sinBDPhi) * 0.16);
      }
      extraTx += sinBDPhi * bodyRx * 0.04;
      skewY += -side * sinBDPhi * 1.6;
    } else if (role === "body_tail") {
      extraTx += -sinBDPhi * bodyRx * 0.18;
      sx *= Math.max(0.84, 1 - (1 - cosBDPhi) * 0.35);
    } else if (opts.isMechanical) {
      const frontScaleX = Math.max(0.74, cosDPhi);
      const frontScaleY = Math.max(0.86, cosDTheta);
      const frontShiftX = headRx * 0.16 * sinDPhi;
      const frontShiftY = headRy * 0.08 * sinDTheta;
      if (role === "head_root") {
      } else if (role === "mech_head_base") {
        sx *= frontScaleX;
        sy *= frontScaleY;
        extraTx += frontShiftX;
        extraTy += frontShiftY;
      } else if (role === "mech_head_side") {
        const isExposed = side * sinDPhi < -4e-3;
        if (isExposed) {
          if (opts.mechSideMode === "hinged") {
            const hingeDx = frontShiftX - side * headRx * (1 - frontScaleX);
            extraTx += hingeDx;
            extraTy += frontShiftY;
            sx *= Math.min(1, Math.abs(sinDPhi) * 1.45);
            sy *= frontScaleY;
            skewY += -side * sinDTheta * 3.5;
          } else {
            sx *= frontScaleX;
            sy *= frontScaleY;
            extraTx += frontShiftX - headRx * 0.28 * sinDPhi;
            extraTy += frontShiftY - headRy * 0.05 * sinDTheta;
          }
        }
      } else if (role === "mech_ear") {
        const seamDx = frontShiftX - side * headRx * (1 - frontScaleX);
        if (side * sinDPhi >= 0) {
          extraTx += seamDx - side * Math.abs(sinDPhi) * headRx * 0.18;
          sx *= Math.max(0.5, 1 - Math.abs(sinDPhi) * 1.35);
        } else {
          extraTx += seamDx + side * Math.abs(sinDPhi) * headRx * 0.1;
          sx *= Math.min(1.12, 1 + Math.abs(sinDPhi) * 0.25);
        }
        extraTy += frontShiftY - sinDTheta * headRy * 0.16;
        skewY += -side * sinDTheta * 3;
      } else if (role === "ear_or_horn") {
        extraTx += frontShiftX;
        extraTy += frontShiftY;
        sx *= Math.max(0.72, Math.min(1.12, 1 - side * sinDPhi * 0.22));
      } else if (role === "hair_front" || role === "hair_crown") {
        extraTx += frontShiftX;
        extraTy += frontShiftY;
        sx *= frontScaleX;
        sy *= frontScaleY;
      } else if (role === "face_feature" || role === "face_mouth") {
        const depthMul = opts.inVisor ? 0.85 : 1;
        extraTx += frontShiftX * depthMul;
        extraTy += frontShiftY * depthMul;
        sx *= frontScaleX;
        sy *= frontScaleY;
      } else if (role === "face_dist") {
        const df = opts.distFactor !== void 0 ? Math.max(0, opts.distFactor) : 0;
        const alreadyDistTx = dirYaw * df * 2.2;
        const alreadyDistTy = dirPitch * df * 1.6;
        const targetTx = opts.inVisor ? frontShiftX * 0.88 : frontShiftX * 1.08;
        const targetTy = opts.inVisor ? frontShiftY * 0.88 : frontShiftY * 1.04;
        extraTx += targetTx - alreadyDistTx * blendAmt;
        extraTy += targetTy - alreadyDistTy * blendAmt;
        sx *= frontScaleX;
        sy *= frontScaleY;
      }
    } else if (role === "head_root") {
      sx *= Math.max(0.86, 1 - (1 - cosDPhi) * 0.12);
      sy *= Math.max(0.9, 1 - (1 - cosDTheta) * 0.08);
    } else if (role === "outer_back_hair" || role === "neck") {
    } else if (role === "ear") {
      const x0 = side * 0.92;
      const y0 = vert * 0.3;
      const z0 = -0.22;
      const pr = project3DEllipsoid(x0, y0, z0, dPhi, dTheta);
      const targetTx = headRx * 0.92 * (pr.x1 - x0);
      const targetTy = headRy * 0.85 * (pr.y1 - y0);
      const alreadyFollowTx = opts.followYaw ? dirYaw * (opts.followYaw / 15) : 0;
      const alreadyFollowTy = opts.followPitch ? dirPitch * (opts.followPitch / 15) : 0;
      extraTx += targetTx - alreadyFollowTx * blendAmt;
      extraTy += targetTy - alreadyFollowTy * blendAmt;
      if (side * sinDPhi >= 0) {
        sx *= Math.max(0.52, 1 - Math.abs(side * sinDPhi) * 1.25);
      } else {
        sx *= Math.min(1.16, 1 + Math.abs(side * sinDPhi) * 0.38);
      }
      skewY += -side * sinDTheta * 4.2;
    } else if (role === "ear_or_horn") {
      const asymK = side * sinDPhi >= 0 ? 0.38 : 0.14;
      const autoScale = 1 - side * sinDPhi * asymK - (1 - cosDPhi) * 0.05;
      sx *= Math.max(0.6, Math.min(1.16, autoScale));
      skewY += -side * sinDTheta * 4.2;
    } else if (role === "back_hair") {
      const alreadyBackTx = dirYaw * Math.min(0, opts.distFactor || 0) * 2.2;
      const alreadyBackTy = dirPitch * Math.min(0, opts.distFactor || 0) * 1.6;
      extraTx += -sinDPhi * headRx * 0.18 - alreadyBackTx * blendAmt;
      extraTy += -sinDTheta * headRy * 0.14 - alreadyBackTy * blendAmt;
      sx *= Math.max(0.88, 1 - (1 - cosDPhi) * 0.45);
    } else if (role === "hair_crown") {
      const df = Math.max(0, opts.distFactor || 0);
      const alreadyDistTx = dirYaw * df * 2.2;
      const alreadyDistTy = dirPitch * df * 1.6;
      const pr = project3DEllipsoid(0, -0.35, 0.16, dPhi, dTheta);
      const targetTx = headRx * 0.25 * pr.x1;
      const targetTy = headRy * 0.18 * (pr.y1 - -0.35);
      extraTx += targetTx - alreadyDistTx * blendAmt;
      extraTy += targetTy - alreadyDistTy * blendAmt;
      sx *= Math.max(0.88, 1 - (1 - cosDPhi) * 0.22);
      sy *= Math.max(0.9, 1 - (1 - cosDTheta) * 0.2);
    } else if (role === "hair_front") {
      const df = Math.max(0, opts.distFactor || 0);
      const alreadyDistTx = dirYaw * df * 2.2;
      const alreadyDistTy = dirPitch * df * 1.6;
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
      skewY += -sinDPhi * sinDTheta * 2.4;
    } else if (role === "side_hair") {
      const df = Math.max(0, opts.distFactor || 0);
      const alreadyDistTx = dirYaw * df * 2.2;
      const alreadyDistTy = dirPitch * df * 1.6;
      const targetTx = headRx * (side * sinDPhi >= 0 ? 0.16 : 0.36) * sinDPhi;
      extraTx += targetTx - alreadyDistTx * blendAmt;
      const targetTy = headRy * 0.24 * sinDTheta;
      extraTy += targetTy - alreadyDistTy * blendAmt;
      if (side * sinDPhi >= 0) {
        sx *= Math.max(0.66, 1 - Math.abs(side * sinDPhi) * 1.05);
      } else {
        sx *= Math.min(1.1, 1 + Math.abs(side * sinDPhi) * 0.28);
      }
      skewY += -sinDPhi * sinDTheta * 2.2;
    } else if (role === "face_feature" || role === "face_mouth") {
      if (opts.bilateralWide) {
        const pr = project3DEllipsoid(0, vert * 0.65, 1, dPhi, dTheta);
        extraTx += headRx * 0.54 * pr.x1;
        extraTy += headRy * 0.44 * (pr.y1 - vert * 0.65);
        sx *= Math.max(0.74, cosDPhi);
        sy *= Math.max(0.82, cosDTheta);
        skewY += -sinDPhi * sinDTheta * 2.4;
      } else {
        const x0 = side * 0.78;
        const y0 = vert * 0.72;
        const baseZ = Math.sqrt(Math.max(0.16, 1 - x0 * x0 * (role === "face_mouth" ? 0.8 : 0.85) - y0 * y0 * (role === "face_mouth" ? 0.6 : 0.65)));
        const z0 = role === "face_mouth" ? Math.max(0.45, baseZ * 1.06) : baseZ;
        const pr = project3DEllipsoid(x0, y0, z0, dPhi, dTheta);
        const rhoX = role === "face_mouth" ? 0.56 : 0.52;
        const rhoY = role === "face_mouth" ? 0.46 : 0.44;
        extraTx += headRx * rhoX * (pr.x1 - x0);
        extraTy += headRy * rhoY * (pr.y1 - y0);
        const rawSx = pr.zY / Math.max(0.35, z0);
        if (role === "face_mouth") {
          const mouthSx = rawSx - (1 - cosDPhi) * 0.65;
          sx *= Math.max(0.7, Math.min(1.06, mouthSx));
        } else {
          const dampedSx = rawSx < 1 ? 1 - (1 - rawSx) * 0.9 : 1 + (rawSx - 1) * 0.45;
          sx *= Math.max(0.64, Math.min(1.1, dampedSx));
        }
        const rawSy = pr.z1 / Math.max(0.35, pr.zY);
        const dampedSy = rawSy < 1 ? 1 - (1 - rawSy) * 0.65 : 1 + (rawSy - 1) * 0.35;
        sy *= Math.max(0.78, Math.min(1.06, dampedSy));
        skewY += -sinDPhi * sinDTheta * 3;
      }
    } else if (role === "face_dist") {
      const df = opts.distFactor !== void 0 ? Math.max(0, opts.distFactor) : 0;
      const alreadyDistTx = dirYaw * df * 2.2;
      const alreadyDistTy = dirPitch * df * 1.6;
      const x0 = side * 0.5;
      const y0 = vert * 0.5;
      const pr = project3DEllipsoid(x0, y0, 1.18, dPhi, dTheta);
      const targetTx = headRx * 0.56 * (pr.x1 - x0);
      const minAddTx = sinDPhi * (Math.max(0.08, df) * 8);
      const remTx = targetTx - alreadyDistTx * blendAmt;
      extraTx += targetTx >= 0 ? Math.max(minAddTx, remTx) : Math.min(minAddTx, remTx);
      const targetTy = headRy * 0.46 * (pr.y1 - y0);
      const minAddTy = sinDTheta * (Math.max(0.08, df) * 10);
      const remTy = targetTy - alreadyDistTy * blendAmt;
      extraTy += (targetTy >= 0 ? Math.max(minAddTy, remTy) : Math.min(minAddTy, remTy)) - (1 - cosDPhi) * 2.2;
      sx *= Math.max(0.78, Math.min(1.08, 1 - (1 - cosDPhi) * 1.35));
      sy *= Math.max(0.82, 1 - (1 - cosDTheta) * 1.1);
    } else if (role === "snout_sub") {
      extraTx += -side * (1 - cosDPhi) * headRx * 0.08;
      const asymK = side * sinDPhi >= 0 ? 0.42 : 0.16;
      const autoScale = 1 - side * sinDPhi * asymK - (1 - cosDPhi) * 0.05;
      sx *= Math.max(0.6, Math.min(1.14, autoScale));
    } else {
      const asymK = side * sinDPhi >= 0 ? 0.28 : 0.14;
      const autoScale = 1 - side * sinDPhi * asymK - (1 - cosDPhi) * 0.08;
      sx *= Math.max(0.64, Math.min(1.16, autoScale));
      skewY += -sinDPhi * sinDTheta * 2.4;
    }
  }
  if (opts.foreshorten !== void 0 && !isNaN(opts.foreshorten) && opts.foreshorten !== 0) {
    sx *= 1 - (1 - cosYaw) * opts.foreshorten;
    sy *= 1 - (1 - cosPitch) * (opts.foreshorten * 0.75);
  }
  if (opts.persp !== void 0 && !isNaN(opts.persp) && opts.persp !== 0) {
    const pScale = 1 - side * sinYaw * opts.persp;
    sx *= Math.max(0.55, Math.min(1.3, pScale));
  }
  if (opts.skewXDeg !== void 0 && !isNaN(opts.skewXDeg) && opts.skewXDeg !== 0) {
    skewX += sinYaw * 2.3 * opts.skewXDeg;
  }
  if (opts.skewYDeg !== void 0 && !isNaN(opts.skewYDeg) && opts.skewYDeg !== 0) {
    skewY += sinPitch * 2.9 * opts.skewYDeg;
  }
  return { sx, sy, skewX, skewY, extraTx, extraTy };
}
function formatPivotScaleSkewTransform(sx, sy, skewX, skewY, cx, cy) {
  const hasScale = Math.abs(sx - 1) > 1e-4 || Math.abs(sy - 1) > 1e-4;
  const hasSkewX = Math.abs(skewX) > 0.01;
  const hasSkewY = Math.abs(skewY) > 0.01;
  if (!hasScale && !hasSkewX && !hasSkewY) return "";
  const inner = [`translate(${cx.toFixed(2)}, ${cy.toFixed(2)})`];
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
function computeSphericalEyePaths(metrics, closure, squint = 0) {
  const c = Math.max(0, Math.min(1, isNaN(closure) ? 0 : closure));
  const q = Math.max(0, Math.min(1, isNaN(squint) ? 0 : squint));
  const { side, bx, by, bw, bh } = metrics;
  const hasFilledLash = Boolean(metrics.hasFilledLash);
  const wingOuter = metrics.wingOuter !== void 0 ? metrics.wingOuter : bw * 0.045;
  const wingInner = metrics.wingInner !== void 0 ? metrics.wingInner : bw * 0.015;
  const lashThick = metrics.lashThickness !== void 0 ? metrics.lashThickness : Math.max(3.5, bh * 0.155);
  const dir = side === "left" ? 1 : -1;
  const xOuterBase = side === "left" ? bx : bx + bw;
  const xInnerBase = side === "left" ? bx + bw : bx;
  const corneaBulge = Math.sin(Math.PI * c) * (bw * 0.018);
  const xOuter = xOuterBase - dir * corneaBulge;
  const xInner = xInnerBase + dir * (corneaBulge * 0.5);
  const W = Math.abs(xInner - xOuter);
  const yEqBase = by + bh * 0.548;
  const yOuter = yEqBase + bh * 0.042 * c - bh * 0.02 * q;
  const yInner = by + bh * 0.535 + bh * 0.015 * c - bh * 0.015 * q;
  const yEq = 0.5 * (yOuter + yInner);
  const yBotOpen = by + bh;
  const yClosedApex = yEq + (yBotOpen - yEqBase) * 0.68;
  const squintLift = q * (yBotOpen - yEqBase) * 0.42;
  const closeLift = Math.pow(c, 2) * Math.max(0, yBotOpen - squintLift - yClosedApex);
  const yLowerApex = yBotOpen - squintLift - closeLift;
  const phi0 = 48 * Math.PI / 180;
  const phi1 = -48 * Math.PI / 180;
  const phi = phi0 + (phi1 - phi0) * c;
  const u = (Math.sin(phi0) - Math.sin(phi)) / (Math.sin(phi0) - Math.sin(phi1));
  const yLashBotOpen = hasFilledLash ? by + bh * 0.115 : by + bh * 0.02;
  const yUpperBotApex = Math.min(yLowerApex, yLashBotOpen + (yLowerApex - yLashBotOpen) * u);
  const dyLow = 4 / 3 * (yLowerApex - yEq);
  const dyUpBot = 4 / 3 * (yUpperBotApex - yEq);
  const curThick = lashThick * (1 - 0.28 * c);
  const yApertureTopApex = Math.min(
    yLowerApex,
    hasFilledLash ? yUpperBotApex - curThick * 0.42 : yUpperBotApex
  );
  const dyApTop = 4 / 3 * (yApertureTopApex - yEq);
  const hOuter = 0.13 + 0.12 * c;
  const hInner = 0.87 - 0.13 * c;
  const xC1 = xOuter + dir * hOuter * W;
  const xC2 = xOuter + dir * hInner * W;
  const f = (n) => n.toFixed(2);
  const apertureD = `M${f(xOuter)} ${f(yOuter)} C${f(xC1)} ${f(yOuter + dyApTop * 0.96)} ${f(xC2)} ${f(yInner + dyApTop * 1.02)} ${f(xInner)} ${f(yInner)} C${f(xC2)} ${f(yInner + dyLow * 1.02)} ${f(xC1)} ${f(yOuter + dyLow * 0.96)} ${f(xOuter)} ${f(yOuter)} Z`;
  const xLashOuter = xOuter - dir * wingOuter;
  const yLashOuter = yOuter + 0.5 - 1.2 * c;
  const xLashInner = xInner + dir * wingInner;
  const yLashInner = yInner - 0.4;
  const xLashBotOuter = xOuter - dir * (wingOuter * 0.35);
  const yLashBotOuter = yOuter + 0.9;
  const yUpperTopApex = yUpperBotApex - curThick;
  const dyUpTop = 4 / 3 * (yUpperTopApex - yEq);
  const lashSpan = Math.abs(xLashInner - xLashOuter);
  const xLC1 = xLashOuter + dir * (hOuter + 0.02) * lashSpan;
  const xLC2 = xLashOuter + dir * (hInner - 0.02) * lashSpan;
  const lashCrescentD = `M${f(xLashOuter)} ${f(yLashOuter)} C${f(xLC1)} ${f(yLashOuter + dyUpTop * 0.96)} ${f(xLC2)} ${f(yLashInner + dyUpTop * 1.02)} ${f(xLashInner)} ${f(yLashInner)} C${f(xC2)} ${f(yInner + dyUpBot * 1.02)} ${f(xC1)} ${f(yOuter + dyUpBot * 0.96)} ${f(xLashBotOuter)} ${f(yLashBotOuter)} Z`;
  const lidStrokeD = `M${f(xLashOuter)} ${f(yLashOuter)} C${f(xC1)} ${f(yOuter + dyUpBot * 0.98)} ${f(xC2)} ${f(yInner + dyUpBot * 1.02)} ${f(xLashInner)} ${f(yLashInner)}`;
  const shadowBand = bh * 0.14 * (1 - 0.45 * c);
  const yShadowBotApex = Math.min(yLowerApex, yUpperBotApex + shadowBand);
  const dyShadowBot = 4 / 3 * (yShadowBotApex - yEq);
  const shadowD = `M${f(xOuter)} ${f(yOuter)} C${f(xC1)} ${f(yOuter + dyApTop * 0.96)} ${f(xC2)} ${f(yInner + dyApTop * 1.02)} ${f(xInner)} ${f(yInner)} C${f(xC2)} ${f(yInner + dyShadowBot * 1.02)} ${f(xC1)} ${f(yOuter + dyShadowBot * 0.96)} ${f(xOuter)} ${f(yOuter)} Z`;
  const xCreaseOuter = xOuter + dir * 0.09 * W;
  const xCreaseInner = xInner - dir * 0.06 * W;
  const yCreaseEnds = by - bh * 0.13 + bh * 0.54 * c;
  const yCreaseApex = yUpperTopApex - bh * (0.21 - 0.12 * c);
  const dyCrease = 4 / 3 * (yCreaseApex - yCreaseEnds);
  const creaseD = `M${f(xCreaseOuter)} ${f(yCreaseEnds)} C${f(xOuter + dir * 0.3 * W)} ${f(yCreaseEnds + dyCrease)} ${f(xOuter + dir * 0.68 * W)} ${f(yCreaseEnds + dyCrease)} ${f(xCreaseInner)} ${f(yCreaseEnds + 0.6)}`;
  const xBotOuter = xOuter + dir * 0.18 * W;
  const xBotInner = xInner - dir * 0.15 * W;
  const yBotEnds = yLowerApex - bh * 0.04 * (1 - c);
  const dyBotStroke = 4 / 3 * (yLowerApex + 0.8 - yBotEnds);
  const bottomLidD = `M${f(xBotOuter)} ${f(yBotEnds)} C${f(xOuter + dir * 0.38 * W)} ${f(yBotEnds + dyBotStroke)} ${f(xOuter + dir * 0.64 * W)} ${f(yBotEnds + dyBotStroke)} ${f(xBotInner)} ${f(yBotEnds - 1.2)}`;
  return {
    apertureD,
    lashCrescentD,
    lidStrokeD,
    shadowD,
    creaseD,
    bottomLidD,
    yEq,
    yUpperBotApex,
    yLowerApex
  };
}

// web/src/overlay/physics.ts
function stepDampedSpring(current, velocity, target, omega, zeta, dtSec) {
  const dt = Math.min(0.1, Math.max(5e-4, dtSec));
  const w = Math.max(0.5, omega);
  const z = Math.max(0.05, Math.min(2, zeta));
  const err = current - target;
  if (Math.abs(err) < 1e-5 && Math.abs(velocity) < 1e-4) {
    return { position: target, velocity: 0 };
  }
  if (z >= 0.999) {
    const expTerm2 = Math.exp(-w * dt);
    const c = velocity + w * err;
    const nextPos2 = target + (err + c * dt) * expTerm2;
    const nextVel2 = (velocity - c * w * dt) * expTerm2;
    if (Math.abs(nextPos2 - target) < 1e-5 && Math.abs(nextVel2) < 1e-4) {
      return { position: target, velocity: 0 };
    }
    return { position: nextPos2, velocity: nextVel2 };
  }
  const wd = w * Math.sqrt(1 - z * z);
  const expTerm = Math.exp(-z * w * dt);
  const cosTerm = Math.cos(wd * dt);
  const sinTerm = Math.sin(wd * dt);
  const c1 = err;
  const c2 = (velocity + z * w * err) / wd;
  const nextPos = target + expTerm * (c1 * cosTerm + c2 * sinTerm);
  const nextVel = expTerm * ((c2 * wd - z * w * c1) * cosTerm - (c1 * wd + z * w * c2) * sinTerm);
  if (Math.abs(nextPos - target) < 1e-5 && Math.abs(nextVel) < 1e-4) {
    return { position: target, velocity: 0 };
  }
  return { position: nextPos, velocity: nextVel };
}
function mapLegacySpringParams(stiffness = 0.18, damping = 0.82, mass = 0.5) {
  const safeK = Math.max(0.02, Math.min(1, isNaN(stiffness) ? 0.18 : stiffness));
  const safeMass = Math.max(0.15, Math.min(2.5, isNaN(mass) ? 0.5 : mass));
  const safeDamp = isNaN(damping) ? 0.82 : damping;
  const massScale = Math.sqrt(0.5 / safeMass);
  const omega = Math.max(5.5, Math.min(24, (6 + Math.sqrt(safeK) * 17.5) * massScale));
  const zeta = Math.max(0.65, Math.min(0.96, safeDamp * 0.97));
  return { omega, zeta };
}
function stepBounceEnvelope(currentEnv, active, dtSec, attackRate = 28, releaseRate = 11) {
  const safeDt = Math.min(0.1, Math.max(1e-3, dtSec));
  const target = active ? 1 : 0;
  const rate = active ? attackRate : releaseRate;
  const alpha = 1 - Math.exp(-rate * safeDt);
  const next = currentEnv + (target - currentEnv) * alpha;
  if (!active && next < 4e-3) return 0;
  if (active && next > 0.998) return 1;
  return next;
}
var POSE_NUMERIC_KEYS = [
  "headYaw",
  "headPitch",
  "headRoll",
  "headX",
  "headY",
  "headZ",
  "facingYaw"
];
var SMOOTH_EXPR_NUMERIC_KEYS = [
  "eyeX",
  "eyeY",
  "smile",
  "browUp",
  "browL",
  "browR",
  "cheekPuff",
  "mouthPucker",
  "frown",
  "jawX",
  "noseSneer",
  "eyeSquintL",
  "eyeSquintR",
  "eyeSquint"
];
var LIP_SYNC_NUMERIC_KEYS = [
  "blinkL",
  "blinkR",
  "mouthOpen",
  "tongueOut",
  "audioVolume",
  "audioPitch",
  "visemeA",
  "visemeI",
  "visemeU",
  "visemeE",
  "visemeO"
];
function createSmoothedPoseState() {
  return {
    initialized: false,
    values: {},
    velocities: {},
    deltaYaw: 0,
    deltaPitch: 0,
    deltaRoll: 0,
    deltaVol: 0
  };
}
function stepSmoothedPose(state, target, dtSec, smoothingMult = 1) {
  const safeDt = Math.min(0.1, Math.max(1e-3, dtSec));
  const mult = smoothingMult > 0 ? smoothingMult : 1;
  if (!state.initialized) {
    for (const k of POSE_NUMERIC_KEYS) {
      const v = target[k];
      if (typeof v === "number" && !isNaN(v)) {
        state.values[k] = v;
        state.velocities[k] = 0;
      }
    }
    for (const k of SMOOTH_EXPR_NUMERIC_KEYS) {
      const v = target[k];
      if (typeof v === "number" && !isNaN(v)) {
        state.values[k] = v;
        state.velocities[k] = 0;
      }
    }
    for (const k of LIP_SYNC_NUMERIC_KEYS) {
      const v = target[k];
      if (typeof v === "number" && !isNaN(v)) {
        state.values[k] = v;
        state.velocities[k] = 0;
      }
    }
    state.initialized = true;
    state.deltaYaw = 0;
    state.deltaPitch = 0;
    state.deltaRoll = 0;
    state.deltaVol = 0;
    return { ...target };
  }
  const poseOmega = 18 / mult;
  const exprOmega = 28 / Math.sqrt(mult);
  const lipOmega = 48 / Math.pow(mult, 0.25);
  const prevYaw = state.values.headYaw ?? (target.headYaw || 0);
  const prevPitch = state.values.headPitch ?? (target.headPitch || 0);
  const prevRoll = state.values.headRoll ?? (target.headRoll || 0);
  const prevVol = state.values.audioVolume ?? (target.audioVolume || 0);
  const out = { ...target };
  for (const k of POSE_NUMERIC_KEYS) {
    const tv = target[k];
    if (typeof tv === "number" && !isNaN(tv)) {
      const cur = state.values[k] !== void 0 ? state.values[k] : tv;
      const vel = state.velocities[k] || 0;
      const stepped = stepDampedSpring(cur, vel, tv, poseOmega, 1, safeDt);
      state.values[k] = stepped.position;
      state.velocities[k] = stepped.velocity;
      out[k] = stepped.position;
    }
  }
  for (const k of SMOOTH_EXPR_NUMERIC_KEYS) {
    const tv = target[k];
    if (typeof tv === "number" && !isNaN(tv)) {
      const cur = state.values[k] !== void 0 ? state.values[k] : tv;
      const vel = state.velocities[k] || 0;
      const stepped = stepDampedSpring(cur, vel, tv, exprOmega, 1, safeDt);
      state.values[k] = stepped.position;
      state.velocities[k] = stepped.velocity;
      out[k] = stepped.position;
    }
  }
  for (const k of LIP_SYNC_NUMERIC_KEYS) {
    const tv = target[k];
    if (typeof tv === "number" && !isNaN(tv)) {
      const cur = state.values[k] !== void 0 ? state.values[k] : tv;
      const vel = state.velocities[k] || 0;
      const stepped = stepDampedSpring(cur, vel, tv, lipOmega, 1, safeDt);
      state.values[k] = stepped.position;
      state.velocities[k] = stepped.velocity;
      out[k] = stepped.position;
    }
  }
  state.deltaYaw = (state.values.headYaw ?? 0) - prevYaw;
  state.deltaPitch = (state.values.headPitch ?? 0) - prevPitch;
  state.deltaRoll = (state.values.headRoll ?? 0) - prevRoll;
  state.deltaVol = Math.max(0, (state.values.audioVolume ?? 0) - prevVol);
  return out;
}

// web/src/overlay/accessories.ts
function clampUnit(v) {
  if (!isFinite(v) || isNaN(v)) return 0;
  return Math.max(-1, Math.min(1, v));
}
function classifyAccessory25D(opts) {
  const tok = `${opts.file || ""} ${opts.name || ""} ${opts.id || ""}`.replace(/[_.-]+/g, " ").toLowerCase();
  if (opts.isBodyTarget) {
    const sideOffset2 = clampUnit((opts.finalX - opts.bodyCenterCx) / Math.max(40, opts.bodyRx));
    const partRole = opts.order === "back" || /\b(cape|cloak|wing|wings|backpack|tail)\b/.test(tok) ? "body_back" : "body_front";
    return { partRole, sideOffset: sideOffset2, vertOffset: 0, bilateralWide: false };
  }
  const sideOffset = clampUnit((opts.finalX - opts.headCenterCx) / Math.max(20, opts.headRx));
  const vertOffset = clampUnit((opts.finalY - opts.headCenterCy) / Math.max(25, opts.headRy));
  if (opts.order === "back") {
    return { partRole: "back_hair", sideOffset, vertOffset, bilateralWide: false };
  }
  if (/\b(sunglasses|glasses|shades|goggles|visor|mask|mustache|moustache|beard|monocle)\b/.test(tok)) {
    const bilateralWide = Math.abs(sideOffset) < 0.25 && !/\bmonocle\b/.test(tok);
    return { partRole: "face_feature", sideOffset, vertOffset, bilateralWide };
  }
  if (/\b(ears?|horns?|antenna?e?|hat|cap|beanie|crown|tiara|halo|bow|headphones?)\b/.test(tok) && vertOffset < -0.15) {
    return { partRole: "hair_crown", sideOffset, vertOffset, bilateralWide: false };
  }
  return { partRole: "face_feature", sideOffset, vertOffset, bilateralWide: false };
}
function buildAccessoryTransform(acc, anchor) {
  const finalX = anchor.x + (acc.x || 0);
  const finalY = anchor.y + (acc.y || 0);
  const rot = acc.rotation || 0;
  const sx = acc.scaleX !== void 0 ? acc.scaleX : 1;
  const sy = acc.scaleY !== void 0 ? acc.scaleY : 1;
  return `translate(${finalX}, ${finalY}) rotate(${rot}) scale(${sx}, ${sy})`;
}
function buildAccessoryTransform25D(acc, anchor, p25) {
  if (!p25) {
    return buildAccessoryTransform(acc, anchor);
  }
  const finalX = anchor.x + (acc.x || 0) + (p25.extraTx || 0);
  const finalY = anchor.y + (acc.y || 0) + (p25.extraTy || 0);
  const rot = acc.rotation || 0;
  const accSx = acc.scaleX !== void 0 ? acc.scaleX : 1;
  const accSy = acc.scaleY !== void 0 ? acc.scaleY : 1;
  const parts = [`translate(${finalX.toFixed(2)}, ${finalY.toFixed(2)})`];
  if (Math.abs(p25.skewX || 0) > 0.01) {
    parts.push(`skewX(${p25.skewX.toFixed(2)})`);
  }
  if (Math.abs(p25.skewY || 0) > 0.01) {
    parts.push(`skewY(${p25.skewY.toFixed(2)})`);
  }
  if (Math.abs((p25.sx ?? 1) - 1) > 1e-4 || Math.abs((p25.sy ?? 1) - 1) > 1e-4) {
    parts.push(`scale(${p25.sx.toFixed(4)}, ${p25.sy.toFixed(4)})`);
  }
  parts.push(`rotate(${rot}) scale(${accSx}, ${accSy})`);
  return parts.join(" ");
}
function isAccessoryVisible(acc, activeExpressions = {}) {
  if (!acc.enabled) return false;
  const trigger = (acc.expression || "").trim().toLowerCase();
  if (!trigger) return true;
  const exprName = trigger.startsWith("is") && trigger.length > 2 ? trigger.substring(2) : trigger;
  return Boolean(activeExpressions[exprName] || activeExpressions[trigger]);
}

// web/src/overlay/index.ts
(() => {
  const container = document.getElementById("avatar-container");
  const statusIndicator = document.getElementById("status-indicator");
  if (!container) return;
  let socket = null;
  let reconnectTimer = null;
  let activeRigBindings = [];
  let boundMouthNeutral = null;
  let boundMouthNeutralBaseTransform = "";
  let boundMouthSmile = null;
  let boundMouthOpen = null;
  let boundMouthOpenBaseTransform = "";
  let boundOpenCx = 256;
  let boundOpenCy = 310;
  let boundMouthA = null;
  let boundMouthI = null;
  let boundMouthU = null;
  let boundMouthE = null;
  let boundMouthO = null;
  let boundMouthFrown = null;
  let boundMouthFrownIsAuto = false;
  let boundFrownCx = 256;
  let boundFrownCy = 310;
  let boundMouthTongue = null;
  let boundTongueCx = 256;
  let boundTongueTopY = 315;
  let boundEyesOpen = null;
  let boundEyesClosed = null;
  let boundEyeOpenL = null;
  let boundEyeClosedL = null;
  let boundEyeOpenR = null;
  let boundEyeClosedR = null;
  let sphericalEyeL = null;
  let sphericalEyeR = null;
  let activeAvatarIsMechanical = false;
  let activeAvatarForceSpherical = false;
  let activeGeoProfile = null;
  let activeExpressions = {};
  let activeAccessories = [];
  const accessorySVGCache = /* @__PURE__ */ new Map();
  const urlParams = new URLSearchParams(window.location.search);
  const isFreezeMode = urlParams.has("freeze") || urlParams.has("rest");
  let latestParams = {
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
    blinkSyncDelayMs: 50
  };
  let animLoopStarted = false;
  let perspSkewOverride = {};
  let perspPreviewUntil = 0;
  let perspPreviewStart = 0;
  function applySettingsOverride(settings, preview25D = false) {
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
    const hasPositivePerspAmt = perspSkewOverride.amount === void 0 || perspSkewOverride.amount > 0;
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
  } catch {
  }
  if (typeof BroadcastChannel !== "undefined") {
    try {
      const settingsChannel = new BroadcastChannel("svgtuber_settings");
      settingsChannel.onmessage = (ev) => {
        const data = ev.data;
        if (data && data.type === "settings_update" && data.settings) {
          applySettingsOverride(data.settings, Boolean(data.preview25D));
        }
      };
    } catch {
    }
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
      } catch {
      }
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
    } catch {
    }
  }
  function setStatus(text, visible = false) {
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
  function bindRig(rigDef) {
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
    const svg = container.querySelector("svg");
    if (!svg) {
      activeRigBindings = accessoryBindings;
      return;
    }
    svg.querySelector("#svgtuber_mouth_frown_auto")?.remove();
    rigDef.elements.forEach((elem) => {
      let el = elem.id ? svg.querySelector(`#${CSS.escape(elem.id)}`) : null;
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
      if (lowerId === "mouth_neutral" || lowerId === "mouth_resting_group" || lowerLabel.includes("mouth neutral") || lowerLabel.includes("mouth_resting")) {
        boundMouthNeutral = el;
        boundMouthNeutralBaseTransform = el.getAttribute("transform") || "";
      }
      if (lowerId === "mouth_smile" || lowerId === "mouth_smile_group" || lowerLabel.includes("mouth smile") || lowerLabel.includes("mouth_smile")) {
        boundMouthSmile = el;
      }
      if (lowerId === "mouth_open" || lowerId === "mouth_open_group" || lowerLabel.includes("mouth open") || lowerLabel.includes("mouth_open")) {
        boundMouthOpen = el;
      }
      if (lowerId === "mouth_frown" || lowerId === "mouth_frown_group" || lowerLabel.includes("mouth frown") || lowerLabel.includes("mouth_frown")) {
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
      if (lowerId === "eye_open_left" || lowerId === "eye_open_left_group" || lowerLabel.includes("left eye open") || lowerLabel.includes("eye_open_left")) {
        boundEyeOpenL = el;
      }
      if (lowerId === "eye_closed_left" || lowerId === "eye_closed_left_group" || lowerLabel.includes("left eye closed") || lowerLabel.includes("eye_closed_left")) {
        boundEyeClosedL = el;
      }
      if (lowerId === "eye_open_right" || lowerId === "eye_open_right_group" || lowerLabel.includes("right eye open") || lowerLabel.includes("eye_open_right")) {
        boundEyeOpenR = el;
      }
      if (lowerId === "eye_closed_right" || lowerId === "eye_closed_right_group" || lowerLabel.includes("right eye closed") || lowerLabel.includes("eye_closed_right")) {
        boundEyeClosedR = el;
      }
      if (el.dataset.svgtuberBaseTransform === void 0) {
        el.dataset.svgtuberBaseTransform = elem.transform || el.getAttribute("transform") || "";
      }
      const baseTransform = elem.transform || el.dataset.svgtuberBaseTransform || "";
      if (baseTransform) {
        el.setAttribute("transform", baseTransform);
      } else {
        el.removeAttribute("transform");
      }
      let cx = 0, cy = 0;
      let measuredBBox;
      const prevDisplay = el.style.display;
      const isHidden = getComputedStyle(el).display === "none" || prevDisplay === "none";
      if (isHidden) {
        el.style.display = "inline";
      }
      try {
        const bbox = el.getBBox();
        measuredBBox = { x: bbox.x, y: bbox.y, width: bbox.width, height: bbox.height };
        const directives = elem.directives || [];
        let explicitPivot;
        for (const d of directives) {
          const params = d.params || d.Params || {};
          if (params.pivot) {
            explicitPivot = params.pivot;
            break;
          }
        }
        const p = resolvePivot(explicitPivot, bbox, (id) => {
          const targetEl = svg.querySelector(id);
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
        directives: elem.directives || []
      });
    });
    activeRigBindings.push(...accessoryBindings);
    const smileEl = boundMouthSmile;
    if (!boundMouthFrown && smileEl && smileEl.parentElement) {
      try {
        const prevDisp = smileEl.style.display;
        smileEl.style.display = "inline";
        const sb = smileEl.getBBox();
        smileEl.style.display = prevDisp;
        boundFrownCx = sb.x + sb.width / 2;
        boundFrownCy = sb.y + sb.height / 2;
        const frownClone = smileEl.cloneNode(true);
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
          directives: []
        });
      } catch (e) {
        console.warn("[SVGTuber] Could not auto-synthesize frown layer:", e);
      }
    }
    const openEl = boundMouthOpen;
    if (openEl) {
      boundMouthOpenBaseTransform = openEl.getAttribute("transform") || "";
      try {
        const prevOpenDisp = openEl.style.display;
        openEl.style.display = "inline";
        const ob = openEl.getBBox();
        openEl.style.display = prevOpenDisp;
        boundOpenCx = ob.x + ob.width / 2;
        boundOpenCy = ob.y + ob.height / 2;
      } catch {
      }
    }
    const tongueScope = openEl || svg;
    boundMouthTongue = tongueScope.querySelector(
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
      } catch {
      }
    }
    const domAccs = svg.querySelectorAll(".svgtuber-accessory");
    domAccs.forEach((accGroup) => scanAndBindAccessoryDirectives(accGroup));
    sphericalEyeL = bindSphericalEyeRig(svg, "left", boundEyeOpenL, boundEyeClosedL);
    sphericalEyeR = bindSphericalEyeRig(svg, "right", boundEyeOpenR, boundEyeClosedR);
    const geoProfile = classifyRigBindings25D(
      svg,
      activeRigBindings,
      computeTargetAnchorCenter(svg, svg)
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
  function rememberAndRestoreOrigPathD(el) {
    if (!el) return;
    if (el.dataset.svgtuberOrigD === void 0) {
      el.dataset.svgtuberOrigD = el.getAttribute("d") || "";
    } else if (el.dataset.svgtuberOrigD) {
      el.setAttribute("d", el.dataset.svgtuberOrigD);
    }
  }
  function isDarkScreenFill(el) {
    let raw = (el.getAttribute("fill") || "").trim().toLowerCase();
    if (!raw || raw.startsWith("url(")) {
      try {
        raw = (getComputedStyle(el).fill || "").trim().toLowerCase();
      } catch {
        return false;
      }
    }
    let r = 255, g = 255, b = 255;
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
  function isMechanicalOrRobotEye(svg, openGroup, scleraEl, hasOrganicLid) {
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
    if (svg.querySelector(
      '[id*="Visor" i], [id*="Faceplate" i], [id*="Chassis" i], [id*="Neck_Pistons" i], [id*="Chest_Core" i], [data-name*="Visor" i]'
    )) {
      return true;
    }
    return isDarkScreenFill(scleraEl);
  }
  function applySphericalEyeDom(eye, closure, squint) {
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
  function bindSphericalEyeRig(svg, side, openGroup, closedGroup) {
    if (!openGroup) return null;
    openGroup.querySelectorAll(".svgtuber-auto-upper-lash, .svgtuber-spherical-sclera").forEach((n) => n.remove());
    openGroup.querySelectorAll("[data-svgtuber-hidden-circle]").forEach((ch) => {
      ch.style.display = "";
      delete ch.dataset.svgtuberHiddenCircle;
    });
    const pupilGroup = openGroup.querySelector(
      '[id*="Pupil" i], [id*="Iris" i], [inkscape\\:label*="Pupil" i], [data-name*="Pupil" i]'
    );
    if (!pupilGroup) return null;
    let scleraEl = null;
    let lashEl = null;
    let lidStrokeEl = null;
    let shadowEl = null;
    let creaseEl = null;
    let bottomLidEl = null;
    const candidates = Array.from(openGroup.children).filter(
      (ch) => ch !== pupilGroup && !ch.contains(pupilGroup)
    );
    const innerWrap = openGroup.querySelector(".svgtuber-pupil-clip-wrap");
    if (innerWrap) {
      Array.from(innerWrap.children).forEach((ch) => {
        if (ch !== pupilGroup && !candidates.includes(ch)) {
          candidates.push(ch);
        }
      });
    }
    for (const child of candidates) {
      const tag = child.tagName.toLowerCase();
      const idMeta = `${child.id || ""} ${child.getAttribute("inkscape:label") || ""} ${child.getAttribute("data-name") || ""}`;
      if (tag === "path") {
        const pathChild = child;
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
    const origScleraPath = scleraEl.tagName.toLowerCase() === "path" ? scleraEl : null;
    rememberAndRestoreOrigPathD(origScleraPath);
    rememberAndRestoreOrigPathD(lashEl);
    rememberAndRestoreOrigPathD(lidStrokeEl);
    rememberAndRestoreOrigPathD(shadowEl);
    rememberAndRestoreOrigPathD(creaseEl);
    rememberAndRestoreOrigPathD(bottomLidEl);
    if (isMechanicalOrRobotEye(svg, openGroup, scleraEl, Boolean(lashEl || lidStrokeEl))) {
      return null;
    }
    const prevDisp = openGroup.style.display;
    const wasHidden = getComputedStyle(openGroup).display === "none" || prevDisp === "none";
    if (wasHidden) openGroup.style.display = "inline";
    let bx = 0, by = 0, bw = 0, bh = 0;
    let wingOuter;
    let wingInner;
    let lashThickness;
    try {
      const sb = scleraEl.getBBox();
      bx = sb.x;
      by = sb.y;
      bw = sb.width;
      bh = sb.height;
      if (lashEl) {
        const lb = lashEl.getBBox();
        if (lb.width > 0) {
          wingOuter = side === "left" ? Math.max(0, bx - lb.x) : Math.max(0, lb.x + lb.width - (bx + bw));
          wingInner = side === "left" ? Math.max(0, lb.x + lb.width - (bx + bw)) : Math.max(0, bx - lb.x);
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
    let scleraPathEl = origScleraPath;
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
    let clipWrap = openGroup.querySelector(".svgtuber-pupil-clip-wrap");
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
    if (lidStrokeEl && lidStrokeEl.parentNode === openGroup) {
      openGroup.appendChild(lidStrokeEl);
    }
    let autoLidStrokeEl = null;
    if (!lashEl && !lidStrokeEl) {
      let baseStroke = scleraEl.getAttribute("stroke") || "";
      let baseStrokeW = parseFloat(scleraEl.getAttribute("stroke-width") || "");
      if (!baseStroke || isNaN(baseStrokeW)) {
        try {
          const cs = getComputedStyle(scleraEl);
          if (!baseStroke && cs.stroke && cs.stroke !== "none") baseStroke = cs.stroke;
          if (isNaN(baseStrokeW) && cs.strokeWidth) baseStrokeW = parseFloat(cs.strokeWidth);
        } catch {
        }
      }
      autoLidStrokeEl = document.createElementNS(svgNs, "path");
      autoLidStrokeEl.setAttribute("class", "svgtuber-auto-upper-lash");
      autoLidStrokeEl.setAttribute("fill", "none");
      autoLidStrokeEl.setAttribute("stroke", baseStroke || "#1e1b4b");
      autoLidStrokeEl.setAttribute(
        "stroke-width",
        Math.max(2.6, (isNaN(baseStrokeW) ? 3 : baseStrokeW) * 1.18).toFixed(2)
      );
      autoLidStrokeEl.setAttribute("stroke-linecap", "round");
      autoLidStrokeEl.style.display = "inline";
      openGroup.appendChild(autoLidStrokeEl);
    }
    const metrics = {
      side,
      bx,
      by,
      bw,
      bh,
      hasFilledLash: Boolean(lashEl),
      wingOuter,
      wingInner,
      lashThickness
    };
    const boundEye = {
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
      lastAppliedSquint: -1
    };
    applySphericalEyeDom(boundEye, 0, 0);
    return boundEye;
  }
  function stepAndApplySphericalEye(eye, rawBlink, thresh, squintVal, smileVal, eyeYVal, autoBlink, dt) {
    let targetClosure = 0;
    let targetSquint = 0;
    if (!isFreezeMode) {
      if (autoBlink) {
        targetClosure = Math.max(0, Math.min(1, rawBlink));
      } else {
        const safeThresh = Math.max(0.22, thresh || 0.45);
        const fullCloseRef = Math.min(0.82, Math.max(0.32, safeThresh * 1.12));
        const normBlink = rawBlink <= 0.03 ? 0 : Math.min(1, (rawBlink - 0.03) / Math.max(0.18, fullCloseRef - 0.03));
        const gazeFollow = eyeYVal > 0 ? eyeYVal * 0.14 : eyeYVal * 0.06;
        const exprNarrow = squintVal * 0.22 + Math.max(0, smileVal - 0.2) * 0.1;
        targetClosure = Math.max(0, Math.min(1, normBlink + gazeFollow + exprNarrow));
        targetSquint = Math.max(
          0,
          Math.min(1, squintVal * 0.8 + Math.max(0, smileVal - 0.15) * 0.45)
        );
      }
    }
    const cStep = stepDampedSpring(eye.curClosure, eye.velClosure, targetClosure, 52, 1, dt);
    const qStep = stepDampedSpring(eye.curSquint, eye.velSquint, targetSquint, 30, 1, dt);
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
    if (Math.abs(eye.curClosure - eye.lastAppliedClosure) >= 4e-4 || Math.abs(eye.curSquint - eye.lastAppliedSquint) >= 4e-4) {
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
      container.innerHTML = "";
      container.appendChild(svgElement);
      console.log("[SVGTuber] Avatar SVG loaded successfully.");
      await loadRig();
      await syncAccessories();
    } catch (err) {
      console.error("[SVGTuber] Failed to load avatar:", err);
      setStatus(`Avatar load error: ${err.message}`, true);
    }
  }
  function scanAndBindAccessoryDirectives(accNode) {
    if (!accNode) return;
    const accId = accNode.dataset.accessoryId;
    if (accId) {
      activeRigBindings = activeRigBindings.filter((b) => b.accId !== accId);
    }
    const allElements = [accNode, ...Array.from(accNode.querySelectorAll("*"))];
    allElements.forEach((el) => {
      let label = el.getAttribute("inkscape:label") || el.getAttributeNS("http://www.inkscape.org/namespaces/inkscape", "label") || el.getAttribute("data-name") || el.getAttribute("aria-label") || el.getAttribute("label") || "";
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
      if (el.dataset.originalTransform === void 0) {
        el.dataset.originalTransform = el.getAttribute("transform") || "";
      }
      const baseTransform = el.dataset.originalTransform;
      let cx = 0, cy = 0;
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
        let explicitPivot;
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
        if (curTransform !== null && curTransform !== void 0) {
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
        _mirrorSign: computeTransformMirrorSign(baseTransform)
      });
    });
  }
  function computeTargetAnchorCenter(targetNode, svg) {
    if (!targetNode || targetNode === svg) {
      if (svg.viewBox && svg.viewBox.baseVal && svg.viewBox.baseVal.width > 0) {
        return {
          x: svg.viewBox.baseVal.x + svg.viewBox.baseVal.width / 2,
          y: svg.viewBox.baseVal.y + svg.viewBox.baseVal.height / 2
        };
      }
      const w = parseFloat(svg.getAttribute("width") || "512") || 512;
      const h = parseFloat(svg.getAttribute("height") || "512") || 512;
      return { x: w / 2, y: h / 2 };
    }
    const attachedAccs = targetNode.querySelectorAll(".svgtuber-accessory");
    const prevDisplays = [];
    attachedAccs.forEach((node) => {
      prevDisplays.push(node.style.display);
      node.style.display = "none";
    });
    const prevDisplay = targetNode.style.display;
    const isHidden = getComputedStyle(targetNode).display === "none" || prevDisplay === "none";
    if (isHidden) targetNode.style.display = "inline";
    let anchorX = 0, anchorY = 0;
    try {
      const tb = targetNode.getBBox();
      if (tb && (tb.width > 0 || tb.height > 0)) {
        anchorX = tb.x + tb.width / 2;
        anchorY = tb.y + tb.height / 2;
      }
    } catch (e) {
    }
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
  const inFlightAccessoryLoads = /* @__PURE__ */ new Set();
  let syncQueue = Promise.resolve();
  function syncAccessories(list) {
    syncQueue = syncQueue.then(() => _doSyncAccessories(list)).catch((err) => {
      console.warn("[SVGTuber] syncAccessories error:", err);
    });
    return syncQueue;
  }
  async function _doSyncAccessories(list) {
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
      } catch (e) {
      }
    }
    const svg = container.querySelector("svg");
    if (!svg) return;
    const currentAccIds = new Set(activeAccessories.filter((a) => a.enabled).map((a) => a.id));
    const seenAccIds = /* @__PURE__ */ new Set();
    const existingDomAccs = svg.querySelectorAll(".svgtuber-accessory");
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
      let accGroup = svg.querySelector(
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
        const alreadyInserted = svg.querySelector(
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
          let vbX = 0, vbY = 0, vbW = 100, vbH = 100;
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
          accGroup = document.createElementNS("http://www.w3.org/2000/svg", "g");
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
        if (accGroup.parentElement !== desiredTarget || targetChanged) {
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
          if (acc.order === "back" && accGroup !== desiredTarget.firstChild) {
            desiredTarget.insertBefore(accGroup, desiredTarget.firstChild);
          } else if (acc.order === "front" && accGroup !== desiredTarget.lastChild) {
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
  const DEFAULT_PARAM_FALLBACKS = {
    mouththreshold: 0.08,
    blinkthreshold: 0.45,
    smilethreshold: 0.35
  };
  const smoothedPoseState = createSmoothedPoseState();
  let renderedParams = latestParams;
  function getParam(name, fallback = 0) {
    if (!name) return fallback;
    const clean = name.trim();
    const lower = clean.toLowerCase();
    const def = DEFAULT_PARAM_FALLBACKS[lower] !== void 0 ? DEFAULT_PARAM_FALLBACKS[lower] : fallback;
    const src = renderedParams || latestParams;
    if (!src) return def;
    if (clean in src) {
      const val = src[clean];
      if (typeof val === "number" || typeof val === "boolean") return val;
    }
    for (const key of Object.keys(src)) {
      if (key.toLowerCase() === lower) {
        const val = src[key];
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
    if ((lower === "browinnerup" || lower === "browup") && (typeof src.browL === "number" || typeof src.browR === "number")) {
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
  function applyRigTransforms(now) {
    if (activeAccessories && activeAccessories.length > 0) {
      const svg = container.querySelector("svg");
      if (svg) {
        for (const acc of activeAccessories) {
          if (!acc.enabled || !acc.expression) continue;
          const accNode = svg.querySelector(
            `.svgtuber-accessory[data-accessory-id="${CSS.escape(acc.id)}"]`
          );
          if (accNode) {
            accNode.style.display = isAccessoryVisible(acc, activeExpressions) ? "" : "none";
          }
        }
      }
    }
    if (!latestParams || activeRigBindings.length === 0 && activeAccessories.length === 0) return;
    const dt = lastTransformTime ? Math.min(0.05, Math.max(1e-3, (now - lastTransformTime) / 1e3)) : 1 / 60;
    lastTransformTime = now;
    if (perspSkewOverride.facingYaw !== void 0) {
      latestParams.facingYaw = perspSkewOverride.facingYaw;
    }
    const poseSmoothMult = typeof latestParams.poseSmoothing === "number" && !isNaN(latestParams.poseSmoothing) && latestParams.poseSmoothing > 0 ? latestParams.poseSmoothing : 1;
    const p = isFreezeMode ? latestParams : stepSmoothedPose(smoothedPoseState, latestParams, dt, poseSmoothMult);
    renderedParams = p;
    const isPerspEnabled = perspSkewOverride.enabled !== void 0 ? perspSkewOverride.enabled : p.perspectiveSkewEnabled !== void 0 ? Boolean(p.perspectiveSkewEnabled) : true;
    let globalPerspAmount = 0;
    if (!isFreezeMode && isPerspEnabled) {
      const rawAmt = perspSkewOverride.amount !== void 0 ? perspSkewOverride.amount : p.perspectiveSkewAmount !== void 0 ? parseFloat(String(p.perspectiveSkewAmount)) : 1;
      globalPerspAmount = isNaN(rawAmt) ? 1 : Math.max(0, rawAmt);
    }
    const rawFacingYaw = p.facingYaw !== void 0 ? parseFloat(String(p.facingYaw)) : 0;
    const facingYaw = isPerspEnabled && !isNaN(rawFacingYaw) ? Math.max(-35, Math.min(35, rawFacingYaw)) : 0;
    const trackedHeadYaw = p.headYaw || 0;
    let perspHeadYaw = isPerspEnabled ? softArcDeg(facingYaw, 35) + softArcDeg(trackedHeadYaw, 34) : trackedHeadYaw;
    let headPitch = p.headPitch || 0;
    const headRoll = p.headRoll || 0;
    const audioVol = parseFloat(String(p.audioVolume || 0));
    let previewDeltaYaw = 0;
    if (!isFreezeMode && globalPerspAmount > 0 && now < perspPreviewUntil && Math.abs(trackedHeadYaw) < 5) {
      const elapsed = (now - perspPreviewStart) / 1e3;
      const remRatio = Math.min(1, (perspPreviewUntil - now) / 350);
      previewDeltaYaw = Math.sin(elapsed * Math.PI * 1.45) * 22 * remRatio;
      perspHeadYaw = facingYaw + previewDeltaYaw;
      headPitch = -Math.sin(elapsed * Math.PI * 1.15) * 10 * remRatio;
    }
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
    const dPhiVis = softArcDeg(softArcDeg(perspHeadYaw, 38) * 0.78 * globalPerspAmount, 38) * Math.PI / 180;
    const sinDPhiVis = Math.sin(dPhiVis);
    const visorClipShapes = container.querySelectorAll(
      "#svgtuber_visor_clip_shape, .svgtuber-visor-clip-shape"
    );
    let globalPhysicsMult = 1;
    if (isFreezeMode || p.physicsEnabled === false) {
      globalPhysicsMult = 0;
    } else if (p.physicsAmount !== void 0) {
      const val = parseFloat(String(p.physicsAmount));
      globalPhysicsMult = isNaN(val) ? 1 : Math.max(0, val);
    }
    const headRootBinding = activeRigBindings.find((cand) => cand._isHeadRoot) || null;
    const bodyRootBinding = activeRigBindings.find(
      (cand) => cand._isBodyRoot || !cand._isHeadRoot && !cand.isAccessoryBinding && /^(layer_body|body|body_group|torso)$/i.test((cand.id || "").trim())
    ) || null;
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < activeRigBindings.length; i++) {
        const b = activeRigBindings[i];
        const isRootPass = b === headRootBinding || b === bodyRootBinding;
        if (pass === 0 !== isRootPass) continue;
        const el = b.el;
        let tx = 0, ty = 0, rot = 0, sx = 1, sy = 1, skewX = 0, skewY = 0;
        let tipSwaySkewX = 0;
        let bDistFactor;
        let physicsDirective = null;
        let hasSwayOnElement = false;
        if (b._isBodyRoot && !isFreezeMode) {
          tx += arcYaw * 0.16;
          ty += arcPitch * 0.08;
          rot += headRoll * 0.14;
        }
        for (let j = 0; j < b.directives.length; j++) {
          const d = b.directives[j];
          const type = (d.type || d.Type || d.name || "").toLowerCase().trim();
          const params = d.params || d.Params || {};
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
              const fore = params.foreshorten || params.turnscale ? parseFloat(params.foreshorten || params.turnscale) : void 0;
              const persp = params.persp ? parseFloat(params.persp) : void 0;
              const kx = params.skewx ? parseFloat(params.skewx) : void 0;
              const ky = params.skewy ? parseFloat(params.skewy) : void 0;
              if (fore !== void 0 || persp !== void 0 || kx !== void 0 || ky !== void 0) {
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
                  skewYDeg: ky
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
              const factor = b._isBackOfHead && rawFactor > 0 ? -rawFactor : rawFactor;
              bDistFactor = factor;
              tx += arcYaw * factor * 2.2;
              ty += arcPitch * factor * 1.6;
              const fore = params.foreshorten || params.turnscale ? parseFloat(params.foreshorten || params.turnscale) : void 0;
              const persp = params.persp ? parseFloat(params.persp) : void 0;
              const kx = params.skewx ? parseFloat(params.skewx) : void 0;
              const ky = params.skewy ? parseFloat(params.skewy) : void 0;
              if (fore !== void 0 || persp !== void 0 || kx !== void 0 || ky !== void 0) {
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
                  skewYDeg: ky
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
              const fore = params.foreshorten || params.turnscale ? parseFloat(params.foreshorten || params.turnscale) : void 0;
              const persp = params.persp ? parseFloat(params.persp) : void 0;
              if (fore !== void 0 || persp !== void 0) {
                const p25 = compute25DPerspective({
                  headYaw: perspHeadYaw,
                  headPitch,
                  directiveYaw: arcYaw,
                  directivePitch: arcPitch,
                  sideOffset: b._sideOffset || 0,
                  isHeadRoot: Boolean(b._isHeadRoot),
                  amount: 0,
                  foreshorten: fore,
                  persp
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
              const depthScale = Math.max(minScale, Math.min(maxScale, 1 + zVal * amount));
              sx *= depthScale;
              sy *= depthScale;
              break;
            }
            case "idle":
            case "breathe": {
              if (!isFreezeMode) {
                const breathe = parseFloat(params.breathe || "0.02");
                const period = parseDuration(params.period, 3500);
                const phase = now % period / period * 2 * Math.PI;
                const idleFactor = 1 + Math.sin(phase) * breathe;
                sy *= idleFactor;
              }
              break;
            }
            case "rotate": {
              const pVal = getParam(params.param || params.target || params.source, 0);
              if (params.from !== void 0 || params.to !== void 0) {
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
              let pVal;
              if (params.when) {
                pVal = evaluateCondition(params.when, p, activeExpressions) ? 1 : 0;
              } else {
                const src = params.param || params.target || params.source;
                pVal = getParam(src, 0);
                if (src && src.toLowerCase() === "smile" && activeExpressions && (activeExpressions["blush"] || activeExpressions["isblush"])) {
                  pVal = 1;
                }
              }
              const from = parseFloat(params.from !== void 0 ? params.from : "0.0");
              const to = parseFloat(params.to !== void 0 ? params.to : "1.0");
              const targetOpacity = Math.max(0, Math.min(1, from + (to - from) * pVal));
              if (d._currentOpacity === void 0) {
                d._currentOpacity = from;
              }
              let rate = 0.1;
              if (params.speed) {
                rate = Math.max(0.01, Math.min(1, parseFloat(params.speed)));
              } else if (params.duration) {
                const durMs = parseDuration(params.duration, 300);
                rate = Math.max(0.01, Math.min(1, 1e3 / 60 / durMs * 3));
              }
              d._currentOpacity += (targetOpacity - d._currentOpacity) * rate;
              if (Math.abs(targetOpacity - d._currentOpacity) < 5e-3) {
                d._currentOpacity = targetOpacity;
              }
              el.style.opacity = d._currentOpacity.toFixed(3);
              if (d._currentOpacity > 5e-3) {
                el.style.display = "inline";
              } else if (from <= 5e-3 && targetOpacity <= 5e-3) {
                el.style.display = "none";
              }
              break;
            }
            case "bounce": {
              const bounceMult = parseFloat(p.bounceAmount !== void 0 ? String(p.bounceAmount) : "1.0");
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
              const activeBounce = isSpeaking && vol > 0.01 || isLaughing;
              d._bounceEnv = stepBounceEnvelope(d._bounceEnv || 0, activeBounce, dt);
              if (activeBounce) {
                d._bouncePeakVol = Math.min(1, Math.max(isLaughing ? 0.55 : 0.2, (vol - minVol) / Math.max(0.01, 1 - minVol)));
              }
              if (d._bounceEnv > 2e-3) {
                const normVol = (d._bouncePeakVol ?? 0.25) * d._bounceEnv;
                const baseSpeed = parseFloat(params.speed || "16");
                const speed = isLaughing ? baseSpeed * 1.35 : baseSpeed;
                const hop = Math.abs(Math.sin(now * speed * 1e-3));
                const laughBoost = isLaughing ? 1.25 : 1;
                const bounceOffset = -hop * height * normVol * bounceMult * laughBoost;
                ty += bounceOffset;
                if (isShouting && activeBounce) {
                  tx += Math.sin(now * 0.085) * 1.4 * bounceMult * d._bounceEnv;
                }
                if (squash > 0) {
                  sy *= 1 + hop * squash * normVol * bounceMult * laughBoost;
                  sx *= 1 - hop * squash * 0.5 * normVol * bounceMult;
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
              const gravity = parseFloat(params.gravity !== void 0 ? params.gravity : "0.6");
              const stiffness = parseFloat(params.stiffness || params.k || "0.18");
              const damping = parseFloat(params.damping || params.c || "0.84");
              const wind = parseFloat(params.wind || "0");
              const mass = parseFloat(params.mass || params.inertia || "0.5");
              let targetAngle = 0;
              const rollFactor = parseFloat(params.roll !== void 0 ? params.roll : String(gravity));
              const yawFactor = parseFloat(params.yaw !== void 0 ? params.yaw : "0.75");
              if (srcParam.toLowerCase() === "headroll" || srcParam.toLowerCase() === "auto" || srcParam.toLowerCase() === "head") {
                targetAngle = -(headRoll / 15) * range * rollFactor * 0.75;
                targetAngle += arcYaw / 28 * (range * 0.3) * yawFactor;
              } else if (srcParam.toLowerCase() === "headyaw") {
                targetAngle = softArcDeg(pVal, 35) / 20 * range * yawFactor;
              } else {
                targetAngle = pVal * range;
              }
              if (wind > 0) {
                const phase = b.cx * 0.05 + b.cy * 0.02;
                targetAngle += Math.sin(now * 22e-4 + phase) * wind * range;
              }
              const maxSwayDeg = Math.max(1.5, Math.abs(range) * 1.25);
              targetAngle = softArcDeg(targetAngle, maxSwayDeg);
              if (d._angle === void 0) {
                d._angle = targetAngle;
                d._velocity = 0;
              }
              if (d._velocity === void 0) {
                d._velocity = 0;
              }
              const { omega, zeta } = mapLegacySpringParams(stiffness, damping, mass);
              const rollSign = range < 0 ? -1 : 1;
              const rangeScale = Math.min(2, Math.abs(range) / 10);
              const impulseDegPerSec = (-deltaYaw * (params.yaw !== void 0 ? parseFloat(params.yaw) : 0.85) * 4.2 - deltaRoll * (params.roll !== void 0 ? parseFloat(params.roll) : 0.7 * rollSign) * 3.4) * rangeScale * Math.min(1.2, Math.max(0.25, mass * 1.6)) * Math.min(1.5, globalPhysicsMult);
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
              if (d._parentBinding === void 0) {
                let parentRef = (params.parent || "").trim();
                if (parentRef.startsWith("#")) parentRef = parentRef.substring(1);
                if (parentRef) {
                  d._parentBinding = activeRigBindings.find(
                    (pb) => pb !== b && (pb.id === parentRef || pb.el && pb.el.id === parentRef || pb.label && pb.label.toLowerCase().includes(parentRef.toLowerCase()))
                  ) || null;
                }
                if (!d._parentBinding) {
                  let pNode = b.el.parentElement;
                  while (pNode && pNode.tagName && pNode.tagName.toLowerCase() !== "svg") {
                    const pb = activeRigBindings.find((cand) => cand.el === pNode);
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
              const parentB = d._parentBinding;
              if (!parentB) break;
              const factor = parseFloat(params.factor || params.mult || "0.75");
              const lag = Math.max(1, parseInt(params.lag || params.delay || "3", 10));
              const stiffness = parseFloat(params.stiffness || params.k || "0.20");
              const damping = parseFloat(params.damping || params.c || "0.84");
              const whip = Math.min(0.6, Math.max(0, parseFloat(params.whip || "0.22"))) * Math.min(1.5, globalPhysicsMult);
              const history = parentB._rotHistory || [parentB._currentRot || 0];
              const histIdx = Math.max(0, history.length - 1 - lag);
              const delayedRot = history[histIdx] !== void 0 ? history[histIdx] : parentB._currentRot || 0;
              const currentParentRot = parentB._currentRot || 0;
              const prevParentRot = history[history.length - 2] !== void 0 ? history[history.length - 2] : currentParentRot;
              const parentDeltaRot = Math.max(-maxStepDeg, Math.min(maxStepDeg, currentParentRot - prevParentRot));
              const maxChainDeg = params.range || params.max ? Math.max(2, parseFloat(params.range || params.max || "20")) : 18;
              const targetAngle = softArcDeg(delayedRot * factor * Math.min(1.4, globalPhysicsMult), maxChainDeg);
              if (d._chainAngle === void 0) {
                d._chainAngle = targetAngle;
                d._chainVel = 0;
              }
              if (d._chainVel === void 0) {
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
                Math.max(0.8, zeta),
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
          const sideVisible = globalPerspAmount > 0 && (b._sideOffset || 0) * sinDPhiVis < -4e-3;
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
            amount: globalPerspAmount
          });
          tx += p25.extraTx;
          ty += p25.extraTy;
          sx *= p25.sx;
          sy *= p25.sy;
          skewX += p25.skewX;
          skewY += p25.skewY;
        }
        if (physicsDirective && globalPhysicsMult > 0) {
          const pParams = physicsDirective.params || physicsDirective.Params || {};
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
              vRot: 0
            };
          }
          const state = b._physicsState;
          const { omega, zeta } = mapLegacySpringParams(k, damp, rawMass);
          const safeZeta = Math.max(0.82, zeta);
          const swayCoexistScale = hasSwayOnElement ? 0.25 : 1;
          const maxLagPx = hasSwayOnElement ? 3.5 : 10;
          const maxLagDeg = 10;
          const inertiaVx = -deltaYaw * rawMass * 2.6 * effMult * swayCoexistScale;
          const inertiaVy = (-deltaPitch * rawMass * 2.2 - deltaVol * rawMass * 14) * effMult * swayCoexistScale;
          const inertiaVRot = -deltaRoll * rawMass * 2 * effMult;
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
          if (!hasSwayOnElement && axis === "all" || explicitRotAxis) {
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
        let scaleCx = b._scaleCx !== void 0 ? b._scaleCx : b.cx;
        let scaleCy = b._scaleCy !== void 0 ? b._scaleCy : b.cy;
        if (b._partRole === "outer_back_hair" && headRootBinding) {
          tx = headRootBinding._currentTx || 0;
          ty = headRootBinding._currentTy || 0;
          rot = headRootBinding._currentRot || 0;
          sx = headRootBinding._currentSx !== void 0 ? headRootBinding._currentSx : 1;
          sy = headRootBinding._currentSy !== void 0 ? headRootBinding._currentSy : 1;
          skewY = headRootBinding._currentSkewY || 0;
          rotCx = headRootBinding.cx;
          rotCy = headRootBinding.cy;
          scaleCx = headRootBinding._scaleCx !== void 0 ? headRootBinding._scaleCx : headRootBinding.cx;
          scaleCy = headRootBinding._scaleCy !== void 0 ? headRootBinding._scaleCy : headRootBinding.cy;
          if (globalPerspAmount > 0) {
            const dPhi = softArcDeg(softArcDeg(perspHeadYaw, 38) * 0.78 * globalPerspAmount, 38) * Math.PI / 180;
            const dTheta = softArcDeg(softArcDeg(headPitch, 30) * 0.68 * globalPerspAmount, 30) * Math.PI / 180;
            tx += -Math.sin(dPhi) * (b._headRx || 120) * 0.12;
            ty += -Math.sin(dTheta) * (b._headRy || 145) * 0.1;
            sx *= 1 - (1 - Math.cos(dPhi)) * 0.14;
          }
        } else if (b._partRole === "neck" && headRootBinding && (!activeAvatarIsMechanical || activeAvatarForceSpherical)) {
          tx = 0;
          ty = 0;
          rot = 0;
          const socketY = b._headSocketY || (b.bbox ? b.bbox.y + 24 : b.cy);
          const headRotRad = (headRootBinding._currentRot || 0) * Math.PI / 180;
          const headSocketDx = (headRootBinding._currentTx || 0) - (socketY - headRootBinding.cy) * Math.sin(headRotRad);
          let bodySocketDx = 0;
          if (bodyRootBinding && bodyRootBinding.el && bodyRootBinding.el.contains(b.el)) {
            const bodyRotRad = (bodyRootBinding._currentRot || 0) * Math.PI / 180;
            bodySocketDx = (bodyRootBinding._currentTx || 0) - (socketY - bodyRootBinding.cy) * Math.sin(bodyRotRad);
          }
          const remDx = headSocketDx * 0.92 - bodySocketDx;
          const bottomY = b.bbox && b.bbox.height > 0 ? b.bbox.y + b.bbox.height : b.cy;
          const neckSpan = Math.max(50, bottomY - socketY);
          skewX += Math.max(-18, Math.min(18, -(Math.atan2(remDx, neckSpan) * 180 / Math.PI)));
          scaleCy = bottomY;
          const headTy = headRootBinding._currentTy || 0;
          if (headTy < 0) {
            sy *= 1 + Math.min(0.16, -headTy / Math.max(80, b.bbox ? b.bbox.height : 120) * 0.7);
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
        const animParts = [];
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
        const syncVisorClip = (shapeTransform) => {
          if (visorClipShapes.length === 0 || b._partRole !== "mech_head_base") return;
          visorClipShapes.forEach((clipShape) => {
            const baseT = (clipShape.dataset?.baseTransform || "").trim();
            const combined = shapeTransform && baseT ? `${shapeTransform} ${baseT}` : shapeTransform || baseT;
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
      const svg = container.querySelector("svg");
      if (svg) {
        const isMechAvatar = activeAvatarIsMechanical && !activeAvatarForceSpherical;
        for (const acc of activeAccessories) {
          if (!acc.enabled) continue;
          const accNode = svg.querySelector(
            `.svgtuber-accessory[data-accessory-id="${CSS.escape(acc.id)}"]`
          );
          if (!accNode) continue;
          const anchor = {
            x: parseFloat(accNode.dataset.anchorX || "0") || 0,
            y: parseFloat(accNode.dataset.anchorY || "0") || 0
          };
          if (globalPerspAmount > 0 && !isFreezeMode && activeGeoProfile) {
            const targetName = accNode.dataset.currentTarget || acc.target || "";
            const isBodyTarget = /^(layer_body|body|body_group|torso)$/i.test(targetName.trim()) || Boolean(
              bodyRootBinding?.el && bodyRootBinding.el.contains(accNode) && !(headRootBinding?.el && headRootBinding.el.contains(accNode))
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
              bodyRx: activeGeoProfile.bodyRx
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
              amount: globalPerspAmount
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
        p.isFrowning !== void 0 ? p.isFrowning : frownVal >= frownThresh
      );
      const isSmile = Boolean(boundMouthSmile && boundMouthSmile.style.display !== "none");
      const isOpen = Boolean(boundMouthOpen && boundMouthOpen.style.display !== "none" || isTongue);
      const mResult = computeMouthExclusivity({
        hasNeutral: Boolean(boundMouthNeutral),
        hasSmile: Boolean(boundMouthSmile),
        hasOpen: Boolean(boundMouthOpen),
        isOpen,
        isSmile
      });
      const showFrown = Boolean(!mResult.showOpen && !mResult.showSmile && isFrown && boundMouthFrown);
      const showNeutral = Boolean(mResult.showNeutral && !showFrown);
      if (boundMouthNeutral) {
        boundMouthNeutral.style.display = showNeutral ? "inline" : "none";
        const neutralRigBound = activeRigBindings.some((rb) => rb.el === boundMouthNeutral);
        const curNeutralTransform = neutralRigBound ? boundMouthNeutral.getAttribute("transform") || boundMouthNeutralBaseTransform : boundMouthNeutralBaseTransform;
        if (showNeutral && (puckerVal > 0.06 || Math.abs(jawXVal) > 0.04 || frownVal > 0.15)) {
          const sxN = 1 - puckerVal * 0.45;
          const syN = 1 + puckerVal * 0.4;
          const jx = jawXVal * 7;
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
      const activeViseme = !isTongue && mResult.showOpen ? String(p.viseme || "") : "";
      const explicitVisemeEl = activeViseme === "A" ? boundMouthA : activeViseme === "I" ? boundMouthI : activeViseme === "U" ? boundMouthU : activeViseme === "E" ? boundMouthE : activeViseme === "O" ? boundMouthO : null;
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
          const hasVowelOrPose = vA > 0.05 || vI > 0.05 || vU > 0.05 || vE > 0.05 || vO > 0.05 || puckerVal > 0.06 || Math.abs(jawXVal) > 0.04;
          if (hasVowelOrPose) {
            const sxOpen = Math.max(
              0.52,
              Math.min(
                1.35,
                1 + vA * 0.1 + vI * 0.22 + vE * 0.14 - vU * 0.34 - vO * 0.22 - puckerVal * 0.25
              )
            );
            const syOpen = Math.max(
              0.65,
              Math.min(
                1.35,
                1 + vA * 0.16 + vO * 0.15 - vI * 0.24 - vE * 0.1 - vU * 0.06 + puckerVal * 0.12
              )
            );
            const jx = jawXVal * 7;
            const vowelTransform = `translate(${jx.toFixed(2)}, 0) translate(${boundOpenCx.toFixed(2)}, ${boundOpenCy.toFixed(2)}) scale(${sxOpen.toFixed(3)}, ${syOpen.toFixed(3)}) translate(${(-boundOpenCx).toFixed(2)}, ${(-boundOpenCy).toFixed(2)})`;
            const curOpenTransform = openRigBound ? boundMouthOpen.getAttribute("transform") || boundMouthOpenBaseTransform : boundMouthOpenBaseTransform;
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
          const curFrownTransform = frownRigBound ? boundMouthFrown.getAttribute("transform") || "" : "";
          const frownArc = 0.65 + frownVal * 0.35;
          const puckerScaleX = 1 - puckerVal * 0.42;
          const jx = jawXVal * 7;
          const frownPose = `translate(${jx.toFixed(2)}, 2.5) translate(${boundFrownCx.toFixed(2)}, ${boundFrownCy.toFixed(2)}) scale(${puckerScaleX.toFixed(3)}, ${(-frownArc).toFixed(3)}) translate(${(-boundFrownCx).toFixed(2)}, ${(-boundFrownCy).toFixed(2)})`;
          boundMouthFrown.setAttribute(
            "transform",
            curFrownTransform ? `${curFrownTransform.trim()} ${frownPose}` : frownPose
          );
        }
      }
      if (boundMouthTongue) {
        if (mResult.showOpen && tongueVal > 0.08) {
          const tyTongue = tongueVal * 10;
          const sxTongue = 1 + tongueVal * 0.22;
          const syTongue = 1 + tongueVal * 0.95;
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
    if (container && !isFreezeMode) {
      const depthAmt = p.depthZoomAmount !== void 0 ? parseFloat(String(p.depthZoomAmount)) : 0.25;
      const headZ = parseFloat(String(p.headZ || 0));
      if (depthAmt > 0 && Math.abs(headZ) > 2e-3) {
        const zScale = Math.max(0.8, Math.min(1.25, 1 + headZ * depthAmt * 0.35));
        container.style.transform = `scale(${zScale.toFixed(4)})`;
      } else if (container.style.transform) {
        container.style.transform = "";
      }
    }
  }
  function animateLoop(now) {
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
          } else if (perspSkewOverride.enabled !== void 0) {
            msg.perspectiveSkewEnabled = perspSkewOverride.enabled;
          }
          if (typeof msg.perspectiveSkewAmount === "number" && !isNaN(msg.perspectiveSkewAmount)) {
            perspSkewOverride.amount = msg.perspectiveSkewAmount;
          } else if (perspSkewOverride.amount !== void 0) {
            msg.perspectiveSkewAmount = perspSkewOverride.amount;
          }
          if (typeof msg.facingYaw === "number" && !isNaN(msg.facingYaw)) {
            perspSkewOverride.facingYaw = msg.facingYaw;
          } else if (perspSkewOverride.facingYaw !== void 0) {
            msg.facingYaw = perspSkewOverride.facingYaw;
          }
          latestParams = msg;
          window.latestParams = msg;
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
      }, 2e3);
    }
  }
  fetchInitialSettings();
  loadAvatar();
  connectWebSocket();
})();
