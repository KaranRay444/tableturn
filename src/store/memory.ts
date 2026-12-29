import { randomBytes, randomUUID } from 'crypto';
import { computeBill } from '../domain/billing';
import { computeDaySummary } from '../domain/daySummary';
import { KITCHEN_QUEUE_STATUSES } from '../domain/orderState';
import { decideGuestAccess, generatePin, hashDeviceToken } from '../domain/sessionAccess';
import type {
  Bill,
  DaySummary,
  DiningTable,
  MenuItem,
  Order,
  OrderStatus,
  PaymentMethod,
  Restaurant,
  StaffRole,
  StaffUser,
  TableSession,
} from '../domain/types';
import type { GuestOrderContext, MenuItemInput, NewOrderItem, RestaurantPatch, Store } from './store';

function codedError(code: string, message: string): Error {
  return Object.assign(new Error(message), { code });
}

/**
 * In-memory store for demo mode and tests. Data resets on restart; the
 * Postgres store is the real persistence layer. A per-table promise chain
 * serialises order placement so concurrent guests on one QR code cannot
 * open duplicate sessions.
 */
export class MemoryStore implements Store {
  private restaurants = new Map<string, Restaurant>();
  private tables = new Map<string, DiningTable>();
  private menuItems = new Map<string, MenuItem>();
  private staff = new Map<string, StaffUser>();
  private sessions = new Map<string, TableSession>();
  private orders = new Map<string, Order>();
  private bills = new Map<string, Bill>();
  private webhookEvents = new Set<string>();
  private tableLocks = new Map<string, Promise<unknown>>();

  async init(): Promise<void> {}
  async close(): Promise<void> {}

  private withTableLock<T>(tableId: string, fn: () => Promise<T>): Promise<T> {
    const previous = this.tableLocks.get(tableId) ?? Promise.resolve();
    const run = previous.then(fn, fn);
    this.tableLocks.set(
      tableId,
      run.catch(() => undefined),
    );
    return run;
  }

  async createRestaurant(name: string, gstRateBps: number, planStatus = 'trial'): Promise<Restaurant> {
    const restaurant: Restaurant = {
      id: randomUUID(),
      name,
      gstRateBps,
      pinModeEnabled: false,
      isActive: true,
      planStatus,
      upiId: null,
      acceptUpi: false,
      acceptCash: true,
      acceptCard: true,
      subscriptionAmountPaise: null,
      subscriptionStatus: 'trial',
      subscriptionStartDate: null,
      subscriptionRenewalDate: null,
      subscriptionLastPaidDate: null,
      subscriptionLastPaidMethod: null,
      createdAt: new Date(),
    };
    this.restaurants.set(restaurant.id, restaurant);
    return restaurant;
  }

  async getRestaurant(id: string): Promise<Restaurant | null> {
    return this.restaurants.get(id) ?? null;
  }

  async listRestaurants(): Promise<Restaurant[]> {
    return [...this.restaurants.values()].sort(
      (a, b) => a.createdAt.getTime() - b.createdAt.getTime(),
    );
  }

  async updateRestaurant(id: string, patch: RestaurantPatch): Promise<Restaurant | null> {
    const restaurant = this.restaurants.get(id);
    if (!restaurant) return null;
    Object.assign(restaurant, patch);
    return restaurant;
  }

  async setPinModeEnabled(restaurantId: string, enabled: boolean): Promise<Restaurant | null> {
    const restaurant = this.restaurants.get(restaurantId);
    if (!restaurant) return null;
    restaurant.pinModeEnabled = enabled;
    return restaurant;
  }

  async createTable(restaurantId: string, label: string): Promise<DiningTable> {
    const table: DiningTable = {
      id: randomUUID(),
      restaurantId,
      label,
      qrToken: randomBytes(16).toString('hex'),
      createdAt: new Date(),
    };
    this.tables.set(table.id, table);
    return table;
  }

  async listTables(restaurantId: string): Promise<DiningTable[]> {
    return [...this.tables.values()].filter((t) => t.restaurantId === restaurantId);
  }

  async getTableByQrToken(qrToken: string): Promise<DiningTable | null> {
    return [...this.tables.values()].find((t) => t.qrToken === qrToken) ?? null;
  }

  async rotateQrToken(tableId: string): Promise<DiningTable | null> {
    const table = this.tables.get(tableId);
    if (!table) return null;
    table.qrToken = randomBytes(16).toString('hex');
    return table;
  }

