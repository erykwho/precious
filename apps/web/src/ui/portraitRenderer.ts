import {
  type PortraitMood,
  type PortraitSpec,
  type PortraitStudio3D,
  getSharedPortraitStudio3D,
} from '../engine3d/portraitStudio3d';

export type { PortraitMood, PortraitSpec };
export type CharacterPortraitInput = PortraitSpec;

const MAX_PORTRAIT_CACHE = 96;
const portraitCache = new Map<string, string>();
let portraitRenderVersion = 0;
const portraitUpdateListeners = new Set<() => void>();
let subscribedStudio: PortraitStudio3D | null = null;
let unsubFromStudio: (() => void) | null = null;

function ensureStudioSubscription(): void {
  const studio = getSharedPortraitStudio3D();
  if (subscribedStudio === studio) return;
  unsubFromStudio?.();
  unsubFromStudio = null;
  const hadPreviousStudio = subscribedStudio !== null;
  subscribedStudio = studio;
  if (hadPreviousStudio) {
    // Invalidate any stale 2D fallback entries cached under a previously disposed studio (e.g. React StrictMode remount)
    clearPortraitCache();
  }
  unsubFromStudio = studio.subscribe(() => {
    clearPortraitCache();
    portraitRenderVersion += 1;
    for (const listener of portraitUpdateListeners) {
      try {
        listener();
      } catch {
        // Ignore listener error during portrait version bump
      }
    }
  });
  studio.ensurePreloadStarted();
}

export function clearPortraitCache(): void {
  portraitCache.clear();
}

export function getPortraitRenderVersion(): number {
  return portraitRenderVersion;
}

export function subscribePortraitUpdates(listener: () => void): () => void {
  ensureStudioSubscription();
  portraitUpdateListeners.add(listener);
  return () => {
    portraitUpdateListeners.delete(listener);
  };
}

function storeInPortraitCache(key: string, dataUrl: string): string {
  if (portraitCache.size >= MAX_PORTRAIT_CACHE) {
    const oldestKey = portraitCache.keys().next().value;
    if (oldestKey !== undefined) {
      portraitCache.delete(oldestKey);
    }
  }
  portraitCache.set(key, dataUrl);
  return dataUrl;
}

function hashString(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h;
}

function makeRng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hexToRgb(hex: number): [number, number, number] {
  return [(hex >> 16) & 0xff, (hex >> 8) & 0xff, hex & 0xff];
}

function shadeRgb(hex: number, mul: number, alpha = 1): string {
  const [r, g, b] = hexToRgb(hex);
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  if (alpha >= 0.999) {
    return `rgb(${clamp(r * mul)},${clamp(g * mul)},${clamp(b * mul)})`;
  }
  return `rgba(${clamp(r * mul)},${clamp(g * mul)},${clamp(b * mul)},${alpha.toFixed(3)})`;
}

function mixRgb(hexA: number, hexB: number, t: number, alpha = 1): string {
  const [r1, g1, b1] = hexToRgb(hexA);
  const [r2, g2, b2] = hexToRgb(hexB);
  const k = Math.max(0, Math.min(1, t));
  const r = Math.round(r1 + (r2 - r1) * k);
  const g = Math.round(g1 + (g2 - g1) * k);
  const b = Math.round(b1 + (b2 - b1) * k);
  if (alpha >= 0.999) {
    return `rgb(${r},${g},${b})`;
  }
  return `rgba(${r},${g},${b},${alpha.toFixed(3)})`;
}

export function buildPortraitCacheKey(spec: PortraitSpec): string {
  const a = spec.appearance;
  const ageBin = Math.floor(Math.max(18, Math.min(99, spec.ageYears)) / 5) * 5;
  const mood = spec.mood ?? 'neutral';
  return [
    a.skinHex.toString(16),
    a.hairHex.toString(16),
    a.hairStyle,
    a.bodyBuild,
    a.facialHair,
    a.glasses,
    a.shirtHex.toString(16),
    a.jacketHex.toString(16),
    a.accentHex.toString(16),
    ageBin,
    mood,
    spec.seedKey ?? '',
  ].join('|');
}

