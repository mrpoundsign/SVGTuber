/**
 * SVGTuber Studio MediaPipe Face Tracker & WebSocket Client
 * Includes background tab keep-alive (Web Worker ticker + Web Audio API)
 */

import {
  FaceLandmarker,
  FilesetResolver,
  DrawingUtils,
} from "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14";

import type { AudioState, AccessoryConfig, CalibrationProfile, FaceFrame } from "../shared/types.ts";
import {
  extractEulerAngles,
  estimatePoseFromLandmarks,
  computeEyeAspectRatios,
  computeMouthGeometry,
  evaluateOpticalTongue,
} from "./pose.ts";
import {
  analyzeNeutralStep,
  analyzeBeepBlinkStep,
  analyzeHeadTurnStep,
  analyzeVoiceAndSmileStep,
  mergeGuidedCalibrationIntoSettings,
  formatCalibrationProfileBadge,
  fuseBlinkScoreClient,
  remapBlinkClient,
  extractRawFrownClient,
  evaluateCalibrationSubstepActivity,
  playCalibrationCue,
  type CalibrationSample,
  type CalibrationSubstepId,
  type NeutralStepResult,
} from "./calibration-wizard.ts";
import {
  calculateRMS,
  stepAudioVolume,
  evaluateSpeechGate,
  analyzeAudioSpectrum,
  detectShoutAndLaugh,
  type OpticalVisemeHints,
} from "./audio.ts";
import {
  createDefaultSettings,
  mergeSettings,
  createDebouncedSaver,
  type SettingsPayload,
} from "./settings.ts";
import { shouldIgnoreHotkey, resolveHotkeyIndex } from "./expressions.ts";
import {
  nudgePosition,
  nudgeRotation,
  computeLinkedScale,
  formatFittingMirrorUrl,
} from "./dressing-room.ts";
import {
  isCameraAllowedInMode,
  shouldAutoStartCamera,
  getCameraStatus,
  getCameraButtonState,
  computeSessionBannerState,
} from "./camera.ts";
import {
  normalizeVersionTag,
  formatUpdateBadgeText,
  formatAssetSize,
  formatInstallModeLabel,
  computeDownloadPercent,
  type UpdateCheckPayload,
  type UpdateProgressMessage,
} from "./updater.ts";
import {
  normalizeStudioMode,
  normalizeTuningTab,
  parseStreamerMode,
  formatStreamerModeButtonState,
  maskSensitivePath,
  computeFaceCropTransform,
  type StudioMode,
  type TuningTab,
  type FaceCropState,
} from "./studio-modes.ts";

const multiTabBanner = document.getElementById("multi-tab-banner") as HTMLElement | null;
const multiTabMessage = document.getElementById("multi-tab-message") as HTMLElement | null;
const multiTabIcon = document.getElementById("multi-tab-icon") as HTMLElement | null;
const btnTakeControl = document.getElementById("btn-take-control") as HTMLButtonElement | null;

let isSessionActive = true;
let connectedTabsCount = 1;

const video = document.getElementById("webcam") as HTMLVideoElement | null;
const canvas = document.getElementById("landmark-canvas") as HTMLCanvasElement | null;
const canvasCtx = canvas ? canvas.getContext("2d") : null;
const cameraSelect = document.getElementById("camera-select") as HTMLSelectElement | null;
const btnToggleCamera = document.getElementById("btn-toggle-camera") as HTMLButtonElement | null;
const btnCalibrate = document.getElementById("btn-calibrate") as HTMLButtonElement | null;
const btnFaceAutocrop = document.getElementById("btn-face-autocrop") as HTMLButtonElement | null;
const trackingStatus = document.getElementById("tracking-status") as HTMLElement | null;

let faceAutoCropEnabled = true;
let faceCropState: FaceCropState | null = null;

function applyFaceCropTransform(landmarks: any[] | null) {
  if (!video || !canvas) return;
  if (!faceAutoCropEnabled || !webcamRunning) {
    faceCropState = null;
    video.style.transform = "scale(-1, 1)";
    canvas.style.transform = "scale(-1, 1)";
    return;
  }
  const crop = computeFaceCropTransform(landmarks, faceCropState, 0.28);
  faceCropState = crop.state;
  video.style.transform = crop.cssTransform;
  canvas.style.transform = crop.cssTransform;
}

function updateFaceAutocropButtonUI() {
  if (!btnFaceAutocrop) return;
  btnFaceAutocrop.textContent = faceAutoCropEnabled ? "🔍 Auto-Zoom: ON" : "🔍 Auto-Zoom: OFF";
  btnFaceAutocrop.setAttribute("aria-pressed", String(faceAutoCropEnabled));
}
const fpsDisplay = document.getElementById("fps-display") as HTMLElement | null;

// Audio Controls & VU Meter
const micSelect = document.getElementById("mic-select") as HTMLSelectElement | null;
const btnToggleMic = document.getElementById("btn-toggle-mic") as HTMLButtonElement | null;
const modeSelect = document.getElementById("mode-select") as HTMLSelectElement | null;
const settingsModeSelect = document.getElementById("settings-mode-select") as HTMLSelectElement | null;
const vuMeterBar = document.getElementById("vu-meter-bar") as HTMLElement | null;
const noiseGateMarker = document.getElementById("noise-gate-marker") as HTMLElement | null;
const valVuMeter = document.getElementById("val-vu-meter") as HTMLElement | null;

// Gauges
const gaugeYaw = document.getElementById("gauge-yaw") as HTMLElement | null;
const gaugePitch = document.getElementById("gauge-pitch") as HTMLElement | null;
const gaugeRoll = document.getElementById("gauge-roll") as HTMLElement | null;
const gaugeDepthZ = document.getElementById("gauge-depth-z") as HTMLElement | null;
const valYaw = document.getElementById("val-yaw") as HTMLElement | null;
const valPitch = document.getElementById("val-pitch") as HTMLElement | null;
const valRoll = document.getElementById("val-roll") as HTMLElement | null;
const valDepthZ = document.getElementById("val-depth-z") as HTMLElement | null;

const gaugeBlinkL = document.getElementById("gauge-blink-l") as HTMLElement | null;
const gaugeBlinkR = document.getElementById("gauge-blink-r") as HTMLElement | null;
const valBlinkL = document.getElementById("val-blink-l") as HTMLElement | null;
const valBlinkR = document.getElementById("val-blink-r") as HTMLElement | null;
const blinkThresholdMarkerL = document.getElementById("blink-threshold-marker-l") as HTMLElement | null;
const blinkThresholdMarkerR = document.getElementById("blink-threshold-marker-r") as HTMLElement | null;
const gaugeBrowL = document.getElementById("gauge-brow-l") as HTMLElement | null;
const gaugeBrowR = document.getElementById("gauge-brow-r") as HTMLElement | null;
const valBrowL = document.getElementById("val-brow-l") as HTMLElement | null;
const valBrowR = document.getElementById("val-brow-r") as HTMLElement | null;
const gaugeMouthOpen = document.getElementById("gauge-mouth-open") as HTMLElement | null;
const gaugeSmile = document.getElementById("gauge-smile") as HTMLElement | null;
const valSmile = document.getElementById("val-smile") as HTMLElement | null;
const smileThresholdMarker = document.getElementById("smile-threshold-marker") as HTMLElement | null;
const gaugePuckerPuff = document.getElementById("gauge-pucker-puff") as HTMLElement | null;
const valPuckerPuff = document.getElementById("val-pucker-puff") as HTMLElement | null;
const gaugeFrownTongue = document.getElementById("gauge-frown-tongue") as HTMLElement | null;
const valFrownTongue = document.getElementById("val-frown-tongue") as HTMLElement | null;
const frownThresholdMarker = document.getElementById("frown-threshold-marker") as HTMLElement | null;

// Settings Sliders & Inputs
const sliderMouthGain = document.getElementById("slider-mouth-gain") as HTMLInputElement | null;
const sliderMouthThreshold = document.getElementById("slider-mouth-threshold") as HTMLInputElement | null;
const checkboxEnableSmile = (document.getElementById("checkbox-enable-smile") || document.getElementById("check-enable-smile")) as HTMLInputElement | null;
const sliderSmileThreshold = document.getElementById("slider-smile-threshold") as HTMLInputElement | null;
const sliderFrownThreshold = document.getElementById("slider-frown-threshold") as HTMLInputElement | null;
const checkboxWinkIsBlink = (document.getElementById("checkbox-wink-is-blink") || document.getElementById("check-wink-is-blink")) as HTMLInputElement | null;
const checkboxStabilizeBlink = document.getElementById("checkbox-stabilize-blink") as HTMLInputElement | null;
const sliderBlinkMaxYaw = document.getElementById("slider-blink-max-yaw") as HTMLInputElement | null;
const valBlinkMaxYaw = document.getElementById("val-blink-max-yaw") as HTMLElement | null;
const checkboxAutoBlink = (document.getElementById("checkbox-auto-blink") || document.getElementById("check-auto-blink")) as HTMLInputElement | null;
const selectAutoBlinkMode = document.getElementById("select-auto-blink-mode") as HTMLSelectElement | null;
const sliderAutoBlinkInterval = document.getElementById("slider-auto-blink-interval") as HTMLInputElement | null;
const valAutoBlinkInterval = document.getElementById("val-auto-blink-interval") as HTMLElement | null;
const checkboxAutoGaze = (document.getElementById("checkbox-auto-gaze") || document.getElementById("check-auto-gaze")) as HTMLInputElement | null;
const selectAutoGazeMode = document.getElementById("select-auto-gaze-mode") as HTMLSelectElement | null;
const sliderAutoGazeRange = document.getElementById("slider-auto-gaze-range") as HTMLInputElement | null;
const valAutoGazeRange = document.getElementById("val-auto-gaze-range") as HTMLElement | null;
const checkboxAutoTilt = (document.getElementById("checkbox-auto-tilt") || document.getElementById("check-auto-tilt")) as HTMLInputElement | null;
const selectAutoTiltMode = document.getElementById("select-auto-tilt-mode") as HTMLSelectElement | null;
const sliderAutoTiltAmount = document.getElementById("slider-auto-tilt-amount") as HTMLInputElement | null;
const valAutoTiltAmount = document.getElementById("val-auto-tilt-amount") as HTMLElement | null;
const checkboxPhysicsEnabled = (document.getElementById("checkbox-physics-enabled") || document.getElementById("check-physics-enabled")) as HTMLInputElement | null;
const sliderPhysicsAmount = document.getElementById("slider-physics-amount") as HTMLInputElement | null;
const valPhysicsAmount = document.getElementById("val-physics-amount") as HTMLElement | null;

const calibrationProfileBar = document.getElementById("calibration-profile-bar") as HTMLElement | null;
const calibrationProfileSummary = document.getElementById("calibration-profile-summary") as HTMLElement | null;
const btnClearCalibration = document.getElementById("btn-clear-calibration") as HTMLButtonElement | null;

const sliderBlinkThresholdL = document.getElementById("slider-blink-threshold-l") as HTMLInputElement | null;
const sliderBlinkThresholdR = document.getElementById("slider-blink-threshold-r") as HTMLInputElement | null;
const sliderBlinkSyncDelay = document.getElementById("slider-blink-sync-delay") as HTMLInputElement | null;
const sliderEyeGain = document.getElementById("slider-eye-gain") as HTMLInputElement | null;
const sliderBrowGain = document.getElementById("slider-brow-gain") as HTMLInputElement | null;
const sliderYawMultiplier = document.getElementById("slider-yaw-multiplier") as HTMLInputElement | null;
const sliderPitchMultiplier = document.getElementById("slider-pitch-multiplier") as HTMLInputElement | null;
const sliderDepthZoom = document.getElementById("slider-depth-zoom") as HTMLInputElement | null;
const checkboxPerspectiveSkew = document.getElementById("checkbox-perspective-skew") as HTMLInputElement | null;
const sliderPerspectiveAmount = document.getElementById("slider-perspective-amount") as HTMLInputElement | null;
const sliderFacingYaw = document.getElementById("slider-facing-yaw") as HTMLInputElement | null;
const btnFacingLeft = document.getElementById("btn-facing-left") as HTMLButtonElement | null;
const btnFacingCenter = document.getElementById("btn-facing-center") as HTMLButtonElement | null;
const btnFacingRight = document.getElementById("btn-facing-right") as HTMLButtonElement | null;

const sliderMicGain = document.getElementById("slider-mic-gain") as HTMLInputElement | null;
const sliderNoiseGate = document.getElementById("slider-noise-gate") as HTMLInputElement | null;
const sliderDecaySmooth = document.getElementById("slider-decay-smooth") as HTMLInputElement | null;
const sliderBounceAmount = document.getElementById("slider-bounce-amount") as HTMLInputElement | null;
const valMicGain = document.getElementById("val-mic-gain") as HTMLElement | null;
const valNoiseGate = document.getElementById("val-noise-gate") as HTMLElement | null;
const valDecaySmooth = document.getElementById("val-decay-smooth") as HTMLElement | null;
const valBounceAmount = document.getElementById("val-bounce-amount") as HTMLElement | null;

const valMouthGain = document.getElementById("val-mouth-gain") as HTMLElement | null;
const valMouthThreshold = document.getElementById("val-mouth-threshold") as HTMLElement | null;
const valSmileThreshold = document.getElementById("val-smile-threshold") as HTMLElement | null;
const valFrownThreshold = document.getElementById("val-frown-threshold") as HTMLElement | null;
const valBlinkThresholdL = document.getElementById("val-blink-threshold-l") as HTMLElement | null;
const valBlinkThresholdR = document.getElementById("val-blink-threshold-r") as HTMLElement | null;
const valBlinkSyncDelay = document.getElementById("val-blink-sync-delay") as HTMLElement | null;
const valEyeGain = document.getElementById("val-eye-gain") as HTMLElement | null;
const valBrowGain = document.getElementById("val-brow-gain") as HTMLElement | null;
const valYawMultiplier = document.getElementById("val-yaw-multiplier") as HTMLElement | null;
const valPitchMultiplier = document.getElementById("val-pitch-multiplier") as HTMLElement | null;
const valDepthZoom = document.getElementById("val-depth-zoom") as HTMLElement | null;
const valPerspectiveAmount = document.getElementById("val-perspective-amount") as HTMLElement | null;
const valFacingYaw = document.getElementById("val-facing-yaw") as HTMLElement | null;

const btnSaveSettings = document.getElementById("btn-save-settings") as HTMLButtonElement | null;
const btnResetSettings = document.getElementById("btn-reset-settings") as HTMLButtonElement | null;
const saveStatus = document.getElementById("save-status") as HTMLElement | null;
const configPathDisplay = document.getElementById("config-path-display") as HTMLElement | null;

let faceLandmarker: any = null;
let webcamRunning = false;
let currentVideoStream: MediaStream | null = null;
let pendingLoadedDataHandler: (() => void) | null = null;
let socket: WebSocket | null = null;
let reconnectTimer: any = null;
let lastVideoTime = -1;
let frameCount = 0;
let lastFpsTime = performance.now();
let drawingUtils: any = null;

let isProcessing = false;
let animFrameId: any = null;
let tickerWorker: Worker | null = null;
let audioContext: AudioContext | null = null;

// Audio Streaming State
let micStream: MediaStream | null = null;
let micSource: MediaStreamAudioSourceNode | null = null;
let analyserNode: AnalyserNode | null = null;
let audioDataArray: Float32Array | null = null;
let freqDataArray: Uint8Array | null = null;
let rmsHistory: number[] = [];
let micRunning = false;
let smoothedAudioVol = 0;
let latestLocalAudioState: AudioState | null = null;
const gaugeVoicePitch = document.getElementById("gauge-voice-pitch") as HTMLElement | null;
const valVoiceViseme = document.getElementById("val-voice-viseme") as HTMLElement | null;

// Calibration reference state
let latestRawPose = { yaw: 0, pitch: 0, roll: 0, x: 0, y: 0, z: 0 };
let latestRawBlendshapes: Record<string, number> = {};
let neutralPose = { yaw: 0, pitch: 0, roll: 0 };
let neutralSmile = 0;
let neutralMouth = 0;
let isCalibrated = false;

let lastRafProcessTime = 0;

function initTickerWorker() {
  if (tickerWorker) return;
  try {
    const workerBlob = new Blob(
      [
        `
      let timer = null;
      self.onmessage = function(e) {
        if (e.data === 'start') {
          if (!timer) {
            timer = setInterval(function() {
              self.postMessage('tick');
            }, 16);
          }
        } else if (e.data === 'stop') {
          if (timer) {
            clearInterval(timer);
            timer = null;
          }
        }
      };
    `,
      ],
      { type: "application/javascript" }
    );

    tickerWorker = new Worker(URL.createObjectURL(workerBlob));
    tickerWorker.onmessage = () => {
      const rafStalled = performance.now() - lastRafProcessTime > 45;
      if (webcamRunning) {
        if (document.hidden || rafStalled) {
          processFrame(false);
        }
      } else {
        if (document.hidden || rafStalled) {
          processCameraOffFrame(false);
        }
      }
    };
    tickerWorker.postMessage("start");
  } catch (err) {
    console.warn("[Studio Tracker] Could not initialize background worker ticker:", err);
  }
}

function getOrCreateAudioContext(): AudioContext | null {
  try {
    if (!audioContext) {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      audioContext = new AudioCtx();
      const osc = audioContext.createOscillator();
      const gain = audioContext.createGain();
      gain.gain.value = 0.0;
      osc.connect(gain);
      gain.connect(audioContext.destination);
      osc.start();
    }
    if (audioContext.state === "suspended") {
      audioContext.resume();
    }
  } catch (e) {
    console.warn("[Studio Tracker] Web Audio keep-alive error:", e);
  }
  return audioContext;
}

async function populateAudioDevices() {
  try {
    const savedMic = localStorage.getItem("svgtuber_mic_id") || "";
    const currentVal = micSelect && micSelect.value ? micSelect.value : savedMic;
    const devices = await navigator.mediaDevices.enumerateDevices();
    const audioDevices = devices.filter((d) => d.kind === "audioinput");
    if (!micSelect) return;

    if (audioDevices.length === 0) {
      micSelect.innerHTML = '<option value="">Default Microphone</option>';
      return;
    }

    const hasRealLabels =
      micSelect.options.length > 0 &&
      micSelect.options[0].textContent &&
      !micSelect.options[0].textContent.startsWith("Microphone 1");
    if (micSelect.options.length === audioDevices.length && hasRealLabels) {
      if (currentVal) micSelect.value = currentVal;
      return;
    }

    micSelect.innerHTML = "";
    audioDevices.forEach((device, i) => {
      const option = document.createElement("option");
      option.value = device.deviceId;
      option.textContent = device.label || `Microphone ${i + 1}`;
      if (currentVal && device.deviceId === currentVal) {
        option.selected = true;
      }
      micSelect.appendChild(option);
    });
    if (currentVal) {
      micSelect.value = currentVal;
    }
  } catch (err) {
    console.warn("[Studio Tracker] Could not enumerate audio devices:", err);
  }
}

function getCurrentMode(): "hybrid" | "camera" | "audio" {
  const val = modeSelect?.value || settingsModeSelect?.value || activeSettings?.audio?.mode;
  if (val === "camera" || val === "audio") return val;
  return "hybrid";
}

function updateCameraUI() {
  const mode = getCurrentMode();
  const btnState = getCameraButtonState(webcamRunning, mode);
  if (btnToggleCamera) {
    btnToggleCamera.textContent = btnState.text;
    btnToggleCamera.disabled = btnState.disabled;
    btnToggleCamera.title = btnState.title;
    if (btnState.isDanger) {
      btnToggleCamera.classList.add("btn-danger");
    } else {
      btnToggleCamera.classList.remove("btn-danger");
    }
  }
  const bannerState = computeSessionBannerState(isSessionActive, connectedTabsCount);
  if (bannerState.statusText && bannerState.statusClass) {
    updateStatus(bannerState.statusText, bannerState.statusClass);
  } else {
    const status = getCameraStatus(webcamRunning, micRunning, mode);
    updateStatus(status.text, status.className);
  }
}

function applyMode(mode: string, save = true) {
  if (modeSelect) modeSelect.value = mode;
  if (settingsModeSelect) settingsModeSelect.value = mode;
  const isAudio = mode === "audio";
  if (isAudio) {
    if (webcamRunning) {
      stopCamera();
    } else {
      updateCameraUI();
    }
    if (cameraSelect) cameraSelect.disabled = true;
  } else {
    if (cameraSelect) cameraSelect.disabled = false;
    updateCameraUI();
  }
  if (save) {
    const current = collectSettingsFromUI();
    debouncedSaveSettings(current);
  }
}

async function toggleMic() {
  if (micRunning) {
    stopMic();
    return;
  }
  await startMic();
}

async function startMic() {
  const ctx = getOrCreateAudioContext();
  if (!ctx) return;
  const savedMic = localStorage.getItem("svgtuber_mic_id") || "";
  const deviceId = micSelect && micSelect.value ? micSelect.value : savedMic;

  try {
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: deviceId ? { deviceId: { exact: deviceId } } : true,
      });
    } catch (e) {
      if (deviceId) {
        console.warn("[Studio Tracker] Exact mic failed, falling back to default:", e);
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      } else {
        throw e;
      }
    }

    micStream = stream;
    micSource = ctx.createMediaStreamSource(micStream);
    analyserNode = ctx.createAnalyser();
    analyserNode.fftSize = 1024;
    analyserNode.smoothingTimeConstant = 0.25;
    micSource.connect(analyserNode);
    audioDataArray = new Float32Array(analyserNode.fftSize);
    freqDataArray = new Uint8Array(analyserNode.frequencyBinCount);
    rmsHistory = [];

    micRunning = true;
    localStorage.setItem("svgtuber_mic_active", "true");
    if (micSelect && micSelect.value) {
      localStorage.setItem("svgtuber_mic_id", micSelect.value);
    }
    if (btnToggleMic) {
      btnToggleMic.textContent = "Stop Mic";
      btnToggleMic.classList.add("btn-danger");
    }

    await populateAudioDevices();

    if (tickerWorker) {
      tickerWorker.postMessage("start");
    }

    if (!webcamRunning) {
      updateCameraUI();
      startCameraOffLoop();
    }
  } catch (err: any) {
    console.error("[Studio Tracker] Microphone access error:", err);
    updateStatus(`Mic error: ${err.message}`, "status-warn");
  }
}

function stopMic() {
  micRunning = false;
  localStorage.setItem("svgtuber_mic_active", "false");
  if (micSource) {
    try {
      micSource.disconnect();
    } catch (e) {}
    micSource = null;
  }
  if (micStream) {
    micStream.getTracks().forEach((t) => t.stop());
    micStream = null;
  }
  analyserNode = null;
  audioDataArray = null;
  freqDataArray = null;
  rmsHistory = [];
  smoothedAudioVol = 0;
  latestLocalAudioState = null;

  if (btnToggleMic) {
    btnToggleMic.textContent = "Start Mic";
    btnToggleMic.classList.remove("btn-danger");
  }
  if (vuMeterBar) vuMeterBar.style.width = "0%";
  if (valVuMeter) valVuMeter.textContent = "0%";
  if (gaugeVoicePitch) gaugeVoicePitch.style.width = "0%";
  if (valVoiceViseme) valVoiceViseme.textContent = "SIL";

  if (!webcamRunning) {
    updateCameraUI();
    startCameraOffLoop();
  }
}

