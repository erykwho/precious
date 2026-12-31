import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  getFallbackAnimationClips,
  getFallbackCharacterRig,
} from '../src/engine3d/assetLoader3d';
import {
  CharacterAnimator3D,
  resolveCharacterAnimState,
  resolveClipKeyForState,
} from '../src/engine3d/characterAnimator3d';
import { createCharacterAssetLibrary3D } from '../src/engine3d/characterAssets';
import {
  PALETTE_SLOT,
  classifyCharacterPrimitive,
  retargetUalClipToQuaterniusRig,
  resolveAgedHairHex,
} from '../src/engine3d/characterRetarget3d';
import { createRearMirrorPassState } from '../src/engine3d/rearMirrorPass3d';
import { prewarmSceneShaders } from '../src/engine3d/sceneBreakdown3d';

function makeBaseAnimatorInput(overrides: Partial<Parameters<CharacterAnimator3D['update']>[0]> = {}) {
  return {
    dt: 0.05,
    paused: false,
    simTime: 0.5,
    speedMps: 0,
    posture: 'standing' as const,
    facingAngle: 0,
    lookAngle: 0,
    bodyLean: 0,
    lateralLean: 0,
    strideAmplitude: 0,
    phaseSeed: 0.25,
    ...overrides,
  };
}

