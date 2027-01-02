import { randomBytes, randomUUID } from 'crypto';
import { computeAdjustedBill, computeBill } from '../domain/billing';
import { istDateString } from '../domain/daySummary';
import { computeDaySummary } from '../domain/daySummary';
import { KITCHEN_QUEUE_STATUSES } from '../domain/orderState';
import { decideGuestAccess, generatePin, hashDeviceToken } from '../domain/sessionAccess';
import type {
  AuditLogEntry,
  Bill,
  BillPayment,
  BillSplit,
  DayClose,
  GuestCall,
  PrintLog,
  DaySummary,
  DiningTable,
  MenuItem,
  Order,
  OrderStatus,
  PaymentMethod,
  PaymentRejectReason,
  PaymentSmsEvidence,
  PendingOrderRequest,
  Restaurant,
  StaffRole,
  StaffUser,
  TableSession,
} from '../domain/types';
import type { BillPatch, GuestOrderContext, MenuItemInput, NewOrderItem, PlaceGuestOrderResult, RestaurantPatch, Store } from './store';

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
  private smsEvidence = new Map<string, PaymentSmsEvidence>();
  private billSplits = new Map<string, BillSplit>();
  private printLogs: PrintLog[] = [];
  private billPayments: BillPayment[] = [];
  private guestCalls = new Map<string, GuestCall>();
  private auditLogs: AuditLogEntry[] = [];
  private dayCloses: DayClose[] = [];
  private pendingRequests = new Map<string, PendingOrderRequest>();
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
      sessionConfirmMode: 'confirm',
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
      isOpen: true,
      openingHoursNote: null,
      logoUrl: null,
      receiptFooter: null,
      gstin: null,
      smsWebhookToken: null,
      printPaperSize: '80',
      printAutoBill: false,
      printAutoKot: false,
      printCopies: 1,
      receiptHeader: null,
      printShowLogo: true,
      printShowGstin: true,
      printShowTableOrder: true,
      printDuplicateWatermark: true,
      maxBillPrints: 3,
      maxQtyPerItem: 20,
      maxItemsPerOrder: 20,
      maxQtyPerOrder: 60,
      maxActiveOrdersPerTable: 10,
      minOrderAmountPaise: null,
      lastSmsAt: null,
      lastSmsStatus: null,
      fssai: null,
      packagingChargePaise: 0,
      roundOffEnabled: false,
      discountStaffLimitPercent: 10,
      serviceChargeEnabled: false,
      nextBillSeq: 1,
      tokenSeqDate: null,
      tokenSeq: 0,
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

  async createTable(
    restaurantId: string, label: string,
    opts?: { capacity?: number | null; section?: string | null },
  ): Promise<DiningTable> {
    const table: DiningTable = {
      id: randomUUID(),
      restaurantId,
      label,
      qrToken: randomBytes(16).toString('hex'),
      capacity: opts?.capacity ?? null,
      section: opts?.section ?? null,
      isActive: true,
      createdAt: new Date(),
    };
    this.tables.set(table.id, table);
    return table;
  }

  async updateTable(
    id: string,
    patch: { label?: string; capacity?: number | null; section?: string | null; isActive?: boolean },
  ): Promise<DiningTable | null> {
    const table = this.tables.get(id);
    if (!table) return null;
    Object.assign(table, patch);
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
      dietType: input.dietType ?? (input.isVeg === false ? 'nonveg' : 'veg'),
      variants: input.variants ?? [],
      addons: input.addons ?? [],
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
    if (patch.dietType) item.isVeg = patch.dietType === 'veg';
    else if (patch.isVeg !== undefined && item.dietType !== 'egg') {
      item.dietType = patch.isVeg ? 'veg' : 'nonveg';
    }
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
      displayName: null,
      pinHash: null,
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

  async deleteStaff(id: string): Promise<boolean> {
    return this.staff.delete(id);
  }

  async getStaffById(id: string): Promise<StaffUser | null> {
    return this.staff.get(id) ?? null;
  }

  async updateStaffPin(id: string, pinHash: string | null, displayName?: string | null) {
    const user = this.staff.get(id);
    if (!user) return null;
    user.pinHash = pinHash;
    if (displayName !== undefined) user.displayName = displayName;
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
      orderType: 'dinein',
      tokenNumber: null,
      guestName: null,
      guestPhone: null,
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

  async rejectDeviceJoin(sessionId: string): Promise<TableSession | null> {
    const session = this.sessions.get(sessionId);
    if (!session || session.status === 'closed') return null;
    session.pendingDeviceTokenHashes = [];
    session.joinWindowUntil = null;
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
        await this.updateOrderStatus(order.id, 'cancelled', { reason: 'Session band kiya gaya (staff)', by: 'session-closed' });
        cancelledOrderIds.push(order.id);
      }
    }
    // P0: bill delete kabhi nahi — kicked session ka unpaid bill VOID
    // mark hota hai (number sequence me rehta hai, revenue me nahi aata).
    const bill = await this.getBillBySession(sessionId);
    if (bill && bill.status === 'unpaid') {
      bill.status = 'void';
      bill.voidReason = 'Session band kiya gaya (staff)';
      bill.voidAt = new Date();
    }
    session.status = 'closed';
    session.closedAt = new Date();
    session.pendingDeviceTokenHashes = [];
    session.joinWindowUntil = null;
    return { session, cancelledOrderIds };
  }

