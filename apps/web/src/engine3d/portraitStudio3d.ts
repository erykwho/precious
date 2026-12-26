import * as THREE from 'three';
import type { HairStyle, PlayerAppearance } from '@precious/core';
import {
  type AssetLoader3D,
  disposeNonSharedObjectResources,
  getSharedAssetLoader3D,
} from './assetLoader3d';
import {
  CharacterAssetLibrary3D,
  createCharacterAssetLibrary3D,
} from './characterAssets';
import {
  resolveCharacterArchetype,
} from './characterBuilder3d';
import {
  createCharacterPaletteTexture,
  resolveAgedHairHex,
} from './characterRetarget3d';

export type PortraitMood =
  | 'neutral'
  | 'warm'
  | 'tired'
  | 'hurt'
  | 'tense'
  | 'sick'
  | 'deceased';

export interface PortraitSpec {
  appearance: PlayerAppearance;
  ageYears: number;
  mood?: PortraitMood;
  seedKey?: string;
}

export const PORTRAIT_WIDTH = 160;
export const PORTRAIT_HEIGHT = 192;
export const PORTRAIT_CAMERA_FOV_DEG = 32;

export interface PortraitMoodStudioConfig {
  backdropTop: string;
  backdropBottom: string;
  rimHex: string;
  rimColor: number;
  rimIntensity: number;
  keyColor: number;
  keyIntensity: number;
  torsoYaw: number;
  torsoPitch: number;
  headPitch: number;
  headYaw: number;
  headRoll: number;
  eyesClosed: boolean;
  lidDrop: number;
  smileWeight: number;
  frownWeight: number;
  browDownWeight: number;
  pallorTint: number;
}

export const PORTRAIT_MOOD_CONFIGS: Readonly<Record<PortraitMood, PortraitMoodStudioConfig>> = {
  neutral: {
    backdropTop: '#263247',
    backdropBottom: '#111827',
    rimHex: '#7dd3fc',
    rimColor: 0x7dd3fc,
    rimIntensity: 1.65,
    keyColor: 0xfff4e6,
    keyIntensity: 1.95,
    torsoYaw: 0.22,
    torsoPitch: 0.0,
    headPitch: -0.02,
    headYaw: -0.14,
    headRoll: 0.0,
    eyesClosed: false,
    lidDrop: 0.0,
    smileWeight: 0.15,
    frownWeight: 0.0,
    browDownWeight: 0.0,
    pallorTint: 0.0,
  },
  warm: {
    backdropTop: '#3b2f24',
    backdropBottom: '#1f2430',
    rimHex: '#f59e0b',
    rimColor: 0xf59e0b,
    rimIntensity: 2.05,
    keyColor: 0xffe7c7,
    keyIntensity: 2.15,
    torsoYaw: 0.24,
    torsoPitch: -0.02,
    headPitch: -0.04,
    headYaw: -0.16,
    headRoll: 0.07,
    eyesClosed: false,
    lidDrop: 0.0,
    smileWeight: 0.75,
    frownWeight: 0.0,
    browDownWeight: 0.0,
    pallorTint: 0.0,
  },
  tired: {
    backdropTop: '#1f2533',
    backdropBottom: '#0f172a',
    rimHex: '#64748b',
    rimColor: 0x64748b,
    rimIntensity: 1.25,
    keyColor: 0xdbeafe,
    keyIntensity: 1.45,
    torsoYaw: 0.18,
    torsoPitch: 0.07,
    headPitch: 0.11,
    headYaw: -0.1,
    headRoll: -0.05,
    eyesClosed: false,
    lidDrop: 0.45,
    smileWeight: 0.0,
    frownWeight: 0.15,
    browDownWeight: 0.1,
    pallorTint: 0.0,
  },
  hurt: {
    backdropTop: '#3b1d24',
    backdropBottom: '#18141c',
    rimHex: '#f87171',
    rimColor: 0xf87171,
    rimIntensity: 2.1,
    keyColor: 0xffdede,
    keyIntensity: 1.85,
    torsoYaw: 0.12,
    torsoPitch: 0.08,
    headPitch: 0.06,
    headYaw: -0.08,
    headRoll: -0.09,
    eyesClosed: false,
    lidDrop: 0.3,
    smileWeight: 0.0,
    frownWeight: 0.7,
    browDownWeight: 0.65,
    pallorTint: 0.0,
  },
  tense: {
    backdropTop: '#272638',
    backdropBottom: '#111520',
    rimHex: '#94a3b8',
    rimColor: 0x94a3b8,
    rimIntensity: 1.7,
    keyColor: 0xe2e8f0,
    keyIntensity: 1.7,
    torsoYaw: 0.16,
    torsoPitch: -0.03,
    headPitch: 0.05,
    headYaw: -0.12,
    headRoll: -0.02,
    eyesClosed: false,
    lidDrop: 0.15,
    smileWeight: 0.0,
    frownWeight: 0.45,
    browDownWeight: 0.8,
    pallorTint: 0.0,
  },
  sick: {
    backdropTop: '#1f2e2b',
    backdropBottom: '#101818',
    rimHex: '#5eead4',
    rimColor: 0x5eead4,
    rimIntensity: 1.65,
    keyColor: 0xdcfce7,
    keyIntensity: 1.5,
    torsoYaw: 0.18,
    torsoPitch: 0.06,
    headPitch: 0.09,
    headYaw: -0.11,
    headRoll: 0.06,
    eyesClosed: false,
    lidDrop: 0.38,
    smileWeight: 0.0,
    frownWeight: 0.35,
    browDownWeight: 0.2,
    pallorTint: 0.12,
  },
  deceased: {
    backdropTop: '#27272a',
    backdropBottom: '#111113',
    rimHex: '#a1a1aa',
    rimColor: 0xa1a1aa,
    rimIntensity: 1.3,
    keyColor: 0xe4e4e7,
    keyIntensity: 1.35,
    torsoYaw: 0.16,
    torsoPitch: 0.02,
    headPitch: 0.05,
    headYaw: -0.12,
    headRoll: 0.0,
    eyesClosed: true,
    lidDrop: 1.0,
    smileWeight: 0.0,
    frownWeight: 0.0,
    browDownWeight: 0.0,
    pallorTint: 0.08,
  },
};

