/**
 * Secondary Physics Simulation: Frame Interpolation, Sway, Spring & Bounce Dynamics
 */

import type { ParamFrame } from "../shared/types.ts";

export interface PhysicsOscillatorState {
  current: number;
  velocity: number;
}

export function createPhysicsOscillatorState(initial: number = 0): PhysicsOscillatorState {
  return { current: initial, velocity: 0 };
}

export interface DampedSpringStep {
  position: number;
  velocity: number;
}

/**
 * Exact analytical 2nd-order damped harmonic oscillator step (frame-rate-independent across
 * 30/60/120/144/240 Hz). Produces genuine ease-in from rest and smooth ease-out to target:
 * - zeta >= 1.0: critically damped (zero overshoot, fastest non-oscillatory settle)
 * - zeta ~ 0.78..0.88: plush secondary follow-through with a single subtle cushion and zero ringing
 */
export function stepDampedSpring(
  current: number,
  velocity: number,
  target: number,
  omega: number,
  zeta: number,
  dtSec: number
): DampedSpringStep {
  const dt = Math.min(0.1, Math.max(0.0005, dtSec));
  const w = Math.max(0.5, omega);
  const z = Math.max(0.05, Math.min(2.0, zeta));
  const err = current - target;

  if (Math.abs(err) < 1e-5 && Math.abs(velocity) < 1e-4) {
    return { position: target, velocity: 0 };
  }

  if (z >= 0.999) {
    // Critically-damped exact solution (z = 1)
    const expTerm = Math.exp(-w * dt);
    const c = velocity + w * err;
    const nextPos = target + (err + c * dt) * expTerm;
    const nextVel = (velocity - c * w * dt) * expTerm;
    if (Math.abs(nextPos - target) < 1e-5 && Math.abs(nextVel) < 1e-4) {
      return { position: target, velocity: 0 };
    }
    return { position: nextPos, velocity: nextVel };
  }

  // Underdamped exact analytical solution (0 < z < 1)
  const wd = w * Math.sqrt(1 - z * z);
  const expTerm = Math.exp(-z * w * dt);
  const cosTerm = Math.cos(wd * dt);
  const sinTerm = Math.sin(wd * dt);
  const c1 = err;
  const c2 = (velocity + z * w * err) / wd;

  const nextPos = target + expTerm * (c1 * cosTerm + c2 * sinTerm);
  const nextVel =
    expTerm * ((c2 * wd - z * w * c1) * cosTerm - (c1 * wd + z * w * c2) * sinTerm);

  if (Math.abs(nextPos - target) < 1e-5 && Math.abs(nextVel) < 1e-4) {
    return { position: target, velocity: 0 };
  }
  return { position: nextPos, velocity: nextVel };
}

/**
 * Maps legacy IAMS stiffness (0.08..0.35) & damping (0.70..0.95) parameters to analytical
 * natural frequency omega (rad/s) and high damping ratio zeta (~0.76..0.88) so secondary parts
 * ease smoothly without multi-cycle bobblehead ringing.
 */
export function mapLegacySpringParams(
  stiffness: number = 0.18,
  damping: number = 0.82,
  mass: number = 0.5
): { omega: number; zeta: number } {
  const safeK = Math.max(0.02, Math.min(1.0, isNaN(stiffness) ? 0.18 : stiffness));
  const safeMass = Math.max(0.15, Math.min(2.5, isNaN(mass) ? 0.5 : mass));
  const safeDamp = isNaN(damping) ? 0.82 : damping;
  const massScale = Math.sqrt(0.5 / safeMass);
  const omega = Math.max(5.5, Math.min(24.0, (6.0 + Math.sqrt(safeK) * 17.5) * massScale));
  const zeta = Math.max(0.65, Math.min(0.96, safeDamp * 0.97));
  return { omega, zeta };
}

