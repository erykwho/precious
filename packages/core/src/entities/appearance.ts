import { createPrng, hashSeed } from '../rng/prng.js';

export type HairStyle = 'short' | 'parted' | 'bob' | 'bun' | 'curly' | 'buzz' | 'long' | 'bald';
export type BodyBuild = 'slim' | 'average' | 'broad';
export type FacialHairStyle = 'none' | 'stubble' | 'beard' | 'mustache';
export type GlassesStyle = 'none' | 'round' | 'square';

export interface PlayerAppearance {
  skinHex: number;
  hairHex: number;
  hairStyle: HairStyle;
  bodyBuild: BodyBuild;
  /** Vertical stature scale in [0.92, 1.08] */
  heightScale: number;
  /** Shoulder/torso width multiplier derived from bodyBuild (0.88 | 1.0 | 1.14) */
  shoulderScale: number;
  facialHair: FacialHairStyle;
  glasses: GlassesStyle;
  shirtHex: number;
  jacketHex: number;
  pantsHex: number;
  shoeHex: number;
  accentHex: number;
  umbrellaHex: number;
}

const SKIN_PALETTE: ReadonlyArray<number> = [
  0xf5d0b5, // Very light warm
  0xefc2a1, // Light peach
  0xe8b896, // Light medium
  0xdca37c, // Warm tan
  0xc68b63, // Olive / bronze
  0xa96f49, // Medium brown
  0x845234, // Deep brown
  0x5d3722, // Dark brown
];

const HAIR_PALETTE: ReadonlyArray<number> = [
  0x18181b, // Jet black
  0x2c1b12, // Espresso brown
  0x4a2c1d, // Chestnut
  0x6b3e26, // Light brown
  0x8c4a27, // Auburn
  0xb57c3e, // Golden blonde
  0xd4a762, // Light blonde
  0x9a3412, // Copper red
];

const HAIR_STYLES: ReadonlyArray<HairStyle> = [
  'short',
  'parted',
  'bob',
  'bun',
  'curly',
  'buzz',
  'long',
  'bald',
];

const BODY_BUILDS: ReadonlyArray<BodyBuild> = ['slim', 'average', 'broad'];

const SHIRT_PALETTE: ReadonlyArray<number> = [
  0x2b4c7e,
  0x3f6212,
  0x7c2d12,
  0x4c1d95,
  0x0f766e,
  0x9a3412,
  0x1d4ed8,
  0xbe123c,
  0x334155,
  0xb45309,
];

const JACKET_PALETTE: ReadonlyArray<number> = [
  0x1e3a5f,
  0x27272a,
  0x3f3f46,
  0x365314,
  0x451a03,
  0x1e293b,
  0x4c1d95,
  0x115e59,
];

const PANTS_PALETTE: ReadonlyArray<number> = [
  0x1e293b,
  0x334155,
  0x1f2937,
  0x3f2e21,
  0x292524,
  0x1e3a8a,
];

const SHOE_PALETTE: ReadonlyArray<number> = [
  0x3f2e21,
  0x18181b,
  0x451a03,
  0x334155,
  0x57534e,
];

const ACCENT_PALETTE: ReadonlyArray<number> = [
  0xe2e8f0,
  0xfef3c7,
  0xf1f5f9,
  0xdbeafe,
  0xfce7f3,
];

const UMBRELLA_PALETTE: ReadonlyArray<number> = [
  0x0f766e,
  0x1d4ed8,
  0x991b1b,
  0x4338ca,
  0x334155,
  0xb45309,
];

export const BODY_BUILD_LABELS: Record<BodyBuild, string> = {
  slim: 'Esguio',
  average: 'Médio',
  broad: 'Robusto',
};

export const HAIR_STYLE_LABELS: Record<HairStyle, string> = {
  short: 'Curto',
  parted: 'Dividido',
  bob: 'Chanel',
  bun: 'Coque',
  curly: 'Cacheado',
  buzz: 'Raspado',
  long: 'Longo',
  bald: 'Calvo',
};

function shoulderScaleForBuild(build: BodyBuild): number {
  switch (build) {
    case 'slim':
      return 0.88;
    case 'broad':
      return 1.14;
    case 'average':
    default:
      return 1.0;
  }
}

function pick<T>(arr: ReadonlyArray<T>, rngNext: () => number): T {
  const idx = Math.floor(rngNext() * arr.length) % arr.length;
  return arr[idx]!;
}

