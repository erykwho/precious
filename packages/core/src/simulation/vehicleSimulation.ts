import {
  applyAffinityDelta,
  createInitialRelationship,
  pushNpcMemory,
} from '../npcs/relationships.js';
import { findPathToAdjacent } from '../pathfinding/astar.js';
import { findCarPath } from '../pathfinding/carNav.js';
import {
  CAR_COLLISION_COOLDOWN_SECONDS,
  applyDirectionalZoneDamage,
  computeCollisionDamage,
  computeDrivingWear,
  computeZoneWeightedHealth,
  distributeWearAcrossZones,
  getCarConditionModifiers,
  getCarDamageZoneLabel,
  getCarQualityLabel,
  getCarQualityTier,
} from '../physics/carCondition.js';
import { wrapAngle } from '../physics/locomotion.js';
import {
  VEHICLE_AUTOPILOT_CRUISE_SPEED,
  VEHICLE_MAX_FORWARD_SPEED,
  computeAutopilotInput,
  createNeutralVehicleInput,
  stepVehiclePhysics,
} from '../physics/vehiclePhysics.js';
import {
  getDrivingFineCooldownBonusMinutes,
  getDrivingFuelMultiplier,
} from '../progression/skills.js';
import { getVehicleTierDef } from '../progression/upgrades.js';
import { getCityAtTile, getCityContainingTile } from '../world/fixedWorld.js';
import { tileKey } from '../world/types.js';
import { advanceDailyObjective, gainSkillXp } from './economyAndProgression.js';
import {
  EngineMutableState,
  emitWorldFeedback,
  isDuskOrNight,
  pushLog,
  recomputeVisibility,
} from './engineState.js';
import { addPlayerInjury } from './inventoryAndCombat.js';
import { CAR_FUEL_PER_TILE, MAX_CAR_FUEL } from './worldInteractions.js';

import type { BrokenPropRecord } from '../entities/types.js';
import type { InjuryKind } from '../health/injuries.js';
import type { StreetPropKind } from '../world/types.js';

export const PEDESTRIAN_HIT_FINE = 75;
export const TRAFFIC_CRASH_FINE = 35;
export const CRASH_TRAUMA_MIN_SPEED = 5.0;
export const MAX_BROKEN_PROPS = 128;

export interface OccupantCrashTrauma {
  healthLoss: number;
  injuryKind: InjuryKind | null;
  injurySeverity: 1 | 2 | 3;
  dazeSeconds: number;
}

/**
 * Pure deterministic occupant trauma model for medium/high-speed crashes.
 * Fastening the seatbelt reduces health trauma by ~70% and halves concussion daze.
 */
export function computeOccupantCrashTrauma(
  impactSpeed: number,
  seatbeltFastened: boolean,
): OccupantCrashTrauma {
  if (!Number.isFinite(impactSpeed) || impactSpeed < CRASH_TRAUMA_MIN_SPEED) {
    return { healthLoss: 0, injuryKind: null, injurySeverity: 1, dazeSeconds: 0 };
  }

  const baseLoss = Math.min(34, Math.round((impactSpeed - 4.0) * 4.8));
  const healthLoss = seatbeltFastened
    ? Math.max(1, Math.round(baseLoss * 0.3))
    : Math.max(4, baseLoss);

  let injuryKind: InjuryKind | null = null;
  let injurySeverity: 1 | 2 | 3 = 1;
  if (!seatbeltFastened) {
    if (impactSpeed >= 10.5) {
      injuryKind = 'bleeding';
      injurySeverity = 2;
    } else if (impactSpeed >= 7.5) {
      injuryKind = 'cut';
      injurySeverity = 2;
    } else if (impactSpeed >= 5.5) {
      injuryKind = 'bruise';
      injurySeverity = 1;
    }
  } else if (impactSpeed >= 9.5) {
    injuryKind = 'sprain';
    injurySeverity = 1;
  }

  const rawDaze = Math.min(4.0, Math.max(1.2, (impactSpeed - 3.8) * 0.5));
  const dazeSeconds = Math.round((seatbeltFastened ? rawDaze * 0.5 : rawDaze) * 100) / 100;

  return { healthLoss, injuryKind, injurySeverity, dazeSeconds };
}

