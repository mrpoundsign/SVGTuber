import { test, describe } from "node:test";
import assert from "node:assert/strict";
import {
  resolvePivot,
  computeMouthExclusivity,
  computeEyeExclusivity,
  findAnchorTarget,
  compute25DPerspective,
  classifyRigBindings25D,
  isMechanicalAvatar,
  formatPivotScaleSkewTransform,
  softArcDeg,
  computeNeckRollArc,
  computeTransformMirrorSign,
  computeSphericalEyePaths,
  type RigBinding,
} from "./rig.ts";

describe("Rig System & Directives Logic", () => {
  const bbox = { x: 100, y: 100, width: 200, height: 100 };

  test("resolvePivot calculates cardinal pivot coordinates", () => {
    // Default center
    assert.deepEqual(resolvePivot(undefined, bbox), { cx: 200, cy: 150 });
    assert.deepEqual(resolvePivot("center", bbox), { cx: 200, cy: 150 });

    // Top
    assert.deepEqual(resolvePivot("top", bbox), { cx: 200, cy: 100 });

    // Bottom
    assert.deepEqual(resolvePivot("bottom", bbox), { cx: 200, cy: 200 });

    // Left
    assert.deepEqual(resolvePivot("left", bbox), { cx: 100, cy: 150 });

    // Right
    assert.deepEqual(resolvePivot("right", bbox), { cx: 300, cy: 150 });

    // Top-left
    assert.deepEqual(resolvePivot("top-left", bbox), { cx: 100, cy: 100 });

    // Explicit coordinate "50, 75"
    assert.deepEqual(resolvePivot("50, 75", bbox), { cx: 50, cy: 75 });
  });

  test("resolvePivot resolves target element bounding box", () => {
    const targetBBoxResolver = (id: string) => {
      if (id === "#target_pivot") {
        return { x: 10, y: 20, width: 40, height: 60 };
      }
      return null;
    };

    assert.deepEqual(
      resolvePivot("#target_pivot", bbox, targetBBoxResolver),
      { cx: 30, cy: 50 }
    );
  });

  test("computeMouthExclusivity ensures mouth states are mutually exclusive", () => {
    // Resting: only neutral is shown
    const resting = computeMouthExclusivity({
      hasNeutral: true,
      hasSmile: true,
      hasOpen: true,
      isOpen: false,
      isSmile: false,
    });
    assert.deepEqual(resting, { showNeutral: true, showSmile: false, showOpen: false });

    // Speaking: open mouth overrides smile and neutral
    const speaking = computeMouthExclusivity({
      hasNeutral: true,
      hasSmile: true,
      hasOpen: true,
      isOpen: true,
      isSmile: true,
    });
    assert.deepEqual(speaking, { showNeutral: false, showSmile: false, showOpen: true });

    // Smiling while closed: smile overrides neutral
    const smiling = computeMouthExclusivity({
      hasNeutral: true,
      hasSmile: true,
      hasOpen: true,
      isOpen: false,
      isSmile: true,
    });
    assert.deepEqual(smiling, { showNeutral: false, showSmile: true, showOpen: false });
  });

  test("computeEyeExclusivity handles independent left and right blinks", () => {
    const winkLeft = computeEyeExclusivity({
      closedL: true,
      closedR: false,
      hasIndependentEyes: true,
    });
    assert.equal(winkLeft.showClosedL, true);
    assert.equal(winkLeft.showOpenL, false);
    assert.equal(winkLeft.showClosedR, false);
    assert.equal(winkLeft.showOpenR, true);
  });

  test("compute25DPerspective foreshortens head and scales near/far features asymmetrically", () => {
    // Disabled (amount = 0 and no explicit params): returns identity
    const off = compute25DPerspective({
      headYaw: 25,
      headPitch: 15,
      sideOffset: 0.6,
      amount: 0,
    });
    assert.equal(off.sx, 1);
    assert.equal(off.sy, 1);
    assert.equal(off.skewX, 0);
    assert.equal(off.skewY, 0);

    // Head root foreshortening at +25 deg yaw and +15 deg pitch (level center pivot, no forehead-overhang skewX)
    const head = compute25DPerspective({
      headYaw: 25,
      headPitch: 15,
      partRole: "head_root",
      isHeadRoot: true,
      amount: 1.0,
    });
    assert.ok(head.sx < 1.0 && head.sx > 0.90, `expected head.sx foreshortened, got ${head.sx}`);
    assert.ok(head.sy < 1.0 && head.sy > 0.92, `expected head.sy foreshortened, got ${head.sy}`);
    assert.equal(head.skewX, 0, `expected zero skewX on head_root to avoid downward forehead overhang, got ${head.skewX}`);
    assert.ok(head.skewY < 0, `expected negative diagonal skewY, got ${head.skewY}`);
    assert.ok(head.extraTx < 0, `expected negative extraTx to keep head centered over neck, got ${head.extraTx}`);
    assert.equal(head.extraTy, 0, `expected zero extraTy so head_root does not oppose upward pitch, got ${head.extraTy}`);

    // Attached ear/horn has zero extraTx/extraTy so its skull attachment pivot never detaches,
    // stays level on pure yaw (pitch = 0), and counter-tilts via skewY on pitch
    const farEarLevel = compute25DPerspective({
      headYaw: 25,
      headPitch: 0,
      sideOffset: 0.9,
      partRole: "ear_or_horn",
      amount: 1.0,
    });
    assert.equal(farEarLevel.extraTx, 0);
    assert.equal(farEarLevel.extraTy, 0);
    assert.equal(farEarLevel.skewY, 0);
    assert.ok(farEarLevel.sx < 0.92, `expected farEarLevel.sx < 0.92, got ${farEarLevel.sx}`);

    const farEarPitchUp = compute25DPerspective({
      headYaw: 25,
      headPitch: -15,
      sideOffset: 0.9,
      partRole: "ear_or_horn",
      amount: 1.0,
    });
    assert.ok(farEarPitchUp.skewY > 0, `expected positive skewY on right ear when pitching up (-15 deg), got ${farEarPitchUp.skewY}`);

    // Snout / mouth panel (face_dist) foreshortens without flapping (skewX = 0) or seesaw tilting (skewY = 0)
    // and lifts subtly along the jaw curve on pure yaw
    const snoutTurn = compute25DPerspective({
      headYaw: 25,
      headPitch: 0,
      partRole: "face_dist",
      distFactor: 0.14,
      amount: 1.0,
    });
    assert.equal(snoutTurn.skewX, 0);
    assert.equal(snoutTurn.skewY, 0);
    assert.ok(snoutTurn.sx < 1.0 && snoutTurn.sx > 0.90, `expected snoutTurn.sx foreshortened, got ${snoutTurn.sx}`);
    assert.ok(snoutTurn.extraTy < 0, `expected slight upward jaw-curve lift on pure yaw, got ${snoutTurn.extraTy}`);

    // Turning right (+25 deg, pitch = 0): right-on-screen eye compresses more than left-on-screen,
    // and stays strictly horizontally level (zero upward float!)
    const farEye = compute25DPerspective({
      headYaw: 25,
      headPitch: 0,
      sideOffset: 0.6,
      partRole: "face_feature",
      amount: 1.0,
    });
    const nearEye = compute25DPerspective({
      headYaw: 25,
      headPitch: 0,
      sideOffset: -0.6,
      partRole: "face_feature",
      amount: 1.0,
    });
    assert.ok(farEye.sx < 0.94, `expected farEye.sx < 0.94, got ${farEye.sx}`);
    assert.ok(nearEye.sx > farEye.sx, `expected nearEye.sx (${nearEye.sx}) > farEye.sx (${farEye.sx})`);
    assert.ok(farEye.extraTx > 0, `expected facial feature to wrap right with yaw, got ${farEye.extraTx}`);
    assert.equal(farEye.extraTy, 0, `expected zero upward eye drift on pure horizontal yaw, got ${farEye.extraTy}`);
    assert.equal(farEye.skewY, 0, `expected zero vertical seesaw skewY on pure horizontal yaw, got ${farEye.skewY}`);
    assert.ok(snoutTurn.extraTy > -0.5, `expected snout jaw curve to stay subtle (<0.5px), got ${snoutTurn.extraTy}`);
  });

  test("softArcDeg, computeNeckRollArc, and computeTransformMirrorSign handle spherical saturation, neck roll, and mirrored groups", () => {
    // Near zero, softArcDeg is nearly 1:1; at extreme angles, smoothly saturates below maxArcDeg
    assert.ok(Math.abs(softArcDeg(10, 38) - 10) < 0.3);
    assert.ok(softArcDeg(60, 38) < 38 && softArcDeg(60, 38) > 30);

    // Tilting head right (+15 deg) with a neck lever arcs rightward (+dx) and slightly downward (+dy)
    const neckArc = computeNeckRollArc(15, 40);
    assert.ok(neckArc.dx > 9 && neckArc.dx < 12, `expected rightward neck arc dx, got ${neckArc.dx}`);
    assert.ok(neckArc.dy > 0, `expected slight downward neck arc dy, got ${neckArc.dy}`);

    // Inkscape horizontal flip matrix(-1,0,0,1,tx,0) and scale(-1,1) yield mirrorSign = -1
    assert.equal(computeTransformMirrorSign("matrix(-1,0,0,1,270.07634,0)"), -1);
    assert.equal(computeTransformMirrorSign("scale(-1, 1)"), -1);
    assert.equal(computeTransformMirrorSign("scale(-1, -1)"), 1);
    assert.equal(computeTransformMirrorSign("translate(242)"), 1);
    assert.equal(computeTransformMirrorSign(""), 1);
  });

  test("formatPivotScaleSkewTransform wraps skew and scale in a single pivot block", () => {
    assert.equal(formatPivotScaleSkewTransform(1, 1, 0, 0, 130, 110), "");
    assert.equal(
      formatPivotScaleSkewTransform(0.92, 1.0, 4.5, -2.0, 130, 110),
      "translate(130.00, 110.00) skewX(4.50) skewY(-2.00) scale(0.9200, 1.0000) translate(-130.00, -110.00)"
    );
  });

  test("findAnchorTarget ignores `headRoll` parameter text inside directives and finds actual Head_Group", () => {
    const fakeSvg = { querySelector: () => null } as any;
    const chestCordEl = { id: "Drawstring_Left_1" } as any;
    const headGroupEl = { id: "Head_Group" } as any;
    const bindings: RigBinding[] = [
      {
        el: chestCordEl,
        id: "Drawstring_Left_1",
        label: "Drawstring_Left_1 [Sway {param: headRoll; range: 7.5}]",
        cx: 350,
        cy: 600,
        baseTransform: "",
        directives: [],
      },
      {
        el: headGroupEl,
        id: "Head_Group",
        label: "Head_Group [Follow {yaw: 16; pitch: 12; roll: 8}]",
        cx: 400,
        cy: 310,
        baseTransform: "",
        directives: [],
      },
    ];
    assert.equal(findAnchorTarget(fakeSvg, "layer_head", bindings), headGroupEl);
  });

  test("computeSphericalEyePaths wraps upper lash around spherical eyeball during partial closure", () => {
    const metrics = {
      side: "left" as const,
      bx: 302,
      by: 289,
      bw: 64,
      bh: 42,
      hasFilledLash: true,
      wingOuter: 3,
      wingInner: 1,
      lashThickness: 6.5,
    };

    // Wide open: lash bottom arches upward (above eye corner equator)
    const open = computeSphericalEyePaths(metrics, 0, 0);
    assert.ok(open.yUpperBotApex < open.yEq - 14, `expected upward arch at c=0, got ${open.yUpperBotApex} vs ${open.yEq}`);

    // ~48% closed: lash crosses the spherical equator
    const mid = computeSphericalEyePaths(metrics, 0.48, 0);
    assert.ok(Math.abs(mid.yUpperBotApex - mid.yEq) < 2.5, `expected equator crossing near c=0.48, got ${mid.yUpperBotApex} vs ${mid.yEq}`);

    // ~68% partially closed: lash bottom curves convexly DOWNWARD (> yEq) around lower eyeball
    // while eye remains partially open (yLowerApex - yUpperBotApex > 8px)!
    const partial = computeSphericalEyePaths(metrics, 0.68, 0);
    assert.ok(
      partial.yUpperBotApex > partial.yEq + 3.0,
      `expected downward convex spherical curve (> ${partial.yEq + 3}), got ${partial.yUpperBotApex}`
    );
    assert.ok(
      partial.yLowerApex - partial.yUpperBotApex > 8.0,
      `expected open iris/sclera crescent beneath curved lash, gap=${partial.yLowerApex - partial.yUpperBotApex}`
    );

    // Squint lifts the lower eyelid upward
    const squinted = computeSphericalEyePaths(metrics, 0.35, 0.8);
    assert.ok(squinted.yLowerApex < open.yLowerApex - 4.0, "expected squint to push lower lid upward");

    // Full closure: upper lash meets lower lid cleanly
    const closed = computeSphericalEyePaths(metrics, 1.0, 0);
    assert.ok(Math.abs(closed.yLowerApex - closed.yUpperBotApex) < 0.01);

    // Continuity at c = 0 -> 0.005 -> 0.02 (zero snap between resting open eye and start of blink)
    const tiny = computeSphericalEyePaths(metrics, 0.005, 0);
    const openNums = (open.apertureD.match(/-?\d+\.\d+/g) || []).map(Number);
    const tinyNums = (tiny.apertureD.match(/-?\d+\.\d+/g) || []).map(Number);
    assert.equal(openNums.length, tinyNums.length);
    for (let i = 0; i < openNums.length; i++) {
      assert.ok(
        Math.abs(openNums[i] - tinyNums[i]) < 0.45,
        `expected smooth continuity at c=0->0.005 (coord ${i}: ${openNums[i]} vs ${tinyNums[i]})`
      );
    }
    // Outer control handle X at c=0 sits near 13% of eye width (302 + 0.13 * 64 = 310.32), giving a full rounded almond corner
    assert.ok(
      openNums[2] > 309 && openNums[2] < 312,
      `expected rounded outer eye corner handle near 310.3, got ${openNums[2]}`
    );
  });

  test("isMechanicalAvatar distinguishes organic avatars from robot/visor rigs and honors explicit overrides", () => {
    const makeSvg = (opts: { title?: string; label?: string; hasVisor?: boolean }) =>
      ({
        getAttribute: (name: string) => (name === "inkscape:label" ? opts.label || "" : ""),
        querySelector: (sel: string) => {
          if (sel === "title") return opts.title ? { textContent: opts.title } : null;
          if (sel.includes("Visor") && opts.hasVisor) return { id: "Head_Visor_Glass" };
          return null;
        },
      }) as any;

    assert.deepEqual(isMechanicalAvatar(makeSvg({ title: "SVGTuber_Studio_Avatar" })), {
      isMechanical: false,
      forceSpherical: false,
    });
    assert.deepEqual(isMechanicalAvatar(makeSvg({ title: "Robot_Avatar" })), {
      isMechanical: true,
      forceSpherical: false,
    });
    assert.deepEqual(isMechanicalAvatar(makeSvg({ title: "Custom", hasVisor: true })), {
      isMechanical: true,
      forceSpherical: false,
    });
    assert.deepEqual(
      isMechanicalAvatar(makeSvg({ title: "Robot_Avatar", label: "Head [spherical: true]" })),
      { isMechanical: false, forceSpherical: true }
    );
    assert.deepEqual(
      isMechanicalAvatar(makeSvg({ title: "Studio_Organic", label: "Head [spherical: false]" })),
      { isMechanical: true, forceSpherical: false }
    );
  });

  test("3D ellipsoid projection wraps nose > mouth > eyes > skull > far ear > back hair with pitch ear counter-shift", () => {
    const headRx = 122;
    const headRy = 159;

    // +25 deg yaw right turn: Nose leads farthest, followed by Mouth, Near Eye, Far Eye;
    // Far Ear tucks inward (< 0) and narrows, Back Hair counter-shifts (< 0)!
    const nose = compute25DPerspective({
      headYaw: 25,
      headPitch: 0,
      headRx,
      headRy,
      partRole: "face_dist",
      distFactor: 0.13,
      amount: 1.0,
    });
    const noseTotalTx = softArcDeg(25, 38) * 0.13 * 2.2 + nose.extraTx;

    const mouth = compute25DPerspective({
      headYaw: 25,
      headPitch: 0,
      sideOffset: 0,
      vertOffset: 0.58,
      headRx,
      headRy,
      partRole: "face_mouth",
      amount: 1.0,
    });

    const nearEye = compute25DPerspective({
      headYaw: 25,
      headPitch: 0,
      sideOffset: -0.54,
      vertOffset: 0,
      headRx,
      headRy,
      partRole: "face_feature",
      amount: 1.0,
    });

    const farEye = compute25DPerspective({
      headYaw: 25,
      headPitch: 0,
      sideOffset: 0.54,
      vertOffset: 0,
      headRx,
      headRy,
      partRole: "face_feature",
      amount: 1.0,
    });

    const farEar = compute25DPerspective({
      headYaw: 25,
      headPitch: 0,
      sideOffset: 0.95,
      vertOffset: 0.1,
      headRx,
      headRy,
      partRole: "ear",
      amount: 1.0,
    });

    const nearEar = compute25DPerspective({
      headYaw: 25,
      headPitch: 0,
      sideOffset: -0.95,
      vertOffset: 0.1,
      headRx,
      headRy,
      partRole: "ear",
      amount: 1.0,
    });

    const frontHair = compute25DPerspective({
      headYaw: 25,
      headPitch: 0,
      sideOffset: 0,
      vertOffset: -0.65,
      headRx,
      headRy,
      partRole: "hair_front",
      distFactor: 0.08,
      amount: 1.0,
    });
    const frontHairTotalTx = softArcDeg(25, 38) * 0.08 * 2.2 + frontHair.extraTx;

    const backHair = compute25DPerspective({
      headYaw: 25,
      headPitch: 0,
      headRx,
      headRy,
      partRole: "back_hair",
      amount: 1.0,
    });

    assert.ok(noseTotalTx > mouth.extraTx, `expected nose (${noseTotalTx}) to lead mouth (${mouth.extraTx})`);
    assert.ok(mouth.extraTx > nearEye.extraTx, `expected mouth (${mouth.extraTx}) to lead nearEye (${nearEye.extraTx})`);
    assert.ok(nearEye.extraTx > farEye.extraTx, `expected nearEye (${nearEye.extraTx}) > farEye (${farEye.extraTx})`);
    assert.ok(farEye.extraTx > 10, `expected farEye spherical travel > 10px on 800px avatar, got ${farEye.extraTx}`);
    assert.ok(farEye.sx < 0.86 && nearEye.sx > 1.02, `expected farEye foreshortening (${farEye.sx}) and nearEye widening (${nearEye.sx})`);
    assert.ok(mouth.sx < 0.96, `expected mouth horizontal foreshortening in 3/4 turn, got ${mouth.sx}`);
    assert.ok(farEar.extraTx < -8 && farEar.sx < 0.70, `expected far ear to tuck behind skull (${farEar.extraTx}, sx=${farEar.sx})`);
    assert.ok(nearEar.sx > 1.05, `expected near ear to open into view, got ${nearEar.sx}`);
    assert.ok(frontHairTotalTx > 12, `expected forehead hair to wrap forward (${frontHairTotalTx})`);
    assert.ok(backHair.extraTx < -5, `expected back hair counter-parallax (< -5px), got ${backHair.extraTx}`);

    // Pitch down (+20 deg): Eyes wrap downward (+extraTy > 0) while Ears counter-shift upward (extraTy < 0)!
    const eyePitchDown = compute25DPerspective({
      headYaw: 0,
      headPitch: 20,
      sideOffset: -0.54,
      vertOffset: 0,
      headRx,
      headRy,
      partRole: "face_feature",
      amount: 1.0,
    });
    const earPitchDown = compute25DPerspective({
      headYaw: 0,
      headPitch: 20,
      sideOffset: -0.95,
      vertOffset: 0.1,
      headRx,
      headRy,
      partRole: "ear",
      amount: 1.0,
    });
    assert.ok(eyePitchDown.extraTy > 10, `expected eye to wrap downward on +pitch, got ${eyePitchDown.extraTy}`);
    assert.ok(earPitchDown.extraTy < -5, `expected ear to rise opposite to face on +pitch, got ${earPitchDown.extraTy}`);
  });

  test("classifyRigBindings25D assigns spherical roles across underscore IDs and prevents nested snout mouth double-shift", () => {
    const makeEl = (
      id: string,
      bbox: { x: number; y: number; width: number; height: number },
      children: any[] = [],
      parent: any = null
    ) => {
      const el: any = {
        id,
        tagName: "g",
        children,
        parentElement: parent,
        getAttribute: () => "",
        getBBox: () => bbox,
        querySelector: (sel: string) => (sel.includes("Head_Base_Group") ? skullEl : null),
        querySelectorAll: () => [],
        contains: (other: any) => {
          let cur = other;
          while (cur) {
            if (cur === el) return true;
            cur = cur.parentElement;
          }
          return false;
        },
      };
      children.forEach((c) => {
        c.parentElement = el;
      });
      return el;
    };

    const skullEl = makeEl("Head_Base_Group", { x: 278, y: 152, width: 244, height: 318 });
    const earL = makeEl("Ear_Left_Group", { x: 242, y: 298, width: 44, height: 70 });
    const eyeL = makeEl("Eye_Open_Left_Group", { x: 302, y: 288, width: 64, height: 43 });
    const mouthRoot = makeEl("Mouth_Resting_Group", { x: 372, y: 397, width: 56, height: 19 });
    const forelock = makeEl("Forelock_Group", { x: 280, y: 138, width: 224, height: 112 });
    const sideHairL = makeEl("Side_Hair_Left_1", { x: 264, y: 226, width: 28, height: 106 });
    const backHair = makeEl("Back_Hair_Inner_Group", { x: 268, y: 118, width: 264, height: 290 });
    const hornL = makeEl("Top_Accessory_Left_Group", { x: 225, y: 115, width: 80, height: 140 });
    const nestedSnoutMouth = makeEl("Mouth_Smile_Group", { x: 365, y: 444, width: 70, height: 30 });
    const snout = makeEl("Face_Center_Group", { x: 270, y: 360, width: 260, height: 122 }, [nestedSnoutMouth]);

    const headEl = makeEl("Head_Group", { x: 240, y: 110, width: 320, height: 360 }, [
      skullEl,
      earL,
      eyeL,
      mouthRoot,
      forelock,
      sideHairL,
      backHair,
      hornL,
      snout,
    ]);
    const fakeSvg: any = {
      tagName: "svg",
      getAttribute: () => "",
      querySelector: (sel: string) => {
        if (sel.includes("Head_Group") || sel.includes("layer_head")) return headEl;
        return null;
      },
    };
    headEl.parentElement = fakeSvg;

    const bindings: RigBinding[] = [
      { el: headEl, id: "Head_Group", label: "Head_Group [Follow {yaw: 16}]", cx: 400, cy: 311, baseTransform: "", directives: [{ type: "follow", params: { yaw: "16" } }] },
      { el: earL, id: "Ear_Left_Group", label: "Ear_Left_Group", cx: 286, cy: 333, baseTransform: "", directives: [] },
      { el: eyeL, id: "Eye_Open_Left_Group", label: "Eye_Open_Left_Group", cx: 334, cy: 310, baseTransform: "", directives: [] },
      { el: mouthRoot, id: "Mouth_Resting_Group", label: "Mouth_Resting_Group", cx: 400, cy: 406, baseTransform: "", directives: [] },
      { el: forelock, id: "Forelock_Group", label: "Forelock_Group [Sway {range: 4.5}]", cx: 392, cy: 138, baseTransform: "", directives: [{ type: "sway", params: {} }] },
      { el: sideHairL, id: "Side_Hair_Left_1", label: "Side_Hair_Left_1 [Sway {range: 6.5}]", cx: 278, cy: 226, baseTransform: "", directives: [{ type: "sway", params: {} }] },
      { el: backHair, id: "Back_Hair_Inner_Group", label: "Back_Hair_Inner_Group", cx: 400, cy: 263, baseTransform: "", directives: [] },
      { el: hornL, id: "Top_Accessory_Left_Group", label: "Top_Accessory_Left_Group [Sway {range: 6}]", cx: 265, cy: 255, baseTransform: "", directives: [{ type: "sway", params: {} }] },
      { el: snout, id: "Face_Center_Group", label: "Face_Center_Group [Dist {factor: 0.14}]", cx: 400, cy: 421, baseTransform: "", directives: [{ type: "dist", params: { factor: "0.14" } }] },
      { el: nestedSnoutMouth, id: "Mouth_Smile_Group", label: "Mouth_Smile_Group", cx: 400, cy: 459, baseTransform: "", directives: [] },
    ];

    const profile = classifyRigBindings25D(fakeSvg, bindings);
    assert.equal(profile.isMechanical, false);
    assert.equal(profile.headRx, 122);

    const roleById = Object.fromEntries(bindings.map((b) => [b.id, b._partRole]));
    assert.equal(roleById["Head_Group"], "head_root");
    assert.equal(roleById["Ear_Left_Group"], "ear");
    assert.equal(roleById["Eye_Open_Left_Group"], "face_feature");
    assert.equal(roleById["Mouth_Resting_Group"], "face_mouth");
    assert.equal(roleById["Forelock_Group"], "hair_front");
    assert.equal(roleById["Side_Hair_Left_1"], "side_hair");
    assert.equal(roleById["Back_Hair_Inner_Group"], "back_hair");
    assert.equal(roleById["Top_Accessory_Left_Group"], "ear_or_horn");
    assert.equal(roleById["Face_Center_Group"], "face_dist");
    assert.equal(roleById["Mouth_Smile_Group"], "other", "mouth nested inside [Dist] snout must not double-shift");
  });

  test("classifyRigBindings25D couples outer back hair, organic neck socket, and cervical roll lever without touching robot pistons", () => {
    const makeEl = (
      id: string,
      bbox: { x: number; y: number; width: number; height: number },
      children: any[] = []
    ) => {
      const el: any = {
        id,
        tagName: "g",
        children,
        parentElement: null,
        getAttribute: () => "",
        getBBox: () => bbox,
        querySelector: (sel: string) => (sel.includes("Head_Base_Group") ? skullEl : null),
        querySelectorAll: () => [],
        contains: (other: any) => {
          let cur = other;
          while (cur) {
            if (cur === el) return true;
            cur = cur.parentElement;
          }
          return false;
        },
      };
      children.forEach((c) => {
        c.parentElement = el;
      });
      return el;
    };

    const outerBackHair = makeEl("Hair_Back_Outer_Group", { x: 228, y: 138, width: 344, height: 404 });
    const neckEl = makeEl("Neck_Group", { x: 350, y: 360, width: 100, height: 176 });
    const collarEl = makeEl("Collar_Group", { x: 266, y: 504, width: 268, height: 110 });
    const bodyEl = makeEl("Body_Group", { x: 178, y: 434, width: 444, height: 360 }, [neckEl, collarEl]);
    const skullEl = makeEl("Head_Base_Group", { x: 278, y: 152, width: 244, height: 318 });
    const headEl = makeEl("Head_Group", { x: 240, y: 106, width: 320, height: 364 }, [skullEl]);

    const organicSvg: any = {
      tagName: "svg",
      getAttribute: () => "",
      querySelector: (sel: string) => {
        if (sel === "title") return { textContent: "SVGTuber_Studio_Avatar" };
        if (sel.includes("Head_Group") || sel.includes("layer_head")) return headEl;
        return null;
      },
    };
    outerBackHair.parentElement = organicSvg;
    bodyEl.parentElement = organicSvg;
    headEl.parentElement = organicSvg;

    const bindings: RigBinding[] = [
      {
        el: outerBackHair,
        id: "Hair_Back_Outer_Group",
        label: "Hair_Back_Outer_Group [Follow {yaw: 14}] [Sway {pivot: top; range: 2.2}]",
        cx: 400,
        cy: 340,
        bbox: { x: 228, y: 138, width: 344, height: 404 },
        baseTransform: "",
        directives: [],
      },
      {
        el: bodyEl,
        id: "Body_Group",
        label: "Body_Group [Idle {breathe: 0.018}]",
        cx: 400,
        cy: 794,
        bbox: { x: 178, y: 434, width: 444, height: 360 },
        baseTransform: "",
        directives: [],
      },
      {
        el: neckEl,
        id: "Neck_Group",
        label: "Neck_Group [Follow {yaw: 6; pivot: bottom}]",
        cx: 400,
        cy: 536,
        bbox: { x: 350, y: 360, width: 100, height: 176 },
        baseTransform: "",
        directives: [],
      },
      {
        el: collarEl,
        id: "Collar_Group",
        label: "Collar_Group [Follow {yaw: 4.5}]",
        cx: 400,
        cy: 559,
        bbox: { x: 266, y: 504, width: 268, height: 110 },
        baseTransform: "",
        directives: [],
      },
      {
        el: headEl,
        id: "Head_Group",
        label: "Head_Group [Follow {yaw: 16; pitch: 12; roll: 8; pivot: center}]",
        cx: 400,
        cy: 288,
        bbox: { x: 240, y: 106, width: 320, height: 364 },
        baseTransform: "",
        directives: [{ type: "follow", params: { yaw: "16" } }],
      },
    ];

    classifyRigBindings25D(organicSvg, bindings);
    assert.equal(bindings[0]._partRole, "outer_back_hair");
    assert.equal(bindings[0]._scaleCy, 138, "outer back hair pins tip sway to crown top");
    assert.equal(bindings[2]._partRole, "neck");
    assert.equal(bindings[2]._scaleCy, 536, "organic neck pins horizontal shear to collar bottom");
    assert.equal(bindings[3]._partRole, "other", "collar must not shear as neck");
    assert.ok((bindings[4]._neckLever || 0) > 70, `expected cervical _neckLever > 70px, got ${bindings[4]._neckLever}`);

    // Mechanical robot SVG keeps Neck_Group / Neck_Pistons rigid ("other")
    const robotSvg: any = {
      tagName: "svg",
      getAttribute: () => "",
      querySelector: (sel: string) => {
        if (sel === "title") return { textContent: "Robot_Avatar" };
        if (sel.includes("Head_Group") || sel.includes("layer_head")) return headEl;
        return null;
      },
    };
    const robotNeck: RigBinding = {
      el: neckEl,
      id: "Neck_Group",
      label: "Neck_Group [Follow {yaw: 4}]",
      cx: 400,
      cy: 536,
      bbox: { x: 350, y: 420, width: 100, height: 100 },
      baseTransform: "",
      directives: [],
    };
    classifyRigBindings25D(robotSvg, [robotNeck, bindings[4]]);
    assert.equal(robotNeck._partRole, "other");
  });
});
