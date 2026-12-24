import { describe, expect, it } from 'vitest';
import {
  GameEngine,
  SAVE_SCHEMA_VERSION,
  getFixedWorld,
} from '../src/index.js';

describe('Epoch 10 PR 10D — Deserializer seated posture & stale [DEV] log hygiene', () => {
  it('resets residual seated posture to standing when on foot away from any seat', () => {
    const base = new GameEngine({ seed: 'pr10d-seated-sidewalk', enableRandomEvents: false });
    const saved = base.serialize();
    expect(saved.schemaVersion).toBe(SAVE_SCHEMA_VERSION);
    expect(SAVE_SCHEMA_VERSION).toBe(1);

    // Sidewalk outside player_home (no bench/sofa/chair nearby)
    saved.inCar = false;
    saved.tileX = 6;
    saved.tileY = 10;
    saved.playerX = 6.5;
    saved.playerY = 10.5;
    saved.posture = 'seated';

    const loaded = GameEngine.deserialize(saved, { enableRandomEvents: false });
    expect(loaded.getSnapshot().player.posture).toBe('standing');
  });

  it('preserves seated posture when inside the car (inCar === true)', () => {
    const base = new GameEngine({ seed: 'pr10d-seated-car', enableRandomEvents: false });
    const saved = base.serialize();
    saved.inCar = true;
    saved.carTileX = 6;
    saved.carTileY = 12;
    saved.carX = 6.0;
    saved.carY = 12.0;
    saved.tileX = 6;
    saved.tileY = 12;
    saved.playerX = 6.0;
    saved.playerY = 12.0;
    saved.posture = 'seated';

    const loaded = GameEngine.deserialize(saved, { enableRandomEvents: false });
    expect(loaded.getSnapshot().car.inCar).toBe(true);
    expect(loaded.getSnapshot().player.posture).toBe('seated');
  });

  it('preserves lying posture on foot for hospital/bed recovery', () => {
    const base = new GameEngine({ seed: 'pr10d-lying-foot', enableRandomEvents: false });
    const saved = base.serialize();
    saved.inCar = false;
    saved.tileX = 6;
    saved.tileY = 9;
    saved.playerX = 6.0;
    saved.playerY = 9.0;
    saved.posture = 'lying';

    const loaded = GameEngine.deserialize(saved, { enableRandomEvents: false });
    expect(loaded.getSnapshot().player.posture).toBe('lying');
  });

  it('preserves seated posture when adjacent to a real indoor sofa or outdoor bench', () => {
    const base = new GameEngine({ seed: 'pr10d-seated-valid', enableRandomEvents: false });
    const fixed = getFixedWorld();

    // Indoor sofa in player_home at (4, 7); stand on adjacent walkable tile (5, 7)
    const sofa = fixed.furniture.find((f) => f.id === 'furniture:sofa:4,7');
    expect(sofa).toBeDefined();
    const savedSofa = base.serialize();
    savedSofa.inCar = false;
    savedSofa.tileX = 5;
    savedSofa.tileY = 7;
    savedSofa.playerX = 5.0;
    savedSofa.playerY = 7.0;
    savedSofa.posture = 'seated';

    const loadedSofa = GameEngine.deserialize(savedSofa, { enableRandomEvents: false });
    expect(loadedSofa.getSnapshot().player.posture).toBe('seated');

    // Outdoor park bench in Vila Aurora (28, 26); find an adjacent escapable tile within < 1.1 tiles
    const bench = fixed.streetProps.find((p) => p.kind === 'bench' && p.tx === 28 && p.ty === 26);
    expect(bench).toBeDefined();
    const savedBench = base.serialize();
    const adjCandidates: Array<[number, number]> = [
      [29, 26],
      [27, 26],
      [28, 27],
      [28, 25],
    ];
    const validAdj = adjCandidates.find(([tx, ty]) => base.world.isTileEscapable(tx, ty));
    expect(validAdj).toBeDefined();
    savedBench.inCar = false;
    savedBench.tileX = validAdj![0];
    savedBench.tileY = validAdj![1];
    savedBench.playerX = validAdj![0];
    savedBench.playerY = validAdj![1];
    savedBench.posture = 'seated';

    const loadedBench = GameEngine.deserialize(savedBench, { enableRandomEvents: false });
    expect(loadedBench.getSnapshot().player.posture).toBe('seated');
  });

  it('filters stale [DEV] log entries on deserialize while preserving gameplay logs', () => {
    const base = new GameEngine({ seed: 'pr10d-dev-log-filter', enableRandomEvents: false });
    const saved = base.serialize();
    saved.logs = [
      { id: 1, day: 1, time: '08:00', message: 'Bom dia em Vila Aurora.' },
      { id: 2, day: 1, time: '08:01', message: '[DEV] +$10.000 adicionados.' },
      { id: 3, day: 1, time: '08:02', message: '[DEV] Teleporte: Carro.' },
      { id: 4, day: 1, time: '08:03', message: 'Você abriu a porta.' },
    ];

    const loaded = GameEngine.deserialize(saved, { enableRandomEvents: false });
    const msgs = loaded.getSnapshot().logs.map((l) => l.message);
    expect(msgs).toEqual(['Bom dia em Vila Aurora.', 'Você abriu a porta.']);
  });
});