describe('characterAnimator3d & characterRetarget3d — Blend Tree, Ground-Speed Coupling, Pause Freeze & Retargeting', () => {
  it('classifies shared Quaternius material names cleanly by (meshPart, materialName) pair', () => {
    // Formal.glb shares 'Red' between hair and shoes
    expect(classifyCharacterPrimitive('Formal_Head_2', 'Red', 2088)).toEqual({
      bucket: 'hair',
      slot: PALETTE_SLOT.Hair,
    });
    expect(classifyCharacterPrimitive('Formal_Feet_2', 'Red', 240)).toEqual({
      bucket: 'body',
      slot: PALETTE_SLOT.Shoes,
    });

    // Casual.glb shares 'Purple' between hoodie and shoes
    expect(classifyCharacterPrimitive('Casual_Body_1', 'Purple', 1258)).toEqual({
      bucket: 'body',
      slot: PALETTE_SLOT.TopOuter,
    });
    expect(classifyCharacterPrimitive('Casual_Feet_1', 'Purple', 256)).toEqual({
      bucket: 'body',
      slot: PALETTE_SLOT.Shoes,
    });

    // Female Casual uses Hair_Blond / Hair_Brown / Brown for hair / eyebrows / eyes
    expect(classifyCharacterPrimitive('Casual_Head_2', 'Hair_Blond', 2128)).toEqual({
      bucket: 'hair',
      slot: PALETTE_SLOT.Hair,
    });
    expect(classifyCharacterPrimitive('Casual_Head_3', 'Hair_Brown', 40)).toEqual({
      bucket: 'head',
      slot: PALETTE_SLOT.Eyebrows,
    });
    expect(classifyCharacterPrimitive('Casual_Head_4', 'Brown', 24)).toEqual({
      bucket: 'head',
      slot: PALETTE_SLOT.Eye,
    });

    // Worker helmet and moustache slots
    expect(classifyCharacterPrimitive('Worker_Head_1', 'Worker_Yellow', 320)).toEqual({
      bucket: 'hair',
      slot: PALETTE_SLOT.Helmet,
    });
    expect(classifyCharacterPrimitive('Worker_Head_5', 'Moustache', 120)).toEqual({
      bucket: 'head',
      slot: PALETTE_SLOT.FacialHair,
    });
  });

  it('retargets UAL clips in world space across bone-roll differences and female UpperLeg<-Root parentage with 0 pelvis tear', () => {
    // Build synthetic UAL source hierarchy (+Z forward, DEF-hips -> DEF-thighL)
    const srcRoot = new THREE.Group();
    const ualArm = new THREE.Object3D();
    ualArm.name = 'root';
    ualArm.rotation.x = -Math.PI / 2;
    srcRoot.add(ualArm);

    const srcHips = new THREE.Object3D();
    srcHips.name = 'DEF-hips';
    srcHips.position.set(0, 0, 1.0); // world Y = +1.0m after -90° X
    ualArm.add(srcHips);

    const srcThighL = new THREE.Object3D();
    srcThighL.name = 'DEF-thighL';
    srcThighL.position.set(0.1, 0, -0.05);
    srcHips.add(srcThighL);

    // Build synthetic Quaternius Female target hierarchy (CharacterArmature scale 100, UpperLegL parented directly to Root!)
    const tgtRoot = new THREE.Group();
    const modelPivot = new THREE.Group();
    modelPivot.rotation.y = Math.PI / 2; // Ensure retargeter is invariant to +X pivot wrapper!
    tgtRoot.add(modelPivot);

    const charArm = new THREE.Group();
    charArm.name = 'CharacterArmature';
    charArm.rotation.x = -Math.PI / 2;
    charArm.scale.setScalar(100);
    modelPivot.add(charArm);

    const qRoot = new THREE.Bone();
    qRoot.name = 'Root';
    charArm.add(qRoot);

    const qHips = new THREE.Bone();
    qHips.name = 'Hips';
    qHips.position.set(0, 0, 0.009); // world Y = 0.90m (scale 100)
    qRoot.add(qHips);

    const qUpperLegL = new THREE.Bone();
    qUpperLegL.name = 'UpperLegL';
    qUpperLegL.position.set(0.001, 0, 0.0088);
    qUpperLegL.rotation.y = Math.PI / 2; // Different bone roll!
    qRoot.add(qUpperLegL); // Parented to Root (female hierarchy!)

    // Source sit clip: lowers hips by -0.40m in world Y and flexes thigh forward
    const qFlex = new THREE.Quaternion().setFromEuler(new THREE.Euler(1.2, 0, 0));
    const srcClip = new THREE.AnimationClip('Sitting_Idle_Loop', 1.0, [
      new THREE.VectorKeyframeTrack('DEF-hips.position', [0, 1.0], [0, 0, 0.6, 0, 0, 0.6]),
      new THREE.QuaternionKeyframeTrack('DEF-hips.quaternion', [0, 1.0], [0, 0, 0, 1, 0, 0, 0, 1]),
      new THREE.QuaternionKeyframeTrack(
        'DEF-thighL.quaternion',
        [0, 1.0],
        [qFlex.x, qFlex.y, qFlex.z, qFlex.w, qFlex.x, qFlex.y, qFlex.z, qFlex.w],
      ),
    ]);

    const retargeted = retargetUalClipToQuaterniusRig(srcClip, srcRoot, tgtRoot, 'sit');
    const rootPosTrack = retargeted.tracks.find((t) => t.name === 'Root.position');
    const thighQuatTrack = retargeted.tracks.find((t) => t.name === 'UpperLegL.quaternion');
    expect(rootPosTrack).toBeDefined();
    expect(thighQuatTrack).toBeDefined();

    // Hips height ratio = 0.90 / 1.0 = 0.90 -> -0.40m * 0.90 = -0.36m in world Y -> -0.0036 in CharacterArmature local Z
    expect(rootPosTrack!.values[2]).toBeCloseTo(-0.0036, 3);
    // Playing retargeted clip keeps Hips and UpperLegL relative vertical offset invariant (0 pelvis tear!)
    const mixer = new THREE.AnimationMixer(tgtRoot);
    const action = mixer.clipAction(retargeted);
    action.play();
    mixer.setTime(0.5);
    tgtRoot.updateMatrixWorld(true);
    const hipsPos = new THREE.Vector3().setFromMatrixPosition(qHips.matrixWorld);
    const legPos = new THREE.Vector3().setFromMatrixPosition(qUpperLegL.matrixWorld);
    expect(hipsPos.y - legPos.y).toBeCloseTo(0.02, 3);
    mixer.stopAllAction();
    mixer.uncacheRoot(tgtRoot);
  });

  it('resolves all life-sim and locomotion blend tree states cleanly', () => {
    const clips = getFallbackAnimationClips();
    expect(resolveCharacterAnimState(makeBaseAnimatorInput())).toBe('idle');
    expect(resolveCharacterAnimState(makeBaseAnimatorInput({ speedMps: 1.5, gait: 'walk' }))).toBe('walk');
    expect(
      resolveCharacterAnimState(makeBaseAnimatorInput({ speedMps: 1.5, gait: 'walk', isFormalArchetype: true })),
    ).toBe('walk_formal');
    expect(resolveCharacterAnimState(makeBaseAnimatorInput({ speedMps: 3.1, gait: 'jog' }))).toBe('jog');
    expect(resolveCharacterAnimState(makeBaseAnimatorInput({ speedMps: 5.2, gait: 'sprint' }))).toBe('sprint');
    expect(resolveCharacterAnimState(makeBaseAnimatorInput({ angularVelocity: 1.2 }))).toBe('turn_right');
    expect(resolveCharacterAnimState(makeBaseAnimatorInput({ angularVelocity: -1.2 }))).toBe('turn_left');
    expect(resolveCharacterAnimState(makeBaseAnimatorInput({ posture: 'seated' }))).toBe('sit');
    expect(resolveCharacterAnimState(makeBaseAnimatorInput({ posture: 'seated', activity: 'talking' }))).toBe('sit_talk');
    expect(resolveCharacterAnimState(makeBaseAnimatorInput({ posture: 'lying' }))).toBe('lie_sleep');
    expect(resolveCharacterAnimState(makeBaseAnimatorInput({ activity: 'talking' }))).toBe('talk');
    expect(resolveCharacterAnimState(makeBaseAnimatorInput({ activity: 'working_counter' }))).toBe('work_counter');
    expect(resolveCharacterAnimState(makeBaseAnimatorInput({ activity: 'working_desk' }))).toBe('work_desk');
    expect(resolveCharacterAnimState(makeBaseAnimatorInput({ activity: 'cooking' }))).toBe('cook');
    expect(resolveCharacterAnimState(makeBaseAnimatorInput({ activity: 'driving' }))).toBe('drive');
    expect(resolveCharacterAnimState(makeBaseAnimatorInput({ attackSwingTimer: 0.2 }))).toBe('combat_swing');
    expect(resolveCharacterAnimState(makeBaseAnimatorInput({ socialCue: 'wave' }))).toBe('wave');
    expect(resolveCharacterAnimState(makeBaseAnimatorInput({ socialCue: 'flinch' }))).toBe('flinch');
    expect(resolveCharacterAnimState(makeBaseAnimatorInput({ socialCue: 'shiver' }))).toBe('shiver');

    expect(resolveClipKeyForState('walk', clips)).toBe('walk');
    expect(resolveClipKeyForState('sit', clips)).toBe('sit');
    expect(resolveClipKeyForState('drive', clips)).toBe('drive');
    expect(resolveClipKeyForState('lie_sleep', clips)).toBe('lie_sleep');
  });

  it('couples locomotion playback rate to ground speed (zero foot-sliding) and strictly freezes on pause (INV-SIM-01)', () => {
    const rigSlow = getFallbackCharacterRig('slow_walker');
    const rigFast = getFallbackCharacterRig('fast_walker');
    const clips = getFallbackAnimationClips();

    const animSlow = new CharacterAnimator3D({
      mixerRoot: rigSlow.scene,
      userDataHost: rigSlow.scene,
      bonesByName: rigSlow.bonesByName,
      clips,
      initialClipKey: 'walk',
    });
    const animFast = new CharacterAnimator3D({
      mixerRoot: rigFast.scene,
      userDataHost: rigFast.scene,
      bonesByName: rigFast.bonesByName,
      clips,
      initialClipKey: 'walk',
    });

    for (let i = 0; i < 4; i += 1) {
      animSlow.update(makeBaseAnimatorInput({ dt: 0.05, speedMps: 0.9, gait: 'walk', strideAmplitude: 0.6 }));
      animFast.update(makeBaseAnimatorInput({ dt: 0.05, speedMps: 2.2, gait: 'walk', strideAmplitude: 0.9 }));
    }
    expect(animFast.getCurrentTime()).toBeGreaterThan(animSlow.getCurrentTime() * 1.4);

    // Pause freeze (INV-SIM-01): repeated updates with paused=true and non-zero dt MUST NOT move bones or clip time
    const frozenTime = animFast.getCurrentTime();
    const frozenHipQ = rigFast.bonesByName.LeftUpLeg!.quaternion.clone();
    const frozenHeadQ = rigFast.bonesByName.Head!.quaternion.clone();

    for (let i = 0; i < 10; i += 1) {
      animFast.update(
        makeBaseAnimatorInput({
          dt: 0.05,
          paused: true,
          simTime: 2.0 + i * 0.2,
          speedMps: 2.2,
          gait: 'walk',
          lookAngle: 0.4,
        }),
      );
    }

    expect(animFast.getCurrentTime()).toBe(frozenTime);
    expect(rigFast.bonesByName.LeftUpLeg!.quaternion.equals(frozenHipQ)).toBe(true);
    expect(rigFast.bonesByName.Head!.quaternion.equals(frozenHeadQ)).toBe(true);

    animSlow.dispose();
    animFast.dispose();
  });

  it('prewarms USE_SKINNING SkinnedMesh variants in prewarmSceneShaders and cleans up cleanly', () => {
    const charAssets = createCharacterAssetLibrary3D();
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.1, 100);
    let sawSkinnedMeshDuringCompile = false;
    const fakeRenderer = {
      getRenderTarget: () => null,
      setRenderTarget: () => {},
      compile: (s: THREE.Scene) => {
        s.traverse((obj) => {
          if (obj instanceof THREE.SkinnedMesh && obj.skeleton instanceof THREE.Skeleton) {
            sawSkinnedMeshDuringCompile = true;
          }
        });
      },
    } as unknown as THREE.WebGLRenderer;

    try {
      prewarmSceneShaders({
        renderer: fakeRenderer,
        scene,
        camera,
        postProcessing: null,
        lighting: null,
        matLib: null,
        vehicleAssets: null,
        charAssets,
        playerCarRig: null,
        carCockpitRig: null,
        allStreetscapes: [],
        allBuildings: [],
        graphicsQuality: 'low',
        ensureMirrorTarget: () => false,
        mirrorState: createRearMirrorPassState(),
      });
      expect(sawSkinnedMeshDuringCompile).toBe(true);
      expect(scene.children.length).toBe(0);
      expect(resolveAgedHairHex(0x2c221b, 28)).toBe(0x2c221b);
      expect(resolveAgedHairHex(0x2c221b, 70)).not.toBe(0x2c221b);
    } finally {
      charAssets.dispose();
    }
  });

  it('consolidates and retargets REAL bundled CC0 male_casual, female_casual & ual_life_sim_clips GLBs with natural downward arms and +X forward stride', async () => {
    const fsModuleName = 'node:fs';
    const fs = (await import(/* @vite-ignore */ fsModuleName)) as {
      readFileSync: (p: URL) => Uint8Array;
    };
    const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js');
    const { MeshoptDecoder } = await import('three/examples/jsm/libs/meshopt_decoder.module.js');
    const { consolidateQuaterniusTemplate } = await import('../src/engine3d/characterRetarget3d');

    const decoderReady = (MeshoptDecoder as unknown as { ready?: Promise<void> }).ready;
    if (decoderReady) await decoderReady;

    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    const parseGlb = async (rel: string) => {
      const buf = fs.readFileSync(new URL(rel, import.meta.url));
      const ab: ArrayBuffer = new Uint8Array(buf).buffer;
      return new Promise<{ scene: THREE.Group; animations: THREE.AnimationClip[] }>((res, rej) =>
        loader.parse(ab, '', res as (g: unknown) => void, rej),
      );
    };

    const ual = await parseGlb('../public/assets/characters/anims/ual_life_sim_clips.glb');
    const idleSrc = ual.animations.find((c) => c.name === 'Idle_Loop')!;
    const walkSrc = ual.animations.find((c) => c.name === 'Walk_Loop')!;
    const sitSrc = ual.animations.find((c) => c.name === 'Sitting_Idle_Loop')!;
    expect(idleSrc).toBeDefined();
    expect(walkSrc).toBeDefined();
    expect(sitSrc).toBeDefined();

    for (const arch of ['male_casual', 'female_casual'] as const) {
      const raw = await parseGlb(`../public/assets/characters/${arch}.glb`);
      const { scene: consolidated } = consolidateQuaterniusTemplate(raw.scene, arch);

      const idleClip = retargetUalClipToQuaterniusRig(idleSrc, ual.scene, consolidated, 'idle');
      const walkClip = retargetUalClipToQuaterniusRig(walkSrc, ual.scene, consolidated, 'walk');
      const sitClip = retargetUalClipToQuaterniusRig(sitSrc, ual.scene, consolidated, 'sit');

      const findNode = (name: string) => {
        let out: THREE.Object3D | null = null;
        consolidated.traverse((o) => {
          if (!out && o.name === name) out = o;
        });
        return out!;
      };

      const mixer = new THREE.AnimationMixer(consolidated);
      const idleAct = mixer.clipAction(idleClip);
      idleAct.play();
      mixer.setTime(0.1);
      consolidated.updateMatrixWorld(true);

      const pArmL = new THREE.Vector3().setFromMatrixPosition(findNode('UpperArmL').matrixWorld);
      const pForeL = new THREE.Vector3().setFromMatrixPosition(findNode('LowerArmL').matrixWorld);
      const pArmR = new THREE.Vector3().setFromMatrixPosition(findNode('UpperArmR').matrixWorld);
      const pForeR = new THREE.Vector3().setFromMatrixPosition(findNode('LowerArmR').matrixWorld);

      const dirL = pForeL.clone().sub(pArmL).normalize();
      const dirR = pForeR.clone().sub(pArmR).normalize();

      // Both upper arms MUST hang naturally downward in Idle (y < -0.70, NOT horizontal T-pose/scarecrow!)
      expect(dirL.y, `${arch} idle armL downward Y`).toBeLessThan(-0.7);
      expect(dirR.y, `${arch} idle armR downward Y`).toBeLessThan(-0.7);

      // Walk stride MUST swing legs forward/backward along Precious +X (NOT sideways along Z!)
      idleAct.stop();
      const walkAct = mixer.clipAction(walkClip);
      walkAct.play();
      mixer.setTime(0.0);
      consolidated.updateMatrixWorld(true);
      const pHipL = new THREE.Vector3().setFromMatrixPosition(findNode('UpperLegL').matrixWorld);
      const pKneeL = new THREE.Vector3().setFromMatrixPosition(findNode('LowerLegL').matrixWorld);
      const legDir0 = pKneeL.clone().sub(pHipL).normalize();
      expect(Math.abs(legDir0.x), `${arch} walk leg swings along +X forward`).toBeGreaterThan(Math.abs(legDir0.z) * 1.5);

      // Sit pose MUST lower Hips cleanly and keep UpperLegL attached to Hips with zero pelvis tear
      walkAct.stop();
      const sitAct = mixer.clipAction(sitClip);
      sitAct.play();
      mixer.setTime(0.3);
      consolidated.updateMatrixWorld(true);
      const sitHipsY = new THREE.Vector3().setFromMatrixPosition(findNode('Hips').matrixWorld).y;
      expect(sitHipsY, `${arch} seated hips height`).toBeLessThan(0.75);
      expect(sitHipsY, `${arch} seated hips above ground`).toBeGreaterThan(0.35);

      mixer.stopAllAction();
      mixer.uncacheRoot(consolidated);

      // P1-3 regression: rain umbrella pose MUST keep upper arm down/slightly forward and bend forearm
      // cleanly FORWARD & UPWARD (zero 90° lateral outward flare!), with palm inward & fingers curled.
      const bonesByName: Record<string, THREE.Bone> = {};
      consolidated.traverse((o) => {
        if ((o as THREE.Bone).isBone) {
          bonesByName[o.name] = o as THREE.Bone;
        }
      });
      const animator = new CharacterAnimator3D({
        mixerRoot: consolidated,
        userDataHost: consolidated,
        bonesByName,
        clips: { idle: idleClip, walk: walkClip },
        initialClipKey: 'walk',
      });
      try {
        const fingerBone = bonesByName.Index2R ?? bonesByName.Index1R;
        const fingerRestQ = fingerBone!.quaternion.clone();

        animator.update(
          makeBaseAnimatorInput({
            dt: 0.05,
            simTime: 1.2,
            speedMps: 1.4,
            gait: 'walk',
            strideAmplitude: 0.7,
            hasUmbrella: true,
          }),
        );
        consolidated.updateMatrixWorld(true);

        const pShoulder = new THREE.Vector3().setFromMatrixPosition(bonesByName.UpperArmR!.matrixWorld);
        const pElbow = new THREE.Vector3().setFromMatrixPosition(bonesByName.LowerArmR!.matrixWorld);
        const pWrist = new THREE.Vector3().setFromMatrixPosition(bonesByName.HandR!.matrixWorld);

        const upperDir = pElbow.clone().sub(pShoulder).normalize();
        const foreDir = pWrist.clone().sub(pElbow).normalize();

        expect(upperDir.y, `${arch} umbrella upper arm hangs downward`).toBeLessThan(-0.75);
        expect(foreDir.x, `${arch} umbrella forearm bends forward (+X)`).toBeGreaterThan(0.75);
        expect(foreDir.y, `${arch} umbrella forearm elevates upward (+Y)`).toBeGreaterThan(0.2);
        expect(Math.abs(foreDir.z), `${arch} umbrella forearm has zero lateral flare`).toBeLessThan(0.35);
        expect(pWrist.x, `${arch} hand is in front of elbow`).toBeGreaterThan(pElbow.x + 0.14);
        expect(pWrist.z, `${arch} hand does NOT stick out laterally`).toBeLessThan(pElbow.z + 0.04);

        // Palm (-Z local of HandR) must face inward (-Z world) and thumb (-X local) upward (+Y world)
        const handWorldQ = new THREE.Quaternion();
        bonesByName.HandR!.getWorldQuaternion(handWorldQ);
        const palmWorld = new THREE.Vector3(0, 0, -1).applyQuaternion(handWorldQ);
        const thumbWorld = new THREE.Vector3(-1, 0, 0).applyQuaternion(handWorldQ);
        expect(palmWorld.z, `${arch} HandR palm faces inward left`).toBeLessThan(-0.7);
        expect(thumbWorld.y, `${arch} HandR thumb points upward`).toBeGreaterThan(0.7);
        expect(fingerBone!.quaternion.angleTo(fingerRestQ), `${arch} fingers curl around handle`).toBeGreaterThan(0.4);

        // Closing umbrella restores right finger rest pose cleanly
        animator.update(
          makeBaseAnimatorInput({
            dt: 0.05,
            simTime: 1.3,
            speedMps: 0,
            hasUmbrella: false,
          }),
        );
        expect(fingerBone!.quaternion.angleTo(fingerRestQ)).toBeLessThan(1e-3);
      } finally {
        animator.dispose();
      }
    }
  });

  it('resolves M3 Living City activities (sleeping, sitting_table, browsing_shop, conversing_npc, home_routine), locomotion-over-stationary precedence, and carried props with pause freeze', () => {
    const clips = getFallbackAnimationClips();

    // New M3 stationary states
    expect(resolveCharacterAnimState(makeBaseAnimatorInput({ activity: 'sleeping' }))).toBe('lie_sleep');
    expect(resolveCharacterAnimState(makeBaseAnimatorInput({ posture: 'seated', activity: 'sitting_table' }))).toBe('sit');
    expect(
      resolveCharacterAnimState(
        makeBaseAnimatorInput({ posture: 'seated', activity: 'sitting_table', socialCue: 'nod' }),
      ),
    ).toBe('sit_talk');
    expect(resolveCharacterAnimState(makeBaseAnimatorInput({ posture: 'seated', activity: 'conversing_npc' }))).toBe(
      'sit_talk',
    );
    expect(resolveCharacterAnimState(makeBaseAnimatorInput({ activity: 'conversing_npc' }))).toBe('talk');
    expect(resolveCharacterAnimState(makeBaseAnimatorInput({ activity: 'browsing_shop' }))).toBe('browse');
    expect(resolveClipKeyForState('browse', clips)).toBe('idle');
    expect(
      resolveCharacterAnimState(makeBaseAnimatorInput({ activity: 'home_routine', roomKind: 'kitchen' })),
    ).toBe('cook');
    expect(
      resolveCharacterAnimState(makeBaseAnimatorInput({ activity: 'home_routine', roomKind: 'bathroom' })),
    ).toBe('work_counter');
    expect(
      resolveCharacterAnimState(makeBaseAnimatorInput({ activity: 'home_routine', roomKind: 'living_room' })),
    ).toBe('idle');

    // Locomotion-over-stationary precedence (prevents foot-sliding when walking to station)
    expect(
      resolveCharacterAnimState(
        makeBaseAnimatorInput({ activity: 'working_counter', speedMps: 1.4, gait: 'walk' }),
      ),
    ).toBe('walk');
    expect(
      resolveCharacterAnimState(
        makeBaseAnimatorInput({ activity: 'browsing_shop', speedMps: 1.2, gait: 'walk' }),
      ),
    ).toBe('walk');
    expect(
      resolveCharacterAnimState(
        makeBaseAnimatorInput({ activity: 'working_desk', speedMps: 2.6, gait: 'jog' }),
      ),
    ).toBe('jog');

    // Animator updates cleanly across carried props (bag, cup, tray) & respects pause freeze (INV-SIM-01)
    const rig = getFallbackCharacterRig('m3_props_test');
    const anim = new CharacterAnimator3D({
      mixerRoot: rig.scene,
      userDataHost: rig.scene,
      bonesByName: rig.bonesByName,
      clips,
      initialClipKey: 'idle',
    });
    try {
      for (const prop of ['bag', 'cup', 'tray'] as const) {
        anim.update(
          makeBaseAnimatorInput({
            dt: 0.05,
            simTime: 1.5,
            activity: prop === 'tray' ? 'working_counter' : prop === 'bag' ? 'browsing_shop' : 'sitting_table',
            posture: prop === 'cup' ? 'seated' : 'standing',
            carriedProp: prop,
          }),
        );
      }
      anim.update(
        makeBaseAnimatorInput({
          dt: 0.05,
          simTime: 2.0,
          activity: 'browsing_shop',
          carriedProp: 'bag',
        }),
      );
      const frozenTime = anim.getCurrentTime();
      const frozenHead = rig.bonesByName.Head!.quaternion.clone();
      for (let i = 0; i < 6; i += 1) {
        anim.update(
          makeBaseAnimatorInput({
            dt: 0.05,
            paused: true,
            simTime: 3.0 + i * 0.4,
            activity: 'browsing_shop',
            carriedProp: 'bag',
          }),
        );
      }
      expect(anim.getCurrentTime()).toBe(frozenTime);
      expect(rig.bonesByName.Head!.quaternion.equals(frozenHead)).toBe(true);
    } finally {
      anim.dispose();
    }
  });
});
