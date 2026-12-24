package mcp

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"

	"github.com/mrpoundsign/SVGTuber/internal/defaults"
	"github.com/mrpoundsign/SVGTuber/internal/rig"
	"github.com/mrpoundsign/SVGTuber/internal/svg"
)

func titleCase(s string) string {
	words := strings.Fields(s)
	for i, w := range words {
		if len(w) > 0 {
			words[i] = strings.ToUpper(w[:1]) + strings.ToLower(w[1:])
		}
	}
	return strings.Join(words, " ")
}

// GenerateStudioWidget creates a standalone zero-scroll HTML Studio Widget for ANY avatar.
func GenerateStudioWidget(svgPath string, title string, outputPath string) (string, error) {
	data, resolvedPath, isBuiltin, err := readSVGSource(svgPath)
	if err != nil {
		return "", err
	}

	if preprocessed, pErr := svg.PreprocessSVG(data); pErr == nil {
		data = preprocessed
	}

	rawSVG := string(data)
	cleanBase := filepath.Base(resolvedPath)
	if builtinName, ok := defaults.ParseBuiltinKey(resolvedPath); ok {
		cleanBase = builtinName
	}
	if title == "" {
		title = strings.TrimSuffix(cleanBase, filepath.Ext(cleanBase))
		title = strings.ReplaceAll(title, "_", " ")
		title = titleCase(title)
	}

	// Extract rig definition
	rigDef, err := rig.DefaultParser.Parse(data)
	if err != nil {
		return "", fmt.Errorf("failed to extract rig for widget: %w", err)
	}

	// Discover custom hotkey expressions
	exprSet := make(map[string]bool)
	for _, el := range rigDef.Elements {
		for _, d := range el.Directives {
			if when, ok := d.Params["when"]; ok {
				extractExpressionNames(when, exprSet)
			}
		}
	}

	var expressions []string
	for expr := range exprSet {
		expressions = append(expressions, expr)
	}
	sort.Strings(expressions)

	rigJSON, err := json.Marshal(rigDef.Elements)
	if err != nil {
		return "", fmt.Errorf("failed to serialize rig elements: %w", err)
	}

	var exprButtonsBuilder strings.Builder
	for _, exp := range expressions {
		cleanName := strings.TrimPrefix(strings.TrimPrefix(exp, "is"), "has")
		if cleanName == "" {
			cleanName = exp
		}
		displayName := titleCase(cleanName)
		fmt.Fprintf(&exprButtonsBuilder, `
          <button class="expr-btn px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-medium text-slate-300 transition flex items-center justify-between cursor-pointer" data-expr="%s">
            <span>%s</span>
            <span class="status-indicator w-2 h-2 rounded-full bg-slate-600"></span>
          </button>`, exp, displayName)
	}

	exprButtonsHTML := exprButtonsBuilder.String()
	if exprButtonsHTML == "" {
		exprButtonsHTML = `<div class="text-xs text-slate-400 italic col-span-2">No custom hotkey expressions in rig.</div>`
	}

	// Strip XML prolog or doctype from rawSVG for clean inline embedding
	inlineSVG := rawSVG
	if idx := strings.Index(inlineSVG, "<svg"); idx != -1 {
		inlineSVG = inlineSVG[idx:]
	}

	// Clean height/width to ensure 100% responsiveness
	svgOpenRegex := regexp.MustCompile(`(?i)<svg([^>]*)>`)
	inlineSVG = svgOpenRegex.ReplaceAllStringFunc(inlineSVG, func(m string) string {
		clean := regexp.MustCompile(`(?i)\s+(width|height)=["'][^"']*["']`).ReplaceAllString(m, "")
		return strings.TrimSuffix(clean, ">") + ` style="width:100%; height:100%; max-height:100%; display:block;">`
	})

	htmlContent := fmt.Sprintf(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>%s - Studio Widget</title>
  <script src="https://www.gstatic.com/antigravity/web/dev/tailwindcss.min.js"></script>
  <style>
    body {
      margin: 0;
      padding: 0;
      user-select: none;
      font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    }
    .slider-track {
      accent-color: #0ea5e9;
    }
    .expr-btn.active {
      border-color: #38bdf8;
      background: rgba(14, 165, 233, 0.2);
      color: #38bdf8;
    }
    .expr-btn.active .status-indicator {
      background: #38bdf8;
      box-shadow: 0 0 8px #38bdf8;
    }
  </style>
</head>
<body class="bg-[#0b1120] text-[#f8fafc] antialiased h-screen w-screen flex flex-col p-2.5 overflow-hidden box-border">

  <!-- TOP HEADER -->
  <header class="flex items-center justify-between px-3 py-1.5 mb-2 rounded-xl bg-slate-900/80 border border-slate-800 shadow-sm shrink-0">
    <div class="flex items-center gap-2">
      <span class="text-xl">✨</span>
      <div>
        <h1 class="text-xs font-bold text-slate-100 leading-none">%s</h1>
        <p class="text-xs text-sky-400 font-medium leading-none mt-0.5">%d Rigged Layers • 60fps Spring Physics • Hover Stage to Track</p>
      </div>
    </div>

    <div class="flex items-center gap-1.5">
      <button id="btn-talk" class="px-2.5 py-1 rounded bg-sky-600 hover:bg-sky-500 font-semibold text-xs text-white transition flex items-center gap-1 shadow cursor-pointer">
        <span>🎙️</span> <span id="lbl-talk">Voice Sim</span>
      </button>
      <button id="btn-blink" class="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-medium transition cursor-pointer">
        👁️ Blink
      </button>
      <button id="btn-reset" class="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-medium transition cursor-pointer">
        ↺ Reset
      </button>
    </div>
  </header>

  <!-- MAIN VIEWPORT -->
  <main class="flex-1 flex flex-row gap-2.5 min-h-0 overflow-hidden">
    
    <!-- LEFT: AVATAR STAGE -->
    <section class="flex-1 flex flex-col rounded-xl bg-slate-900/70 border border-slate-800 p-2 min-w-0 min-h-0 relative shadow-inner">
      <div id="stage-container" 
           class="flex-1 w-full h-full rounded-lg bg-gradient-to-b from-slate-950 to-slate-900 flex items-center justify-center overflow-hidden cursor-pointer relative">
        <div id="avatar-mount" class="w-full h-full p-2 flex items-center justify-center pointer-events-none">
          %s
        </div>
      </div>
    </section>

    <!-- RIGHT: CONTROLS SIDEBAR -->
    <aside class="w-64 flex flex-col gap-2 rounded-xl bg-slate-900/70 border border-slate-800 p-2.5 min-h-0 overflow-hidden shrink-0">
      
      <!-- MOTION SLIDERS -->
      <div class="flex flex-col gap-1.5">
        <div class="text-xs font-semibold text-slate-400 uppercase tracking-wider">Face Tracking</div>
        
        <div>
          <div class="flex justify-between text-xs text-slate-300">
            <span>Head Yaw</span><span id="val-yaw" class="font-mono text-sky-400">0&deg;</span>
          </div>
          <input type="range" id="slider-yaw" min="-30" max="30" value="0" step="0.5" class="slider-track w-full h-1 bg-slate-700 rounded-lg appearance-none cursor-pointer">
        </div>

        <div>
          <div class="flex justify-between text-xs text-slate-300">
            <span>Head Pitch</span><span id="val-pitch" class="font-mono text-sky-400">0&deg;</span>
          </div>
          <input type="range" id="slider-pitch" min="-20" max="20" value="0" step="0.5" class="slider-track w-full h-1 bg-slate-700 rounded-lg appearance-none cursor-pointer">
        </div>

        <div>
          <div class="flex justify-between text-xs text-slate-300">
            <span>Head Roll</span><span id="val-roll" class="font-mono text-sky-400">0&deg;</span>
          </div>
          <input type="range" id="slider-roll" min="-15" max="15" value="0" step="0.5" class="slider-track w-full h-1 bg-slate-700 rounded-lg appearance-none cursor-pointer">
        </div>

        <div>
          <div class="flex justify-between text-xs text-slate-300">
            <span>2.5D Depth</span><span id="val-sphere" class="font-mono text-emerald-400">85%%</span>
          </div>
          <input type="range" id="slider-sphere" min="0" max="1.5" value="0.85" step="0.05" class="slider-track w-full h-1 bg-slate-700 rounded-lg appearance-none cursor-pointer">
        </div>

        <div>
          <div class="flex justify-between text-xs text-slate-300">
            <span>Facing Direction</span><span id="val-facing" class="font-mono text-emerald-400">0&deg;</span>
          </div>
          <input type="range" id="slider-facing" min="-35" max="35" value="0" step="1" class="slider-track w-full h-1 bg-slate-700 rounded-lg appearance-none cursor-pointer">
        </div>
      </div>

      <hr class="border-slate-800 my-0.5">

      <!-- EXPRESSION SLIDERS -->
      <div class="flex flex-col gap-1.5">
        <div class="text-xs font-semibold text-slate-400 uppercase tracking-wider">Features</div>

        <div>
          <div class="flex justify-between text-xs text-slate-300">
            <span>Mouth Open</span><span id="val-mouth" class="font-mono text-sky-400">0%%</span>
          </div>
          <input type="range" id="slider-mouth" min="0" max="1" value="0" step="0.02" class="slider-track w-full h-1 bg-slate-700 rounded-lg appearance-none cursor-pointer">
        </div>

        <div>
          <div class="flex justify-between text-xs text-slate-300">
            <span>Blink Left</span><span id="val-blink-l" class="font-mono text-sky-400">0%%</span>
          </div>
          <input type="range" id="slider-blink-l" min="0" max="1" value="0" step="0.02" class="slider-track w-full h-1 bg-slate-700 rounded-lg appearance-none cursor-pointer">
        </div>

        <div>
          <div class="flex justify-between text-xs text-slate-300">
            <span>Blink Right</span><span id="val-blink-r" class="font-mono text-sky-400">0%%</span>
          </div>
          <input type="range" id="slider-blink-r" min="0" max="1" value="0" step="0.02" class="slider-track w-full h-1 bg-slate-700 rounded-lg appearance-none cursor-pointer">
        </div>

        <div>
          <div class="flex justify-between text-xs text-slate-300">
            <span>Brow Left</span><span id="val-brow-l" class="font-mono text-sky-400">0%%</span>
          </div>
          <input type="range" id="slider-brow-l" min="-1" max="1" value="0" step="0.05" class="slider-track w-full h-1 bg-slate-700 rounded-lg appearance-none cursor-pointer">
        </div>

        <div>
          <div class="flex justify-between text-xs text-slate-300">
            <span>Brow Right</span><span id="val-brow-r" class="font-mono text-sky-400">0%%</span>
          </div>
          <input type="range" id="slider-brow-r" min="-1" max="1" value="0" step="0.05" class="slider-track w-full h-1 bg-slate-700 rounded-lg appearance-none cursor-pointer">
        </div>

        <div>
          <div class="flex justify-between text-xs text-slate-300">
            <span>Smile</span><span id="val-smile" class="font-mono text-sky-400">0%%</span>
          </div>
          <input type="range" id="slider-smile" min="0" max="1" value="0" step="0.02" class="slider-track w-full h-1 bg-slate-700 rounded-lg appearance-none cursor-pointer">
        </div>

        <div>
          <div class="flex justify-between text-xs text-slate-300">
            <span>Frown</span><span id="val-frown" class="font-mono text-sky-400">0%%</span>
          </div>
          <input type="range" id="slider-frown" min="0" max="1" value="0" step="0.02" class="slider-track w-full h-1 bg-slate-700 rounded-lg appearance-none cursor-pointer">
        </div>
      </div>

      <hr class="border-slate-800 my-0.5">

      <!-- HOTKEY EXPRESSIONS -->
      <div class="flex-1 flex flex-col min-h-0">
        <div class="text-xs font-semibold text-slate-400 uppercase tracking-wider mb-1.5">Expressions</div>
        <div class="grid grid-cols-2 gap-1.5 overflow-y-auto pr-0.5">
          %s
        </div>
      </div>

    </aside>
  </main>

  <script>
    const rigElements = %s;
    const activeExpressions = {};

    const state = {
      yaw: 0,
      pitch: 0,
      roll: 0,
      targetYaw: 0,
      targetPitch: 0,
      targetRoll: 0,
      facingYaw: 0,
      targetFacingYaw: 0,
      hoveringStage: false,
      mouthOpen: 0,
      blinkL: 0,
      blinkR: 0,
      browL: 0,
      browR: 0,
      smile: 0,
      frown: 0,
      audioVolume: 0,
      isTalking: false,
      manualBlink: false,
    };

    function softArcDeg(angleDeg, saturationDeg = 38) {
      if (!angleDeg || isNaN(angleDeg)) return 0;
      return saturationDeg * Math.tanh(angleDeg / saturationDeg);
    }

    function tokenizeWidgetMeta(raw) {
      return (raw || '').replace(/[_.-]+/g, ' ');
    }

    function computeWidgetMirrorSign(transformStr) {
      if (!transformStr) return 1;
      let sign = 1;
      const fnRegex = /(matrix|scale)\s*\(([^)]+)\)/gi;
      let m;
      while ((m = fnRegex.exec(transformStr)) !== null) {
        const fn = m[1].toLowerCase();
        const nums = m[2].split(/[\s,]+/).filter(Boolean).map(Number);
        if (fn === 'matrix' && nums.length >= 4) {
          if (nums[0] * nums[3] - nums[1] * nums[2] < 0) sign = -sign;
        } else if (fn === 'scale' && nums.length >= 1) {
          const sx = nums[0], sy = nums.length >= 2 ? nums[1] : sx;
          if (sx * sy < 0) sign = -sign;
        }
      }
      return sign;
    }

    function resolveWidgetHeadCoords(el, localCx, localCy, svg, headNode) {
      try {
        if (svg && typeof el.getCTM === 'function' && typeof svg.getCTM === 'function') {
          const elCTM = el.getCTM(), svgCTM = svg.getCTM();
          if (elCTM && svgCTM) {
            const elDet = elCTM.a * elCTM.d - elCTM.b * elCTM.c;
            const svgDet = svgCTM.a * svgCTM.d - svgCTM.b * svgCTM.c;
            if (Math.abs(elDet) > 1e-6 && Math.abs(svgDet) > 1e-6) {
              const mirrorSign = elDet * svgDet < 0 ? -1 : 1;
              const refCTM = (headNode && headNode !== svg && headNode.getCTM) ? headNode.getCTM() : svgCTM;
              if (refCTM && typeof refCTM.inverse === 'function') {
                const refDet = refCTM.a * refCTM.d - refCTM.b * refCTM.c;
                if (Math.abs(refDet) > 1e-6) {
                  const rel = refCTM.inverse().multiply(elCTM);
                  const hx = rel.a * localCx + rel.c * localCy + rel.e;
                  const hy = rel.b * localCx + rel.d * localCy + rel.f;
                  if (isFinite(hx) && isFinite(hy)) return { mirrorSign, headSpaceCx: hx, headSpaceCy: hy };
                }
              }
              return { mirrorSign, headSpaceCx: localCx, headSpaceCy: localCy };
            }
          }
        }
      } catch (e) {}
      let sign = 1, cur = el;
      while (cur && cur !== svg && cur.tagName && cur.tagName.toLowerCase() !== 'svg') {
        if (computeWidgetMirrorSign(cur.getAttribute('transform')) === -1) sign = -sign;
        cur = cur.parentElement;
      }
      return { mirrorSign: sign, headSpaceCx: localCx, headSpaceCy: localCy };
    }

    function isMechanicalWidgetAvatar(svg, headNode) {
      if (!svg) return { isMechanical: false, forceSpherical: false };
      const rootMeta = (svg.getAttribute('inkscape:label') || '') + ' ' + (svg.getAttribute('data-name') || '') + ' ' +
        (headNode ? ((headNode.getAttribute('inkscape:label') || '') + ' ' + (headNode.getAttribute('data-name') || '')) : '');
      if (/(?:spherical\s*:\s*true|sphere\s*:\s*(?:true|1)|\borganic[_\s-]*sphere\b)/i.test(rootMeta)) {
        return { isMechanical: false, forceSpherical: true };
      }
      if (/(?:spherical\s*:\s*false|sphere\s*:\s*(?:false|0)|\b(?:flat|planar)[_\s-]*head\b)/i.test(rootMeta)) {
        return { isMechanical: true, forceSpherical: false };
      }
      const titleTokens = tokenizeWidgetMeta((svg.querySelector('title')?.textContent || '') + ' ' + (svg.getAttribute('sodipodi:docname') || ''));
      if (/\b(robot|mech|mecha|cyber|droid|android|crt|tv\s+head)\b/i.test(titleTokens)) {
        return { isMechanical: true, forceSpherical: false };
      }
      if (svg.querySelector('[id*="Visor" i], [id*="Faceplate" i], [id*="Chassis" i], [id*="Neck_Pistons" i], [id*="Chest_Core" i], [data-name*="Visor" i]')) {
        return { isMechanical: true, forceSpherical: false };
      }
      return { isMechanical: false, forceSpherical: false };
    }

    function project3DEllipsoid(x0, y0, z0, dPhi, dTheta) {
      const cosP = Math.cos(dPhi), sinP = Math.sin(dPhi);
      const cosT = Math.cos(dTheta), sinT = Math.sin(dTheta);
      const x1 = x0 * cosP + z0 * sinP;
      const zY = -x0 * sinP + z0 * cosP;
      const y1 = y0 * cosT + zY * sinT;
      const z1 = -y0 * sinT + zY * cosT;
      return { x1, y1, z1, zY };
    }

    function compute25DPerspective(b, yawDeg, pitchDeg, amt, bodyYawDeg, dirYawDeg, dirPitchDeg) {
      if (!amt || amt <= 0) return { sx: 1, sy: 1, skewX: 0, skewY: 0, extraTx: 0, extraTy: 0 };
      let sx = 1, sy = 1, skewX = 0, skewY = 0, extraTx = 0, extraTy = 0;
      const side = Math.max(-1, Math.min(1, b._sideOffset || 0));
      const vert = Math.max(-1, Math.min(1, b._vertOffset || 0));
      const headRx = b._headRx && b._headRx > 20 ? b._headRx : 120;
      const headRy = b._headRy && b._headRy > 20 ? b._headRy : 145;
      const bodyRx = b._bodyRx && b._bodyRx > 20 ? b._bodyRx : 210;
      const role = b._partRole || (b._isHeadRoot ? 'head_root' : 'other');
      const isMech = Boolean(widgetAvatarGeom && widgetAvatarGeom.isMechanical && !widgetAvatarGeom.forceSpherical);

      const effYaw = softArcDeg(yawDeg, 38);
      const effPitch = softArcDeg(pitchDeg, 30);
      const dirYaw = dirYawDeg !== undefined ? dirYawDeg : effYaw;
      const dirPitch = dirPitchDeg !== undefined ? dirPitchDeg : effPitch;
      const dPhi = (softArcDeg(effYaw * 0.78 * amt, 38) * Math.PI) / 180;
      const dTheta = (softArcDeg(effPitch * 0.68 * amt, 30) * Math.PI) / 180;
      const sinDPhi = Math.sin(dPhi), cosDPhi = Math.cos(dPhi);
      const sinDTheta = Math.sin(dTheta), cosDTheta = Math.cos(dTheta);
      const blendAmt = Math.min(1, amt);
      const df = Math.max(0, b._distFactor || 0);

      const bodyYaw = bodyYawDeg !== undefined ? bodyYawDeg : yawDeg * 0.25;
      const effBodyYaw = softArcDeg(bodyYaw, 34);
      const bDPhi = (softArcDeg(effBodyYaw * 0.74 * amt, 34) * Math.PI) / 180;
      const sinBDPhi = Math.sin(bDPhi), cosBDPhi = Math.cos(bDPhi);

      if (role === 'body_root') {
        sx *= Math.max(0.86, 1 - (1 - cosBDPhi) * 0.16);
        sy *= Math.max(0.92, 1 - (1 - cosDTheta) * 0.06);
      } else if (role === 'body_front') {
        const targetTx = bodyRx * 0.13 * sinBDPhi;
        if (b._followYaw && b._followYaw > 0) {
          const alreadyFollowTx = dirYaw * (b._followYaw / 15);
          const remTx = targetTx - alreadyFollowTx * blendAmt;
          const minAddTx = bodyRx * 0.02 * sinBDPhi;
          extraTx += targetTx >= 0 ? Math.max(Math.min(minAddTx, targetTx), remTx) : Math.min(Math.max(minAddTx, targetTx), remTx);
        } else {
          extraTx += targetTx;
        }
        sx *= Math.max(0.82, cosBDPhi);
        skewY += -sinBDPhi * sinDTheta * 1.4;
      } else if (role === 'body_back') {
        extraTx += -sinBDPhi * bodyRx * 0.14;
        sx *= Math.max(0.86, 1 - (1 - cosBDPhi) * 0.28);
      } else if (role === 'body_detail') {
        if (Math.abs(side) < 0.25) {
          extraTx += bodyRx * 0.10 * sinBDPhi;
          sx *= Math.max(0.82, cosBDPhi);
        } else {
          const phi0 = Math.asin(Math.max(-0.80, Math.min(0.80, side * 0.72)));
          const phi1 = Math.max(-1.18, Math.min(1.18, phi0 + bDPhi));
          extraTx += bodyRx * 0.22 * (Math.sin(phi1) - Math.sin(phi0));
          const rawSx = Math.cos(phi1) / Math.max(0.38, Math.cos(phi0));
          sx *= Math.max(0.66, Math.min(1.08, rawSx));
        }
        skewY += -sinBDPhi * sinDTheta * 1.2;
      } else if (role === 'body_arm') {
        if (side * sinBDPhi >= 0) sx *= Math.max(0.76, 1 - Math.abs(side * sinBDPhi) * 0.42);
        else sx *= Math.min(1.06, 1 + Math.abs(side * sinBDPhi) * 0.16);
        extraTx += sinBDPhi * bodyRx * 0.04;
        skewY += -side * sinBDPhi * 1.6;
      } else if (role === 'body_tail') {
        extraTx += -sinBDPhi * bodyRx * 0.18;
        sx *= Math.max(0.84, 1 - (1 - cosBDPhi) * 0.35);
      } else if (isMech) {
        const frontScaleX = Math.max(0.74, cosDPhi);
        const frontScaleY = Math.max(0.86, cosDTheta);
        const frontShiftX = headRx * 0.16 * sinDPhi;
        const frontShiftY = headRy * 0.08 * sinDTheta;
        if (role === 'head_root') {
          // rigid
        } else if (role === 'mech_head_base') {
          sx *= frontScaleX; sy *= frontScaleY; extraTx += frontShiftX; extraTy += frontShiftY;
        } else if (role === 'mech_head_side') {
          if (side * sinDPhi < -0.004) {
            if (b._mechSideMode === 'hinged') {
              extraTx += frontShiftX - side * headRx * (1 - frontScaleX);
              extraTy += frontShiftY;
              sx *= Math.min(1.0, Math.abs(sinDPhi) * 1.45);
              sy *= frontScaleY;
              skewY += -side * sinDTheta * 3.5;
            } else {
              sx *= frontScaleX; sy *= frontScaleY;
              extraTx += frontShiftX - headRx * 0.28 * sinDPhi;
              extraTy += frontShiftY - headRy * 0.05 * sinDTheta;
            }
          }
        } else if (role === 'mech_ear') {
          const seamDx = frontShiftX - side * headRx * (1 - frontScaleX);
          if (side * sinDPhi >= 0) {
            extraTx += seamDx - side * Math.abs(sinDPhi) * headRx * 0.18;
            sx *= Math.max(0.50, 1 - Math.abs(sinDPhi) * 1.35);
          } else {
            extraTx += seamDx + side * Math.abs(sinDPhi) * headRx * 0.10;
            sx *= Math.min(1.12, 1 + Math.abs(sinDPhi) * 0.25);
          }
          extraTy += frontShiftY - sinDTheta * headRy * 0.16;
          skewY += -side * sinDTheta * 3.0;
        } else if (role === 'ear_or_horn') {
          extraTx += frontShiftX; extraTy += frontShiftY;
          sx *= Math.max(0.72, Math.min(1.12, 1 - side * sinDPhi * 0.22));
        } else if (role === 'hair_front' || role === 'hair_crown') {
          extraTx += frontShiftX; extraTy += frontShiftY;
          sx *= frontScaleX; sy *= frontScaleY;
        } else if (role === 'face_feature' || role === 'face_mouth') {
          const depthMul = b._inVisor ? 0.85 : 1.0;
          extraTx += frontShiftX * depthMul; extraTy += frontShiftY * depthMul;
          sx *= frontScaleX; sy *= frontScaleY;
        } else if (role === 'face_dist') {
          const alreadyDistTx = dirYaw * df * 2.2, alreadyDistTy = dirPitch * df * 1.6;
          const targetTx = b._inVisor ? frontShiftX * 0.88 : frontShiftX * 1.08;
          const targetTy = b._inVisor ? frontShiftY * 0.88 : frontShiftY * 1.04;
          extraTx += targetTx - alreadyDistTx * blendAmt;
          extraTy += targetTy - alreadyDistTy * blendAmt;
          sx *= frontScaleX; sy *= frontScaleY;
        }
      } else if (role === 'head_root') {
        sx *= Math.max(0.86, 1 - (1 - cosDPhi) * 0.12);
        sy *= Math.max(0.90, 1 - (1 - cosDTheta) * 0.08);
      } else if (role === 'outer_back_hair' || role === 'neck') {
        // Handled by exact cranial/cervical socket coupling in the 2-pass transform evaluator.
      } else if (role === 'ear') {
        const x0 = side * 0.92, y0 = vert * 0.30, z0 = -0.22;
        const pr = project3DEllipsoid(x0, y0, z0, dPhi, dTheta);
        const alreadyFollowTx = b._followYaw ? dirYaw * (b._followYaw / 15) : 0;
        const alreadyFollowTy = b._followPitch ? dirPitch * (b._followPitch / 15) : 0;
        extraTx += headRx * 0.92 * (pr.x1 - x0) - alreadyFollowTx * blendAmt;
        extraTy += headRy * 0.85 * (pr.y1 - y0) - alreadyFollowTy * blendAmt;
        if (side * sinDPhi >= 0) sx *= Math.max(0.52, 1 - Math.abs(side * sinDPhi) * 1.25);
        else sx *= Math.min(1.16, 1 + Math.abs(side * sinDPhi) * 0.38);
        skewY += -side * sinDTheta * 4.2;
      } else if (role === 'ear_or_horn') {
        const asymK = side * sinDPhi >= 0 ? 0.38 : 0.14;
        sx *= Math.max(0.60, Math.min(1.16, 1 - side * sinDPhi * asymK - (1 - cosDPhi) * 0.05));
        skewY += -side * sinDTheta * 4.2;
      } else if (role === 'back_hair') {
        const alreadyBackTx = dirYaw * Math.min(0, b._distFactor || 0) * 2.2;
        const alreadyBackTy = dirPitch * Math.min(0, b._distFactor || 0) * 1.6;
        extraTx += -sinDPhi * headRx * 0.18 - alreadyBackTx * blendAmt;
        extraTy += -sinDTheta * headRy * 0.14 - alreadyBackTy * blendAmt;
        sx *= Math.max(0.88, 1 - (1 - cosDPhi) * 0.45);
      } else if (role === 'hair_crown') {
        const alreadyDistTx = dirYaw * df * 2.2, alreadyDistTy = dirPitch * df * 1.6;
        const pr = project3DEllipsoid(0, -0.35, 0.16, dPhi, dTheta);
        extraTx += headRx * 0.25 * pr.x1 - alreadyDistTx * blendAmt;
        extraTy += headRy * 0.18 * (pr.y1 + 0.35) - alreadyDistTy * blendAmt;
        sx *= Math.max(0.88, 1 - (1 - cosDPhi) * 0.22);
        sy *= Math.max(0.90, 1 - (1 - cosDTheta) * 0.20);
      } else if (role === 'hair_front') {
        const alreadyDistTx = dirYaw * df * 2.2, alreadyDistTy = dirPitch * df * 1.6;
        const targetTx = headRx * 0.44 * sinDPhi, minAddTx = headRx * 0.14 * sinDPhi;
        const remTx = targetTx - alreadyDistTx * blendAmt;
        extraTx += targetTx >= 0 ? Math.max(minAddTx, remTx) : Math.min(minAddTx, remTx);
        const targetTy = headRy * 0.34 * sinDTheta, minAddTy = headRy * 0.08 * sinDTheta;
        const remTy = targetTy - alreadyDistTy * blendAmt;
        extraTy += targetTy >= 0 ? Math.max(minAddTy, remTy) : Math.min(minAddTy, remTy);
        sx *= Math.max(0.82, 1 - (1 - cosDPhi) * 1.15);
        sy *= Math.max(0.86, 1 - (1 - cosDTheta) * 0.85);
        skewY += -sinDPhi * sinDTheta * 2.4;
      } else if (role === 'side_hair') {
        const alreadyDistTx = dirYaw * df * 2.2, alreadyDistTy = dirPitch * df * 1.6;
        extraTx += headRx * (side * sinDPhi >= 0 ? 0.16 : 0.36) * sinDPhi - alreadyDistTx * blendAmt;
        extraTy += headRy * 0.24 * sinDTheta - alreadyDistTy * blendAmt;
        if (side * sinDPhi >= 0) sx *= Math.max(0.66, 1 - Math.abs(side * sinDPhi) * 1.05);
        else sx *= Math.min(1.10, 1 + Math.abs(side * sinDPhi) * 0.28);
        skewY += -sinDPhi * sinDTheta * 2.2;
      } else if (role === 'face_feature' || role === 'face_mouth') {
        if (b._bilateralWide) {
          const pr = project3DEllipsoid(0, vert * 0.65, 1.0, dPhi, dTheta);
          extraTx += headRx * 0.54 * pr.x1;
          extraTy += headRy * 0.44 * (pr.y1 - vert * 0.65);
          sx *= Math.max(0.74, cosDPhi);
          sy *= Math.max(0.82, cosDTheta);
          skewY += -sinDPhi * sinDTheta * 2.4;
        } else {
          const x0 = side * 0.78, y0 = vert * 0.72;
          const baseZ = Math.sqrt(Math.max(0.16, 1 - x0 * x0 * (role === 'face_mouth' ? 0.8 : 0.85) - y0 * y0 * (role === 'face_mouth' ? 0.6 : 0.65)));
          const z0 = role === 'face_mouth' ? Math.max(0.45, baseZ * 1.06) : baseZ;
          const pr = project3DEllipsoid(x0, y0, z0, dPhi, dTheta);
          const rhoX = role === 'face_mouth' ? 0.56 : 0.52;
          const rhoY = role === 'face_mouth' ? 0.46 : 0.44;
          extraTx += headRx * rhoX * (pr.x1 - x0);
          extraTy += headRy * rhoY * (pr.y1 - y0);
          const rawSx = pr.zY / Math.max(0.35, z0);
          if (role === 'face_mouth') {
            sx *= Math.max(0.70, Math.min(1.06, rawSx - (1 - cosDPhi) * 0.65));
          } else {
            const dampedSx = rawSx < 1 ? 1 - (1 - rawSx) * 0.90 : 1 + (rawSx - 1) * 0.45;
            sx *= Math.max(0.64, Math.min(1.10, dampedSx));
          }
          const rawSy = pr.z1 / Math.max(0.35, pr.zY);
          const dampedSy = rawSy < 1 ? 1 - (1 - rawSy) * 0.65 : 1 + (rawSy - 1) * 0.35;
          sy *= Math.max(0.78, Math.min(1.06, dampedSy));
          skewY += -sinDPhi * sinDTheta * 3.0;
        }
      } else if (role === 'face_dist') {
        const alreadyDistTx = dirYaw * df * 2.2, alreadyDistTy = dirPitch * df * 1.6;
        const x0 = side * 0.5, y0 = vert * 0.5;
        const pr = project3DEllipsoid(x0, y0, 1.18, dPhi, dTheta);
        const targetTx = headRx * 0.56 * (pr.x1 - x0);
        const minAddTx = sinDPhi * (Math.max(0.08, df) * 8.0);
        const remTx = targetTx - alreadyDistTx * blendAmt;
        extraTx += targetTx >= 0 ? Math.max(minAddTx, remTx) : Math.min(minAddTx, remTx);
        const targetTy = headRy * 0.46 * (pr.y1 - y0);
        const minAddTy = sinDTheta * (Math.max(0.08, df) * 10.0);
        const remTy = targetTy - alreadyDistTy * blendAmt;
        extraTy += (targetTy >= 0 ? Math.max(minAddTy, remTy) : Math.min(minAddTy, remTy)) - (1 - cosDPhi) * 2.2;
        sx *= Math.max(0.78, Math.min(1.08, 1 - (1 - cosDPhi) * 1.35));
        sy *= Math.max(0.82, 1 - (1 - cosDTheta) * 1.10);
      } else if (role === 'snout_sub') {
        extraTx += -side * (1 - cosDPhi) * headRx * 0.08;
        const asymK = side * sinDPhi >= 0 ? 0.42 : 0.16;
        sx *= Math.max(0.60, Math.min(1.14, 1 - side * sinDPhi * asymK - (1 - cosDPhi) * 0.05));
      } else {
        const asymK = side * sinDPhi >= 0 ? 0.28 : 0.14;
        sx *= Math.max(0.64, Math.min(1.16, 1 - side * sinDPhi * asymK - (1 - cosDPhi) * 0.08));
        skewY += -sinDPhi * sinDTheta * 2.4;
      }
      return { sx, sy, skewX, skewY, extraTx, extraTy };
    }

    function resolvePivot(pivotStr, bbox) {
      let cx = bbox.x + bbox.width / 2;
      let cy = bbox.y + bbox.height / 2;
      if (!pivotStr) return { cx, cy };

      const p = pivotStr.toLowerCase().trim();
      if (p === 'top' || p === 'top-center' || p === 'topcenter') {
        cx = bbox.x + bbox.width / 2;
        cy = bbox.y;
      } else if (p === 'bottom' || p === 'bottom-center' || p === 'bottomcenter') {
        cx = bbox.x + bbox.width / 2;
        cy = bbox.y + bbox.height;
      } else if (p === 'left' || p === 'center-left' || p === 'leftcenter') {
        cx = bbox.x;
        cy = bbox.y + bbox.height / 2;
      } else if (p === 'right' || p === 'center-right' || p === 'rightcenter') {
        cx = bbox.x + bbox.width;
        cy = bbox.y + bbox.height / 2;
      } else if (p === 'top-left' || p === 'topleft' || p === 'top left' || p === 'left top') {
        cx = bbox.x;
        cy = bbox.y;
      } else if (p === 'top-right' || p === 'topright' || p === 'top right' || p === 'right top') {
        cx = bbox.x + bbox.width;
        cy = bbox.y;
      } else if (p === 'bottom-left' || p === 'bottomleft' || p === 'bottom left' || p === 'left bottom') {
        cx = bbox.x;
        cy = bbox.y + bbox.height;
      } else if (p === 'bottom-right' || p === 'bottomright' || p === 'bottom right' || p === 'right bottom') {
        cx = bbox.x + bbox.width;
        cy = bbox.y + bbox.height;
      } else if (p.includes(',') || p.includes(' ')) {
        const parts = p.replace(/px/g, '').split(/[, ]+/).filter(Boolean);
        if (parts.length >= 2 && !isNaN(parts[0]) && !isNaN(parts[1])) {
          cx = parseFloat(parts[0]);
          cy = parseFloat(parts[1]);
        }
      }
      return { cx, cy };
    }

    // Bind DOM elements and compute true local SVG bounding boxes
    const bindings = [];
    rigElements.forEach(elem => {
      let el = elem.id ? document.getElementById(elem.id) : null;
      if (!el && elem.id) {
        el = document.querySelector('[data-name*="' + elem.id + '"]');
      }
      if (!el) return;

      // Temporarily unhide element and any hidden SVG ancestors so getBBox() measures true geometry
      const hiddenNodes = [];
      let curr = el;
      while (curr && curr.tagName && curr.tagName.toLowerCase() !== 'svg') {
        if (curr.style && (curr.style.display === 'none' || getComputedStyle(curr).display === 'none')) {
          hiddenNodes.push({ node: curr, prev: curr.style.display });
          curr.style.display = 'inline';
        }
        curr = curr.parentElement;
      }

      let cx = 400, cy = 400;
      let bbox = { x: 0, y: 0, width: 0, height: 0 };
      try {
        if (typeof el.getBBox === 'function') {
          const b = el.getBBox();
          bbox = { x: b.x, y: b.y, width: b.width, height: b.height };
          let explicitPivot = '';
          for (const d of (elem.directives || [])) {
            if (d.params && d.params.pivot) {
              explicitPivot = d.params.pivot;
              break;
            }
          }
          const piv = resolvePivot(explicitPivot, bbox);
          cx = piv.cx;
          cy = piv.cy;
        }
      } catch (e) {}

      for (const h of hiddenNodes) {
        h.node.style.display = h.prev;
      }

      bindings.push({
        el,
        id: elem.id,
        label: elem.label || '',
        bbox,
        cx,
        cy,
        baseTransform: el.getAttribute('transform') || '',
        opacity: 1,
        swayAngle: 0,
        directives: (elem.directives || []).map(d => ({
          type: (d.type || '').toLowerCase().trim(),
          params: d.params || {},
          _angle: 0,
          _velocity: 0,
          _px: 0,
          _vx: 0,
          _py: 0,
          _vy: 0,
        })),
      });
    });
    const bindingById = new Map(bindings.map(b => [b.id, b]));

    // Zero-eval, CSP-safe boolean condition evaluator
    function resolveTokenValue(token, ctx) {
      const t = token.trim();
      if (t === 'true') return true;
      if (t === 'false') return false;
      const num = Number(t);
      if (t !== '' && !isNaN(num)) return num;
      if (t in ctx) return ctx[t];
      const lower = t.toLowerCase();
      for (const k of Object.keys(ctx)) {
        if (k.toLowerCase() === lower) return ctx[k];
      }
      return false;
    }

    function evalAtomicCondition(atomStr, ctx) {
      let s = atomStr.trim();
      while (s.startsWith('(') && s.endsWith(')')) {
        s = s.slice(1, -1).trim();
      }
      let negated = false;
      while (s.startsWith('!')) {
        negated = !negated;
        s = s.slice(1).trim();
      }
      const ops = ['>=', '<=', '===', '!==', '==', '!=', '>', '<'];
      for (const op of ops) {
        const idx = s.indexOf(op);
        if (idx !== -1) {
          const left = resolveTokenValue(s.slice(0, idx), ctx);
          const right = resolveTokenValue(s.slice(idx + op.length), ctx);
          let res = false;
          if (op === '>=') res = Number(left) >= Number(right);
          else if (op === '<=') res = Number(left) <= Number(right);
          else if (op === '>') res = Number(left) > Number(right);
          else if (op === '<') res = Number(left) < Number(right);
          else if (op === '==' || op === '===') res = left == right;
          else if (op === '!=' || op === '!==') res = left != right;
          return negated ? !res : res;
        }
      }
      const val = Boolean(resolveTokenValue(s, ctx));
      return negated ? !val : val;
    }

    function evalCondition(whenStr, ctx) {
      if (!whenStr || !whenStr.trim()) return true;
      const clean = whenStr
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .trim();

      const orParts = clean.split('||');
      for (const orPart of orParts) {
        const andParts = orPart.split('&&');
        let allTrue = true;
        for (const andPart of andParts) {
          if (!evalAtomicCondition(andPart, ctx)) {
            allTrue = false;
            break;
          }
        }
        if (allTrue) return true;
      }
      return false;
    }

    function getParamValue(name, ctx) {
      if (!name) return 0;
      const val = resolveTokenValue(name, ctx);
      return typeof val === 'number' ? val : (val ? 1 : 0);
    }

    // Sliders
    const sYaw = document.getElementById('slider-yaw');
    const sPitch = document.getElementById('slider-pitch');
    const sRoll = document.getElementById('slider-roll');
    const sSphere = document.getElementById('slider-sphere');
    const sFacing = document.getElementById('slider-facing');
    const sMouth = document.getElementById('slider-mouth');
    const sBlinkL = document.getElementById('slider-blink-l');
    const sBlinkR = document.getElementById('slider-blink-r');
    const sBrowL = document.getElementById('slider-brow-l');
    const sBrowR = document.getElementById('slider-brow-r');
    const sSmile = document.getElementById('slider-smile');
    const sFrown = document.getElementById('slider-frown');

    let prevYaw = 0, prevPitch = 0, prevRoll = 0;
    let velYaw = 0, velPitch = 0, velRoll = 0, velFacing = 0;
    let smoothBlinkL = 0, velBlinkL = 0, smoothBlinkR = 0, velBlinkR = 0;
    let lastTime = performance.now();
    const svgEl = document.querySelector('#avatar-mount svg');

    function classifyWidgetBindings25D(svg, bList) {
      if (!svg) return { isMechanical: false, forceSpherical: false };
      let headNode = null;
      for (const b of bList) {
        const lid = (b.id || '').toLowerCase();
        const llab = (b.label || '').toLowerCase();
        if (lid === 'head_group' || lid === 'layer_head' || lid === 'head' || llab.startsWith('head ') || llab.startsWith('head[') || llab.startsWith('head_group')) {
          headNode = b.el;
          break;
        }
      }
      if (!headNode) {
        headNode = svg.querySelector('#Head_Group, #layer_head, #Head');
      }
      const mechInfo = isMechanicalWidgetAvatar(svg, headNode);
      let headCenterCx = 400, headCenterCy = 300, headHalfWidth = 120, headHalfHeight = 140, headTopY = 160, headHeight = 280;
      let skullBaseEl = null;
      if (headNode && headNode !== svg) {
        try {
          skullBaseEl = headNode.querySelector('#Head_Base_Group, #Head, #head_base, #face_base, #ellipse7') || headNode;
          const hb = skullBaseEl.getBBox();
          if (hb && hb.width > 0) {
            headCenterCx = hb.x + hb.width / 2;
            headCenterCy = hb.y + hb.height / 2;
            headHalfWidth = Math.max(20, hb.width / 2);
            headHalfHeight = Math.max(25, hb.height / 2);
            headTopY = hb.y;
            headHeight = Math.max(40, hb.height);
          }
        } catch (e) {}
      }

      const pushAuto = (targetEl, metaLabel) => {
        if (!targetEl || bList.some(ex => ex.el === targetEl)) return;
        try {
          const cb = targetEl.getBBox();
          if (cb && (cb.width > 0 || cb.height > 0)) {
            const nb = {
              el: targetEl,
              id: targetEl.id || 'face_auto',
              label: (metaLabel || '').trim(),
              bbox: { x: cb.x, y: cb.y, width: cb.width, height: cb.height },
              cx: cb.x + cb.width / 2,
              cy: cb.y + cb.height / 2,
              baseTransform: targetEl.getAttribute('transform') || '',
              opacity: 1,
              swayAngle: 0,
              directives: [],
            };
            bList.push(nb);
            if (nb.id) bindingById.set(nb.id, nb);
          }
        } catch (e) {}
      };

      if (skullBaseEl && skullBaseEl !== headNode && skullBaseEl.children) {
        const innerCheekRe = /\b(cheek\s+warmth|cheeks?\s+blush|blush\s+oval|freckles?)\b/i;
        Array.from(skullBaseEl.children).forEach(sub => {
          if (!sub || typeof sub.getBBox !== 'function') return;
          const meta = (sub.id || '') + ' ' + (sub.getAttribute('inkscape:label') || '') + ' ' + (sub.getAttribute('data-name') || '');
          if (innerCheekRe.test(tokenizeWidgetMeta(meta))) pushAuto(sub, meta);
        });
      }

      if (headNode && headNode !== svg && headNode.children) {
        const faceSiblingRe = /\b(brows?|eyebrows?|nose|snout|muzzle|mouth|lips?|cheeks?|blush|freckles?|whiskers?|glasses|ears?|hair|forelock|crown|bangs?)\b/i;
        const splittableRe = /\b(brows?|eyebrows?|cheeks?|blush|ears?)\b/i;
        const wrapperRe = /\b(hair|bangs?|forelock|crown|brows?|eyebrows?|cheeks?)\b/i;
        Array.from(headNode.children).forEach(ch => {
          if (!ch || ch === skullBaseEl || bList.some(ex => ex.el === ch || ex.el.contains(ch))) return;
          const rawMeta = (ch.id || '') + ' ' + (ch.getAttribute('inkscape:label') || '') + ' ' + (ch.getAttribute('data-name') || '');
          const tokMeta = tokenizeWidgetMeta(rawMeta);
          if (bList.some(ex => ch.contains(ex.el))) {
            if (wrapperRe.test(tokMeta) && ch.children) {
              Array.from(ch.children).forEach(sub => {
                if (!sub || typeof sub.getBBox !== 'function') return;
                if (bList.some(ex => ex.el === sub || sub.contains(ex.el) || ex.el.contains(sub))) return;
                pushAuto(sub, rawMeta + ' ' + (sub.id || '') + ' ' + (sub.getAttribute('inkscape:label') || ''));
              });
            }
            return;
          }
          if (!faceSiblingRe.test(tokMeta)) return;
          if (ch.tagName && ch.tagName.toLowerCase() === 'g' && splittableRe.test(tokMeta) && ch.children && ch.children.length >= 2) {
            const subEls = Array.from(ch.children).filter(n => typeof n.getBBox === 'function');
            let hasL = false, hasR = false;
            subEls.forEach(sEl => {
              try {
                const sb = sEl.getBBox();
                if (sb && sb.width > 0) {
                  const sCx = sb.x + sb.width / 2;
                  if (sCx < headCenterCx - 4) hasL = true;
                  if (sCx > headCenterCx + 4) hasR = true;
                }
              } catch (e) {}
            });
            if (hasL && hasR) {
              subEls.forEach(sEl => pushAuto(sEl, rawMeta + ' ' + (sEl.id || '') + ' ' + (sEl.getAttribute('inkscape:label') || '')));
              return;
            }
          }
          pushAuto(ch, rawMeta);
        });
      }

      for (const b of bList) {
        const lid = (b.id || '').toLowerCase(), llab = (b.label || '').toLowerCase();
        b._isHeadRoot = Boolean(headNode && headNode !== svg && b.el === headNode) ||
          lid === 'head' || lid === 'layer_head' || lid === 'head_group' ||
          llab.startsWith('head ') || llab.startsWith('head[') || llab.startsWith('head_group');
        const hasFollow = b.directives.some(d => d.type === 'follow');
        b._isBodyRoot = !b._isHeadRoot && !hasFollow &&
          (lid === 'layer_body' || lid === 'body' || lid === 'body_group' || lid === 'torso' ||
            llab.startsWith('body ') || llab.startsWith('body[') || llab.startsWith('body_group'));
      }

      let bodyCenterCx = headCenterCx, bodyHalfWidth = Math.max(120, headHalfWidth * 1.45);
      let torsoEl = null;
      const bodyBinding = bList.find(b => b._isBodyRoot);
      const bodyNode = (bodyBinding && bodyBinding.el) || svg.querySelector('#Body_Group, #layer_body, #Body');
      if (bodyNode && bodyNode !== svg) {
        try {
          torsoEl = bodyNode.querySelector('#Body, #body, #torso') || bodyNode;
          const bb = torsoEl.getBBox();
          if (bb && bb.width > 0) {
            bodyCenterCx = bb.x + bb.width / 2;
            bodyHalfWidth = Math.max(60, bb.width / 2);
          }
          if (bodyNode.children) {
            Array.from(bodyNode.children).forEach(ch => {
              if (!ch || ch === torsoEl || bList.some(ex => ex.el === ch || ex.el.contains(ch) || ch.contains(ex.el))) return;
              const rawMeta = (ch.id || '') + ' ' + (ch.getAttribute('inkscape:label') || '') + ' ' + (ch.getAttribute('data-name') || '');
              if (/\b(neck|arms?)\b/.test(tokenizeWidgetMeta(rawMeta.toLowerCase()))) return;
              pushAuto(ch, rawMeta || 'body_detail');
            });
          }
        } catch (e) {}
      }

      const isMech = mechInfo.isMechanical && !mechInfo.forceSpherical;
      let visorEl = null, visorBBox = null;
      if (isMech && headNode && headNode !== svg) {
        if (skullBaseEl && skullBaseEl !== headNode) {
          try {
            visorEl = skullBaseEl.querySelector('[id*="Visor_Glass" i], [id*="Visor_Screen" i], [data-name*="Visor_Glass" i], [data-name*="Visor_Screen" i]');
            if (visorEl && typeof visorEl.getBBox === 'function') {
              const vb = visorEl.getBBox();
              if (vb && vb.width > 0 && vb.height > 0) visorBBox = vb;
            }
          } catch (e) {}
          if (!bList.some(ex => ex.el === skullBaseEl)) pushAuto(skullBaseEl, skullBaseEl.id || 'Head_Base_Group');
        }
        const exL = headNode.querySelector('[id*="Head_Side_Left" i], [data-name*="Head_Side_Left" i], [inkscape\\:label*="Head_Side_Left" i]');
        const exR = headNode.querySelector('[id*="Head_Side_Right" i], [data-name*="Head_Side_Right" i], [inkscape\\:label*="Head_Side_Right" i]');
        if (exL) pushAuto(exL, 'Head_Side_Left_Group');
        if (exR) pushAuto(exR, 'Head_Side_Right_Group');
        if ((!exL || !exR) && skullBaseEl && skullBaseEl !== headNode) {
          const headShape = skullBaseEl.querySelector('#Head, #head, path, rect, polygon') || (skullBaseEl.tagName.toLowerCase() !== 'g' ? skullBaseEl : null);
          const makeSide = (sid, sSign) => {
            if (!headShape) return;
            const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
            g.setAttribute('id', sid);
            g.setAttribute('style', 'display: none;');
            const cl = headShape.cloneNode(true);
            cl.removeAttribute('id');
            cl.setAttribute('fill', '#1e293b');
            cl.setAttribute('stroke', '#0f172a');
            cl.setAttribute('filter', 'none');
            g.appendChild(cl);
            const firstEar = headNode.querySelector('[id*="Ear_" i], [id*="ear_" i]');
            headNode.insertBefore(g, firstEar || skullBaseEl);
            const hb = skullBaseEl.getBBox();
            pushAuto(g, sid);
            const added = bList[bList.length - 1];
            if (added && added.el === g) {
              added._sideOffset = sSign;
              added._partRole = 'mech_head_side';
              added._mechSideMode = 'prism';
              added._scaleCx = headCenterCx;
              added._scaleCy = headCenterCy;
              if (hb && hb.width > 0) added.bbox = { x: hb.x, y: hb.y, width: hb.width, height: hb.height };
            }
          };
          try { if (!exL) makeSide('Head_Side_Left_Group', -1); if (!exR) makeSide('Head_Side_Right_Group', 1); } catch (e) {}
        }
      }

      const initLen = bList.length;
      for (let idx = 0; idx < initLen; idx++) {
        const b = bList[idx];
        const localCx = (b.bbox && b.bbox.width > 0) ? (b.bbox.x + b.bbox.width / 2) : b.cx;
        const localCy = (b.bbox && b.bbox.height > 0) ? (b.bbox.y + b.bbox.height / 2) : b.cy;
        const hc = resolveWidgetHeadCoords(b.el, localCx, localCy, svg, headNode);
        b._mirrorSign = hc.mirrorSign;
        b._headRx = headHalfWidth;
        b._headRy = headHalfHeight;
        b._bodyRx = bodyHalfWidth;
        b._followYaw = undefined;
        b._followPitch = undefined;
        b.directives.forEach(d => {
          if (d.type === 'follow') {
            const fy = parseFloat(d.params.yaw || '0'), fp = parseFloat(d.params.pitch || '0');
            if (!isNaN(fy)) b._followYaw = (b._followYaw || 0) + fy;
            if (!isNaN(fp)) b._followPitch = (b._followPitch || 0) + fp;
          }
        });
        const distDir = b.directives.find(d => d.type === 'dist' || d.type === 'distance' || d.type === 'parallax');
        b._distFactor = distDir ? (parseFloat(distDir.params.factor || '0') || 0) : 0;

        if (b._isHeadRoot) {
          b._partRole = 'head_root';
          b._sideOffset = 0;
          b._vertOffset = 0;
          const neckSocketY = headTopY + headHeight * 0.85;
          b._headSocketY = neckSocketY;
          b._neckLever = b.cy < neckSocketY ? Math.min(headHeight * 0.42, Math.max(0, (neckSocketY - b.cy) * 0.72)) : 0;
          continue;
        }
        b._sideOffset = Math.max(-1, Math.min(1, (hc.headSpaceCx - headCenterCx) / headHalfWidth));
        b._vertOffset = Math.max(-1, Math.min(1, (hc.headSpaceCy - headCenterCy) / headHalfHeight));
        b._bilateralWide = Boolean(b.bbox && b.bbox.width > headHalfWidth * 1.3 && Math.abs(b._sideOffset) < 0.2);
        if (b._bilateralWide) b._scaleCx = headCenterCx;

        if (!(headNode && headNode !== svg && headNode.contains(b.el))) {
          const extTok = tokenizeWidgetMeta(((b.id || '') + ' ' + (b.label || '')).toLowerCase());
          if (b._isBodyRoot) {
            b._partRole = 'body_root';
            b._scaleCx = bodyCenterCx;
            b._sideOffset = 0;
            continue;
          }
          if (bodyNode && bodyNode !== svg && bodyNode.contains(b.el)) {
            if (bList.some(pb => pb !== b && !pb._isBodyRoot && bodyNode.contains(pb.el) && pb.el.contains(b.el))) {
              b._partRole = 'other';
              continue;
            }
          }
          const isBehindTorso = Boolean(bodyNode && bodyNode !== svg && torsoEl && torsoEl !== bodyNode && torsoEl !== b.el && bodyNode.contains(b.el) && typeof b.el.compareDocumentPosition === 'function' && (b.el.compareDocumentPosition(torsoEl) & 4) !== 0);
          const hasSwayExt = b.directives.some(d => d.type === 'sway');
          if (/\b(back\s+hair|hair\s+back)\b/.test(extTok)) {
            b._partRole = 'outer_back_hair';
            b._isBackOfHead = true;
            b._scaleCx = headCenterCx;
            b._scaleCy = (b.bbox && b.bbox.height > 0) ? b.bbox.y : b.cy;
          } else if (/\bneck\b/.test(extTok) && !/\b(collar|necklace|tie|scarf)\b/.test(extTok)) {
            if (!isMech && !/\b(ring|pistons?|accessory)\b/.test(extTok)) {
              b._partRole = 'neck';
              b._headSocketY = headTopY + headHeight * 0.85;
              b._scaleCy = (b.bbox && b.bbox.height > 0) ? (b.bbox.y + b.bbox.height) : b.cy;
            } else {
              b._partRole = 'other';
            }
          } else if (/\btail\b/.test(extTok)) {
            b._partRole = 'body_tail';
            b._sideOffset = Math.max(-1, Math.min(1, (localCx - bodyCenterCx) / bodyHalfWidth));
          } else if (/\b(arms?|hands?|paws?|sleeves?|claws?)\b/.test(extTok)) {
            b._partRole = 'body_arm';
            b._sideOffset = Math.max(-1, Math.min(1, (localCx - bodyCenterCx) / bodyHalfWidth));
            if (hasSwayExt) { b._scaleCx = b.cx; b._scaleCy = b.cy; }
            else if (b.bbox && b.bbox.width > 0) { b._scaleCx = b._sideOffset < 0 ? b.bbox.x + b.bbox.width : b.bbox.x; b._scaleCy = b.bbox.y; }
          } else if (/\b(hood\s+back|back\s+hood|cape|cloak|wing|wings|backpack)\b/.test(extTok) || (isBehindTorso && !/\b(collar|chest|pebble|prop|badge|tie|scarf|necklace|bell|core)\b/.test(extTok))) {
            b._partRole = 'body_back';
            b._sideOffset = Math.max(-1, Math.min(1, (localCx - bodyCenterCx) / bodyHalfWidth));
          } else if (/\b(collar|chest|pebble|prop|badge|tie|scarf|necklace|bell|core)\b/.test(extTok)) {
            b._partRole = 'body_front';
            b._sideOffset = Math.max(-1, Math.min(1, (localCx - bodyCenterCx) / bodyHalfWidth));
          } else if (bodyNode && bodyNode !== svg && bodyNode.contains(b.el)) {
            b._partRole = 'body_detail';
            b._sideOffset = Math.max(-1, Math.min(1, (localCx - bodyCenterCx) / bodyHalfWidth));
          } else {
            b._partRole = 'other';
          }
          continue;
        }
        const interAnc = bList.filter(pb => pb !== b && !pb._isHeadRoot && headNode.contains(pb.el) && pb.el.contains(b.el));
        if (interAnc.length > 0) {
          const distParent = interAnc.find(pb => pb.directives.some(d => d.type === 'dist' || d.type === 'distance' || d.type === 'parallax'));
          const isMouthChild = /mouth/i.test(b.id || '') || /mouth/i.test(b.label || '');
          if (distParent && interAnc.length === 1 && !isMouthChild) {
            b._partRole = 'snout_sub';
            if (distParent.bbox && distParent.bbox.width > 0) {
              const dpCx = distParent.bbox.x + distParent.bbox.width / 2;
              const dpHalfW = Math.max(20, distParent.bbox.width / 2);
              b._sideOffset = Math.max(-1, Math.min(1, (localCx - dpCx) / dpHalfW));
            }
          } else {
            b._partRole = 'other';
          }
          continue;
        }
        const hasDist = Boolean(distDir);
        const hasSway = b.directives.some(d => d.type === 'sway');
        const tok = tokenizeWidgetMeta(((b.id || '') + ' ' + (b.label || '')).toLowerCase());
        const isHairLike = /\b(hair|bangs?|forelock|crown|ahoge|braids?|mane|ponytail|twintails?)\b/.test(tok);
        const isBackHair = /\b(back\s+hair|hair\s+back|behind)\b/.test(tok);
        const isFrontHair = /\b(crown|forelock|bangs?|front\s+hair|hair\s+front)\b/.test(tok);
        const isSideHair = /\b(side\s+hair|hair\s+side|side\s+lock|braids?|twintails?)\b/.test(tok);
        const isCrownHorn = /\b(horns?|antenna?e?|ahoge|top\s+accessory|cowlick|tuft)\b/.test(tok);
        const isEar = !isCrownHorn && /\bears?\b/.test(tok);
        const isNose = /\b(nose|snout|muzzle|beak)\b/.test(tok);
        const isMouth = /\b(mouth|lips?)\b/.test(tok);
        const isAmbient = /\b(sparkle|aura|halo)\b/.test(tok);

        if (isMech && skullBaseEl && b.el === skullBaseEl) {
          b._partRole = 'mech_head_base';
          b._scaleCx = headCenterCx; b._scaleCy = headCenterCy; b._sideOffset = 0;
        } else if (isMech && /\bhead\s+side\s+(left|right)\b/.test(tok)) {
          const sideSign = /\bleft\b/.test(tok) ? -1 : 1;
          b._partRole = 'mech_head_side'; b._sideOffset = sideSign;
          if (b.el.getAttribute && b.el.getAttribute('data-hinge') === 'vertical') {
            b._mechSideMode = 'hinged';
            b._scaleCx = headCenterCx + sideSign * headHalfWidth;
            b._scaleCy = headCenterCy;
          } else {
            b._mechSideMode = 'prism';
            b._scaleCx = headCenterCx;
            b._scaleCy = headCenterCy;
          }
        } else if (isBackHair) {
          b._partRole = 'back_hair';
          b._isBackOfHead = true;
          if (b._distFactor > 0) b._distFactor = -b._distFactor;
        }
        else if (isAmbient) b._partRole = 'other';
        else if ((hasDist && !isHairLike) || isNose) {
          b._partRole = 'face_dist';
          b.el.querySelectorAll('[id*="Nostril" i], [id*="nostril" i]').forEach(nEl => {
            if (bList.some(ex => ex.el === nEl)) return;
            try {
              const nb = nEl.getBBox();
              if (nb && nb.width > 0) {
                const nCx = nb.x + nb.width / 2, nCy = nb.y + nb.height / 2;
                const dpCx = b.bbox && b.bbox.width > 0 ? (b.bbox.x + b.bbox.width / 2) : headCenterCx;
                const dpHalfW = b.bbox && b.bbox.width > 0 ? Math.max(20, b.bbox.width / 2) : headHalfWidth;
                const subInfo = resolveWidgetHeadCoords(nEl, nCx, nCy, svg, headNode);
                bList.push({
                  el: nEl, id: nEl.id || 'nostril', label: nEl.id || 'nostril',
                  bbox: { x: nb.x, y: nb.y, width: nb.width, height: nb.height },
                  cx: nCx, cy: nCy, baseTransform: nEl.getAttribute('transform') || '',
                  opacity: 1, swayAngle: 0, directives: [],
                  _isHeadRoot: false, _headRx: headHalfWidth, _headRy: headHalfHeight,
                  _mirrorSign: subInfo.mirrorSign, _partRole: 'snout_sub', _distFactor: 0,
                  _sideOffset: Math.max(-1, Math.min(1, (nCx - dpCx) / dpHalfW)),
                  _vertOffset: Math.max(-1, Math.min(1, (subInfo.headSpaceCy - headCenterCy) / headHalfHeight)),
                });
              }
            } catch (e) {}
          });
        } else if (isFrontHair || (isHairLike && !isSideHair && !isCrownHorn && Math.abs(b._sideOffset || 0) < 0.38)) {
          const isWideHairDome = Boolean(b.bbox && b.bbox.width > headHalfWidth * 1.65 && Math.abs(b._sideOffset || 0) < 0.25);
          const isBangName = /\b(forelock|bangs?)\b/.test(tok);
          if (/\bcrown\b/.test(tok) || (!isBangName && isWideHairDome)) {
            b._partRole = 'hair_crown'; b._scaleCx = headCenterCx;
          } else {
            b._partRole = 'hair_front';
          }
        } else if (isSideHair) b._partRole = 'side_hair';
        else if (isEar) b._partRole = isMech ? 'mech_ear' : 'ear';
        else if (hasSway || isCrownHorn) b._partRole = 'ear_or_horn';
        else if (isMouth) b._partRole = 'face_mouth';
        else b._partRole = 'face_feature';

        if (isMech && visorBBox && (b._partRole === 'face_feature' || b._partRole === 'face_mouth' || b._partRole === 'face_dist')) {
          if (hc.headSpaceCx >= visorBBox.x - 8 && hc.headSpaceCx <= visorBBox.x + visorBBox.width + 8 &&
              hc.headSpaceCy >= visorBBox.y - 8 && hc.headSpaceCy <= visorBBox.y + visorBBox.height + 8) {
            b._inVisor = true;
          }
        }
      }

      // Dynamic clip wrappers for body decals, organic cheek blush, and robot visor elements.
      try {
        const svgNs = 'http://www.w3.org/2000/svg';
        const ensureDefs = () => {
          let defs = svg.querySelector('defs');
          if (!defs) { defs = document.createElementNS(svgNs, 'defs'); svg.insertBefore(defs, svg.firstChild); }
          return defs;
        };
        const collectClipT = (shape, stopAt) => {
          const parts = [];
          let cur = shape;
          while (cur) {
            const t = (cur.getAttribute && cur.getAttribute('transform') || '').trim();
            if (t) parts.unshift(t);
            if (cur === stopAt) break;
            cur = cur.parentElement || cur.parentNode;
          }
          return parts.join(' ');
        };
        const mkClip = (cid, src, shapeId) => {
          const defs = ensureDefs();
          if (!defs) return false;
          defs.querySelector('#' + cid)?.remove();
          const isGroup = src.tagName && src.tagName.toLowerCase() === 'g';
          const shapes = isGroup
            ? (typeof src.querySelectorAll === 'function' ? Array.from(src.querySelectorAll('path, rect, circle, ellipse, polygon, polyline')) : [])
            : [src];
          if (shapes.length === 0) return false;
          const cp = document.createElementNS(svgNs, 'clipPath');
          cp.setAttribute('id', cid); cp.setAttribute('clipPathUnits', 'userSpaceOnUse');
          shapes.forEach((shape, idx) => {
            const cl = shape.cloneNode(true);
            cl.removeAttribute('id'); cl.removeAttribute('filter'); cl.removeAttribute('style'); cl.removeAttribute('opacity'); cl.removeAttribute('class');
            const ct = collectClipT(shape, src);
            if (ct) cl.setAttribute('transform', ct); else cl.removeAttribute('transform');
            if (shapeId) {
              cl.setAttribute('class', 'svgtuber-w-visor-clip-shape');
              if (idx === 0) cl.setAttribute('id', shapeId);
              if (cl.dataset) cl.dataset.baseTransform = ct;
            }
            cp.appendChild(cl);
          });
          defs.appendChild(cp);
          return true;
        };
        const wrapEl = (el, cid, cls) => {
          const p = el.parentNode;
          if (!p || p.classList?.contains(cls)) return;
          const w = document.createElementNS(svgNs, 'g');
          w.setAttribute('class', cls); w.setAttribute('clip-path', 'url(#' + cid + ')');
          p.insertBefore(w, el); w.appendChild(el);
        };
        if (torsoEl && bodyNode && torsoEl !== bodyNode) {
          const dt = bList.filter(c => c._partRole === 'body_detail' && c.directives.length === 0 && c.el !== torsoEl && bodyNode.contains(c.el));
          if (dt.length > 0 && mkClip('svgtuber_w_body_clip', torsoEl)) { dt.forEach(c => wrapEl(c.el, 'svgtuber_w_body_clip', 'svgtuber-w-body-clip')); }
        }
        if (!isMech && skullBaseEl) {
          const hs = skullBaseEl.querySelector('#Head, #head, #ellipse7, path, ellipse') || (skullBaseEl.tagName.toLowerCase() !== 'g' ? skullBaseEl : null);
          const ct = bList.filter(c => c._partRole === 'face_feature' && /\b(cheek\s+warmth|blush)\b/.test(tokenizeWidgetMeta(((c.id || '') + ' ' + (c.label || '')).toLowerCase())));
          if (hs && ct.length > 0 && mkClip('svgtuber_w_head_clip', hs)) { ct.forEach(c => wrapEl(c.el, 'svgtuber_w_head_clip', 'svgtuber-w-head-clip')); }
        }
        if (isMech && visorEl) {
          const vt = bList.filter(c => c._inVisor);
          if (vt.length > 0 && mkClip('svgtuber_w_visor_clip', visorEl, 'svgtuber_w_visor_clip_shape')) { vt.forEach(c => wrapEl(c.el, 'svgtuber_w_visor_clip', 'svgtuber-w-visor-clip')); }
        }
      } catch (e) {}
      return mechInfo;
    }

    const widgetAvatarGeom = classifyWidgetBindings25D(svgEl, bindings);
    const defaultSphereWrap = 0.85;
    state.sphereWrap = defaultSphereWrap;
    if (sSphere) {
      sSphere.value = String(defaultSphereWrap);
      document.getElementById('val-sphere').innerText = Math.round(defaultSphereWrap * 100) + '%%';
    }

    function isWidgetRobotEye(openGroup, scleraEl, hasLid) {
      const gm = (openGroup.id || '') + ' ' + (openGroup.getAttribute('inkscape:label') || '') + ' ' + (openGroup.getAttribute('data-name') || '');
      if (/eye_round|no_spherical|lens_eye|spherical\s*:\s*false/i.test(gm)) return true;
      if (hasLid) return false;
      const titleText = tokenizeWidgetMeta((svgEl.querySelector('title')?.textContent || '') + ' ' + (svgEl.getAttribute('sodipodi:docname') || ''));
      if (/\b(robot|mech|mecha|cyber|droid|android|crt)\b/i.test(titleText)) return true;
      if (svgEl.querySelector('[id*="Visor" i], [id*="Faceplate" i], [id*="Chassis" i], [id*="Neck_Pistons" i], [id*="Chest_Core" i]')) return true;
      const raw = (scleraEl.getAttribute('fill') || getComputedStyle(scleraEl).fill || '').trim().toLowerCase();
      const hex6 = raw.match(/^#([0-9a-f]{6})$/i);
      const rgbm = raw.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
      if (hex6) {
        const r = parseInt(hex6[1].slice(0, 2), 16), g = parseInt(hex6[1].slice(2, 4), 16), b = parseInt(hex6[1].slice(4, 6), 16);
        return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255 < 0.28;
      }
      if (rgbm) {
        return (0.2126 * (+rgbm[1]) + 0.7152 * (+rgbm[2]) + 0.0722 * (+rgbm[3])) / 255 < 0.28;
      }
      return false;
    }

    function applyWidgetSphericalEye(eye, c, smile) {
      if (!eye) return;
      const q = Math.max(0, Math.min(1, (smile - 0.15) * 0.45));
      if (Math.abs(c - eye.lastC) < 0.0004 && Math.abs(q - eye.lastQ) < 0.0004) return;
      eye.lastC = c;
      eye.lastQ = q;
      const { side, bx, by, bw, bh } = eye;
      const dir = side === 'left' ? 1 : -1;
      const bulge = Math.sin(Math.PI * c) * (bw * 0.018);
      const xO = (side === 'left' ? bx : bx + bw) - dir * bulge;
      const xI = (side === 'left' ? bx + bw : bx) + dir * bulge * 0.5;
      const W = Math.abs(xI - xO);
      const yEqBase = by + bh * 0.548;
      const yO = yEqBase + bh * 0.042 * c - bh * 0.02 * q;
      const yI = by + bh * 0.535 + bh * 0.015 * c - bh * 0.015 * q;
      const yEq = 0.5 * (yO + yI);
      const yBotOpen = by + bh;
      const yClosed = yEq + (yBotOpen - yEqBase) * 0.68;
      const sqLift = q * (yBotOpen - yEqBase) * 0.42;
      const yLow = yBotOpen - sqLift - Math.pow(c, 2.0) * Math.max(0, yBotOpen - sqLift - yClosed);
      const phi0 = 48 * Math.PI / 180, phi1 = -48 * Math.PI / 180;
      const phi = phi0 + (phi1 - phi0) * c;
      const u = (Math.sin(phi0) - Math.sin(phi)) / (Math.sin(phi0) - Math.sin(phi1));
      const yLashOpen = eye.lashEl ? by + bh * 0.115 : by + bh * 0.02;
      const yUpBot = Math.min(yLow, yLashOpen + (yLow - yLashOpen) * u);
      const thick = Math.max(3.5, bh * 0.155) * (1 - 0.28 * c);
      const yApTop = Math.min(yLow, eye.lashEl ? yUpBot - thick * 0.42 : yUpBot);
      const dyLow = (4 / 3) * (yLow - yEq), dyUpBot = (4 / 3) * (yUpBot - yEq), dyAp = (4 / 3) * (yApTop - yEq);
      const hO = 0.13 + 0.12 * c, hI = 0.87 - 0.13 * c;
      const xC1 = xO + dir * hO * W, xC2 = xO + dir * hI * W;
      const f = n => n.toFixed(2);
      const apD = 'M' + f(xO) + ' ' + f(yO) + ' C' + f(xC1) + ' ' + f(yO + dyAp * 0.96) + ' ' + f(xC2) + ' ' + f(yI + dyAp * 1.02) + ' ' + f(xI) + ' ' + f(yI) + ' C' + f(xC2) + ' ' + f(yI + dyLow * 1.02) + ' ' + f(xC1) + ' ' + f(yO + dyLow * 0.96) + ' ' + f(xO) + ' ' + f(yO) + ' Z';
      const lidD = 'M' + f(xO - dir * (bw * 0.015)) + ' ' + f(yO + 0.4) + ' C' + f(xC1) + ' ' + f(yO + dyUpBot * 0.96) + ' ' + f(xC2) + ' ' + f(yI + dyUpBot * 1.02) + ' ' + f(xI + dir * (bw * 0.01)) + ' ' + f(yI);
      eye.clipPath.setAttribute('d', apD);
      if (eye.scleraPath) eye.scleraPath.setAttribute('d', apD);
      if (eye.lashEl) {
        const xLO = xO - dir * (bw * 0.045), xLI = xI + dir * (bw * 0.015);
        const dyTop = (4 / 3) * ((yUpBot - thick) - yEq);
        eye.lashEl.setAttribute('d', 'M' + f(xLO) + ' ' + f(yO + 0.5 - 1.2 * c) + ' C' + f(xC1) + ' ' + f(yO + dyTop * 0.96) + ' ' + f(xC2) + ' ' + f(yI + dyTop * 1.02) + ' ' + f(xLI) + ' ' + f(yI - 0.4) + ' C' + f(xC2) + ' ' + f(yI + dyUpBot * 1.02) + ' ' + f(xC1) + ' ' + f(yO + dyUpBot * 0.96) + ' ' + f(xO - dir * (bw * 0.016)) + ' ' + f(yO + 0.9) + ' Z');
      }
      if (eye.lidStrokeEl) eye.lidStrokeEl.setAttribute('d', lidD);
      if (eye.autoLidStrokeEl) eye.autoLidStrokeEl.setAttribute('d', lidD);
      if (eye.shadowEl) {
        const ySh = Math.min(yLow, yUpBot + bh * 0.14 * (1 - 0.45 * c));
        const dySh = (4 / 3) * (ySh - yEq);
        eye.shadowEl.setAttribute('d', 'M' + f(xO) + ' ' + f(yO) + ' C' + f(xC1) + ' ' + f(yO + dyAp * 0.96) + ' ' + f(xC2) + ' ' + f(yI + dyAp * 1.02) + ' ' + f(xI) + ' ' + f(yI) + ' C' + f(xC2) + ' ' + f(yI + dySh * 1.02) + ' ' + f(xC1) + ' ' + f(yO + dySh * 0.96) + ' ' + f(xO) + ' ' + f(yO) + ' Z');
      }
      if (eye.creaseEl) {
        const yCE = by - bh * 0.13 + bh * 0.54 * c;
        const yCA = (yUpBot - thick) - bh * (0.21 - 0.12 * c);
        const dyC = (4 / 3) * (yCA - yCE);
        eye.creaseEl.setAttribute('d', 'M' + f(xO + dir * 0.09 * W) + ' ' + f(yCE) + ' C' + f(xO + dir * 0.30 * W) + ' ' + f(yCE + dyC) + ' ' + f(xO + dir * 0.68 * W) + ' ' + f(yCE + dyC) + ' ' + f(xI - dir * 0.06 * W) + ' ' + f(yCE + 0.6));
      }
      if (eye.bottomLidEl) {
        const yBE = yLow - bh * 0.04 * (1 - c);
        const dyB = (4 / 3) * (yLow + 0.8 - yBE);
        eye.bottomLidEl.setAttribute('d', 'M' + f(xO + dir * 0.18 * W) + ' ' + f(yBE) + ' C' + f(xO + dir * 0.38 * W) + ' ' + f(yBE + dyB) + ' ' + f(xO + dir * 0.64 * W) + ' ' + f(yBE + dyB) + ' ' + f(xI - dir * 0.15 * W) + ' ' + f(yBE - 1.2));
      }
    }

    function bindWidgetSphericalEye(side, openId, closedId) {
      if (!svgEl) return null;
      const openGroup = svgEl.querySelector('#' + openId) || svgEl.querySelector('[id*="' + openId + '" i]') || svgEl.querySelector('[id*="eye_open_' + side + '" i]');
      const closedGroup = svgEl.querySelector('#' + closedId) || svgEl.querySelector('[id*="' + closedId + '" i]') || svgEl.querySelector('[id*="eye_closed_' + side + '" i]');
      if (!openGroup) return null;
      const pupilGroup = openGroup.querySelector('[id*="Pupil" i], [id*="Iris" i]');
      if (!pupilGroup) return null;
      let scleraEl = null, lashEl = null, lidStrokeEl = null, shadowEl = null, creaseEl = null, bottomLidEl = null;
      Array.from(openGroup.children).forEach(ch => {
        if (ch === pupilGroup || ch.contains(pupilGroup)) return;
        const tag = ch.tagName.toLowerCase();
        const idm = (ch.id || '') + ' ' + (ch.getAttribute('inkscape:label') || '') + ' ' + (ch.getAttribute('data-name') || '');
        if (tag === 'path' && /eyelash_top|lash_top|upper_lash/i.test(idm)) lashEl = ch;
        else if (tag === 'path' && /eyelid_top|upper_lid/i.test(idm)) lidStrokeEl = ch;
        else if (tag === 'path' && /eye_shadow|sclera_shadow/i.test(idm)) shadowEl = ch;
        else if (tag === 'path' && /lid_crease|eye_crease/i.test(idm)) creaseEl = ch;
        else if (tag === 'path' && /eyelid_bottom|lower_lid/i.test(idm)) bottomLidEl = ch;
        else if (!scleraEl && (tag === 'path' || tag === 'circle' || tag === 'ellipse') && (ch.getAttribute('fill') || '').toLowerCase() !== 'none') scleraEl = ch;
      });
      if (!scleraEl || isWidgetRobotEye(openGroup, scleraEl, Boolean(lashEl || lidStrokeEl))) return null;
      const sb = scleraEl.getBBox();
      if (sb.width < 12 || sb.height < 8) return null;
      const svgNs = 'http://www.w3.org/2000/svg';
      let defs = svgEl.querySelector('defs');
      if (!defs) { defs = document.createElementNS(svgNs, 'defs'); svgEl.insertBefore(defs, svgEl.firstChild); }
      const clipId = 'widget_eye_clip_' + side;
      const clipEl = document.createElementNS(svgNs, 'clipPath');
      clipEl.setAttribute('id', clipId);
      const clipPath = document.createElementNS(svgNs, 'path');
      clipEl.appendChild(clipPath);
      defs.appendChild(clipEl);
      let scleraPath = scleraEl.tagName.toLowerCase() === 'path' ? scleraEl : null;
      if (!scleraPath) {
        scleraPath = document.createElementNS(svgNs, 'path');
        ['class', 'fill', 'stroke', 'stroke-width', 'stroke-linejoin', 'opacity'].forEach(a => {
          const v = scleraEl.getAttribute(a);
          if (v !== null) scleraPath.setAttribute(a, v);
        });
        openGroup.insertBefore(scleraPath, scleraEl);
        scleraEl.style.display = 'none';
      }
      const wrap = document.createElementNS(svgNs, 'g');
      wrap.setAttribute('clip-path', 'url(#' + clipId + ')');
      openGroup.insertBefore(wrap, pupilGroup);
      if (shadowEl) wrap.appendChild(shadowEl);
      wrap.appendChild(pupilGroup);
      if (lidStrokeEl && lidStrokeEl.parentElement === openGroup) openGroup.appendChild(lidStrokeEl);
      let autoLidStrokeEl = null;
      if (!lashEl && !lidStrokeEl) {
        autoLidStrokeEl = document.createElementNS(svgNs, 'path');
        autoLidStrokeEl.setAttribute('fill', 'none');
        autoLidStrokeEl.setAttribute('stroke', scleraEl.getAttribute('stroke') || '#1e1b4b');
        autoLidStrokeEl.setAttribute('stroke-width', String(Math.max(2.6, (parseFloat(scleraEl.getAttribute('stroke-width') || '3') || 3) * 1.18)));
        autoLidStrokeEl.setAttribute('stroke-linecap', 'round');
        openGroup.appendChild(autoLidStrokeEl);
      }
      const eye = {
        side, bx: sb.x, by: sb.y, bw: sb.width, bh: sb.height,
        openGroup, closedGroup, clipPath, scleraPath,
        lashEl, lidStrokeEl, autoLidStrokeEl, shadowEl, creaseEl, bottomLidEl,
        lastC: -1, lastQ: -1,
      };
      applyWidgetSphericalEye(eye, 0, 0);
      return eye;
    }

    const sphericalEyeL = bindWidgetSphericalEye('left', 'Eye_Open_Left_Group', 'Eye_Closed_Left_Group');
    const sphericalEyeR = bindWidgetSphericalEye('right', 'Eye_Open_Right_Group', 'Eye_Closed_Right_Group');

    function stepCritDamped(cur, vel, target, omega, dt) {
      const e = Math.exp(-omega * dt);
      const err = cur - target;
      const c = vel + omega * err;
      return { pos: target + (err + c * dt) * e, vel: (vel - c * omega * dt) * e };
    }

    function stepSpring(cur, vel, target, omega, zeta, dt) {
      const z = Math.max(0.75, Math.min(0.96, zeta));
      const wd = omega * Math.sqrt(1 - z * z);
      const e = Math.exp(-z * omega * dt);
      const err = cur - target;
      const c2 = (vel + z * omega * err) / wd;
      const C = Math.cos(wd * dt), S = Math.sin(wd * dt);
      return {
        pos: target + e * (err * C + c2 * S),
        vel: e * ((c2 * wd - z * omega * err) * C - (err * wd + z * omega * c2) * S)
      };
    }

    function animateLoop(now) {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      // Critically-damped ease-in-out interpolation when hovering over the stage
      if (state.hoveringStage) {
        const syStep = stepCritDamped(state.yaw, velYaw, state.targetYaw, 16, dt);
        const spStep = stepCritDamped(state.pitch, velPitch, state.targetPitch, 16, dt);
        const srStep = stepCritDamped(state.roll, velRoll, state.targetRoll, 16, dt);
        state.yaw = syStep.pos; velYaw = syStep.vel;
        state.pitch = spStep.pos; velPitch = spStep.vel;
        state.roll = srStep.pos; velRoll = srStep.vel;
        sYaw.value = state.yaw.toFixed(1);
        sPitch.value = state.pitch.toFixed(1);
        sRoll.value = state.roll.toFixed(1);
        document.getElementById('val-yaw').innerText = Math.round(state.yaw) + '\u00B0';
        document.getElementById('val-pitch').innerText = Math.round(state.pitch) + '\u00B0';
        document.getElementById('val-roll').innerText = Math.round(state.roll) + '\u00B0';
      } else {
        velYaw = velPitch = velRoll = 0;
      }

      // Voice simulation envelope (smooth multi-harmonic syllable cadence)
      if (state.isTalking) {
        const w1 = Math.sin(now * 0.011);
        const w2 = Math.sin(now * 0.023 + 1.2);
        const w3 = Math.cos(now * 0.0045);
        const syllable = Math.max(0, (w1 * 0.5 + w2 * 0.5) * (w3 > -0.35 ? 1 : 0));
        state.mouthOpen = Math.min(1, Math.max(0, 0.12 + syllable * 0.85));
        state.audioVolume = state.mouthOpen;
        sMouth.value = state.mouthOpen.toFixed(2);
        document.getElementById('val-mouth').innerText = Math.round(state.mouthOpen * 100) + '%%';
      } else {
        state.audioVolume = state.mouthOpen * 0.5;
      }

      const sfStep = stepCritDamped(state.facingYaw, velFacing, state.targetFacingYaw, 18, dt);
      state.facingYaw = sfStep.pos; velFacing = sfStep.vel;

      const deltaYaw = (state.yaw + state.facingYaw * 0.35) - prevYaw;
      const deltaPitch = state.pitch - prevPitch;
      const deltaRoll = state.roll - prevRoll;
      prevYaw = state.yaw + state.facingYaw * 0.35;
      prevPitch = state.pitch;
      prevRoll = state.roll;

      const sphereAmt = state.sphereWrap !== undefined ? state.sphereWrap : defaultSphereWrap;
      const effFacing = sphereAmt > 0 ? state.facingYaw : 0;
      const perspYaw = sphereAmt > 0 ? (softArcDeg(effFacing, 35) + softArcDeg(state.yaw, 34)) : state.yaw;
      const followYaw = state.yaw + effFacing * 0.22;
      const bodyYaw = effFacing * 0.78 + state.yaw * 0.22;
      const dPhiVis = (softArcDeg(softArcDeg(perspYaw, 38) * 0.78 * sphereAmt, 38) * Math.PI) / 180;
      const sinDPhiVis = Math.sin(dPhiVis);
      const visorClipShapes = svgEl ? svgEl.querySelectorAll('#svgtuber_w_visor_clip_shape, .svgtuber-w-visor-clip-shape') : [];

      const blStep = stepCritDamped(smoothBlinkL, velBlinkL, state.blinkL, 42, dt);
      const brStep = stepCritDamped(smoothBlinkR, velBlinkR, state.blinkR, 42, dt);
      smoothBlinkL = Math.max(0, Math.min(1, blStep.pos)); velBlinkL = blStep.vel;
      smoothBlinkR = Math.max(0, Math.min(1, brStep.pos)); velBlinkR = brStep.vel;

      const isMouthOpen = state.mouthOpen > 0.08;
      const isSmiling = state.smile > 0.45;
      const isFrowning = state.frown > 0.45 && !isSmiling && !isMouthOpen;
      const isBlinkL = smoothBlinkL > (sphericalEyeL ? 0.93 : 0.42);
      const isBlinkR = smoothBlinkR > (sphericalEyeR ? 0.93 : 0.42);

      const evalCtx = {
        ...activeExpressions,
        blinkL: state.blinkL,
        blinkR: state.blinkR,
        mouthOpen: state.mouthOpen,
        smile: state.smile,
        frown: state.frown,
        headYaw: state.yaw,
        headPitch: state.pitch,
        headRoll: state.roll,
        eyeX: state.yaw / 25,
        eyeY: state.pitch / 20,
        eyeLookX: state.yaw / 25,
        eyeLookY: state.pitch / 20,
        browL: state.browL,
        browR: state.browR,
        browOuterUpLeft: state.browL,
        browOuterUpRight: state.browR,
        browUp: (state.browL + state.browR) / 2,
        browInnerUp: (state.browL + state.browR) / 2,
        isMouthOpen,
        isSmiling,
        isFrowning,
        isBlinking: isBlinkL,
        isBlinkL,
        isBlinkR,
        speaking: state.mouthOpen > 0.12,
        isSpeaking: state.mouthOpen > 0.12,
      };

      const stepRatio = dt * 60;
      const arcYaw = softArcDeg(followYaw, 38);
      const arcPitch = softArcDeg(state.pitch, 30);

      const headRootBinding = bindings.find(cand => cand._isHeadRoot) || null;
      const bodyRootBinding = bindings.find(cand => cand._isBodyRoot || (!cand._isHeadRoot && /^(layer_body|body|body_group|torso)$/i.test((cand.id || '').trim()))) || null;

      for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < bindings.length; i++) {
        const b = bindings[i];
        const isRootPass = b === headRootBinding || b === bodyRootBinding;
        if ((pass === 0) !== isRootPass) continue;

        const el = b.el;
        const mSign = b._mirrorSign || 1;
        let tx = 0, ty = 0, rot = 0, sx = 1, sy = 1, skewX = 0, skewY = 0;
        let tipSwaySkewX = 0;
        let cx = b.cx, cy = b.cy;
        let isVisible = true;
        let hasFade = false;
        let perspApplied = false;
        b.swayAngle = 0;

        if (b._isBodyRoot) {
          tx += arcYaw * 0.16;
          ty += arcPitch * 0.08;
          rot += state.roll * 0.14;
        }

        const autoPersp = compute25DPerspective(b, perspYaw, state.pitch, sphereAmt, bodyYaw, arcYaw, arcPitch);

        for (let j = 0; j < b.directives.length; j++) {
          const d = b.directives[j];
          const type = d.type;
          const p = d.params;

          if (p.pivot) {
            const piv = resolvePivot(p.pivot, b.bbox);
            cx = piv.cx;
            cy = piv.cy;
          }

          if (type === 'show') {
            if (!evalCondition(p.when || 'true', evalCtx)) {
              isVisible = false;
            }
          } else if (type === 'hide') {
            if (evalCondition(p.when || 'false', evalCtx)) {
              isVisible = false;
            }
          } else if (type === 'fade' || type === 'opacity') {
            hasFade = true;
            const cond = p.when ? evalCondition(p.when, evalCtx) : (getParamValue(p.param, evalCtx) > 0.4);
            const fromOp = parseFloat(p.from || '0');
            const toOp = parseFloat(p.to || '1');
            const targetOp = cond ? toOp : fromOp;
            const speed = parseFloat(p.speed || '10');
            b.opacity += (targetOp - b.opacity) * Math.min(1, dt * speed);
          } else if (type === 'follow') {
            const yawF = parseFloat(p.yaw || '0');
            const pitchF = parseFloat(p.pitch || '0');
            const rollF = parseFloat(p.roll || '0');
            tx += arcYaw * (yawF / 15);
            ty += arcPitch * (pitchF / 15);
            const rollDeg = state.roll * (rollF / 10);
            rot += rollDeg;
            if (b._isHeadRoot && b._neckLever && b._neckLever > 0 && Math.abs(rollDeg) > 0.01) {
              const rRad = (rollDeg * Math.PI) / 180;
              tx += Math.sin(rRad) * b._neckLever;
              ty += (1 - Math.cos(rRad)) * b._neckLever * 0.45;
            }
          } else if (type === 'dist' || type === 'distance' || type === 'parallax') {
            const rawFactor = parseFloat(p.factor || '0');
            const factor = (b._isBackOfHead && rawFactor > 0) ? -rawFactor : rawFactor;
            tx += arcYaw * factor * 2.2;
            ty += arcPitch * factor * 1.6;
          } else if (type === 'perspective' || type === 'persp' || type === '25d') {
            perspApplied = true;
            if (p.enabled !== 'false' && p.off !== 'true') {
              const fVal = parseFloat(p.foreshorten || p.factor || '0.52');
              const yawRad = Math.max(-0.55, Math.min(0.55, (arcYaw * Math.PI) / 180));
              const pitchRad = Math.max(-0.42, Math.min(0.42, (arcPitch * Math.PI) / 180));
              sx *= 1 - (1 - Math.cos(yawRad)) * fVal;
              sy *= 1 - (1 - Math.cos(pitchRad)) * (fVal * 0.65);
            }
          } else if (type === 'skew') {
            const hasExplicitAxis = Boolean(p.x || p.y);
            const px = p.x ? getParamValue(p.x, evalCtx) : (hasExplicitAxis ? 0 : (arcYaw / 25));
            const py = p.y ? getParamValue(p.y, evalCtx) : (hasExplicitAxis ? 0 : (arcPitch / 20));
            const rangeX = parseFloat(p.rangex || p.skewx || p.range || '5');
            const rangeY = parseFloat(p.rangey || p.skewy || p.range || '0');
            skewX += px * rangeX;
            skewY += py * rangeY;
          } else if (type === 'move') {
            const hasExplicitAxis = Boolean(p.x || p.y);
            const px = p.x ? getParamValue(p.x, evalCtx) : (hasExplicitAxis ? 0 : (state.yaw / 25));
            const py = p.y ? getParamValue(p.y, evalCtx) : (hasExplicitAxis ? 0 : (state.pitch / 20));
            const rangeX = parseFloat(p.rangex || p.range || '6');
            const rangeY = parseFloat(p.rangey || p.range || '6');
            tx += px * rangeX;
            ty += py * rangeY;
          } else if (type === 'rotate') {
            const pVal = getParamValue(p.param || p.target || p.source, evalCtx);
            if (p.from !== undefined && p.to !== undefined) {
              const fromA = parseFloat(p.from || '0');
              const toA = parseFloat(p.to || '0');
              rot += fromA + (toA - fromA) * pVal;
            } else {
              const range = parseFloat(p.range || p.deg || p.angle || '12');
              rot += pVal * range;
            }
          } else if (type === 'scale') {
            if (p.param) {
              const val = getParamValue(p.param, evalCtx);
              if (p.from !== undefined && p.to !== undefined) {
                const fromV = parseFloat(p.from);
                const toV = parseFloat(p.to);
                const cur = fromV + (toV - fromV) * val;
                sy *= cur;
                sx *= 1 + (cur - 1) * 0.35;
              } else {
                sx *= 1 + val * parseFloat(p.x || '0.2');
                sy *= 1 + val * parseFloat(p.y || '0.8');
              }
            } else {
              const px = p.x ? getParamValue(p.x, evalCtx) : null;
              const py = p.y ? getParamValue(p.y, evalCtx) : null;
              const fromX = parseFloat(p.fromx || p.from || '1.0');
              const toX = parseFloat(p.tox || p.to || '1.0');
              const fromY = parseFloat(p.fromy || p.from || '1.0');
              const toY = parseFloat(p.toy || p.to || '1.0');
              if (px !== null && !isNaN(px)) sx *= fromX + (toX - fromX) * px;
              if (py !== null && !isNaN(py)) sy *= fromY + (toY - fromY) * py;
            }
          } else if (type === 'idle' || type === 'breathe') {
            const breathe = parseFloat(p.breathe || '0.02');
            const periodMs = (parseFloat(p.period || '3.8') || 3.8) * 1000;
            const phase = ((now %% periodMs) / periodMs) * 2 * Math.PI;
            sy *= 1.0 + Math.sin(phase) * breathe;
          } else if (type === 'bounce') {
            const height = parseFloat(p.height || p.y || '6');
            const squash = parseFloat(p.squash || '0.03');
            const vol = state.audioVolume;
            if (vol > 0.08) {
              const speed = parseFloat(p.speed || '15');
              const hop = Math.abs(Math.sin(now * speed * 0.001));
              ty += -hop * height * vol;
              if (squash > 0) {
                sy *= 1.0 + hop * squash * vol;
                sx *= 1.0 - hop * squash * 0.5 * vol;
              }
            }
          } else if (type === 'physics' || type === 'spring') {
            const stiffness = parseFloat(p.stiffness || '0.18');
            const damping = parseFloat(p.damping || '0.84');
            const mass = Math.max(0.2, parseFloat(p.mass || '0.6'));
            const omega = 6.0 + Math.sqrt(Math.max(0.02, stiffness)) * 17.5;
            const sxStep = stepSpring(d._px, d._vx - deltaYaw * mass * 2.4, 0, omega, damping, dt);
            const syStep = stepSpring(d._py, d._vy - deltaPitch * mass * 2.0, 0, omega, damping, dt);
            d._px = softArcDeg(sxStep.pos, 10); d._vx = sxStep.vel;
            d._py = softArcDeg(syStep.pos, 10); d._vy = syStep.vel;
            tx += d._px;
            ty += d._py;
          } else if (type === 'sway') {
            const range = parseFloat(p.range || '10');
            const stiffness = parseFloat(p.stiffness || '0.20');
            const damping = parseFloat(p.damping || '0.84');
            const wind = parseFloat(p.wind || '0.04');
            const maxSway = Math.max(1.5, Math.abs(range) * 1.25);

            let targetAngle = -(state.roll / 15.0) * range * 0.55 + (arcYaw / 28.0) * (range * 0.30);
            const phase = cx * 0.05 + cy * 0.02;
            targetAngle += Math.sin(now * 0.0022 + phase) * wind * range;
            targetAngle = softArcDeg(targetAngle, maxSway);

            const omega = 6.0 + Math.sqrt(Math.max(0.02, stiffness)) * 17.5;
            const impulse = (-deltaYaw * 3.6 - deltaRoll * 2.8) * (Math.abs(range) / 10.0);
            const swStep = stepSpring(d._angle, d._velocity + impulse, targetAngle, omega, damping, dt);
            d._angle = softArcDeg(swStep.pos, maxSway);
            d._velocity = swStep.vel;
            if (b._partRole === 'outer_back_hair' && headRootBinding) {
              tipSwaySkewX += -d._angle * 0.65;
            } else {
              rot += d._angle;
            }
            b.swayAngle += d._angle;
          } else if (type === 'chain') {
            const parentId = (p.parent || '').replace(/^#/, '').trim();
            let parentBinding = parentId ? bindingById.get(parentId) : null;
            if (!parentBinding && b.el.parentElement && b.el.parentElement.id) {
              parentBinding = bindingById.get(b.el.parentElement.id) || null;
            }
            if (!parentBinding && i > 0) {
              parentBinding = bindings[i - 1];
            }
            const factor = parseFloat(p.factor || p.amp || '0.75');
            const maxChain = parseFloat(p.range || p.max || '16');
            const targetWhip = softArcDeg((parentBinding ? parentBinding.swayAngle : 0) * factor, maxChain);
            const chainStiff = parseFloat(p.stiffness || '0.20');
            const chainDamp = parseFloat(p.damping || '0.84');
            const omega = 6.0 + Math.sqrt(Math.max(0.02, chainStiff)) * 17.5;
            const whipImpulse = (-deltaYaw * 1.6 - deltaRoll * 1.2) * parseFloat(p.whip || '0.20');
            const chStep = stepSpring(d._angle, d._velocity + whipImpulse, targetWhip, omega, chainDamp, dt);
            d._angle = softArcDeg(chStep.pos, maxChain);
            d._velocity = chStep.vel;
            rot += d._angle;
            b.swayAngle += d._angle;
          }
        }

        if (!perspApplied) {
          tx += autoPersp.extraTx;
          ty += autoPersp.extraTy;
          sx *= autoPersp.sx;
          sy *= autoPersp.sy;
          skewX += autoPersp.skewX;
          skewY += autoPersp.skewY;
        }

        let rotCx = cx, rotCy = cy;
        let scaleCx = b._scaleCx !== undefined ? b._scaleCx : cx;
        let scaleCy = b._scaleCy !== undefined ? b._scaleCy : cy;

        if (b._partRole === 'outer_back_hair' && headRootBinding) {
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
          if (sphereAmt > 0) {
            const dPhi = (softArcDeg(softArcDeg(perspYaw, 38) * 0.78 * sphereAmt, 38) * Math.PI) / 180;
            const dTheta = (softArcDeg(softArcDeg(state.pitch, 30) * 0.68 * sphereAmt, 30) * Math.PI) / 180;
            tx += -Math.sin(dPhi) * (b._headRx || 120) * 0.12;
            ty += -Math.sin(dTheta) * (b._headRy || 145) * 0.10;
            sx *= 1 - (1 - Math.cos(dPhi)) * 0.14;
          }
        } else if (b._partRole === 'neck' && headRootBinding && (!widgetAvatarGeom.isMechanical || widgetAvatarGeom.forceSpherical)) {
          tx = 0; ty = 0; rot = 0;
          const socketY = b._headSocketY || (b.bbox ? b.bbox.y + 24 : b.cy);
          const headRotRad = ((headRootBinding._currentRot || 0) * Math.PI) / 180;
          const headSocketDx = (headRootBinding._currentTx || 0) - (socketY - headRootBinding.cy) * Math.sin(headRotRad);
          let bodySocketDx = 0;
          if (bodyRootBinding && bodyRootBinding.el && bodyRootBinding.el.contains(b.el)) {
            const bodyRotRad = ((bodyRootBinding._currentRot || 0) * Math.PI) / 180;
            bodySocketDx = (bodyRootBinding._currentTx || 0) - (socketY - bodyRootBinding.cy) * Math.sin(bodyRotRad);
          }
          const remDx = headSocketDx * 0.92 - bodySocketDx;
          const bottomY = (b.bbox && b.bbox.height > 0) ? (b.bbox.y + b.bbox.height) : b.cy;
          const neckSpan = Math.max(50, bottomY - socketY);
          skewX += Math.max(-18, Math.min(18, -((Math.atan2(remDx, neckSpan) * 180) / Math.PI)));
          scaleCy = bottomY;
          const headTy = headRootBinding._currentTy || 0;
          if (headTy < 0) {
            sy *= 1 + Math.min(0.16, (-headTy / Math.max(80, b.bbox ? b.bbox.height : 120)) * 0.70);
          }
        }

        b._currentTx = tx;
        b._currentTy = ty;
        b._currentRot = rot;
        b._currentSx = sx;
        b._currentSy = sy;
        b._currentSkewY = skewY;

        if (b._partRole === 'mech_head_side') {
          el.style.display = (sphereAmt > 0 && (b._sideOffset || 0) * sinDPhiVis < -0.004) ? 'inline' : 'none';
        } else if (hasFade) {
          el.style.opacity = b.opacity.toFixed(3);
          el.style.display = (isVisible && b.opacity > 0.01) ? 'inline' : 'none';
        } else {
          el.style.display = isVisible ? 'inline' : 'none';
        }
        if (el.style.transform) el.style.transform = '';
        if (el.style.transformOrigin) el.style.transformOrigin = '';

        const emitTx = tx * mSign;
        const emitRot = rot * mSign;
        const emitSkewX = skewX * mSign;
        const emitSkewY = skewY * mSign;

        const animParts = [];
        if (Math.abs(emitTx) > 0.01 || Math.abs(ty) > 0.01) {
          animParts.push('translate(' + emitTx.toFixed(2) + ', ' + ty.toFixed(2) + ')');
        }
        if (Math.abs(emitRot) > 0.01) {
          animParts.push('rotate(' + emitRot.toFixed(2) + ', ' + rotCx.toFixed(2) + ', ' + rotCy.toFixed(2) + ')');
        }
        const hasScale = Math.abs(sx - 1) > 0.001 || Math.abs(sy - 1) > 0.001;
        const hasSkewX = Math.abs(emitSkewX) > 0.01;
        const hasSkewY = Math.abs(emitSkewY) > 0.01;
        if (hasScale || hasSkewX || hasSkewY) {
          let inner = 'translate(' + scaleCx.toFixed(2) + ', ' + scaleCy.toFixed(2) + ')';
          if (hasSkewX) inner += ' skewX(' + emitSkewX.toFixed(2) + ')';
          if (hasSkewY) inner += ' skewY(' + emitSkewY.toFixed(2) + ')';
          if (hasScale) inner += ' scale(' + sx.toFixed(4) + ', ' + sy.toFixed(4) + ')';
          inner += ' translate(' + (-scaleCx).toFixed(2) + ', ' + (-scaleCy).toFixed(2) + ')';
          animParts.push(inner);
        }
        if (Math.abs(tipSwaySkewX) > 0.01) {
          const crownTopY = (b.bbox && b.bbox.height > 0) ? b.bbox.y : cy;
          animParts.push('translate(0.00, ' + crownTopY.toFixed(2) + ') skewX(' + (tipSwaySkewX * mSign).toFixed(2) + ') translate(0.00, ' + (-crownTopY).toFixed(2) + ')');
        }

        const syncVisorClip = (shapeT) => {
          if (!visorClipShapes || visorClipShapes.length === 0 || b._partRole !== 'mech_head_base') return;
          visorClipShapes.forEach(clipShape => {
            const bt = (clipShape.dataset?.baseTransform || '').trim();
            const comb = (shapeT && bt) ? (shapeT + ' ' + bt) : (shapeT || bt);
            if (comb) clipShape.setAttribute('transform', comb);
            else clipShape.removeAttribute('transform');
          });
        };
        if (animParts.length > 0) {
          const animStr = animParts.join(' ');
          const finalT = b.baseTransform ? (b.baseTransform + ' ' + animStr) : animStr;
          el.setAttribute('transform', finalT);
          syncVisorClip(finalT);
        } else if (b.baseTransform) {
          el.setAttribute('transform', b.baseTransform);
          syncVisorClip(b.baseTransform);
        } else {
          el.removeAttribute('transform');
          syncVisorClip('');
        }
      }
      }

      const gazeDown = Math.max(0, state.pitch / 20);
      const effBlinkL = Math.min(1, smoothBlinkL + gazeDown * 0.14 * (1 - smoothBlinkL));
      const effBlinkR = Math.min(1, smoothBlinkR + gazeDown * 0.14 * (1 - smoothBlinkR));
      applyWidgetSphericalEye(sphericalEyeL, effBlinkL, state.smile);
      applyWidgetSphericalEye(sphericalEyeR, effBlinkR, state.smile);

      requestAnimationFrame(animateLoop);
    }

    // Slider Listeners
    sYaw.addEventListener('input', e => {
      state.hoveringStage = false;
      state.yaw = state.targetYaw = parseFloat(e.target.value);
      document.getElementById('val-yaw').innerText = Math.round(state.yaw) + '\u00B0';
    });
    sPitch.addEventListener('input', e => {
      state.hoveringStage = false;
      state.pitch = state.targetPitch = parseFloat(e.target.value);
      document.getElementById('val-pitch').innerText = Math.round(state.pitch) + '\u00B0';
    });
    sRoll.addEventListener('input', e => {
      state.hoveringStage = false;
      state.roll = state.targetRoll = parseFloat(e.target.value);
      document.getElementById('val-roll').innerText = Math.round(state.roll) + '\u00B0';
    });
    if (sSphere) {
      sSphere.addEventListener('input', e => {
        state.sphereWrap = parseFloat(e.target.value);
        document.getElementById('val-sphere').innerText = Math.round(state.sphereWrap * 100) + '%%';
      });
    }
    if (sFacing) {
      sFacing.addEventListener('input', e => {
        state.targetFacingYaw = parseFloat(e.target.value);
        document.getElementById('val-facing').innerText = Math.round(state.targetFacingYaw) + '\u00B0';
      });
    }
    sMouth.addEventListener('input', e => {
      if (state.isTalking) {
        state.isTalking = false;
        const btn = document.getElementById('btn-talk');
        btn.classList.remove('bg-rose-600');
        btn.classList.add('bg-sky-600');
        document.getElementById('lbl-talk').innerText = 'Voice Sim';
      }
      state.mouthOpen = parseFloat(e.target.value);
      document.getElementById('val-mouth').innerText = Math.round(state.mouthOpen * 100) + '%%';
    });
    sBlinkL.addEventListener('input', e => {
      state.blinkL = parseFloat(e.target.value);
      document.getElementById('val-blink-l').innerText = Math.round(state.blinkL * 100) + '%%';
    });
    sBlinkR.addEventListener('input', e => {
      state.blinkR = parseFloat(e.target.value);
      document.getElementById('val-blink-r').innerText = Math.round(state.blinkR * 100) + '%%';
    });
    sBrowL.addEventListener('input', e => {
      state.browL = parseFloat(e.target.value);
      document.getElementById('val-brow-l').innerText = Math.round(state.browL * 100) + '%%';
    });
    sBrowR.addEventListener('input', e => {
      state.browR = parseFloat(e.target.value);
      document.getElementById('val-brow-r').innerText = Math.round(state.browR * 100) + '%%';
    });
    sSmile.addEventListener('input', e => {
      state.smile = parseFloat(e.target.value);
      document.getElementById('val-smile').innerText = Math.round(state.smile * 100) + '%%';
    });
    sFrown.addEventListener('input', e => {
      state.frown = parseFloat(e.target.value);
      document.getElementById('val-frown').innerText = Math.round(state.frown * 100) + '%%';
    });

    // Hotkey Expression Buttons
    document.querySelectorAll('.expr-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const expr = btn.dataset.expr;
        activeExpressions[expr] = !activeExpressions[expr];
        btn.classList.toggle('active', activeExpressions[expr]);
      });
    });

    // Reset Button
    document.getElementById('btn-reset').addEventListener('click', () => {
      state.isTalking = false;
      state.hoveringStage = false;
      const btn = document.getElementById('btn-talk');
      btn.classList.remove('bg-rose-600');
      btn.classList.add('bg-sky-600');
      document.getElementById('lbl-talk').innerText = 'Voice Sim';

      state.yaw = state.pitch = state.roll = 0;
      state.targetYaw = state.targetPitch = state.targetRoll = 0;
      state.facingYaw = state.targetFacingYaw = 0; velFacing = 0;
      state.sphereWrap = defaultSphereWrap;
      state.mouthOpen = state.blinkL = state.blinkR = state.browL = state.browR = state.smile = state.frown = state.audioVolume = 0;
      sYaw.value = sPitch.value = sRoll.value = sMouth.value = sBlinkL.value = sBlinkR.value = sBrowL.value = sBrowR.value = sSmile.value = sFrown.value = 0;
      if (sFacing) { sFacing.value = 0; document.getElementById('val-facing').innerText = '0\u00B0'; }
      if (sSphere) {
        sSphere.value = String(defaultSphereWrap);
        document.getElementById('val-sphere').innerText = Math.round(defaultSphereWrap * 100) + '%%';
      }
      document.getElementById('val-yaw').innerText = '0\u00B0';
      document.getElementById('val-pitch').innerText = '0\u00B0';
      document.getElementById('val-roll').innerText = '0\u00B0';
      document.getElementById('val-mouth').innerText = '0%%';
      document.getElementById('val-blink-l').innerText = '0%%';
      document.getElementById('val-blink-r').innerText = '0%%';
      document.getElementById('val-brow-l').innerText = '0%%';
      document.getElementById('val-brow-r').innerText = '0%%';
      document.getElementById('val-smile').innerText = '0%%';
      document.getElementById('val-frown').innerText = '0%%';
      Object.keys(activeExpressions).forEach(k => activeExpressions[k] = false);
      document.querySelectorAll('.expr-btn').forEach(b => b.classList.remove('active'));
    });

    // Blink Button
    document.getElementById('btn-blink').addEventListener('click', () => {
      state.blinkL = state.blinkR = 1;
      sBlinkL.value = sBlinkR.value = 1;
      document.getElementById('val-blink-l').innerText = '100%%';
      document.getElementById('val-blink-r').innerText = '100%%';
      setTimeout(() => {
        state.blinkL = state.blinkR = 0;
        sBlinkL.value = sBlinkR.value = 0;
        document.getElementById('val-blink-l').innerText = '0%%';
        document.getElementById('val-blink-r').innerText = '0%%';
      }, 180);
    });

    // Voice / Talk Sim Toggle
    document.getElementById('btn-talk').addEventListener('click', () => {
      state.isTalking = !state.isTalking;
      const btn = document.getElementById('btn-talk');
      const lbl = document.getElementById('lbl-talk');
      if (state.isTalking) {
        btn.classList.add('bg-rose-600');
        btn.classList.remove('bg-sky-600');
        lbl.innerText = 'Stop Talk';
      } else {
        btn.classList.remove('bg-rose-600');
        btn.classList.add('bg-sky-600');
        lbl.innerText = 'Voice Sim';
        state.mouthOpen = 0;
        state.audioVolume = 0;
        sMouth.value = 0;
        document.getElementById('val-mouth').innerText = '0%%';
      }
    });

    // Stage Hover Tracking (No click-drag required)
    const stage = document.getElementById('stage-container');
    stage.addEventListener('mousemove', e => {
      state.hoveringStage = true;
      const rect = stage.getBoundingClientRect();
      const nx = Math.max(-0.5, Math.min(0.5, (e.clientX - rect.left) / rect.width - 0.5));
      const ny = Math.max(-0.5, Math.min(0.5, (e.clientY - rect.top) / rect.height - 0.5));
      state.targetYaw = nx * 60;
      state.targetPitch = ny * 40;
      state.targetRoll = nx * 16;
    });

    stage.addEventListener('mouseleave', () => {
      state.hoveringStage = true;
      state.targetYaw = 0;
      state.targetPitch = 0;
      state.targetRoll = 0;
    });

    requestAnimationFrame(animateLoop);
  </script>
</body>
</html>`, title, title, len(rigDef.Elements), inlineSVG, exprButtonsHTML, string(rigJSON))

	if outputPath == "" {
		ext := filepath.Ext(cleanBase)
		stem := strings.TrimSuffix(cleanBase, ext) + "_studio_widget.html"
		if isBuiltin {
			wsDir := defaults.DefaultWorkspaceDir()
			if err := os.MkdirAll(wsDir, 0o755); err == nil {
				outputPath = filepath.Join(wsDir, stem)
			} else {
				outputPath = filepath.Join(os.TempDir(), stem)
			}
		} else {
			outputPath = filepath.Join(filepath.Dir(resolvedPath), stem)
		}
	}

	if err := os.WriteFile(outputPath, []byte(htmlContent), 0644); err != nil {
		return "", fmt.Errorf("failed to write widget html: %w", err)
	}

	return outputPath, nil
}
