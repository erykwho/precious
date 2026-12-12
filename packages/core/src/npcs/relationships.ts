import { NpcPersona, NpcProfile } from './personas.js';

export type RelationshipTier =
  | 'hostil'
  | 'desconfiado'
  | 'desconhecido'
  | 'conhecido'
  | 'amigo'
  | 'melhor_amigo';

export type NpcMemoryKind =
  | 'first_meeting'
  | 'talked_topic'
  | 'compliment'
  | 'gift'
  | 'rude'
  | 'horn_startled'
  | 'assaulted'
  | 'witnessed_assault';

export interface NpcMemoryEntry {
  day: number;
  kind: NpcMemoryKind;
  summary: string;
}

export interface NpcRelationshipMemory {
  personaId: string;
  npcName: string;
  npcOccupation: string;
  npcProfile: NpcProfile;
  /** Affinity score clamped to [-100, 100] */
  affinity: number;
  tier: RelationshipTier;
  tierLabel: string;
  meetingsCount: number;
  firstMetDay: number;
  lastMetDay: number;
  lastMetMinute: number;
  knownTopics: string[];
  memories: NpcMemoryEntry[];
}

export interface DialogueRelationshipSummary {
  affinity: number;
  tier: RelationshipTier;
  tierLabel: string;
  meetingsCount: number;
  lastMetDay: number;
  lastMemorySummary: string | null;
}

export const MAX_NPC_MEMORIES = 8;

export const RELATIONSHIP_TIER_LABELS: Record<RelationshipTier, string> = {
  hostil: 'Hostil',
  desconfiado: 'Desconfiado',
  desconhecido: 'Desconhecido',
  conhecido: 'Conhecido',
  amigo: 'Amigo',
  melhor_amigo: 'Melhor Amigo',
};

export function clampAffinity(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.max(-100, Math.min(100, Math.round(value)));
}

export function computeRelationshipTier(affinity: number): RelationshipTier {
  if (affinity <= -40) return 'hostil';
  if (affinity <= -10) return 'desconfiado';
  if (affinity < 15) return 'desconhecido';
  if (affinity < 40) return 'conhecido';
  if (affinity < 70) return 'amigo';
  return 'melhor_amigo';
}

export function createInitialRelationship(
  persona: NpcPersona,
  day: number,
  elapsedMinute: number,
  cityName: string,
): NpcRelationshipMemory {
  const affinity = 0;
  const tier = computeRelationshipTier(affinity);
  return {
    personaId: persona.id,
    npcName: persona.name,
    npcOccupation: persona.occupation,
    npcProfile: persona.profile,
    affinity,
    tier,
    tierLabel: RELATIONSHIP_TIER_LABELS[tier],
    meetingsCount: 0,
    firstMetDay: day,
    lastMetDay: day,
    lastMetMinute: Math.round(elapsedMinute),
    knownTopics: [],
    memories: [
      {
        day,
        kind: 'first_meeting',
        summary: `Nos conhecemos no Dia ${day} em ${cityName}.`,
      },
    ],
  };
}

export function applyAffinityDelta(
  record: NpcRelationshipMemory,
  delta: number,
): NpcRelationshipMemory {
  record.affinity = clampAffinity(record.affinity + delta);
  record.tier = computeRelationshipTier(record.affinity);
  record.tierLabel = RELATIONSHIP_TIER_LABELS[record.tier];
  return record;
}

export function pushNpcMemory(
  record: NpcRelationshipMemory,
  entry: NpcMemoryEntry,
): NpcRelationshipMemory {
  record.memories.push(entry);
  if (record.memories.length > MAX_NPC_MEMORIES) {
    record.memories.splice(0, record.memories.length - MAX_NPC_MEMORIES);
  }
  return record;
}

/**
 * Computes profile-aware affinity change for a given dialogue tone.
 */
export function computeToneAffinityDelta(
  profile: NpcProfile,
  tone: 'friendly' | 'curious' | 'direct' | 'rude' | 'gift' | 'farewell',
): number {
  if (tone === 'gift') return 15;
  if (tone === 'farewell') return 0;
  if (tone === 'rude') {
    return profile === 'desconfiado' || profile === 'estressado' ? -16 : -12;
  }

  switch (profile) {
    case 'extrovertido':
    case 'bem_humorado':
    case 'sonhador':
      return tone === 'friendly' ? 8 : tone === 'curious' ? 6 : 4;
    case 'pragmatico':
    case 'estressado':
      return tone === 'direct' ? 7 : tone === 'friendly' ? 4 : 5;
    case 'desconfiado':
    case 'reservado':
      return tone === 'friendly' ? 5 : tone === 'curious' ? 4 : 6;
    case 'filosofo':
    case 'nostalgico':
    case 'curioso':
      return tone === 'curious' ? 8 : tone === 'friendly' ? 6 : 4;
  }
}

