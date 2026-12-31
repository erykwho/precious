import * as THREE from 'three';
import type {
  NpcCarriedProp,
  NpcSocialCue,
  PlayerPosture,
  PlayerState,
  RoomKind,
} from '@precious/core';

export type CharacterGait = PlayerState['gait'];

export type CharacterAnimState =
  | 'idle'
  | 'walk'
  | 'walk_formal'
  | 'jog'
  | 'sprint'
  | 'turn_left'
  | 'turn_right'
  | 'sit'
  | 'sit_talk'
  | 'lie_sleep'
  | 'talk'
  | 'work_desk'
  | 'work_counter'
  | 'cook'
  | 'browse'
  | 'open_door'
  | 'eat_drink'
  | 'carry_item'
  | 'drive'
  | 'react'
  | 'wave'
  | 'nod'
  | 'flinch'
  | 'shiver'
  | 'combat_swing';

export interface CharacterAnimatorInput {
  dt: number;
  paused: boolean;
  simTime: number;
  speedMps: number;
  gait?: CharacterGait;
  angularVelocity?: number;
  posture: PlayerPosture;
  activity?: string;
  activeActionKind?: string | null;
  roomKind?: RoomKind | null;
  carriedProp?: NpcCarriedProp;
  facingAngle: number;
  lookAngle: number;
  bodyLean: number;
  lateralLean: number;
  strideAmplitude: number;
  limpFactor?: number;
  hasUmbrella?: boolean;
  hasEquippedWeapon?: boolean;
  attackSwingTimer?: number;
  socialCue?: NpcSocialCue;
  ageYears?: number;
  isFormalArchetype?: boolean;
  steeringAngle?: number;
  phaseSeed: number;
}

const NATURAL_CLIP_SPEED_MPS: Readonly<Record<string, number>> = {
  walk: 1.45,
  walk_formal: 1.35,
  jog: 3.0,
  sprint: 5.0,
};

const MAX_HEAD_LOOK_RAD = (55 * Math.PI) / 180; // ±55°

// Pre-allocated scratch math objects (zero per-frame heap allocations)
const _qDelta = new THREE.Quaternion();
const _eDelta = new THREE.Euler(0, 0, 0, 'YXZ');
const _qRootWorld = new THREE.Quaternion();
const _qParentWorld = new THREE.Quaternion();
const _qTargetChar = new THREE.Quaternion();
const _qTargetWorld = new THREE.Quaternion();
const _vX = new THREE.Vector3();
const _vY = new THREE.Vector3();
const _vZ = new THREE.Vector3();
const _vDir = new THREE.Vector3();
const _vHint = new THREE.Vector3();
const _mBasis = new THREE.Matrix4();

const QUATERNIUS_RIGHT_FINGER_BONES = [
  'Index1R',
  'Index2R',
  'Index3R',
  'Index4R',
  'Middle1R',
  'Middle2R',
  'Middle3R',
  'Middle4R',
  'Ring1R',
  'Ring2R',
  'Ring3R',
  'Ring4R',
  'Pinky1R',
  'Pinky2R',
  'Pinky3R',
  'Pinky4R',
  'Thumb1R',
  'Thumb2R',
  'Thumb3R',
] as const;

function clamp(v: number, lo: number, hi: number): number {
  if (!Number.isFinite(v)) return lo;
  return Math.max(lo, Math.min(hi, v));
}

function wrapAngleRad(a: number): number {
  let r = a;
  while (r > Math.PI) r -= Math.PI * 2;
  while (r < -Math.PI) r += Math.PI * 2;
  return r;
}

function resolveBone(
  bonesByName: Record<string, THREE.Bone>,
  candidates: readonly string[],
): THREE.Bone | null {
  for (let i = 0; i < candidates.length; i += 1) {
    const b = bonesByName[candidates[i]!];
    if (b) return b;
  }
  return null;
}

