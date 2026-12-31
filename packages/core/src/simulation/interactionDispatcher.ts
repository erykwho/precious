import { formatClockTime } from '../clock/clock.js';
import { WorldInteractionOption } from '../entities/types.js';
import {
  FOOD_CATALOG,
  INVENTORY_MAX_ITEMS,
  SHOP_CATALOGS,
  countInventoryItems,
  isWeaponItem,
} from '../inventory/items.js';
import {
  CAR_EMERGENCY_REPAIR_FEE,
  CAR_EMERGENCY_REPAIR_TARGET,
  CAR_EMERGENCY_REPAIR_THRESHOLD,
  MAX_CAR_HEALTH,
  computeCarRepairCost,
  createDefaultCarDamageZones,
  syncCarLightDamageFlags,
} from '../physics/carCondition.js';
import { hashCoords } from '../rng/prng.js';
import { FIXED_CITIES } from '../world/fixedWorld.js';
import { PLAYER_HOME_ID } from '../world/houseBlueprint.js';
import {
  CityId,
  FurnitureProp,
  Poi,
  getEdgeKeyBetween,
  isEdgeBlockingMovement,
  parseEdgeKey,
  roomKey,
} from '../world/types.js';
import { findNearestSafeOutdoorTileInCity } from './devTools.js';
import { payTrafficFines } from './economyAndProgression.js';
import {
  EngineMutableState,
  addItemToSlots,
  clampNeed,
  emitWorldFeedback,
  isPlayerHomeEdge,
  markMorningChecklistStep,
  pushLog,
  recomputeVisibility,
} from './engineState.js';
import { attackNearestNpc } from './inventoryAndCombat.js';
import { enterCar, honkCarHorn, toggleCarHeadlights } from './vehicleSimulation.js';
import {
  ATM_DAILY_BONUS,
  BUS_FARE,
  CITY_DISPLAY_NAMES,
  CLINIC_CARE_COST,
  EMERGENCY_FUEL_AMOUNT,
  EMERGENCY_FUEL_COST,
  KNOCK_RESPONSES_DAY,
  KNOCK_RESPONSES_NIGHT,
  MAX_CAR_FUEL,
  RADIO_BROADCASTS,
  ROOM_DISPLAY_NAMES,
  SearchableContainerKind,
  TV_BROADCASTS,
  VENDING_PRICE,
  getShopKindForBuilding,
  pickContainerLoot,
  pickVendingItem,
} from './worldInteractions.js';

export interface InteractionCallbacks {
  startFurnitureAction: (furniture: FurnitureProp) => boolean;
  startPoiAction: (poi: Poi) => boolean;
}