export interface PortraitBustFraming {
  headWorldY: number;
  extraHeadroom: number;
  lookTargetY: number;
  cameraY: number;
  distance: number;
  fovDeg: number;
}

/**
 * Computes 32° telephoto bust framing anchored to the live `Head` bone world Y.
 * Centers eyes around ~40-42% from top so both 5:6 portraits and 1:1 `object-position: center 22%`
 * HUD badges frame the character's face and shoulders cleanly without clipping tall hairstyles.
 */
export function computePortraitBustFraming(
  headWorldY: number,
  hairStyle: HairStyle,
): PortraitBustFraming {
  const safeHeadY = Number.isFinite(headWorldY) ? headWorldY : 1.56;
  const extraHeadroom = hairStyle === 'bun' || hairStyle === 'curly' ? 0.035 : 0.0;
  // Quaternius Head bone sits at jaw/skull base (~0.10m below eye line), so target ~+0.035m above Head bone
  const lookTargetY = safeHeadY + 0.038 + extraHeadroom * 0.45;
  const distance = 0.88 + extraHeadroom * 1.4;
  return {
    headWorldY: safeHeadY,
    extraHeadroom,
    lookTargetY,
    cameraY: lookTargetY + 0.02,
    distance,
    fovDeg: PORTRAIT_CAMERA_FOV_DEG,
  };
}