export function toDialogueRelationshipSummary(
  record: NpcRelationshipMemory,
): DialogueRelationshipSummary {
  const lastMemory =
    record.memories.length > 0 ? record.memories[record.memories.length - 1]!.summary : null;
  return {
    affinity: record.affinity,
    tier: record.tier,
    tierLabel: record.tierLabel,
    meetingsCount: record.meetingsCount,
    lastMetDay: record.lastMetDay,
    lastMemorySummary: lastMemory,
  };
}

const VALID_MEMORY_KINDS: ReadonlySet<NpcMemoryKind> = new Set<NpcMemoryKind>([
  'first_meeting',
  'talked_topic',
  'compliment',
  'gift',
  'rude',
  'horn_startled',
  'assaulted',
  'witnessed_assault',
]);

const VALID_NPC_PROFILES: ReadonlySet<NpcProfile> = new Set<NpcProfile>([
  'extrovertido',
  'reservado',
  'filosofo',
  'estressado',
  'bem_humorado',
  'desconfiado',
  'sonhador',
  'pragmatico',
  'nostalgico',
  'curioso',
]);

export function sanitizeNpcMemories(raw: unknown): NpcRelationshipMemory[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const result: NpcRelationshipMemory[] = [];
  const seenPersonaIds = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Partial<NpcRelationshipMemory>;
    if (
      typeof r.personaId !== 'string' ||
      r.personaId.length === 0 ||
      typeof r.npcName !== 'string' ||
      r.npcName.length === 0 ||
      seenPersonaIds.has(r.personaId)
    ) {
      continue;
    }
    seenPersonaIds.add(r.personaId);

    const affinity = clampAffinity(typeof r.affinity === 'number' ? r.affinity : 0);
    const tier = computeRelationshipTier(affinity);
    const npcProfile: NpcProfile =
      typeof r.npcProfile === 'string' && VALID_NPC_PROFILES.has(r.npcProfile as NpcProfile)
        ? (r.npcProfile as NpcProfile)
        : 'extrovertido';

    const memories: NpcMemoryEntry[] = [];
    if (Array.isArray(r.memories)) {
      for (const m of r.memories) {
        if (
          m &&
          typeof m === 'object' &&
          typeof m.day === 'number' &&
          Number.isFinite(m.day) &&
          typeof m.kind === 'string' &&
          VALID_MEMORY_KINDS.has(m.kind as NpcMemoryKind) &&
          typeof m.summary === 'string'
        ) {
          memories.push({
            day: Math.max(1, Math.floor(m.day)),
            kind: m.kind as NpcMemoryKind,
            summary: m.summary,
          });
        }
      }
    }
    const trimmedMemories = memories.slice(-MAX_NPC_MEMORIES);

    const knownTopics: string[] = [];
    const seenTopics = new Set<string>();
    if (Array.isArray(r.knownTopics)) {
      for (const t of r.knownTopics) {
        if (typeof t === 'string' && t.length > 0 && !seenTopics.has(t)) {
          seenTopics.add(t);
          knownTopics.push(t);
        }
      }
    }

    result.push({
      personaId: r.personaId,
      npcName: r.npcName,
      npcOccupation: typeof r.npcOccupation === 'string' ? r.npcOccupation : 'Morador',
      npcProfile,
      affinity,
      tier,
      tierLabel: RELATIONSHIP_TIER_LABELS[tier],
      meetingsCount:
        typeof r.meetingsCount === 'number' && Number.isFinite(r.meetingsCount)
          ? Math.max(0, Math.floor(r.meetingsCount))
          : 1,
      firstMetDay:
        typeof r.firstMetDay === 'number' && Number.isFinite(r.firstMetDay)
          ? Math.max(1, Math.floor(r.firstMetDay))
          : 1,
      lastMetDay:
        typeof r.lastMetDay === 'number' && Number.isFinite(r.lastMetDay)
          ? Math.max(1, Math.floor(r.lastMetDay))
          : 1,
      lastMetMinute:
        typeof r.lastMetMinute === 'number' && Number.isFinite(r.lastMetMinute)
          ? Math.max(0, Math.floor(r.lastMetMinute))
          : 0,
      knownTopics,
      memories: trimmedMemories,
    });
  }
  return result;
}
