import * as THREE from 'three';
import type { WeatherKind } from '@precious/core';

export type ParticleKind = 'smoke' | 'spark' | 'dust' | 'debris' | 'steam' | 'exhaust' | 'spray';

export interface ParticleSpawnOptions {
  colorHex?: number;
  opacity?: number;
  gravity?: number;
  drag?: number;
}

interface PuffSlot {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  size: number;
  rot: number;
  rotSpeed: number;
  r: number;
  g: number;
  b: number;
  baseOpacity: number;
  gravity: number;
  drag: number;
  kind: Exclude<ParticleKind, 'spark'>;
}

interface EmberSlot {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  size: number;
  r: number;
  g: number;
  b: number;
}

function makeSoftPuffTexture(): THREE.Texture {
  if (typeof document === 'undefined') {
    const t = new THREE.DataTexture(new Uint8Array([255, 255, 255, 200]), 1, 1);
    t.needsUpdate = true;
    t.userData.shared = true;
    return t;
  }
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  // Soft overlapping multi-lobe cloud puff — zero hard polygon corners
  const lobes: Array<[number, number, number, number]> = [
    [64, 64, 48, 0.58],
    [48, 56, 34, 0.44],
    [80, 58, 32, 0.42],
    [54, 76, 30, 0.36],
    [76, 74, 28, 0.34],
    [64, 44, 28, 0.34],
    [42, 68, 22, 0.24],
    [86, 66, 20, 0.22],
  ];
  for (const [lx, ly, lr, alpha] of lobes) {
    const grad = ctx.createRadialGradient(lx, ly, 0, lx, ly, lr);
    grad.addColorStop(0, `rgba(255,255,255,${alpha})`);
    grad.addColorStop(0.45, `rgba(245,248,252,${alpha * 0.62})`);
    grad.addColorStop(0.78, `rgba(230,236,245,${alpha * 0.2})`);
    grad.addColorStop(1, 'rgba(220,228,240,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.userData.shared = true;
  tex.needsUpdate = true;
  return tex;
}

function makeEmberStreakTexture(): THREE.Texture {
  if (typeof document === 'undefined') {
    const t = new THREE.DataTexture(new Uint8Array([255, 220, 140, 255]), 1, 1);
    t.needsUpdate = true;
    t.userData.shared = true;
    return t;
  }
  const w = 64;
  const h = 32;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, h / 2, w, h / 2);
  grad.addColorStop(0, 'rgba(255,140,40,0)');
  grad.addColorStop(0.55, 'rgba(255,195,90,0.65)');
  grad.addColorStop(0.88, 'rgba(255,245,205,1)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Soft vertical Gaussian falloff mask
  ctx.globalCompositeOperation = 'destination-in';
  const vGrad = ctx.createLinearGradient(0, 0, 0, h);
  vGrad.addColorStop(0, 'rgba(255,255,255,0)');
  vGrad.addColorStop(0.35, 'rgba(255,255,255,0.85)');
  vGrad.addColorStop(0.5, 'rgba(255,255,255,1)');
  vGrad.addColorStop(0.65, 'rgba(255,255,255,0.85)');
  vGrad.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = vGrad;
  ctx.fillRect(0, 0, w, h);
  ctx.globalCompositeOperation = 'source-over';

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.userData.shared = true;
  tex.needsUpdate = true;
  return tex;
}

function makeMoteGlowTexture(): THREE.Texture {
  if (typeof document === 'undefined') {
    const t = new THREE.DataTexture(new Uint8Array([255, 255, 200, 220]), 1, 1);
    t.needsUpdate = true;
    t.userData.shared = true;
    return t;
  }
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(32, 32, 0, 32, 32, 30);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.3, 'rgba(255,250,220,0.65)');
  grad.addColorStop(0.7, 'rgba(255,240,180,0.16)');
  grad.addColorStop(1, 'rgba(255,240,180,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.userData.shared = true;
  tex.needsUpdate = true;
  return tex;
}

const PUFF_VERT = /* glsl */ `
attribute vec4 aPosSize;
attribute vec4 aColorAlpha;
attribute float aRot;

varying vec2 vUv;
varying vec4 vColorAlpha;

void main() {
  vUv = uv;
  vColorAlpha = aColorAlpha;
  if (aPosSize.w <= 0.001 || aColorAlpha.a <= 0.002) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  vec3 camRight = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
  vec3 camUp = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  float c = cos(aRot);
  float s = sin(aRot);
  vec2 rp = vec2(position.x * c - position.y * s, position.x * s + position.y * c) * aPosSize.w;
  vec3 worldPos = aPosSize.xyz + camRight * rp.x + camUp * rp.y;
  gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
}
`;

const PUFF_FRAG = /* glsl */ `
uniform sampler2D uMap;
varying vec2 vUv;
varying vec4 vColorAlpha;

void main() {
  vec4 tex = texture2D(uMap, vUv);
  float alpha = tex.a * vColorAlpha.a;
  if (alpha < 0.01) discard;
  gl_FragColor = vec4(tex.rgb * vColorAlpha.rgb, alpha);
}
`;

const EMBER_VERT = /* glsl */ `
attribute vec4 aPosSize;
attribute vec4 aVelLen;
attribute vec4 aColorAlpha;

varying vec2 vUv;
varying vec4 vColorAlpha;

void main() {
  vUv = uv;
  vColorAlpha = aColorAlpha;
  if (aPosSize.w <= 0.001 || aColorAlpha.a <= 0.002) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  vec3 camRight = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
  vec3 camUp = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  vec2 velScreen = vec2(dot(aVelLen.xyz, camRight), dot(aVelLen.xyz, camUp));
  float vLen = length(velScreen);
  vec2 dir = vLen > 0.05 ? velScreen / vLen : vec2(0.0, 1.0);
  vec2 perp = vec2(-dir.y, dir.x);
  float streak = aVelLen.w * (1.0 + clamp(vLen * 0.14, 0.0, 1.8));
  float thick = aPosSize.w;
  vec2 off = dir * (position.x * streak) + perp * (position.y * thick);
  vec3 worldPos = aPosSize.xyz + camRight * off.x + camUp * off.y;
  gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
}
`;

const MOTE_VERT = /* glsl */ `
attribute vec3 aSeedOffset;
attribute float aPhase;
attribute float aSize;

uniform float uSimTime;
uniform vec3 uFocusPos;
uniform float uSpread;
uniform float uMode; // 0 = off, 1 = golden pollen, 2 = night fireflies

varying vec2 vUv;
varying float vPulse;

void main() {
  vUv = uv;
  float driftX = sin(uSimTime * 0.42 + aPhase * 12.1) * 1.6;
  float driftY = sin(uSimTime * 0.65 + aPhase * 9.3) * 0.75;
  float driftZ = cos(uSimTime * 0.37 + aPhase * 7.7) * 1.6;
  vec3 p = vec3(
    uFocusPos.x + aSeedOffset.x * uSpread + driftX,
    0.55 + aSeedOffset.y * 2.8 + driftY,
    uFocusPos.z + aSeedOffset.z * uSpread + driftZ
  );
  float blink = uMode > 1.5
    ? pow(0.5 + 0.5 * sin(uSimTime * (1.9 + aPhase * 1.6) + aPhase * 28.0), 3.0)
    : (0.65 + 0.35 * sin(uSimTime * 1.1 + aPhase * 16.0));
  vPulse = blink;

  vec3 camRight = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
  vec3 camUp = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  float camDist = length(cameraPosition - p);
  vPulse *= smoothstep(1.8, 4.8, camDist);
  vec3 worldPos = p + (camRight * position.x + camUp * position.y) * aSize;
  gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
}
`;

const MOTE_FRAG = /* glsl */ `
uniform sampler2D uMap;
uniform vec3 uColor;
uniform float uOpacity;

varying vec2 vUv;
varying float vPulse;

void main() {
  vec4 tex = texture2D(uMap, vUv);
  float alpha = tex.a * uOpacity * vPulse;
  if (alpha < 0.015) discard;
  gl_FragColor = vec4(uColor * (0.85 + vPulse * 0.45), alpha);
}
`;

export class Particles3D {
  public readonly group: THREE.Group;
  public readonly maxPuffs: number;
  public readonly maxEmbers: number;

  private readonly puffTex: THREE.Texture;
  private readonly emberTex: THREE.Texture;
  private readonly moteTex: THREE.Texture;

  private readonly puffMesh: THREE.Mesh;
  private readonly puffSlots: PuffSlot[] = [];
  private readonly puffPosSizeAttr: THREE.InstancedBufferAttribute;
  private readonly puffColorAlphaAttr: THREE.InstancedBufferAttribute;
  private readonly puffRotAttr: THREE.InstancedBufferAttribute;
  private puffCursor = 0;

  private readonly emberMesh: THREE.Mesh;
  private readonly emberSlots: EmberSlot[] = [];
  private readonly emberPosSizeAttr: THREE.InstancedBufferAttribute;
  private readonly emberVelLenAttr: THREE.InstancedBufferAttribute;
  private readonly emberColorAlphaAttr: THREE.InstancedBufferAttribute;
  private emberCursor = 0;

  private readonly moteMesh: THREE.Mesh;
  private readonly moteUniforms: Record<string, THREE.IUniform>;
  private readonly tmpColor = new THREE.Color();
  private seed = 4242;

  constructor(scene: THREE.Scene, isMobile: boolean) {
    this.group = new THREE.Group();
    this.group.name = 'PreciousParticles';
    this.maxPuffs = isMobile ? 96 : 160;
    this.maxEmbers = isMobile ? 48 : 80;

    this.puffTex = makeSoftPuffTexture();
    this.emberTex = makeEmberStreakTexture();
    this.moteTex = makeMoteGlowTexture();

    // 1) Soft procedural billboard puff system (smoke, steam, exhaust, dust, spray, debris)
    const pBase = new THREE.PlaneGeometry(1, 1);
    const pGeo = new THREE.InstancedBufferGeometry();
    pGeo.index = pBase.index;
    pGeo.setAttribute('position', pBase.getAttribute('position'));
    pGeo.setAttribute('uv', pBase.getAttribute('uv'));
    pGeo.instanceCount = this.maxPuffs;

    this.puffPosSizeAttr = new THREE.InstancedBufferAttribute(new Float32Array(this.maxPuffs * 4), 4);
    this.puffPosSizeAttr.setUsage(THREE.DynamicDrawUsage);
    this.puffColorAlphaAttr = new THREE.InstancedBufferAttribute(new Float32Array(this.maxPuffs * 4), 4);
    this.puffColorAlphaAttr.setUsage(THREE.DynamicDrawUsage);
    this.puffRotAttr = new THREE.InstancedBufferAttribute(new Float32Array(this.maxPuffs), 1);
    this.puffRotAttr.setUsage(THREE.DynamicDrawUsage);
    pGeo.setAttribute('aPosSize', this.puffPosSizeAttr);
    pGeo.setAttribute('aColorAlpha', this.puffColorAlphaAttr);
    pGeo.setAttribute('aRot', this.puffRotAttr);

    const pMat = new THREE.ShaderMaterial({
      uniforms: { uMap: { value: this.puffTex } },
      vertexShader: PUFF_VERT,
      fragmentShader: PUFF_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.NormalBlending,
    });
    this.puffMesh = new THREE.Mesh(pGeo, pMat);
    this.puffMesh.frustumCulled = false;
    this.puffMesh.renderOrder = 14;
    this.group.add(this.puffMesh);

    for (let i = 0; i < this.maxPuffs; i += 1) {
      this.puffSlots.push({
        active: false,
        x: 0,
        y: -100,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        life: 0,
        maxLife: 1,
        size: 0,
        rot: 0,
        rotSpeed: 0,
        r: 1,
        g: 1,
        b: 1,
        baseOpacity: 0,
        gravity: 0,
        drag: 1,
        kind: 'smoke',
      });
    }

    // 2) Velocity-stretched HDR additive metallic spark/ember streaks
    const eGeo = new THREE.InstancedBufferGeometry();
    eGeo.index = pBase.index;
    eGeo.setAttribute('position', pBase.getAttribute('position'));
    eGeo.setAttribute('uv', pBase.getAttribute('uv'));
    eGeo.instanceCount = this.maxEmbers;

    this.emberPosSizeAttr = new THREE.InstancedBufferAttribute(new Float32Array(this.maxEmbers * 4), 4);
    this.emberPosSizeAttr.setUsage(THREE.DynamicDrawUsage);
    this.emberVelLenAttr = new THREE.InstancedBufferAttribute(new Float32Array(this.maxEmbers * 4), 4);
    this.emberVelLenAttr.setUsage(THREE.DynamicDrawUsage);
    this.emberColorAlphaAttr = new THREE.InstancedBufferAttribute(new Float32Array(this.maxEmbers * 4), 4);
    this.emberColorAlphaAttr.setUsage(THREE.DynamicDrawUsage);
    eGeo.setAttribute('aPosSize', this.emberPosSizeAttr);
    eGeo.setAttribute('aVelLen', this.emberVelLenAttr);
    eGeo.setAttribute('aColorAlpha', this.emberColorAlphaAttr);

    const eMat = new THREE.ShaderMaterial({
      uniforms: { uMap: { value: this.emberTex } },
      vertexShader: EMBER_VERT,
      fragmentShader: PUFF_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.emberMesh = new THREE.Mesh(eGeo, eMat);
    this.emberMesh.frustumCulled = false;
    this.emberMesh.renderOrder = 16;
    this.group.add(this.emberMesh);

    for (let i = 0; i < this.maxEmbers; i += 1) {
      this.emberSlots.push({
        active: false,
        x: 0,
        y: -100,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        life: 0,
        maxLife: 1,
        size: 0,
        r: 1.8,
        g: 1.1,
        b: 0.3,
      });
    }

    // 3) GPU ambient motes (golden-hour pollen & park night fireflies)
    const moteCount = isMobile ? 36 : 64;
    const mGeo = new THREE.InstancedBufferGeometry();
    mGeo.index = pBase.index;
    mGeo.setAttribute('position', pBase.getAttribute('position'));
    mGeo.setAttribute('uv', pBase.getAttribute('uv'));
    mGeo.instanceCount = moteCount;
    const mOff = new Float32Array(moteCount * 3);
    const mPhase = new Float32Array(moteCount);
    const mSize = new Float32Array(moteCount);
    for (let i = 0; i < moteCount; i += 1) {
      mOff[i * 3] = this.nextRand() - 0.5;
      mOff[i * 3 + 1] = this.nextRand();
      mOff[i * 3 + 2] = this.nextRand() - 0.5;
      mPhase[i] = this.nextRand();
      mSize[i] = 0.045 + this.nextRand() * 0.042;
    }
    mGeo.setAttribute('aSeedOffset', new THREE.InstancedBufferAttribute(mOff, 3));
    mGeo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(mPhase, 1));
    mGeo.setAttribute('aSize', new THREE.InstancedBufferAttribute(mSize, 1));
    pBase.dispose();

    this.moteUniforms = {
      uMap: { value: this.moteTex },
      uSimTime: { value: 0 },
      uFocusPos: { value: new THREE.Vector3() },
      uSpread: { value: 26 },
      uMode: { value: 0 },
      uColor: { value: new THREE.Color(0xffe8b3) },
      uOpacity: { value: 0 },
    };
    const mMat = new THREE.ShaderMaterial({
      uniforms: this.moteUniforms,
      vertexShader: MOTE_VERT,
      fragmentShader: MOTE_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.moteMesh = new THREE.Mesh(mGeo, mMat);
    this.moteMesh.frustumCulled = false;
    this.moteMesh.visible = false;
    this.moteMesh.renderOrder = 15;
    this.group.add(this.moteMesh);

    scene.add(this.group);
  }

  private nextRand(): number {
    this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0;
    return this.seed / 4294967296;
  }

  public getActiveCount(): number {
    let n = 0;
    for (const s of this.puffSlots) if (s.active) n += 1;
    for (const s of this.emberSlots) if (s.active) n += 1;
    return n;
  }

  public getPuffCursor(): number {
    return this.puffCursor;
  }

  public spawn(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    size: number,
    maxLife: number,
    kind: ParticleKind,
    opts?: ParticleSpawnOptions,
  ): void {
    if (kind === 'spark') {
      const idx = this.emberCursor;
      this.emberCursor = (this.emberCursor + 1) % this.maxEmbers;
      const slot = this.emberSlots[idx]!;
      slot.active = true;
      slot.x = x;
      slot.y = y;
      slot.z = z;
      slot.vx = vx;
      slot.vy = vy;
      slot.vz = vz;
      slot.life = 0;
      slot.maxLife = Math.max(0.08, maxLife);
      slot.size = Math.max(0.06, size * 0.16);
      // HDR warm metallic amber-gold for selective bloom sparkle
      if (opts?.colorHex !== undefined) {
        this.tmpColor.setHex(opts.colorHex);
        slot.r = this.tmpColor.r * 2.1;
        slot.g = this.tmpColor.g * 2.1;
        slot.b = this.tmpColor.b * 2.1;
      } else {
        slot.r = 2.1;
        slot.g = 1.25;
        slot.b = 0.36;
      }
      this.writeEmber(idx, slot, 1);
      this.emberPosSizeAttr.needsUpdate = true;
      this.emberVelLenAttr.needsUpdate = true;
      this.emberColorAlphaAttr.needsUpdate = true;
      return;
    }

    const idx = this.puffCursor;
    this.puffCursor = (this.puffCursor + 1) % this.maxPuffs;
    const slot = this.puffSlots[idx]!;
    slot.active = true;
    slot.x = x;
    slot.y = y;
    slot.z = z;
    slot.vx = vx;
    slot.vy = vy;
    slot.vz = vz;
    slot.life = 0;
    slot.maxLife = Math.max(0.12, maxLife);
    slot.size = Math.max(0.12, size * 0.42);
    slot.rot = this.nextRand() * Math.PI * 2;
    slot.rotSpeed = (this.nextRand() - 0.5) * (kind === 'debris' ? 4.2 : 1.15);
    slot.kind = kind;

    if (kind === 'smoke') {
      this.tmpColor.setHex(opts?.colorHex ?? 0x64748b);
      slot.baseOpacity = opts?.opacity ?? 0.5;
      slot.gravity = opts?.gravity ?? -0.45;
      slot.drag = opts?.drag ?? 1.45;
    } else if (kind === 'steam' || kind === 'exhaust') {
      this.tmpColor.setHex(opts?.colorHex ?? 0xdde6f0);
      slot.baseOpacity = opts?.opacity ?? (kind === 'exhaust' ? 0.24 : 0.38);
      slot.gravity = opts?.gravity ?? -0.6;
      slot.drag = opts?.drag ?? 2.1;
    } else if (kind === 'spray') {
      this.tmpColor.setHex(opts?.colorHex ?? 0xd8ecff);
      slot.baseOpacity = opts?.opacity ?? 0.44;
      slot.gravity = opts?.gravity ?? 7.8;
      slot.drag = opts?.drag ?? 1.3;
    } else if (kind === 'debris') {
      this.tmpColor.setHex(opts?.colorHex ?? 0x5c4f44);
      slot.baseOpacity = opts?.opacity ?? 0.85;
      slot.gravity = opts?.gravity ?? 12.0;
      slot.drag = opts?.drag ?? 0.45;
    } else {
      // dust
      this.tmpColor.setHex(opts?.colorHex ?? 0xb8a488);
      slot.baseOpacity = opts?.opacity ?? 0.38;
      slot.gravity = opts?.gravity ?? 0.35;
      slot.drag = opts?.drag ?? 1.9;
    }
    slot.r = this.tmpColor.r;
    slot.g = this.tmpColor.g;
    slot.b = this.tmpColor.b;

    this.writePuff(idx, slot, slot.size, 0.2 * slot.baseOpacity);
    this.puffPosSizeAttr.needsUpdate = true;
    this.puffColorAlphaAttr.needsUpdate = true;
    this.puffRotAttr.needsUpdate = true;
  }

  public spawnImpactBurst(x: number, y: number, z: number, intensity: number): void {
    const clamped = Math.max(0.2, Math.min(1.5, intensity));
    const count = Math.min(24, Math.max(8, Math.round(clamped * 16)));
    for (let i = 0; i < count; i += 1) {
      const a = this.nextRand() * Math.PI * 2;
      const spd = 2.6 + this.nextRand() * 6.5 * clamped;
      if (i % 3 !== 0) {
        this.spawn(
          x,
          y,
          z,
          Math.cos(a) * spd,
          2.0 + this.nextRand() * 4.8 * clamped,
          Math.sin(a) * spd,
          0.95 + this.nextRand() * 0.45,
          0.28 + this.nextRand() * 0.24,
          'spark',
        );
      } else {
        this.spawn(
          x,
          y,
          z,
          Math.cos(a) * spd * 0.45,
          1.4 + this.nextRand() * 2.2 * clamped,
          Math.sin(a) * spd * 0.45,
          1.15,
          0.55 + this.nextRand() * 0.35,
          'dust',
          { colorHex: 0x9ca3af, opacity: 0.42 },
        );
      }
    }
  }

  private writePuff(idx: number, s: PuffSlot, size: number, alpha: number): void {
    const o4 = idx * 4;
    const ps = this.puffPosSizeAttr.array as Float32Array;
    const ca = this.puffColorAlphaAttr.array as Float32Array;
    const rt = this.puffRotAttr.array as Float32Array;
    ps[o4] = s.x;
    ps[o4 + 1] = s.y;
    ps[o4 + 2] = s.z;
    ps[o4 + 3] = size;
    ca[o4] = s.r;
    ca[o4 + 1] = s.g;
    ca[o4 + 2] = s.b;
    ca[o4 + 3] = alpha;
    rt[idx] = s.rot;
  }

  private writeEmber(idx: number, s: EmberSlot, alpha: number): void {
    const o4 = idx * 4;
    const ps = this.emberPosSizeAttr.array as Float32Array;
    const vl = this.emberVelLenAttr.array as Float32Array;
    const ca = this.emberColorAlphaAttr.array as Float32Array;
    ps[o4] = s.x;
    ps[o4 + 1] = s.y;
    ps[o4 + 2] = s.z;
    ps[o4 + 3] = s.size;
    vl[o4] = s.vx;
    vl[o4 + 1] = s.vy;
    vl[o4 + 2] = s.vz;
    vl[o4 + 3] = 0.24;
    ca[o4] = s.r;
    ca[o4 + 1] = s.g;
    ca[o4 + 2] = s.b;
    ca[o4 + 3] = alpha;
  }

  public clear(): void {
    for (let i = 0; i < this.maxPuffs; i += 1) {
      const s = this.puffSlots[i]!;
      s.active = false;
      this.writePuff(i, s, 0, 0);
    }
    for (let i = 0; i < this.maxEmbers; i += 1) {
      const s = this.emberSlots[i]!;
      s.active = false;
      this.writeEmber(i, s, 0);
    }
    this.puffPosSizeAttr.needsUpdate = true;
    this.puffColorAlphaAttr.needsUpdate = true;
    this.puffRotAttr.needsUpdate = true;
    this.emberPosSizeAttr.needsUpdate = true;
    this.emberVelLenAttr.needsUpdate = true;
    this.emberColorAlphaAttr.needsUpdate = true;
  }

  public update(params: {
    dt: number;
    simTime: number;
    paused: boolean;
    hour: number;
    minute: number;
    weatherKind: WeatherKind;
    isIndoors: boolean;
    isNearPark?: boolean;
    focusX: number;
    focusZ: number;
  }): void {
    const { dt, simTime, paused, hour, minute, weatherKind, isIndoors, focusX, focusZ } = params;

    if (!paused && dt > 0) {
      let puffDirty = false;
      for (let i = 0; i < this.maxPuffs; i += 1) {
        const s = this.puffSlots[i]!;
        if (!s.active) continue;
        s.life += dt;
        if (s.life >= s.maxLife) {
          s.active = false;
          this.writePuff(i, s, 0, 0);
          puffDirty = true;
          continue;
        }
        const dragF = Math.exp(-s.drag * dt);
        s.vx *= dragF;
        s.vz *= dragF;
        s.vy -= s.gravity * dt;
        if (s.kind === 'smoke' || s.kind === 'steam' || s.kind === 'exhaust') {
          s.vx += Math.sin(simTime * 1.4 + i) * 0.25 * dt;
          s.vz += Math.cos(simTime * 1.1 + i * 0.7) * 0.2 * dt;
        }
        s.x += s.vx * dt;
        s.y = Math.max(0.06, s.y + s.vy * dt);
        s.z += s.vz * dt;
        s.rot += s.rotSpeed * dt;

        const frac = s.life / s.maxLife;
        const fadeIn = Math.min(1, frac / 0.14);
        const fadeOut = frac > 0.35 ? Math.max(0, 1 - (frac - 0.35) / 0.65) : 1;
        const alpha = s.baseOpacity * fadeIn * fadeOut * fadeOut;
        const grow =
          s.kind === 'smoke'
            ? 1 + frac * 2.15
            : s.kind === 'steam' || s.kind === 'exhaust'
              ? 1 + frac * 1.7
              : s.kind === 'dust' || s.kind === 'spray'
                ? 1 + frac * 1.35
                : 1 - frac * 0.45;
        this.writePuff(i, s, s.size * grow, alpha);
        puffDirty = true;
      }
      if (puffDirty) {
        this.puffPosSizeAttr.needsUpdate = true;
        this.puffColorAlphaAttr.needsUpdate = true;
        this.puffRotAttr.needsUpdate = true;
      }

      let emberDirty = false;
      for (let i = 0; i < this.maxEmbers; i += 1) {
        const s = this.emberSlots[i]!;
        if (!s.active) continue;
        s.life += dt;
        if (s.life >= s.maxLife) {
          s.active = false;
          this.writeEmber(i, s, 0);
          emberDirty = true;
          continue;
        }
        s.vy -= 11.5 * dt;
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        s.z += s.vz * dt;
        if (s.y < 0.05) {
          s.y = 0.05;
          s.vy = Math.abs(s.vy) * 0.38;
          s.vx *= 0.65;
          s.vz *= 0.65;
        }
        const frac = s.life / s.maxLife;
        this.writeEmber(i, s, Math.max(0, 1 - frac * frac));
        emberDirty = true;
      }
      if (emberDirty) {
        this.emberPosSizeAttr.needsUpdate = true;
        this.emberVelLenAttr.needsUpdate = true;
        this.emberColorAlphaAttr.needsUpdate = true;
      }
    }

    // Ambient motes: golden-hour pollen or night park fireflies (frozen when paused via simTime!)
    const tHour = hour + minute / 60;
    const isDry = weatherKind === 'clear' || weatherKind === 'overcast';
    const isGolden = tHour >= 16.25 && tHour <= 18.85;
    const isNight = tHour >= 20.0 || tHour <= 5.0;

    let moteMode = 0;
    if (isDry && !isIndoors) {
      if (isGolden) moteMode = 1;
      else if (isNight) moteMode = 2;
    }

    this.moteMesh.visible = moteMode > 0;
    this.moteUniforms.uSimTime!.value = simTime;
    this.moteUniforms.uMode!.value = moteMode;
    (this.moteUniforms.uFocusPos!.value as THREE.Vector3).set(focusX, 0, focusZ);
    if (moteMode === 1) {
      (this.moteUniforms.uColor!.value as THREE.Color).setRGB(1.0, 0.88, 0.62);
      this.moteUniforms.uOpacity!.value = 0.22;
    } else if (moteMode === 2) {
      // Twinkling HDR fireflies brighter near parks/forests
      const parkBoost = params.isNearPark ? 1.48 : 0.85;
      (this.moteUniforms.uColor!.value as THREE.Color).setRGB(
        0.78 * parkBoost,
        1.12 * parkBoost,
        0.32 * parkBoost,
      );
      this.moteUniforms.uOpacity!.value = params.isNearPark ? 0.72 : 0.32;
    } else {
      this.moteUniforms.uOpacity!.value = 0;
    }
  }

  public dispose(scene?: THREE.Scene | null): void {
    if (scene) scene.remove(this.group);
    this.puffMesh.geometry.dispose();
    (this.puffMesh.material as THREE.Material).dispose();
    this.emberMesh.geometry.dispose();
    (this.emberMesh.material as THREE.Material).dispose();
    this.moteMesh.geometry.dispose();
    (this.moteMesh.material as THREE.Material).dispose();
    this.puffTex.dispose();
    this.emberTex.dispose();
    this.moteTex.dispose();
  }
}
