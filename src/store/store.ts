import type {
  Bill,
  DaySummary,
  DiningTable,
  MenuItem,
  Order,
  OrderStatus,
  Restaurant,
  StaffRole,
  StaffUser,
  TableSession,
} from '../domain/types';

export interface MenuItemInput {
  name: string;
  description: string | null;
  pricePaise: number;
  category: string;
  isVeg?: boolean;
  spiceLevel?: number | null;
  prepMinutes?: number | null;
}

export interface NewOrderItem {
  menuItemId: string;
  name: string;
  pricePaise: number;
  quantity: number;
  note: string | null;
}

/**
 * Persistence boundary. Two implementations:
 *  - PgStore (production, Neon/Postgres)
 *  - MemoryStore (demo mode + tests, no database needed)
 *
 * Operations that must be atomic (placing an order into a table session,
 * billing a session, marking a bill paid) are single store methods so each
 * implementation can guard them properly: a transaction with row locks in
 * Postgres, a per-table mutex in memory.
 */
export interface Store {
  init(): Promise<void>;
  close(): Promise<void>;

  createRestaurant(name: string, gstRateBps: number): Promise<Restaurant>;
  getRestaurant(id: string): Promise<Restaurant | null>;

  createTable(restaurantId: string, label: string): Promise<DiningTable>;
  listTables(restaurantId: string): Promise<DiningTable[]>;
  getTableByQrToken(qrToken: string): Promise<DiningTable | null>;
  /**
   * Replace a table's QR token with a fresh unguessable one. The old token
   * stops working immediately — this is how a photographed/shared QR code
   * is revoked. Also called automatically when a bill is paid and the
   * session closes. Null when the table is unknown.
   */
  rotateQrToken(tableId: string): Promise<DiningTable | null>;

  createMenuItem(restaurantId: string, input: MenuItemInput): Promise<MenuItem>;
  /** Patch editable menu fields (price, description, badges…). Null if unknown. */
  updateMenuItem(id: string, patch: Partial<MenuItemInput>): Promise<MenuItem | null>;
  listMenu(restaurantId: string): Promise<MenuItem[]>;
  getMenuItem(id: string): Promise<MenuItem | null>;
  /** Toggle whether guests can order an item. Null when the item is unknown. */
  setMenuItemAvailability(id: string, isAvailable: boolean): Promise<MenuItem | null>;

  createStaff(
    restaurantId: string,
    email: string,
    passwordHash: string,
    role: StaffRole,
  ): Promise<StaffUser>;
  getStaffByEmail(email: string): Promise<StaffUser | null>;

  getOpenSession(tableId: string): Promise<TableSession | null>;
  getSession(id: string): Promise<TableSession | null>;
  /** Every non-closed session in the restaurant (the staff floor view). */
  listOpenSessions(restaurantId: string): Promise<TableSession[]>;
  listOrdersBySession(sessionId: string): Promise<Order[]>;

  /**
   * Atomically reuse the table's open session (or open a new one) and insert
   * the order. Several guests scanning the same QR code land in one session
   * with separate orders, never in duplicate sessions.
   */
  placeGuestOrder(
    table: DiningTable,
    items: NewOrderItem[],
  ): Promise<{ session: TableSession; order: Order }>;

  getOrder(id: string): Promise<Order | null>;
  updateOrderStatus(id: string, status: OrderStatus): Promise<Order>;
  listKitchenQueue(restaurantId: string): Promise<Order[]>;
  listActiveOrders(restaurantId: string): Promise<Order[]>;

  /**
   * Bill a session: totals computed from its non-cancelled orders, served
   * orders move to `billed`, session moves to `billed`. Caller validates
   * that no order is still in flight.
   */
  createBill(session: TableSession, gstRateBps: number): Promise<Bill>;
  getBill(id: string): Promise<Bill | null>;
  getBillBySession(sessionId: string): Promise<Bill | null>;
  attachRazorpayOrder(billId: string, razorpayOrderId: string): Promise<Bill>;
  getBillByRazorpayOrderId(razorpayOrderId: string): Promise<Bill | null>;

  /**
   * Mark a bill paid and close its session. Idempotent: a second call for an
   * already-paid bill returns { alreadyPaid: true } and changes nothing.
   */
  markBillPaid(
    billId: string,
    method: 'online' | 'cash',
    razorpayPaymentId: string | null,
  ): Promise<{ bill: Bill; alreadyPaid: boolean }>;

  /**
   * Record a webhook event id. Returns false when the event was already
   * processed, which is how duplicate deliveries are dropped.
   */
  recordWebhookEvent(eventId: string, eventType: string): Promise<boolean>;

  daySummary(restaurantId: string, date: string): Promise<DaySummary>;
}