/**
 * Resolves the high-level semantic animation state from locomotion, posture, activity, and cues.
 */
export function resolveCharacterAnimState(input: CharacterAnimatorInput): CharacterAnimState {
  if (input.posture === 'lying' || input.activity === 'sleeping') return 'lie_sleep';
  if (input.activity === 'driving') return 'drive';

  if (input.posture === 'seated') {
    if (
      input.activity === 'talking' ||
      input.activity === 'conversing_npc' ||
      (input.activity === 'sitting_table' &&
        (input.socialCue === 'nod' || input.socialCue === 'wave'))
    ) {
      return 'sit_talk';
    }
    return 'sit';
  }

  if ((input.attackSwingTimer ?? 0) > 0) return 'combat_swing';

  // Active locomotion ALWAYS takes precedence over stationary standing activities (zero foot-sliding / KS-A!)
  const effectiveSpeed =
    input.speedMps > 0.05
      ? input.speedMps
      : input.strideAmplitude > 0.08
        ? input.strideAmplitude * 2.1
        : 0;

  if (input.gait === 'sprint' || effectiveSpeed >= 4.2) return 'sprint';
  if (input.gait === 'jog' || effectiveSpeed >= 2.45) return 'jog';
  if (input.gait === 'walk' || effectiveSpeed >= 0.16) {
    return input.isFormalArchetype ? 'walk_formal' : 'walk';
  }

  // Stationary standing semantic activities
  const act = input.activity ?? '';
  if (act === 'talking' || act === 'conversing_npc') return 'talk';
  if (act === 'cooking') return 'cook';
  if (act === 'working_counter' || act === 'staffing' || act === 'working') return 'work_counter';
  if (act === 'working_desk') return 'work_desk';
  if (act === 'browsing_shop') return 'browse';
  if (act === 'home_routine') {
    if (input.roomKind === 'kitchen') return 'cook';
    if (input.roomKind === 'bathroom') return 'work_counter';
    return 'idle';
  }
  if (act === 'opening_door') return 'open_door';
  if (act === 'eating' || act === 'drinking') return 'eat_drink';
  if (act === 'waiting_crosswalk') return 'idle';

  if (input.activeActionKind === 'work') return 'work_desk';
  if (input.activeActionKind === 'fridge') return 'eat_drink';

  if (
    input.gait === 'turn' ||
    (effectiveSpeed < 0.16 && Math.abs(input.angularVelocity ?? 0) > 0.45)
  ) {
    return (input.angularVelocity ?? 0) >= 0 ? 'turn_right' : 'turn_left';
  }

  if (input.socialCue === 'flinch') return 'flinch';
  if (input.socialCue === 'shiver') return 'shiver';
  if (input.socialCue === 'wave') return 'wave';
  if (input.socialCue === 'nod') return 'nod';
  if (input.socialCue === 'avoid') return 'react';

  if (input.hasUmbrella || input.hasEquippedWeapon) return 'carry_item';
  return 'idle';
}

/**
 * Maps a semantic CharacterAnimState to the best available clip key in the loaded clip library.
 */
export function resolveClipKeyForState(
  state: CharacterAnimState,
  clips: Readonly<Record<string, THREE.AnimationClip>>,
): string {
  const pick = (...keys: string[]): string => {
    for (const k of keys) {
      if (clips[k]) return k;
    }
    return 'idle';
  };

  switch (state) {
    case 'walk':
      return pick('walk', 'idle');
    case 'walk_formal':
      return pick('walk_formal', 'walk', 'idle');
    case 'jog':
      return pick('jog', 'walk', 'idle');
    case 'sprint':
      return pick('sprint', 'jog', 'walk', 'idle');
    case 'turn_left':
    case 'turn_right':
      return pick('walk', 'idle');
    case 'sit':
      return pick('sit', 'idle');
    case 'sit_talk':
      return pick('sit_talk', 'sit', 'talk', 'idle');
    case 'lie_sleep':
      return pick('lie_sleep', 'idle');
    case 'talk':
      return pick('talk', 'idle');
    case 'work_desk':
    case 'work_counter':
    case 'cook':
      return pick('work', 'pickup', 'idle');
    case 'browse':
      return pick('idle', 'pickup');
    case 'open_door':
    case 'eat_drink':
      return pick('pickup', 'work', 'idle');
    case 'drive':
      return pick('drive', 'sit', 'idle');
    case 'combat_swing':
      return pick('punch', 'work', 'idle');
    case 'flinch':
      return pick('hit', 'idle');
    case 'wave':
    case 'nod':
    case 'shiver':
    case 'react':
    case 'carry_item':
    case 'idle':
    default:
      return pick('idle');
  }
}

