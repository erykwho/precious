/**
 * Shared deterministic math, PRNG, and canvas utilities for engine3d.
 * Zero Math.random(), zero DOM crashes in headless Node/Vitest runs.
 */

export function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

export function smoothstep01(t: number): number {
  return t * t * (3 - 2 * t);
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  const denom = edge1 - edge0;
  const t = clamp01((x - edge0) / (denom === 0 ? 1e-6 : denom));
  return t * t * (3 - 2 * t);
}

/**
 * Mulberry32 deterministic PRNG (matches previous characterTextures & cockpitRig3d sequences).
 */
export function createSeededRng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * LCG deterministic PRNG (matches previous coastalTextures3d, treeBuilder3d & worldTextures sequences).
 */
export function createLcgRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/**
 * Safely creates a 2D HTMLCanvasElement + context, returning null in headless Node environments.
 */
export function createCanvas2D(
  width: number,
  height = width,
): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } | null {
  if (typeof document === 'undefined') return null;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    return { canvas, ctx };
  } catch {
    return null;
  }
}