export function stepOscillator(
  state: PhysicsOscillatorState,
  target: number,
  stiffness: number = 0.15,
  damping: number = 0.82,
  mass: number = 0.5,
  dt: number = 1.0
): number {
  const safeDtSec = Math.min(Math.max(dt, 0.1), 3.0) / 60.0;
  const { omega, zeta } = mapLegacySpringParams(stiffness, damping, mass);
  const res = stepDampedSpring(state.current, state.velocity, target, omega, zeta, safeDtSec);
  state.current = res.position;
  state.velocity = res.velocity;
  return state.current;
}

export interface BounceParams {
  height?: number;
  squash?: number;
  minVolume?: number;
  speed?: number;
  envelope?: number;
}

export interface BounceOutput {
  offsetY: number;
  scaleX: number;
  scaleY: number;
}

/**
 * Smoothly ramps a [0..1] voice bounce envelope with fast attack and cushioned release
 * so stopping speech settles back to rest smoothly instead of snapping in 1 frame.
 */
export function stepBounceEnvelope(
  currentEnv: number,
  active: boolean,
  dtSec: number,
  attackRate: number = 28,
  releaseRate: number = 11
): number {
  const safeDt = Math.min(0.1, Math.max(0.001, dtSec));
  const target = active ? 1.0 : 0.0;
  const rate = active ? attackRate : releaseRate;
  const alpha = 1.0 - Math.exp(-rate * safeDt);
  const next = currentEnv + (target - currentEnv) * alpha;
  if (!active && next < 0.004) return 0;
  if (active && next > 0.998) return 1.0;
  return next;
}

export function calculateVoiceBounce(
  nowMs: number,
  volume: number,
  isSpeaking: boolean,
  bounceMultiplier: number = 1.0,
  params: BounceParams = {}
): BounceOutput {
  if (bounceMultiplier <= 0) {
    return { offsetY: 0, scaleX: 1.0, scaleY: 1.0 };
  }

  const height = params.height ?? 7;
  const squash = params.squash ?? 0.04;
  const minVol = params.minVolume ?? 0.03;
  const speed = params.speed ?? 16;
  const active = isSpeaking && volume > 0.01;
  const env = params.envelope !== undefined ? Math.max(0, Math.min(1, params.envelope)) : active ? 1.0 : 0.0;

  if (env <= 0.002) {
    return { offsetY: 0, scaleX: 1.0, scaleY: 1.0 };
  }

  const rawNorm = active ? (volume - minVol) / Math.max(0.01, 1.0 - minVol) : 0.25;
  const normVol = Math.min(1.0, Math.max(0.2, rawNorm)) * env;
  const hop = Math.abs(Math.sin(nowMs * speed * 0.001));
  const bounceOffset = -hop * height * normVol * bounceMultiplier;

  let sx = 1.0;
  let sy = 1.0;
  if (squash > 0) {
    sy = 1.0 + hop * squash * normVol * bounceMultiplier;
    sx = 1.0 - hop * squash * 0.5 * normVol * bounceMultiplier;
  }

  return { offsetY: bounceOffset, scaleX: sx, scaleY: sy };
}

const POSE_NUMERIC_KEYS = [
  "headYaw",
  "headPitch",
  "headRoll",
  "headX",
  "headY",
  "headZ",
  "facingYaw",
] as const;

const SMOOTH_EXPR_NUMERIC_KEYS = [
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
  "eyeSquint",
] as const;

const LIP_SYNC_NUMERIC_KEYS = [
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
  "visemeO",
] as const;

export interface SmoothedPoseState {
  initialized: boolean;
  values: Record<string, number>;
  velocities: Record<string, number>;
  deltaYaw: number;
  deltaPitch: number;
  deltaRoll: number;
  deltaVol: number;
}

export function createSmoothedPoseState(): SmoothedPoseState {
  return {
    initialized: false,
    values: {},
    velocities: {},
    deltaYaw: 0,
    deltaPitch: 0,
    deltaRoll: 0,
    deltaVol: 0,
  };
}

