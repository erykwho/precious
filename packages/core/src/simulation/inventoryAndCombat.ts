import {
  InjuryKind,
  MAX_ACTIVE_INJURIES,
  computeLimpFactor,
  createInjury,
  treatInjuriesWithMedicalItem,
} from '../health/injuries.js';
import {
  CAR_TRUNK_MAX_ITEMS,
  FOOD_CATALOG,
  FoodItemId,
  INVENTORY_MAX_ITEMS,
  SHOP_CATALOGS,
  ShopKind,
  countInventoryItems,
  isWeaponItem,
} from '../inventory/items.js';
import {
  applyAffinityDelta,
  createInitialRelationship,
  pushNpcMemory,
} from '../npcs/relationships.js';
import {
  getCareerTrackShopExtraDiscount,
  getSocialShopDiscount,
  getSurvivalRecoveryMultiplier,
} from '../progression/skills.js';
import { isJunkFood, isNutritiousFood } from '../progression/upgrades.js';
import { getCityAtTile } from '../world/fixedWorld.js';
import { CityId } from '../world/types.js';
import { advanceDailyObjective, gainSkillXp } from './economyAndProgression.js';
import {
  EngineMutableState,
  addItemToSlots,
  clampNeed,
  emitWorldFeedback,
  markMorningChecklistStep,
  pushLog,
  removeItemFromSlots,
} from './engineState.js';
import { getShopKindForBuilding } from './worldInteractions.js';

export function buyFoodItem(s: EngineMutableState, itemId: FoodItemId): boolean {
  const shopKind: ShopKind | null =
    s.activeMenu?.shopKind ?? (s.activeMenu?.kind === 'market' ? 'market' : null);
  if (
    s.status === 'dead' ||
    s.activeEvent !== null ||
    s.activeDialogue !== null ||
    s.car.inCar ||
    !shopKind
  ) {
    return false;
  }
  return executeShopPurchase(s, shopKind, itemId);
}

export function buyShopItem(s: EngineMutableState, shopKind: ShopKind, itemId: FoodItemId): boolean {
  if (
    s.status === 'dead' ||
    s.activeEvent !== null ||
    s.activeDialogue !== null ||
    s.car.inCar
  ) {
    return false;
  }
  if (s.activeShopKind !== shopKind) {
    const building = s.world.getBuildingAt(s.player.tileX, s.player.tileY);
    const insideMatching = building !== null && getShopKindForBuilding(building.kind) === shopKind;
    if (!insideMatching) {
      return false;
    }
    s.activeMenu = {
      kind: shopKind,
      title: building.name,
      shopKind,
    };
    s.activeShopKind = shopKind;
  }
  return executeShopPurchase(s, shopKind, itemId);
}

export function executeShopPurchase(s: EngineMutableState, shopKind: ShopKind, itemId: FoodItemId): boolean {
  const catalog = SHOP_CATALOGS[shopKind];
  if (!catalog || !catalog.items.includes(itemId)) {
    return false;
  }
  const item = FOOD_CATALOG[itemId];
  if (!item) {
    return false;
  }
  const discount = Math.min(
    0.3,
    getSocialShopDiscount(s.skills.social.level) +
      getCareerTrackShopExtraDiscount(s.careerTrack, s.skills.social.level),
  );
  const effectivePrice =
    discount > 0 ? Math.max(1, Math.round(item.price * (1 - discount))) : item.price;
  if (s.player.needs.money < effectivePrice) {
    pushLog(s, `Sem dinheiro suficiente ($${effectivePrice}) para comprar ${item.name}.`);
    return false;
  }
  if (countInventoryItems(s.inventoryItems) >= INVENTORY_MAX_ITEMS) {
    pushLog(s, `Inventário cheio (${INVENTORY_MAX_ITEMS} itens).`);
    return false;
  }

  s.player.needs.money = Math.max(0, s.player.needs.money - effectivePrice);
  addItemToSlots(s.inventoryItems, itemId, 1);
  pushLog(s, 
    discount > 0
      ? `Comprou ${item.icon} ${item.name} (-$${effectivePrice}, desconto social!).`
      : `Comprou ${item.icon} ${item.name} (-$${effectivePrice}).`,
  );
  return true;
}