/**
 * GPU-skinned skeletal blend tree powered by `THREE.AnimationMixer` with:
 * - Smooth crossfade transitions between all life-sim & locomotion states
 * - Ground-speed locomotion `timeScale` coupling (zero foot-sliding)
 * - Strict `INV-SIM-01` pause freeze (`paused === true` freezes mixer bit-for-bit)
 * - Post-mixer procedural additive layer (clamped ±55° head look-at, torso lean,
 *   umbrella arm hold, social cues, limp, senior age posture, steering)
 */
export class CharacterAnimator3D {
  private readonly mixerRoot: THREE.Object3D;
  private readonly userDataHost: THREE.Object3D;
  private readonly mixer: THREE.AnimationMixer;
  private readonly clips: Readonly<Record<string, THREE.AnimationClip>>;
  private readonly actions = new Map<string, THREE.AnimationAction>();
  private readonly isQuaterniusRig: boolean;

  private readonly chestBone: THREE.Bone | null;
  private readonly neckBone: THREE.Bone | null;
  private readonly headBone: THREE.Bone | null;
  private readonly leftArmBone: THREE.Bone | null;
  private readonly leftForeArmBone: THREE.Bone | null;
  private readonly rightArmBone: THREE.Bone | null;
  private readonly rightForeArmBone: THREE.Bone | null;
  private readonly rightHandBone: THREE.Bone | null;
  private readonly rightFingerBones: Array<{
    bone: THREE.Bone;
    rest: THREE.Quaternion;
    isThumb: boolean;
  }> = [];
  private fingersCurledForUmbrella = false;

  private activeClipKey: string;
  private activeState: CharacterAnimState = 'idle';
  private activeAction: THREE.AnimationAction | null = null;
  private currentClipTime = 0;
  private hasEvaluatedPose = false;
  private disposed = false;

