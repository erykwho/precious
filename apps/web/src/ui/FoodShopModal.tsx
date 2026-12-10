import {
  ActiveFoodMenu,
  FOOD_CATALOG,
  FOOD_ITEM_LIST,
  FoodItemId,
  InventorySnapshot,
  InventorySlot,
} from '@precious/core';

interface FoodShopModalProps {
  menu: ActiveFoodMenu;
  inventory: InventorySnapshot;
  fridgeStock: InventorySlot[];
  onBuy: (itemId: FoodItemId) => void;
  onTakeFromFridge: (itemId: FoodItemId) => void;
  onClose: () => void;
}

export function FoodShopModal({
  menu,
  inventory,
  fridgeStock,
  onBuy,
  onTakeFromFridge,
  onClose,
}: FoodShopModalProps) {
  const isMarket = menu.kind === 'market';
  const isFull = inventory.totalItems >= inventory.maxItems;

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label={menu.title}>
      <div className="modal-card memorial-card">
        <div className="memorial-header">
          <h2>
            {isMarket ? '🛒 ' : '🧊 '}
            {menu.title}
          </h2>
          <button
            type="button"
            className="icon-btn small-icon"
            onClick={onClose}
            aria-label="Fechar"
          >
            ✕
          </button>
        </div>

        <div className="inv-summary-bar">
          <div className="inv-money">
            <span className="inv-label">Seu dinheiro</span>
            <strong className="money-badge">${inventory.money}</strong>
          </div>
          <div className="inv-capacity">
            <span className="inv-label">Mochila</span>
            <strong>
              {inventory.totalItems} / {inventory.maxItems}
            </strong>
          </div>
        </div>

        {isMarket ? (
          <ul className="inv-list">
            {FOOD_ITEM_LIST.map((item) => {
              const cantAfford = inventory.money < item.price;
              const disabled = cantAfford || isFull;
              return (
                <li key={item.id} className="inv-row">
                  <div className="inv-item-info">
                    <span className="inv-item-icon">{item.icon}</span>
                    <div>
                      <div className="inv-item-name">{item.name}</div>
                      <div className="inv-item-stats">
                        +{item.hungerRestore} fome
                        {item.energyRestore > 0 ? ` • +${item.energyRestore} energia` : ''}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="inv-action-btn"
                    disabled={disabled}
                    onClick={() => onBuy(item.id)}
                  >
                    ${item.price}
                  </button>
                </li>
              );
            })}
          </ul>
        ) : fridgeStock.length === 0 ? (
          <p className="modal-subtitle">
            Sua geladeira está vazia. Passe no Mercado para comprar mais alimentos.
          </p>
        ) : (
          <ul className="inv-list">
            {fridgeStock.map((slot) => {
              const item = FOOD_CATALOG[slot.itemId];
              return (
                <li key={slot.itemId} className="inv-row">
                  <div className="inv-item-info">
                    <span className="inv-item-icon">{item.icon}</span>
                    <div>
                      <div className="inv-item-name">
                        {item.name} <span className="inv-qty">×{slot.quantity}</span>
                      </div>
                      <div className="inv-item-stats">
                        +{item.hungerRestore} fome
                        {item.energyRestore > 0 ? ` • +${item.energyRestore} energia` : ''}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="inv-action-btn"
                    disabled={isFull}
                    onClick={() => onTakeFromFridge(slot.itemId)}
                  >
                    Pegar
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
