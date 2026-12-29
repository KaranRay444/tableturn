import { badRequest, conflict } from '../errors';
import type { Store, NewOrderItem } from '../store/store';

export interface OrderLineInput {
  menuItemId: string;
  quantity: number;
  note?: string | null;
  variantId?: string | null;
  addonIds?: string[];
}

/**
 * Order lines ko menu se resolve karo — price/name hamesha server menu se,
 * client kabhi price nahi bhej sakta. Variant chuna to variant price,
 * add-ons ka paisa unit price me judta hai aur snapshot KOT/bill par dikhta hai.
 */
export async function resolveOrderItems(
  store: Store,
  restaurantId: string,
  lines: OrderLineInput[],
): Promise<NewOrderItem[]> {
  const items: NewOrderItem[] = [];
  for (const line of lines) {
    const menuItem = await store.getMenuItem(line.menuItemId);
    if (!menuItem || menuItem.restaurantId !== restaurantId) {
      throw badRequest(`Unknown menu item: ${line.menuItemId}`);
    }
    if (!menuItem.isAvailable) {
      throw conflict(`${menuItem.name} abhi sold out hai — kuchh aur chuno`);
    }
    let unitPrice = menuItem.pricePaise;
    let variantName: string | null = null;
    const variants = menuItem.variants ?? [];
    if (variants.length) {
      const variant = line.variantId
        ? variants.find((v) => v.id === line.variantId)
        : variants[0];
      if (!variant) throw badRequest(`${menuItem.name} ka variant sahi nahi hai`);
      unitPrice = variant.pricePaise;
      variantName = variant.name;
    } else if (line.variantId) {
      throw badRequest(`${menuItem.name} me variant nahi hai`);
    }
    const chosenAddons: Array<{ name: string; pricePaise: number }> = [];
    for (const addonId of line.addonIds ?? []) {
      const addon = (menuItem.addons ?? []).find((a) => a.id === addonId);
      if (!addon) throw badRequest(`${menuItem.name} ka add-on sahi nahi hai`);
      chosenAddons.push({ name: addon.name, pricePaise: addon.pricePaise });
      unitPrice += addon.pricePaise;
    }
    for (const addon of menuItem.addons ?? []) {
      if (addon.required && !(line.addonIds ?? []).includes(addon.id)) {
        throw badRequest(`${menuItem.name} ke saath "${addon.name}" zaroori hai`);
      }
    }
    items.push({
      menuItemId: menuItem.id,
      name: menuItem.name,
      pricePaise: unitPrice,
      quantity: line.quantity,
      note: line.note?.trim() || null,
      variantName,
      addons: chosenAddons,
    });
  }
  return items;
}