export function sanitizeBrokenProps(raw: unknown): BrokenPropRecord[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const out: BrokenPropRecord[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (out.length >= MAX_BROKEN_PROPS) break;
    if (!item || typeof item !== 'object') continue;
    const rec = item as Partial<BrokenPropRecord>;
    if (typeof rec.id !== 'string' || !rec.id || seen.has(rec.id)) continue;
    if (typeof rec.kind !== 'string' || !rec.kind) continue;
    if (
      typeof rec.tx !== 'number' ||
      !Number.isFinite(rec.tx) ||
      typeof rec.ty !== 'number' ||
      !Number.isFinite(rec.ty)
    ) {
      continue;
    }
    const dx = typeof rec.dirX === 'number' && Number.isFinite(rec.dirX) ? rec.dirX : 1;
    const dy = typeof rec.dirY === 'number' && Number.isFinite(rec.dirY) ? rec.dirY : 0;
    const len = Math.hypot(dx, dy) || 1;
    seen.add(rec.id);
    out.push({
      id: rec.id,
      kind: rec.kind as StreetPropKind,
      tx: rec.tx,
      ty: rec.ty,
      dirX: dx / len,
      dirY: dy / len,
      brokenAtMinute:
        typeof rec.brokenAtMinute === 'number' && Number.isFinite(rec.brokenAtMinute)
          ? rec.brokenAtMinute
          : 0,
    });
  }
  return out;
}

export function getBrokenPropLabel(kind: StreetPropKind): string {
  switch (kind) {
    case 'fire_hydrant':
      return 'Hidrante quebrado!';
    case 'mailbox':
      return 'Caixa de correio derrubada!';
    case 'trash_bin':
      return 'Lixeira derrubada!';
    case 'wood_fence':
      return 'Cerca quebrada!';
    case 'street_sign':
    case 'traffic_sign':
    case 'welcome_sign':
      return 'Placa derrubada!';
    case 'bollard':
      return 'Balizador derrubado!';
    default:
      return 'Objeto danificado!';
  }
}

export function getBlockedRoadTileKeys(s: EngineMutableState): Set<string> {
  const blocked = new Set<string>(s.world.getParkedVehicleTileKeys());
  for (const npc of s.npcManager.getSnapshots()) {
    blocked.add(tileKey(npc.tileX, npc.tileY));
  }
  for (const tv of s.trafficManager.getSnapshots()) {
    blocked.add(tileKey(Math.round(tv.x), Math.round(tv.y)));
  }
  return blocked;
}

export function enterCar(s: EngineMutableState): boolean {
  if (s.status === 'dead' || s.activeEvent !== null || s.activeDialogue !== null) {
    return false;
  }
  if (s.car.inCar) {
    return true;
  }

  const dist =
    Math.abs(s.player.tileX - s.car.tileX) + Math.abs(s.player.tileY - s.car.tileY);

  const canStepToCarFrom = (adjTx: number, adjTy: number) =>
    s.world.canStepBetween(adjTx, adjTy, s.car.tileX, s.car.tileY);

  const { alreadyAdjacent, path } = findPathToAdjacent(
    (fx, fy, nx, ny) => s.world.canStepBetween(fx, fy, nx, ny),
    (x, y) => s.world.isWalkable(x, y),
    { tx: s.player.tileX, ty: s.player.tileY },
    { tx: s.car.tileX, ty: s.car.tileY },
    canStepToCarFrom,
  );

  if (
    dist <= 3 &&
    s.player.currentBuildingId === null &&
    (alreadyAdjacent || (path.length > 0 && path.length <= 3))
  ) {
    boardCarNow(s);
    return true;
  }

  if (alreadyAdjacent) {
    boardCarNow(s);
    return true;
  }

  if (path.length === 0) {
    return false;
  }

  s.activeMenu = null;
  s.player.insidePoiId = null;
  s.player.activeAction = null;
  s.player.pendingPoiId = null;
  s.player.pendingFurnitureId = null;
  s.player.pendingNpcId = null;
  s.player.pendingBoardCar = true;
  s.player.path = path;
  return true;
}

export function boardCarNow(s: EngineMutableState): void {
  s.activeMenu = null;
  s.player.insidePoiId = null;
  s.player.activeAction = null;
  s.player.pendingPoiId = null;
  s.player.pendingFurnitureId = null;
  s.player.pendingNpcId = null;
  s.player.pendingBoardCar = false;
  s.player.path = [];
  s.playerMoveInput = { dx: 0, dy: 0, sprint: false };
  s.playerDesiredFacingAngle = null;
  s.playerLookTargetAngle = null;
  s.vehicleInput = createNeutralVehicleInput();
  s.car.inCar = true;
  s.car.controlMode = 'autopilot';
  s.car.steerInputRamp = 0;
  s.headlightsManualOverride = false;
  s.car.headlightsOn = isDuskOrNight(s);
  s.car.hornTimer = 0;
  s.player.x = s.car.x;
  s.player.y = s.car.y;
  s.player.tileX = s.car.tileX;
  s.player.tileY = s.car.tileY;
  s.player.vx = 0;
  s.player.vy = 0;
  s.player.speed = 0;
  s.player.angularVelocity = 0;
  s.player.gait = 'seated';
  s.player.posture = 'seated';
  s.player.strideAmplitude = 0;
  s.player.bodyLean = 0;
  s.player.lateralLean = 0;
  s.player.facingAngle = s.car.heading;
  s.player.lookAngle = s.car.heading;
  s.player.facingX = Math.cos(s.car.heading);
  s.player.facingY = Math.sin(s.car.heading);
  s.player.facingDir = s.car.facingDir;
  s.lastVisibilityFacingAngle = s.player.facingAngle;
  recomputeVisibility(s);
  pushLog(s, 'Você entrou no carro. Toque em qualquer rua ou destino para dirigir!');
}

