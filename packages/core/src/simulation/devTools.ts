import {
  MINUTES_PER_DAY,
  STARTING_MINUTE_OF_DAY,
  advanceClock,
  createClock,
  formatClockTime,
} from '../clock/clock.js';
import { computeAgedAppearance } from '../entities/appearance.js';
import { NpcRelationshipMemory } from '../npcs/relationships.js';
import {
  clampCarHealth,
  createDefaultCarDamageZones,
  syncCarLightDamageFlags,
} from '../physics/carCondition.js';
import { isVehicleBlockedTile } from '../physics/collision.js';
import { createNeutralVehicleInput, tileKindToVehicleSurface } from '../physics/vehiclePhysics.js';
import { VEHICLE_TIERS, VehicleTierId } from '../progression/upgrades.js';
import {
  MAX_WEATHER_DURATION_MINUTES,
  WEATHER_KINDS,
  WEATHER_LABELS,
  WeatherKind,
  stepWeather,
} from '../weather/weatherSystem.js';
import { FIXED_CITIES, getCityContainingTile, isInsideFixedWorld } from '../world/fixedWorld.js';
import { PLAYER_HOME_FOOTPRINT, PLAYER_HOME_ID } from '../world/houseBlueprint.js';
import { CityId, TileCoord, isInteriorFloorTile } from '../world/types.js';
import { evaluateMilestones } from './economyAndProgression.js';
import {
  DEV_TELEPORT_LABELS,
  DEV_TELEPORT_TARGETS,
  DevNeedKey,
  DevTeleportTarget,
  EngineMutableState,
  clampNeed,
  formatBrInteger,
  pushLog,
  recomputeVisibility,
} from './engineState.js';
import { syncCarHeadlightsAuto } from './vehicleSimulation.js';
import { MAX_CAR_FUEL } from './worldInteractions.js';

export { DEV_TELEPORT_LABELS, DEV_TELEPORT_TARGETS };
export type { DevNeedKey, DevTeleportTarget };

export function findNearestSafeOutdoorTileInCity(s: EngineMutableState, 
  tx: number,
  ty: number,
  targetCityId: CityId,
): TileCoord {
  const isSafeInCity = (x: number, y: number): boolean =>
    s.world.isTileEscapable(x, y) &&
    !s.world.isInteriorTile(x, y) &&
    !isInteriorFloorTile(s.world.getTile(x, y)) &&
    getCityContainingTile(x, y)?.id === targetCityId;

  if (isSafeInCity(tx, ty)) {
    return { tx, ty };
  }

  const maxRadius = 24;
  for (let r = 1; r <= maxRadius; r += 1) {
    for (let dx = -r; dx <= r; dx += 1) {
      const nx = tx + dx;
      const topY = ty - r;
      if (isSafeInCity(nx, topY)) {
        return { tx: nx, ty: topY };
      }
      const botY = ty + r;
      if (isSafeInCity(nx, botY)) {
        return { tx: nx, ty: botY };
      }
    }
    for (let dy = -r + 1; dy <= r - 1; dy += 1) {
      const ny = ty + dy;
      const leftX = tx - r;
      if (isSafeInCity(leftX, ny)) {
        return { tx: leftX, ty: ny };
      }
      const rightX = tx + r;
      if (isSafeInCity(rightX, ny)) {
        return { tx: rightX, ty: ny };
      }
    }
  }

  return s.world.findNearestSafeOutdoorTile(tx, ty);
}

/**
 * Developer mode helper: adds a finite positive amount of money while alive (INV-BIZ-01, INV-BIZ-04).
 */
