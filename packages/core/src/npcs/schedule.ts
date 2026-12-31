import { hashCoords, hashSeed } from '../rng/prng.js';
import type { WeatherKind } from '../weather/weatherSystem.js';
import { WorldMap } from '../world/chunkGenerator.js';
import { getCityAtTile } from '../world/fixedWorld.js';
import {
  BuildingStationCatalog,
  InteriorStation,
  NpcActivity,
  NpcBuildingRole,
  NpcCarriedProp,
  getBuildingStationCatalog,
} from '../world/interiorStations.js';
import {
  BuildingFootprint,
  BuildingKind,
  CardinalFacing,
  CityId,
  CommercialBuildingKind,
  FurnitureKind,
  RoomKind,
  TileCoord,
  isResidentialBuildingKind,
} from '../world/types.js';
import type { CityPopulationCensus, ResidentRecord } from './population.js';

export type { NpcActivity, NpcBuildingRole, NpcCarriedProp };

export type MacroSchedulePhase =
  | 'home_sleep'
  | 'home_morning'
  | 'commute_to_work'
  | 'working_shift'
  | 'lunch_break'
  | 'shopping'
  | 'plaza_social'
  | 'home_evening'
  | 'weather_shelter';

export interface VenueOperatingHours {
  openHour: number;
  closeHour: number;
  is24h?: boolean;
}

export const VENUE_OPERATING_HOURS: Readonly<Record<CommercialBuildingKind, VenueOperatingHours>> = {
  clinic: { openHour: 0, closeHour: 24, is24h: true },
  gas_station: { openHour: 0, closeHour: 24, is24h: true },
  bakery: { openHour: 6, closeHour: 19 },
  cafe: { openHour: 7, closeHour: 21.5 },
  market_building: { openHour: 7, closeHour: 21.5 },
  work_building: { openHour: 7.5, closeHour: 18.5 },
  office_plaza: { openHour: 7.5, closeHour: 18.5 },
  civic_hall: { openHour: 7.5, closeHour: 18.5 },
  bookstore: { openHour: 8, closeHour: 19 },
};

export function normalizeHourOfDay(hour: number): number {
  if (!Number.isFinite(hour)) {
    return 10;
  }
  return ((hour % 24) + 24) % 24;
}

export function isVenueOpenAtHour(kind: BuildingKind, hour: number): boolean {
  if (isResidentialBuildingKind(kind)) {
    return false;
  }
  const hours = VENUE_OPERATING_HOURS[kind as CommercialBuildingKind];
  if (!hours) {
    return false;
  }
  if (hours.is24h) {
    return true;
  }
  const h = normalizeHourOfDay(hour);
  return h >= hours.openHour && h < hours.closeHour;
}

export function isShiftActiveAtHour(
  startHour: number,
  endHour: number,
  hour: number,
  lunchBreak?: { start: number; end: number },
): boolean {
  const h = normalizeHourOfDay(hour);
  if (lunchBreak && h >= lunchBreak.start && h < lunchBreak.end) {
    return false;
  }
  if (startHour < endHour) {
    return h >= startHour && h < endHour;
  }
  // Overnight wrap (e.g., 19:00 -> 07:00)
  return h >= startHour || h < endHour;
}

export type VenueShiftKind = 'day_primary' | 'day_secondary' | 'evening' | 'night';

export interface VenueStaffShiftAssignment {
  residentId: string;
  buildingId: string;
  buildingKind: CommercialBuildingKind;
  buildingName: string;
  cityId: CityId;
  shift: VenueShiftKind;
  startHour: number;
  endHour: number;
  lunchBreak?: { start: number; end: number };
  station: InteriorStation;
}

export interface ResidentHomeAssignment {
  residentId: string;
  homeBuildingId: string;
  isVisitableHome: boolean;
  sleepStation: InteriorStation;
  morningStation: InteriorStation;
  eveningStation: InteriorStation;
}