/* ---- Dubara-order staff confirmation helpers ---- */
  private expireStaleRequests(): void {
    const now = Date.now();
    for (const r of this.pendingRequests.values()) {
      if (r.status === 'pending' && r.expiresAt.getTime() < now) {
        r.status = 'expired';
        r.updatedAt = new Date();
        const session = r.sessionId ? this.sessions.get(r.sessionId) : null;
        if (session) {
          session.pendingDeviceTokenHashes = session.pendingDeviceTokenHashes.filter(
            (h) => h !== r.deviceTokenHash,
          );
        }
      }
    }
  }

  private activeRequestForTable(tableId: string): PendingOrderRequest | null {
    this.expireStaleRequests();
    return [...this.pendingRequests.values()].find(
      (r) => r.tableId === tableId
        && (r.status === 'pending' || (r.status === 'approved' && !r.orderId)),
    ) ?? null;
  }

  private createOrderRecord(
    table: DiningTable,
    session: TableSession,
    items: NewOrderItem[],
    deviceTokenHash: string | null,
    clientOrderId: string | null,
  ): Order {
    const prior = [...this.orders.values()].filter((o) => o.sessionId === session.id);
    const orderId = randomUUID();
    const now = new Date();
    const order: Order = {
      id: orderId,
      restaurantId: table.restaurantId,
      sessionId: session.id,
      tableId: table.id,
      orderType: 'dinein',
      tokenNumber: null,
      status: 'placed',
      items: items.map((i) => ({
        id: randomUUID(), orderId, ...i,
        variantName: i.variantName ?? null, addons: i.addons ?? [],
      })),
      isFirstInSession: prior.length === 0,
      clientOrderId,
      cancelReason: null,
      cancelledBy: null,
      cancelledAt: null,
      deviceTokenHash,
      createdAt: now,
      updatedAt: now,
    };
    this.orders.set(order.id, order);
    return order;
  }

  private assertItemsStillAvailable(items: NewOrderItem[]): void {
    for (const item of items) {
      const menuItem = this.menuItems.get(item.menuItemId);
      if (!menuItem || !menuItem.isAvailable) {
        throw codedError('ITEM_SOLD_OUT', `${item.name} ab sold out hai — guest ko bata kar request reject karo ya item wapas available karo`);
      }
    }
  }

  async placeGuestOrder(
    table: DiningTable,
    items: NewOrderItem[],
    context: GuestOrderContext = {},
  ): Promise<PlaceGuestOrderResult> {
    return this.withTableLock(table.id, async () => {
      const restaurant = await this.getRestaurant(table.restaurantId);
      const mode = restaurant?.sessionConfirmMode ?? 'confirm';
      const deviceTokenHash = context.deviceToken ? hashDeviceToken(context.deviceToken) : null;
      let session = await this.getOpenSession(table.id);
      const decision = decideGuestAccess({
        session,
        pinModeEnabled: restaurant?.pinModeEnabled ?? false,
        sessionConfirmMode: mode,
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
          if (deviceTokenHash && session && !session.pendingDeviceTokenHashes.includes(deviceTokenHash)) {
            session.pendingDeviceTokenHashes.push(deviceTokenHash);
          }
          throw codedError('TABLE_OCCUPIED', 'Table is occupied by another device');
        case 'confirm': {
          // Table block nahi hoti — order staff confirmation ke liye pending.
          if (!session || !deviceTokenHash) {
            throw codedError('TABLE_OCCUPIED', 'Table is occupied by another device');
          }
          const existing = this.activeRequestForTable(table.id);
          if (existing) {
            if (existing.deviceTokenHash === deviceTokenHash) {
              return { kind: 'pending' as const, session, request: existing, duplicate: true };
            }
            throw codedError('PENDING_EXISTS',
              'Is table ke liye ek order pehle se staff confirmation ka wait kar raha hai — thodi der me phir try karo ya staff ko bulao');
          }
          // Reject rate-limit: staff ne mana kiya ho to 2 min cooldown,
          // 30 min me 3 reject = 15 min rukna padega.
          const rejects = [...this.pendingRequests.values()].filter(
            (r) => r.tableId === table.id && r.deviceTokenHash === deviceTokenHash
              && r.status === 'rejected' && r.decidedAt
              && Date.now() - r.decidedAt.getTime() < 30 * 60_000,
          );
          const lastReject = rejects.sort(
            (a, b) => (b.decidedAt?.getTime() ?? 0) - (a.decidedAt?.getTime() ?? 0),
          )[0];
          if (lastReject?.decidedAt) {
            const sinceMs = Date.now() - lastReject.decidedAt.getTime();
            const cooldownMs = rejects.length >= 3 ? 15 * 60_000 : 2 * 60_000;
            if (sinceMs < cooldownMs) {
              throw codedError('REJECT_COOLDOWN',
                'Staff ne abhi is table ke liye order confirm nahi kiya — kuchh der ruk kar ya staff se baat karke phir try karo');
            }
          }
          const now = new Date();
          const request: PendingOrderRequest = {
            id: randomUUID(),
            restaurantId: table.restaurantId,
            tableId: table.id,
            tableLabel: table.label,
            sessionId: session.id,
            deviceTokenHash,
            items: items.map((i) => ({
              menuItemId: i.menuItemId, name: i.name, pricePaise: i.pricePaise,
              quantity: i.quantity, note: i.note,
              variantName: i.variantName ?? null, addons: i.addons ?? [],
            })),
            totalPaise: items.reduce((sum, i) => sum + i.pricePaise * i.quantity, 0),
            // Open mode + bill pending: staff confirm nahi, seedha hold.
            status: mode === 'open' ? 'approved' : 'pending',
            reason: session.status === 'billed' ? 'bill_pending' : 'occupied',
            clientOrderId: context.clientOrderId ?? null,
            orderId: null,
            decidedByStaffId: null,
            decidedAt: mode === 'open' ? now : null,
            reminderCount: 0,
            lastRemindedAt: null,
            expiresAt: new Date(now.getTime() + 10 * 60_000),
            createdAt: now,
            updatedAt: now,
          };
          this.pendingRequests.set(request.id, request);
          if (!session.pendingDeviceTokenHashes.includes(deviceTokenHash)) {
            session.pendingDeviceTokenHashes.push(deviceTokenHash);
          }
          return { kind: 'pending' as const, session, request, duplicate: false };
        }
        case 'create':
          session = this.newSession(table);
          break;
        default:
          break;
      }
      if (!session) throw codedError('TABLE_NOT_OPEN', 'No open session');

      if (context.clientOrderId) {
        const existing = [...this.orders.values()].find(
          (o) => o.sessionId === session!.id && o.clientOrderId === context.clientOrderId,
        );
        if (existing) return { kind: 'order' as const, session, order: existing, duplicate: true };
      }

      if (deviceTokenHash && !session.deviceTokenHashes.includes(deviceTokenHash)) {
        session.deviceTokenHashes.push(deviceTokenHash);
      }
      if (deviceTokenHash) {
        session.pendingDeviceTokenHashes = session.pendingDeviceTokenHashes.filter(
          (h) => h !== deviceTokenHash,
        );
      }
      const order = this.createOrderRecord(
        table, session, items, deviceTokenHash, context.clientOrderId ?? null,
      );
      return { kind: 'order' as const, session, order, duplicate: false };
    });
  }

  async listPendingOrderRequests(restaurantId: string): Promise<PendingOrderRequest[]> {
    this.expireStaleRequests();
    return [...this.pendingRequests.values()]
      .filter((r) => r.restaurantId === restaurantId
        && (r.status === 'pending' || (r.status === 'approved' && !r.orderId)))
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  }

  async getPendingOrderRequest(id: string): Promise<PendingOrderRequest | null> {
    this.expireStaleRequests();
    return this.pendingRequests.get(id) ?? null;
  }

  async decidePendingOrderRequest(
    id: string,
    action: 'allow' | 'reject',
    staffId: string,
  ): Promise<{ request: PendingOrderRequest; order: Order | null; session: TableSession | null }> {
    const known = this.pendingRequests.get(id);
    if (!known) throw codedError('REQUEST_NOT_FOUND', 'Order request nahi mili');
    return this.withTableLock(known.tableId, async () => {
      this.expireStaleRequests();
      const request = this.pendingRequests.get(id)!;
      if (request.status !== 'pending') {
        throw codedError('REQUEST_DECIDED', 'Is request par pehle hi faisla ho chuka hai');
      }
      const table = this.tables.get(request.tableId);
      if (!table) throw codedError('REQUEST_NOT_FOUND', 'Table nahi mili');
      const session = request.sessionId ? this.sessions.get(request.sessionId) ?? null : null;
      const now = new Date();
      request.decidedByStaffId = staffId;
      request.decidedAt = now;
      request.updatedAt = now;
      if (session) {
        session.pendingDeviceTokenHashes = session.pendingDeviceTokenHashes.filter(
          (h) => h !== request.deviceTokenHash,
        );
      }
      if (action === 'reject') {
        request.status = 'rejected';
        return { request, order: null, session };
      }
      // Allow: item sold-out ho gaya ho to staff ko saaf batao, request pending rahe.
      try {
        this.assertItemsStillAvailable(request.items);
      } catch (err) {
        request.decidedByStaffId = null;
        request.decidedAt = null;
        throw err;
      }
      if (session && session.status === 'billed') {
        // Bill pending: approved-hold — order bill clear hote hi banega.
        request.status = 'approved';
        request.expiresAt = new Date(now.getTime() + 30 * 60_000);
        return { request, order: null, session };
      }
      const open = await this.getOpenSession(table.id);
      let target = session && session.status === 'open' ? session : null;
      if (!target) {
        if (open) {
          // Table par ab dusra session chal raha hai — request wapas pending.
          request.decidedByStaffId = null;
          request.decidedAt = null;
          request.sessionId = open.id;
          request.reason = 'occupied';
          throw codedError('REQUEST_STALE',
            'Table par ab naya session chal raha hai — guest se confirm karke phir Allow karo');
        }
        target = this.newSession(table);
        request.sessionId = target.id;
      }
      if (!target.deviceTokenHashes.includes(request.deviceTokenHash)) {
        target.deviceTokenHashes.push(request.deviceTokenHash);
      }
      const order = this.createOrderRecord(
        table, target, request.items, request.deviceTokenHash, request.clientOrderId,
      );
      request.status = 'approved';
      request.orderId = order.id;
      return { request, order, session: target };
    });
  }

  async remindPendingOrderRequest(
    id: string,
    deviceTokenHash: string,
  ): Promise<{ request: PendingOrderRequest; reminded: boolean } | null> {
    const request = this.pendingRequests.get(id);
    if (!request || request.deviceTokenHash !== deviceTokenHash) return null;
    this.expireStaleRequests();
    if (request.status !== 'pending') return { request, reminded: false };
    const last = request.lastRemindedAt ?? request.createdAt;
    if (Date.now() - last.getTime() < 2 * 60_000) return { request, reminded: false };
    request.reminderCount += 1;
    request.lastRemindedAt = new Date();
    request.expiresAt = new Date(Date.now() + 10 * 60_000);
    request.updatedAt = new Date();
    return { request, reminded: true };
  }

  async finalizePendingOrderRequest(
    id: string,
    deviceTokenHash: string,
  ): Promise<{ request: PendingOrderRequest; order: Order | null; session: TableSession | null } | null> {
    const known = this.pendingRequests.get(id);
    if (!known || known.deviceTokenHash !== deviceTokenHash) return null;
    return this.withTableLock(known.tableId, async () => {
      this.expireStaleRequests();
      const request = this.pendingRequests.get(id)!;
      if (request.status === 'approved' && request.orderId) {
        const order = this.orders.get(request.orderId) ?? null;
        const session = order ? this.sessions.get(order.sessionId) ?? null : null;
        return { request, order, session };
      }
      if (request.status !== 'approved') return { request, order: null, session: null };
      // Approved-hold: purana bill clear (session closed) hua?
      const oldSession = request.sessionId ? this.sessions.get(request.sessionId) : null;
      if (oldSession && oldSession.status !== 'closed') {
        return { request, order: null, session: oldSession };
      }
      const table = this.tables.get(request.tableId);
      if (!table) return { request, order: null, session: null };
      const open = await this.getOpenSession(table.id);
      if (open) {
        // Bill clear ke baad koi aur baith gaya — staff se phir confirm.
        request.status = 'pending';
        request.sessionId = open.id;
        request.reason = 'occupied';
        request.decidedByStaffId = null;
        request.decidedAt = null;
        request.expiresAt = new Date(Date.now() + 10 * 60_000);
        request.updatedAt = new Date();
        return { request, order: null, session: open };
      }
      this.assertItemsStillAvailable(request.items);
      const session = this.newSession(table);
      session.deviceTokenHashes.push(request.deviceTokenHash);
      const order = this.createOrderRecord(
        table, session, request.items, request.deviceTokenHash, request.clientOrderId,
      );
      request.sessionId = session.id;
      request.orderId = order.id;
      request.updatedAt = new Date();
      return { request, order, session };
    });
  }

  async getOrder(id: string): Promise<Order | null> {
    return this.orders.get(id) ?? null;
  }

  async updateOrderStatus(
    id: string,
    status: OrderStatus,
    cancel?: { reason: string; by: string },
  ): Promise<Order> {
    const order = this.orders.get(id);
    if (!order) throw new Error(`Order ${id} not found`);
    order.status = status;
    if (status === 'cancelled' && cancel) {
      order.cancelReason = cancel.reason;
      order.cancelledBy = cancel.by;
      order.cancelledAt = new Date();
    }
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
    const base = computeBill(lines, gstRateBps);
    const restaurant = this.restaurants.get(session.restaurantId);
    const packagingPaise =
      session.orderType !== 'dinein' ? (restaurant?.packagingChargePaise ?? 0) : 0;
    const totals = computeAdjustedBill(base.subtotalPaise, gstRateBps, {
      packagingPaise,
      roundOffEnabled: restaurant?.roundOffEnabled ?? false,
    });
    // Gap-free bill number: counter sirf aage badhta hai, void par bhi
    // number wapas nahi milta.
    const seq = restaurant ? restaurant.nextBillSeq++ : 1;
    const bill: Bill = {
      id: randomUUID(),
      restaurantId: session.restaurantId,
      sessionId: session.id,
      subtotalPaise: totals.subtotalPaise,
      cgstPaise: totals.cgstPaise,
      sgstPaise: totals.sgstPaise,
      totalPaise: totals.totalPaise,
      billNumber: `B-${String(seq).padStart(6, '0')}`,
      discountPaise: 0,
      discountReason: null,
      discountByStaffId: null,
      discountApprovedByStaffId: null,
      serviceChargePaise: 0,
      packagingPaise: totals.packagingPaise,
      roundOffPaise: totals.roundOffPaise,
      isNc: false,
      voidReason: null,
      voidByStaffId: null,
      voidAt: null,
      refundMethod: null,
      status: 'unpaid',
      razorpayOrderId: null,
      razorpayPaymentId: null,
      paymentMethod: null,
      paymentClaimStatus: 'none',
      claimedMethod: null,
      claimedAt: null,
      paymentUtr: null,
      verifiedAt: null,
      verifiedByStaffId: null,
      paymentRejectedCount: 0,
      lastPaymentRejectReason: null,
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

  /** Another bill of this restaurant already carrying this UTR (pending or paid). */
  private utrUsedElsewhere(bill: Bill, utr: string): boolean {
    return [...this.bills.values()].some(
      (b) =>
        b.id !== bill.id &&
        b.restaurantId === bill.restaurantId &&
        b.paymentUtr === utr &&
        (b.status === 'paid' || b.paymentClaimStatus === 'pending'),
    );
  }

  async claimBillPayment(billId: string, utr: string | null): Promise<Bill> {
    const bill = this.bills.get(billId);
    if (!bill) throw new Error(`Bill ${billId} not found`);
    if (bill.status === 'paid') throw codedError('BILL_PAID', 'Bill is already paid');
    if (utr && this.utrUsedElsewhere(bill, utr)) {
      throw codedError(
        'DUPLICATE_UTR',
        'Ye UTR number pehle hi kisi aur bill par use ho chuka hai. Sahi UTR daalo ya counter par staff ko dikhao.',
      );
    }
    bill.paymentClaimStatus = 'pending';
    bill.claimedMethod = 'upi';
    bill.claimedAt = new Date();
    bill.paymentUtr = utr;
    return bill;
  }

  async rejectPaymentClaim(billId: string, reason: PaymentRejectReason): Promise<Bill> {
    const bill = this.bills.get(billId);
    if (!bill) throw new Error(`Bill ${billId} not found`);
    if (bill.status === 'paid') throw codedError('BILL_PAID', 'Bill is already paid');
    bill.paymentClaimStatus = 'rejected';
    bill.paymentRejectedCount += 1;
    bill.lastPaymentRejectReason = reason;
    // Clear the claimed UTR so a corrected claim can reuse/replace it; the
    // rejected attempt stays in the audit count + reason.
    bill.paymentUtr = null;
    bill.claimedAt = null;
    bill.claimedMethod = null;
    return bill;
  }

  async listPendingPaymentClaims(restaurantId: string) {
    return [...this.bills.values()]
      .filter(
        (b) =>
          b.restaurantId === restaurantId &&
          b.status === 'unpaid' &&
          b.paymentClaimStatus === 'pending',
      )
      .sort((a, b) => (a.claimedAt?.getTime() ?? 0) - (b.claimedAt?.getTime() ?? 0))
      .map((bill) => {
        const session = this.sessions.get(bill.sessionId);
        const table = session?.tableId ? this.tables.get(session.tableId) : undefined;
        const tokenLabel = session?.tokenNumber ? `Token ${session.tokenNumber}` : '';
        return { bill, tableLabel: table?.label ?? tokenLabel, sessionId: bill.sessionId };
      });
  }

  async markBillPaid(
    billId: string,
    method: PaymentMethod,
    razorpayPaymentId: string | null,
    opts?: { utr?: string | null; verifiedByStaffId?: string | null },
  ): Promise<{ bill: Bill; alreadyPaid: boolean }> {
    const bill = this.bills.get(billId);
    if (!bill) throw new Error(`Bill ${billId} not found`);
    if (bill.status === 'paid') return { bill, alreadyPaid: true };
    const utr = opts?.utr ?? bill.paymentUtr;
    if (method === 'upi' && utr && this.utrUsedElsewhere(bill, utr)) {
      throw codedError(
        'DUPLICATE_UTR',
        'Ye UTR number pehle hi kisi aur bill par confirm ho chuka hai — ek payment se do bill clear nahi honge. Apne UPI app me dobara check karo.',
      );
    }
    bill.status = 'paid';
    bill.paymentMethod = method;
    bill.razorpayPaymentId = razorpayPaymentId;
    bill.paidAt = new Date();
    if (method === 'upi') bill.paymentUtr = utr;
    bill.paymentClaimStatus = 'none';
    bill.verifiedAt = new Date();
    bill.verifiedByStaffId = opts?.verifiedByStaffId ?? null;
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

  async recordPaymentSms(input: {
    restaurantId: string;
    sender: string;
    amountPaise: number;
    utr: string | null;
    bank: string | null;
    bodyHash: string;
    redactedBody: string;
    receivedAt: Date;
  }): Promise<{ evidence: PaymentSmsEvidence; duplicate: boolean }> {
    const existing = [...this.smsEvidence.values()].find(
      (e) => e.restaurantId === input.restaurantId && e.bodyHash === input.bodyHash,
    );
    if (existing) return { evidence: existing, duplicate: true };
    const evidence: PaymentSmsEvidence = {
      id: randomUUID(),
      ...input,
      status: 'evidence',
      matchedBillId: null,
    };
    this.smsEvidence.set(evidence.id, evidence);
    return { evidence, duplicate: false };
  }

  async updatePaymentSmsEvidence(
    id: string,
    patch: { status: PaymentSmsEvidence['status']; matchedBillId: string | null },
  ): Promise<PaymentSmsEvidence | null> {
    const evidence = this.smsEvidence.get(id);
    if (!evidence) return null;
    Object.assign(evidence, patch);
    return evidence;
  }

  async listPaymentSmsEvidence(restaurantId: string, limit: number) {
    return [...this.smsEvidence.values()]
      .filter((e) => e.restaurantId === restaurantId)
      .sort((a, b) => b.receivedAt.getTime() - a.receivedAt.getTime())
      .slice(0, limit);
  }

  async listUnpaidBills(restaurantId: string) {
    return [...this.bills.values()]
      .filter((b) => b.restaurantId === restaurantId && b.status === 'unpaid')
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
      .map((bill) => {
        const session = this.sessions.get(bill.sessionId);
        const table = session?.tableId ? this.tables.get(session.tableId) : undefined;
        const tokenLabel = session?.tokenNumber ? `Token ${session.tokenNumber}` : '';
        return { bill, tableLabel: table?.label ?? tokenLabel, sessionId: bill.sessionId };
      });
  }

  async recordWebhookEvent(eventId: string): Promise<boolean> {
    if (this.webhookEvents.has(eventId)) return false;
    this.webhookEvents.add(eventId);
    return true;
  }

  async daySummary(restaurantId: string, date: string): Promise<DaySummary> {
    const orders = [...this.orders.values()].filter((o) => o.restaurantId === restaurantId);
    const bills = [...this.bills.values()].filter((b) => b.restaurantId === restaurantId);
    return computeDaySummary(date, orders, bills,
      this.printLogs.filter((l) => l.restaurantId === restaurantId));
  }

  async resetRestaurantData(restaurantId: string) {
    let bills = 0; let orders = 0; let sessions = 0; let smsEvidence = 0;
    for (const [id, b] of this.bills) if (b.restaurantId === restaurantId) { this.bills.delete(id); bills += 1; }
    for (const [id, s] of this.billSplits) if (s.restaurantId === restaurantId) this.billSplits.delete(id);
    for (const [id, o] of this.orders) if (o.restaurantId === restaurantId) { this.orders.delete(id); orders += 1; }
    for (const [id, s] of this.sessions) if (s.restaurantId === restaurantId) { this.sessions.delete(id); sessions += 1; }
    for (const [id, e] of this.smsEvidence) if (e.restaurantId === restaurantId) { this.smsEvidence.delete(id); smsEvidence += 1; }
    this.printLogs = this.printLogs.filter((l) => l.restaurantId !== restaurantId);
    this.billPayments = this.billPayments.filter((x) => x.restaurantId !== restaurantId);
    for (const [id, c] of this.guestCalls) if (c.restaurantId === restaurantId) this.guestCalls.delete(id);
    this.auditLogs = this.auditLogs.filter((x) => x.restaurantId !== restaurantId);
    this.dayCloses = this.dayCloses.filter((x) => x.restaurantId !== restaurantId);
    for (const [id, r] of this.pendingRequests) if (r.restaurantId === restaurantId) this.pendingRequests.delete(id);
    const rest = this.restaurants.get(restaurantId);
    if (rest) { rest.nextBillSeq = 1; rest.tokenSeq = 0; rest.tokenSeqDate = null; }
    return { bills, orders, sessions, smsEvidence };
  }

  async deleteMenuItem(id: string): Promise<boolean> { return this.menuItems.delete(id); }
  async deleteTable(id: string): Promise<boolean> { return this.tables.delete(id); }

  async createBillSplits(billId: string, amountsPaise: number[]): Promise<BillSplit[]> {
    const bill = this.bills.get(billId);
    if (!bill) throw new Error(`Bill ${billId} not found`);
    const existing = await this.listBillSplits(billId);
    if (existing.length) return existing;
    return amountsPaise.map((amountPaise, i) => {
      const split: BillSplit = {
        id: randomUUID(), billId, restaurantId: bill.restaurantId,
        label: `Hissa ${i + 1}`, amountPaise, status: 'pending',
        method: null, paidAt: null, collectedByStaffId: null, createdAt: new Date(),
      };
      this.billSplits.set(split.id, split);
      return split;
    });
  }

  async listBillSplits(billId: string): Promise<BillSplit[]> {
    return [...this.billSplits.values()]
      .filter((s) => s.billId === billId)
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.label.localeCompare(b.label));
  }

  async payBillSplit(splitId: string, method: PaymentMethod, staffId: string | null) {
    const split = this.billSplits.get(splitId);
    if (!split) return null;
    const bill = this.bills.get(split.billId);
    if (!bill) return null;
    if (split.status !== 'paid') {
      split.status = 'paid'; split.method = method; split.paidAt = new Date();
      split.collectedByStaffId = staffId;
    }
    const all = await this.listBillSplits(split.billId);
    let billPaid = bill.status === 'paid';
    if (!billPaid && all.length > 0 && all.every((s) => s.status === 'paid')) {
      await this.markBillPaid(bill.id, method, null, { verifiedByStaffId: staffId });
      billPaid = true;
    }
    return { split, bill: this.bills.get(split.billId)!, billPaid };
  }

  async listPrintLogs(kind: 'bill' | 'kot', refId: string): Promise<PrintLog[]> {
    return this.printLogs.filter((l) => l.kind === kind && l.refId === refId);
  }

  async recordPrint(input: {
    restaurantId: string; kind: 'bill' | 'kot'; refId: string;
    reason: string | null; printedByStaffId: string | null;
    printedByEmail: string | null; override: boolean;
  }): Promise<PrintLog> {
    const log: PrintLog = {
      id: randomUUID(), ...input,
      printNumber: (await this.listPrintLogs(input.kind, input.refId)).length + 1,
      createdAt: new Date(),
    };
    this.printLogs.push(log);
    return log;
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
  /* ---- P0 (29 Dec 2026) ---- */

  async updateBillAdjustments(billId: string, patch: BillPatch): Promise<Bill | null> {
    const bill = this.bills.get(billId);
    if (!bill) return null;
    Object.assign(bill, patch);
    const restaurant = this.restaurants.get(bill.restaurantId);
    const totals = computeAdjustedBill(bill.subtotalPaise, restaurant?.gstRateBps ?? 500, {
      discountPaise: bill.discountPaise,
      serviceChargePaise: bill.serviceChargePaise,
      packagingPaise: bill.packagingPaise,
      roundOffEnabled: restaurant?.roundOffEnabled ?? false,
      isNc: bill.isNc,
    });
    bill.cgstPaise = totals.cgstPaise;
    bill.sgstPaise = totals.sgstPaise;
    bill.totalPaise = totals.totalPaise;
    bill.discountPaise = totals.discountPaise;
    bill.roundOffPaise = totals.roundOffPaise;
    return bill;
  }

  async listBillPayments(billId: string): Promise<BillPayment[]> {
    return this.billPayments.filter((x) => x.billId === billId);
  }

  async addBillPayment(input: {
    billId: string; amountPaise: number;
    method: PaymentMethod; staffId: string | null;
  }) {
    const bill = this.bills.get(input.billId);
    if (!bill) return null;
    const payment: BillPayment = {
      id: randomUUID(), billId: bill.id, restaurantId: bill.restaurantId,
      amountPaise: input.amountPaise, method: input.method,
      collectedByStaffId: input.staffId, createdAt: new Date(),
    };
    this.billPayments.push(payment);
    const paidPaise = this.billPayments
      .filter((x) => x.billId === bill.id)
      .reduce((sum, x) => sum + x.amountPaise, 0);
    const remainingPaise = Math.max(0, bill.totalPaise - paidPaise);
    let billPaid = bill.status === 'paid';
    if (!billPaid && remainingPaise === 0) {
      await this.markBillPaid(bill.id, input.method, null, { verifiedByStaffId: input.staffId });
      billPaid = true;
    }
    return { payment, bill: this.bills.get(bill.id)!, paidPaise, remainingPaise, billPaid };
  }

  async transferSession(sessionId: string, toTableId: string): Promise<TableSession | null> {
    const session = this.sessions.get(sessionId);
    if (!session || session.status === 'closed') return null;
    session.tableId = toTableId;
    for (const order of this.orders.values()) {
      if (order.sessionId === sessionId) order.tableId = toTableId;
    }
    return session;
  }

  async createTakeawayOrder(input: {
    restaurantId: string; orderType: 'dinein' | 'takeaway' | 'counter';
    items: NewOrderItem[]; guestName: string | null; guestPhone: string | null;
  }) {
    const restaurant = this.restaurants.get(input.restaurantId);
    const today = istDateString(new Date());
    let tokenNumber = 1;
    if (restaurant) {
      if (restaurant.tokenSeqDate !== today) {
        restaurant.tokenSeqDate = today;
        restaurant.tokenSeq = 0;
      }
      restaurant.tokenSeq += 1;
      tokenNumber = restaurant.tokenSeq;
    }
    const session: TableSession = {
      id: randomUUID(), restaurantId: input.restaurantId, tableId: null,
      orderType: input.orderType, tokenNumber,
      guestName: input.guestName, guestPhone: input.guestPhone,
      status: 'open', openedAt: new Date(), closedAt: null,
      deviceTokenHashes: [], pendingDeviceTokenHashes: [],
      joinWindowUntil: null, pin: null,
    };
    this.sessions.set(session.id, session);
    const orderId = randomUUID();
    const now = new Date();
    const order: Order = {
      id: orderId, restaurantId: input.restaurantId, sessionId: session.id,
      tableId: null, orderType: input.orderType, tokenNumber,
      status: 'placed',
      items: input.items.map((i) => ({
        id: randomUUID(), orderId, ...i,
        variantName: i.variantName ?? null, addons: i.addons ?? [],
      })),
      isFirstInSession: true, clientOrderId: null,
      cancelReason: null, cancelledBy: null, cancelledAt: null,
      deviceTokenHash: null, createdAt: now, updatedAt: now,
    };
    this.orders.set(order.id, order);
    return { session, order };
  }

  async listOpenTakeawaySessions(restaurantId: string): Promise<TableSession[]> {
    return [...this.sessions.values()].filter(
      (x) => x.restaurantId === restaurantId && x.status !== 'closed' && x.orderType !== 'dinein',
    );
  }

  async createGuestCall(input: {
    restaurantId: string; tableId: string; tableLabel: string;
    sessionId: string | null; type: GuestCall['type'];
  }): Promise<GuestCall> {
    // Ek type ki ek hi open call per table — double tap se list nahi bharti.
    const existing = [...this.guestCalls.values()].find(
      (c) => c.tableId === input.tableId && c.type === input.type && c.status === 'open',
    );
    if (existing) return existing;
    const call: GuestCall = {
      id: randomUUID(), ...input, status: 'open',
      createdAt: new Date(), doneAt: null, doneByStaffId: null,
    };
    this.guestCalls.set(call.id, call);
    return call;
  }

  async listOpenGuestCalls(restaurantId: string): Promise<GuestCall[]> {
    return [...this.guestCalls.values()]
      .filter((c) => c.restaurantId === restaurantId && c.status === 'open')
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  }

  async completeGuestCall(id: string, staffId: string | null): Promise<GuestCall | null> {
    const call = this.guestCalls.get(id);
    if (!call) return null;
    call.status = 'done';
    call.doneAt = new Date();
    call.doneByStaffId = staffId;
    return call;
  }

  async addAuditLog(input: Omit<AuditLogEntry, 'id' | 'createdAt'>): Promise<AuditLogEntry> {
    const entry: AuditLogEntry = { id: randomUUID(), ...input, createdAt: new Date() };
    this.auditLogs.push(entry);
    return entry;
  }

  async listAuditLog(restaurantId: string, limit: number): Promise<AuditLogEntry[]> {
    return this.auditLogs
      .filter((x) => x.restaurantId === restaurantId)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .slice(0, limit);
  }

  async createDayClose(input: Omit<DayClose, 'id' | 'createdAt'>): Promise<DayClose> {
    const close: DayClose = { id: randomUUID(), ...input, createdAt: new Date() };
    this.dayCloses.push(close);
    return close;
  }

  async getDayClose(restaurantId: string, date: string): Promise<DayClose | null> {
    return this.dayCloses.find((x) => x.restaurantId === restaurantId && x.date === date) ?? null;
  }

  async listDayCloses(restaurantId: string, limit: number): Promise<DayClose[]> {
    return this.dayCloses
      .filter((x) => x.restaurantId === restaurantId)
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, limit);
  }

  async listBillsInRange(restaurantId: string, fromDate: string, toDate: string): Promise<Bill[]> {
    return [...this.bills.values()].filter((b) => {
      if (b.restaurantId !== restaurantId) return false;
      const d = istDateString(b.paidAt ?? b.createdAt);
      const c = istDateString(b.createdAt);
      return (d >= fromDate && d <= toDate) || (c >= fromDate && c <= toDate);
    });
  }

  async listOrdersInRange(restaurantId: string, fromDate: string, toDate: string): Promise<Order[]> {
    return [...this.orders.values()].filter((o) => {
      const d = istDateString(o.createdAt);
      return o.restaurantId === restaurantId && d >= fromDate && d <= toDate;
    });
  }

  async listPrintLogsInRange(restaurantId: string, fromDate: string, toDate: string): Promise<PrintLog[]> {
    return this.printLogs.filter((l) => {
      const d = istDateString(l.createdAt);
      return l.restaurantId === restaurantId && d >= fromDate && d <= toDate;
    });
  }
}
