import * as THREE from 'three';
import type { MaterialLibrary3D } from './proceduralTextures';
import {
  PbrTextureSet,
  generateAlpineStoneSet,
  generateAsphaltSet,
  generateBarkSet,
  generateBlossomMap,
  generateBrickSet,
  generateBrushedMetalSet,
  generateCarpetSet,
  generateCeramicTileSet,
  generateClapboardSet,
  generateCoastalSlateSet,
  generateDrywallSet,
  generateFoliageSet,
  generateGravelSet,
  generateOrganicGroundSet,
  generateRoofCedarSet,
  generateRoofShingleSet,
  generateRoofTerracottaSet,
  generateSidewalkSet,
  generateStuccoSet,
  generateWaterSet,
  generateWoodPlankSet,
  makeAtmScreenTexture,
  makeAwningTexture,
  makeBusStopSignTexture,
  makeFuelPumpScreenTexture,
  makeNoticeBoardTexture,
  makePosScreenTexture,
  makeRugTexture,
  makeShopSignTexture,
  makeStreetSignTexture,
  makeTrafficSignTexture,
  makeVendingFrontTexture,
  makeWelcomeSignTexture,
  makeWindshieldCrackTexture,
  makeWindshieldRainTexture,
} from './worldTextures';

export type FacadeKind = 'stucco' | 'brick' | 'clapboard' | 'coastal_slate' | 'alpine_stone';
export type RoofMaterialKind = 'terracotta' | 'shingle' | 'cedar';

export interface WorldMaterialLibrary3D extends MaterialLibrary3D {
  gravel: THREE.MeshStandardMaterial;
  gravelShoulder: THREE.MeshStandardMaterial;
  grassVerge: THREE.MeshStandardMaterial;
  roadRibbon: THREE.MeshStandardMaterial;
  curb: THREE.MeshStandardMaterial;
  bridgeDeck: THREE.MeshStandardMaterial;
  waterFoam: THREE.MeshStandardMaterial;
  roadLineYellow: THREE.MeshStandardMaterial;
  roadLineWhite: THREE.MeshStandardMaterial;
  drywall: THREE.MeshStandardMaterial;
  brushedMetal: THREE.MeshStandardMaterial;
  barkOak: THREE.MeshStandardMaterial;
  barkBirch: THREE.MeshStandardMaterial;
  foliageOpaque: THREE.MeshStandardMaterial;
  foliageBlossom: THREE.MeshStandardMaterial;
  glassArchitectural: THREE.MeshStandardMaterial;
  darkTrim: THREE.MeshStandardMaterial;
  woodTrim: THREE.MeshStandardMaterial;
  cedarTimber: THREE.MeshStandardMaterial;
  stoneTrim: THREE.MeshStandardMaterial;
  ironDark: THREE.MeshStandardMaterial;
  whiteTrim: THREE.MeshStandardMaterial;
  terracottaPot: THREE.MeshStandardMaterial;
  roofFlat: THREE.MeshStandardMaterial;
  concreteDark: THREE.MeshStandardMaterial;
  alpineStoneBase: THREE.MeshStandardMaterial;
  brickBase: THREE.MeshStandardMaterial;

  // Shared PBR texture sets (available for inspection & direct material creation)
  pbrSets: Record<string, PbrTextureSet>;

  // Cached reusable lookups (all marked userData.shared = true)
  getFacadeMaterial: (kind: FacadeKind, colorHex: number) => THREE.MeshStandardMaterial;
  getRoofMaterial: (kind: RoofMaterialKind, colorHex: number) => THREE.MeshStandardMaterial;
  getColorMaterial: (
    colorHex: number,
    roughness?: number,
    metalness?: number,
  ) => THREE.MeshStandardMaterial;
  getSignTexture: (key: string, factory: () => THREE.CanvasTexture) => THREE.CanvasTexture;
  getAwningTexture: (colorA: number, colorB: number) => THREE.CanvasTexture;
  getShopSignTexture: (label: string, bgHex: number, accentHex?: number) => THREE.CanvasTexture;
  getStreetSignTexture: (streetName: string) => THREE.CanvasTexture;
  getWelcomeSignTexture: (title: string, subtitle: string, bgHex?: number) => THREE.CanvasTexture;
  getNoticeBoardTexture: (title: string, notices: ReadonlyArray<string>) => THREE.CanvasTexture;
  getTrafficSignTexture: (isStop: boolean) => THREE.CanvasTexture;
  getBusStopSignTexture: () => THREE.CanvasTexture;
  getAtmScreenTexture: () => THREE.CanvasTexture;
  getVendingFrontTexture: () => THREE.CanvasTexture;
  getFuelPumpScreenTexture: () => THREE.CanvasTexture;
  getPosScreenTexture: () => THREE.CanvasTexture;
  getRugTexture: (baseHex?: number, accentHex?: number) => THREE.CanvasTexture;

