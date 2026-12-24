import { test, describe } from "node:test";
import assert from "node:assert/strict";
import {
  createPhysicsOscillatorState,
  stepOscillator,
  stepDampedSpring,
  mapLegacySpringParams,
  calculateVoiceBounce,
  stepBounceEnvelope,
  createSmoothedPoseState,
  stepSmoothedPose,
} from "./physics.ts";
import type { ParamFrame } from "../shared/types.ts";

describe("Physics & Dynamics", () => {
  test("stepOscillator smoothly tracks target angle/displacement", () => {
    const state = createPhysicsOscillatorState(0);
    const target = 15;

    for (let i = 0; i < 120; i++) {
      stepOscillator(state, target, 0.15, 0.82, 0.5, 1.0);
    }

    assert.ok(
      Math.abs(state.current - target) < 0.1,
      `Expected oscillator to converge to ${target}, got ${state.current}`
    );
  });

  test("calculateVoiceBounce returns zero offset when not speaking", () => {
    const res = calculateVoiceBounce(1000, 0, false, 1.0);
    assert.equal(res.offsetY, 0);
    assert.equal(res.scaleX, 1.0);
    assert.equal(res.scaleY, 1.0);
  });

  test("calculateVoiceBounce computes vertical bob and squash when speaking", () => {
    // at a sine peak
    const res = calculateVoiceBounce(100, 0.5, true, 1.0, { height: 10, squash: 0.1, speed: 15 });
    assert.ok(res.offsetY <= 0, `Expected negative Y bob, got ${res.offsetY}`);
    assert.ok(res.scaleY >= 1.0, `Expected scaleY stretch >= 1, got ${res.scaleY}`);
    assert.ok(res.scaleX <= 1.0, `Expected scaleX squash <= 1, got ${res.scaleX}`);
  });

  test("calculateVoiceBounce respects zero bounce multiplier", () => {
    const res = calculateVoiceBounce(1000, 0.8, true, 0.0);
    assert.equal(res.offsetY, 0);
    assert.equal(res.scaleX, 1.0);
    assert.equal(res.scaleY, 1.0);
  });

  test("stepBounceEnvelope cushions voice bounce release instead of 1-frame snap", () => {
    let env = 0;
    for (let i = 0; i < 10; i++) {
      env = stepBounceEnvelope(env, true, 1 / 60);
    }
    assert.ok(env > 0.9, `Expected fast bounce attack > 0.9, got ${env}`);

    // First frame after speech stops should decay smoothly rather than snapping straight to 0
    const releaseFrame1 = stepBounceEnvelope(env, false, 1 / 60);
    assert.ok(releaseFrame1 > 0.5 && releaseFrame1 < env, `Expected cushioned release, got ${releaseFrame1}`);

    for (let i = 0; i < 60; i++) {
      env = stepBounceEnvelope(env, false, 1 / 60);
    }
    assert.equal(env, 0);
  });

  test("stepSmoothedPose interpolates 30 Hz webcam steps across 120 Hz render frames with continuous deltas", () => {
    const state = createSmoothedPoseState();
    const baseFrame: ParamFrame = {
      type: "param_frame",
      t: 0,
      present: true,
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
    };

    // First frame initializes without lag from zero
    const initOut = stepSmoothedPose(state, baseFrame, 1 / 120);
    assert.equal(initOut.headYaw, 0);

    // Next 30 Hz webcam frame jumps to +20 deg yaw, rendered across 120 Hz display frames
    const steppedTarget: ParamFrame = { ...baseFrame, t: 33, headYaw: 20, mouthOpen: 0.8 };
    const subFrames: number[] = [];
    const deltas: number[] = [];
    for (let i = 0; i < 60; i++) {
      const f = stepSmoothedPose(state, steppedTarget, 1 / 120);
      subFrames.push(f.headYaw);
      deltas.push(state.deltaYaw);
    }

    // Ease-in: frame 0 starts gently from rest and accelerates over initial frames
    assert.ok(deltas[0] > 0, `Expected positive ease-in start delta, got ${deltas[0]}`);
    assert.ok(
      deltas[0] < deltas[3],
      `Expected ease-in acceleration from rest (delta[0]=${deltas[0]} < delta[3]=${deltas[3]})`
    );

    // Monotonic S-curve with zero overshoot (critically damped ease-out to rest)
    for (let i = 1; i < subFrames.length; i++) {
      assert.ok(subFrames[i] >= subFrames[i - 1] - 1e-6, `Expected monotonic approach at frame ${i}`);
      assert.ok(subFrames[i] <= 20.0001, `Expected zero overshoot past 20 deg, got ${subFrames[i]}`);
    }
    assert.ok(Math.abs(subFrames[subFrames.length - 1] - 20) < 0.05);
  });

  test("stepDampedSpring and mapLegacySpringParams cushion impulses smoothly without bobblehead ringing", () => {
    const { omega, zeta } = mapLegacySpringParams(0.18, 0.82, 0.5);
    assert.ok(zeta >= 0.75, `Expected well-damped zeta >= 0.75, got ${zeta}`);

    // Apply a brisk turn velocity kick and verify it settles in a single subtle cushion without ringing
    let pos = 0;
    let vel = 80;
    let zeroCrossings = 0;
    for (let i = 0; i < 90; i++) {
      const next = stepDampedSpring(pos, vel, 0, omega, zeta, 1 / 60);
      if (i > 1 && Math.abs(pos) > 0.05 && Math.abs(next.position) > 0.05 && Math.sign(pos) !== Math.sign(next.position)) {
        zeroCrossings++;
      }
      pos = next.position;
      vel = next.velocity;
    }
    assert.ok(zeroCrossings <= 1, `Expected at most 1 cushioned zero-crossing (no waggle), got ${zeroCrossings}`);
    assert.ok(Math.abs(pos) < 0.02, `Expected spring to settle cleanly to 0, got ${pos}`);
  });

  test("stepSmoothedPose smoothly eases facingYaw presets instead of snapping in 1 frame", () => {
    const state = createSmoothedPoseState();
    const baseFrame: ParamFrame = {
      type: "param_frame",
      t: 0,
      present: true,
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
      facingYaw: 0,
    };

    const initOut = stepSmoothedPose(state, baseFrame, 1 / 60);
    assert.equal(initOut.facingYaw, 0);

    const targetFrame: ParamFrame = { ...baseFrame, t: 16, facingYaw: 22 };
    const first = stepSmoothedPose(state, targetFrame, 1 / 60);
    assert.ok(
      (first.facingYaw || 0) > 0 && (first.facingYaw || 0) < 5,
      `Expected gentle first-frame facingYaw ease from 0 toward 22, got ${first.facingYaw}`
    );

    let last = first.facingYaw || 0;
    for (let i = 0; i < 60; i++) {
      const f = stepSmoothedPose(state, targetFrame, 1 / 60);
      assert.ok((f.facingYaw || 0) >= last - 1e-6, "Expected monotonic facingYaw approach");
      assert.ok((f.facingYaw || 0) <= 22.0001, "Expected zero overshoot past 22 deg");
      last = f.facingYaw || 0;
    }
    assert.ok(Math.abs(last - 22) < 0.05, `Expected facingYaw to converge to 22, got ${last}`);
  });
});