  constructor(params: {
    mixerRoot: THREE.Object3D;
    userDataHost: THREE.Object3D;
    bonesByName: Record<string, THREE.Bone>;
    clips: Readonly<Record<string, THREE.AnimationClip>>;
    initialClipKey?: string;
    initialTime?: number;
  }) {
    this.mixerRoot = params.mixerRoot;
    this.userDataHost = params.userDataHost;
    this.clips = params.clips;
    this.mixer = new THREE.AnimationMixer(this.mixerRoot);

    this.isQuaterniusRig = Boolean(params.bonesByName.UpperArmL || params.bonesByName.Chest);
    this.chestBone = resolveBone(params.bonesByName, ['Chest', 'Torso', 'Spine1', 'Spine']);
    this.neckBone = resolveBone(params.bonesByName, ['Neck']);
    this.headBone = resolveBone(params.bonesByName, ['Head']);
    this.leftArmBone = resolveBone(params.bonesByName, ['UpperArmL', 'LeftArm']);
    this.leftForeArmBone = resolveBone(params.bonesByName, ['LowerArmL', 'LeftForeArm']);
    this.rightArmBone = resolveBone(params.bonesByName, ['UpperArmR', 'RightArm']);
    this.rightForeArmBone = resolveBone(params.bonesByName, ['LowerArmR', 'RightForeArm']);
    this.rightHandBone = resolveBone(params.bonesByName, ['HandR', 'RightHand']);

    if (this.isQuaterniusRig) {
      for (const name of QUATERNIUS_RIGHT_FINGER_BONES) {
        const bone = params.bonesByName[name];
        if (bone) {
          this.rightFingerBones.push({
            bone,
            rest: bone.quaternion.clone(),
            isThumb: name.startsWith('Thumb'),
          });
        }
      }
    }

    const startKey =
      params.initialClipKey && this.clips[params.initialClipKey]
        ? params.initialClipKey
        : this.clips.idle
          ? 'idle'
          : Object.keys(this.clips)[0] ?? 'idle';
    this.activeClipKey = startKey;

    const firstAction = this.getOrCreateAction(startKey);
    if (firstAction) {
      firstAction.reset().play();
      if (typeof params.initialTime === 'number' && Number.isFinite(params.initialTime)) {
        const dur = firstAction.getClip().duration || 1;
        firstAction.time = ((params.initialTime % dur) + dur) % dur;
        this.currentClipTime = firstAction.time;
      }
      this.activeAction = firstAction;
      this.mixer.update(0);
    }

    this.userDataHost.userData.activeClip = this.activeClipKey;
    this.userDataHost.userData.activeState = this.activeState;
  }

  private getOrCreateAction(clipKey: string): THREE.AnimationAction | null {
    const existing = this.actions.get(clipKey);
    if (existing) return existing;
    const clip = this.clips[clipKey];
    if (!clip) return null;
    const action = this.mixer.clipAction(clip);
    action.setLoop(THREE.LoopRepeat, Infinity);
    this.actions.set(clipKey, action);
    return action;
  }

  public getActiveClipName(): string {
    return this.activeClipKey;
  }

  public getActiveState(): CharacterAnimState {
    return this.activeState;
  }

  public getCurrentTime(): number {
    return this.activeAction ? this.activeAction.time : this.currentClipTime;
  }

  public restoreState(clipKey: string, time: number): void {
    if (this.disposed) return;
    const targetKey = this.clips[clipKey] ? clipKey : 'idle';
    const nextAction = this.getOrCreateAction(targetKey);
    if (!nextAction) return;
    if (this.activeAction && this.activeAction !== nextAction) {
      this.activeAction.stop();
    }
    const dur = nextAction.getClip().duration || 1;
    nextAction.reset().setEffectiveWeight(1).setEffectiveTimeScale(1).play();
    nextAction.time = ((time % dur) + dur) % dur;
    this.activeAction = nextAction;
    this.activeClipKey = targetKey;
    this.currentClipTime = nextAction.time;
    this.mixer.update(0);
    this.userDataHost.userData.activeClip = this.activeClipKey;
  }

