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
  dietType?: 'veg' | 'nonveg' | 'egg';
  variants?: Array<{ id: string; name: string; pricePaise: number }>;
  addons?: Array<{ id: string; name: string; pricePaise: number }>;
  spiceLevel: number | null;
  prepMinutes: number | null;
  imageUrl: string;
}> = [
  { name: 'Masala Dosa', description: 'Crisp dosa, spiced potato filling, sambar and coconut chutney.', pricePaise: 12900, category: 'South Indian', isVeg: true, spiceLevel: 1, prepMinutes: 10, imageUrl: 'https://commons.wikimedia.org/wiki/Special:FilePath/Masala_dosa_01.jpg?width=1280' },
  { name: 'Idli Sambar (4 pc)', description: 'Steamed rice cakes with hot sambar and chutney.', pricePaise: 8900, category: 'South Indian', isVeg: true, spiceLevel: 0, prepMinutes: 5, imageUrl: 'https://commons.wikimedia.org/wiki/Special:FilePath/Idli_Sambar-Noida-UP-SP004.jpg?width=1280' },
  { name: 'Paneer Butter Masala', description: 'Cottage cheese simmered in a creamy tomato-butter gravy.', pricePaise: 24900, variants: [{ id: 'half', name: 'Half', pricePaise: 14900 }, { id: 'full', name: 'Full', pricePaise: 24900 }], addons: [{ id: 'extra-paneer', name: 'Extra paneer', pricePaise: 6000 }, { id: 'extra-butter', name: 'Extra butter', pricePaise: 2000 }], category: 'Main', isVeg: true, spiceLevel: 1, prepMinutes: 15, imageUrl: 'https://commons.wikimedia.org/wiki/Special:FilePath/Paneer_Butter_Masala_%282026%29.jpg?width=1280' },
  { name: 'Dal Tadka', description: 'Yellow dal finished with ghee, garlic and red chilli tadka.', pricePaise: 17900, category: 'Main', isVeg: true, spiceLevel: 1, prepMinutes: 12, imageUrl: 'https://commons.wikimedia.org/wiki/Special:FilePath/Dal_Tadka-Delhi.jpg?width=1280' },
  { name: 'Butter Naan', description: 'Tandoor-baked leavened bread brushed with butter.', pricePaise: 4900, addons: [{ id: 'extra-butter', name: 'Extra butter', pricePaise: 1500 }], category: 'Breads', isVeg: true, spiceLevel: 0, prepMinutes: 4, imageUrl: 'https://commons.wikimedia.org/wiki/Special:FilePath/Butter_Naan_2.jpg?width=1280' },
  { name: 'Jeera Rice', description: 'Basmati rice tossed with cumin and ghee.', pricePaise: 14900, category: 'Main', isVeg: true, spiceLevel: 0, prepMinutes: 10, imageUrl: 'https://commons.wikimedia.org/wiki/Special:FilePath/Jeera_rice.jpg?width=1280' },
  { name: 'Veg Biryani', description: 'Layered basmati with vegetables, saffron and whole spices, served with raita.', pricePaise: 19900, category: 'Main', isVeg: true, spiceLevel: 2, prepMinutes: 18, imageUrl: 'https://commons.wikimedia.org/wiki/Special:FilePath/Hyderabadi_Vegetable_Biryani.jpg?width=1280' },
  { name: 'Chicken Biryani', description: 'Dum-cooked basmati layered with spiced chicken, served with raita.', pricePaise: 27900, category: 'Main', isVeg: false, spiceLevel: 2, prepMinutes: 20, imageUrl: 'https://commons.wikimedia.org/wiki/Special:FilePath/ChickenBiryani.jpg?width=1280' },
  { name: 'Chicken Curry', description: 'Home-style chicken curry with onion-tomato gravy.', pricePaise: 26900, category: 'Main', isVeg: false, spiceLevel: 2, prepMinutes: 18, imageUrl: 'https://commons.wikimedia.org/wiki/Special:FilePath/Chicken_curry_Trivandrum.jpg?width=1280' },
  { name: 'Hakka Noodles', description: 'Wok-tossed noodles with crunchy vegetables and schezwan sauce.', pricePaise: 16900, category: 'Chinese', isVeg: true, spiceLevel: 2, prepMinutes: 10, imageUrl: 'https://commons.wikimedia.org/wiki/Special:FilePath/Veg_Hakka_Noodles.jpg?width=1280' },
  { name: 'Cold Coffee', description: 'Blended chilled coffee with vanilla ice cream.', pricePaise: 9900, category: 'Beverages', isVeg: true, spiceLevel: null, prepMinutes: 5, imageUrl: 'https://commons.wikimedia.org/wiki/Special:FilePath/A_cold_coffee_of_Salem.jpg?width=1280' },
  { name: 'Masala Chai', description: 'Strong tea brewed with ginger and spices.', pricePaise: 4000, category: 'Beverages', isVeg: true, spiceLevel: null, prepMinutes: 4, imageUrl: 'https://commons.wikimedia.org/wiki/Special:FilePath/Masala_Chai.JPG?width=1280' },
  { name: 'Sweet Lassi', description: 'Thick Punjabi-style sweet curd drink.', pricePaise: 8900, category: 'Beverages', isVeg: true, spiceLevel: null, prepMinutes: 4, imageUrl: 'https://commons.wikimedia.org/wiki/Special:FilePath/Lassi_%28Sweet%29.JPG?width=1280' },
  { name: 'Egg Curry', description: 'Home-style egg curry with onion-tomato gravy.', pricePaise: 19900, category: 'Main', isVeg: false, dietType: 'egg', spiceLevel: 2, prepMinutes: 14, imageUrl: 'https://commons.wikimedia.org/wiki/Special:FilePath/Egg_Curry.jpg?width=1280' },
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
    const created = await store.createStaff(
      restaurant.id,
      staff.email,
      await hashPassword(staff.password),
      staff.role,
    );
    // Demo PIN 1234 (sirf demo restaurant) — PIN login/approval try karne ke liye.
    await store.updateStaffPin(created.id, await hashPassword('1234'),
      staff.role === 'admin' ? 'Malik (Demo)' : staff.role);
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
    if (demo.dietType && item.dietType !== demo.dietType) patch.dietType = demo.dietType;
    if (demo.variants?.length && !(item.variants ?? []).length) patch.variants = demo.variants;
    if (demo.addons?.length && !(item.addons ?? []).length) patch.addons = demo.addons;
    if (Object.keys(patch).length) await store.updateMenuItem(item.id, patch);
  }
  for (const member of await store.listStaff(restaurantId)) {
    if (!member.pinHash && DEMO_STAFF.some((d) => d.email === member.email)) {
      await store.updateStaffPin(member.id, await hashPassword('1234'),
        member.displayName ?? (member.role === 'admin' ? 'Malik (Demo)' : member.role));
    }
  }
}

