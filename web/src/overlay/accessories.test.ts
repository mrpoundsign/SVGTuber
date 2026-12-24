import { test, describe } from "node:test";
import assert from "node:assert/strict";
import {
  computeAnchorCenter,
  buildAccessoryTransform,
  buildAccessoryTransform25D,
  classifyAccessory25D,
  isAccessoryVisible,
} from "./accessories.ts";
import { compute25DPerspective } from "./rig.ts";
import type { AccessoryConfig } from "../shared/types.ts";

describe("Accessory System", () => {
  test("computeAnchorCenter finds middle of bounding box", () => {
    const center = computeAnchorCenter({ x: 100, y: 200, width: 50, height: 80 });
    assert.equal(center.x, 125);
    assert.equal(center.y, 240);
  });

  test("buildAccessoryTransform produces correct CSS transform string", () => {
    const acc: AccessoryConfig = {
      id: "acc_1",
      file: "glasses.svg",
      name: "Glasses",
      target: "layer_head",
      x: 10,
      y: -5,
      scaleX: 1.2,
      scaleY: 1.2,
      rotation: 15,
      order: "front",
      enabled: true,
      expression: "",
    };
    const anchor = { x: 200, y: 150 };
    const transform = buildAccessoryTransform(acc, anchor);
    assert.equal(transform, "translate(210, 145) rotate(15) scale(1.2, 1.2)");
  });

  test("buildAccessoryTransform25D falls back to base transform when p25 is null", () => {
    const acc: AccessoryConfig = {
      id: "acc_1",
      file: "sunglasses.svg",
      name: "Sunglasses",
      target: "layer_head",
      x: 0,
      y: 10,
      scaleX: 1,
      scaleY: 1,
      rotation: 0,
      order: "front",
      enabled: true,
      expression: "",
    };
    assert.equal(
      buildAccessoryTransform25D(acc, { x: 400, y: 300 }, null),
      buildAccessoryTransform(acc, { x: 400, y: 300 })
    );
  });

  test("classifyAccessory25D and buildAccessoryTransform25D follow head and body 2.5D perspective", () => {
    const geom = {
      headCenterCx: 400,
      headCenterCy: 300,
      headRx: 122,
      headRy: 159,
      bodyCenterCx: 400,
      bodyRx: 222,
    };

    // Centered sunglasses on organic head: bilateralWide face_feature
    const glassesCls = classifyAccessory25D({
      ...geom,
      file: "sunglasses.svg",
      name: "Sunglasses",
      id: "acc_glasses",
      order: "front",
      isBodyTarget: false,
      finalX: 400,
      finalY: 308,
    });
    assert.equal(glassesCls.partRole, "face_feature");
    assert.equal(glassesCls.bilateralWide, true);

    const glassesP25 = compute25DPerspective({
      headYaw: 25,
      headPitch: 10,
      isMechanical: false,
      sideOffset: glassesCls.sideOffset,
      vertOffset: glassesCls.vertOffset,
      headRx: geom.headRx,
      headRy: geom.headRy,
      partRole: glassesCls.partRole,
      bilateralWide: glassesCls.bilateralWide,
      inVisor: false,
      amount: 1.0,
    });
    assert.ok(glassesP25.extraTx > 10, `expected sunglasses to shift right on +25 yaw, got ${glassesP25.extraTx}`);
    assert.ok(glassesP25.sx < 1, `expected sunglasses to foreshorten on +25 yaw, got ${glassesP25.sx}`);

    const glassesRobotP25 = compute25DPerspective({
      headYaw: 25,
      headPitch: 0,
      isMechanical: true,
      sideOffset: glassesCls.sideOffset,
      vertOffset: glassesCls.vertOffset,
      headRx: 196,
      headRy: 133,
      partRole: glassesCls.partRole,
      bilateralWide: glassesCls.bilateralWide,
      inVisor: false,
      amount: 1.0,
    });
    const robotBaseP25 = compute25DPerspective({
      headYaw: 25,
      headPitch: 0,
      isMechanical: true,
      headRx: 196,
      headRy: 133,
      partRole: "mech_head_base",
      amount: 1.0,
    });
    assert.ok(
      Math.abs(glassesRobotP25.extraTx - robotBaseP25.extraTx) < 1e-6,
      "sunglasses on robot faceplate track the exact front plane"
    );

    const accTransform = buildAccessoryTransform25D(
      {
        id: "acc_glasses",
        file: "sunglasses.svg",
        name: "Sunglasses",
        target: "layer_head",
        x: 0,
        y: 8,
        scaleX: 1.1,
        scaleY: 1.0,
        rotation: 5,
        order: "front",
        enabled: true,
        expression: "",
      },
      { x: 400, y: 300 },
      glassesP25
    );
    assert.match(accTransform, /^translate\(/);
    assert.match(accTransform, /scale\(/);
    assert.ok(accTransform.endsWith("rotate(5) scale(1.1, 1)"), `unexpected tail: ${accTransform}`);

    // Top-mounted cat ears wrap as hair_crown
    const catEarsCls = classifyAccessory25D({
      ...geom,
      file: "cat_ears.svg",
      order: "front",
      isBodyTarget: false,
      finalX: 400,
      finalY: 140,
    });
    assert.equal(catEarsCls.partRole, "hair_crown");

    // Side sweat drop rides as non-bilateral face_feature
    const sweatCls = classifyAccessory25D({
      ...geom,
      file: "sweat_drop.svg",
      order: "front",
      isBodyTarget: false,
      finalX: 500,
      finalY: 220,
    });
    assert.equal(sweatCls.partRole, "face_feature");
    assert.equal(sweatCls.bilateralWide, false);

    // Back-ordered head accessory counter-shifts as back_hair
    const backHeadCls = classifyAccessory25D({
      ...geom,
      file: "halo.svg",
      order: "back",
      isBodyTarget: false,
      finalX: 400,
      finalY: 150,
    });
    assert.equal(backHeadCls.partRole, "back_hair");

    // Body front vs back accessories
    const bodyFrontCls = classifyAccessory25D({
      ...geom,
      file: "pin.svg",
      order: "front",
      isBodyTarget: true,
      finalX: 380,
      finalY: 600,
    });
    assert.equal(bodyFrontCls.partRole, "body_front");

    const bodyBackCls = classifyAccessory25D({
      ...geom,
      file: "cape.svg",
      order: "front",
      isBodyTarget: true,
      finalX: 400,
      finalY: 600,
    });
    assert.equal(bodyBackCls.partRole, "body_back");
  });

  test("isAccessoryVisible respects enabled flag and expression triggers", () => {
    const acc: AccessoryConfig = {
      id: "acc_sweat",
      file: "sweat.svg",
      name: "Sweat",
      target: "layer_head",
      x: 0,
      y: 0,
      scaleX: 1,
      scaleY: 1,
      rotation: 0,
      order: "front",
      enabled: true,
      expression: "sweat",
    };

    assert.equal(isAccessoryVisible(acc, { sweat: true }), true);
    assert.equal(isAccessoryVisible(acc, { sweat: false }), false);
    assert.equal(isAccessoryVisible(acc, {}), false);

    // Disabled accessory is never visible
    const disabledAcc = { ...acc, enabled: false };
    assert.equal(isAccessoryVisible(disabledAcc, { sweat: true }), false);

    // Empty expression is always visible if enabled
    const alwaysVisibleAcc = { ...acc, expression: "" };
    assert.equal(isAccessoryVisible(alwaysVisibleAcc, {}), true);
  });
});
