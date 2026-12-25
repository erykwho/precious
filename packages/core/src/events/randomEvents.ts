import { DeathCause, Needs } from '../entities/types.js';
import { createPrng, hashCoords, hashSeed } from '../rng/prng.js';
import { TileCoord } from '../world/types.js';
import { ActiveRandomEvent, FollowUpEventId, PendingFollowUpEvent, RandomEventId } from './types.js';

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
  followUp?: {
    eventId: FollowUpEventId;
    delayMinutes: number;
  };
  relationshipHint?: {
    delta: number;
    memorySummary: string;
  };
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

export type EverydayEventId =
  | 'lost_wallet'
  | 'street_musician'
  | 'neighbor_favor'
  | 'power_outage'
  | 'urgent_delivery_offer'
  | 'highway_breakdown'
  | 'neighbor_emergency';

export const ON_FOOT_EVENT_IDS: ReadonlyArray<EverydayEventId> = [
  'lost_wallet',
  'street_musician',
  'neighbor_favor',
  'power_outage',
  'neighbor_emergency',
];

export const DRIVING_EVENT_IDS: ReadonlyArray<EverydayEventId> = [
  'highway_breakdown',
  'urgent_delivery_offer',
];

export const EVERYDAY_EVENT_IDS: ReadonlyArray<EverydayEventId> = [
  'lost_wallet',
  'street_musician',
  'neighbor_favor',
  'power_outage',
  'urgent_delivery_offer',
  'highway_breakdown',
  'neighbor_emergency',
];

export const MAX_PENDING_FOLLOW_UPS = 8;

export const FOLLOW_UP_EVENT_IDS: ReadonlyArray<FollowUpEventId> = [
  'wallet_thanks',
  'neighbor_coffee',
  'power_crew_bonus',
  'musician_encore',
];

const FOLLOW_UP_ID_SET: ReadonlySet<string> = new Set<string>(FOLLOW_UP_EVENT_IDS);

const VALID_RANDOM_EVENT_ID_SET: ReadonlySet<string> = new Set<string>([
  'hostile_stranger',
  'lost_wallet',
  'street_musician',
  'neighbor_favor',
  'power_outage',
  'urgent_delivery_offer',
  'highway_breakdown',
  'neighbor_emergency',
  'fine_enforcement',
  ...FOLLOW_UP_EVENT_IDS,
]);

export function isFollowUpEventId(id: string): id is FollowUpEventId {
  return FOLLOW_UP_ID_SET.has(id);
}

export function createFollowUpEvent(
  eventId: FollowUpEventId,
  npcName?: string,
): ActiveRandomEvent {
  const neighborLabel = npcName && npcName.trim().length > 0 ? npcName.trim() : 'Um vizinho';
  if (eventId === 'wallet_thanks') {
    return {
      id: 'wallet_thanks',
      title: 'Reencontro da Carteira',
      description:
        `${neighborLabel} reconhece você na calçada e sorri: graças à carteira devolvida, conseguiu resolver todos os documentos a tempo.`,
      npc: null,
      choices: [
        {
          id: 'accept_thanks',
          label: 'Aceitar o agradecimento (+$18)',
          description: '+$18 • +8 energia pelo gesto sincero',
        },
        {
          id: 'share_smile',
          label: 'Recusar o dinheiro e desejar sorte',
          description: '+14 energia • +4 saúde pela leveza do momento',
        },
      ],
    };
  }
  if (eventId === 'power_crew_bonus') {
    return {
      id: 'power_crew_bonus',
      title: 'Gratificação da Equipe',
      description:
        'O responsável pela manutenção elétrica passa pela rua e lembra da sua ajuda durante a queda de energia no bairro.',
      npc: null,
      choices: [
        {
          id: 'collect_bonus',
          label: 'Receber a gratificação',
          description: '+$34 • -2 energia',
        },
        {
          id: 'donate_tools',
          label: 'Deixar parte para o bairro',
          description: '+$18 • +10 energia • +4 saúde',
        },
      ],
    };
  }
  if (eventId === 'musician_encore') {
    return {
      id: 'musician_encore',
      title: 'Bis na Esquina',
      description:
        'O violonista lembra do seu apoio no outro dia, acena de longe e começa uma melodia especial em homenagem à vizinhança.',
      npc: null,
      choices: [
        {
          id: 'stay_encore',
          label: 'Ouvir o bis completo',
          description: '+20 energia • +6 saúde',
        },
        {
          id: 'tip_encore',
          label: 'Apoiar com mais $5',
          description: '-$5 se houver saldo • +26 energia • +8 saúde',
        },
      ],
    };
  }
  return {
    id: 'neighbor_coffee',
    title: 'Convite de Café',
    description:
      `${neighborLabel} abre o portão e convida você para um café fresco na varanda, lembrando da ajuda que você ofereceu recentemente.`,
    npc: null,
    choices: [
      {
        id: 'join_coffee',
        label: 'Aceitar o café na varanda',
        description: '+16 energia • +6 saúde • +$10 de mimo',
      },
      {
        id: 'rain_check',
        label: 'Agradecer e combinar outro dia',
        description: '+8 energia pelo carinho',
      },
    ],
  };
}