export interface DemoResetResult {
  restaurantId: string;
  cleared: { bills: number; orders: number; sessions: number; smsEvidence: number };
  menuItems: number;
  tables: number;
  staff: number;
}

/**
 * Demo data reset (owner-only route calls this). ONLY the demo restaurant
 * (identified by the demo admin login, never by a client-supplied id) is
 * touched: orders/bills/claims/sessions/SMS evidence clear, menu/tables/
 * staff wapas seed state me. Real restaurants bilkul untouched.
 * Returns null when no demo restaurant exists.
 */
export async function resetDemoData(store: Store): Promise<DemoResetResult | null> {
  const demoAdmin = await store.getStaffByEmail(DEMO_STAFF[0].email);
  if (!demoAdmin) return null;
  const restaurantId = demoAdmin.restaurantId;
  const restaurant = await store.getRestaurant(restaurantId);
  if (!restaurant) return null;

  const cleared = await store.resetRestaurantData(restaurantId);

  // Menu: seed items wapas (price/description bhi seed wale), extra items hatao.
  const menu = await store.listMenu(restaurantId);
  const seedNames = new Set(DEMO_MENU.map((m) => m.name));
  for (const item of menu) {
    if (!seedNames.has(item.name)) await store.deleteMenuItem(item.id);
  }
  for (const demo of DEMO_MENU) {
    const item = menu.find((m) => m.name === demo.name);
    if (!item) await store.createMenuItem(restaurantId, demo);
    else await store.updateMenuItem(item.id, { ...demo });
  }
  // Availability wapas on (updateMenuItem availability nahi badalta).
  for (const item of await store.listMenu(restaurantId)) {
    if (!item.isAvailable) await store.setMenuItemAvailability(item.id, true);
  }

  // Tables: sirf T1..T6. Extra tables hatao, missing banao.
  const tables = await store.listTables(restaurantId);
  const seedLabels = new Set(['T1', 'T2', 'T3', 'T4', 'T5', 'T6']);
  for (const table of tables) {
    if (!seedLabels.has(table.label)) await store.deleteTable(table.id);
  }
  const keptLabels = new Set(
    (await store.listTables(restaurantId)).map((t) => t.label),
  );
  for (const label of seedLabels) {
    if (!keptLabels.has(label)) await store.createTable(restaurantId, label);
  }

  // Staff: sirf 4 demo login, password wapas demo wala.
  const staff = await store.listStaff(restaurantId);
  const seedEmails = new Set(DEMO_STAFF.map((s) => s.email));
  for (const member of staff) {
    if (!seedEmails.has(member.email)) await store.deleteStaff(member.id);
  }
  for (const demo of DEMO_STAFF) {
    const member = staff.find((s) => s.email === demo.email);
    if (!member) {
      await store.createStaff(
        restaurantId, demo.email, await hashPassword(demo.password), demo.role,
      );
    } else {
      await store.updateStaffPassword(member.id, await hashPassword(demo.password));
      await store.updateStaffPin(member.id, await hashPassword('1234'),
        demo.role === 'admin' ? 'Malik (Demo)' : demo.role);
    }
  }

  // Restaurant profile wapas seed defaults (UPI/branding/SMS token saaf —
  // demo par kisi ka asli UPI nahi rehna chahiye).
  await store.updateRestaurant(restaurantId, {
    name: 'Demo Restaurant',
    gstRateBps: 500,
    isActive: true,
    isOpen: true,
    openingHoursNote: null,
    planStatus: 'demo',
    upiId: null,
    acceptUpi: false,
    acceptCash: true,
    acceptCard: true,
    logoUrl: null,
    receiptFooter: null,
    gstin: null,
    smsWebhookToken: null,
    lastSmsAt: null,
    lastSmsStatus: null,
    subscriptionAmountPaise: null,
    subscriptionStatus: 'trial',
    subscriptionStartDate: null,
    subscriptionRenewalDate: null,
    subscriptionLastPaidDate: null,
    subscriptionLastPaidMethod: null,
    fssai: null,
    packagingChargePaise: 0,
    roundOffEnabled: false,
    discountStaffLimitPercent: 10,
    serviceChargeEnabled: false,
  });
  await store.setPinModeEnabled(restaurantId, false);

  return {
    restaurantId,
    cleared,
    menuItems: (await store.listMenu(restaurantId)).length,
    tables: (await store.listTables(restaurantId)).length,
    staff: (await store.listStaff(restaurantId)).length,
  };
}
