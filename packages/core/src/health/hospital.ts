import type { ActiveDialogue, DialogueOption } from '../npcs/dialogue.js';
import type { NpcAppearance } from '../npcs/personas.js';
import { hashSeed } from '../rng/prng.js';

export type PlayerConsciousness = 'awake' | 'fainting' | 'hospital_recovery';

export type CollapseCause =
  | 'starvation'
  | 'exhaustion'
  | 'combat_injury'
  | 'bleeding'
  | 'health_failure';

export interface HospitalDoctorSnapshot {
  id: string;
  name: string;
  x: number;
  y: number;
  facingAngle: number;
  appearance: NpcAppearance;
}

export const FAINT_HEALTH_THRESHOLD = 5;
export const HOSPITAL_RESCUE_NPC_RADIUS = 14;
export const HOSPITAL_FEE = 25;
export const HOSPITAL_DOCTOR_NPC_ID = 'hospital_doctor_resident';

const DOCTOR_NAMES: ReadonlyArray<string> = [
  'Dr. Rafael Mendes',
  'Dra. Helena Costa',
  'Dr. Lucas Ferreira',
  'Dra. Camila Nogueira',
];

export const DOCTOR_APPEARANCE: NpcAppearance = {
  skinHex: 0xdca37c,
  hairHex: 0x2c1b12,
  shirtHex: 0xf8fafc, // White medical coat
  pantsHex: 0x334155,
  accentHex: 0x0284c7, // Stethoscope / clinical blue accent
};

export function pickDoctorName(seed: string, day: number): string {
  const idx = hashSeed(`${seed}:doctor:${day}`) % DOCTOR_NAMES.length;
  return DOCTOR_NAMES[idx] ?? DOCTOR_NAMES[0]!;
}

function buildDiagnosisOpening(
  cause: CollapseCause,
  feeCharged: number,
  hadInjuries: boolean,
): string {
  const feeNote =
    feeCharged > 0
      ? ` Cobramos apenas uma taxa simbólica de $${feeCharged} pelo atendimento.`
      : ' Como você estava sem dinheiro no momento, o atendimento foi coberto pelo hospital público.';

  switch (cause) {
    case 'starvation':
      return `Você finalmente acordou. Um morador encontrou você desmaiado na rua e chamou socorro. Seu quadro era de hipoglicemia e desnutrição severa — você ficou tempo demais sem comer. Aplicamos soro e estabilizamos seus sinais.${feeNote}`;
    case 'exhaustion':
      return `Calma, você está no Hospital Saúde Vital. Alguém viu você desabar de exaustão e trouxe você pra cá. Seu corpo chegou ao limite por falta de descanso. Deixamos você dormir sob observação e sua pressão já voltou ao normal.${feeNote}`;
    case 'bleeding':
      return `Que bom que acordou. Trouxeram você às pressas depois que desmaiou por perda de sangue. Estancamos o sangramento, limpamos e suturamos os cortes. Mais alguns minutos sozinho e o desfecho teria sido bem pior.${feeNote}`;
    case 'combat_injury':
      return `Você está seguro aqui no Hospital Saúde Vital. Pessoas próximas chamaram ajuda quando você caiu desacordado após sofrer agressões. Tratamos seus ferimentos e contusões, e você já está fora de perigo.${feeNote}`;
    case 'health_failure':
    default: {
      const injPart = hadInjuries
        ? ' Também cuidamos dos seus ferimentos e trocamos os curativos.'
        : '';
      return `Respire fundo — você está no Hospital Saúde Vital. Você desmaiou em estado crítico, mas felizmente havia pessoas por perto para pedir socorro.${injPart} Estabilizamos sua saúde, mas precisa se cuidar melhor.${feeNote}`;
    }
  }
}

export function buildDiagnosisFollowUp(cause: CollapseCause): string {
  switch (cause) {
    case 'starvation':
      return 'Mantenha sempre algum alimento na mochila ou passe no mercado/padaria antes de sair em jornadas longas. Ignorar a fome drena sua saúde muito rápido.';
    case 'exhaustion':
      return 'Descanse na cama em casa regularmente e evite correr ou trabalhar em excesso quando estiver sem energia. Um café ajuda momentaneamente, mas não substitui uma boa noite de sono.';
    case 'bleeding':
    case 'combat_injury':
      return 'Carregue curativos ou um kit de primeiros socorros da nossa farmácia para estancar ferimentos imediatamente. E evite confrontos físicos — as pessoas da cidade reagem para se defender.';
    case 'health_failure':
    default:
      return 'Acompanhe sempre seus sinais vitais. Se voltar a desmaiar em um lugar isolado sem ninguém por perto para chamar ajuda, talvez não tenhamos como resgatar você a tempo.';
  }
}

export function createHospitalDoctorDialogue(
  doctorName: string,
  cause: CollapseCause,
  feeCharged: number,
  hadInjuries: boolean,
): ActiveDialogue {
  const options: DialogueOption[] = [
    {
      id: 'hospital:ask_advice',
      label: 'O que devo fazer para me recuperar bem?',
      tone: 'curious',
      topic: 'routine',
    },
    {
      id: 'hospital:discharge',
      label: 'Obrigado, doutor. Já consigo levantar.',
      tone: 'farewell',
      topic: 'farewell',
    },
  ];

  return {
    npcId: HOSPITAL_DOCTOR_NPC_ID,
    personaId: HOSPITAL_DOCTOR_NPC_ID,
    npcName: doctorName,
    npcAge: 41,
    npcOccupation: 'Médico Plantonista',
    npcProfile: 'pragmatico',
    npcProfileLabel: 'Hospital Saúde Vital',
    npcAppearance: { ...DOCTOR_APPEARANCE },
    npcText: buildDiagnosisOpening(cause, feeCharged, hadInjuries),
    options,
    turn: 1,
  };
}