  // Shared vertex-color batching material for solid untextured matte trims/props
  untexturedVertexColor: THREE.MeshStandardMaterial;
  // Shared dynamic streetscape materials (eliminates per-chunk duplicate allocations)
  streetLightBulb: THREE.MeshStandardMaterial;
  streetLightSpill: THREE.MeshBasicMaterial;
  busStopGlass: THREE.MeshStandardMaterial;
  getTrafficSignMaterial: (isStop: boolean) => THREE.MeshStandardMaterial;
  getBusStopSignMaterial: () => THREE.MeshStandardMaterial;
  getAtmScreenMaterial: () => THREE.MeshStandardMaterial;
  getVendingFrontMaterial: () => THREE.MeshStandardMaterial;
  getFuelPumpScreenMaterial: () => THREE.MeshStandardMaterial;
  getTrafficLightMaterials: (axis: 'ew' | 'ns') => {
    redMat: THREE.MeshStandardMaterial;
    yellowMat: THREE.MeshStandardMaterial;
    greenMat: THREE.MeshStandardMaterial;
  };
  getWindowGlassMaterial: (
    isCommercialStorefront: boolean,
    litAtNight: boolean,
    warmBucket: 0 | 1,
  ) => THREE.MeshStandardMaterial;

  // GPU wind sway time uniform (frozen when paused)
  windTimeUniform: { value: number };
  setWindTime: (simTime: number) => void;
  updateWaterScroll: (simTime: number) => void;
  setWetness: (wetness: number) => void;
  getWetness: () => number;
}

const MAX_SIGN_CACHE = 96;

function attachMacroGroundVariation(mat: THREE.MeshStandardMaterial, strength = 0.095): void {
  const macroStrengthUniform = { value: strength };
  mat.userData.macroStrengthUniform = macroStrengthUniform;
  mat.customProgramCacheKey = () => 'precious-macro-ground-v2';
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uMacroStrength = macroStrengthUniform;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vPreciousWorldPos;`,
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
vec4 preciousWp = vec4(transformed, 1.0);
#ifdef USE_INSTANCING
  preciousWp = instanceMatrix * preciousWp;
#endif
vPreciousWorldPos = (modelMatrix * preciousWp).xyz;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uMacroStrength;
varying vec3 vPreciousWorldPos;
float preciousMacroWave(vec2 p) {
  float a = sin(p.x * 0.043 + p.y * 0.029) * cos(p.x * 0.021 - p.y * 0.051);
  float b = sin(p.x * 0.117 - p.y * 0.093 + 1.7) * 0.5;
  return (a + b) * 0.66;
}`,
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
float pMacro = preciousMacroWave(vPreciousWorldPos.xz);
float pShift = 1.0 + pMacro * uMacroStrength;
diffuseColor.rgb *= vec3(pShift * (1.0 + pMacro * 0.02), pShift, pShift * (1.0 - pMacro * 0.015));`,
      );
  };
}

function attachFoliageWindSway(
  mat: THREE.MeshStandardMaterial,
  windTimeUniform: { value: number },
  swayAmp = 0.11,
): void {
  const swayAmpUniform = { value: swayAmp };
  mat.userData.swayAmpUniform = swayAmpUniform;
  mat.customProgramCacheKey = () => 'precious-wind-sway-v2';
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = windTimeUniform;
    shader.uniforms.uSwayAmp = swayAmpUniform;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uWindTime;
uniform float uSwayAmp;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
vec4 instOrigin = vec4(0.0, 0.0, 0.0, 1.0);
#ifdef USE_INSTANCING
  instOrigin = instanceMatrix * instOrigin;
#endif
vec4 wOrigin = modelMatrix * instOrigin;
float swayWeight = clamp((transformed.y - 0.15) * 0.35, 0.0, 1.35);
float wPhase = uWindTime * 1.35 + wOrigin.x * 0.21 + wOrigin.z * 0.17;
transformed.x += sin(wPhase) * swayWeight * uSwayAmp;
transformed.z += cos(wPhase * 0.78 + 0.9) * swayWeight * (uSwayAmp * 0.72);`,
      );
  };
}

function makeStandardFromSet(
  set: PbrTextureSet | undefined,
  opts: {
    color?: number;
    roughness?: number;
    metalness?: number;
    normalScale?: number;
    aoIntensity?: number;
    transparent?: boolean;
    opacity?: number;
    side?: THREE.Side;
    vertexColors?: boolean;
  } = {},
): THREE.MeshStandardMaterial {
  const params: THREE.MeshStandardMaterialParameters = {
    color: opts.color ?? 0xffffff,
    map: set?.map ?? null,
    normalMap: set?.normalMap ?? null,
    roughnessMap: set?.roughnessMap ?? null,
    roughness: set ? 1.0 : (opts.roughness ?? 0.84),
    metalness: opts.metalness ?? 0.02,
    aoMap: set?.aoMap ?? null,
    aoMapIntensity: opts.aoIntensity ?? 0.65,
    transparent: opts.transparent ?? false,
    opacity: opts.opacity ?? 1.0,
    side: opts.side ?? THREE.FrontSide,
    vertexColors: opts.vertexColors ?? false,
  };
  if (set || opts.normalScale !== undefined) {
    const ns = opts.normalScale ?? 0.85;
    params.normalScale = new THREE.Vector2(ns, ns);
  }
  const mat = new THREE.MeshStandardMaterial(params);
  mat.userData.shared = true;
  mat.userData.noVertexColorBatch = true;
  return mat;
}