function srgbLuminance(hex: number): number {
  const r = ((hex >> 16) & 0xff) / 255;
  const g = ((hex >> 8) & 0xff) / 255;
  const b = (hex & 0xff) / 255;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function blendHex(hexA: number, hexB: number, t: number): number {
  const k = Math.max(0, Math.min(1, t));
  const r1 = (hexA >> 16) & 0xff;
  const g1 = (hexA >> 8) & 0xff;
  const b1 = hexA & 0xff;
  const r2 = (hexB >> 16) & 0xff;
  const g2 = (hexB >> 8) & 0xff;
  const b2 = hexB & 0xff;
  const r = Math.round(r1 + (r2 - r1) * k);
  const g = Math.round(g1 + (g2 - g1) * k);
  const b = Math.round(b1 + (b2 - b1) * k);
  return (r << 16) | (g << 8) | b;
}

/**
 * Idempotent-safe portrait aging transform (`ageYears >= 50`):
 * - Silvers un-aged `LifeSummary.appearance` hair without double-washing already-silvered live player/NPC hair.
 * - Adds subtle senior skin maturation & mood pallor tint.
 */
export function computePortraitAgedAppearance(
  appearance: PlayerAppearance,
  ageYears: number,
  mood: PortraitMood = 'neutral',
): { appearance: PlayerAppearance; grayFactor: number; skinRoughness: number; seniorSpinePitch: number } {
  const moodCfg = PORTRAIT_MOOD_CONFIGS[mood];
  const age = Number.isFinite(ageYears) ? Math.max(18, Math.min(99, ageYears)) : 24;
  const grayFactor = age >= 50 ? Math.max(0, Math.min(1, (age - 48) / 28)) : 0;

  let skinHex = appearance.skinHex;
  if (grayFactor > 0) {
    skinHex = blendHex(skinHex, 0xc8b5a6, grayFactor * 0.08);
  }
  if (moodCfg.pallorTint > 0) {
    skinHex = blendHex(skinHex, 0xbbe6cf, moodCfg.pallorTint);
  }

  const hairHex = resolveAgedHairHex(appearance.hairHex, age);
  const skinRoughness = 0.78 + grayFactor * 0.06;
  const seniorSpinePitch = age >= 65 ? grayFactor * 0.035 : 0;

  return {
    appearance: {
      ...appearance,
      skinHex,
      hairHex,
    },
    grayFactor,
    skinRoughness,
    seniorSpinePitch,
  };
}

/**
 * Single shared offscreen 3D portrait studio (`160×192`, `32°` telephoto lens, 3-point + mood rim lighting).
 * Keeps total app WebGL contexts strictly <= 2 even when `MemorialModal` renders dozens of portraits.
 * Safely degrades to `null` (triggering Canvas 2D fallback) in headless Node or when CC0 GLBs are still loading.
 */
export class PortraitStudio3D {
  private renderer: THREE.WebGLRenderer | null = null;
  private glCanvas: HTMLCanvasElement | null = null;
  private compositeCanvas: HTMLCanvasElement | null = null;
  private compositeCtx: CanvasRenderingContext2D | null = null;
  private scene: THREE.Scene | null = null;
  private camera: THREE.PerspectiveCamera | null = null;
  private hemiLight: THREE.HemisphereLight | null = null;
  private keyLight: THREE.DirectionalLight | null = null;
  private fillLight: THREE.DirectionalLight | null = null;
  private rimLight: THREE.DirectionalLight | null = null;
  private charAssets: CharacterAssetLibrary3D | null = null;
  private assetLoader: AssetLoader3D | null = null;
  private unsubAssetReady: (() => void) | null = null;
  private preloadRequested = false;

  private webglUnavailable = false;
  private contextLost = false;
  private disposed = false;
  private assetVersion = 0;

  private readonly upgradeListeners = new Set<() => void>();

  private readonly onContextLost = (e: Event) => {
    e.preventDefault();
    this.contextLost = true;
  };

  private readonly onContextRestored = () => {
    this.contextLost = false;
    this.bumpVersionAndNotify();
  };

  public getVersion(): number {
    return this.assetVersion;
  }

  public isWebGLAvailable(): boolean {
    if (this.disposed || this.webglUnavailable || this.contextLost) return false;
    if (typeof document === 'undefined') return false;
    return this.renderer !== null;
  }

  public subscribe(listener: () => void): () => void {
    this.upgradeListeners.add(listener);
    return () => {
      this.upgradeListeners.delete(listener);
    };
  }

  private bumpVersionAndNotify(): void {
    if (this.disposed) return;
    this.assetVersion += 1;
    for (const listener of this.upgradeListeners) {
      try {
        listener();
      } catch {
        // Ignore subscriber error during portrait upgrade broadcast
      }
    }
  }

  public ensurePreloadStarted(): void {
    if (this.disposed || this.preloadRequested) return;
    if (typeof window === 'undefined' || typeof fetch !== 'function') return;
    this.preloadRequested = true;
    const loader = this.assetLoader ?? getSharedAssetLoader3D();
    this.assetLoader = loader;
    if (!this.unsubAssetReady) {
      this.unsubAssetReady = loader.subscribeCharacterAssetsReady(() => {
        this.bumpVersionAndNotify();
      });
    }
    void loader.preloadCharacterAssets().catch(() => {
      // Safe no-op; Canvas 2D fallback stays active
    });
  }

  private ensureRenderer(): boolean {
    if (this.disposed || this.webglUnavailable || this.contextLost) return false;
    if (typeof document === 'undefined') return false;
    if (this.renderer && this.scene && this.camera && this.compositeCanvas && this.compositeCtx) {
      return true;
    }

    try {
      const glCanvas = document.createElement('canvas');
      glCanvas.width = PORTRAIT_WIDTH;
      glCanvas.height = PORTRAIT_HEIGHT;

      // Probe WebGL safely before instantiating Three.js WebGLRenderer to avoid noisy console throws
      const probeGl =
        glCanvas.getContext('webgl2', {
          antialias: true,
          alpha: true,
          depth: true,
          stencil: false,
          preserveDrawingBuffer: false,
        }) ??
        glCanvas.getContext('webgl', {
          antialias: true,
          alpha: true,
          depth: true,
          stencil: false,
          preserveDrawingBuffer: false,
        });
      if (!probeGl) {
        this.webglUnavailable = true;
        return false;
      }

      const renderer = new THREE.WebGLRenderer({
        canvas: glCanvas,
        context: probeGl as WebGLRenderingContext,
        antialias: true,
        alpha: true,
        preserveDrawingBuffer: false,
        depth: true,
        stencil: false,
        powerPreference: 'default',
      });
      renderer.setPixelRatio(1);
      renderer.setSize(PORTRAIT_WIDTH, PORTRAIT_HEIGHT, false);
      renderer.setClearColor(0x000000, 0);
      renderer.shadowMap.enabled = false;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.08;
      renderer.outputColorSpace = THREE.SRGBColorSpace;

      const compositeCanvas = document.createElement('canvas');
      compositeCanvas.width = PORTRAIT_WIDTH;
      compositeCanvas.height = PORTRAIT_HEIGHT;
      const compositeCtx = compositeCanvas.getContext('2d');
      if (!compositeCtx) {
        renderer.dispose();
        this.webglUnavailable = true;
        return false;
      }

      const scene = new THREE.Scene();
      const camera = new THREE.PerspectiveCamera(
        PORTRAIT_CAMERA_FOV_DEG,
        PORTRAIT_WIDTH / PORTRAIT_HEIGHT,
        0.08,
        10,
      );

      // Reused 3-point + hemisphere studio lighting rig
      const hemiLight = new THREE.HemisphereLight(0xeef4ff, 0x3a322c, 0.62);
      const keyLight = new THREE.DirectionalLight(0xfff4e6, 1.95);
      keyLight.position.set(-1.1, 1.5, 1.6);
      const fillLight = new THREE.DirectionalLight(0xcbdcf5, 0.72);
      fillLight.position.set(1.4, 0.55, 1.1);
      const rimLight = new THREE.DirectionalLight(0x7dd3fc, 1.65);
      rimLight.position.set(-0.95, 1.35, -1.55);

      scene.add(hemiLight, keyLight, fillLight, rimLight);

      glCanvas.addEventListener('webglcontextlost', this.onContextLost);
      glCanvas.addEventListener('webglcontextrestored', this.onContextRestored);

      this.glCanvas = glCanvas;
      this.renderer = renderer;
      this.compositeCanvas = compositeCanvas;
      this.compositeCtx = compositeCtx;
      this.scene = scene;
      this.camera = camera;
      this.hemiLight = hemiLight;
      this.keyLight = keyLight;
      this.fillLight = fillLight;
      this.rimLight = rimLight;
      this.charAssets = createCharacterAssetLibrary3D();
      return true;
    } catch {
      this.webglUnavailable = true;
      return false;
    }
  }

  /**
   * Renders a *The Sims*-style 3D bust portrait using the live CC0 SkinnedMesh character
   * and returns a PNG data URL, or `null` if headless, WebGL unavailable, or CC0 templates
   * have not finished loading yet (triggering zero-flash Canvas 2D fallback until ready).
   */
  public renderBustDataUrl(spec: PortraitSpec): string | null {
    if (this.disposed || typeof document === 'undefined') return null;

    this.ensurePreloadStarted();
    const loader = this.assetLoader ?? getSharedAssetLoader3D();
    this.assetLoader = loader;

    // Zero-flash guard: never render a bare fallback cylinder into the HUD/MainMenu portrait!
    if (!loader.hasLoadedCharacterTemplates()) {
      return null;
    }

    if (!this.ensureRenderer()) {
      return null;
    }

    const mood: PortraitMood = spec.mood ?? 'neutral';
    const moodCfg = PORTRAIT_MOOD_CONFIGS[mood];
    const aged = computePortraitAgedAppearance(spec.appearance, spec.ageYears, mood);
    const app = aged.appearance;
    const archetypeId = resolveCharacterArchetype(spec.appearance, { seedHint: spec.seedKey });

    const template = loader.getCachedCharacterBaseSync(archetypeId);
    if (!template || template.isFallback) {
      return null;
    }

    const family = template.skeletonFamily ?? (archetypeId.startsWith('female') ? 'female' : 'male');
    const retargetedClips = loader.getRetargetedClipsForFamilySync(family);
    const idleClip = retargetedClips?.idle;
    if (!idleClip) {
      disposeNonSharedObjectResources(template.scene);
      return null;
    }

    const scene = this.scene!;
    const camera = this.camera!;
    const renderer = this.renderer!;
    const ctx = this.compositeCtx!;
    const assets = this.charAssets!;

    // Build transient studio bust container (disposed immediately after synchronous composite)
    const bustRoot = new THREE.Group();
    // Consolidated template faces +X; rotate -π/2 so character faces studio +Z camera
    bustRoot.rotation.y = -Math.PI / 2 + moodCfg.torsoYaw;
    const widthScale = app.bodyBuild === 'slim' ? 0.92 : app.bodyBuild === 'broad' ? 1.09 : 1.0;
    const shoulderMul = 0.65 + (app.shoulderScale ?? 1.0) * 0.35;
    // Keep Y height normalized to 1.0 in studio so tall and short characters frame identically
    bustRoot.scale.set(widthScale * shoulderMul, 1.0, widthScale);
    bustRoot.add(template.scene);

    const paletteTex = createCharacterPaletteTexture(app, spec.ageYears);
    const paletteMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: paletteTex,
      roughness: aged.skinRoughness,
      metalness: 0.02,
    });

    for (const sm of template.skinnedMeshes) {
      sm.material = paletteMat;
      sm.castShadow = false;
      sm.receiveShadow = false;
      if (sm.name === 'CharacterHair') {
        sm.visible = app.hairStyle !== 'bald';
      }
      // Drive blendshapes if present on the GLB
      if (sm.morphTargetDictionary && sm.morphTargetInfluences) {
        const setMorph = (name: string, val: number) => {
          const idx = sm.morphTargetDictionary?.[name];
          if (idx !== undefined && sm.morphTargetInfluences) {
            sm.morphTargetInfluences[idx] = val;
          }
        };
        setMorph('Smile', moodCfg.smileWeight);
        setMorph('Frown', moodCfg.frownWeight);
        setMorph('BrowDown', moodCfg.browDownWeight);
        setMorph('Blink', moodCfg.lidDrop);
        setMorph('EyesClosed', moodCfg.eyesClosed ? 1 : 0);
      }
    }

    // Pose into natural relaxed Idle pose via retargeted CC0 clip so arms hang cleanly at sides
    const studioMixer = new THREE.AnimationMixer(template.scene);
    const idleAction = studioMixer.clipAction(idleClip);
    idleAction.reset().play();
    studioMixer.setTime(0.15);
    studioMixer.stopAllAction();
    studioMixer.uncacheRoot(template.scene);

    const bones = template.bonesByName;

    const chestBone = bones.Chest ?? bones.Torso ?? bones.Spine1;
    if (chestBone) {
      const qChest = new THREE.Quaternion().setFromEuler(
        new THREE.Euler(moodCfg.torsoPitch + aged.seniorSpinePitch, 0, 0),
      );
      chestBone.quaternion.multiply(qChest);
    }
    const neckBone = bones.Neck;
    if (neckBone) {
      const qNeck = new THREE.Quaternion().setFromEuler(
        new THREE.Euler(moodCfg.headPitch * 0.35, moodCfg.headYaw * 0.35, 0),
      );
      neckBone.quaternion.multiply(qNeck);
    }
    const headBone = bones.Head;
    if (headBone) {
      const qHead = new THREE.Quaternion().setFromEuler(
        new THREE.Euler(moodCfg.headPitch * 0.65, moodCfg.headYaw * 0.65, moodCfg.headRoll),
      );
      headBone.quaternion.multiply(qHead);

      // Attach modular glasses & facial hair onto Head bone socket for 100% 14-field parity
      const headSocket = new THREE.Group();
      headSocket.scale.setScalar(0.01);
      headSocket.rotation.y = -Math.PI / 2;
      headBone.add(headSocket);

      const glassesGeos = assets.getGlassesGeos(app.glasses, app.bodyBuild);
      if (glassesGeos) {
        const gh = new THREE.Group();
        gh.position.set(0.015, 0.088, 0);
        gh.scale.set(1.06, 1.06, 1.12);
        gh.add(
          new THREE.Mesh(glassesGeos.frame, assets.glassesFrameMat),
          new THREE.Mesh(glassesGeos.lenses, assets.glassesLensMat),
        );
        headSocket.add(gh);
      }
      const fHairGeo = assets.getFacialHairGeo(app.facialHair, app.bodyBuild, 1);
      if (fHairGeo) {
        const fMat =
          app.facialHair === 'stubble'
            ? assets.getStubbleMat(app.hairHex)
            : assets.getHairMat(app.hairHex, false);
        const fMesh = new THREE.Mesh(fHairGeo, fMat);
        fMesh.position.set(0.018, 0.078, 0);
        fMesh.scale.set(0.96, 0.94, 0.98);
        headSocket.add(fMesh);
      }
    }

    scene.add(bustRoot);
    bustRoot.updateMatrixWorld(true);

    // Anchor 32° telephoto camera dynamically to live Head bone world Y
    const headWorldPos = new THREE.Vector3(0, 1.56, 0);
    if (headBone) {
      headBone.getWorldPosition(headWorldPos);
    }
    const framing = computePortraitBustFraming(headWorldPos.y, app.hairStyle);
    camera.fov = framing.fovDeg;
    camera.position.set(0, framing.cameraY, framing.distance);
    camera.lookAt(0, framing.lookTargetY, 0);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld(true);

    // Configure mood lighting + skin-luminance-adaptive fill light
    const skinLum = srgbLuminance(app.skinHex);
    const fillBoost = skinLum < 0.28 ? 0.72 + ((0.28 - skinLum) / 0.28) * 0.2 : 0.72;
    this.keyLight!.color.setHex(moodCfg.keyColor);
    this.keyLight!.intensity = moodCfg.keyIntensity;
    this.fillLight!.intensity = fillBoost;
    this.rimLight!.color.setHex(moodCfg.rimColor);
    this.rimLight!.intensity = moodCfg.rimIntensity;

    let dataUrl: string | null = null;
    try {
      renderer.render(scene, camera);

      // Synchronous studio composite (safe with preserveDrawingBuffer: false in same JS turn)
      const grad = ctx.createLinearGradient(0, 0, 0, PORTRAIT_HEIGHT);
      grad.addColorStop(0, moodCfg.backdropTop);
      grad.addColorStop(1, moodCfg.backdropBottom);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, PORTRAIT_WIDTH, PORTRAIT_HEIGHT);

      // Subtle Sims-style soft key halo behind shoulders/head
      const halo = ctx.createRadialGradient(
        PORTRAIT_WIDTH * 0.48,
        PORTRAIT_HEIGHT * 0.38,
        12,
        PORTRAIT_WIDTH * 0.5,
        PORTRAIT_HEIGHT * 0.42,
        PORTRAIT_WIDTH * 0.65,
      );
      halo.addColorStop(0, `${moodCfg.rimHex}38`);
      halo.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = halo;
      ctx.fillRect(0, 0, PORTRAIT_WIDTH, PORTRAIT_HEIGHT);

      // Composite transparent antialiased 3D bust
      ctx.drawImage(this.glCanvas!, 0, 0, PORTRAIT_WIDTH, PORTRAIT_HEIGHT);

      // Soft studio edge vignette & mood polish
      const vig = ctx.createRadialGradient(
        PORTRAIT_WIDTH * 0.5,
        PORTRAIT_HEIGHT * 0.44,
        PORTRAIT_WIDTH * 0.34,
        PORTRAIT_WIDTH * 0.5,
        PORTRAIT_HEIGHT * 0.5,
        PORTRAIT_HEIGHT * 0.68,
      );
      vig.addColorStop(0, 'rgba(0,0,0,0)');
      vig.addColorStop(1, 'rgba(0,0,0,0.28)');
      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, PORTRAIT_WIDTH, PORTRAIT_HEIGHT);

      if (mood === 'hurt') {
        ctx.fillStyle = 'rgba(248, 113, 113, 0.12)';
        ctx.fillRect(0, 0, PORTRAIT_WIDTH, PORTRAIT_HEIGHT);
      } else if (mood === 'deceased') {
        ctx.fillStyle = 'rgba(24, 24, 27, 0.24)';
        ctx.fillRect(0, 0, PORTRAIT_WIDTH, PORTRAIT_HEIGHT);
      }

      dataUrl = this.compositeCanvas!.toDataURL('image/png');
    } catch {
      dataUrl = null;
    } finally {
      scene.remove(bustRoot);
      paletteMat.dispose();
      paletteTex.dispose();
      disposeNonSharedObjectResources(bustRoot);
    }

    return dataUrl;
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.unsubAssetReady?.();
    this.unsubAssetReady = null;
    this.upgradeListeners.clear();

    if (this.glCanvas) {
      this.glCanvas.removeEventListener('webglcontextlost', this.onContextLost);
      this.glCanvas.removeEventListener('webglcontextrestored', this.onContextRestored);
    }
    if (this.charAssets) {
      this.charAssets.dispose();
      this.charAssets = null;
    }
    if (this.renderer) {
      try {
        const gl = this.renderer.getContext();
        gl.getExtension('WEBGL_lose_context')?.loseContext();
      } catch {
        // Ignore loseContext failures in headless/stub environments
      }
      this.renderer.dispose();
      this.renderer = null;
    }
    this.glCanvas = null;
    this.compositeCanvas = null;
    this.compositeCtx = null;
    this.scene = null;
    this.camera = null;
    this.hemiLight = null;
    this.keyLight = null;
    this.fillLight = null;
    this.rimLight = null;
  }
}

let sharedPortraitStudio: PortraitStudio3D | null = null;

export function getSharedPortraitStudio3D(): PortraitStudio3D {
  if (!sharedPortraitStudio) {
    sharedPortraitStudio = new PortraitStudio3D();
  }
  return sharedPortraitStudio;
}

export function disposeSharedPortraitStudio3D(): void {
  if (sharedPortraitStudio) {
    sharedPortraitStudio.dispose();
    sharedPortraitStudio = null;
  }
}
