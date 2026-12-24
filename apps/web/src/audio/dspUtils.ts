import type { AcousticSpace, AudioCameraMode, NoiseBuffers, OcclusionPreset } from './types';

export function clampUnit(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

export function clampRange(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

/**
 * Deterministic LCG PRNG so all audio textures, IRs, and foley jitter avoid Math.random().
 */
export class DeterministicAudioPrng {
  private state: number;

  constructor(seed = 1337) {
    this.state = seed >>> 0;
  }

  public reset(seed = 1337): void {
    this.state = seed >>> 0;
  }

  public next(): number {
    this.state = (Math.imul(this.state, 1664525) + 1013904223) >>> 0;
    return this.state / 4294967296;
  }
}

export const OCCLUSION_PRESETS: Record<AcousticSpace, OcclusionPreset> = {
  outdoor: {
    ambienceCutoffHz: 20000,
    reverbWet: 0.07,
    exteriorGain: 1.0,
    vehicleCutoffHz: 16000,
  },
  cabin_3p: {
    ambienceCutoffHz: 7500,
    reverbWet: 0.11,
    exteriorGain: 0.8,
    vehicleCutoffHz: 9500,
  },
  cabin_1p: {
    ambienceCutoffHz: 1050,
    reverbWet: 0.2,
    exteriorGain: 0.5,
    vehicleCutoffHz: 1180,
  },
  indoor: {
    ambienceCutoffHz: 1350,
    reverbWet: 0.32,
    exteriorGain: 0.42,
    vehicleCutoffHz: 900,
  },
};

export function resolveAcousticSpace(
  inCar: boolean,
  cameraMode: AudioCameraMode | undefined,
  isIndoors: boolean,
): AcousticSpace {
  if (inCar) {
    return cameraMode === 'first_person' ? 'cabin_1p' : 'cabin_3p';
  }
  return isIndoors ? 'indoor' : 'outdoor';
}

export function resolveOcclusionPreset(
  space: AcousticSpace,
  openWindowsCount: number,
  closedCurtainsCount: number,
): OcclusionPreset {
  const base = OCCLUSION_PRESETS[space];
  if (space !== 'indoor') {
    return base;
  }
  if (openWindowsCount > 0) {
    return {
      ...base,
      ambienceCutoffHz: 2450,
      exteriorGain: 0.62,
      reverbWet: 0.26,
    };
  }
  if (closedCurtainsCount > 0) {
    return {
      ...base,
      ambienceCutoffHz: 880,
      exteriorGain: 0.32,
      reverbWet: 0.34,
    };
  }
  return base;
}

/**
 * Generates 3 spectrally distinct deterministic 2-second noise buffers:
 * - white: flat spectrum restoring crisp tire screech, tile heel clicks, wet spray, and glass shatter
 * - pink: Paul Kellet 7-pole approximation (~-3 dB/octave) for rain, breeze, surf, gravel, and crunch
 * - brown: leaky integrator (~-6 dB/octave) for thunder sub-rumble, indoor rain, and harbor drone
 */
export function generateNoiseBuffers(ctx: AudioContext, seed = 1337, durationSec = 2): NoiseBuffers {
  const sampleRate = Math.max(8000, Math.floor(ctx.sampleRate || 48000));
  const length = Math.max(1024, Math.floor(sampleRate * durationSec));
  const rng = new DeterministicAudioPrng(seed);

  const whiteBuf = ctx.createBuffer(1, length, sampleRate);
  const pinkBuf = ctx.createBuffer(1, length, sampleRate);
  const brownBuf = ctx.createBuffer(1, length, sampleRate);

  const whiteData = whiteBuf.getChannelData(0);
  const pinkData = pinkBuf.getChannelData(0);
  const brownData = brownBuf.getChannelData(0);

  // Paul Kellet pink noise filter state
  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  let b3 = 0;
  let b4 = 0;
  let b5 = 0;
  let b6 = 0;

  let brownLast = 0;
  let pinkPeak = 0.001;
  let brownPeak = 0.001;

  for (let i = 0; i < length; i += 1) {
    const w = rng.next() * 2 - 1;
    whiteData[i] = w * 0.55;

    b0 = 0.99886 * b0 + w * 0.0555179;
    b1 = 0.99332 * b1 + w * 0.0750759;
    b2 = 0.969 * b2 + w * 0.153852;
    b3 = 0.8665 * b3 + w * 0.3104856;
    b4 = 0.55 * b4 + w * 0.5329522;
    b5 = -0.7616 * b5 - w * 0.016898;
    const pinkSample = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
    b6 = w * 0.115926;
    pinkData[i] = pinkSample;
    const pinkAbs = Math.abs(pinkSample);
    if (pinkAbs > pinkPeak) pinkPeak = pinkAbs;

    brownLast = (brownLast + 0.045 * w) / 1.045;
    const brownSample = brownLast * 2.6;
    brownData[i] = brownSample;
    const brownAbs = Math.abs(brownSample);
    if (brownAbs > brownPeak) brownPeak = brownAbs;
  }

  // Normalize pink & brown gently so bus gains behave predictably across sample rates
  const pinkGain = Math.min(1.5, 0.72 / pinkPeak);
  const brownGain = Math.min(1.6, 0.78 / brownPeak);
  for (let i = 0; i < length; i += 1) {
    pinkData[i] = clampRange((pinkData[i] ?? 0) * pinkGain, -0.95, 0.95);
    brownData[i] = clampRange((brownData[i] ?? 0) * brownGain, -0.95, 0.95);
  }

  return { white: whiteBuf, pink: pinkBuf, brown: brownBuf };
}

/**
 * Generates a compact 0.85s stereo procedural impulse response for ConvolverNode reverb.
 * Combines subtle early reflections with damped exponential tail (~160 KB @ 48 kHz).
 */
export function generateImpulseResponse(
  ctx: AudioContext,
  durationSec = 0.85,
  seed = 4242,
): AudioBuffer {
  const sampleRate = Math.max(8000, Math.floor(ctx.sampleRate || 48000));
  const length = Math.max(512, Math.floor(sampleRate * durationSec));
  const ir = ctx.createBuffer(2, length, sampleRate);
  const rng = new DeterministicAudioPrng(seed);

  const earlyTapMs = [11, 19, 29, 43, 61, 83];
  for (let ch = 0; ch < 2; ch += 1) {
    const data = ir.getChannelData(ch);
    let lpState = 0;
    for (let i = 0; i < length; i += 1) {
      const t = i / length;
      const env = Math.pow(1 - t, 2.75);
      const white = rng.next() * 2 - 1;
      // Progressive high-frequency air damping over tail
      const dampAlpha = 0.45 - 0.3 * t;
      lpState += dampAlpha * (white - lpState);
      data[i] = lpState * env * 0.36;
    }
    for (let k = 0; k < earlyTapMs.length; k += 1) {
      const ms = (earlyTapMs[k] ?? 15) + ch * 3;
      const idx = Math.floor((ms / 1000) * sampleRate);
      if (idx > 0 && idx < length) {
        const amp = (0.28 - k * 0.032) * (k % 2 === 0 ? 1 : -1);
        data[idx] = clampRange((data[idx] ?? 0) + amp, -0.95, 0.95);
      }
    }
  }
  return ir;
}

/**
 * Generates a normalized hyperbolic-tangent soft-clip curve for engine warmth & metallic crunch.
 */
export function createSoftClipCurve(drive = 2.0, samples = 256): Float32Array<ArrayBuffer> {
  const count = Math.max(16, Math.floor(samples));
  const buffer = new ArrayBuffer(count * 4);
  const curve = new Float32Array(buffer);
  const safeDrive = Math.max(0.25, Number.isFinite(drive) ? drive : 2.0);
  const norm = Math.tanh(safeDrive);
  for (let i = 0; i < count; i += 1) {
    const x = (i / (count - 1)) * 2 - 1;
    curve[i] = Math.tanh(safeDrive * x) / norm;
  }
  return curve;
}

/**
 * Computes classical Doppler pitch ratio for a sound source moving along the line of sight.
 * Positive `relativeApproachSpeedMps` means approaching (ratio > 1); negative means receding (< 1).
 */
export function computeDopplerRatio(relativeApproachSpeedMps: number, speedOfSound = 343): number {
  if (!Number.isFinite(relativeApproachSpeedMps) || !Number.isFinite(speedOfSound) || speedOfSound <= 1) {
    return 1;
  }
  const denom = Math.max(10, speedOfSound - relativeApproachSpeedMps);
  return clampRange(speedOfSound / denom, 0.78, 1.28);
}

/**
 * Smooth quadratic distance attenuation in [0, 1] between refDist (full) and maxDist (silent).
 */
export function computeDistanceAttenuation(dist: number, refDist: number, maxDist: number): number {
  if (!Number.isFinite(dist) || !Number.isFinite(refDist) || !Number.isFinite(maxDist)) {
    return 0;
  }
  if (maxDist <= refDist) {
    return dist <= refDist ? 1 : 0;
  }
  if (dist <= refDist) return 1;
  if (dist >= maxDist) return 0;
  const norm = 1 - (dist - refDist) / (maxDist - refDist);
  return norm * norm;
}

export function safeSetTarget(
  param: AudioParam | null | undefined,
  value: number,
  now: number,
  timeConstant: number,
): void {
  if (!param || !Number.isFinite(value) || !Number.isFinite(now)) return;
  const safeTc = Math.max(0.005, timeConstant);
  param.setTargetAtTime(value, now, safeTc);
}