function sampleAudio(opticalHints?: OpticalVisemeHints): AudioState | null {
  if (!micRunning || !analyserNode || !audioDataArray) {
    latestLocalAudioState = null;
    return null;
  }
  analyserNode.getFloatTimeDomainData(audioDataArray as any);
  const rms = calculateRMS(audioDataArray);
  const decay = parseFloat(sliderDecaySmooth?.value || "0.10");
  smoothedAudioVol = stepAudioVolume(smoothedAudioVol, rms, decay);

  const micGain = parseFloat(sliderMicGain?.value || "1.5");
  const noiseGate = parseFloat(sliderNoiseGate?.value || "0.04");
  const isSpeaking = evaluateSpeechGate(smoothedAudioVol, micGain, noiseGate);

  rmsHistory.push(rms);
  if (rmsHistory.length > 24) {
    rmsHistory.shift();
  }

  let pitch = 0;
  let pitchHz = 0;
  let f1Hz = 0;
  let f2Hz = 0;
  let viseme: "sil" | "A" | "I" | "U" | "E" | "O" = "sil";
  let visemeA = 0;
  let visemeI = 0;
  let visemeU = 0;
  let visemeE = 0;
  let visemeO = 0;

  if (isSpeaking && freqDataArray) {
    analyserNode.getByteFrequencyData(freqDataArray as any);
    const cal = activeSettings?.tracking?.calibration;
    const neutralPitchHz = cal?.neutralPitchHz || 165;
    const spec = analyzeAudioSpectrum(
      freqDataArray,
      audioContext?.sampleRate || 48000,
      isSpeaking,
      neutralPitchHz,
      opticalHints,
      cal?.vowelFormants
    );
    pitch = spec.pitch;
    pitchHz = spec.pitchHz;
    f1Hz = spec.f1Hz;
    f2Hz = spec.f2Hz;
    viseme = spec.viseme;
    visemeA = spec.visemeA;
    visemeI = spec.visemeI;
    visemeU = spec.visemeU;
    visemeE = spec.visemeE;
    visemeO = spec.visemeO;
  }

  const { isShouting, isLaughing } = detectShoutAndLaugh(
    smoothedAudioVol,
    micGain,
    noiseGate,
    rmsHistory,
    opticalHints?.smile || 0
  );

  const result: AudioState = {
    active: true,
    volume: smoothedAudioVol,
    isSpeaking,
    pitch,
    pitchHz,
    f1Hz,
    f2Hz,
    viseme,
    visemeA,
    visemeI,
    visemeU,
    visemeE,
    visemeO,
    isShouting,
    isLaughing,
  };
  latestLocalAudioState = result;
  return result;
}

function updateAudioUI(audioState: AudioState | null) {
  if (!vuMeterBar || !valVuMeter) return;
  if (!audioState || !audioState.active) {
    vuMeterBar.style.width = "0%";
    valVuMeter.textContent = "0%";
    vuMeterBar.style.background = "#4b5563";
    if (gaugeVoicePitch) gaugeVoicePitch.style.width = "0%";
    if (valVoiceViseme) valVoiceViseme.textContent = "SIL";
    return;
  }
  const micGain = parseFloat(sliderMicGain?.value || "1.5");
  const noiseGate = parseFloat(sliderNoiseGate?.value || "0.04");

  const displayPercent = Math.min(100, Math.round(audioState.volume * micGain * 100));
  vuMeterBar.style.width = `${displayPercent}%`;
  valVuMeter.textContent = `${displayPercent}%`;

  if (audioState.isShouting) {
    vuMeterBar.style.background = "#f43f5e";
  } else if (audioState.isSpeaking) {
    vuMeterBar.style.background = "#22c55e";
  } else {
    vuMeterBar.style.background = "#4b5563";
  }

  if (gaugeVoicePitch) {
    const pitchPct = audioState.isSpeaking ? Math.round((audioState.pitch || 0) * 100) : 0;
    gaugeVoicePitch.style.width = `${pitchPct}%`;
  }
  if (valVoiceViseme) {
    if (!audioState.isSpeaking) {
      valVoiceViseme.textContent = "SIL";
    } else {
      const soundMap: Record<string, string> = {
        A: "AH",
        I: "EE",
        U: "OO",
        E: "EH",
        O: "OH",
      };
      const rawV = (audioState.viseme || "A").toUpperCase();
      const vLabel = soundMap[rawV] || rawV;
      const tag = audioState.isLaughing ? "😂 " : audioState.isShouting ? "🔥 " : "";
      valVoiceViseme.textContent = `${tag}${vLabel}`;
    }
  }

  if (noiseGateMarker) {
    const gatePercent = Math.min(100, Math.round(noiseGate * 100));
    noiseGateMarker.style.left = `${gatePercent}%`;
  }
}

let cameraOffAnimId: any = null;

function startCameraOffLoop() {
  if (cameraOffAnimId) cancelAnimationFrame(cameraOffAnimId);
  function cameraOffLoop() {
    if (webcamRunning) {
      cameraOffAnimId = null;
      return;
    }
    if (!document.hidden) {
      processCameraOffFrame(true);
    }
    cameraOffAnimId = requestAnimationFrame(cameraOffLoop);
  }
  cameraOffAnimId = requestAnimationFrame(cameraOffLoop);
}

function processCameraOffFrame(renderUI = true) {
  const now = performance.now();
  const audioState = sampleAudio();
  if (renderUI && audioState) {
    updateAudioUI(audioState);
  }
  if (audioState && performance.now() - lastBroadcastSampleTime > 650) {
    const calSample: CalibrationSample = {
      timestamp: now,
      present: false,
      yaw: 0,
      pitch: 0,
      roll: 0,
      x: 0,
      y: 0,
      z: 0,
      blendshapes: {},
      audioVolume: audioState.volume || 0,
      audioPitchHz: audioState.pitchHz || 0,
      audioF1Hz: audioState.f1Hz || 0,
      audioF2Hz: audioState.f2Hz || 0,
    };
    ingestCalibrationSample(calSample);
    if (calibrationChannel && !isCalibratePopout) {
      try {
        calibrationChannel.postMessage({ type: "sample", sample: calSample });
      } catch {}
    }
  }
  if (isSessionActive && socket && socket.readyState === WebSocket.OPEN) {
    const frame = {
      timestamp: now,
      present: false,
      audio: audioState,
    };
    socket.send(JSON.stringify(frame));
  }
}

const isCalibratePopout = new URLSearchParams(window.location.search).has("calibrate");
let calibrationChannel: BroadcastChannel | null = null;
let lastBroadcastSampleTime = 0;
try {
  if (typeof BroadcastChannel !== "undefined") {
    calibrationChannel = new BroadcastChannel("svgtuber_calibration");
  }
} catch {}

function connectWebSocket() {
  if (socket && (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING)) {
    return;
  }
  const protocol = location.protocol === "https:" ? "wss:" : "ws:";
  const roleParam = isCalibratePopout && !webcamRunning ? "?role=control" : "";
  const wsUrl = `${protocol}//${location.host}/ws/tracker${roleParam}`;

  socket = new WebSocket(wsUrl);

  socket.onopen = () => {
    console.log("[Studio Tracker] Connected to Go server.");
    if (!webcamRunning) {
      updateCameraUI();
      startCameraOffLoop();
    }
  };

  socket.onmessage = (event) => {
    try {
      const msg = JSON.parse(event.data);
      if (msg.type === "calibrated") {
        console.log("[Studio Tracker] Calibration confirmed by server.");
        if (msg.settings) {
          activeSettings = msg.settings;
          syncSettingsToUI(activeSettings);
          broadcastSettingsSync(activeSettings!, false);
        }
        showCalibratedFlash();
      } else if (msg.type === "calibration_reset") {
        if (msg.settings) {
          activeSettings = msg.settings;
          syncSettingsToUI(activeSettings);
          broadcastSettingsSync(activeSettings!, false);
        }
        if (saveStatus) {
          saveStatus.textContent = "✓ Calibration Cleared";
          saveStatus.style.opacity = "1";
          setTimeout(() => {
            saveStatus.style.opacity = "0";
          }, 1500);
        }
      } else if (msg.type === "expression_update") {
        activeExpressions = msg.expressions || {};
        updateExpressionButtonsUI();
      } else if (msg.type === "accessory_update") {
        configuredAccessories = msg.accessories || [];
        renderAccessoriesUI();
        loadExpressions();
      } else if (msg.type === "rig_update") {
        loadExpressions();
        loadAccessories();
      } else if (msg.type === "session_status") {
        handleSessionStatus(Boolean(msg.isActive), Number(msg.connectedTabs) || 1);
      } else if (msg.type === "avatar_swapped") {
        loadAvatars();
        loadExpressions();
        loadAccessories();
        reloadAvatarFrame();
      } else if (msg.type === "mode_update") {
        if (msg.settings) {
          activeSettings = msg.settings;
          syncSettingsToUI(activeSettings);
        }
        if (typeof msg.mode === "string") {
          applyMode(msg.mode, false);
        }
        if (typeof msg.streamerMode === "boolean" && msg.streamerMode !== streamerModeEnabled) {
          applyStreamerMode(msg.streamerMode, true, false);
        }
      } else if (msg.type === "cal_sample" && msg.face) {
        lastBroadcastSampleTime = performance.now();
        const f = msg.face as FaceFrame;
        ingestCalibrationSample({
          timestamp: performance.now(),
          present: Boolean(f.present),
          yaw: f.yaw || 0,
          pitch: f.pitch || 0,
          roll: f.roll || 0,
          x: f.x || 0,
          y: f.y || 0,
          z: f.z || 0,
          blendshapes: f.blendshapes || {},
          audioVolume: f.audio?.volume || 0,
          audioPitchHz: f.audio?.pitchHz || 0,
          audioF1Hz: f.audio?.f1Hz || 0,
          audioF2Hz: f.audio?.f2Hz || 0,
        });
      } else if (msg.type === "update_progress") {
        handleUpdateProgress(msg as UpdateProgressMessage);
      }
    } catch (e) {}
  };

  socket.onclose = () => {
    handleSessionStatus(true, 1);
    updateStatus("Server Disconnected", "status-error");
    if (!reconnectTimer) {
      reconnectTimer = setTimeout(() => {
        reconnectTimer = null;
        connectWebSocket();
      }, 2000);
    }
  };

  socket.onerror = (err) => {
    console.error("[Studio Tracker] WebSocket error:", err);
    socket?.close();
  };
}

function updateStatus(text: string, className: string) {
  if (trackingStatus) {
    trackingStatus.textContent = text;
    trackingStatus.className = `status-badge ${className}`;
  }
}

function handleSessionStatus(isActive: boolean, connectedTabs: number) {
  isSessionActive = isActive;
  connectedTabsCount = connectedTabs;

  const state = computeSessionBannerState(isActive, connectedTabs);
  if (multiTabBanner) {
    multiTabBanner.style.display = state.showBanner ? "flex" : "none";
    if (isActive) {
      multiTabBanner.classList.add("is-active");
    } else {
      multiTabBanner.classList.remove("is-active");
    }
  }
  if (multiTabMessage) {
    multiTabMessage.textContent = state.message;
  }
  if (multiTabIcon) {
    multiTabIcon.textContent = isActive ? "ℹ️" : "⚠️";
  }
  if (btnTakeControl) {
    btnTakeControl.style.display = state.showTakeOver ? "inline-block" : "none";
  }

  updateCameraUI();
}

function showCalibratedFlash() {
  if (btnCalibrate) {
    btnCalibrate.textContent = "✓ Calibrated!";
    btnCalibrate.style.background = "#22c55e";
    setTimeout(() => {
      btnCalibrate.textContent = "Set Neutral Pose";
      btnCalibrate.style.background = "";
    }, 1200);
  }
}

async function fetchAppVersion() {
  try {
    const res = await fetch("/api/version");
    if (res.ok) {
      const data = await res.json();
      const el = document.getElementById("app-version");
      if (el && data.version) {
        el.textContent = data.version.startsWith("v") ? data.version : `v${data.version}`;
        if (data.commit && data.commit !== "none") {
          el.title = `Commit: ${data.commit}\nBuilt: ${data.date || "unknown"}`;
        }
      }
    }
  } catch (err) {
    console.debug("[Studio] Could not fetch /api/version:", err);
  }
  checkForUpdates(true);
}

const btnUpdateBadge = document.getElementById("btn-update-badge") as HTMLButtonElement | null;
const btnCheckUpdate = document.getElementById("btn-check-update") as HTMLButtonElement | null;
const updateModal = document.getElementById("update-modal") as HTMLElement | null;
const btnCloseUpdateModal = document.getElementById("btn-close-update-modal") as HTMLButtonElement | null;
const btnCancelUpdate = document.getElementById("btn-cancel-update") as HTMLButtonElement | null;
const btnApplyUpdate = document.getElementById("btn-apply-update") as HTMLButtonElement | null;
const updateModalTitle = document.getElementById("update-modal-title") as HTMLElement | null;
const updateVersionCompare = document.getElementById("update-version-compare") as HTMLElement | null;
const updateModeBadge = document.getElementById("update-mode-badge") as HTMLElement | null;
const updateAssetInfo = document.getElementById("update-asset-info") as HTMLElement | null;
const updateReleaseNotes = document.getElementById("update-release-notes") as HTMLElement | null;
const updateGithubLink = document.getElementById("update-github-link") as HTMLAnchorElement | null;
const updateProgressContainer = document.getElementById("update-progress-container") as HTMLElement | null;
const updateProgressStatus = document.getElementById("update-progress-status") as HTMLElement | null;
const updateProgressPercent = document.getElementById("update-progress-percent") as HTMLElement | null;
const updateProgressBar = document.getElementById("update-progress-bar") as HTMLElement | null;

let cachedUpdateInfo: UpdateCheckPayload | null = null;

async function checkForUpdates(silent = false) {
  if (!silent && btnCheckUpdate) {
    btnCheckUpdate.disabled = true;
    btnCheckUpdate.textContent = "⏳ Checking...";
  }
  try {
    const res = await fetch("/api/update/check");
    if (!res.ok) {
      if (!silent) {
        const errData = await res.json().catch(() => ({}));
        alert(`Update check failed: ${errData.error || res.statusText}`);
      }
      return;
    }
    const info: UpdateCheckPayload = await res.json();
    cachedUpdateInfo = info;
    if (info.updateAvailable && btnUpdateBadge) {
      btnUpdateBadge.textContent = formatUpdateBadgeText(info.latestVersion);
      btnUpdateBadge.style.display = "inline-flex";
    } else if (btnUpdateBadge) {
      btnUpdateBadge.style.display = "none";
    }
    if (!silent) {
      openUpdateModal(info);
    }
  } catch (err: any) {
    if (!silent) {
      alert(`Could not check for updates: ${err?.message || err}`);
    }
  } finally {
    if (!silent && btnCheckUpdate) {
      btnCheckUpdate.disabled = false;
      btnCheckUpdate.textContent = "🔄 Check for Updates";
    }
  }
}

function openUpdateModal(info: UpdateCheckPayload) {
  if (!updateModal) return;
  const curVer = normalizeVersionTag(info.currentVersion);
  const latVer = normalizeVersionTag(info.latestVersion);

  if (updateModalTitle) {
    updateModalTitle.textContent = info.updateAvailable
      ? `Update Available: SVGTuber ${latVer}`
      : `SVGTuber ${curVer} is Up to Date`;
  }
  if (updateVersionCompare) {
    updateVersionCompare.textContent = info.updateAvailable ? `${curVer} → ${latVer}` : `${curVer} (Latest)`;
  }
  if (updateModeBadge) {
    updateModeBadge.textContent = formatInstallModeLabel(info.installMode);
  }
  if (updateAssetInfo) {
    if (info.assetName) {
      updateAssetInfo.textContent = `Asset: ${info.assetName} (${formatAssetSize(info.assetSize)})`;
      updateAssetInfo.style.display = "block";
    } else {
      updateAssetInfo.style.display = "none";
    }
  }
  if (updateReleaseNotes) {
    updateReleaseNotes.textContent = info.releaseNotes || "No release notes provided for this version.";
  }
  if (updateGithubLink && info.htmlUrl) {
    updateGithubLink.href = info.htmlUrl;
  }
  if (updateProgressContainer) {
    updateProgressContainer.style.display = "none";
  }
  if (btnApplyUpdate) {
    btnApplyUpdate.disabled = !info.updateAvailable;
    btnApplyUpdate.textContent = info.updateAvailable ? "⬇ Install Update & Restart" : "✓ Already Up to Date";
    btnApplyUpdate.style.display = info.updateAvailable ? "inline-block" : "none";
  }
  updateModal.style.display = "flex";
}

function closeUpdateModal() {
  if (updateModal) {
    updateModal.style.display = "none";
  }
}

function handleUpdateProgress(msg: UpdateProgressMessage) {
  if (!updateProgressContainer) return;
  updateProgressContainer.style.display = "flex";
  if (msg.stage === "applying") {
    if (updateProgressStatus) {
      updateProgressStatus.textContent = "✓ SHA-256 verified! Applying update & restarting...";
    }
    if (updateProgressPercent) updateProgressPercent.textContent = "100%";
    if (updateProgressBar) updateProgressBar.style.width = "100%";
    return;
  }
  const pct = computeDownloadPercent(msg.downloaded, msg.total);
  if (updateProgressStatus) {
    updateProgressStatus.textContent = `Downloading & verifying SHA-256 (${formatAssetSize(msg.downloaded)} / ${formatAssetSize(msg.total)})...`;
  }
  if (updateProgressPercent) updateProgressPercent.textContent = `${pct}%`;
  if (updateProgressBar) updateProgressBar.style.width = `${pct}%`;
}

async function applyVerifiedUpdate() {
  if (!btnApplyUpdate) return;
  btnApplyUpdate.disabled = true;
  btnApplyUpdate.textContent = "⏳ Downloading & Verifying...";
  if (updateProgressContainer) {
    updateProgressContainer.style.display = "flex";
  }
  if (updateProgressStatus) {
    updateProgressStatus.textContent = "Fetching checksums.txt & release asset...";
  }
  if (updateProgressPercent) updateProgressPercent.textContent = "0%";
  if (updateProgressBar) updateProgressBar.style.width = "0%";

  try {
    const res = await fetch("/api/update/apply", { method: "POST" });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || res.statusText);
    }
    if (updateProgressStatus) {
      updateProgressStatus.textContent = "✓ Update applied! Waiting for SVGTuber server to restart...";
    }
    if (updateProgressPercent) updateProgressPercent.textContent = "100%";
    if (updateProgressBar) updateProgressBar.style.width = "100%";
    btnApplyUpdate.textContent = "✓ Restarting...";
    setTimeout(() => {
      window.location.reload();
    }, 3500);
  } catch (err: any) {
    if (updateProgressStatus) {
      updateProgressStatus.textContent = `❌ Update failed: ${err?.message || err}`;
    }
    btnApplyUpdate.disabled = false;
    btnApplyUpdate.textContent = "Retry Update";
  }
}

if (btnUpdateBadge) {
  btnUpdateBadge.addEventListener("click", () => {
    if (cachedUpdateInfo) {
      openUpdateModal(cachedUpdateInfo);
    } else {
      checkForUpdates(false);
    }
  });
}
if (btnCheckUpdate) {
  btnCheckUpdate.addEventListener("click", () => checkForUpdates(false));
}
if (btnCloseUpdateModal) {
  btnCloseUpdateModal.addEventListener("click", closeUpdateModal);
}
if (btnCancelUpdate) {
  btnCancelUpdate.addEventListener("click", closeUpdateModal);
}
if (btnApplyUpdate) {
  btnApplyUpdate.addEventListener("click", applyVerifiedUpdate);
}

async function initMediaPipe() {
  try {
    updateStatus("Loading MediaPipe AI Model...", "status-warn");
    const filesetResolver = await FilesetResolver.forVisionTasks(
      "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm"
    );
    faceLandmarker = await FaceLandmarker.createFromOptions(filesetResolver, {
      baseOptions: {
        modelAssetPath:
          "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task",
        delegate: "GPU",
      },
      outputFaceBlendshapes: true,
      outputFacialTransformationMatrixes: true,
      minFaceDetectionConfidence: 0.3,
      minFacePresenceConfidence: 0.3,
      minTrackingConfidence: 0.3,
      runningMode: "VIDEO",
      numFaces: 1,
    });

    if (canvasCtx) {
      drawingUtils = new DrawingUtils(canvasCtx);
    }
    console.log("[Studio Tracker] MediaPipe FaceLandmarker initialized.");
    updateStatus("Model Ready. Start Camera.", "status-ok");
    if (btnToggleCamera) btnToggleCamera.disabled = false;
    initTickerWorker();
    fetchAppVersion();
    await populateCameraDevices();
    await populateAudioDevices();

    const currentMode = getCurrentMode();
    const cameraActive = localStorage.getItem("svgtuber_camera_active");
    if (isCalibratePopout) {
      updateCameraUI();
      startCameraOffLoop();
      // Give the main Studio tab 700ms to stream CalibrationSample frames over BroadcastChannel
      // before falling back to opening the webcam directly in the pop-out window.
      setTimeout(() => {
        if (performance.now() - lastBroadcastSampleTime > 650 && !webcamRunning) {
          console.log("[Studio Calibration] No BroadcastChannel stream detected; starting camera in pop-out.");
          startCamera().catch((e) => console.warn("[Studio Calibration] Pop-out camera warning:", e));
        }
      }, 700);
    } else if (shouldAutoStartCamera(currentMode, cameraActive)) {
      console.log("[Studio Tracker] Auto-starting camera stream on load...");
      startCamera().catch((e) => {
        console.warn("[Studio Tracker] Auto-start camera warning:", e);
        updateCameraUI();
        startCameraOffLoop();
      });
    } else {
      updateCameraUI();
      startCameraOffLoop();
    }
  } catch (err: any) {
    console.error("[Studio Tracker] Failed to initialize MediaPipe:", err);
    updateStatus(`Error loading AI model: ${err.message}`, "status-error");
  }
}

async function populateCameraDevices() {
  try {
    const savedCam = localStorage.getItem("svgtuber_camera_id") || "";
    const currentVal = cameraSelect && cameraSelect.value ? cameraSelect.value : savedCam;
    const devices = await navigator.mediaDevices.enumerateDevices();
    const videoDevices = devices.filter((d) => d.kind === "videoinput");
    if (!cameraSelect || videoDevices.length === 0) return;

    const hasRealLabels =
      cameraSelect.options.length > 0 &&
      cameraSelect.options[0].textContent &&
      !cameraSelect.options[0].textContent.startsWith("Camera 1");
    if (cameraSelect.options.length === videoDevices.length && hasRealLabels) {
      if (currentVal) cameraSelect.value = currentVal;
      return;
    }

    cameraSelect.innerHTML = "";
    videoDevices.forEach((device, i) => {
      const option = document.createElement("option");
      option.value = device.deviceId;
      option.textContent = device.label || `Camera ${i + 1}`;
      if (currentVal && device.deviceId === currentVal) {
        option.selected = true;
      }
      cameraSelect.appendChild(option);
    });
    if (currentVal) {
      cameraSelect.value = currentVal;
    }
  } catch (err) {
    console.warn("[Studio Tracker] Could not enumerate camera devices:", err);
  }
}

async function switchCamera(deviceId: string) {
  if (!webcamRunning) {
    return;
  }
  updateStatus("Switching Camera...", "status-warn");
  try {
    await startCamera(deviceId);
  } catch (err: any) {
    console.error("[Studio Tracker] Error switching camera:", err);
    stopCamera();
    updateStatus(`Camera switch failed: ${err.message}`, "status-error");
  }
}