/**
 * Deterministically generates a unique physical appearance for a new life from its seed.
 * Zero Math.random() — same seed always produces the exact same character.
 */
export function generatePlayerAppearance(seed: string): PlayerAppearance {
  const next = createPrng(hashSeed(`${seed}:player-appearance:v1`));

  const skinHex = pick(SKIN_PALETTE, next);
  const hairHex = pick(HAIR_PALETTE, next);
  const hairStyle = pick(HAIR_STYLES, next);
  const bodyBuild = pick(BODY_BUILDS, next);
  const heightScale = Math.round((0.92 + next() * 0.16) * 100) / 100;
  const shoulderScale = shoulderScaleForBuild(bodyBuild);

  const facialRoll = next();
  const facialHair: FacialHairStyle =
    facialRoll < 0.56
      ? 'none'
      : facialRoll < 0.74
        ? 'stubble'
        : facialRoll < 0.9
          ? 'beard'
          : 'mustache';

  const glassesRoll = next();
  const glasses: GlassesStyle =
    glassesRoll < 0.72 ? 'none' : glassesRoll < 0.86 ? 'round' : 'square';

  const shirtHex = pick(SHIRT_PALETTE, next);
  const jacketHex = pick(JACKET_PALETTE, next);
  const pantsHex = pick(PANTS_PALETTE, next);
  const shoeHex = pick(SHOE_PALETTE, next);
  const accentHex = pick(ACCENT_PALETTE, next);
  const umbrellaHex = pick(UMBRELLA_PALETTE, next);

  return {
    skinHex,
    hairHex,
    hairStyle,
    bodyBuild,
    heightScale,
    shoulderScale,
    facialHair,
    glasses,
    shirtHex,
    jacketHex,
    pantsHex,
    shoeHex,
    accentHex,
    umbrellaHex,
  };
}

function lerpHex(fromHex: number, toHex: number, t: number): number {
  const k = Math.max(0, Math.min(1, t));
  const fr = (fromHex >> 16) & 0xff;
  const fg = (fromHex >> 8) & 0xff;
  const fb = fromHex & 0xff;
  const tr = (toHex >> 16) & 0xff;
  const tg = (toHex >> 8) & 0xff;
  const tb = toHex & 0xff;
  const r = Math.round(fr + (tr - fr) * k);
  const g = Math.round(fg + (tg - fg) * k);
  const b = Math.round(fb + (tb - fb) * k);
  return (r << 16) | (g << 8) | b;
}

/**
 * Applies progressive visual aging to a character's base appearance.
 * Hair gradually silvers between ages 45 and 75.
 */
export function computeAgedAppearance(base: PlayerAppearance, age: number): PlayerAppearance {
  const safeAge = Number.isFinite(age) ? age : 18;
  if (safeAge <= 45) {
    return base;
  }
  const grayFactor = Math.max(0, Math.min(1, (safeAge - 45) / 30));
  const silverHex = 0xd1d5db;
  return {
    ...base,
    hairHex: lerpHex(base.hairHex, silverHex, grayFactor * 0.88),
  };
}

/**
 * Computes a gentle deterministic movement/endurance multiplier for senior ages.
 * Returns 1.0 up to age 50, tapering smoothly to 0.84 by age 80.
 */
export function computeAgeMovementFactor(age: number): number {
  const safeAge = Number.isFinite(age) ? age : 18;
  if (safeAge <= 50) {
    return 1.0;
  }
  const t = Math.max(0, Math.min(1, (safeAge - 50) / 30));
  return Math.round((1.0 - t * 0.16) * 1000) / 1000;
}

const VALID_HAIR_STYLES = new Set<HairStyle>(HAIR_STYLES);
const VALID_BODY_BUILDS = new Set<BodyBuild>(BODY_BUILDS);
const VALID_FACIAL_HAIR = new Set<FacialHairStyle>(['none', 'stubble', 'beard', 'mustache']);
const VALID_GLASSES = new Set<GlassesStyle>(['none', 'round', 'square']);

function validHex(v: unknown, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 0xffffff
    ? Math.floor(v)
    : fallback;
}

/**
 * Sanitizes a persisted PlayerAppearance, falling back deterministically to the life's seed
 * for legacy saves or malformed fields.
 */
