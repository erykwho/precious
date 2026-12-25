import * as THREE from 'three';
import {
  type CarState,
  type PlayerAppearance,
  type VehicleTierId,
  type WeatherKind,
  deriveCarGearLabel,
} from '@precious/core';
import { MaterialGeometryBatcher } from './geometryBatch';
import { resolveMirrorUpdateInterval } from './perfScheduler';
import { VEHICLE_SPECS } from './vehicleAssets3d';
import {
  createCanvas2D as safeCreateCanvas,
  createSeededRng as createMulberry32,
} from './mathUtils';

export { resolveMirrorUpdateInterval };

/**
 * Single source of truth for compact_sedan-referenced cockpit metric dimensions (meters).
 * Local car coords: +X forward, +Y up, -Z left/driver side, +Z right/passenger side.
 */
export const COCKPIT_METRICS = {
  eyeLocal: { x: -0.34, y: 1.24, z: -0.34 },
  dashFrontX: 0.80,
  dashBackX: 0.34,
  dashBottomY: 0.64,
  dashTopY: 0.94,
  dashCowlMinX: 0.50,
  dashCowlMaxX: 0.86,
  dashCowlTopY: 0.97,
  cabinHalfWidth: 0.88,
  binnacle: {
    minX: 0.34,
    maxX: 0.62,
    floorY: 0.935,
    maxY: 1.135,
    minZ: -0.57,
    maxZ: -0.11,
  },
  gauge: {
    centerX: 0.40,
    centerY: 1.045,
    centerZ: -0.34,
    width: 0.356,
    height: 0.145,
    tiltX: -0.08,
    canvasW: 512,
    canvasH: 208,
  },
  wheel: {
    hubX: 0.16,
    hubY: 0.89,
    hubZ: -0.34,
    rotZ: 0.28,
    rimRadius: 0.145,
    rimTube: 0.016,
    markerTube: 0.0185,
    markerArc: 0.14,
  },
  windshield: {
    centerX: 0.62,
    centerY: 1.30,
    width: 1.56,
    height: 0.78,
    slopeX: 0.44,
  },
  aPillarBottom: { x: 0.79, y: 0.94, zAbs: 0.85 },
  aPillarTop: { x: 0.45, y: 1.66, zAbs: 0.81 },
  bPillarX: -0.78,
  headlinerMinY: 1.66,
  headlinerMaxY: 1.71,
  doorCardZAbs: 0.87,
  rearBulkheadX: -0.88,
} as const;

export const COCKPIT_DEFAULT_PITCH_RAD = -0.05;
export const COCKPIT_HARD_BRAKE_PITCH_RAD = -0.09;

/**
 * Vertical shift applied to both the cockpit cabin shell and the 1P cockpit camera eye
 * so taller trucks (utility_pickup) and lower coupes (sport_coupe) preserve identical dash framing.
 */
export function computeCockpitSeatDeltaY(tierId: VehicleTierId): number {
  const baseSeatY = VEHICLE_SPECS.compact_sedan.driverSeatY;
  const spec = VEHICLE_SPECS[tierId] ?? VEHICLE_SPECS.compact_sedan;
  return spec.driverSeatY - baseSeatY;
}

/**
 * Pure geometric clearance helper used by tests to prove:
 * 1) The optical axis from the driver eye clears the binnacle eyebrow even under hard braking.
 * 2) The steering wheel top rim projects below the gauge cluster bottom edge.
 * 3) The gauge canvas and 3D plane aspect match within < 1%.
 */
export function computeCockpitOpticalClearance(pitchRad: number): {
  opticalYAtBinnacleFront: number;
  opticalYAtBinnacleBack: number;
  frontClearanceM: number;
  backClearanceM: number;
  wheelRimTopProjectedAtGaugeM: number;
  wheelToGaugeClearanceM: number;
  gaugeAspectDistortionPct: number;
} {
  const { eyeLocal, binnacle, gauge, wheel } = COCKPIT_METRICS;
  const sinP = Math.sin(pitchRad);
  const opticalYAtBinnacleFront = eyeLocal.y + (binnacle.minX - eyeLocal.x) * sinP;
  const opticalYAtBinnacleBack = eyeLocal.y + (binnacle.maxX - eyeLocal.x) * sinP;
  const frontClearanceM = opticalYAtBinnacleFront - binnacle.maxY;
  const backClearanceM = opticalYAtBinnacleBack - binnacle.maxY;

  const rimTopX = wheel.hubX - wheel.rimRadius * Math.sin(wheel.rotZ);
  const rimTopY = wheel.hubY + wheel.rimRadius * Math.cos(wheel.rotZ);
  const rimSlope = (rimTopY - eyeLocal.y) / (rimTopX - eyeLocal.x);
  const wheelRimTopProjectedAtGaugeM = eyeLocal.y + rimSlope * (gauge.centerX - eyeLocal.x);
  const gaugeBottomY = gauge.centerY - gauge.height * 0.5;
  const wheelToGaugeClearanceM = gaugeBottomY - wheelRimTopProjectedAtGaugeM;

  const canvasAspect = gauge.canvasW / gauge.canvasH;
  const planeAspect = gauge.width / gauge.height;
  const gaugeAspectDistortionPct = (Math.abs(canvasAspect - planeAspect) / canvasAspect) * 100;

  return {
    opticalYAtBinnacleFront,
    opticalYAtBinnacleBack,
    frontClearanceM,
    backClearanceM,
    wheelRimTopProjectedAtGaugeM,
    wheelToGaugeClearanceM,
    gaugeAspectDistortionPct,
  };
}

/**
 * Pure helper computing cockpit hood dimensions and base slope from VEHICLE_SPECS.
 */
export function computeCockpitHoodBounds(tierId: VehicleTierId): {
  hingeX: number;
  hingeY: number;
  length: number;
  width: number;
  height: number;
  baseSlopeZ: number;
} {
  const spec = VEHICLE_SPECS[tierId] ?? VEHICLE_SPECS.compact_sedan;
  const hingeX = spec.windshieldBotX + 0.08;
  const hingeY = spec.beltY - 0.04;
  const length = Math.max(0.85, spec.len * 0.5 - hingeX - 0.04);
  const width = Math.max(1.2, spec.width - 0.08);
  const height = 0.1;
  const baseSlopeZ = Math.atan2(spec.noseY - hingeY, length);
  return { hingeX, hingeY, length, width, height, baseSlopeZ };
}

/**
 * Pure helper mapping windshield zone integrity (0..100) to crack overlay tier (0..3) and opacity.
 */
export function computeWindshieldCrackState(windshieldHp: number): {
  tier: 0 | 1 | 2 | 3;
  opacity: number;
} {
  const hp = Math.max(0, Math.min(100, Number.isFinite(windshieldHp) ? windshieldHp : 100));
  if (hp >= 82) return { tier: 0, opacity: 0 };
  if (hp >= 55) return { tier: 1, opacity: 0.42 + ((82 - hp) / 27) * 0.22 };
  if (hp >= 28) return { tier: 2, opacity: 0.64 + ((55 - hp) / 27) * 0.18 };
  return { tier: 3, opacity: 0.82 + ((28 - hp) / 28) * 0.14 };
}

/**
 * Pure helper mapping CarState to granular cockpit gear display ('P' | 'R' | 'N' | 'D' | 'D1'..'D5').
 * Uses PR 6A `gearIndex` when driving forward, keeping deriveCarGearLabel compatible everywhere else.
 */
export function formatCockpitGearLabel(car: CarState): string {
  const base = deriveCarGearLabel(car);
  if (base !== 'D') return base;
  const gi = car.gearIndex;
  if (typeof gi === 'number' && Number.isFinite(gi) && gi >= 1 && gi <= 5) {
    return `D${Math.round(gi)}`;
  }
  return 'D';
}

/**
 * Pure helper computing cockpit hood pop-up angle from min(front, engine) integrity.
 */
export function computeCockpitHoodPopAngle(frontHp: number, engineHp: number): number {
  const minHp = Math.max(0, Math.min(100, Math.min(frontHp, engineHp)));
  if (minHp >= 60) return 0;
  const dmg = (60 - minHp) / 60;
  return Math.min(0.18, dmg * 0.16);
}

export type CockpitMirrorQuality = 'low' | 'medium' | 'high';

/** Shared wiper pivot lateral offsets along the lower windshield cowl (meters). */
export const WIPER_PIVOTS_Z = [-0.58, 0.06] as const;

/** Shared mirror update interval helper is imported and re-exported from `perfScheduler.ts` (4 high / 6 medium / 0 low). */

/**
 * Pure scheduler for the live 256x64 WebGLRenderTarget rear-view mirror pass.
 * Strictly respects INV-SIM-01 pause freeze once initial/dirty frame is captured.
 */
export function shouldRenderRearMirrorPass(params: {
  quality: CockpitMirrorQuality;
  isFpCar: boolean;
  paused: boolean;
  frameIndex: number;
  dirty: boolean;
  stationary?: boolean;
}): boolean {
  const interval = resolveMirrorUpdateInterval(params.quality);
  if (interval <= 0 || !params.isFpCar) return false;
  if (params.dirty) return true;
  if (params.paused || params.stationary) return false;
  const safeFrame = Math.max(0, Math.floor(params.frameIndex));
  return safeFrame % interval === 0;
}

/**
 * Deterministic wiper oscillation state driven purely by simTime (freezes when paused).
 */
export function computeWiperSweepState(
  weatherKind: WeatherKind,
  simTime: number,
): {
  isWet: boolean;
  isStorm: boolean;
  angle: number;
  sweepDirection: number;
  rainIntensity: number;
} {
  const isWet = weatherKind === 'rain' || weatherKind === 'storm';
  const isStorm = weatherKind === 'storm';
  if (!isWet) {
    return {
      isWet: false,
      isStorm: false,
      angle: 0.04,
      sweepDirection: 0,
      rainIntensity: 0,
    };
  }
  const speed = isStorm ? 4.4 : 2.6;
  const phase = simTime * speed;
  const angle = 0.04 + (0.5 - 0.5 * Math.cos(phase)) * 1.08;
  const sweepDirection = Math.sin(phase) >= 0 ? 1 : -1;
  return {
    isWet: true,
    isStorm,
    angle,
    sweepDirection,
    rainIntensity: isStorm ? 0.94 : 0.64,
  };
}

/**
 * CPU mirror of the windshield raindrop shader's dual-wiper clear-arc mask.
 * Returns droplet retention factor in [0.08..1.0] for UV coordinates (u, v) in [0..1].
 */
export function computeWiperClearMask(
  u: number,
  v: number,
  wiperAngle: number,
  rainIntensity: number,
): number {
  const clampedIntensity = Math.max(0, Math.min(1, rainIntensity));
  if (clampedIntensity <= 0.01) return 0;

  const px = (u - 0.5) * COCKPIT_METRICS.windshield.width;
  const py = (v - 0.5) * COCKPIT_METRICS.windshield.height;
  const pivotBaseY = -COCKPIT_METRICS.windshield.height * 0.5 + 0.015;
  const minR = 0.09;
  const maxR = 0.56;
  let cleared = 0;

  for (const pivotZ of WIPER_PIVOTS_Z) {
    const dx = px - pivotZ;
    const dy = py - pivotBaseY;
    const dist = Math.hypot(dx, dy);
    if (dist < minR || dist > maxR) continue;
    const radialFade =
      Math.min(1, Math.max(0, (dist - minR) / 0.04)) *
      Math.min(1, Math.max(0, (maxR - dist) / 0.05));
    const ang = Math.atan2(Math.max(0, dy), dx);
    // Blade rests near 0.04 rad (+X/+Z side) and sweeps smoothly through wiperAngle up to 1.12 rad
    if (dy >= 0 && ang >= 0.0 && ang <= wiperAngle + 0.03) {
      const distBehind = Math.max(0, wiperAngle - ang);
      // Freshly cleared directly behind blade, gradually regrowing with rain intensity
      const regrowth = Math.min(1, distBehind * (0.35 + clampedIntensity * 0.42));
      const arcClear = radialFade * (1 - regrowth * 0.62);
      if (arcClear > cleared) cleared = arcClear;
    }
  }

  return Math.max(0.08, Math.min(1, 1 - cleared * 0.92));
}

// safeCreateCanvas & createMulberry32 imported from ./mathUtils

/**
 * Creates a custom GLSL windshield raindrop bead + rivulet ShaderMaterial
 * with dual-wiper angular clear-arc masking driven purely by simTime.
 */
