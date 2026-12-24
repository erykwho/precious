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
}

export class PostProcessing3D {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.Camera;
  private readonly viewmodelScene: THREE.Scene | null;
  private readonly viewmodelCamera: THREE.Camera | null;
  private readonly bloomScale: number;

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
    // Half-resolution bloom (0.35 on mobile) yields silkier halos at 4x lower fillrate cost
    this.bloomScale = opts.isMobile ? 0.35 : 0.5;

    this.tryInitComposer(opts.width, opts.height, opts.pixelRatio);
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
      composer.setPixelRatio(pr);
      composer.setSize(safeW, safeH);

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
        0.18,
        0.4,
        1.24,
      );
      const highPassUniforms = bloomPass.highPassUniforms as Record<string, THREE.IUniform> | undefined;
      if (highPassUniforms?.smoothWidth) {
        highPassUniforms.smoothWidth.value = 0.14;
      }
      // Wrap setSize so mobile keeps half-resolution bloom mip chain on addPass() & resize
      const rawBloomSetSize = bloomPass.setSize.bind(bloomPass);
      const scale = this.bloomScale;
      bloomPass.setSize = (w: number, h: number) => {
        rawBloomSetSize(
          Math.max(1, Math.round(w * scale)),
          Math.max(1, Math.round(h * scale)),
        );
      };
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

  public isUsingComposer(): boolean {
    return !this.fallbackActive && this.composer !== null;
  }

  public getBloomStrength(): number {
    return this.bloomPass?.strength ?? 0;
  }

  public getBloomThreshold(): number {
    return this.bloomPass?.threshold ?? 0;
  }

  public setBloomEnabled(enabled: boolean): void {
    if (this.bloomPass) {
      this.bloomPass.enabled = enabled;
    }
  }

  public setMood(bloomStrength: number, exposure?: number): void {
    if (this.bloomPass) {
      this.bloomPass.strength = Math.max(0, Math.min(0.65, bloomStrength));
    }
    if (exposure !== undefined) {
      this.renderer.toneMappingExposure = exposure;
    }
  }

  public setSize(width: number, height: number, pixelRatio: number): void {
    if (!this.composer) return;
    const safeW = Math.max(1, Math.round(width));
    const safeH = Math.max(1, Math.round(height));
    this.composer.setPixelRatio(Math.max(1, pixelRatio));
    this.composer.setSize(safeW, safeH);
  }

  public render(hasFpHands: boolean): void {
    if (this.disposed) return;

    if (this.composer && !this.fallbackActive) {
      try {
        if (this.vmPass) {
          this.vmPass.enabled = Boolean(hasFpHands && this.viewmodelScene && this.viewmodelCamera);
        }
        this.composer.render();
        return;
      } catch {
        this.fallbackActive = true;
      }
    }

    // Graceful direct fallback preserving 1P clearDepth() behavior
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