export function computeNearbyInteractions(s: EngineMutableState): WorldInteractionOption[] {
  if (s.status === 'dead' || s.activeEvent !== null || s.activeDialogue !== null) {
    s.cachedNearbyInteractionsKey = 'blocked';
    s.cachedNearbyInteractions = [];
    return [];
  }

  const px = s.player.tileX;
  const py = s.player.tileY;
  const weaponEquipped =
    !s.car.inCar &&
    Boolean(s.player.equippedWeaponId && isWeaponItem(s.player.equippedWeaponId));
  let nearbyCacheKey = '';
  if (!weaponEquipped) {
    const brightDayOff =
      s.clock.hour >= 7 && s.clock.hour <= 17 && s.weather.kind === 'clear' ? 1 : 0;
    const moneyBucket = Math.floor(s.player.needs.money * 100);
    const invFull = countInventoryItems(s.inventoryItems) >= INVENTORY_MAX_ITEMS ? 1 : 0;
    const currentRoom =
      s.player.currentBuildingId !== null ? s.world.getRoomAt(px, py) : null;
    const litFlag =
      currentRoom && s.player.currentBuildingId !== null
        ? s.litRooms.has(roomKey(s.player.currentBuildingId, currentRoom))
          ? 1
          : 0
        : -1;
    const edgeN = s.world.getEdgeBetween(px, py, px, py - 1) ?? '';
    const edgeS = s.world.getEdgeBetween(px, py, px, py + 1) ?? '';
    const edgeW = s.world.getEdgeBetween(px, py, px - 1, py) ?? '';
    const edgeE = s.world.getEdgeBetween(px, py, px + 1, py) ?? '';
    let localSetSig = '';
    if (!s.car.inCar) {
      const localCoords = [
        [px, py],
        [px, py - 1],
        [px, py + 1],
        [px - 1, py],
        [px + 1, py],
      ] as const;
      for (const [lx, ly] of localCoords) {
        const eKey = lx !== px || ly !== py ? getEdgeKeyBetween(px, py, lx, ly) : null;
        if (eKey) {
          localSetSig += `${s.openWindows.has(eKey) ? 'W' : 'w'}${s.closedCurtains.has(eKey) ? 'C' : 'c'}`;
        }
        const furn = s.world.getFurnitureAt(lx, ly);
        if (furn) {
          localSetSig += `F${s.searchedContainers.has(furn.id) ? 1 : 0}${s.activeAppliances.has(furn.id) ? 1 : 0}`;
        }
        const prop = s.world.getStreetPropAt(lx, ly);
        if (prop && prop.interactive) {
          localSetSig += `P${s.searchedContainers.has(prop.id) ? 1 : 0}`;
        }
      }
    }
    nearbyCacheKey = `${px},${py}|${s.player.currentBuildingId ?? ''}|${s.car.inCar ? 1 : 0}|${s.car.tileX},${s.car.tileY}|${s.car.headlightsOn ? 1 : 0}|${Math.round(s.carFuel)}|${Math.round(s.carHealth)}|${s.hasCarInsurance ? 1 : 0}|${moneyBucket}|${invFull}|${s.unpaidFines}|${brightDayOff}|${litFlag}|${edgeN},${edgeS},${edgeW},${edgeE}|${localSetSig}`;
    if (nearbyCacheKey === s.cachedNearbyInteractionsKey) {
      return s.cachedNearbyInteractions.slice();
    }
  }

  const options: WorldInteractionOption[] = [];

  if (!s.car.inCar && s.player.equippedWeaponId && isWeaponItem(s.player.equippedWeaponId)) {
    const weapon = FOOD_CATALOG[s.player.equippedWeaponId];
    const range = (weapon.weaponStats?.range ?? 1.5) + 0.55;
    const targetNpc = s.npcManager.findNearestConsciousNpc(s.player.x, s.player.y, range);
    if (targetNpc) {
      options.push({
        id: `melee:attack:${targetNpc.id}`,
        kind: 'melee_attack',
        label: `Golpear ${targetNpc.name}`,
        icon: weapon.icon,
        targetTx: targetNpc.tileX,
        targetTy: targetNpc.tileY,
        targetNpcId: targetNpc.id,
        priority: 98,
        disabled: s.player.attackCooldown > 0,
        detail: weapon.name,
      });
    }
  }

  if (s.car.inCar) {
    // Scan for fuel_pump within Manhattan distance <= 3
    let foundPump = false;
    for (let dy = -3; dy <= 3 && !foundPump; dy += 1) {
      for (let dx = -3; dx <= 3 && !foundPump; dx += 1) {
        if (Math.abs(dx) + Math.abs(dy) > 3) {
          continue;
        }
        const prop = s.world.getStreetPropAt(px + dx, py + dy);
        if (prop && prop.kind === 'fuel_pump') {
          const needed = Math.max(0, MAX_CAR_FUEL - Math.round(s.carFuel));
          const cost = needed > 0 ? Math.max(2, Math.ceil(needed * 0.25)) : 0;
          options.push({
            id: `car:refuel:${prop.id}`,
            kind: 'car_refuel',
            label: needed > 0 ? `Abastecer ($${cost})` : 'Tanque Cheio',
            icon: '⛽',
            targetTx: prop.tx,
            targetTy: prop.ty,
            priority: 95,
            disabled: needed <= 0 || s.player.needs.money < cost,
            detail: needed > 0 ? `Encher tanque (${Math.round(s.carFuel)}% → 100%)` : 'Tanque já está cheio',
          });
          const baseRepair = computeCarRepairCost(s.carHealth);
          const repairCost =
            baseRepair > 0 && s.hasCarInsurance
              ? Math.max(1, Math.round(baseRepair * 0.5))
              : baseRepair;
          if (repairCost > 0) {
            options.push({
              id: `car:repair:${prop.id}`,
              kind: 'car_repair',
              label: s.hasCarInsurance
                ? `Consertar ($${repairCost}, Seguro)`
                : `Consertar Carro ($${repairCost})`,
              icon: '🔧',
              targetTx: prop.tx,
              targetTy: prop.ty,
              priority: 94,
              disabled: s.player.needs.money < repairCost,
              detail: `Restaura saúde do carro (${Math.round(s.carHealth)}% → 100%)`,
            });
          }
          foundPump = true;
        }
      }
    }

    if (s.carFuel <= 10) {
      const fee = s.player.needs.money >= EMERGENCY_FUEL_COST ? EMERGENCY_FUEL_COST : 0;
      options.push({
        id: 'car:emergency_fuel',
        kind: 'car_emergency_fuel',
        label: fee > 0 ? `Galão Emergência ($${fee})` : 'Galão Emergência (Grátis)',
        icon: '🛢️',
        targetTx: s.car.tileX,
        targetTy: s.car.tileY,
        priority: 96,
        detail: `Reabastece até ${EMERGENCY_FUEL_AMOUNT}% para chegar ao Posto Sol`,
      });
    }

    if (s.carHealth <= CAR_EMERGENCY_REPAIR_THRESHOLD) {
      const fee =
        s.player.needs.money >= CAR_EMERGENCY_REPAIR_FEE ? CAR_EMERGENCY_REPAIR_FEE : 0;
      options.push({
        id: 'car:emergency_repair',
        kind: 'car_emergency_repair',
        label: fee > 0 ? `Reparo Emergência ($${fee})` : 'Reparo Emergência (Grátis)',
        icon: '🛠️',
        targetTx: s.car.tileX,
        targetTy: s.car.tileY,
        priority: 97,
        detail: `Repara o carro até ${CAR_EMERGENCY_REPAIR_TARGET}% para seguir até o posto`,
      });
    }

    options.push({
      id: 'car:headlights',
      kind: 'car_headlights',
      label: s.car.headlightsOn ? 'Apagar Faróis' : 'Acender Faróis',
      icon: '💡',
      targetTx: s.car.tileX,
      targetTy: s.car.tileY,
      priority: 76,
      detail: 'Alterna os faróis do carro (L)',
    });
    options.push({
      id: 'car:horn',
      kind: 'car_horn',
      label: 'Buzinar',
      icon: '📣',
      targetTx: s.car.tileX,
      targetTy: s.car.tileY,
      priority: 74,
      detail: 'Toca a buzina e alerta pedestres próximos (H)',
    });

    return options.sort((a, b) => b.priority - a.priority);
  }

  // 1. Scan 4 adjacent edges (doors, home locks, neighbor knocks, windows, curtains)
  const cardinals: ReadonlyArray<readonly [number, number]> = [
    [0, -1],
    [0, 1],
    [-1, 0],
    [1, 0],
  ];
  for (const [dx, dy] of cardinals) {
    const nx = px + dx;
    const ny = py + dy;
    const eKey = getEdgeKeyBetween(px, py, nx, ny);
    if (!eKey) {
      continue;
    }
    const parsed = parseEdgeKey(eKey);
    if (!parsed) {
      continue;
    }
    const edge = s.world.getEdgeBetween(px, py, nx, ny);

    if (edge === 'door_open' || edge === 'door_closed') {
      options.push({
        id: `door:toggle:${eKey}`,
        kind: 'door_toggle',
        label: edge === 'door_open' ? 'Fechar Porta' : 'Abrir Porta',
        icon: '🚪',
        targetTx: parsed.tx,
        targetTy: parsed.ty,
        edgeSide: parsed.side,
        priority: 82,
      });
      if (isPlayerHomeEdge(s, eKey)) {
        options.push({
          id: `door:lock:${eKey}`,
          kind: 'door_lock',
          label: 'Trancar Porta',
          icon: '🔒',
          targetTx: parsed.tx,
          targetTy: parsed.ty,
          edgeSide: parsed.side,
          priority: 76,
        });
      }
    } else if (edge === 'door_locked') {
      if (isPlayerHomeEdge(s, eKey)) {
        options.push({
          id: `door:lock:${eKey}`,
          kind: 'door_lock',
          label: 'Destrancar Porta',
          icon: '🔓',
          targetTx: parsed.tx,
          targetTy: parsed.ty,
          edgeSide: parsed.side,
          priority: 86,
        });
      } else {
        options.push({
          id: `door:knock:${eKey}`,
          kind: 'door_knock',
          label: 'Bater na Porta',
          icon: '✊',
          targetTx: parsed.tx,
          targetTy: parsed.ty,
          edgeSide: parsed.side,
          priority: 80,
        });
      }
    } else if (edge === 'window' && s.player.currentBuildingId !== null) {
      const isOpen = s.openWindows.has(eKey);
      const isCurtainClosed = s.closedCurtains.has(eKey);
      options.push({
        id: `curtain:toggle:${eKey}`,
        kind: 'curtain_toggle',
        label: isCurtainClosed ? 'Abrir Cortina' : 'Fechar Cortina',
        icon: '🪟',
        targetTx: parsed.tx,
        targetTy: parsed.ty,
        edgeSide: parsed.side,
        priority: 74,
      });
      options.push({
        id: `window:toggle:${eKey}`,
        kind: 'window_toggle',
        label: isOpen ? 'Fechar Janela' : 'Abrir Janela',
        icon: '🌬️',
        targetTx: parsed.tx,
        targetTy: parsed.ty,
        edgeSide: parsed.side,
        priority: 72,
      });
    }
  }

  // 2. Current room light switch
  if (s.player.currentBuildingId !== null) {
    const currentRoom = s.world.getRoomAt(px, py);
    if (currentRoom) {
      const rKey = roomKey(s.player.currentBuildingId, currentRoom);
      const isLit = s.litRooms.has(rKey);
      const roomLabel = ROOM_DISPLAY_NAMES[currentRoom] ?? 'Cômodo';
      const brightDayOff =
        !isLit && s.clock.hour >= 7 && s.clock.hour <= 17 && s.weather.kind === 'clear';
      options.push({
        id: `light:toggle:${rKey}`,
        kind: 'light_toggle',
        label: isLit ? `Apagar Luz (${roomLabel})` : `Acender Luz (${roomLabel})`,
        icon: '💡',
        targetTx: px,
        targetTy: py,
        priority: brightDayOff ? 42 : 64,
      });
    }
  }

  // 3. Adjacent interior furniture & appliances
  for (const [dx, dy] of cardinals) {
    const fx = px + dx;
    const fy = py + dy;
    if (isEdgeBlockingMovement(s.world.getEdgeBetween(px, py, fx, fy))) {
      continue;
    }
    const furniture = s.world.getFurnitureAt(fx, fy);
    if (!furniture) {
      continue;
    }
    const building = s.world.getBuildingAt(fx, fy);
    const shopKind = building ? getShopKindForBuilding(building.kind) : null;

    switch (furniture.kind) {
      case 'bed':
        options.push({
          id: `bed:rest:${furniture.id}`,
          kind: 'bed_rest',
          label: 'Dormir na Cama',
          icon: '🛏️',
          targetTx: fx,
          targetTy: fy,
          priority: 90,
        });
        break;
      case 'fridge':
        if (building?.id === PLAYER_HOME_ID) {
          options.push({
            id: `fridge:open:${furniture.id}`,
            kind: 'fridge_open',
            label: 'Abrir Geladeira',
            icon: '🧊',
            targetTx: fx,
            targetTy: fy,
            priority: 90,
          });
        } else {
          const searched = s.searchedContainers.has(furniture.id);
          options.push({
            id: `container:search:fridge:${furniture.id}`,
            kind: 'container_search',
            label: searched ? 'Geladeira Vasculhada' : 'Vasculhar Geladeira',
            icon: '🧊',
            targetTx: fx,
            targetTy: fy,
            priority: 78,
            disabled: searched,
          });
        }
        break;
      case 'cash_register':
        if (shopKind) {
          const shopDef = SHOP_CATALOGS[shopKind];
          options.push({
            id: `shop:open:${shopKind}:${building?.id ?? furniture.id}`,
            kind: 'shop_open',
            label: `Abrir ${shopDef.title}`,
            icon: shopDef.icon,
            targetTx: fx,
            targetTy: fy,
            priority: 92,
            shopKind,
          });
        }
        break;
      case 'pastry_case':
        if (shopKind) {
          const shopDef = SHOP_CATALOGS[shopKind];
          options.push({
            id: `shop:open:${shopKind}:${building?.id ?? furniture.id}`,
            kind: 'shop_open',
            label: `Ver ${shopDef.title}`,
            icon: shopDef.icon,
            targetTx: fx,
            targetTy: fy,
            priority: 88,
            shopKind,
          });
        }
        break;
      case 'counter':
        if (shopKind) {
          const shopDef = SHOP_CATALOGS[shopKind];
          options.push({
            id: `shop:open:${shopKind}:${building?.id ?? furniture.id}`,
            kind: 'shop_open',
            label: `Abrir ${shopDef.title}`,
            icon: shopDef.icon,
            targetTx: fx,
            targetTy: fy,
            priority: 86,
            shopKind,
          });
        }
        break;
      case 'desk':
        if (building?.poiId) {
          const poi = s.world.getPoiById(building.poiId);
          if (poi && poi.kind === 'work') {
            options.push({
              id: `work:shift:${poi.id}`,
              kind: 'work_shift',
              label: 'Trabalhar (4h)',
              icon: '💼',
              targetTx: fx,
              targetTy: fy,
              priority: 92,
            });
          }
        }
        break;
      case 'stove': {
        const isOn = s.activeAppliances.has(furniture.id);
        options.push({
          id: `appliance:stove:${furniture.id}`,
          kind: 'appliance_use',
          label: isOn ? 'Desligar Fogão' : 'Cozinhar Refeição',
          icon: '🍳',
          targetTx: fx,
          targetTy: fy,
          priority: 84,
        });
        break;
      }
      case 'sink': {
        const isOn = s.activeAppliances.has(furniture.id);
        options.push({
          id: `appliance:sink:${furniture.id}`,
          kind: 'appliance_use',
          label: isOn ? 'Fechar Torneira' : 'Lavar o Rosto',
          icon: '🚰',
          targetTx: fx,
          targetTy: fy,
          priority: 78,
        });
        break;
      }
      case 'shower': {
        const isOn = s.activeAppliances.has(furniture.id);
        options.push({
          id: `appliance:shower:${furniture.id}`,
          kind: 'appliance_use',
          label: isOn ? 'Desligar Chuveiro' : 'Tomar Banho',
          icon: '🚿',
          targetTx: fx,
          targetTy: fy,
          priority: 80,
        });
        break;
      }
      case 'toilet':
        options.push({
          id: `appliance:toilet:${furniture.id}`,
          kind: 'appliance_use',
          label: 'Usar Banheiro',
          icon: '🚽',
          targetTx: fx,
          targetTy: fy,
          priority: 76,
        });
        break;
      case 'tv': {
        const isOn = s.activeAppliances.has(furniture.id);
        options.push({
          id: `appliance:tv:${furniture.id}`,
          kind: 'appliance_use',
          label: isOn ? 'Desligar TV' : 'Assistir TV',
          icon: '📺',
          targetTx: fx,
          targetTy: fy,
          priority: 78,
        });
        break;
      }
      case 'radio': {
        const isOn = s.activeAppliances.has(furniture.id);
        options.push({
          id: `appliance:radio:${furniture.id}`,
          kind: 'appliance_use',
          label: isOn ? 'Desligar Rádio' : 'Ouvir Rádio',
          icon: '📻',
          targetTx: fx,
          targetTy: fy,
          priority: 76,
        });
        break;
      }
      case 'lamp': {
        const isOn = s.activeAppliances.has(furniture.id);
        options.push({
          id: `appliance:lamp:${furniture.id}`,
          kind: 'appliance_use',
          label: isOn ? 'Apagar Abajur' : 'Acender Abajur',
          icon: '💡',
          targetTx: fx,
          targetTy: fy,
          priority: 74,
        });
        break;
      }
      case 'sofa':
        options.push({
          id: `appliance:sofa:${furniture.id}`,
          kind: 'appliance_use',
          label: 'Descansar no Sofá',
          icon: '🛋️',
          targetTx: fx,
          targetTy: fy,
          priority: 80,
        });
        break;
      case 'chair':
        options.push({
          id: `appliance:chair:${furniture.id}`,
          kind: 'appliance_use',
          label: 'Sentar na Cadeira',
          icon: '🪑',
          targetTx: fx,
          targetTy: fy,
          priority: 70,
        });
        break;
      case 'medical_bed':
        options.push({
          id: `appliance:medical_bed:${furniture.id}`,
          kind: 'appliance_use',
          label: `Atendimento ($${CLINIC_CARE_COST})`,
          icon: '🩺',
          targetTx: fx,
          targetTy: fy,
          priority: 88,
          disabled: s.player.needs.money < CLINIC_CARE_COST,
        });
        break;
      case 'coffee_machine': {
        const isOn = s.activeAppliances.has(furniture.id);
        options.push({
          id: `appliance:coffee_machine:${furniture.id}`,
          kind: 'appliance_use',
          label: isOn ? 'Desligar Cafeteira' : 'Preparar Café',
          icon: '☕',
          targetTx: fx,
          targetTy: fy,
          priority: 84,
        });
        break;
      }
      case 'cabinet': {
        const searched = s.searchedContainers.has(furniture.id);
        options.push({
          id: `container:search:cabinet:${furniture.id}`,
          kind: 'container_search',
          label: searched ? 'Armário Vasculhado' : 'Vasculhar Armário',
          icon: '🗄️',
          targetTx: fx,
          targetTy: fy,
          priority: 76,
          disabled: searched,
        });
        break;
      }
      case 'bookshelf': {
        const searched = s.searchedContainers.has(furniture.id);
        options.push({
          id: `container:search:bookshelf:${furniture.id}`,
          kind: 'container_search',
          label: searched ? 'Estante Vasculhada' : 'Vasculhar Estante',
          icon: '📚',
          targetTx: fx,
          targetTy: fy,
          priority: 76,
          disabled: searched,
        });
        break;
      }
      default:
        break;
    }
  }

  // 4. Nearby street props within Manhattan distance <= 1 (including current tile for non-blocking props)
  const propOffsets: ReadonlyArray<readonly [number, number]> = [
    [0, 0],
    [0, -1],
    [0, 1],
    [-1, 0],
    [1, 0],
  ];
  for (const [dx, dy] of propOffsets) {
    const sx = px + dx;
    const sy = py + dy;
    if ((dx !== 0 || dy !== 0) && isEdgeBlockingMovement(s.world.getEdgeBetween(px, py, sx, sy))) {
      continue;
    }
    const prop = s.world.getStreetPropAt(sx, sy);
    if (!prop || !prop.interactive) {
      continue;
    }

    switch (prop.kind) {
      case 'bench':
        options.push({
          id: `bench:rest:${prop.id}`,
          kind: 'bench_rest',
          label: 'Descansar no Banco',
          icon: '🪑',
          targetTx: prop.tx,
          targetTy: prop.ty,
          priority: 82,
        });
        break;
      case 'water_fountain':
      case 'fountain':
        options.push({
          id: `water:drink:${prop.id}`,
          kind: 'water_drink',
          label: 'Beber Água',
          icon: '💧',
          targetTx: prop.tx,
          targetTy: prop.ty,
          priority: 82,
        });
        break;
      case 'notice_board': {
        const title =
          typeof prop.metadata?.title === 'string' ? prop.metadata.title : prop.label;
        const lines: string[] = [];
        if (typeof prop.metadata?.notice1 === 'string') lines.push(prop.metadata.notice1);
        if (typeof prop.metadata?.notice2 === 'string') lines.push(prop.metadata.notice2);
        lines.push(`Cidade: ${CITY_DISPLAY_NAMES[prop.cityId]} — Linhas de ônibus disponíveis por $${BUS_FARE}.`);
        options.push({
          id: `notice:read:${prop.id}`,
          kind: 'notice_read',
          label: 'Ler Mural',
          icon: '📌',
          targetTx: prop.tx,
          targetTy: prop.ty,
          priority: 86,
          noticeTitle: title,
          noticeLines: lines,
        });
        break;
      }
      case 'vending_machine':
        options.push({
          id: `vending:buy:${prop.id}`,
          kind: 'vending_buy',
          label: `Máquina ($${VENDING_PRICE})`,
          icon: '🥤',
          targetTx: prop.tx,
          targetTy: prop.ty,
          priority: 84,
          disabled:
            s.player.needs.money < VENDING_PRICE ||
            countInventoryItems(s.inventoryItems) >= INVENTORY_MAX_ITEMS,
        });
        break;
      case 'atm':
        options.push({
          id: `atm:use:${prop.id}`,
          kind: 'atm_use',
          label: 'Caixa Eletrônico',
          icon: '🏧',
          targetTx: prop.tx,
          targetTy: prop.ty,
          priority: 84,
        });
        if (s.unpaidFines > 0) {
          options.push({
            id: `fines:pay:${prop.id}`,
            kind: 'pay_fines',
            label: `Quitar Multas ($${s.unpaidFines})`,
            icon: '🧾',
            targetTx: prop.tx,
            targetTy: prop.ty,
            priority: 85,
            disabled: s.player.needs.money <= 0,
          });
        }
        break;
      case 'fuel_pump': {
        const needed = Math.max(0, MAX_CAR_FUEL - Math.round(s.carFuel));
        const cost = needed > 0 ? Math.max(2, Math.ceil(needed * 0.25)) : 0;
        options.push({
          id: `car:refuel:${prop.id}`,
          kind: 'car_refuel',
          label: needed > 0 ? `Abastecer ($${cost})` : 'Tanque Cheio',
          icon: '⛽',
          targetTx: prop.tx,
          targetTy: prop.ty,
          priority: 88,
          disabled: needed <= 0 || s.player.needs.money < cost,
        });
        const baseRepair = computeCarRepairCost(s.carHealth);
        const repairCost =
          baseRepair > 0 && s.hasCarInsurance
            ? Math.max(1, Math.round(baseRepair * 0.5))
            : baseRepair;
        if (repairCost > 0) {
          options.push({
            id: `car:repair:${prop.id}`,
            kind: 'car_repair',
            label: s.hasCarInsurance
              ? `Consertar ($${repairCost}, Seguro)`
              : `Consertar Carro ($${repairCost})`,
            icon: '🔧',
            targetTx: prop.tx,
            targetTy: prop.ty,
            priority: 87,
            disabled: s.player.needs.money < repairCost,
          });
        }
        break;
      }
      case 'bus_stop': {
        const currentCity = prop.cityId;
        for (const city of FIXED_CITIES) {
          if (city.id === currentCity) {
            continue;
          }
          options.push({
            id: `bus:travel:${city.id}`,
            kind: 'bus_travel',
            label: `Ônibus → ${city.name} ($${BUS_FARE})`,
            icon: '🚌',
            targetTx: prop.tx,
            targetTy: prop.ty,
            priority: 85,
            disabled: s.player.needs.money < BUS_FARE,
          });
        }
        break;
      }
      case 'mailbox': {
        const searched = s.searchedContainers.has(prop.id);
        options.push({
          id: `container:search:mailbox:${prop.id}`,
          kind: 'container_search',
          label: searched ? 'Correio Checado' : 'Checar Correio',
          icon: '📬',
          targetTx: prop.tx,
          targetTy: prop.ty,
          priority: 78,
          disabled: searched,
        });
        break;
      }
      case 'trash_bin': {
        const searched = s.searchedContainers.has(prop.id);
        options.push({
          id: `container:search:trash_bin:${prop.id}`,
          kind: 'container_search',
          label: searched ? 'Lixeira Vasculhada' : 'Vasculhar Lixeira',
          icon: '🗑️',
          targetTx: prop.tx,
          targetTy: prop.ty,
          priority: 72,
          disabled: searched,
        });
        break;
      }
      case 'dumpster': {
        const searched = s.searchedContainers.has(prop.id);
        options.push({
          id: `container:search:dumpster:${prop.id}`,
          kind: 'container_search',
          label: searched ? 'Caçamba Vasculhada' : 'Vasculhar Caçamba',
          icon: '♻️',
          targetTx: prop.tx,
          targetTy: prop.ty,
          priority: 72,
          disabled: searched,
        });
        break;
      }
      default:
        break;
    }
  }

  // 5. Player's parked car within Manhattan distance <= 2
  const carDist = Math.abs(px - s.car.tileX) + Math.abs(py - s.car.tileY);
  if (carDist <= 2) {
    if (!s.car.inCar) {
      options.push({
        id: 'car:enter',
        kind: 'car_enter',
        label: 'Entrar no Carro',
        icon: '🚗',
        targetTx: s.car.tileX,
        targetTy: s.car.tileY,
        priority: 92,
      });
    }
    options.push({
      id: 'car:trunk',
      kind: 'car_trunk',
      label: 'Porta-Malas',
      icon: '🧳',
      targetTx: s.car.tileX,
      targetTy: s.car.tileY,
      priority: 55,
    });
    if (s.carFuel <= 10) {
      const fee = s.player.needs.money >= EMERGENCY_FUEL_COST ? EMERGENCY_FUEL_COST : 0;
      options.push({
        id: 'car:emergency_fuel',
        kind: 'car_emergency_fuel',
        label: fee > 0 ? `Galão Emergência ($${fee})` : 'Galão Emergência (Grátis)',
        icon: '🛢️',
        targetTx: s.car.tileX,
        targetTy: s.car.tileY,
        priority: 94,
      });
    }
    if (s.carHealth <= CAR_EMERGENCY_REPAIR_THRESHOLD) {
      const fee =
        s.player.needs.money >= CAR_EMERGENCY_REPAIR_FEE ? CAR_EMERGENCY_REPAIR_FEE : 0;
      options.push({
        id: 'car:emergency_repair',
        kind: 'car_emergency_repair',
        label: fee > 0 ? `Reparo Emergência ($${fee})` : 'Reparo Emergência (Grátis)',
        icon: '🛠️',
        targetTx: s.car.tileX,
        targetTy: s.car.tileY,
        priority: 95,
      });
    }
  }

  // Deduplicate by id, sort by priority desc, cap at 8
  const seen = new Set<string>();
  const deduped: WorldInteractionOption[] = [];
  for (const opt of options.sort((a, b) => b.priority - a.priority)) {
    if (seen.has(opt.id)) {
      continue;
    }
    seen.add(opt.id);
    deduped.push(opt);
    if (deduped.length >= 8) {
      break;
    }
  }
  const frozen = deduped.map((opt) =>
    Object.freeze(
      opt.noticeLines ? { ...opt, noticeLines: [...opt.noticeLines] } : { ...opt },
    ),
  );
  if (!weaponEquipped) {
    s.cachedNearbyInteractionsKey = nearbyCacheKey;
    s.cachedNearbyInteractions = frozen;
    return frozen.slice();
  }
  s.cachedNearbyInteractionsKey = '';
  return frozen;
}

