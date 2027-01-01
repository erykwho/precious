export const CORE_VERSION = '0.2.0';

export function createBootstrapInfo(): { name: string; version: string } {
  return {
    name: 'Precious',
    version: CORE_VERSION,
  };
}

export * from './rng/prng.js';
export * from './world/types.js';
export * from './world/houseBlueprint.js';
export * from './world/commercialInteriors.js';
export * from './world/houseCatalog.js';
export * from './world/crosswalks.js';
export {
  buildCanonicalCrosswalks,
  buildCanonicalStopLines,
  findCrosswalkAtTile,
  buildCrosswalkTileLookup,
  type CrosswalkZone,
  type StopLine,
  type CanonicalStopLine,
} from './world/crosswalks.js';
export * from './world/fixedWorld.js';
export {
  getCanonicalCrosswalks,
  getCanonicalStopLines,
} from './world/fixedWorld.js';
export * from './world/streetscape.js';
export * from './world/chunkGenerator.js';
export * from './world/interiorStations.js';
export * from './vision/visibility.js';
export * from './pathfinding/astar.js';
export * from './pathfinding/carNav.js';
export * from './physics/colliders.js';
export * from './physics/collision.js';
export * from './physics/carCondition.js';
export * from './physics/vehiclePhysics.js';
export * from './physics/locomotion.js';
export * from './clock/clock.js';
export * from './weather/weatherSystem.js';
export * from './weather/exposureAndCosts.js';
export * from './entities/appearance.js';
export * from './entities/types.js';
export * from './health/hospital.js';
export * from './health/injuries.js';
export * from './inventory/items.js';
export * from './npcs/personas.js';
export * from './npcs/population.js';
export * from './npcs/relationships.js';
export * from './npcs/dialogue.js';
export * from './npcs/schedule.js';
export * from './npcs/socialGroups.js';
export * from './npcs/npcManager.js';
export * from './traffic/trafficBypassAndClearance.js';
export * from './traffic/trafficManager.js';
export * from './events/types.js';
export * from './events/randomEvents.js';
export * from './progression/milestones.js';
export * from './progression/skills.js';
export * from './progression/contracts.js';
export * from './progression/upgrades.js';
export * from './storage/types.js';
export * from './simulation/worldInteractions.js';
export * from './simulation/vehicleSimulation.js';
export * from './simulation/engine.js';