export function devAddMoney(
  s: EngineMutableState,
  amount: number,
  getRelationships: () => NpcRelationshipMemory[],
): boolean {
  if (s.status === 'dead' || !Number.isFinite(amount) || amount <= 0) {
    return false;
  }
  const safeAmount = Math.min(amount, 1_000_000_000);
  s.player.needs.money = Math.min(
    Number.MAX_SAFE_INTEGER,
    Math.max(0, s.player.needs.money + safeAmount),
  );
  pushLog(s, `[DEV] +$${formatBrInteger(safeAmount)} adicionados.`);
  evaluateMilestones(s, true, getRelationships());
  return true;
}

/**
 * Developer mode helper: sets health, energy, or hunger clamped to [0, 100] while alive (INV-BIZ-01, INV-BIZ-04).
 */
export function devSetNeed(
  s: EngineMutableState,
  need: DevNeedKey,
  value: number,
  checkPermadeath: (allowHospitalRescue?: boolean) => void,
): boolean {
  if (s.status === 'dead' || !Number.isFinite(value)) {
    return false;
  }
  if (need !== 'health' && need !== 'energy' && need !== 'hunger') {
    return false;
  }
  const clamped = clampNeed(value);
  s.player.needs[need] = clamped;
  if (need === 'health' && clamped <= 0) {
    checkPermadeath(false);
  }
  return true;
}

/**
 * Developer mode helper: toggles infinite car fuel while alive (INV-BIZ-04, INV-BIZ-09).
 * Enabling immediately refills the tank to 100% and disables fuel deduction while driving.
 */
export function devSetInfiniteFuel(s: EngineMutableState, enabled: boolean): boolean {
  if (s.status === 'dead') {
    return false;
  }
  const next = Boolean(enabled);
  s.devInfiniteFuel = next;
  if (next) {
    s.carFuel = MAX_CAR_FUEL;
  }
  pushLog(s, 
    next
      ? '[DEV] Combustível infinito ativado (tanque cheio).'
      : '[DEV] Combustível infinito desativado.',
  );
  return true;
}

/**
 * Developer mode helper: sets car health clamped to [0, 100] while alive (INV-BIZ-04, INV-BIZ-15).
 */
export function devSetCarHealth(s: EngineMutableState, value: number): boolean {
  if (s.status === 'dead' || !Number.isFinite(value)) {
    return false;
  }
  s.carHealth = clampCarHealth(value);
  s.car.damageZones = createDefaultCarDamageZones(s.carHealth);
  syncCarLightDamageFlags(s.car);
  return true;
}

/**
 * Developer mode helper: switches active vehicle tier (and unlocks ownership) while alive (INV-BIZ-04).
 */
export function devSetVehicleTier(s: EngineMutableState, tierId: VehicleTierId): boolean {
  if (s.status === 'dead') {
    return false;
  }
  const tier = VEHICLE_TIERS.find((t) => t.id === tierId);
  if (!tier) {
    return false;
  }
  if (!s.ownedVehicleTiers.includes(tierId)) {
    s.ownedVehicleTiers.push(tierId);
  }
  s.vehicleTierId = tierId;
  pushLog(s, `[DEV] Veículo ajustado para ${tier.name}.`);
  return true;
}

/**
 * Developer mode helper: sets time of day clamped to [00:00, 23:59] without rewinding
 * elapsedMinutes below 0 or breaking the calendar (INV-SIM-02, INV-BIZ-04).
 * Preserves the active weather so QA time-of-day toggles do not overwrite forced weather.
 */