export function executeWorldInteraction(
  s: EngineMutableState,
  interactionId: string,
  callbacks: InteractionCallbacks,
): boolean {
  if (s.status === 'dead' || s.activeEvent !== null || s.activeDialogue !== null) {
    return false;
  }

  const option = computeNearbyInteractions(s).find((o) => o.id === interactionId);
  if (!option || option.disabled) {
    return false;
  }

  s.interactionCounter += 1;

  switch (option.kind) {
    case 'door_toggle': {
      const eKey = option.id.slice('door:toggle:'.length);
      const current = s.world.getEdgeByKey(eKey);
      s.npcAutoCloseDoors.delete(eKey);
      if (current === 'door_open') {
        s.world.setEdgeByKey(eKey, 'door_closed');
        s.openDoors.delete(eKey);
        recomputeVisibility(s);
        pushLog(s, 'Você fechou a porta.');
        return true;
      }
      if (current === 'door_closed') {
        s.world.setEdgeByKey(eKey, 'door_open');
        s.openDoors.add(eKey);
        recomputeVisibility(s);
        pushLog(s, 'Você abriu a porta.');
        return true;
      }
      return false;
    }

    case 'door_lock': {
      const eKey = option.id.slice('door:lock:'.length);
      if (!isPlayerHomeEdge(s, eKey)) {
        return false;
      }
      s.npcAutoCloseDoors.delete(eKey);
      const current = s.world.getEdgeByKey(eKey);
      if (current === 'door_locked') {
        s.world.setEdgeByKey(eKey, 'door_closed');
        s.lockedDoors.delete(eKey);
        recomputeVisibility(s);
        pushLog(s, 'Você destrancou a porta de casa.');
        return true;
      }
      if (current === 'door_closed' || current === 'door_open') {
        s.world.setEdgeByKey(eKey, 'door_locked');
        s.openDoors.delete(eKey);
        s.lockedDoors.add(eKey);
        recomputeVisibility(s);
        pushLog(s, 'Você trancou a porta de casa.');
        return true;
      }
      return false;
    }

    case 'door_knock': {
      const fractionalHour = s.clock.hour + s.clock.minute / 60;
      const candidateBldg =
        s.world.getBuildingAt(option.targetTx, option.targetTy - 1) ??
        s.world.getBuildingAt(option.targetTx, option.targetTy);
      if (candidateBldg && candidateBldg.kind === 'neighbor_house') {
        const houseStatus = s.npcManager.getHouseResidentsStatus(
          s.world,
          candidateBldg.id,
          fractionalHour,
          s.clock.day,
          s.weather,
        );
        const awakeRes = houseStatus.residents.find((r) => r.isHome && !r.isSleeping);
        const sleepingRes = houseStatus.residents.find((r) => r.isHome && r.isSleeping);
        if (awakeRes) {
          pushLog(
            s,
            `Você bateu na porta. ${awakeRes.name} respondeu de dentro: "Oi! Estou ocupado por aqui agora, conversamos depois!"`,
          );
          return true;
        }
        if (sleepingRes) {
          pushLog(
            s,
            `Você bateu na porta. Tudo silencioso lá dentro — ${sleepingRes.name} parece estar dormindo.`,
          );
          return true;
        }
        const residentName = houseStatus.residents[0]?.name;
        if (residentName) {
          pushLog(
            s,
            `Você bateu na porta. Ninguém atendeu — ${residentName} deve ter saído pela cidade.`,
          );
          return true;
        }
      }
      const isNight = s.clock.hour >= 22 || s.clock.hour < 6;
      const pool = isNight ? KNOCK_RESPONSES_NIGHT : KNOCK_RESPONSES_DAY;
      const h = hashCoords(
        s.seedHash ^ (s.interactionCounter * 2654435761),
        option.targetTx,
        option.targetTy,
      );
      pushLog(s, pool[h % pool.length]!);
      return true;
    }

    case 'window_toggle': {
      const eKey = option.id.slice('window:toggle:'.length);
      if (s.openWindows.has(eKey)) {
        s.openWindows.delete(eKey);
        pushLog(s, 'Você fechou a janela.');
      } else {
        s.openWindows.add(eKey);
        pushLog(s, 'Você abriu a janela — uma brisa fresca entrou no cômodo.');
      }
      return true;
    }

    case 'curtain_toggle': {
      const eKey = option.id.slice('curtain:toggle:'.length);
      if (s.closedCurtains.has(eKey)) {
        s.closedCurtains.delete(eKey);
        recomputeVisibility(s);
        pushLog(s, 'Você abriu a cortina da janela.');
      } else {
        s.closedCurtains.add(eKey);
        recomputeVisibility(s);
        pushLog(s, 'Você fechou a cortina — visão bloqueada pela janela.');
      }
      return true;
    }

    case 'light_toggle': {
      const rKey = option.id.slice('light:toggle:'.length);
      if (s.litRooms.has(rKey)) {
        s.litRooms.delete(rKey);
        emitWorldFeedback(s, 'appliance', '💡', 'Luz OFF');
        pushLog(s, 'Você apagou a luz do cômodo.');
      } else {
        s.litRooms.add(rKey);
        emitWorldFeedback(s, 'appliance', '💡', 'Luz ON');
        pushLog(s, 'Você acendeu a luz do cômodo.');
      }
      return true;
    }

    case 'appliance_use': {
      const parts = option.id.split(':');
      const applianceKind = parts[1] ?? '';
      const furnitureId = option.id.slice(`appliance:${applianceKind}:`.length);
      const h = hashCoords(
        s.seedHash ^ (s.interactionCounter * 2246822519),
        option.targetTx,
        option.targetTy,
      );
      switch (applianceKind) {
        case 'stove':
          if (s.activeAppliances.has(furnitureId)) {
            s.activeAppliances.delete(furnitureId);
            emitWorldFeedback(s, 'appliance', '🍳', 'Fogão OFF', option.targetTx, option.targetTy);
            pushLog(s, 'Você desligou o fogão.');
            return true;
          }
          s.activeAppliances.add(furnitureId);
          s.player.needs.hunger = clampNeed(s.player.needs.hunger + 22);
          s.player.needs.energy = clampNeed(s.player.needs.energy - 3);
          emitWorldFeedback(s, 'hunger', '🍳', '+22 Fome', option.targetTx, option.targetTy);
          pushLog(s, 'Você preparou uma refeição quente no fogão (+22 fome).');
          return true;
        case 'sink':
          if (s.activeAppliances.has(furnitureId)) {
            s.activeAppliances.delete(furnitureId);
            emitWorldFeedback(s, 'appliance', '🚰', 'Torneira OFF', option.targetTx, option.targetTy);
            pushLog(s, 'Você fechou a torneira da pia.');
            return true;
          }
          s.activeAppliances.add(furnitureId);
          s.player.needs.energy = clampNeed(s.player.needs.energy + 6);
          s.player.needs.health = clampNeed(s.player.needs.health + 2);
          emitWorldFeedback(s, 'energy', '⚡', '+6', option.targetTx, option.targetTy);
          pushLog(s, 'Você lavou o rosto na pia e se sentiu revigorado (+6 energia, +2 saúde).');
          return true;
        case 'shower':
          if (s.activeAppliances.has(furnitureId)) {
            s.activeAppliances.delete(furnitureId);
            emitWorldFeedback(s, 'appliance', '🚿', 'Chuveiro OFF', option.targetTx, option.targetTy);
            pushLog(s, 'Você desligou o chuveiro.');
            return true;
          }
          s.activeAppliances.add(furnitureId);
          s.player.needs.energy = clampNeed(s.player.needs.energy + 14);
          s.player.needs.health = clampNeed(s.player.needs.health + 4);
          emitWorldFeedback(s, 'energy', '⚡', '+14', option.targetTx, option.targetTy);
          pushLog(s, 'Você tomou um banho relaxante (+14 energia, +4 saúde).');
          return true;
        case 'toilet':
          s.player.needs.energy = clampNeed(s.player.needs.energy + 5);
          emitWorldFeedback(s, 'energy', '⚡', '+5', option.targetTx, option.targetTy);
          pushLog(s, 'Você usou o banheiro e se sentiu mais confortável (+5 energia).');
          return true;
        case 'tv':
          if (s.activeAppliances.has(furnitureId)) {
            s.activeAppliances.delete(furnitureId);
            emitWorldFeedback(s, 'appliance', '📺', 'TV OFF', option.targetTx, option.targetTy);
            pushLog(s, 'Você desligou a TV.');
            return true;
          }
          s.activeAppliances.add(furnitureId);
          s.player.needs.energy = clampNeed(s.player.needs.energy + 5);
          emitWorldFeedback(s, 'appliance', '📺', 'TV ON', option.targetTx, option.targetTy);
          pushLog(s, TV_BROADCASTS[h % TV_BROADCASTS.length]!);
          return true;
        case 'radio':
          if (s.activeAppliances.has(furnitureId)) {
            s.activeAppliances.delete(furnitureId);
            emitWorldFeedback(s, 'appliance', '📻', 'Rádio OFF', option.targetTx, option.targetTy);
            pushLog(s, 'Você desligou o rádio.');
            return true;
          }
          s.activeAppliances.add(furnitureId);
          s.player.needs.energy = clampNeed(s.player.needs.energy + 4);
          emitWorldFeedback(s, 'appliance', '📻', 'Rádio ON', option.targetTx, option.targetTy);
          pushLog(s, RADIO_BROADCASTS[h % RADIO_BROADCASTS.length]!);
          return true;
        case 'lamp':
          if (s.activeAppliances.has(furnitureId)) {
            s.activeAppliances.delete(furnitureId);
            emitWorldFeedback(s, 'appliance', '💡', 'Abajur OFF', option.targetTx, option.targetTy);
            pushLog(s, 'Você apagou o abajur.');
            return true;
          }
          s.activeAppliances.add(furnitureId);
          emitWorldFeedback(s, 'appliance', '💡', 'Abajur ON', option.targetTx, option.targetTy);
          pushLog(s, 'Você acendeu o abajur.');
          return true;
        case 'sofa':
          s.player.posture = 'seated';
          s.player.needs.energy = clampNeed(s.player.needs.energy + 12);
          if (s.player.needs.hunger > 40) {
            s.player.needs.health = clampNeed(s.player.needs.health + 2);
          }
          emitWorldFeedback(s, 'energy', '⚡', '+12', option.targetTx, option.targetTy);
          pushLog(s, 'Você descansou no sofá por alguns minutos (+12 energia).');
          return true;
        case 'chair':
          s.player.posture = 'seated';
          s.player.needs.energy = clampNeed(s.player.needs.energy + 7);
          emitWorldFeedback(s, 'energy', '⚡', '+7', option.targetTx, option.targetTy);
          pushLog(s, 'Você sentou na cadeira para recuperar o fôlego (+7 energia).');
          return true;
        case 'medical_bed':
          if (s.player.needs.money < CLINIC_CARE_COST) {
            pushLog(s, `Sem dinheiro suficiente ($${CLINIC_CARE_COST}) para atendimento.`);
            return false;
          }
          s.player.posture = 'lying';
          s.player.needs.money = Math.max(0, s.player.needs.money - CLINIC_CARE_COST);
          s.player.needs.health = clampNeed(s.player.needs.health + 45);
          s.player.needs.energy = clampNeed(s.player.needs.energy + 15);
          emitWorldFeedback(s, 'health', '❤️', '+45 Saúde', option.targetTx, option.targetTy);
          pushLog(s, 
            `Atendimento médico realizado (-$${CLINIC_CARE_COST}, +45 saúde, +15 energia).`,
          );
          return true;
        case 'coffee_machine':
          if (s.activeAppliances.has(furnitureId)) {
            s.activeAppliances.delete(furnitureId);
            emitWorldFeedback(s, 'appliance', '☕', 'Cafeteira OFF', option.targetTx, option.targetTy);
            pushLog(s, 'Você desligou a máquina de café.');
            return true;
          }
          s.activeAppliances.add(furnitureId);
          s.player.needs.energy = clampNeed(s.player.needs.energy + 16);
          emitWorldFeedback(s, 'energy', '☕', '+16 ⚡', option.targetTx, option.targetTy);
          pushLog(s, 'Você preparou um café fresco na máquina (+16 energia).');
          markMorningChecklistStep(s, 'coffee');
          return true;
        default:
          return false;
      }
    }

    case 'container_search': {
      // id format: container:search:<kind>:<entityId>
      const prefix = 'container:search:';
      const rest = option.id.slice(prefix.length);
      const colonIdx = rest.indexOf(':');
      if (colonIdx === -1) {
        return false;
      }
      const containerKind = rest.slice(0, colonIdx) as SearchableContainerKind;
      const containerId = rest.slice(colonIdx + 1);
      if (s.searchedContainers.has(containerId)) {
        return false;
      }

      const loot = pickContainerLoot(
        containerKind,
        s.seedHash,
        option.targetTx,
        option.targetTy,
      );
      if (loot.itemId && countInventoryItems(s.inventoryItems) >= INVENTORY_MAX_ITEMS) {
        pushLog(s, `Inventário cheio (${INVENTORY_MAX_ITEMS} itens). Libere espaço antes de vasculhar.`);
        return false;
      }

      s.searchedContainers.add(containerId);
      if (loot.itemId) {
        const item = FOOD_CATALOG[loot.itemId];
        addItemToSlots(s.inventoryItems, loot.itemId, 1);
        pushLog(s, `${loot.message} (+1 ${item.name})`);
      } else if (loot.money && loot.money > 0) {
        s.player.needs.money += loot.money;
        pushLog(s, loot.message);
      } else {
        pushLog(s, loot.message);
      }
      return true;
    }

    case 'shop_open': {
      const shopKind = option.shopKind;
      if (!shopKind) {
        return false;
      }
      const building = s.world.getBuildingAt(option.targetTx, option.targetTy);
      const title = building?.name ?? SHOP_CATALOGS[shopKind].title;
      s.activeMenu = { kind: shopKind, title, shopKind };
      s.activeShopKind = shopKind;
      pushLog(s, `Abriu o balcão de ${title}.`);
      return true;
    }

    case 'fridge_open': {
      s.activeMenu = { kind: 'fridge', title: 'Geladeira' };
      s.activeShopKind = null;
      pushLog(s, 'Abriu a geladeira de casa.');
      return true;
    }

    case 'car_enter': {
      return enterCar(s);
    }

    case 'car_trunk': {
      s.activeMenu = { kind: 'car_trunk', title: 'Porta-Malas do Carro' };
      s.activeShopKind = null;
      pushLog(s, 'Abriu o porta-malas do carro.');
      return true;
    }

    case 'car_refuel': {
      const needed = Math.max(0, MAX_CAR_FUEL - Math.round(s.carFuel));
      if (needed <= 0) {
        pushLog(s, 'O tanque do carro já está cheio.');
        return false;
      }
      const cost = Math.max(2, Math.ceil(needed * 0.25));
      if (s.player.needs.money < cost) {
        pushLog(s, `Sem dinheiro suficiente ($${cost}) para abastecer.`);
        return false;
      }
      s.player.needs.money = Math.max(0, s.player.needs.money - cost);
      s.carFuel = MAX_CAR_FUEL;
      pushLog(s, `Tanque abastecido até 100% no Posto Sol (-$${cost}).`);
      return true;
    }

    case 'car_emergency_fuel': {
      const fee = s.player.needs.money >= EMERGENCY_FUEL_COST ? EMERGENCY_FUEL_COST : 0;
      if (fee > 0) {
        s.player.needs.money = Math.max(0, s.player.needs.money - fee);
      }
      s.carFuel = Math.max(s.carFuel, EMERGENCY_FUEL_AMOUNT);
      pushLog(s, 
        fee > 0
          ? `Galão de emergência usado (-$${fee}). Combustível em ${Math.round(s.carFuel)}%.`
          : `Ajuda rodoviária gratuita! Combustível em ${Math.round(s.carFuel)}%.`,
      );
      return true;
    }

    case 'pay_fines': {
      return payTrafficFines(s);
    }

    case 'car_repair': {
      const baseCost = computeCarRepairCost(s.carHealth);
      const cost =
        baseCost > 0 && s.hasCarInsurance
          ? Math.max(1, Math.round(baseCost * 0.5))
          : baseCost;
      if (cost <= 0) {
        pushLog(s, 'O carro já está em excelente estado (100%).');
        return false;
      }
      if (s.player.needs.money < cost) {
        pushLog(s, `Sem dinheiro suficiente ($${cost}) para consertar o carro.`);
        return false;
      }
      s.player.needs.money = Math.max(0, s.player.needs.money - cost);
      s.carHealth = MAX_CAR_HEALTH;
      s.car.damageZones = createDefaultCarDamageZones(MAX_CAR_HEALTH);
      syncCarLightDamageFlags(s.car);
      emitWorldFeedback(s, 'info', '🔧', 'Carro 100%!', s.car.x, s.car.y, 1.8);
      pushLog(s, `Carro consertado até 100% (Excelente) por $${cost}.`);
      return true;
    }

    case 'car_emergency_repair': {
      const fee =
        s.player.needs.money >= CAR_EMERGENCY_REPAIR_FEE ? CAR_EMERGENCY_REPAIR_FEE : 0;
      if (fee > 0) {
        s.player.needs.money = Math.max(0, s.player.needs.money - fee);
      }
      s.carHealth = Math.max(s.carHealth, CAR_EMERGENCY_REPAIR_TARGET);
      s.car.damageZones.front = Math.max(s.car.damageZones.front, CAR_EMERGENCY_REPAIR_TARGET);
      s.car.damageZones.rear = Math.max(s.car.damageZones.rear, CAR_EMERGENCY_REPAIR_TARGET);
      s.car.damageZones.left = Math.max(s.car.damageZones.left, CAR_EMERGENCY_REPAIR_TARGET);
      s.car.damageZones.right = Math.max(s.car.damageZones.right, CAR_EMERGENCY_REPAIR_TARGET);
      s.car.damageZones.engine = Math.max(s.car.damageZones.engine, CAR_EMERGENCY_REPAIR_TARGET);
      s.car.damageZones.windshield = Math.max(s.car.damageZones.windshield, CAR_EMERGENCY_REPAIR_TARGET);
      syncCarLightDamageFlags(s.car);
      emitWorldFeedback(s, 
        'info',
        '🛠️',
        `Reparo ${Math.round(s.carHealth)}%`,
        s.car.x,
        s.car.y,
        1.8,
      );
      pushLog(s, 
        fee > 0
          ? `Reparo de emergência realizado (-$${fee}). Saúde do carro em ${Math.round(s.carHealth)}%.`
          : `Assistência rodoviária gratuita! Saúde do carro em ${Math.round(s.carHealth)}%.`,
      );
      return true;
    }

    case 'car_headlights': {
      toggleCarHeadlights(s);
      return true;
    }

    case 'car_horn': {
      honkCarHorn(s);
      return true;
    }

    case 'melee_attack': {
      return attackNearestNpc(s, option.targetNpcId);
    }

    case 'bench_rest': {
      s.player.posture = 'seated';
      s.player.needs.energy = clampNeed(s.player.needs.energy + 10);
      if (s.player.needs.hunger > 40) {
        s.player.needs.health = clampNeed(s.player.needs.health + 2);
      }
      emitWorldFeedback(s, 'energy', '⚡', '+10');
      pushLog(s, 'Você descansou no banco da praça observando a cidade (+10 energia).');
      return true;
    }

    case 'water_drink': {
      s.player.needs.hunger = clampNeed(s.player.needs.hunger + 6);
      s.player.needs.energy = clampNeed(s.player.needs.energy + 8);
      s.player.needs.health = clampNeed(s.player.needs.health + 2);
      emitWorldFeedback(s, 'energy', '💧', '+8 ⚡');
      pushLog(s, 'Você bebeu água fresca (+6 fome, +8 energia, +2 saúde).');
      return true;
    }

    case 'notice_read': {
      const title = option.noticeTitle ?? 'Mural Comunitário';
      const lines = option.noticeLines ?? ['Nenhum aviso no momento.'];
      s.activeNotice = { title, lines: [...lines] };
      pushLog(s, `Lendo ${title}.`);
      return true;
    }

    case 'vending_buy': {
      if (s.player.needs.money < VENDING_PRICE) {
        pushLog(s, `Sem dinheiro suficiente ($${VENDING_PRICE}) para a máquina de vendas.`);
        return false;
      }
      if (countInventoryItems(s.inventoryItems) >= INVENTORY_MAX_ITEMS) {
        pushLog(s, `Inventário cheio (${INVENTORY_MAX_ITEMS} itens).`);
        return false;
      }
      const itemId = pickVendingItem(
        s.seedHash,
        option.targetTx,
        option.targetTy,
        s.interactionCounter,
      );
      const item = FOOD_CATALOG[itemId];
      s.player.needs.money = Math.max(0, s.player.needs.money - VENDING_PRICE);
      addItemToSlots(s.inventoryItems, itemId, 1);
      emitWorldFeedback(s, 'money', '💸', `-$${VENDING_PRICE}`);
      pushLog(s, `Comprou ${item.name} na máquina de vendas (-$${VENDING_PRICE}).`);
      return true;
    }

    case 'atm_use': {
      const lines: string[] = [
        `Saldo disponível: $${Math.round(s.player.needs.money)}`,
        `Dia ${s.clock.day} · ${formatClockTime(s.clock)}`,
      ];
      if (s.lastAtmBonusDay !== s.clock.day) {
        s.lastAtmBonusDay = s.clock.day;
        s.player.needs.money += ATM_DAILY_BONUS;
        lines[0] = `Saldo disponível: $${Math.round(s.player.needs.money)}`;
        lines.push(`Rendimento diário creditado: +$${ATM_DAILY_BONUS}!`);
        emitWorldFeedback(s, 'money', '💵', `+$${ATM_DAILY_BONUS}`);
        pushLog(s, `Caixa Eletrônico: rendimento diário de +$${ATM_DAILY_BONUS} creditado.`);
      } else {
        lines.push('Rendimento diário já retirado hoje. Volte amanhã!');
        pushLog(s, `Caixa Eletrônico: saldo atual $${Math.round(s.player.needs.money)}.`);
      }
      s.activeNotice = { title: 'Caixa Eletrônico', lines };
      return true;
    }

    case 'bus_travel': {
      const targetCityId = option.id.slice('bus:travel:'.length) as CityId;
      if (s.player.needs.money < BUS_FARE) {
        pushLog(s, `Sem dinheiro suficiente ($${BUS_FARE}) para a passagem de ônibus.`);
        return false;
      }
      const fixed = s.world.getFixedWorldData();
      const destStop = fixed.streetProps.find(
        (p) => p.kind === 'bus_stop' && p.cityId === targetCityId,
      );
      const targetCity = FIXED_CITIES.find((c) => c.id === targetCityId);
      if (!destStop || !targetCity) {
        return false;
      }
      const safeTile = findNearestSafeOutdoorTileInCity(s, 
        destStop.tx,
        destStop.ty,
        targetCity.id,
      );
      s.player.needs.money = Math.max(0, s.player.needs.money - BUS_FARE);
      s.player.x = safeTile.tx;
      s.player.y = safeTile.ty;
      s.player.tileX = safeTile.tx;
      s.player.tileY = safeTile.ty;
      s.player.path = [];
      s.player.activeAction = null;
      s.player.pendingPoiId = null;
      s.player.pendingFurnitureId = null;
      s.player.pendingNpcId = null;
      s.player.insidePoiId = null;
      s.activeMenu = null;
      s.activeShopKind = null;
      s.activeNotice = null;
      recomputeVisibility(s);
      s.npcManager.syncNearbyResidents(
        s.world,
        s.player.tileX,
        s.player.tileY,
        s.clock.hour + s.clock.minute / 60,
        { day: s.clock.day, weather: s.weather, rehydrateForTimeJump: true },
      );
      s.trafficManager.seedInitialTraffic(
        s.world,
        s.npcManager.getPopulationCensus(s.world).residents,
        s.player.x,
        s.player.y,
        s.car.x,
        s.car.y,
        s.clock.hour + s.clock.minute / 60,
        s.weather,
      );
      pushLog(s, `Você pegou o ônibus para ${targetCity.name} (-$${BUS_FARE}).`);
      return true;
    }

    case 'bed_rest': {
      const furnitureId = option.id.slice('bed:rest:'.length);
      const furniture = s.world.getFurnitureById(furnitureId);
      return furniture ? callbacks.startFurnitureAction(furniture) : false;
    }

    case 'work_shift': {
      const poiId = option.id.slice('work:shift:'.length);
      const poi = s.world.getPoiById(poiId);
      return poi ? callbacks.startPoiAction(poi) : false;
    }

    default:
      return false;
  }
}
