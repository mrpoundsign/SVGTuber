import { test, describe } from "node:test";
import assert from "node:assert/strict";
import {
  resolvePivot,
  computeMouthExclusivity,
  computeEyeExclusivity,
  findAnchorTarget,
  compute25DPerspective,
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
});