export function devSetTimeOfDay(s: EngineMutableState, hour: number, minute = 0): boolean {
  if (s.status === 'dead' || !Number.isFinite(hour) || !Number.isFinite(minute)) {
    return false;
  }
  const clampedHour = Math.max(0, Math.min(23, Math.floor(hour)));
  const clampedMinute = Math.max(0, Math.min(59, Math.floor(minute)));
  const targetMinuteOfDay = clampedHour * 60 + clampedMinute;
  const currentDayStartElapsed = (s.clock.day - 1) * MINUTES_PER_DAY - STARTING_MINUTE_OF_DAY;
  const sameDayElapsed = currentDayStartElapsed + targetMinuteOfDay;
  const nextElapsed = sameDayElapsed >= 0 ? sameDayElapsed : sameDayElapsed + MINUTES_PER_DAY;

  s.clock = createClock(nextElapsed);
  s.weather = {
    ...s.weather,
    nextChangeMinute: s.clock.elapsedMinutes + MAX_WEATHER_DURATION_MINUTES,
  };
  s.player.appearance = computeAgedAppearance(s.basePlayerAppearance, s.clock.ageYears);
  syncCarHeadlightsAuto(s);
  const fractionalHour = s.clock.hour + s.clock.minute / 60;
  s.npcManager.syncNearbyResidents(
    s.world,
    s.player.tileX,
    s.player.tileY,
    fractionalHour,
    { day: s.clock.day, weather: s.weather, rehydrateForTimeJump: true },
  );
  s.trafficManager.syncTimeOfDayDensity(
    s.world,
    s.npcManager.getPopulationCensus(s.world).residents,
    s.player.x,
    s.player.y,
    s.car.x,
    s.car.y,
    fractionalHour,
    s.weather,
  );
  pushLog(s, `[DEV] Horário ajustado para ${formatClockTime(s.clock)} (Dia ${s.clock.day}).`);
  return true;
}

/**
 * Developer mode helper: deterministically advances the game clock forward by hours
 * (clamped to (0, 24]) and steps weather accordingly (INV-SIM-02, INV-BIZ-04, INV-BIZ-11).
 */
export function devAdvanceHour(
  s: EngineMutableState,
  hours: number,
  checkPermadeath: (allowHospitalRescue?: boolean) => void,
): boolean {
  if (s.status === 'dead' || !Number.isFinite(hours) || hours <= 0) {
    return false;
  }
  const safeHours = Math.min(24, hours);
  s.clock = advanceClock(s.clock, safeHours * 60);
  s.weather = stepWeather(s.world.seed, s.weather, s.clock.elapsedMinutes);
  s.player.appearance = computeAgedAppearance(s.basePlayerAppearance, s.clock.ageYears);
  syncCarHeadlightsAuto(s);
  const fractionalHour = s.clock.hour + s.clock.minute / 60;
  s.npcManager.syncNearbyResidents(
    s.world,
    s.player.tileX,
    s.player.tileY,
    fractionalHour,
    { day: s.clock.day, weather: s.weather, rehydrateForTimeJump: true },
  );
  s.trafficManager.syncTimeOfDayDensity(
    s.world,
    s.npcManager.getPopulationCensus(s.world).residents,
    s.player.x,
    s.player.y,
    s.car.x,
    s.car.y,
    fractionalHour,
    s.weather,
  );
  checkPermadeath();
  const label = Number.isInteger(safeHours) ? `${safeHours}h` : `${safeHours.toFixed(1)}h`;
  pushLog(s, 
    `[DEV] Tempo avançado +${label} (${formatClockTime(s.clock)}, Dia ${s.clock.day}).`,
  );
  return true;
}

/**
 * Developer mode helper: forces a valid WeatherKind with clamped intensity [0, 1]
 * and holds it for MAX_WEATHER_DURATION_MINUTES (INV-BIZ-04, INV-BIZ-11).
 */