export function resolveFollowUpEventChoice(
  eventId: FollowUpEventId,
  choiceId: string,
  needs: Readonly<Needs>,
): EventResolutionResult | null {
  if (eventId === 'wallet_thanks') {
    if (choiceId === 'accept_thanks') {
      return {
        message: 'Você aceitou o agradecimento pela carteira devolvida (+$18, +8 energia).',
        healthDelta: 0,
        energyDelta: 8,
        moneyDelta: 18,
        killed: false,
        deathCause: null,
        relationshipHint: {
          delta: 8,
          memorySummary: 'Agradeceu novamente pela carteira devolvida.',
        },
      };
    }
    if (choiceId === 'share_smile') {
      return {
        message: 'Você desejou boa sorte e seguiu o dia mais leve (+14 energia, +4 saúde).',
        healthDelta: 4,
        energyDelta: 14,
        moneyDelta: 0,
        killed: false,
        deathCause: null,
        relationshipHint: {
          delta: 12,
          memorySummary: 'Recusou recompensa extra após devolver a carteira.',
        },
      };
    }
    return null;
  }

  if (eventId === 'neighbor_coffee') {
    if (choiceId === 'join_coffee') {
      return {
        message: 'A conversa na varanda renovou suas forças (+16 energia, +6 saúde, +$10).',
        healthDelta: 6,
        energyDelta: 16,
        moneyDelta: 10,
        killed: false,
        deathCause: null,
        relationshipHint: {
          delta: 10,
          memorySummary: 'Tomamos um café na varanda em agradecimento.',
        },
      };
    }
    if (choiceId === 'rain_check') {
      return {
        message: 'Você agradeceu o convite e deixou o encontro combinado (+8 energia).',
        healthDelta: 0,
        energyDelta: 8,
        moneyDelta: 0,
        killed: false,
        deathCause: null,
        relationshipHint: {
          delta: 5,
          memorySummary: 'Agradeceu o convite de café no bairro.',
        },
      };
    }
    return null;
  }

  if (eventId === 'power_crew_bonus') {
    if (choiceId === 'collect_bonus') {
      return {
        message: 'A equipe elétrica entregou sua gratificação (+$34, -2 energia).',
        healthDelta: 0,
        energyDelta: -2,
        moneyDelta: 34,
        killed: false,
        deathCause: null,
        relationshipHint: {
          delta: 6,
          memorySummary: 'Recebeu reconhecimento pela ajuda no apagão.',
        },
      };
    }
    if (choiceId === 'donate_tools') {
      return {
        message: 'Você destinou parte do valor ao bairro e saiu satisfeito (+$18, +10 energia, +4 saúde).',
        healthDelta: 4,
        energyDelta: 10,
        moneyDelta: 18,
        killed: false,
        deathCause: null,
        relationshipHint: {
          delta: 10,
          memorySummary: 'Contribuiu com a associação do bairro após o apagão.',
        },
      };
    }
    return null;
  }

  if (eventId === 'musician_encore') {
    if (choiceId === 'stay_encore') {
      return {
        message: 'O bis trouxe calma ao quarteirão (+20 energia, +6 saúde).',
        healthDelta: 6,
        energyDelta: 20,
        moneyDelta: 0,
        killed: false,
        deathCause: null,
        relationshipHint: {
          delta: 6,
          memorySummary: 'Parou para ouvir o bis do músico na esquina.',
        },
      };
    }
    if (choiceId === 'tip_encore') {
      const paid = needs.money >= 5 ? 5 : 0;
      return {
        message:
          paid > 0
            ? 'Você apoiou o músico novamente (-$5, +26 energia, +8 saúde).'
            : 'Você aplaudiu o bis com entusiasmo (+22 energia, +6 saúde).',
        healthDelta: paid > 0 ? 8 : 6,
        energyDelta: paid > 0 ? 26 : 22,
        moneyDelta: -paid,
        killed: false,
        deathCause: null,
        relationshipHint: {
          delta: paid > 0 ? 10 : 6,
          memorySummary: 'Prestigiou o bis musical na esquina.',
        },
      };
    }
    return null;
  }

  return null;
}

