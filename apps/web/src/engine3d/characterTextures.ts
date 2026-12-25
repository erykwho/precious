import * as THREE from 'three';
import { createSeededRng as makeRng } from './mathUtils';

export interface CharacterTextures {
  skinColorMul: THREE.CanvasTexture | null;
  faceColorMul: THREE.CanvasTexture | null;
  skinBump: THREE.CanvasTexture | null;
  skinRough: THREE.CanvasTexture | null;
  fabricColorMul: THREE.CanvasTexture | null;
  fabricBump: THREE.CanvasTexture | null;
  fabricRough: THREE.CanvasTexture | null;
  denimColorMul: THREE.CanvasTexture | null;
  denimBump: THREE.CanvasTexture | null;
  denimRough: THREE.CanvasTexture | null;
  leatherBump: THREE.CanvasTexture | null;
  leatherRough: THREE.CanvasTexture | null;
  hairColorMul: THREE.CanvasTexture | null;
  hairBump: THREE.CanvasTexture | null;
  stubbleAlpha: THREE.CanvasTexture | null;
  buzzAlpha: THREE.CanvasTexture | null;
  eyeTex: THREE.CanvasTexture | null;
  umbrellaCanopyTex: THREE.CanvasTexture | null;
  contactShadowTex: THREE.CanvasTexture | null;
  watchDialTex: THREE.CanvasTexture | null;
  dispose: () => void;
}

// makeRng imported from ./mathUtils

function createCanvas(w: number, h: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  return { canvas, ctx };
}

function finalizeTexture(
  canvas: HTMLCanvasElement,
  isColor: boolean,
  repeatX = 1,
  repeatY = 1,
  wrap: THREE.Wrapping = THREE.RepeatWrapping,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = wrap;
  tex.wrapT = wrap;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 4;
  tex.userData.shared = true;
  tex.needsUpdate = true;
  return tex;
}

function makeNoiseBuffer(size: number, seed: number): Float32Array {
  const rng = makeRng(seed);
  const buf = new Float32Array(size * size);
  for (let i = 0; i < buf.length; i += 1) buf[i] = rng();
  return buf;
}

function sampleTileable(buf: Float32Array, size: number, x: number, y: number): number {
  const x0 = ((Math.floor(x) % size) + size) % size;
  const y0 = ((Math.floor(y) % size) + size) % size;
  const x1 = (x0 + 1) % size;
  const y1 = (y0 + 1) % size;
  const fx = x - Math.floor(x);
  const fy = y - Math.floor(y);
  const v00 = buf[y0 * size + x0]!;
  const v10 = buf[y0 * size + x1]!;
  const v01 = buf[y1 * size + x0]!;
  const v11 = buf[y1 * size + x1]!;
  return (v00 * (1 - fx) + v10 * fx) * (1 - fy) + (v01 * (1 - fx) + v11 * fx) * fy;
}

/**
 * Generates shared procedural PBR canvas maps for all 3D characters.
 * Returns null texture slots cleanly in headless Node/Vitest environments.
 */