async function startCamera(deviceId: string | null = null) {
  if (!video) return;
  if (!isCameraAllowedInMode(getCurrentMode())) {
    console.log("[Studio Tracker] Camera start ignored: Audio Only mode is active");
    return;
  }

  if (pendingLoadedDataHandler && video) {
    video.removeEventListener("loadeddata", pendingLoadedDataHandler);
    pendingLoadedDataHandler = null;
  }

  if (currentVideoStream) {
    currentVideoStream.getTracks().forEach((t) => {
      try {
        t.stop();
      } catch (e) {}
    });
    currentVideoStream = null;
  }

  if (video.srcObject) {
    try {
      (video.srcObject as MediaStream).getTracks().forEach((t) => t.stop());
    } catch (e) {}
    video.srcObject = null;
  }
  if (animFrameId) {
    cancelAnimationFrame(animFrameId);
    animFrameId = null;
  }

  const savedCam = localStorage.getItem("svgtuber_camera_id") || "";
  const targetId = deviceId || (cameraSelect && cameraSelect.value) || savedCam;

  let stream: MediaStream;
  try {
    const constraints: MediaStreamConstraints = {
      video: targetId
        ? {
            deviceId: { exact: targetId },
            width: { ideal: 640 },
            height: { ideal: 480 },
            frameRate: { ideal: 60 },
          }
        : {
            width: { ideal: 640 },
            height: { ideal: 480 },
            frameRate: { ideal: 60 },
          },
    };
    stream = await navigator.mediaDevices.getUserMedia(constraints);
  } catch (err) {
    if (targetId) {
      console.warn("[Studio Tracker] Exact camera failed, falling back to default:", err);
      stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 60 } },
      });
    } else {
      throw err;
    }
  }

  currentVideoStream = stream;
  video.srcObject = stream;
  try {
    await video.play();
  } catch (e) {
    console.warn("[Studio Tracker] video.play() warning:", e);
  }

  const onLoaded = () => {
    pendingLoadedDataHandler = null;
    if (!currentVideoStream || !isCameraAllowedInMode(getCurrentMode())) {
      return;
    }

    webcamRunning = true;
    localStorage.setItem("svgtuber_camera_active", "true");

    const effectiveId = targetId || (cameraSelect && cameraSelect.value);
    if (effectiveId) {
      localStorage.setItem("svgtuber_camera_id", effectiveId);
      if (cameraSelect) cameraSelect.value = effectiveId;
    }

    updateCameraUI();
    if (canvas && video) {
      const vw = video.videoWidth || 640;
      const vh = video.videoHeight || 480;
      canvas.width = vw;
      canvas.height = vh;
      video.style.aspectRatio = `${vw} / ${vh}`;
      canvas.style.aspectRatio = `${vw} / ${vh}`;
    }

    populateCameraDevices();
    populateAudioDevices();

    getOrCreateAudioContext();
    if (tickerWorker) {
      tickerWorker.postMessage("start");
    }

    const micActive = localStorage.getItem("svgtuber_mic_active");
    if (micActive === "true" && !micRunning) {
      startMic().catch((e) => console.warn("[Studio Tracker] Auto-restore mic:", e));
    }

    if (cameraOffAnimId) {
      cancelAnimationFrame(cameraOffAnimId);
      cameraOffAnimId = null;
    }

    if (animFrameId) cancelAnimationFrame(animFrameId);
    animFrameId = requestAnimationFrame(predictLoop);
  };

  if (video.readyState >= 2 && video.videoWidth > 0) {
    onLoaded();
  } else {
    pendingLoadedDataHandler = onLoaded;
    video.addEventListener("loadeddata", onLoaded, { once: true });
  }
}

function stopCamera() {
  webcamRunning = false;
  localStorage.setItem("svgtuber_camera_active", "false");
  if (animFrameId) {
    cancelAnimationFrame(animFrameId);
    animFrameId = null;
  }
  if (pendingLoadedDataHandler && video) {
    video.removeEventListener("loadeddata", pendingLoadedDataHandler);
    pendingLoadedDataHandler = null;
  }
  startCameraOffLoop();

  if (currentVideoStream) {
    currentVideoStream.getTracks().forEach((t) => {
      try {
        t.stop();
      } catch (e) {}
    });
    currentVideoStream = null;
  }

  if (video) {
    try {
      video.pause();
    } catch (e) {}
    if (video.srcObject) {
      try {
        (video.srcObject as MediaStream).getTracks().forEach((t) => t.stop());
      } catch (e) {}
      video.srcObject = null;
    }
    video.removeAttribute("src");
    try {
      video.load();
    } catch (e) {}
  }

  if (fpsDisplay) {
    fpsDisplay.textContent = "0 FPS";
  }
  frameCount = 0;

  updateCameraUI();
  applyFaceCropTransform(null);
  if (canvasCtx && canvas) {
    canvasCtx.clearRect(0, 0, canvas.width, canvas.height);
  }
  resetTrackingGauges();
  sendTrackingLoss(sampleAudio());
}

async function toggleCamera() {
  if (!isCameraAllowedInMode(getCurrentMode())) {
    return;
  }
  if (webcamRunning) {
    stopCamera();
    return;
  }
  try {
    await startCamera();
  } catch (err: any) {
    console.error("[Studio Tracker] Camera access error:", err);
    updateStatus(`Camera access denied: ${err.message}`, "status-error");
  }
}

let tongueSampleCanvas: HTMLCanvasElement | null = null;
let tongueSampleCtx: CanvasRenderingContext2D | null = null;

function sampleOpticalTongueFromVideo(
  vid: HTMLVideoElement,
  landmarks: any[],
  mouthGapRatio: number,
  jawOpen: number
): number {
  if (jawOpen < 0.08 && mouthGapRatio < 0.045) {
    return 0;
  }
  const vw = vid.videoWidth;
  const vh = vid.videoHeight;
  if (!vw || !vh || !landmarks || landmarks.length < 309) {
    return 0;
  }
  if (!tongueSampleCanvas) {
    tongueSampleCanvas = document.createElement("canvas");
    tongueSampleCanvas.width = 4;
    tongueSampleCanvas.height = 4;
    tongueSampleCtx = tongueSampleCanvas.getContext("2d", { willReadFrequently: true });
  }
  if (!tongueSampleCtx) return 0;

  try {
    const upperInner = landmarks[13];
    const lowerInner = landmarks[14];
    const lowerOuter = landmarks[17];
    const cheekL = landmarks[50];
    const cheekR = landmarks[280];

    // Oral cavity / protruding tongue center sits between upper inner lip (#13) and lower lip (#14/#17)
    const cavX = Math.max(2, Math.min(vw - 4, Math.round(((upperInner.x + lowerInner.x) * 0.5) * vw)));
    const cavY = Math.max(
      2,
      Math.min(vh - 4, Math.round((upperInner.y * 0.35 + lowerInner.y * 0.40 + lowerOuter.y * 0.25) * vh))
    );
    tongueSampleCtx.drawImage(vid, cavX - 2, cavY - 2, 4, 4, 0, 0, 2, 2);

    const skinX = Math.max(2, Math.min(vw - 4, Math.round(((cheekL.x + cheekR.x) * 0.5) * vw)));
    const skinY = Math.max(2, Math.min(vh - 4, Math.round(((cheekL.y + cheekR.y) * 0.5) * vh)));
    tongueSampleCtx.drawImage(vid, skinX - 2, skinY - 2, 4, 4, 2, 0, 2, 2);

    const data = tongueSampleCtx.getImageData(0, 0, 4, 2).data;
    // Average 2x2 cavity pixels (cols 0..1) and 2x2 skin pixels (cols 2..3)
    const cav = { r: 0, g: 0, b: 0 };
    const skin = { r: 0, g: 0, b: 0 };
    for (let y = 0; y < 2; y++) {
      for (let x = 0; x < 2; x++) {
        const ci = (y * 4 + x) * 4;
        cav.r += data[ci];
        cav.g += data[ci + 1];
        cav.b += data[ci + 2];
        const si = (y * 4 + (x + 2)) * 4;
        skin.r += data[si];
        skin.g += data[si + 1];
        skin.b += data[si + 2];
      }
    }
    cav.r /= 4;
    cav.g /= 4;
    cav.b /= 4;
    skin.r /= 4;
    skin.g /= 4;
    skin.b /= 4;

    return evaluateOpticalTongue(cav, skin, mouthGapRatio, jawOpen);
  } catch {
    return 0;
  }
}

function processFrame(renderUI = true) {
  if (!webcamRunning || !faceLandmarker || isProcessing || !video) return;

  const now = performance.now();
  if (video.currentTime === lastVideoTime) {
    return;
  }
  lastVideoTime = video.currentTime;
  isProcessing = true;

  try {
    const results = faceLandmarker.detectForVideo(video, now);

    if (results && results.faceLandmarks && results.faceLandmarks.length > 0) {
      const landmarks = results.faceLandmarks[0];

      const blendshapes: Record<string, number> = {};
      if (results.faceBlendshapes && results.faceBlendshapes[0]) {
        results.faceBlendshapes[0].categories.forEach((c: any) => {
          blendshapes[c.categoryName] = c.score;
        });
      }

      // Compute 3D Landmark EAR (Eye Aspect Ratio) backup for glasses resilience
      const ear = computeEyeAspectRatios(landmarks);
      if (ear) {
        blendshapes.earBlinkLeft = ear.earBlinkLeft;
        blendshapes.earBlinkRight = ear.earBlinkRight;
      }

      // Compute 3D mouth-corner droop for frown detection + optical tongue-out sampling
      const mouthGeo = computeMouthGeometry(landmarks);
      if (mouthGeo) {
        blendshapes.geoFrownLeft = mouthGeo.geoFrownLeft;
        blendshapes.geoFrownRight = mouthGeo.geoFrownRight;
        const optTongue = sampleOpticalTongueFromVideo(
          video,
          landmarks,
          mouthGeo.mouthGapRatio,
          blendshapes.jawOpen || 0
        );
        if (optTongue > (blendshapes.tongueOut || 0)) {
          blendshapes.tongueOut = optTongue;
        }
      }

      let pose = { yaw: 0, pitch: 0, roll: 0, x: 0, y: 0, z: 0 };
      if (results.facialTransformationMatrixes && results.facialTransformationMatrixes[0]) {
        pose = extractEulerAngles(results.facialTransformationMatrixes[0].data);
      }
      if (pose.yaw === 0 && pose.pitch === 0) {
        const fallbackPose = estimatePoseFromLandmarks(landmarks);
        if (fallbackPose) {
          pose = fallbackPose;
        }
      }

      const audioState = sampleAudio({
        mouthOpen: blendshapes.jawOpen || 0,
        mouthPucker: Math.max(blendshapes.mouthPucker || 0, (blendshapes.mouthFunnel || 0) * 0.75),
        smile: ((blendshapes.mouthSmileLeft || 0) + (blendshapes.mouthSmileRight || 0)) * 0.5,
      });
      if (renderUI) {
        updateAudioUI(audioState);
      }

      const calSample: CalibrationSample = {
        timestamp: now,
        present: true,
        yaw: pose.yaw,
        pitch: pose.pitch,
        roll: pose.roll,
        x: pose.x,
        y: pose.y,
        z: pose.z,
        blendshapes,
        audioVolume: audioState?.volume || 0,
        audioPitchHz: audioState?.pitchHz || 0,
        audioF1Hz: audioState?.f1Hz || 0,
        audioF2Hz: audioState?.f2Hz || 0,
      };
      ingestCalibrationSample(calSample);
      if (calibrationChannel && !isCalibratePopout) {
        try {
          calibrationChannel.postMessage({ type: "sample", sample: calSample });
        } catch {}
      }

      if (isSessionActive && socket && socket.readyState === WebSocket.OPEN) {
        const frame: FaceFrame = {
          timestamp: now,
          present: true,
          yaw: pose.yaw,
          pitch: pose.pitch,
          roll: pose.roll,
          x: pose.x,
          y: pose.y,
          z: pose.z,
          blendshapes,
          audio: audioState || undefined,
        };
        socket.send(JSON.stringify(frame));
      }

      latestRawPose = pose;
      latestRawBlendshapes = blendshapes;

      if (renderUI) {
        updateTrackingGauges(pose, blendshapes);
        applyFaceCropTransform(landmarks);
        drawLandmarks(landmarks);
      }
    } else {
      const audioState = sampleAudio();
      if (renderUI) {
        updateAudioUI(audioState);
      }

      const calSample: CalibrationSample = {
        timestamp: now,
        present: false,
        yaw: 0,
        pitch: 0,
        roll: 0,
        x: 0,
        y: 0,
        z: 0,
        blendshapes: {},
        audioVolume: audioState?.volume || 0,
        audioPitchHz: audioState?.pitchHz || 0,
        audioF1Hz: audioState?.f1Hz || 0,
        audioF2Hz: audioState?.f2Hz || 0,
      };
      ingestCalibrationSample(calSample);
      if (calibrationChannel && !isCalibratePopout) {
        try {
          calibrationChannel.postMessage({ type: "sample", sample: calSample });
        } catch {}
      }

      if (isSessionActive && socket && socket.readyState === WebSocket.OPEN) {
        const frame: FaceFrame = {
          timestamp: now,
          present: false,
          audio: audioState || undefined,
        };
        socket.send(JSON.stringify(frame));
      }

      if (renderUI) {
        applyFaceCropTransform(null);
        if (canvasCtx && canvas) canvasCtx.clearRect(0, 0, canvas.width, canvas.height);
        resetTrackingGauges();
      }
    }
  } catch (err) {
    console.error("[Studio Tracker] Detection error:", err);
  } finally {
    isProcessing = false;
  }
}

function predictLoop() {
  if (!webcamRunning) return;
  lastRafProcessTime = performance.now();
  processFrame(true);

  frameCount++;
  const now = performance.now();
  if (now - lastFpsTime >= 1000) {
    const fps = Math.round((frameCount * 1000) / (now - lastFpsTime));
    if (fpsDisplay) fpsDisplay.textContent = `${fps} FPS`;
    frameCount = 0;
    lastFpsTime = now;
  }

  animFrameId = requestAnimationFrame(predictLoop);
}

function drawLandmarks(landmarks: any) {
  if (!canvasCtx || !canvas || !drawingUtils) return;
  canvasCtx.save();
  canvasCtx.clearRect(0, 0, canvas.width, canvas.height);
  // Clean feature outlines: eyes, brows, and lips (tessellation grid removed for clarity and performance)
  drawingUtils.drawConnectors(landmarks, FaceLandmarker.FACE_LANDMARKS_RIGHT_EYE, { color: "#38bdf8", lineWidth: 1.5 });
  drawingUtils.drawConnectors(landmarks, FaceLandmarker.FACE_LANDMARKS_LEFT_EYE, { color: "#38bdf8", lineWidth: 1.5 });
  drawingUtils.drawConnectors(landmarks, FaceLandmarker.FACE_LANDMARKS_RIGHT_EYEBROW, { color: "#818cf8", lineWidth: 1.5 });
  drawingUtils.drawConnectors(landmarks, FaceLandmarker.FACE_LANDMARKS_LEFT_EYEBROW, { color: "#818cf8", lineWidth: 1.5 });
  drawingUtils.drawConnectors(landmarks, FaceLandmarker.FACE_LANDMARKS_LIPS, { color: "#f43f5e", lineWidth: 1.5 });
  canvasCtx.restore();
}

function updateTrackingGauges(pose: any, blendshapes: Record<string, number>) {
  if (valYaw) valYaw.textContent = `${pose.yaw > 0 ? "+" : ""}${pose.yaw.toFixed(1)}°`;
  if (valPitch) valPitch.textContent = `${pose.pitch > 0 ? "+" : ""}${pose.pitch.toFixed(1)}°`;
  if (valRoll) valRoll.textContent = `${pose.roll > 0 ? "+" : ""}${pose.roll.toFixed(1)}°`;

  const cal = activeSettings?.tracking?.calibration;
  const fusedBlinkL = fuseBlinkScoreClient(blendshapes.eyeBlinkLeft || 0, blendshapes.earBlinkLeft || 0);
  const fusedBlinkR = fuseBlinkScoreClient(blendshapes.eyeBlinkRight || 0, blendshapes.earBlinkRight || 0);
  const blinkL =
    cal && cal.calibrated
      ? remapBlinkClient(fusedBlinkL, cal.blinkOpenL || 0, cal.blinkClosedL || 1)
      : fusedBlinkL;
  const blinkR =
    cal && cal.calibrated
      ? remapBlinkClient(fusedBlinkR, cal.blinkOpenR || 0, cal.blinkClosedR || 1)
      : fusedBlinkR;

  if (valBlinkL) valBlinkL.textContent = `${Math.round(blinkL * 100)}%`;
  if (valBlinkR) valBlinkR.textContent = `${Math.round(blinkR * 100)}%`;
  if (gaugeBlinkL) gaugeBlinkL.style.width = `${Math.min(100, Math.round(blinkL * 100))}%`;
  if (gaugeBlinkR) gaugeBlinkR.style.width = `${Math.min(100, Math.round(blinkR * 100))}%`;

  const browInner = blendshapes.browInnerUp || 0;
  const browUpL = Math.max(blendshapes.browOuterUpLeft || 0, browInner);
  const browUpR = Math.max(blendshapes.browOuterUpRight || 0, browInner);
  const browGain = parseFloat(sliderBrowGain?.value || "1.5");
  const browL = Math.max(-1, Math.min(1, (browUpL - (blendshapes.browDownLeft || 0)) * browGain));
  const browR = Math.max(-1, Math.min(1, (browUpR - (blendshapes.browDownRight || 0)) * browGain));
  const browLPct = Math.round(browL * 100);
  const browRPct = Math.round(browR * 100);
  if (valBrowL) valBrowL.textContent = `${browLPct > 0 ? "+" : ""}${browLPct}%`;
  if (valBrowR) valBrowR.textContent = `${browRPct > 0 ? "+" : ""}${browRPct}%`;
  if (gaugeBrowL) gaugeBrowL.style.width = `${Math.min(100, Math.max(0, Math.round((browL + 1) * 50)))}%`;
  if (gaugeBrowR) gaugeBrowR.style.width = `${Math.min(100, Math.max(0, Math.round((browR + 1) * 50)))}%`;

  const jawOpen = blendshapes.jawOpen || 0;
  if (gaugeMouthOpen) gaugeMouthOpen.style.width = `${Math.min(100, Math.round(jawOpen * 100))}%`;

  const wL = cal && cal.smileWeightL > 0 ? cal.smileWeightL : 0.5;
  const wR = cal && cal.smileWeightR > 0 ? cal.smileWeightR : 0.5;
  const smileBase = cal && cal.calibrated ? cal.neutralSmile : 0;
  const smileRaw = (blendshapes.mouthSmileLeft || 0) * wL + (blendshapes.mouthSmileRight || 0) * wR;
  const smile = Math.max(0, Math.min(1, smileRaw - smileBase));
  if (valSmile) valSmile.textContent = `${Math.round(smile * 100)}%`;
  if (gaugeSmile) gaugeSmile.style.width = `${Math.min(100, Math.round(smile * 100))}%`;

  const neutralZ = cal && cal.calibrated ? cal.neutralZ : -50;
  const rawZ = pose.z || neutralZ;
  const normZ = Math.max(-1, Math.min(1, (rawZ - neutralZ) / 25));
  const depthPct = Math.round(normZ * 100);
  if (valDepthZ) valDepthZ.textContent = `${depthPct > 0 ? "+" : ""}${depthPct}%`;
  if (gaugeDepthZ) gaugeDepthZ.style.width = `${Math.min(100, Math.max(0, Math.round((normZ + 1) * 50)))}%`;

  const puckerRaw = Math.max(blendshapes.mouthPucker || 0, (blendshapes.mouthFunnel || 0) * 0.75);
  const pucker = Math.max(0, Math.min(1, puckerRaw - (cal?.neutralPucker || 0)));
  const puff = Math.max(0, Math.min(1, ((blendshapes.cheekPuff || 0) - (cal?.neutralCheekPuff || 0)) * 1.8));
  const puckerPuff = Math.max(pucker, puff);
  if (valPuckerPuff) valPuckerPuff.textContent = `${Math.round(puckerPuff * 100)}%`;
  if (gaugePuckerPuff) gaugePuckerPuff.style.width = `${Math.min(100, Math.round(puckerPuff * 100))}%`;

  const frownRaw = extractRawFrownClient(blendshapes, wL, wR);
  const frownBase =
    cal && cal.calibrated ? Math.min(0.85, (cal.neutralFrown || 0) + 0.03) : 0;
  const frownDenom = Math.max(0.1, 1 - frownBase);
  const frown = Math.max(0, Math.min(1, (Math.max(0, frownRaw - frownBase) / frownDenom) * 2.0));
  const tongue = Math.max(0, Math.min(1, blendshapes.tongueOut || 0));
  const frownTongue = Math.max(frown, tongue);
  if (valFrownTongue) valFrownTongue.textContent = `${Math.round(frownTongue * 100)}%`;
  if (gaugeFrownTongue) gaugeFrownTongue.style.width = `${Math.min(100, Math.round(frownTongue * 100))}%`;
}

function resetTrackingGauges() {
  if (valYaw) valYaw.textContent = "0.0°";
  if (valPitch) valPitch.textContent = "0.0°";
  if (valRoll) valRoll.textContent = "0.0°";
  if (valDepthZ) valDepthZ.textContent = "0%";
  if (gaugeDepthZ) gaugeDepthZ.style.width = "50%";
  if (valBlinkL) valBlinkL.textContent = "0%";
  if (valBlinkR) valBlinkR.textContent = "0%";
  if (gaugeBlinkL) gaugeBlinkL.style.width = "0%";
  if (gaugeBlinkR) gaugeBlinkR.style.width = "0%";
  if (valBrowL) valBrowL.textContent = "0%";
  if (valBrowR) valBrowR.textContent = "0%";
  if (gaugeBrowL) gaugeBrowL.style.width = "50%";
  if (gaugeBrowR) gaugeBrowR.style.width = "50%";
  if (gaugeMouthOpen) gaugeMouthOpen.style.width = "0%";
  if (valSmile) valSmile.textContent = "0%";
  if (gaugeSmile) gaugeSmile.style.width = "0%";
  if (valPuckerPuff) valPuckerPuff.textContent = "0%";
  if (gaugePuckerPuff) gaugePuckerPuff.style.width = "0%";
  if (valFrownTongue) valFrownTongue.textContent = "0%";
  if (gaugeFrownTongue) gaugeFrownTongue.style.width = "0%";
}

function sendTrackingLoss(audioState?: AudioState | null) {
  if (socket && socket.readyState === WebSocket.OPEN) {
    socket.send(
      JSON.stringify({
        timestamp: performance.now(),
        present: false,
        audio: audioState !== undefined ? (audioState || undefined) : (sampleAudio() || undefined),
      })
    );
  }
}

// Calibration
if (btnCalibrate) {
  btnCalibrate.addEventListener("click", () => {
    if (socket && socket.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify({ type: "calibrate" }));
    }
  });
}

if (btnTakeControl) {
  btnTakeControl.addEventListener("click", () => {
    if (socket && socket.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify({ type: "take_control" }));
    }
  });
}

if (btnToggleCamera) {
  btnToggleCamera.addEventListener("click", toggleCamera);
}

if (btnToggleMic) {
  btnToggleMic.addEventListener("click", toggleMic);
}

if (cameraSelect) {
  cameraSelect.addEventListener("change", (e) => {
    const targetId = (e.target as HTMLSelectElement).value;
    if (targetId) {
      localStorage.setItem("svgtuber_camera_id", targetId);
    }
    if (webcamRunning) {
      switchCamera(targetId);
    }
  });
}

if (micSelect) {
  micSelect.addEventListener("change", (e) => {
    const targetId = (e.target as HTMLSelectElement).value;
    localStorage.setItem("svgtuber_mic_id", targetId);
    if (micRunning) {
      stopMic();
      startMic();
    }
  });
}

// Settings Loading and Persistence
let activeSettings: SettingsPayload | null = null;
let rawConfigPath = "";
let streamerModeEnabled = false;
const settingsChannel =
  typeof BroadcastChannel !== "undefined" ? new BroadcastChannel("svgtuber_settings") : null;

function broadcastSettingsSync(settings: SettingsPayload, preview25D = false) {
  try {
    if (settingsChannel) {
      settingsChannel.postMessage({
        type: "settings_update",
        settings,
        preview25D,
        timestamp: Date.now(),
      });
    }
    localStorage.setItem(
      "svgtuber_persp_skew",
      JSON.stringify({
        enabled: Boolean(settings.tracking?.perspectiveSkewEnabled),
        amount:
          settings.tracking?.perspectiveSkewAmount !== undefined
            ? settings.tracking.perspectiveSkewAmount
            : 1.0,
        facingYaw:
          settings.tracking?.facingYaw !== undefined ? settings.tracking.facingYaw : 0,
        previewAt: preview25D ? Date.now() : 0,
      })
    );
  } catch {}
}

const debouncedSaveSettings = createDebouncedSaver(async (settings) => {
  try {
    const res = await fetch("/api/settings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(settings),
    });
    if (res.ok && saveStatus) {
      saveStatus.textContent = "✓ Saved!";
      saveStatus.style.opacity = "1";
      setTimeout(() => {
        saveStatus.style.opacity = "0";
      }, 1500);
    }
  } catch (err) {
    console.error("[Studio Tracker] Error saving settings:", err);
  }
}, 80);

async function loadSettings() {
  try {
    const res = await fetch("/api/settings");
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    activeSettings = data.settings;
    if (data.configPath) {
      rawConfigPath = data.configPath;
    }
    if (configPathDisplay && rawConfigPath) {
      configPathDisplay.textContent = maskSensitivePath(rawConfigPath, streamerModeEnabled);
    }
    syncSettingsToUI(activeSettings);
    if (activeSettings) {
      broadcastSettingsSync(activeSettings, false);
    }
  } catch (err) {
    console.warn("[Studio Tracker] Could not load /api/settings:", err);
  }
}

