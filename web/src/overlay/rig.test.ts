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
    assert.equal(head.skewY, 0, `expected zero skewY on head_root to avoid compounding skew onto children, got ${head.skewY}`);
    assert.equal(head.extraTx, 0, `expected zero extraTx on head_root so head stays centered over neck, got ${head.extraTx}`);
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
    assert.equal(bindings[3]._partRole, "body_front", "collar must not shear as neck");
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

  test("computes 2.5D body, arm, front-prop, and tail perspective for facing directions (including otter)", () => {
    const bodyEl: any = {
      id: "Body_Group",
      tagName: "g",
      getAttribute: () => "",
      getBBox: () => ({ x: 165, y: 436, width: 470, height: 344 }),
      querySelector: () => ({ getBBox: () => ({ x: 165, y: 440, width: 470, height: 340 }) }),
      contains: (c: any) => c === armLeftEl || c === armRightEl || c === pebbleEl,
    };
    const armLeftEl: any = { id: "Arm_Left_Group", tagName: "g", getAttribute: () => "", getBBox: () => ({ x: 198, y: 510, width: 170, height: 158 }) };
    const armRightEl: any = { id: "Arm_Right_Group", tagName: "g", getAttribute: () => "", getBBox: () => ({ x: 432, y: 510, width: 170, height: 158 }) };
    const pebbleEl: any = { id: "Pebble_Prop", tagName: "g", getAttribute: () => "", getBBox: () => ({ x: 354, y: 612, width: 92, height: 60 }) };
    const tailEl: any = { id: "Tail_Group", tagName: "g", getAttribute: () => "", getBBox: () => ({ x: 70, y: 535, width: 225, height: 225 }) };
    const headEl: any = {
      id: "Head_Group",
      tagName: "g",
      getAttribute: () => "",
      getBBox: () => ({ x: 215, y: 170, width: 370, height: 268 }),
      querySelector: () => null,
      contains: () => false,
    };

    const otterSvg: any = {
      tagName: "svg",
      getAttribute: () => "",
      querySelector: (sel: string) => {
        if (sel.includes("Head_Group") || sel.includes("layer_head")) return headEl;
        if (sel.includes("Body_Group") || sel.includes("layer_body")) return bodyEl;
        return null;
      },
    };

    const bindings: RigBinding[] = [
      { el: tailEl, id: "Tail_Group", label: "Tail_Group", cx: 182, cy: 647, bbox: { x: 70, y: 535, width: 225, height: 225 }, baseTransform: "", directives: [] },
      { el: bodyEl, id: "Body_Group", label: "Body_Group", cx: 400, cy: 610, bbox: { x: 165, y: 440, width: 470, height: 340 }, baseTransform: "", directives: [] },
      { el: armLeftEl, id: "Arm_Left_Group", label: "Arm_Left_Group", cx: 283, cy: 589, bbox: { x: 198, y: 510, width: 170, height: 158 }, baseTransform: "", directives: [] },
      { el: armRightEl, id: "Arm_Right_Group", label: "Arm_Right_Group", cx: 517, cy: 589, bbox: { x: 432, y: 510, width: 170, height: 158 }, baseTransform: "", directives: [] },
      { el: pebbleEl, id: "Pebble_Prop", label: "Pebble_Prop", cx: 400, cy: 642, bbox: { x: 354, y: 612, width: 92, height: 60 }, baseTransform: "", directives: [] },
      { el: headEl, id: "Head_Group", label: "Head_Group", cx: 400, cy: 304, bbox: { x: 215, y: 170, width: 370, height: 268 }, baseTransform: "", directives: [{ type: "follow", params: { yaw: "15" } }] },
    ];

    classifyRigBindings25D(otterSvg, bindings);
    assert.equal(bindings[0]._partRole, "body_tail");
    assert.equal(bindings[1]._partRole, "body_root");
    assert.equal(bindings[2]._partRole, "body_arm");
    assert.equal(bindings[3]._partRole, "body_arm");
    assert.equal(bindings[4]._partRole, "body_front");

    // Turning/facing right (bodyYaw = +20 deg):
    const bodyRootP = compute25DPerspective({ headYaw: 28, headPitch: 0, bodyYaw: 20, bodyRx: 235, partRole: "body_root", amount: 1.0 });
    const leftArmP = compute25DPerspective({ headYaw: 28, headPitch: 0, bodyYaw: 20, bodyRx: 235, sideOffset: -0.5, partRole: "body_arm", amount: 1.0 });
    const rightArmP = compute25DPerspective({ headYaw: 28, headPitch: 0, bodyYaw: 20, bodyRx: 235, sideOffset: 0.5, partRole: "body_arm", amount: 1.0 });
    const pebbleP = compute25DPerspective({ headYaw: 28, headPitch: 0, bodyYaw: 20, bodyRx: 235, sideOffset: 0, partRole: "body_front", amount: 1.0 });
    const tailP = compute25DPerspective({ headYaw: 28, headPitch: 0, bodyYaw: 20, bodyRx: 235, partRole: "body_tail", amount: 1.0 });

    assert.ok(bodyRootP.sx < 1, "torso root foreshortens gently around center");
    assert.ok(leftArmP.sx > 1, "near arm opens slightly from shoulder pivot");
    assert.ok(rightArmP.sx < 1, "far arm foreshortens from shoulder pivot");
    assert.ok(pebbleP.extraTx > 0 && pebbleP.sx < 1, "front pebble prop rides across curved torso");
    assert.ok(tailP.extraTx < 0, "tail behind torso counter-shifts opposite to facing direction");
  });

  test("projects mechanical robot heads as welded 3D boxes (hinged and prism) with attached antennae and recessed visor", () => {
    const headBaseP = compute25DPerspective({
      headYaw: 25,
      headPitch: 0,
      isMechanical: true,
      headRx: 196,
      headRy: 133,
      partRole: "mech_head_base",
      amount: 1.0,
    });
    const sideLeftPrism = compute25DPerspective({
      headYaw: 25,
      headPitch: 0,
      isMechanical: true,
      mechSideMode: "prism",
      headRx: 196,
      headRy: 133,
      sideOffset: -1,
      partRole: "mech_head_side",
      amount: 1.0,
    });
    const sideLeftHinged = compute25DPerspective({
      headYaw: 25,
      headPitch: 0,
      isMechanical: true,
      mechSideMode: "hinged",
      headRx: 196,
      headRy: 133,
      sideOffset: -1,
      partRole: "mech_head_side",
      amount: 1.0,
    });
    const sideRightP = compute25DPerspective({
      headYaw: 25,
      headPitch: 0,
      isMechanical: true,
      mechSideMode: "hinged",
      headRx: 196,
      headRy: 133,
      sideOffset: 1,
      partRole: "mech_head_side",
      amount: 1.0,
    });
    const nearEarP = compute25DPerspective({
      headYaw: 25,
      headPitch: 0,
      isMechanical: true,
      headRx: 196,
      headRy: 133,
      sideOffset: -1,
      partRole: "mech_ear",
      amount: 1.0,
    });
    const farEarP = compute25DPerspective({
      headYaw: 25,
      headPitch: 0,
      isMechanical: true,
      headRx: 196,
      headRy: 133,
      sideOffset: 1,
      partRole: "mech_ear",
      amount: 1.0,
    });
    const antennaP = compute25DPerspective({
      headYaw: 25,
      headPitch: 0,
      isMechanical: true,
      headRx: 196,
      headRy: 133,
      sideOffset: -0.6,
      partRole: "ear_or_horn",
      amount: 1.0,
    });
    const beaconP = compute25DPerspective({
      headYaw: 25,
      headPitch: 0,
      isMechanical: true,
      headRx: 196,
      headRy: 133,
      partRole: "hair_front",
      amount: 1.0,
    });
    const visorEyeP = compute25DPerspective({
      headYaw: 25,
      headPitch: 0,
      isMechanical: true,
      inVisor: true,
      headRx: 196,
      headRy: 133,
      sideOffset: -0.4,
      partRole: "face_feature",
      amount: 1.0,
    });
    const chestDetailP = compute25DPerspective({
      headYaw: 25,
      headPitch: 0,
      bodyYaw: 20,
      bodyRx: 220,
      sideOffset: 0,
      partRole: "body_detail",
      amount: 1.0,
    });
    const farSpotP = compute25DPerspective({
      headYaw: 25,
      headPitch: 0,
      bodyYaw: 20,
      bodyRx: 220,
      sideOffset: 0.7,
      partRole: "body_detail",
      amount: 1.0,
    });

    assert.ok(headBaseP.sx < 1 && headBaseP.extraTx > 0, "robot front faceplate foreshortens and shifts forward");
    assert.ok(sideLeftPrism.extraTx < 0, `expected prism left side to extrude left, got ${sideLeftPrism.extraTx}`);
    assert.equal(sideLeftPrism.sx, headBaseP.sx, "prism side matches faceplate X scale");
    assert.equal(sideLeftPrism.skewY, 0, "prism side keeps zero skew for seam-free extrusion");

    const expectedHingeDx = headBaseP.extraTx + 196 * (1 - headBaseP.sx);
    assert.ok(
      Math.abs(sideLeftHinged.extraTx - expectedHingeDx) < 1e-6,
      `expected hinged left seam at ${expectedHingeDx}, got ${sideLeftHinged.extraTx}`
    );
    assert.ok(
      sideLeftHinged.sx > 0.2 && sideLeftHinged.sx < 1.0,
      `expected hinged side width to unfold smoothly, got ${sideLeftHinged.sx}`
    );
    assert.equal(sideRightP.extraTx, 0, "occluded right side panel stays tucked at 0");
    assert.ok(Math.abs(antennaP.extraTx - headBaseP.extraTx) < 1e-6, "robot antenna tracks faceplate top plane");
    assert.ok(Math.abs(beaconP.extraTx - headBaseP.extraTx) < 1e-6, "robot beacon tracks faceplate top plane");
    assert.ok(
      Math.abs(visorEyeP.extraTx) <= Math.abs(headBaseP.extraTx) + 1e-6,
      "recessed visor eye never slides past faceplate"
    );
    assert.ok(nearEarP.sx > 1 && farEarP.sx < 1, "near robot ear opens while far ear narrows");
    assert.ok(chestDetailP.extraTx > 0 && chestDetailP.sx < 1, "center chest detail wraps on rounded torso cylinder");
    assert.ok(farSpotP.sx < chestDetailP.sx, "lateral torso spot foreshortens more strongly around cylinder edge");
  });

  test("tier 1 3D ellipsoid curvature, hair_crown vs bangs, body_back, and nested body/robot neck guards", () => {
    // True 3D ellipsoid pitch+yaw cross-term produces different extraTy at center vs edge
    const centerPitch = compute25DPerspective({
      headYaw: 28,
      headPitch: 20,
      sideOffset: 0,
      vertOffset: 0,
      headRx: 122,
      headRy: 159,
      partRole: "face_feature",
      amount: 1.0,
    });
    const edgePitch = compute25DPerspective({
      headYaw: 28,
      headPitch: 20,
      sideOffset: 0.9,
      vertOffset: 0,
      headRx: 122,
      headRy: 159,
      partRole: "face_feature",
      amount: 1.0,
    });
    assert.ok(
      Math.abs(centerPitch.extraTy - edgePitch.extraTy) > 1.5,
      `expected 3D pitch-yaw cross-term arc (center=${centerPitch.extraTy}, edge=${edgePitch.extraTy})`
    );

    // hair_crown stays anchored near cranium mid-plane compared to narrow bangs (hair_front)
    const crownP = compute25DPerspective({
      headYaw: 26,
      headPitch: 0,
      headRx: 122,
      headRy: 159,
      partRole: "hair_crown",
      amount: 1.0,
    });
    const bangsP = compute25DPerspective({
      headYaw: 26,
      headPitch: 0,
      headRx: 122,
      headRy: 159,
      partRole: "hair_front",
      amount: 1.0,
    });
    assert.ok(crownP.extraTx < bangsP.extraTx * 0.5, "wide crown dome shifts much less than front bangs");

    // body_back counter-shifts opposite to bodyYaw
    const bodyBackP = compute25DPerspective({
      headYaw: 25,
      headPitch: 0,
      bodyYaw: 20,
      bodyRx: 222,
      partRole: "body_back",
      amount: 1.0,
    });
    assert.ok(bodyBackP.extraTx < 0, "back hood / cape counter-shifts opposite to torso turn");

    // Nested body descendants (Drawstring_Left_2, robot Neck_Group + Neck_Ring_1_Group) never become body_detail
    const makeNode = (id: string, bbox: { x: number; y: number; width: number; height: number }, children: any[] = []) => {
      const el: any = {
        id,
        tagName: "g",
        children,
        parentElement: null,
        getAttribute: () => "",
        getBBox: () => bbox,
        querySelector: () => null,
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

    const hoodBack = makeNode("Hood_Back_Shell", { x: 262, y: 434, width: 276, height: 114 });
    const torso = makeNode("Body", { x: 178, y: 512, width: 444, height: 282 });
    const cord2 = makeNode("Drawstring_Left_2", { x: 346, y: 658, width: 8, height: 70 });
    const cord1 = makeNode("Drawstring_Left_1", { x: 346, y: 592, width: 8, height: 136 }, [cord2]);
    const orgBody = makeNode("Body_Group", { x: 178, y: 434, width: 444, height: 360 }, [hoodBack, torso, cord1]);
    orgBody.querySelector = (sel: string) => (sel.includes("#Body") ? torso : null);
    const crownEl = makeNode("Hair_Crown_Group", { x: 268, y: 106, width: 264, height: 166 });
    const forelockEl = makeNode("Forelock_Group", { x: 280, y: 138, width: 224, height: 104 });
    const skull = makeNode("Head_Base_Group", { x: 278, y: 152, width: 244, height: 318 });
    const head = makeNode("Head_Group", { x: 240, y: 106, width: 320, height: 364 }, [skull, crownEl, forelockEl]);
    head.querySelector = (sel: string) => (sel.includes("Head_Base_Group") ? skull : null);

    const orgSvg: any = {
      tagName: "svg",
      getAttribute: () => "",
      querySelector: (sel: string) => {
        if (sel.includes("Head_Group") || sel.includes("layer_head")) return head;
        if (sel.includes("Body_Group") || sel.includes("layer_body")) return orgBody;
        return null;
      },
    };
    const orgBindings: RigBinding[] = [
      { el: orgBody, id: "Body_Group", label: "Body_Group", cx: 400, cy: 614, bbox: { x: 178, y: 434, width: 444, height: 360 }, baseTransform: "", directives: [] },
      { el: hoodBack, id: "Hood_Back_Shell", label: "Hood_Back_Shell", cx: 400, cy: 491, bbox: { x: 262, y: 434, width: 276, height: 114 }, baseTransform: "", directives: [] },
      { el: cord1, id: "Drawstring_Left_1", label: "Drawstring_Left_1", cx: 350, cy: 660, bbox: { x: 346, y: 592, width: 8, height: 136 }, baseTransform: "", directives: [] },
      { el: cord2, id: "Drawstring_Left_2", label: "Drawstring_Left_2", cx: 350, cy: 693, bbox: { x: 346, y: 658, width: 8, height: 70 }, baseTransform: "", directives: [] },
      { el: head, id: "Head_Group", label: "Head_Group", cx: 400, cy: 288, bbox: { x: 240, y: 106, width: 320, height: 364 }, baseTransform: "", directives: [{ type: "follow", params: { yaw: "16" } }] },
      { el: crownEl, id: "Hair_Crown_Group", label: "Hair_Crown_Group [Dist {factor: 0.06}]", cx: 400, cy: 189, bbox: { x: 268, y: 106, width: 264, height: 166 }, baseTransform: "", directives: [{ type: "dist", params: { factor: "0.06" } }] },
      { el: forelockEl, id: "Forelock_Group", label: "Forelock_Group [Dist {factor: 0.08}]", cx: 392, cy: 190, bbox: { x: 280, y: 138, width: 224, height: 104 }, baseTransform: "", directives: [{ type: "dist", params: { factor: "0.08" } }] },
    ];
    classifyRigBindings25D(orgSvg, orgBindings);
    assert.equal(orgBindings[1]._partRole, "body_back", "Hood_Back_Shell gets body_back role");
    assert.equal(orgBindings[2]._partRole, "body_detail", "top-level drawstring wraps with torso");
    assert.equal(orgBindings[3]._partRole, "other", "nested Drawstring_Left_2 must not double-transform");
    assert.equal(orgBindings[5]._partRole, "hair_crown", "Hair_Crown_Group gets hair_crown");
    assert.equal(orgBindings[6]._partRole, "hair_front", "Forelock_Group stays hair_front");

    // Mechanical robot WITH Body_Group wired up: Neck_Group and Neck_Ring_1_Group stay "other"
    const neckRing = makeNode("Neck_Ring_1_Group", { x: 330, y: 434, width: 140, height: 12 });
    const robotNeck = makeNode("Neck_Group", { x: 330, y: 420, width: 140, height: 120 }, [neckRing]);
    const robotBody = makeNode("Body_Group", { x: 184, y: 420, width: 432, height: 378 }, [robotNeck]);
    const robotHeadBase = makeNode("Head_Base_Group", { x: 204, y: 174, width: 392, height: 266 });
    const robotHead = makeNode("Head_Group", { x: 144, y: 76, width: 512, height: 364 }, [robotHeadBase]);
    robotHead.querySelector = (sel: string) => (sel.includes("Head_Base_Group") ? robotHeadBase : null);
    const robotSvg: any = {
      tagName: "svg",
      getAttribute: () => "",
      querySelector: (sel: string) => {
        if (sel === "title") return { textContent: "Robot_Avatar" };
        if (sel.includes("Head_Group") || sel.includes("layer_head")) return robotHead;
        if (sel.includes("Body_Group") || sel.includes("layer_body")) return robotBody;
        return null;
      },
    };
    const rBindings: RigBinding[] = [
      { el: robotBody, id: "Body_Group", label: "Body_Group", cx: 400, cy: 609, bbox: { x: 184, y: 420, width: 432, height: 378 }, baseTransform: "", directives: [] },
      { el: robotNeck, id: "Neck_Group", label: "Neck_Group", cx: 400, cy: 480, bbox: { x: 330, y: 420, width: 140, height: 120 }, baseTransform: "", directives: [] },
      { el: neckRing, id: "Neck_Ring_1_Group", label: "Neck_Ring_1_Group", cx: 400, cy: 440, bbox: { x: 330, y: 434, width: 140, height: 12 }, baseTransform: "", directives: [] },
      { el: robotHead, id: "Head_Group", label: "Head_Group", cx: 400, cy: 258, bbox: { x: 144, y: 76, width: 512, height: 364 }, baseTransform: "", directives: [{ type: "follow", params: { yaw: "16" } }] },
    ];
    classifyRigBindings25D(robotSvg, rBindings);
    assert.equal(rBindings[1]._partRole, "other", "robot Neck_Group must never fall through to body_detail");
    assert.equal(rBindings[2]._partRole, "other", "robot Neck_Ring_1_Group must never double-transform");
  });

  test("robot visor clipPath contains direct shape element without invalid <g> wrapper", () => {
    const createdNodes: any[] = [];
    const makeDomNode = (tag: string, attrs: Record<string, string> = {}, bbox?: any): any => {
      const node: any = {
        tagName: tag,
        attrs: { ...attrs },
        dataset: {} as Record<string, string>,
        children: [] as any[],
        parentNode: null,
        parentElement: null,
        get firstChild() {
          return this.children[0] || null;
        },
        get id() {
          return this.attrs.id || "";
        },
        set id(v: string) {
          this.attrs.id = v;
        },
        classList: { contains: () => false },
        getAttribute(k: string) {
          return this.attrs[k] ?? "";
        },
        setAttribute(k: string, v: string) {
          this.attrs[k] = String(v);
        },
        removeAttribute(k: string) {
          delete this.attrs[k];
        },
        appendChild(ch: any) {
          if (ch.parentNode && ch.parentNode.children) {
            const idx = ch.parentNode.children.indexOf(ch);
            if (idx >= 0) ch.parentNode.children.splice(idx, 1);
          }
          ch.parentNode = this;
          ch.parentElement = this;
          this.children.push(ch);
          return ch;
        },
        insertBefore(newNode: any, ref: any) {
          newNode.parentNode = this;
          newNode.parentElement = this;
          const idx = ref ? this.children.indexOf(ref) : -1;
          if (idx >= 0) this.children.splice(idx, 0, newNode);
          else this.children.push(newNode);
          return newNode;
        },
        removeChild(ch: any) {
          const idx = this.children.indexOf(ch);
          if (idx >= 0) this.children.splice(idx, 1);
          ch.parentNode = null;
          ch.parentElement = null;
        },
        remove() {
          if (this.parentNode) this.parentNode.removeChild(this);
        },
        cloneNode() {
          return makeDomNode(this.tagName, { ...this.attrs }, bbox);
        },
        contains(other: any) {
          let cur = other;
          while (cur) {
            if (cur === this) return true;
            cur = cur.parentElement;
          }
          return false;
        },
        getBBox: () => bbox || { x: 0, y: 0, width: 0, height: 0 },
        querySelector(sel: string) {
          if (sel === "defs") return this.children.find((c: any) => c.tagName === "defs") || null;
          if (sel.startsWith("#") && !sel.includes(",") && !sel.includes(" ")) {
            const targetId = sel.slice(1);
            const walk = (n: any): any => {
              if (n.attrs?.id === targetId) return n;
              for (const c of n.children || []) {
                const hit = walk(c);
                if (hit) return hit;
              }
              return null;
            };
            return walk(this);
          }
          if (sel.includes("Visor_Glass")) return visor;
          if (sel.includes("Head_Base_Group")) return headBase;
          if (sel.includes("Head_Group") || sel.includes("layer_head")) return head;
          if (sel === "title") return { textContent: "Robot_Avatar" };
          return null;
        },
        querySelectorAll: () => [],
      };
      return node;
    };

    const defs = makeDomNode("defs");
    const visor = makeDomNode("path", { id: "Head_Visor_Glass", d: "M256 232 L544 232 L544 336 L256 336 Z" }, { x: 256, y: 232, width: 288, height: 104 });
    const eyeL = makeDomNode("g", { id: "Eye_Open_Left_Group" }, { x: 284, y: 248, width: 76, height: 76 });
    const headBase = makeDomNode("g", { id: "Head_Base_Group" }, { x: 204, y: 174, width: 392, height: 266 });
    headBase.appendChild(visor);
    const head = makeDomNode("g", { id: "Head_Group" }, { x: 144, y: 76, width: 512, height: 364 });
    head.appendChild(headBase);
    head.appendChild(eyeL);
    const sideL = makeDomNode("g", { id: "Head_Side_Left_Group" }, { x: 204, y: 174, width: 106, height: 266 });
    head.appendChild(sideL);

    const svg = makeDomNode("svg");
    svg.ownerDocument = {
      createElementNS: (_ns: string, tag: string) => {
        const n = makeDomNode(tag);
        createdNodes.push(n);
        return n;
      },
    };
    svg.appendChild(defs);
    svg.appendChild(head);

    const bindings: RigBinding[] = [
      { el: head, id: "Head_Group", label: "Head_Group", cx: 400, cy: 258, bbox: { x: 144, y: 76, width: 512, height: 364 }, baseTransform: "", directives: [{ type: "follow", params: { yaw: "16" } }] },
      { el: eyeL, id: "Eye_Open_Left_Group", label: "Eye_Open_Left_Group", cx: 322, cy: 286, bbox: { x: 284, y: 248, width: 76, height: 76 }, baseTransform: "", directives: [] },
      { el: sideL, id: "Head_Side_Left_Group", label: "Head_Side_Left_Group", cx: 257, cy: 307, bbox: { x: 204, y: 174, width: 106, height: 266 }, baseTransform: "", directives: [] },
    ];

    classifyRigBindings25D(svg, bindings);

    const clipEl = defs.children.find((c: any) => c.attrs.id === "svgtuber_visor_clip");
    assert.ok(clipEl, "expected #svgtuber_visor_clip to be created in <defs>");
    assert.equal(clipEl.children.length, 1, "expected exactly one direct child in <clipPath>");
    assert.equal(clipEl.children[0].tagName, "path", "expected direct <path> child (no invalid <g> wrapper)");
    assert.equal(clipEl.children[0].attrs.id, "svgtuber_visor_clip_shape");

    const sideBinding = bindings.find((b) => b.id === "Head_Side_Left_Group");
    assert.equal(sideBinding?._mechSideMode, "prism", "chamfered side panel defaults to prism mode");

    // Grouped visor source (<g transform="translate(4, 2)"><path .../></g>) flattens direct shapes
    // into <clipPath> with zero <g> children and preserves baseTransform.
    const makeGroupDomNode = (tag: string, attrs: Record<string, string> = {}, bbox?: any): any => {
      const node = makeDomNode(tag, attrs, bbox);
      node.querySelector = (sel: string) => {
        const findById = (n: any, predicate: (cand: any) => boolean): any => {
          for (const c of n.children || []) {
            if (predicate(c)) return c;
            const hit = findById(c, predicate);
            if (hit) return hit;
          }
          return null;
        };
        if (sel === "defs") return node.children.find((c: any) => c.tagName === "defs") || null;
        if (sel === "title") return { textContent: "Robot_Avatar" };
        if (sel.startsWith("#") && !sel.includes(",") && !sel.includes(" ")) {
          const targetId = sel.slice(1);
          return findById(node, (c) => c.attrs?.id === targetId);
        }
        if (sel.includes("Visor_Glass")) return findById(node, (c) => (c.attrs?.id || "").includes("Visor_Glass"));
        if (sel.includes("Head_Base_Group")) return findById(node, (c) => c.attrs?.id === "Head_Base_Group");
        if (sel.includes("Head_Group") || sel.includes("layer_head")) return findById(node, (c) => c.attrs?.id === "Head_Group");
        return null;
      };
      node.querySelectorAll = (sel: string) => {
        if (!sel.includes("path")) return [];
        const out: any[] = [];
        const walk = (n: any) => {
          for (const c of n.children || []) {
            if (["path", "rect", "circle", "ellipse", "polygon", "polyline"].includes(c.tagName)) {
              out.push(c);
            }
            walk(c);
          }
        };
        walk(node);
        return out;
      };
      return node;
    };
    const defsG = makeGroupDomNode("defs");
    const visorGroupPath = makeGroupDomNode(
      "path",
      { id: "Head_Visor_Glass_Inner", d: "M256 232 L544 232 L544 336 L256 336 Z" },
      { x: 256, y: 232, width: 288, height: 104 }
    );
    const visorGroup = makeGroupDomNode(
      "g",
      { id: "Head_Visor_Glass", transform: "translate(4, 2)" },
      { x: 256, y: 232, width: 288, height: 104 }
    );
    visorGroup.appendChild(visorGroupPath);
    const eyeLG = makeGroupDomNode("g", { id: "Eye_Open_Left_Group" }, { x: 284, y: 248, width: 76, height: 76 });
    const headBaseG = makeGroupDomNode("g", { id: "Head_Base_Group" }, { x: 204, y: 174, width: 392, height: 266 });
    headBaseG.appendChild(visorGroup);
    const headG = makeGroupDomNode("g", { id: "Head_Group" }, { x: 144, y: 76, width: 512, height: 364 });
    headG.appendChild(headBaseG);
    headG.appendChild(eyeLG);
    const svgG = makeGroupDomNode("svg");
    svgG.ownerDocument = {
      createElementNS: (_ns: string, tag: string) => makeGroupDomNode(tag),
    };
    svgG.querySelector = (sel: string) => {
      if (sel === "defs") return defsG;
      if (sel.includes("Visor_Glass")) return visorGroup;
      if (sel.includes("Head_Base_Group")) return headBaseG;
      if (sel.includes("Head_Group") || sel.includes("layer_head")) return headG;
      if (sel === "title") return { textContent: "Robot_Avatar" };
      return null;
    };
    svgG.appendChild(defsG);
    svgG.appendChild(headG);

    const gBindings: RigBinding[] = [
      { el: headG, id: "Head_Group", label: "Head_Group", cx: 400, cy: 258, bbox: { x: 144, y: 76, width: 512, height: 364 }, baseTransform: "", directives: [{ type: "follow", params: { yaw: "16" } }] },
      { el: eyeLG, id: "Eye_Open_Left_Group", label: "Eye_Open_Left_Group", cx: 322, cy: 286, bbox: { x: 284, y: 248, width: 76, height: 76 }, baseTransform: "", directives: [] },
    ];
    classifyRigBindings25D(svgG, gBindings);

    const clipElG = defsG.children.find((c: any) => c.attrs.id === "svgtuber_visor_clip");
    assert.ok(clipElG, "expected #svgtuber_visor_clip to be created for grouped visor source");
    assert.equal(clipElG.children.length, 1, "expected flattened direct primitive child inside <clipPath>");
    assert.equal(clipElG.children[0].tagName, "path", "expected no <g> wrapper inside <clipPath>");
    assert.equal(clipElG.children[0].attrs.id, "svgtuber_visor_clip_shape");
    assert.equal(clipElG.children[0].attrs.class, "svgtuber-visor-clip-shape");
    assert.equal(clipElG.children[0].attrs.transform, "translate(4, 2)");
    assert.equal(clipElG.children[0].dataset.baseTransform, "translate(4, 2)");
  });
});
