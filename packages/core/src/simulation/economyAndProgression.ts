import { FINE_CREDIT_BLOCK_THRESHOLD } from '../events/randomEvents.js';
import { NpcRelationshipMemory } from '../npcs/relationships.js';
import {
  DailyObjectiveKind,
  LATE_DELIVERY_PAYOUT_FACTOR,
  WEATHER_HAZARD_DELIVERY_BONUS,
  computeDeliveryDeadlineMinute,
  computeDeliveryFragileBonus,
  computeDeliveryIntegrityFactor,
  formatContractStop,
} from '../progression/contracts.js';
import {
  LifeMilestoneState,
  evaluateLifeMilestones,
} from '../progression/milestones.js';
import {
  CAREER_TRACKS,
  CareerTrackId,
  SkillId,
  addSkillXp,
  getCareerRank,
  getCareerTrackDef,
  getCareerTrackDeliveryMultiplier,
  getDrivingDeliveryTipMultiplier,
} from '../progression/skills.js';
import {
  HOME_UPGRADES,
  HomeUpgradeId,
  VEHICLE_TIERS,
  VehicleTierId,
  WEEKLY_CAR_INSURANCE_COST,
} from '../progression/upgrades.js';
import {
  EngineMutableState,
  MORNING_BUFF_XP_MULTIPLIER,
  emitWorldFeedback,
  pushLog,
} from './engineState.js';

export function evaluateMilestones(
  s: EngineMutableState,
  recordNew: boolean,
  relationships: NpcRelationshipMemory[],
): LifeMilestoneState[] {
  const rels = relationships;
  const moneyFloor = Math.floor(s.player.needs.money);
  const cacheKey = `${s.clock.day}:${moneyFloor}:${s.relationshipsRevision}:${s.lifeProgressStats.shiftsCompleted}:${s.lifeProgressStats.visitedCityIds.length}:${Math.floor(s.lifeProgressStats.carTilesDriven)}:${s.lifeProgressStats.visitedBuildingIds.length}:${s.lifeProgressStats.eventsResolved}:${s.lifeProgressStats.deliveriesHighIntegrity ?? 0}:${s.lifeProgressStats.followUpsResolved ?? 0}:${s.lifeProgressStats.deliveriesCompleted ?? 0}:${Object.keys(s.unlockedMilestoneDays).length}`;
  if (!recordNew && cacheKey === s.cachedMilestonesKey && s.cachedMilestones.length > 0) {
    return s.cachedMilestones.slice();
  }
  const res = evaluateLifeMilestones(s.unlockedMilestoneDays, {
    day: s.clock.day,
    money: s.player.needs.money,
    relationships: rels,
    stats: s.lifeProgressStats,
  });
  if (recordNew && res.newlyUnlocked.length > 0 && s.status === 'alive') {
    for (const m of res.newlyUnlocked) {
      s.unlockedMilestoneDays[m.id] = m.unlockedDay ?? s.clock.day;
      pushLog(s, `Marco de vida alcançado: ${m.title} — ${m.description}`);
      emitWorldFeedback(s, 'info', m.icon, m.title);
    }
    s.cachedMilestonesKey = '';
    s.cachedMilestones = res.milestones.map((m) => Object.freeze({ ...m }));
    return s.cachedMilestones.slice();
  }
  s.cachedMilestonesKey = cacheKey;
  s.cachedMilestones = res.milestones.map((m) => Object.freeze({ ...m }));
  return s.cachedMilestones.slice();
}

export function setCareerTrack(s: EngineMutableState, trackId: CareerTrackId): boolean {
  if (s.status === 'dead') {
    return false;
  }
  if (!CAREER_TRACKS.some((t) => t.id === trackId)) {
    return false;
  }
  s.careerTrack = trackId;
  const def = getCareerTrackDef(trackId);
  pushLog(s, `Trilha de carreira alterada para ${def.label}.`);
  return true;
}

