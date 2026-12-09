import { DeathCause, Needs } from '../entities/types.js';
import { createPrng, hashCoords, hashSeed } from '../rng/prng.js';
import { TileCoord } from '../world/types.js';
import { ActiveRandomEvent } from './types.js';

/** Game minutes between random event rolls (high frequency for concept testing). */
export const EVENT_CHECK_INTERVAL_MINUTES = 20;

/** Minimum game minutes after an event resolves before another can trigger. */
export const EVENT_COOLDOWN_MINUTES = 90;

/** High probability (45% per check) for testing the hostile NPC encounter. */
export const HOSTILE_STRANGER_CHANCE = 0.45;

export const HOSTILE_BRIBE_AMOUNT = 15;
export const HOSTILE_FIGHT_REWARD = 20;

const ADJACENT_OFFSETS: ReadonlyArray<TileCoord> = [
  { tx: 1, ty: 0 },
  { tx: 0, ty: 1 },
  { tx: -1, ty: 0 },
  { tx: 0, ty: -1 },
];

export interface EventResolutionResult {
  message: string;
  healthDelta: number;
  energyDelta: number;
  moneyDelta: number;
  killed: boolean;
  deathCause: DeathCause | null;
}

/**
 * Deterministic roll in [0, 1) keyed by (seed, rollCounter, salt).
 */
export function deterministicEventRoll(seed: string, rollCounter: number, salt: number): number {
  const base = hashSeed(seed);
  const h = hashCoords(base, rollCounter, salt);
  return createPrng(h)();
}

export function findNpcSpawnTile(
  playerTile: TileCoord,
  isWalkable: (tx: number, ty: number) => boolean,
): TileCoord {
  for (const off of ADJACENT_OFFSETS) {
    const nx = playerTile.tx + off.tx;
    const ny = playerTile.ty + off.ty;
    if (isWalkable(nx, ny)) {
      return { tx: nx, ty: ny };
    }
  }
  return { ...playerTile };
}

export function createHostileStrangerEvent(
  npcTile: TileCoord,
  needs: Readonly<Needs>,
): ActiveRandomEvent {
  const canAffordBribe = needs.money >= HOSTILE_BRIBE_AMOUNT;
  const bribeDesc = canAffordBribe
    ? `Entregar $${HOSTILE_BRIBE_AMOUNT} (85% de sobreviver)`
    : `Entregar tudo que tem ($${Math.round(needs.money)}) — arriscado (40% de sobreviver)`;

  return {
    id: 'hostile_stranger',
    title: 'Encontro Perigoso',
    description:
      'Um desconhecido armado bloqueia seu caminho com um olhar ameaçador. Ele exige que você aja rápido.',
    npc: {
      id: `npc-hostile:${npcTile.tx},${npcTile.ty}`,
      name: 'Desconhecido Armado',
      tx: npcTile.tx,
      ty: npcTile.ty,
      hostile: true,
    },
    choices: [
      {
        id: 'flee',
        label: 'Tentar fugir',
        description: 'Gasta 15 de energia • 65% de escapar, 35% de ser morto',
      },
      {
        id: 'bribe',
        label: 'Entregar dinheiro',
        description: bribeDesc,
      },
      {
        id: 'fight',
        label: 'Enfrentar o desconhecido',
        description: `Gasta 20 de energia • 45% de vencer (+$${HOSTILE_FIGHT_REWARD}, -20 saúde), 55% de morrer`,
      },
    ],
  };
}

export function resolveHostileStrangerChoice(
  choiceId: string,
  needs: Readonly<Needs>,
  roll: number,
): EventResolutionResult | null {
  if (choiceId === 'flee') {
    if (roll < 0.65) {
      return {
        message: 'Você correu pelas ruas e escapou do desconhecido (-15 energia).',
        healthDelta: 0,
        energyDelta: -15,
        moneyDelta: 0,
        killed: false,
        deathCause: null,
      };
    }
    return {
      message: 'Você tentou fugir, mas o desconhecido te alcançou e te matou.',
      healthDelta: -100,
      energyDelta: -15,
      moneyDelta: 0,
      killed: true,
      deathCause: 'npc_attack',
    };
  }

  if (choiceId === 'bribe') {
    const canAfford = needs.money >= HOSTILE_BRIBE_AMOUNT;
    const paid = canAfford ? HOSTILE_BRIBE_AMOUNT : Math.max(0, Math.round(needs.money));
    const surviveChance = canAfford ? 0.85 : 0.4;

    if (roll < surviveChance) {
      return {
        message:
          paid > 0
            ? `Você entregou $${paid} e o desconhecido foi embora.`
            : 'O desconhecido viu seus bolsos vazios e decidiu ir embora.',
        healthDelta: 0,
        energyDelta: 0,
        moneyDelta: -paid,
        killed: false,
        deathCause: null,
      };
    }
    return {
      message: 'Mesmo após a tentativa de acordo, o desconhecido atacou e te matou.',
      healthDelta: -100,
      energyDelta: 0,
      moneyDelta: -paid,
      killed: true,
      deathCause: 'npc_attack',
    };
  }

  if (choiceId === 'fight') {
    if (roll < 0.45) {
      return {
        message: `Você reagiu, derrubou o desconhecido e pegou $${HOSTILE_FIGHT_REWARD} (-20 saúde, -20 energia).`,
        healthDelta: -20,
        energyDelta: -20,
        moneyDelta: HOSTILE_FIGHT_REWARD,
        killed: false,
        deathCause: null,
      };
    }
    return {
      message: 'Você enfrentou o desconhecido armado e não resistiu ao ataque.',
      healthDelta: -100,
      energyDelta: -20,
      moneyDelta: 0,
      killed: true,
      deathCause: 'npc_attack',
    };
  }

  return null;
}