function syncSettingsToUI(s: SettingsPayload | null) {
  if (!s) return;
  if (typeof s.streamerMode === "boolean" && s.streamerMode !== streamerModeEnabled) {
    applyStreamerMode(s.streamerMode, true, false);
  }
  if (s.tracking) {
    const t = s.tracking;
    if (sliderMouthGain) sliderMouthGain.value = String(t.mouthGain || 1.4);
    if (sliderMouthThreshold) sliderMouthThreshold.value = String(t.mouthThreshold || 0.08);
    if (checkboxEnableSmile) checkboxEnableSmile.checked = t.enableSmile !== false;
    if (sliderSmileThreshold) sliderSmileThreshold.value = String(t.smileThreshold || 0.5);
    if (sliderFrownThreshold)
      sliderFrownThreshold.value = String(t.frownThreshold !== undefined && t.frownThreshold > 0 ? t.frownThreshold : 0.4);
    if (checkboxWinkIsBlink) checkboxWinkIsBlink.checked = Boolean(t.winkIsBlink);
    if (checkboxStabilizeBlink) checkboxStabilizeBlink.checked = t.stabilizeBlink !== false;
    if (sliderBlinkMaxYaw)
      sliderBlinkMaxYaw.value = String(t.blinkMaxHeadYaw !== undefined && t.blinkMaxHeadYaw > 0 ? t.blinkMaxHeadYaw : 25);
    if (checkboxAutoBlink) checkboxAutoBlink.checked = t.autoBlink !== false;
    if (selectAutoBlinkMode) selectAutoBlinkMode.value = t.autoBlinkMode || "always";
    if (sliderAutoBlinkInterval) sliderAutoBlinkInterval.value = String(t.autoBlinkIntervalSec || 4.0);
    if (checkboxAutoGaze) checkboxAutoGaze.checked = t.autoGaze !== false;
    if (selectAutoGazeMode) selectAutoGazeMode.value = t.autoGazeMode || "always";
    if (sliderAutoGazeRange) sliderAutoGazeRange.value = String(t.autoGazeRange || 1.0);
    if (checkboxAutoTilt) checkboxAutoTilt.checked = t.autoTilt !== false;
    if (selectAutoTiltMode) selectAutoTiltMode.value = t.autoTiltMode || "always";
    if (sliderAutoTiltAmount) sliderAutoTiltAmount.value = String(t.autoTiltAmount || 1.0);
    if (checkboxPhysicsEnabled) checkboxPhysicsEnabled.checked = t.physicsEnabled !== false;
    if (sliderPhysicsAmount)
      sliderPhysicsAmount.value = String(t.physicsAmount !== undefined ? t.physicsAmount : 1.0);
    if (sliderBlinkThresholdL)
      sliderBlinkThresholdL.value = String(t.blinkThresholdL || t.blinkThreshold || 0.45);
    if (sliderBlinkThresholdR)
      sliderBlinkThresholdR.value = String(t.blinkThresholdR || t.blinkThreshold || 0.45);
    if (sliderBlinkSyncDelay)
      sliderBlinkSyncDelay.value = String(t.blinkSyncDelayMs !== undefined ? t.blinkSyncDelayMs : 50);
    if (sliderEyeGain) sliderEyeGain.value = String(t.eyeGazeGain || 1.0);
    if (sliderBrowGain)
      sliderBrowGain.value = String(t.browGain !== undefined ? t.browGain : 1.5);
    if (sliderYawMultiplier) sliderYawMultiplier.value = String(t.yawMultiplier || 1.0);
    if (sliderPitchMultiplier) sliderPitchMultiplier.value = String(t.pitchMultiplier || 1.0);
    if (sliderDepthZoom)
      sliderDepthZoom.value = String(t.depthZoomAmount !== undefined ? t.depthZoomAmount : 0.25);
    if (checkboxPerspectiveSkew)
      checkboxPerspectiveSkew.checked = t.perspectiveSkewEnabled !== false;
    if (sliderPerspectiveAmount)
      sliderPerspectiveAmount.value = String(t.perspectiveSkewAmount !== undefined ? t.perspectiveSkewAmount : 1.0);
    if (sliderFacingYaw) {
      let facingVal = t.facingYaw;
      if (facingVal === undefined) {
        try {
          const rawSaved = localStorage.getItem("svgtuber_persp_skew");
          if (rawSaved) {
            const parsed = JSON.parse(rawSaved);
            if (typeof parsed.facingYaw === "number" && !isNaN(parsed.facingYaw)) {
              facingVal = parsed.facingYaw;
            }
          }
        } catch {}
      }
      sliderFacingYaw.value = String(facingVal !== undefined ? facingVal : 0);
    }
  }
  if (s.audio) {
    const a = s.audio;
    const mode = a.mode || "hybrid";
    applyMode(mode, false);
    if (sliderMicGain) sliderMicGain.value = String(a.micGain || 1.5);
    if (sliderNoiseGate) sliderNoiseGate.value = String(a.noiseGate || 0.04);
    if (sliderDecaySmooth) sliderDecaySmooth.value = String(a.decaySmooth || 0.1);
    if (sliderBounceAmount)
      sliderBounceAmount.value = String(a.bounceAmount !== undefined ? a.bounceAmount : 1.0);
  }

  updateCalibrationProfileBar(s.tracking?.calibration);
  updateSliderLabels();
}

function updateCalibrationProfileBar(cal?: CalibrationProfile | null) {
  if (!calibrationProfileSummary) return;
  const badge = formatCalibrationProfileBadge(cal);
  calibrationProfileSummary.textContent = badge.text;
  calibrationProfileSummary.style.color = badge.calibrated ? "#4ade80" : "var(--text-muted)";
  if (calibrationProfileBar) {
    calibrationProfileBar.style.borderColor = badge.calibrated
      ? "rgba(74, 222, 128, 0.35)"
      : "rgba(148, 163, 184, 0.16)";
    calibrationProfileBar.style.background = badge.calibrated
      ? "rgba(20, 83, 45, 0.25)"
      : "rgba(15, 23, 42, 0.55)";
  }
  if (btnClearCalibration) {
    btnClearCalibration.style.display = badge.calibrated ? "inline-block" : "none";
  }
}

function updateSliderLabels() {
  if (valMouthGain && sliderMouthGain)
    valMouthGain.textContent = `${parseFloat(sliderMouthGain.value).toFixed(2)}x`;
  if (valMouthThreshold && sliderMouthThreshold)
    valMouthThreshold.textContent = parseFloat(sliderMouthThreshold.value).toFixed(2);
  if (valSmileThreshold && sliderSmileThreshold)
    valSmileThreshold.textContent = parseFloat(sliderSmileThreshold.value).toFixed(2);
  if (valFrownThreshold && sliderFrownThreshold)
    valFrownThreshold.textContent = parseFloat(sliderFrownThreshold.value).toFixed(2);
  if (valBlinkThresholdL && sliderBlinkThresholdL)
    valBlinkThresholdL.textContent = parseFloat(sliderBlinkThresholdL.value).toFixed(2);
  if (valBlinkThresholdR && sliderBlinkThresholdR)
    valBlinkThresholdR.textContent = parseFloat(sliderBlinkThresholdR.value).toFixed(2);
  if (valBlinkSyncDelay && sliderBlinkSyncDelay)
    valBlinkSyncDelay.textContent = `${sliderBlinkSyncDelay.value}ms`;
  if (valBlinkMaxYaw && sliderBlinkMaxYaw)
    valBlinkMaxYaw.textContent = `${Math.round(parseFloat(sliderBlinkMaxYaw.value))}°`;
  if (valAutoBlinkInterval && sliderAutoBlinkInterval)
    valAutoBlinkInterval.textContent = `${parseFloat(sliderAutoBlinkInterval.value).toFixed(1)}s`;
  if (valAutoGazeRange && sliderAutoGazeRange)
    valAutoGazeRange.textContent = `${parseFloat(sliderAutoGazeRange.value).toFixed(1)}x`;
  if (valAutoTiltAmount && sliderAutoTiltAmount)
    valAutoTiltAmount.textContent = `${parseFloat(sliderAutoTiltAmount.value).toFixed(1)}x`;
  if (valPhysicsAmount && sliderPhysicsAmount)
    valPhysicsAmount.textContent = `${parseFloat(sliderPhysicsAmount.value).toFixed(1)}x`;
  if (valEyeGain && sliderEyeGain)
    valEyeGain.textContent = `${parseFloat(sliderEyeGain.value).toFixed(1)}x`;
  if (valBrowGain && sliderBrowGain)
    valBrowGain.textContent = `${parseFloat(sliderBrowGain.value).toFixed(1)}x`;
  if (valYawMultiplier && sliderYawMultiplier) {
    const yv = parseFloat(sliderYawMultiplier.value);
    valYawMultiplier.textContent = `${Math.round(yv * 100) % 10 === 0 ? yv.toFixed(1) : yv.toFixed(2)}x`;
  }
  if (valPitchMultiplier && sliderPitchMultiplier) {
    const pv = parseFloat(sliderPitchMultiplier.value);
    valPitchMultiplier.textContent = `${Math.round(pv * 100) % 10 === 0 ? pv.toFixed(1) : pv.toFixed(2)}x`;
  }
  if (valDepthZoom && sliderDepthZoom)
    valDepthZoom.textContent = `${parseFloat(sliderDepthZoom.value).toFixed(2)}x`;
  if (valPerspectiveAmount && sliderPerspectiveAmount)
    valPerspectiveAmount.textContent = `${parseFloat(sliderPerspectiveAmount.value).toFixed(1)}x`;
  if (valFacingYaw && sliderFacingYaw) {
    const fy = Math.round(parseFloat(sliderFacingYaw.value || "0"));
    valFacingYaw.textContent =
      fy === 0 ? "Center (0°)" : fy < 0 ? `Left ${Math.abs(fy)}°` : `Right ${fy}°`;
  }

  if (smileThresholdMarker && sliderSmileThreshold) {
    const smilePercent = Math.min(100, Math.round(parseFloat(sliderSmileThreshold.value) * 100));
    smileThresholdMarker.style.left = `${smilePercent}%`;
  }
  if (frownThresholdMarker && sliderFrownThreshold) {
    const frownPercent = Math.min(100, Math.round(parseFloat(sliderFrownThreshold.value) * 100));
    frownThresholdMarker.style.left = `${frownPercent}%`;
  }
  if (blinkThresholdMarkerL && sliderBlinkThresholdL) {
    const blinkPercent = Math.min(100, Math.round(parseFloat(sliderBlinkThresholdL.value) * 100));
    blinkThresholdMarkerL.style.left = `${blinkPercent}%`;
  }
  if (blinkThresholdMarkerR && sliderBlinkThresholdR) {
    const blinkPercent = Math.min(100, Math.round(parseFloat(sliderBlinkThresholdR.value) * 100));
    blinkThresholdMarkerR.style.left = `${blinkPercent}%`;
  }

  if (valMicGain && sliderMicGain)
    valMicGain.textContent = `${parseFloat(sliderMicGain.value).toFixed(1)}x`;
  if (valNoiseGate && sliderNoiseGate) {
    const ng = parseFloat(sliderNoiseGate.value);
    valNoiseGate.textContent = Math.round(ng * 1000) % 10 === 0 ? ng.toFixed(2) : ng.toFixed(3);
  }
  if (valDecaySmooth && sliderDecaySmooth)
    valDecaySmooth.textContent = parseFloat(sliderDecaySmooth.value).toFixed(2);
  if (valBounceAmount && sliderBounceAmount)
    valBounceAmount.textContent = `${parseFloat(sliderBounceAmount.value).toFixed(1)}x`;

  if (noiseGateMarker && sliderNoiseGate) {
    const gatePercent = Math.min(100, Math.round(parseFloat(sliderNoiseGate.value) * 100));
    noiseGateMarker.style.left = `${gatePercent}%`;
  }
}

function collectSettingsFromUI(): SettingsPayload {
  const validPort =
    activeSettings?.port && activeSettings.port > 0 && activeSettings.port <= 65535
      ? activeSettings.port
      : 7420;
  return {
    version: activeSettings?.version || 3,
    port: validPort,
    streamerMode: streamerModeEnabled,
    tracking: {
      mouthGain: parseFloat(sliderMouthGain?.value || "1.4"),
      mouthThreshold: parseFloat(sliderMouthThreshold?.value || "0.08"),
      enableSmile: checkboxEnableSmile ? checkboxEnableSmile.checked : true,
      smileThreshold: parseFloat(sliderSmileThreshold?.value || "0.50"),
      frownThreshold: parseFloat(sliderFrownThreshold?.value || "0.40"),
      blinkThreshold: parseFloat(sliderBlinkThresholdL?.value || "0.45"),
      blinkThresholdL: parseFloat(sliderBlinkThresholdL?.value || "0.45"),
      blinkThresholdR: parseFloat(sliderBlinkThresholdR?.value || "0.45"),
      blinkSyncDelayMs: parseFloat(sliderBlinkSyncDelay?.value || "50"),
      winkIsBlink: checkboxWinkIsBlink ? checkboxWinkIsBlink.checked : false,
      stabilizeBlink: checkboxStabilizeBlink ? checkboxStabilizeBlink.checked : true,
      blinkMaxHeadYaw: parseFloat(sliderBlinkMaxYaw?.value || "25"),
      autoBlink: checkboxAutoBlink ? checkboxAutoBlink.checked : true,
      autoBlinkMode: selectAutoBlinkMode ? selectAutoBlinkMode.value : "always",
      autoBlinkIntervalSec: parseFloat(sliderAutoBlinkInterval?.value || "4.0"),
      autoGaze: checkboxAutoGaze ? checkboxAutoGaze.checked : true,
      autoGazeMode: selectAutoGazeMode ? selectAutoGazeMode.value : "always",
      autoGazeRange: parseFloat(sliderAutoGazeRange?.value || "1.0"),
      autoTilt: checkboxAutoTilt ? checkboxAutoTilt.checked : true,
      autoTiltMode: selectAutoTiltMode ? selectAutoTiltMode.value : "always",
      autoTiltAmount: parseFloat(sliderAutoTiltAmount?.value || "1.0"),
      physicsEnabled: checkboxPhysicsEnabled ? checkboxPhysicsEnabled.checked : true,
      physicsAmount: parseFloat(
        sliderPhysicsAmount?.value !== undefined ? sliderPhysicsAmount.value : "1.0"
      ),
      eyeGazeGain: parseFloat(sliderEyeGain?.value || "1.0"),
      gazeDeadzone: activeSettings?.tracking?.gazeDeadzone ?? 0.03,
      browGain: parseFloat(
        sliderBrowGain?.value !== undefined ? sliderBrowGain.value : "1.5"
      ),
      yawMultiplier: parseFloat(sliderYawMultiplier?.value || "1.0"),
      pitchMultiplier: parseFloat(sliderPitchMultiplier?.value || "1.0"),
      rollMultiplier: activeSettings?.tracking?.rollMultiplier ?? 1.0,
      poseSmoothing: activeSettings?.tracking?.poseSmoothing ?? 1.0,
      depthZoomAmount: parseFloat(
        sliderDepthZoom?.value !== undefined ? sliderDepthZoom.value : "0.25"
      ),
      perspectiveSkewEnabled: checkboxPerspectiveSkew ? checkboxPerspectiveSkew.checked : true,
      perspectiveSkewAmount: parseFloat(
        sliderPerspectiveAmount?.value !== undefined ? sliderPerspectiveAmount.value : "1.0"
      ),
      facingYaw: parseFloat(sliderFacingYaw?.value !== undefined ? sliderFacingYaw.value : "0"),
      calibration: activeSettings?.tracking?.calibration,
    },
    audio: {
      mode: settingsModeSelect?.value || modeSelect?.value || "hybrid",
      micGain: parseFloat(sliderMicGain?.value || "1.5"),
      noiseGate: parseFloat(sliderNoiseGate?.value || "0.04"),
      decaySmooth: parseFloat(sliderDecaySmooth?.value || "0.10"),
      bounceAmount: parseFloat(
        sliderBounceAmount?.value !== undefined ? sliderBounceAmount.value : "1.0"
      ),
    },
  };
}

function onSliderInput(e?: Event) {
  updateSliderLabels();
  const current = collectSettingsFromUI();
  activeSettings = current;
  const targetId = (e?.target as HTMLElement | null)?.id || "";
  const isPerspEvent =
    targetId === "checkbox-perspective-skew" || targetId === "slider-perspective-amount";
  broadcastSettingsSync(current, isPerspEvent && Boolean(current.tracking.perspectiveSkewEnabled));
  debouncedSaveSettings(current);
}

[
  sliderMouthGain,
  sliderMouthThreshold,
  sliderSmileThreshold,
  sliderFrownThreshold,
  sliderBlinkThresholdL,
  sliderBlinkThresholdR,
  sliderBlinkSyncDelay,
  sliderBlinkMaxYaw,
  sliderAutoBlinkInterval,
  sliderAutoGazeRange,
  sliderAutoTiltAmount,
  sliderEyeGain,
  sliderBrowGain,
  sliderYawMultiplier,
  sliderPitchMultiplier,
  sliderDepthZoom,
  sliderPerspectiveAmount,
  sliderFacingYaw,
  sliderMicGain,
  sliderNoiseGate,
  sliderDecaySmooth,
  sliderBounceAmount,
  sliderPhysicsAmount,
].forEach((slider) => {
  if (slider) {
    slider.addEventListener("input", onSliderInput);
  }
});

function onModeChange(e: Event) {
  const newMode = (e.target as HTMLSelectElement).value;
  applyMode(newMode, true);
}

if (modeSelect) modeSelect.addEventListener("change", onModeChange);
if (settingsModeSelect) settingsModeSelect.addEventListener("change", onModeChange);

[
  checkboxEnableSmile,
  checkboxWinkIsBlink,
  checkboxStabilizeBlink,
  checkboxAutoBlink,
  checkboxAutoGaze,
  checkboxAutoTilt,
  checkboxPhysicsEnabled,
  checkboxPerspectiveSkew,
].forEach((cb) => {
  if (cb) cb.addEventListener("change", onSliderInput);
});

[
  { btn: btnFacingLeft, val: -22 },
  { btn: btnFacingCenter, val: 0 },
  { btn: btnFacingRight, val: 22 },
].forEach(({ btn, val }) => {
  if (btn && sliderFacingYaw) {
    btn.addEventListener("click", () => {
      sliderFacingYaw.value = String(val);
      onSliderInput();
    });
  }
});

[selectAutoBlinkMode, selectAutoGazeMode, selectAutoTiltMode].forEach((sel) => {
  if (sel) sel.addEventListener("change", onSliderInput);
});

if (btnSaveSettings) {
  btnSaveSettings.addEventListener("click", () => {
    debouncedSaveSettings(collectSettingsFromUI());
  });
}

if (btnClearCalibration) {
  btnClearCalibration.addEventListener("click", async () => {
    if (socket && socket.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify({ type: "reset_calibration" }));
      return;
    }
    const current = collectSettingsFromUI();
    current.tracking.calibration = {
      calibrated: false,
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
      neutralBrowL: 0,
      neutralBrowR: 0,
      neutralPucker: 0,
      neutralFrown: 0,
      neutralCheekPuff: 0,
      neutralNoseSneer: 0,
      neutralJawX: 0,
      neutralSquintL: 0,
      neutralSquintR: 0,
      neutralPitchHz: 165,
      blinkOpenL: 0,
      blinkOpenR: 0,
      blinkClosedL: 1.0,
      blinkClosedR: 1.0,
      glareAssist: false,
      smileWeightL: 0.5,
      smileWeightR: 0.5,
    };
    activeSettings = current;
    syncSettingsToUI(activeSettings);
    broadcastSettingsSync(activeSettings, false);
    debouncedSaveSettings(activeSettings);
  });
}

if (btnResetSettings) {
  btnResetSettings.addEventListener("click", async () => {
    try {
      const res = await fetch("/api/settings/reset", { method: "POST" });
      if (res.ok) {
        const data = await res.json();
        activeSettings = data.settings;
        syncSettingsToUI(activeSettings);
        if (activeSettings) {
          broadcastSettingsSync(activeSettings, false);
        }
        if (saveStatus) {
          saveStatus.textContent = "✓ Defaults Reset!";
          saveStatus.style.opacity = "1";
          setTimeout(() => {
            saveStatus.style.opacity = "0";
          }, 1500);
        }
      }
    } catch (err) {
      console.error("[Studio Tracker] Error resetting settings:", err);
    }
  });
}

// Expressions and Avatars
let availableExpressions: string[] = [];
let avatarExpressions: string[] = [];
let activeExpressions: Record<string, boolean> = {};
const expressionsContainer = document.getElementById("expressions-container") as HTMLElement | null;
const btnClearExpressions = document.getElementById("btn-clear-expressions") as HTMLButtonElement | null;
const expressionCountBadge = document.getElementById("expression-count-badge") as HTMLElement | null;
const expressionStatus = document.getElementById("expression-status") as HTMLElement | null;

async function loadExpressions() {
  try {
    const res = await fetch("/api/expressions");
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    activeExpressions = data.active || {};
    availableExpressions = data.available || [];
    avatarExpressions = data.avatarExpressions || [];
    renderExpressionButtons();
    updateAllExpressionDropdowns();
  } catch (err) {
    console.warn("[Studio Tracker] Could not load /api/expressions:", err);
  }
}

function renderExpressionButtons() {
  if (!expressionsContainer) return;
  expressionsContainer.innerHTML = "";
  if (expressionCountBadge) {
    expressionCountBadge.textContent = String(availableExpressions.length);
  }

  if (availableExpressions.length === 0) {
    const emptySpan = document.createElement("span");
    emptySpan.style.fontSize = "12px";
    emptySpan.style.color = "var(--text-muted)";
    emptySpan.textContent = "No custom expressions detected in current avatar rig.";
    expressionsContainer.appendChild(emptySpan);
    return;
  }

  availableExpressions.forEach((name, idx) => {
    const btn = document.createElement("button");
    btn.className = `expr-btn ${activeExpressions[name] ? "active" : ""}`;
    btn.dataset.name = name;

    const labelSpan = document.createElement("span");
    labelSpan.textContent = name.charAt(0).toUpperCase() + name.slice(1);
    btn.appendChild(labelSpan);

    if (idx < 9) {
      const keyBadge = document.createElement("span");
      keyBadge.className = "expr-key-badge";
      keyBadge.textContent = `${idx + 1}`;
      keyBadge.title = `Press ${idx + 1} to toggle`;
      btn.appendChild(keyBadge);
    }

    const copyBtn = document.createElement("span");
    copyBtn.className = "expr-copy-btn";
    copyBtn.title = "Copy Stream Deck API URL";
    copyBtn.textContent = "📋";
    copyBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      const apiUrl = `${location.origin}/api/expressions/toggle?name=${encodeURIComponent(name)}`;
      if (navigator.clipboard) {
        navigator.clipboard.writeText(apiUrl).then(() => {
          if (expressionStatus) {
            expressionStatus.textContent = `Copied URL for "${name}"!`;
            setTimeout(() => {
              expressionStatus.textContent = "";
            }, 2000);
          }
        });
      }
    });
    btn.appendChild(copyBtn);

    btn.addEventListener("click", () => {
      toggleExpression(name);
    });

    expressionsContainer.appendChild(btn);
  });
}

function updateExpressionButtonsUI() {
  if (expressionsContainer) {
    const buttons = expressionsContainer.querySelectorAll<HTMLButtonElement>(".expr-btn");
    buttons.forEach((btn) => {
      const name = btn.dataset.name || "";
      if (activeExpressions[name]) {
        btn.classList.add("active");
      } else {
        btn.classList.remove("active");
      }
    });
  }
  const acc = getActiveModalAcc();
  if (acc) {
    renderModalExpressionPreview(acc);
  }
}

async function toggleExpression(name: string) {
  try {
    const res = await fetch(`/api/expressions/toggle?name=${encodeURIComponent(name)}`, {
      method: "POST",
    });
    if (res.ok) {
      const data = await res.json();
      activeExpressions = data.expressions || {};
      updateExpressionButtonsUI();
    }
  } catch (err) {
    console.error("[Studio Tracker] Error toggling expression:", err);
  }
}

