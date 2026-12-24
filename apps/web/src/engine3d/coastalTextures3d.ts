import * as THREE from 'three';

export function makeRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function makeCanvas(w: number, h: number): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

export function makeSandTextures(): { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture } | null {
  const c = makeCanvas(256, 256);
  const b = makeCanvas(256, 256);
  if (!c || !b) return null;
  const ctx = c.getContext('2d');
  const bCtx = b.getContext('2d');
  if (!ctx || !bCtx) return null;

  const rng = makeRng(31201);
  ctx.fillStyle = '#e7d9bc';
  ctx.fillRect(0, 0, 256, 256);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, 256, 256);

  // Subtle wind-swept sand ripples
  for (let y = 0; y < 256; y += 2) {
    const wave = Math.sin((y / 256) * Math.PI * 14) * 0.5 + 0.5;
    const tone = Math.round(220 + wave * 18);
    ctx.fillStyle = `rgba(${tone}, ${tone - 15}, ${tone - 42}, 0.22)`;
    ctx.fillRect(0, y, 256, 2);
    const bt = Math.round(108 + wave * 40);
    bCtx.fillStyle = `rgba(${bt}, ${bt}, ${bt}, 0.35)`;
    bCtx.fillRect(0, y, 256, 2);
  }

  // Fine mineral grain & crushed shell flecks
  for (let i = 0; i < 6500; i += 1) {
    const x = rng() * 256;
    const y = rng() * 256;
    const r = rng();
    if (r < 0.08) {
      ctx.fillStyle = 'rgba(252, 246, 232, 0.55)';
      ctx.fillRect(x, y, 1.8, 1.4);
    } else if (r < 0.45) {
      ctx.fillStyle = 'rgba(182, 160, 128, 0.24)';
      ctx.fillRect(x, y, 1.5, 1.5);
    } else {
      ctx.fillStyle = 'rgba(210, 192, 160, 0.20)';
      ctx.fillRect(x, y, 1.2, 1.2);
    }
    const g = Math.round(90 + rng() * 80);
    bCtx.fillStyle = `rgba(${g},${g},${g},0.35)`;
    bCtx.fillRect(x, y, 1.5, 1.5);
  }

  const map = new THREE.CanvasTexture(c);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  const bumpMap = new THREE.CanvasTexture(b);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  return { map, bumpMap };
}

export function makePierPlankTextures(): { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture } | null {
  const c = makeCanvas(256, 256);
  const b = makeCanvas(256, 256);
  if (!c || !b) return null;
  const ctx = c.getContext('2d');
  const bCtx = b.getContext('2d');
  if (!ctx || !bCtx) return null;

  const rng = makeRng(82411);
  const plankCount = 8;
  const ph = 256 / plankCount;
  ctx.fillStyle = '#3f3227';
  ctx.fillRect(0, 0, 256, 256);
  bCtx.fillStyle = '#303030';
  bCtx.fillRect(0, 0, 256, 256);

  for (let i = 0; i < plankCount; i += 1) {
    const y0 = i * ph + 2;
    const h = ph - 4;
    const salt = (rng() - 0.5) * 18;
    const baseR = Math.round(138 + salt);
    const baseG = Math.round(115 + salt * 0.9);
    const baseB = Math.round(90 + salt * 0.8);
    ctx.fillStyle = `rgb(${baseR},${baseG},${baseB})`;
    ctx.fillRect(0, y0, 256, h);
    bCtx.fillStyle = '#b4b4b4';
    bCtx.fillRect(0, y0, 256, h);

    // Subtle salt-bleached wood grain lines
    for (let s = 0; s < 16; s += 1) {
      const sy = y0 + rng() * h;
      const dark = rng() > 0.4;
      ctx.fillStyle = dark ? 'rgba(65, 50, 38, 0.16)' : 'rgba(205, 192, 174, 0.14)';
      ctx.fillRect(0, sy, 256, 1 + rng() * 1.6);
      bCtx.fillStyle = dark ? 'rgba(70,70,70,0.3)' : 'rgba(220,220,220,0.2)';
      bCtx.fillRect(0, sy, 256, 1.2);
    }

    // Nail heads along cross-stringer columns
    for (const nx of [28, 128, 228]) {
      ctx.fillStyle = 'rgba(42, 36, 32, 0.72)';
      ctx.fillRect(nx - 1.5, y0 + 5, 3, 3);
      ctx.fillRect(nx - 1.5, y0 + h - 8, 3, 3);
    }
  }

  const map = new THREE.CanvasTexture(c);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  const bumpMap = new THREE.CanvasTexture(b);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  return { map, bumpMap };
}

export function makePierSignTexture(): THREE.CanvasTexture | null {
  const c = makeCanvas(512, 128);
  if (!c) return null;
  const ctx = c.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = '#1d3247';
  ctx.fillRect(0, 0, 512, 128);
  ctx.strokeStyle = '#e8c486';
  ctx.lineWidth = 6;
  ctx.strokeRect(10, 10, 492, 108);
  ctx.strokeStyle = 'rgba(232, 196, 134, 0.4)';
  ctx.lineWidth = 2;
  ctx.strokeRect(20, 20, 472, 88);

  ctx.fillStyle = '#f6ebd5';
  ctx.font = '700 36px Georgia, "Times New Roman", serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('PIER DE PORTO SOL', 256, 56);

  ctx.fillStyle = '#d9b574';
  ctx.font = '600 18px system-ui, sans-serif';
  ctx.fillText('ORLA LESTE  •  PORTO DE PESCA', 256, 92);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function makeLighthouseStripeTexture(): THREE.CanvasTexture | null {
  const c = makeCanvas(128, 256);
  if (!c) return null;
  const ctx = c.getContext('2d');
  if (!ctx) return null;

  const stripes = 5;
  const sh = 256 / stripes;
  for (let i = 0; i < stripes; i += 1) {
    ctx.fillStyle = i % 2 === 0 ? '#a92c27' : '#ece7dc';
    ctx.fillRect(0, i * sh, 128, sh + 1);
  }
  const rng = makeRng(44109);
  for (let i = 0; i < 900; i += 1) {
    ctx.fillStyle = rng() > 0.5 ? 'rgba(255,255,255,0.06)' : 'rgba(28,24,22,0.07)';
    ctx.fillRect(rng() * 128, rng() * 256, 3, 2);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function makeUmbrellaStripeTexture(hexA: string, hexB: string): THREE.CanvasTexture | null {
  const c = makeCanvas(256, 64);
  if (!c) return null;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  const segs = 8;
  const sw = 256 / segs;
  for (let i = 0; i < segs; i += 1) {
    ctx.fillStyle = i % 2 === 0 ? hexA : hexB;
    ctx.fillRect(i * sw, 0, sw + 1, 64);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