export function createCharacterTextures(): CharacterTextures {
  const created: THREE.CanvasTexture[] = [];
  const track = (t: THREE.CanvasTexture | null): THREE.CanvasTexture | null => {
    if (t) created.push(t);
    return t;
  };

  // --- Skin micro-pore color mul, bump & roughness ---
  let skinColorMul: THREE.CanvasTexture | null = null;
  let skinBump: THREE.CanvasTexture | null = null;
  let skinRough: THREE.CanvasTexture | null = null;
  const skinC = createCanvas(128, 128);
  const skinB = createCanvas(128, 128);
  const skinR = createCanvas(128, 128);
  if (skinC && skinB && skinR) {
    const nFine = makeNoiseBuffer(64, 1011);
    const nMed = makeNoiseBuffer(16, 2027);
    const imgC = skinC.ctx.createImageData(128, 128);
    const imgB = skinB.ctx.createImageData(128, 128);
    const imgR = skinR.ctx.createImageData(128, 128);
    for (let y = 0; y < 128; y += 1) {
      for (let x = 0; x < 128; x += 1) {
        const fine = sampleTileable(nFine, 64, x * 0.5, y * 0.5);
        const med = sampleTileable(nMed, 16, x * 0.125, y * 0.125);
        const pores = fine * 0.6 + med * 0.4;
        const idx = (y * 128 + x) * 4;

        // Subtle warm variation (subsurface warmth in midtones, never washes out dark tones)
        const baseMul = 232 + Math.round((pores - 0.5) * 24);
        imgC.data[idx] = Math.min(255, baseMul + 5);
        imgC.data[idx + 1] = Math.min(255, baseMul - 1);
        imgC.data[idx + 2] = Math.max(0, baseMul - 5);
        imgC.data[idx + 3] = 255;

        const bVal = Math.max(0, Math.min(255, Math.round(118 + (fine - 0.5) * 58 + (med - 0.5) * 32)));
        imgB.data[idx] = bVal;
        imgB.data[idx + 1] = bVal;
        imgB.data[idx + 2] = bVal;
        imgB.data[idx + 3] = 255;

        // Skin roughness 0.52..0.72 (grayscale 133..184)
        const rVal = Math.max(130, Math.min(188, Math.round(156 + (pores - 0.5) * 44)));
        imgR.data[idx] = rVal;
        imgR.data[idx + 1] = rVal;
        imgR.data[idx + 2] = rVal;
        imgR.data[idx + 3] = 255;
      }
    }
    skinC.ctx.putImageData(imgC, 0, 0);
    skinB.ctx.putImageData(imgB, 0, 0);
    skinR.ctx.putImageData(imgR, 0, 0);
    skinColorMul = track(finalizeTexture(skinC.canvas, true, 2, 2));
    skinBump = track(finalizeTexture(skinB.canvas, false, 2, 2));
    skinRough = track(finalizeTexture(skinR.canvas, false, 2, 2));
  }

  // --- Dedicated cranial/facial shading multiplier (u=0.5 front face, ClampToEdge, zero shader fork) ---
  let faceColorMul: THREE.CanvasTexture | null = null;
  const faceC = createCanvas(128, 128);
  if (faceC && skinC) {
    const fCtx = faceC.ctx;
    fCtx.drawImage(skinC.canvas, 0, 0);

    // Subtle orbital socket & brow warmth (u ~ 0.438 / 0.562, v ~ 0.448)
    for (const uEye of [56, 72]) {
      const sock = fCtx.createRadialGradient(uEye, 57, 2, uEye, 57, 13);
      sock.addColorStop(0, 'rgba(98,64,56,0.16)');
      sock.addColorStop(0.6, 'rgba(116,78,66,0.08)');
      sock.addColorStop(1, 'rgba(116,78,66,0)');
      fCtx.fillStyle = sock;
      fCtx.fillRect(uEye - 14, 43, 28, 28);
    }

    // Gentle rosy cheekbone warmth (u ~ 0.406 / 0.594, v ~ 0.56)
    for (const uCheek of [51, 77]) {
      const blush = fCtx.createRadialGradient(uCheek, 72, 1, uCheek, 72, 13);
      blush.addColorStop(0, 'rgba(218,126,110,0.16)');
      blush.addColorStop(0.55, 'rgba(210,122,108,0.07)');
      blush.addColorStop(1, 'rgba(210,122,108,0)');
      fCtx.fillStyle = blush;
      fCtx.fillRect(uCheek - 14, 58, 28, 28);
    }

    // Soft forehead & nose-bridge highlight planes
    const foreHi = fCtx.createRadialGradient(64, 42, 2, 64, 42, 18);
    foreHi.addColorStop(0, 'rgba(255,248,236,0.13)');
    foreHi.addColorStop(1, 'rgba(255,248,236,0)');
    fCtx.fillStyle = foreHi;
    fCtx.fillRect(46, 24, 36, 36);

    const noseHi = fCtx.createRadialGradient(64, 65, 1, 64, 65, 10);
    noseHi.addColorStop(0, 'rgba(255,248,236,0.12)');
    noseHi.addColorStop(1, 'rgba(255,248,236,0)');
    fCtx.fillStyle = noseHi;
    fCtx.fillRect(54, 55, 20, 20);

    // Subtle jaw / under-chin occlusion shadow for crisp head-to-neck separation
    const chinGrad = fCtx.createLinearGradient(0, 92, 0, 128);
    chinGrad.addColorStop(0, 'rgba(74,48,38,0)');
    chinGrad.addColorStop(0.55, 'rgba(68,44,34,0.14)');
    chinGrad.addColorStop(1, 'rgba(54,34,26,0.26)');
    fCtx.fillStyle = chinGrad;
    fCtx.fillRect(0, 92, 128, 36);

    faceColorMul = track(finalizeTexture(faceC.canvas, true, 1, 1, THREE.ClampToEdgeWrapping));
  }

  // --- Woven Fabric (shirts & jackets) ---
  let fabricColorMul: THREE.CanvasTexture | null = null;
  let fabricBump: THREE.CanvasTexture | null = null;
  let fabricRough: THREE.CanvasTexture | null = null;
  const fabC = createCanvas(128, 128);
  const fabB = createCanvas(128, 128);
  const fabR = createCanvas(128, 128);
  if (fabC && fabB && fabR) {
    const nFab = makeNoiseBuffer(32, 3037);
    const imgC = fabC.ctx.createImageData(128, 128);
    const imgB = fabB.ctx.createImageData(128, 128);
    const imgR = fabR.ctx.createImageData(128, 128);
    for (let y = 0; y < 128; y += 1) {
      for (let x = 0; x < 128; x += 1) {
        const warp = Math.sin(x * Math.PI * 0.5) * 0.5 + 0.5;
        const weft = Math.sin(y * Math.PI * 0.5) * 0.5 + 0.5;
        const checker = ((x >> 1) + (y >> 1)) & 1;
        const weave = checker ? warp * 0.72 + weft * 0.28 : weft * 0.72 + warp * 0.28;
        const jitter = sampleTileable(nFab, 32, x * 0.25, y * 0.25);
        const v = weave * 0.75 + jitter * 0.25;
        const idx = (y * 128 + x) * 4;

        const cVal = Math.max(216, Math.min(255, Math.round(226 + v * 28)));
        const bVal = Math.round(80 + v * 140);
        // Subtle vertical garment seam stitching (x === 64), ribbed hem shadow (y >= 118),
        // and horizontal shoulder yoke crease (y === 24..26)
        const isSeam = Math.abs(x - 64) <= 1 && (y % 6 < 4);
        const isHem = y >= 118;
        const isHemRib = isHem && ((x >> 1) & 1) === 0;
        const isYoke = y >= 24 && y <= 26;
        // Subtle waist/elbow/knee crease fold waves baked into shared fabric maps (zero extra shaders)
        const creaseWave = Math.sin((y / 128) * Math.PI * 6 + Math.sin((x / 128) * Math.PI * 2) * 0.6);
        const creaseMask =
          Math.exp(-((y - 54) ** 2) / 90) * 0.7 +
          Math.exp(-((y - 88) ** 2) / 110) * 0.55;
        const foldDelta = creaseWave * creaseMask;
        const seamDarken =
          (isSeam ? 18 : 0) +
          (isYoke ? 16 : 0) +
          (isHem ? (isHemRib ? 22 : 10) : 0) +
          Math.round(Math.max(0, -foldDelta) * 14);
        const seamBump =
          (isSeam ? -48 : 0) +
          (isYoke ? -42 : 0) +
          (isHemRib ? 36 : isHem ? -18 : 0) +
          Math.round(foldDelta * 26);

        const cFinal = Math.max(172, Math.min(255, cVal - seamDarken));
        imgC.data[idx] = cFinal;
        imgC.data[idx + 1] = cFinal;
        imgC.data[idx + 2] = cFinal;
        imgC.data[idx + 3] = 255;

        const bFinal = Math.max(0, Math.min(255, bVal + seamBump));
        imgB.data[idx] = bFinal;
        imgB.data[idx + 1] = bFinal;
        imgB.data[idx + 2] = bFinal;
        imgB.data[idx + 3] = 255;

        // Roughness 0.76..0.94 (194..240)
        const rVal = Math.round(202 + (1 - v) * 36);
        imgR.data[idx] = rVal;
        imgR.data[idx + 1] = rVal;
        imgR.data[idx + 2] = rVal;
        imgR.data[idx + 3] = 255;
      }
    }
    fabC.ctx.putImageData(imgC, 0, 0);
    fabB.ctx.putImageData(imgB, 0, 0);
    fabR.ctx.putImageData(imgR, 0, 0);
    fabricColorMul = track(finalizeTexture(fabC.canvas, true, 3, 3));
    fabricBump = track(finalizeTexture(fabB.canvas, false, 3, 3));
    fabricRough = track(finalizeTexture(fabR.canvas, false, 3, 3));
  }

  // --- Diagonal Twill Denim (trousers) ---
  let denimColorMul: THREE.CanvasTexture | null = null;
  let denimBump: THREE.CanvasTexture | null = null;
  let denimRough: THREE.CanvasTexture | null = null;
  const denC = createCanvas(128, 128);
  const denB = createCanvas(128, 128);
  const denR = createCanvas(128, 128);
  if (denC && denB && denR) {
    const nDen = makeNoiseBuffer(32, 4049);
    const imgC = denC.ctx.createImageData(128, 128);
    const imgB = denB.ctx.createImageData(128, 128);
    const imgR = denR.ctx.createImageData(128, 128);
    for (let y = 0; y < 128; y += 1) {
      for (let x = 0; x < 128; x += 1) {
        const diag = Math.sin((x + y) * 0.785) * 0.5 + 0.5;
        const grain = sampleTileable(nDen, 32, x * 0.25, y * 0.125);
        const v = diag * 0.65 + grain * 0.35;
        const idx = (y * 128 + x) * 4;

        const cVal = Math.max(208, Math.min(255, Math.round(218 + v * 36)));
        imgC.data[idx] = cVal;
        imgC.data[idx + 1] = cVal;
        imgC.data[idx + 2] = Math.min(255, cVal + 3);
        imgC.data[idx + 3] = 255;

        const bVal = Math.round(72 + v * 155);
        imgB.data[idx] = bVal;
        imgB.data[idx + 1] = bVal;
        imgB.data[idx + 2] = bVal;
        imgB.data[idx + 3] = 255;

        // Roughness 0.82..0.96
        const rVal = Math.round(212 + (1 - v) * 32);
        imgR.data[idx] = rVal;
        imgR.data[idx + 1] = rVal;
        imgR.data[idx + 2] = rVal;
        imgR.data[idx + 3] = 255;
      }
    }
    denC.ctx.putImageData(imgC, 0, 0);
    denB.ctx.putImageData(imgB, 0, 0);
    denR.ctx.putImageData(imgR, 0, 0);
    denimColorMul = track(finalizeTexture(denC.canvas, true, 3, 4));
    denimBump = track(finalizeTexture(denB.canvas, false, 3, 4));
    denimRough = track(finalizeTexture(denR.canvas, false, 3, 4));
  }

  // --- Leather pebble grain (shoes, belt, umbrella handle, watch strap) ---
  let leatherBump: THREE.CanvasTexture | null = null;
  let leatherRough: THREE.CanvasTexture | null = null;
  const leaB = createCanvas(128, 128);
  const leaR = createCanvas(128, 128);
  if (leaB && leaR) {
    const nL = makeNoiseBuffer(32, 5059);
    const imgB = leaB.ctx.createImageData(128, 128);
    const imgR = leaR.ctx.createImageData(128, 128);
    for (let y = 0; y < 128; y += 1) {
      for (let x = 0; x < 128; x += 1) {
        const g1 = sampleTileable(nL, 32, x * 0.4, y * 0.4);
        const g2 = sampleTileable(nL, 32, x * 0.8 + 7, y * 0.8 + 3);
        const cell = Math.sin(x * 0.7 + g1 * 2.2) * Math.sin(y * 0.7 + g2 * 2.2) * 0.5 + 0.5;
        const idx = (y * 128 + x) * 4;
        const bVal = Math.round(90 + cell * 115);
        imgB.data[idx] = bVal;
        imgB.data[idx + 1] = bVal;
        imgB.data[idx + 2] = bVal;
        imgB.data[idx + 3] = 255;

        const rVal = Math.round(102 + (1 - cell) * 52); // 0.40..0.60
        imgR.data[idx] = rVal;
        imgR.data[idx + 1] = rVal;
        imgR.data[idx + 2] = rVal;
        imgR.data[idx + 3] = 255;
      }
    }
    leaB.ctx.putImageData(imgB, 0, 0);
    leaR.ctx.putImageData(imgR, 0, 0);
    leatherBump = track(finalizeTexture(leaB.canvas, false, 2, 2));
    leatherRough = track(finalizeTexture(leaR.canvas, false, 2, 2));
  }

  // --- Hair directional strand streaks ---
  let hairColorMul: THREE.CanvasTexture | null = null;
  let hairBump: THREE.CanvasTexture | null = null;
  const hC = createCanvas(128, 128);
  const hB = createCanvas(128, 128);
  if (hC && hB) {
    const rng = makeRng(6067);
    // Soft anisotropic strand streaks + subtle sinusoidal lock modulation (seamless X/Y)
    const imgHC = hC.ctx.createImageData(128, 128);
    const imgHB = hB.ctx.createImageData(128, 128);
    for (let y = 0; y < 128; y += 1) {
      const yNorm = y / 128;
      // Gentle crown-to-tip sheen band (subtle anisotropic highlight)
      const sheenBand = Math.exp(-((yNorm - 0.34) ** 2) / 0.032) * 18;
      const rootAO = Math.min(1, yNorm * 4.5) * 0.14 + 0.86;
      for (let x = 0; x < 128; x += 1) {
        const wave = Math.sin(yNorm * Math.PI * 2 + x * 0.09817477) * 1.1;
        const s1 = Math.sin((x + wave) * 0.49087385);
        const s2 = Math.sin((x + wave * 0.7) * 1.47262155 + 1.1);
        const s3 = Math.sin((x - wave * 0.4) * 2.94524311 + 2.3);
        const strand = s1 * 0.42 + s2 * 0.38 + s3 * 0.2;
        const idx = (y * 128 + x) * 4;
        const cVal = Math.max(148, Math.min(255, Math.round((206 + strand * 30 + sheenBand) * rootAO)));
        imgHC.data[idx] = cVal;
        imgHC.data[idx + 1] = cVal;
        imgHC.data[idx + 2] = cVal;
        imgHC.data[idx + 3] = 255;
        const bVal = Math.max(40, Math.min(240, Math.round(128 + strand * 68)));
        imgHB.data[idx] = bVal;
        imgHB.data[idx + 1] = bVal;
        imgHB.data[idx + 2] = bVal;
        imgHB.data[idx + 3] = 255;
      }
    }
    hC.ctx.putImageData(imgHC, 0, 0);
    hB.ctx.putImageData(imgHB, 0, 0);
    // Fine deterministic accent highlights layered atop waves
    for (let i = 0; i < 120; i += 1) {
      const sx = rng() * 128;
      const w = 0.6 + rng() * 1.4;
      const light = Math.round(188 + rng() * 62);
      hC.ctx.fillStyle = `rgba(${light},${light},${light},0.28)`;
      hC.ctx.fillRect(sx, 0, w, 128);
      const bVal = Math.round(80 + rng() * 135);
      hB.ctx.fillStyle = `rgba(${bVal},${bVal},${bVal},0.24)`;
      hB.ctx.fillRect(sx, 0, w, 128);
    }
    hairColorMul = track(finalizeTexture(hC.canvas, true, 2, 1));
    hairBump = track(finalizeTexture(hB.canvas, false, 2, 1));
  }

  // --- Stubble follicle alpha mask ---
  let stubbleAlpha: THREE.CanvasTexture | null = null;
  const stC = createCanvas(128, 128);
  if (stC) {
    const rng = makeRng(7079);
    stC.ctx.fillStyle = '#000000';
    stC.ctx.fillRect(0, 0, 128, 128);
    for (let i = 0; i < 2200; i += 1) {
      const x = rng() * 128;
      const y = rng() * 128;
      const v = Math.round(115 + rng() * 140);
      stC.ctx.fillStyle = `rgb(${v},${v},${v})`;
      stC.ctx.fillRect(x, y, 1.4, 1.8);
    }
    stubbleAlpha = track(finalizeTexture(stC.canvas, false, 2, 2));
  }

  // --- Buzz cut tight stipple alpha ---
  let buzzAlpha: THREE.CanvasTexture | null = null;
  const bzC = createCanvas(128, 128);
  if (bzC) {
    const rng = makeRng(8089);
    bzC.ctx.fillStyle = '#c8c8c8';
    bzC.ctx.fillRect(0, 0, 128, 128);
    for (let i = 0; i < 2600; i += 1) {
      const x = rng() * 128;
      const y = rng() * 128;
      const v = Math.round(150 + rng() * 105);
      bzC.ctx.fillStyle = `rgb(${v},${v},${v})`;
      bzC.ctx.fillRect(x, y, 1.5, 1.5);
    }
    buzzAlpha = track(finalizeTexture(bzC.canvas, false, 3, 2));
  }

  // --- Expressive planar-mapped eyeball (sclera, limbal ring, fibrous iris, pupil, catchlight) ---
  let eyeTex: THREE.CanvasTexture | null = null;
  const eyC = createCanvas(128, 128);
  if (eyC) {
    const ctx = eyC.ctx;
    ctx.fillStyle = '#f5f2ed';
    ctx.fillRect(0, 0, 128, 128);

    // Subtle sclera corner warmth & recessed upper-lid socket shadow (zero vertexColors fork)
    const scleraGrad = ctx.createRadialGradient(64, 64, 20, 64, 64, 66);
    scleraGrad.addColorStop(0, 'rgba(255,255,255,0)');
    scleraGrad.addColorStop(0.72, 'rgba(210,184,176,0.28)');
    scleraGrad.addColorStop(1, 'rgba(104,74,68,0.58)');
    ctx.fillStyle = scleraGrad;
    ctx.fillRect(0, 0, 128, 128);

    const lidGrad = ctx.createLinearGradient(0, 0, 0, 74);
    lidGrad.addColorStop(0, 'rgba(28,18,14,0.62)');
    lidGrad.addColorStop(0.5, 'rgba(32,20,16,0.28)');
    lidGrad.addColorStop(1, 'rgba(36,24,20,0)');
    ctx.fillStyle = lidGrad;
    ctx.fillRect(0, 0, 128, 74);

    // Iris dark limbal ring with crisper edge contrast
    const irisR = 36;
    ctx.beginPath();
    ctx.arc(64, 64, irisR, 0, Math.PI * 2);
    ctx.fillStyle = '#171618';
    ctx.fill();

    // Rich warm amber-hazel iris base (subtle radial fibers + lower bounce arc)
    const irisGrad = ctx.createRadialGradient(64, 64, 8, 64, 64, irisR - 2);
    irisGrad.addColorStop(0, '#8c6642');
    irisGrad.addColorStop(0.5, '#5e4028');
    irisGrad.addColorStop(0.86, '#301f14');
    irisGrad.addColorStop(1, '#19130f');
    ctx.beginPath();
    ctx.arc(64, 64, irisR - 2, 0, Math.PI * 2);
    ctx.fillStyle = irisGrad;
    ctx.fill();

    // Soft lower cornea bounce glow for living eye depth
    const lowerGlow = ctx.createRadialGradient(64, 82, 2, 64, 82, 20);
    lowerGlow.addColorStop(0, 'rgba(246,214,170,0.34)');
    lowerGlow.addColorStop(1, 'rgba(246,214,170,0)');
    ctx.fillStyle = lowerGlow;
    ctx.beginPath();
    ctx.arc(64, 82, 20, 0, Math.PI * 2);
    ctx.fill();

    ctx.save();
    ctx.translate(64, 64);
    for (let i = 0; i < 40; i += 1) {
      const a = (i / 40) * Math.PI * 2;
      ctx.strokeStyle = i % 2 === 0 ? 'rgba(218,176,128,0.3)' : 'rgba(22,13,7,0.3)';
      ctx.lineWidth = 1.05;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * 11, Math.sin(a) * 11);
      ctx.lineTo(Math.cos(a) * (irisR - 3), Math.sin(a) * (irisR - 3));
      ctx.stroke();
    }
    ctx.restore();

    // Deep pupil
    ctx.beginPath();
    ctx.arc(64, 64, 12.5, 0, Math.PI * 2);
    ctx.fillStyle = '#090b10';
    ctx.fill();

    // Soft feathered primary specular catchlight + crisp core + secondary bounce dot
    const catchGlow = ctx.createRadialGradient(53, 52, 1.5, 53, 52, 11);
    catchGlow.addColorStop(0, 'rgba(255,255,255,0.95)');
    catchGlow.addColorStop(0.45, 'rgba(255,252,245,0.52)');
    catchGlow.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = catchGlow;
    ctx.beginPath();
    ctx.arc(53, 52, 11, 0, Math.PI * 2);
    ctx.fill();

    ctx.beginPath();
    ctx.arc(53, 52, 4.6, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255,255,255,0.96)';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(73, 72, 2.5, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255,250,242,0.58)';
    ctx.fill();

    eyeTex = track(finalizeTexture(eyC.canvas, true, 1, 1, THREE.ClampToEdgeWrapping));
  }

  // --- Umbrella 8-panel stitched ripstop canopy map ---
  let umbrellaCanopyTex: THREE.CanvasTexture | null = null;
  const umC = createCanvas(256, 128);
  if (umC) {
    const ctx = umC.ctx;
    ctx.fillStyle = '#f2f2f2';
    ctx.fillRect(0, 0, 256, 128);
    // Subtle ripstop grid
    ctx.strokeStyle = 'rgba(255,255,255,0.14)';
    ctx.lineWidth = 1;
    for (let x = 0; x < 256; x += 8) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, 128);
      ctx.stroke();
    }
    for (let y = 0; y < 128; y += 8) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(256, y);
      ctx.stroke();
    }
    // 8 panel tonal modulation & stitched ribs
    for (let p = 0; p < 8; p += 1) {
      const px = p * 32;
      ctx.fillStyle = p % 2 === 0 ? 'rgba(0,0,0,0.06)' : 'rgba(255,255,255,0.05)';
      ctx.fillRect(px, 0, 32, 128);
      ctx.fillStyle = 'rgba(0,0,0,0.34)';
      ctx.fillRect(px, 0, 2, 128);
    }
    // Edge piping band near rim (bottom UV)
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    ctx.fillRect(0, 118, 256, 10);
    // Crown reinforcement cap shadow
    const capGrad = ctx.createLinearGradient(0, 0, 0, 22);
    capGrad.addColorStop(0, 'rgba(0,0,0,0.32)');
    capGrad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = capGrad;
    ctx.fillRect(0, 0, 256, 22);

    umbrellaCanopyTex = track(finalizeTexture(umC.canvas, true, 1, 1));
  }

  // --- Soft Gaussian contact shadow decal ---
  let contactShadowTex: THREE.CanvasTexture | null = null;
  const shC = createCanvas(128, 128);
  if (shC) {
    const ctx = shC.ctx;
    ctx.clearRect(0, 0, 128, 128);
    const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
    g.addColorStop(0, 'rgba(8,12,22,0.74)');
    g.addColorStop(0.42, 'rgba(10,16,28,0.44)');
    g.addColorStop(0.72, 'rgba(12,18,30,0.16)');
    g.addColorStop(1, 'rgba(12,18,30,0.0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
    contactShadowTex = track(finalizeTexture(shC.canvas, true, 1, 1, THREE.ClampToEdgeWrapping));
  }

  // --- Analog wristwatch dial for 1P left wrist ---
  let watchDialTex: THREE.CanvasTexture | null = null;
  const wC = createCanvas(128, 128);
  if (wC) {
    const ctx = wC.ctx;
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.arc(64, 64, 62, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 4;
    ctx.stroke();

    // Inner dial
    ctx.fillStyle = '#f8fafc';
    ctx.beginPath();
    ctx.arc(64, 64, 52, 0, Math.PI * 2);
    ctx.fill();

    // Hour indices
    ctx.save();
    ctx.translate(64, 64);
    for (let i = 0; i < 12; i += 1) {
      ctx.rotate(Math.PI / 6);
      ctx.fillStyle = i % 3 === 0 ? '#0f172a' : '#475569';
      ctx.fillRect(-2, -48, i % 3 === 0 ? 4 : 2.5, i % 3 === 0 ? 11 : 7);
    }
    // Classic 10:10 hands
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 4.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(-20, -14);
    ctx.stroke();
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(24, -22);
    ctx.stroke();
    // Red seconds hand
    ctx.strokeStyle = '#dc2626';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(0, 10);
    ctx.lineTo(6, -38);
    ctx.stroke();
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.arc(0, 0, 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    watchDialTex = track(finalizeTexture(wC.canvas, true, 1, 1, THREE.ClampToEdgeWrapping));
  }

  return {
    skinColorMul,
    faceColorMul,
    skinBump,
    skinRough,
    fabricColorMul,
    fabricBump,
    fabricRough,
    denimColorMul,
    denimBump,
    denimRough,
    leatherBump,
    leatherRough,
    hairColorMul,
    hairBump,
    stubbleAlpha,
    buzzAlpha,
    eyeTex,
    umbrellaCanopyTex,
    contactShadowTex,
    watchDialTex,
    dispose() {
      for (const tex of created) {
        tex.dispose();
      }
      created.length = 0;
    },
  };
}
