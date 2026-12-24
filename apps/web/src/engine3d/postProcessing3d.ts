import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { Pass } from 'three/examples/jsm/postprocessing/Pass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';

/**
 * Custom Three.js r188 viewmodel pass.
 * Stock RenderPass calls clearDepth() BEFORE setRenderTarget(readBuffer), clearing the wrong target.
 * Binding readBuffer FIRST guarantees 1P hands render cleanly on top without losing world bloom/depth.
 */
export class ViewmodelRenderPass extends Pass {
  constructor(
    private readonly vmScene: THREE.Scene,
    private readonly vmCamera: THREE.Camera,
  ) {
    super();
    this.needsSwap = false;
    this.clear = false;
  }

  public override render(
    renderer: THREE.WebGLRenderer,
    _writeBuffer: THREE.WebGLRenderTarget,
    readBuffer: THREE.WebGLRenderTarget,
  ): void {
    const oldAutoClear = renderer.autoClear;
    renderer.autoClear = false;
    renderer.setRenderTarget(this.renderToScreen ? null : readBuffer);
    renderer.clearDepth();
    renderer.render(this.vmScene, this.vmCamera);
    renderer.autoClear = oldAutoClear;
  }

  public override dispose(): void {
    // Pass owns no GPU resources of its own.
  }
}

export type GraphicsQualityMode = 'low' | 'medium' | 'high';

export interface GraphicsQualityBloomConfig {
  useComposer: boolean;
  bloomEnabled: boolean;
  bloomScale: number;
  bloomStrengthScale: number;
  pixelRatioCap: number;
}

/**
 * Pure configuration resolver for graphics quality tiers.
 * - `low`: bypasses EffectComposer/HalfFloatType FBO & UnrealBloomPass completely (direct ACES render).
 * - `medium`: keeps selective bloom at leaner quarter-res scale and gentler strength.
 * - `high`: balanced selective bloom at half-res (0.35 on mobile).
 */
export function resolveGraphicsQualityBloomConfig(
  quality: GraphicsQualityMode,
  isMobile: boolean,
): GraphicsQualityBloomConfig {
  if (quality === 'low') {
    return {
      useComposer: false,
      bloomEnabled: false,
      bloomScale: 0,
      bloomStrengthScale: 0,
      pixelRatioCap: 1.0,
    };
  }
  if (quality === 'medium') {
    return {
      useComposer: true,
      bloomEnabled: true,
      bloomScale: isMobile ? 0.2 : 0.25,
      bloomStrengthScale: 0.72,
      pixelRatioCap: isMobile ? 1.25 : 1.5,
    };
  }
  return {
    useComposer: true,
    bloomEnabled: true,
    bloomScale: isMobile ? 0.3 : 0.5,
    bloomStrengthScale: 1.0,
    pixelRatioCap: isMobile ? 1.5 : 2.0,
  };
}

export const CALIBRATED_BLOOM_THRESHOLD = 1.65;
export const CALIBRATED_BLOOM_RADIUS = 0.28;
export const CALIBRATED_BLOOM_SMOOTH_WIDTH = 0.12;
export const CALIBRATED_BLOOM_MAX_STRENGTH = 0.42;

export interface PostProcessingOptions {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.Camera;
  viewmodelScene: THREE.Scene | null;
  viewmodelCamera: THREE.Camera | null;
  isMobile: boolean;
  width: number;
  height: number;
  pixelRatio: number;
  graphicsQuality?: GraphicsQualityMode;
}

export class PostProcessing3D {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.Camera;
  private readonly viewmodelScene: THREE.Scene | null;
  private readonly viewmodelCamera: THREE.Camera | null;
  private readonly isMobile: boolean;

  private quality: GraphicsQualityMode;
  private useComposer = true;
  private bloomEnabled = true;
  private bloomScale: number;
  private bloomStrengthScale: number;
  private baseBloomStrength = 0.12;
  private lastWidth: number;
  private lastHeight: number;
  private lastPixelRatio: number;

  private composer: EffectComposer | null = null;
  private composerTarget: THREE.WebGLRenderTarget | null = null;
  private renderPass: RenderPass | null = null;
  private vmPass: ViewmodelRenderPass | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private outputPass: OutputPass | null = null;
  private fallbackActive = false;
  private disposed = false;

  constructor(opts: PostProcessingOptions) {
    this.renderer = opts.renderer;
    this.scene = opts.scene;
    this.camera = opts.camera;
    this.viewmodelScene = opts.viewmodelScene;
    this.viewmodelCamera = opts.viewmodelCamera;
    this.isMobile = opts.isMobile;
    this.lastWidth = Math.max(1, Math.round(opts.width));
    this.lastHeight = Math.max(1, Math.round(opts.height));
    this.lastPixelRatio = Math.max(1, opts.pixelRatio);

    this.quality = opts.graphicsQuality ?? 'high';
    const cfg = resolveGraphicsQualityBloomConfig(this.quality, this.isMobile);
    this.useComposer = cfg.useComposer;
    this.bloomEnabled = cfg.bloomEnabled;
    this.bloomScale = cfg.bloomScale || (this.isMobile ? 0.35 : 0.5);
    this.bloomStrengthScale = cfg.bloomStrengthScale;

    if (this.useComposer) {
      this.tryInitComposer(this.lastWidth, this.lastHeight, this.lastPixelRatio);
    }
  }

