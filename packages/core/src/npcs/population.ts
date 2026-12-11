import { getCityAtTile } from '../world/fixedWorld.js';
import { BuildingFootprint, CityId, TileCoord } from '../world/types.js';
import { NPC_PERSONAS, NpcPersona, getResidentPersona } from './personas.js';

/**
 * Target resident counts per city (each strictly within 200–500 inhabitants; 980 total).
 */
export const CITY_POPULATION_TARGETS: Readonly<Record<CityId, number>> = {
  vila_aurora: 260,
  porto_sol: 420,
  serra_verde: 300,
};

const CITY_ORDER: ReadonlyArray<CityId> = ['vila_aurora', 'porto_sol', 'serra_verde'];

export interface ResidentRecord {
  residentId: string;
  censusIndex: number;
  persona: NpcPersona;
  cityId: CityId;
  homeBuildingId: string;
  homeDoorTile: TileCoord;
  householdSlot: number;
}

export interface CityPopulationCensus {
  residents: ResidentRecord[];
  byCity: Record<CityId, ResidentRecord[]>;
  byId: Map<string, ResidentRecord>;
  totalByCity: Record<CityId, number>;
}

interface PendingResidentSlot {
  residentId: string;
  cityId: CityId;
  homeBuildingId: string;
  homeDoorTile: TileCoord;
  householdSlot: number;
}

/**
 * Builds the deterministic world population census across the 3 cities
 * (Vila Aurora: 260, Porto Sol: 420, Serra Verde: 300; total: 980).
 *
 * - Distributes residents round-robin across each city's `neighbor_house` footprints
 *   (slot 0 uses legacy ID `'resident:${house.id}'`, slot 1+ uses `'resident:${house.id}#${slot}'`).
 * - Distributes all 100 curated `NPC_PERSONAS` (`npc_001`..`npc_100`) across slot-0
 *   residents of the 3 cities first so familiar named neighbors remain discoverable.
 * - Assigns deterministic procedural personas (`npc_0101`+) to remaining residents.
 * - Zero `Math.random()`.
 */
export function buildCityPopulationCensus(
  seedHash: number,
  buildings: ReadonlyArray<BuildingFootprint>,
): CityPopulationCensus {
  const housesByCity: Record<CityId, BuildingFootprint[]> = {
    vila_aurora: [],
    porto_sol: [],
    serra_verde: [],
  };

  for (const b of buildings) {
    if (b.kind !== 'neighbor_house') {
      continue;
    }
    const cityId: CityId = b.cityId ?? getCityAtTile(b.doorTile.tx, b.doorTile.ty).id;
    housesByCity[cityId].push(b);
  }

  for (const cityId of CITY_ORDER) {
    housesByCity[cityId].sort((a, b) => {
      if (a.minTy !== b.minTy) return a.minTy - b.minTy;
      if (a.minTx !== b.minTx) return a.minTx - b.minTx;
      return a.id.localeCompare(b.id);
    });
  }

  // Generate raw household slots per city, round-robin across each city's neighbor houses
  const slotZeroByCity: Record<CityId, PendingResidentSlot[]> = {
    vila_aurora: [],
    porto_sol: [],
    serra_verde: [],
  };
  const extraSlotsByCity: Record<CityId, PendingResidentSlot[]> = {
    vila_aurora: [],
    porto_sol: [],
    serra_verde: [],
  };

  for (const cityId of CITY_ORDER) {
    const houses = housesByCity[cityId];
    const target = CITY_POPULATION_TARGETS[cityId];
    if (houses.length === 0 || target <= 0) {
      continue;
    }

    for (let i = 0; i < target; i += 1) {
      const house = houses[i % houses.length]!;
      const householdSlot = Math.floor(i / houses.length);
      const residentId =
        householdSlot === 0 ? `resident:${house.id}` : `resident:${house.id}#${householdSlot}`;
      const slot: PendingResidentSlot = {
        residentId,
        cityId,
        homeBuildingId: house.id,
        homeDoorTile: { tx: house.doorTile.tx, ty: house.doorTile.ty },
        householdSlot,
      };
      if (householdSlot === 0) {
        slotZeroByCity[cityId].push(slot);
      } else {
        extraSlotsByCity[cityId].push(slot);
      }
    }
  }

  // Interleave slot-0 residents across the 3 cities so all 100 curated NPC_PERSONAS
  // are distributed evenly across Vila Aurora, Porto Sol, and Serra Verde.
  const orderedSlots: PendingResidentSlot[] = [];
  const cursors: Record<CityId, number> = { vila_aurora: 0, porto_sol: 0, serra_verde: 0 };
  let addedAny = true;
  while (addedAny) {
    addedAny = false;
    for (const cityId of CITY_ORDER) {
      const list = slotZeroByCity[cityId];
      const idx = cursors[cityId];
      if (idx < list.length) {
        orderedSlots.push(list[idx]!);
        cursors[cityId] = idx + 1;
        addedAny = true;
      }
    }
  }

  // Append remaining household members (slot >= 1) in deterministic city order
  for (const cityId of CITY_ORDER) {
    for (const slot of extraSlotsByCity[cityId]) {
      orderedSlots.push(slot);
    }
  }

  // Deterministic seed-based permutation of the 100 curated persona indices
  // so different seeds vary which neighbor lives in which house while keeping
  // all 100 curated personas present exactly once across the first 100 residents.
  const curatedCount = Math.min(NPC_PERSONAS.length, orderedSlots.length);
  const curatedOrder: number[] = [];
  for (let i = 0; i < curatedCount; i += 1) {
    curatedOrder.push(i);
  }
  const offset =
    curatedCount > 0 ? ((seedHash % curatedCount) + curatedCount) % curatedCount : 0;

  const residents: ResidentRecord[] = [];
  const byCity: Record<CityId, ResidentRecord[]> = {
    vila_aurora: [],
    porto_sol: [],
    serra_verde: [],
  };
  const byId = new Map<string, ResidentRecord>();

  for (let i = 0; i < orderedSlots.length; i += 1) {
    const slot = orderedSlots[i]!;
    const personaIndex =
      i < curatedCount ? curatedOrder[(i + offset) % curatedCount]! : i;
    const persona = getResidentPersona(seedHash, personaIndex);

    const record: ResidentRecord = {
      residentId: slot.residentId,
      censusIndex: i,
      persona,
      cityId: slot.cityId,
      homeBuildingId: slot.homeBuildingId,
      homeDoorTile: slot.homeDoorTile,
      householdSlot: slot.householdSlot,
    };
    residents.push(record);
    byCity[slot.cityId].push(record);
    byId.set(record.residentId, record);
  }

  return {
    residents,
    byCity,
    byId,
    totalByCity: {
      vila_aurora: byCity.vila_aurora.length,
      porto_sol: byCity.porto_sol.length,
      serra_verde: byCity.serra_verde.length,
    },
  };
}