export function takeFromFridge(s: EngineMutableState, itemId: FoodItemId): boolean {
  if (
    s.status === 'dead' ||
    s.activeEvent !== null ||
    s.activeDialogue !== null ||
    s.car.inCar ||
    s.activeMenu?.kind !== 'fridge'
  ) {
    return false;
  }
  const item = FOOD_CATALOG[itemId];
  if (!item) {
    return false;
  }
  const stockSlot = s.fridgeStock.find((s) => s.itemId === itemId);
  if (!stockSlot || stockSlot.quantity <= 0) {
    pushLog(s, `${item.name} acabou na geladeira.`);
    return false;
  }
  if (countInventoryItems(s.inventoryItems) >= INVENTORY_MAX_ITEMS) {
    pushLog(s, `Inventário cheio (${INVENTORY_MAX_ITEMS} itens).`);
    return false;
  }

  removeItemFromSlots(s.fridgeStock, itemId, 1);
  addItemToSlots(s.inventoryItems, itemId, 1);
  pushLog(s, `Pegou ${item.icon} ${item.name} da geladeira.`);
  return true;
}

export function storeInCarTrunk(s: EngineMutableState, itemId: FoodItemId): boolean {
  if (
    s.status === 'dead' ||
    s.activeEvent !== null ||
    s.activeDialogue !== null ||
    s.activeMenu?.kind !== 'car_trunk'
  ) {
    return false;
  }
  const item = FOOD_CATALOG[itemId];
  if (!item) {
    return false;
  }
  const invSlot = s.inventoryItems.find((s) => s.itemId === itemId);
  if (!invSlot || invSlot.quantity <= 0) {
    return false;
  }
  if (countInventoryItems(s.carTrunkStock) >= CAR_TRUNK_MAX_ITEMS) {
    pushLog(s, `Porta-malas cheio (${CAR_TRUNK_MAX_ITEMS} itens).`);
    return false;
  }

  removeItemFromSlots(s.inventoryItems, itemId, 1);
  addItemToSlots(s.carTrunkStock, itemId, 1);
  pushLog(s, `Guardou ${item.icon} ${item.name} no porta-malas.`);
  return true;
}

export function takeFromCarTrunk(s: EngineMutableState, itemId: FoodItemId): boolean {
  if (
    s.status === 'dead' ||
    s.activeEvent !== null ||
    s.activeDialogue !== null ||
    s.activeMenu?.kind !== 'car_trunk'
  ) {
    return false;
  }
  const item = FOOD_CATALOG[itemId];
  if (!item) {
    return false;
  }
  const trunkSlot = s.carTrunkStock.find((s) => s.itemId === itemId);
  if (!trunkSlot || trunkSlot.quantity <= 0) {
    pushLog(s, `${item.name} não está no porta-malas.`);
    return false;
  }
  if (countInventoryItems(s.inventoryItems) >= INVENTORY_MAX_ITEMS) {
    pushLog(s, `Inventário cheio (${INVENTORY_MAX_ITEMS} itens).`);
    return false;
  }

  removeItemFromSlots(s.carTrunkStock, itemId, 1);
  addItemToSlots(s.inventoryItems, itemId, 1);
  pushLog(s, `Retirou ${item.icon} ${item.name} do porta-malas.`);
  return true;
}

