import { describe, expect, it } from 'vitest';
import { APP_VERSION, CHANGELOG_ENTRIES } from '../src/changelog/changelogData';
import { resolveTireParticleProfile } from '../src/engine3d/entitySync3d';
import {
  createCollisionDedupState,
  processCollisionFeedback,
  resetCollisionDedupState,
} from '../src/engine3d/rendererDiagnostics3d';
import { buildVehiclePrototype } from '../src/engine3d/vehicleGeometryBuilders3d';
import { VEHICLE_SPECS } from '../src/engine3d/vehicleSpecs3d';
import type { GameSnapshot } from '@precious/core';

describe('Epoch 11 PR 11B — LOD1 truck roof UVs, surface-keyed tire particles & curb rebound', () => {
  it('remaps BOTH LOD0 and LOD1 delivery_truck cargo top/end faces into [0.08, 0.48] while keeping side bands intact', () => {
    const proto = buildVehiclePrototype(VEHICLE_SPECS.delivery_truck);
    expect(proto.cargoBox).toBeDefined();
    expect(proto.lod1.cargo).toBeDefined();

    for (const [label, geo] of [
      ['LOD0', proto.cargoBox!],
      ['LOD1', proto.lod1.cargo!],
    ] as const) {
      const uv = geo.getAttribute('uv');
      expect(uv, `${label} cargo UV attribute`).toBeDefined();
      expect(uv.count, `${label} BoxGeometry vertex count`).toBe(24);
      // Faces 0 (+X), 1 (-X), 2 (+Y roof), 3 (-Y bottom) -> vertices 0..15 in clean white ribbed band (Float32Array precision)
      for (let vi = 0; vi < 16; vi += 1) {
        expect(uv.getY(vi), `${label} vi=${vi}`).toBeGreaterThanOrEqual(0.079);
        expect(uv.getY(vi), `${label} vi=${vi}`).toBeLessThanOrEqual(0.481);
      }
      // Side faces 4 (+Z), 5 (-Z) -> vertices 16..23 retain full [0, 1] UV range for navy/yellow stripe
      let minSideV = 1;
      let maxSideV = 0;
      for (let vi = 16; vi < 24; vi += 1) {
        minSideV = Math.min(minSideV, uv.getY(vi));
        maxSideV = Math.max(maxSideV, uv.getY(vi));
      }
      expect(minSideV).toBeCloseTo(0, 5);
      expect(maxSideV).toBeCloseTo(1, 5);
    }
  });

  it('selects tan dust, light grey smoke, and wet spray based on surface and roadWetness > 0.25', () => {
    const grassDry = resolveTireParticleProfile('grass', 0, false);
    expect(grassDry.kind).toBe('dust');
    expect(grassDry.colorHex).toBe(0xc2a882);

    const parkDry = resolveTireParticleProfile('park', 0, false);
    expect(parkDry.kind).toBe('dust');

    const roadDry = resolveTireParticleProfile('road', 0.15, false);
    expect(roadDry.kind).toBe('smoke');
    expect(roadDry.colorHex).toBe(0xd1d5db);

    const roadWet = resolveTireParticleProfile('road', 0.3, false);
    expect(roadWet.kind).toBe('spray');
    expect(roadWet.colorHex).toBe(0xd8ecff);

    const roadRain = resolveTireParticleProfile('road', 0, true);
    expect(roadRain.kind).toBe('spray');
  });

  it('dispatches onCurbBump exactly once per curbBumpSeq increment and resets cleanly', () => {
    const state = createCollisionDedupState();
    const bumped: number[] = [];
    const makeSnap = (curbBumpSeq: number, curbBumpSpeed: number): GameSnapshot =>
      ({
        collisionEvents: [],
        carHealth: 100,
        car: {
          x: 10,
          y: 12,
          speed: curbBumpSpeed,
          curbBumpSeq,
          curbBumpSpeed,
        },
      }) as unknown as GameSnapshot;

    processCollisionFeedback({
      state,
      snapshot: makeSnap(0, 0),
      onTrigger: () => undefined,
      onCurbBump: (_tx, _ty, spd) => bumped.push(spd),
    });
    expect(bumped).toEqual([]);

    processCollisionFeedback({
      state,
      snapshot: makeSnap(1, 4.2),
      onTrigger: () => undefined,
      onCurbBump: (_tx, _ty, spd) => bumped.push(spd),
    });
    processCollisionFeedback({
      state,
      snapshot: makeSnap(1, 4.2),
      onTrigger: () => undefined,
      onCurbBump: (_tx, _ty, spd) => bumped.push(spd),
    });
    expect(bumped).toEqual([4.2]);

    resetCollisionDedupState(state);
    expect(state.lastCurbBumpSeq).toBe(0);
  });

  it('ships v3.31.0 Pt-BR changelog entry describing PR 11B features', () => {
    expect(APP_VERSION).toBe('3.31.0');
    expect(CHANGELOG_ENTRIES[0]?.version).toBe('3.31.0');
    const text = `${CHANGELOG_ENTRIES[0]?.title ?? ''} ${(CHANGELOG_ENTRIES[0]?.highlights ?? []).join(' ')}`;
    expect(text).toContain('LOD1');
    expect(text).toContain('meio-fio');
    expect(text).toContain('2,2');
  });
});