  private tryInitComposer(width: number, height: number, pixelRatio: number): void {
    const safeW = Math.max(1, Math.round(width));
    const safeH = Math.max(1, Math.round(height));
    const pr = Math.max(1, pixelRatio);

    if (!this.renderer.capabilities?.isWebGL2) {
      this.fallbackActive = true;
      return;
    }

    try {
      const rtW = Math.max(1, Math.round(safeW * pr));
      const rtH = Math.max(1, Math.round(safeH * pr));
      const target = new THREE.WebGLRenderTarget(rtW, rtH, {
        type: THREE.HalfFloatType,
        depthBuffer: true,
        stencilBuffer: false,
        samples: 0,
      });

      const composer = new EffectComposer(this.renderer, target);
      if (composer.readBuffer.width !== rtW || composer.readBuffer.height !== rtH) {
        composer.setPixelRatio(pr);
        composer.setSize(safeW, safeH);
      } else {
        (composer as unknown as { _pixelRatio: number; _width: number; _height: number })._pixelRatio = pr;
        (composer as unknown as { _pixelRatio: number; _width: number; _height: number })._width = safeW;
        (composer as unknown as { _pixelRatio: number; _width: number; _height: number })._height = safeH;
      }

      // Verify FBO completeness before committing to post-processing pipeline
      const gl = this.renderer.getContext();
      if (gl && typeof gl.checkFramebufferStatus === 'function') {
        const oldRT = this.renderer.getRenderTarget();
        this.renderer.setRenderTarget(target);
        const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
        this.renderer.setRenderTarget(oldRT);
        if (status !== gl.FRAMEBUFFER_COMPLETE) {
          composer.dispose();
          target.dispose();
          this.fallbackActive = true;
          return;
        }
      }

      const renderPass = new RenderPass(this.scene, this.camera);
      renderPass.clear = true;
      composer.addPass(renderPass);

      let vmPass: ViewmodelRenderPass | null = null;
      if (this.viewmodelScene && this.viewmodelCamera) {
        vmPass = new ViewmodelRenderPass(this.viewmodelScene, this.viewmodelCamera);
        vmPass.enabled = false;
        composer.addPass(vmPass);
      }

      const bloomW = Math.max(1, Math.round(rtW * this.bloomScale));
      const bloomH = Math.max(1, Math.round(rtH * this.bloomScale));
      const bloomPass = new UnrealBloomPass(
        new THREE.Vector2(bloomW, bloomH),
        this.baseBloomStrength * this.bloomStrengthScale,
        CALIBRATED_BLOOM_RADIUS,
        CALIBRATED_BLOOM_THRESHOLD,
      );
      const highPassUniforms = bloomPass.highPassUniforms as Record<string, THREE.IUniform> | undefined;
      if (highPassUniforms?.smoothWidth) {
        highPassUniforms.smoothWidth.value = CALIBRATED_BLOOM_SMOOTH_WIDTH;
      }
      // Wrap setSize dynamically so switching quality tiers immediately updates mip targets
      const rawBloomSetSize = bloomPass.setSize.bind(bloomPass);
      bloomPass.setSize = (w: number, h: number) => {
        const s = Math.max(0.15, Math.min(1, this.bloomScale));
        rawBloomSetSize(
          Math.max(1, Math.round(w * s)),
          Math.max(1, Math.round(h * s)),
        );
      };
      bloomPass.enabled = this.bloomEnabled && bloomPass.strength > 0.001;
      composer.addPass(bloomPass);

      const outputPass = new OutputPass();
      outputPass.renderToScreen = true;
      composer.addPass(outputPass);

      this.composerTarget = target;
      this.composer = composer;
      this.renderPass = renderPass;
      this.vmPass = vmPass;
      this.bloomPass = bloomPass;
      this.outputPass = outputPass;
      this.fallbackActive = false;
    } catch {
      this.dispose();
      this.disposed = false;
      this.fallbackActive = true;
    }
  }

  private syncBloomPassState(): void {
    if (!this.bloomPass) return;
    const effectiveStrength = Math.max(
      0,
      Math.min(CALIBRATED_BLOOM_MAX_STRENGTH, this.baseBloomStrength * this.bloomStrengthScale),
    );
    this.bloomPass.strength = effectiveStrength;
    this.bloomPass.enabled = this.bloomEnabled && effectiveStrength > 0.001;
  }

