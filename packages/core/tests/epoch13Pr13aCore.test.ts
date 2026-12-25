import { describe, expect, it } from 'vitest';
import {
  VEHICLE_EXTERIOR_WALL_BUFFER,
  WorldMap,
  formatContractStop,
  getFixedWorld,
  resolvePersonWorldCollision,
  resolveVehicleWorldCollision,
} from '../src/index.js';
import type { CarState } from '../src/entities/types.js';

function makeCar(x: number, y: number, heading = 0): CarState {
  return {
    x,
    y,
    vx: 0,
    vy: 0,
    speed: 0,
    heading,
    steeringAngle: 0,
    wheelSpinPhase: 0,
    pitch: 0,
    roll: 0,
    yawSpinVelocity: 0,
    inCar: true,
    parkedX: x,
    parkedY: y,
    parkedHeading: heading,
    headlightsOn: false,
    brakeLightsOn: false,
    reverseLightsOn: false,
    handbrakeActive: false,
    hornTimer: 0,
    seatbeltOn: true,
  };
}

describe('Epoch 13 PR 13A core helpers & collision buffer', () => {
  it('deduplicates embedded city names in formatContractStop for both paren and dot separators', () => {
    expect(formatContractStop('Centro Comercial Porto Sol', 'Porto Sol')).toBe(
      'Centro Comercial Porto Sol',
    );
    expect(formatContractStop('Centro Comercial Porto Sol', 'Porto Sol', 'dot')).toBe(
      'Centro Comercial Porto Sol',
    );
    expect(formatContractStop('Porto Sol', 'Porto Sol')).toBe('Porto Sol');
    expect(formatContractStop('Mercado da Esquina', 'Vila Aurora')).toBe(
      'Mercado da Esquina (Vila Aurora)',
    );
    expect(formatContractStop('Mercado da Esquina', 'Vila Aurora', 'dot')).toBe(
      'Mercado da Esquina · Vila Aurora',
    );
    expect(formatContractStop('Empório da Serra', '')).toBe('Empório da Serra');
    expect(formatContractStop('', 'Serra Verde')).toBe('Serra Verde');
    expect(formatContractStop('centro comercial porto sol', 'Porto Sol')).toBe(
      'centro comercial porto sol',
    );
  });

  it('adds 0.09-tile exterior wall buffer strictly for vehicles without blocking on-foot doors', () => {
    expect(VEHICLE_EXTERIOR_WALL_BUFFER).toBe(0.09);
    const fixed = getFixedWorld();
    const world = new WorldMap('epoch13-buffer');
    const home = fixed.buildings.find((b) => b.kind === 'player_home')!;
    expect(home).toBeDefined();

    // South exterior wall of player_home sits at y = 8.5 (north edge of door tile (6, 9)).
    // Heading = 0 aligns both axle circles parallel to the wall at y = 9.02, so the 0.09-tile
    // exterior buffer must push a compact_sedan (r = 0.46) to y >= 8.5 + 0.46 + 0.09 = 9.05.
    const testCar = makeCar(6.0, 9.02, 0);
    resolveVehicleWorldCollision(testCar, 6.0, 9.4, world, 0.016, new Set(), 'compact_sedan');
    expect(testCar.y).toBeGreaterThanOrEqual(8.5 + 0.46 + VEHICLE_EXTERIOR_WALL_BUFFER - 1e-3);

    // On-foot player approaching player_home door tile (6, 9) must stay closer than 9.05 and auto-open the door.
    const opened: string[] = [];
    const person = resolvePersonWorldCollision(world, 6.0, 8.76, 0, -0.5, {
      onAutoOpenDoor: (k) => opened.push(k),
    });
    expect(person.y).toBeLessThan(9.05);
    expect(opened.length).toBeGreaterThanOrEqual(1);
  });
});
