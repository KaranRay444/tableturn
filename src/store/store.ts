import type {
  Bill,
  BillSplit,
  PrintLog,
  DaySummary,
  PaymentSmsEvidence,
  PaymentMethod,
  PaymentRejectReason,
  SubscriptionStatus,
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
  imageUrl?: string | null;
}

export interface RestaurantPatch {
  name?: string;
  gstRateBps?: number;
  isActive?: boolean;
  planStatus?: string;
  upiId?: string | null;
  acceptUpi?: boolean;
  acceptCash?: boolean;
  acceptCard?: boolean;
  subscriptionAmountPaise?: number | null;
  subscriptionStatus?: SubscriptionStatus;
  subscriptionStartDate?: string | null;
  subscriptionRenewalDate?: string | null;
  subscriptionLastPaidDate?: string | null;
  subscriptionLastPaidMethod?: string | null;
  isOpen?: boolean;
  openingHoursNote?: string | null;
  logoUrl?: string | null;
  receiptFooter?: string | null;
  gstin?: string | null;
  smsWebhookToken?: string | null;
  lastSmsAt?: Date | null;
  lastSmsStatus?: string | null;
  printPaperSize?: '58' | '80' | 'a4';
  printAutoBill?: boolean;
  printAutoKot?: boolean;
  printCopies?: number;
  receiptHeader?: string | null;
  printShowLogo?: boolean;
  printShowGstin?: boolean;
  printShowTableOrder?: boolean;
  printDuplicateWatermark?: boolean;
  maxBillPrints?: number;
  maxQtyPerItem?: number;
  maxItemsPerOrder?: number;
  maxQtyPerOrder?: number;
  maxActiveOrdersPerTable?: number;
  minOrderAmountPaise?: number | null;
}

export interface NewOrderItem {
  menuItemId: string;
  name: string;
  pricePaise: number;
  quantity: number;
  note: string | null;
}

/** Anti-mischief context for a guest order (see domain/sessionAccess). */
export interface GuestOrderContext {
  deviceToken?: string;
  pin?: string;
  clientOrderId?: string;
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

  createRestaurant(name: string, gstRateBps: number, planStatus?: string): Promise<Restaurant>;
  getRestaurant(id: string): Promise<Restaurant | null>;
  /** Owner dashboard: every restaurant, oldest first. */
  listRestaurants(): Promise<Restaurant[]>;
  updateRestaurant(id: string, patch: RestaurantPatch): Promise<Restaurant | null>;
  /** Admin toggle for Table PIN mode. Null when restaurant unknown. */
  setPinModeEnabled(restaurantId: string, enabled: boolean): Promise<Restaurant | null>;

  createTable(
    restaurantId: string,
    label: string,
    opts?: { capacity?: number | null; section?: string | null },
  ): Promise<DiningTable>;
  updateTable(
    id: string,
    patch: { label?: string; capacity?: number | null; section?: string | null; isActive?: boolean },
  ): Promise<DiningTable | null>;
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
  listStaff(restaurantId: string): Promise<StaffUser[]>;
  updateStaffPassword(id: string, passwordHash: string): Promise<StaffUser | null>;
  /** Remove a staff login entirely. False when the id is unknown. */
  deleteStaff(id: string): Promise<boolean>;

  getOpenSession(tableId: string): Promise<TableSession | null>;
  getSession(id: string): Promise<TableSession | null>;
  /** Every non-closed session in the restaurant (the staff floor view). */
  listOpenSessions(restaurantId: string): Promise<TableSession[]>;
  listOrdersBySession(sessionId: string): Promise<Order[]>;

  /**
   * Staff open a table (needed first in PIN mode): creates the session with
   * a fresh PIN, or returns the existing open session. The PIN is shown in
   * the staff app and told to the guest; it is never printed on the QR.
   */
  openTableSession(table: DiningTable): Promise<{ session: TableSession; created: boolean }>;

  /**
   * Staff approve new device(s) for a session: pending devices become
   * allowed; when none are pending, a 5-minute join window opens so the
   * next phone to scan can join. Null when the session is unknown/closed.
   */
  approveDeviceJoin(sessionId: string): Promise<TableSession | null>;

  /** Fresh PIN for the session (old PIN stops working). Null if unknown. */
  regenerateSessionPin(sessionId: string): Promise<TableSession | null>;

  /**
   * Staff close/kick a session instantly (fake order): cancels its unpaid
   * orders, drops any unpaid bill, frees the table. Null if unknown.
   */
  closeSession(
    sessionId: string,
  ): Promise<{ session: TableSession; cancelledOrderIds: string[] } | null>;

  /**
   * Atomically reuse the table's open session (or open a new one) and insert
   * the order, enforcing the anti-mischief session lock: the first device
   * binds to the session, a different device is refused (error code
   * TABLE_OCCUPIED, recorded as a pending join request) until staff approve
   * it or it presents the session PIN. Other refusal codes: SESSION_BILLED,
   * PIN_REQUIRED, PIN_INVALID, TABLE_NOT_OPEN. A repeated clientOrderId
   * returns the original order with duplicate: true instead of re-ordering.
   */
  placeGuestOrder(
    table: DiningTable,
    items: NewOrderItem[],
    context?: GuestOrderContext,
  ): Promise<{ session: TableSession; order: Order; duplicate: boolean }>;

