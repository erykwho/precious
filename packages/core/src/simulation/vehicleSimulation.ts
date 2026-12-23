import type { BrokenPropRecord } from '../entities/types.js';
import type { InjuryKind } from '../health/injuries.js';
import type { StreetPropKind } from '../world/types.js';

export const PEDESTRIAN_HIT_FINE = 75;
export const TRAFFIC_CRASH_FINE = 35;
export const CRASH_TRAUMA_MIN_SPEED = 5.0;
export const MAX_BROKEN_PROPS = 128;

export interface OccupantCrashTrauma {
  healthLoss: number;
  injuryKind: InjuryKind | null;
  injurySeverity: 1 | 2 | 3;
  dazeSeconds: number;
}

/**
 * Pure deterministic occupant trauma model for medium/high-speed crashes.
 * Fastening the seatbelt reduces health trauma by ~70% and halves concussion daze.
 */
export function computeOccupantCrashTrauma(
  impactSpeed: number,
  seatbeltFastened: boolean,
): OccupantCrashTrauma {
  if (!Number.isFinite(impactSpeed) || impactSpeed < CRASH_TRAUMA_MIN_SPEED) {
    return { healthLoss: 0, injuryKind: null, injurySeverity: 1, dazeSeconds: 0 };
  }

  const baseLoss = Math.min(34, Math.round((impactSpeed - 4.0) * 4.8));
  const healthLoss = seatbeltFastened
    ? Math.max(1, Math.round(baseLoss * 0.3))
    : Math.max(4, baseLoss);

  let injuryKind: InjuryKind | null = null;
  let injurySeverity: 1 | 2 | 3 = 1;
  if (!seatbeltFastened) {
    if (impactSpeed >= 10.5) {
      injuryKind = 'bleeding';
      injurySeverity = 2;
    } else if (impactSpeed >= 7.5) {
      injuryKind = 'cut';
      injurySeverity = 2;
    } else if (impactSpeed >= 5.5) {
      injuryKind = 'bruise';
      injurySeverity = 1;
    }
  } else if (impactSpeed >= 9.5) {
    injuryKind = 'sprain';
    injurySeverity = 1;
  }

  const rawDaze = Math.min(4.0, Math.max(1.2, (impactSpeed - 3.8) * 0.5));
  const dazeSeconds = Math.round((seatbeltFastened ? rawDaze * 0.5 : rawDaze) * 100) / 100;

  return { healthLoss, injuryKind, injurySeverity, dazeSeconds };
}

export function sanitizeBrokenProps(raw: unknown): BrokenPropRecord[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const out: BrokenPropRecord[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (out.length >= MAX_BROKEN_PROPS) break;
    if (!item || typeof item !== 'object') continue;
    const rec = item as Partial<BrokenPropRecord>;
    if (typeof rec.id !== 'string' || !rec.id || seen.has(rec.id)) continue;
    if (typeof rec.kind !== 'string' || !rec.kind) continue;
    if (
      typeof rec.tx !== 'number' ||
      !Number.isFinite(rec.tx) ||
      typeof rec.ty !== 'number' ||
      !Number.isFinite(rec.ty)
    ) {
      continue;
    }
    const dx = typeof rec.dirX === 'number' && Number.isFinite(rec.dirX) ? rec.dirX : 1;
    const dy = typeof rec.dirY === 'number' && Number.isFinite(rec.dirY) ? rec.dirY : 0;
    const len = Math.hypot(dx, dy) || 1;
    seen.add(rec.id);
    out.push({
      id: rec.id,
      kind: rec.kind as StreetPropKind,
      tx: rec.tx,
      ty: rec.ty,
      dirX: dx / len,
      dirY: dy / len,
      brokenAtMinute:
        typeof rec.brokenAtMinute === 'number' && Number.isFinite(rec.brokenAtMinute)
          ? rec.brokenAtMinute
          : 0,
    });
  }
  return out;
}

export function getBrokenPropLabel(kind: StreetPropKind): string {
  switch (kind) {
    case 'fire_hydrant':
      return 'Hidrante quebrado!';
    case 'mailbox':
      return 'Caixa de correio derrubada!';
    case 'trash_bin':
      return 'Lixeira derrubada!';
    case 'wood_fence':
      return 'Cerca quebrada!';
    case 'street_sign':
    case 'traffic_sign':
    case 'welcome_sign':
      return 'Placa derrubada!';
    case 'bollard':
      return 'Balizador derrubado!';
    default:
      return 'Objeto danificado!';
  }
}