/**
 * Pays accumulated unpaid traffic fines using available cash.
 */
export function payTrafficFines(s: EngineMutableState): boolean {
  if (s.status === 'dead' || s.unpaidFines <= 0) {
    return false;
  }
  if (s.player.needs.money <= 0) {
    pushLog(s, `Você precisa de $${s.unpaidFines} para quitar suas multas.`);
    return false;
  }
  const paid = Math.min(s.unpaidFines, Math.round(s.player.needs.money));
  s.player.needs.money = Math.max(0, Math.round((s.player.needs.money - paid) * 100) / 100);
  s.unpaidFines = Math.max(0, s.unpaidFines - paid);
  if (s.unpaidFines === 0) {
    s.fineOverdueDays = 0;
    s.lastFineInterestDay = 0;
  }
  emitWorldFeedback(s, 'money', '🧾', `-$${paid} multas`, s.player.x, s.player.y, 1.5);
  pushLog(s, 
    s.unpaidFines === 0
      ? `Multas quitadas (-$${paid}). Situação regularizada!`
      : `Pagamento parcial de multas (-$${paid}). Restante: $${s.unpaidFines}.`,
  );
  return true;
}

export function gainSkillXp(s: EngineMutableState, id: SkillId, amount: number): void {
  const buffMult = s.morningBuffMinutesRemaining > 0 ? MORNING_BUFF_XP_MULTIPLIER : 1.0;
  const res = addSkillXp(s.skills, id, amount * buffMult);
  if (res.leveledUp) {
    const label =
      id === 'driving'
        ? 'Condução'
        : id === 'work'
          ? 'Ofício'
          : id === 'social'
            ? 'Comunicação'
            : id === 'fitness'
              ? 'Preparo Físico'
              : 'Sobrevivência';
    emitWorldFeedback(s, 'info', '⭐', `${label} Nv.${res.newLevel}`, s.player.x, s.player.y, 1.8);
    pushLog(s, `Habilidade evoluída: ${label} alcançou o nível ${res.newLevel}!`);
    if (id === 'work') {
      const rank = getCareerRank(res.newLevel);
      pushLog(s, `Carreira atual: ${rank.label} (salário $${rank.salary}/turno).`);
    }
  }
}

export function advanceDailyObjective(s: EngineMutableState, kind: DailyObjectiveKind, amount: number): void {
  if (!Number.isFinite(amount) || amount <= 0) {
    return;
  }
  for (const obj of s.dailyObjectives) {
    if (obj.kind !== kind || obj.completed) continue;
    obj.progress = Math.min(obj.target, Math.round((obj.progress + amount) * 100) / 100);
    if (obj.progress >= obj.target) {
      obj.completed = true;
      s.player.needs.money += obj.rewardMoney;
      gainSkillXp(s, obj.rewardSkill, obj.rewardXp);
      emitWorldFeedback(s, 'money', '🎯', `+$${obj.rewardMoney} meta!`, s.player.x, s.player.y, 1.9);
      pushLog(s, `Meta diária concluída: ${obj.title} (+$${obj.rewardMoney}, +${obj.rewardXp} XP)!`);
    }
  }
}

