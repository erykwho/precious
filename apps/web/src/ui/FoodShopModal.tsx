import {
  ActiveFoodMenu,
  CAR_TRUNK_MAX_ITEMS,
  FOOD_CATALOG,
  FOOD_ITEM_LIST,
  FoodItemDefinition,
  FoodItemId,
  InventorySnapshot,
  InventorySlot,
  SHOP_CATALOGS,
  countInventoryItems,
} from '@precious/core';
import { FoodItemCategoryIcon, IconShopMenu, IconX } from './icons';

interface FoodShopModalProps {
  menu: ActiveFoodMenu;
  inventory: InventorySnapshot;
  fridgeStock: InventorySlot[];
  carTrunkStock: InventorySlot[];
  onBuy: (itemId: FoodItemId) => void;
  onTakeFromFridge: (itemId: FoodItemId) => void;
  onTakeFromCarTrunk: (itemId: FoodItemId) => void;
  onStoreInCarTrunk: (itemId: FoodItemId) => void;
  onClose: () => void;
}

function formatItemEffects(item: FoodItemDefinition): string {
  const parts: string[] = [];
  if (item.hungerRestore > 0) parts.push(`+${item.hungerRestore} fome`);
  if (item.energyRestore > 0) parts.push(`+${item.energyRestore} energia`);
  if (item.healthRestore > 0) parts.push(`+${item.healthRestore} saúde`);
  return parts.length > 0 ? parts.join(' • ') : item.description;
}

export function FoodShopModal({
  menu,
  inventory,
  fridgeStock,
  carTrunkStock,
  onBuy,
  onTakeFromFridge,
  onTakeFromCarTrunk,
  onStoreInCarTrunk,
  onClose,
}: FoodShopModalProps) {
  const isFridge = menu.kind === 'fridge';
  const isTrunk = menu.kind === 'car_trunk';
  const isContainer = isFridge || isTrunk;
  const isFull = inventory.totalItems >= inventory.maxItems;
  const trunkCount = countInventoryItems(carTrunkStock);
  const trunkFull = trunkCount >= CAR_TRUNK_MAX_ITEMS;

  const shopItems: ReadonlyArray<FoodItemDefinition> = !isContainer
    ? (SHOP_CATALOGS[menu.shopKind ?? (menu.kind as keyof typeof SHOP_CATALOGS)]?.items.map(
        (id) => FOOD_CATALOG[id],
      ) ?? FOOD_ITEM_LIST)
    : [];

  const containerStock = isTrunk ? carTrunkStock : fridgeStock;

  return (
    <div
      className="interaction-dock-layer"
      role="dialog"
      aria-modal="false"
      aria-label={menu.title}
    >
      <div className="interaction-sheet shop-sheet" onPointerDown={(e) => e.stopPropagation()}>
        <div className="interaction-sheet-header">
          <strong className="interaction-sheet-title ui-heading-inline">
            <IconShopMenu kind={menu.kind} size={17} />
            <span>{menu.title}</span>
          </strong>
          <button
            type="button"
            className="interaction-close-btn"
            onClick={onClose}
            aria-label="Fechar"
          >
            <IconX size={18} />
          </button>
        </div>

        <div className="inv-summary-bar">
          <div className="inv-money">
            <span className="inv-label">{isTrunk ? 'Porta-Malas' : 'Seu dinheiro'}</span>
            {isTrunk ? (
              <strong>
                {trunkCount} / {CAR_TRUNK_MAX_ITEMS}
              </strong>
            ) : (
              <strong className="money-badge">${inventory.money}</strong>
            )}
          </div>
          <div className="inv-capacity">
            <span className="inv-label">Mochila</span>
            <strong>
              {inventory.totalItems} / {inventory.maxItems}
            </strong>
          </div>
        </div>

        {!isContainer ? (
          <ul className="inv-list">
            {shopItems.map((item) => {
              const cantAfford = inventory.money < item.price;
              const disabled = cantAfford || isFull;
              return (
                <li key={item.id} className="inv-row">
                  <div className="inv-item-info">
                    <span className="inv-item-icon" aria-hidden="true">
                      <FoodItemCategoryIcon category={item.category} size={18} />
                    </span>
                    <div>
                      <div className="inv-item-name">{item.name}</div>
                      <div className="inv-item-stats">{formatItemEffects(item)}</div>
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
        ) : (
          <>
            {containerStock.length === 0 ? (
              <p className="modal-subtitle">
                {isTrunk
                  ? 'O porta-malas está vazio. Guarde itens da mochila abaixo.'
                  : 'Sua geladeira está vazia. Passe no Mercado para comprar mais alimentos.'}
              </p>
            ) : (
              <ul className="inv-list">
                {containerStock.map((slot) => {
                  const item = FOOD_CATALOG[slot.itemId];
                  if (!item) return null;
                  return (
                    <li key={slot.itemId} className="inv-row">
                      <div className="inv-item-info">
                        <span className="inv-item-icon" aria-hidden="true">
                          <FoodItemCategoryIcon category={item.category} size={18} />
                        </span>
                        <div>
                          <div className="inv-item-name">
                            {item.name} <span className="inv-qty">×{slot.quantity}</span>
                          </div>
                          <div className="inv-item-stats">{formatItemEffects(item)}</div>
                        </div>
                      </div>
                      <button
                        type="button"
                        className="inv-action-btn"
                        disabled={isFull}
                        onClick={() =>
                          isTrunk ? onTakeFromCarTrunk(slot.itemId) : onTakeFromFridge(slot.itemId)
                        }
                      >
                        Pegar
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}

            {isTrunk && inventory.items.length > 0 && (
              <>
                <p className="modal-subtitle trunk-store-label">
                  Guardar da mochila no porta-malas:
                </p>
                <ul className="inv-list">
                  {inventory.items.map((slot) => {
                    const item = FOOD_CATALOG[slot.itemId];
                    if (!item) return null;
                    return (
                      <li key={`store-${slot.itemId}`} className="inv-row">
                        <div className="inv-item-info">
                          <span className="inv-item-icon" aria-hidden="true">
                            <FoodItemCategoryIcon category={item.category} size={18} />
                          </span>
                          <div>
                            <div className="inv-item-name">
                              {item.name} <span className="inv-qty">×{slot.quantity}</span>
                            </div>
                          </div>
                        </div>
                        <button
                          type="button"
                          className="inv-action-btn"
                          disabled={trunkFull}
                          onClick={() => onStoreInCarTrunk(slot.itemId)}
                        >
                          Guardar
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}