export function exitCar(s: EngineMutableState): boolean {
  if (
    s.status === 'dead' ||
    s.activeEvent !== null ||
    s.activeDialogue !== null ||
    !s.car.inCar
  ) {
    return false;
  }

  s.player.path = [];
  s.vehicleInput = createNeutralVehicleInput();
  s.playerMoveInput = { dx: 0, dy: 0, sprint: false };
  s.playerDesiredFacingAngle = null;
  s.playerLookTargetAngle = null;
  s.car.inCar = false;
  s.car.controlMode = 'autopilot';
  s.car.speed = 0;
  s.car.vx = 0;
  s.car.vy = 0;
  s.car.lateralVelocity = 0;
  s.car.angularVelocity = 0;
  s.car.steeringAngle = 0;
  s.car.steerInputRamp = 0;
  s.car.pitch = 0;
  s.car.roll = 0;
  s.car.brakeLightsOn = false;
  s.car.reverseLightsOn = false;
  s.car.headlightsOn = false;
  s.car.hornTimer = 0;
  s.car.seatbeltFastened = false;
  s.headlightsManualOverride = false;

  s.player.vx = 0;
  s.player.vy = 0;
  s.player.speed = 0;
  s.player.angularVelocity = 0;
  s.player.gait = 'idle';
  s.player.posture = 'standing';
  s.player.strideAmplitude = 0;
  s.player.bodyLean = 0;
  s.player.lateralLean = 0;

  // Prefer stepping out clearly beside the car (1.25 tiles laterally) so 3rd-person camera isn't blocked by the roof
  const rightX = -Math.sin(s.car.heading);
  const rightY = Math.cos(s.car.heading);
  const sideCandidates: ReadonlyArray<[number, number]> = [
    [s.car.x - rightX * 1.25, s.car.y - rightY * 1.25],
    [s.car.x + rightX * 1.25, s.car.y + rightY * 1.25],
  ];
  let placed = false;
  for (const [cx, cy] of sideCandidates) {
    const tx = Math.round(cx);
    const ty = Math.round(cy);
    if (
      s.world.isTileEscapable(tx, ty, s.lockedDoors) &&
      !s.world.isInteriorTile(tx, ty)
    ) {
      s.player.x = cx;
      s.player.y = cy;
      s.player.tileX = tx;
      s.player.tileY = ty;
      placed = true;
      break;
    }
  }

  const offsets: ReadonlyArray<[number, number]> = [
    [0, -1],
    [0, 1],
    [-1, 0],
    [1, 0],
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ];
  if (!placed) {
    for (const [dx, dy] of offsets) {
      const tx = s.car.tileX + dx;
      const ty = s.car.tileY + dy;
      if (
        s.world.isTileEscapable(tx, ty, s.lockedDoors) &&
        !s.world.isInteriorTile(tx, ty)
      ) {
        s.player.x = tx;
        s.player.y = ty;
        s.player.tileX = tx;
        s.player.tileY = ty;
        placed = true;
        break;
      }
    }
  }
  if (!placed) {
    const safe = s.world.findNearestSafeOutdoorTile(s.car.tileX, s.car.tileY);
    s.player.x = safe.tx;
    s.player.y = safe.ty;
    s.player.tileX = safe.tx;
    s.player.tileY = safe.ty;
  }

  recomputeVisibility(s);
  pushLog(s, 'Você estacionou e saiu do carro.');
  return true;
}

export function toggleCar(s: EngineMutableState): boolean {
  return s.car.inCar ? exitCar(s) : enterCar(s);
}

/**
 * Toggles the driver seatbelt inside the car. Fastened seatbelt mitigates ~70% of crash trauma.
 */
export function toggleCarSeatbelt(s: EngineMutableState): boolean {
  if (s.status === 'dead' || !s.car.inCar) {
    return false;
  }
  s.car.seatbeltFastened = !s.car.seatbeltFastened;
  emitWorldFeedback(s, 
    'info',
    s.car.seatbeltFastened ? '🔒' : '⚠',
    s.car.seatbeltFastened ? 'Cinto colocado' : 'Sem cinto',
    s.car.x,
    s.car.y,
    1.3,
  );
  pushLog(s, 
    s.car.seatbeltFastened
      ? 'Cinto de segurança colocado.'
      : 'Você retirou o cinto de segurança.',
  );
  return true;
}