function createWindshieldRainShaderMaterial() {
  const uniforms = {
    uTime: { value: 0 },
    uWiperAngle: { value: 0.04 },
    uRainIntensity: { value: 0 },
    uCarSpeed: { value: 0 },
    uSkyHorizon: { value: new THREE.Color(0xb8d4f0) },
    uLightsOn: { value: 0 },
    uGlassSize: {
      value: new THREE.Vector2(
        COCKPIT_METRICS.windshield.width,
        COCKPIT_METRICS.windshield.height,
      ),
    },
    uPivotsZ: { value: new THREE.Vector2(WIPER_PIVOTS_Z[0], WIPER_PIVOTS_Z[1]) },
  };
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    fog: false,
    uniforms,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uWiperAngle;
      uniform float uRainIntensity;
      uniform float uCarSpeed;
      uniform vec3 uSkyHorizon;
      uniform float uLightsOn;
      uniform vec2 uGlassSize;
      uniform vec2 uPivotsZ;
      varying vec2 vUv;

      float hash21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }

      // Single raindrop bead layer returning vec2(beadMask, specularRefraction)
      vec2 dropletLayer(vec2 uv, float scale, float driftSpeed, float seedShift) {
        vec2 gv = uv * scale;
        gv.y += uTime * driftSpeed;
        vec2 id = floor(gv);
        vec2 f = fract(gv) - 0.5;
        float rnd = hash21(id + seedShift);
        if (rnd < 0.34) return vec2(0.0);

        float phase = fract(uTime * 0.25 + rnd * 6.2831);
        float px = (rnd - 0.5) * 0.52;
        float py = (fract(rnd * 17.3) - 0.5) * 0.44 - phase * 0.14;
        vec2 d = f - vec2(px, py);
        // Teardrop elongation scaled slightly downward by airflow speed
        float stretch = 1.28 + min(0.8, abs(uCarSpeed) * 0.08);
        d.y /= stretch;
        float r = 0.07 + fract(rnd * 31.7) * 0.075;
        float dist = length(d);
        float body = smoothstep(r, r * 0.35, dist);
        // Bright caustic meniscus at bottom edge + subtle dark rim at top
        float glint = smoothstep(r * 0.45, 0.0, length(d - vec2(-r * 0.16, -r * 0.34)));
        return vec2(body, glint);
      }

      // Thin trailing rivulet streak
      float rivuletLayer(vec2 uv, float scale, float speed) {
        vec2 gv = vec2(uv.x * scale, uv.y * scale * 0.34 + uTime * speed);
        vec2 id = floor(gv);
        vec2 f = fract(gv) - 0.5;
        float rnd = hash21(id + 19.7);
        if (rnd < 0.68) return 0.0;
        float wobble = sin((uv.y * 28.0) + rnd * 18.0) * 0.07;
        float dx = abs(f.x - (rnd - 0.5) * 0.45 - wobble);
        float line = smoothstep(0.042, 0.008, dx);
        float tip = smoothstep(0.18, 0.48, f.y) * smoothstep(0.54, 0.42, f.y);
        return line * (0.28 + tip * 0.72);
      }

      float wiperRetention(vec2 uv) {
        vec2 p = (uv - 0.5) * uGlassSize;
        float pivotY = -uGlassSize.y * 0.5 + 0.015;
        float cleared = 0.0;
        for (int i = 0; i < 2; i++) {
          float pz = i == 0 ? uPivotsZ.x : uPivotsZ.y;
          vec2 d = p - vec2(pz, pivotY);
          float dist = length(d);
          float radMask = smoothstep(0.07, 0.11, dist) * smoothstep(0.58, 0.52, dist);
          if (radMask > 0.001 && d.y >= 0.0) {
            float ang = atan(d.y, d.x);
            float inside = smoothstep(-0.01, 0.02, ang) * smoothstep(uWiperAngle + 0.04, uWiperAngle - 0.015, ang);
            float distBehind = max(0.0, uWiperAngle - ang);
            float regrowth = clamp(distBehind * (0.35 + uRainIntensity * 0.42), 0.0, 1.0);
            float c = radMask * inside * (1.0 - regrowth * 0.62);
            cleared = max(cleared, c);
          }
        }
        return clamp(1.0 - cleared * 0.92, 0.08, 1.0);
      }

      void main() {
        if (uRainIntensity <= 0.01) discard;
        float speedFactor = 1.0 + min(1.5, abs(uCarSpeed) * 0.14);
        vec2 aspectUv = vec2(vUv.x * 2.0, vUv.y);
        vec2 layerA = dropletLayer(aspectUv, 14.0, 0.18 * speedFactor, 1.3);
        vec2 layerB = dropletLayer(aspectUv, 24.0, 0.30 * speedFactor, 7.9);
        float riv = rivuletLayer(aspectUv, 11.0, 0.24 * speedFactor);

        float retention = wiperRetention(vUv);
        float beads = clamp(layerA.x * 0.85 + layerB.x * 0.72 + riv * 0.65, 0.0, 1.0);
        float glints = clamp(layerA.y + layerB.y * 0.85 + riv * 0.35, 0.0, 1.0);
        float alpha = (beads * 0.36 + glints * 0.42) * uRainIntensity * retention;

        // Subtle wiped-edge meniscus sheen along outer arc
        float haze = (1.0 - retention) * 0.035 * uRainIntensity;
        vec3 baseTint = mix(vec3(0.76, 0.87, 0.98), uSkyHorizon + vec3(0.18, 0.22, 0.28), 0.48);
        vec3 glintTint = mix(vec3(0.92, 0.96, 1.0), vec3(1.0, 0.95, 0.84), uLightsOn * 0.22);
        vec3 col = mix(baseTint, glintTint, glints);
        float finalAlpha = clamp(alpha + haze, 0.0, 0.78);
        if (finalAlpha < 0.008) discard;
        gl_FragColor = vec4(col, finalAlpha);
      }
    `,
  });
  return { material, uniforms };
}

/**
 * Draws progressive 3-tier spiderweb windshield cracks anchored on the upper-right passenger side
 * so moderate damage stays readable without blinding the driver's center sightline.
 */
function drawWindshieldCracks(ctx: CanvasRenderingContext2D, tier: 0 | 1 | 2 | 3): void {
  const w = ctx.canvas.width;
  const h = ctx.canvas.height;
  ctx.clearRect(0, 0, w, h);
  if (tier === 0) return;

  const cx = w * 0.72;
  const cy = h * 0.34;
  const rand = createMulberry32(77310 + tier * 13);

  const drawRing = (radius: number, segs: number, jitter: number, alpha: number, lw: number) => {
    const ringPts: Array<[number, number]> = [];
    for (let i = 0; i <= segs; i += 1) {
      const a = (i / segs) * Math.PI * 2;
      const r = radius + (rand() - 0.5) * jitter;
      ringPts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r * 0.78]);
    }
    ctx.strokeStyle = `rgba(15, 23, 42, ${(alpha * 0.75).toFixed(3)})`;
    ctx.lineWidth = lw + 0.6;
    ctx.beginPath();
    ctx.moveTo(ringPts[0]![0], ringPts[0]![1]);
    for (let i = 1; i < ringPts.length; i += 1) ctx.lineTo(ringPts[i]![0], ringPts[i]![1]);
    ctx.stroke();

    ctx.strokeStyle = `rgba(196, 214, 232, ${alpha.toFixed(3)})`;
    ctx.lineWidth = lw;
    ctx.beginPath();
    ctx.moveTo(ringPts[0]![0], ringPts[0]![1]);
    for (let i = 1; i < ringPts.length; i += 1) ctx.lineTo(ringPts[i]![0], ringPts[i]![1]);
    ctx.stroke();
  };

  // Subtle etched impact chip core (translucent frosted glass, never stark blinding white!)
  ctx.fillStyle = 'rgba(186, 206, 226, 0.36)';
  ctx.beginPath();
  ctx.arc(cx, cy, tier >= 3 ? 3.8 : 2.8, 0, Math.PI * 2);
  ctx.fill();

  const spokeCount = tier === 1 ? 6 : tier === 2 ? 10 : 13;
  const maxReach = tier === 1 ? 40 : tier === 2 ? 98 : 210;

  for (let i = 0; i < spokeCount; i += 1) {
    const baseAngle = (i / spokeCount) * Math.PI * 2 + (rand() - 0.5) * 0.25;
    const reach = maxReach * (0.55 + rand() * 0.52);
    const steps = tier === 1 ? 3 : tier === 2 ? 5 : 8;
    let px = cx;
    let py = cy;

    // Subtle dark glass refraction shadow
    ctx.strokeStyle = `rgba(15, 23, 42, ${tier >= 3 ? 0.36 : 0.24})`;
    ctx.lineWidth = tier >= 3 ? 1.8 : 1.3;
    ctx.beginPath();
    ctx.moveTo(px, py);
    const pts: Array<[number, number]> = [];
    for (let s = 1; s <= steps; s += 1) {
      const frac = s / steps;
      const ang = baseAngle + (rand() - 0.5) * 0.28;
      const stepR = reach * frac;
      px = cx + Math.cos(ang) * stepR;
      py = cy + Math.sin(ang) * stepR * 0.82;
      pts.push([px, py]);
      ctx.lineTo(px, py);
    }
    ctx.stroke();

    // Gentle low-opacity frosted specular edge (eliminates harsh cartoon-white night web!)
    ctx.strokeStyle = `rgba(196, 214, 232, ${tier === 1 ? 0.30 : tier === 2 ? 0.38 : 0.44})`;
    ctx.lineWidth = tier >= 3 ? 1.0 : 0.8;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    for (const [qx, qy] of pts) {
      ctx.lineTo(qx, qy);
    }
    ctx.stroke();
  }

  drawRing(16, 12, 5, 0.36, 0.9);
  if (tier >= 2) {
    drawRing(38, 16, 9, 0.30, 0.8);
    drawRing(68, 18, 14, 0.24, 0.72);
  }
  if (tier >= 3) {
    drawRing(104, 22, 18, 0.26, 0.75);
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.28)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(cx - 48, cy - 12);
    ctx.lineTo(w * 0.46, h * 0.28);
    ctx.lineTo(w * 0.28, h * 0.44);
    ctx.lineTo(w * 0.14, h * 0.36);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(196, 214, 232, 0.32)';
    ctx.lineWidth = 0.85;
    ctx.beginPath();
    ctx.moveTo(cx - 48, cy - 12);
    ctx.lineTo(w * 0.46, h * 0.28);
    ctx.lineTo(w * 0.28, h * 0.44);
    ctx.lineTo(w * 0.14, h * 0.36);
    ctx.stroke();
  }
}

function hexToCss(hex: number): string {
  return `#${(hex & 0xffffff).toString(16).padStart(6, '0')}`;
}

function blendHexColor(hex: number, floorRgb: [number, number, number], minWeight: number): string {
  const r = (hex >> 16) & 255;
  const g = (hex >> 8) & 255;
  const b = hex & 255;
  const nr = Math.round(r * (1 - minWeight) + floorRgb[0] * minWeight);
  const ng = Math.round(g * (1 - minWeight) + floorRgb[1] * minWeight);
  const nb = Math.round(b * (1 - minWeight) + floorRgb[2] * minWeight);
  return `rgb(${nr}, ${ng}, ${nb})`;
}

/**
 * Enhanced dynamic fallback rear-view mirror synced to SkyMood, nightFactor, heading, and weather.
 * Ensures the mirror NEVER collapses into matte black on 'low' quality or headless environments.
 */