export function checkDeliveryCompletion(
  s: EngineMutableState,
  getRelationships: () => NpcRelationshipMemory[],
): void {
  const d = s.activeDelivery;
  if (!d || s.status === 'dead') {
    return;
  }
  const currentBuilding = s.world.getBuildingAt(s.player.tileX, s.player.tileY);

  // Phase 1: Require pickup at origin building before completion is allowed
  if (!d.pickedUp) {
    const origin = s.world
      .getFixedWorldData()
      .buildings.find((b) => b.id === d.fromBuildingId);
    const fromTx = d.fromDoorTx ?? origin?.doorTile.tx;
    const fromTy = d.fromDoorTy ?? origin?.doorTile.ty;
    const nearOrigin =
      currentBuilding?.id === d.fromBuildingId ||
      (fromTx !== undefined &&
        fromTy !== undefined &&
        Math.hypot(s.player.x - (fromTx + 0.5), s.player.y - (fromTy + 0.5)) <= 4.5);
    if (nearOrigin) {
      d.pickedUp = true;
      emitWorldFeedback(s, 'info', '📦', 'Carga coletada', s.player.x, s.player.y, 1.8);
      pushLog(
        s,
        `Carga coletada em ${d.fromName}! Agora siga para ${formatContractStop(d.toName, d.toCityName)}.`,
      );
    }
    return;
  }

  // Phase 2: Complete delivery at destination building
  const dist = Math.hypot(s.player.x - (d.toDoorTx + 0.5), s.player.y - (d.toDoorTy + 0.5));
  if (dist <= 4.5 || currentBuilding?.id === d.toBuildingId) {
    const integrity = d.cargoIntegrity ?? (d.damagedDuringTrip ? 60 : 100);
    const integrityFactor = computeDeliveryIntegrityFactor(integrity);
    const isLate =
      d.deadlineMinute !== undefined && s.clock.elapsedMinutes > d.deadlineMinute;
    const lateFactor = isLate ? LATE_DELIVERY_PAYOUT_FACTOR : 1.0;
    const trackMult = getCareerTrackDeliveryMultiplier(
      s.careerTrack,
      s.skills.driving.level,
    );
    const tipMult = getDrivingDeliveryTipMultiplier(s.skills.driving.level);
    const basePayout = Math.round(d.payout * integrityFactor * lateFactor * trackMult * tipMult);
    const bonus = computeDeliveryFragileBonus(
      d.fragile,
      d.fragileBonus,
      integrity,
      d.damagedDuringTrip,
    );
    const weatherBonus =
      s.weather.kind === 'rain' || s.weather.kind === 'storm'
        ? WEATHER_HAZARD_DELIVERY_BONUS
        : 0;
    const total = Math.max(1, basePayout + bonus + weatherBonus);
    s.player.needs.money += total;
    s.completedDeliveryIds.add(d.id);
    s.availableDeliveries = s.availableDeliveries.filter((c) => c.id !== d.id);
    s.activeDelivery = null;
    s.lifeProgressStats.deliveriesCompleted =
      (s.lifeProgressStats.deliveriesCompleted ?? 0) + 1;
    if (integrity >= 90) {
      s.lifeProgressStats.deliveriesHighIntegrity =
        (s.lifeProgressStats.deliveriesHighIntegrity ?? 0) + 1;
    }
    gainSkillXp(s, 'driving', 30);
    advanceDailyObjective(s, 'complete_delivery', 1);
    emitWorldFeedback(s, 'money', '📦', `+$${total}`, s.player.x, s.player.y, 2.0);
    const tags: string[] = [];
    if (bonus > 0) tags.push(`+$${bonus} frágil`);
    if (weatherBonus > 0) tags.push(`+$${weatherBonus} chuva`);
    if (isLate) tags.push('atraso 70%');
    pushLog(s, 
      tags.length > 0
        ? `Entrega concluída em ${d.toName}! +$${total} (${tags.join(', ')}, integridade ${Math.round(integrity)}%).`
        : `Entrega concluída em ${d.toName}! +$${total} (integridade ${Math.round(integrity)}%).`,
    );
    evaluateMilestones(s, true, getRelationships());
  }
}