export function syncCarHeadlightsAuto(s: EngineMutableState): void {
  if (!s.car.inCar) {
    s.car.headlightsOn = false;
    s.headlightsManualOverride = false;
    return;
  }
  if (!s.headlightsManualOverride) {
    s.car.headlightsOn = isDuskOrNight(s);
  }
}

export function toggleCarHeadlights(s: EngineMutableState): void {
  if (
    s.status === 'dead' ||
    s.activeEvent !== null ||
    s.activeDialogue !== null ||
    !s.car.inCar
  ) {
    return;
  }
  s.car.headlightsOn = !s.car.headlightsOn;
  s.headlightsManualOverride = true;
  emitWorldFeedback(s, 
    'headlights',
    '💡',
    s.car.headlightsOn ? 'Faróis ON' : 'Faróis OFF',
    s.car.x,
    s.car.y,
    1.5,
  );
  pushLog(s, s.car.headlightsOn ? 'Faróis do carro ligados.' : 'Faróis do carro desligados.');
}

export function honkCarHorn(s: EngineMutableState): void {
  if (
    s.status === 'dead' ||
    s.activeEvent !== null ||
    s.activeDialogue !== null ||
    !s.car.inCar
  ) {
    return;
  }
  const hornOnCooldown = s.car.hornTimer > 0;
  const newlyStartledIds: string[] = [];
  if (!hornOnCooldown) {
    for (const npcSnap of s.npcManager.getSnapshots()) {
      if (
        npcSnap.activity === 'at_home' ||
        npcSnap.activity === 'talking' ||
        (npcSnap.alertTimer ?? 0) > 0
      ) {
        continue;
      }
      if (Math.hypot(npcSnap.x - s.car.x, npcSnap.y - s.car.y) <= 8.5) {
        newlyStartledIds.push(npcSnap.id);
      }
    }
  }

  s.car.hornTimer = 1.0;
  const alerted = s.npcManager.reactToCarHorn(s.car.x, s.car.y, 8.5);
  if (newlyStartledIds.length > 0) {
    const city = getCityAtTile(s.car.tileX, s.car.tileY);
    for (const npcId of newlyStartledIds) {
      const entry = s.npcManager.getNpcById(npcId);
      if (!entry) continue;
      let rel = s.npcMemories.get(entry.persona.id);
      if (!rel) {
        rel = createInitialRelationship(
          entry.persona,
          s.clock.day,
          s.clock.elapsedMinutes,
          city.name,
        );
        s.npcMemories.set(entry.persona.id, rel);
      }
      applyAffinityDelta(rel, -4);
      pushNpcMemory(rel, {
        day: s.clock.day,
        kind: 'horn_startled',
        summary: 'Buzinou alto perto de mim na rua!',
      });
      rel.lastMetDay = s.clock.day;
      rel.lastMetMinute = Math.round(s.clock.elapsedMinutes);
      s.relationshipsDirty = true;
    }
  }
  emitWorldFeedback(s, 'horn', '🔊', 'Buzina!', s.car.x, s.car.y, 1.4);
  pushLog(s, 
    alerted > 0
      ? 'Bip-bip! Pedestres próximos ouviram a buzina e abriram espaço.'
      : 'Bip-bip! Você buzinou o carro.',
  );
}