  async createMenuItem(restaurantId: string, input: MenuItemInput): Promise<MenuItem> {
    const item: MenuItem = {
      id: randomUUID(),
      restaurantId,
      name: input.name,
      description: input.description,
      pricePaise: input.pricePaise,
      category: input.category,
      isVeg: input.isVeg ?? true,
      spiceLevel: input.spiceLevel ?? null,
      prepMinutes: input.prepMinutes ?? null,
      imageUrl: input.imageUrl ?? null,
      isAvailable: true,
      createdAt: new Date(),
    };
    this.menuItems.set(item.id, item);
    return item;
  }

  async listMenu(restaurantId: string): Promise<MenuItem[]> {
    return [...this.menuItems.values()].filter((m) => m.restaurantId === restaurantId);
  }

  async getMenuItem(id: string): Promise<MenuItem | null> {
    return this.menuItems.get(id) ?? null;
  }

  async updateMenuItem(id: string, patch: Partial<MenuItemInput>): Promise<MenuItem | null> {
    const item = this.menuItems.get(id);
    if (!item) return null;
    Object.assign(item, patch);
    return item;
  }

  async setMenuItemAvailability(id: string, isAvailable: boolean): Promise<MenuItem | null> {
    const item = this.menuItems.get(id);
    if (!item) return null;
    item.isAvailable = isAvailable;
    return item;
  }

  async createStaff(
    restaurantId: string,
    email: string,
    passwordHash: string,
    role: StaffRole,
  ): Promise<StaffUser> {
    const user: StaffUser = {
      id: randomUUID(),
      restaurantId,
      email: email.toLowerCase(),
      passwordHash,
      role,
      createdAt: new Date(),
    };
    this.staff.set(user.id, user);
    return user;
  }

  async getStaffByEmail(email: string): Promise<StaffUser | null> {
    const normalized = email.toLowerCase();
    return [...this.staff.values()].find((s) => s.email === normalized) ?? null;
  }

  async listStaff(restaurantId: string): Promise<StaffUser[]> {
    return [...this.staff.values()].filter((s) => s.restaurantId === restaurantId);
  }

  async updateStaffPassword(id: string, passwordHash: string): Promise<StaffUser | null> {
    const user = this.staff.get(id);
    if (!user) return null;
    user.passwordHash = passwordHash;
    return user;
  }

  async getOpenSession(tableId: string): Promise<TableSession | null> {
    return (
      [...this.sessions.values()].find((s) => s.tableId === tableId && s.status !== 'closed') ??
      null
    );
  }

  async getSession(id: string): Promise<TableSession | null> {
    return this.sessions.get(id) ?? null;
  }

  async listOpenSessions(restaurantId: string): Promise<TableSession[]> {
    return [...this.sessions.values()].filter(
      (s) => s.restaurantId === restaurantId && s.status !== 'closed',
    );
  }

  async listOrdersBySession(sessionId: string): Promise<Order[]> {
    return [...this.orders.values()]
      .filter((o) => o.sessionId === sessionId)
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  }

  private newSession(table: DiningTable): TableSession {
    const session: TableSession = {
      id: randomUUID(),
      restaurantId: table.restaurantId,
      tableId: table.id,
      status: 'open',
      openedAt: new Date(),
      closedAt: null,
      deviceTokenHashes: [],
      pendingDeviceTokenHashes: [],
      joinWindowUntil: null,
      pin: generatePin(),
    };
    this.sessions.set(session.id, session);
    return session;
  }

  async openTableSession(
    table: DiningTable,
  ): Promise<{ session: TableSession; created: boolean }> {
    return this.withTableLock(table.id, async () => {
      const existing = await this.getOpenSession(table.id);
      if (existing) {
        if (!existing.pin) existing.pin = generatePin();
        return { session: existing, created: false };
      }
      return { session: this.newSession(table), created: true };
    });
  }

  async approveDeviceJoin(sessionId: string): Promise<TableSession | null> {
    const session = this.sessions.get(sessionId);
    if (!session || session.status === 'closed') return null;
    if (session.pendingDeviceTokenHashes.length) {
      for (const hash of session.pendingDeviceTokenHashes) {
        if (!session.deviceTokenHashes.includes(hash)) session.deviceTokenHashes.push(hash);
      }
      session.pendingDeviceTokenHashes = [];
    } else {
      // Nobody waiting yet — open a short window for the next phone.
      session.joinWindowUntil = new Date(Date.now() + 5 * 60_000);
    }
    return session;
  }