function getBackdropColors(mood: PortraitMood): [string, string, string] {
  switch (mood) {
    case 'warm':
      return ['#3b2f24', '#1f2430', '#f59e0b'];
    case 'hurt':
      return ['#3b1d24', '#18141c', '#f87171'];
    case 'tense':
      return ['#272638', '#111520', '#94a3b8'];
    case 'tired':
      return ['#1f2533', '#0f172a', '#64748b'];
    case 'sick':
      return ['#1f2e2b', '#101818', '#5eead4'];
    case 'deceased':
      return ['#27272a', '#111113', '#a1a1aa'];
    case 'neutral':
    default:
      return ['#263247', '#111827', '#7dd3fc'];
  }
}

/**
 * Renders a *The Sims*-style 3D bust portrait via the single shared offscreen `PortraitStudio3D`
 * when CC0 character rigs are loaded, falling back cleanly to the painterly Canvas 2D portrait
 * on frame 0 or when WebGL is unavailable, and caching PNG data URLs in a 96-entry LRU map.
 * Returns null in headless/SSR environments where `document` is unavailable.
 */
export function renderCharacterPortraitDataUrl(spec: PortraitSpec): string | null {
  if (typeof document === 'undefined') {
    return null;
  }

  ensureStudioSubscription();
  const key = buildPortraitCacheKey(spec);
  const cached = portraitCache.get(key);
  if (cached) {
    // Refresh LRU position
    portraitCache.delete(key);
    portraitCache.set(key, cached);
    return cached;
  }

  // Primary path: single-context offscreen 3D bust studio (zero-flash: returns null until CC0 GLBs load)
  const bust3d = getSharedPortraitStudio3D().renderBustDataUrl(spec);
  if (bust3d) {
    return storeInPortraitCache(key, bust3d);
  }

  // Seamless fallback: painterly 2D canvas portrait until CC0 GLBs finish preloading (or when WebGL is unavailable)
  const painterly = renderPainterlyFallbackPortraitDataUrl(spec, key);
  if (painterly) {
    return storeInPortraitCache(key, painterly);
  }
  return null;
}

