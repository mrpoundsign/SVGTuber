/**
 * Guided Fullscreen Pop-Out Calibration Wizard & Glasses/Setup Analyzer
 */

import type { CalibrationProfile } from "../shared/types.ts";
import type { SettingsPayload } from "./settings.ts";

export interface CalibrationSample {
  timestamp: number;
  present: boolean;
  yaw: number;
  pitch: number;
  roll: number;
  x: number;
  y: number;
  z: number;
  blendshapes: Record<string, number>;
  audioVolume: number;
  audioPitchHz?: number;
  audioF1Hz?: number;
  audioF2Hz?: number;
  vowelCue?: "A" | "I" | "U" | "E" | "O";
}

export interface NeutralStepResult {
  neutralYaw: number;
  neutralPitch: number;
  neutralRoll: number;
  neutralX: number;
  neutralY: number;
  neutralZ: number;
  neutralEyeX: number;
  neutralEyeY: number;
  neutralSmile: number;
  neutralMouth: number;
  neutralMouthJitter?: number;
  neutralBrowL: number;
  neutralBrowR: number;
  neutralPucker: number;
  neutralFrown: number;
  neutralCheekPuff: number;
  neutralNoseSneer: number;
  neutralJawX: number;
  neutralSquintL: number;
  neutralSquintR: number;
  blinkOpenL: number;
  blinkOpenR: number;
  noiseGate: number;
  hasFaceSamples?: boolean;
  hasAudioSamples?: boolean;
}

export interface BlinkStepResult {
  blinkClosedL: number;
  blinkClosedR: number;
  glareAssist: boolean;
  blinkThresholdL: number;
  blinkThresholdR: number;
  hasFaceSamples?: boolean;
}

export interface HeadTurnStepResult {
  blinkMaxHeadYaw: number;
  yawMultiplier: number;
  pitchMultiplier: number;
  earlyOcclusionDetected: boolean;
  hasFaceSamples?: boolean;
}

export interface VoiceSmileStepResult {
  smileWeightL: number;
  smileWeightR: number;
  smileThreshold: number;
  mouthGain: number;
  mouthThreshold?: number;
  micGain: number;
  neutralPitchHz?: number;
  vowelFormants?: Record<string, number[]>;
  smileBlinkIntrusionL?: number;
  smileBlinkIntrusionR?: number;
  hasFaceSamples?: boolean;
  hasAudioSamples?: boolean;
}

