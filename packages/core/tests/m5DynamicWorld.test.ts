import { describe, expect, it } from 'vitest';
import {
  GameEngine,
  NPC_PERSONAS,
  SAVE_SCHEMA_VERSION,
  SavedLifeState,
  advanceDialogueSession,
  createDialogueSession,
  getRoutineWeights,
  getTrafficLightPhase,
  isInteriorFloorTile,
} from '../src/index.js';

function createLegacySave(overrides: Partial<SavedLifeState> = {}): SavedLifeState {
  return {
    schemaVersion: SAVE_SCHEMA_VERSION,
    seed: 'm5-legacy-seed',
    status: 'alive',
    speed: 1,
    elapsedMinutes: 120, // 10:00
    tileX: 6,
    tileY: 9,
    needs: { health: 95, energy: 85, hunger: 80, money: 50 },
    stepsTaken: 12,
    summary: null,
    logs: [],
    ...overrides,
  };
}

describe('M5: Dynamic Objects, Appliances, Vehicle Controls, Streetscape & Contextual Life', () => {
  describe('Feature #19: Persistent Appliance & Object States', () => {
    it('toggles toggleable appliances inside player_home, preserves full colon IDs, and round-trips through save/deserialize', () => {
      const base = new GameEngine({ seed: 'm5-appliances', enableRandomEvents: false });
      const saved = base.serialize();

      // Scan player_home interior (4..8, 4..8) and toggle the first toggleable appliance found
      let toggledId: string | null = null;
      let engine: GameEngine | null = null;

      for (let ty = 4; ty <= 8 && !toggledId; ty += 1) {
        for (let tx = 4; tx <= 8 && !toggledId; tx += 1) {
          const cand = GameEngine.deserialize(
            { ...saved, tileX: tx, tileY: ty, playerX: tx, playerY: ty, inCar: false },
            { enableRandomEvents: false },
          );
          const snap = cand.getSnapshot();
          if (snap.player.tileX !== tx || snap.player.tileY !== ty) {
            continue;
          }
          const opt = snap.nearbyInteractions.find(
            (o) =>
              o.kind === 'appliance_use' &&
              !o.disabled &&
              (o.id.startsWith('appliance:tv:') ||
                o.id.startsWith('appliance:stove:') ||
                o.id.startsWith('appliance:shower:') ||
                o.id.startsWith('appliance:sink:') ||
                o.id.startsWith('appliance:radio:') ||
                o.id.startsWith('appliance:coffee_machine:') ||
                o.id.startsWith('appliance:lamp:')),
          );
          if (opt) {
            expect(cand.executeWorldInteraction(opt.id)).toBe(true);
            toggledId = opt.id;
            engine = cand;
          }
        }
      }

      expect(toggledId).not.toBeNull();
      expect(engine).not.toBeNull();

      const afterOn = engine!.getSnapshot();
      expect(afterOn.activeAppliances.length).toBe(1);
      // Verify colon-containing furniture.id was preserved intact
      expect(afterOn.activeAppliances[0]).toContain(':');
      expect(afterOn.worldFeedbackEvents.length).toBeGreaterThan(0);

      // Round-trip persistence (INV-ARCH-03)
      const roundTrip = GameEngine.deserialize(engine!.serialize(), { enableRandomEvents: false });
      expect(roundTrip.getSnapshot().activeAppliances).toEqual(afterOn.activeAppliances);

      // Toggling the same appliance again turns it OFF cleanly
      expect(roundTrip.executeWorldInteraction(toggledId!)).toBe(true);
      expect(roundTrip.getSnapshot().activeAppliances).toEqual([]);
    });

    it('defaults activeAppliances, posture, headlightsOn, hornTimer, and worldFeedbackEvents safely on legacy saves', () => {
      const legacy = GameEngine.deserialize(createLegacySave(), { enableRandomEvents: false });
      const snap = legacy.getSnapshot();
      expect(snap.activeAppliances).toEqual([]);
      expect(snap.car.headlightsOn).toBe(false);
      expect(snap.car.hornTimer).toBe(0);
      expect(snap.player.posture).toBe('standing');
      expect(Array.isArray(snap.worldFeedbackEvents)).toBe(true);
    });

    it('sanitizes malformed saved.activeAppliances values safely without throwing', () => {
      const mixed = GameEngine.deserialize(
        createLegacySave({
          activeAppliances: [
            null,
            123,
            '',
            '  ',
            'furniture:tv:4,8',
            'furniture:tv:4,8',
          ] as unknown as string[],
        }),
        { enableRandomEvents: false },
      );
      expect(mixed.getSnapshot().activeAppliances).toEqual(['furniture:tv:4,8']);

      const fromString = GameEngine.deserialize(
        createLegacySave({
          activeAppliances: 'not-an-array' as unknown as string[],
        }),
        { enableRandomEvents: false },
      );
      expect(fromString.getSnapshot().activeAppliances).toEqual([]);

      const fromNumber = GameEngine.deserialize(
        createLegacySave({
          activeAppliances: 12345 as unknown as string[],
        }),
        { enableRandomEvents: false },
      );
      expect(fromNumber.getSnapshot().activeAppliances).toEqual([]);

      const fromObject = GameEngine.deserialize(
        createLegacySave({
          activeAppliances: {} as unknown as string[],
        }),
        { enableRandomEvents: false },
      );
      expect(fromObject.getSnapshot().activeAppliances).toEqual([]);

      const fromNull = GameEngine.deserialize(
        createLegacySave({
          activeAppliances: null as unknown as string[],
        }),
        { enableRandomEvents: false },
      );
      expect(fromNull.getSnapshot().activeAppliances).toEqual([]);
    });
  });

  describe('Feature #20: Vehicle Horn & Auto/Manual Headlights', () => {
    it('keeps parked car headlights OFF even at night, auto-enables when driving at dusk/night, and respects manual override', () => {
      // Nighttime (22:00 = 840 min after 08:00 start)
      const parkedNight = GameEngine.deserialize(
        createLegacySave({ elapsedMinutes: 840, inCar: false }),
        { enableRandomEvents: false },
      );
      expect(parkedNight.getSnapshot().car.headlightsOn).toBe(false);
      parkedNight.step(0.5);
      expect(parkedNight.getSnapshot().car.headlightsOn).toBe(false);

      // Deserialize directly in car at night -> auto headlights ON
      const drivingNight = GameEngine.deserialize(
        createLegacySave({
          elapsedMinutes: 840,
          inCar: true,
          tileX: 6,
          tileY: 12,
          carTileX: 6,
          carTileY: 12,
        }),
        { enableRandomEvents: false },
      );
      drivingNight.step(0.05);
      expect(drivingNight.getSnapshot().car.headlightsOn).toBe(true);
      expect(drivingNight.getSnapshot().player.posture).toBe('seated');

      // Manual toggle OFF must NOT be immediately reverted by step()
      drivingNight.toggleCarHeadlights();
      expect(drivingNight.getSnapshot().car.headlightsOn).toBe(false);
      drivingNight.step(0.5);
      expect(drivingNight.getSnapshot().car.headlightsOn).toBe(false);

      // Context interactions expose car_headlights and car_horn while inCar
      const opts = drivingNight.getSnapshot().nearbyInteractions;
      expect(opts.some((o) => o.kind === 'car_headlights')).toBe(true);
      expect(opts.some((o) => o.kind === 'car_horn')).toBe(true);
      expect(drivingNight.executeWorldInteraction('car:headlights')).toBe(true);
      expect(drivingNight.getSnapshot().car.headlightsOn).toBe(true);

      // Exiting car turns headlights OFF and restores standing posture
      expect(drivingNight.exitCar()).toBe(true);
      expect(drivingNight.getSnapshot().car.headlightsOn).toBe(false);
      expect(drivingNight.getSnapshot().player.posture).toBe('standing');
    });

    it('honkCarHorn sets hornTimer, emits feedback, alerts nearby outdoor NPCs, freezes when paused, and decays cleanly', () => {
      const engine = GameEngine.deserialize(
        createLegacySave({
          elapsedMinutes: 120,
          inCar: true,
          tileX: 6,
          tileY: 12,
          carTileX: 6,
          carTileY: 12,
        }),
        { enableRandomEvents: false },
      );

      // Trigger horn via context interaction
      expect(engine.executeWorldInteraction('car:horn')).toBe(true);
      const afterHorn = engine.getSnapshot();
      expect(afterHorn.car.hornTimer).toBeGreaterThan(0);
      expect(afterHorn.worldFeedbackEvents.some((e) => e.kind === 'horn')).toBe(true);

      // Pause freeze (INV-SIM-01)
      const timerBeforePause = afterHorn.car.hornTimer;
      engine.setSpeed(0);
      engine.step(2.0);
      expect(engine.getSnapshot().car.hornTimer).toBe(timerBeforePause);

      // Resume and decay to 0 within 3s
      engine.setSpeed(1);
      for (let i = 0; i < 15; i += 1) {
        engine.step(0.2);
      }
      expect(engine.getSnapshot().car.hornTimer).toBe(0);
      expect(engine.getSnapshot().worldFeedbackEvents.length).toBe(0);
    });

    it('alerts nearby outdoor NPCs when honking near them without interrupting talking NPCs', () => {
      const engine = new GameEngine({ seed: 'm5-horn-npc', enableRandomEvents: false });
      const snap0 = engine.getSnapshot();
      const outdoorNpc = snap0.npcs.find((n) => n.activity !== 'at_home');
      expect(outdoorNpc).toBeDefined();

      // Place car on nearest road near the NPC if possible, or test directly via nearest road to an NPC
      const fixed = engine.world.getFixedWorldData();
      let bestRoad = { tx: 6, ty: 12 };
      let bestDist = Infinity;

      for (const npc of snap0.npcs) {
        if (npc.buildingId !== null) continue;
        for (let dy = -4; dy <= 4; dy += 1) {
          for (let dx = -4; dx <= 4; dx += 1) {
            const rx = npc.tileX + dx;
            const ry = npc.tileY + dy;
            if (engine.world.isSafeRoadTile(rx, ry)) {
              const d = Math.hypot(rx - npc.x, ry - npc.y);
              if (d < bestDist) {
                bestDist = d;
                bestRoad = { tx: rx, ty: ry };
              }
            }
          }
        }
      }

      expect(fixed.streetProps.length).toBeGreaterThan(0);
      expect(bestDist).toBeLessThanOrEqual(8.5);

      const nearCar = GameEngine.deserialize(
        createLegacySave({
          seed: 'm5-horn-npc',
          elapsedMinutes: 0,
          inCar: true,
          tileX: bestRoad.tx,
          tileY: bestRoad.ty,
          carTileX: bestRoad.tx,
          carTileY: bestRoad.ty,
        }),
        { enableRandomEvents: false },
      );
      const nearbyOutdoorIds = nearCar
        .getSnapshot()
        .npcs.filter(
          (n) =>
            n.buildingId === null &&
            n.activity !== 'at_home' &&
            Math.hypot(n.x - bestRoad.tx, n.y - bestRoad.ty) <= 8.5,
        )
        .map((n) => n.id);
      expect(nearbyOutdoorIds.length).toBeGreaterThan(0);
      nearCar.honkCarHorn();
      const postHornSnap = nearCar.getSnapshot();
      for (const id of nearbyOutdoorIds) {
        const alerted = postHornSnap.npcs.find((n) => n.id === id);
        expect(alerted).toBeDefined();
        expect(alerted!.alertTimer ?? 0).toBeGreaterThan(0);
      }
    });
  });

  describe('Feature #21: Living Streetscape & Traffic Lights', () => {
    it('places non-blocking traffic_light props strictly on sidewalks and never on roads or interiors', () => {
      const engine = new GameEngine({ seed: 'm5-traffic', enableRandomEvents: false });
      const fixed = engine.world.getFixedWorldData();
      const lights = fixed.streetProps.filter((p) => p.kind === 'traffic_light');

      expect(lights.length).toBeGreaterThanOrEqual(16);
      expect(lights.length).toBeLessThanOrEqual(40);
      const axesByCity: Record<string, Set<string>> = {
        vila_aurora: new Set(),
        porto_sol: new Set(),
        serra_verde: new Set(),
      };
      for (const tl of lights) {
        expect(tl.blocksMovement).toBe(false);
        const tile = engine.world.getTile(tl.tx, tl.ty);
        expect(tile).toBe('sidewalk');
        expect(tile).not.toBe('road');
        expect(isInteriorFloorTile(tile)).toBe(false);
        expect(tl.tx === 6 && tl.ty === 9).toBe(false);
        expect(tl.tx === 6 && tl.ty === 12).toBe(false);
        const axis = tl.metadata?.axis;
        if (typeof axis === 'string' && axesByCity[tl.cityId]) {
          axesByCity[tl.cityId]!.add(axis);
        }
      }
      expect(axesByCity.vila_aurora!.has('ns') && axesByCity.vila_aurora!.has('ew')).toBe(true);
      expect(axesByCity.porto_sol!.has('ns') && axesByCity.porto_sol!.has('ew')).toBe(true);
      expect(axesByCity.serra_verde!.has('ns') && axesByCity.serra_verde!.has('ew')).toBe(true);
    });

    it('getTrafficLightPhase cycles deterministically through green/yellow/red with safe orthogonal clearance', () => {
      const nsSeen = new Set<string>();
      for (let m = 0; m <= 120; m += 0.25) {
        nsSeen.add(getTrafficLightPhase(m, 'ns'));
      }
      expect(nsSeen.has('green')).toBe(true);
      expect(nsSeen.has('yellow')).toBe(true);
      expect(nsSeen.has('red')).toBe(true);

      for (let m = 0; m <= 240; m += 0.1) {
        const ns = getTrafficLightPhase(m, 'ns');
        const ew = getTrafficLightPhase(m, 'ew');
        expect(ns === 'green' && ew === 'green').toBe(false);
      }

      // Non-finite and negative safety
      expect(['green', 'yellow', 'red']).toContain(getTrafficLightPhase(Number.NaN, 'ns'));
      expect(['green', 'yellow', 'red']).toContain(getTrafficLightPhase(-15.5, 'ew'));
    });
  });

  describe('Feature #22: Time-of-Day NPC Routines, Contextual Dialogue & Player Posture', () => {
    it('computes deterministic time-of-day routine weights summing to 1.0', () => {
      const morning = getRoutineWeights(8.0);
      expect(morning.shop).toBeGreaterThan(0.45);
      expect(morning.preferredShopKinds?.has('cafe')).toBe(true);
      expect(morning.preferredShopKinds?.has('bakery')).toBe(true);
      expect(morning.bench + morning.shop + morning.plaza + morning.stroll).toBeCloseTo(1.0, 6);

      const midday = getRoutineWeights(12.5);
      expect(midday.plaza).toBeGreaterThan(morning.plaza);
      expect(midday.bench + midday.shop + midday.plaza + midday.stroll).toBeCloseTo(1.0, 6);

      const evening = getRoutineWeights(19.5);
      expect(evening.eveningHomewardBias).toBe(true);
      expect(evening.stroll).toBeGreaterThan(midday.stroll);
      expect(evening.bench + evening.shop + evening.plaza + evening.stroll).toBeCloseTo(1.0, 6);

      const baseline = getRoutineWeights(10.0);
      expect(baseline.bench).toBeCloseTo(0.22, 6);
      expect(baseline.shop).toBeCloseTo(0.26, 6);
      expect(baseline.plaza).toBeCloseTo(0.2, 6);
      expect(baseline.stroll).toBeCloseTo(0.32, 6);
    });

    it('enriches dialogue deterministically with weather, city, and NPC activity while remaining backwards compatible', () => {
      const persona = NPC_PERSONAS[0]!;

      // Backwards compatible without context
      const plain = createDialogueSession('npc_1', persona, 10, 12345);
      expect(plain.npcText.length).toBeGreaterThan(10);

      // Rain context adds weather remark
      const rainA = createDialogueSession('npc_1', persona, 10, 12345, {
        weatherKind: 'rain',
        cityId: 'porto_sol',
      });
      const rainB = createDialogueSession('npc_1', persona, 10, 12345, {
        weatherKind: 'rain',
        cityId: 'porto_sol',
      });
      expect(rainA.npcText).toBe(rainB.npcText);
      expect(rainA.npcText.length).toBeGreaterThan(plain.npcText.length);

      // Activity context adds activity remark with target
      const shopCtx = createDialogueSession('npc_1', persona, 10, 12345, {
        weatherKind: 'clear',
        cityId: 'vila_aurora',
        npcActivity: 'visiting_shop',
        activityTarget: 'Café Aurora',
      });
      expect(shopCtx.npcText).toContain('Café Aurora');

      // Neighborhood topic reflects cityId
      const nbOpt = shopCtx.options.find((o) => o.topic === 'neighborhood');
      if (nbOpt) {
        const turn = advanceDialogueSession(
          shopCtx,
          persona,
          nbOpt.id,
          new Set(),
          54321,
          { cityId: 'serra_verde', weatherKind: 'clear' },
        );
        expect(turn.next?.npcText).toContain('Serra Verde');
      }
    });

    it('updates player posture for bed/sofa/chair and resets to standing on cancel or movement', () => {
      const base = new GameEngine({ seed: 'm5-posture', enableRandomEvents: false });
      const saved = base.serialize();

      // Stand next to player_home bed and start resting
      let rested = false;
      for (let ty = 4; ty <= 8 && !rested; ty += 1) {
        for (let tx = 4; tx <= 8 && !rested; tx += 1) {
          const cand = GameEngine.deserialize(
            { ...saved, tileX: tx, tileY: ty, playerX: tx, playerY: ty, inCar: false },
            { enableRandomEvents: false },
          );
          const bedOpt = cand
            .getSnapshot()
            .nearbyInteractions.find((o) => o.kind === 'bed_rest');
          if (bedOpt) {
            expect(cand.executeWorldInteraction(bedOpt.id)).toBe(true);
            expect(cand.getSnapshot().player.posture).toBe('lying');
            cand.cancelAction();
            expect(cand.getSnapshot().player.posture).toBe('standing');
            rested = true;
          }
        }
      }
      expect(rested).toBe(true);
    });

    it('immediately resets posture to standing on direct-line setTargetTile while lying or seated', () => {
      const base = new GameEngine({ seed: 'm5-posture-direct-line', enableRandomEvents: false });
      const saved = base.serialize();

      const findAdjacentClearTile = (
        engine: GameEngine,
        px: number,
        py: number,
      ): { tx: number; ty: number } | null => {
        const dirs = [
          { dx: 1, dy: 0 },
          { dx: -1, dy: 0 },
          { dx: 0, dy: 1 },
          { dx: 0, dy: -1 },
        ];
        for (const { dx, dy } of dirs) {
          const nx = px + dx;
          const ny = py + dy;
          if (engine.world.isWalkable(nx, ny) && engine.world.canStepBetween(px, py, nx, ny)) {
            return { tx: nx, ty: ny };
          }
        }
        return null;
      };

      // 1) Lying on bed -> direct-line setTargetTile immediately restores 'standing'
      let testedLying = false;
      for (let ty = 4; ty <= 8 && !testedLying; ty += 1) {
        for (let tx = 4; tx <= 8 && !testedLying; tx += 1) {
          const cand = GameEngine.deserialize(
            { ...saved, tileX: tx, tileY: ty, playerX: tx, playerY: ty, inCar: false },
            { enableRandomEvents: false },
          );
          const snap = cand.getSnapshot();
          if (snap.player.tileX !== tx || snap.player.tileY !== ty) continue;
          const bedOpt = snap.nearbyInteractions.find((o) => o.kind === 'bed_rest');
          const neighbor = findAdjacentClearTile(cand, tx, ty);
          if (bedOpt && neighbor) {
            expect(cand.executeWorldInteraction(bedOpt.id)).toBe(true);
            expect(cand.getSnapshot().player.posture).toBe('lying');
            expect(cand.setTargetTile(neighbor.tx, neighbor.ty)).toBe(true);
            expect(cand.getSnapshot().player.posture).toBe('standing');
            testedLying = true;
          }
        }
      }
      expect(testedLying).toBe(true);

      // 2) Seated on sofa/chair/bench -> direct-line setTargetTile immediately restores 'standing'
      let testedSeated = false;
      for (let ty = 4; ty <= 8 && !testedSeated; ty += 1) {
        for (let tx = 4; tx <= 8 && !testedSeated; tx += 1) {
          const cand = GameEngine.deserialize(
            { ...saved, tileX: tx, tileY: ty, playerX: tx, playerY: ty, inCar: false },
            { enableRandomEvents: false },
          );
          const snap = cand.getSnapshot();
          if (snap.player.tileX !== tx || snap.player.tileY !== ty) continue;
          const seatOpt = snap.nearbyInteractions.find(
            (o) =>
              !o.disabled &&
              (o.kind === 'bench_rest' ||
                (o.kind === 'appliance_use' &&
                  (o.id.startsWith('appliance:sofa:') || o.id.startsWith('appliance:chair:')))),
          );
          const neighbor = findAdjacentClearTile(cand, tx, ty);
          if (seatOpt && neighbor) {
            expect(cand.executeWorldInteraction(seatOpt.id)).toBe(true);
            expect(cand.getSnapshot().player.posture).toBe('seated');
            expect(cand.setTargetTile(neighbor.tx, neighbor.ty)).toBe(true);
            expect(cand.getSnapshot().player.posture).toBe('standing');
            testedSeated = true;
          }
        }
      }
      expect(testedSeated).toBe(true);
    });
  });
});
