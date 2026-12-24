import { randomBytes } from 'crypto';
import { readFileSync } from 'fs';
import { join } from 'path';
import { Pool, type PoolClient } from 'pg';
import { computeBill } from '../domain/billing';
import { computeDaySummary, istDayRange } from '../domain/daySummary';
import { KITCHEN_QUEUE_STATUSES } from '../domain/orderState';
import type {
  Bill,
  DaySummary,
  DiningTable,
  MenuItem,
  Order,
  OrderItem,
  OrderStatus,
  Restaurant,
  StaffRole,
  StaffUser,
  TableSession,
} from '../domain/types';
import type { MenuItemInput, NewOrderItem, Store } from './store';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Row = Record<string, any>;

const toRestaurant = (r: Row): Restaurant => ({
  id: r.id,
  name: r.name,
  gstRateBps: r.gst_rate_bps,
  createdAt: new Date(r.created_at),
});

const toTable = (r: Row): DiningTable => ({
  id: r.id,
  restaurantId: r.restaurant_id,
  label: r.label,
  qrToken: r.qr_token,
  createdAt: new Date(r.created_at),
});

const toMenuItem = (r: Row): MenuItem => ({
  id: r.id,
  restaurantId: r.restaurant_id,
  name: r.name,
  description: r.description,
  pricePaise: r.price_paise,
  category: r.category,
  isAvailable: r.is_available,
  isVeg: r.is_veg ?? true,
  spiceLevel: r.spice_level ?? null,
  prepMinutes: r.prep_minutes ?? null,
  createdAt: new Date(r.created_at),
});

const toStaff = (r: Row): StaffUser => ({
  id: r.id,
  restaurantId: r.restaurant_id,
  email: r.email,
  passwordHash: r.password_hash,
  role: r.role,
  createdAt: new Date(r.created_at),
});

const toSession = (r: Row): TableSession => ({
  id: r.id,
  restaurantId: r.restaurant_id,
  tableId: r.table_id,
  status: r.status,
  openedAt: new Date(r.opened_at),
  closedAt: r.closed_at ? new Date(r.closed_at) : null,
});

const toBill = (r: Row): Bill => ({
  id: r.id,
  restaurantId: r.restaurant_id,
  sessionId: r.session_id,
  subtotalPaise: r.subtotal_paise,
  cgstPaise: r.cgst_paise,
  sgstPaise: r.sgst_paise,
  totalPaise: r.total_paise,
  status: r.status,
  razorpayOrderId: r.razorpay_order_id,
  razorpayPaymentId: r.razorpay_payment_id,
  paymentMethod: r.payment_method,
  createdAt: new Date(r.created_at),
  paidAt: r.paid_at ? new Date(r.paid_at) : null,
});

export class PgStore implements Store {
  private pool: Pool;

  constructor(databaseUrl: string) {
    this.pool = new Pool({
      connectionString: databaseUrl,
      ssl: databaseUrl.includes('localhost') ? undefined : { rejectUnauthorized: false },
    });
  }

  async init(): Promise<void> {
    const schema = readFileSync(join(__dirname, 'schema.sql'), 'utf8');
    await this.pool.query(schema);
  }

  async close(): Promise<void> {
    await this.pool.end();
  }

  private async one<T>(sql: string, params: unknown[], map: (r: Row) => T): Promise<T | null> {
    const { rows } = await this.pool.query(sql, params as any[]);
    return rows.length ? map(rows[0]) : null;
  }

  private async many<T>(sql: string, params: unknown[], map: (r: Row) => T): Promise<T[]> {
    const { rows } = await this.pool.query(sql, params as any[]);
    return rows.map(map);
  }

  async createRestaurant(name: string, gstRateBps: number): Promise<Restaurant> {
    const row = await this.one(
      'INSERT INTO restaurants (name, gst_rate_bps) VALUES ($1, $2) RETURNING *',
      [name, gstRateBps],
      toRestaurant,
    );
    return row!;
  }

  async getRestaurant(id: string): Promise<Restaurant | null> {
    return this.one('SELECT * FROM restaurants WHERE id = $1', [id], toRestaurant);
  }

  async createTable(restaurantId: string, label: string): Promise<DiningTable> {
    const row = await this.one(
      'INSERT INTO dining_tables (restaurant_id, label, qr_token) VALUES ($1, $2, $3) RETURNING *',
      [restaurantId, label, randomBytes(16).toString('hex')],
      toTable,
    );
    return row!;
  }