function drawRearViewMirror(
  ctx: CanvasRenderingContext2D,
  skyZenithHex: number,
  skyHorizonHex: number,
  lightsOnFactor: number,
  hasTrafficBehind: boolean,
  headingRad = 0,
  weatherKind: WeatherKind = 'clear',
): void {
  const w = ctx.canvas.width;
  const h = ctx.canvas.height;
  ctx.clearRect(0, 0, w, h);

  const nightMix = Math.max(0, Math.min(1, lightsOnFactor));
  const isWet = weatherKind === 'rain' || weatherKind === 'storm';

  // Reflected sky + horizon gradient with night ambient floor so glass stays readable
  const skyGrad = ctx.createLinearGradient(0, 0, 0, h * 0.62);
  skyGrad.addColorStop(
    0,
    nightMix > 0.35
      ? blendHexColor(skyZenithHex, [34, 48, 72], nightMix * 0.62)
      : hexToCss(skyZenithHex),
  );
  skyGrad.addColorStop(
    1,
    nightMix > 0.35
      ? blendHexColor(skyHorizonHex, [76, 98, 128], nightMix * 0.65)
      : hexToCss(skyHorizonHex),
  );
  ctx.fillStyle = skyGrad;
  ctx.fillRect(0, 0, w, h);

  // Subtle horizon glow band shifted gently with car heading
  const sunShift = Math.sin(headingRad) * w * 0.22;
  const glowGrad = ctx.createRadialGradient(
    w * 0.5 + sunShift,
    h * 0.52,
    4,
    w * 0.5 + sunShift,
    h * 0.52,
    w * 0.38,
  );
  glowGrad.addColorStop(
    0,
    nightMix > 0.5
      ? 'rgba(130, 168, 224, 0.30)'
      : 'rgba(255, 240, 210, 0.36)',
  );
  glowGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = glowGrad;
  ctx.fillRect(0, 0, w, h * 0.64);

  // Subtle asphalt strip fading behind horizon with wet-road sky tint
  const roadGrad = ctx.createLinearGradient(0, h * 0.54, 0, h);
  roadGrad.addColorStop(
    0,
    nightMix > 0.5 ? (isWet ? '#33445c' : '#2a3548') : '#5d6b7f',
  );
  roadGrad.addColorStop(
    1,
    nightMix > 0.5 ? (isWet ? '#1d2738' : '#18202e') : '#323c4a',
  );
  ctx.fillStyle = roadGrad;
  ctx.fillRect(0, h * 0.54, w, h * 0.46);

  // Faint roadside streetlight bokeh orbs gliding by heading at night/overcast
  if (nightMix > 0.25 || isWet) {
    const phaseOffset = (((headingRad / (Math.PI * 2)) % 1) + 1) % 1;
    for (let i = 0; i < 4; i += 1) {
      const lx = ((i * 0.28 + phaseOffset * 0.6) % 0.88 + 0.06) * w;
      const ly = h * (0.48 + (i % 2) * 0.06);
      const orb = ctx.createRadialGradient(lx, ly, 0.5, lx, ly, 7);
      orb.addColorStop(0, `rgba(255, 220, 152, ${(0.28 + nightMix * 0.42).toFixed(2)})`);
      orb.addColorStop(1, 'rgba(255, 196, 120, 0)');
      ctx.fillStyle = orb;
      ctx.beginPath();
      ctx.arc(lx, ly, 7, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Faint center dashed lane hint converging toward horizon
  ctx.fillStyle = nightMix > 0.5 ? 'rgba(218, 228, 240, 0.42)' : 'rgba(236, 242, 248, 0.52)';
  ctx.fillRect(w * 0.49, h * 0.62, w * 0.02, h * 0.14);
  ctx.fillRect(w * 0.485, h * 0.82, w * 0.03, h * 0.14);

  // Interior rear C-pillar silhouette framing left & right edges of reflection
  ctx.fillStyle = 'rgba(18, 24, 34, 0.62)';
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(w * 0.10, 0);
  ctx.lineTo(w * 0.04, h);
  ctx.lineTo(0, h);
  ctx.closePath();
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(w, 0);
  ctx.lineTo(w * 0.90, 0);
  ctx.lineTo(w * 0.96, h);
  ctx.lineTo(w, h);
  ctx.closePath();
  ctx.fill();

  // Rear headrest silhouettes subtly tucked along bottom
  ctx.fillStyle = 'rgba(22, 28, 38, 0.72)';
  ctx.beginPath();
  ctx.roundRect(w * 0.16, h * 0.78, w * 0.14, h * 0.24, 6);
  ctx.roundRect(w * 0.70, h * 0.78, w * 0.14, h * 0.24, 6);
  ctx.fill();

  // Twin subtle trailing headlight dots when traffic car is behind
  if (hasTrafficBehind) {
    const glowAlpha = 0.64 + nightMix * 0.30;
    for (const gx of [w * 0.42, w * 0.56]) {
      const hg = ctx.createRadialGradient(gx, h * 0.66, 0.5, gx, h * 0.66, 13);
      hg.addColorStop(0, `rgba(255, 248, 224, ${glowAlpha.toFixed(2)})`);
      hg.addColorStop(0.42, `rgba(253, 224, 150, ${(glowAlpha * 0.45).toFixed(2)})`);
      hg.addColorStop(1, 'rgba(253, 224, 150, 0)');
      ctx.fillStyle = hg;
      ctx.beginPath();
      ctx.arc(gx, h * 0.66, 13, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Soft diagonal mirror sheen
  const sheen = ctx.createLinearGradient(0, 0, w * 0.75, h);
  sheen.addColorStop(0, 'rgba(255, 255, 255, 0.13)');
  sheen.addColorStop(0.45, 'rgba(255, 255, 255, 0.04)');
  sheen.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = sheen;
  ctx.fillRect(0, 0, w, h);
}

function drawInfotainmentScreen(
  ctx: CanvasRenderingContext2D,
  clockText: string,
  cityName: string,
  weatherKind: WeatherKind,
  radioPlaying = false,
  eqStep = 0,
): void {
  const w = ctx.canvas.width;
  const h = ctx.canvas.height;
  ctx.fillStyle = '#0a101d';
  ctx.fillRect(0, 0, w, h);

  // Subtle top bar accent
  ctx.fillStyle = '#131d31';
  ctx.fillRect(0, 0, w, 30);
  ctx.fillStyle = '#94a3b8';
  ctx.font = 'bold 15px monospace';
  ctx.textAlign = 'left';
  ctx.fillText(clockText, 12, 20);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#64748b';
  ctx.font = 'bold 13px sans-serif';
  const weatherLabel =
    weatherKind === 'storm'
      ? 'TEMP.'
      : weatherKind === 'rain'
        ? 'CHUVA'
        : weatherKind === 'overcast'
          ? 'NUBL.'
          : 'LIMPO';
  ctx.fillText(`${weatherLabel} 22°C`, w - 12, 20);

  // Center navigation / city pill
  ctx.fillStyle = '#e2e8f0';
  ctx.font = 'bold 19px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(cityName, w * 0.5, 68);

  // Subtle audio bar & divider
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(16, 86);
  ctx.lineTo(w - 16, 86);
  ctx.stroke();

  ctx.fillStyle = radioPlaying ? '#e8b25c' : '#38bdf8';
  ctx.fillRect(18, 102, radioPlaying ? 104 : 54, 4);
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(radioPlaying ? 122 : 72, 102, w - (radioPlaying ? 140 : 90), 4);
  ctx.fillStyle = radioPlaying ? '#f4e7ce' : '#64748b';
  ctx.font = '12px sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('FM 98.7 • RÁDIO AURORA', 18, 120);

  if (radioPlaying) {
    // 7 subtle animated amber/cream equalizer bars frozen strictly when simTime pauses (INV-SIM-01)
    const barCount = 7;
    const baseX = 190;
    const baseY = 122;
    for (let i = 0; i < barCount; i += 1) {
      const wave = 0.5 + 0.5 * Math.sin(eqStep * 0.92 + i * 1.18 + Math.cos(eqStep * 0.43 + i * 0.7));
      const barH = 3 + Math.round(wave * 11);
      ctx.fillStyle = i % 2 === 0 ? '#e8b25c' : '#f4e7ce';
      ctx.fillRect(baseX + i * 7, baseY - barH, 4, barH);
    }
  }
}

function drawGaugeCluster(
  ctx: CanvasRenderingContext2D,
  car: CarState,
  fuel: number,
  health: number,
  simTime: number,
): void {
  const w = ctx.canvas.width; // 512
  const h = ctx.canvas.height; // 208
  const kmh = Math.round(Math.abs(car.speed) * 6.5);
  const gear = deriveCarGearLabel(car);
  const gearDisplay = formatCockpitGearLabel(car);
  const speedRatio = Math.max(0, Math.min(1, Math.abs(car.speed) / 11.4));
  // Live PR 6A RPM telemetry (fallback to simulated curve only if telemetry absent)
  const rpmRatio =
    typeof car.rpmNormalized === 'number' && Number.isFinite(car.rpmNormalized)
      ? Math.max(0.06, Math.min(1.0, car.rpmNormalized))
      : gear === 'P' || gear === 'N'
        ? 0.11 + Math.sin(simTime * 11) * 0.01
        : Math.max(0.16, Math.min(0.95, 0.18 + ((speedRatio * 3.2) % 1) * 0.52 + speedRatio * 0.25));

  // Crisp dark obsidian cluster backing (kept below bloom threshold 1.48!)
  const bgGrad = ctx.createRadialGradient(w * 0.5, h * 0.55, 16, w * 0.5, h * 0.55, w * 0.56);
  bgGrad.addColorStop(0, '#0f172a');
  bgGrad.addColorStop(1, '#06090f');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, w, h);

  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 3;
  ctx.strokeRect(2, 2, w - 4, h - 4);

  // --- Left: Analog-style RPM Arc (center 114, 118, r=70) ---
  const rpmCx = 112;
  const rpmCy = 118;
  const rpmR = 68;
  const startA = Math.PI * 0.78;
  const endA = Math.PI * 2.22;
  const totalSweep = endA - startA;

  // Track arc
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 10;
  ctx.lineCap = 'butt';
  ctx.beginPath();
  ctx.arc(rpmCx, rpmCy, rpmR, startA, endA);
  ctx.stroke();

  // Redline zone (6k..7k)
  ctx.strokeStyle = '#7f1d1d';
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.arc(rpmCx, rpmCy, rpmR, startA + totalSweep * 0.82, endA);
  ctx.stroke();

  // Active RPM sweep
  const activeEnd = startA + totalSweep * rpmRatio;
  ctx.strokeStyle = rpmRatio > 0.82 ? '#ef4444' : '#38bdf8';
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.arc(rpmCx, rpmCy, rpmR, startA, activeEnd);
  ctx.stroke();

  // Radial ticks & numbers 0..7
  ctx.font = 'bold 12px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let i = 0; i <= 7; i += 1) {
    const a = startA + (i / 7) * totalSweep;
    const isRed = i >= 6;
    ctx.strokeStyle = isRed ? '#f87171' : '#94a3b8';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(rpmCx + Math.cos(a) * (rpmR - 11), rpmCy + Math.sin(a) * (rpmR - 11));
    ctx.lineTo(rpmCx + Math.cos(a) * (rpmR + 2), rpmCy + Math.sin(a) * (rpmR + 2));
    ctx.stroke();

    ctx.fillStyle = isRed ? '#fca5a5' : '#94a3b8';
    ctx.fillText(
      String(i),
      rpmCx + Math.cos(a) * (rpmR - 23),
      rpmCy + Math.sin(a) * (rpmR - 23),
    );
  }

  // Needle
  ctx.strokeStyle = '#f8fafc';
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(rpmCx, rpmCy);
  ctx.lineTo(rpmCx + Math.cos(activeEnd) * (rpmR - 14), rpmCy + Math.sin(activeEnd) * (rpmR - 14));
  ctx.stroke();
  ctx.fillStyle = '#334155';
  ctx.beginPath();
  ctx.arc(rpmCx, rpmCy, 8, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#64748b';
  ctx.font = 'bold 11px sans-serif';
  ctx.fillText('RPM ×1000', rpmCx, rpmCy + 42);

  // --- Center: Digital Speedometer + Synced Gear Pill ---
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'center';
  ctx.fillStyle = '#e2e8f0';
  ctx.font = 'bold 64px monospace';
  ctx.fillText(String(kmh), w * 0.5, 114);

  ctx.fillStyle = '#94a3b8';
  ctx.font = 'bold 14px sans-serif';
  ctx.fillText('KM/H', w * 0.5, 134);

  // Gear pill (shows live PR 6A D1..D5 / R / N / P!)
  const gearColor =
    gear === 'R' ? '#f97316' : gear === 'D' ? '#22c55e' : gear === 'P' ? '#38bdf8' : '#cbd5e1';
  const pillW = gearDisplay.length > 1 ? 64 : 52;
  ctx.fillStyle = '#1e293b';
  ctx.beginPath();
  ctx.roundRect(w * 0.5 - pillW * 0.5, 146, pillW, 34, 8);
  ctx.fill();
  ctx.strokeStyle = gearColor;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = gearColor;
  ctx.font = gearDisplay.length > 1 ? 'bold 21px sans-serif' : 'bold 24px sans-serif';
  ctx.fillText(gearDisplay, w * 0.5, 171);

  // --- Right: Fuel (F) & Engine/Car Health (HP) Curved Arcs ---
  const rightCx = 400;
  const rightCy = 118;
  const fPct = Math.max(0, Math.min(1, fuel / 100));
  const hPct = Math.max(0, Math.min(1, health / 100));

  // Fuel outer arc (left half of right dial)
  const fStart = Math.PI * 0.72;
  const fEnd = Math.PI * 1.44;
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 10;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(rightCx, rightCy, 66, fStart, fEnd);
  ctx.stroke();
  ctx.strokeStyle = fPct < 0.2 ? '#ef4444' : '#38bdf8';
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.arc(rightCx, rightCy, 66, fStart, fStart + (fEnd - fStart) * fPct);
  ctx.stroke();

  // HP outer arc (right half of right dial)
  const hEnd = Math.PI * 0.28;
  const hStart = -Math.PI * 0.44;
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.arc(rightCx, rightCy, 66, hStart, hEnd);
  ctx.stroke();
  ctx.strokeStyle = hPct < 0.35 ? '#ef4444' : hPct < 0.6 ? '#f59e0b' : '#22c55e';
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.arc(rightCx, rightCy, 66, hEnd - (hEnd - hStart) * hPct, hEnd);
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.fillStyle = fPct < 0.2 ? '#fca5a5' : '#93c5fd';
  ctx.font = 'bold 14px sans-serif';
  ctx.fillText(`F`, rightCx - 28, rightCy - 8);
  ctx.fillStyle = '#cbd5e1';
  ctx.font = 'bold 16px monospace';
  ctx.fillText(`${Math.round(fPct * 100)}%`, rightCx - 28, rightCy + 14);

  ctx.fillStyle = hPct < 0.35 ? '#fca5a5' : hPct < 0.6 ? '#fcd34d' : '#86efac';
  ctx.font = 'bold 14px sans-serif';
  ctx.fillText(`HP`, rightCx + 28, rightCy - 8);
  ctx.fillStyle = '#cbd5e1';
  ctx.font = 'bold 16px monospace';
  ctx.fillText(`${Math.round(hPct * 100)}%`, rightCx + 28, rightCy + 14);

  // Subtle divider line
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(rightCx, rightCy - 28);
  ctx.lineTo(rightCx, rightCy + 28);
  ctx.stroke();

  // --- Top Warning & Status Icon Bar ---
  const blinkOn = Math.floor(simTime * 3.0) % 2 === 0;
  const turningLeft = car.steeringAngle < -0.22 && blinkOn;
  const turningRight = car.steeringAngle > 0.22 && blinkOn;

  // Turn arrows
  ctx.fillStyle = turningLeft ? '#22c55e' : '#1e293b';
  ctx.beginPath();
  ctx.moveTo(192, 26);
  ctx.lineTo(206, 17);
  ctx.lineTo(206, 35);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = turningRight ? '#22c55e' : '#1e293b';
  ctx.beginPath();
  ctx.moveTo(320, 26);
  ctx.lineTo(306, 17);
  ctx.lineTo(306, 35);
  ctx.closePath();
  ctx.fill();

  // Dipped-beam headlight icon
  ctx.fillStyle = car.headlightsOn ? '#fde047' : '#334155';
  ctx.beginPath();
  ctx.arc(228, 26, 6, -Math.PI * 0.5, Math.PI * 0.5);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = car.headlightsOn ? '#fde047' : '#334155';
  ctx.lineWidth = 2;
  for (const dy of [-4, 0, 4]) {
    ctx.beginPath();
    ctx.moveTo(222, 26 + dy);
    ctx.lineTo(214, 28 + dy);
    ctx.stroke();
  }

  // Handbrake (P) icon
  const hbOn = Boolean(car.handbrakeActive) || !car.inCar;
  ctx.strokeStyle = hbOn ? '#ef4444' : '#334155';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(256, 26, 9, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = hbOn ? '#ef4444' : '#334155';
  ctx.font = 'bold 11px sans-serif';
  ctx.fillText('P', 256, 30);

  // Seatbelt icon
  ctx.strokeStyle = car.seatbeltFastened ? '#22c55e' : '#ef4444';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.arc(284, 21, 3.6, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(278, 34);
  ctx.lineTo(290, 24);
  ctx.stroke();

  // Check-engine silhouette (amber when engine < 55 or health < 45)
  const engWarn = (car.damageZones?.engine ?? health) < 55 || health < 45;
  ctx.fillStyle = engWarn ? '#f59e0b' : '#1e293b';
  ctx.beginPath();
  ctx.roundRect(w * 0.5 - 12, 42, 24, 12, 2);
  ctx.fill();
  ctx.fillRect(w * 0.5 - 16, 45, 4, 6);
  ctx.fillRect(w * 0.5 + 12, 45, 4, 6);
  ctx.fillRect(w * 0.5 - 5, 39, 10, 3);

  // Coolant temperature indicator (live PR 6A engineTemp °C!)
  const engTemp = typeof car.engineTemp === 'number' && Number.isFinite(car.engineTemp) ? car.engineTemp : 86;
  const tempWarn = engTemp >= 108 ? '#ef4444' : engTemp >= 98 ? '#f59e0b' : '#38bdf8';
  ctx.fillStyle = '#475569';
  ctx.font = 'bold 10px monospace';
  ctx.textAlign = 'left';
  ctx.fillText(`${Math.round(engTemp)}°`, 34, 192);
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(62, 184, 72, 6);
  ctx.fillStyle = tempWarn;
  ctx.fillRect(62, 184, Math.max(4, Math.min(72, ((engTemp - 50) / 70) * 72)), 6);

  // TPMS low tire-pressure warning indicator driven by tireHealth[4]
  const lowTire = car.tireHealth ? car.tireHealth.some((hp) => hp < 40) : false;
  if (lowTire) {
    ctx.strokeStyle = blinkOn ? '#f59e0b' : '#92400e';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(460, 182, 8, 0.25 * Math.PI, 0.75 * Math.PI, true);
    ctx.stroke();
    ctx.fillStyle = blinkOn ? '#f59e0b' : '#92400e';
    ctx.font = 'bold 10px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('!', 460, 185);
  }
}

function makeStrut(
  a: THREE.Vector3,
  b: THREE.Vector3,
  widthX: number,
  depthZ: number,
  material: THREE.Material,
  geos: THREE.BufferGeometry[],
): THREE.Mesh {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = dir.length();
  const geo = new THREE.BoxGeometry(widthX, len, depthZ);
  geos.push(geo);
  const mesh = new THREE.Mesh(geo, material);
  mesh.position.addVectors(a, b).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  return mesh;
}

export interface CockpitUpdateOptions {
  appearance?: PlayerAppearance;
  lightsOnFactor?: number;
  skyZenithHex?: number;
  skyHorizonHex?: number;
  cityName?: string;
  clockText?: string;
  hasTrafficBehind?: boolean;
  isPortrait?: boolean;
  radioPlaying?: boolean;
}

/**
 * Dedicated Steam-quality 3D First-Person Car Cockpit Rig mounted onto the player's car.
 * Visible EXCLUSIVELY when `inCar === true && mode === 'first_person'`.
 */
export interface CarCockpitRig3D {
  root: THREE.Group;
  cabinGroup: THREE.Group;
  steeringWheel: THREE.Group;
  hoodPivot: THREE.Group;
  binnacleRoofY: number;
  setHoodColor: (colorHex: number) => void;
  setVehicleTier: (tierId: VehicleTierId, colorHex: number) => void;
  setLiveMirrorTexture: (texture: THREE.Texture | null) => void;
  isUsingLiveMirror: () => boolean;
  setRadioPlaying: (enabled: boolean) => void;
  getInfotainmentState: () => { radioPlaying: boolean; lastInfoKey: string };
  getWiperState: () => { angle: number; rainIntensity: number; time: number };
  getSeatDeltaY: () => number;
  getArmContinuityState: () => {
    leftGapM: number;
    rightGapM: number;
    leftSleeveLengthM: number;
    rightSleeveLengthM: number;
    rightCuffScaleX: number;
    watchStrapRadius: number;
    wristRadialSegments: number;
  };
  update: (
    car: CarState,
    carFuel: number,
    carHealth: number,
    weatherKind: WeatherKind,
    simTime: number,
    visible: boolean,
    opts?: CockpitUpdateOptions,
  ) => void;
  dispose: () => void;
}

export function createCarCockpitRig3D(): CarCockpitRig3D {
  const root = new THREE.Group();
  root.visible = false;

  const cabinGroup = new THREE.Group();
  root.add(cabinGroup);

  const ownedGeos: THREE.BufferGeometry[] = [];
  const ownedMats: THREE.Material[] = [];
  const ownedTexs: THREE.Texture[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    ownedGeos.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    ownedMats.push(m);
    return m;
  };
  const trackTex = <T extends THREE.Texture | null>(t: T): T => {
    if (t) ownedTexs.push(t);
    return t;
  };

  // --- Layered satin-graphite interior PBR materials (subtle slate-blue dome fill replaces PointLight) ---
  const dashMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x343d4b,
      emissive: new THREE.Color(0x131d2d),
      emissiveIntensity: 0.14,
      roughness: 0.68,
      metalness: 0.1,
    }),
  );
  const cowlMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x252c38,
      emissive: new THREE.Color(0x101724),
      emissiveIntensity: 0.1,
      roughness: 0.78,
      metalness: 0.08,
    }),
  );
  const stitchMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x6b7c93, roughness: 0.74, metalness: 0.12 }),
  );
  const trimMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x526277, roughness: 0.36, metalness: 0.58 }),
  );
  const chromeMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xd8e1eb, roughness: 0.22, metalness: 0.8 }),
  );
  // Satin brushed aluminum prevents bloom glare bars on door handles/latches near streetlamps
  const brushedTrimMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x7c8a9e,
      roughness: 0.48,
      metalness: 0.45,
      envMapIntensity: 0.35,
    }),
  );
  const pillarMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x364152,
      emissive: new THREE.Color(0x101622),
      emissiveIntensity: 0.34,
      roughness: 0.74,
      metalness: 0.06,
    }),
  );
  const headlinerMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x3a4454,
      emissive: new THREE.Color(0x151c29),
      emissiveIntensity: 0.42,
      roughness: 0.88,
      metalness: 0.03,
    }),
  );
  const doorCardMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x2b3340,
      emissive: new THREE.Color(0x111a28),
      emissiveIntensity: 0.14,
      roughness: 0.72,
      metalness: 0.08,
    }),
  );
  const leatherMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x282f3b,
      emissive: new THREE.Color(0x111927),
      emissiveIntensity: 0.12,
      roughness: 0.52,
      metalness: 0.16,
    }),
  );
  const seatMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x2d3644,
      emissive: new THREE.Color(0x101724),
      emissiveIntensity: 0.14,
      roughness: 0.84,
      metalness: 0.03,
    }),
  );
  const markerMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xdc2626,
      roughness: 0.55,
      metalness: 0.08,
    }),
  );
  const handSkinMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xcf9670,
      emissive: new THREE.Color(0x52453b),
      emissiveIntensity: 0.14,
      roughness: 0.86,
      metalness: 0.0,
      envMapIntensity: 0.28,
    }),
  );
  const handSleeveMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x1e3a5f,
      emissive: new THREE.Color(0x0f1a29),
      emissiveIntensity: 0.14,
      roughness: 0.88,
      metalness: 0.02,
      envMapIntensity: 0.3,
    }),
  );
  // Preserves PR 4A satin clearcoat tuning to avoid night streetlamp glare hotspots on hood
  const hoodMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0x2563eb,
      roughness: 0.38,
      metalness: 0.3,
      clearcoat: 0.42,
      clearcoatRoughness: 0.34,
      envMapIntensity: 0.72,
    }),
  );

  // --- Tier-adapted exterior hood attached to root (NOT shifted by cabin seatDeltaY) ---
  const hoodPivot = new THREE.Group();
  root.add(hoodPivot);
  const hoodMesh = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1, 1, 1)), hoodMat);
  hoodPivot.add(hoodMesh);

  // Temporary static trim container merged by material into cabinGroup (~73 -> ~15 draw calls!)
  const staticTrimGroup = new THREE.Group();
  const staticSrcGeos: THREE.BufferGeometry[] = [];
  const trackStaticGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    staticSrcGeos.push(g);
    return g;
  };

  // --- Cabin floorwell & rear bulkhead (seals side/bottom/rear daylight leaks) ---
  const floorWell = new THREE.Mesh(trackStaticGeo(new THREE.BoxGeometry(1.76, 0.08, 1.76)), pillarMat);
  floorWell.position.set(0.0, 0.38, 0);
  staticTrimGroup.add(floorWell);

  const rearBulkhead = new THREE.Mesh(trackStaticGeo(new THREE.BoxGeometry(0.08, 1.28, 1.78)), pillarMat);
  rearBulkhead.position.set(COCKPIT_METRICS.rearBulkheadX, 0.98, 0);
  staticTrimGroup.add(rearBulkhead);

  // Low driver/passenger seatbacks tucked behind camera eye
  for (const sz of [-0.35, 0.35]) {
    const seatBack = new THREE.Mesh(trackStaticGeo(new THREE.BoxGeometry(0.14, 0.56, 0.48)), seatMat);
    seatBack.position.set(-0.62, 0.68, sz);
    seatBack.rotation.z = 0.14;
    staticTrimGroup.add(seatBack);
  }

  // --- Sculpted curved/beveled lower dashMain (top flush at y = 0.94m) ---
  const dashShape = new THREE.Shape();
  dashShape.moveTo(0.36, 0.65);
  dashShape.lineTo(0.79, 0.65);
  dashShape.lineTo(0.79, 0.928);
  dashShape.lineTo(0.40, 0.928);
  dashShape.quadraticCurveTo(0.34, 0.928, 0.345, 0.85);
  dashShape.quadraticCurveTo(0.35, 0.72, 0.36, 0.65);
  const dashGeo = trackStaticGeo(
    new THREE.ExtrudeGeometry(dashShape, {
      depth: 1.72,
      bevelEnabled: true,
      bevelThickness: 0.015,
      bevelSize: 0.012,
      bevelSegments: 2,
    }),
  );
  dashGeo.translate(0, 0, -0.86);
  const dashMain = new THREE.Mesh(dashGeo, dashMat);
  staticTrimGroup.add(dashMain);

  // Upper matte anti-glare dash cowl meeting windshield base (y = 0.94..0.97m)
  const dashCowl = new THREE.Mesh(trackStaticGeo(new THREE.BoxGeometry(0.36, 0.032, 1.76)), cowlMat);
  dashCowl.position.set(0.68, 0.955, 0);
  staticTrimGroup.add(dashCowl);

  // Glovebox panel seam + satin brushed latch on passenger dash
  const gloveDoor = new THREE.Mesh(trackStaticGeo(new THREE.BoxGeometry(0.016, 0.18, 0.56)), cowlMat);
  gloveDoor.position.set(0.338, 0.78, 0.49);
  staticTrimGroup.add(gloveDoor);
  const gloveHandle = new THREE.Mesh(trackStaticGeo(new THREE.BoxGeometry(0.022, 0.018, 0.09)), brushedTrimMat);
  gloveHandle.position.set(0.328, 0.84, 0.36);
  staticTrimGroup.add(gloveHandle);

  // Stitched dashboard brow trim catching soft interior bounce highlight
  const dashStitchLeft = new THREE.Mesh(trackStaticGeo(new THREE.BoxGeometry(0.012, 0.008, 0.52)), stitchMat);
  dashStitchLeft.position.set(0.352, 0.935, -0.58);
  const dashStitchRight = new THREE.Mesh(trackStaticGeo(new THREE.BoxGeometry(0.012, 0.008, 0.78)), stitchMat);
  dashStitchRight.position.set(0.352, 0.935, 0.44);
  staticTrimGroup.add(dashStitchLeft, dashStitchRight);

  // 4 recessed slatted air vents with crisp brushed chrome bezel rings
  const ventPositions: Array<[number, number, number, number]> = [
    [0.332, 0.88, -0.72, 0.14],
    [0.332, 0.88, 0.72, 0.14],
    [0.328, 0.905, -0.056, 0.092],
    [0.328, 0.905, 0.056, 0.092],
  ];
  for (const [vx, vy, vz, vw] of ventPositions) {
    const bezel = new THREE.Mesh(trackStaticGeo(new THREE.BoxGeometry(0.02, 0.044, vw)), cowlMat);
    bezel.position.set(vx, vy, vz);
    staticTrimGroup.add(bezel);
    // Chrome surround frame (top/bottom/left/right hairline bars)
    const rimTop = new THREE.Mesh(trackStaticGeo(new THREE.BoxGeometry(0.023, 0.004, vw + 0.008)), chromeMat);
    rimTop.position.set(vx - 0.003, vy + 0.022, vz);
    const rimBot = new THREE.Mesh(trackStaticGeo(new THREE.BoxGeometry(0.023, 0.004, vw + 0.008)), chromeMat);
    rimBot.position.set(vx - 0.003, vy - 0.022, vz);
    const rimL = new THREE.Mesh(trackStaticGeo(new THREE.BoxGeometry(0.023, 0.048, 0.004)), chromeMat);
    rimL.position.set(vx - 0.003, vy, vz - vw * 0.5 - 0.002);
    const rimR = new THREE.Mesh(trackStaticGeo(new THREE.BoxGeometry(0.023, 0.048, 0.004)), chromeMat);
    rimR.position.set(vx - 0.003, vy, vz + vw * 0.5 + 0.002);
    staticTrimGroup.add(rimTop, rimBot, rimL, rimR);
    for (const sy of [-0.01, 0.01]) {
      const slat = new THREE.Mesh(trackStaticGeo(new THREE.BoxGeometry(0.024, 0.006, vw - 0.016)), trimMat);
      slat.position.set(vx - 0.002, vy + sy, vz);
      staticTrimGroup.add(slat);
    }
  }

  // --- Sculpted rounded/chamfered instrument binnacle arch seated FLUSH on y = 0.94m ---
  const b = COCKPIT_METRICS.binnacle;
  const bLenX = b.maxX - b.minX;
  const bCenterX = (b.minX + b.maxX) * 0.5;
  const bCenterZ = (b.minZ + b.maxZ) * 0.5;
  const bWidthZ = b.maxZ - b.minZ;
  const bHalfZ = bWidthZ * 0.5;
  const bHeightY = b.maxY - b.floorY;
  const browCornerR = 0.052;
  const wallT = 0.024;

  // Rounded arched outer hood shell with chamfered bevel edges (eliminates boxy rectangle!)
  const archShape = new THREE.Shape();
  archShape.moveTo(-bHalfZ, 0);
  archShape.lineTo(-bHalfZ, bHeightY - browCornerR);
  archShape.quadraticCurveTo(-bHalfZ, bHeightY, -bHalfZ + browCornerR * 1.4, bHeightY);
  archShape.quadraticCurveTo(0, bHeightY + 0.012, bHalfZ - browCornerR * 1.4, bHeightY);
  archShape.quadraticCurveTo(bHalfZ, bHeightY, bHalfZ, bHeightY - browCornerR);
  archShape.lineTo(bHalfZ, 0);
  archShape.lineTo(bHalfZ - wallT, 0);
  archShape.lineTo(bHalfZ - wallT, bHeightY - browCornerR - 0.008);
  archShape.quadraticCurveTo(bHalfZ - wallT, bHeightY - wallT, bHalfZ - browCornerR * 1.4, bHeightY - wallT);
  archShape.quadraticCurveTo(0, bHeightY - wallT + 0.008, -bHalfZ + browCornerR * 1.4, bHeightY - wallT);
  archShape.quadraticCurveTo(-bHalfZ + wallT, bHeightY - wallT, -bHalfZ + wallT, bHeightY - browCornerR - 0.008);
  archShape.lineTo(-bHalfZ + wallT, 0);
  archShape.closePath();

  const binnacleArchGeo = trackGeo(
    new THREE.ExtrudeGeometry(archShape, {
      depth: bLenX,
      bevelEnabled: true,
      bevelThickness: 0.01,
      bevelSize: 0.008,
      bevelSegments: 3,
      curveSegments: 10,
    }),
  );
  // Extrude runs along +Z; rotate so width spans Z and depth spans +X (minX -> maxX)
  binnacleArchGeo.rotateY(Math.PI * 0.5);
  const binnacleArch = new THREE.Mesh(binnacleArchGeo, cowlMat);
  binnacleArch.name = 'SculptedBinnacleHood';
  binnacleArch.position.set(b.minX, b.floorY, bCenterZ);
  cabinGroup.add(binnacleArch);

  const bBackShroud = new THREE.Mesh(
    trackStaticGeo(new THREE.BoxGeometry(0.028, bHeightY - 0.026, bWidthZ - 0.036)),
    cowlMat,
  );
  bBackShroud.position.set(b.maxX - 0.014, b.floorY + (bHeightY - 0.026) * 0.5, bCenterZ);
  staticTrimGroup.add(bBackShroud);

  const bFloorLip = new THREE.Mesh(
    trackStaticGeo(new THREE.BoxGeometry(bLenX + 0.01, 0.022, bWidthZ - 0.024)),
    cowlMat,
  );
  bFloorLip.position.set(bCenterX - 0.004, b.floorY + 0.011, bCenterZ);
  staticTrimGroup.add(bFloorLip);

  // Matte graphite inner bevel trim ring framing the gauge recess
  const bevelMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x3b4658, roughness: 0.62, metalness: 0.24 }),
  );
  const browBevel = new THREE.Mesh(
    trackStaticGeo(new THREE.CapsuleGeometry(0.006, bWidthZ - browCornerR * 2.4, 4, 8)),
    bevelMat,
  );
  browBevel.rotation.x = Math.PI * 0.5;
  browBevel.position.set(b.minX - 0.006, b.maxY - 0.012, bCenterZ);
  staticTrimGroup.add(browBevel);

  const bEyebrowStitch = new THREE.Mesh(
    trackStaticGeo(new THREE.BoxGeometry(0.008, 0.004, bWidthZ - browCornerR * 2.2)),
    stitchMat,
  );
  bEyebrowStitch.position.set(b.minX + 0.004, b.maxY + 0.006, bCenterZ);
  staticTrimGroup.add(bEyebrowStitch);

  // --- Live 512x208 Gauge Cluster (0.26% aspect stretch, non-bloom linear RGB) ---
  const gaugeCanvasRes = safeCreateCanvas(COCKPIT_METRICS.gauge.canvasW, COCKPIT_METRICS.gauge.canvasH);
  const gaugeTex = trackTex(gaugeCanvasRes ? new THREE.CanvasTexture(gaugeCanvasRes.canvas) : null);
  if (gaugeTex) {
    gaugeTex.colorSpace = THREE.SRGBColorSpace;
  }
  const gaugeMat = trackMat(
    new THREE.MeshBasicMaterial({
      ...(gaugeTex ? { map: gaugeTex } : {}),
      color: gaugeTex ? 0xffffff : 0x0f172a,
      toneMapped: false,
      fog: false,
    }),
  );
  const gaugePlane = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(COCKPIT_METRICS.gauge.width, COCKPIT_METRICS.gauge.height)),
    gaugeMat,
  );
  gaugePlane.position.set(
    COCKPIT_METRICS.gauge.centerX,
    COCKPIT_METRICS.gauge.centerY,
    COCKPIT_METRICS.gauge.centerZ,
  );
  gaugePlane.rotation.order = 'YXZ';
  gaugePlane.rotation.y = -Math.PI / 2;
  gaugePlane.rotation.x = COCKPIT_METRICS.gauge.tiltX;
  cabinGroup.add(gaugePlane);

  // --- Center Stack + Mini Infotainment Screen + HVAC Dials + Tunnel + Shifter + Handbrake ---
  const centerStack = new THREE.Mesh(trackStaticGeo(new THREE.BoxGeometry(0.11, 0.272, 0.24)), cowlMat);
  centerStack.position.set(0.355, 0.826, 0);
  staticTrimGroup.add(centerStack);

  const infoCanvasRes = safeCreateCanvas(256, 128);
  const infoTex = trackTex(infoCanvasRes ? new THREE.CanvasTexture(infoCanvasRes.canvas) : null);
  if (infoTex) {
    infoTex.colorSpace = THREE.SRGBColorSpace;
  }
  const infoMat = trackMat(
    new THREE.MeshBasicMaterial({
      ...(infoTex ? { map: infoTex } : {}),
      color: infoTex ? 0xffffff : 0x0a101d,
      toneMapped: false,
      fog: false,
    }),
  );
  const infoPlane = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(0.184, 0.092)), infoMat);
  infoPlane.position.set(0.298, 0.875, 0);
  infoPlane.rotation.y = -Math.PI / 2;
  cabinGroup.add(infoPlane);

  for (const dz of [-0.06, 0, 0.06]) {
    const dial = new THREE.Mesh(trackStaticGeo(new THREE.CylinderGeometry(0.016, 0.018, 0.018, 12)), trimMat);
    dial.rotation.z = Math.PI / 2;
    dial.position.set(0.295, 0.725, dz);
    staticTrimGroup.add(dial);
  }

  const consoleBox = new THREE.Mesh(trackStaticGeo(new THREE.BoxGeometry(0.9, 0.28, 0.26)), dashMat);
  consoleBox.position.set(-0.11, 0.52, 0);
  staticTrimGroup.add(consoleBox);

  // Shifter boot + knob
  const shifterBase = new THREE.Mesh(trackStaticGeo(new THREE.BoxGeometry(0.13, 0.03, 0.11)), cowlMat);
  shifterBase.position.set(0.18, 0.67, -0.02);
  staticTrimGroup.add(shifterBase);
  const shifterPivot = new THREE.Group();
  shifterPivot.position.set(0.18, 0.68, -0.02);
  const shifterRod = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.008, 0.01, 0.12, 8)), chromeMat);
  shifterRod.position.set(0, 0.06, 0);
  const shifterKnob = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.034, 0.046, 0.038)), leatherMat);
  shifterKnob.position.set(0, 0.125, 0);
  shifterPivot.add(shifterRod, shifterKnob);
  cabinGroup.add(shifterPivot);

  // Animated handbrake lever
  const handbrakePivot = new THREE.Group();
  handbrakePivot.position.set(-0.08, 0.665, 0.055);
  const hbArm = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.16, 0.022, 0.024)), leatherMat);
  hbArm.position.set(0.075, 0.012, 0);
  const hbButton = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.009, 0.009, 0.02, 8)), brushedTrimMat);
  hbButton.rotation.z = Math.PI / 2;
  hbButton.position.set(0.16, 0.012, 0);
  handbrakePivot.add(hbArm, hbButton);
  cabinGroup.add(handbrakePivot);

  // Twin cupholders + armrest lid
  for (const cz of [-0.055, 0.055]) {
    const cup = new THREE.Mesh(trackStaticGeo(new THREE.CylinderGeometry(0.038, 0.034, 0.014, 14)), cowlMat);
    cup.position.set(-0.24, 0.662, cz);
    staticTrimGroup.add(cup);
  }
  const armrest = new THREE.Mesh(trackStaticGeo(new THREE.BoxGeometry(0.28, 0.05, 0.2)), leatherMat);
  armrest.position.set(-0.44, 0.68, 0);
  staticTrimGroup.add(armrest);

  // --- Steering Column, Turn-Signal & Wiper Stalks, Wheel & 10-and-2 Driver Hands ---
  const wCfg = COCKPIT_METRICS.wheel;
  const colShroud = new THREE.Mesh(trackStaticGeo(new THREE.CylinderGeometry(0.056, 0.068, 0.22, 14)), cowlMat);
  colShroud.rotation.z = Math.PI / 2 - 0.12;
  colShroud.position.set(0.265, 0.89, wCfg.hubZ);
  staticTrimGroup.add(colShroud);

  // Left turn-signal stalk & right wiper stalk
  const turnStalk = new THREE.Mesh(trackStaticGeo(new THREE.CylinderGeometry(0.009, 0.011, 0.12, 8)), trimMat);
  turnStalk.rotation.x = Math.PI / 2;
  turnStalk.position.set(0.24, 0.905, wCfg.hubZ - 0.095);
  staticTrimGroup.add(turnStalk);

  const wiperStalk = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.009, 0.011, 0.115, 8)), trimMat);
  wiperStalk.rotation.x = Math.PI / 2;
  wiperStalk.position.set(0.24, 0.905, wCfg.hubZ + 0.09);
  cabinGroup.add(wiperStalk);

  const steeringWheel = new THREE.Group();
  steeringWheel.position.set(wCfg.hubX, wCfg.hubY, wCfg.hubZ);
  // ZYX order tilts column first (Z), then spins wheel strictly around column shaft (local X)!
  steeringWheel.rotation.order = 'ZYX';
  steeringWheel.rotation.z = wCfg.rotZ;

  const rim = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(wCfg.rimRadius, wCfg.rimTube, 12, 32)),
    leatherMat,
  );
  rim.rotation.y = Math.PI / 2;
  steeringWheel.add(rim);

  // Arc-wrapped top center marker
  const marker = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(wCfg.rimRadius, wCfg.markerTube, 10, 8, wCfg.markerArc)),
    markerMat,
  );
  marker.rotation.order = 'YXZ';
  marker.rotation.y = Math.PI / 2;
  marker.rotation.x = Math.PI / 2 - wCfg.markerArc * 0.5;
  steeringWheel.add(marker);

  const hub = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.048, 0.056, 0.038, 16)),
    dashMat,
  );
  hub.rotation.z = Math.PI / 2;
  steeringWheel.add(hub);

  const hubTrimRing = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(0.046, 0.004, 8, 24)),
    chromeMat,
  );
  hubTrimRing.rotation.y = Math.PI / 2;
  hubTrimRing.position.set(-0.019, 0, 0);
  steeringWheel.add(hubTrimRing);

  const hubBadge = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.016, 0.016, 0.042, 12)),
    chromeMat,
  );
  hubBadge.rotation.z = Math.PI / 2;
  steeringWheel.add(hubBadge);

  const spokeH = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.018, 0.022, 0.275)), trimMat);
  steeringWheel.add(spokeH);

  const spokeV = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.018, 0.132, 0.026)), trimMat);
  spokeV.position.set(0, -0.066, 0);
  steeringWheel.add(spokeV);

  // Continuous sculpted 10-and-2 driver hands (beveled palm arch + knuckle bridge + 4 wrapped fingers + thenar thumb)
  const gripAngle = 0.96; // ±55° from top
  const wristLocalTargets: Record<'left' | 'right', THREE.Vector3> = {
    left: new THREE.Vector3(),
    right: new THREE.Vector3(),
  };
  for (const side of [-1, 1] as const) {
    const handAnchor = new THREE.Group();
    const hy = wCfg.rimRadius * Math.cos(gripAngle);
    const hz = side * wCfg.rimRadius * Math.sin(gripAngle);
    handAnchor.position.set(0.006, hy, hz);
    handAnchor.rotation.x = -side * gripAngle * 0.35;

    // Tapered beveled palm arch spanning seamlessly from wrist heel to knuckle ridge (no ball-joint pinch)
    const palmShape = new THREE.Shape();
    palmShape.moveTo(-0.032, -0.020);
    palmShape.quadraticCurveTo(-0.012, -0.026, 0.010, -0.025);
    palmShape.quadraticCurveTo(0.018, 0.0, 0.010, 0.025);
    palmShape.quadraticCurveTo(-0.012, 0.026, -0.032, 0.019);
    palmShape.quadraticCurveTo(-0.038, 0.0, -0.032, -0.020);
    const palmGeo = trackGeo(
      new THREE.ExtrudeGeometry(palmShape, {
        depth: 0.014,
        bevelEnabled: true,
        bevelThickness: 0.0065,
        bevelSize: 0.0045,
        bevelSegments: 2,
        curveSegments: 5,
      }),
    );
    palmGeo.center();
    const palmMesh = new THREE.Mesh(palmGeo, handSkinMat);
    palmMesh.rotation.x = side * 0.14;
    palmMesh.position.set(-0.014, 0.0, side * 0.003);
    handAnchor.add(palmMesh);

    // Subtle metacarpal knuckle bridge blending palm seamlessly into wrapped fingers
    const knuckleGeo = trackGeo(new THREE.CapsuleGeometry(0.011, 0.040, 4, 8));
    const knuckle = new THREE.Mesh(knuckleGeo, handSkinMat);
    knuckle.position.set(0.006, 0.0, side * -0.002);
    knuckle.scale.set(0.86, 1.0, 0.82);
    handAnchor.add(knuckle);

    // 4 sculpted fanned fingers curving smoothly over & behind the wheel rim
    const fingerSpecs = [
      { yOff: 0.018, r: 0.0086, len: 0.022, fan: 0.06 },
      { yOff: 0.006, r: 0.0088, len: 0.024, fan: 0.01 },
      { yOff: -0.006, r: 0.0082, len: 0.022, fan: -0.03 },
      { yOff: -0.018, r: 0.0072, len: 0.018, fan: -0.08 },
    ];
    for (const fs of fingerSpecs) {
      const prox = new THREE.Mesh(
        trackGeo(new THREE.CapsuleGeometry(fs.r, fs.len, 4, 6)),
        handSkinMat,
      );
      prox.rotation.z = Math.PI * 0.5 - 0.18;
      prox.rotation.x = fs.fan;
      prox.position.set(0.019, fs.yOff, side * -0.006);
      handAnchor.add(prox);

      const dist = new THREE.Mesh(
        trackGeo(new THREE.CapsuleGeometry(fs.r * 0.88, fs.len * 0.72, 3, 6)),
        handSkinMat,
      );
      dist.rotation.y = side * -0.82;
      dist.rotation.x = fs.fan * 0.5;
      dist.position.set(0.026, fs.yOff, side * -0.019);
      handAnchor.add(dist);
    }

    // Smooth thenar pad + angled thumb resting naturally along the inner rim curve
    const thenar = new THREE.Mesh(trackGeo(new THREE.CapsuleGeometry(0.0105, 0.014, 4, 8)), handSkinMat);
    thenar.rotation.x = side * 0.48;
    thenar.rotation.z = 0.25;
    thenar.position.set(-0.016, 0.011, side * -0.011);
    handAnchor.add(thenar);

    const thumb = new THREE.Mesh(trackGeo(new THREE.CapsuleGeometry(0.0076, 0.022, 5, 8)), handSkinMat);
    thumb.rotation.x = side * 0.62;
    thumb.rotation.z = -0.22;
    thumb.position.set(-0.005, 0.016, side * -0.022);
    handAnchor.add(thumb);

    steeringWheel.add(handAnchor);
    wristLocalTargets[side === -1 ? 'left' : 'right'].set(0.006 - 0.026, hy - 0.006, hz + side * 0.01);
  }

  // Merge rigid same-material sub-meshes inside steeringWheel (13 -> 6 draw calls, exact spin & geometry!)
  const wheelSrcGroup = new THREE.Group();
  while (steeringWheel.children.length > 0) {
    wheelSrcGroup.add(steeringWheel.children[0]!);
  }
  wheelSrcGroup.updateMatrixWorld(true);
  const wheelBatcher = new MaterialGeometryBatcher();
  const wheelSrcGeos: THREE.BufferGeometry[] = [];
  wheelSrcGroup.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      const mat = Array.isArray(obj.material) ? obj.material[0]! : obj.material;
      wheelBatcher.appendGeometry({
        geometry: obj.geometry,
        material: mat,
        matrix: obj.matrixWorld,
        cutaway: false,
        castShadow: false,
        receiveShadow: false,
        disposeSource: false,
      });
      wheelSrcGeos.push(obj.geometry);
    }
  });
  for (const flushed of wheelBatcher.flush()) {
    trackGeo(flushed.mesh.geometry);
    steeringWheel.add(flushed.mesh);
  }
  for (const g of wheelSrcGeos) {
    const idx = ownedGeos.indexOf(g);
    if (idx >= 0) ownedGeos.splice(idx, 1);
    g.dispose();
  }

  cabinGroup.add(steeringWheel);

  // Dynamic organic shoulder-to-wrist forearm/sleeve assemblies (rounded capsule wrists + cuff collar + wristwatch)
  const unitUp = new THREE.Vector3(0, 1, 0);
  const armCuffMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x162842, roughness: 0.72, metalness: 0.06 }),
  );
  const watchStrapMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x1e242c, roughness: 0.6, metalness: 0.14 }),
  );
  const WRIST_CAP_BASE_H = 0.04 + 2 * 0.0235;
  const WATCH_STRAP_RADIUS = 0.0214;
  const WRIST_RADIAL_SEGMENTS = 16;
  const makeDynamicArm = (shoulderPos: THREE.Vector3, sideSign: -1 | 1, hasWatch: boolean) => {
    const wristGeo = trackGeo(new THREE.CapsuleGeometry(0.0235, 0.04, 6, WRIST_RADIAL_SEGMENTS));
    const wristMesh = new THREE.Mesh(wristGeo, handSkinMat);
    // Beveled torus sleeve cuff collar aligned perpendicular to forearm axis (+Y)
    const cuffGeo = trackGeo(new THREE.TorusGeometry(0.031, 0.0115, 8, 16));
    cuffGeo.rotateX(Math.PI / 2);
    const cuffMesh = new THREE.Mesh(cuffGeo, armCuffMat);
    // 2-segment bent sleeve: forearm (cuff -> elbow) + smooth elbow cap + upper arm (elbow -> shoulder)
    const forearmGeo = trackGeo(new THREE.CylinderGeometry(0.031, 0.041, 1, 16));
    const forearmMesh = new THREE.Mesh(forearmGeo, handSleeveMat);
    const elbowCapGeo = trackGeo(new THREE.SphereGeometry(0.041, 16, 12));
    const elbowCapMesh = new THREE.Mesh(elbowCapGeo, handSleeveMat);
    const upperGeo = trackGeo(new THREE.CylinderGeometry(0.041, 0.052, 1, 16));
    const upperMesh = new THREE.Mesh(upperGeo, handSleeveMat);
    cabinGroup.add(wristMesh, cuffMesh, forearmMesh, elbowCapMesh, upperMesh);

    let watchGroup: THREE.Group | null = null;
    if (hasWatch) {
      watchGroup = new THREE.Group();
      const strapGeo = trackGeo(new THREE.TorusGeometry(WATCH_STRAP_RADIUS, 0.0028, 8, 20));
      strapGeo.rotateX(Math.PI / 2);
      strapGeo.scale(1.0, 1.0, 0.88);
      const strap = new THREE.Mesh(strapGeo, watchStrapMat);
      const bezel = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.0122, 0.0122, 0.0068, 16)), chromeMat);
      bezel.position.set(-0.0172, 0, -0.0120);
      bezel.rotation.z = Math.PI * 0.45;
      watchGroup.add(strap, bezel);
      cabinGroup.add(watchGroup);
    }
    return {
      shoulderPos,
      sideSign,
      wristMesh,
      cuffMesh,
      forearmMesh,
      elbowCapMesh,
      upperMesh,
      watchGroup,
      gapM: 0,
      sleeveLenM: 0,
    };
  };
  // Tucked shoulder anchors keep sleeves ergonomically bent & cleanly clear of the mobile v/P pedal dock
  const leftArm = makeDynamicArm(new THREE.Vector3(-0.34, 0.68, -0.50), -1, true);
  const rightArm = makeDynamicArm(new THREE.Vector3(-0.38, 0.62, -0.28), 1, false);

  const _armWristPos = new THREE.Vector3();
  const _armElbowPos = new THREE.Vector3();
  const _portraitRightShoulder = new THREE.Vector3(-0.44, 0.36, -0.30);
  const _activeShoulder = new THREE.Vector3();
  const _forearmDir = new THREE.Vector3();
  const _elbowToWristDir = new THREE.Vector3();
  const _upperDir = new THREE.Vector3();
  const _shoulderToElbowDir = new THREE.Vector3();
  const _armCuffPos = new THREE.Vector3();
  const _expectedEnd = new THREE.Vector3();
  const _sleeveTopEnd = new THREE.Vector3();
  const _elbowJoinCheck = new THREE.Vector3();
  const _armQuat = new THREE.Quaternion();
  const _upperQuat = new THREE.Quaternion();
  const _sleeveColorTmp = new THREE.Color();
  const syncDynamicArm = (
    arm: ReturnType<typeof makeDynamicArm>,
    localWristOnWheel: THREE.Vector3,
    isPortrait = false,
  ) => {
    const portraitRight = isPortrait && arm.sideSign === 1;
    _activeShoulder.copy(portraitRight ? _portraitRightShoulder : arm.shoulderPos);
    _armWristPos.copy(localWristOnWheel).applyMatrix4(steeringWheel.matrix);
    if (portraitRight) {
      // Tuck portrait right forearm toward driver torso midline & below wheel rim (clears lights/P & right rail)
      _armElbowPos.lerpVectors(_armWristPos, _activeShoulder, 0.45);
      _armElbowPos.y -= 0.088;
      _armElbowPos.z -= 0.022;
    } else {
      _armElbowPos.lerpVectors(_armWristPos, _activeShoulder, 0.54);
      _armElbowPos.y -= 0.045;
      _armElbowPos.z += arm.sideSign === -1 ? -0.028 : -0.02;
    }

    _forearmDir.subVectors(_armElbowPos, _armWristPos);
    const forearmTotalLen = Math.max(0.08, _forearmDir.length());
    _forearmDir.divideScalar(forearmTotalLen);
    _elbowToWristDir.copy(_forearmDir).negate();
    _armQuat.setFromUnitVectors(unitUp, _elbowToWristDir);

    const wristSegLen = Math.min(0.062, forearmTotalLen * 0.34);
    arm.wristMesh.position.copy(_armWristPos).addScaledVector(_forearmDir, wristSegLen * 0.42);
    arm.wristMesh.quaternion.copy(_armQuat);
    arm.wristMesh.scale.set(1, wristSegLen / WRIST_CAP_BASE_H, 0.88);

    if (arm.watchGroup) {
      arm.watchGroup.position.copy(_armWristPos).addScaledVector(_forearmDir, wristSegLen * 0.48);
      arm.watchGroup.quaternion.copy(_armQuat);
    }

    _armCuffPos.copy(_armWristPos).addScaledVector(_forearmDir, wristSegLen * 0.92);
    arm.cuffMesh.position.copy(_armCuffPos);
    arm.cuffMesh.quaternion.copy(_armQuat);

    const sleeveStart = wristSegLen * 0.92 - 0.008;
    const forearmLen = Math.max(0.06, forearmTotalLen - sleeveStart);
    const rScale = portraitRight ? 0.035 / 0.041 : 1;
    arm.cuffMesh.scale.set(rScale, 1, rScale);
    arm.forearmMesh.position
      .copy(_armWristPos)
      .addScaledVector(_forearmDir, sleeveStart + forearmLen * 0.5);
    arm.forearmMesh.quaternion.copy(_armQuat);
    arm.forearmMesh.scale.set(rScale, forearmLen, rScale);

    arm.elbowCapMesh.position.copy(_armElbowPos);
    arm.elbowCapMesh.scale.setScalar(rScale);

    _upperDir.subVectors(_activeShoulder, _armElbowPos);
    const upperLen = Math.max(0.06, _upperDir.length());
    _upperDir.divideScalar(upperLen);
    _shoulderToElbowDir.copy(_upperDir).negate();
    _upperQuat.setFromUnitVectors(unitUp, _shoulderToElbowDir);
    arm.upperMesh.position.copy(_armElbowPos).addScaledVector(_upperDir, upperLen * 0.5);
    arm.upperMesh.quaternion.copy(_upperQuat);
    arm.upperMesh.scale.set(rScale, upperLen, rScale);

    _expectedEnd.copy(_armWristPos).addScaledVector(_forearmDir, wristSegLen * 0.92);
    _sleeveTopEnd.copy(arm.forearmMesh.position).addScaledVector(_elbowToWristDir, forearmLen * 0.5);
    _elbowJoinCheck.copy(arm.upperMesh.position).addScaledVector(_shoulderToElbowDir, upperLen * 0.5);
    const cuffGap = Math.max(0, _expectedEnd.distanceTo(_sleeveTopEnd) - 0.012);
    const elbowGap = Math.max(0, _elbowJoinCheck.distanceTo(_armElbowPos) - 0.012);
    arm.gapM = Math.max(cuffGap, elbowGap);
    arm.sleeveLenM = forearmLen + upperLen;
  };
  steeringWheel.updateMatrix();
  syncDynamicArm(leftArm, wristLocalTargets.left);
  syncDynamicArm(rightArm, wristLocalTargets.right);

  // --- Full Cabin Enclosure: A-pillars, B-pillars, Headliner, Door Cards & Window Rails ---
  for (const side of [-1, 1] as const) {
    const aBot = new THREE.Vector3(
      COCKPIT_METRICS.aPillarBottom.x,
      COCKPIT_METRICS.aPillarBottom.y - 0.015, // buried flush inside dash!
      side * COCKPIT_METRICS.aPillarBottom.zAbs,
    );
    const aTop = new THREE.Vector3(
      COCKPIT_METRICS.aPillarTop.x,
      COCKPIT_METRICS.aPillarTop.y + 0.015,
      side * COCKPIT_METRICS.aPillarTop.zAbs,
    );
    staticTrimGroup.add(makeStrut(aBot, aTop, 0.068, 0.068, pillarMat, staticSrcGeos));
    // Slender inner bevel highlight strip catching interior bounce along A-pillar
    const aTrimBot = new THREE.Vector3(aBot.x - 0.032, aBot.y + 0.02, aBot.z - side * 0.028);
    const aTrimTop = new THREE.Vector3(aTop.x - 0.032, aTop.y - 0.02, aTop.z - side * 0.028);
    staticTrimGroup.add(makeStrut(aTrimBot, aTrimTop, 0.01, 0.012, trimMat, staticSrcGeos));

    // B-pillar
    const bPillar = new THREE.Mesh(trackStaticGeo(new THREE.BoxGeometry(0.095, 0.78, 0.068)), pillarMat);
    bPillar.position.set(COCKPIT_METRICS.bPillarX, 1.28, side * 0.85);
    staticTrimGroup.add(bPillar);

    // Upper window frame rail tying A-pillar top to B-pillar top
    staticTrimGroup.add(
      makeStrut(
        aTop,
        new THREE.Vector3(COCKPIT_METRICS.bPillarX, COCKPIT_METRICS.headlinerMinY, side * 0.83),
        0.056,
        0.068,
        pillarMat,
        staticSrcGeos,
      ),
    );

    // Interior door card sealing Y = 0.36..0.95 at Z = ±0.87
    const doorCard = new THREE.Mesh(trackStaticGeo(new THREE.BoxGeometry(1.68, 0.59, 0.055)), doorCardMat);
    doorCard.position.set(-0.02, 0.655, side * COCKPIT_METRICS.doorCardZAbs);
    staticTrimGroup.add(doorCard);

    // Window sill rubber beltline molding
    const sill = new THREE.Mesh(trackStaticGeo(new THREE.BoxGeometry(1.66, 0.032, 0.068)), cowlMat);
    sill.position.set(-0.02, 0.952, side * (COCKPIT_METRICS.doorCardZAbs - 0.015));
    staticTrimGroup.add(sill);

    // Armrest ledge + satin brushed handle (kills bloom glare bar) + power window switches
    const doorArmrest = new THREE.Mesh(trackStaticGeo(new THREE.BoxGeometry(0.68, 0.055, 0.085)), leatherMat);
    doorArmrest.position.set(-0.08, 0.76, side * (COCKPIT_METRICS.doorCardZAbs - 0.052));
    staticTrimGroup.add(doorArmrest);

    const doorHandle = new THREE.Mesh(trackStaticGeo(new THREE.BoxGeometry(0.095, 0.022, 0.028)), brushedTrimMat);
    doorHandle.position.set(0.18, 0.87, side * (COCKPIT_METRICS.doorCardZAbs - 0.034));
    staticTrimGroup.add(doorHandle);

    const switchPod = new THREE.Mesh(trackStaticGeo(new THREE.BoxGeometry(0.09, 0.018, 0.036)), trimMat);
    switchPod.position.set(0.1, 0.792, side * (COCKPIT_METRICS.doorCardZAbs - 0.058));
    staticTrimGroup.add(switchPod);
  }

  // Windshield upper header bar & full fabric headliner roof (Y = 1.66..1.71)
  const topBar = new THREE.Mesh(trackStaticGeo(new THREE.BoxGeometry(0.12, 0.068, 1.72)), pillarMat);
  topBar.position.set(0.45, 1.675, 0);
  staticTrimGroup.add(topBar);

  const headliner = new THREE.Mesh(trackStaticGeo(new THREE.BoxGeometry(1.38, 0.05, 1.74)), headlinerMat);
  headliner.position.set(-0.19, 1.685, 0);
  staticTrimGroup.add(headliner);

  // --- Hybrid Rear-View Mirror (live 256x64 RT on medium/high + night-legible dynamic canvas fallback on low/headless) ---
  const mirrorStem = new THREE.Mesh(trackStaticGeo(new THREE.BoxGeometry(0.022, 0.095, 0.022)), pillarMat);
  mirrorStem.position.set(0.455, 1.605, 0);
  staticTrimGroup.add(mirrorStem);

  const mirrorFrame = new THREE.Mesh(trackStaticGeo(new THREE.BoxGeometry(0.026, 0.064, 0.224)), cowlMat);
  mirrorFrame.position.set(0.445, 1.548, 0);
  staticTrimGroup.add(mirrorFrame);

  // Flush static cabin trim into ~10-12 single-material meshes and free temporary source buffers immediately
  staticTrimGroup.updateMatrixWorld(true);
  const staticBatcher = new MaterialGeometryBatcher();
  staticTrimGroup.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      const mat = Array.isArray(obj.material) ? obj.material[0]! : obj.material;
      staticBatcher.appendGeometry({
        geometry: obj.geometry,
        material: mat,
        matrix: obj.matrixWorld,
        cutaway: false,
        castShadow: false,
        receiveShadow: false,
        disposeSource: false,
      });
    }
  });
  for (const flushed of staticBatcher.flush()) {
    trackGeo(flushed.mesh.geometry);
    cabinGroup.add(flushed.mesh);
  }
  for (const g of staticSrcGeos) g.dispose();
  staticSrcGeos.length = 0;

  const mirrorCanvasRes = safeCreateCanvas(256, 64);
  const mirrorFallbackTex = trackTex(mirrorCanvasRes ? new THREE.CanvasTexture(mirrorCanvasRes.canvas) : null);
  if (mirrorFallbackTex) {
    mirrorFallbackTex.colorSpace = THREE.SRGBColorSpace;
  }
  const mirrorMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      ...(mirrorFallbackTex ? { map: mirrorFallbackTex, emissiveMap: mirrorFallbackTex } : {}),
      color: mirrorFallbackTex ? 0xffffff : 0x566c86,
      metalness: 0.14,
      roughness: 0.1,
      clearcoat: 1.0,
      clearcoatRoughness: 0.08,
      envMapIntensity: 0.55,
      emissive: new THREE.Color(mirrorFallbackTex ? 0xffffff : 0x3b4f69),
      emissiveIntensity: 0.72,
    }),
  );
  const mirrorGlass = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(0.204, 0.05)), mirrorMat);
  mirrorGlass.position.set(0.43, 1.548, 0);
  mirrorGlass.rotation.y = -Math.PI / 2;
  cabinGroup.add(mirrorGlass);

  let activeLiveMirrorTex: THREE.Texture | null = null;
  const setLiveMirrorTexture = (tex: THREE.Texture | null) => {
    if (tex === activeLiveMirrorTex) return;
    activeLiveMirrorTex = tex;
    if (tex) {
      // Flip horizontally so driver-left (-Z) mirrors left side behind car!
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.ClampToEdgeWrapping;
      tex.repeat.set(-1, 1);
      tex.offset.set(1, 0);
      mirrorMat.map = tex;
      mirrorMat.emissiveMap = tex;
      mirrorMat.color.setHex(0xffffff);
      mirrorMat.emissive.setHex(0xffffff);
      mirrorMat.metalness = 0.06;
      mirrorMat.emissiveIntensity = 0.88;
      mirrorMat.needsUpdate = true;
    } else {
      mirrorMat.map = mirrorFallbackTex;
      mirrorMat.emissiveMap = mirrorFallbackTex;
      mirrorMat.color.setHex(mirrorFallbackTex ? 0xffffff : 0x566c86);
      mirrorMat.emissive.setHex(mirrorFallbackTex ? 0xffffff : 0x3b4f69);
      mirrorMat.metalness = 0.14;
      mirrorMat.emissiveIntensity = 0.72;
      mirrorMat.needsUpdate = true;
    }
  };

  // --- Windshield Glass: Raindrop Bead & Clear-Arc Shader + Progressive 3-Tier Cracks + Grounded Wipers ---
  const ws = COCKPIT_METRICS.windshield;
  const rainShader = createWindshieldRainShaderMaterial();
  const rainMat = trackMat(rainShader.material);
  const rainUniforms = rainShader.uniforms;
  const rainPlane = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(ws.width, ws.height)), rainMat);
  rainPlane.position.set(ws.centerX + 0.004, ws.centerY, 0);
  rainPlane.rotation.order = 'YXZ';
  rainPlane.rotation.y = -Math.PI / 2;
  rainPlane.rotation.x = ws.slopeX;
  rainPlane.renderOrder = 3;
  rainPlane.visible = false;
  cabinGroup.add(rainPlane);

  const crackCanvasRes = safeCreateCanvas(512, 256);
  const crackTex = trackTex(crackCanvasRes ? new THREE.CanvasTexture(crackCanvasRes.canvas) : null);
  if (crackTex) {
    crackTex.colorSpace = THREE.SRGBColorSpace;
  }
  const crackMat = trackMat(
    new THREE.MeshBasicMaterial({
      ...(crackTex ? { map: crackTex } : {}),
      transparent: true,
      opacity: 0,
      depthWrite: false,
      fog: false,
    }),
  );
  const crackPlane = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(ws.width, ws.height)), crackMat);
  crackPlane.position.set(ws.centerX - 0.004, ws.centerY, 0);
  crackPlane.rotation.order = 'YXZ';
  crackPlane.rotation.y = -Math.PI / 2;
  crackPlane.rotation.x = ws.slopeX;
  crackPlane.renderOrder = 2;
  cabinGroup.add(crackPlane);

  // Dual grounded cowl-mounted windshield wipers with pivot bases, elbow linkage, yoke bridge & rubber blade
  const wiperArms: THREE.Group[] = [];
  for (const wz of WIPER_PIVOTS_Z) {
    const wiperBase = new THREE.Group();
    wiperBase.position.set(0.79, 0.968, wz);
    wiperBase.rotation.order = 'YXZ';
    wiperBase.rotation.y = -Math.PI / 2;
    wiperBase.rotation.x = ws.slopeX;

    // Molded cowl mounting grommet & nut cap seated directly onto the cowl
    const mountCollar = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.024, 0.032, 0.028, 12)),
      cowlMat,
    );
    mountCollar.rotation.x = Math.PI / 2;
    mountCollar.position.set(0, 0, 0.01);
    wiperBase.add(mountCollar);

    const pivotCap = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.012, 0.015, 0.02, 6)),
      trimMat,
    );
    pivotCap.rotation.x = Math.PI / 2;
    pivotCap.position.set(0, 0, 0.022);
    wiperBase.add(pivotCap);

    const armPivot = new THREE.Group();
    // Arm heel seated flush against pivot cap
    const armHeel = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.056, 0.022, 0.02)), cowlMat);
    armHeel.position.set(0.024, 0.004, 0.022);
    armPivot.add(armHeel);

    // Primary lower arm segment
    const lowerArm = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.18, 0.014, 0.013)), cowlMat);
    lowerArm.position.set(0.125, 0.012, 0.02);
    lowerArm.rotation.z = 0.06;
    armPivot.add(lowerArm);

    // Elbow hinge pin + angled upper arm segment
    const elbowPin = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.009, 0.009, 0.016, 8)),
      chromeMat,
    );
    elbowPin.rotation.x = Math.PI / 2;
    elbowPin.position.set(0.214, 0.018, 0.02);
    armPivot.add(elbowPin);

    const upperArm = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.145, 0.012, 0.012)), trimMat);
    upperArm.position.set(0.285, 0.022, 0.018);
    upperArm.rotation.z = 0.02;
    armPivot.add(upperArm);

    // Center yoke bridge clip + slender tapered rubber squeegee blade
    const yokeBridge = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.11, 0.015, 0.016)), cowlMat);
    yokeBridge.position.set(0.355, 0.024, 0.016);
    armPivot.add(yokeBridge);

    const blade = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.46, 0.011, 0.012)), leatherMat);
    blade.position.set(0.355, 0.024, 0.009);
    armPivot.add(blade);

    // Batch each rigid rotating wiper armPivot by material (6 -> 4 draw calls per wiper)
    armPivot.updateMatrixWorld(true);
    const wiperSrcGeos: THREE.BufferGeometry[] = [];
    const wiperBatcher = new MaterialGeometryBatcher();
    armPivot.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        const mat = Array.isArray(obj.material) ? obj.material[0]! : obj.material;
        wiperBatcher.appendGeometry({
          geometry: obj.geometry,
          material: mat,
          matrix: obj.matrixWorld,
          cutaway: false,
          castShadow: false,
          receiveShadow: false,
          disposeSource: false,
        });
        wiperSrcGeos.push(obj.geometry);
      }
    });
    armPivot.clear();
    for (const flushed of wiperBatcher.flush()) {
      trackGeo(flushed.mesh.geometry);
      armPivot.add(flushed.mesh);
    }
    for (const g of wiperSrcGeos) {
      const idx = ownedGeos.indexOf(g);
      if (idx >= 0) ownedGeos.splice(idx, 1);
      g.dispose();
    }

    wiperBase.add(armPivot);
    cabinGroup.add(wiperBase);
    wiperArms.push(armPivot);
  }

  let currentTier: VehicleTierId = 'compact_sedan';
  let currentSeatDeltaY = 0;
  let lastGaugeUpdate = -1;
  let lastGaugeKmh = -1;
  let lastGaugeGear = '';
  let lastCrackTier: 0 | 1 | 2 | 3 = 0;
  let lastMirrorKey = '';
  let lastInfoKey = '';
  let radioPlayingState = false;

  const applyTier = (tierId: VehicleTierId, colorHex: number) => {
    currentTier = tierId;
    const hb = computeCockpitHoodBounds(tierId);
    hoodPivot.position.set(hb.hingeX, hb.hingeY, 0);
    hoodMesh.scale.set(hb.length, hb.height, hb.width);
    hoodMesh.position.set(hb.length * 0.5, -0.02, 0);
    hoodMesh.rotation.z = hb.baseSlopeZ;
    hoodMat.color.setHex(colorHex);

    currentSeatDeltaY = computeCockpitSeatDeltaY(tierId);
    cabinGroup.position.y = currentSeatDeltaY;
  };
  applyTier('compact_sedan', 0x2563eb);

  // Draw initial static mirror/infotainment states if canvas exists
  if (mirrorCanvasRes && mirrorFallbackTex) {
    drawRearViewMirror(mirrorCanvasRes.ctx, 0x3b82f6, 0xbfdbfe, 0, false, 0, 'clear');
    mirrorFallbackTex.needsUpdate = true;
  }
  if (infoCanvasRes && infoTex) {
    drawInfotainmentScreen(infoCanvasRes.ctx, '08:00', 'Vila Aurora', 'clear');
    infoTex.needsUpdate = true;
  }

  return {
    root,
    cabinGroup,
    steeringWheel,
    hoodPivot,
    binnacleRoofY: COCKPIT_METRICS.binnacle.maxY,
    setHoodColor(colorHex: number) {
      hoodMat.color.setHex(colorHex);
    },
    setVehicleTier(tierId: VehicleTierId, colorHex: number) {
      applyTier(tierId, colorHex);
    },
    setLiveMirrorTexture,
    isUsingLiveMirror() {
      return activeLiveMirrorTex !== null;
    },
    setRadioPlaying(enabled: boolean) {
      radioPlayingState = Boolean(enabled);
    },
    getInfotainmentState() {
      return {
        radioPlaying: radioPlayingState,
        lastInfoKey,
      };
    },
    getWiperState() {
      return {
        angle: rainUniforms.uWiperAngle.value,
        rainIntensity: rainUniforms.uRainIntensity.value,
        time: rainUniforms.uTime.value,
      };
    },
    getSeatDeltaY() {
      return currentSeatDeltaY;
    },
    getArmContinuityState() {
      return {
        leftGapM: leftArm.gapM,
        rightGapM: rightArm.gapM,
        leftSleeveLengthM: leftArm.sleeveLenM,
        rightSleeveLengthM: rightArm.sleeveLenM,
        rightCuffScaleX: rightArm.cuffMesh.scale.x,
        watchStrapRadius: WATCH_STRAP_RADIUS,
        wristRadialSegments: WRIST_RADIAL_SEGMENTS,
      };
    },
    update(car, carFuel, carHealth, weatherKind, simTime, visible, opts) {
      root.visible = visible;
      if (!visible) {
        return;
      }

      const lightsOn = Math.max(0, Math.min(1, opts?.lightsOnFactor ?? 0));
      const skyHorizonHex = opts?.skyHorizonHex ?? 0xbfdbfe;
      // Subtle dome/cluster emissive fill keeps dashboard, wheel & hands crisp at night with ZERO PointLight
      const domeFill = lightsOn > 0.25 ? 0.22 + lightsOn * 0.22 : 0.14;
      dashMat.emissiveIntensity = domeFill;
      cowlMat.emissiveIntensity = domeFill * 0.72;
      doorCardMat.emissiveIntensity = domeFill;
      leatherMat.emissiveIntensity = lightsOn > 0.25 ? 0.28 + lightsOn * 0.22 : domeFill * 0.85;
      seatMat.emissiveIntensity = domeFill;
      handSkinMat.emissive.setHex(lightsOn > 0.25 ? 0x5c4f44 : 0x281e18);
      handSkinMat.emissiveIntensity = lightsOn > 0.25 ? 0.34 + lightsOn * 0.26 : 0.12;
      handSleeveMat.emissiveIntensity = lightsOn > 0.25 ? 0.24 + lightsOn * 0.18 : 0.12;

      // Steering wheel + continuous shoulder-to-wrist sleeved forearms rotate seamlessly
      steeringWheel.rotation.x = car.steeringAngle * 4.4;
      steeringWheel.updateMatrix();
      const isPortrait = Boolean(opts?.isPortrait);
      syncDynamicArm(leftArm, wristLocalTargets.left, isPortrait);
      syncDynamicArm(rightArm, wristLocalTargets.right, isPortrait);

      // Sync driver hands skin (slight lift at night keeps darker skin tones legible), sleeve & cuff color
      if (opts?.appearance) {
        handSkinMat.color
          .setHex(opts.appearance.skinHex)
          .multiplyScalar(lightsOn > 0.25 ? 1.0 : 0.90);
        const sleeveHex =
          opts.appearance.jacketHex !== opts.appearance.shirtHex
            ? opts.appearance.jacketHex
            : opts.appearance.shirtHex;
        handSleeveMat.color.setHex(sleeveHex);
        _sleeveColorTmp.setHex(sleeveHex).multiplyScalar(0.72);
        armCuffMat.color.copy(_sleeveColorTmp);
      }

      // Shifter position & animated handbrake lever synced identically to gear / handbrake state
      const gear = deriveCarGearLabel(car);
      const gearDisplay = formatCockpitGearLabel(car);
      shifterPivot.rotation.z =
        gear === 'R' ? 0.16 : gear === 'D' ? -0.14 : gear === 'P' ? -0.22 : 0;
      const hbUp = Boolean(car.handbrakeActive) || !car.inCar;
      handbrakePivot.rotation.z = hbUp ? 0.36 : 0.05;

      // Pop cockpit hood slightly ajar when front or engine zone drops below 60%
      const frontHp = car.damageZones?.front ?? carHealth;
      const engineHp = car.damageZones?.engine ?? carHealth;
      hoodPivot.rotation.z = computeCockpitHoodPopAngle(frontHp, engineHp);

      // Refresh live 512x208 instrument cluster (~20Hz idle, instant whenever km/h or D1..D5 gear changes!)
      const currentKmh = Math.round(Math.abs(car.speed) * 6.5);
      if (
        gaugeCanvasRes &&
        gaugeTex &&
        (lastGaugeUpdate < 0 ||
          currentKmh !== lastGaugeKmh ||
          gearDisplay !== lastGaugeGear ||
          simTime - lastGaugeUpdate > 0.05 ||
          simTime < lastGaugeUpdate)
      ) {
        lastGaugeUpdate = simTime;
        lastGaugeKmh = currentKmh;
        lastGaugeGear = gearDisplay;
        drawGaugeCluster(gaugeCanvasRes.ctx, car, carFuel, carHealth, simTime);
        gaugeTex.needsUpdate = true;
      }

      // Quantized fallback rear-view mirror reflection refresh (used when low quality or headless)
      if (!activeLiveMirrorTex && mirrorCanvasRes && mirrorFallbackTex) {
        const zenith = opts?.skyZenithHex ?? 0x3b82f6;
        const horizon = skyHorizonHex;
        const lightsQ = Math.round(lightsOn * 10);
        const hasTrail = Boolean(opts?.hasTrafficBehind);
        const headingQ = Math.round(car.heading * 10);
        const mKey = `${zenith}-${horizon}-${lightsQ}-${hasTrail ? 1 : 0}-${headingQ}-${weatherKind}`;
        if (mKey !== lastMirrorKey) {
          lastMirrorKey = mKey;
          drawRearViewMirror(
            mirrorCanvasRes.ctx,
            zenith,
            horizon,
            lightsQ / 10,
            hasTrail,
            car.heading,
            weatherKind,
          );
          mirrorFallbackTex.needsUpdate = true;
        }
      }

      // Quantized infotainment screen refresh (equalizer quantized at 6Hz on simTime -> freezes strictly on pause!)
      const activeRadio = opts?.radioPlaying ?? radioPlayingState;
      const eqStepNum = activeRadio ? Math.floor(simTime * 6) : 0;
      const eqKey = activeRadio ? String(eqStepNum) : 'off';
      const clockText = opts?.clockText ?? '08:00';
      const cityName = opts?.cityName ?? 'Vila Aurora';
      const iKey = `${clockText}-${cityName}-${weatherKind}-${eqKey}`;
      if (iKey !== lastInfoKey) {
        lastInfoKey = iKey;
        if (infoCanvasRes && infoTex) {
          drawInfotainmentScreen(infoCanvasRes.ctx, clockText, cityName, weatherKind, activeRadio, eqStepNum);
          infoTex.needsUpdate = true;
        }
      }

      // Wet weather: raindrop bead/rivulet shader + dual-wiper sweep clear-arc (strictly driven by simTime)
      const wiperState = computeWiperSweepState(weatherKind, simTime);
      rainPlane.visible = wiperState.isWet;
      rainUniforms.uTime.value = simTime;
      rainUniforms.uWiperAngle.value = wiperState.angle;
      rainUniforms.uRainIntensity.value = wiperState.rainIntensity;
      rainUniforms.uCarSpeed.value = car.speed;
      rainUniforms.uSkyHorizon.value.setHex(skyHorizonHex);
      rainUniforms.uLightsOn.value = lightsOn;

      wiperStalk.rotation.x = Math.PI / 2 + (wiperState.isWet ? 0.22 : 0);
      for (const arm of wiperArms) {
        arm.rotation.z = wiperState.angle;
      }

      // Progressive 3-tier spiderweb windshield cracks synced to damageZones.windshield
      const wsHp = car.damageZones?.windshield ?? carHealth;
      const crackState = computeWindshieldCrackState(wsHp);
      crackMat.opacity = crackState.opacity;
      if (crackCanvasRes && crackTex && crackState.tier !== lastCrackTier) {
        lastCrackTier = crackState.tier;
        drawWindshieldCracks(crackCanvasRes.ctx, crackState.tier);
        crackTex.needsUpdate = true;
      }

      // Keep seat delta strictly synced if caller switched tier externally
      void currentTier;
    },
    dispose() {
      activeLiveMirrorTex = null;
      for (const g of ownedGeos) g.dispose();
      for (const m of ownedMats) m.dispose();
      for (const t of ownedTexs) t.dispose();
    },
  };
}
