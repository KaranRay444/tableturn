import { hashPassword } from './auth/auth';
import type { StaffRole } from './domain/types';
import type { Store } from './store/store';

export const DEMO_STAFF: Array<{ email: string; password: string; role: StaffRole }> = [
  { email: 'admin@tableturn.demo', password: 'demo1234', role: 'admin' },
  { email: 'waiter@tableturn.demo', password: 'demo1234', role: 'waiter' },
  { email: 'kitchen@tableturn.demo', password: 'demo1234', role: 'kitchen' },
  { email: 'cashier@tableturn.demo', password: 'demo1234', role: 'cashier' },
];

const DEMO_MENU: Array<{
  name: string;
  description: string;
  pricePaise: number;
  category: string;
  isVeg: boolean;
  spiceLevel: number | null;
  prepMinutes: number | null;
  imageUrl: string;
}> = [
  { name: 'Masala Dosa', description: 'Crisp dosa, spiced potato filling, sambar and coconut chutney.', pricePaise: 12900, category: 'South Indian', isVeg: true, spiceLevel: 1, prepMinutes: 10, imageUrl: 'https://commons.wikimedia.org/wiki/Special:FilePath/Masala_dosa_01.jpg?width=1280' },
  { name: 'Idli Sambar (4 pc)', description: 'Steamed rice cakes with hot sambar and chutney.', pricePaise: 8900, category: 'South Indian', isVeg: true, spiceLevel: 0, prepMinutes: 5, imageUrl: 'https://commons.wikimedia.org/wiki/Special:FilePath/Idli_Sambar-Noida-UP-SP004.jpg?width=1280' },
  { name: 'Paneer Butter Masala', description: 'Cottage cheese simmered in a creamy tomato-butter gravy.', pricePaise: 24900, category: 'Main', isVeg: true, spiceLevel: 1, prepMinutes: 15, imageUrl: 'https://commons.wikimedia.org/wiki/Special:FilePath/Paneer_Butter_Masala_%282026%29.jpg?width=1280' },
  { name: 'Dal Tadka', description: 'Yellow dal finished with ghee, garlic and red chilli tadka.', pricePaise: 17900, category: 'Main', isVeg: true, spiceLevel: 1, prepMinutes: 12, imageUrl: 'https://commons.wikimedia.org/wiki/Special:FilePath/Dal_Tadka-Delhi.jpg?width=1280' },
  { name: 'Butter Naan', description: 'Tandoor-baked leavened bread brushed with butter.', pricePaise: 4900, category: 'Breads', isVeg: true, spiceLevel: 0, prepMinutes: 4, imageUrl: 'https://commons.wikimedia.org/wiki/Special:FilePath/Butter_Naan_2.jpg?width=1280' },
  { name: 'Jeera Rice', description: 'Basmati rice tossed with cumin and ghee.', pricePaise: 14900, category: 'Main', isVeg: true, spiceLevel: 0, prepMinutes: 10, imageUrl: 'https://commons.wikimedia.org/wiki/Special:FilePath/Jeera_rice.jpg?width=1280' },
  { name: 'Veg Biryani', description: 'Layered basmati with vegetables, saffron and whole spices, served with raita.', pricePaise: 19900, category: 'Main', isVeg: true, spiceLevel: 2, prepMinutes: 18, imageUrl: 'https://commons.wikimedia.org/wiki/Special:FilePath/Hyderabadi_Vegetable_Biryani.jpg?width=1280' },
  { name: 'Chicken Biryani', description: 'Dum-cooked basmati layered with spiced chicken, served with raita.', pricePaise: 27900, category: 'Main', isVeg: false, spiceLevel: 2, prepMinutes: 20, imageUrl: 'https://commons.wikimedia.org/wiki/Special:FilePath/ChickenBiryani.jpg?width=1280' },
  { name: 'Chicken Curry', description: 'Home-style chicken curry with onion-tomato gravy.', pricePaise: 26900, category: 'Main', isVeg: false, spiceLevel: 2, prepMinutes: 18, imageUrl: 'https://commons.wikimedia.org/wiki/Special:FilePath/Chicken_curry_Trivandrum.jpg?width=1280' },
  { name: 'Hakka Noodles', description: 'Wok-tossed noodles with crunchy vegetables and schezwan sauce.', pricePaise: 16900, category: 'Chinese', isVeg: true, spiceLevel: 2, prepMinutes: 10, imageUrl: 'https://commons.wikimedia.org/wiki/Special:FilePath/Veg_Hakka_Noodles.jpg?width=1280' },
  { name: 'Cold Coffee', description: 'Blended chilled coffee with vanilla ice cream.', pricePaise: 9900, category: 'Beverages', isVeg: true, spiceLevel: null, prepMinutes: 5, imageUrl: 'https://commons.wikimedia.org/wiki/Special:FilePath/A_cold_coffee_of_Salem.jpg?width=1280' },
  { name: 'Masala Chai', description: 'Strong tea brewed with ginger and spices.', pricePaise: 4000, category: 'Beverages', isVeg: true, spiceLevel: null, prepMinutes: 4, imageUrl: 'https://commons.wikimedia.org/wiki/Special:FilePath/Masala_Chai.JPG?width=1280' },
  { name: 'Sweet Lassi', description: 'Thick Punjabi-style sweet curd drink.', pricePaise: 8900, category: 'Beverages', isVeg: true, spiceLevel: null, prepMinutes: 4, imageUrl: 'https://commons.wikimedia.org/wiki/Special:FilePath/Lassi_%28Sweet%29.JPG?width=1280' },
  { name: 'Gulab Jamun (2 pc)', description: 'Warm milk dumplings in rose-cardamom syrup.', pricePaise: 7900, category: 'Desserts', isVeg: true, spiceLevel: null, prepMinutes: 3, imageUrl: 'https://commons.wikimedia.org/wiki/Special:FilePath/Two_Gulab_Jamun_in_a_plate_01.jpg?width=1280' },
];