async function clearAllExpressions() {
  try {
    const res = await fetch("/api/expressions/reset", { method: "POST" });
    if (res.ok) {
      const data = await res.json();
      activeExpressions = data.expressions || {};
      updateExpressionButtonsUI();
    }
  } catch (err) {
    console.error("[Studio Tracker] Error clearing expressions:", err);
  }
}

if (btnClearExpressions) {
  btnClearExpressions.addEventListener("click", clearAllExpressions);
}

const btnReloadAvatar = document.getElementById("btn-reload-avatar") as HTMLButtonElement | null;
if (btnReloadAvatar) {
  btnReloadAvatar.addEventListener("click", async () => {
    btnReloadAvatar.disabled = true;
    btnReloadAvatar.textContent = "Reloading...";
    try {
      await fetch("/api/avatar/reload", { method: "POST" });
      await loadExpressions();
      if (expressionStatus) {
        expressionStatus.textContent = "Avatar rig reloaded!";
        setTimeout(() => {
          expressionStatus.textContent = "";
        }, 2000);
      }
    } catch (e) {
      console.error("[Studio Tracker] Reload rig error:", e);
    } finally {
      btnReloadAvatar.disabled = false;
      btnReloadAvatar.textContent = "↻ Reload Rig";
    }
  });
}

window.addEventListener("keydown", (e) => {
  const targetTag = (e.target as HTMLElement)?.tagName;
  if (shouldIgnoreHotkey(targetTag)) return;
  const match = resolveHotkeyIndex(e.key, availableExpressions);
  if (match) {
    e.preventDefault();
    toggleExpression(match);
  }
});

// Avatar Directory Management
const avatarSelect = document.getElementById("avatar-select") as HTMLSelectElement | null;
const btnRefreshAvatars = document.getElementById("btn-refresh-avatars") as HTMLButtonElement | null;
const btnCopyAvatar = document.getElementById("btn-copy-avatar") as HTMLButtonElement | null;
const copyAvatarModal = document.getElementById("copy-avatar-modal") as HTMLElement | null;
const btnCloseCopyAvatar = document.getElementById("btn-close-copy-avatar") as HTMLButtonElement | null;
const btnCancelCopyAvatar = document.getElementById("btn-cancel-copy-avatar") as HTMLButtonElement | null;
const btnConfirmCopyAvatar = document.getElementById("btn-confirm-copy-avatar") as HTMLButtonElement | null;
const copyAvatarSourceLabel = document.getElementById("copy-avatar-source-label") as HTMLElement | null;
const copyAvatarDirLabel = document.getElementById("copy-avatar-dir-label") as HTMLElement | null;
const copyAvatarNameInput = document.getElementById("copy-avatar-name-input") as HTMLInputElement | null;
const copyAvatarOverwriteRow = document.getElementById("copy-avatar-overwrite-row") as HTMLElement | null;
const copyAvatarOverwriteCheck = document.getElementById("copy-avatar-overwrite-check") as HTMLInputElement | null;
const copyAvatarError = document.getElementById("copy-avatar-error") as HTMLElement | null;

let latestAvatarDir = "";

function reloadAvatarFrame() {
  const frame = document.getElementById("avatar-frame") as HTMLIFrameElement | null;
  if (frame) {
    frame.src = `/overlay?t=${Date.now()}`;
  }
}

function formatBuiltinDisplayLabel(fileOrKey: string): string {
  if (fileOrKey && fileOrKey.toLowerCase().startsWith("@default~")) {
    return `${fileOrKey.slice("@default~".length)} (default)`;
  }
  return fileOrKey;
}

function suggestCopyAvatarFilename(sourceKey: string): string {
  let clean = (sourceKey || "avatar.svg").trim();
  if (clean.toLowerCase().startsWith("@default~")) {
    clean = clean.slice("@default~".length);
  }
  const slashIdx = Math.max(clean.lastIndexOf("/"), clean.lastIndexOf("\\"));
  if (slashIdx >= 0) {
    clean = clean.slice(slashIdx + 1);
  }
  if (clean.toLowerCase().endsWith(".svg")) {
    clean = clean.slice(0, -4);
  }
  clean = clean.replace(/[^a-zA-Z0-9_-]+/g, "_").replace(/^_+|_+$/g, "") || "avatar";
  return `${clean}_custom.svg`;
}

async function loadAvatars() {
  if (!avatarSelect) return;
  try {
    const res = await fetch(`/api/avatars?t=${Date.now()}`);
    if (!res.ok) return;
    const data = await res.json();
    if (typeof data.avatarDir === "string" && data.avatarDir) {
      latestAvatarDir = data.avatarDir;
    }
    const current: string = data.currentAvatar || "";
    const options: Array<{ value: string; label: string; builtin?: boolean }> = Array.isArray(data.options)
      ? data.options.filter((o: any) => o && typeof o.value === "string" && !o.value.toLowerCase().startsWith("accessories/"))
      : (data.avatars || [])
          .filter((av: string) => !av.toLowerCase().startsWith("accessories/"))
          .map((av: string) => ({ value: av, label: formatBuiltinDisplayLabel(av), builtin: av.toLowerCase().startsWith("@default~") }));

    avatarSelect.innerHTML = "";
    if (options.length === 0) {
      const opt = document.createElement("option");
      opt.value = "";
      opt.textContent = "No .svg files found in directory";
      avatarSelect.appendChild(opt);
      return;
    }

    const hasExactMatch = options.some((item) => item.value === current);
    const fallbackBuiltinValue = !hasExactMatch && current ? `@default~${current}` : "";

    options.forEach((item) => {
      const opt = document.createElement("option");
      opt.value = item.value;
      opt.textContent = item.label || formatBuiltinDisplayLabel(item.value);
      if (item.value === current || (fallbackBuiltinValue && item.value === fallbackBuiltinValue)) {
        opt.selected = true;
      }
      avatarSelect.appendChild(opt);
    });
  } catch (err) {
    console.error("[Studio Tracker] Error loading avatars:", err);
  }
}

function openCopyAvatarModal() {
  if (!copyAvatarModal) return;
  const selected = avatarSelect?.value || "@default~avatar.svg";
  if (copyAvatarSourceLabel) {
    copyAvatarSourceLabel.textContent = formatBuiltinDisplayLabel(selected);
  }
  if (copyAvatarDirLabel) {
    const rawDir = latestAvatarDir || "~/Documents/SVGTuber";
    copyAvatarDirLabel.textContent = maskSensitivePath(rawDir, streamerModeEnabled);
  }
  if (copyAvatarNameInput) {
    copyAvatarNameInput.value = suggestCopyAvatarFilename(selected);
  }
  if (copyAvatarOverwriteRow) {
    copyAvatarOverwriteRow.style.display = "none";
  }
  if (copyAvatarOverwriteCheck) {
    copyAvatarOverwriteCheck.checked = false;
  }
  if (copyAvatarError) {
    copyAvatarError.style.display = "none";
    copyAvatarError.textContent = "";
  }
  copyAvatarModal.style.display = "flex";
  setTimeout(() => {
    if (copyAvatarNameInput) {
      copyAvatarNameInput.focus();
      const dotIdx = copyAvatarNameInput.value.toLowerCase().lastIndexOf(".svg");
      if (dotIdx > 0) {
        copyAvatarNameInput.setSelectionRange(0, dotIdx);
      } else {
        copyAvatarNameInput.select();
      }
    }
  }, 20);
}

function closeCopyAvatarModal() {
  if (!copyAvatarModal) return;
  copyAvatarModal.style.display = "none";
}

async function submitCopyAvatar() {
  if (!copyAvatarNameInput || !btnConfirmCopyAvatar) return;
  const rawName = copyAvatarNameInput.value.trim();
  if (!rawName) {
    if (copyAvatarError) {
      copyAvatarError.textContent = "Please enter a filename for your new avatar SVG.";
      copyAvatarError.style.display = "block";
    }
    copyAvatarNameInput.focus();
    return;
  }

  const source = avatarSelect?.value || "";
  const overwrite = Boolean(copyAvatarOverwriteCheck?.checked);
  btnConfirmCopyAvatar.disabled = true;
  const prevBtnText = btnConfirmCopyAvatar.textContent;
  btnConfirmCopyAvatar.textContent = "Saving...";
  if (copyAvatarError) {
    copyAvatarError.style.display = "none";
  }

  try {
    const res = await fetch("/api/avatars/copy", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        source,
        name: rawName,
        overwrite,
        switchTo: true,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 409) {
      if (copyAvatarOverwriteRow) {
        copyAvatarOverwriteRow.style.display = "flex";
      }
      if (copyAvatarError) {
        copyAvatarError.textContent =
          data.error || "A file with that name already exists in your avatars folder. Check 'Overwrite' or pick another name.";
        copyAvatarError.style.display = "block";
      }
      return;
    }
    if (!res.ok) {
      throw new Error(data.error || `Failed to copy avatar (${res.status})`);
    }

    closeCopyAvatarModal();
    await loadAvatars();
    reloadAvatarFrame();
    await loadExpressions();
    await loadAccessories();

    if (btnCopyAvatar) {
      const origLabel = btnCopyAvatar.textContent;
      btnCopyAvatar.textContent = `✓ Saved ${data.avatar || ""}`;
      setTimeout(() => {
        btnCopyAvatar.textContent = origLabel || "📋 Copy to Edit";
      }, 2200);
    }
  } catch (err: any) {
    if (copyAvatarError) {
      copyAvatarError.textContent = err?.message || "Could not copy avatar.";
      copyAvatarError.style.display = "block";
    }
  } finally {
    btnConfirmCopyAvatar.disabled = false;
    btnConfirmCopyAvatar.textContent = prevBtnText || "💾 Save & Switch";
  }
}

if (btnCopyAvatar) {
  btnCopyAvatar.addEventListener("click", openCopyAvatarModal);
}
if (btnCloseCopyAvatar) {
  btnCloseCopyAvatar.addEventListener("click", closeCopyAvatarModal);
}
if (btnCancelCopyAvatar) {
  btnCancelCopyAvatar.addEventListener("click", closeCopyAvatarModal);
}
if (btnConfirmCopyAvatar) {
  btnConfirmCopyAvatar.addEventListener("click", submitCopyAvatar);
}
if (copyAvatarModal) {
  copyAvatarModal.addEventListener("click", (e) => {
    if (e.target === copyAvatarModal) {
      closeCopyAvatarModal();
    }
  });
}
if (copyAvatarNameInput) {
  copyAvatarNameInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      submitCopyAvatar();
    } else if (e.key === "Escape") {
      e.preventDefault();
      closeCopyAvatarModal();
    }
  });
}

if (avatarSelect) {
  avatarSelect.addEventListener("change", async (e) => {
    const selected = (e.target as HTMLSelectElement).value;
    if (!selected) return;
    avatarSelect.disabled = true;
    try {
      const res = await fetch("/api/avatars/select", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ avatar: selected }),
      });
      if (!res.ok) throw new Error(`Failed to switch avatar: ${res.statusText}`);
      reloadAvatarFrame();
      await loadExpressions();
    } catch (err: any) {
      console.error("[Studio Tracker] Error switching avatar:", err);
      alert(`Could not switch avatar: ${err.message}`);
    } finally {
      avatarSelect.disabled = false;
    }
  });
}

if (btnRefreshAvatars) {
  btnRefreshAvatars.addEventListener("click", async () => {
    btnRefreshAvatars.disabled = true;
    const prevText = btnRefreshAvatars.textContent;
    btnRefreshAvatars.textContent = "...";
    try {
      await loadAvatars();
    } finally {
      btnRefreshAvatars.disabled = false;
      btnRefreshAvatars.textContent = prevText || "↻";
    }
  });
}

// Modular Accessories Closet Manager
let availableAccessoryFiles: string[] = [];
let availableAccessoryOptions: Array<{ file: string; label: string; builtin?: boolean }> = [];
let configuredAccessories: AccessoryConfig[] = [];
let accessoryFileExpressions: Record<string, string[]> = {};
const accessoryDebounceMap = new Map<string, any>();

const accessoryCountBadge = document.getElementById("accessory-count-badge") as HTMLElement | null;
const sidebarAccBadge = document.getElementById("sidebar-acc-badge") as HTMLElement | null;
const quickAccessoriesBarEl = document.getElementById("quick-accessories-bar") as HTMLElement | null;
const accessoryListEl = document.getElementById("accessory-list") as HTMLElement | null;
const availableAccessoriesChipsEl = document.getElementById("available-accessories-chips") as HTMLElement | null;
const accessorySaveIndicator = document.getElementById("accessory-save-indicator") as HTMLElement | null;
const btnRefreshAccessories = document.getElementById("btn-refresh-accessories") as HTMLButtonElement | null;

function renderQuickAccessoriesBar() {
  const activeCount = configuredAccessories.filter((a) => a.enabled).length;
  const badgeText = `${activeCount}/${configuredAccessories.length}`;
  if (accessoryCountBadge) {
    accessoryCountBadge.textContent = badgeText;
  }
  if (sidebarAccBadge) {
    sidebarAccBadge.textContent = badgeText;
  }
  if (!quickAccessoriesBarEl) return;

  quickAccessoriesBarEl.innerHTML = "";
  if (configuredAccessories.length === 0) {
    const empty = document.createElement("span");
    empty.style.fontSize = "12px";
    empty.style.color = "var(--text-muted)";
    empty.textContent = "No accessories added yet (open Wardrobe & Props to equip)";
    quickAccessoriesBarEl.appendChild(empty);
    return;
  }

  configuredAccessories.forEach((acc) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `expr-btn ${acc.enabled ? "active" : ""}`;
    btn.title = `Click to ${acc.enabled ? "unequip" : "equip"} ${acc.name || acc.file}`;
    const dot = document.createElement("span");
    dot.textContent = acc.enabled ? "🟢" : "⚪";
    dot.style.fontSize = "9px";
    const lbl = document.createElement("span");
    lbl.textContent = acc.name || acc.file;
    btn.appendChild(dot);
    btn.appendChild(lbl);
    btn.addEventListener("click", async () => {
      acc.enabled = !acc.enabled;
      renderQuickAccessoriesBar();
      renderAccessoriesUI();
      try {
        await fetch("/api/accessories/toggle", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: acc.id }),
        });
        flashAccessorySaved();
      } catch (err) {
        console.error("[Studio Tracker] Quick accessory toggle error:", err);
      }
    });
    quickAccessoriesBarEl.appendChild(btn);
  });
}

function flashAccessorySaved() {
  if (accessorySaveIndicator) {
    accessorySaveIndicator.style.opacity = "1";
    setTimeout(() => {
      accessorySaveIndicator.style.opacity = "0";
    }, 1200);
  }
}

async function loadAccessories() {
  try {
    const res = await fetch(`/api/accessories?t=${Date.now()}`);
    if (!res.ok) return;
    const data = await res.json();
    availableAccessoryFiles = data.availableFiles || [];
    availableAccessoryOptions = Array.isArray(data.options)
      ? data.options
      : availableAccessoryFiles.map((f) => ({
          file: f,
          label: formatBuiltinDisplayLabel(f),
          builtin: f.toLowerCase().startsWith("@default~"),
        }));
    configuredAccessories = data.accessories || [];
    accessoryFileExpressions = data.fileExpressions || {};
    renderAccessoriesUI();
  } catch (err) {
    console.error("[Studio Tracker] Error loading accessories:", err);
  }
}

function debounceSaveAccessory(acc: AccessoryConfig) {
  if (accessoryDebounceMap.has(acc.id)) {
    clearTimeout(accessoryDebounceMap.get(acc.id));
  }
  const timer = setTimeout(async () => {
    accessoryDebounceMap.delete(acc.id);
    try {
      const res = await fetch("/api/accessories/update", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(acc),
      });
      if (res.ok) {
        flashAccessorySaved();
      }
    } catch (e) {
      console.error("[Studio Tracker] Error updating accessory:", e);
    }
  }, 50);
  accessoryDebounceMap.set(acc.id, timer);
}

function renderAccessoriesUI() {
  renderQuickAccessoriesBar();

  if (availableAccessoriesChipsEl) {
    const chipItems =
      availableAccessoryOptions.length > 0
        ? availableAccessoryOptions
        : availableAccessoryFiles.map((f) => ({ file: f, label: formatBuiltinDisplayLabel(f) }));
    const currentChipsKey = availableAccessoriesChipsEl.dataset.files || "";
    const newChipsKey = chipItems.map((o) => `${o.file}:${o.label}`).join(",");
    if (currentChipsKey !== newChipsKey) {
      availableAccessoriesChipsEl.dataset.files = newChipsKey;
      availableAccessoriesChipsEl.innerHTML = "";
      if (chipItems.length === 0) {
        availableAccessoriesChipsEl.innerHTML =
          '<span style="font-size: 11px; color: var(--text-muted);">No .svg files in avatar accessories/ folder</span>';
      } else {
        chipItems.forEach((item) => {
          const chip = document.createElement("button");
          chip.className = "acc-chip";
          chip.title = `Add ${item.label} to avatar`;
          const plus = document.createElement("span");
          plus.textContent = "+";
          const txt = document.createElement("span");
          txt.textContent = item.label;
          chip.appendChild(plus);
          chip.appendChild(document.createTextNode(" "));
          chip.appendChild(txt);
          chip.addEventListener("click", () => {
            equipNewAccessory(item.file);
          });
          availableAccessoriesChipsEl.appendChild(chip);
        });
      }
    }
  }

  if (!accessoryListEl) return;

  if (configuredAccessories.length === 0) {
    accessoryListEl.innerHTML = `
      <div style="text-align: center; padding: 18px 12px; background: #14141c; border-radius: 6px; border: 1px dashed var(--border-color);">
        <div style="font-size: 13px; font-weight: 500; color: var(--text-main); margin-bottom: 4px;">No Accessories Added Yet</div>
        <div style="font-size: 11px; color: var(--text-muted); line-height: 1.4;">
          Click any file below in the <strong>Discovered Accessory Files</strong> bar to equip glasses, ears, sweat drops, or custom SVG props!
        </div>
      </div>`;
    return;
  }

  const firstChild = accessoryListEl.firstElementChild;
  if (firstChild && !firstChild.classList.contains("accessory-card")) {
    accessoryListEl.innerHTML = "";
  }

  const currentIds = new Set(configuredAccessories.map((a) => a.id));
  Array.from(accessoryListEl.children).forEach((child: any) => {
    if (child.dataset && child.dataset.accId && !currentIds.has(child.dataset.accId)) {
      child.remove();
    }
  });

  configuredAccessories.forEach((acc) => {
    let card = accessoryListEl!.querySelector<HTMLElement>(
      `.accessory-card[data-acc-id="${CSS.escape(acc.id)}"]`
    );
    const displayFile = formatBuiltinDisplayLabel(acc.file);
    const exprText = acc.expression ? ` • Trigger: ${acc.expression}` : "";
    const metaText = `${displayFile} • ${acc.target || "layer_head"}${exprText}`;

    if (card) {
      const meta = card.querySelector(".accessory-meta");
      if (meta) meta.textContent = metaText;

      const switchInput = card.querySelector<HTMLInputElement>(".switch input");
      if (switchInput && document.activeElement !== switchInput) {
        switchInput.checked = Boolean(acc.enabled);
      }
      return;
    }

    card = document.createElement("div");
    card.className = "accessory-card";
    card.dataset.accId = acc.id;

    const header = document.createElement("div");
    header.className = "accessory-header";

    const info = document.createElement("div");
    info.className = "accessory-info";

    const title = document.createElement("div");
    title.className = "accessory-title";
    title.textContent = acc.name || displayFile;

    const meta = document.createElement("div");
    meta.className = "accessory-meta";
    meta.textContent = metaText;

    info.appendChild(title);
    info.appendChild(meta);

    const controls = document.createElement("div");
    controls.className = "accessory-controls";
    controls.addEventListener("click", (e) => {
      e.stopPropagation();
    });

    const switchLabel = document.createElement("label");
    switchLabel.className = "switch";
    switchLabel.title = acc.enabled ? "Unequip Accessory" : "Equip Accessory";
    switchLabel.addEventListener("click", (e) => {
      e.stopPropagation();
    });
    const switchInput = document.createElement("input");
    switchInput.type = "checkbox";
    switchInput.checked = Boolean(acc.enabled);
    switchInput.addEventListener("click", (e) => {
      e.stopPropagation();
    });
    switchInput.addEventListener("change", async (e) => {
      e.stopPropagation();
      acc.enabled = switchInput.checked;
      try {
        await fetch("/api/accessories/toggle", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: acc.id }),
        });
        flashAccessorySaved();
        renderQuickAccessoriesBar();
      } catch (err) {
        console.error("[Studio Tracker] Toggle error:", err);
      }
    });
    const switchSlider = document.createElement("span");
    switchSlider.className = "switch-slider";
    switchSlider.addEventListener("click", (e) => {
      e.stopPropagation();
    });
    switchLabel.appendChild(switchInput);
    switchLabel.appendChild(switchSlider);

    const btnFit = document.createElement("button");
    btnFit.className = "btn btn-secondary";
    btnFit.style.fontSize = "10px";
    btnFit.style.padding = "2px 7px";
    btnFit.innerHTML = "🪞 Fit";
    btnFit.title = "Open in Dressing Room for large preview & precision positioning";
    btnFit.addEventListener("click", (e) => {
      e.stopPropagation();
      openDressingRoom(acc.id);
    });

    const btnRemove = document.createElement("button");
    btnRemove.className = "btn btn-secondary";
    btnRemove.style.fontSize = "10px";
    btnRemove.style.padding = "2px 6px";
    btnRemove.textContent = "✕";
    btnRemove.title = "Delete accessory";
    btnRemove.addEventListener("click", async (e) => {
      e.stopPropagation();
      if (confirm(`Remove "${acc.name || acc.file}"?`)) {
        try {
          await fetch("/api/accessories/remove", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ id: acc.id }),
          });
          await loadAccessories();
        } catch (err) {
          console.error("[Studio Tracker] Remove error:", err);
        }
      }
    });

    controls.appendChild(switchLabel);
    controls.appendChild(btnFit);
    controls.appendChild(btnRemove);

    info.style.cursor = "pointer";
    info.title = "Click to fit in Dressing Room";
    info.addEventListener("click", (e) => {
      e.stopPropagation();
      openDressingRoom(acc.id);
    });

    header.appendChild(info);
    header.appendChild(controls);

    card.appendChild(header);
    accessoryListEl!.appendChild(card);
  });

  renderModalDiscoveredAccessoriesChips();
}

const modalDiscoveredAccessoriesChipsEl = document.getElementById(
  "modal-discovered-accessories-chips"
) as HTMLElement | null;
const modalBtnRefreshAccessories = document.getElementById(
  "modal-btn-refresh-accessories"
) as HTMLButtonElement | null;

function renderModalDiscoveredAccessoriesChips() {
  if (!modalDiscoveredAccessoriesChipsEl) return;
  modalDiscoveredAccessoriesChipsEl.innerHTML = "";

  const chipItems =
    availableAccessoryOptions.length > 0
      ? availableAccessoryOptions
      : availableAccessoryFiles.map((f) => ({ file: f, label: formatBuiltinDisplayLabel(f) }));

  if (chipItems.length === 0) {
    modalDiscoveredAccessoriesChipsEl.innerHTML =
      '<span style="font-size: 11px; color: var(--text-muted);">No .svg files found in accessories directory.</span>';
    return;
  }

  const activeAcc = getActiveModalAcc();

  chipItems.forEach((item) => {
    const file = item.file;
    const label = item.label || formatBuiltinDisplayLabel(file);
    const isEquipped = configuredAccessories.some((a) => a.file === file);
    const isSelected = activeAcc && activeAcc.file === file;
    const chip = document.createElement("button");
    chip.className = `acc-chip ${isSelected ? "active-modal-chip" : ""}`;
    chip.style.fontSize = "11px";
    chip.style.padding = "3px 8px";
    chip.style.display = "inline-flex";
    chip.style.alignItems = "center";
    chip.style.gap = "5px";

    const mark = document.createElement("span");
    mark.style.fontWeight = "bold";
    const lblSpan = document.createElement("span");
    lblSpan.textContent = label;

    if (isEquipped) {
      chip.title = `${label} is equipped. Click to select & adjust in Dressing Room.`;
      mark.style.color = "var(--success)";
      mark.textContent = "✓";
      chip.addEventListener("click", () => {
        const acc = configuredAccessories.find((a) => a.file === file);
        if (acc) {
          activeModalAccId = acc.id;
          if (modalAccessorySelect) modalAccessorySelect.value = acc.id;
          syncModalControlsFromAcc(acc);
          renderModalExpressionPreview(acc);
          renderModalDiscoveredAccessoriesChips();
        }
      });
    } else {
      chip.title = `Click to equip ${label} to avatar`;
      mark.style.color = "var(--accent)";
      mark.textContent = "+";
      chip.addEventListener("click", async () => {
        await equipNewAccessory(file);
      });
    }

    chip.appendChild(mark);
    chip.appendChild(lblSpan);
    modalDiscoveredAccessoriesChipsEl.appendChild(chip);
  });
}