export function sanitizePlayerAppearance(raw: unknown, fallbackSeed: string): PlayerAppearance {
  const fallback = generatePlayerAppearance(fallbackSeed);
  if (!raw || typeof raw !== 'object') {
    return fallback;
  }
  const r = raw as Partial<PlayerAppearance>;
  const bodyBuild =
    typeof r.bodyBuild === 'string' && VALID_BODY_BUILDS.has(r.bodyBuild as BodyBuild)
      ? (r.bodyBuild as BodyBuild)
      : fallback.bodyBuild;
  const heightScale =
    typeof r.heightScale === 'number' && Number.isFinite(r.heightScale)
      ? Math.max(0.92, Math.min(1.08, Math.round(r.heightScale * 100) / 100))
      : fallback.heightScale;

  return {
    skinHex: validHex(r.skinHex, fallback.skinHex),
    hairHex: validHex(r.hairHex, fallback.hairHex),
    hairStyle:
      typeof r.hairStyle === 'string' && VALID_HAIR_STYLES.has(r.hairStyle as HairStyle)
        ? (r.hairStyle as HairStyle)
        : fallback.hairStyle,
    bodyBuild,
    heightScale,
    shoulderScale: shoulderScaleForBuild(bodyBuild),
    facialHair:
      typeof r.facialHair === 'string' && VALID_FACIAL_HAIR.has(r.facialHair as FacialHairStyle)
        ? (r.facialHair as FacialHairStyle)
        : fallback.facialHair,
    glasses:
      typeof r.glasses === 'string' && VALID_GLASSES.has(r.glasses as GlassesStyle)
        ? (r.glasses as GlassesStyle)
        : fallback.glasses,
    shirtHex: validHex(r.shirtHex, fallback.shirtHex),
    jacketHex: validHex(r.jacketHex, fallback.jacketHex),
    pantsHex: validHex(r.pantsHex, fallback.pantsHex),
    shoeHex: validHex(r.shoeHex, fallback.shoeHex),
    accentHex: validHex(r.accentHex, fallback.accentHex),
    umbrellaHex: validHex(r.umbrellaHex, fallback.umbrellaHex),
  };
}

/** Minimal appearance contract accepted from NPC personas and hospital doctor snapshots. */
export interface NpcBaseAppearanceInput {
  skinHex: number;
  hairHex: number;
  shirtHex: number;
  pantsHex: number;
  accentHex: number;
}

/**
 * Deterministically derives a full anatomical PlayerAppearance for an NPC persona
 * (height, build, shoulders, hairstyle, facial hair, glasses, shoes, optional jacket/coat)
 * and applies progressive age-based hair graying. Zero Math.random().
 */
export function deriveNpcCharacterAppearance(
  personaId: string,
  base: NpcBaseAppearanceInput,
  age: number,
): PlayerAppearance {
  const next = createPrng(hashSeed(`${personaId}:npc-appearance:v2`));

  const hairStyle = pick(HAIR_STYLES, next);
  const bodyBuild = pick(BODY_BUILDS, next);
  const heightScale = Math.round((0.93 + next() * 0.14) * 100) / 100;
  const shoulderScale = shoulderScaleForBuild(bodyBuild);

  const facialRoll = next();
  const facialHair: FacialHairStyle =
    facialRoll < 0.62
      ? 'none'
      : facialRoll < 0.78
        ? 'stubble'
        : facialRoll < 0.92
          ? 'beard'
          : 'mustache';

  const glassesRoll = next();
  const glasses: GlassesStyle =
    glassesRoll < 0.7 ? 'none' : glassesRoll < 0.85 ? 'round' : 'square';

  const wearsJacket = next() < 0.58;
  const jacketHex = wearsJacket ? pick(JACKET_PALETTE, next) : base.shirtHex;
  const shoeHex = pick(SHOE_PALETTE, next);
  const umbrellaHex = pick(UMBRELLA_PALETTE, next);

  const full: PlayerAppearance = {
    skinHex: base.skinHex,
    hairHex: base.hairHex,
    hairStyle,
    bodyBuild,
    heightScale,
    shoulderScale,
    facialHair,
    glasses,
    shirtHex: base.shirtHex,
    jacketHex,
    pantsHex: base.pantsHex,
    shoeHex,
    accentHex: base.accentHex,
    umbrellaHex,
  };

  return computeAgedAppearance(full, age);
}