export function advanceVehicleMovement(
  s: EngineMutableState,
  effectiveDt: number,
  realDt: number,
  checkPermadeath: (allowHospitalRescue: boolean) => void,
): void {
  const isActive =
    s.player.path.length > 0 ||
    s.car.controlMode === 'manual' ||
    Math.abs(s.car.speed) > 0.01 ||
    Math.abs(s.car.lateralVelocity) > 0.01 ||
    Math.abs(s.car.angularVelocity) > 0.01 ||
    Math.abs(s.car.yawSpinVelocity ?? 0) > 0.01 ||
    Math.abs(s.car.pitch) > 0.005 ||
    Math.abs(s.car.roll) > 0.005 ||
    Math.abs(s.car.steeringAngle) > 0.005;

  if (!isActive) {
    s.car.brakeLightsOn = false;
    s.car.reverseLightsOn = false;
    return;
  }

  const prevTileX = s.car.tileX;
  const prevTileY = s.car.tileY;
  const hadFuel = s.carFuel > 0;

  let controlInput = createNeutralVehicleInput();
  if (s.car.controlMode === 'autopilot') {
    if (s.player.path.length > 0) {
      // Dynamic road obstacle reroute on next 6 waypoints
      const blocked = getBlockedRoadTileKeys(s);
      const lookCount = Math.min(6, s.player.path.length);
      let pathBlocked = false;
      for (let i = 0; i < lookCount; i += 1) {
        const wp = s.player.path[i]!;
        if (blocked.has(tileKey(wp.tx, wp.ty))) {
          pathBlocked = true;
          break;
        }
      }
      if (pathBlocked) {
        const finalGoal = s.player.path[s.player.path.length - 1]!;
        const reroute = findCarPath(
          (x, y) => s.world.getTile(x, y),
          blocked,
          { tx: s.car.tileX, ty: s.car.tileY },
          finalGoal,
        );
        s.player.path = reroute;
      }
    }

    if (s.player.path.length > 0) {
      const auto = computeAutopilotInput(s.car, s.player.path, s.world, {
        traffic: s.trafficManager.getDynamicColliders(),
        pedestrians: s.npcManager.getOutdoorPositions(s.world),
      });
      controlInput = auto.input;
    } else if (Math.abs(s.car.speed) > 0.05) {
      // Handbrake hold brings both forward and reverse monotonically to 0 without gear overshoot
      controlInput = { throttle: 0, brake: 0, steer: 0, handbrake: true };
    }
  } else {
    controlInput = s.vehicleInput;
  }

  const hadHealth = s.carHealth > 0;
  const prevTier = getCarQualityTier(s.carHealth);
  const cond = getCarConditionModifiers(s.carHealth);
  if (s.carCollisionCooldown > 0) {
    s.carCollisionCooldown = Math.max(0, s.carCollisionCooldown - realDt);
  }

  const vehicleTier = getVehicleTierDef(s.vehicleTierId);
  const stepRes = stepVehiclePhysics(s.car, effectiveDt, {
    world: s.world,
    weather: s.weather,
    hasFuel: s.devInfiniteFuel || s.carFuel > 0,
    carHealth: s.carHealth,
    input: controlInput,
    maxForwardSpeedOverride:
      s.car.controlMode === 'autopilot'
        ? VEHICLE_AUTOPILOT_CRUISE_SPEED + vehicleTier.topSpeedBonus * 0.5
        : vehicleTier.topSpeedBonus > 0
          ? VEHICLE_MAX_FORWARD_SPEED + vehicleTier.topSpeedBonus
          : undefined,
    dynamicVehicles: s.trafficManager.getDynamicColliders(),
    brokenPropIds: s.brokenPropIds,
    simSeconds: s.simElapsedSec,
    vehicleTier: {
      id: vehicleTier.id,
      mass: vehicleTier.mass,
      wheelbase: vehicleTier.wheelbase,
      accelRate: vehicleTier.accelRate,
      brakeDecel: vehicleTier.brakeDecel,
      gripMult: vehicleTier.gripMult,
      steerRate: vehicleTier.steerRate,
    },
  });

  // Epoch 11B: Transient curb-hop transition feedback & hard-curb cargo jolt (zero hull damage < 8.0 tiles/s)
  if (stepRes.curbBumpSpeed && stepRes.curbBumpSpeed > 0) {
    s.car.curbBumpSpeed = stepRes.curbBumpSpeed;
    s.car.curbBumpSeq = (s.car.curbBumpSeq ?? 0) + 1;
    if (stepRes.curbBumpSpeed >= 8.0 && s.carHealth > 0) {
      const curbDmg = Math.min(2, Math.round((stepRes.curbBumpSpeed - 7.0) * 0.5 * 10) / 10);
      if (curbDmg > 0) {
        applyDirectionalZoneDamage(s.car.damageZones, 'front', curbDmg);
        s.carHealth = computeZoneWeightedHealth(s.car.damageZones);
      }
    }
    if (s.activeDelivery && s.activeDelivery.pickedUp && stepRes.curbBumpSpeed > 4.5) {
      const curIntegrity = s.activeDelivery.cargoIntegrity ?? 100;
      const loss = s.activeDelivery.fragile ? 1.5 : 0.5;
      const nextIntegrity = Math.max(0, Math.round((curIntegrity - loss) * 10) / 10);
      s.activeDelivery.cargoIntegrity = nextIntegrity;
      if (nextIntegrity < 85) {
        s.activeDelivery.damagedDuringTrip = true;
      }
      s.nextCargoJoltSeq += 1;
      s.lastCargoJolt = {
        loss,
        integrity: nextIntegrity,
        seq: s.nextCargoJoltSeq,
      };
      emitWorldFeedback(s, 'info', '!', `Carga -${loss}%`, s.car.x, s.car.y, 1.5);
    }
  }

  // Apply real rigid-body momentum transfer, pushout & damage to struck traffic vehicles
  if (stepRes.trafficImpulses) {
    for (const imp of stepRes.trafficImpulses) {
      s.trafficManager.applyCollisionImpulse(imp.id, imp.dvx, imp.dvy, imp.dOmega, {
        pushX: imp.pushX,
        pushY: imp.pushY,
        damage: imp.damage,
        zone: imp.zone,
        world: s.world,
      });
    }
  }

  // Persist newly knocked-down / broken deformable urban props
  if (stepRes.brokenProps) {
    for (const bp of stepRes.brokenProps) {
      if (!s.brokenPropIds.has(bp.id)) {
        s.brokenPropIds.add(bp.id);
        s.brokenProps.set(bp.id, {
          ...bp,
          brokenAtMinute: s.clock.elapsedMinutes,
        });
        const label = getBrokenPropLabel(bp.kind);
        emitWorldFeedback(s, 'info', bp.kind === 'fire_hydrant' ? '💦' : '💥', label, bp.tx, bp.ty, 1.8);
        pushLog(s, label);
      }
    }
  }

  // Unbuckled driving reminder
  if (
    !s.car.seatbeltFastened &&
    Math.abs(s.car.speed) > 2.5 &&
    s.unbuckledWarnCooldown <= 0
  ) {
    s.unbuckledWarnCooldown = 25;
    pushLog(s, 'Aviso: você está dirigindo sem cinto de segurança (tecla B).');
  }

  // Sync player position & facing to car
  s.player.x = s.car.x;
  s.player.y = s.car.y;
  s.player.tileX = s.car.tileX;
  s.player.tileY = s.car.tileY;
  s.player.vx = s.car.vx;
  s.player.vy = s.car.vy;
  s.player.speed = Math.abs(s.car.speed);
  s.player.facingAngle = s.car.heading;
  s.player.lookAngle = s.car.heading;
  s.player.angularVelocity = s.car.angularVelocity;
  s.player.facingX = Math.cos(s.car.heading);
  s.player.facingY = Math.sin(s.car.heading);
  s.player.facingDir = s.car.facingDir;
  s.player.gait = 'seated';

  // Continuous fuel deduction scaled by car condition, tier & driving skill
  const fuelMult =
    cond.fuelConsumptionMult *
    vehicleTier.fuelEfficiency *
    getDrivingFuelMultiplier(s.skills.driving.level);
  if (stepRes.distanceTraveled > 0) {
    s.lifeProgressStats.carTilesDriven =
      Math.round((s.lifeProgressStats.carTilesDriven + stepRes.distanceTraveled) * 100) / 100;
    gainSkillXp(s, 'driving', stepRes.distanceTraveled * 0.6);
    advanceDailyObjective(s, 'drive_tiles', stepRes.distanceTraveled);
  }
  if (s.devInfiniteFuel) {
    s.carFuel = MAX_CAR_FUEL;
  } else if (stepRes.distanceTraveled > 0 && s.carFuel > 0) {
    s.carFuel = Math.max(
      0,
      Math.round((s.carFuel - stepRes.distanceTraveled * CAR_FUEL_PER_TILE * fuelMult) * 100) /
        100,
    );
    if (hadFuel && s.carFuel <= 0) {
      s.player.path = [];
      pushLog(s, 
        'O combustível acabou! Abasteça no Posto Sol ou use o galão de emergência.',
      );
    }
  }

  // Urban speeding fine (> 9.8 tiles/s inside city streets, cooldown scales with Driving Lv.4+)
  const speedingCooldown = 180 + getDrivingFineCooldownBonusMinutes(s.skills.driving.level);
  if (
    Math.abs(s.car.speed) > 9.8 &&
    s.clock.elapsedMinutes - s.lastSpeedingFineMinute >= speedingCooldown
  ) {
    const cityNow = getCityContainingTile(s.car.tileX, s.car.tileY);
    if (cityNow !== null) {
      s.lastSpeedingFineMinute = s.clock.elapsedMinutes;
      s.unpaidFines += 30;
      emitWorldFeedback(s, 'info', '🚨', 'Multa +$30', s.car.x, s.car.y, 1.9);
      pushLog(s, 'Radar urbano: excesso de velocidade na cidade (+$30 de multa).');
    }
  }

  // Car health: directional zone collision damage, ALL feedback events & occupant crash trauma
  if (stepRes.collided && s.carCollisionCooldown <= 0) {
    const evList = stepRes.events && stepRes.events.length > 0 ? stepRes.events : [];
    let primaryEv = evList[0];
    for (const ev of evList) {
      if (!primaryEv || ev.impactSpeed > primaryEv.impactSpeed) {
        primaryEv = ev;
      }
    }
    const mat = primaryEv?.material ?? 'rigid_structure';
    const zone = primaryEv?.zone ?? 'front';
    const dmg =
      Math.round(
        computeCollisionDamage(stepRes.impactSpeed, mat) * vehicleTier.armorFactor * 100,
      ) / 100;
    if (dmg > 0) {
      applyDirectionalZoneDamage(s.car.damageZones, zone, dmg);
      s.carHealth = computeZoneWeightedHealth(s.car.damageZones);
      s.carCollisionCooldown = CAR_COLLISION_COOLDOWN_SECONDS;
      if (s.activeDelivery && s.activeDelivery.pickedUp) {
        const curIntegrity = s.activeDelivery.cargoIntegrity ?? 100;
        const loss = Math.round(dmg * (s.activeDelivery.fragile ? 2.5 : 1.0) * 10) / 10;
        const nextIntegrity = Math.max(0, Math.round((curIntegrity - loss) * 10) / 10);
        s.activeDelivery.cargoIntegrity = nextIntegrity;
        if (nextIntegrity < 85) {
          s.activeDelivery.damagedDuringTrip = true;
        }
        if (loss > 0) {
          s.nextCargoJoltSeq += 1;
          s.lastCargoJolt = {
            loss,
            integrity: nextIntegrity,
            seq: s.nextCargoJoltSeq,
          };
        }
      }

      const significantEvs = evList.filter((ev) => ev === primaryEv || ev.impactSpeed >= 1.0);
      const toEmit = significantEvs.length > 0 ? significantEvs : primaryEv ? [primaryEv] : [];
      for (const ev of toEmit) {
        s.collisionEvents.push({
          id: s.nextCollisionEventId++,
          x: ev.impactX,
          y: ev.impactY,
          normalX: ev.normalX,
          normalY: ev.normalY,
          magnitude: ev.impactSpeed,
          material: ev.material,
          zone: ev.zone,
          brokenPropKind: ev.brokenProp?.kind,
          hitTraffic: Boolean(ev.hitTrafficId),
          ttl: 0.65,
          relVx: ev.relVx,
          relVy: ev.relVy,
          impulseMagnitude: ev.impulseMagnitude,
          isParkedVehicle: ev.isParkedVehicle,
          glassBroken: ev.glassBroken,
          sparkCount: ev.sparkCount,
        });
      }
      if (toEmit.length === 0) {
        s.collisionEvents.push({
          id: s.nextCollisionEventId++,
          x: s.car.x,
          y: s.car.y,
          normalX: 0,
          normalY: -1,
          magnitude: stepRes.impactSpeed,
          material: mat,
          zone,
          ttl: 0.65,
        });
      }

      const zoneLabel = getCarDamageZoneLabel(zone);
      emitWorldFeedback(s, 
        'info',
        '💥',
        `-${Math.round(dmg)}% (${zoneLabel})`,
        s.car.x,
        s.car.y,
        1.6,
      );
      pushLog(s, 
        `Batida (${zoneLabel}) — dano ${Math.round(dmg)}%, condição: ${getCarQualityLabel(getCarQualityTier(s.carHealth))}.`,
      );

      // Occupant physical crash trauma on rigid/vehicle impacts, mitigated by seatbelt
      const trauma =
        mat !== 'deformable_prop'
          ? computeOccupantCrashTrauma(stepRes.impactSpeed, s.car.seatbeltFastened)
          : { healthLoss: 0, injuryKind: null, injurySeverity: 1 as const, dazeSeconds: 0 };
      if (trauma.healthLoss > 0) {
        s.lastHealthLossSource = 'car_crash';
        s.player.needs.health = Math.max(0, s.player.needs.health - trauma.healthLoss);
        s.crashDazeTimer = Math.max(s.crashDazeTimer, trauma.dazeSeconds);
        if (trauma.injuryKind) {
          addPlayerInjury(s, trauma.injuryKind, trauma.injurySeverity);
        }
        pushLog(s, 
          s.car.seatbeltFastened
            ? `O cinto protegeu você na batida (-${trauma.healthLoss} saúde).`
            : `Impacto sem cinto! Você se feriu (-${trauma.healthLoss} saúde).`,
        );
        checkPermadeath(true);
      }
    }
  }

  // Pedestrian hit check (active outdoor NPCs, with wall check, drag & light hood/windshield dent)
  if (Math.abs(s.car.speed) >= 1.6) {
    const hitRes = s.npcManager.applyVehiclePedestrianHit(
      s.car.x,
      s.car.y,
      s.car.vx,
      s.car.vy,
      s.car.speed,
      s.world,
    );
    if (hitRes) {
      const hitSpeed = Math.abs(s.car.speed);
      const hitZone: 'front' | 'rear' = s.car.speed >= 0 ? 'front' : 'rear';
      // Subtle drag + light hood/rear dent on pedestrian impact
      s.car.speed *= 0.92;
      s.car.vx *= 0.92;
      s.car.vy *= 0.92;
      applyDirectionalZoneDamage(s.car.damageZones, hitZone, Math.min(4, hitSpeed * 0.4));
      s.carHealth = computeZoneWeightedHealth(s.car.damageZones);

      s.unpaidFines += PEDESTRIAN_HIT_FINE;
      s.collisionEvents.push({
        id: s.nextCollisionEventId++,
        x: hitRes.x,
        y: hitRes.y,
        normalX: -Math.cos(s.car.heading) * (s.car.speed >= 0 ? 1 : -1),
        normalY: -Math.sin(s.car.heading) * (s.car.speed >= 0 ? 1 : -1),
        magnitude: hitSpeed,
        material: 'deformable_prop',
        zone: hitZone,
        hitPedestrian: true,
        glassBroken: hitSpeed >= 6.5,
        impulseMagnitude: hitSpeed * vehicleTier.mass * 0.35,
        ttl: 0.65,
      });
      const cityNow = getCityAtTile(s.player.tileX, s.player.tileY);
      const allResidents = s.npcManager.getPopulationCensus(s.world).residents;
      const recordHitMemory = (personaId: string, kind: 'assaulted' | 'witnessed_assault', delta: number, summary: string) => {
        const persona = allResidents.find((r) => r.persona.id === personaId)?.persona;
        if (!persona) return;
        let rec = s.npcMemories.get(persona.id);
        if (!rec) {
          rec = createInitialRelationship(persona, s.clock.day, s.clock.elapsedMinutes, cityNow.name);
          s.npcMemories.set(persona.id, rec);
        }
        applyAffinityDelta(rec, delta);
        rec.lastMetDay = s.clock.day;
        rec.lastMetMinute = Math.round(s.clock.elapsedMinutes);
        pushNpcMemory(rec, { day: s.clock.day, kind, summary });
        s.relationshipsDirty = true;
      };
      recordHitMemory(
        hitRes.target.personaId,
        'assaulted',
        -60,
        `Foi atropelado por você no Dia ${s.clock.day}.`,
      );
      for (const w of hitRes.witnesses) {
        recordHitMemory(
          w.personaId,
          'witnessed_assault',
          -35,
          `Testemunhou um atropelamento de ${hitRes.target.name} no Dia ${s.clock.day}.`,
        );
      }
      emitWorldFeedback(s, 'health', '🚨', `Multa +$${PEDESTRIAN_HIT_FINE}`, hitRes.x, hitRes.y, 2.0);
      pushLog(s, 
        `Atropelamento! ${hitRes.target.name} foi atingido${hitRes.incapacitated ? ' gravemente' : ''}. Multa de trânsito: +$${PEDESTRIAN_HIT_FINE}.`,
      );
    }
  }

  if (s.carHealth > 0 && (stepRes.distanceTraveled > 0 || controlInput.handbrake)) {
    const wear = computeDrivingWear(
      stepRes.distanceTraveled,
      s.car.surface,
      s.weather.kind,
      controlInput.handbrake,
      effectiveDt,
      Math.abs(s.car.speed),
    );
    if (wear > 0) {
      distributeWearAcrossZones(s.car.damageZones, wear);
      s.carHealth = computeZoneWeightedHealth(s.car.damageZones);
    }
  }

  const nextTier = getCarQualityTier(s.carHealth);
  if (hadHealth && s.carHealth <= 0) {
    s.player.path = [];
    emitWorldFeedback(s, 'info', '🔧', 'Carro quebrado!', s.car.x, s.car.y, 2.0);
    pushLog(s, 
      'O carro quebrou! Use o reparo de emergência ou conserte no posto para voltar a dirigir.',
    );
  } else if (nextTier !== prevTier && (nextTier === 'desgastado' || nextTier === 'critico')) {
    pushLog(s, 
      `Qualidade do carro caiu para ${getCarQualityLabel(nextTier)} (${Math.round(s.carHealth)}%).`,
    );
  }

  const tileChanged = s.car.tileX !== prevTileX || s.car.tileY !== prevTileY;
  if (tileChanged) {
    s.player.stepsTaken += 1;
  }

  const angleChanged =
    Math.abs(wrapAngle(s.player.facingAngle - s.lastVisibilityFacingAngle)) > 0.14;
  if (tileChanged || angleChanged) {
    s.lastVisibilityFacingAngle = s.player.facingAngle;
    recomputeVisibility(s);
  }
  if (tileChanged) {
    s.npcManager.syncNearbyResidents(
      s.world,
      s.player.tileX,
      s.player.tileY,
      s.clock.hour + s.clock.minute / 60,
      { day: s.clock.day, weather: s.weather },
    );
  }
}
