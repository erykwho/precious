import type { FoodItemId } from '../inventory/items.js';

export type InjuryKind = 'bruise' | 'cut' | 'bleeding' | 'sprain';

export interface BodyInjury {
  id: string;
  kind: InjuryKind;
  label: string;
  /** Severity 1 (mild) to 3 (severe) */
  severity: 1 | 2 | 3;
  /** Remaining game minutes until healed naturally */
  remainingMinutes: number;
  /** True once bandaged or medically treated (stops bleeding & speeds recovery) */
  treated: boolean;
}

export const MAX_ACTIVE_INJURIES = 4;

export const INJURY_LABELS: Record<InjuryKind, string> = {
  bruise: 'Contusão',
  cut: 'Corte',
  bleeding: 'Sangramento',
  sprain: 'Trauma / Torção',
};

const VALID_INJURY_KINDS: ReadonlySet<InjuryKind> = new Set<InjuryKind>([
  'bruise',
  'cut',
  'bleeding',
  'sprain',
]);

export function createInjury(
  id: string,
  kind: InjuryKind,
  severity: 1 | 2 | 3 = 1,
): BodyInjury {
  const baseMinutes =
    kind === 'bleeding' ? 360 : kind === 'sprain' ? 420 : kind === 'cut' ? 300 : 240;
  return {
    id,
    kind,
    label: INJURY_LABELS[kind],
    severity,
    remainingMinutes: baseMinutes * severity,
    treated: false,
  };
}

/**
 * Computes normalized limp factor in [0, 0.45] from active injuries.
 * Severe or multiple untreated injuries slow walking and block sprinting.
 */
export function computeLimpFactor(injuries: ReadonlyArray<BodyInjury>): number {
  let score = 0;
  for (const inj of injuries) {
    const base =
      inj.kind === 'sprain'
        ? 0.16
        : inj.kind === 'bleeding'
          ? 0.14
          : inj.kind === 'cut'
            ? 0.09
            : 0.07;
    const treatMul = inj.treated ? 0.45 : 1.0;
    score += base * inj.severity * treatMul;
  }
  return Math.max(0, Math.min(0.45, Math.round(score * 1000) / 1000));
}

/**
 * Computes ongoing health drain per game minute from untreated bleeding injuries.
 */
export function computeBleedingDrainPerMinute(injuries: ReadonlyArray<BodyInjury>): number {
  let drain = 0;
  for (const inj of injuries) {
    if (inj.kind === 'bleeding' && !inj.treated) {
      drain += 0.22 * inj.severity;
    }
  }
  return drain;
}

/**
 * Advances natural healing of all active injuries by deltaMinutes.
 * Treated injuries heal twice as fast.
 */
export function stepInjuries(
  injuries: BodyInjury[],
  deltaMinutes: number,
  isResting = false,
): BodyInjury[] {
  if (deltaMinutes <= 0 || injuries.length === 0) {
    return injuries;
  }
  const next: BodyInjury[] = [];
  for (const inj of injuries) {
    const rate = (inj.treated ? 2.0 : 1.0) * (isResting ? 1.5 : 1.0);
    const remaining = inj.remainingMinutes - deltaMinutes * rate;
    if (remaining > 0) {
      next.push({
        ...inj,
        remainingMinutes: Math.round(remaining * 10) / 10,
      });
    }
  }
  return next;
}

/**
 * Applies medical item treatment to active injuries.
 * - `bandage`: treats 1 untreated injury (prioritizing bleeding > cut > sprain > bruise)
 * - `first_aid_kit`: treats all active injuries and reduces remaining healing time by 50%
 */
export function treatInjuriesWithMedicalItem(
  injuries: BodyInjury[],
  itemId: FoodItemId,
): { injuries: BodyInjury[]; treatedCount: number } {
  if (injuries.length === 0) {
    return { injuries, treatedCount: 0 };
  }
  if (itemId === 'first_aid_kit') {
    let treatedCount = 0;
    const next = injuries.map((inj) => {
      if (!inj.treated) treatedCount += 1;
      return {
        ...inj,
        treated: true,
        remainingMinutes: Math.max(30, Math.round(inj.remainingMinutes * 0.5)),
      };
    });
    return { injuries: next, treatedCount: Math.max(treatedCount, next.length > 0 ? 1 : 0) };
  }
  if (itemId === 'bandage') {
    const priority: Record<InjuryKind, number> = {
      bleeding: 4,
      cut: 3,
      sprain: 2,
      bruise: 1,
    };
    let bestIdx = -1;
    let bestScore = -1;
    for (let i = 0; i < injuries.length; i += 1) {
      const inj = injuries[i]!;
      if (!inj.treated) {
        const score = priority[inj.kind] * 10 + inj.severity;
        if (score > bestScore) {
          bestScore = score;
          bestIdx = i;
        }
      }
    }
    if (bestIdx === -1) {
      return { injuries, treatedCount: 0 };
    }
    const next = injuries.map((inj, idx) =>
      idx === bestIdx
        ? {
            ...inj,
            treated: true,
            remainingMinutes: Math.max(30, Math.round(inj.remainingMinutes * 0.75)),
          }
        : inj,
    );
    return { injuries: next, treatedCount: 1 };
  }
  return { injuries, treatedCount: 0 };
}

export function sanitizeInjuries(raw: unknown): BodyInjury[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const result: BodyInjury[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Partial<BodyInjury>;
    if (
      typeof r.id !== 'string' ||
      r.id.length === 0 ||
      typeof r.kind !== 'string' ||
      !VALID_INJURY_KINDS.has(r.kind as InjuryKind)
    ) {
      continue;
    }
    const severity: 1 | 2 | 3 =
      r.severity === 3 ? 3 : r.severity === 2 ? 2 : 1;
    const remainingMinutes =
      typeof r.remainingMinutes === 'number' && Number.isFinite(r.remainingMinutes)
        ? Math.max(1, Math.min(2000, r.remainingMinutes))
        : 180;
    result.push({
      id: r.id,
      kind: r.kind as InjuryKind,
      label: INJURY_LABELS[r.kind as InjuryKind],
      severity,
      remainingMinutes,
      treated: Boolean(r.treated),
    });
    if (result.length >= MAX_ACTIVE_INJURIES) {
      break;
    }
  }
  return result;
}