if (modalBtnRefreshAccessories) {
  modalBtnRefreshAccessories.addEventListener("click", async () => {
    modalBtnRefreshAccessories.disabled = true;
    modalBtnRefreshAccessories.textContent = "↻ ...";
    try {
      await loadAccessories();
    } finally {
      modalBtnRefreshAccessories.disabled = false;
      modalBtnRefreshAccessories.textContent = "↻ Refresh";
    }
  });
}

async function equipNewAccessory(filename: string) {
  const isBuiltin = filename.toLowerCase().startsWith("@default~");
  const rawName = isBuiltin ? filename.slice("@default~".length) : filename;
  const baseName = rawName.replace(/\.svg$/i, "");
  const cleanId = baseName.toLowerCase().replace(/[^a-z0-9_]/g, "_");
  const uniqueId = `${cleanId}_${Date.now().toString(36).slice(-4)}`;

  const prettyBase = baseName.replace(/[_-]/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
  const displayName = isBuiltin ? `${prettyBase} (default)` : prettyBase;

  const defaultExprs = accessoryFileExpressions[filename] || [];
  const initialExpr = defaultExprs.length > 0 ? defaultExprs[0] : "";

  const newAcc: AccessoryConfig = {
    id: uniqueId,
    file: filename,
    name: displayName,
    target: "layer_head",
    x: 0,
    y: 0,
    scaleX: 1.0,
    scaleY: 1.0,
    rotation: 0,
    order: "front",
    enabled: true,
    expression: initialExpr,
  };

  try {
    const res = await fetch("/api/accessories/update", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(newAcc),
    });
    if (res.ok) {
      await loadAccessories();
      flashAccessorySaved();
      openDressingRoom(uniqueId);
    }
  } catch (err) {
    console.error("[Studio Tracker] Equip accessory error:", err);
  }
}

if (btnRefreshAccessories) {
  btnRefreshAccessories.addEventListener("click", async () => {
    btnRefreshAccessories.disabled = true;
    btnRefreshAccessories.textContent = "↻ ...";
    try {
      await loadAccessories();
    } finally {
      btnRefreshAccessories.disabled = false;
      btnRefreshAccessories.textContent = "↻ Refresh";
    }
  });
}

// Dressing Room Modal Interactive Controller
let activeModalAccId: string | null = null;
let currentNudgeStep = 1;

const dressingRoomModal = document.getElementById("dressing-room-modal") as HTMLElement | null;
const btnOpenDressingRoom = document.getElementById("btn-open-dressing-room") as HTMLButtonElement | null;
const btnCloseDressingRoom = document.getElementById("btn-close-dressing-room") as HTMLButtonElement | null;
const modalBtnDone = document.getElementById("modal-btn-done") as HTMLButtonElement | null;
const modalBtnReset = document.getElementById("modal-btn-reset") as HTMLButtonElement | null;
const modalSaveIndicator = document.getElementById("modal-save-indicator") as HTMLElement | null;

const modalAccessorySelect = document.getElementById("modal-accessory-select") as HTMLSelectElement | null;
const modalAccessoryToggle = document.getElementById("modal-accessory-toggle") as HTMLInputElement | null;
const modalTargetSelect = document.getElementById("modal-target-select") as HTMLSelectElement | null;
const modalOrderSelect = document.getElementById("modal-order-select") as HTMLSelectElement | null;
const modalExpressionSelect = document.getElementById("modal-expression-select") as HTMLSelectElement | null;

const modalSliderX = document.getElementById("modal-slider-x") as HTMLInputElement | null;
const modalNumX = document.getElementById("modal-num-x") as HTMLInputElement | null;
const modalSliderY = document.getElementById("modal-slider-y") as HTMLInputElement | null;
const modalNumY = document.getElementById("modal-num-y") as HTMLInputElement | null;
const modalSliderSX = document.getElementById("modal-slider-sx") as HTMLInputElement | null;
const modalNumSX = document.getElementById("modal-num-sx") as HTMLInputElement | null;
const modalSliderSY = document.getElementById("modal-slider-sy") as HTMLInputElement | null;
const modalNumSY = document.getElementById("modal-num-sy") as HTMLInputElement | null;
const modalSliderRot = document.getElementById("modal-slider-rot") as HTMLInputElement | null;
const modalNumRot = document.getElementById("modal-num-rot") as HTMLInputElement | null;
const modalLinkScale = document.getElementById("modal-link-scale") as HTMLInputElement | null;

const fittingFrame = document.getElementById("fitting-frame") as HTMLIFrameElement | null;
const fittingCrosshair = document.getElementById("fitting-crosshair") as HTMLElement | null;
const checkShowCrosshair = document.getElementById("check-show-crosshair") as HTMLInputElement | null;
const fittingZoomBadge = document.getElementById("fitting-zoom-badge") as HTMLElement | null;
const btnZoomReset = document.getElementById("btn-zoom-reset") as HTMLButtonElement | null;
const btnZoomHead = document.getElementById("btn-zoom-head") as HTMLButtonElement | null;
const btnZoomTight = document.getElementById("btn-zoom-tight") as HTMLButtonElement | null;
const btnReloadFitting = document.getElementById("btn-reload-fitting") as HTMLButtonElement | null;
const btnFittingFreeze = document.getElementById("btn-fitting-freeze") as HTMLButtonElement | null;
let fittingMirrorFrozen = true;

const nudgeUp = document.getElementById("nudge-up") as HTMLElement | null;
const nudgeDown = document.getElementById("nudge-down") as HTMLElement | null;
const nudgeLeft = document.getElementById("nudge-left") as HTMLElement | null;
const nudgeRight = document.getElementById("nudge-right") as HTMLElement | null;
const nudgeCenter = document.getElementById("nudge-center") as HTMLElement | null;
const nudgeStepBtns = document.querySelectorAll<HTMLButtonElement>(".nudge-step-btn");

const btnRotLeft = document.getElementById("btn-rot-left") as HTMLButtonElement | null;
const btnRotZero = document.getElementById("btn-rot-zero") as HTMLButtonElement | null;
const btnRotRight = document.getElementById("btn-rot-right") as HTMLButtonElement | null;

function populateExpressionSelect(selectEl: HTMLSelectElement, selectedVal = "") {
  const currentVal = selectedVal || "";
  selectEl.innerHTML = "";

  const alwaysOpt = document.createElement("option");
  alwaysOpt.value = "";
  alwaysOpt.textContent = "Always Visible";
  selectEl.appendChild(alwaysOpt);

  const seen = new Set([""]);
  if (Array.isArray(availableExpressions)) {
    availableExpressions.forEach((expr) => {
      if (!seen.has(expr)) {
        seen.add(expr);
        const opt = document.createElement("option");
        opt.value = expr;
        opt.textContent = `${expr.charAt(0).toUpperCase() + expr.slice(1)} (Expression Trigger)`;
        selectEl.appendChild(opt);
      }
    });
  }

  if (currentVal && !seen.has(currentVal)) {
    const customOpt = document.createElement("option");
    customOpt.value = currentVal;
    customOpt.textContent = `${customOpt.value} (Custom Expression)`;
    selectEl.appendChild(customOpt);
  }

  const addCustomOpt = document.createElement("option");
  addCustomOpt.value = "__custom__";
  addCustomOpt.textContent = "+ Custom Expression...";
  selectEl.appendChild(addCustomOpt);

  selectEl.value = currentVal;
}

function updateAllExpressionDropdowns() {
  if (modalExpressionSelect) {
    const acc = getActiveModalAcc();
    populateExpressionSelect(modalExpressionSelect, acc ? acc.expression : "");
  }
}

const modalExprAlert = document.getElementById("modal-expr-alert") as HTMLElement | null;
const modalExprAlertText = document.getElementById("modal-expr-alert-text") as HTMLElement | null;
const modalBtnEnableExpr = document.getElementById("modal-btn-enable-expr") as HTMLButtonElement | null;
const modalAccessoryExprCard = document.getElementById("modal-accessory-expr-card") as HTMLElement | null;
const modalAccessoryExpressionChips = document.getElementById(
  "modal-accessory-expression-chips"
) as HTMLElement | null;
const modalAccessoryExprStatus = document.getElementById("modal-accessory-expr-status") as HTMLElement | null;
const modalAvatarExpressionChips = document.getElementById("modal-avatar-expression-chips") as HTMLElement | null;

function renderModalExpressionPreview(acc: AccessoryConfig | null) {
  if (modalAvatarExpressionChips) {
    modalAvatarExpressionChips.innerHTML = "";
    const avatarList =
      Array.isArray(avatarExpressions) && avatarExpressions.length > 0
        ? avatarExpressions
        : availableExpressions.filter((name) => {
            for (const file in accessoryFileExpressions) {
              if (accessoryFileExpressions[file]?.includes(name)) return false;
            }
            return true;
          });

    if (avatarList.length > 0) {
      avatarList.forEach((name) => {
        const isActive = Boolean(activeExpressions[name]);
        const pill = document.createElement("button");
        pill.className = `btn ${isActive ? "btn-primary" : "btn-secondary"}`;
        pill.style.fontSize = "10px";
        pill.style.padding = "2px 7px";
        pill.style.opacity = isActive ? "1" : "0.75";
        pill.textContent = `${name}: ${isActive ? "ON" : "OFF"}`;
        pill.title = `Toggle ${name} on avatar`;
        pill.addEventListener("click", () => {
          toggleExpression(name);
        });
        modalAvatarExpressionChips.appendChild(pill);
      });
    } else {
      const noneSpan = document.createElement("span");
      noneSpan.style.fontSize = "10px";
      noneSpan.style.color = "var(--text-muted)";
      noneSpan.textContent = "None defined in avatar SVG";
      modalAvatarExpressionChips.appendChild(noneSpan);
    }
  }

  const triggerExpr = (acc && acc.expression && acc.expression.trim().toLowerCase()) || "";
  if (modalExprAlert && modalExprAlertText && modalBtnEnableExpr) {
    if (triggerExpr && !activeExpressions[triggerExpr]) {
      modalExprAlert.style.display = "flex";
      modalExprAlertText.textContent = `Visibility Trigger "${triggerExpr}" is OFF (accessory is hidden in mirror).`;
      modalBtnEnableExpr.textContent = `Turn ON "${triggerExpr}"`;
      modalBtnEnableExpr.onclick = async () => {
        await toggleExpression(triggerExpr);
      };
    } else {
      modalExprAlert.style.display = "none";
    }
  }

  if (modalAccessoryExprCard && modalAccessoryExpressionChips) {
    const accFile = acc ? acc.file : "";
    const specificExprs = (accFile && accessoryFileExpressions[accFile]) || [];

    if (specificExprs.length === 0) {
      modalAccessoryExprCard.style.display = "none";
      modalAccessoryExpressionChips.innerHTML = "";
    } else {
      modalAccessoryExprCard.style.display = "block";
      if (modalAccessoryExprStatus) {
        modalAccessoryExprStatus.textContent = `Defined in ${accFile}`;
      }
      modalAccessoryExpressionChips.innerHTML = "";
      specificExprs.forEach((name) => {
        const isActive = Boolean(activeExpressions[name]);
        const btn = document.createElement("button");
        btn.className = `btn ${isActive ? "btn-primary" : "btn-secondary"}`;
        btn.style.fontSize = "11px";
        btn.style.padding = "4px 10px";
        btn.style.display = "inline-flex";
        btn.style.alignItems = "center";
        btn.style.gap = "6px";
        btn.title = `Click to ${isActive ? "turn OFF" : "turn ON"} "${name}" in mirror`;

        const dot = document.createElement("span");
        dot.style.fontSize = "9px";
        dot.textContent = isActive ? "🟢" : "⚪";

        const label = document.createElement("span");
        label.textContent = `${name.charAt(0).toUpperCase() + name.slice(1)}: ${isActive ? "ON" : "OFF"}`;

        btn.appendChild(dot);
        btn.appendChild(label);

        btn.addEventListener("click", () => {
          toggleExpression(name);
        });

        modalAccessoryExpressionChips.appendChild(btn);
      });
    }
  }
}

function flashModalSaved() {
  if (modalSaveIndicator) {
    modalSaveIndicator.style.opacity = "1";
    setTimeout(() => {
      modalSaveIndicator.style.opacity = "0";
    }, 1200);
  }
}

function getActiveModalAcc(): AccessoryConfig | null {
  if (!activeModalAccId) return null;
  return configuredAccessories.find((a) => a.id === activeModalAccId) || null;
}

function syncModalControlsFromAcc(acc: AccessoryConfig | null) {
  if (!acc) {
    if (modalAccessorySelect) modalAccessorySelect.value = "";
    return;
  }

  if (modalAccessorySelect) modalAccessorySelect.value = acc.id;
  if (modalAccessoryToggle) modalAccessoryToggle.checked = Boolean(acc.enabled);

  if (modalTargetSelect) {
    if (!["layer_head", "head", "root_svg"].includes(acc.target)) {
      const customOpt = document.createElement("option");
      customOpt.value = acc.target;
      customOpt.textContent = customOpt.value;
      modalTargetSelect.appendChild(customOpt);
    }
    modalTargetSelect.value = acc.target || "layer_head";
  }

  if (modalOrderSelect) {
    modalOrderSelect.value = acc.order || "front";
  }

  if (modalExpressionSelect) {
    populateExpressionSelect(modalExpressionSelect, acc.expression || "");
  }

  const xVal = acc.x || 0;
  if (modalSliderX) modalSliderX.value = String(xVal);
  if (modalNumX) modalNumX.value = String(xVal);

  const yVal = acc.y || 0;
  if (modalSliderY) modalSliderY.value = String(yVal);
  if (modalNumY) modalNumY.value = String(yVal);

  const sxVal = acc.scaleX !== undefined ? acc.scaleX : 1.0;
  if (modalSliderSX) modalSliderSX.value = String(sxVal);
  if (modalNumSX) modalNumSX.value = String(parseFloat(String(sxVal)).toFixed(2));

  const syVal = acc.scaleY !== undefined ? acc.scaleY : 1.0;
  if (modalSliderSY) modalSliderSY.value = String(syVal);
  if (modalNumSY) modalNumSY.value = String(parseFloat(String(syVal)).toFixed(2));

  const rotVal = acc.rotation || 0;
  if (modalSliderRot) modalSliderRot.value = String(rotVal);
  if (modalNumRot) modalNumRot.value = String(rotVal);

  renderModalExpressionPreview(acc);
}

function updateFittingMirrorSrc() {
  if (!fittingFrame) return;
  fittingFrame.src = formatFittingMirrorUrl(fittingMirrorFrozen);
  if (btnFittingFreeze) {
    btnFittingFreeze.textContent = fittingMirrorFrozen ? "🧘 Rest Pose" : "🎥 Live Motion";
    btnFittingFreeze.title = fittingMirrorFrozen
      ? "Mirror is in Rest Pose (Click for Live Motion)"
      : "Mirror is following Live Motion (Click for Rest Pose)";
    btnFittingFreeze.classList.toggle("btn-primary", !fittingMirrorFrozen);
    btnFittingFreeze.classList.toggle("btn-secondary", fittingMirrorFrozen);
  }
}

function openDressingRoom(accId: string | null = null) {
  if (!dressingRoomModal) return;

  if (modalAccessorySelect) {
    modalAccessorySelect.innerHTML = "";
    if (configuredAccessories.length === 0) {
      modalAccessorySelect.innerHTML =
        '<option value="">No accessories equipped (click a file below to equip)</option>';
    } else {
      configuredAccessories.forEach((acc) => {
        const opt = document.createElement("option");
        opt.value = acc.id;
        opt.textContent = `${acc.name || acc.file} (${acc.enabled ? "Equipped" : "Off"})`;
        modalAccessorySelect.appendChild(opt);
      });
    }
  }

  if (accId && configuredAccessories.some((a) => a.id === accId)) {
    activeModalAccId = accId;
  } else if (configuredAccessories.length > 0) {
    activeModalAccId = configuredAccessories[0].id;
  } else {
    activeModalAccId = null;
  }

  syncModalControlsFromAcc(getActiveModalAcc());

  dressingRoomModal.style.display = "flex";
  renderModalDiscoveredAccessoriesChips();
  renderModalExpressionPreview(getActiveModalAcc());

  updateFittingMirrorSrc();
}

function closeDressingRoom() {
  if (!dressingRoomModal) return;
  dressingRoomModal.style.display = "none";
  if (fittingFrame) {
    fittingFrame.src = "about:blank";
  }
  renderAccessoriesUI();
  reloadAvatarFrame();
}

if (btnOpenDressingRoom) btnOpenDressingRoom.addEventListener("click", () => openDressingRoom());
if (btnCloseDressingRoom) btnCloseDressingRoom.addEventListener("click", closeDressingRoom);
if (modalBtnDone) modalBtnDone.addEventListener("click", closeDressingRoom);

if (dressingRoomModal) {
  dressingRoomModal.addEventListener("click", (e) => {
    if (e.target === dressingRoomModal) {
      closeDressingRoom();
    }
  });
}

window.addEventListener("keydown", (e) => {
  if (!dressingRoomModal || dressingRoomModal.style.display === "none") return;
  if (e.key === "Escape") {
    closeDressingRoom();
    return;
  }

  const target = e.target as HTMLElement;
  if (target.tagName === "INPUT" && ((target as HTMLInputElement).type === "number" || (target as HTMLInputElement).type === "text")) {
    return;
  }

  const acc = getActiveModalAcc();
  if (!acc) return;

  const step = e.shiftKey ? currentNudgeStep * 10 : currentNudgeStep;
  if (e.key === "ArrowUp") {
    e.preventDefault();
    const np = nudgePosition(acc.x || 0, acc.y || 0, 0, -1, step);
    acc.y = np.y;
    syncModalControlsFromAcc(acc);
    debounceSaveAccessory(acc);
    flashModalSaved();
  } else if (e.key === "ArrowDown") {
    e.preventDefault();
    const np = nudgePosition(acc.x || 0, acc.y || 0, 0, 1, step);
    acc.y = np.y;
    syncModalControlsFromAcc(acc);
    debounceSaveAccessory(acc);
    flashModalSaved();
  } else if (e.key === "ArrowLeft") {
    e.preventDefault();
    const np = nudgePosition(acc.x || 0, acc.y || 0, -1, 0, step);
    acc.x = np.x;
    syncModalControlsFromAcc(acc);
    debounceSaveAccessory(acc);
    flashModalSaved();
  } else if (e.key === "ArrowRight") {
    e.preventDefault();
    const np = nudgePosition(acc.x || 0, acc.y || 0, 1, 0, step);
    acc.x = np.x;
    syncModalControlsFromAcc(acc);
    debounceSaveAccessory(acc);
    flashModalSaved();
  }
});

if (modalAccessorySelect) {
  modalAccessorySelect.addEventListener("change", (e) => {
    activeModalAccId = (e.target as HTMLSelectElement).value;
    syncModalControlsFromAcc(getActiveModalAcc());
    renderModalExpressionPreview(getActiveModalAcc());
    renderModalDiscoveredAccessoriesChips();
  });
}

if (modalAccessoryToggle) {
  modalAccessoryToggle.addEventListener("change", async () => {
    const acc = getActiveModalAcc();
    if (!acc || !modalAccessoryToggle) return;
    acc.enabled = modalAccessoryToggle.checked;
    try {
      await fetch("/api/accessories/toggle", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: acc.id }),
      });
      flashModalSaved();
      flashAccessorySaved();
      if (modalAccessorySelect) {
        const opt = modalAccessorySelect.querySelector<HTMLOptionElement>(`option[value="${acc.id}"]`);
        if (opt) opt.textContent = `${acc.name || acc.file} (${acc.enabled ? "Equipped" : "Off"})`;
      }
    } catch (err) {
      console.error("[Studio Tracker] Modal toggle error:", err);
    }
  });
}

if (modalTargetSelect) {
  modalTargetSelect.addEventListener("change", (e) => {
    const acc = getActiveModalAcc();
    if (!acc) return;
    acc.target = (e.target as HTMLSelectElement).value;
    debounceSaveAccessory(acc);
    flashModalSaved();
  });
}

if (modalOrderSelect) {
  modalOrderSelect.addEventListener("change", (e) => {
    const acc = getActiveModalAcc();
    if (!acc) return;
    acc.order = (e.target as HTMLSelectElement).value as "front" | "back";
    debounceSaveAccessory(acc);
    flashModalSaved();
  });
}

if (modalExpressionSelect) {
  modalExpressionSelect.addEventListener("change", (e) => {
    const acc = getActiveModalAcc();
    if (!acc) return;
    const val = (e.target as HTMLSelectElement).value;
    if (val === "__custom__") {
      const customName = prompt("Enter custom expression trigger name (e.g. sweat, crying, angry):");
      if (customName && customName.trim()) {
        const clean = customName.trim().toLowerCase();
        acc.expression = clean;
        populateExpressionSelect(modalExpressionSelect, clean);
        renderModalExpressionPreview(acc);
        debounceSaveAccessory(acc);
        flashModalSaved();
      } else {
        modalExpressionSelect.value = acc.expression || "";
      }
      return;
    }
    acc.expression = val;
    renderModalExpressionPreview(acc);
    debounceSaveAccessory(acc);
    flashModalSaved();
  });
}

function bindModalSlider(
  sliderEl: HTMLInputElement | null,
  numEl: HTMLInputElement | null,
  onVal: (v: number) => void
) {
  if (sliderEl && numEl) {
    sliderEl.addEventListener("input", (e) => {
      const val = parseFloat((e.target as HTMLInputElement).value);
      numEl.value = val.toFixed(parseFloat(sliderEl.step) < 1 ? 2 : 0);
      onVal(val);
    });
    numEl.addEventListener("input", (e) => {
      const val = parseFloat((e.target as HTMLInputElement).value);
      if (!isNaN(val)) {
        sliderEl.value = String(val);
        onVal(val);
      }
    });
  }
}

bindModalSlider(modalSliderX, modalNumX, (val) => {
  const acc = getActiveModalAcc();
  if (!acc) return;
  acc.x = val;
  debounceSaveAccessory(acc);
  flashModalSaved();
});

bindModalSlider(modalSliderY, modalNumY, (val) => {
  const acc = getActiveModalAcc();
  if (!acc) return;
  acc.y = val;
  debounceSaveAccessory(acc);
  flashModalSaved();
});

bindModalSlider(modalSliderSX, modalNumSX, (val) => {
  const acc = getActiveModalAcc();
  if (!acc) return;
  const isLinked = Boolean(modalLinkScale && modalLinkScale.checked);
  const scales = computeLinkedScale(val, isLinked, "x", acc.scaleX, acc.scaleY);
  acc.scaleX = scales.scaleX;
  acc.scaleY = scales.scaleY;
  if (isLinked) {
    if (modalSliderSY) modalSliderSY.value = String(val);
    if (modalNumSY) modalNumSY.value = val.toFixed(2);
  }
  debounceSaveAccessory(acc);
  flashModalSaved();
});

bindModalSlider(modalSliderSY, modalNumSY, (val) => {
  const acc = getActiveModalAcc();
  if (!acc) return;
  const isLinked = Boolean(modalLinkScale && modalLinkScale.checked);
  const scales = computeLinkedScale(val, isLinked, "y", acc.scaleX, acc.scaleY);
  acc.scaleX = scales.scaleX;
  acc.scaleY = scales.scaleY;
  if (isLinked) {
    if (modalSliderSX) modalSliderSX.value = String(val);
    if (modalNumSX) modalNumSX.value = val.toFixed(2);
  }
  debounceSaveAccessory(acc);
  flashModalSaved();
});