export interface MacroScheduleIndex {
  catalogByBuilding: Map<string, BuildingStationCatalog>;
  workerShiftsByResident: Map<string, VenueStaffShiftAssignment>;
  workerShiftsByBuilding: Map<string, VenueStaffShiftAssignment[]>;
  homeAssignmentByResident: Map<string, ResidentHomeAssignment>;
  buildingsById: Map<string, BuildingFootprint>;
  commercialByCity: Record<CityId, BuildingFootprint[]>;
  allCommercialBuildings: BuildingFootprint[];
}

export interface ResidentScheduleSlot {
  phase: MacroSchedulePhase;
  buildingId: string | null;
  buildingKind: BuildingKind | null;
  roomKind: RoomKind | null;
  roleInBuilding: NpcBuildingRole | null;
  stationPropKind: FurnitureKind | null;
  stationPropId: string | null;
  activity: NpcActivity;
  doorTile: TileCoord | null;
  targetTile: TileCoord;
  facingAngle: number;
  seated: boolean;
  seatFacing?: CardinalFacing;
  carriedProp: NpcCarriedProp;
  isIndoors: boolean;
  targetLabel?: string;
}

const SCHEDULE_OCCUPATION_RULES: ReadonlyArray<{
  keywords: ReadonlyArray<string>;
  kinds: ReadonlyArray<CommercialBuildingKind>;
}> = [
  { keywords: ['médic', 'enferm', 'farmac', 'dentist', 'psicól', 'fisiot', 'saúde'], kinds: ['clinic'] },
  { keywords: ['padeir', 'confeit', 'pão', 'boleir'], kinds: ['bakery'] },
  { keywords: ['barist', 'garç', 'café', 'chef', 'cozinh', 'restaur'], kinds: ['cafe', 'bakery'] },
  { keywords: ['livrei', 'bibliot', 'editor', 'escritor', 'prof', 'histori'], kinds: ['bookstore'] },
  { keywords: ['comerc', 'vend', 'caix', 'estoq', 'mercad', 'atendent'], kinds: ['market_building'] },
  {
    keywords: ['frentist', 'mecân', 'motorist', 'posto', 'combust', 'entreg', 'logíst', 'taxist', 'caminh'],
    kinds: ['gas_station'],
  },
  {
    keywords: ['advog', 'contab', 'analist', 'engen', 'gerent', 'dev', 'adm', 'arquit', 'financ', 'corre', 'design'],
    kinds: ['work_building', 'office_plaza', 'civic_hall'],
  },
];

function occupationMatchesVenueKind(occupation: string, kind: CommercialBuildingKind): boolean {
  const lower = occupation.toLowerCase();
  for (const rule of SCHEDULE_OCCUPATION_RULES) {
    if (rule.kinds.includes(kind) && rule.keywords.some((kw) => lower.includes(kw))) {
      return true;
    }
  }
  return false;
}

function resolveBuildingCityId(b: BuildingFootprint): CityId {
  return (
    b.cityId ??
    getCityAtTile(Math.floor((b.minTx + b.maxTx) / 2), Math.floor((b.minTy + b.maxTy) / 2)).id
  );
}