export function consumeInventoryItem(s: EngineMutableState, itemId: FoodItemId): boolean {
  if (s.status === 'dead' || s.activeEvent !== null || s.activeDialogue !== null) {
    return false;
  }
  const item = FOOD_CATALOG[itemId];
  if (!item) {
    return false;
  }
  if (isWeaponItem(itemId)) {
    return equipWeapon(s, s.player.equippedWeaponId === itemId ? null : itemId);
  }
  const slot = s.inventoryItems.find((s) => s.itemId === itemId);
  if (!slot || slot.quantity <= 0) {
    return false;
  }

  const isReusableBook = itemId === 'city_guide' || itemId === 'novel_book';
  if (isReusableBook) {
    if (s.lastReadBookDay[itemId] === s.clock.day) {
      pushLog(s, `Você já leu ${item.name} hoje. Volte amanhã para aproveitar novamente.`);
      return false;
    }
    s.lastReadBookDay[itemId] = s.clock.day;
    const energyGain = item.energyRestore;
    const healthGain = item.healthRestore;
    if (energyGain > 0) {
      s.player.needs.energy = clampNeed(s.player.needs.energy + energyGain);
    }
    if (healthGain > 0) {
      s.player.needs.health = clampNeed(s.player.needs.health + healthGain);
    }
    if (itemId === 'city_guide') {
      gainSkillXp(s, 'survival', 12);
      gainSkillXp(s, 'driving', 10);
      const city = getCityAtTile(s.player.tileX, s.player.tileY);
      const revealed = revealCityLandmarkTiles(s, city.id);
      pushLog(s, 
        `Leu ${item.icon} ${item.name} (+${energyGain} energia, +${healthGain} saúde, +12 Sobrevivência, +10 Condução${revealed > 0 ? `, ${revealed} locais revelados no mapa` : ''}).`,
      );
    } else {
      gainSkillXp(s, 'social', 22);
      let coldMsg = '';
      if (s.player.hasCold && s.coldMinutesRemaining > 0) {
        s.coldMinutesRemaining = Math.max(0, s.coldMinutesRemaining - 120);
        if (s.coldMinutesRemaining <= 0) {
          s.player.hasCold = false;
          coldMsg = ', resfriado aliviado';
        } else {
          coldMsg = ', menos estresse do resfriado';
        }
      }
      pushLog(s, 
        `Leu ${item.icon} ${item.name} (+${energyGain} energia, +${healthGain} saúde, +22 Comunicação${coldMsg}).`,
      );
    }
    return true;
  }

  removeItemFromSlots(s.inventoryItems, itemId, 1);
  const nutritious = isNutritiousFood(itemId);
  const junk = isJunkFood(itemId);
  const kitchenMult =
    s.homeUpgrades.includes('chef_kitchen') &&
    (item.category === 'food' || item.category === 'bakery' || item.category === 'drink')
      ? 1.2
      : 1.0;
  const survivalMult = nutritious ? getSurvivalRecoveryMultiplier(s.skills.survival.level) : 1.0;
  const hungerGain = Math.round(item.hungerRestore * kitchenMult * survivalMult);
  const energyGain = Math.round(item.energyRestore * survivalMult);
  const healthGain = Math.round(item.healthRestore * survivalMult) + (nutritious && item.category !== 'medical' ? 2 : 0);

  if (hungerGain > 0) {
    s.player.needs.hunger = clampNeed(s.player.needs.hunger + hungerGain);
  }
  if (energyGain > 0) {
    s.player.needs.energy = clampNeed(s.player.needs.energy + energyGain);
  }
  if (junk) {
    s.player.needs.energy = clampNeed(s.player.needs.energy - 2);
  }
  if (healthGain > 0) {
    s.player.needs.health = clampNeed(s.player.needs.health + healthGain);
  }
  if (nutritious) {
    gainSkillXp(s, 'survival', 12);
    if (item.category !== 'medical') {
      advanceDailyObjective(s, 'eat_nutritious', 1);
      markMorningChecklistStep(s, 'breakfast');
    }
  }
  let treatedMsg = '';
  if (itemId === 'vitamins' && s.player.hasCold) {
    s.player.hasCold = false;
    s.coldMinutesRemaining = 0;
    treatedMsg = ', resfriado aliviado';
  }
  if (itemId === 'bandage' || itemId === 'first_aid_kit') {
    const res = treatInjuriesWithMedicalItem(s.player.injuries, itemId);
    s.player.injuries = res.injuries;
    s.player.limpFactor = computeLimpFactor(s.player.injuries);
    if (res.treatedCount > 0) {
      gainSkillXp(s, 'survival', 16 * res.treatedCount);
      treatedMsg = res.treatedCount === 1 ? ', 1 ferimento tratado' : `, ${res.treatedCount} ferimentos tratados`;
    }
  }
  const verb =
    item.category === 'drink'
      ? 'Tomou'
      : item.category === 'medical'
        ? 'Usou'
        : item.category === 'book'
          ? 'Leu'
          : 'Comeu';
  const parts: string[] = [];
  if (hungerGain > 0) parts.push(`+${hungerGain} fome`);
  if (energyGain > 0) parts.push(`+${energyGain} energia`);
  if (junk) parts.push('-2 energia');
  if (healthGain > 0) parts.push(`+${healthGain} saúde`);
  const suffix = parts.length > 0 || treatedMsg ? ` (${parts.join(', ')}${treatedMsg})` : '';
  pushLog(s, `${verb} ${item.icon} ${item.name}${suffix}.`);
  return true;
}

