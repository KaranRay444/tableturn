import { hashPassword } from './auth/auth';
import type { StaffRole } from './domain/types';
import type { Store } from './store/store';

export const DEMO_STAFF: Array<{ email: string; password: string; role: StaffRole }> = [
  { email: 'admin@tableturn.demo', password: 'demo1234', role: 'admin' },
  { email: 'waiter@tableturn.demo', password: 'demo1234', role: 'waiter' },
  { email: 'kitchen@tableturn.demo', password: 'demo1234', role: 'kitchen' },
  { email: 'cashier@tableturn.demo', password: 'demo1234', role: 'cashier' },
];

const DEMO_MENU: Array<{ name: string; pricePaise: number; category: string }> = [
  { name: 'Masala Dosa', pricePaise: 12900, category: 'South Indian' },
  { name: 'Idli Sambar (4 pc)', pricePaise: 8900, category: 'South Indian' },
  { name: 'Paneer Butter Masala', pricePaise: 24900, category: 'Main' },
  { name: 'Dal Tadka', pricePaise: 17900, category: 'Main' },
  { name: 'Butter Naan', pricePaise: 4900, category: 'Breads' },
  { name: 'Jeera Rice', pricePaise: 14900, category: 'Main' },
  { name: 'Veg Biryani', pricePaise: 19900, category: 'Main' },
  { name: 'Cold Coffee', pricePaise: 9900, category: 'Beverages' },
  { name: 'Masala Chai', pricePaise: 4000, category: 'Beverages' },
  { name: 'Gulab Jamun (2 pc)', pricePaise: 7900, category: 'Desserts' },
];

export interface SeedResult {
  restaurantId: string;
  tables: Array<{ label: string; qrToken: string }>;
}

/** Idempotent-ish demo seed: skips if the demo admin already exists. */
export async function seedDemo(store: Store): Promise<SeedResult | null> {
  const existing = await store.getStaffByEmail(DEMO_STAFF[0].email);
  if (existing) return null;

  const restaurant = await store.createRestaurant('Demo Restaurant', 500);
  const tables = [];
  for (let i = 1; i <= 6; i += 1) {
    const table = await store.createTable(restaurant.id, `T${i}`);
    tables.push({ label: table.label, qrToken: table.qrToken });
  }
  for (const item of DEMO_MENU) {
    await store.createMenuItem(restaurant.id, { ...item, description: null });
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
