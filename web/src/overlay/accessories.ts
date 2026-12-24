/**
 * Accessory Mounting, Anchoring and Transform Logic
 */

import type { AccessoryConfig } from "../shared/types.ts";
import type { PartRole25D, Perspective25DResult } from "./rig.ts";

export interface AnchorPoint {
  x: number;
  y: number;
}

export interface Accessory25DClassification {
  partRole: PartRole25D;
  sideOffset: number;
  vertOffset: number;
  bilateralWide: boolean;
}

export interface ClassifyAccessory25DOptions {
  file?: string;
  name?: string;
  id?: string;
  order?: string;
  isBodyTarget: boolean;
  finalX: number;
  finalY: number;
  headCenterCx: number;
  headCenterCy: number;
  headRx: number;
  headRy: number;
  bodyCenterCx: number;
  bodyRx: number;
}

function clampUnit(v: number): number {
  if (!isFinite(v) || isNaN(v)) return 0;
  return Math.max(-1, Math.min(1, v));
}

export function classifyAccessory25D(opts: ClassifyAccessory25DOptions): Accessory25DClassification {
  const tok = `${opts.file || ""} ${opts.name || ""} ${opts.id || ""}`
    .replace(/[_.-]+/g, " ")
    .toLowerCase();

  if (opts.isBodyTarget) {
    const sideOffset = clampUnit((opts.finalX - opts.bodyCenterCx) / Math.max(40, opts.bodyRx));
    const partRole: PartRole25D =
      opts.order === "back" || /\b(cape|cloak|wing|wings|backpack|tail)\b/.test(tok)
        ? "body_back"
        : "body_front";
    return { partRole, sideOffset, vertOffset: 0, bilateralWide: false };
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

  if (
    /\b(ears?|horns?|antenna?e?|hat|cap|beanie|crown|tiara|halo|bow|headphones?)\b/.test(tok) &&
    vertOffset < -0.15
  ) {
    return { partRole: "hair_crown", sideOffset, vertOffset, bilateralWide: false };
  }

  return { partRole: "face_feature", sideOffset, vertOffset, bilateralWide: false };
}

export function computeAnchorCenter(
  bbox: { x: number; y: number; width: number; height: number }
): AnchorPoint {
  return {
    x: bbox.x + bbox.width / 2,
    y: bbox.y + bbox.height / 2,
  };
}

export function buildAccessoryTransform(
  acc: AccessoryConfig,
  anchor: AnchorPoint
): string {
  const finalX = anchor.x + (acc.x || 0);
  const finalY = anchor.y + (acc.y || 0);
  const rot = acc.rotation || 0;
  const sx = acc.scaleX !== undefined ? acc.scaleX : 1.0;
  const sy = acc.scaleY !== undefined ? acc.scaleY : 1.0;

  return `translate(${finalX}, ${finalY}) rotate(${rot}) scale(${sx}, ${sy})`;
}

export function buildAccessoryTransform25D(
  acc: AccessoryConfig,
  anchor: AnchorPoint,
  p25?: Perspective25DResult | null
): string {
  if (!p25) {
    return buildAccessoryTransform(acc, anchor);
  }
  const finalX = anchor.x + (acc.x || 0) + (p25.extraTx || 0);
  const finalY = anchor.y + (acc.y || 0) + (p25.extraTy || 0);
  const rot = acc.rotation || 0;
  const accSx = acc.scaleX !== undefined ? acc.scaleX : 1.0;
  const accSy = acc.scaleY !== undefined ? acc.scaleY : 1.0;

  const parts: string[] = [`translate(${finalX.toFixed(2)}, ${finalY.toFixed(2)})`];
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

export function isAccessoryVisible(
  acc: AccessoryConfig,
  activeExpressions: Record<string, boolean> = {}
): boolean {
  if (!acc.enabled) return false;

  const trigger = (acc.expression || "").trim().toLowerCase();
  if (!trigger) return true; // Always visible

  const exprName = trigger.startsWith("is") && trigger.length > 2 ? trigger.substring(2) : trigger;
  return Boolean(activeExpressions[exprName] || activeExpressions[trigger]);
}