export function sanitizePendingFollowUps(raw: unknown): PendingFollowUpEvent[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const out: PendingFollowUpEvent[] = [];
  const seenIds = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const candidate = item as Partial<PendingFollowUpEvent>;
    if (
      typeof candidate.id !== 'string' ||
      candidate.id.trim().length === 0 ||
      seenIds.has(candidate.id.trim()) ||
      typeof candidate.eventId !== 'string' ||
      !isFollowUpEventId(candidate.eventId) ||
      typeof candidate.triggerAtMinute !== 'number' ||
      !Number.isFinite(candidate.triggerAtMinute) ||
      candidate.triggerAtMinute < 0 ||
      typeof candidate.sourceEventId !== 'string' ||
      !VALID_RANDOM_EVENT_ID_SET.has(candidate.sourceEventId)
    ) {
      continue;
    }
    const cleanId = candidate.id.trim();
    seenIds.add(cleanId);
    const cleanNpcName =
      typeof candidate.npcName === 'string' && candidate.npcName.trim().length > 0
        ? candidate.npcName.trim().slice(0, 64)
        : undefined;
    out.push({
      id: cleanId,
      eventId: candidate.eventId,
      triggerAtMinute: Math.max(0, candidate.triggerAtMinute),
      sourceEventId: candidate.sourceEventId as RandomEventId,
      ...(cleanNpcName ? { npcName: cleanNpcName } : {}),
    });
  }
  out.sort((a, b) => a.triggerAtMinute - b.triggerAtMinute);
  return out.slice(0, MAX_PENDING_FOLLOW_UPS);
}

export function pickEverydayEventId(seed: string, rollCounter: number): EverydayEventId {
  const r = deterministicEventRoll(seed, rollCounter, 773);
  const idx = Math.floor(r * EVERYDAY_EVENT_IDS.length) % EVERYDAY_EVENT_IDS.length;
  return EVERYDAY_EVENT_IDS[idx]!;
}

export function pickOnFootEventId(seed: string, rollCounter: number): EverydayEventId {
  const r = deterministicEventRoll(seed, rollCounter, 773);
  const idx = Math.floor(r * ON_FOOT_EVENT_IDS.length) % ON_FOOT_EVENT_IDS.length;
  return ON_FOOT_EVENT_IDS[idx]!;
}