  public getGraphicsQuality(): GraphicsQualityMode {
    return this.quality;
  }

  public isBloomEnabled(): boolean {
    return this.bloomEnabled;
  }

  public getBloomScale(): number {
    return this.useComposer ? this.bloomScale : 0;
  }

  public isUsingComposer(): boolean {
    return !this.fallbackActive && this.useComposer && this.bloomEnabled && this.composer !== null;
  }

  public getComposerTarget(): THREE.WebGLRenderTarget | null {
    return this.isUsingComposer() ? this.composerTarget : null;
  }

  public getBloomStrength(): number {
    if (!this.bloomEnabled || !this.useComposer) return 0;
    return this.bloomPass?.strength ?? this.baseBloomStrength * this.bloomStrengthScale;
  }

  public getBloomThreshold(): number {
    return this.bloomPass?.threshold ?? CALIBRATED_BLOOM_THRESHOLD;
  }

  public getBloomRadius(): number {
    return this.bloomPass?.radius ?? CALIBRATED_BLOOM_RADIUS;
  }

  public setQuality(quality: GraphicsQualityMode): void {
    if (this.disposed) return;
    this.quality = quality;
    const cfg = resolveGraphicsQualityBloomConfig(quality, this.isMobile);
    this.useComposer = cfg.useComposer;
    this.bloomEnabled = cfg.bloomEnabled;
    this.bloomStrengthScale = cfg.bloomStrengthScale;

    if (cfg.useComposer) {
      const nextScale = cfg.bloomScale;
      const scaleChanged = Math.abs(this.bloomScale - nextScale) > 0.001;
      this.bloomScale = nextScale;
      if (!this.composer && !this.fallbackActive) {
        this.tryInitComposer(this.lastWidth, this.lastHeight, this.lastPixelRatio);
      } else if (this.composer && scaleChanged) {
        this.composer.setSize(this.lastWidth, this.lastHeight);
      }
      this.syncBloomPassState();
    } else {
      this.syncBloomPassState();
    }
  }

  public setBloomEnabled(enabled: boolean): void {
    this.bloomEnabled = enabled;
    this.syncBloomPassState();
  }

  public setMood(bloomStrength: number, exposure?: number): void {
    this.baseBloomStrength = Math.max(0, Math.min(CALIBRATED_BLOOM_MAX_STRENGTH, bloomStrength));
    this.syncBloomPassState();
    if (exposure !== undefined) {
      this.renderer.toneMappingExposure = exposure;
    }
  }

  public setSize(width: number, height: number, pixelRatio: number): void {
    this.lastWidth = Math.max(1, Math.round(width));
    this.lastHeight = Math.max(1, Math.round(height));
    this.lastPixelRatio = Math.max(1, pixelRatio);
    if (!this.composer) return;
    this.composer.setPixelRatio(this.lastPixelRatio);
    this.composer.setSize(this.lastWidth, this.lastHeight);
  }

  public render(hasFpHands: boolean): void {
    if (this.disposed) return;

    if (this.useComposer && this.bloomEnabled && this.composer && !this.fallbackActive) {
      try {
        if (this.vmPass) {
          this.vmPass.enabled = Boolean(hasFpHands && this.viewmodelScene && this.viewmodelCamera);
        }
        if (this.bloomPass) {
          this.bloomPass.enabled = this.bloomEnabled && this.bloomPass.strength > 0.001;
        }
        this.composer.render();
        return;
      } catch {
        this.fallbackActive = true;
      }
    }

    // Fast direct ACES path (used in 'low' graphics quality & WebGL fallback), preserving 1P clearDepth()
    if (hasFpHands && this.viewmodelScene && this.viewmodelCamera) {
      this.renderer.autoClear = false;
      this.renderer.clear();
      this.renderer.render(this.scene, this.camera);
      this.renderer.clearDepth();
      this.renderer.render(this.viewmodelScene, this.viewmodelCamera);
      this.renderer.autoClear = true;
    } else {
      this.renderer.render(this.scene, this.camera);
    }
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    // EffectComposer.dispose() in Three r188 does NOT dispose individual passes!
    this.renderPass?.dispose?.();
    this.vmPass?.dispose?.();
    this.bloomPass?.dispose();
    this.outputPass?.dispose();
    this.composer?.dispose();
    this.composerTarget?.dispose();

    this.renderPass = null;
    this.vmPass = null;
    this.bloomPass = null;
    this.outputPass = null;
    this.composer = null;
    this.composerTarget = null;
  }
}

/**
 * Helper to explicitly dispose an array of passes (exported for unit verification).
 */
export function disposeComposerPasses(
  composer: { dispose: () => void; passes?: ReadonlyArray<{ dispose?: () => void }> },
): void {
  if (composer.passes) {
    for (const p of composer.passes) {
      p.dispose?.();
    }
  }
  composer.dispose();
}