  public update(input: CharacterAnimatorInput): void {
    if (this.disposed) return;

    const nextState = resolveCharacterAnimState(input);
    const nextClipKey = resolveClipKeyForState(nextState, this.clips);
    this.activeState = nextState;

    // Crossfade smoothly when clip changes
    if (nextClipKey !== this.activeClipKey) {
      const nextAction = this.getOrCreateAction(nextClipKey);
      if (nextAction) {
        const fadeSec =
          nextState === 'combat_swing' || nextState === 'flinch'
            ? 0.08
            : nextState === 'sit' || nextState === 'lie_sleep' || nextState === 'drive'
              ? 0.16
              : 0.2;
        const prevAction = this.activeAction;
        nextAction.reset().setEffectiveWeight(1).play();
        if (prevAction && prevAction !== nextAction) {
          prevAction.crossFadeTo(nextAction, fadeSec, false);
        }
        this.activeAction = nextAction;
        this.activeClipKey = nextClipKey;
      }
    }

    // Ground-speed locomotion coupling (zero foot-sliding) & INV-SIM-01 pause freeze
    if (this.activeAction) {
      if (input.paused) {
        this.mixer.timeScale = 0;
      } else {
        this.mixer.timeScale = 1;
        const naturalSpeed = NATURAL_CLIP_SPEED_MPS[this.activeClipKey];
        const ageFactor =
          typeof input.ageYears === 'number' && input.ageYears >= 60
            ? clamp(1 - (input.ageYears - 60) * 0.006, 0.85, 1.0)
            : 1.0;

        if (naturalSpeed && (nextState === 'walk' || nextState === 'walk_formal' || nextState === 'jog' || nextState === 'sprint')) {
          const groundSpeed =
            input.speedMps > 0.05
              ? input.speedMps
              : Math.max(0.4, input.strideAmplitude * naturalSpeed);
          const coupledScale = clamp((groundSpeed / naturalSpeed) * ageFactor, 0.55, 1.95);
          this.activeAction.setEffectiveTimeScale(coupledScale);
        } else if (nextState === 'turn_left' || nextState === 'turn_right') {
          this.activeAction.setEffectiveTimeScale(0.75);
        } else {
          this.activeAction.setEffectiveTimeScale(ageFactor);
        }
      }
    }

    // Strict INV-SIM-01 pause freeze: once initial pose is evaluated, never mutate bones while paused
    if (input.paused && this.hasEvaluatedPose) {
      this.mixer.timeScale = 0;
      this.userDataHost.userData.activeClip = this.activeClipKey;
      this.userDataHost.userData.activeState = this.activeState;
      return;
    }

    // Advance AnimationMixer strictly with 0 delta when paused (INV-SIM-01)
    const stepDt = input.paused ? 0 : clamp(input.dt, 0, 0.1);
    this.mixer.update(stepDt);
    this.hasEvaluatedPose = true;
    if (this.activeAction) {
      this.currentClipTime = this.activeAction.time;
    }

    // Post-mixer procedural additive layer (applied once per evaluated frame; mixer overwrites base pose next unpaused tick)
    this.applyProceduralAdditiveLayer(input);

    this.userDataHost.userData.activeClip = this.activeClipKey;
    this.userDataHost.userData.activeState = this.activeState;
  }

  private activeClipTracksBone(bone: THREE.Bone | null): boolean {
    if (!bone || !this.activeAction) return false;
    const prefix = `${bone.name}.quaternion`;
    const tracks = this.activeAction.getClip().tracks;
    for (let i = 0; i < tracks.length; i += 1) {
      if (tracks[i]!.name === prefix) return true;
    }
    return false;
  }

  private applyAdditiveEuler(bone: THREE.Bone | null, rx: number, ry: number, rz: number): void {
    if (!bone) return;
    if (!this.activeClipTracksBone(bone)) {
      bone.quaternion.identity();
    }
    if (Math.abs(rx) < 1e-5 && Math.abs(ry) < 1e-5 && Math.abs(rz) < 1e-5) return;
    _eDelta.set(rx, ry, rz, 'YXZ');
    _qDelta.setFromEuler(_eDelta);
    bone.quaternion.multiply(_qDelta);
  }

  /**
   * Orients a Quaternius bone directly in `mixerRoot` character space (`+X` forward, `+Y` up, `+Z` right)
   * so its local `+Y` (bone length axis) aligns with `targetY` and its local `+Z` (outer/dorsal face)
   * aligns with `hintZ`, invariant to parent bone roll or clip arm swing.
   */
  private orientQuaterniusBoneInMixerSpace(
    bone: THREE.Bone,
    targetY: THREE.Vector3,
    hintZ: THREE.Vector3,
  ): void {
    if (!bone.parent) return;
    _vY.copy(targetY).normalize();
    _vX.crossVectors(_vY, hintZ);
    if (_vX.lengthSq() < 1e-6) {
      _vX.set(-1, 0, 0);
    } else {
      _vX.normalize();
    }
    _vZ.crossVectors(_vX, _vY).normalize();
    _mBasis.makeBasis(_vX, _vY, _vZ);
    _qTargetChar.setFromRotationMatrix(_mBasis);
    _qTargetWorld.copy(_qRootWorld).multiply(_qTargetChar);

    bone.parent.getWorldQuaternion(_qParentWorld);
    bone.quaternion.copy(_qParentWorld).invert().multiply(_qTargetWorld);
    bone.updateMatrixWorld(true);
  }