export function revealCityLandmarkTiles(s: EngineMutableState, cityId: CityId): number {
  let newlyRevealed = 0;
  const fixed = s.world.getFixedWorldData();
  for (const b of fixed.buildings) {
    if (b.cityId !== cityId) continue;
    if (b.kind === 'neighbor_house') continue;
    for (let ty = b.minTy; ty <= b.maxTy; ty += 1) {
      for (let tx = b.minTx; tx <= b.maxTx; tx += 1) {
        const key = `${tx},${ty}`;
        if (!s.exploredTiles.has(key)) {
          s.exploredTiles.add(key);
          newlyRevealed += 1;
        }
      }
    }
  }
  if (newlyRevealed > 0) {
    s.exploredTilesDirty = true;
  }
  return newlyRevealed;
}

export function equipWeapon(s: EngineMutableState, itemId: FoodItemId | null): boolean {
  if (s.status === 'dead') {
    return false;
  }
  if (itemId === null) {
    if (s.player.equippedWeaponId !== null) {
      const prev = FOOD_CATALOG[s.player.equippedWeaponId];
      s.player.equippedWeaponId = null;
      pushLog(s, `Guardou ${prev?.icon ?? ''} ${prev?.name ?? 'arma'}.`);
    }
    return true;
  }
  if (!isWeaponItem(itemId)) {
    return false;
  }
  const slot = s.inventoryItems.find((s) => s.itemId === itemId);
  if (!slot || slot.quantity <= 0) {
    return false;
  }
  s.player.equippedWeaponId = itemId;
  const item = FOOD_CATALOG[itemId];
  pushLog(s, `Equipou ${item.icon} ${item.name}.`);
  return true;
}