export function buildMacroScheduleIndex(
  world: WorldMap,
  census: CityPopulationCensus,
  seedHash: number,
): MacroScheduleIndex {
  const fixed = world.getFixedWorldData();
  const catalogByBuilding = new Map<string, BuildingStationCatalog>();
  const buildingsById = new Map<string, BuildingFootprint>();
  const commercialByCity: Record<CityId, BuildingFootprint[]> = {
    vila_aurora: [],
    porto_sol: [],
    serra_verde: [],
  };
  const allCommercialBuildings: BuildingFootprint[] = [];

  for (const b of fixed.buildings) {
    buildingsById.set(b.id, b);
    const catalog = getBuildingStationCatalog(world, b.id);
    if (catalog) {
      catalogByBuilding.set(b.id, catalog);
    }
    if (!isResidentialBuildingKind(b.kind)) {
      const cityId = resolveBuildingCityId(b);
      commercialByCity[cityId].push(b);
      allCommercialBuildings.push(b);
    }
  }

  for (const cityId of ['vila_aurora', 'porto_sol', 'serra_verde'] as const) {
    commercialByCity[cityId].sort((a, b) => a.id.localeCompare(b.id));
  }
  allCommercialBuildings.sort((a, b) => a.id.localeCompare(b.id));

  const workerShiftsByResident = new Map<string, VenueStaffShiftAssignment>();
  const workerShiftsByBuilding = new Map<string, VenueStaffShiftAssignment[]>();

  const pickWorkerForVenue = (
    cityResidents: ReadonlyArray<ResidentRecord>,
    venue: BuildingFootprint,
    shiftTag: string,
  ): ResidentRecord | null => {
    const venueKind = venue.kind as CommercialBuildingKind;
    const matched: ResidentRecord[] = [];
    const fallback: ResidentRecord[] = [];

    for (const r of cityResidents) {
      if (workerShiftsByResident.has(r.residentId)) {
        continue;
      }
      if (occupationMatchesVenueKind(r.persona.occupation, venueKind)) {
        matched.push(r);
      } else {
        fallback.push(r);
      }
    }

    const pool = matched.length > 0 ? matched : fallback;
    if (pool.length === 0) {
      return null;
    }
    const idx = hashSeed(`${seedHash}:staff:${venue.id}:${shiftTag}`) % pool.length;
    return pool[idx]!;
  };

  for (const venue of allCommercialBuildings) {
    const catalog = catalogByBuilding.get(venue.id);
    if (!catalog || catalog.workerStations.length === 0) {
      continue;
    }
    const venueKind = venue.kind as CommercialBuildingKind;
    const hours = VENUE_OPERATING_HOURS[venueKind];
    const cityId = resolveBuildingCityId(venue);
    const cityResidents = census.byCity[cityId];
    const shifts: VenueStaffShiftAssignment[] = [];

    const primaryStation = catalog.workerStations[0]!;
    const secondaryStation = catalog.workerStations[1] ?? null;

    // 1. Day primary shift: ALWAYS active across 08:30, 12:30, 16:00 (and open hours up to 19:00)
    const primaryResident = pickWorkerForVenue(cityResidents, venue, 'day_primary');
    if (primaryResident) {
      const assignment: VenueStaffShiftAssignment = {
        residentId: primaryResident.residentId,
        buildingId: venue.id,
        buildingKind: venueKind,
        buildingName: venue.name,
        cityId,
        shift: 'day_primary',
        startHour: hours.is24h ? 7 : hours.openHour,
        endHour: hours.is24h ? 19 : Math.min(hours.closeHour, 19),
        station: primaryStation,
      };
      workerShiftsByResident.set(primaryResident.residentId, assignment);
      shifts.push(assignment);
    }

    // 2. Day secondary shift (when venue has >= 2 distinct worker stations): staggered lunch 12:00..13:00
    if (secondaryStation) {
      const secondaryResident = pickWorkerForVenue(cityResidents, venue, 'day_secondary');
      if (secondaryResident) {
        const assignment: VenueStaffShiftAssignment = {
          residentId: secondaryResident.residentId,
          buildingId: venue.id,
          buildingKind: venueKind,
          buildingName: venue.name,
          cityId,
          shift: 'day_secondary',
          startHour: 8,
          endHour: 17,
          lunchBreak: { start: 12, end: 13 },
          station: secondaryStation,
        };
        workerShiftsByResident.set(secondaryResident.residentId, assignment);
        shifts.push(assignment);
      }
    }

    // 3. Evening shift for venues open past 19:00 (cafe, market_building)
    if (!hours.is24h && hours.closeHour > 19) {
      const eveningResident = pickWorkerForVenue(cityResidents, venue, 'evening');
      if (eveningResident) {
        const assignment: VenueStaffShiftAssignment = {
          residentId: eveningResident.residentId,
          buildingId: venue.id,
          buildingKind: venueKind,
          buildingName: venue.name,
          cityId,
          shift: 'evening',
          startHour: 14,
          endHour: hours.closeHour,
          station: secondaryStation ?? primaryStation,
        };
        workerShiftsByResident.set(eveningResident.residentId, assignment);
        shifts.push(assignment);
      }
    }

    // 4. Night shift for 24h venues (clinic, gas_station)
    if (hours.is24h) {
      const nightResident = pickWorkerForVenue(cityResidents, venue, 'night');
      if (nightResident) {
        const assignment: VenueStaffShiftAssignment = {
          residentId: nightResident.residentId,
          buildingId: venue.id,
          buildingKind: venueKind,
          buildingName: venue.name,
          cityId,
          shift: 'night',
          startHour: 19,
          endHour: 7,
          station: primaryStation,
        };
        workerShiftsByResident.set(nightResident.residentId, assignment);
        shifts.push(assignment);
      }
    }

    workerShiftsByBuilding.set(venue.id, shifts);
  }

  // Assign deterministic home room stations for all 980 census residents
  const homeAssignmentByResident = new Map<string, ResidentHomeAssignment>();
  for (const resident of census.residents) {
    const homeCatalog = catalogByBuilding.get(resident.homeBuildingId);
    if (!homeCatalog || homeCatalog.residentStations.length === 0) {
      continue;
    }
    const rStations = homeCatalog.residentStations;
    const sleepCandidates = rStations.filter((s) => s.role === 'resident_sleep');
    const kitchenCandidates = rStations.filter((s) => s.role === 'resident_kitchen');
    const livingCandidates = rStations.filter((s) => s.role === 'resident_living');

    const slotOffset = resident.householdSlot % rStations.length;
    const fallbackStation = rStations[slotOffset] ?? rStations[0]!;

    const sleepStation =
      resident.householdSlot === 0
        ? (sleepCandidates[0] ?? fallbackStation)
        : (rStations[(resident.householdSlot + 0) % rStations.length] ?? sleepCandidates[0] ?? fallbackStation);
    const morningStation =
      kitchenCandidates[resident.householdSlot % Math.max(1, kitchenCandidates.length)] ??
      fallbackStation;
    const eveningStation =
      livingCandidates[resident.householdSlot % Math.max(1, livingCandidates.length)] ??
      fallbackStation;

    homeAssignmentByResident.set(resident.residentId, {
      residentId: resident.residentId,
      homeBuildingId: resident.homeBuildingId,
      isVisitableHome: !homeCatalog.isFrontDoorLocked,
      sleepStation,
      morningStation,
      eveningStation,
    });
  }

  return {
    catalogByBuilding,
    workerShiftsByResident,
    workerShiftsByBuilding,
    homeAssignmentByResident,
    buildingsById,
    commercialByCity,
    allCommercialBuildings,
  };
}

