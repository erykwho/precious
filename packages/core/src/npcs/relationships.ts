import type { ItemCategory } from '../inventory/items.js';
import { hashSeed } from '../rng/prng.js';
import type { WeatherKind } from '../weather/weatherSystem.js';
import { NpcPersona, NpcProfile } from './personas.js';

export type RelationshipTier =
  | 'hostil'
  | 'desconfiado'
  | 'desconhecido'
  | 'conhecido'
  | 'amigo'
  | 'melhor_amigo';

export type NpcDailyMood = 'warm' | 'neutral' | 'melancholic' | 'irritable';

export interface NpcHiddenTastes {
  likedCategory: ItemCategory;
  dislikedCategory: ItemCategory;
}

export type NpcMemoryKind =
  | 'first_meeting'
  | 'talked_topic'
  | 'compliment'
  | 'gift'
  | 'rude'
  | 'horn_startled'
  | 'assaulted'
  | 'witnessed_assault'
  | 'event_help';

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
  /** Internal affinity score clamped to [-100, 100] (hidden from UI for subtle relationships) */
  affinity: number;
  /** Internal trust score clamped to [0, 100], built across multiple days */
  trust?: number;
  tier: RelationshipTier;
  tierLabel: string;
  meetingsCount: number;
  firstMetDay: number;
  lastMetDay: number;
  lastMetMinute: number;
  /** Tracks same-day dialogue count for natural diminishing returns */
  interactionsToday?: number;
  lastInteractionDay?: number;
  knownTopics: string[];
  /** Qualitative personal traits/tastes discovered organically by the player */
  discoveredTraits?: string[];
  memories: NpcMemoryEntry[];
}