bindModalSlider(modalSliderRot, modalNumRot, (val) => {
  const acc = getActiveModalAcc();
  if (!acc) return;
  acc.rotation = val;
  debounceSaveAccessory(acc);
  flashModalSaved();
});

if (btnRotLeft) {
  btnRotLeft.addEventListener("click", () => {
    const acc = getActiveModalAcc();
    if (!acc) return;
    acc.rotation = nudgeRotation(acc.rotation || 0, -15);
    if (modalSliderRot) modalSliderRot.value = String(acc.rotation);
    if (modalNumRot) modalNumRot.value = String(acc.rotation);
    debounceSaveAccessory(acc);
    flashModalSaved();
  });
}

if (btnRotZero) {
  btnRotZero.addEventListener("click", () => {
    const acc = getActiveModalAcc();
    if (!acc) return;
    acc.rotation = 0;
    if (modalSliderRot) modalSliderRot.value = "0";
    if (modalNumRot) modalNumRot.value = "0";
    debounceSaveAccessory(acc);
    flashModalSaved();
  });
}

if (btnRotRight) {
  btnRotRight.addEventListener("click", () => {
    const acc = getActiveModalAcc();
    if (!acc) return;
    acc.rotation = nudgeRotation(acc.rotation || 0, 15);
    if (modalSliderRot) modalSliderRot.value = String(acc.rotation);
    if (modalNumRot) modalNumRot.value = String(acc.rotation);
    debounceSaveAccessory(acc);
    flashModalSaved();
  });
}

if (modalBtnReset) {
  modalBtnReset.addEventListener("click", () => {
    const acc = getActiveModalAcc();
    if (!acc) return;
    acc.x = 0;
    acc.y = 0;
    acc.scaleX = 1.0;
    acc.scaleY = 1.0;
    acc.rotation = 0;
    syncModalControlsFromAcc(acc);
    debounceSaveAccessory(acc);
    flashModalSaved();
  });
}

nudgeStepBtns.forEach((btn) => {
  btn.addEventListener("click", () => {
    nudgeStepBtns.forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    currentNudgeStep = parseInt(btn.dataset.step || "1", 10) || 1;
  });
});

function applyNudge(dx: number, dy: number) {
  const acc = getActiveModalAcc();
  if (!acc) return;
  const np = nudgePosition(acc.x || 0, acc.y || 0, dx, dy, currentNudgeStep);
  acc.x = np.x;
  acc.y = np.y;
  if (modalSliderX) modalSliderX.value = String(acc.x);
  if (modalNumX) modalNumX.value = String(acc.x);
  if (modalSliderY) modalSliderY.value = String(acc.y);
  if (modalNumY) modalNumY.value = String(acc.y);
  debounceSaveAccessory(acc);
  flashModalSaved();
}

if (nudgeUp) nudgeUp.addEventListener("click", () => applyNudge(0, -1));
if (nudgeDown) nudgeDown.addEventListener("click", () => applyNudge(0, 1));
if (nudgeLeft) nudgeLeft.addEventListener("click", () => applyNudge(-1, 0));
if (nudgeRight) nudgeRight.addEventListener("click", () => applyNudge(1, 0));
if (nudgeCenter) {
  nudgeCenter.addEventListener("click", () => {
    const acc = getActiveModalAcc();
    if (!acc) return;
    acc.x = 0;
    acc.y = 0;
    if (modalSliderX) modalSliderX.value = "0";
    if (modalNumX) modalNumX.value = "0";
    if (modalSliderY) modalSliderY.value = "0";
    if (modalNumY) modalNumY.value = "0";
    debounceSaveAccessory(acc);
    flashModalSaved();
  });
}

if (btnZoomReset) {
  btnZoomReset.addEventListener("click", () => {
    if (fittingFrame) fittingFrame.style.transform = "scale(1)";
    if (fittingZoomBadge) fittingZoomBadge.textContent = "1.0x Zoom";
  });
}
if (btnZoomHead) {
  btnZoomHead.addEventListener("click", () => {
    if (fittingFrame) fittingFrame.style.transform = "scale(1.5) translateY(12%)";
    if (fittingZoomBadge) fittingZoomBadge.textContent = "1.5x Head";
  });
}
if (btnZoomTight) {
  btnZoomTight.addEventListener("click", () => {
    if (fittingFrame) fittingFrame.style.transform = "scale(2.0) translateY(18%)";
    if (fittingZoomBadge) fittingZoomBadge.textContent = "2.0x Face";
  });
}
if (btnFittingFreeze) {
  btnFittingFreeze.addEventListener("click", () => {
    fittingMirrorFrozen = !fittingMirrorFrozen;
    updateFittingMirrorSrc();
  });
}
if (btnReloadFitting) {
  btnReloadFitting.addEventListener("click", () => {
    updateFittingMirrorSrc();
  });
}
if (checkShowCrosshair) {
  checkShowCrosshair.addEventListener("change", (e) => {
    if (fittingCrosshair) {
      fittingCrosshair.style.display = (e.target as HTMLInputElement).checked ? "block" : "none";
    }
  });
}

// Concept B: Left Mode Sidebar & Top-Bar Streamer Mode Controllers
const studioWorkspace = document.getElementById("studio-workspace") as HTMLElement | null;
const modeNavBtns = document.querySelectorAll<HTMLButtonElement>(".mode-nav-btn");
const btnJumpWardrobe = document.getElementById("btn-jump-wardrobe") as HTMLButtonElement | null;
const btnStreamerMode = document.getElementById("btn-streamer-mode") as HTMLButtonElement | null;

function setStudioMode(mode: StudioMode, persist = true) {
  const validMode = normalizeStudioMode(mode);
  if (studioWorkspace) {
    studioWorkspace.dataset.activeMode = validMode;
  }
  modeNavBtns.forEach((btn) => {
    const isMatch = btn.dataset.mode === validMode;
    btn.classList.toggle("active", isMatch);
    btn.setAttribute("aria-current", isMatch ? "page" : "false");
  });
  if (persist) {
    try {
      localStorage.setItem("svgtuber_studio_mode", validMode);
    } catch {}
  }
}

function initStudioModeSidebar() {
  let savedMode: string | null = null;
  try {
    savedMode = localStorage.getItem("svgtuber_studio_mode");
  } catch {}
  setStudioMode(normalizeStudioMode(savedMode), false);

  modeNavBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      const targetMode = normalizeStudioMode(btn.dataset.mode);
      setStudioMode(targetMode, true);
    });
  });

  if (btnJumpWardrobe) {
    btnJumpWardrobe.addEventListener("click", () => {
      setStudioMode("wardrobe", true);
    });
  }

  // Tuning Sub-Tabs (Mouth & Audio | Eyes & Head | Idle Life & Physics)
  const cardTuningSliders = document.getElementById("card-tuning-sliders") as HTMLElement | null;
  const tuningTabBtns = document.querySelectorAll<HTMLButtonElement>(".tuning-tab-btn");

  const setTuningTab = (tab: TuningTab, persist = true) => {
    const validTab = normalizeTuningTab(tab);
    if (cardTuningSliders) {
      cardTuningSliders.dataset.activeTuningTab = validTab;
    }
    tuningTabBtns.forEach((btn) => {
      const isMatch = btn.dataset.tuningTab === validTab;
      btn.classList.toggle("active", isMatch);
      btn.setAttribute("aria-selected", String(isMatch));
    });
    if (persist) {
      try {
        localStorage.setItem("svgtuber_tuning_tab", validTab);
      } catch {}
    }
  };

  let savedTuningTab: string | null = null;
  try {
    savedTuningTab = localStorage.getItem("svgtuber_tuning_tab");
  } catch {}
  setTuningTab(normalizeTuningTab(savedTuningTab), false);

  tuningTabBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      setTuningTab(normalizeTuningTab(btn.dataset.tuningTab), true);
    });
  });

  // Face Auto-Zoom Toggle
  try {
    const savedAutoCrop = localStorage.getItem("svgtuber_face_autocrop");
    if (savedAutoCrop !== null) {
      faceAutoCropEnabled = savedAutoCrop !== "false" && savedAutoCrop !== "0";
    }
  } catch {}
  updateFaceAutocropButtonUI();

  if (btnFaceAutocrop) {
    btnFaceAutocrop.addEventListener("click", () => {
      faceAutoCropEnabled = !faceAutoCropEnabled;
      updateFaceAutocropButtonUI();
      if (!faceAutoCropEnabled) {
        applyFaceCropTransform(null);
      }
      try {
        localStorage.setItem("svgtuber_face_autocrop", String(faceAutoCropEnabled));
      } catch {}
    });
  }
}

function applyStreamerMode(enabled: boolean, persist = true, saveServer = true) {
  streamerModeEnabled = enabled;
  document.body.classList.toggle("streamer-mode", enabled);

  const btnState = formatStreamerModeButtonState(enabled);
  if (btnStreamerMode) {
    btnStreamerMode.textContent = btnState.text;
    btnStreamerMode.title = btnState.title;
    btnStreamerMode.setAttribute("aria-pressed", String(enabled));
    btnStreamerMode.classList.toggle("is-active", btnState.activeClass);
  }

  if (configPathDisplay && rawConfigPath) {
    configPathDisplay.textContent = maskSensitivePath(rawConfigPath, enabled);
  }
  if (copyAvatarDirLabel) {
    copyAvatarDirLabel.textContent = maskSensitivePath(latestAvatarDir || "~/Documents/SVGTuber", enabled);
  }

  if (persist) {
    try {
      localStorage.setItem("svgtuber_streamer_mode", String(enabled));
    } catch {}
    if (saveServer && activeSettings) {
      debouncedSaveSettings(collectSettingsFromUI());
    }
  }
}

function initStreamerMode() {
  let saved: string | null = null;
  try {
    saved = localStorage.getItem("svgtuber_streamer_mode");
  } catch {}
  applyStreamerMode(parseStreamerMode(saved), false, false);

  if (btnStreamerMode) {
    btnStreamerMode.addEventListener("click", () => {
      applyStreamerMode(!streamerModeEnabled, true, true);
    });
  }
}

// ============================================================================
// Guided Audio-Visual Pop-Out Calibration Wizard (Glasses & Headphone Setup)
// ============================================================================
const btnGuidedCalibrate = document.getElementById("btn-guided-calibrate") as HTMLButtonElement | null;
const btnGuidedCalibrateTuning = document.getElementById("btn-guided-calibrate-tuning") as HTMLButtonElement | null;
const guidedCalOverlay = document.getElementById("guided-calibration-overlay") as HTMLElement | null;
const calPillFace = document.getElementById("cal-pill-face") as HTMLElement | null;
const calPillMic = document.getElementById("cal-pill-mic") as HTMLElement | null;
const btnCalTestBeep = document.getElementById("btn-cal-test-beep") as HTMLButtonElement | null;
const btnCalClose = document.getElementById("btn-cal-close") as HTMLButtonElement | null;
const calReticle = document.getElementById("cal-reticle") as HTMLElement | null;
const calReticleDot = document.getElementById("cal-reticle-dot") as HTMLElement | null;
const calReticleArrow = document.getElementById("cal-reticle-arrow") as HTMLElement | null;
const calReticlePrompt = document.getElementById("cal-reticle-prompt") as HTMLElement | null;
const calCardIntro = document.getElementById("cal-card-intro") as HTMLElement | null;
const btnCalStartWindowed = document.getElementById("btn-cal-start-windowed") as HTMLButtonElement | null;
const btnCalStartFullscreen = document.getElementById("btn-cal-start-fullscreen") as HTMLButtonElement | null;
const calHudActive = document.getElementById("cal-hud-active") as HTMLElement | null;
const calStepTitle = document.getElementById("cal-step-title") as HTMLElement | null;
const calStepTimer = document.getElementById("cal-step-timer") as HTMLElement | null;
const calStepDesc = document.getElementById("cal-step-desc") as HTMLElement | null;
const calActionProgress = document.getElementById("cal-action-progress") as HTMLElement | null;
const calActionStatus = document.getElementById("cal-action-status") as HTMLElement | null;
const btnCalSpaceNext = document.getElementById("btn-cal-space-next") as HTMLButtonElement | null;
const calStepProgress = document.getElementById("cal-step-progress") as HTMLElement | null;
const calCardSummary = document.getElementById("cal-card-summary") as HTMLElement | null;
const calSumTitle = document.getElementById("cal-sum-title") as HTMLElement | null;
const calSumSubtitle = document.getElementById("cal-sum-subtitle") as HTMLElement | null;
const calSumBlinkRange = document.getElementById("cal-sum-blink-range") as HTMLElement | null;
const calSumGlare = document.getElementById("cal-sum-glare") as HTMLElement | null;
const calSumYawCutoff = document.getElementById("cal-sum-yaw-cutoff") as HTMLElement | null;
const calSumVoice = document.getElementById("cal-sum-voice") as HTMLElement | null;
const btnCalRerun = document.getElementById("btn-cal-rerun") as HTMLButtonElement | null;
const btnCalDone = document.getElementById("btn-cal-done") as HTMLButtonElement | null;

type WizardStepId = "idle" | "step1_neutral" | "step2_blink" | "step3_turn" | "step4_voice" | "summary";
let wizardStep: WizardStepId = "idle";
let currentVowelCue: "A" | "I" | "U" | "E" | "O" | undefined = undefined;
let wizardTimerId: any = null;
let latestCalSample: CalibrationSample | null = null;
let cachedNeutralResult: NeutralStepResult | null = null;
let triggerWizardSpaceAction: (() => void) | null = null;
let step1Samples: CalibrationSample[] = [];
let step2Samples: CalibrationSample[] = [];
let step2BeepTimestamps: number[] = [];
let step2WinkTimestamps: number[] = [];
let step3Samples: CalibrationSample[] = [];
let step4Samples: CalibrationSample[] = [];

function ingestCalibrationSample(sample: CalibrationSample) {
  let audioVolume = sample.audioVolume || 0;
  let audioPitchHz = sample.audioPitchHz || 0;
  let audioF1Hz = sample.audioF1Hz || 0;
  let audioF2Hz = sample.audioF2Hz || 0;
  if (audioVolume <= 0 && micRunning) {
    const localAudio = latestLocalAudioState || sampleAudio();
    if (localAudio) {
      audioVolume = localAudio.volume || 0;
      audioPitchHz = localAudio.pitchHz || 0;
      audioF1Hz = localAudio.f1Hz || 0;
      audioF2Hz = localAudio.f2Hz || 0;
    }
  }
  const stamped: CalibrationSample = {
    ...sample,
    audioVolume,
    audioPitchHz,
    audioF1Hz,
    audioF2Hz,
    vowelCue: sample.vowelCue || currentVowelCue,
    timestamp: performance.now(),
  };
  latestCalSample = stamped;
  if (wizardStep === "step1_neutral") {
    step1Samples.push(stamped);
  } else if (wizardStep === "step2_blink") {
    step2Samples.push(stamped);
  } else if (wizardStep === "step3_turn") {
    step3Samples.push(stamped);
  } else if (wizardStep === "step4_voice") {
    step4Samples.push(stamped);
  }

  if (guidedCalOverlay && guidedCalOverlay.style.display !== "none") {
    if (calPillFace) {
      if (stamped.present) {
        const bL = fuseBlinkScoreClient(
          stamped.blendshapes.eyeBlinkLeft || 0,
          stamped.blendshapes.earBlinkLeft || 0
        );
        const bR = fuseBlinkScoreClient(
          stamped.blendshapes.eyeBlinkRight || 0,
          stamped.blendshapes.earBlinkRight || 0
        );
        calPillFace.textContent = `📷 Face: Ready (Blink L ${(bL * 100).toFixed(0)}% · R ${(bR * 100).toFixed(0)}% | Yaw ${stamped.yaw > 0 ? "+" : ""}${stamped.yaw.toFixed(0)}°)`;
        calPillFace.className = "cal-pill ok";
      } else if (wizardStep === "step3_turn") {
        calPillFace.textContent = "📷 Face: Extreme Turn Held ✓";
        calPillFace.className = "cal-pill ok";
      } else {
        calPillFace.textContent = "📷 Face: Waiting...";
        calPillFace.className = "cal-pill warn";
      }
    }
    if (calPillMic) {
      const micPct = Math.min(100, Math.round((stamped.audioVolume || 0) * 150));
      calPillMic.textContent = `🎙️ Mic: ${micPct}%`;
      calPillMic.className = micPct > 4 ? "cal-pill ok" : "cal-pill";
    }
  }
}

if (calibrationChannel) {
  calibrationChannel.onmessage = (ev) => {
    const data = ev.data;
    if (!data || typeof data !== "object") return;
    if (data.type === "sample" && data.sample) {
      lastBroadcastSampleTime = performance.now();
      ingestCalibrationSample(data.sample as CalibrationSample);
    } else if (data.type === "calibrated_settings" && data.settings) {
      activeSettings = data.settings;
      syncSettingsToUI(activeSettings);
      broadcastSettingsSync(activeSettings!, false);
      showCalibratedFlash();
      if (saveStatus) {
        saveStatus.textContent = "✓ Guided Setup Saved!";
        saveStatus.style.opacity = "1";
        setTimeout(() => {
          saveStatus.style.opacity = "0";
        }, 2000);
      }
    }
  };
}

function setReticleTarget(
  leftPct: number,
  topPct: number,
  label: string,
  cuePulse = false,
  visible = true,
  arrowDir: "left" | "right" | "up" | "down" | null = null
) {
  if (!calReticle) return;
  calReticle.style.display = visible ? "flex" : "none";
  calReticle.style.left = `${leftPct}%`;
  calReticle.style.top = `${topPct}%`;
  calReticle.classList.toggle("beep-pulse", cuePulse);
  if (calReticleDot) {
    calReticleDot.style.display = arrowDir ? "none" : "block";
  }
  if (calReticleArrow) {
    if (arrowDir) {
      calReticleArrow.className = `cal-reticle-arrow dir-${arrowDir}`;
      calReticleArrow.textContent =
        arrowDir === "left"
          ? "⬅"
          : arrowDir === "right"
            ? "➡"
            : arrowDir === "up"
              ? "⬆"
              : "⬇";
    } else {
      calReticleArrow.className = "cal-reticle-arrow";
    }
  }
  if (calReticlePrompt) {
    calReticlePrompt.textContent = label;
  }
}

function showGuidedOverlayInPage() {
  if (!guidedCalOverlay) return;
  wizardStep = "idle";
  triggerWizardSpaceAction = null;
  if (wizardTimerId) {
    clearInterval(wizardTimerId);
    wizardTimerId = null;
  }
  guidedCalOverlay.style.display = "flex";
  if (calCardIntro) calCardIntro.style.display = "flex";
  if (calHudActive) calHudActive.style.display = "none";
  if (calCardSummary) calCardSummary.style.display = "none";
  setReticleTarget(50, 50, "Look Here", false, false);
}

function closeGuidedOverlay() {
  if (wizardTimerId) {
    clearInterval(wizardTimerId);
    wizardTimerId = null;
  }
  wizardStep = "idle";
  triggerWizardSpaceAction = null;
  if (document.fullscreenElement) {
    document.exitFullscreen?.().catch(() => {});
  }
  if (isCalibratePopout) {
    window.close();
  }
  if (guidedCalOverlay) {
    guidedCalOverlay.style.display = "none";
  }
}

function launchGuidedCalibration(e?: MouseEvent) {
  if (isCalibratePopout || (e && e.shiftKey)) {
    showGuidedOverlayInPage();
    return;
  }
  const popup = window.open(
    "/studio/?calibrate=1",
    "SVGTuberCalibration",
    "popup=yes,width=1200,height=820,left=100,top=60"
  );
  if (!popup) {
    showGuidedOverlayInPage();
  } else {
    popup.focus();
  }
}

interface WizardSubstepConfig {
  id: CalibrationSubstepId;
  bucket: Exclude<WizardStepId, "idle" | "summary">;
  title: string;
  desc: string;
  reticleLeft: number;
  reticleTop: number;
  reticlePrompt: string;
  arrowDir: "left" | "right" | "up" | "down" | null;
  readGraceMs: number;
  holdMs: number;
  vowelCue?: "A" | "I" | "U" | "E" | "O";
}

const WIZARD_SUBSTEPS: WizardSubstepConfig[] = [
  {
    id: "step1_neutral",
    bucket: "step1_neutral",
    title: "Step 1 of 4: Neutral Rest & Silence",
    desc: "Look comfortably at the center ring with a relaxed face and stay quiet.",
    reticleLeft: 50,
    reticleTop: 50,
    reticlePrompt: "LOOK CENTER & RELAX",
    arrowDir: null,
    readGraceMs: 450,
    holdMs: 2200,
  },
  {
    id: "step2a_blink",
    bucket: "step2_blink",
    title: "Step 2A of 4: Blink Both Eyes (2x)",
    desc: "Keep looking center and blink BOTH eyes firmly twice at your own pace (or press Space).",
    reticleLeft: 50,
    reticleTop: 50,
    reticlePrompt: "👀 BLINK BOTH EYES",
    arrowDir: null,
    readGraceMs: 850,
    holdMs: 1000,
  },
  {
    id: "step2b_wink_l",
    bucket: "step2_blink",
    title: "Step 2B of 4: Left Eye Wink",
    desc: "When ready, close ONLY your LEFT eye for ~1 second while keeping your Right eye open.",
    reticleLeft: 38,
    reticleTop: 50,
    reticlePrompt: "😉 CLOSE LEFT EYE",
    arrowDir: null,
    readGraceMs: 900,
    holdMs: 900,
  },
  {
    id: "step2c_wink_r",
    bucket: "step2_blink",
    title: "Step 2C of 4: Right Eye Wink",
    desc: "When ready, close ONLY your RIGHT eye for ~1 second while keeping your Left eye open.",
    reticleLeft: 62,
    reticleTop: 50,
    reticlePrompt: "😜 CLOSE RIGHT EYE",
    arrowDir: null,
    readGraceMs: 900,
    holdMs: 900,
  },
  {
    id: "step3a_left",
    bucket: "step3_turn",
    title: "Step 3A of 4: Turn Head Left",
    desc: "Turn your head & look naturally LEFT (e.g. side monitor or off-screen). Hold until the chime!",
    reticleLeft: 42,
    reticleTop: 50,
    reticlePrompt: "TURN HEAD & LOOK LEFT",
    arrowDir: "left",
    readGraceMs: 850,
    holdMs: 900,
  },
  {
    id: "step3b_right",
    bucket: "step3_turn",
    title: "Step 3B of 4: Turn Head Right",
    desc: "Turn your head & look naturally RIGHT (e.g. side monitor or off-screen). Hold until the chime!",
    reticleLeft: 58,
    reticleTop: 50,
    reticlePrompt: "TURN HEAD & LOOK RIGHT",
    arrowDir: "right",
    readGraceMs: 900,
    holdMs: 900,
  },
  {
    id: "step3c_up",
    bucket: "step3_turn",
    title: "Step 3C of 4: Tilt Head Up",
    desc: "Tilt your head & look naturally UP (above your monitor). Hold until the chime!",
    reticleLeft: 50,
    reticleTop: 42,
    reticlePrompt: "TILT HEAD & LOOK UP",
    arrowDir: "up",
    readGraceMs: 850,
    holdMs: 850,
  },
  {
    id: "step3d_down",
    bucket: "step3_turn",
    title: "Step 3D of 4: Tilt Head Down",
    desc: "Tilt your head & look naturally DOWN (toward your keyboard or desk). Hold until the chime!",
    reticleLeft: 50,
    reticleTop: 58,
    reticlePrompt: "TILT HEAD & LOOK DOWN",
    arrowDir: "down",
    readGraceMs: 850,
    holdMs: 850,
  },
  {
    id: "step4a_smile",
    bucket: "step4_voice",
    title: "Step 4A of 4: Big Smile (No Speaking Needed)",
    desc: "Look center and hold a big, comfortable smile so we can balance your mouth corners and cheeks.",
    reticleLeft: 50,
    reticleTop: 50,
    reticlePrompt: "😄 HOLD A BIG SMILE",
    arrowDir: null,
    readGraceMs: 850,
    holdMs: 1100,
  },
  {
    id: "step4b_vowel_a",
    bucket: "step4_voice",
    title: "Step 4B of 4: Voice & Vowel Calibration (1/5)",
    desc: 'Say "AH" (as in father) clearly at your normal speaking volume and hold briefly.',
    reticleLeft: 50,
    reticleTop: 50,
    reticlePrompt: '🗣️ SAY "AH"',
    arrowDir: null,
    readGraceMs: 750,
    holdMs: 750,
    vowelCue: "A",
  },
  {
    id: "step4b_vowel_i",
    bucket: "step4_voice",
    title: "Step 4B of 4: Voice & Vowel Calibration (2/5)",
    desc: 'Say "EE" (as in see) clearly at your normal speaking volume and hold briefly.',
    reticleLeft: 50,
    reticleTop: 50,
    reticlePrompt: '🗣️ SAY "EE"',
    arrowDir: null,
    readGraceMs: 700,
    holdMs: 750,
    vowelCue: "I",
  },
  {
    id: "step4b_vowel_u",
    bucket: "step4_voice",
    title: "Step 4B of 4: Voice & Vowel Calibration (3/5)",
    desc: 'Say "OO" (as in boot) clearly at your normal speaking volume and hold briefly.',
    reticleLeft: 50,
    reticleTop: 50,
    reticlePrompt: '🗣️ SAY "OO"',
    arrowDir: null,
    readGraceMs: 700,
    holdMs: 750,
    vowelCue: "U",
  },
  {
    id: "step4b_vowel_e",
    bucket: "step4_voice",
    title: "Step 4B of 4: Voice & Vowel Calibration (4/5)",
    desc: 'Say "EH" (as in bed) clearly at your normal speaking volume and hold briefly.',
    reticleLeft: 50,
    reticleTop: 50,
    reticlePrompt: '🗣️ SAY "EH"',
    arrowDir: null,
    readGraceMs: 700,
    holdMs: 750,
    vowelCue: "E",
  },
  {
    id: "step4b_vowel_o",
    bucket: "step4_voice",
    title: "Step 4B of 4: Voice & Vowel Calibration (5/5)",
    desc: 'Say "OH" (as in go) clearly at your normal speaking volume and hold briefly.',
    reticleLeft: 50,
    reticleTop: 50,
    reticlePrompt: '🗣️ SAY "OH"',
    arrowDir: null,
    readGraceMs: 700,
    holdMs: 750,
    vowelCue: "O",
  },
];