function pickCustomerVenueAndStation(
  resident: ResidentRecord,
  hour: number,
  roll: number,
  index: MacroScheduleIndex,
): { venue: BuildingFootprint; station: InteriorStation } | null {
  const cityVenues = index.commercialByCity[resident.cityId];
  const openVenues = cityVenues.filter((v) => isVenueOpenAtHour(v.kind, hour));
  if (openVenues.length === 0) {
    return null;
  }

  let preferredKinds: ReadonlyArray<BuildingKind> | null = null;
  if (hour >= 7 && hour < 10.5) {
    preferredKinds = ['bakery', 'cafe', 'market_building'];
  } else if (hour >= 11.5 && hour < 14.5) {
    preferredKinds = ['cafe', 'bakery', 'market_building', 'civic_hall'];
  } else if (hour >= 14.5 && hour < 18.5) {
    preferredKinds = ['market_building', 'bookstore', 'office_plaza', 'cafe', 'civic_hall', 'gas_station'];
  } else if (hour >= 18.5 && hour < 21.5) {
    preferredKinds = ['cafe', 'market_building'];
  }

  let pool = openVenues;
  if (preferredKinds) {
    const preferred = openVenues.filter((v) => preferredKinds.includes(v.kind));
    if (preferred.length > 0 && roll % 100 < 75) {
      pool = preferred;
    }
  }

  const venue = pool[roll % pool.length]!;
  const catalog = index.catalogByBuilding.get(venue.id);
  if (!catalog || catalog.customerStations.length === 0) {
    return null;
  }
  const station = catalog.customerStations[(roll >>> 3) % catalog.customerStations.length]!;
  return { venue, station };
}

