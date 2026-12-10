import { FOOD_CATALOG, FoodItemId, InventorySnapshot } from '@precious/core';

interface InventoryModalProps {
  inventory: InventorySnapshot;
  onConsume: (itemId: FoodItemId) => void;
  onClose: () => void;
}

export function InventoryModal({ inventory, onConsume, onClose }: InventoryModalProps) {
  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Inventário">
      <div className="modal-card memorial-card">
        <div className="memorial-header">
          <h2>🎒 Inventário</h2>
          <button
            type="button"
            className="icon-btn small-icon"
            onClick={onClose}
            aria-label="Fechar inventário"
          >
            ✕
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
            Nenhuma comida no inventário. Visite o Mercado ou a Geladeira de casa para levar lanches
            com você.
          </p>
        ) : (
          <ul className="inv-list">
            {inventory.items.map((slot) => {
              const def = FOOD_CATALOG[slot.itemId];
              return (
                <li key={slot.itemId} className="inv-row">
                  <div className="inv-item-info">
                    <span className="inv-item-icon">{def.icon}</span>
                    <div>
                      <div className="inv-item-name">
                        {def.name} <span className="inv-qty">×{slot.quantity}</span>
                      </div>
                      <div className="inv-item-stats">
                        +{def.hungerRestore} fome
                        {def.energyRestore > 0 ? ` • +${def.energyRestore} energia` : ''}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="inv-action-btn"
                    onClick={() => onConsume(slot.itemId)}
                  >
                    Comer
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