export function attackNearestNpc(s: EngineMutableState, targetNpcId?: string): boolean {
  if (
    s.status === 'dead' ||
    s.car.inCar ||
    s.activeEvent !== null ||
    s.activeDialogue !== null
  ) {
    return false;
  }
  const weaponId = s.player.equippedWeaponId;
  if (!weaponId || !isWeaponItem(weaponId)) {
    return false;
  }
  const weapon = FOOD_CATALOG[weaponId];
  const stats = weapon.weaponStats;
  if (!stats || s.player.attackCooldown > 0) {
    return false;
  }
  if (s.player.needs.energy < stats.energyCost) {
    pushLog(s, 'Sem energia suficiente para golpear.');
    return false;
  }

  let targetId = targetNpcId;
  if (!targetId) {
    const nearest = s.npcManager.findNearestConsciousNpc(
      s.player.x,
      s.player.y,
      stats.range + 0.45,
    );
    if (!nearest) {
      s.player.attackCooldown = stats.cooldownSeconds * 0.5;
      s.player.attackSwingTimer = 0.28;
      s.player.needs.energy = clampNeed(s.player.needs.energy - Math.ceil(stats.energyCost * 0.5));
      return false;
    }
    targetId = nearest.id;
  }

  const targetSnap = s.npcManager.getSnapshots().find((n) => n.id === targetId);
  if (!targetSnap || targetSnap.combatState === 'incapacitated') {
    return false;
  }
  const dist = Math.hypot(targetSnap.x - s.player.x, targetSnap.y - s.player.y);
  if (dist > stats.range + 0.65) {
    pushLog(s, 'Alvo fora de alcance.');
    return false;
  }

  s.player.attackCooldown = stats.cooldownSeconds;
  s.player.attackSwingTimer = 0.32;
  s.player.needs.energy = clampNeed(s.player.needs.energy - stats.energyCost);
  s.playerDesiredFacingAngle = Math.atan2(
    targetSnap.y - s.player.y,
    targetSnap.x - s.player.x,
  );

  const outcome = s.npcManager.applyPlayerMeleeAttack(
    targetId,
    stats.damage,
    s.player.x,
    s.player.y,
  );
  if (!outcome) {
    return false;
  }

  emitWorldFeedback(s, 'combat', weapon.icon, `-${stats.damage}`);
  const city = getCityAtTile(s.player.tileX, s.player.tileY);

  // Record permanent assault memory on victim
  const victimPersona = s.npcManager
    .getPopulationCensus(s.world)
    .residents.find((r) => r.persona.id === outcome.target.personaId)?.persona;
  if (victimPersona) {
    let rec = s.npcMemories.get(victimPersona.id);
    if (!rec) {
      rec = createInitialRelationship(
        victimPersona,
        s.clock.day,
        s.clock.elapsedMinutes,
        city.name,
      );
      s.npcMemories.set(victimPersona.id, rec);
    }
    applyAffinityDelta(rec, -60);
    rec.lastMetDay = s.clock.day;
    rec.lastMetMinute = Math.round(s.clock.elapsedMinutes);
    pushNpcMemory(rec, {
      day: s.clock.day,
      kind: 'assaulted',
      summary: `Foi agredido por você no Dia ${s.clock.day} com ${weapon.name}.`,
    });
    s.relationshipsDirty = true;
  }

  // Record witness memories
  for (const witness of outcome.witnesses) {
    const wPersona = s.npcManager
      .getPopulationCensus(s.world)
      .residents.find((r) => r.persona.id === witness.personaId)?.persona;
    if (wPersona) {
      let wRec = s.npcMemories.get(wPersona.id);
      if (!wRec) {
        wRec = createInitialRelationship(
          wPersona,
          s.clock.day,
          s.clock.elapsedMinutes,
          city.name,
        );
        s.npcMemories.set(wPersona.id, wRec);
      }
      applyAffinityDelta(wRec, -35);
      wRec.lastMetDay = s.clock.day;
      wRec.lastMetMinute = Math.round(s.clock.elapsedMinutes);
      pushNpcMemory(wRec, {
        day: s.clock.day,
        kind: 'witnessed_assault',
        summary: `Presenciou você agredindo ${outcome.target.name} no Dia ${s.clock.day}.`,
      });
      s.relationshipsDirty = true;
    }
  }

  if (outcome.incapacitated) {
    pushLog(s, `Você atingiu ${outcome.target.name} com ${weapon.name} e o deixou desacordado.`);
  } else if (outcome.reaction === 'fighting') {
    pushLog(s, `Você feriu ${outcome.target.name} (-${stats.damage}) — ele está revidando!`);
  } else {
    pushLog(s, `Você feriu ${outcome.target.name} (-${stats.damage}) — ele fugiu em pânico!`);
  }

  return true;
}

export function addPlayerInjury(s: EngineMutableState, kind: InjuryKind, severity: 1 | 2 | 3 = 1): void {
  const existing = s.player.injuries.find((i) => i.kind === kind && !i.treated);
  if (existing) {
    existing.severity = Math.min(3, Math.max(existing.severity, severity) + 1) as 1 | 2 | 3;
    existing.remainingMinutes = Math.min(1440, existing.remainingMinutes + 180);
  } else if (s.player.injuries.length < MAX_ACTIVE_INJURIES) {
    s.interactionCounter += 1;
    s.player.injuries.push(
      createInjury(`inj:${s.clock.day}:${s.interactionCounter}`, kind, severity),
    );
  }
  s.player.limpFactor = computeLimpFactor(s.player.injuries);
}