  async regenerateSessionPin(sessionId: string): Promise<TableSession | null> {
    const session = this.sessions.get(sessionId);
    if (!session || session.status === 'closed') return null;
    session.pin = generatePin();
    return session;
  }

  async closeSession(
    sessionId: string,
  ): Promise<{ session: TableSession; cancelledOrderIds: string[] } | null> {
    const session = this.sessions.get(sessionId);
    if (!session || session.status === 'closed') return null;
    const cancelledOrderIds: string[] = [];
    for (const order of await this.listOrdersBySession(sessionId)) {
      if (order.status !== 'paid' && order.status !== 'cancelled') {
        await this.updateOrderStatus(order.id, 'cancelled');
        cancelledOrderIds.push(order.id);
      }
    }
    // Drop an unpaid bill so a kicked fake session never hits revenue.
    const bill = await this.getBillBySession(sessionId);
    if (bill && bill.status === 'unpaid') this.bills.delete(bill.id);
    session.status = 'closed';
    session.closedAt = new Date();
    session.pendingDeviceTokenHashes = [];
    session.joinWindowUntil = null;
    return { session, cancelledOrderIds };
  }

  async placeGuestOrder(
    table: DiningTable,
    items: NewOrderItem[],
    context: GuestOrderContext = {},
  ): Promise<{ session: TableSession; order: Order; duplicate: boolean }> {
    return this.withTableLock(table.id, async () => {
      const restaurant = await this.getRestaurant(table.restaurantId);
      const deviceTokenHash = context.deviceToken ? hashDeviceToken(context.deviceToken) : null;
      let session = await this.getOpenSession(table.id);
      const decision = decideGuestAccess({
        session,
        pinModeEnabled: restaurant?.pinModeEnabled ?? false,
        deviceTokenHash,
        pin: context.pin,
      });

      switch (decision) {
        case 'billed':
          throw codedError('SESSION_BILLED', 'Table bill is pending payment');
        case 'not-open':
          throw codedError('TABLE_NOT_OPEN', 'Staff have not opened this table yet');
        case 'pin-required':
          throw codedError('PIN_REQUIRED', 'Table PIN required');
        case 'pin-invalid':
          throw codedError('PIN_INVALID', 'Wrong table PIN');
        case 'occupied':
          // Record the join request so staff see "Allow new device".
          if (
            deviceTokenHash &&
            session &&
            !session.pendingDeviceTokenHashes.includes(deviceTokenHash)
          ) {
            session.pendingDeviceTokenHashes.push(deviceTokenHash);
          }
          throw codedError('TABLE_OCCUPIED', 'Table is occupied by another device');
        case 'create':
          session = this.newSession(table);
          break;
        default:
          break;
      }
      if (!session) throw codedError('TABLE_NOT_OPEN', 'No open session');

      // Idempotent retry / double-tap: same clientOrderId, same order.
      if (context.clientOrderId) {
        const existing = [...this.orders.values()].find(
          (o) => o.sessionId === session!.id && o.clientOrderId === context.clientOrderId,
        );
        if (existing) return { session, order: existing, duplicate: true };
      }

      // Bind this device to the session (first device / PIN join / window).
      if (deviceTokenHash && !session.deviceTokenHashes.includes(deviceTokenHash)) {
        session.deviceTokenHashes.push(deviceTokenHash);
      }
      if (deviceTokenHash) {
        session.pendingDeviceTokenHashes = session.pendingDeviceTokenHashes.filter(
          (h) => h !== deviceTokenHash,
        );
      }

      const priorOrders = await this.listOrdersBySession(session.id);
      const orderId = randomUUID();
      const now = new Date();
      const order: Order = {
        id: orderId,
        restaurantId: table.restaurantId,
        sessionId: session.id,
        tableId: table.id,
        status: 'placed',
        items: items.map((i) => ({ id: randomUUID(), orderId, ...i })),
        isFirstInSession: priorOrders.length === 0,
        clientOrderId: context.clientOrderId ?? null,
        deviceTokenHash,
        createdAt: now,
        updatedAt: now,
      };
      this.orders.set(order.id, order);
      return { session, order, duplicate: false };
    });
  }

  async getOrder(id: string): Promise<Order | null> {
    return this.orders.get(id) ?? null;
  }

