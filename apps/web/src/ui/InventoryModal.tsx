import {
  FOOD_CATALOG,
  FoodItemDefinition,
  FoodItemId,
  InventorySnapshot,
  ItemCategory,
} from '@precious/core';
import { FoodItemCategoryIcon, IconBackpack, IconX } from './icons';

interface InventoryModalProps {
  inventory: InventorySnapshot;
  equippedWeaponId?: FoodItemId | null;
  onConsume: (itemId: FoodItemId) => void;
  onClose: () => void;
}

function formatItemEffects(def: FoodItemDefinition): string {
  if (def.weaponStats) {
    return `Dano ${def.weaponStats.damage} • Alcance ${def.weaponStats.range.toFixed(1)} • -${def.weaponStats.energyCost} energia`;
  }
  const parts: string[] = [];
  if (def.hungerRestore > 0) parts.push(`+${def.hungerRestore} fome`);
  if (def.energyRestore > 0) parts.push(`+${def.energyRestore} energia`);
  if (def.healthRestore > 0) parts.push(`+${def.healthRestore} saúde`);
  return parts.length > 0 ? parts.join(' • ') : def.description;
}

function getConsumeVerb(category?: ItemCategory, isEquipped = false): string {
  switch (category) {
    case 'weapon':
      return isEquipped ? 'Guardar' : 'Equipar';
    case 'drink':
      return 'Beber';
    case 'medical':
      return 'Usar';
    case 'book':
      return 'Ler';
    default:
      return 'Comer';
  }
}

export function InventoryModal({
  inventory,
  equippedWeaponId = null,
  onConsume,
  onClose,
}: InventoryModalProps) {
  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Inventário"
      onClick={onClose}
    >
      <div className="modal-card memorial-card" onClick={(e) => e.stopPropagation()}>
        <div className="memorial-header">
          <h2 className="ui-heading-inline">
            <IconBackpack size={18} />
            <span>Inventário</span>
          </h2>
          <button
            type="button"
            className="icon-btn small-icon"
            onClick={onClose}
            aria-label="Fechar inventário"
          >
            <IconX size={18} />
          </button>
        </div>

        <div className="inv-summary-bar">
          <div className="inv-money">
            <span className="inv-label">Dinheiro</span>
            <strong className="money-badge">${inventory.money}</strong>
          </div>
          <div className="inv-capacity">
            <span className="inv-label">Mochila</span>
            <strong>
              {inventory.totalItems} / {inventory.maxItems}
            </strong>
          </div>
        </div>

        {inventory.items.length === 0 ? (
          <p className="modal-subtitle">
            Sua mochila está vazia. Visite mercados, cafés, padaria, clínica, livraria ou a
            geladeira de casa para levar suprimentos.
          </p>
        ) : (
          <ul className="inv-list">
            {inventory.items.map((slot) => {
              const def = FOOD_CATALOG[slot.itemId];
              if (!def) {
                return null;
              }
              const isEquipped = def.category === 'weapon' && equippedWeaponId === slot.itemId;
              return (
                <li key={slot.itemId} className="inv-row">
                  <div className="inv-item-info">
                    <span className="inv-item-icon" aria-hidden="true">
                      <FoodItemCategoryIcon category={def.category} size={18} />
                    </span>
                    <div>
                      <div className="inv-item-name">
                        {def.name} <span className="inv-qty">×{slot.quantity}</span>
                        {isEquipped && <span className="inv-qty"> · Equipada</span>}
                      </div>
                      <div className="inv-item-stats">{formatItemEffects(def)}</div>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="inv-action-btn"
                    onClick={() => onConsume(slot.itemId)}
                  >
                    {getConsumeVerb(def.category, isEquipped)}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
