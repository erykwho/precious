import { DeathCause, Needs } from '../entities/types.js';
import { createPrng, hashCoords, hashSeed } from '../rng/prng.js';
import { TileCoord } from '../world/types.js';
import { ActiveRandomEvent } from './types.js';

/** Game minutes between random event rolls (1 check per in-game hour). */
export const EVENT_CHECK_INTERVAL_MINUTES = 60;

/** Minimum game minutes after an event resolves before another can trigger (12 in-game hours). */
export const EVENT_COOLDOWN_MINUTES = 720;

/** Near-zero probability (0.2% per game hour) for the dangerous NPC encounter. */
export const HOSTILE_STRANGER_CHANCE = 0.002;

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
    ? `Entregar $${HOSTILE_BRIBE_AMOUNT} (100% de sobrevivência)`
    : `Entregar tudo que tem ($${Math.round(needs.money)}) — 100% de sobrevivência`;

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

    return {
      message:
        paid > 0
          ? `Você entregou $${paid} e o desconhecido foi embora sem te ferir.`
          : 'O desconhecido viu seus bolsos vazios e foi embora sem te ferir.',
      healthDelta: 0,
      energyDelta: 0,
      moneyDelta: -paid,
      killed: false,
      deathCause: null,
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

/** Probability per in-game hour for a non-lethal everyday emergent encounter. */
export const EVERYDAY_EVENT_CHANCE = 0.05;

export type EverydayEventId = 'lost_wallet' | 'street_musician' | 'neighbor_favor';

export const EVERYDAY_EVENT_IDS: ReadonlyArray<EverydayEventId> = [
  'lost_wallet',
  'street_musician',
  'neighbor_favor',
];

export function pickEverydayEventId(seed: string, rollCounter: number): EverydayEventId {
  const r = deterministicEventRoll(seed, rollCounter, 773);
  const idx = Math.floor(r * EVERYDAY_EVENT_IDS.length) % EVERYDAY_EVENT_IDS.length;
  return EVERYDAY_EVENT_IDS[idx]!;
}

export function createEverydayEvent(id: EverydayEventId, needs: Readonly<Needs>): ActiveRandomEvent {
  if (id === 'lost_wallet') {
    return {
      id: 'lost_wallet',
      title: 'Carteira Perdida',
      description:
        'Perto do meio-fio você encontra uma carteira caída com documentos e algumas notas amassadas.',
      npc: null,
      choices: [
        {
          id: 'return_wallet',
          label: 'Procurar o dono e devolver',
          description: '60% de receber +$15 de recompensa • 100% seguro (+energia emocional se agradecer)',
        },
        {
          id: 'keep_wallet',
          label: 'Guardar o dinheiro',
          description: '+$35 imediato • -5 energia (peso na consciência)',
        },
        {
          id: 'leave_wallet',
          label: 'Entregar no balcão mais próximo',
          description: 'Sem risco e sem custo',
        },
      ],
    };
  }

  if (id === 'street_musician') {
    const canTip = needs.money >= 8;
    return {
      id: 'street_musician',
      title: 'Músico de Rua',
      description:
        'Um violonista toca uma melodia suave na esquina, trazendo um respiro em meio à rotina da cidade.',
      npc: null,
      choices: [
        {
          id: 'tip',
          label: canTip ? 'Deixar gorjeta ($8)' : 'Aplaudir com carinho (sem saldo)',
          description: canTip
            ? '-$8 • +18 energia, +4 saúde pelo bom humor'
            : '+10 energia pelo momento leve',
        },
        {
          id: 'listen',
          label: 'Ouvir uma música',
          description: '+8 energia sem gastar dinheiro',
        },
        {
          id: 'walk_past',
          label: 'Seguir caminho',
          description: 'Nada muda',
        },
      ],
    };
  }

  return {
    id: 'neighbor_favor',
    title: 'Favor de Vizinho',
    description:
      'Um morador com sacolas pesadas pede uma mão rápida para atravessar o quarteirão até o ponto.',
    npc: null,
    choices: [
      {
        id: 'help_bags',
        label: 'Ajudar com as sacolas',
        description: '-12 energia • +$22 de agradecimento',
      },
      {
        id: 'give_directions',
        label: 'Indicar um atalho rápido',
        description: '-2 energia • +$6 pelo cafezinho',
      },
      {
        id: 'decline',
        label: 'Recusar educadamente',
        description: 'Economiza energia',
      },
    ],
  };
}

export function resolveRandomEventChoice(
  eventId: string,
  choiceId: string,
  needs: Readonly<Needs>,
  roll: number,
): EventResolutionResult | null {
  if (eventId === 'hostile_stranger') {
    return resolveHostileStrangerChoice(choiceId, needs, roll);
  }

  if (eventId === 'lost_wallet') {
    if (choiceId === 'return_wallet') {
      if (roll < 0.6) {
        return {
          message: 'Você devolveu a carteira e o dono agradeceu com +$15!',
          healthDelta: 0,
          energyDelta: 4,
          moneyDelta: 15,
          killed: false,
          deathCause: null,
        };
      }
      return {
        message: 'O dono ficou muito grato por recuperar os documentos (+6 energia).',
        healthDelta: 0,
        energyDelta: 6,
        moneyDelta: 0,
        killed: false,
        deathCause: null,
      };
    }
    if (choiceId === 'keep_wallet') {
      return {
        message: 'Você pegou $35 da carteira perdida, mas saiu apressado (-5 energia).',
        healthDelta: 0,
        energyDelta: -5,
        moneyDelta: 35,
        killed: false,
        deathCause: null,
      };
    }
    if (choiceId === 'leave_wallet') {
      return {
        message: 'Você deixou a carteira em segurança no balcão da loja próxima.',
        healthDelta: 0,
        energyDelta: 0,
        moneyDelta: 0,
        killed: false,
        deathCause: null,
      };
    }
    return null;
  }

  if (eventId === 'street_musician') {
    if (choiceId === 'tip') {
      const paid = needs.money >= 8 ? 8 : 0;
      return {
        message:
          paid > 0
            ? 'Você deixou $8 ao músico e seguiu mais leve (+18 energia, +4 saúde).'
            : 'Você aplaudiu o músico e o momento alegrou seu dia (+10 energia).',
        healthDelta: paid > 0 ? 4 : 0,
        energyDelta: paid > 0 ? 18 : 10,
        moneyDelta: -paid,
        killed: false,
        deathCause: null,
      };
    }
    if (choiceId === 'listen') {
      return {
        message: 'Você parou por alguns instantes para ouvir a música (+8 energia).',
        healthDelta: 0,
        energyDelta: 8,
        moneyDelta: 0,
        killed: false,
        deathCause: null,
      };
    }
    if (choiceId === 'walk_past') {
      return {
        message: 'Você seguiu seu caminho enquanto a melodia ficava para trás.',
        healthDelta: 0,
        energyDelta: 0,
        moneyDelta: 0,
        killed: false,
        deathCause: null,
      };
    }
    return null;
  }

  if (eventId === 'neighbor_favor') {
    if (choiceId === 'help_bags') {
      return {
        message: 'Você carregou as sacolas e o morador insistiu em dar $22 (-12 energia).',
        healthDelta: 0,
        energyDelta: -12,
        moneyDelta: 22,
        killed: false,
        deathCause: null,
      };
    }
    if (choiceId === 'give_directions') {
      return {
        message: 'O atalho ajudou bastante e o vizinho pagou um cafezinho (+$6, -2 energia).',
        healthDelta: 0,
        energyDelta: -2,
        moneyDelta: 6,
        killed: false,
        deathCause: null,
      };
    }
    if (choiceId === 'decline') {
      return {
        message: 'Você se desculpou pela pressa e continuou seu trajeto.',
        healthDelta: 0,
        energyDelta: 0,
        moneyDelta: 0,
        killed: false,
        deathCause: null,
      };
    }
    return null;
  }

  return null;
}