  private applyRightHandGripCurl(curled: boolean): void {
    if (this.rightFingerBones.length === 0) return;
    if (!curled) {
      if (!this.fingersCurledForUmbrella) return;
      for (let i = 0; i < this.rightFingerBones.length; i += 1) {
        const entry = this.rightFingerBones[i]!;
        entry.bone.quaternion.copy(entry.rest);
      }
      this.fingersCurledForUmbrella = false;
      return;
    }
    for (let i = 0; i < this.rightFingerBones.length; i += 1) {
      const entry = this.rightFingerBones[i]!;
      entry.bone.quaternion.copy(entry.rest);
      // In Quaternius HandR space, +Y runs down the fingers and -Z faces the palm; rotating around -X curls fingers into palm
      if (entry.isThumb) {
        _eDelta.set(-0.32, 0.12, -0.45, 'YXZ');
      } else {
        _eDelta.set(-0.78, 0, 0, 'YXZ');
      }
      _qDelta.setFromEuler(_eDelta);
      entry.bone.quaternion.multiply(_qDelta);
    }
    this.fingersCurledForUmbrella = true;
  }

  private applyProceduralAdditiveLayer(input: CharacterAnimatorInput): void {
    const limp = clamp(input.limpFactor ?? 0, 0, 1);
    const seniorPitch =
      typeof input.ageYears === 'number' && input.ageYears >= 60
        ? clamp((input.ageYears - 60) / 25, 0, 1) * 0.075
        : 0;

    // 1. Torso lean & senior posture
    if (input.posture !== 'lying') {
      const pitch = clamp(input.bodyLean * 0.14, -0.22, 0.22) + seniorPitch + limp * 0.06;
      const roll = clamp(-input.lateralLean * 0.1, -0.18, 0.18) - limp * 0.04;
      if (this.isQuaterniusRig) {
        // Quaternius Chest local: +X = forward pitch, +Y = yaw, +Z = roll
        this.applyAdditiveEuler(this.chestBone, pitch, 0, roll);
      } else {
        // Canonical fallback Spine1 local: -Z = forward pitch, +Y = yaw, +X = roll
        this.applyAdditiveEuler(this.chestBone, roll, 0, -pitch);
      }
    }

    // 2. Clamped ±55° Head & Neck Look-At + gentle idle head-scan
    let relLook = wrapAngleRad(input.lookAngle - input.facingAngle);
    relLook = clamp(relLook, -MAX_HEAD_LOOK_RAD, MAX_HEAD_LOOK_RAD);
    const isIdle = input.strideAmplitude < 0.05 && input.speedMps < 0.1 && input.posture === 'standing';
    const idleScan =
      isIdle && !input.socialCue && Math.abs(relLook) < 0.08
        ? Math.sin(input.simTime * 0.38 + input.phaseSeed * 11.3) *
          Math.sin(input.simTime * 0.17 + input.phaseSeed * 5.7) *
          0.14
        : 0;
    let headYaw = -relLook + idleScan;
    let headPitch = Math.abs(relLook) > 0.12 ? -0.03 : 0;
    let headRoll = 0;

    // 3. Social cue overlays
    const cue = input.socialCue;
    if (cue === 'nod') {
      headPitch += Math.max(0, Math.sin(input.simTime * 7.5)) * 0.22;
    } else if (cue === 'avoid') {
      headYaw -= 0.42;
      headPitch += 0.08;
    } else if (cue === 'shiver') {
      const buzz = Math.sin(input.simTime * 24 + input.phaseSeed * 12) * 0.025;
      headYaw += buzz * 1.6;
      headPitch += 0.08;
    } else if (cue === 'wave') {
      headRoll = input.hasUmbrella ? 0.07 : -0.07;
    }

    // 3b. Shelf-browsing gentle inspection head scan
    if (this.activeState === 'browse') {
      headYaw += Math.sin(input.simTime * 0.9 + input.phaseSeed * 7.0) * 0.28;
      headPitch += Math.sin(input.simTime * 0.55 + input.phaseSeed * 3.0) * 0.1;
    }

    if (input.posture === 'lying') {
      const side = input.phaseSeed >= 0.5 ? 1 : -1;
      headYaw = side * 0.08;
      headPitch = 0.04;
    }

    if (this.isQuaterniusRig) {
      // Quaternius Head local: +Y = left yaw, +X = pitch down, +Z = roll
      this.applyAdditiveEuler(this.neckBone, headPitch * 0.35, headYaw * 0.35, 0);
      this.applyAdditiveEuler(this.headBone, headPitch * 0.65, headYaw * 0.65, headRoll);
    } else {
      this.applyAdditiveEuler(this.headBone, headRoll, headYaw, -headPitch);
    }

    // 3c. Seated desk-work subtle alternating forearm typing cadence
    if (
      input.posture === 'seated' &&
      input.activity === 'working_desk' &&
      this.leftForeArmBone &&
      this.rightForeArmBone
    ) {
      const typeWave = Math.sin(input.simTime * 6.5 + input.phaseSeed * 9.0) * 0.08;
      this.applyAdditiveEuler(this.leftForeArmBone, typeWave, 0, 0);
      this.applyAdditiveEuler(this.rightForeArmBone, -typeWave, 0, 0);
    }

    // 4. Umbrella / Carried Props (tray, cup, bag) / Wave / Steering overlays
    const swingAttack = (input.attackSwingTimer ?? 0) > 0;
    const showUmbrella =
      Boolean(input.hasUmbrella) &&
      input.posture === 'standing' &&
      !swingAttack &&
      !input.hasEquippedWeapon;
    const prop = input.carriedProp ?? 'none';
    const hasCarriedPropHold =
      !showUmbrella &&
      !input.hasEquippedWeapon &&
      !swingAttack &&
      input.posture !== 'lying' &&
      (prop === 'tray' || prop === 'cup' || prop === 'bag');

    if (showUmbrella && this.rightArmBone && this.rightForeArmBone) {
      if (this.isQuaterniusRig) {
        this.mixerRoot.updateMatrixWorld(true);
        this.mixerRoot.getWorldQuaternion(_qRootWorld);
        const bob =
          Math.sin(input.simTime * 4.2 + input.phaseSeed * 7.0) *
          (0.014 + input.strideAmplitude * 0.022);

        _vDir.set(0.22, -0.95, 0.21);
        _vHint.set(0.18, 0.04, 0.98);
        this.orientQuaterniusBoneInMixerSpace(this.rightArmBone, _vDir, _vHint);

        _vDir.set(0.89, 0.41 + bob, -0.18);
        _vHint.set(0.24, 0.04, 0.97);
        this.orientQuaterniusBoneInMixerSpace(this.rightForeArmBone, _vDir, _vHint);

        if (this.rightHandBone) {
          _vDir.set(0.9, 0.34 + bob, -0.25);
          _vHint.set(0.28, 0.04, 0.96);
          this.orientQuaterniusBoneInMixerSpace(this.rightHandBone, _vDir, _vHint);
        }
        this.applyRightHandGripCurl(true);
      } else {
        this.rightArmBone.rotation.set(-0.08, 0, 0.28);
        this.rightForeArmBone.rotation.set(0.06, 0, 1.48);
      }
      if (cue === 'wave' && this.leftArmBone && this.leftForeArmBone) {
        if (this.isQuaterniusRig) {
          this.applyAdditiveEuler(this.leftArmBone, -0.35, 0, 1.9);
          this.applyAdditiveEuler(
            this.leftForeArmBone,
            0,
            0,
            0.35 + Math.sin(input.simTime * 11.5) * 0.32,
          );
        } else {
          this.leftArmBone.rotation.set(0.38, 0, 2.55);
          this.leftForeArmBone.rotation.set(0.28 + Math.sin(input.simTime * 11.5) * 0.34, 0, 0.35);
        }
      }
    } else if (hasCarriedPropHold && this.rightArmBone && this.rightForeArmBone) {
      if (prop === 'tray' && input.posture === 'standing') {
        if (this.isQuaterniusRig) {
          this.mixerRoot.updateMatrixWorld(true);
          this.mixerRoot.getWorldQuaternion(_qRootWorld);
          _vDir.set(0.18, -0.96, 0.18);
          _vHint.set(0.18, 0.04, 0.98);
          this.orientQuaterniusBoneInMixerSpace(this.rightArmBone, _vDir, _vHint);
          _vDir.set(0.96, 0.12, -0.22);
          _vHint.set(0.22, 0.04, 0.97);
          this.orientQuaterniusBoneInMixerSpace(this.rightForeArmBone, _vDir, _vHint);
          this.applyRightHandGripCurl(false);
        } else {
          this.applyAdditiveEuler(this.rightForeArmBone, 0, 0, 0.9);
        }
      } else if (prop === 'cup') {
        const sip =
          input.posture === 'seated'
            ? Math.max(0, Math.sin(input.simTime * 0.85 + input.phaseSeed * 5.0) - 0.65) * 0.45
            : 0;
        if (this.isQuaterniusRig) {
          this.mixerRoot.updateMatrixWorld(true);
          this.mixerRoot.getWorldQuaternion(_qRootWorld);
          _vDir.set(0.92, 0.16 + sip, -0.28);
          _vHint.set(0.25, 0.04, 0.96);
          this.orientQuaterniusBoneInMixerSpace(this.rightForeArmBone, _vDir, _vHint);
          this.applyRightHandGripCurl(true);
        } else {
          this.applyAdditiveEuler(this.rightForeArmBone, 0, 0, 0.85 + sip);
        }
      } else if (prop === 'bag' && input.posture === 'standing') {
        this.applyAdditiveEuler(this.rightArmBone, 0, 0, -0.08);
        if (this.isQuaterniusRig) {
          this.applyRightHandGripCurl(true);
        }
      }
    } else {
      if (this.isQuaterniusRig) {
        this.applyRightHandGripCurl(false);
      }
      if (cue === 'wave' && !swingAttack && this.rightArmBone && this.rightForeArmBone) {
        if (this.isQuaterniusRig) {
          this.applyAdditiveEuler(this.rightArmBone, -0.35, 0, -1.9);
          this.applyAdditiveEuler(
            this.rightForeArmBone,
            0,
            0,
            -0.35 + Math.sin(input.simTime * 11.5) * 0.32,
          );
        } else {
          this.rightArmBone.rotation.set(-0.36, 0, 2.58);
          this.rightForeArmBone.rotation.set(-0.26 + Math.sin(input.simTime * 11.5) * 0.34, 0, 0.32);
        }
      }
    }

    if (input.activity === 'driving' && typeof input.steeringAngle === 'number') {
      const steer = clamp(input.steeringAngle, -0.7, 0.7);
      this.applyAdditiveEuler(this.leftArmBone, steer * 0.28, 0, 0);
      this.applyAdditiveEuler(this.rightArmBone, -steer * 0.28, 0, 0);
    }
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.mixerRoot);
    this.actions.clear();
    this.activeAction = null;
  }
}
