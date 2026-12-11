import { FoodItemId, ShopKind } from '../inventory/items.js';
import { hashCoords } from '../rng/prng.js';
import { BuildingKind, CityId, RoomKind } from '../world/types.js';

export const BUS_FARE = 4;
export const VENDING_PRICE = 4;
export const CLINIC_CARE_COST = 15;
export const EMERGENCY_FUEL_COST = 6;
export const EMERGENCY_FUEL_AMOUNT = 25;
export const MAX_CAR_FUEL = 100;
export const CAR_FUEL_PER_TILE = 0.15;
export const ATM_DAILY_BONUS = 5;

export const TV_BROADCASTS: ReadonlyArray<string> = [
  'TV Local: Feira de produtores movimenta a Praça Aurora nesta manhã.',
  'TV Local: Trânsito livre na ligação entre Vila Aurora e Porto Sol.',
  'TV Local: Clínica Saúde Vital recomenda hidratação e pausas durante o expediente.',
  'TV Local: Padaria da Vila lança fornada especial de pão de queijo e croissant.',
  'TV Local: Mirante do Porto recebe visitantes ao entardecer com vista costeira.',
  'TV Local: Livraria da Serra promove encontro de leitores com novos títulos.',
  'TV Local: Posto Sol informa estoque completo de combustível na rodovia.',
  'TV Local: Transporte coletivo opera regularmente entre as três cidades por $4.',
  'TV Local: Parque da Serra conclui manutenção das trilhas ao redor do lago.',
  'TV Local: Boletim comunitário incentiva vizinhos a cuidar das calçadas.',
];

export const RADIO_BROADCASTS: ReadonlyArray<string> = [
  'Rádio Aurora FM: Tocando clássicos acústicos para acompanhar sua rotina.',
  'Rádio Porto Sol: Dica do dia — um café expresso renova sua energia em segundos.',
  'Rádio Serra Verde: Brisa fresca nas montanhas, ótimo dia para caminhar no parque.',
  'Rádio Regional: Lembre-se de checar o combustível antes de viagens longas.',
  'Rádio Regional: Caixas eletrônicos oferecem rendimento diário aos moradores.',
  'Rádio Aurora FM: Notícias do comércio — mercados e padarias abastecidos hoje.',
  'Rádio Porto Sol: Melodias instrumentais suaves para relaxar em casa.',
  'Rádio Serra Verde: Guia da Cidade disponível na Livraria da Serra.',
  'Rádio Regional: Dica de segurança — feche cortinas e tranque portas ao descansar.',
  'Rádio Aurora FM: Previsão de céu aberto e boa visibilidade nas avenidas.',
];

export const KNOCK_RESPONSES_DAY: ReadonlyArray<string> = [
  'Você bateu na porta. Uma voz responde lá dentro: "Oi vizinho! Estou ocupado agora, nos vemos na rua!"',
  'Você bateu na porta. Ninguém atendeu — parece que o morador saiu para passear.',
  'Você bateu na porta. Alguém acena pela janela: "Tudo certo por aqui, obrigado pela visita!"',
  'Você bateu na porta. Passos suaves se afastam — o vizinho está descansando.',
  'Você bateu na porta. Uma voz simpática diz: "Estou preparando o almoço, já já desço até a praça!"',
];

export const KNOCK_RESPONSES_NIGHT: ReadonlyArray<string> = [
  'Você bateu na porta. Silêncio absoluto — os vizinhos já estão dormindo.',
  'Você bateu na porta. Uma voz sonolenta murmura: "Já está tarde, conversamos amanhã!"',
  'Você bateu na porta. As luzes estão apagadas e ninguém respondeu.',
];

export type SearchableContainerKind =
  | 'fridge'
  | 'cabinet'
  | 'bookshelf'
  | 'mailbox'
  | 'trash_bin'
  | 'dumpster';

export interface ContainerLootResult {
  itemId?: FoodItemId;
  money?: number;
  message: string;
}

const CABINET_LOOT: ReadonlyArray<FoodItemId> = [
  'canned_soup',
  'cereal_bar',
  'water_bottle',
  'chips',
  'bandage',
];
const BOOKSHELF_LOOT: ReadonlyArray<FoodItemId> = ['city_guide', 'novel_book'];
const FRIDGE_LOOT: ReadonlyArray<FoodItemId> = ['apple', 'banana', 'orange_juice', 'water_bottle'];
const TRASH_LOOT: ReadonlyArray<FoodItemId> = ['water_bottle', 'chips', 'canned_soup'];