  async updateOrderStatus(id: string, status: OrderStatus): Promise<Order> {
    const order = this.orders.get(id);
    if (!order) throw new Error(`Order ${id} not found`);
    order.status = status;
    order.updatedAt = new Date();
    return order;
  }

  async listKitchenQueue(restaurantId: string): Promise<Order[]> {
    return [...this.orders.values()]
      .filter(
        (o) => o.restaurantId === restaurantId && KITCHEN_QUEUE_STATUSES.includes(o.status),
      )
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  }

  async listActiveOrders(restaurantId: string): Promise<Order[]> {
    return [...this.orders.values()]
      .filter(
        (o) =>
          o.restaurantId === restaurantId && o.status !== 'paid' && o.status !== 'cancelled',
      )
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  }

  async createBill(session: TableSession, gstRateBps: number): Promise<Bill> {
    const orders = await this.listOrdersBySession(session.id);
    const lines = orders
      .filter((o) => o.status !== 'cancelled')
      .flatMap((o) => o.items.map((i) => ({ pricePaise: i.pricePaise, quantity: i.quantity })));
    const totals = computeBill(lines, gstRateBps);
    const bill: Bill = {
      id: randomUUID(),
      restaurantId: session.restaurantId,
      sessionId: session.id,
      ...totals,
      status: 'unpaid',
      razorpayOrderId: null,
      razorpayPaymentId: null,
      paymentMethod: null,
      createdAt: new Date(),
      paidAt: null,
    };
    this.bills.set(bill.id, bill);
    for (const order of orders) {
      if (order.status === 'served') await this.updateOrderStatus(order.id, 'billed');
    }
    session.status = 'billed';
    return bill;
  }

  async getBill(id: string): Promise<Bill | null> {
    return this.bills.get(id) ?? null;
  }

  async getBillBySession(sessionId: string): Promise<Bill | null> {
    return [...this.bills.values()].find((b) => b.sessionId === sessionId) ?? null;
  }

  async attachRazorpayOrder(billId: string, razorpayOrderId: string): Promise<Bill> {
    const bill = this.bills.get(billId);
    if (!bill) throw new Error(`Bill ${billId} not found`);
    bill.razorpayOrderId = razorpayOrderId;
    return bill;
  }

  async getBillByRazorpayOrderId(razorpayOrderId: string): Promise<Bill | null> {
    return [...this.bills.values()].find((b) => b.razorpayOrderId === razorpayOrderId) ?? null;
  }

  async markBillPaid(
    billId: string,
    method: PaymentMethod,
    razorpayPaymentId: string | null,
  ): Promise<{ bill: Bill; alreadyPaid: boolean }> {
    const bill = this.bills.get(billId);
    if (!bill) throw new Error(`Bill ${billId} not found`);
    if (bill.status === 'paid') return { bill, alreadyPaid: true };
    bill.status = 'paid';
    bill.paymentMethod = method;
    bill.razorpayPaymentId = razorpayPaymentId;
    bill.paidAt = new Date();
    const orders = await this.listOrdersBySession(bill.sessionId);
    for (const order of orders) {
      if (order.status === 'billed') await this.updateOrderStatus(order.id, 'paid');
    }
    const session = this.sessions.get(bill.sessionId);
    if (session) {
      session.status = 'closed';
      session.closedAt = new Date();
      // Printed table QR is PERMANENT: it must keep working after payment
      // so the sticker on the table never goes stale. Rotation is manual
      // only (admin Rotate QR) for a leaked/misused code.
    }
    return { bill, alreadyPaid: false };
  }

  async recordWebhookEvent(eventId: string): Promise<boolean> {
    if (this.webhookEvents.has(eventId)) return false;
    this.webhookEvents.add(eventId);
    return true;
  }

  async daySummary(restaurantId: string, date: string): Promise<DaySummary> {
    const orders = [...this.orders.values()].filter((o) => o.restaurantId === restaurantId);
    const bills = [...this.bills.values()].filter((b) => b.restaurantId === restaurantId);
    return computeDaySummary(date, orders, bills);
  }

  async getLastPaidBillForTable(tableId: string) {
    const paid = [...this.bills.values()]
      .filter((b) => b.status === 'paid')
      .sort((a, b) => (b.paidAt?.getTime() ?? 0) - (a.paidAt?.getTime() ?? 0));
    for (const bill of paid) {
      const session = this.sessions.get(bill.sessionId);
      if (session && session.tableId === tableId) {
        return { bill, session, orders: await this.listOrdersBySession(session.id) };
      }
    }
    return null;
  }
}