export interface DialogueRelationshipSummary {
  affinity: number;
  tier: RelationshipTier;
  tierLabel: string;
  /** Qualitative human impression shown instead of numbers/bars */
  impression: string;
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

const LIKABLE_CATEGORIES: ReadonlyArray<ItemCategory> = ['food', 'drink', 'bakery', 'book'];
const DISLIKABLE_CATEGORIES: ReadonlyArray<ItemCategory> = ['drink', 'bakery', 'book'];

const CATEGORY_TASTE_LABEL: Record<ItemCategory, string> = {
  food: 'lanches práticos',
  drink: 'cafés e bebidas',
  bakery: 'doces e padaria',
  medical: 'cuidados médicos',
  book: 'leitura e livros',
  weapon: 'objetos perigosos',
};

/**
 * Deterministically derives hidden personal gift likes and dislikes for an NPC.
 * Note: basic `food` is never disliked, while `drink`, `bakery`, and `book` vary per persona.
 */
export function deriveNpcTastes(personaId: string): NpcHiddenTastes {
  const h = hashSeed(`${personaId}:tastes:v1`);
  const likedCategory = LIKABLE_CATEGORIES[h % LIKABLE_CATEGORIES.length]!;
  let dislikedCategory = DISLIKABLE_CATEGORIES[(h >>> 4) % DISLIKABLE_CATEGORIES.length]!;
  if (dislikedCategory === likedCategory) {
    dislikedCategory =
      DISLIKABLE_CATEGORIES[((h >>> 4) + 1) % DISLIKABLE_CATEGORIES.length]!;
  }
  return { likedCategory, dislikedCategory };
}

/**
 * Computes deterministic gift affinity reaction and discovered trait note.
 */
export function computeGiftReaction(
  personaId: string,
  itemCategory: ItemCategory,
): { delta: number; sentiment: 'loved' | 'liked' | 'disliked'; traitNote?: string } {
  if (itemCategory === 'weapon') {
    return {
      delta: -18,
      sentiment: 'disliked',
      traitNote: 'Fica desconfortável com armas ou objetos perigosos.',
    };
  }
  const tastes = deriveNpcTastes(personaId);
  if (itemCategory === tastes.likedCategory) {
    return {
      delta: 20,
      sentiment: 'loved',
      traitNote: `Aprecia bastante ${CATEGORY_TASTE_LABEL[itemCategory]}.`,
    };
  }
  if (itemCategory === tastes.dislikedCategory) {
    return {
      delta: -6,
      sentiment: 'disliked',
      traitNote: `Não parece gostar muito de ${CATEGORY_TASTE_LABEL[itemCategory]}.`,
    };
  }
  return { delta: 15, sentiment: 'liked' };
}

/**
 * Deterministically computes an NPC's daily mood from persona, day, and weather.
 */
export function computeNpcDailyMood(
  personaId: string,
  day: number,
  weatherKind: WeatherKind = 'clear',
): NpcDailyMood {
  const h = hashSeed(`${personaId}:mood:${day}`);
  const roll = h % 10;
  if (weatherKind === 'storm') {
    return roll < 5 ? 'irritable' : roll < 8 ? 'melancholic' : 'neutral';
  }
  if (weatherKind === 'rain') {
    return roll < 4 ? 'melancholic' : roll < 6 ? 'warm' : 'neutral';
  }
  return roll < 3 ? 'warm' : roll < 8 ? 'neutral' : roll === 8 ? 'melancholic' : 'irritable';
}

/**
 * Applies gentle relationship cooling when many days pass without contact (>= 5 days).
 * Distance cools closeness down to a floor of +5 (never turns friends hostile).
 */
export function applyAbsenceDecay(
  record: NpcRelationshipMemory,
  currentDay: number,
): number {
  const gap = currentDay - record.lastMetDay;
  if (gap < 5 || record.affinity <= 10) {
    return 0;
  }
  const decay = Math.min(record.affinity - 5, (gap - 4) * 2);
  if (decay <= 0) {
    return 0;
  }
  applyAffinityDelta(record, -decay);
  return -decay;
}

/**
 * Applies same-day diminishing returns and daily mood modifier to positive dialogue deltas.
 */
export function computeScaledDialogueDelta(
  record: NpcRelationshipMemory,
  rawDelta: number,
  currentDay: number,
  mood: NpcDailyMood = 'neutral',
): number {
  if (rawDelta <= 0) {
    return mood === 'irritable' ? Math.round(rawDelta * 1.2) : rawDelta;
  }
  const sameDayCount = record.lastInteractionDay === currentDay ? (record.interactionsToday ?? 0) : 0;
  const diminishing = sameDayCount < 2 ? 1 : sameDayCount < 4 ? 0.5 : 0.25;
  const moodMul = mood === 'warm' ? 1.15 : mood === 'irritable' ? 0.75 : 1.0;
  return Math.max(1, Math.round(rawDelta * diminishing * moodMul));
}

/**
 * Records a discovered qualitative trait on an NPC's memory (deduplicated, max 4).
 */
export function pushDiscoveredTrait(record: NpcRelationshipMemory, trait: string): void {
  if (!record.discoveredTraits) {
    record.discoveredTraits = [];
  }
  if (!record.discoveredTraits.includes(trait)) {
    record.discoveredTraits.push(trait);
    if (record.discoveredTraits.length > 4) {
      record.discoveredTraits.shift();
    }
  }
}

/**
 * Produces a subtle, human-readable subjective impression with zero numbers or gamey bars.
 */
export function getSubjectiveImpression(record: NpcRelationshipMemory): string {
  const wasAssaulted = record.memories.some(
    (m) => m.kind === 'assaulted' || m.kind === 'witnessed_assault',
  );
  if (wasAssaulted) {
    return 'Evita olhar nos seus olhos e mantém distância cautelosa.';
  }
  switch (record.tier) {
    case 'hostil':
      return 'O clima fica tenso assim que você se aproxima.';
    case 'desconfiado':
      return 'Parece reservado e na defensiva perto de você.';
    case 'desconhecido':
      return record.meetingsCount <= 1
        ? 'Vocês acabaram de se cruzar pela cidade.'
        : 'Ainda estão se conhecendo aos poucos.';
    case 'conhecido':
      return 'Reconhece seu rosto e cumprimenta com naturalidade.';
    case 'amigo':
      return 'Parece genuinamente à vontade na sua companhia.';
    case 'melhor_amigo':
      return 'Demonstra confiança rara e um carinho evidente.';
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
    impression: getSubjectiveImpression(record),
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
  'event_help',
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

    const discoveredTraits: string[] = [];
    if (Array.isArray(r.discoveredTraits)) {
      for (const trait of r.discoveredTraits) {
        if (typeof trait === 'string' && trait.length > 0 && !discoveredTraits.includes(trait)) {
          discoveredTraits.push(trait);
          if (discoveredTraits.length >= 4) break;
        }
      }
    }

    const trust =
      typeof r.trust === 'number' && Number.isFinite(r.trust)
        ? Math.max(0, Math.min(100, Math.round(r.trust)))
        : undefined;
    const interactionsToday =
      typeof r.interactionsToday === 'number' && Number.isFinite(r.interactionsToday)
        ? Math.max(0, Math.floor(r.interactionsToday))
        : undefined;
    const lastInteractionDay =
      typeof r.lastInteractionDay === 'number' && Number.isFinite(r.lastInteractionDay)
        ? Math.max(1, Math.floor(r.lastInteractionDay))
        : undefined;

    result.push({
      personaId: r.personaId,
      npcName: r.npcName,
      npcOccupation: typeof r.npcOccupation === 'string' ? r.npcOccupation : 'Morador',
      npcProfile,
      affinity,
      ...(trust !== undefined ? { trust } : {}),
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
      ...(interactionsToday !== undefined ? { interactionsToday } : {}),
      ...(lastInteractionDay !== undefined ? { lastInteractionDay } : {}),
      knownTopics,
      ...(discoveredTraits.length > 0 ? { discoveredTraits } : {}),
      memories: trimmedMemories,
    });
  }
  return result;
}