export function pickContainerLoot(
  containerKind: SearchableContainerKind,
  seedHash: number,
  tx: number,
  ty: number,
): ContainerLootResult {
  const h = hashCoords(seedHash ^ 0x51a7f3, tx, ty);
  const roll = h % 100;

  if (containerKind === 'mailbox') {
    if (roll < 45) {
      const coins = 2 + (h % 5);
      return {
        money: coins,
        message: `Você checou a caixa de correio e encontrou um cupom de reembolso (+$${coins})!`,
      };
    }
    if (roll < 70) {
      return {
        itemId: 'city_guide',
        message: 'Você encontrou um folheto do Guia da Cidade na caixa de correio!',
      };
    }
    return {
      message: 'Apenas correspondências antigas e panfletos na caixa de correio.',
    };
  }

  if (containerKind === 'bookshelf') {
    if (roll < 65) {
      const itemId = BOOKSHELF_LOOT[h % BOOKSHELF_LOOT.length]!;
      return {
        itemId,
        message: `Você vasculhou a estante e encontrou um livro disponível!`,
      };
    }
    return {
      message: 'Você folheou alguns volumes na estante, mas não levou nada.',
    };
  }

  if (containerKind === 'cabinet') {
    if (roll < 75) {
      const itemId = CABINET_LOOT[h % CABINET_LOOT.length]!;
      return {
        itemId,
        message: 'Você vasculhou o armário e encontrou um suprimento guardado!',
      };
    }
    return {
      message: 'Você abriu o armário, mas havia apenas utensílios vazios.',
    };
  }

  if (containerKind === 'fridge') {
    if (roll < 70) {
      const itemId = FRIDGE_LOOT[h % FRIDGE_LOOT.length]!;
      return {
        itemId,
        message: 'Você encontrou um lanche fresco na geladeira!',
      };
    }
    return {
      message: 'A geladeira está quase vazia por aqui.',
    };
  }

  // trash_bin / dumpster
  if (roll < 35) {
    const coins = 1 + (h % 4);
    return {
      money: coins,
      message: `Você revirou a lixeira e encontrou moedas perdidas (+$${coins}).`,
    };
  }
  if (roll < 65) {
    const itemId = TRASH_LOOT[h % TRASH_LOOT.length]!;
    return {
      itemId,
      message: 'Você encontrou um item lacrado descartado na lixeira.',
    };
  }
  return {
    message: 'Nada aproveitável encontrado por aqui.',
  };
}

export function getShopKindForBuilding(kind: BuildingKind): ShopKind | null {
  switch (kind) {
    case 'market_building':
    case 'gas_station':
    case 'office_plaza':
      return 'market';
    case 'cafe':
      return 'cafe';
    case 'bakery':
      return 'bakery';
    case 'clinic':
      return 'clinic';
    case 'bookstore':
      return 'bookstore';
    default:
      return null;
  }
}

export const ROOM_DISPLAY_NAMES: Record<RoomKind, string> = {
  bedroom: 'Quarto',
  bathroom: 'Banheiro',
  kitchen: 'Cozinha',
  living_room: 'Sala',
  retail: 'Loja',
  cafe_floor: 'Salão do Café',
  clinic_room: 'Consultório',
  office: 'Escritório',
  library: 'Livraria',
  civic_lobby: 'Salão Cívico',
  hallway: 'Corredor',
  storage: 'Depósito',
};

export const CITY_DISPLAY_NAMES: Record<CityId, string> = {
  vila_aurora: 'Vila Aurora',
  porto_sol: 'Porto Sol',
  serra_verde: 'Serra Verde',
};

export function pickVendingItem(seedHash: number, tx: number, ty: number, counter: number): FoodItemId {
  const pool: ReadonlyArray<FoodItemId> = ['water_bottle', 'cereal_bar', 'chips', 'orange_juice'];
  const h = hashCoords(seedHash ^ (counter * 2654435761), tx, ty);
  return pool[h % pool.length]!;
}
