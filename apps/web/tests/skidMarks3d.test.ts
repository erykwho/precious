import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { SkidMarkRibbonPool, resolveSkidSurfaceStyle } from '../src/engine3d/skidMarks3d';
import { Particles3D } from '../src/engine3d/particles3d';

describe('engine3d — Epoch 6 PR 6B SkidMarkRibbonPool & Particles3D shardMesh', () => {
  it('resolves distinct surface-aware skid colors for dry asphalt, wet asphalt, and grass/park mud', () => {
    const dry = resolveSkidSurfaceStyle('road', 0.0, 0.8);
    const wet = resolveSkidSurfaceStyle('road', 0.85, 0.8);
    const mud = resolveSkidSurfaceStyle('grass', 0.0, 0.8);

    expect(dry.colorHex).toBe(0x0c0e12);
    expect(dry.baseOpacity).toBeGreaterThan(wet.baseOpacity);
    expect(wet.colorHex).not.toBe(dry.colorHex);
    expect(mud.colorHex).toBe(0x3e2d1a);
    expect(mud.widthScale).toBeGreaterThan(1.1);
  });

  it('emits continuous oriented ribbons, breaks on low slip or teleport, wraps ring buffer, and freezes when paused (INV-SIM-01)', () => {
    const pool = new SkidMarkRibbonPool(null, true);
    try {
      // First sample anchors previous contact point (0 emitted quads yet)
      expect(pool.emitWheelSample('player:RL', 0, 0.04, 0, 0.22, 'road', 0, 0.7, false, 0)).toBe(false);
      // Second sample emits continuous connected segment
      expect(pool.emitWheelSample('player:RL', 0.8, 0.04, 0, 0.22, 'road', 0, 0.7, false, 0)).toBe(true);
      expect(pool.getActiveSegmentCount()).toBe(1);

      // Pause freeze: strictly NO emission and NO aging while paused!
      expect(pool.emitWheelSample('player:RL', 1.6, 0.04, 0, 0.22, 'road', 0, 0.9, true, 0)).toBe(false);
      pool.update(35.0, true);
      expect(pool.getActiveSegmentCount()).toBe(1);

      // Teleport > 3m breaks ribbon cleanly without stretching across world
      expect(pool.emitWheelSample('player:RL', 15.0, 0.04, 0, 0.22, 'road', 0, 0.9, false, 0)).toBe(false);
      expect(pool.getActiveSegmentCount()).toBe(1);

      // Low slip breaks wheel continuity
      expect(pool.emitWheelSample('player:RL', 15.5, 0.04, 0, 0.22, 'road', 0, 0.05, false, 0)).toBe(false);
      expect(pool.emitWheelSample('player:RL', 16.0, 0.04, 0, 0.22, 'road', 0, 0.8, false, 0)).toBe(false);

      // Ring-buffer wrap safety (exceed maxSegments)
      for (let i = 0; i < pool.maxSegments + 15; i += 1) {
        pool.emitWheelSample('wrap:RL', i * 0.5, 0.04, 2, 0.22, 'grass', 0, 0.9, false, 0);
      }
      expect(pool.getActiveSegmentCount()).toBeLessThanOrEqual(pool.maxSegments);
      expect(pool.getCursor()).toBeGreaterThanOrEqual(0);
      expect(pool.getCursor()).toBeLessThan(pool.maxSegments);

      // Aging unpaused clears segments cleanly
      pool.update(40.0, false);
      expect(pool.getActiveSegmentCount()).toBe(0);
    } finally {
      pool.dispose();
    }
  });

  it('routes debris and glassBroken bursts to the real 3D shardMesh pool and freezes when paused', () => {
    const scene = new THREE.Scene();
    const particles = new Particles3D(scene, true);
    try {
      expect(particles.getActiveShardCount()).toBe(0);

      // Direct 'debris' spawn routes to shardMesh (never soft cloud puff!)
      particles.spawn(1, 1, 1, 2, 3, 1, 0.8, 1.0, 'debris', { colorHex: 0x2563eb });
      expect(particles.getActiveShardCount()).toBe(1);

      // Impact burst with glassBroken emits cyan glass shards + metal/paint chunks
      particles.spawnImpactBurst(2, 0.8, 2, 1.0, {
        normalX: 1,
        normalZ: 0,
        material: 'vehicle',
        glassBroken: true,
        carColorHex: 0x2563eb,
      });
      const countAfterBurst = particles.getActiveShardCount();
      expect(countAfterBurst).toBeGreaterThanOrEqual(15);

      // Paused update freezes shard simulation strictly
      particles.update({
        dt: 10,
        simTime: 1,
        paused: true,
        hour: 12,
        minute: 0,
        weatherKind: 'clear',
        isIndoors: false,
        focusX: 0,
        focusZ: 0,
      });
      expect(particles.getActiveShardCount()).toBe(countAfterBurst);

      particles.clear();
      expect(particles.getActiveShardCount()).toBe(0);
    } finally {
      particles.dispose(scene);
    }
  });
});