export function createWorldMaterialLibrary3D(
  maxAnisotropy = 4,
  isMobile = false,
): WorldMaterialLibrary3D {
  const hasDom = typeof document !== 'undefined';
  const aniso = Math.max(1, Math.min(isMobile ? 2 : 8, maxAnisotropy));

  const textures: THREE.Texture[] = [];
  const materials: THREE.Material[] = [];
  const pbrSets: Record<string, PbrTextureSet> = {};
  const facadeCache = new Map<string, THREE.MeshStandardMaterial>();
  const roofCache = new Map<string, THREE.MeshStandardMaterial>();
  const colorMatCache = new Map<string, THREE.MeshStandardMaterial>();
  const signTexCache = new Map<string, THREE.CanvasTexture>();
  const windTimeUniform = { value: 0 };

  const trackMat = <T extends THREE.Material>(m: T): T => {
    m.userData.shared = true;
    materials.push(m);
    return m;
  };
  const trackTex = (t: THREE.CanvasTexture): THREE.CanvasTexture => {
    t.userData.shared = true;
    textures.push(t);
    return t;
  };
  const addSet = (key: string, gen: () => PbrTextureSet): PbrTextureSet | undefined => {
    if (!hasDom) return undefined;
    const set = gen();
    pbrSets[key] = set;
    textures.push(set.map, set.normalMap, set.roughnessMap);
    if (set.aoMap) textures.push(set.aoMap);
    return set;
  };

  const dummyCanvasTex = (): THREE.CanvasTexture => {
    const data = new Uint8Array([255, 255, 255, 255]);
    const t = new THREE.DataTexture(data, 1, 1) as unknown as THREE.CanvasTexture;
    t.userData.shared = true;
    t.needsUpdate = true;
    textures.push(t);
    return t;
  };

  const asphaltSet = addSet('asphalt', () => generateAsphaltSet(aniso));
  const sidewalkSet = addSet('sidewalk', () => generateSidewalkSet(aniso));
  const grassSet = addSet('grass', () =>
    generateOrganicGroundSet(
      303,
      [78, 120, 58],
      ['rgba(96,144,68,0.72)', 'rgba(62,102,46,0.68)', 'rgba(114,158,78,0.65)', 'rgba(54,88,40,0.65)'],
      aniso,
    ),
  );
  const parkSet = addSet('park', () =>
    generateOrganicGroundSet(
      304,
      [84, 134, 66],
      ['rgba(108,162,82,0.72)', 'rgba(72,118,54,0.66)', 'rgba(124,174,90,0.62)'],
      aniso,
    ),
  );
  const forestSet = addSet('forest', () =>
    generateOrganicGroundSet(
      305,
      [58, 86, 46],
      ['rgba(70,104,52,0.72)', 'rgba(46,72,36,0.72)', 'rgba(92,84,56,0.66)'],
      aniso,
      true,
    ),
  );
  const gravelSet = addSet('gravel', () => generateGravelSet(aniso));
  const brickSet = addSet('brick', () => generateBrickSet(aniso));
  const stuccoSet = addSet('stucco', () => generateStuccoSet(aniso));
  const clapboardSet = addSet('clapboard', () => generateClapboardSet(isMobile ? aniso : Math.max(4, aniso)));
  const coastalSlateSet = addSet('coastalSlate', () => generateCoastalSlateSet(aniso));
  const alpineStoneSet = addSet('alpineStone', () => generateAlpineStoneSet(aniso));
  const roofTerracottaSet = addSet('roofTerracotta', () => generateRoofTerracottaSet(aniso));
  const roofShingleSet = addSet('roofShingle', () => generateRoofShingleSet(aniso));
  const roofCedarSet = addSet('roofCedar', () => generateRoofCedarSet(aniso));
  const drywallSet = addSet('drywall', () => generateDrywallSet(aniso));
  const floorWoodSet = addSet('floorWood', () =>
    generateWoodPlankSet(601, [0x9e7146, 0xaa7d51, 0x8e633c, 0xb4865a], aniso, false),
  );
  const floorParquetSet = addSet('floorParquet', () =>
    generateWoodPlankSet(602, [0xb88b5d, 0xa87c4e, 0xc29668, 0x9b6f45], aniso, true),
  );
  const floorTileSet = addSet('floorTile', () => generateCeramicTileSet(611, false, aniso));
  const floorCheckeredSet = addSet('floorCheckered', () => generateCeramicTileSet(612, true, aniso));
  const floorCarpetSet = addSet('floorCarpet', () => generateCarpetSet(aniso));
  const floorConcreteSet = sidewalkSet;
  const brushedMetalSet = addSet('brushedMetal', () => generateBrushedMetalSet(aniso));
  const barkOakSet = addSet('barkOak', () => generateBarkSet(false, aniso));
  const barkBirchSet = addSet('barkBirch', () => generateBarkSet(true, aniso));
  const foliageSet = addSet('foliage', () => generateFoliageSet(aniso));
  const waterSet = addSet('water', () => generateWaterSet(aniso));

  const grass = trackMat(makeStandardFromSet(grassSet, { color: grassSet ? 0xffffff : 0x4e783a, normalScale: 0.4, aoIntensity: 0.42 }));
  attachMacroGroundVariation(grass, 0.12);

  const grassVerge = trackMat(makeStandardFromSet(grassSet, { color: grassSet ? 0xffffff : 0x4e783a, normalScale: 0.4, aoIntensity: 0.42 }));
  grassVerge.polygonOffset = true;
  grassVerge.polygonOffsetFactor = -1;
  grassVerge.polygonOffsetUnits = -1;
  attachMacroGroundVariation(grassVerge, 0.12);

  const park = trackMat(makeStandardFromSet(parkSet, { color: parkSet ? 0xffffff : 0x548642, normalScale: 0.36, aoIntensity: 0.4 }));
  attachMacroGroundVariation(park, 0.1);

  const forest = trackMat(makeStandardFromSet(forestSet, { color: forestSet ? 0xffffff : 0x3a562e, normalScale: 0.65, aoIntensity: 0.55 }));
  attachMacroGroundVariation(forest, 0.12);

  const gravel = trackMat(makeStandardFromSet(gravelSet, { color: gravelSet ? 0xffffff : 0x8a7a62, normalScale: 0.72, aoIntensity: 0.48 }));
  attachMacroGroundVariation(gravel, 0.09);

  const shoulderAlphaTex = (() => {
    if (!hasDom) return undefined;
    const w = 64;
    const h = 4;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d')!;
    const img = ctx.createImageData(w, h);
    for (let x = 0; x < w; x += 1) {
      const u = x / (w - 1);
      // Solid opaque gravel across inner road verge (0..0.56), smoothstep feather to transparent outer edge (0.56..1.0)
      const t = u <= 0.56 ? 0 : (u - 0.56) / 0.44;
      const alpha = Math.round((1 - t * t * (3 - 2 * t)) * 255);
      for (let y = 0; y < h; y += 1) {
        const idx = (y * w + x) * 4;
        img.data[idx] = alpha;
        img.data[idx + 1] = alpha;
        img.data[idx + 2] = alpha;
        img.data[idx + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.channel = 1;
    tex.colorSpace = THREE.NoColorSpace;
    tex.userData.shared = true;
    tex.needsUpdate = true;
    textures.push(tex);
    return tex;
  })();

  const gravelShoulder = trackMat(
    makeStandardFromSet(gravelSet, {
      color: gravelSet ? 0xffffff : 0x8a7a62,
      normalScale: 0.58,
      aoIntensity: 0.42,
      transparent: true,
      opacity: 1.0,
    }),
  );
  gravelShoulder.alphaMap = shoulderAlphaTex ?? null;
  gravelShoulder.depthWrite = false;
  gravelShoulder.polygonOffset = true;
  gravelShoulder.polygonOffsetFactor = -2;
  gravelShoulder.polygonOffsetUnits = -2;
  attachMacroGroundVariation(gravelShoulder, 0.08);

  const road = trackMat(makeStandardFromSet(asphaltSet, { color: asphaltSet ? 0xffffff : 0x343840, metalness: 0.04, normalScale: 0.28, aoIntensity: 0.36 }));
  attachMacroGroundVariation(road, 0.065);

  const roadRibbon = trackMat(makeStandardFromSet(asphaltSet, {
    color: asphaltSet ? 0xffffff : 0x343840,
    metalness: 0.04,
    normalScale: 0.28,
    aoIntensity: 0.38,
  }));
  roadRibbon.polygonOffset = true;
  roadRibbon.polygonOffsetFactor = -1;
  roadRibbon.polygonOffsetUnits = -1;
  attachMacroGroundVariation(roadRibbon, 0.065);

  const bridge = trackMat(makeStandardFromSet(asphaltSet, { color: 0xadb5bd, metalness: 0.06, normalScale: 0.3, aoIntensity: 0.38 }));
  const bridgeDeck = trackMat(makeStandardFromSet(asphaltSet, { color: 0xb7bfc7, metalness: 0.06, normalScale: 0.3, aoIntensity: 0.36 }));

  const sidewalk = trackMat(makeStandardFromSet(sidewalkSet, { color: sidewalkSet ? 0xffffff : 0xb9bcc0, normalScale: 0.42, aoIntensity: 0.3 }));
  attachMacroGroundVariation(sidewalk, 0.055);

  const curb = trackMat(makeStandardFromSet(sidewalkSet, { color: 0xaab0b7, normalScale: 0.42, aoIntensity: 0.32 }));
  curb.polygonOffset = true;
  curb.polygonOffsetFactor = -1;
  curb.polygonOffsetUnits = -1;

  const water = trackMat(
    makeStandardFromSet(waterSet, {
      color: waterSet ? 0xffffff : 0x2a7ea8,
      metalness: 0.32,
      roughness: 0.14,
      normalScale: 0.9,
      transparent: true,
      opacity: 0.86,
    }),
  );
  const waterFoam = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xdcf2ff,
      roughness: 0.45,
      metalness: 0.05,
      transparent: true,
      opacity: 0.38,
      depthWrite: false,
    }),
  );
  const roadLineYellow = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xe6b828,
      emissive: 0xe6b828,
      emissiveIntensity: 0.08,
      roughness: 0.68,
      metalness: 0.0,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    }),
  );
  const roadLineWhite = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xdce3eb,
      emissive: 0xdce3eb,
      emissiveIntensity: 0.05,
      roughness: 0.72,
      metalness: 0.0,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    }),
  );

  const floorWood = trackMat(makeStandardFromSet(floorWoodSet, { color: floorWoodSet ? 0xffffff : 0x9c6f44, normalScale: 0.42, aoIntensity: 0.28 }));
  const floorParquet = trackMat(makeStandardFromSet(floorParquetSet, { color: floorParquetSet ? 0xffffff : 0xb68a5c, normalScale: 0.4, aoIntensity: 0.25 }));
  const floorTile = trackMat(makeStandardFromSet(floorTileSet, { color: floorTileSet ? 0xffffff : 0xd8dde2, metalness: 0.05, normalScale: 0.5, aoIntensity: 0.3 }));
  const floorCheckered = trackMat(makeStandardFromSet(floorCheckeredSet, { color: floorCheckeredSet ? 0xffffff : 0xc8ccd0, metalness: 0.05, normalScale: 0.5, aoIntensity: 0.3 }));
  const floorCarpet = trackMat(makeStandardFromSet(floorCarpetSet, { color: floorCarpetSet ? 0xffffff : 0x6d7889, normalScale: 0.45 }));
  const floorConcrete = trackMat(makeStandardFromSet(floorConcreteSet, { color: 0x9aa2aa, normalScale: 0.48, aoIntensity: 0.32 }));

  const drywall = trackMat(makeStandardFromSet(drywallSet, { color: 0xe6e0d5, normalScale: 0.22 }));
  const brushedMetal = trackMat(makeStandardFromSet(brushedMetalSet, { color: 0xd8dfe6, metalness: 0.82, normalScale: 0.4 }));
  const barkOak = trackMat(makeStandardFromSet(barkOakSet, { color: barkOakSet ? 0xffffff : 0x5c3e28, normalScale: 0.85, aoIntensity: 0.45 }));
  const barkBirch = trackMat(makeStandardFromSet(barkBirchSet, { color: barkBirchSet ? 0xffffff : 0xdcd6cb, normalScale: 0.65, aoIntensity: 0.35 }));

  const foliageOpaque = trackMat(
    makeStandardFromSet(foliageSet, {
      color: 0xffffff,
      normalScale: 0.55,
      roughness: 0.86,
      vertexColors: true,
    }),
  );
  attachFoliageWindSway(foliageOpaque, windTimeUniform, 0.11);

  const blossomMap = hasDom ? generateBlossomMap(aniso) : null;
  if (blossomMap) textures.push(blossomMap);
  const blossomSet = foliageSet
    ? { ...foliageSet, map: blossomMap ?? foliageSet.map }
    : undefined;
  const foliageBlossom = trackMat(
    makeStandardFromSet(blossomSet, {
      color: 0xffffff,
      normalScale: 0.45,
      roughness: 0.8,
      aoIntensity: 0.25,
      vertexColors: true,
    }),
  );
  attachFoliageWindSway(foliageBlossom, windTimeUniform, 0.14);

  const glassArchitectural = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x9cc7e4,
      emissive: 0xffd280,
      emissiveIntensity: 0.05,
      roughness: 0.09,
      metalness: 0.32,
      transparent: true,
      opacity: 0.56,
    }),
  );
  const darkTrim = trackMat(new THREE.MeshStandardMaterial({ color: 0x262d36, roughness: 0.55, metalness: 0.32 }));
  const woodTrim = trackMat(new THREE.MeshStandardMaterial({ color: 0x5b3b24, roughness: 0.74, metalness: 0.02 }));
  const cedarTimber = trackMat(new THREE.MeshStandardMaterial({ color: 0x4b2f1c, roughness: 0.82, metalness: 0.02 }));
  const stoneTrim = trackMat(new THREE.MeshStandardMaterial({ color: 0xa4a9ae, roughness: 0.88, metalness: 0.02 }));
  const ironDark = trackMat(new THREE.MeshStandardMaterial({ color: 0x1e242c, roughness: 0.42, metalness: 0.72 }));
  const whiteTrim = trackMat(new THREE.MeshStandardMaterial({ color: 0xf4f0e8, roughness: 0.7, metalness: 0.02 }));
  const terracottaPot = trackMat(new THREE.MeshStandardMaterial({ color: 0xa25034, roughness: 0.88, metalness: 0.02 }));
  const roofFlat = trackMat(makeStandardFromSet(gravelSet, { color: 0x5b6269, normalScale: 0.5, aoIntensity: 0.35 }));
  const concreteDark = trackMat(makeStandardFromSet(sidewalkSet, { color: 0x767d85, normalScale: 0.5, aoIntensity: 0.4 }));
  const alpineStoneBase = trackMat(makeStandardFromSet(alpineStoneSet, { color: 0xffffff, normalScale: 0.8, aoIntensity: 0.45 }));
  const brickBase = trackMat(makeStandardFromSet(brickSet, { color: 0xb67056, normalScale: 0.55, aoIntensity: 0.35 }));

  const stuccoMap = stuccoSet?.map ?? dummyCanvasTex();
  const brickMap = brickSet?.map ?? dummyCanvasTex();
  const roofTileMap = roofTerracottaSet?.map ?? dummyCanvasTex();
  const shingleMap = roofShingleSet?.map ?? dummyCanvasTex();
  const asphaltMap = asphaltSet?.map ?? dummyCanvasTex();
  const windshieldCrackTex = hasDom ? trackTex(makeWindshieldCrackTexture()) : dummyCanvasTex();
  const windshieldRainTex = hasDom ? trackTex(makeWindshieldRainTexture()) : dummyCanvasTex();

  const getSignTexture = (key: string, factory: () => THREE.CanvasTexture): THREE.CanvasTexture => {
    const existing = signTexCache.get(key);
    if (existing) return existing;
    if (!hasDom) return dummyCanvasTex();
    if (signTexCache.size >= MAX_SIGN_CACHE) {
      const oldest = signTexCache.keys().next().value;
      if (oldest) {
        signTexCache.get(oldest)?.dispose();
        signTexCache.delete(oldest);
      }
    }
    const tex = factory();
    tex.userData.shared = true;
    signTexCache.set(key, tex);
    return tex;
  };

  const getFacadeMaterial = (kind: FacadeKind, colorHex: number): THREE.MeshStandardMaterial => {
    const k = `${kind}:${colorHex.toString(16)}`;
    const existing = facadeCache.get(k);
    if (existing) return existing;
    const set =
      kind === 'brick'
        ? brickSet
        : kind === 'clapboard'
          ? clapboardSet
          : kind === 'coastal_slate'
            ? coastalSlateSet
            : kind === 'alpine_stone'
              ? alpineStoneSet
              : stuccoSet;
    const mat = trackMat(
      makeStandardFromSet(set, {
        color: colorHex,
        normalScale: kind === 'stucco' ? 0.4 : kind === 'brick' ? 0.55 : kind === 'clapboard' ? 0.36 : 0.72,
        aoIntensity: 0.34,
        metalness: kind === 'coastal_slate' ? 0.08 : 0.02,
      }),
    );
    facadeCache.set(k, mat);
    return mat;
  };

  const getRoofMaterial = (kind: RoofMaterialKind, colorHex: number): THREE.MeshStandardMaterial => {
    const k = `${kind}:${colorHex.toString(16)}`;
    const existing = roofCache.get(k);
    if (existing) return existing;
    const set =
      kind === 'cedar'
        ? roofCedarSet
        : kind === 'shingle'
          ? roofShingleSet
          : roofTerracottaSet;
    const mat = trackMat(
      makeStandardFromSet(set, {
        color: colorHex,
        normalScale: kind === 'terracotta' ? 0.68 : 0.62,
        aoIntensity: 0.36,
        side: THREE.FrontSide,
      }),
    );
    roofCache.set(k, mat);
    return mat;
  };

  const getColorMaterial = (
    colorHex: number,
    roughness = 0.72,
    metalness = 0.05,
  ): THREE.MeshStandardMaterial => {
    const k = `${colorHex.toString(16)}:${roughness.toFixed(2)}:${metalness.toFixed(2)}`;
    const existing = colorMatCache.get(k);
    if (existing) return existing;
    const mat = trackMat(new THREE.MeshStandardMaterial({ color: colorHex, roughness, metalness }));
    colorMatCache.set(k, mat);
    return mat;
  };

  const untexturedVertexColor = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.72,
      metalness: 0.05,
    }),
  );
  untexturedVertexColor.envMapIntensity = 0.42;

  const streetLightBulb = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xfde2a8,
      emissive: 0xffaa44,
      emissiveIntensity: 0.1,
      roughness: 0.32,
    }),
  );

  const makeSharedStreetSpillTex = (): THREE.Texture => {
    if (!hasDom) {
      const dt = new THREE.DataTexture(new Uint8Array([255, 210, 138, 120]), 1, 1);
      dt.needsUpdate = true;
      dt.userData.shared = true;
      textures.push(dt);
      return dt;
    }
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    const ctx = c.getContext('2d')!;
    const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
    g.addColorStop(0, 'rgba(255,210,138,0.55)');
    g.addColorStop(0.38, 'rgba(255,196,118,0.26)');
    g.addColorStop(0.75, 'rgba(255,172,92,0.08)');
    g.addColorStop(1, 'rgba(255,172,92,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
    return trackTex(new THREE.CanvasTexture(c));
  };
  const sharedSpillTex = makeSharedStreetSpillTex();
  if (sharedSpillTex instanceof THREE.CanvasTexture) {
    sharedSpillTex.colorSpace = THREE.SRGBColorSpace;
  }
  const streetLightSpill = trackMat(
    new THREE.MeshBasicMaterial({
      map: sharedSpillTex,
      color: 0xffd28a,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
    }),
  );

  const busStopGlass = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xc2e2f8,
      transparent: true,
      opacity: 0.36,
      roughness: 0.08,
      metalness: 0.2,
    }),
  );

  const sharedStreetMatCache = new Map<string, THREE.MeshStandardMaterial>();
  const getCachedStreetMat = (
    key: string,
    factory: () => THREE.MeshStandardMaterial,
  ): THREE.MeshStandardMaterial => {
    const existing = sharedStreetMatCache.get(key);
    if (existing) return existing;
    const mat = trackMat(factory());
    sharedStreetMatCache.set(key, mat);
    return mat;
  };

  // Calibrate IBL fill so matte ground stays rich while metal/glass/wet surfaces gleam
  for (const m of [grass, grassVerge, park, forest, gravel, gravelShoulder, barkOak, barkBirch, foliageOpaque, foliageBlossom, woodTrim, cedarTimber, stoneTrim, terracottaPot, concreteDark, alpineStoneBase, brickBase, floorCarpet, floorConcrete, floorWood, floorParquet]) {
    m.envMapIntensity = 0.36;
  }
  drywall.envMapIntensity = 0.62;
  for (const m of [darkTrim, whiteTrim, floorTile, floorCheckered]) {
    m.envMapIntensity = 0.52;
  }
  brushedMetal.envMapIntensity = 1.45;
  ironDark.envMapIntensity = 1.25;
  glassArchitectural.envMapIntensity = 1.4;
  water.envMapIntensity = 1.35;

  const baseBridgeColor = bridge.color.clone();
  const baseBridgeDeckColor = bridgeDeck.color.clone();
  const baseCurbColor = curb.color.clone();
  const wetRoadTint = new THREE.Color(0xc8d4e2);
  const wetSidewalkTint = new THREE.Color(0xb4c0ce);
  const whiteColor = new THREE.Color(0xffffff);
  let currentWetness = 0;

  const applyRoofWetness = (m: THREE.MeshStandardMaterial, w: number) => {
    m.roughness = 1.0 - w * 0.54;
    m.envMapIntensity = 0.45 + w * 0.58;
  };

  const setWetness = (rawW: number) => {
    const w = Math.max(0, Math.min(1, rawW));
    currentWetness = w;

    const roadRough = 1.0 - w * 0.7; // 1.0 (dry) -> 0.30 (soaked)
    const roadNorm = 0.28 - w * 0.1; // 0.28 (dry) -> 0.18 (preserves wet tarmac grain!)
    const roadEnv = 0.6 + w * 1.15; // 0.60 -> 1.75 (keeps shadowed wet night asphalt moody slate-blue, preserving glossy streaks!)
    for (const m of [road, roadRibbon]) {
      m.roughness = roadRough;
      m.normalScale.set(roadNorm, roadNorm);
      m.color.copy(whiteColor).lerp(wetRoadTint, w);
      m.envMapIntensity = roadEnv;
    }
    bridge.roughness = roadRough;
    bridge.normalScale.set(0.3 - w * 0.12, 0.3 - w * 0.12);
    bridge.color.copy(baseBridgeColor).lerp(wetRoadTint, w * 0.7);
    bridge.envMapIntensity = roadEnv;

    bridgeDeck.roughness = roadRough;
    bridgeDeck.normalScale.set(0.3 - w * 0.12, 0.3 - w * 0.12);
    bridgeDeck.color.copy(baseBridgeDeckColor).lerp(wetRoadTint, w * 0.7);
    bridgeDeck.envMapIntensity = roadEnv;

    const swRough = 1.0 - w * 0.6; // 1.0 -> 0.40
    const swEnv = 0.45 + w * 0.72; // 0.45 -> 1.17
    sidewalk.roughness = swRough;
    sidewalk.color.copy(whiteColor).lerp(wetSidewalkTint, w);
    sidewalk.envMapIntensity = swEnv;
    curb.roughness = swRough;
    curb.color.copy(baseCurbColor).lerp(wetSidewalkTint, w * 0.7);
    curb.envMapIntensity = swEnv;

    applyRoofWetness(roofFlat, w);
    for (const rm of roofCache.values()) {
      applyRoofWetness(rm, w);
    }
  };
  setWetness(0);

  return {
    grass,
    grassVerge,
    park,
    forest,
    gravel,
    gravelShoulder,
    road,
    roadRibbon,
    bridge,
    bridgeDeck,
    sidewalk,
    curb,
    water,
    waterFoam,
    roadLineYellow,
    roadLineWhite,
    floorWood,
    floorParquet,
    floorTile,
    floorCheckered,
    floorCarpet,
    floorConcrete,
    drywall,
    brushedMetal,
    barkOak,
    barkBirch,
    foliageOpaque,
    foliageBlossom,
    glassArchitectural,
    darkTrim,
    woodTrim,
    cedarTimber,
    stoneTrim,
    ironDark,
    whiteTrim,
    terracottaPot,
    roofFlat,
    concreteDark,
    alpineStoneBase,
    brickBase,
    stuccoMap,
    brickMap,
    roofTileMap,
    shingleMap,
    asphaltMap,
    windshieldCrackTex,
    windshieldRainTex,
    pbrSets,
    textures,
    materials,
    windTimeUniform,
    setWindTime(simTime: number) {
      windTimeUniform.value = simTime;
    },
    updateWaterScroll(simTime: number) {
      if (water.map) {
        water.map.offset.y = (simTime * 0.075) % 1;
        water.map.offset.x = (simTime * 0.018) % 1;
      }
      if (water.normalMap) {
        water.normalMap.offset.y = (simTime * 0.11) % 1;
        water.normalMap.offset.x = (-simTime * 0.032) % 1;
      }
    },
    setWetness,
    getWetness: () => currentWetness,
    getFacadeMaterial: (kind: FacadeKind, colorHex: number) => {
      const m = getFacadeMaterial(kind, colorHex);
      m.envMapIntensity = 0.45;
      return m;
    },
    getRoofMaterial: (kind: RoofMaterialKind, colorHex: number) => {
      const m = getRoofMaterial(kind, colorHex);
      applyRoofWetness(m, currentWetness);
      return m;
    },
    getColorMaterial,
    getSignTexture,
    getAwningTexture: (a, b) => getSignTexture(`awning:${a}:${b}`, () => makeAwningTexture(a, b)),
    getShopSignTexture: (label, bg, accent) =>
      getSignTexture(`shop:${label}:${bg}:${accent ?? 0}`, () => makeShopSignTexture(label, bg, accent)),
    getStreetSignTexture: (streetName) =>
      getSignTexture(`street:${streetName}`, () => makeStreetSignTexture(streetName)),
    getWelcomeSignTexture: (title, subtitle, bg) =>
      getSignTexture(`welcome:${title}:${subtitle}:${bg ?? 0}`, () =>
        makeWelcomeSignTexture(title, subtitle, bg),
      ),
    getNoticeBoardTexture: (title, notices) =>
      getSignTexture(`notice:${title}`, () => makeNoticeBoardTexture(title, notices)),
    getTrafficSignTexture: (isStop) =>
      getSignTexture(`traffic:${isStop ? 'stop' : 'warn'}`, () => makeTrafficSignTexture(isStop)),
    getBusStopSignTexture: () => getSignTexture('bus_stop', () => makeBusStopSignTexture()),
    getAtmScreenTexture: () => getSignTexture('atm_screen', () => makeAtmScreenTexture()),
    getVendingFrontTexture: () => getSignTexture('vending_front', () => makeVendingFrontTexture()),
    getFuelPumpScreenTexture: () => getSignTexture('fuel_pump', () => makeFuelPumpScreenTexture()),
    getPosScreenTexture: () => getSignTexture('pos_screen', () => makePosScreenTexture()),
    getRugTexture: (baseHex = 0x8c3b32, accentHex = 0xe7d2a8) =>
      getSignTexture(`rug:${baseHex}:${accentHex}`, () => makeRugTexture(baseHex, accentHex)),
    untexturedVertexColor,
    streetLightBulb,
    streetLightSpill,
    busStopGlass,
    getTrafficSignMaterial: (isStop: boolean) =>
      getCachedStreetMat(`traffic:${isStop ? 'stop' : 'warn'}`, () =>
        new THREE.MeshStandardMaterial({
          map: getSignTexture(`traffic:${isStop ? 'stop' : 'warn'}`, () => makeTrafficSignTexture(isStop)),
          transparent: true,
          alphaTest: 0.25,
          roughness: 0.35,
        }),
      ),
    getBusStopSignMaterial: () =>
      getCachedStreetMat('bus_stop', () => {
        const busTex = getSignTexture('bus_stop', () => makeBusStopSignTexture());
        return new THREE.MeshStandardMaterial({
          map: busTex,
          emissive: 0xffffff,
          emissiveMap: busTex,
          emissiveIntensity: 0.12,
          roughness: 0.35,
        });
      }),
    getAtmScreenMaterial: () =>
      getCachedStreetMat('atm_screen', () => {
        const scrTex = getSignTexture('atm_screen', () => makeAtmScreenTexture());
        return new THREE.MeshStandardMaterial({
          map: scrTex,
          emissive: 0xffffff,
          emissiveMap: scrTex,
          emissiveIntensity: 0.14,
          roughness: 0.18,
        });
      }),
    getVendingFrontMaterial: () =>
      getCachedStreetMat('vending_front', () => {
        const vfTex = getSignTexture('vending_front', () => makeVendingFrontTexture());
        return new THREE.MeshStandardMaterial({
          map: vfTex,
          emissive: 0xffffff,
          emissiveMap: vfTex,
          emissiveIntensity: 0.14,
          roughness: 0.16,
        });
      }),
    getFuelPumpScreenMaterial: () =>
      getCachedStreetMat('fuel_pump', () => {
        const scrTex = getSignTexture('fuel_pump', () => makeFuelPumpScreenTexture());
        return new THREE.MeshStandardMaterial({
          map: scrTex,
          emissive: 0xffffff,
          emissiveMap: scrTex,
          emissiveIntensity: 0.14,
          roughness: 0.2,
        });
      }),
    getTrafficLightMaterials: (axis: 'ew' | 'ns') => ({
      redMat: getCachedStreetMat(`tl:${axis}:r`, () =>
        new THREE.MeshStandardMaterial({ color: 0x3b0d0d, emissive: 0xef4444, emissiveIntensity: 0 }),
      ),
      yellowMat: getCachedStreetMat(`tl:${axis}:y`, () =>
        new THREE.MeshStandardMaterial({ color: 0x3b2f0b, emissive: 0xf59e0b, emissiveIntensity: 0 }),
      ),
      greenMat: getCachedStreetMat(`tl:${axis}:g`, () =>
        new THREE.MeshStandardMaterial({ color: 0x0b3b1e, emissive: 0x22c55e, emissiveIntensity: 0 }),
      ),
    }),
    getWindowGlassMaterial: (isCommercialStorefront, litAtNight, warmBucket) =>
      getCachedStreetMat(
        `win_glass:${isCommercialStorefront ? 'C' : 'R'}:${litAtNight ? 1 : 0}:${warmBucket}`,
        () =>
          new THREE.MeshStandardMaterial({
            color: isCommercialStorefront ? 0x223244 : 0x9ac6e6,
            emissive: warmBucket === 1 ? 0xffe2a8 : 0xffca6e,
            emissiveIntensity: 0.04,
            roughness: 0.08,
            metalness: 0.32,
            envMapIntensity: 1.35,
            transparent: true,
            opacity: isCommercialStorefront ? 0.46 : 0.62,
          }),
      ),
    dispose() {
      const disposed = new Set<THREE.Texture>();
      const killTex = (t: THREE.Texture | undefined) => {
        if (t && !disposed.has(t)) {
          disposed.add(t);
          t.dispose();
        }
      };
      for (const set of Object.values(pbrSets)) {
        killTex(set.map);
        killTex(set.normalMap);
        killTex(set.roughnessMap);
        killTex(set.aoMap);
      }
      for (const t of signTexCache.values()) killTex(t);
      signTexCache.clear();
      for (const t of textures) killTex(t);
      for (const m of materials) m.dispose();
    },
  };
}