/**
 * Interpolates 30 Hz webcam ParamFrames onto the 60-240 Hz display render loop using an exact
 * critically-damped 2nd-order spring-damper (zeta = 1.0). Unlike a 1st-order lerp (which snaps at
 * maximum velocity on frame 1 and only eases out), a critically-damped 2nd-order filter eases IN
 * smoothly from zero velocity at the start of every turn and eases OUT to rest with zero overshoot.
 */
export function stepSmoothedPose(
  state: SmoothedPoseState,
  target: ParamFrame,
  dtSec: number,
  smoothingMult: number = 1.0
): ParamFrame {
  const safeDt = Math.min(0.1, Math.max(0.001, dtSec));
  const mult = smoothingMult > 0 ? smoothingMult : 1.0;

  if (!state.initialized) {
    for (const k of POSE_NUMERIC_KEYS) {
      const v = (target as any)[k];
      if (typeof v === "number" && !isNaN(v)) {
        state.values[k] = v;
        state.velocities[k] = 0;
      }
    }
    for (const k of SMOOTH_EXPR_NUMERIC_KEYS) {
      const v = (target as any)[k];
      if (typeof v === "number" && !isNaN(v)) {
        state.values[k] = v;
        state.velocities[k] = 0;
      }
    }
    for (const k of LIP_SYNC_NUMERIC_KEYS) {
      const v = (target as any)[k];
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

  // Head/body pose uses omega = 18 rad/s (~55ms ease-in peak, ~140ms smooth ease-out settle, 0% overshoot).
  // Facial expressions use omega = 28 rad/s for crisp yet cushioned gaze/brow/smile ease-in-out.
  // Lip-sync/visemes use omega = 48 rad/s so syllable transients stay frame-tight.
  const poseOmega = 18.0 / mult;
  const exprOmega = 28.0 / Math.sqrt(mult);
  const lipOmega = 48.0 / Math.pow(mult, 0.25);

  const prevYaw = state.values.headYaw ?? (target.headYaw || 0);
  const prevPitch = state.values.headPitch ?? (target.headPitch || 0);
  const prevRoll = state.values.headRoll ?? (target.headRoll || 0);
  const prevVol = state.values.audioVolume ?? (target.audioVolume || 0);

  const out: any = { ...target };

  for (const k of POSE_NUMERIC_KEYS) {
    const tv = (target as any)[k];
    if (typeof tv === "number" && !isNaN(tv)) {
      const cur = state.values[k] !== undefined ? state.values[k] : tv;
      const vel = state.velocities[k] || 0;
      const stepped = stepDampedSpring(cur, vel, tv, poseOmega, 1.0, safeDt);
      state.values[k] = stepped.position;
      state.velocities[k] = stepped.velocity;
      out[k] = stepped.position;
    }
  }

  for (const k of SMOOTH_EXPR_NUMERIC_KEYS) {
    const tv = (target as any)[k];
    if (typeof tv === "number" && !isNaN(tv)) {
      const cur = state.values[k] !== undefined ? state.values[k] : tv;
      const vel = state.velocities[k] || 0;
      const stepped = stepDampedSpring(cur, vel, tv, exprOmega, 1.0, safeDt);
      state.values[k] = stepped.position;
      state.velocities[k] = stepped.velocity;
      out[k] = stepped.position;
    }
  }

  for (const k of LIP_SYNC_NUMERIC_KEYS) {
    const tv = (target as any)[k];
    if (typeof tv === "number" && !isNaN(tv)) {
      const cur = state.values[k] !== undefined ? state.values[k] : tv;
      const vel = state.velocities[k] || 0;
      const stepped = stepDampedSpring(cur, vel, tv, lipOmega, 1.0, safeDt);
      state.values[k] = stepped.position;
      state.velocities[k] = stepped.velocity;
      out[k] = stepped.position;
    }
  }

  state.deltaYaw = (state.values.headYaw ?? 0) - prevYaw;
  state.deltaPitch = (state.values.headPitch ?? 0) - prevPitch;
  state.deltaRoll = (state.values.headRoll ?? 0) - prevRoll;
  state.deltaVol = Math.max(0, (state.values.audioVolume ?? 0) - prevVol);

  return out as ParamFrame;
}