export function acceptDeliveryContract(s: EngineMutableState, contractId: string): boolean {
  if (s.status === 'dead') {
    return false;
  }
  if (s.activeDelivery) {
    pushLog(s, 'Conclua ou cancele a entrega atual antes de aceitar outra.');
    return false;
  }
  if (s.completedDeliveryIds.has(contractId)) {
    pushLog(s, 'Este contrato já foi concluído.');
    return false;
  }
  const contract = s.availableDeliveries.find((c) => c.id === contractId);
  if (!contract) {
    return false;
  }
  s.activeDelivery = {
    ...contract,
    acceptedAtCarHealth: s.carHealth,
    damagedDuringTrip: false,
    pickedUp: false,
    deadlineMinute: computeDeliveryDeadlineMinute(s.clock.elapsedMinutes, contract.distanceTiles),
    cargoIntegrity: 100,
  };
  pushLog(s, 
    `Entrega aceita: ${contract.cargoLabel}. Retire em ${formatContractStop(contract.fromName, contract.fromCityName)} e leve até ${formatContractStop(contract.toName, contract.toCityName)} por $${contract.payout}.`,
  );
  return true;
}

export function cancelDeliveryContract(s: EngineMutableState): boolean {
  if (!s.activeDelivery) {
    return false;
  }
  const prev = s.activeDelivery;
  s.activeDelivery = null;
  pushLog(s, `Entrega para ${prev.toName} cancelada.`);
  return true;
}

export function buyVehicleTier(s: EngineMutableState, tierId: VehicleTierId): boolean {
  if (s.status === 'dead') {
    return false;
  }
  const tier = VEHICLE_TIERS.find((t) => t.id === tierId);
  if (!tier) {
    return false;
  }
  if (s.ownedVehicleTiers.includes(tierId)) {
    s.vehicleTierId = tierId;
    pushLog(s, `Veículo selecionado: ${tier.name}.`);
    return true;
  }
  if (s.unpaidFines >= FINE_CREDIT_BLOCK_THRESHOLD) {
    pushLog(s, 
      `Crédito bloqueado: quite suas multas ($${s.unpaidFines}) antes de comprar novos veículos.`,
    );
    return false;
  }
  if (s.player.needs.money < tier.price) {
    pushLog(s, `Você precisa de $${tier.price} para adquirir ${tier.name}.`);
    return false;
  }
  s.player.needs.money = Math.max(0, Math.round((s.player.needs.money - tier.price) * 100) / 100);
  s.ownedVehicleTiers.push(tierId);
  s.vehicleTierId = tierId;
  emitWorldFeedback(s, 'info', '🚗', tier.name, s.player.x, s.player.y, 1.9);
  pushLog(s, `Novo veículo adquirido: ${tier.name} (-$${tier.price})!`);
  return true;
}

export function buyHomeUpgrade(s: EngineMutableState, upgradeId: HomeUpgradeId): boolean {
  if (s.status === 'dead') {
    return false;
  }
  const up = HOME_UPGRADES.find((u) => u.id === upgradeId);
  if (!up || s.homeUpgrades.includes(upgradeId)) {
    return false;
  }
  if (s.unpaidFines >= FINE_CREDIT_BLOCK_THRESHOLD) {
    pushLog(s, 
      `Crédito bloqueado: quite suas multas ($${s.unpaidFines}) antes de instalar melhorias.`,
    );
    return false;
  }
  if (s.player.needs.money < up.price) {
    pushLog(s, `Você precisa de $${up.price} para instalar ${up.name}.`);
    return false;
  }
  s.player.needs.money = Math.max(0, Math.round((s.player.needs.money - up.price) * 100) / 100);
  s.homeUpgrades.push(upgradeId);
  emitWorldFeedback(s, 'info', up.icon, up.name, s.player.x, s.player.y, 1.9);
  pushLog(s, `Melhoria instalada na casa: ${up.icon} ${up.name} (-$${up.price})!`);
  return true;
}

export function toggleCarInsurance(s: EngineMutableState): boolean {
  if (s.status === 'dead') {
    return false;
  }
  s.hasCarInsurance = !s.hasCarInsurance;
  pushLog(s, 
    s.hasCarInsurance
      ? `Seguro automotivo ativado ($${WEEKLY_CAR_INSURANCE_COST}/semana, -50% em reparos).`
      : 'Seguro automotivo cancelado.',
  );
  return true;
}