export function devSetWeather(s: EngineMutableState, kind: WeatherKind, intensity?: number): boolean {
  if (s.status === 'dead' || !(WEATHER_KINDS as ReadonlyArray<string>).includes(kind)) {
    return false;
  }
  if (intensity !== undefined && !Number.isFinite(intensity)) {
    return false;
  }
  const defaultIntensity =
    kind === 'clear' ? 0 : kind === 'overcast' ? 0.35 : kind === 'rain' ? 0.7 : 0.95;
  const rawIntensity = intensity === undefined ? defaultIntensity : intensity;
  const clampedIntensity =
    kind === 'clear' ? 0 : Math.round(Math.max(0, Math.min(1, rawIntensity)) * 1000) / 1000;

  s.weather = {
    kind,
    intensity: clampedIntensity,
    nextChangeMinute: s.clock.elapsedMinutes + MAX_WEATHER_DURATION_MINUTES,
  };
  s.npcManager.syncNearbyResidents(
    s.world,
    s.player.tileX,
    s.player.tileY,
    s.clock.hour + s.clock.minute / 60,
    { day: s.clock.day, weather: s.weather, rehydrateForTimeJump: true },
  );
  pushLog(s, 
    `[DEV] Clima ajustado: ${WEATHER_LABELS[kind]} (${Math.round(clampedIntensity * 100)}%).`,
  );
  return true;
}

/**
 * Developer mode helper: safely teleports the player to validated coordinates for QA
 * without getting stuck inside walls, water, or obstacles (INV-BIZ-04, INV-BIZ-10).
 */