export interface SeedResult {
  restaurantId: string;
  tables: Array<{ label: string; qrToken: string }>;
}

/** Idempotent-ish demo seed: skips if the demo admin already exists. */
export async function seedDemo(store: Store): Promise<SeedResult | null> {
  const existing = await store.getStaffByEmail(DEMO_STAFF[0].email);
  if (existing) {
    await backfillDemoMenu(store, existing.restaurantId);
    return null;
  }

  const restaurant = await store.createRestaurant('Demo Restaurant', 500, 'demo');
  const tables = [];
  for (let i = 1; i <= 6; i += 1) {
    const table = await store.createTable(restaurant.id, `T${i}`);
    tables.push({ label: table.label, qrToken: table.qrToken });
  }
  for (const item of DEMO_MENU) {
    await store.createMenuItem(restaurant.id, item);
  }
  for (const staff of DEMO_STAFF) {
    await store.createStaff(
      restaurant.id,
      staff.email,
      await hashPassword(staff.password),
      staff.role,
    );
  }
  return { restaurantId: restaurant.id, tables };
}

/**
 * Existing demo databases were seeded before menu descriptions/badges
 * existed. Fill only the missing fields (never overwrite an admin's price
 * or description edits) and add any new demo items by name. Idempotent;
 * runs on boot so production picks it up on deploy.
 */
async function backfillDemoMenu(store: Store, restaurantId: string): Promise<void> {
  const menu = await store.listMenu(restaurantId);
  const byName = new Map(menu.map((m) => [m.name, m]));
  for (const demo of DEMO_MENU) {
    const item = byName.get(demo.name);
    if (!item) {
      await store.createMenuItem(restaurantId, demo);
      continue;
    }
    const patch: Record<string, unknown> = {};
    if (!item.description) patch.description = demo.description;
    // Demo photos: replace missing or old SVG illustration with the HD photo.
    if (!item.imageUrl || item.imageUrl.endsWith('.svg') || item.imageUrl.startsWith('/img/menu/')) patch.imageUrl = demo.imageUrl;
    if (item.spiceLevel === null && demo.spiceLevel !== null) patch.spiceLevel = demo.spiceLevel;
    if (item.prepMinutes === null && demo.prepMinutes !== null) patch.prepMinutes = demo.prepMinutes;
    // is_veg defaulted to true for old rows; correct the non-veg demo items.
    if (!demo.isVeg && item.isVeg) patch.isVeg = false;
    if (Object.keys(patch).length) await store.updateMenuItem(item.id, patch);
  }
}