async function runGuidedCalibrationSequence(requestFullscreenFirst = false) {
  if (requestFullscreenFirst && !document.fullscreenElement) {
    try {
      await document.documentElement.requestFullscreen?.();
    } catch {}
  }

  const ctx = getOrCreateAudioContext();
  const currentMode = getCurrentMode();
  if (performance.now() - lastBroadcastSampleTime > 650 && isCameraAllowedInMode(currentMode)) {
    if (!faceLandmarker) {
      const waitDeadline = performance.now() + 4000;
      while (!faceLandmarker && performance.now() < waitDeadline) {
        if (calPillFace) {
          calPillFace.textContent = "📷 Face: Loading AI model...";
          calPillFace.className = "cal-pill warn";
        }
        await new Promise((r) => setTimeout(r, 100));
        if (performance.now() - lastBroadcastSampleTime <= 650) break;
      }
    }
    if (performance.now() - lastBroadcastSampleTime > 650 && !webcamRunning) {
      try {
        await startCamera();
      } catch (e) {
        console.warn("[Studio Calibration] Could not start camera:", e);
      }
    }
  }
  const hasIncomingAudio = Boolean(latestCalSample && (latestCalSample.audioVolume || 0) > 0.0005);
  if (!micRunning && currentMode !== "camera" && !hasIncomingAudio) {
    try {
      await startMic();
    } catch (e) {
      console.warn("[Studio Calibration] Could not start mic:", e);
    }
  }

  step1Samples = [];
  step2Samples = [];
  step2BeepTimestamps = [];
  step2WinkTimestamps = [];
  step3Samples = [];
  step4Samples = [];
  cachedNeutralResult = null;

  if (calCardIntro) calCardIntro.style.display = "none";
  if (calCardSummary) calCardSummary.style.display = "none";
  if (calHudActive) calHudActive.style.display = "flex";

  const tickMs = 50;
  let substepIndex = 0;
  let substepStartTime = performance.now();
  let substepHoldAccumMs = 0;
  let readyCuePlayed = false;
  let spaceForcedCapture = false;
  let recordedWinkTimestampForSubstep = false;
  let blinkCount = 0;
  let lastBlinkDetectTime = 0;
  let postBlinkHoldMs = 0;
  let step3LeftYawSign = 0;
  let step3PeakLeftAbsYaw = 0;
  let step3UpPitchSign = 0;
  let step3PeakUpAbsPitch = 0;

  const applySubstepMeta = (idx: number) => {
    const sub = WIZARD_SUBSTEPS[idx];
    wizardStep = sub.bucket;
    currentVowelCue = sub.vowelCue;
    substepStartTime = performance.now();
    substepHoldAccumMs = 0;
    readyCuePlayed = false;
    spaceForcedCapture = false;
    recordedWinkTimestampForSubstep = false;
    blinkCount = 0;
    lastBlinkDetectTime = 0;
    postBlinkHoldMs = 0;

    if (calStepTitle) calStepTitle.textContent = sub.title;
    if (calStepDesc) calStepDesc.textContent = sub.desc;
    if (calStepTimer) calStepTimer.textContent = "Read prompt...";
    if (calActionProgress) calActionProgress.style.width = "0%";
    if (calActionStatus) {
      calActionStatus.textContent = "📖 Read prompt — perform move when ready, or press Space";
    }
    const overallPct = Math.round((idx / WIZARD_SUBSTEPS.length) * 100);
    if (calStepProgress) calStepProgress.style.width = `${overallPct}%`;
    setReticleTarget(sub.reticleLeft, sub.reticleTop, sub.reticlePrompt, false, true, sub.arrowDir);
  };

  const advanceToNextSubstep = () => {
    const finishedSub = WIZARD_SUBSTEPS[substepIndex];
    if (finishedSub.id === "step1_neutral") {
      cachedNeutralResult = analyzeNeutralStep(step1Samples);
    } else if (finishedSub.id === "step3a_left" && step3LeftYawSign === 0) {
      step3LeftYawSign = -1;
    } else if (finishedSub.id === "step3c_up" && step3UpPitchSign === 0) {
      step3UpPitchSign = -1;
    }
    const isVowelTransition =
      finishedSub.vowelCue !== undefined &&
      substepIndex + 1 < WIZARD_SUBSTEPS.length &&
      WIZARD_SUBSTEPS[substepIndex + 1].vowelCue !== undefined;

    if (substepIndex + 1 < WIZARD_SUBSTEPS.length) {
      playCalibrationCue(ctx, isVowelTransition ? "tick" : "step_done");
      substepIndex++;
      applySubstepMeta(substepIndex);
    } else {
      currentVowelCue = undefined;
      triggerWizardSpaceAction = null;
      if (wizardTimerId) {
        clearInterval(wizardTimerId);
        wizardTimerId = null;
      }
      wizardStep = "summary";
      if (calStepProgress) calStepProgress.style.width = "100%";
      playCalibrationCue(ctx, "complete");
      finalizeGuidedCalibration();
    }
  };

  triggerWizardSpaceAction = () => {
    const sub = WIZARD_SUBSTEPS[substepIndex];
    if (!sub) return;
    const now = performance.now();
    if (sub.id === "step2a_blink") {
      step2BeepTimestamps.push(now - 100);
      blinkCount++;
      lastBlinkDetectTime = now;
      playCalibrationCue(ctx, "tick");
      if (blinkCount >= 2) {
        advanceToNextSubstep();
      }
      return;
    }
    if (!spaceForcedCapture && substepHoldAccumMs < sub.holdMs * 0.4) {
      // First Space press: skip read grace and immediately begin capturing this move
      spaceForcedCapture = true;
      substepStartTime = now - sub.readGraceMs - 10;
      playCalibrationCue(ctx, "beep");
    } else {
      // Second Space press (or already partway through capture): advance immediately
      if ((sub.id === "step2b_wink_l" || sub.id === "step2c_wink_r") && !recordedWinkTimestampForSubstep) {
        step2WinkTimestamps.push(now - 500);
        recordedWinkTimestampForSubstep = true;
      }
      advanceToNextSubstep();
    }
  };

  applySubstepMeta(0);
  playCalibrationCue(ctx, "tick");

  if (wizardTimerId) clearInterval(wizardTimerId);
  wizardTimerId = setInterval(() => {
    const sub = WIZARD_SUBSTEPS[substepIndex];
    if (!sub) return;

    const now = performance.now();
    const subElapsed = now - substepStartTime;

    // Record peak yaw/pitch sign during Step 3A / 3C (after a brief 220ms transition buffer)
    // so fast head turns that happen during readGraceMs or end in extreme-angle tracking dropout
    // never lose their directional sign or get overwritten when returning to center.
    if (subElapsed >= 220 && latestCalSample?.present) {
      if (sub.id === "step3a_left") {
        const dy = latestCalSample.yaw - (cachedNeutralResult?.neutralYaw ?? 0);
        if (Math.abs(dy) >= 2.5 && Math.abs(dy) >= step3PeakLeftAbsYaw) {
          step3PeakLeftAbsYaw = Math.abs(dy);
          step3LeftYawSign = Math.sign(dy);
        }
      } else if (sub.id === "step3c_up") {
        const dp = latestCalSample.pitch - (cachedNeutralResult?.neutralPitch ?? 0);
        if (Math.abs(dp) >= 2.0 && Math.abs(dp) >= step3PeakUpAbsPitch) {
          step3PeakUpAbsPitch = Math.abs(dp);
          step3UpPitchSign = Math.sign(dp);
        }
      }
    }

    const prevTurnSign =
      sub.id === "step3b_right"
        ? step3LeftYawSign
        : sub.id === "step3d_down"
          ? step3UpPitchSign
          : 0;

    const activity = evaluateCalibrationSubstepActivity(
      sub.id,
      latestCalSample,
      cachedNeutralResult,
      prevTurnSign,
      sub.bucket === "step3_turn" && subElapsed >= 300
    );

    // 1. Brief read/settle grace period so the user can read the new prompt & relax from the previous move.
    // For Step 3 head turns, if the user already started holding the requested turn after 350ms,
    // begin capturing immediately so holding an extreme turn doesn't wait unnecessarily.
    const earlyTurnReady =
      sub.bucket === "step3_turn" && subElapsed >= 350 && activity.active;
    if (subElapsed < sub.readGraceMs && !spaceForcedCapture && !earlyTurnReady) {
      if (calStepTimer) calStepTimer.textContent = "Get Ready...";
      if (calActionProgress) calActionProgress.style.width = "0%";
      if (calActionStatus) {
        calActionStatus.textContent = "📖 Take a moment to read the prompt (or press Space when ready)...";
      }
      setReticleTarget(sub.reticleLeft, sub.reticleTop, sub.reticlePrompt, false, true, sub.arrowDir);
      return;
    }

    if (!readyCuePlayed) {
      readyCuePlayed = true;
      playCalibrationCue(ctx, "beep");
    }

    // Special handling for Step 2A (2 distinct bilateral blinks)
    if (sub.id === "step2a_blink") {
      if (activity.active && now - lastBlinkDetectTime >= 500 && blinkCount < 2) {
        lastBlinkDetectTime = now;
        step2BeepTimestamps.push(now - 180);
        blinkCount++;
        playCalibrationCue(ctx, "tick");
      }

      const pct = Math.min(100, Math.round((blinkCount / 2) * 100 + activity.level * 25));
      if (calActionProgress) calActionProgress.style.width = `${pct}%`;
      if (calStepTimer) calStepTimer.textContent = `Blink ${Math.min(2, blinkCount + 1)} of 2`;
      if (calActionStatus) {
        calActionStatus.textContent =
          blinkCount === 0
            ? "⏳ Waiting for Blink 1 of 2 — blink both eyes firmly (or press Space)"
            : blinkCount === 1
              ? "🟢 Got Blink 1! Blink both eyes one more time (or press Space)"
              : "✓ Both blinks captured!";
      }
      setReticleTarget(
        sub.reticleLeft,
        sub.reticleTop,
        blinkCount >= 2
          ? "✓ BLINKS CAPTURED!"
          : `👀 BLINK BOTH EYES (${blinkCount + 1}/2)`,
        activity.active,
        true,
        null
      );

      if (blinkCount >= 2) {
        postBlinkHoldMs += tickMs;
        if (postBlinkHoldMs >= 350) {
          advanceToNextSubstep();
        }
      }
      return;
    }

    // Standard hold-based substeps: trigger when action is detected (or Spacebar pressed),
    // with forgiving hysteresis (level >= 0.55) once hold capture has begun
    const isCapturing =
      spaceForcedCapture ||
      activity.active ||
      (substepHoldAccumMs > 0 && activity.level >= 0.55);

    if (isCapturing) {
      substepHoldAccumMs += tickMs;
      if (
        (sub.id === "step2b_wink_l" || sub.id === "step2c_wink_r") &&
        !recordedWinkTimestampForSubstep
      ) {
        step2WinkTimestamps.push(now - 100);
        recordedWinkTimestampForSubstep = true;
      }
      // If the user turned their head left/right or tilted down far enough that the camera
      // lost the face mesh (!latestCalSample?.present), record a synthetic sample so Step 3
      // multiplier analysis reflects the full head turn.
      if (sub.bucket === "step3_turn" && (!latestCalSample || !latestCalSample.present)) {
        const nYaw = cachedNeutralResult?.neutralYaw ?? 0;
        const nPitch = cachedNeutralResult?.neutralPitch ?? 0;
        step3Samples.push({
          timestamp: now,
          present: true,
          yaw:
            sub.id === "step3a_left"
              ? nYaw - 22
              : sub.id === "step3b_right"
                ? nYaw + 22
                : nYaw,
          pitch:
            sub.id === "step3c_up"
              ? nPitch - 14
              : sub.id === "step3d_down"
                ? nPitch + 14
                : nPitch,
          roll: cachedNeutralResult?.neutralRoll ?? 0,
          x: cachedNeutralResult?.neutralX ?? 0,
          y: cachedNeutralResult?.neutralY ?? 0,
          z: cachedNeutralResult?.neutralZ ?? -50,
          blendshapes: {
            eyeBlinkLeft: cachedNeutralResult?.blinkOpenL ?? 0.08,
            eyeBlinkRight: cachedNeutralResult?.blinkOpenR ?? 0.08,
          },
          audioVolume: 0,
        });
      }
    }

    const holdPct = Math.min(100, Math.round((substepHoldAccumMs / sub.holdMs) * 100));
    const displayBarPct = isCapturing
      ? Math.max(holdPct, Math.round(activity.level * 30))
      : Math.round(activity.level * 40);

    if (calActionProgress) calActionProgress.style.width = `${displayBarPct}%`;

    const overallPct = Math.min(
      100,
      Math.round(((substepIndex + substepHoldAccumMs / sub.holdMs) / WIZARD_SUBSTEPS.length) * 100)
    );
    if (calStepProgress) calStepProgress.style.width = `${overallPct}%`;

    if (isCapturing) {
      const remSec = Math.max(0, (sub.holdMs - substepHoldAccumMs) / 1000).toFixed(1);
      if (calStepTimer) calStepTimer.textContent = `Hold ${remSec}s (${holdPct}%)`;
      if (calActionStatus) {
        calActionStatus.textContent = `🟢 Detecting! Keep holding (${holdPct}%) — or press Space to finish step`;
      }
      setReticleTarget(
        sub.reticleLeft,
        sub.reticleTop,
        `${sub.reticlePrompt} (${holdPct}%)`,
        true,
        true,
        sub.arrowDir
      );
    } else {
      if (calStepTimer) calStepTimer.textContent = "Waiting for you...";
      if (calActionStatus) {
        calActionStatus.textContent =
          "⏳ Waiting for you to perform the move — or press [Space] to capture now";
      }
      setReticleTarget(
        sub.reticleLeft,
        sub.reticleTop,
        sub.reticlePrompt,
        false,
        true,
        sub.arrowDir
      );
    }

    if (substepHoldAccumMs >= sub.holdMs) {
      advanceToNextSubstep();
    }
  }, tickMs);
}

async function finalizeGuidedCalibration() {
  setReticleTarget(50, 50, "CALIBRATED ✓", false, false);
  if (calHudActive) calHudActive.style.display = "none";
  if (calCardSummary) calCardSummary.style.display = "flex";

  if (btnCalDone) {
    btnCalDone.disabled = true;
    btnCalDone.textContent = "⏳ Saving...";
  }
  if (calSumSubtitle) {
    calSumSubtitle.textContent = "⏳ Saving your calibrated profile to settings.json...";
    calSumSubtitle.style.color = "#94a3b8";
  }

  const neutral = analyzeNeutralStep(step1Samples);
  const blink = analyzeBeepBlinkStep(
    step2Samples,
    step2BeepTimestamps,
    neutral.blinkOpenL,
    neutral.blinkOpenR,
    step2WinkTimestamps
  );
  const headTurn = analyzeHeadTurnStep(
    step3Samples,
    neutral.neutralYaw,
    neutral.neutralPitch,
    neutral.blinkOpenL,
    neutral.blinkOpenR,
    blink.blinkClosedL,
    blink.blinkClosedR
  );
  const voiceSmile = analyzeVoiceAndSmileStep(
    step4Samples,
    neutral.neutralMouth,
    neutral.neutralSmile,
    neutral.noiseGate,
    neutral.neutralMouthJitter || 0
  );

  const merged = mergeGuidedCalibrationIntoSettings(
    collectSettingsFromUI(),
    neutral,
    blink,
    headTurn,
    voiceSmile
  );
  const { settings: nextSettings, profile, finalThreshL, finalThreshR, calibratedFace, calibratedAudio } = merged;

  if (calSumBlinkRange) {
    calSumBlinkRange.textContent = calibratedFace
      ? `L: ${Math.round(profile.blinkOpenL * 100)}%→${Math.round(profile.blinkClosedL * 100)}% (T:${finalThreshL.toFixed(2)}) • R: ${Math.round(profile.blinkOpenR * 100)}%→${Math.round(profile.blinkClosedR * 100)}% (T:${finalThreshR.toFixed(2)})`
      : `Unchanged (no camera frames) • T:${finalThreshL.toFixed(2)} / ${finalThreshR.toFixed(2)}`;
  }
  if (calSumGlare) {
    calSumGlare.textContent = !calibratedFace
      ? "Unchanged (camera inactive)"
      : profile.glareAssist
        ? "Glare Assist ON + 3D EAR"
        : "3D EAR Hybrid Active";
  }
  if (calSumYawCutoff) {
    const yawMult = nextSettings.tracking.yawMultiplier ?? 1.0;
    const pitchMult = nextSettings.tracking.pitchMultiplier ?? 1.0;
    calSumYawCutoff.textContent = `±${Math.round(nextSettings.tracking.blinkMaxHeadYaw ?? 25)}° (Yaw ${yawMult.toFixed(2)}x, Pitch ${pitchMult.toFixed(2)}x)`;
  }
  if (calSumVoice) {
    const micNote =
      profile.smileWeightL > 0.6
        ? " • Smile L-Boost"
        : profile.smileWeightR > 0.6
          ? " • Smile R-Boost"
          : "";
    const pitchNote =
      calibratedAudio && profile.neutralPitchHz
        ? ` • Pitch ${Math.round(profile.neutralPitchHz)}Hz`
        : !calibratedAudio
          ? " (mic unchanged)"
          : "";
    calSumVoice.textContent = `Gate ${nextSettings.audio.noiseGate.toFixed(3)} • Gain ${nextSettings.audio.micGain.toFixed(1)}x${pitchNote}${micNote}`;
  }

  if (!calibratedFace && !calibratedAudio) {
    if (calSumTitle) {
      calSumTitle.textContent = "⚠️ No Camera or Mic Samples Captured";
      calSumTitle.style.color = "#fbbf24";
    }
    if (calSumSubtitle) {
      calSumSubtitle.textContent =
        "Start your camera or microphone first, then click Re-Run Wizard. Your existing settings were kept unchanged.";
      calSumSubtitle.style.color = "#fcd34d";
    }
    if (btnCalDone) {
      btnCalDone.disabled = false;
      btnCalDone.textContent = "✓ Close";
    }
    return;
  }

  if (calSumTitle) {
    calSumTitle.textContent = "✓ Setup & Glasses Calibration Complete!";
    calSumTitle.style.color = "#4ade80";
  }

  activeSettings = nextSettings;
  syncSettingsToUI(activeSettings);
  broadcastSettingsSync(activeSettings, false);

  try {
    const res = await fetch("/api/settings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(nextSettings),
      keepalive: true,
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const data = await res.json();
    const savedSettings: SettingsPayload = data?.settings || nextSettings;
    activeSettings = savedSettings;
    syncSettingsToUI(activeSettings);
    broadcastSettingsSync(activeSettings, false);
    if (calibrationChannel) {
      calibrationChannel.postMessage({ type: "calibrated_settings", settings: activeSettings });
    }
    if (calSumSubtitle) {
      const partialWarn = !calibratedFace
        ? " (Audio calibrated; camera was off so face settings were kept.)"
        : !calibratedAudio
          ? " (Face calibrated; mic was off so audio settings were kept.)"
          : "";
      calSumSubtitle.textContent = `✓ Your personal profile has been tuned and saved to settings.json.${partialWarn}`;
      calSumSubtitle.style.color = "#94a3b8";
    }
    if (saveStatus) {
      saveStatus.textContent = "✓ Guided Setup Saved!";
      saveStatus.style.opacity = "1";
      setTimeout(() => {
        saveStatus.style.opacity = "0";
      }, 2000);
    }
  } catch (err: any) {
    console.error("[Studio Calibration] Failed to save calibrated profile:", err);
    if (calSumSubtitle) {
      calSumSubtitle.textContent = `⚠️ Could not save to server (${err?.message || "network error"}). Keep Studio connected and try again.`;
      calSumSubtitle.style.color = "#f87171";
    }
  } finally {
    if (btnCalDone) {
      btnCalDone.disabled = false;
      btnCalDone.textContent = "✓ Done";
    }
  }
}

if (btnGuidedCalibrate) {
  btnGuidedCalibrate.addEventListener("click", (e) => launchGuidedCalibration(e));
}
if (btnGuidedCalibrateTuning) {
  btnGuidedCalibrateTuning.addEventListener("click", (e) => launchGuidedCalibration(e));
}
if (btnCalTestBeep) {
  btnCalTestBeep.addEventListener("click", () => {
    playCalibrationCue(getOrCreateAudioContext(), "beep");
  });
}
if (btnCalStartWindowed) {
  btnCalStartWindowed.addEventListener("click", () => {
    runGuidedCalibrationSequence(false);
  });
}
if (btnCalStartFullscreen) {
  btnCalStartFullscreen.addEventListener("click", () => {
    runGuidedCalibrationSequence(true);
  });
}
if (btnCalRerun) {
  btnCalRerun.addEventListener("click", () => {
    runGuidedCalibrationSequence(false);
  });
}
if (btnCalSpaceNext) {
  btnCalSpaceNext.addEventListener("click", () => {
    if (triggerWizardSpaceAction) {
      triggerWizardSpaceAction();
    }
  });
}
window.addEventListener("keydown", (e: KeyboardEvent) => {
  if (!guidedCalOverlay || guidedCalOverlay.style.display === "none") return;
  if (e.code === "Space" || e.key === " ") {
    if (triggerWizardSpaceAction && wizardStep !== "idle" && wizardStep !== "summary") {
      e.preventDefault();
      e.stopPropagation();
      triggerWizardSpaceAction();
    } else if (wizardStep === "idle") {
      e.preventDefault();
      e.stopPropagation();
      runGuidedCalibrationSequence(false);
    }
  }
});
if (btnCalClose) {
  btnCalClose.addEventListener("click", closeGuidedOverlay);
}
if (btnCalDone) {
  btnCalDone.addEventListener("click", closeGuidedOverlay);
}

if (isCalibratePopout) {
  showGuidedOverlayInPage();
}

// Initial Bootstrap
initStudioModeSidebar();
initStreamerMode();
connectWebSocket();
loadSettings().finally(() => {
  initMediaPipe();
});
loadExpressions();
loadAvatars();
loadAccessories();