export function evaluateResidentMacroSchedule(
  resident: ResidentRecord,
  day: number,
  hour: number,
  weather: WeatherKind,
  index: MacroScheduleIndex,
  seedHash: number,
): ResidentScheduleSlot {
  const h = normalizeHourOfDay(hour);
  const safeDay = Number.isFinite(day) ? Math.max(1, Math.floor(day)) : 1;
  const twoHourBlock = Math.floor(h / 2);
  const roll = hashCoords(
    seedHash ^ 0x73c1,
    resident.censusIndex * 31 + safeDay * 13,
    twoHourBlock * 17 + resident.householdSlot * 7,
  );
  const pct = roll % 100;

  // Rule 1: Active commercial/civic work shift (ALWAYS indoors, NEVER cancelled by rain/storm!)
  const shift = index.workerShiftsByResident.get(resident.residentId);
  if (shift && isShiftActiveAtHour(shift.startHour, shift.endHour, h, shift.lunchBreak)) {
    const venue = index.buildingsById.get(shift.buildingId);
    return {
      phase: 'working_shift',
      buildingId: shift.buildingId,
      buildingKind: shift.buildingKind,
      roomKind: shift.station.roomKind,
      roleInBuilding: 'worker',
      stationPropKind: shift.station.propKind ?? null,
      stationPropId: shift.station.propId ?? null,
      activity: shift.station.activity,
      doorTile: venue ? { ...venue.doorTile } : null,
      targetTile: { tx: shift.station.tx, ty: shift.station.ty },
      facingAngle: shift.station.facingAngle,
      seated: shift.station.seated,
      seatFacing: shift.station.seatFacing,
      carriedProp: shift.station.carriedProp,
      isIndoors: true,
      targetLabel: shift.buildingName,
    };
  }

  const home = index.homeAssignmentByResident.get(resident.residentId);
  const homeBuilding = index.buildingsById.get(resident.homeBuildingId);

  const makeHomeSlot = (
    phase: MacroSchedulePhase,
    station: InteriorStation | undefined,
    activityOverride?: NpcActivity,
  ): ResidentScheduleSlot => {
    const act = activityOverride ?? station?.activity ?? 'home_routine';
    const isSleep = act === 'sleeping';
    return {
      phase,
      buildingId: resident.homeBuildingId,
      buildingKind: homeBuilding?.kind ?? 'neighbor_house',
      roomKind: station?.roomKind ?? 'living_room',
      roleInBuilding: 'resident',
      stationPropKind: station?.propKind ?? null,
      stationPropId: station?.propId ?? null,
      activity: act,
      doorTile: { ...resident.homeDoorTile },
      targetTile: station
        ? { tx: station.tx, ty: station.ty }
        : { tx: resident.homeDoorTile.tx, ty: resident.homeDoorTile.ty - 1 },
      facingAngle: station?.facingAngle ?? Math.PI * 0.5,
      seated: !isSleep && Boolean(station?.seated),
      seatFacing: !isSleep ? station?.seatFacing : undefined,
      carriedProp: isSleep ? 'none' : (station?.carriedProp ?? 'none'),
      isIndoors: true,
      targetLabel: homeBuilding?.name ?? 'Residência',
    };
  };

  // Rule 2: Night sleep (21:45..06:15 staggered by ±20m, ALWAYS sleeping by 22:15..05:45)
  const sleepOffsetHours = ((resident.censusIndex % 5) - 2) * 0.1; // -0.2..+0.2h
  const sleepStart = 21.85 + sleepOffsetHours; // 21.65..22.05 (always asleep by 22:30!)
  const wakeHour = 6.15 + sleepOffsetHours; // 5.95..6.35
  if (h >= sleepStart || h < wakeHour) {
    return makeHomeSlot('home_sleep', home?.sleepStation, 'sleeping');
  }

  // Rule 3: Morning home routine (wake..07:30)
  if (h < 7.5) {
    return makeHomeSlot('home_morning', home?.morningStation);
  }

  // Rule 4: Rain/storm weather shelter for non-workers (zero calm outdoor lingering in storms)
  if (weather === 'rain' || weather === 'storm') {
    if (h >= 8 && h < 19 && pct < 32) {
      const cust = pickCustomerVenueAndStation(resident, h, roll >>> 2, index);
      if (cust) {
        return {
          phase: 'shopping',
          buildingId: cust.venue.id,
          buildingKind: cust.venue.kind,
          roomKind: cust.station.roomKind,
          roleInBuilding: 'customer',
          stationPropKind: cust.station.propKind ?? null,
          stationPropId: cust.station.propId ?? null,
          activity: cust.station.activity,
          doorTile: { ...cust.venue.doorTile },
          targetTile: { tx: cust.station.tx, ty: cust.station.ty },
          facingAngle: cust.station.facingAngle,
          seated: cust.station.seated,
          seatFacing: cust.station.seatFacing,
          carriedProp: cust.station.carriedProp,
          isIndoors: true,
          targetLabel: cust.venue.name,
        };
      }
    }
    return makeHomeSlot('weather_shelter', home?.eveningStation, 'home_routine');
  }

  // Rule 5: Daytime (07:30..18:30) non-workers
  if (h < 18.5) {
    if (pct < 38) {
      const cust = pickCustomerVenueAndStation(resident, h, roll >>> 2, index);
      if (cust) {
        const isLunch = h >= 11.5 && h < 14;
        return {
          phase: isLunch ? 'lunch_break' : 'shopping',
          buildingId: cust.venue.id,
          buildingKind: cust.venue.kind,
          roomKind: cust.station.roomKind,
          roleInBuilding: 'customer',
          stationPropKind: cust.station.propKind ?? null,
          stationPropId: cust.station.propId ?? null,
          activity: cust.station.activity,
          doorTile: { ...cust.venue.doorTile },
          targetTile: { tx: cust.station.tx, ty: cust.station.ty },
          facingAngle: cust.station.facingAngle,
          seated: cust.station.seated,
          seatFacing: cust.station.seatFacing,
          carriedProp: cust.station.carriedProp,
          isIndoors: true,
          targetLabel: cust.venue.name,
        };
      }
    }
    if (pct < 56) {
      const station = h < 11 ? home?.morningStation : home?.eveningStation;
      return makeHomeSlot(h < 11 ? 'home_morning' : 'home_evening', station);
    }
    return {
      phase: h >= 11.5 && h < 14 ? 'lunch_break' : 'plaza_social',
      buildingId: null,
      buildingKind: null,
      roomKind: null,
      roleInBuilding: null,
      stationPropKind: null,
      stationPropId: null,
      activity: pct % 2 === 0 ? 'plaza_social' : 'walking',
      doorTile: { ...resident.homeDoorTile },
      targetTile: { ...resident.homeDoorTile },
      facingAngle: Math.PI * 0.5,
      seated: false,
      carriedProp: 'none',
      isIndoors: false,
    };
  }

  // Rule 6: Evening (18:30..sleepStart) non-workers: cafes/strolls early, shifting indoors to home
  if (h < 20.5 && pct < 25) {
    const cust = pickCustomerVenueAndStation(resident, h, roll >>> 2, index);
    if (cust) {
      return {
        phase: 'shopping',
        buildingId: cust.venue.id,
        buildingKind: cust.venue.kind,
        roomKind: cust.station.roomKind,
        roleInBuilding: 'customer',
        stationPropKind: cust.station.propKind ?? null,
        stationPropId: cust.station.propId ?? null,
        activity: cust.station.activity,
        doorTile: { ...cust.venue.doorTile },
        targetTile: { tx: cust.station.tx, ty: cust.station.ty },
        facingAngle: cust.station.facingAngle,
        seated: cust.station.seated,
        seatFacing: cust.station.seatFacing,
        carriedProp: cust.station.carriedProp,
        isIndoors: true,
        targetLabel: cust.venue.name,
      };
    }
  }
  if (h < 20.25 && pct >= 70) {
    return {
      phase: 'plaza_social',
      buildingId: null,
      buildingKind: null,
      roomKind: null,
      roleInBuilding: null,
      stationPropKind: null,
      stationPropId: null,
      activity: 'walking',
      doorTile: { ...resident.homeDoorTile },
      targetTile: { ...resident.homeDoorTile },
      facingAngle: Math.PI * 0.5,
      seated: false,
      carriedProp: 'none',
      isIndoors: false,
    };
  }

  return makeHomeSlot('home_evening', home?.eveningStation);
}