  getOrder(id: string): Promise<Order | null>;
  updateOrderStatus(
    id: string,
    status: OrderStatus,
    cancel?: { reason: string; by: string },
  ): Promise<Order>;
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
   * Guest claims a direct-UPI payment ("payment ho gaya", optional UTR).
   * Amount is always the server bill total — never client-supplied.
   * Throws coded errors: BILL_PAID, DUPLICATE_UTR (same UTR already on
   * another bill of this restaurant, pending or paid).
   */
  claimBillPayment(billId: string, utr: string | null): Promise<Bill>;

  /**
   * Staff reject a pending claim (payment not seen / wrong amount).
   * Bill stays unpaid, rejected count + reason recorded for audit.
   */
  rejectPaymentClaim(billId: string, reason: PaymentRejectReason): Promise<Bill>;

  /** Pending UPI claims for the staff board, oldest first, with table label. */
  listPendingPaymentClaims(
    restaurantId: string,
  ): Promise<Array<{ bill: Bill; tableLabel: string; sessionId: string }>>;

  /**
   * Mark a bill paid and close its session. Idempotent: a second call for an
   * already-paid bill returns { alreadyPaid: true } and changes nothing.
   * opts.utr / opts.verifiedByStaffId record the manual-verification audit;
   * a UTR already used on another bill throws DUPLICATE_UTR.
   */
  markBillPaid(
    billId: string,
    method: PaymentMethod,
    razorpayPaymentId: string | null,
    opts?: { utr?: string | null; verifiedByStaffId?: string | null },
  ): Promise<{ bill: Bill; alreadyPaid: boolean }>;

  /**
   * Record a webhook event id. Returns false when the event was already
   * processed, which is how duplicate deliveries are dropped.
   */
  recordWebhookEvent(eventId: string, eventType: string): Promise<boolean>;

  /**
   * Record a parsed bank credit SMS. Same bodyHash again for the
   * restaurant returns { duplicate: true } and stores nothing new.
   */
  recordPaymentSms(input: {
    restaurantId: string;
    sender: string;
    amountPaise: number;
    utr: string | null;
    bank: string | null;
    bodyHash: string;
    redactedBody: string;
    receivedAt: Date;
  }): Promise<{ evidence: PaymentSmsEvidence; duplicate: boolean }>;

  updatePaymentSmsEvidence(
    id: string,
    patch: { status: PaymentSmsEvidence['status']; matchedBillId: string | null },
  ): Promise<PaymentSmsEvidence | null>;

  /** Recent SMS evidence (newest first) for the staff claims board. */
  listPaymentSmsEvidence(restaurantId: string, limit: number): Promise<PaymentSmsEvidence[]>;

  /** Unpaid bills with table label (SMS evidence one-tap confirm targets). */
  listUnpaidBills(
    restaurantId: string,
  ): Promise<Array<{ bill: Bill; tableLabel: string; sessionId: string }>>;

  daySummary(restaurantId: string, date: string): Promise<DaySummary>;

  /**
   * Most recent PAID bill for a table with its session + orders, so the
   * guest who paid can still see/print the receipt after the session
   * closes. Callers must check the device hash against the session
   * before exposing it to a guest.
   */
  /**
   * Demo reset support (owner-only route): delete ONLY this restaurant's
   * transactional data — bills (+splits/claims), orders, sessions, SMS
   * evidence. Menu/tables/staff/restaurant row stay; caller re-seeds.
   */
  resetRestaurantData(restaurantId: string): Promise<{
    bills: number; orders: number; sessions: number; smsEvidence: number;
  }>;
  deleteMenuItem(id: string): Promise<boolean>;
  deleteTable(id: string): Promise<boolean>;

  /** Split bill into exactly 2 hisse (amounts must sum to bill total). */
  createBillSplits(billId: string, amountsPaise: [number, number]): Promise<BillSplit[]>;
  listBillSplits(billId: string): Promise<BillSplit[]>;
  /**
   * Collect one hissa. When every hissa is paid the bill itself is marked
   * paid (method = last hissa's method) and the session closes.
   */
  payBillSplit(
    splitId: string,
    method: PaymentMethod,
    staffId: string | null,
  ): Promise<{ split: BillSplit; bill: Bill; billPaid: boolean } | null>;

  /** Print log: kitni baar print hua + naya print record karo. */
  listPrintLogs(kind: 'bill' | 'kot', refId: string): Promise<PrintLog[]>;
  recordPrint(input: {
    restaurantId: string; kind: 'bill' | 'kot'; refId: string;
    reason: string | null; printedByStaffId: string | null;
    printedByEmail: string | null; override: boolean;
  }): Promise<PrintLog>;

  getLastPaidBillForTable(
    tableId: string,
  ): Promise<{ bill: Bill; session: TableSession; orders: Order[] } | null>;
}