export function renderPainterlyFallbackPortraitDataUrl(
  spec: PortraitSpec,
  precomputedKey?: string,
): string | null {
  if (typeof document === 'undefined') {
    return null;
  }

  const key = precomputedKey ?? buildPortraitCacheKey(spec);
  const W = 160;
  const H = 192;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return null;
  }

  const a = spec.appearance;
  const mood: PortraitMood = spec.mood ?? 'neutral';
  const age = Math.max(18, Math.min(99, spec.ageYears));
  const rng = makeRng(hashString(key));
  const [bgTop, bgBot, rimHexStr] = getBackdropColors(mood);
  const faceW = a.bodyBuild === 'slim' ? 31 : a.bodyBuild === 'broad' ? 36 : 33.5;
  const shoulderW = a.bodyBuild === 'slim' ? 56 : a.bodyBuild === 'broad' ? 68 : 62;
  const isOlder = age >= 45;
  const isSenior = age >= 62;
  const hasDistinctJacket = a.jacketHex !== a.shirtHex;

  // 1. Painterly moody backdrop gradient + directional light glow
  const bgGrad = ctx.createLinearGradient(0, 0, W * 0.4, H);
  bgGrad.addColorStop(0, bgTop);
  bgGrad.addColorStop(1, bgBot);
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, W, H);

  const glow = ctx.createRadialGradient(W * 0.24, H * 0.26, 8, W * 0.35, H * 0.35, 118);
  glow.addColorStop(0, `${rimHexStr}38`);
  glow.addColorStop(0.55, `${rimHexStr}0e`);
  glow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);

  // Subtle impasto diagonal background brushstrokes
  for (let i = 0; i < 28; i += 1) {
    const bx = rng() * W;
    const by = rng() * H;
    const bw = 24 + rng() * 44;
    const bh = 6 + rng() * 14;
    ctx.save();
    ctx.translate(bx, by);
    ctx.rotate(-0.32 + (rng() - 0.5) * 0.28);
    ctx.fillStyle = rng() > 0.5 ? 'rgba(255,255,255,0.025)' : 'rgba(2,6,23,0.07)';
    ctx.fillRect(-bw * 0.5, -bh * 0.5, bw, bh);
    ctx.restore();
  }

  const cx = W * 0.5;
  const cy = H * 0.44;

  // 2. Shoulders, coat/jacket, lapels, inner shirt
  const outerHex = hasDistinctJacket ? a.jacketHex : a.shirtHex;
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(cx - shoulderW - 10, H + 8);
  ctx.quadraticCurveTo(cx - shoulderW - 4, H - 36, cx - 22, H - 56);
  ctx.lineTo(cx + 22, H - 56);
  ctx.quadraticCurveTo(cx + shoulderW + 4, H - 36, cx + shoulderW + 10, H + 8);
  ctx.closePath();
  const torsoGrad = ctx.createLinearGradient(cx - shoulderW, H - 58, cx + shoulderW, H);
  torsoGrad.addColorStop(0, shadeRgb(outerHex, 1.18));
  torsoGrad.addColorStop(0.45, shadeRgb(outerHex, 0.96));
  torsoGrad.addColorStop(1, shadeRgb(outerHex, 0.52));
  ctx.fillStyle = torsoGrad;
  ctx.fill();

  // Inner shirt V-neck / collar
  ctx.beginPath();
  ctx.moveTo(cx - 20, H - 58);
  ctx.lineTo(cx, H - 10);
  ctx.lineTo(cx + 20, H - 58);
  ctx.closePath();
  ctx.fillStyle = hasDistinctJacket ? shadeRgb(a.shirtHex, 0.95) : shadeRgb(a.accentHex, 0.9);
  ctx.fill();

  // Jacket lapels with crisp light/shadow planes
  if (hasDistinctJacket) {
    ctx.beginPath();
    ctx.moveTo(cx - 20, H - 59);
    ctx.lineTo(cx - 33, H - 38);
    ctx.lineTo(cx - 10, H - 16);
    ctx.lineTo(cx, H - 8);
    ctx.lineTo(cx - 16, H - 55);
    ctx.closePath();
    ctx.fillStyle = shadeRgb(outerHex, 1.24);
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(cx + 20, H - 59);
    ctx.lineTo(cx + 33, H - 38);
    ctx.lineTo(cx + 10, H - 16);
    ctx.lineTo(cx, H - 8);
    ctx.lineTo(cx + 16, H - 55);
    ctx.closePath();
    ctx.fillStyle = shadeRgb(outerHex, 0.68);
    ctx.fill();
  }
  ctx.restore();

  // 3. Back hair mass (bob / long / curly / bun)
  if (a.hairStyle === 'long') {
    ctx.fillStyle = shadeRgb(a.hairHex, 0.68);
    ctx.beginPath();
    ctx.ellipse(cx, cy + 22, faceW + 17, 68, 0, 0, Math.PI * 2);
    ctx.fill();
  } else if (a.hairStyle === 'bob') {
    ctx.fillStyle = shadeRgb(a.hairHex, 0.72);
    ctx.beginPath();
    ctx.ellipse(cx, cy + 8, faceW + 14, 49, 0, 0, Math.PI * 2);
    ctx.fill();
  } else if (a.hairStyle === 'bun') {
    ctx.fillStyle = shadeRgb(a.hairHex, 0.72);
    ctx.beginPath();
    ctx.arc(cx, cy - 48, 17, 0, Math.PI * 2);
    ctx.fill();
  } else if (a.hairStyle === 'curly') {
    ctx.fillStyle = shadeRgb(a.hairHex, 0.74);
    for (let i = 0; i < 9; i += 1) {
      const ang = Math.PI + (i / 8) * Math.PI;
      ctx.beginPath();
      ctx.arc(
        cx + Math.cos(ang) * (faceW + 7),
        cy - 8 + Math.sin(ang) * 38,
        15 + (i % 2) * 3,
        0,
        Math.PI * 2,
      );
      ctx.fill();
    }
  }

  // 4. Anatomical neck & clavicle shading + cast shadow beneath jaw
  const neckW = a.bodyBuild === 'slim' ? 14 : a.bodyBuild === 'broad' ? 17.5 : 15.5;
  const neckGrad = ctx.createLinearGradient(cx - neckW, cy + 30, cx + neckW, cy + 62);
  neckGrad.addColorStop(0, shadeRgb(a.skinHex, 0.94));
  neckGrad.addColorStop(0.65, shadeRgb(a.skinHex, 0.78));
  neckGrad.addColorStop(1, shadeRgb(a.skinHex, 0.58));
  ctx.fillStyle = neckGrad;
  ctx.beginPath();
  ctx.moveTo(cx - neckW, cy + 28);
  ctx.lineTo(cx + neckW, cy + 28);
  ctx.lineTo(cx + neckW + 4, H - 44);
  ctx.quadraticCurveTo(cx, H - 28, cx - neckW - 4, H - 44);
  ctx.closePath();
  ctx.fill();

  // Jaw shadow on neck
  ctx.fillStyle = shadeRgb(a.skinHex, 0.42, 0.45);
  ctx.beginPath();
  ctx.ellipse(cx + 2, cy + 40, neckW + 1, 10, 0, 0, Math.PI * 2);
  ctx.fill();

  // 5. Ears
  for (const side of [-1, 1]) {
    ctx.fillStyle = side === -1 ? shadeRgb(a.skinHex, 0.9) : shadeRgb(a.skinHex, 0.72);
    ctx.beginPath();
    ctx.ellipse(cx + side * (faceW - 1), cy + 1, 6.2, 11.5, side * 0.14, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = shadeRgb(a.skinHex, 0.55, 0.45);
    ctx.beginPath();
    ctx.ellipse(cx + side * (faceW - 0.8), cy + 1.5, 2.8, 6.2, side * 0.14, 0, Math.PI * 2);
    ctx.fill();
  }

  // 6. Sculpted face contour (broad cranium, cheekbones, tapered jaw & chin)
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(cx - faceW, cy - 12);
  ctx.bezierCurveTo(cx - faceW - 1, cy - 48, cx - 18, cy - 52, cx, cy - 52);
  ctx.bezierCurveTo(cx + 18, cy - 52, cx + faceW + 1, cy - 48, cx + faceW, cy - 12);
  ctx.bezierCurveTo(cx + faceW, cy + 12, cx + faceW * 0.84, cy + 28, cx + 11, cy + 40);
  ctx.quadraticCurveTo(cx, cy + 45, cx - 11, cy + 40);
  ctx.bezierCurveTo(cx - faceW * 0.84, cy + 28, cx - faceW, cy + 12, cx - faceW, cy - 12);
  ctx.closePath();

  const skinGrad = ctx.createLinearGradient(cx - faceW, cy - 30, cx + faceW, cy + 36);
  skinGrad.addColorStop(0, shadeRgb(a.skinHex, 1.15));
  skinGrad.addColorStop(0.45, shadeRgb(a.skinHex, 1.0));
  skinGrad.addColorStop(0.82, shadeRgb(a.skinHex, 0.78));
  skinGrad.addColorStop(1, shadeRgb(a.skinHex, 0.62));
  ctx.fillStyle = skinGrad;
  ctx.fill();

  ctx.clip();

  // Warm cheekbone blush / sick pallor tint
  const cheekTint = mood === 'sick' ? 0x86efac : mood === 'hurt' ? 0xef4444 : 0xe07a5f;
  const cheekAlpha = mood === 'sick' ? 0.14 : mood === 'warm' ? 0.2 : 0.12;
  ctx.fillStyle = mixRgb(a.skinHex, cheekTint, 0.55, cheekAlpha);
  ctx.beginPath();
  ctx.ellipse(cx - 17, cy + 8, 12, 7.5, -0.1, 0, Math.PI * 2);
  ctx.ellipse(cx + 17, cy + 8, 12, 7.5, 0.1, 0, Math.PI * 2);
  ctx.fill();

  // Forehead highlight plane
  ctx.fillStyle = 'rgba(255,248,235,0.14)';
  ctx.beginPath();
  ctx.ellipse(cx - 7, cy - 26, 17, 10, -0.18, 0, Math.PI * 2);
  ctx.fill();

  // Eye socket ambient occlusion
  for (const side of [-1, 1]) {
    ctx.fillStyle = shadeRgb(a.skinHex, 0.58, 0.26);
    ctx.beginPath();
    ctx.ellipse(cx + side * 13.5, cy - 4, 10, 6.2, side * 0.1, 0, Math.PI * 2);
    ctx.fill();
  }

  // Facial hair (stubble / contoured beard)
  if (a.facialHair === 'stubble') {
    ctx.fillStyle = shadeRgb(a.hairHex, 0.72, 0.22);
    ctx.beginPath();
    ctx.ellipse(cx, cy + 28, faceW * 0.86, 20, 0, 0, Math.PI * 2);
    ctx.fill();
  } else if (a.facialHair === 'beard') {
    const bGrad = ctx.createLinearGradient(cx - faceW, cy + 12, cx + faceW, cy + 44);
    bGrad.addColorStop(0, shadeRgb(a.hairHex, 1.05));
    bGrad.addColorStop(1, shadeRgb(a.hairHex, 0.62));
    ctx.fillStyle = bGrad;
    ctx.beginPath();
    ctx.moveTo(cx - faceW + 2, cy + 6);
    ctx.quadraticCurveTo(cx - faceW + 4, cy + 32, cx, cy + 46);
    ctx.quadraticCurveTo(cx + faceW - 4, cy + 32, cx + faceW - 2, cy + 6);
    ctx.quadraticCurveTo(cx + 18, cy + 22, cx, cy + 21);
    ctx.quadraticCurveTo(cx - 18, cy + 22, cx - faceW + 2, cy + 6);
    ctx.closePath();
    ctx.fill();
  }

  // Subtle rim light on left jaw
  ctx.strokeStyle = `${rimHexStr}55`;
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(cx - faceW + 1, cy - 10);
  ctx.bezierCurveTo(cx - faceW + 1, cy + 14, cx - faceW * 0.72, cy + 28, cx - 10, cy + 39);
  ctx.stroke();

  ctx.restore();

  // 7. Nose bridge, tip & nostrils
  ctx.strokeStyle = shadeRgb(a.skinHex, 1.24, 0.45);
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(cx - 2.5, cy - 6);
  ctx.lineTo(cx - 3, cy + 10);
  ctx.stroke();

  ctx.fillStyle = shadeRgb(a.skinHex, 0.62, 0.42);
  ctx.beginPath();
  ctx.ellipse(cx + 2, cy + 12, 6.2, 3.2, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = shadeRgb(a.skinHex, 0.42, 0.55);
  ctx.beginPath();
  ctx.arc(cx - 3.6, cy + 12.2, 1.5, 0, Math.PI * 2);
  ctx.arc(cx + 3.6, cy + 12.2, 1.5, 0, Math.PI * 2);
  ctx.fill();

  // 8. Eyes, irises, catchlights & expressive eyebrows
  const eyesClosed = mood === 'deceased';
  const browTilt = mood === 'tense' || mood === 'hurt' ? 2.4 : mood === 'warm' ? -1.4 : 0;
  for (const side of [-1, 1]) {
    const ex = cx + side * 13.5;
    const ey = cy - 4;
    if (eyesClosed) {
      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = 1.9;
      ctx.beginPath();
      ctx.moveTo(ex - 6.5, ey + 0.5);
      ctx.quadraticCurveTo(ex, ey + 3.5, ex + 6.5, ey + 0.5);
      ctx.stroke();
    } else {
      // Sclera almond shape
      const lidDrop = mood === 'tired' || mood === 'sick' ? 1.8 : 0;
      ctx.fillStyle = mood === 'tired' ? '#e2e8f0' : '#f8fafc';
      ctx.beginPath();
      ctx.moveTo(ex - 6.8, ey + 0.5);
      ctx.quadraticCurveTo(ex, ey - 4.5 + lidDrop, ex + 6.8, ey + 0.5);
      ctx.quadraticCurveTo(ex, ey + 4.2, ex - 6.8, ey + 0.5);
      ctx.closePath();
      ctx.fill();

      // Iris & pupil
      const irisHex = (hashString(key) & 3) === 0 ? 0x3b6e5c : 0x3f2e21;
      ctx.fillStyle = shadeRgb(irisHex, 1.0);
      ctx.beginPath();
      ctx.arc(ex - 0.5, ey + 0.3, 3.0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.arc(ex - 0.5, ey + 0.3, 1.45, 0, Math.PI * 2);
      ctx.fill();

      // Catchlight dot
      ctx.fillStyle = 'rgba(255,255,255,0.88)';
      ctx.beginPath();
      ctx.arc(ex - 1.5, ey - 0.7, 0.95, 0, Math.PI * 2);
      ctx.fill();

      // Upper lash line
      ctx.strokeStyle = '#1c1917';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(ex - 7.2, ey + 0.6);
      ctx.quadraticCurveTo(ex, ey - 4.8 + lidDrop, ex + 7.2, ey + 0.6);
      ctx.stroke();
    }

    // Expressive eyebrow
    ctx.strokeStyle = shadeRgb(a.hairHex, 0.78, 0.92);
    ctx.lineWidth = 2.6;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(ex - 7.5 * side, ey - 8.2 + browTilt);
    ctx.quadraticCurveTo(ex, ey - 10.6, ex + 7.5 * side, ey - 8.0);
    ctx.stroke();
  }

  // 9. Mouth / mustache
  const my = cy + 23.5;
  if (a.facialHair === 'mustache' || a.facialHair === 'beard') {
    ctx.fillStyle = shadeRgb(a.hairHex, 0.76);
    ctx.beginPath();
    ctx.ellipse(cx, my - 3.6, 10.5, 3.6, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  const mouthCurve = mood === 'warm' ? 3.5 : mood === 'hurt' || mood === 'tense' ? -2.2 : 0.6;
  ctx.strokeStyle = mixRgb(a.skinHex, 0x6b2c2c, 0.58, 0.9);
  ctx.lineWidth = 2.0;
  ctx.beginPath();
  ctx.moveTo(cx - 8.5, my);
  ctx.quadraticCurveTo(cx, my + mouthCurve, cx + 8.5, my);
  ctx.stroke();

  ctx.fillStyle = 'rgba(255,240,230,0.16)';
  ctx.beginPath();
  ctx.ellipse(cx, my + 2.8, 5.2, 1.5, 0, 0, Math.PI * 2);
  ctx.fill();

  // 10. Subtle age lines
  if (isOlder) {
    ctx.strokeStyle = shadeRgb(a.skinHex, 0.55, isSenior ? 0.42 : 0.26);
    ctx.lineWidth = 1.0;
    ctx.beginPath();
    ctx.moveTo(cx - 14, cy - 27);
    ctx.quadraticCurveTo(cx, cy - 30, cx + 14, cy - 27);
    if (isSenior) {
      ctx.moveTo(cx - 10, cy - 33);
      ctx.quadraticCurveTo(cx, cy - 35.5, cx + 10, cy - 33);
      // Nasolabial folds
      ctx.moveTo(cx - 8, cy + 12);
      ctx.quadraticCurveTo(cx - 15, cy + 19, cx - 12, cy + 27);
      ctx.moveTo(cx + 8, cy + 12);
      ctx.quadraticCurveTo(cx + 15, cy + 19, cx + 12, cy + 27);
    }
    ctx.stroke();
  }

  // 11. Subtle facial bruise/bandage when hurt
  if (mood === 'hurt') {
    ctx.fillStyle = 'rgba(136,19,55,0.28)';
    ctx.beginPath();
    ctx.ellipse(cx + 19, cy + 6, 7.5, 4.5, 0.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.save();
    ctx.translate(cx - 18, cy + 11);
    ctx.rotate(-0.22);
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(-7, -2.8, 14, 5.6);
    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(-2.5, -2.4, 5, 4.8);
    ctx.restore();
  }

  // 12. Glasses with subtle sky-reflection glint
  if (a.glasses !== 'none') {
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 2.0;
    for (const side of [-1, 1]) {
      const gx = cx + side * 13.5;
      const gy = cy - 4;
      ctx.fillStyle = 'rgba(186,230,253,0.14)';
      if (a.glasses === 'round') {
        ctx.beginPath();
        ctx.arc(gx, gy, 9.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.rect(gx - 10, gy - 7.5, 20, 15);
        ctx.fill();
        ctx.stroke();
      }
      ctx.strokeStyle = 'rgba(255,255,255,0.42)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(gx - 5, gy - 4);
      ctx.lineTo(gx - 1, gy + 2);
      ctx.stroke();
      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = 2.0;
    }
    ctx.beginPath();
    ctx.moveTo(cx - 3.6, cy - 4);
    ctx.lineTo(cx + 3.6, cy - 4);
    ctx.stroke();
  }

  // 13. Layered volumetric front hair & specular sheen
  if (a.hairStyle === 'bald') {
    ctx.fillStyle = 'rgba(255,255,255,0.22)';
    ctx.beginPath();
    ctx.ellipse(cx - 8, cy - 39, 13, 6, -0.25, 0, Math.PI * 2);
    ctx.fill();
  } else {
    const hairGrad = ctx.createLinearGradient(cx - faceW, cy - 58, cx + faceW, cy - 12);
    hairGrad.addColorStop(0, shadeRgb(a.hairHex, 1.28));
    hairGrad.addColorStop(0.5, shadeRgb(a.hairHex, 1.0));
    hairGrad.addColorStop(1, shadeRgb(a.hairHex, 0.68));
    ctx.fillStyle = hairGrad;
    ctx.globalAlpha = a.hairStyle === 'buzz' ? 0.68 : 1.0;

    ctx.beginPath();
    ctx.moveTo(cx - faceW - 2, cy - 14);
    ctx.bezierCurveTo(cx - faceW - 8, cy - 54, cx - 18, cy - 62, cx, cy - 60);
    ctx.bezierCurveTo(cx + 22, cy - 62, cx + faceW + 8, cy - 54, cx + faceW + 2, cy - 14);
    if (a.hairStyle === 'parted' || a.hairStyle === 'bob' || a.hairStyle === 'long') {
      ctx.quadraticCurveTo(cx + 18, cy - 36, cx - 4, cy - 28);
      ctx.quadraticCurveTo(cx - 22, cy - 34, cx - faceW - 2, cy - 14);
    } else if (a.hairStyle === 'curly') {
      ctx.quadraticCurveTo(cx + 18, cy - 28, cx, cy - 32);
      ctx.quadraticCurveTo(cx - 18, cy - 28, cx - faceW - 2, cy - 14);
    } else {
      ctx.quadraticCurveTo(cx + 14, cy - 36, cx, cy - 37);
      ctx.quadraticCurveTo(cx - 14, cy - 36, cx - faceW - 2, cy - 14);
    }
    ctx.closePath();
    ctx.fill();

    // Painterly curved hair sheen highlights
    ctx.strokeStyle = shadeRgb(a.hairHex, 1.55, 0.36);
    ctx.lineWidth = 3.2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx - 20, cy - 46);
    ctx.quadraticCurveTo(cx - 4, cy - 52, cx + 10, cy - 46);
    ctx.stroke();
    ctx.globalAlpha = 1.0;
  }

  // 14. Dignified muted memorial wash when deceased
  if (mood === 'deceased') {
    ctx.fillStyle = 'rgba(24,24,27,0.34)';
    ctx.fillRect(0, 0, W, H);
  }

  // 15. Soft vignette framing portrait edge
  const vig = ctx.createRadialGradient(cx, cy, 42, cx, cy + 8, 118);
  vig.addColorStop(0, 'rgba(0,0,0,0)');
  vig.addColorStop(1, 'rgba(2,6,23,0.62)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, W, H);

  try {
    return canvas.toDataURL('image/png');
  } catch {
    return null;
  }
}