export function devTeleport(
  s: EngineMutableState,
  target: DevTeleportTarget,
  closeDialogue: () => void,
): boolean {
  if (
    s.status === 'dead' ||
    !(DEV_TELEPORT_TARGETS as ReadonlyArray<string>).includes(target)
  ) {
    return false;
  }

  if (s.activeDialogue) {
    closeDialogue();
  }
  s.activeMenu = null;
  s.activeShopKind = null;
  s.activeNotice = null;
  s.player.path = [];
  s.player.activeAction = null;
  s.player.pendingPoiId = null;
  s.player.pendingFurnitureId = null;
  s.player.pendingNpcId = null;
  s.player.pendingBoardCar = false;
  s.player.insidePoiId = null;
  s.playerMoveInput = { dx: 0, dy: 0, sprint: false };
  s.playerDesiredFacingAngle = null;
  s.playerLookTargetAngle = null;
  s.vehicleInput = createNeutralVehicleInput();

  const parkCarIfNeeded = (): void => {
    if (!s.car.inCar) {
      return;
    }
    s.car.inCar = false;
    s.car.controlMode = 'autopilot';
    s.car.speed = 0;
    s.car.vx = 0;
    s.car.vy = 0;
    s.car.lateralVelocity = 0;
    s.car.angularVelocity = 0;
    s.car.steeringAngle = 0;
    s.car.pitch = 0;
    s.car.roll = 0;
    s.car.brakeLightsOn = false;
    s.car.reverseLightsOn = false;
    s.car.headlightsOn = false;
    s.car.hornTimer = 0;
    s.car.seatbeltFastened = false;
    s.headlightsManualOverride = false;
  };

  const setPlayerOnFootAt = (x: number, y: number, tx: number, ty: number): void => {
    s.player.x = x;
    s.player.y = y;
    s.player.tileX = tx;
    s.player.tileY = ty;
    s.player.vx = 0;
    s.player.vy = 0;
    s.player.speed = 0;
    s.player.angularVelocity = 0;
    s.player.gait = 'idle';
    s.player.posture = 'standing';
    s.player.strideAmplitude = 0;
    s.player.bodyLean = 0;
    s.player.lateralLean = 0;
  };

  if (target === 'car') {
    const carTileValid =
      isInsideFixedWorld(s.car.tileX, s.car.tileY) &&
      !isVehicleBlockedTile(s.world, s.car.tileX, s.car.tileY);
    if (!carTileValid) {
      const rescuedCar = s.world.findNearestSafeRoadTile(s.car.tileX, s.car.tileY);
      s.car.x = rescuedCar.tx;
      s.car.y = rescuedCar.ty;
      s.car.tileX = rescuedCar.tx;
      s.car.tileY = rescuedCar.ty;
      s.car.surface = tileKindToVehicleSurface(
        s.world.getTile(rescuedCar.tx, rescuedCar.ty),
      );
    }

    if (s.car.inCar) {
      s.player.x = s.car.x;
      s.player.y = s.car.y;
      s.player.tileX = s.car.tileX;
      s.player.tileY = s.car.tileY;
    } else {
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
          setPlayerOnFootAt(cx, cy, tx, ty);
          placed = true;
          break;
        }
      }
      if (!placed) {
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
        for (const [dx, dy] of offsets) {
          const tx = s.car.tileX + dx;
          const ty = s.car.tileY + dy;
          if (
            s.world.isTileEscapable(tx, ty, s.lockedDoors) &&
            !s.world.isInteriorTile(tx, ty)
          ) {
            setPlayerOnFootAt(tx, ty, tx, ty);
            placed = true;
            break;
          }
        }
      }
      if (!placed) {
        const safe = s.world.findNearestSafeOutdoorTile(s.car.tileX, s.car.tileY);
        setPlayerOnFootAt(safe.tx, safe.ty, safe.tx, safe.ty);
      }
    }
  } else {
    parkCarIfNeeded();
    let dest: TileCoord;

    if (target === 'home_interior') {
      const preferred: TileCoord = { tx: 6, ty: 7 };
      if (
        s.world.isTileEscapable(preferred.tx, preferred.ty, s.lockedDoors) &&
        s.world.getBuildingAt(preferred.tx, preferred.ty)?.id === PLAYER_HOME_ID
      ) {
        dest = preferred;
      } else {
        let found: TileCoord | null = null;
        for (let ty = PLAYER_HOME_FOOTPRINT.minTy; ty <= PLAYER_HOME_FOOTPRINT.maxTy && !found; ty += 1) {
          for (let tx = PLAYER_HOME_FOOTPRINT.minTx; tx <= PLAYER_HOME_FOOTPRINT.maxTx; tx += 1) {
            if (
              s.world.isTileEscapable(tx, ty, s.lockedDoors) &&
              s.world.getBuildingAt(tx, ty)?.id === PLAYER_HOME_ID
            ) {
              found = { tx, ty };
              break;
            }
          }
        }
        dest =
          found ??
          s.world.findNearestSafeOutdoorTile(
            PLAYER_HOME_FOOTPRINT.doorTile.tx,
            PLAYER_HOME_FOOTPRINT.doorTile.ty,
          );
      }
    } else if (target === 'home_outside') {
      const door = PLAYER_HOME_FOOTPRINT.doorTile;
      dest = s.world.isTileEscapable(door.tx, door.ty, s.lockedDoors)
        ? { tx: door.tx, ty: door.ty }
        : s.world.findNearestSafeOutdoorTile(door.tx, door.ty);
    } else {
      const fixed = s.world.getFixedWorldData();
      const destStop = fixed.streetProps.find(
        (p) => p.kind === 'bus_stop' && p.cityId === target,
      );
      const city = FIXED_CITIES.find((c) => c.id === target);
      const baseTx = destStop?.tx ?? city?.centerTx ?? 6;
      const baseTy = destStop?.ty ?? city?.centerTy ?? 9;
      dest = findNearestSafeOutdoorTileInCity(s, baseTx, baseTy, target);
    }

    setPlayerOnFootAt(dest.tx, dest.ty, dest.tx, dest.ty);
  }

  recomputeVisibility(s);
  s.npcManager.syncNearbyResidents(
    s.world,
    s.player.tileX,
    s.player.tileY,
    s.clock.hour + s.clock.minute / 60,
    { day: s.clock.day, weather: s.weather, rehydrateForTimeJump: true },
  );
  s.trafficManager.seedInitialTraffic(
    s.world,
    s.npcManager.getPopulationCensus(s.world).residents,
    s.player.x,
    s.player.y,
    s.car.x,
    s.car.y,
    s.clock.hour + s.clock.minute / 60,
    s.weather,
  );
  pushLog(s, `[DEV] Teleporte: ${DEV_TELEPORT_LABELS[target]}.`);
  return true;
}