export function pickDrivingEventId(
  seed: string,
  rollCounter: number,
  preferBreakdown = false,
): EverydayEventId {
  const r = deterministicEventRoll(seed, rollCounter, 787);
  if (preferBreakdown && r < 0.72) {
    return 'highway_breakdown';
  }
  const idx = Math.floor(r * DRIVING_EVENT_IDS.length) % DRIVING_EVENT_IDS.length;
  return DRIVING_EVENT_IDS[idx]!;
}

export const FINE_ENFORCEMENT_THRESHOLD = 150;
export const FINE_CREDIT_BLOCK_THRESHOLD = 250;

export function createFineEnforcementEvent(
  unpaidFines: number,
  money: number,
  socialLevel = 1,
): ActiveRandomEvent {
  const fineAmt = Math.max(0, Math.round(unpaidFines));
  const payable = Math.min(fineAmt, Math.max(0, Math.round(money)));
  const negotiateChancePct = Math.min(85, 35 + Math.max(0, socialLevel - 1) * 4);
  return {
    id: 'fine_enforcement',
    title: 'Blitz de Trânsito',
    description: `Um agente de trânsito identifica $${fineAmt} em multas pendentes no seu registro e pede regularização imediata.`,
    npc: null,
    choices: [
      {
        id: 'pay_fines',
        label: payable > 0 ? `Pagar agora ($${payable})` : 'Sem saldo para pagar agora',
        description:
          payable >= fineAmt
            ? 'Quita 100% das multas e libera seu registro'
            : payable > 0
              ? `Abate $${payable} do saldo devedor`
              : 'Mantém pendência com advertência formal',
      },
      {
        id: 'negotiate_fines',
        label: 'Negociar parcelamento / desconto',
        description: `${negotiateChancePct}% de reduzir 25% do valor (Comunicação Nv.${Math.max(1, Math.trunc(socialLevel))})`,
      },
      {
        id: 'take_warning',
        label: 'Receber advertência e seguir',
        description: 'Zero custo imediato, mas juros e bloqueio continuam correndo',
      },
    ],
  };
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

  if (id === 'power_outage') {
    return {
      id: 'power_outage',
      title: 'Queda de Energia no Bairro',
      description:
        'A luz pisca e apaga em metade do quarteirão. Um técnico comunitário pede ajuda para improvisar iluminação.',
      npc: null,
      choices: [
        {
          id: 'help_crew',
          label: 'Ajudar na checagem do poste',
          description: '-10 energia • +$26 pela colaboração',
        },
        {
          id: 'wait_out',
          label: 'Aguardar o retorno da luz',
          description: '+6 energia descansando em silêncio',
        },
        {
          id: 'buy_candles',
          label: 'Comprar velas e lanterna ($6)',
          description: needs.money >= 6 ? '-$6 • +12 energia (casa segura)' : 'Sem saldo: apenas observa',
        },
      ],
    };
  }

  if (id === 'urgent_delivery_offer') {
    return {
      id: 'urgent_delivery_offer',
      title: 'Encomenda Urgente',
      description:
        'Um comerciante acena da calçada oferecendo um bico rápido: levar uma caixa lacrada até o outro lado do bairro.',
      npc: null,
      choices: [
        {
          id: 'accept_rush',
          label: 'Aceitar o bico rápido',
          description: '-14 energia • +$32 imediato',
        },
        {
          id: 'negotiate',
          label: 'Negociar valor maior',
          description: '60% de fechar por +$45 • -10 energia',
        },
        {
          id: 'pass_offer',
          label: 'Recusar por agora',
          description: 'Economiza energia',
        },
      ],
    };
  }

  if (id === 'highway_breakdown') {
    return {
      id: 'highway_breakdown',
      title: 'Pane no Acostamento',
      description:
        'Um motorista está parado com o capô aberto e pisca-alerta ligado perto da saída para a rodovia.',
      npc: null,
      choices: [
        {
          id: 'help_jumpstart',
          label: 'Ajudar a empurrar / revisar',
          description: '-15 energia • +$30 de gratidão',
        },
        {
          id: 'call_tow',
          label: 'Emprestar celular para o guincho',
          description: '-2 energia • +$10 de agradecimento',
        },
        {
          id: 'drive_on',
          label: 'Seguir viagem',
          description: 'Nada muda',
        },
      ],
    };
  }

  if (id === 'neighbor_emergency') {
    return {
      id: 'neighbor_emergency',
      title: 'Vizinho Precisando de Ajuda',
      description:
        'Um morador idoso torceu o tornozelo na calçada e precisa de apoio para voltar para casa ou chamar ajuda.',
      npc: null,
      choices: [
        {
          id: 'escort_home',
          label: 'Apoiar até a porta de casa',
          description: '-12 energia • +$20 e +5 saúde (gratidão)',
        },
        {
          id: 'call_clinic',
          label: 'Avisar o Hospital Saúde Vital',
          description: '-4 energia • +$8 de agradecimento',
        },
        {
          id: 'keep_going',
          label: 'Dizer que está atrasado',
          description: '-4 energia (consciência pesada)',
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
  if (isFollowUpEventId(eventId)) {
    return resolveFollowUpEventChoice(eventId, choiceId, needs);
  }
  if (eventId === 'hostile_stranger') {
    return resolveHostileStrangerChoice(choiceId, needs, roll);
  }

  if (eventId === 'lost_wallet') {
    if (choiceId === 'return_wallet') {
      const followUp = {
        eventId: 'wallet_thanks' as const,
        delayMinutes: 1440 + Math.round(Math.max(0, Math.min(0.999, roll)) * 720),
      };
      const relationshipHint = {
        delta: 10,
        memorySummary: 'Devolveu uma carteira perdida no bairro.',
      };
      if (roll < 0.6) {
        return {
          message: 'Você devolveu a carteira e o dono agradeceu com +$15!',
          healthDelta: 0,
          energyDelta: 4,
          moneyDelta: 15,
          killed: false,
          deathCause: null,
          followUp,
          relationshipHint,
        };
      }
      return {
        message: 'O dono ficou muito grato por recuperar os documentos (+6 energia).',
        healthDelta: 0,
        energyDelta: 6,
        moneyDelta: 0,
        killed: false,
        deathCause: null,
        followUp,
        relationshipHint,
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
        followUp: {
          eventId: 'musician_encore',
          delayMinutes: 1440 + Math.round(Math.max(0, Math.min(0.999, roll)) * 720),
        },
        relationshipHint: {
          delta: 8,
          memorySummary: 'Apoiou o músico de rua na esquina.',
        },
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
        followUp: {
          eventId: 'neighbor_coffee',
          delayMinutes: 1440 + Math.round(Math.max(0, Math.min(0.999, roll)) * 720),
        },
        relationshipHint: {
          delta: 10,
          memorySummary: 'Ajudou a carregar sacolas pesadas.',
        },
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

  if (eventId === 'power_outage') {
    if (choiceId === 'help_crew') {
      return {
        message: 'Você auxiliou o técnico na checagem e recebeu +$26 (-10 energia).',
        healthDelta: 0,
        energyDelta: -10,
        moneyDelta: 26,
        killed: false,
        deathCause: null,
        followUp: {
          eventId: 'power_crew_bonus',
          delayMinutes: 1620 + Math.round(Math.max(0, Math.min(0.999, roll)) * 540),
        },
        relationshipHint: {
          delta: 8,
          memorySummary: 'Colaborou durante a queda de energia do bairro.',
        },
      };
    }
    if (choiceId === 'wait_out') {
      return {
        message: 'Você aproveitou o silêncio da noite para descansar (+6 energia).',
        healthDelta: 0,
        energyDelta: 6,
        moneyDelta: 0,
        killed: false,
        deathCause: null,
      };
    }
    if (choiceId === 'buy_candles') {
      const paid = needs.money >= 6 ? 6 : 0;
      return {
        message:
          paid > 0
            ? 'Você comprou velas e uma lanterna (-$6, +12 energia).'
            : 'Sem saldo para velas, você aguardou a energia voltar em segurança.',
        healthDelta: 0,
        energyDelta: paid > 0 ? 12 : 2,
        moneyDelta: -paid,
        killed: false,
        deathCause: null,
      };
    }
    return null;
  }

  if (eventId === 'urgent_delivery_offer') {
    if (choiceId === 'accept_rush') {
      return {
        message: 'Entrega rápida concluída! Você recebeu +$32 (-14 energia).',
        healthDelta: 0,
        energyDelta: -14,
        moneyDelta: 32,
        killed: false,
        deathCause: null,
      };
    }
    if (choiceId === 'negotiate') {
      if (roll < 0.6) {
        return {
          message: 'Você negociou bem e fechou a entrega por +$45 (-10 energia)!',
          healthDelta: 0,
          energyDelta: -10,
          moneyDelta: 45,
          killed: false,
          deathCause: null,
        };
      }
      return {
        message: 'O comerciante achou caro demais e seguiu procurando outro motorista (-4 energia).',
        healthDelta: 0,
        energyDelta: -4,
        moneyDelta: 0,
        killed: false,
        deathCause: null,
      };
    }
    if (choiceId === 'pass_offer') {
      return {
        message: 'Você recusou o bico e preservou suas forças.',
        healthDelta: 0,
        energyDelta: 0,
        moneyDelta: 0,
        killed: false,
        deathCause: null,
      };
    }
    return null;
  }

  if (eventId === 'highway_breakdown') {
    if (choiceId === 'help_jumpstart') {
      return {
        message: 'Você ajudou a religar o carro no acostamento e ganhou +$30 (-15 energia).',
        healthDelta: 0,
        energyDelta: -15,
        moneyDelta: 30,
        killed: false,
        deathCause: null,
      };
    }
    if (choiceId === 'call_tow') {
      return {
        message: 'Você emprestou o celular para o guincho e recebeu +$10 (-2 energia).',
        healthDelta: 0,
        energyDelta: -2,
        moneyDelta: 10,
        killed: false,
        deathCause: null,
      };
    }
    if (choiceId === 'drive_on') {
      return {
        message: 'Você seguiu viagem mantendo o foco na estrada.',
        healthDelta: 0,
        energyDelta: 0,
        moneyDelta: 0,
        killed: false,
        deathCause: null,
      };
    }
    return null;
  }

  if (eventId === 'neighbor_emergency') {
    if (choiceId === 'escort_home') {
      return {
        message: 'Você acompanhou o morador até a porta e recebeu +$20 e um sorriso sincero (-12 energia, +5 saúde).',
        healthDelta: 5,
        energyDelta: -12,
        moneyDelta: 20,
        killed: false,
        deathCause: null,
        followUp: {
          eventId: 'neighbor_coffee',
          delayMinutes: 1440 + Math.round(Math.max(0, Math.min(0.999, roll)) * 480),
        },
        relationshipHint: {
          delta: 14,
          memorySummary: 'Apoiou um morador machucado até em casa.',
        },
      };
    }
    if (choiceId === 'call_clinic') {
      return {
        message: 'O hospital enviou atendimento rápido e você ganhou +$8 (-4 energia).',
        healthDelta: 0,
        energyDelta: -4,
        moneyDelta: 8,
        killed: false,
        deathCause: null,
      };
    }
    if (choiceId === 'keep_going') {
      return {
        message: 'Você seguiu apressado, mas a cena pesou no seu humor (-4 energia).',
        healthDelta: 0,
        energyDelta: -4,
        moneyDelta: 0,
        killed: false,
        deathCause: null,
      };
    }
    return null;
  }

  return null;
}