  async listTables(restaurantId: string): Promise<DiningTable[]> {
    return this.many(
      'SELECT * FROM dining_tables WHERE restaurant_id = $1 ORDER BY label',
      [restaurantId],
      toTable,
    );
  }

  async getTableByQrToken(qrToken: string): Promise<DiningTable | null> {
    return this.one('SELECT * FROM dining_tables WHERE qr_token = $1', [qrToken], toTable);
  }

  async rotateQrToken(tableId: string): Promise<DiningTable | null> {
    return this.one(
      'UPDATE dining_tables SET qr_token = $2 WHERE id = $1 RETURNING *',
      [tableId, randomBytes(16).toString('hex')],
      toTable,
    );
  }

  async createMenuItem(restaurantId: string, input: MenuItemInput): Promise<MenuItem> {
    const row = await this.one(
      `INSERT INTO menu_items
         (restaurant_id, name, description, price_paise, category, is_veg, spice_level, prep_minutes)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
      [
        restaurantId,
        input.name,
        input.description,
        input.pricePaise,
        input.category,
        input.isVeg ?? true,
        input.spiceLevel ?? null,
        input.prepMinutes ?? null,
      ],
      toMenuItem,
    );
    return row!;
  }

  async updateMenuItem(id: string, patch: Partial<MenuItemInput>): Promise<MenuItem | null> {
    const columns: Record<string, string> = {
      name: 'name',
      description: 'description',
      pricePaise: 'price_paise',
      category: 'category',
      isVeg: 'is_veg',
      spiceLevel: 'spice_level',
      prepMinutes: 'prep_minutes',
    };
    const sets: string[] = [];
    const values: unknown[] = [id];
    for (const [field, column] of Object.entries(columns)) {
      if (field in patch) {
        values.push((patch as Record<string, unknown>)[field]);
        sets.push(`${column} = $${values.length}`);
      }
    }
    if (!sets.length) return this.getMenuItem(id);
    return this.one(
      `UPDATE menu_items SET ${sets.join(', ')} WHERE id = $1 RETURNING *`,
      values,
      toMenuItem,
    );
  }

  async listMenu(restaurantId: string): Promise<MenuItem[]> {
    return this.many(
      'SELECT * FROM menu_items WHERE restaurant_id = $1 ORDER BY category, name',
      [restaurantId],
      toMenuItem,
    );
  }

  async getMenuItem(id: string): Promise<MenuItem | null> {
    return this.one('SELECT * FROM menu_items WHERE id = $1', [id], toMenuItem);
  }

  async setMenuItemAvailability(id: string, isAvailable: boolean): Promise<MenuItem | null> {
    return this.one(
      'UPDATE menu_items SET is_available = $2 WHERE id = $1 RETURNING *',
      [id, isAvailable],
      toMenuItem,
    );
  }

  async createStaff(
    restaurantId: string,
    email: string,
    passwordHash: string,
    role: StaffRole,
  ): Promise<StaffUser> {
    const row = await this.one(
      `INSERT INTO staff_users (restaurant_id, email, password_hash, role)
       VALUES ($1, $2, $3, $4) RETURNING *`,
      [restaurantId, email.toLowerCase(), passwordHash, role],
      toStaff,
    );
    return row!;
  }

  async getStaffByEmail(email: string): Promise<StaffUser | null> {
    return this.one('SELECT * FROM staff_users WHERE email = $1', [email.toLowerCase()], toStaff);
  }

  async getOpenSession(tableId: string): Promise<TableSession | null> {
    return this.one(
      "SELECT * FROM table_sessions WHERE table_id = $1 AND status <> 'closed'",
      [tableId],
      toSession,
    );
  }

  async getSession(id: string): Promise<TableSession | null> {
    return this.one('SELECT * FROM table_sessions WHERE id = $1', [id], toSession);
  }

  async listOpenSessions(restaurantId: string): Promise<TableSession[]> {
    return this.many(
      "SELECT * FROM table_sessions WHERE restaurant_id = $1 AND status <> 'closed'",
      [restaurantId],
      toSession,
    );
  }

  private async hydrateOrders(rows: Row[]): Promise<Order[]> {
    if (!rows.length) return [];
    const ids = rows.map((r) => r.id);
    const { rows: itemRows } = await this.pool.query(
      'SELECT * FROM order_items WHERE order_id = ANY($1::uuid[])',
      [ids],
    );
    const itemsByOrder = new Map<string, OrderItem[]>();
    for (const r of itemRows) {
      const item: OrderItem = {
        id: r.id,
        orderId: r.order_id,
        menuItemId: r.menu_item_id,
        name: r.name,
        pricePaise: r.price_paise,
        quantity: r.quantity,
        note: r.note,
      };
      const list = itemsByOrder.get(r.order_id) ?? [];
      list.push(item);
      itemsByOrder.set(r.order_id, list);
    }
    return rows.map((r) => ({
      id: r.id,
      restaurantId: r.restaurant_id,
      sessionId: r.session_id,
      tableId: r.table_id,
      status: r.status,
      items: itemsByOrder.get(r.id) ?? [],
      createdAt: new Date(r.created_at),
      updatedAt: new Date(r.updated_at),
    }));
  }

  async listOrdersBySession(sessionId: string): Promise<Order[]> {
    const { rows } = await this.pool.query(
      'SELECT * FROM orders WHERE session_id = $1 ORDER BY created_at',
      [sessionId],
    );
    return this.hydrateOrders(rows);
  }

  async placeGuestOrder(
    table: DiningTable,
    items: NewOrderItem[],
  ): Promise<{ session: TableSession; order: Order }> {
    const client: PoolClient = await this.pool.connect();
    try {
      await client.query('BEGIN');
      // Lock the table row so concurrent guests serialise on session reuse.
      await client.query('SELECT id FROM dining_tables WHERE id = $1 FOR UPDATE', [table.id]);
      const existing = await client.query(
        "SELECT * FROM table_sessions WHERE table_id = $1 AND status = 'open'",
        [table.id],
      );
      let session: TableSession;
      if (existing.rows.length) {
        session = toSession(existing.rows[0]);
      } else {
        // A billed-but-unpaid session still occupies the table; guests who
        // scan again start ordering only after it closes, so fail loudly
        // instead of silently merging into a billed session.
        const billed = await client.query(
          "SELECT id FROM table_sessions WHERE table_id = $1 AND status = 'billed'",
          [table.id],
        );
        if (billed.rows.length) {
          throw Object.assign(new Error('Table bill is pending payment'), {
            code: 'SESSION_BILLED',
          });
        }
        const inserted = await client.query(
          'INSERT INTO table_sessions (restaurant_id, table_id) VALUES ($1, $2) RETURNING *',
          [table.restaurantId, table.id],
        );
        session = toSession(inserted.rows[0]);
      }
      const orderRow = await client.query(
        `INSERT INTO orders (restaurant_id, session_id, table_id)
         VALUES ($1, $2, $3) RETURNING *`,
        [table.restaurantId, session.id, table.id],
      );
      const orderId = orderRow.rows[0].id;
      for (const item of items) {
        await client.query(
          `INSERT INTO order_items (order_id, menu_item_id, name, price_paise, quantity, note)
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [orderId, item.menuItemId, item.name, item.pricePaise, item.quantity, item.note],
        );
      }
      await client.query('COMMIT');
      const order = await this.getOrder(orderId);
      return { session, order: order! };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async getOrder(id: string): Promise<Order | null> {
    const { rows } = await this.pool.query('SELECT * FROM orders WHERE id = $1', [id]);
    const orders = await this.hydrateOrders(rows);
    return orders[0] ?? null;
  }