export function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function percentile(values: number[], p: number): number {
  if (!values || values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = clamp((sorted.length - 1) * p, 0, sorted.length - 1);
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sorted[lo];
  const frac = idx - lo;
  return sorted[lo] * (1 - frac) + sorted[hi] * frac;
}

export function median(values: number[]): number {
  return percentile(values, 0.5);
}

/**
 * Combines MediaPipe ARKit blendshape closure with geometric 3D landmark EAR closure,
 * plus optional eyeSquint/cheekSquint and eyeWide disambiguation:
 * - Suppresses false smile-induced blinks when smiling pushes cheeks into glasses rims
 * - Rescues solo winks behind glasses glare when non-smile orbicularis oculi squint is active
 * - Dampens sympathetic blink bleed on the opposite eye when eyeWide is active
 */
export function fuseBlinkScoreClient(
  blendshapeBlink: number,
  earBlink?: number,
  eyeSquintOrCheek = 0,
  smile = 0,
  eyeWide = 0
): number {
  let b = clamp(blendshapeBlink || 0, 0, 1);
  if (earBlink === undefined || earBlink === null || isNaN(earBlink)) {
    if (smile >= 0.4 && eyeSquintOrCheek >= 0.3 && b < 0.72) {
      b = Math.max(0, b - Math.min(0.14, (smile - 0.35) * eyeSquintOrCheek * 0.35));
    } else if (smile < 0.18 && eyeSquintOrCheek >= 0.35 && b >= 0.22) {
      b = Math.min(1, b + eyeSquintOrCheek * 0.14);
    }
    if (eyeWide >= 0.2 && b < 0.55) {
      b = Math.max(0, b - eyeWide * 0.22);
    }
    return clamp(b, 0, 1);
  }
  const e = clamp(earBlink, 0, 1);
  if (smile >= 0.35 && eyeSquintOrCheek >= 0.25 && e < b - 0.08) {
    return clamp(e * 0.75 + b * 0.25, 0, 1);
  }
  let blended = b * 0.65 + e * 0.35;
  if (e > b + 0.12) {
    blended = Math.max(blended, e * 0.9);
  }
  if (smile < 0.18 && eyeSquintOrCheek >= 0.35 && blended >= 0.22) {
    blended = Math.min(1, blended + eyeSquintOrCheek * 0.12);
  }
  if (eyeWide >= 0.2 && blended < 0.55) {
    blended = Math.max(0, blended - eyeWide * 0.22);
  }
  return clamp(blended, 0, 1);
}

/**
 * Normalizes a raw/fused blink value using the calibrated [openFloor .. closedCeiling] range.
 */
export function remapBlinkClient(
  raw: number,
  openFloor: number = 0,
  closedCeiling: number = 1
): number {
  const r = clamp(raw || 0, 0, 1);
  if (openFloor <= 0 && (closedCeiling <= 0 || closedCeiling >= 0.999)) {
    return r;
  }
  const ceil = closedCeiling <= 0 ? 1.0 : closedCeiling;
  const span = Math.max(0.08, ceil - openFloor);
  return clamp((r - openFloor) / span, 0, 1);
}

function extractRawGazeSample(bs: Record<string, number>): { x: number; y: number } {
  const lookRight = ((bs.eyeLookInLeft || 0) + (bs.eyeLookOutRight || 0)) / 2;
  const lookLeft = ((bs.eyeLookOutLeft || 0) + (bs.eyeLookInRight || 0)) / 2;
  const lookUp = ((bs.eyeLookUpLeft || 0) + (bs.eyeLookUpRight || 0)) / 2;
  const lookDown = ((bs.eyeLookDownLeft || 0) + (bs.eyeLookDownRight || 0)) / 2;
  return {
    x: lookLeft - lookRight,
    y: lookDown - lookUp,
  };
}

function extractRawBrowsSample(bs: Record<string, number>): { l: number; r: number } {
  const inner = bs.browInnerUp || 0;
  const upL = Math.max(bs.browOuterUpLeft || 0, inner);
  const upR = Math.max(bs.browOuterUpRight || 0, inner);
  return {
    l: upL - (bs.browDownLeft || 0),
    r: upR - (bs.browDownRight || 0),
  };
}

export function extractRawFrownClient(
  bs: Record<string, number>,
  wL = 0.5,
  wR = 0.5
): number {
  const rawSmile = (bs.mouthSmileLeft || 0) * wL + (bs.mouthSmileRight || 0) * wR;
  const rawPucker = Math.max(bs.mouthPucker || 0, (bs.mouthFunnel || 0) * 0.75);
  const bsFrown = (bs.mouthFrownLeft || 0) * wL + (bs.mouthFrownRight || 0) * wR;
  const geoFrown = (bs.geoFrownLeft || 0) * wL + (bs.geoFrownRight || 0) * wR;
  const nonSmileGate =
    Math.max(0, 1 - rawSmile * 2.5) *
    Math.max(0, 1 - rawPucker * 1.8) *
    Math.max(0, 1 - (bs.jawOpen || 0) * 2.2);
  const shrugPout = ((bs.mouthShrugLower || 0) * 0.55 + (bs.mouthRollLower || 0) * 0.25) * nonSmileGate;
  return clamp(Math.max(bsFrown, Math.max(geoFrown * 0.80, shrugPout)), 0, 1);
}

/**
 * Step 1 Analyzer: Neutral Posture, Resting Open Eyes Behind Glasses & Ambient Mic Silence
 */
export function analyzeNeutralStep(samples: CalibrationSample[]): NeutralStepResult {
  const faceSamples = samples.filter((s) => s.present);
  const audioVolumes = samples.map((s) => s.audioVolume || 0).filter((v) => v >= 0);
  const hasFaceSamples = faceSamples.length > 0;
  const hasAudioSamples = audioVolumes.some((v) => v > 0.0005);

  const p95Noise = hasAudioSamples ? percentile(audioVolumes, 0.95) : 0.025;
  const noiseGate = hasAudioSamples
    ? Number(clamp(Math.max(0.02, p95Noise * 1.45), 0.02, 0.25).toFixed(3))
    : 0.04;

  if (!hasFaceSamples) {
    return {
      neutralYaw: 0,
      neutralPitch: 0,
      neutralRoll: 0,
      neutralX: 0,
      neutralY: 0,
      neutralZ: 0,
      neutralEyeX: 0,
      neutralEyeY: 0,
      neutralSmile: 0,
      neutralMouth: 0,
      neutralMouthJitter: 0,
      neutralBrowL: 0,
      neutralBrowR: 0,
      neutralPucker: 0,
      neutralFrown: 0,
      neutralCheekPuff: 0,
      neutralNoseSneer: 0,
      neutralJawX: 0,
      neutralSquintL: 0,
      neutralSquintR: 0,
      blinkOpenL: 0,
      blinkOpenR: 0,
      noiseGate,
      hasFaceSamples: false,
      hasAudioSamples,
    };
  }

  const fusedL = faceSamples.map((s) =>
    fuseBlinkScoreClient(s.blendshapes.eyeBlinkLeft || 0, s.blendshapes.earBlinkLeft)
  );
  const fusedR = faceSamples.map((s) =>
    fuseBlinkScoreClient(s.blendshapes.eyeBlinkRight || 0, s.blendshapes.earBlinkRight)
  );

  // Use 30th percentile for open-eye floor so an accidental blink during the neutral step is ignored
  const blinkOpenL = Number(clamp(percentile(fusedL, 0.3), 0, 0.45).toFixed(3));
  const blinkOpenR = Number(clamp(percentile(fusedR, 0.3), 0, 0.45).toFixed(3));

  const gazes = faceSamples.map((s) => extractRawGazeSample(s.blendshapes));
  const brows = faceSamples.map((s) => extractRawBrowsSample(s.blendshapes));
  const jawOpens = faceSamples.map((s) => s.blendshapes.jawOpen || 0);
  const neutralMouth = Number(percentile(jawOpens, 0.3).toFixed(3));
  const neutralMouthJitter = Number(
    Math.max(0, percentile(jawOpens, 0.92) - neutralMouth).toFixed(3)
  );
  const p90Frown = percentile(
    faceSamples.map((s) => extractRawFrownClient(s.blendshapes)),
    0.9
  );
  const neutralFrown =
    p90Frown > 0 ? Number(clamp(p90Frown * 1.12 + 0.02, 0, 0.75).toFixed(3)) : 0;

  return {
    neutralYaw: Number(median(faceSamples.map((s) => s.yaw)).toFixed(2)),
    neutralPitch: Number(median(faceSamples.map((s) => s.pitch)).toFixed(2)),
    neutralRoll: Number(median(faceSamples.map((s) => s.roll)).toFixed(2)),
    neutralX: Number(median(faceSamples.map((s) => s.x)).toFixed(3)),
    neutralY: Number(median(faceSamples.map((s) => s.y)).toFixed(3)),
    neutralZ: Number(median(faceSamples.map((s) => s.z)).toFixed(3)),
    neutralEyeX: Number(median(gazes.map((g) => g.x)).toFixed(3)),
    neutralEyeY: Number(median(gazes.map((g) => g.y)).toFixed(3)),
    neutralSmile: Number(
      median(
        faceSamples.map(
          (s) => ((s.blendshapes.mouthSmileLeft || 0) + (s.blendshapes.mouthSmileRight || 0)) / 2
        )
      ).toFixed(3)
    ),
    neutralMouth,
    neutralMouthJitter,
    neutralBrowL: Number(median(brows.map((b) => b.l)).toFixed(3)),
    neutralBrowR: Number(median(brows.map((b) => b.r)).toFixed(3)),
    neutralPucker: Number(
      median(
        faceSamples.map((s) =>
          Math.max(s.blendshapes.mouthPucker || 0, (s.blendshapes.mouthFunnel || 0) * 0.75)
        )
      ).toFixed(3)
    ),
    neutralFrown,
    neutralCheekPuff: Number(
      median(faceSamples.map((s) => s.blendshapes.cheekPuff || 0)).toFixed(3)
    ),
    neutralNoseSneer: Number(
      median(
        faceSamples.map(
          (s) => ((s.blendshapes.noseSneerLeft || 0) + (s.blendshapes.noseSneerRight || 0)) / 2
        )
      ).toFixed(3)
    ),
    neutralJawX: Number(
      median(
        faceSamples.map((s) => (s.blendshapes.jawRight || 0) - (s.blendshapes.jawLeft || 0))
      ).toFixed(3)
    ),
    neutralSquintL: Number(
      percentile(
        faceSamples.map((s) =>
          Math.max(s.blendshapes.eyeSquintLeft || 0, (s.blendshapes.cheekSquintLeft || 0) * 0.85)
        ),
        0.3
      ).toFixed(3)
    ),
    neutralSquintR: Number(
      percentile(
        faceSamples.map((s) =>
          Math.max(s.blendshapes.eyeSquintRight || 0, (s.blendshapes.cheekSquintRight || 0) * 0.85)
        ),
        0.3
      ).toFixed(3)
    ),
    blinkOpenL,
    blinkOpenR,
    noiseGate,
    hasFaceSamples: true,
    hasAudioSamples,
  };
}

/**
 * Step 2 Analyzer: Beep-Synchronized Blinks, Left/Right Winks & Glasses Glare Detection
 */
export function analyzeBeepBlinkStep(
  samples: CalibrationSample[],
  beepTimestamps: number[],
  openL: number,
  openR: number,
  winkTimestamps: number[] = []
): BlinkStepResult {
  const faceSamples = samples.filter((s) => s.present);
  if (faceSamples.length === 0) {
    return {
      blinkClosedL: 1.0,
      blinkClosedR: 1.0,
      glareAssist: false,
      blinkThresholdL: 0.45,
      blinkThresholdR: 0.45,
      hasFaceSamples: false,
    };
  }

  const windowPeaksL: number[] = [];
  const windowPeaksR: number[] = [];

  for (const tBeep of beepTimestamps) {
    const inWin = faceSamples.filter(
      (s) => s.timestamp >= tBeep + 60 && s.timestamp <= tBeep + 900
    );
    if (inWin.length > 0) {
      const maxL = Math.max(
        ...inWin.map((s) =>
          fuseBlinkScoreClient(s.blendshapes.eyeBlinkLeft || 0, s.blendshapes.earBlinkLeft)
        )
      );
      const maxR = Math.max(
        ...inWin.map((s) =>
          fuseBlinkScoreClient(s.blendshapes.eyeBlinkRight || 0, s.blendshapes.earBlinkRight)
        )
      );
      if (maxL > openL + 0.05) windowPeaksL.push(maxL);
      if (maxR > openR + 0.05) windowPeaksR.push(maxR);
    }
  }

  // Analyze single-eye wink windows (Left Wink & Right Wink) to measure:
  // 1) Each eye's solo wink closure ceiling (which is often softer than a bilateral blink)
  // 2) The opposite open eye's sympathetic squint (crosstalk) so thresholds sit cleanly above it
  const winkPeaksL: number[] = [];
  const winkPeaksR: number[] = [];
  const crossTalkL: number[] = [];
  const crossTalkR: number[] = [];

  for (const tWink of winkTimestamps) {
    const inWin = faceSamples.filter(
      (s) => s.timestamp >= tWink + 60 && s.timestamp <= tWink + 1250
    );
    if (inWin.length === 0) continue;

    let bestDiff = 0;
    let bestFusedL = openL;
    let bestFusedR = openR;
    for (const s of inWin) {
      const bs = s.blendshapes;
      const smileVal = ((bs.mouthSmileLeft || 0) + (bs.mouthSmileRight || 0)) * 0.5;
      const sqL = Math.max(bs.eyeSquintLeft || 0, (bs.cheekSquintLeft || 0) * 0.85);
      const sqR = Math.max(bs.eyeSquintRight || 0, (bs.cheekSquintRight || 0) * 0.85);
      const fL = fuseBlinkScoreClient(
        bs.eyeBlinkLeft || 0,
        bs.earBlinkLeft,
        sqL,
        smileVal,
        bs.eyeWideLeft || 0
      );
      const fR = fuseBlinkScoreClient(
        bs.eyeBlinkRight || 0,
        bs.earBlinkRight,
        sqR,
        smileVal,
        bs.eyeWideRight || 0
      );
      const relL = Math.max(0, fL - openL);
      const relR = Math.max(0, fR - openR);
      const diff = Math.abs(relL - relR);
      if (diff > bestDiff) {
        bestDiff = diff;
        bestFusedL = fL;
        bestFusedR = fR;
      }
    }

    const bestRelL = bestFusedL - openL;
    const bestRelR = bestFusedR - openR;
    if (bestRelL > bestRelR + 0.04 && bestRelL > 0.06) {
      winkPeaksL.push(bestFusedL);
      crossTalkR.push(bestFusedR);
    } else if (bestRelR > bestRelL + 0.04 && bestRelR > 0.06) {
      winkPeaksR.push(bestFusedR);
      crossTalkL.push(bestFusedL);
    }
  }

  const allFusedL = faceSamples.map((s) =>
    fuseBlinkScoreClient(s.blendshapes.eyeBlinkLeft || 0, s.blendshapes.earBlinkLeft)
  );
  const allFusedR = faceSamples.map((s) =>
    fuseBlinkScoreClient(s.blendshapes.eyeBlinkRight || 0, s.blendshapes.earBlinkRight)
  );

  let rawClosedL =
    windowPeaksL.length > 0 ? median(windowPeaksL) : percentile(allFusedL, 0.92);
  let rawClosedR =
    windowPeaksR.length > 0 ? median(windowPeaksR) : percentile(allFusedR, 0.92);

  // If the user performed solo winks, use the softer of (bilateral, solo wink * 0.96)
  // so that single-eye winks reliably reach ~0.95-1.0 in remapped space without hovering near threshold
  if (winkPeaksL.length > 0) {
    rawClosedL = Math.min(rawClosedL, median(winkPeaksL) * 0.96);
  }
  if (winkPeaksR.length > 0) {
    rawClosedR = Math.min(rawClosedR, median(winkPeaksR) * 0.96);
  }

  let blinkClosedL = Number(clamp(rawClosedL, openL + 0.1, 1.0).toFixed(3));
  let blinkClosedR = Number(clamp(rawClosedR, openR + 0.1, 1.0).toFixed(3));

  const spanL = blinkClosedL - openL;
  const spanR = blinkClosedR - openR;
  const maxSpan = Math.max(spanL, spanR);
  const minSpan = Math.min(spanL, spanR);

  // If both eyes demonstrated independent solo winks, disable GlareAssist so it never
  // couples the open eye closed during a wink. Otherwise enable GlareAssist when glasses
  // reflection compresses or asymmetries the blink span.
  const bothWinkedCleanly = winkPeaksL.length > 0 && winkPeaksR.length > 0;
  const glareAssist = bothWinkedCleanly
    ? false
    : spanL < 0.28 ||
      spanR < 0.28 ||
      (maxSpan > 0.12 && minSpan < maxSpan * 0.68);

  // If one eye was severely blocked by glare (span < 0.12) while the other eye blinked clearly,
  // borrow a reasonable ceiling so noise doesn't false-trigger the glare eye
  if (spanL < 0.12 && spanR >= 0.2) {
    blinkClosedL = Number(clamp(openL + spanR * 0.85, openL + 0.15, 1.0).toFixed(3));
  } else if (spanR < 0.12 && spanL >= 0.2) {
    blinkClosedR = Number(clamp(openR + spanL * 0.85, openR + 0.15, 1.0).toFixed(3));
  }

  const effSpanL = Math.max(0.08, blinkClosedL - openL);
  const effSpanR = Math.max(0.08, blinkClosedR - openR);
  const restingSamplesL = allFusedL.filter((v) => v < openL + effSpanL * 0.35);
  const restingSamplesR = allFusedR.filter((v) => v < openR + effSpanR * 0.35);
  const restFlutterL =
    restingSamplesL.length > 0
      ? clamp((percentile(restingSamplesL, 0.75) - openL) / effSpanL, 0, 0.25)
      : 0;
  const restFlutterR =
    restingSamplesR.length > 0
      ? clamp((percentile(restingSamplesR, 0.75) - openR) / effSpanR, 0, 0.25)
      : 0;

  const computeBaseThreshold = (effSpan: number, otherSpan: number, restFlutter: number): number => {
    let base =
      effSpan < 0.28
        ? 0.32 + clamp((effSpan - 0.10) / 0.18, 0, 1) * 0.07 + restFlutter * 0.25
        : 0.39 + clamp((effSpan - 0.28) / 0.50, 0, 1) * 0.05 + restFlutter * 0.25;
    if (otherSpan >= 0.2 && effSpan < otherSpan * 0.78) {
      base -= 0.03;
    }
    return base;
  };

  let rawThreshL = computeBaseThreshold(effSpanL, effSpanR, restFlutterL);
  let rawThreshR = computeBaseThreshold(effSpanR, effSpanL, restFlutterR);

  if (crossTalkL.length > 0) {
    const remappedCrossL = remapBlinkClient(Math.max(...crossTalkL), openL, blinkClosedL);
    if (remappedCrossL > 0.08) {
      rawThreshL = Math.max(rawThreshL, remappedCrossL + 0.12, remappedCrossL * 0.65 + 0.26);
    }
  }
  if (crossTalkR.length > 0) {
    const remappedCrossR = remapBlinkClient(Math.max(...crossTalkR), openR, blinkClosedR);
    if (remappedCrossR > 0.08) {
      rawThreshR = Math.max(rawThreshR, remappedCrossR + 0.12, remappedCrossR * 0.65 + 0.26);
    }
  }

  const blinkThresholdL = Number(clamp(rawThreshL, 0.30, 0.68).toFixed(2));
  const blinkThresholdR = Number(clamp(rawThreshR, 0.30, 0.68).toFixed(2));

  return {
    blinkClosedL,
    blinkClosedR,
    glareAssist,
    blinkThresholdL,
    blinkThresholdR,
    hasFaceSamples: true,
  };
}

/**
 * Step 3 Analyzer: Head Turn Multipliers & Early Glasses/Headphone Occlusion Detection
 */
export function analyzeHeadTurnStep(
  samples: CalibrationSample[],
  neutralYaw: number,
  neutralPitch: number,
  openL: number,
  openR: number,
  closedL: number,
  closedR: number
): HeadTurnStepResult {
  const faceSamples = samples.filter((s) => s.present);
  if (faceSamples.length === 0) {
    return {
      blinkMaxHeadYaw: 25,
      yawMultiplier: 1.0,
      pitchMultiplier: 1.0,
      earlyOcclusionDetected: false,
      hasFaceSamples: false,
    };
  }

  const absYaws = faceSamples.map((s) => Math.abs(s.yaw - neutralYaw));
  const absPitches = faceSamples.map((s) => Math.abs(s.pitch - neutralPitch));

  // Detect if the user turned or tilted so far that tracking dropped out (!s.present)
  // immediately after an active yaw or pitch movement, and preserve those extreme peaks.
  let earliestOcclusionYaw = 27;
  let earlyOcclusionDetected = false;
  let lastValidAbsYaw = 0;
  let lastValidAbsPitch = 0;

  for (const s of samples) {
    if (s.present) {
      lastValidAbsYaw = Math.abs(s.yaw - neutralYaw);
      lastValidAbsPitch = Math.abs(s.pitch - neutralPitch);
    } else {
      if (lastValidAbsYaw >= 8) {
        absYaws.push(Math.max(lastValidAbsYaw, 22));
        if (lastValidAbsYaw >= 12 && lastValidAbsYaw < earliestOcclusionYaw) {
          earliestOcclusionYaw = lastValidAbsYaw;
          earlyOcclusionDetected = true;
        }
      }
      if (lastValidAbsPitch >= 4) {
        absPitches.push(Math.max(lastValidAbsPitch, 14));
      }
    }
  }

  const activeYaws = absYaws.filter((y) => y >= 4);
  const activePitches = absPitches.filter((p) => p >= 2.5);
  const p90Yaw = percentile(activeYaws.length > 0 ? activeYaws : absYaws, 0.9);
  const p90Pitch = percentile(activePitches.length > 0 ? activePitches : absPitches, 0.9);

  // Scale natural directional head turns (including side-monitor / off-screen looks) to ~22 deg yaw and ~14 deg pitch
  const yawMultiplier =
    p90Yaw >= 6 ? Number(clamp(22 / p90Yaw, 0.7, 2.0).toFixed(2)) : 1.0;
  const pitchMultiplier =
    p90Pitch >= 4 ? Number(clamp(14 / p90Pitch, 0.7, 2.0).toFixed(2)) : 1.0;

  // Detect the lowest yaw angle (>= 12 deg) where the far-side eye is occluded by glasses rim or headphone cup
  for (const s of faceSamples) {
    const calYaw = s.yaw - neutralYaw;
    const absYaw = Math.abs(calYaw);
    if (absYaw < 12 || absYaw >= earliestOcclusionYaw) continue;

    const remappedL = remapBlinkClient(
      fuseBlinkScoreClient(s.blendshapes.eyeBlinkLeft || 0, s.blendshapes.earBlinkLeft),
      openL,
      closedL
    );
    const remappedR = remapBlinkClient(
      fuseBlinkScoreClient(s.blendshapes.eyeBlinkRight || 0, s.blendshapes.earBlinkRight),
      openR,
      closedR
    );

    // Turning right (+calYaw): Left eye is far-side, Right eye is camera-facing
    if (calYaw > 12 && remappedL >= 0.48 && remappedR < 0.28) {
      earliestOcclusionYaw = absYaw;
      earlyOcclusionDetected = true;
    }
    // Turning left (-calYaw): Right eye is far-side, Left eye is camera-facing
    if (calYaw < -12 && remappedR >= 0.48 && remappedL < 0.28) {
      earliestOcclusionYaw = absYaw;
      earlyOcclusionDetected = true;
    }
  }

  const blinkMaxHeadYaw = earlyOcclusionDetected
    ? Math.round(clamp(earliestOcclusionYaw - 2, 12, 25))
    : 25;

  return {
    blinkMaxHeadYaw,
    yawMultiplier,
    pitchMultiplier,
    earlyOcclusionDetected,
    hasFaceSamples: true,
  };
}

/**
 * Step 4 Analyzer: Smile Asymmetry (Boom Mic Check) & Voice Auto-Gain
 */
export function analyzeVoiceAndSmileStep(
  samples: CalibrationSample[],
  neutralMouth: number,
  neutralSmile: number,
  noiseGate: number,
  neutralMouthJitter = 0
): VoiceSmileStepResult {
  const faceSamples = samples.filter((s) => s.present);
  const audioVolumes = samples.map((s) => s.audioVolume || 0);
  const hasFaceSamples = faceSamples.length > 0;

  let smileWeightL = 0.5;
  let smileWeightR = 0.5;
  let smileThreshold = 0.5;
  let mouthGain = 1.4;
  let mouthThreshold = 0.08;
  let smileBlinkIntrusionL = 0;
  let smileBlinkIntrusionR = 0;

  if (hasFaceSamples) {
    const p90SmileL = percentile(
      faceSamples.map(
        (s) =>
          (s.blendshapes.mouthSmileLeft || 0) +
          (s.blendshapes.cheekSquintLeft || 0) * 0.18
      ),
      0.9
    );
    const p90SmileR = percentile(
      faceSamples.map(
        (s) =>
          (s.blendshapes.mouthSmileRight || 0) +
          (s.blendshapes.cheekSquintRight || 0) * 0.18
      ),
      0.9
    );

    const maxSide = Math.max(p90SmileL, p90SmileR);
    const minSide = Math.min(p90SmileL, p90SmileR);

    // If a boom mic occludes one corner of the mouth during a smile, weight the clearer side higher
    if (maxSide >= 0.25 && minSide < maxSide * 0.65) {
      if (p90SmileL > p90SmileR) {
        smileWeightL = 0.75;
        smileWeightR = 0.25;
      } else {
        smileWeightL = 0.25;
        smileWeightR = 0.75;
      }
    }

    const weightedPeakSmile = p90SmileL * smileWeightL + p90SmileR * smileWeightR;
    const calSmileSpan = Math.max(0, weightedPeakSmile - neutralSmile);
    if (calSmileSpan >= 0.15) {
      const normalizedPeak =
        neutralSmile > 0 && neutralSmile < 0.95
          ? calSmileSpan / (1 - neutralSmile)
          : weightedPeakSmile;
      smileThreshold = Number(clamp(normalizedPeak * 0.62, 0.25, 0.75).toFixed(2));
    }

    // Measure smile-induced cheek/eyelid blink intrusion during active smiling frames
    // so blink thresholds sit safely above open-eye cheek compression behind glasses
    const smilingOpenFrames = faceSamples.filter((s) => {
      const bs = s.blendshapes;
      const sm = (bs.mouthSmileLeft || 0) * smileWeightL + (bs.mouthSmileRight || 0) * smileWeightR;
      const earOpen =
        (bs.earBlinkLeft === undefined || bs.earBlinkLeft < 0.5) &&
        (bs.earBlinkRight === undefined || bs.earBlinkRight < 0.5);
      return sm >= neutralSmile + 0.15 && earOpen;
    });
    if (smilingOpenFrames.length > 0) {
      smileBlinkIntrusionL = Number(
        percentile(
          smilingOpenFrames.map((s) => {
            const bs = s.blendshapes;
            const sm = (bs.mouthSmileLeft || 0) * smileWeightL + (bs.mouthSmileRight || 0) * smileWeightR;
            const sqL = Math.max(bs.eyeSquintLeft || 0, (bs.cheekSquintLeft || 0) * 0.85);
            return fuseBlinkScoreClient(bs.eyeBlinkLeft || 0, bs.earBlinkLeft, sqL, sm, bs.eyeWideLeft || 0);
          }),
          0.75
        ).toFixed(3)
      );
      smileBlinkIntrusionR = Number(
        percentile(
          smilingOpenFrames.map((s) => {
            const bs = s.blendshapes;
            const sm = (bs.mouthSmileLeft || 0) * smileWeightL + (bs.mouthSmileRight || 0) * smileWeightR;
            const sqR = Math.max(bs.eyeSquintRight || 0, (bs.cheekSquintRight || 0) * 0.85);
            return fuseBlinkScoreClient(bs.eyeBlinkRight || 0, bs.earBlinkRight, sqR, sm, bs.eyeWideRight || 0);
          }),
          0.75
        ).toFixed(3)
      );
    }

    const p90Jaw = percentile(
      faceSamples.map((s) => s.blendshapes.jawOpen || 0),
      0.9
    );
    const jawSpan = Math.max(0, p90Jaw - neutralMouth);
    if (jawSpan >= 0.08) {
      mouthGain = Number(clamp(0.75 / jawSpan, 0.9, 2.8).toFixed(1));
    }
    mouthThreshold = Number(
      clamp(Math.max(0.05, neutralMouthJitter * mouthGain * 1.6 + 0.04), 0.04, 0.20).toFixed(2)
    );
  }

  // Speaking volume auto-gain & natural voice fundamental pitch baseline
  const activeSpeechVols = audioVolumes.filter((v) => v > noiseGate * 0.8 && v > 0.005);
  const hasAudioSamples = activeSpeechVols.length > 0;
  let micGain = 1.5;
  if (hasAudioSamples) {
    const p85Vol = percentile(activeSpeechVols, 0.85);
    if (p85Vol > 0.015) {
      micGain = Number(clamp(0.65 / p85Vol, 0.5, 4.0).toFixed(1));
    }
  }

  const activePitchSamples = samples
    .filter((s) => (s.audioVolume || 0) > noiseGate * 0.8 && (s.audioPitchHz || 0) >= 75)
    .map((s) => s.audioPitchHz as number);
  const neutralPitchHz =
    activePitchSamples.length > 0
      ? Number(clamp(median(activePitchSamples), 80, 380).toFixed(1))
      : 165;

  // Per-vowel F1/F2 formant calibration from guided "AH / EE / OO / EH / OH" step
  const vowelFormants: Record<string, number[]> = {};
  const vowelKeys: Array<"A" | "I" | "U" | "E" | "O"> = ["A", "I", "U", "E", "O"];
  for (const vKey of vowelKeys) {
    const vSamples = samples.filter(
      (s) =>
        s.vowelCue === vKey &&
        (s.audioVolume || 0) > noiseGate * 0.8 &&
        (s.audioF1Hz || 0) > 150 &&
        (s.audioF2Hz || 0) > 500
    );
    if (vSamples.length > 0) {
      const medF1 = Number(median(vSamples.map((s) => s.audioF1Hz as number)).toFixed(0));
      const medF2 = Number(median(vSamples.map((s) => s.audioF2Hz as number)).toFixed(0));
      vowelFormants[vKey] = [medF1, medF2];
    }
  }

  return {
    smileWeightL,
    smileWeightR,
    smileThreshold,
    mouthGain,
    mouthThreshold,
    micGain,
    neutralPitchHz,
    vowelFormants: Object.keys(vowelFormants).length > 0 ? vowelFormants : undefined,
    smileBlinkIntrusionL,
    smileBlinkIntrusionR,
    hasFaceSamples,
    hasAudioSamples,
  };
}

/**
 * Combines step results into a complete CalibrationProfile
 */
export function buildCalibrationProfile(
  neutral: NeutralStepResult,
  blink: BlinkStepResult,
  voiceSmile: VoiceSmileStepResult
): CalibrationProfile {
  return {
    calibrated: true,
    neutralYaw: neutral.neutralYaw,
    neutralPitch: neutral.neutralPitch,
    neutralRoll: neutral.neutralRoll,
    neutralX: neutral.neutralX,
    neutralY: neutral.neutralY,
    neutralZ: neutral.neutralZ,
    neutralEyeX: neutral.neutralEyeX,
    neutralEyeY: neutral.neutralEyeY,
    neutralSmile: neutral.neutralSmile,
    neutralMouth: neutral.neutralMouth,
    neutralBrowL: neutral.neutralBrowL,
    neutralBrowR: neutral.neutralBrowR,
    neutralPucker: neutral.neutralPucker,
    neutralFrown: neutral.neutralFrown,
    neutralCheekPuff: neutral.neutralCheekPuff,
    neutralNoseSneer: neutral.neutralNoseSneer,
    neutralJawX: neutral.neutralJawX,
    neutralSquintL: neutral.neutralSquintL,
    neutralSquintR: neutral.neutralSquintR,
    neutralPitchHz: voiceSmile.neutralPitchHz || 165,
    vowelFormants: voiceSmile.vowelFormants,
    blinkOpenL: neutral.blinkOpenL,
    blinkOpenR: neutral.blinkOpenR,
    blinkClosedL: blink.blinkClosedL,
    blinkClosedR: blink.blinkClosedR,
    glareAssist: blink.glareAssist,
    smileWeightL: voiceSmile.smileWeightL,
    smileWeightR: voiceSmile.smileWeightR,
  };
}

export interface MergedGuidedCalibrationResult {
  settings: SettingsPayload;
  profile: CalibrationProfile;
  finalThreshL: number;
  finalThreshR: number;
  calibratedFace: boolean;
  calibratedAudio: boolean;
}

/**
 * Merges Guided Calibration step outputs into an existing SettingsPayload while preserving
 * user settings for any step that had zero face/audio samples (e.g. skipped with Spacebar
 * or run without a microphone/camera active).
 */
export function mergeGuidedCalibrationIntoSettings(
  base: SettingsPayload,
  neutral: NeutralStepResult,
  blink: BlinkStepResult,
  headTurn: HeadTurnStepResult,
  voiceSmile: VoiceSmileStepResult
): MergedGuidedCalibrationResult {
  const existingCal = base.tracking.calibration;
  const hasNeutralFace = neutral.hasFaceSamples !== false;
  const hasBlinkFace = blink.hasFaceSamples !== false;
  const hasTurnFace = headTurn.hasFaceSamples !== false;
  const hasVoiceFace = voiceSmile.hasFaceSamples !== false;
  const hasNeutralAudio = neutral.hasAudioSamples !== false;
  const hasVoiceAudio = voiceSmile.hasAudioSamples !== false;

  const calibratedFace = hasNeutralFace || hasBlinkFace || hasTurnFace || hasVoiceFace;
  const calibratedAudio = hasNeutralAudio || hasVoiceAudio;

  const baseProfile = buildCalibrationProfile(neutral, blink, voiceSmile);
  const profile: CalibrationProfile = {
    ...baseProfile,
    calibrated: calibratedFace || calibratedAudio || Boolean(existingCal?.calibrated),
    neutralYaw: hasNeutralFace ? baseProfile.neutralYaw : (existingCal?.neutralYaw ?? 0),
    neutralPitch: hasNeutralFace ? baseProfile.neutralPitch : (existingCal?.neutralPitch ?? 0),
    neutralRoll: hasNeutralFace ? baseProfile.neutralRoll : (existingCal?.neutralRoll ?? 0),
    neutralX: hasNeutralFace ? baseProfile.neutralX : (existingCal?.neutralX ?? 0),
    neutralY: hasNeutralFace ? baseProfile.neutralY : (existingCal?.neutralY ?? 0),
    neutralZ: hasNeutralFace ? baseProfile.neutralZ : (existingCal?.neutralZ ?? 0),
    neutralEyeX: hasNeutralFace ? baseProfile.neutralEyeX : (existingCal?.neutralEyeX ?? 0),
    neutralEyeY: hasNeutralFace ? baseProfile.neutralEyeY : (existingCal?.neutralEyeY ?? 0),
    neutralSmile: hasNeutralFace ? baseProfile.neutralSmile : (existingCal?.neutralSmile ?? 0),
    neutralMouth: hasNeutralFace ? baseProfile.neutralMouth : (existingCal?.neutralMouth ?? 0),
    neutralBrowL: hasNeutralFace ? baseProfile.neutralBrowL : (existingCal?.neutralBrowL ?? 0),
    neutralBrowR: hasNeutralFace ? baseProfile.neutralBrowR : (existingCal?.neutralBrowR ?? 0),
    neutralPucker: hasNeutralFace ? baseProfile.neutralPucker : (existingCal?.neutralPucker ?? 0),
    neutralFrown: hasNeutralFace ? baseProfile.neutralFrown : (existingCal?.neutralFrown ?? 0),
    neutralCheekPuff: hasNeutralFace ? baseProfile.neutralCheekPuff : (existingCal?.neutralCheekPuff ?? 0),
    neutralNoseSneer: hasNeutralFace ? baseProfile.neutralNoseSneer : (existingCal?.neutralNoseSneer ?? 0),
    neutralJawX: hasNeutralFace ? baseProfile.neutralJawX : (existingCal?.neutralJawX ?? 0),
    neutralSquintL: hasNeutralFace ? baseProfile.neutralSquintL : (existingCal?.neutralSquintL ?? 0),
    neutralSquintR: hasNeutralFace ? baseProfile.neutralSquintR : (existingCal?.neutralSquintR ?? 0),
    blinkOpenL: hasNeutralFace ? baseProfile.blinkOpenL : (existingCal?.blinkOpenL ?? 0),
    blinkOpenR: hasNeutralFace ? baseProfile.blinkOpenR : (existingCal?.blinkOpenR ?? 0),
    blinkClosedL: hasBlinkFace ? baseProfile.blinkClosedL : (existingCal?.blinkClosedL ?? 1.0),
    blinkClosedR: hasBlinkFace ? baseProfile.blinkClosedR : (existingCal?.blinkClosedR ?? 1.0),
    glareAssist: hasBlinkFace ? baseProfile.glareAssist : Boolean(existingCal?.glareAssist),
    smileWeightL: hasVoiceFace ? baseProfile.smileWeightL : (existingCal?.smileWeightL ?? 0.5),
    smileWeightR: hasVoiceFace ? baseProfile.smileWeightR : (existingCal?.smileWeightR ?? 0.5),
    neutralPitchHz: hasVoiceAudio ? baseProfile.neutralPitchHz : (existingCal?.neutralPitchHz ?? 165),
    vowelFormants: hasVoiceAudio && baseProfile.vowelFormants ? baseProfile.vowelFormants : existingCal?.vowelFormants,
  };

  let finalThreshL = hasBlinkFace
    ? blink.blinkThresholdL
    : base.tracking.blinkThresholdL || base.tracking.blinkThreshold || 0.45;
  let finalThreshR = hasBlinkFace
    ? blink.blinkThresholdR
    : base.tracking.blinkThresholdR || base.tracking.blinkThreshold || 0.45;

  if (hasBlinkFace && hasVoiceFace) {
    if (voiceSmile.smileBlinkIntrusionL && voiceSmile.smileBlinkIntrusionL > profile.blinkOpenL) {
      const remappedIntrusionL = remapBlinkClient(
        voiceSmile.smileBlinkIntrusionL,
        profile.blinkOpenL,
        profile.blinkClosedL
      );
      finalThreshL = Number(
        Math.min(0.68, Math.max(finalThreshL, remappedIntrusionL + 0.1)).toFixed(2)
      );
    }
    if (voiceSmile.smileBlinkIntrusionR && voiceSmile.smileBlinkIntrusionR > profile.blinkOpenR) {
      const remappedIntrusionR = remapBlinkClient(
        voiceSmile.smileBlinkIntrusionR,
        profile.blinkOpenR,
        profile.blinkClosedR
      );
      finalThreshR = Number(
        Math.min(0.68, Math.max(finalThreshR, remappedIntrusionR + 0.1)).toFixed(2)
      );
    }
  }

  const nextTracking = {
    ...base.tracking,
    calibration: calibratedFace || calibratedAudio ? profile : (existingCal || profile),
  };

  if (hasBlinkFace) {
    nextTracking.blinkThreshold = finalThreshL;
    nextTracking.blinkThresholdL = finalThreshL;
    nextTracking.blinkThresholdR = finalThreshR;
    nextTracking.stabilizeBlink = true;
  }
  if (hasTurnFace) {
    nextTracking.blinkMaxHeadYaw = headTurn.blinkMaxHeadYaw;
    nextTracking.yawMultiplier = headTurn.yawMultiplier;
    nextTracking.pitchMultiplier = headTurn.pitchMultiplier;
  }
  if (hasVoiceFace) {
    nextTracking.smileThreshold = voiceSmile.smileThreshold;
    nextTracking.mouthGain = voiceSmile.mouthGain;
    if (voiceSmile.mouthThreshold !== undefined) {
      nextTracking.mouthThreshold = voiceSmile.mouthThreshold;
    }
  }

  const nextAudio = { ...base.audio };
  if (hasNeutralAudio) {
    nextAudio.noiseGate = neutral.noiseGate;
  }
  if (hasVoiceAudio) {
    nextAudio.micGain = voiceSmile.micGain;
  }

  return {
    settings: {
      ...base,
      tracking: nextTracking,
      audio: nextAudio,
    },
    profile: nextTracking.calibration as CalibrationProfile,
    finalThreshL,
    finalThreshR,
    calibratedFace,
    calibratedAudio,
  };
}

/**
 * Formats a concise human-readable summary of the active CalibrationProfile for the Studio Tuning UI.
 */
export function formatCalibrationProfileBadge(
  cal?: CalibrationProfile | null
): { calibrated: boolean; text: string } {
  const hasCustomEyeRange =
    Boolean(cal) &&
    ((cal!.blinkOpenL || 0) > 0.005 ||
      (cal!.blinkOpenR || 0) > 0.005 ||
      ((cal!.blinkClosedL ?? 1) > 0 && (cal!.blinkClosedL ?? 1) < 0.995) ||
      ((cal!.blinkClosedR ?? 1) > 0 && (cal!.blinkClosedR ?? 1) < 0.995));
  if (!cal || (!cal.calibrated && !hasCustomEyeRange)) {
    return {
      calibrated: false,
      text: "Uncalibrated (raw 0%→100% eye range, 0° pose offset)",
    };
  }
  const openL = Math.round((cal.blinkOpenL || 0) * 100);
  const closedL = Math.round((cal.blinkClosedL || 1) * 100);
  const openR = Math.round((cal.blinkOpenR || 0) * 100);
  const closedR = Math.round((cal.blinkClosedR || 1) * 100);
  const yawStr = `${(cal.neutralYaw || 0) >= 0 ? "+" : ""}${(cal.neutralYaw || 0).toFixed(1)}°`;
  const pitchStr = `${(cal.neutralPitch || 0) >= 0 ? "+" : ""}${(cal.neutralPitch || 0).toFixed(1)}°`;
  const extras: string[] = [];
  if (cal.glareAssist) extras.push("Glare Assist");
  const vowelCount = cal.vowelFormants ? Object.keys(cal.vowelFormants).length : 0;
  if (vowelCount > 0) extras.push(`${vowelCount} Vowels`);
  const suffix = extras.length > 0 ? ` · ${extras.join(" · ")}` : "";
  return {
    calibrated: true,
    text: `Calibrated: Eyes L ${openL}%→${closedL}% · R ${openR}%→${closedR}% · Pose (${yawStr}, ${pitchStr})${suffix}`,
  };
}

export type CalibrationSubstepId =
  | "step1_neutral"
  | "step2a_blink"
  | "step2b_wink_l"
  | "step2c_wink_r"
  | "step3a_left"
  | "step3b_right"
  | "step3c_up"
  | "step3d_down"
  | "step4a_smile"
  | "step4b_vowel_a"
  | "step4b_vowel_i"
  | "step4b_vowel_u"
  | "step4b_vowel_e"
  | "step4b_vowel_o";

export interface SubstepActivityResult {
  /** Normalized progress toward triggering [0.0 .. 1.0]; >= 1.0 means action is detected */
  level: number;
  /** True when level >= 1.0 */
  active: boolean;
}

/**
 * Evaluates whether the user is actively performing the requested calibration move
 * relative to their Step 1 neutral baseline (or sensible defaults before Step 1 completes).
 */
export function evaluateCalibrationSubstepActivity(
  substepId: CalibrationSubstepId,
  sample: CalibrationSample | null | undefined,
  neutral?: Partial<NeutralStepResult> | null,
  prevTurnSign?: number,
  allowExtremeTurnDropout = false
): SubstepActivityResult {
  if (!sample) {
    return { level: 0, active: false };
  }

  const bs = sample.blendshapes || {};
  const openL = neutral?.blinkOpenL ?? 0.08;
  const openR = neutral?.blinkOpenR ?? 0.08;
  const neutralSqL = neutral?.neutralSquintL ?? 0.04;
  const neutralSqR = neutral?.neutralSquintR ?? 0.04;
  const neutralSmile = neutral?.neutralSmile ?? 0.04;
  const neutralMouth = neutral?.neutralMouth ?? 0.02;
  const neutralPucker = neutral?.neutralPucker ?? 0.04;
  const neutralYaw = neutral?.neutralYaw ?? 0;
  const neutralPitch = neutral?.neutralPitch ?? 0;
  const neutralEyeX = neutral?.neutralEyeX ?? 0;
  const neutralEyeY = neutral?.neutralEyeY ?? 0;
  const noiseGate = neutral?.noiseGate ?? 0.025;

  if (substepId === "step1_neutral") {
    const level = sample.present ? 1.0 : 0.0;
    return { level, active: level >= 1.0 };
  }

  // Voice & vowel substeps can trigger from microphone voice OR optical mouth movement
  if (
    substepId === "step4b_vowel_a" ||
    substepId === "step4b_vowel_i" ||
    substepId === "step4b_vowel_u" ||
    substepId === "step4b_vowel_e" ||
    substepId === "step4b_vowel_o"
  ) {
    const voiceThresh = Math.max(0.018, noiseGate * 1.15);
    const voiceRatio = (sample.audioVolume || 0) / voiceThresh;
    let opticalRatio = 0;
    if (sample.present) {
      const jawDelta = Math.max(0, (bs.jawOpen || 0) - neutralMouth);
      const puckerRaw = Math.max(bs.mouthPucker || 0, (bs.mouthFunnel || 0) * 0.75);
      const puckerDelta = Math.max(0, puckerRaw - neutralPucker);
      const smileRaw = ((bs.mouthSmileLeft || 0) + (bs.mouthSmileRight || 0)) * 0.5;
      const smileDelta = Math.max(0, smileRaw - neutralSmile);
      opticalRatio = Math.max(jawDelta / 0.055, puckerDelta / 0.075, smileDelta / 0.08);
    }
    const level = clamp(Math.max(voiceRatio, opticalRatio * 0.9), 0, 1);
    return { level, active: level >= 1.0 };
  }

  if (!sample.present) {
    // When turning the head far left/right or tilting far down during Step 3,
    // top-mounted webcams can lose face landmarks at the extreme end of the turn.
    // Treat tracking dropout during Step 3 head-turn substeps (once neutral is calibrated
    // or an outbound turn was initiated) as an active extreme head turn so hold capture completes.
    if (
      (substepId === "step3a_left" ||
        substepId === "step3b_right" ||
        substepId === "step3c_up" ||
        substepId === "step3d_down") &&
      (allowExtremeTurnDropout || neutral != null)
    ) {
      return { level: 1.0, active: true };
    }
    return { level: 0, active: false };
  }

  const smileRaw = ((bs.mouthSmileLeft || 0) + (bs.mouthSmileRight || 0)) * 0.5;
  const sqL = Math.max(bs.eyeSquintLeft || 0, (bs.cheekSquintLeft || 0) * 0.85);
  const sqR = Math.max(bs.eyeSquintRight || 0, (bs.cheekSquintRight || 0) * 0.85);
  const fusedL = fuseBlinkScoreClient(
    bs.eyeBlinkLeft || 0,
    bs.earBlinkLeft,
    sqL,
    smileRaw,
    bs.eyeWideLeft || 0
  );
  const fusedR = fuseBlinkScoreClient(
    bs.eyeBlinkRight || 0,
    bs.earBlinkRight,
    sqR,
    smileRaw,
    bs.eyeWideRight || 0
  );

  if (substepId === "step2a_blink") {
    const relL = Math.max(0, fusedL - openL);
    const relR = Math.max(0, fusedR - openR);
    const sqDeltaL = Math.max(0, sqL - neutralSqL) * 0.8;
    const sqDeltaR = Math.max(0, sqR - neutralSqR) * 0.8;
    const signal = Math.max(relL, relR, sqDeltaL, sqDeltaR);
    const level = clamp(signal / 0.085, 0, 1);
    return { level, active: level >= 1.0 };
  }

  if (substepId === "step2b_wink_l") {
    const relL = Math.max(0, fusedL - openL);
    const sqDeltaL = Math.max(0, sqL - neutralSqL) * 0.85;
    const browL = (bs.browDownLeft || 0) * 0.65;
    const signalL = Math.max(relL, sqDeltaL, browL);
    const level = clamp(signalL / 0.065, 0, 1);
    return { level, active: level >= 1.0 };
  }

  if (substepId === "step2c_wink_r") {
    const relR = Math.max(0, fusedR - openR);
    const sqDeltaR = Math.max(0, sqR - neutralSqR) * 0.85;
    const browR = (bs.browDownRight || 0) * 0.65;
    const signalR = Math.max(relR, sqDeltaR, browR);
    const level = clamp(signalR / 0.065, 0, 1);
    return { level, active: level >= 1.0 };
  }

  if (substepId === "step3a_left" || substepId === "step3b_right") {
    const calYaw = sample.yaw - neutralYaw;
    const gaze = extractRawGazeSample(bs);
    const calGazeX = gaze.x - neutralEyeX;
    // If transitioning from 3A to 3B and we know the sign of 3A, require turning toward the opposite side
    if (substepId === "step3b_right" && prevTurnSign && prevTurnSign !== 0) {
      const oppYaw = Math.max(0, -calYaw * Math.sign(prevTurnSign));
      const oppGaze = Math.max(0, -calGazeX * Math.sign(prevTurnSign));
      const level = clamp(Math.max(oppYaw / 4.0, oppGaze / 0.14), 0, 1);
      return { level, active: level >= 1.0 };
    }
    const level = clamp(Math.max(Math.abs(calYaw) / 4.0, Math.abs(calGazeX) / 0.14), 0, 1);
    return { level, active: level >= 1.0 };
  }

  if (substepId === "step3c_up" || substepId === "step3d_down") {
    const calPitch = sample.pitch - neutralPitch;
    const calY = sample.y - (neutral?.neutralY ?? 0);
    const gaze = extractRawGazeSample(bs);
    const calGazeY = gaze.y - neutralEyeY;
    if (substepId === "step3d_down" && prevTurnSign && prevTurnSign !== 0) {
      const oppPitch = Math.max(0, -calPitch * Math.sign(prevTurnSign));
      const oppGaze = Math.max(0, -calGazeY * Math.sign(prevTurnSign));
      const directDownPitch = Math.max(0, calPitch);
      const directDownGaze = Math.max(0, calGazeY);
      const downHeadShift = Math.max(0, -calY);
      const level = clamp(
        Math.max(
          oppPitch / 2.8,
          oppGaze / 0.1,
          directDownPitch / 3.2,
          directDownGaze / 0.12,
          downHeadShift / 2.2
        ),
        0,
        1
      );
      return { level, active: level >= 1.0 };
    }
    const level = clamp(
      Math.max(Math.abs(calPitch) / 2.8, Math.abs(calGazeY) / 0.1, Math.abs(calY) / 2.2),
      0,
      1
    );
    return { level, active: level >= 1.0 };
  }

  if (substepId === "step4a_smile") {
    const cheekBoost = ((bs.cheekSquintLeft || 0) + (bs.cheekSquintRight || 0)) * 0.15;
    const smileDelta = Math.max(0, smileRaw + cheekBoost - neutralSmile);
    const level = clamp(smileDelta / 0.08, 0, 1);
    return { level, active: level >= 1.0 };
  }

  return { level: 0, active: false };
}

/**
 * Procedural Web Audio API synthesizer cues for eyes-free / text-free guided calibration.
 */
export function playCalibrationCue(
  ctx: AudioContext | null | undefined,
  cue: "tick" | "beep" | "step_done" | "complete"
): void {
  if (!ctx) return;
  try {
    if (ctx.state === "suspended") {
      ctx.resume();
    }
    const now = ctx.currentTime;

    const playNote = (
      freq: number,
      startOffset: number,
      duration: number,
      peakGain = 0.14,
      type: OscillatorType = "sine"
    ) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now + startOffset);
      gain.gain.setValueAtTime(0.0001, now + startOffset);
      gain.gain.exponentialRampToValueAtTime(peakGain, now + startOffset + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + startOffset + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + startOffset);
      osc.stop(now + startOffset + duration + 0.01);
    };

    if (cue === "tick") {
      playNote(440, 0, 0.055, 0.08, "sine");
    } else if (cue === "beep") {
      playNote(880, 0, 0.11, 0.18, "triangle");
    } else if (cue === "step_done") {
      playNote(523.25, 0, 0.11, 0.14, "sine"); // C5
      playNote(659.25, 0.1, 0.16, 0.15, "sine"); // E5
    } else if (cue === "complete") {
      playNote(523.25, 0, 0.11, 0.14, "sine"); // C5
      playNote(659.25, 0.1, 0.11, 0.15, "sine"); // E5
      playNote(783.99, 0.2, 0.24, 0.16, "sine"); // G5
    }
  } catch (e) {
    // Ignore audio context errors in headless/restricted environments
  }
}