  async updateOrderStatus(id: string, status: OrderStatus): Promise<Order> {
    await this.pool.query('UPDATE orders SET status = $2, updated_at = now() WHERE id = $1', [
      id,
      status,
    ]);
    const order = await this.getOrder(id);
    if (!order) throw new Error(`Order ${id} not found`);
    return order;
  }

  async listKitchenQueue(restaurantId: string): Promise<Order[]> {
    const { rows } = await this.pool.query(
      `SELECT * FROM orders
       WHERE restaurant_id = $1 AND status = ANY($2::text[])
       ORDER BY created_at`,
      [restaurantId, KITCHEN_QUEUE_STATUSES],
    );
    return this.hydrateOrders(rows);
  }

  async listActiveOrders(restaurantId: string): Promise<Order[]> {
    const { rows } = await this.pool.query(
      `SELECT * FROM orders
       WHERE restaurant_id = $1 AND status NOT IN ('paid', 'cancelled')
       ORDER BY created_at`,
      [restaurantId],
    );
    return this.hydrateOrders(rows);
  }

  async createBill(session: TableSession, gstRateBps: number): Promise<Bill> {
    const orders = await this.listOrdersBySession(session.id);
    const lines = orders
      .filter((o) => o.status !== 'cancelled')
      .flatMap((o) => o.items.map((i) => ({ pricePaise: i.pricePaise, quantity: i.quantity })));
    const totals = computeBill(lines, gstRateBps);

    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const { rows } = await client.query(
        `INSERT INTO bills (restaurant_id, session_id, subtotal_paise, cgst_paise, sgst_paise, total_paise)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
        [
          session.restaurantId,
          session.id,
          totals.subtotalPaise,
          totals.cgstPaise,
          totals.sgstPaise,
          totals.totalPaise,
        ],
      );
      await client.query(
        "UPDATE orders SET status = 'billed', updated_at = now() WHERE session_id = $1 AND status = 'served'",
        [session.id],
      );
      await client.query("UPDATE table_sessions SET status = 'billed' WHERE id = $1", [
        session.id,
      ]);
      await client.query('COMMIT');
      return toBill(rows[0]);
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async getBill(id: string): Promise<Bill | null> {
    return this.one('SELECT * FROM bills WHERE id = $1', [id], toBill);
  }

  async getBillBySession(sessionId: string): Promise<Bill | null> {
    return this.one('SELECT * FROM bills WHERE session_id = $1', [sessionId], toBill);
  }

  async attachRazorpayOrder(billId: string, razorpayOrderId: string): Promise<Bill> {
    const row = await this.one(
      'UPDATE bills SET razorpay_order_id = $2 WHERE id = $1 RETURNING *',
      [billId, razorpayOrderId],
      toBill,
    );
    if (!row) throw new Error(`Bill ${billId} not found`);
    return row;
  }

  async getBillByRazorpayOrderId(razorpayOrderId: string): Promise<Bill | null> {
    return this.one(
      'SELECT * FROM bills WHERE razorpay_order_id = $1',
      [razorpayOrderId],
      toBill,
    );
  }

  async markBillPaid(
    billId: string,
    method: 'online' | 'cash',
    razorpayPaymentId: string | null,
  ): Promise<{ bill: Bill; alreadyPaid: boolean }> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const { rows } = await client.query('SELECT * FROM bills WHERE id = $1 FOR UPDATE', [
        billId,
      ]);
      if (!rows.length) throw new Error(`Bill ${billId} not found`);
      const bill = toBill(rows[0]);
      if (bill.status === 'paid') {
        await client.query('COMMIT');
        return { bill, alreadyPaid: true };
      }
      const updated = await client.query(
        `UPDATE bills
         SET status = 'paid', payment_method = $2, razorpay_payment_id = $3, paid_at = now()
         WHERE id = $1 RETURNING *`,
        [billId, method, razorpayPaymentId],
      );
      await client.query(
        "UPDATE orders SET status = 'paid', updated_at = now() WHERE session_id = $1 AND status = 'billed'",
        [bill.sessionId],
      );
      const closed = await client.query(
        "UPDATE table_sessions SET status = 'closed', closed_at = now() WHERE id = $1 RETURNING table_id",
        [bill.sessionId],
      );
      // Session over: revoke the QR token the guests used so a photo of it
      // cannot order on this table later. Staff print/show the fresh code.
      if (closed.rows.length) {
        await client.query('UPDATE dining_tables SET qr_token = $2 WHERE id = $1', [
          closed.rows[0].table_id,
          randomBytes(16).toString('hex'),
        ]);
      }
      await client.query('COMMIT');
      return { bill: toBill(updated.rows[0]), alreadyPaid: false };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async recordWebhookEvent(eventId: string, eventType: string): Promise<boolean> {
    const { rowCount } = await this.pool.query(
      'INSERT INTO webhook_events (event_id, event_type) VALUES ($1, $2) ON CONFLICT DO NOTHING',
      [eventId, eventType],
    );
    return rowCount === 1;
  }

  async daySummary(restaurantId: string, date: string): Promise<DaySummary> {
    // IST business day as a UTC range; computeDaySummary does the math so
    // Postgres and memory stores can never disagree.
    const { start, end } = istDayRange(date);
    const { rows: orderRows } = await this.pool.query(
      `SELECT * FROM orders
       WHERE restaurant_id = $1 AND created_at >= $2 AND created_at < $3
       ORDER BY created_at`,
      [restaurantId, start.toISOString(), end.toISOString()],
    );
    const orders = await this.hydrateOrders(orderRows);
    const bills = await this.many(
      `SELECT * FROM bills
       WHERE restaurant_id = $1 AND status = 'paid' AND paid_at >= $2 AND paid_at < $3`,
      [restaurantId, start.toISOString(), end.toISOString()],
      toBill,
    );
    return computeDaySummary(date, orders, bills);
  }
}
